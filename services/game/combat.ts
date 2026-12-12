/**
 * @fileoverview S2 — cadência de batalha. MOTOR PURO.
 *
 * Combate é uma cena `kind: 'combat'` com `softLimit 5` / `hardLimit 8`. O que
 * este arquivo resolve são as três coisas que a doutrina deixou em aberto: **quem
 * responde**, **o que faz a pressão subir** e **como o motor sabe que entrou e
 * saiu** — mais a linha que conserta B5: ao sair, todo sobrevivente volta a
 * `'idle'`.
 *
 * Pontos que não podem ser afrouxados:
 *
 * - `escalation = min(6, round − 1)`, inteiro, escrito só pelo motor.
 * - A assimetria da trilha é calibrada: o bônus BOM sobe cedo (a luta precisa
 *   poder acabar), o RUIM sobe tarde (arrastar é que é punido). Não some um passo
 *   de degrau de S3 em cima — ver a nota de S3.2.
 * - `stakes`, `victoryConditions` e `defeatCondition` são **obrigatórios e nunca
 *   `undefined`**: 3 dos 4 gatilhos de entrada são do motor, então o padrão do
 *   motor tem que existir no instante da criação, senão o bloco `<combat>`
 *   imprimiria `undefined` num combate que começou porque um `hp` caiu (T2.1).
 * - Derrota padrão **não é morte**.
 */

import type { Character, CombatStake, CombatState, SceneBudget, SceneExitReason, StoryClock } from '../../types';
import { clamp } from './math';
import { sceneBudgetFor, sceneBudgetLimits } from './scene';

// ============================================================================
// Constantes
// ============================================================================

/**
 * 5/8 são a LINHA `combat` da tabela de §2.3, não números deste módulo. Escritos
 * aqui à mão, eles seriam a segunda cópia da mesma regra — e foi essa cópia,
 * publicada como `createCombatBudget()`, que acabou virando o orçamento de TODA
 * cena, inclusive as de diálogo. A tabela mora em `scene.ts`.
 */
export const COMBAT_SOFT_LIMIT = sceneBudgetLimits('combat').softLimit;
export const COMBAT_HARD_LIMIT = sceneBudgetLimits('combat').hardLimit;
export const MAX_ESCALATION = 6;

/** A partir daqui um SEGUNDO inimigo age por rodada. */
export const SECOND_RESPONDENT_AT = 3;

/** Hostil abaixo disto (com `escalation >= 3`) entra em `broken`. */
export const BROKEN_HP_RATIO = 0.3;

/** Na batida de decisão são 3 opções, e as 3 são saídas. */
export const DECISION_BEAT_OPTIONS = 3;
export const DEFAULT_OPTIONS = 5;

/** Tetos de chance DENTRO de combate. */
export const COMBAT_GOOD_CAP = 60;
export const COMBAT_BAD_CAP = 60;
export const COMBAT_SUM_CAP = 85;

/** O relógio obrigatório da abertura: reforços ou fuga. [GUIDELINES §4.2] */
export const COMBAT_CLOCK_SEGMENTS = 4;

/** `position` e `time` são as duas apostas sempre verdadeiras numa briga. */
export const DEFAULT_STAKES: readonly [CombatStake, CombatStake] = ['position', 'time'];

/**
 * As cinco apostas válidas de `CombatStake` (§S2.2), como lista de runtime: o modelo
 * responde `json_object` sem schema imposto (§0.4), então o valor declarado precisa
 * ser verificado aqui — o tipo não sobrevive ao parse da resposta.
 */
const COMBAT_STAKE_VALUES: readonly CombatStake[] = ['position', 'resource', 'time', 'bond', 'objective'];

export interface CombatDefaultLabels {
	victoryConditions: [string, string];
	defeatCondition: string;
	clockName: string;
	clockPayoff: string;
}

/** Padrões do motor, no idioma da história. Sobrescritos pelo modelo na rodada 1. */
export const DEFAULT_COMBAT_LABELS: CombatDefaultLabels = {
	victoryConditions: ['o inimigo para de lutar', 'você sai do alcance dele'],
	defeatCondition: 'você é capturado, desarmado ou obrigado a recuar',
	clockName: 'reforços chegam',
	clockPayoff: 'mais inimigos entram na cena e a saída fica mais cara',
};

// ============================================================================
// Escalada
// ============================================================================

