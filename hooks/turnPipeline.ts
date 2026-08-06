/**
 * @fileoverview A COSTURA do turno: liga o motor puro (`services/game`,
 * `services/memory`, `services/scenes`) ao estado do React.
 *
 * Nada aqui é regra de jogo. Nenhuma tabela de dificuldade, nenhum custo de
 * paciência, nenhum delta de vínculo, nenhum limiar: TUDO isso é importado do
 * motor. Este arquivo só decide **em que ordem** chamar o motor e **onde**
 * guardar o que ele devolve. Se alguém escrever um número de regra aqui, está
 * errado — o lugar dele é `services/game/**`.
 *
 * A ordem é a de §8 da spec, e as duas inversões que ela proíbe estão marcadas
 * no código:
 *
 * ```
 * 0  releaseCombatants — o NPC que lutou uma vez volta a 'idle'
 * 1  evaluateRuling (S4) — 'refuse' PARA AQUI: nada é consumido, −4 chamadas
 * 2  dificuldade (S3) + escalada (S2) → grau           [em `services/ai`]
 * 3  turno do Mestre, passando `outcome`               [em `useGameEngine`]
 * 4  deriva de cenário (S7) ANTES da regen de paciência (S1)
 * 5  runMemoryMaintenance (S5) → `autoBrokenIds`
 * 6  vínculos (S6) com UM `ledger` por turno
 * 7  `scene.budget.spent++` no mesmo ponto que `turnCount++` [em `useGameEngine`]
 * ```
 *
 * @module hooks/turnPipeline
 */

import {
	ActionOption,
	ActionOutcome,
	ActionRuling,
	ActionVerdict,
	Bond,
	Character,
	DifficultyRung,
	FateResult,
	GameState,
	GMResponse,
	GridSnapshot,
	LocationSnapshot,
	MemoryItem,
	NpcPlacement,
	NpcSocialState,
	OutcomePosition,
	RefusalLedger,
	SceneKind,
	SceneState,
	StoryClock,
} from '../types';
import {
	advanceCombatRound,
	applyBandChangeToPatience,
	applyBondStep,
	applySocialTurn,
	createBondLedger,
	createCombatState,
	createNpcSocialState,
	createPatienceClock,
	createRefusalLedger,
	decayBonds,
	evaluateRuling,
	inferSocialRole,
	maxVisibleClockRatio,
	openSceneSocial,
	pruneNpcEdges,
	releaseCombatants,
	resetSceneRefusals,
	resolveDeparture,
	retargetSceneBudget,
	sceneBudgetFor,
	shouldEnterCombat,
	shouldExitCombat,
	syncPatienceClock,
	wantForRole,
	type BondEventInput,
	type BondTurnLedger,
	type CombatantSnapshot,
	type StanceSignals,
	type VerdictTurnEffect,
} from '../services/game';
import { breakMemories, ingestEmissions, resolveMemories, runMemoryMaintenance } from '../services/memory';
import {
	applyDrift,
	buildGridSnapshotFromLocation,
	captureLocationSnapshot,
	type DriftResult,
} from '../services/scenes';

// ============================================================================
// Ajudantes locais — nenhum deles é regra de jogo
// ============================================================================

const idFactory = (generateId?: () => string) =>
	generateId ??
	(() =>
		typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);

/** `Bond` do NPC em relação ao jogador. A chave do grafo é `${de}->${para}`. */
const bondToPlayer = (bonds: Record<string, Bond> | undefined, npcId: string, playerId: string): Bond | undefined =>
	bonds?.[`${npcId}->${playerId}`];

const affectionMap = (
	bonds: Record<string, Bond> | undefined,
	npcIds: readonly string[],
	playerId: string
): Record<string, number> => {
	const map: Record<string, number> = {};
	npcIds.forEach((id) => {
		const bond = bondToPlayer(bonds, id, playerId);
		if (bond) map[id] = bond.affection;
	});
	return map;
};

