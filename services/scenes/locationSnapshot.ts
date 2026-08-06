/**
 * @fileoverview S7 — cache de cenário visitado: escrita, reconciliação e deriva.
 *
 * Um `LocationSnapshot` é UM por local, sobrescrito na saída. Não é histórico —
 * histórico é `GridSnapshot`, que é por mensagem. Ele existe para re-hidratar um
 * local sem regerar imagem, grid nem descrição: −1 chamada de LLM por reentrada.
 *
 * Um snapshot **não guarda imagem**: `backgroundImage` continua em `Location` e já
 * é cacheado. São ~5 KB por local. O peso do sistema está na FREQUÊNCIA de
 * escrita, e é por isso que `saveGameMeta` precisa descartar a coleção inteira.
 *
 * @module services/scenes/locationSnapshot
 */

import {
	Character,
	DriftType,
	ElementState,
	GridCharacterPosition,
	GridElement,
	GridPosition,
	GridSnapshot,
	LocationDanger,
	LocationSnapshot,
	NpcPlacement,
	NpcSocialState,
	TimeOfDay,
} from '../../types';

/** Abaixo disto, nada muda além do passo 0. "Você acabou de sair daqui." */
export const DRIFT_WITHDRAWN_TURNS = 5;
/** A partir daqui, `timeOfDay` avança um passo. */
export const DRIFT_TIME_TURNS = 15;
/** A partir daqui, e só aqui, o Mestre ganha UMA vaga de fato novo. */
export const DRIFT_NEW_FACT_TURNS = 40;
/** Teto de marcas do jogador guardadas por local. */
export const MAX_PLAYER_CHANGES = 6;
/** O ciclo do dia, na ordem em que a deriva o percorre. */
export const TIME_OF_DAY_CYCLE: TimeOfDay[] = ['dawn', 'day', 'dusk', 'night'];
/** Os únicos tipos de fato novo que a deriva concede. */
export const ALLOWED_DRIFT_TYPES: DriftType[] = ['occupant', 'repair', 'notice'];

/** Estados vivos que impedem um NPC de ser reconstruído de pé numa sala. */
const DOWNED_STATES: ReadonlySet<Character['state']> = new Set<Character['state']>(['dead', 'unconscious']);

/** Por que um placement do snapshot foi descartado pelo passo 0. */
export type DropReason = 'missing' | 'moved' | 'downed';

export interface DroppedPlacement {
	placement: NpcPlacement;
	reason: DropReason;
}

export interface ReconcileResult {
	/** Os placements que o estado vivo NÃO contradiz. */
	placements: NpcPlacement[];
	/** O que foi descartado e por quê. Útil para log e para teste. */
	dropped: DroppedPlacement[];
	/** Marcas acrescentadas pelo passo 0 (corpo deixado no local). */
	addedPlayerChanges: string[];
}

const defaultCorpseLine = (name: string): string => `${name} morreu aqui.`;

/**
 * **Passo 0 da deriva. Roda em TODO `elapsed`, inclusive 0.**
 *
 * O snapshot é uma cópia congelada; a autoridade sobre onde um personagem está
 * HOJE é `Character.locationId` e `Character.state`. Antes de qualquer regra de
 * `elapsed`, todo placement que o estado vivo contradiz é descartado:
 *
 *   a) o personagem não existe mais em `characters`;
 *   b) `characters[id].locationId` não é mais este local;
 *   c) `characters[id].state` é `dead` ou `unconscious`.
 *
 * Sem isto o cenário fica concreto e ruim: Bram está na taverna no snapshot, o
 * jogador o encontra na floresta e o mata, volta à taverna com `elapsed = 3` ⇒
 * deriva zero ⇒ o grid é reconstruído do snapshot e **põe Bram morto de pé na
 * sala**. A tabela de `elapsed` só remove `withdrawn`, e só a partir de 5, então
 * ela nunca pegaria este caso. `elapsed < 5` significa "o ambiente não mudou", não
 * "os fatos não mudaram".
 *
 * Em (c), quando a morte aconteceu NESTE local, o motor acrescenta uma linha a
 * `playerChanges` em vez de simplesmente sumir com o corpo.
 */
export function reconcilePlacements(
	snapshot: LocationSnapshot,
	characters: Record<string, Character> | undefined,
	options: { formatCorpseChange?: (name: string) => string } = {}
): ReconcileResult {
	const placements: NpcPlacement[] = [];
	const dropped: DroppedPlacement[] = [];
	const addedPlayerChanges: string[] = [];
	const corpseLine = options.formatCorpseChange || defaultCorpseLine;

	for (const placement of snapshot.npcPlacements || []) {
		const character = characters?.[placement.characterId];

		// (a) personagem apagado
		if (!character) {
			dropped.push({ placement, reason: 'missing' });
			continue;
		}

		// (c) antes de (b): um morto NESTE local vira marca, não some calado.
		if (DOWNED_STATES.has(character.state)) {
			if (character.state === 'dead' && character.locationId === snapshot.locationId) {
				addedPlayerChanges.push(corpseLine(character.name));
			}
			dropped.push({ placement, reason: 'downed' });
			continue;
		}

		// (b) ele está noutro lugar
		if (character.locationId !== snapshot.locationId) {
			dropped.push({ placement, reason: 'moved' });
			continue;
		}

		// O estado vivo também corrige o estado congelado do placement.
		placements.push(placement.state === character.state ? placement : { ...placement, state: character.state });
	}

	return { placements, dropped, addedPlayerChanges };
}