/** `escalation = min(6, round − 1)`. Rodada é 1-based. */
export function escalationForRound(round: number): number {
	return clamp(Math.min(MAX_ESCALATION, round - 1), 0, MAX_ESCALATION);
}

export interface EscalationChanceModifier {
	good: number;
	bad: number;
}

/** A trilha de escalada de S2.2(b). Assimétrica de propósito. */
export const ESCALATION_MODIFIERS: readonly EscalationChanceModifier[] = [
	{ good: 0, bad: 0 }, // 0 — rodada 1
	{ good: 5, bad: 0 }, // 1
	{ good: 5, bad: 0 }, // 2
	{ good: 10, bad: 5 }, // 3
	{ good: 10, bad: 5 }, // 4
	{ good: 10, bad: 10 }, // 5
	{ good: 10, bad: 15 }, // 6
];

export function escalationModifier(escalation: number): EscalationChanceModifier {
	const index = clamp(Math.trunc(escalation), 0, MAX_ESCALATION);
	return ESCALATION_MODIFIERS[index];
}

/**
 * Aplica a escalada às chances derivadas do degrau (S3), **uma única vez por
 * turno**, com os tetos de combate (60 / 60 / 85).
 *
 * Quando a soma passa de 85, o excedente sai primeiro do `badChance`: o piso de
 * neutro é garantido sem apagar o bônus bom, que é o que permite a luta acabar.
 */
export function applyEscalationChances(
	chances: { goodChance: number; badChance: number },
	escalation: number
): { goodChance: number; badChance: number } {
	const modifier = escalationModifier(escalation);
	let good = Math.min(chances.goodChance + modifier.good, COMBAT_GOOD_CAP);
	let bad = Math.min(chances.badChance + modifier.bad, COMBAT_BAD_CAP);
	const excess = good + bad - COMBAT_SUM_CAP;
	if (excess > 0) {
		const fromBad = Math.min(bad, excess);
		bad -= fromBad;
		good -= excess - fromBad;
	}
	return { goodChance: Math.max(0, good), badChance: Math.max(0, bad) };
}

/** `escalation 6`: a batida de decisão. 3 opções, e as 3 são saídas. */
export function isDecisionBeat(escalation: number): boolean {
	return escalation >= MAX_ESCALATION;
}

export function optionCountForCombat(escalation: number): number {
	return isDecisionBeat(escalation) ? DECISION_BEAT_OPTIONS : DEFAULT_OPTIONS;
}

/** Constante do motor: uma diretiva por degrau, injetada no bloco `<combat>`. */
export const ESCALATION_DIRECTIVES: readonly string[] = [
	'Opening round. Establish the geometry: who is where, and what the player is standing next to.',
	'The enemy has the initiative this round: they move BEFORE you narrate the player result.',
	'The enemy has the initiative this round: they move BEFORE you narrate the player result.',
	'Two enemies act. The fight is now costing the player something other than HP — spend one of the declared stakes.',
	'Two enemies act. The fight is now costing the player something other than HP — spend one of the declared stakes.',
	'The threat clock ticks +1 this round on its own. Show it. One concrete sentence, no metaphor.',
	'DECISION BEAT. End the exchange with an explicit fork: keep fighting, get out, or talk. The player gets three options and all three are exits.',
];

export function escalationDirective(escalation: number): string {
	return ESCALATION_DIRECTIVES[clamp(Math.trunc(escalation), 0, MAX_ESCALATION)];
}

// ============================================================================
// Quem responde
// ============================================================================

/** O que o motor precisa saber de cada hostil para escolher o respondente. */
export interface CombatantSnapshot {
	id: string;
	hp: number;
	maxHp: number;
	/** Distância Manhattan até o jogador. */
	distance: number;
	state?: Character['state'];
}

/** Em pé = hp acima de 0 e nem inconsciente nem morto. */
export function isStanding(combatant: CombatantSnapshot): boolean {
	if (combatant.hp <= 0) return false;
	return combatant.state !== 'dead' && combatant.state !== 'unconscious';
}

function pickByProximity(candidates: readonly CombatantSnapshot[]): CombatantSnapshot | undefined {
	const standing = candidates.filter(isStanding);
	if (standing.length === 0) return undefined;
	return [...standing].sort((a, b) => {
		if (a.distance !== b.distance) return a.distance - b.distance;
		if (a.hp !== b.hp) return a.hp - b.hp;
		return a.id < b.id ? -1 : 1;
	})[0];
}

export interface RespondentChoice {
	respondentId?: string;
	secondRespondentId?: string;
}