/** Quem está fisicamente no mesmo local que o jogador, tirando o próprio jogador. */
export const charactersOnStage = (story: GameState): Character[] =>
	Object.values(story.characters || {}).filter(
		(character) => character.id !== story.playerCharacterId && character.locationId === story.currentLocationId
	);

const hpOf = (character: Character | undefined): number | undefined =>
	typeof character?.stats?.hp === 'number' ? character.stats.hp : undefined;

/** `hp` de cada personagem, para os gatilhos verificáveis de entrada em combate (S2). */
export const captureHpSnapshot = (story: GameState): Record<string, number> => {
	const map: Record<string, number> = {};
	Object.values(story.characters || {}).forEach((character) => {
		const hp = hpOf(character);
		if (hp !== undefined) map[character.id] = hp;
	});
	return map;
};

/** O grid mais recente do local corrente, quando existe. */
const latestGridForLocation = (story: GameState, locationId: string): GridSnapshot | undefined =>
	[...(story.gridSnapshots || [])].reverse().find((snapshot) => snapshot.locationId === locationId);

/**
 * Distância Manhattan de cada NPC até o jogador, lida do último grid. É o mesmo
 * sinal que `services/game/combat.ts` pede em `CombatantSnapshot.distance`; a
 * conta de distância não é regra de jogo, é geometria do tabuleiro.
 */
const manhattanDistances = (story: GameState): Record<string, number> => {
	const grid = latestGridForLocation(story, story.currentLocationId);
	const player = grid?.characterPositions.find((position) => position.isPlayer);
	if (!grid || !player) return {};
	const map: Record<string, number> = {};
	grid.characterPositions.forEach((position) => {
		if (position.isPlayer) return;
		map[position.characterId] =
			Math.abs(position.position.x - player.position.x) + Math.abs(position.position.y - player.position.y);
	});
	return map;
};

/**
 * Os sinais de [GUIDELINES §3.5] que o save consegue provar, prontos para
 * `resolveAction(option, { signals })`.
 *
 * Aqui não há regra nenhuma: nenhum limiar, nenhuma porcentagem, nenhum ajuste.
 * Este ajudante só LÊ o estado — hp do jogador, o relógio visível mais cheio, a
 * menor distância Manhattan até um NPC, o tipo da cena — e entrega os números
 * crus. Quem decide o que cada um deles significa (a fração de hp que conta como
 * ferido, a fração de relógio que conta como ameaça, a distância que conta como
 * corpo a corpo) é `deriveOutcomeStance`, em `services/game/scene.ts`.
 *
 * `intent` sai da própria opção e `resolveAction` já o lê de lá; não é sinal de
 * estado e por isso não passa por aqui — é o que faz a condição `ESCALATE`
 * funcionar hoje, sem nenhum chamador novo.
 *
 * >>> PENDÊNCIA REGISTRADA: falta UM salto para os outros quatro sinais. <<<
 * Quem chama `resolveAction` é `components/ActionInput/ActionInput.tsx`, nos
 * dois pontos em que resolve (opção clicada e ação digitada), e ele passa
 * apenas `{ finalRung }`. Trocar por
 * `{ finalRung, signals: capturePositionSignals(activeStory, option) }` liga hp,
 * relógio, distância e tipo de cena. `components/**` estava fora do escopo desta
 * onda; o ajudante fica pronto para que a mudança lá seja uma linha e nenhuma
 * regra vá parar num componente.
 */
export const capturePositionSignals = (story: GameState, option?: ActionOption): StanceSignals => {
	const player = story.characters?.[story.playerCharacterId];
	const distances = Object.values(manhattanDistances(story));
	return {
		...(typeof player?.stats?.hp === 'number' ? { hp: player.stats.hp } : {}),
		...(typeof player?.stats?.maxHp === 'number' ? { maxHp: player.stats.maxHp } : {}),
		threatClockRatio: maxVisibleClockRatio(story.scene?.clocks),
		...(distances.length > 0 ? { nearestHostileDistance: Math.min(...distances) } : {}),
		...(story.scene?.kind ? { sceneKind: story.scene.kind } : {}),
		...(option?.intent ? { intent: option.intent } : {}),
	};
};