/** Avança o relógio do dia UM passo. */
export const advanceTimeOfDay = (current: TimeOfDay): TimeOfDay => {
	const index = TIME_OF_DAY_CYCLE.indexOf(current);
	return TIME_OF_DAY_CYCLE[(index < 0 ? 0 : index + 1) % TIME_OF_DAY_CYCLE.length];
};

/** O que a re-hidratação apurou, e que o bloco `<revisit>` consome. */
export interface DriftResult {
	/** O snapshot já reconciliado e derivado. Não foi persistido — é a visão do turno. */
	snapshot: LocationSnapshot;
	/** `turnCount − lastVisitTurn`, nunca negativo. */
	elapsed: number;
	/** Quantos fatos novos o Mestre pode acrescentar. 0 ou 1. */
	driftSlots: number;
	/** Tipos permitidos ao fato novo, quando houver vaga. */
	allowedDriftTypes: DriftType[];
	/** Placements que a deriva marcou como `gone` (saíram por conta própria). */
	departed: NpcPlacement[];
	/** Placements que o passo 0 descartou por contradição com o estado vivo. */
	dropped: DroppedPlacement[];
}

export interface DriftContext {
	turnCount: number;
	characters?: Record<string, Character>;
	/** `GameState.npcSocial` (S1). Só o `status` e o `whereNext` são lidos. */
	npcSocial?: Record<string, NpcSocialState>;
	/** Um `payoff` de `StoryClock` nomeou este local neste turno. */
	clockPayoff?: { danger?: LocationDanger; playerChange?: string };
	formatCorpseChange?: (name: string) => string;
}

const appendChanges = (existing: string[], additions: string[]): string[] => {
	if (additions.length === 0) return existing;
	const merged = [...existing];
	additions.forEach((line) => {
		if (line && !merged.includes(line)) merged.push(line);
	});
	return merged.slice(-MAX_PLAYER_CHANGES);
};

/**
 * A re-hidratação determinística: passo 0 e depois a tabela de `elapsed`.
 *
 * | `elapsed` | o que muda |
 * |---|---|
 * | `< 5`     | nada além do passo 0 |
 * | `5..14`   | NPCs `withdrawn` podem ter ido embora. **`silent` nunca sai** — o guarda no posto e o mercador na loja ficam calados, não vão embora |
 * | `15..39`  | + `timeOfDay` avança UM passo |
 * | `>= 40`   | + UMA vaga de fato novo |
 *
 * Nunca derivam, em nenhum `elapsed`: `elementStates` alterados pelo jogador,
 * `playerChanges` e mortes.
 *
 * **A regeneração de paciência de S1 roda DEPOIS desta função, nunca antes.** Se
 * rodasse antes, ela levaria um NPC de `withdrawn` a `engaged` e a deriva não
 * teria mais ninguém para remover.
 */
export function applyDrift(snapshot: LocationSnapshot, context: DriftContext): DriftResult {
	const elapsed = Math.max(0, (context.turnCount ?? 0) - (snapshot.lastVisitTurn ?? 0));

	const reconciled = reconcilePlacements(snapshot, context.characters, {
		formatCorpseChange: context.formatCorpseChange,
	});

	let placements = reconciled.placements;
	let playerChanges = appendChanges(snapshot.playerChanges || [], reconciled.addedPlayerChanges);
	let timeOfDay = snapshot.timeOfDay;
	let danger = snapshot.danger;
	const departed: NpcPlacement[] = [];

	// 5..14 — quem se fechou pode ter ido embora. 'silent' NUNCA é removido.
	if (elapsed >= DRIFT_WITHDRAWN_TURNS) {
		placements = placements.map((placement) => {
			const social = context.npcSocial?.[placement.characterId];
			if (social?.status !== 'withdrawn') return placement;
			const gonePlacement: NpcPlacement = {
				...placement,
				gone: true,
				whereNext: social.whereNext || placement.whereNext,
			};
			departed.push(gonePlacement);
			return gonePlacement;
		});
	}

	// 15..39 — a única deriva sensorial permitida.
	if (elapsed >= DRIFT_TIME_TURNS) {
		timeOfDay = advanceTimeOfDay(snapshot.timeOfDay);
	}

	// >= 40 — exatamente UMA vaga.
	const driftSlots = elapsed >= DRIFT_NEW_FACT_TURNS ? 1 : 0;

	// Qualquer `elapsed`, se um relógio nomeou este local: forçado.
	if (context.clockPayoff) {
		if (context.clockPayoff.danger) danger = context.clockPayoff.danger;
		if (context.clockPayoff.playerChange) {
			playerChanges = appendChanges(playerChanges, [context.clockPayoff.playerChange]);
		}
	}

	return {
		snapshot: { ...snapshot, npcPlacements: placements, playerChanges, timeOfDay, danger },
		elapsed,
		driftSlots,
		allowedDriftTypes: driftSlots > 0 ? [...ALLOWED_DRIFT_TYPES] : [],
		departed,
		dropped: reconciled.dropped,
	};
}