/**
 * Ordem de reação determinística (S2.2(a)):
 * 1. o inimigo que o jogador acabou de atingir, se ainda estiver em pé;
 * 2. senão, o de menor distância Manhattan;
 * 3. desempate: menor `hp` (quem está ferido morde);
 * 4. desempate: `id` lexicograficamente menor — determinismo total.
 *
 * O segundo respondente só existe a partir de `escalation >= 3` e usa a MESMA
 * regra, excluindo o primeiro.
 */
export function chooseRespondents(params: {
	hostiles: readonly CombatantSnapshot[];
	escalation: number;
	lastHitId?: string;
}): RespondentChoice {
	const { hostiles, escalation, lastHitId } = params;
	const lastHit = lastHitId ? hostiles.find((hostile) => hostile.id === lastHitId) : undefined;
	const first = lastHit && isStanding(lastHit) ? lastHit : pickByProximity(hostiles);
	if (!first) return {};
	if (escalation < SECOND_RESPONDENT_AT) return { respondentId: first.id };
	const second = pickByProximity(hostiles.filter((hostile) => hostile.id !== first.id));
	return { respondentId: first.id, secondRespondentId: second?.id };
}

/**
 * Moral (S2.2(e)): `hp / maxHp <= 0.30` **e** `escalation >= 3`. Quem entra em
 * `broken` foge, se rende ou pede trégua NESTE turno; ao fim do turno vira
 * `'idle'` e sai de `participantIds`. Nenhum valor novo entra no enum de
 * `Character.state` — `'fleeing'` não existe e não é criado.
 */
export function computeBroken(params: { hostiles: readonly CombatantSnapshot[]; escalation: number }): string[] {
	if (params.escalation < SECOND_RESPONDENT_AT) return [];
	return params.hostiles
		.filter((hostile) => isStanding(hostile) && hostile.maxHp > 0 && hostile.hp / hostile.maxHp <= BROKEN_HP_RATIO)
		.map((hostile) => hostile.id);
}

// ============================================================================
// Entrar em combate
// ============================================================================

export type CombatEntryTrigger =
	'model_scene_kind' | 'character_fighting' | 'npc_hp_dropped' | 'player_hp_dropped_nearby';

export interface CombatEntryInput {
	/** `sceneUpdate.kind` devolvido pelo modelo. */
	sceneKind?: string;
	/** `stateUpdates.updatedCharacters` devolvido pelo modelo. */
	updatedCharacters?: readonly Partial<Character>[];
	/** `hp` de cada personagem ANTES deste turno. */
	hpBefore?: Record<string, number>;
	/** `hp` de cada personagem DEPOIS deste turno. */
	hpAfter?: Record<string, number>;
	playerId?: string;
	/** Distância Manhattan de cada NPC até o jogador. */
	distances?: Record<string, number>;
}

export interface CombatEntryResult {
	enter: boolean;
	trigger?: CombatEntryTrigger;
}

/** Distância a partir da qual um NPC "está em cima" do jogador. */
export const MELEE_DISTANCE = 2;

/**
 * O Mestre não sabe que entrou em combate — **o motor decide**, depois do turno,
 * por gatilho verificável. Três dos quatro nem passam pelo modelo.
 */
export function shouldEnterCombat(input: CombatEntryInput): CombatEntryResult {
	if (input.sceneKind === 'combat') return { enter: true, trigger: 'model_scene_kind' };

	for (const character of input.updatedCharacters ?? []) {
		if (character.state === 'fighting') return { enter: true, trigger: 'character_fighting' };
	}

	const before = input.hpBefore ?? {};
	const after = input.hpAfter ?? {};
	for (const id of Object.keys(after)) {
		if (id === input.playerId) continue;
		const previous = before[id];
		if (previous !== undefined && after[id] < previous) return { enter: true, trigger: 'npc_hp_dropped' };
	}

	if (input.playerId) {
		const playerBefore = before[input.playerId];
		const playerAfter = after[input.playerId];
		if (playerBefore !== undefined && playerAfter !== undefined && playerAfter < playerBefore) {
			const distances = input.distances ?? {};
			const nearby = Object.keys(distances).some((id) => id !== input.playerId && distances[id] <= MELEE_DISTANCE);
			if (nearby) return { enter: true, trigger: 'player_hp_dropped_nearby' };
		}
	}

	return { enter: false };
}