// ============================================================================
// O contrato entre a UI e o motor de turno
// ============================================================================

/**
 * Tudo que a UI já sabe sobre a jogada quando chama `onSendMessage`.
 *
 * Era aqui que estava o buraco: `ActionInput` chamava
 * `onSendMessage(texto, toFateResult(option, outcome))`, `App.tsx` recebia UM
 * argumento e o segundo morria na assinatura. O `ActionOutcome` — os seis graus,
 * a posição e o efeito — nunca chegava ao `<resolution>` do prompt do Mestre.
 * Um objeto nomeado no lugar de dois posicionais impede a repetição do erro.
 */
export interface PlayerActionSubmission {
	/** A ponte legada com o prompt. Continua sendo enviada. */
	fateResult?: FateResult;
	/** O desfecho COMPLETO. É este que o `<resolution>` esperava desde sempre. */
	outcome?: ActionOutcome;
	/** S4 — veredito do modelo sobre a ação DIGITADA. */
	ruling?: ActionRuling;
	/** O modelo devolveu `rung >= 7`: veto, não dificuldade. */
	rungOverflow?: boolean;
	/** `true` só para ação escrita à mão. Opção gerada nunca é vetada. */
	isTypedAction?: boolean;
}

/** O que o turno devolve à UI. `refused` é a resposta que não gasta nada. */
export interface TurnSubmissionResult {
	status: 'resolved' | 'refused' | 'skipped' | 'failed';
	ruling?: ActionRuling;
	effect?: VerdictTurnEffect;
	effectiveInput?: string;
	downgradedFrom?: ActionVerdict;
}

// ============================================================================
// Passo 1 — o veto (S4)
// ============================================================================

export interface TurnGateInput {
	story: GameState;
	/** O que o jogador digitou. */
	input: string;
	/** Veredito do modelo, vindo de `analyzeCustomAction`. */
	ruling?: ActionRuling;
	/** O modelo devolveu `rung >= 7`: não é dificuldade, é veto (S3.2 → S4). */
	rungOverflow?: boolean;
	/**
	 * `false` para opção GERADA. Opções geradas nunca são vetadas — já foram
	 * validadas na geração (S4, cabeçalho de `services/game/ruling.ts`).
	 */
	isTypedAction: boolean;
}

export interface TurnGateResult {
	verdict: ActionVerdict;
	ruling?: ActionRuling;
	/** O que este turno pode consumir. Numa recusa, NADA. */
	effect: VerdictTurnEffect;
	/** Ledger já com a recusa contabilizada, quando houve. */
	refusalLedger: RefusalLedger;
	/** A ação que de fato executa: `translatedAs` em `translate`. */
	effectiveInput: string;
	downgradedFrom?: ActionVerdict;
	forcedRung?: DifficultyRung;
	forcedPosition?: OutcomePosition;
}

/**
 * O portão do turno. Uma recusa devolve `effect.advancesTurn === false` e o
 * chamador **obedece**: nada roda depois, e as quatro chamadas de LLM que a
 * recusa poupa ficam em `effect.skippedCalls`.
 */
export function evaluateTurnGate(params: TurnGateInput): TurnGateResult {
	const ledger = params.story.scene?.refusals ?? createRefusalLedger();

	if (!params.isTypedAction) {
		const allowed = evaluateRuling({ turnCount: params.story.turnCount, input: params.input, ledger });
		return {
			verdict: 'allow',
			effect: allowed.effect,
			refusalLedger: ledger,
			effectiveInput: params.input,
		};
	}

	const result = evaluateRuling({
		ruling: params.ruling,
		ledger,
		turnCount: params.story.turnCount,
		input: params.input,
		rungOverflow: params.rungOverflow,
	});

	return {
		verdict: result.verdict,
		ruling: result.ruling,
		effect: result.effect,
		refusalLedger: result.ledger,
		effectiveInput: result.effectiveInput ?? params.input,
		downgradedFrom: result.downgradedFrom,
		forcedRung: result.forcedRung,
		forcedPosition: result.forcedPosition,
	};
}