/** Os placements que continuam FISICAMENTE na sala depois da deriva. */
export const presentPlacements = (snapshot: LocationSnapshot): NpcPlacement[] =>
	(snapshot.npcPlacements || []).filter((placement) => placement.gone !== true);

export interface GridRebuildContext {
	gameId: string;
	atMessageNumber: number;
	locationName: string;
	characters: Record<string, Character>;
	playerCharacterId: string;
	playerPosition: GridPosition;
	timestamp?: number;
	generateId?: () => string;
}

/**
 * Reconstrói o `GridSnapshot` a partir do snapshot de local.
 *
 * O ponto do sistema inteiro está aqui: este caminho substitui
 * `createInitialGridSnapshot` (que inventa uma sala vazia) e dispensa
 * `updateGridPositions` — é a chamada de LLM que S7 economiza por reentrada.
 */
export function buildGridSnapshotFromLocation(snapshot: LocationSnapshot, context: GridRebuildContext): GridSnapshot {
	const characterPositions: GridCharacterPosition[] = [];

	const player = context.characters[context.playerCharacterId];
	if (player) {
		characterPositions.push({
			characterId: player.id,
			characterName: player.name,
			position: context.playerPosition,
			isPlayer: true,
		});
	}

	presentPlacements(snapshot).forEach((placement) => {
		const character = context.characters[placement.characterId];
		if (!character) return;
		characterPositions.push({
			characterId: placement.characterId,
			characterName: character.name,
			position: placement.position,
			isPlayer: false,
		});
	});

	const generate =
		context.generateId ||
		(() =>
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: `grid_${Date.now().toString(36)}`);

	return {
		id: generate(),
		gameId: context.gameId,
		atMessageNumber: context.atMessageNumber,
		timestamp: context.timestamp ?? Date.now(),
		locationId: snapshot.locationId,
		locationName: context.locationName,
		characterPositions,
		elements: snapshot.elements || [],
	};
}

export interface CaptureInput {
	gameId: string;
	locationId: string;
	turnCount: number;
	canonicalDescription: string;
	elements?: GridElement[];
	elementStates?: Record<string, ElementState>;
	npcPlacements?: NpcPlacement[];
	/** Marcas NOVAS deste período. As antigas vêm de `previous`. */
	newPlayerChanges?: string[];
	exits?: { toLocationId: string; label: string }[];
	danger?: LocationDanger;
	timeOfDay?: TimeOfDay;
	/** O snapshot anterior deste local, se houver. É dele que vem `visitCount`. */
	previous?: LocationSnapshot;
}

/**
 * Escreve (ou sobrescreve) o snapshot na SAÍDA do local. Uma escrita por saída,
 * custo zero por turno.
 *
 * `canonicalDescription` só muda por consequência: se já existia uma, ela é
 * preservada a menos que o chamador passe uma nova não vazia. É o que impede o
 * local de ser reinventado com outra mobília a cada volta.
 */
export function captureLocationSnapshot(input: CaptureInput): LocationSnapshot {
	const previous = input.previous;

	return {
		locationId: input.locationId,
		gameId: input.gameId,
		canonicalDescription: (input.canonicalDescription || '').trim() || previous?.canonicalDescription || '',
		elements: input.elements ?? previous?.elements ?? [],
		elementStates: { ...(previous?.elementStates || {}), ...(input.elementStates || {}) },
		// Os placements descrevem quem estava aqui AGORA, na saída. Um placement
		// marcado `gone` numa visita anterior não sobrevive a uma visita nova.
		npcPlacements: input.npcPlacements ?? [],
		playerChanges: appendChanges(previous?.playerChanges || [], input.newPlayerChanges || []),
		exits: input.exits ?? previous?.exits ?? [],
		danger: input.danger ?? previous?.danger ?? 'safe',
		timeOfDay: input.timeOfDay ?? previous?.timeOfDay ?? 'day',
		lastVisitTurn: input.turnCount,
		visitCount: (previous?.visitCount ?? 0) + 1,
	};
}