export interface CreateCombatStateParams {
	sceneId: string;
	hostileIds: readonly string[];
	allyIds?: readonly string[];
	round?: number;
	lastHitId?: string;
	hostiles?: readonly CombatantSnapshot[];
	/** Só a rodada 1 aceita declaração do modelo; ausência mantém os padrões. */
	stakes?: [CombatStake, CombatStake];
	victoryConditions?: [string, string];
	defeatCondition?: string;
	labels?: Partial<CombatDefaultLabels>;
}

/** Declaração de texto só vale se for string com conteúdo — whitespace é declaração ausente. */
function declaredText(value: unknown): string | undefined {
	if (typeof value !== 'string' || value.trim().length === 0) return undefined;
	return value;
}

/** Aposta declarada só vale se estiver no enum de `CombatStake`; eixo inventado é declaração inválida. */
function declaredStake(value: unknown): CombatStake | undefined {
	return COMBAT_STAKE_VALUES.find((stake) => stake === value);
}

/**
 * Repara uma declaração de DOIS slots vinda do modelo.
 *
 * O contrato de `CombatState` promete as duas entradas obrigatórias e nunca
 * `undefined` (`types.ts` L1042-1073), porque o bloco `<combat>` de §S2.5 interpola
 * `STAKES: ${stakeA} and ${stakeB}` / `WIN IF: ${victoryA} — or — ${victoryB}` sem
 * guarda. Slots utilizáveis são preservados **como vieram** (valor válido não é
 * normalizado); slot ausente (array curto), vazio, whitespace ou de tipo inválido cai
 * no padrão do motor. A corrupção chega em runtime porque a resposta do Mestre é
 * `response_format: json_object`, sem JSON Schema (§0.4).
 */
function repairDeclarations<T>(
	declared: unknown,
	fallback: readonly [T, T],
	accept: (value: unknown) => T | undefined
): [T, T] {
	const slots: readonly unknown[] = Array.isArray(declared) ? declared : [];
	return [accept(slots[0]) ?? fallback[0], accept(slots[1]) ?? fallback[1]];
}

/**
 * Cria o `CombatState` **já com apostas e condições preenchidas**. O motor jamais
 * bloqueia a abertura de um combate esperando uma declaração do modelo: sem
 * padrão não existiria `CombatState` legal num combate aberto por queda de `hp`.
 */
export function createCombatState(params: CreateCombatStateParams): CombatState {
	const labels = { ...DEFAULT_COMBAT_LABELS, ...params.labels };
	const round = params.round ?? 1;
	const escalation = escalationForRound(round);
	const hostiles = params.hostiles ?? [];
	const { respondentId, secondRespondentId } = chooseRespondents({
		hostiles,
		escalation,
		lastHitId: params.lastHitId,
	});

	const stakes = repairDeclarations(params.stakes, DEFAULT_STAKES, declaredStake);
	const victoryConditions = repairDeclarations(params.victoryConditions, labels.victoryConditions, declaredText);
	const defeatCondition = declaredText(params.defeatCondition) ?? labels.defeatCondition;

	return {
		sceneId: params.sceneId,
		round,
		escalation,
		hostileIds: [...params.hostileIds],
		allyIds: [...(params.allyIds ?? [])],
		respondentId,
		secondRespondentId,
		broken: computeBroken({ hostiles, escalation }),
		stakes,
		victoryConditions,
		defeatCondition,
	};
}

/** O relógio obrigatório de 4 segmentos da abertura. O `id` vem de fora. */
export function createCombatClock(params: {
	id: string;
	turnCount: number;
	labels?: Partial<CombatDefaultLabels>;
}): StoryClock {
	const labels = { ...DEFAULT_COMBAT_LABELS, ...params.labels };
	return {
		id: params.id,
		name: labels.clockName,
		filled: 0,
		segments: COMBAT_CLOCK_SEGMENTS,
		hidden: false,
		createdTurn: params.turnCount,
		payoff: labels.clockPayoff,
	};
}

/**
 * O orçamento de uma cena de combate. Atalho de `sceneBudgetFor('combat')`, que
 * é onde a tabela de [GUIDELINES §2.3] mora.
 *
 * Ele NÃO serve de padrão para cena nenhuma: uma cena de diálogo criada com este
 * orçamento recebe 5/8 no lugar de 4/6 e adia `SCENE PRESSURE: closing` do turno
 * 4 para o 5 e o corte forçado do 6 para o 8.
 */