// ============================================================================
// A cena
// ============================================================================

/**
 * `SceneState` inicial. A casa (`GameState.scene?`) já existia em `types.ts` e
 * estava vazia desde sempre — sem ela S1, S2 e S4 não têm onde escrever.
 *
 * O orçamento vem de `sceneBudgetFor(kind)` (§2.3, `services/game/scene.ts`).
 * Antes vinha de `createCombatBudget()`, o único que o motor publicava, e TODA
 * cena nascia 5/8: uma conversa só recebia `SCENE PRESSURE: closing` no turno 5
 * em vez do 4, e o corte forçado vinha no 8 em vez do 6.
 */
export function createScene(params: {
	id: string;
	kind: SceneKind;
	objective: string;
	locationId: string;
	participantIds: string[];
	turnCount: number;
	/** Preserva o histórico por categoria: o intervalo é da campanha, não da cena. */
	previousRefusals?: RefusalLedger;
}): SceneState {
	return {
		id: params.id,
		kind: params.kind,
		status: 'active',
		objective: params.objective,
		participantIds: [...params.participantIds],
		locationId: params.locationId,
		budget: sceneBudgetFor(params.kind),
		startedTurn: params.turnCount,
		clocks: [],
		refusals: params.previousRefusals ? resetSceneRefusals(params.previousRefusals) : createRefusalLedger(),
	};
}

// ============================================================================
// Passos 4 a 6 — o que o motor faz DEPOIS que o Mestre respondeu
// ============================================================================

export interface TurnSystemsInput {
	/**
	 * Estado JÁ com as mensagens e os `stateUpdates` do modelo aplicados,
	 * `turnCount` incrementado e `scene.budget.spent` incrementado.
	 */
	story: GameState;
	response: GMResponse;
	/** `currentLocationId` ANTES do turno. */
	previousLocationId: string;
	/** `hp` de cada personagem ANTES do turno (gatilho de combate de S2). */
	hpBefore?: Record<string, number>;
	/** Injeções de teste. */
	generateId?: () => string;
	now?: number;
}

export interface TurnSystemsResult {
	story: GameState;
	/** Snapshot escrito na SAÍDA do local. Uma escrita por saída, custo zero por turno. */
	capturedSnapshot?: LocationSnapshot;
	/** Deriva aplicada ao REENTRAR num local já visitado. */
	drift?: DriftResult;
	/** Grid reconstruído do snapshot: dispensa `updateGridPositions` (−1 chamada). */
	rebuiltGrid?: GridSnapshot;
	/** `true` quando a deriva já resolveu o grid — NÃO chame a LLM de grid. */
	skipsGridLlmCall: boolean;
	/** NPCs que zeraram a paciência neste turno: falam a última linha AGORA. */
	leavingIds: string[];
	/** NPCs que saíram de vez neste turno (o turno seguinte ao `leaving`). */
	departedIds: string[];
	/** Promessas que venceram sozinhas: viram `BondEvent: broke_promise`. */
	autoBrokenIds: string[];
	/** Vínculos que mudaram de faixa e reprojetaram `patienceMax`. */
	patienceMaxChanges: { characterId: string; delta: number }[];
	combatEntered: boolean;
	combatExited: boolean;
	/** Todas as chamadas de LLM que este turno NÃO precisou fazer. */
	skippedCalls: string[];
}

/**
 * A ordem inteira de §8, do passo 4 ao 6, num lugar só.
 *
 * A inversão proibida está comentada onde ela seria cometida: a regeneração de
 * paciência (S1) roda **depois** da deriva (S7). Invertida, um NPC `withdrawn`
 * voltaria a `engaged` e a deriva não teria mais ninguém para remover — é o que
 * o teste T7.4 falsifica.
 */
export function applyTurnSystems(input: TurnSystemsInput): TurnSystemsResult {
	const generate = idFactory(input.generateId);
	const now = input.now ?? Date.now();
	const story: GameState = { ...input.story };
	const playerId = story.playerCharacterId;
	const turnCount = story.turnCount;
	const locationChanged = story.currentLocationId !== input.previousLocationId;
	const skippedCalls: string[] = [];

	let characters: Record<string, Character> = { ...(story.characters || {}) };
	let scene: SceneState | undefined = story.scene ? { ...story.scene } : undefined;
	let npcSocial: Record<string, NpcSocialState> = { ...(story.npcSocial || {}) };
	let bonds: Record<string, Bond> = { ...(story.bonds || {}) };
	let memories: MemoryItem[] = [...(story.memories || [])];
	const locationSnapshots: Record<string, LocationSnapshot> = { ...(story.locationSnapshots || {}) };

	// ------------------------------------------------------------------
	// 0 — combate: entrar, avançar, sair. E o `state` que nunca voltava.
	// ------------------------------------------------------------------
	const onStage = Object.values(characters).filter(
		(character) => character.id !== playerId && character.locationId === story.currentLocationId
	);
	const distances = manhattanDistances(story);
	const hostileSnapshots: CombatantSnapshot[] = onStage.map((character) => ({
		id: character.id,
		hp: hpOf(character) ?? 0,
		maxHp: typeof character.stats?.maxHp === 'number' ? character.stats.maxHp : 0,
		distance: distances[character.id] ?? 0,
		state: character.state,
	}));

	let combatEntered = false;
	let combatExited = false;

	if (scene?.kind === 'combat' && scene.combat) {
		const exit = shouldExitCombat({
			onStage: onStage.map((character) => ({ id: character.id, state: character.state })),
			hostiles: hostileSnapshots.filter((snapshot) => scene?.combat?.hostileIds.includes(snapshot.id)),
			locationBefore: input.previousLocationId,
			locationAfter: story.currentLocationId,
			spent: scene.budget.spent,
			modelExitReason: input.response.sceneUpdate?.exitReason,
		});

		if (exit.exit) {
			combatExited = true;
			scene = { ...scene, status: 'closed', exitReason: exit.exitReason, combat: undefined };
		} else {
			const advanced = advanceCombatRound({
				combat: scene.combat,
				hostiles: hostileSnapshots.filter((snapshot) => scene?.combat?.hostileIds.includes(snapshot.id)),
				spent: scene.budget.spent,
			});
			if (advanced.closed) {
				combatExited = true;
				scene = { ...scene, status: 'closed', exitReason: advanced.exitReason, combat: undefined };
			} else {
				scene = { ...scene, combat: advanced.combat };
			}
		}
	} else {
		const entry = shouldEnterCombat({
			sceneKind: input.response.sceneUpdate?.kind,
			updatedCharacters: input.response.stateUpdates?.updatedCharacters,
			hpBefore: input.hpBefore,
			hpAfter: captureHpSnapshot(story),
			playerId,
		});

		if (entry.enter) {
			combatEntered = true;
			const hostileIds = onStage.filter((character) => character.state === 'fighting').map((character) => character.id);
			const sceneId = scene?.id ?? generate();
			const base =
				scene && scene.kind === 'combat'
					? scene
					: createScene({
							id: sceneId,
							kind: 'combat',
							objective: input.response.sceneUpdate?.objective ?? '',
							locationId: story.currentLocationId,
							participantIds: onStage.map((character) => character.id),
							turnCount,
							previousRefusals: scene?.refusals,
						});
			scene = {
				...base,
				kind: 'combat',
				// A cena mudou de tipo sem fechar: limites de combate, `spent` preservado.
				budget: retargetSceneBudget(scene?.budget ?? base.budget, 'combat'),
				combat: createCombatState({
					sceneId,
					hostileIds: hostileIds.length > 0 ? hostileIds : onStage.map((character) => character.id),
					allyIds: [],
					hostiles: hostileSnapshots,
					stakes: input.response.sceneUpdate?.stakes,
					victoryConditions: input.response.sceneUpdate?.victoryConditions,
					defeatCondition: input.response.sceneUpdate?.defeatCondition,
				}),
			};
		}
	}

	// A linha que conserta B5: fora de combate, ninguém continua `'fighting'`.
	const stillFighting = !(scene?.kind === 'combat' && scene.combat);
	if (stillFighting) {
		const released = releaseCombatants(Object.values(characters));
		characters = released.reduce<Record<string, Character>>((acc, character) => {
			acc[character.id] = character;
			return acc;
		}, {});
	}

	// ------------------------------------------------------------------
	// 4a — S7: escreve o snapshot na SAÍDA. Uma escrita por saída.
	// ------------------------------------------------------------------
	let capturedSnapshot: LocationSnapshot | undefined;
	if (locationChanged) {
		const previousLocation = story.locations?.[input.previousLocationId];
		const lastGrid = [...(story.gridSnapshots || [])]
			.reverse()
			.find((snapshot) => snapshot.locationId === input.previousLocationId);
		const placements: NpcPlacement[] = (lastGrid?.characterPositions || [])
			.filter((position) => !position.isPlayer && characters[position.characterId])
			.map((position) => ({
				characterId: position.characterId,
				position: position.position,
				state: characters[position.characterId].state,
				whereNext: npcSocial[position.characterId]?.whereNext,
			}));

		capturedSnapshot = captureLocationSnapshot({
			gameId: story.id,
			locationId: input.previousLocationId,
			turnCount,
			canonicalDescription: previousLocation?.description || '',
			elements: lastGrid?.elements,
			npcPlacements: placements,
			newPlayerChanges: input.response.locationUpdate?.playerChanges,
			danger: input.response.locationUpdate?.danger,
			previous: locationSnapshots[input.previousLocationId],
		});
		locationSnapshots[input.previousLocationId] = capturedSnapshot;
	}

	// ------------------------------------------------------------------
	// 4b — S7: a DERIVA, ao reentrar num local já visitado.
	//      Ela roda ANTES da regeneração de paciência de 4c. Não inverta.
	// ------------------------------------------------------------------
	let drift: DriftResult | undefined;
	let rebuiltGrid: GridSnapshot | undefined;
	if (locationChanged) {
		const known = locationSnapshots[story.currentLocationId];
		if (known) {
			drift = applyDrift(known, { turnCount, characters, npcSocial });
			locationSnapshots[story.currentLocationId] = drift.snapshot;

			const playerPosition = (story.gridSnapshots || [])
				.slice()
				.reverse()
				.find((snapshot) => snapshot.locationId === story.currentLocationId)
				?.characterPositions.find((position) => position.isPlayer)?.position;

			rebuiltGrid = buildGridSnapshotFromLocation(drift.snapshot, {
				gameId: story.id,
				atMessageNumber: story.messages.length,
				locationName: story.locations?.[story.currentLocationId]?.name || '',
				characters,
				playerCharacterId: playerId,
				playerPosition: playerPosition ?? { x: 5, y: 5 },
				timestamp: now,
				generateId: generate,
			});
			// A economia nomeada de S7: a reentrada não paga LLM de grid.
			skippedCalls.push('updateGridPositions');

			// A deriva marcou quem foi embora: o estado vivo acompanha.
			drift.departed.forEach((placement) => {
				const character = characters[placement.characterId];
				if (character && character.locationId === story.currentLocationId) {
					characters[placement.characterId] = { ...character, locationId: '' };
				}
			});
		}
	}

	// ------------------------------------------------------------------
	// 4c — S1: abrir a cena. SÓ AGORA a regeneração por ausência roda.
	// ------------------------------------------------------------------
	const stageIds = Object.values(characters)
		.filter((character) => character.id !== playerId && character.locationId === story.currentLocationId)
		.map((character) => character.id);

	// Todo NPC no palco precisa de bateria antes de o motor poder cobrá-la.
	//
	// O papel e o desejo saem do MOTOR (`inferSocialRole` / `wantForRole`, S1).
	// Antes todo mundo entrava `bystander` com `want: ''` — um `confidant` recebia
	// paciência 4 no lugar de 8, e §5.1 diz que sem `want` o NPC não fala.
	stageIds.forEach((id) => {
		if (npcSocial[id]) return;
		const character = characters[id];
		if (!character) return;
		const bond = bondToPlayer(bonds, id, playerId);
		const role = inferSocialRole(character, scene, { bond });
		npcSocial[id] = createNpcSocialState({
			characterId: id,
			role,
			want: wantForRole(role),
			turnCount,
			bond,
		});
	});

	if (locationChanged) {
		const opened = openSceneSocial({
			states: npcSocial,
			participantIds: stageIds,
			turnCount,
			affection: affectionMap(bonds, stageIds, playerId),
		});
		npcSocial = opened.states;
	}

	// ------------------------------------------------------------------
	// 4d — S1: o custo do turno.
	// ------------------------------------------------------------------
	// O turno SEGUINTE ao `leaving`: quem zerou no turno passado sai agora.
	const departedIds: string[] = [];
	Object.values(npcSocial).forEach((state) => {
		if (state.status !== 'leaving') return;
		if (!stageIds.includes(state.characterId)) return;
		const departure = resolveDeparture({
			state,
			affection: bondToPlayer(bonds, state.characterId, playerId)?.affection,
		});
		npcSocial[state.characterId] = departure.state;
		departedIds.push(state.characterId);
		const character = characters[state.characterId];
		if (character) {
			characters[state.characterId] = {
				...character,
				state: departure.characterState,
				...(departure.staysOnStage ? {} : { locationId: '' }),
			};
		}
	});

	const social = applySocialTurn({
		states: npcSocial,
		updates: input.response.socialUpdates,
		turnCount,
		onStageIds: stageIds,
		affection: affectionMap(bonds, stageIds, playerId),
	});
	npcSocial = social.states;

	// ------------------------------------------------------------------
	// 5 — S5: memória. UMA manutenção por turno; ela devolve `autoBrokenIds`.
	// ------------------------------------------------------------------
	const ingested = ingestEmissions(memories, input.response.memories, {
		gameId: story.id,
		currentTurn: turnCount,
		locationId: story.currentLocationId,
		generateId: generate,
	});
	memories = ingested.memories;
	memories = resolveMemories(memories, input.response.resolvedMemoryIds || [], turnCount);
	memories = breakMemories(memories, input.response.brokenMemoryIds || [], turnCount);

	const maintenance = runMemoryMaintenance(memories, turnCount, { gameId: story.id, generateId: generate });
	memories = maintenance.memories;

	// ------------------------------------------------------------------
	// 6 — S6: vínculos, com UM `ledger` por turno.
	//     É o que torna o livro-caixa único verdadeiro: os deltas do motor
	//     (promessa vencida) e os rótulos do modelo passam pelo MESMO teto.
	// ------------------------------------------------------------------
	const ledger: BondTurnLedger = createBondLedger();
	const modelEvents: BondEventInput[] = (input.response.bondEvents || []).map((event) => ({
		...event,
		origin: 'model' as const,
	}));

	// A promessa que venceu sozinha é evento do MOTOR, não do modelo.
	const brokenNow = new Set([...(input.response.brokenMemoryIds || []), ...maintenance.autoBrokenIds]);
	const engineEvents: BondEventInput[] = [];
	memories.forEach((memory) => {
		if (!brokenNow.has(memory.id)) return;
		memory.participantIds
			.filter((participantId) => participantId !== playerId && characters[participantId])
			.forEach((participantId) => {
				engineEvents.push({ targetId: participantId, kind: 'broke_promise', origin: 'engine' });
			});
	});

	const bondStep = applyBondStep({
		bonds,
		subjectId: playerId,
		turnCount,
		events: [...modelEvents, ...engineEvents],
		ledger,
	});
	bonds = bondStep.bonds;

	const decayed = decayBonds(bonds, turnCount);
	bonds = pruneNpcEdges(decayed.bonds, playerId);

	// Mudou de faixa ⇒ `patienceMax` é recalculado e a DIFERENÇA entra na
	// paciência corrente. Nunca restauração: um presente não zera o custo das
	// perguntas anteriores.
	const patienceMaxChanges: { characterId: string; delta: number }[] = [];
	[...bondStep.bandChanges, ...decayed.bandChanges].forEach((change) => {
		// A aresta é NPC→jogador: quem sente é `fromId`.
		if (change.toId !== playerId) return;
		const state = npcSocial[change.fromId];
		if (!state) return;
		const applied = applyBandChangeToPatience(state, bondToPlayer(bonds, change.fromId, playerId));
		npcSocial[change.fromId] = applied.state;
		if (applied.delta !== 0) patienceMaxChanges.push({ characterId: change.fromId, delta: applied.delta });
	});

	// ------------------------------------------------------------------
	// 4e — o relógio de paciência reprojeta a bateria DEPOIS de tudo que a move.
	// ------------------------------------------------------------------
	if (scene) {
		let clocks: StoryClock[] = [...scene.clocks];
		stageIds.forEach((id) => {
			const state = npcSocial[id];
			if (!state) return;
			const existingIndex = clocks.findIndex((clock) => clock.id === state.patienceClockId);
			if (existingIndex >= 0) {
				clocks[existingIndex] = syncPatienceClock(clocks[existingIndex], state.patience, state.patienceMax);
				return;
			}
			const clockId = generate();
			clocks.push(
				createPatienceClock({
					id: clockId,
					npcName: characters[id]?.name || id,
					turnCount,
					patience: state.patience,
					patienceMax: state.patienceMax,
				})
			);
			npcSocial[id] = { ...state, patienceClockId: clockId };
		});

		// Relógio de cena morre com quem saiu do palco.
		const liveClockIds = new Set(
			stageIds.map((id) => npcSocial[id]?.patienceClockId).filter((id): id is string => Boolean(id))
		);
		clocks = clocks.filter((clock) => liveClockIds.has(clock.id) || clock.id === scene?.npcPatienceClockId);

		const mainNpc = stageIds[0];
		scene = {
			...scene,
			participantIds: stageIds,
			locationId: story.currentLocationId,
			clocks,
			npcWant: mainNpc ? npcSocial[mainNpc]?.want || scene.npcWant : scene.npcWant,
			npcPatienceClockId: mainNpc ? npcSocial[mainNpc]?.patienceClockId : scene.npcPatienceClockId,
			refusals: scene.refusals,
			...(input.response.sceneUpdate?.status ? { status: input.response.sceneUpdate.status } : {}),
		};
	}

	return {
		story: {
			...story,
			characters,
			npcSocial,
			bonds,
			memories,
			locationSnapshots,
			...(scene ? { scene } : {}),
		},
		capturedSnapshot,
		drift,
		rebuiltGrid,
		skipsGridLlmCall: Boolean(rebuiltGrid),
		leavingIds: social.leavingIds,
		departedIds,
		autoBrokenIds: maintenance.autoBrokenIds,
		patienceMaxChanges,
		combatEntered,
		combatExited,
		skippedCalls,
	};
}