export function createCombatBudget(): SceneBudget {
	return sceneBudgetFor('combat');
}

// ============================================================================
// Rodada a rodada
// ============================================================================

export interface AdvanceRoundInput {
	combat: CombatState;
	hostiles: readonly CombatantSnapshot[];
	lastHitId?: string;
	/** `SceneBudget.spent` DEPOIS do turno que acabou. */
	spent?: number;
}

export interface AdvanceRoundResult {
	combat: CombatState;
	/** `true` quando o `hardLimit` fechou a luta: não existe 9ª rodada. */
	closed: boolean;
	exitReason?: SceneExitReason;
}

/**
 * Início de rodada: `round++`, `escalation = min(6, round − 1)`, escolhe os
 * respondentes e recalcula `broken`.
 *
 * O `hardLimit` de 8 é rede, não sugestão: com `spent >= 8` a rodada seguinte
 * **não abre** e a cena fecha com `budget_exhausted` (T2.5).
 */
export function advanceCombatRound(input: AdvanceRoundInput): AdvanceRoundResult {
	const spent = input.spent ?? input.combat.round;
	if (spent >= COMBAT_HARD_LIMIT) {
		return { combat: input.combat, closed: true, exitReason: 'budget_exhausted' };
	}

	const round = input.combat.round + 1;
	const escalation = escalationForRound(round);
	const { respondentId, secondRespondentId } = chooseRespondents({
		hostiles: input.hostiles,
		escalation,
		lastHitId: input.lastHitId,
	});

	return {
		combat: {
			...input.combat,
			round,
			escalation,
			respondentId,
			secondRespondentId,
			broken: computeBroken({ hostiles: input.hostiles, escalation }),
		},
		closed: false,
	};
}

// ============================================================================
// Sair do combate
// ============================================================================

export type CombatExitTrigger =
	'nobody_fighting' | 'all_hostiles_down' | 'location_changed' | 'budget_exhausted' | 'model_exit';

export interface CombatExitInput {
	/** Todos os personagens no palco, com `state` corrente. */
	onStage?: readonly Pick<Character, 'id' | 'state'>[];
	hostiles?: readonly CombatantSnapshot[];
	/** `currentLocationId` antes e depois do turno. */
	locationBefore?: string;
	locationAfter?: string;
	spent?: number;
	/** `sceneUpdate.exitReason` devolvido pelo modelo (trégua, rendição, fuga). */
	modelExitReason?: SceneExitReason;
}

export interface CombatExitResult {
	exit: boolean;
	trigger?: CombatExitTrigger;
	exitReason?: SceneExitReason;
}

/** Está fora de combate: hp no chão, inconsciente ou morto. */
function isDown(combatant: CombatantSnapshot): boolean {
	return !isStanding(combatant);
}

export function shouldExitCombat(input: CombatExitInput): CombatExitResult {
	if ((input.spent ?? 0) >= COMBAT_HARD_LIMIT) {
		return { exit: true, trigger: 'budget_exhausted', exitReason: 'budget_exhausted' };
	}
	if (input.modelExitReason) {
		return { exit: true, trigger: 'model_exit', exitReason: input.modelExitReason };
	}
	if (
		input.locationBefore !== undefined &&
		input.locationAfter !== undefined &&
		input.locationBefore !== input.locationAfter
	) {
		return { exit: true, trigger: 'location_changed', exitReason: 'location_changed' };
	}
	const hostiles = input.hostiles ?? [];
	if (hostiles.length > 0 && hostiles.every(isDown)) {
		return { exit: true, trigger: 'all_hostiles_down', exitReason: 'objective_met' };
	}
	const onStage = input.onStage ?? [];
	if (onStage.length > 0 && onStage.every((character) => character.state !== 'fighting')) {
		return { exit: true, trigger: 'nobody_fighting', exitReason: 'objective_met' };
	}
	return { exit: false };
}

/**
 * A linha que conserta B5: **ao sair, todo sobrevivente volta a `'idle'`**.
 * Um NPC que lutou uma vez ficava `'fighting'` para sempre no prompt.
 * Mortos e inconscientes não se levantam — o estado deles é preservado.
 */
export function releaseCombatants<T extends Pick<Character, 'id' | 'state'>>(characters: readonly T[]): T[] {
	return characters.map((character) => {
		if (character.state === 'dead' || character.state === 'unconscious') return character;
		if (character.state === 'idle') return character;
		return { ...character, state: 'idle' } as T;
	});
}
