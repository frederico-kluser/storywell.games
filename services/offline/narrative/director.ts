/**
 * @fileoverview Diretor narrativo do modo offline — estrutura de 5 atos e 7 beats.
 *
 * O diretor é o freio estrutural da história local: uma LLM pequena tende a
 * esticar diálogo ou combate até a cena virar passeio/desgaste, então o motor
 * impõe uma curva fixa (ato/beat/tensão), **dívidas explícitas** de recompensa e
 * exploração, anti-repetição de modo e uma diretriz curta injetada no
 * micro-prompt. O modelo de prosa emite texto; o diretor decide números —
 * regra de ouro do repositório.
 *
 * Determinismo: nada aqui usa `Date.now()`, `Math.random()` ou rede. O plano do
 * turno é função pura de `NarrativeState` + `NarrativeStepInput`; o estado
 * devolvido é o que deve ser persistido no save.
 *
 * Estrutura implementada (tabela exata):
 *
 * | Ato | Turnos  | Beat (progresso dentro do ato)          |
 * | --- | ------- | --------------------------------------- |
 * | 1   | 1–4     | hook (1–2) → inciting (3–4)             |
 * | 2   | 5–10    | rising                                  |
 * | 3   | 11–16   | rising (11–13) → midpoint (14–16)       |
 * | 4   | 17–22   | crisis                                  |
 * | 5   | 23+     | climax (1–8 turnos) → resolution (9+)   |
 *
 * O ato é sempre derivado do turno (a tabela manda). `sceneEnded` não adianta
 * ato — ele incrementa `sceneIndex` e pode adiantar **um** beat dentro do ato
 * (o beat persistido é piso monotônico: nunca retrocede).
 *
 * @module services/offline/narrative/director
 */

import type { OutcomeDegree } from '../../../types';
import type {
	ArcAct,
	ExplorationKind,
	NarrativeBeat,
	NarrativePlan,
	NarrativeState,
	NarrativeStepInput,
	OfflineSceneMode,
	RewardKind,
} from '../contracts';

// ============================================================================
// CONSTANTES DA ESTRUTURA
// ============================================================================

/** Versão do estado persistido do diretor. */
export const NARRATIVE_STATE_VERSION = 1;

type Tension = NarrativePlan['tension'];
type RewardPacing = NarrativePlan['reward']['pacing'];
type ActBalance = NarrativePlan['balance'];

/** Primeiro turno de cada ato (o ato 5 não tem fim previsto). */
const ACT_START_TURN: Record<ArcAct, number> = { 1: 1, 2: 5, 3: 11, 4: 17, 5: 23 };

/** Ordem canônica dos beats: usada para garantir monotonicidade. */
const BEAT_ORDER: NarrativeBeat[] = ['hook', 'inciting', 'rising', 'midpoint', 'crisis', 'climax', 'resolution'];

const BEAT_INDEX: Record<NarrativeBeat, number> = {
	hook: 0,
	inciting: 1,
	rising: 2,
	midpoint: 3,
	crisis: 4,
	climax: 5,
	resolution: 6,
};

/** Faixa de beats que cada ato pode percorrer (piso e teto). */
const ACT_BEAT_BAND: Record<ArcAct, readonly [NarrativeBeat, NarrativeBeat]> = {
	1: ['hook', 'inciting'],
	2: ['rising', 'rising'],
	3: ['rising', 'midpoint'],
	4: ['crisis', 'crisis'],
	5: ['climax', 'resolution'],
};

/**
 * Duração nominal do ato 5, usada só para a regra "climax nos primeiros 60%".
 * 60% de 13 ≈ 7,8 → 8 turnos de climax e resolução a partir do 9º turno do ato
 * (o que também cumpre "resolução só depois de 8+ turnos no ato 5").
 */
const ACT5_NOMINAL_TURNS = 13;
const ACT5_CLIMAX_TURNS = Math.ceil(ACT5_NOMINAL_TURNS * 0.6);

/** Tensão alvo por beat (1 calmo … 5 clímax). */
const TENSION_TARGET: Record<NarrativeBeat, Tension> = {
	hook: 2,
	inciting: 2,
	rising: 3,
	midpoint: 4,
	crisis: 4,
	climax: 5,
	resolution: 2,
};

/**
 * Piso de tensão por beat: `critical_success` pode acalmar o turno em 1 ponto,
 * nunca abaixo disto (o beat continua sendo o beat).
 */
const TENSION_FLOOR: Record<NarrativeBeat, Tension> = {
	hook: 1,
	inciting: 1,
	rising: 2,
	midpoint: 3,
	crisis: 3,
	climax: 4,
	resolution: 1,
};

/** Meta de balanceamento por ato: recompensa × exploração × pressão (0–1). */
const BALANCE_BY_ACT: Record<ArcAct, ActBalance> = {
	1: { reward: 0.3, exploration: 0.6, pressure: 0.1 },
	2: { reward: 0.3, exploration: 0.5, pressure: 0.2 },
	3: { reward: 0.35, exploration: 0.4, pressure: 0.25 },
	4: { reward: 0.4, exploration: 0.3, pressure: 0.3 },
	5: { reward: 0.5, exploration: 0.2, pressure: 0.3 },
};

/** Cadência de recompensa: entrega forçada quando a dívida chega a cadência-1. */
const REWARD_CADENCE: Record<ArcAct, number> = { 1: 3, 2: 3, 3: 2, 4: 2, 5: 1 };

/** Rotação determinística de tipos de recompensa, semeada pelo turno. */
const REWARD_ROTATION: RewardKind[] = ['discovery', 'knowledge', 'ally', 'loot', 'power', 'safety'];

/** Dívida de exploração a partir da qual uma cena de respiro é obrigatória. */
const EXPLORATION_DEBT_LIMIT = 3;

/** Modos que contam como respiro (reduzem a dívida e liberam gancho de exploração). */
const EXPLORATION_MODES: OfflineSceneMode[] = ['exploration', 'social', 'downtime'];

/** Modos de pressão: são vetados quando a recompensa está atrasada. */
const PRESSURE_MODES: OfflineSceneMode[] = ['combat', 'climax', 'stealth', 'critical_pivot'];

const MAX_RECENT_MODES = 6;
const MAX_RECENT_REWARDS = 6;
const MAX_DEGREE_HISTORY = 12;
const MAX_TURN = 9999;
const MAX_DEBT = 99;
const MAX_DIRECTIVE_LENGTH = 220;

const BEAT_VALUES: NarrativeBeat[] = [...BEAT_ORDER];
const MODE_VALUES: OfflineSceneMode[] = [
	'exploration',
	'social',
	'combat',
	'climax',
	'stealth',
	'downtime',
	'veto_recovery',
	'critical_pivot',
];
const REWARD_VALUES: RewardKind[] = ['discovery', 'loot', 'ally', 'knowledge', 'power', 'safety'];
const DEGREE_VALUES: OutcomeDegree[] = [
	'critical_success',
	'success',
	'success_at_cost',
	'partial',
	'failure_forward',
	'critical_failure',
];

// ============================================================================
// GUARDAS E CLAMPS (estado salvo pode vir corrompido de qualquer versão)
// ============================================================================

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
	const truncated = Math.trunc(value);
	if (truncated < min) return min;
	if (truncated > max) return max;
	return truncated;
}

function sanitizeArray<T extends string>(value: unknown, allowed: readonly T[], max: number): T[] {
	if (!Array.isArray(value)) return [];
	const clean: T[] = [];
	for (const entry of value) {
		if (isOneOf(entry, allowed)) clean.push(entry);
	}
	return clean.slice(-max);
}

function clampTension(value: number): Tension {
	if (!Number.isFinite(value) || value <= 1) return 1;
	if (value >= 5) return 5;
	return Math.round(value) as Tension;
}

// ============================================================================
// TABELA DE ATOS E BEATS
// ============================================================================

/** Ato que a tabela manda para o turno (a tabela manda sobre o save). */
function actForTurn(turn: number): ArcAct {
	if (turn <= 4) return 1;
	if (turn <= 10) return 2;
	if (turn <= 16) return 3;
	if (turn <= 22) return 4;
	return 5;
}

/** Posição 1-based do turno dentro do ato (usada pelo progresso do beat). */
function turnsInAct(turn: number, act: ArcAct): number {
	return Math.max(1, turn - ACT_START_TURN[act] + 1);
}

/** Beat que a progressão dentro do ato manda para este turno. */
function beatFor(act: ArcAct, turn: number): NarrativeBeat {
	const progress = turnsInAct(turn, act);
	switch (act) {
		case 1:
			return progress <= 2 ? 'hook' : 'inciting';
		case 2:
			return 'rising';
		case 3:
			return progress <= 3 ? 'rising' : 'midpoint';
		case 4:
			return 'crisis';
		default:
			return progress <= ACT5_CLIMAX_TURNS ? 'climax' : 'resolution';
	}
}

function highestBeat(a: NarrativeBeat, b: NarrativeBeat): NarrativeBeat {
	return BEAT_INDEX[a] >= BEAT_INDEX[b] ? a : b;
}

function beatFromIndex(index: number): NarrativeBeat {
	if (index <= 0) return 'hook';
	if (index >= BEAT_ORDER.length - 1) return 'resolution';
	return BEAT_ORDER[index];
}

/** Trava o beat na faixa do ato (um save velho não pode ter 'climax' no ato 1). */
function clampBeatToAct(act: ArcAct, beat: NarrativeBeat): NarrativeBeat {
	const [floorBeat, ceilingBeat] = ACT_BEAT_BAND[act];
	const index = Math.min(Math.max(BEAT_INDEX[beat], BEAT_INDEX[floorBeat]), BEAT_INDEX[ceilingBeat]);
	return beatFromIndex(index);
}

/** `sceneEnded` pode adiantar um beat, mas nunca sair da faixa do ato. */
function advanceBeatInAct(act: ArcAct, beat: NarrativeBeat): NarrativeBeat {
	const [, ceilingBeat] = ACT_BEAT_BAND[act];
	return beatFromIndex(Math.min(BEAT_INDEX[beat] + 1, BEAT_INDEX[ceilingBeat]));
}

// ============================================================================
// ESTADO
// ============================================================================

/**
 * Estado inicial padrão do diretor (ético e pequeno: cabe no save).
 *
 * O ato e o beat são derivados do turno; por isso `createNarrativeState` e
 * `narrativeStateFromUnknown` normalizam os dois. Um save com `{ turn: 14,
 * act: 1 }` volta como ato 3 / beat midpoint — a tabela é a fonte da verdade.
 */
export function createNarrativeState(overrides: Partial<NarrativeState> = {}): NarrativeState {
	return narrativeStateFromUnknown({
		act: 1,
		beat: 'hook',
		turn: 1,
		sceneIndex: 1,
		turnsSinceReward: 0,
		turnsSinceExploration: 0,
		recentModes: [],
		recentRewards: [],
		rewardDebt: 0,
		explorationDebt: 0,
		degreeHistory: [],
		...overrides,
	});
}

/** Reconstitui o estado do diretor tolerando save ausente/corrompido. */
export function narrativeStateFromUnknown(raw: unknown): NarrativeState {
	const source = isRecord(raw) ? raw : {};

	// O turno é a âncora: dele saem ato e beat (estrutura > valor salvo).
	const turn = clampInt(source.turn, 1, MAX_TURN, 1);
	const act = actForTurn(turn);
	const derivedBeat = beatFor(act, turn);
	const storedBeat = isOneOf(source.beat, BEAT_VALUES) ? source.beat : derivedBeat;
	const beat = clampBeatToAct(act, highestBeat(derivedBeat, storedBeat));

	return {
		act,
		beat,
		turn,
		sceneIndex: clampInt(source.sceneIndex, 1, MAX_TURN, 1),
		turnsSinceReward: clampInt(source.turnsSinceReward, 0, MAX_TURN, 0),
		turnsSinceExploration: clampInt(source.turnsSinceExploration, 0, MAX_TURN, 0),
		recentModes: sanitizeArray(source.recentModes, MODE_VALUES, MAX_RECENT_MODES),
		recentRewards: sanitizeArray(source.recentRewards, REWARD_VALUES, MAX_RECENT_REWARDS),
		rewardDebt: clampInt(source.rewardDebt, 0, MAX_DEBT, 0),
		explorationDebt: clampInt(source.explorationDebt, 0, MAX_DEBT, 0),
		degreeHistory: sanitizeArray(source.degreeHistory, DEGREE_VALUES, MAX_DEGREE_HISTORY),
	};
}

// ============================================================================
// TENSÃO, RECOMPENSA E EXPLORAÇÃO
// ============================================================================

function resolveTension(beat: NarrativeBeat, lastOutcome: OutcomeDegree | undefined): Tension {
	const base = TENSION_TARGET[beat];
	if (lastOutcome === 'critical_failure') return clampTension(base + 1);
	if (lastOutcome === 'critical_success') return clampTension(Math.max(TENSION_FLOOR[beat], base - 1));
	return base;
}

function isExplorationMode(mode: OfflineSceneMode): boolean {
	return EXPLORATION_MODES.includes(mode);
}

/**
 * Dívida de exploração vencida: dívida >= 3 OU 6 modos recentes sem nenhum
 * respiro. Exceção documentada: no pico de tensão (>= 4) com recompensa em dia
 * (dívida 0) o diretor NÃO troca um clímax por uma cena de respiro.
 */
function shouldForceExploration(state: NarrativeState, act: ArcAct, tension: Tension): boolean {
	if (BALANCE_BY_ACT[act].exploration <= 0) return false;

	const debtDue = state.explorationDebt >= EXPLORATION_DEBT_LIMIT;
	const noExplorationRecently =
		state.recentModes.length >= MAX_RECENT_MODES && state.recentModes.every((mode) => !isExplorationMode(mode));
	if (!debtDue && !noExplorationRecently) return false;

	const exempt = tension >= 4 && state.rewardDebt === 0;
	return !exempt;
}

/**
 * Ritmo da recompensa:
 * - `major` no clímax (ato 5) ou quando a dívida já passou da cadência;
 * - `meaningful` quando a dívida chega a cadência-1 (entrega obrigatória);
 * - `small` a meio caminho (só existe quando a cadência é >= 3, para não
 *   transformar ato 3/4/5 em entrega de todo turno);
 * - `none` caso contrário.
 */
function pickRewardPacing(debt: number, cadence: number, beat: NarrativeBeat): RewardPacing {
	if (beat === 'climax' || debt >= cadence + 1) return 'major';
	if (debt >= cadence - 1) return 'meaningful';
	if (cadence >= 3 && debt >= 1 && debt <= cadence - 2) return 'small';
	return 'none';
}

/**
 * Tipo de recompensa determinístico: índice semeado pelo turno, girando na
 * ordem canônica e pulando os 2 últimos tipos entregues (anti-repetição).
 */
function pickRewardKind(turn: number, recentRewards: RewardKind[]): RewardKind {
	const seed = ((turn % REWARD_ROTATION.length) + REWARD_ROTATION.length) % REWARD_ROTATION.length;
	const recent = recentRewards.slice(-2);
	for (let offset = 0; offset < REWARD_ROTATION.length; offset += 1) {
		const kind = REWARD_ROTATION[(seed + offset) % REWARD_ROTATION.length];
		if (!recent.includes(kind)) return kind;
	}
	return REWARD_ROTATION[seed];
}

function pickExplorationKind(mode: OfflineSceneMode, turn: number): ExplorationKind {
	if (mode === 'social') return 'social';
	if (mode === 'downtime') return 'rest';
	return turn % 2 === 0 ? 'travel' : 'investigate';
}

// ============================================================================
// MODO DE CENA (viés + anti-repetição + veto à proposta do d1)
// ============================================================================

function forcedExplorationMode(act: ArcAct, beat: NarrativeBeat): OfflineSceneMode {
	if (beat === 'resolution') return 'downtime';
	if (beat === 'rising') return 'exploration';
	return act <= 2 ? 'exploration' : 'social';
}

/** Viés padrão por beat/ato (a cena social explícita não está no estado). */
function baselineMode(
	act: ArcAct,
	beat: NarrativeBeat,
	turn: number,
	tension: Tension,
	forcedExploration: boolean
): OfflineSceneMode {
	if (forcedExploration) return forcedExplorationMode(act, beat);
	switch (beat) {
		case 'hook':
		case 'inciting':
			return 'exploration';
		case 'rising':
			// "rising vira social quando não forçado, senão exploração".
			return 'social';
		case 'midpoint':
			return tension >= 4 ? 'critical_pivot' : 'combat';
		case 'crisis':
			return turn % 2 === 0 ? 'stealth' : 'combat';
		case 'climax':
			return 'climax';
		default:
			return 'downtime';
	}
}

/** Alternativa determinística quando o modo se repetiria 3×. */
const MODE_ALTERNATIVES: Record<OfflineSceneMode, OfflineSceneMode[]> = {
	exploration: ['social', 'downtime'],
	social: ['exploration', 'downtime'],
	downtime: ['exploration', 'social'],
	combat: ['stealth', 'social'],
	stealth: ['combat', 'exploration'],
	critical_pivot: ['combat', 'stealth'],
	climax: ['critical_pivot', 'combat'],
	veto_recovery: ['exploration', 'social'],
};

function repeatedMode(recentModes: OfflineSceneMode[]): OfflineSceneMode | undefined {
	if (recentModes.length < 2) return undefined;
	const last = recentModes[recentModes.length - 1];
	const before = recentModes[recentModes.length - 2];
	return last === before ? last : undefined;
}

/** Repetição permitida para o clímax do ato 5 e para a recuperação de veto. */
function isRepeatExempt(mode: OfflineSceneMode, act: ArcAct): boolean {
	return (mode === 'climax' && act === 5) || mode === 'veto_recovery';
}

function avoidRepetition(
	mode: OfflineSceneMode,
	modeRepeated: OfflineSceneMode | undefined,
	act: ArcAct,
	forcedExploration: boolean
): OfflineSceneMode {
	if (!modeRepeated || modeRepeated !== mode || isRepeatExempt(mode, act)) return mode;
	for (const candidate of MODE_ALTERNATIVES[mode]) {
		if (candidate === modeRepeated) continue;
		if (forcedExploration && !isExplorationMode(candidate)) continue;
		return candidate;
	}
	return mode;
}

interface ModeDecision {
	mode: OfflineSceneMode;
	/** Frase curta sobre veto por dívida de recompensa (vai em reward.reason). */
	rewardNote?: string;
	/** Frase curta sobre veto por dívida/repetição (vai em exploration.reason). */
	explorationNote?: string;
}

/**
 * Decide o modo do turno e arbitra a proposta do modelo de decisão.
 * A proposta é honrada quando não viola dívida vencida e não seria a 3ª
 * repetição; caso contrário o diretor rebaixa e registra o motivo.
 */
function decideMode(
	state: NarrativeState,
	act: ArcAct,
	beat: NarrativeBeat,
	turn: number,
	tension: Tension,
	forcedReward: boolean,
	forcedExploration: boolean,
	requestedMode: OfflineSceneMode | undefined
): ModeDecision {
	const modeRepeated = repeatedMode(state.recentModes);
	let mode = baselineMode(act, beat, turn, tension, forcedExploration);
	mode = avoidRepetition(mode, modeRepeated, act, forcedExploration);

	if (!requestedMode || requestedMode === mode) return { mode };

	const repeatsThree = modeRepeated === requestedMode;
	if (repeatsThree) {
		return {
			mode,
			explorationNote: `Requested mode "${requestedMode}" was rejected: it would be the third repeat.`,
		};
	}

	if (forcedReward && PRESSURE_MODES.includes(requestedMode)) {
		return {
			mode,
			rewardNote: `Requested mode "${requestedMode}" was overridden: the reward debt is due.`,
		};
	}

	if (forcedExploration && !isExplorationMode(requestedMode)) {
		return {
			mode,
			explorationNote: `Requested mode "${requestedMode}" was overridden: exploration is overdue.`,
		};
	}

	return { mode: requestedMode };
}

// ============================================================================
// RAZÕES E DIRETRIZ
// ============================================================================

function buildRewardReason(
	pacing: RewardPacing,
	debt: number,
	cadence: number,
	kind: RewardKind,
	note: string | undefined
): string {
	let reason: string;
	switch (pacing) {
		case 'major':
			reason = `Pay a major ${kind} reward this turn (climax or debt ${debt} over cadence ${cadence}).`;
			break;
		case 'meaningful':
			reason = `Reward is due now: meaningful ${kind} (debt ${debt} of cadence ${cadence}).`;
			break;
		case 'small':
			reason = `A small ${kind} reward keeps progress concrete (debt ${debt} of cadence ${cadence}).`;
			break;
		default:
			reason = `No reward is due yet (debt ${debt} of cadence ${cadence}).`;
			break;
	}
	return note ? `${reason} ${note}` : reason;
}

function buildExplorationReason(
	allowed: boolean,
	kind: ExplorationKind,
	mode: OfflineSceneMode,
	debt: number,
	forced: boolean,
	note: string | undefined
): string {
	let reason: string;
	if (forced) {
		reason = `Exploration is overdue (debt ${debt}): open a ${kind} hook in a ${mode} scene, never combat or climax.`;
	} else if (allowed) {
		reason = `Breathing room is allowed: keep a concrete ${kind} hook open inside the ${mode} scene.`;
	} else {
		reason = `Pressure turn: no new exploration; stay on the objective (the ${kind} hook waits).`;
	}
	return note ? `${reason} ${note}` : reason;
}

interface DirectiveInput {
	act: ArcAct;
	beat: NarrativeBeat;
	turn: number;
	tension: Tension;
	pacing: RewardPacing;
	kind: RewardKind;
	explorationAllowed: boolean;
	explorationKind: ExplorationKind;
	mode: OfflineSceneMode;
}

/**
 * Diretriz de **1–2 frases** em inglês (o idioma da prosa é tratado no prompt).
 * A primeira frase carrega a estrutura (tensão, ritmo de recompensa, permissão
 * de exploração); a segunda diz o que o narrador NÃO deve fazer.
 */
function buildDirective(input: DirectiveInput): string {
	let rewardPhrase: string;
	switch (input.pacing) {
		case 'small':
			rewardPhrase = `pay a small ${input.kind} reward`;
			break;
		case 'meaningful':
			rewardPhrase = `pay a meaningful ${input.kind} reward now`;
			break;
		case 'major':
			rewardPhrase = `pay a major ${input.kind} reward now`;
			break;
		default:
			rewardPhrase = 'no reward is due';
			break;
	}

	const explorationPhrase = input.explorationAllowed
		? `open a concrete ${input.explorationKind} exploration hook`
		: 'keep exploration closed and stay on the objective';

	const structure = `Act ${input.act} ${input.beat} (turn ${input.turn}, tension ${input.tension}/5): ${rewardPhrase}; ${explorationPhrase}.`;

	let notDo: string;
	if (input.tension <= 2) notDo = 'Do not escalate into combat.';
	else if (input.mode === 'combat' || input.mode === 'stealth') {
		notDo = 'Keep the conflict to this exchange; do not drag it out.';
	} else if (input.mode === 'climax') notDo = 'Do not resolve the climax early.';
	else if (input.mode === 'downtime') notDo = 'Do not start a new conflict.';
	else if (input.mode === 'critical_pivot') notDo = 'Do not soften the pivot with exposition.';
	else if (input.mode === 'veto_recovery') notDo = 'Do not retry the vetoed action; offer a side door.';
	else if (input.tension >= 4) notDo = 'Do not let idle dialogue cut the pressure.';
	else notDo = 'Do not escalate into open combat.';

	const directive = `${structure} ${notDo}`;
	if (directive.length > MAX_DIRECTIVE_LENGTH) {
		return `${directive.slice(0, MAX_DIRECTIVE_LENGTH - 3).trimEnd()}...`;
	}
	return directive;
}

// ============================================================================
// PLANO DO TURNO
// ============================================================================

interface SanitizedStepInput {
	lastOutcome?: OutcomeDegree;
	sceneEnded: boolean;
	requestedMode?: OfflineSceneMode;
}

function buildPlan(state: NarrativeState, step: SanitizedStepInput): NarrativePlan {
	const turn = state.turn;
	const act = actForTurn(turn);

	// Beat: tabela (ato/turno) + piso monotônico do estado salvo + adiantamento
	// opcional de UM beat quando a cena anterior fechou.
	const derivedBeat = beatFor(act, turn);
	const baseBeat = clampBeatToAct(act, highestBeat(derivedBeat, state.beat));
	const beat = step.sceneEnded ? advanceBeatInAct(act, baseBeat) : baseBeat;

	const tension = resolveTension(beat, step.lastOutcome);
	const cadence = REWARD_CADENCE[act];
	const forcedReward = state.rewardDebt >= cadence - 1;
	const forcedExploration = shouldForceExploration(state, act, tension);

	const decision = decideMode(state, act, beat, turn, tension, forcedReward, forcedExploration, step.requestedMode);
	const modeBias = decision.mode;
	const explorationAllowed = isExplorationMode(modeBias);
	const pacing = pickRewardPacing(state.rewardDebt, cadence, beat);
	const kind = pickRewardKind(turn, state.recentRewards);
	const explorationKind = pickExplorationKind(modeBias, turn);

	const balance = BALANCE_BY_ACT[act];

	return {
		act,
		beat,
		turn,
		sceneIndex: state.sceneIndex,
		tension,
		reward: {
			pacing,
			kind,
			reason: buildRewardReason(pacing, state.rewardDebt, cadence, kind, decision.rewardNote),
		},
		exploration: {
			allowed: explorationAllowed,
			kind: explorationKind,
			reason: buildExplorationReason(
				explorationAllowed,
				explorationKind,
				modeBias,
				state.explorationDebt,
				forcedExploration,
				decision.explorationNote
			),
		},
		modeBias,
		directive: buildDirective({
			act,
			beat,
			turn,
			tension,
			pacing,
			kind,
			explorationAllowed,
			explorationKind,
			mode: modeBias,
		}),
		balance: { reward: balance.reward, exploration: balance.exploration, pressure: balance.pressure },
	};
}

/** Aplica ao estado o que o turno planejado consumiu/produziu. */
function advanceState(state: NarrativeState, plan: NarrativePlan, step: SanitizedStepInput): NarrativeState {
	const turn = Math.min(MAX_TURN, state.turn + 1);
	const act = actForTurn(turn);
	const derivedBeat = beatFor(act, turn);
	const beat = clampBeatToAct(act, highestBeat(derivedBeat, plan.beat));

	const delivered = plan.reward.pacing !== 'none';
	let rewardDebt: number;
	if (plan.reward.pacing === 'major' || plan.reward.pacing === 'meaningful') rewardDebt = 0;
	else if (plan.reward.pacing === 'small') rewardDebt = Math.max(0, state.rewardDebt - 1);
	else rewardDebt = Math.min(MAX_DEBT, state.rewardDebt + 1);

	const exploration = isExplorationMode(plan.modeBias);
	const explorationDebt = exploration
		? Math.max(0, state.explorationDebt - 1)
		: Math.min(MAX_DEBT, state.explorationDebt + 1);

	return {
		act,
		beat,
		turn,
		sceneIndex: step.sceneEnded ? state.sceneIndex + 1 : state.sceneIndex,
		turnsSinceReward: delivered ? 0 : Math.min(MAX_TURN, state.turnsSinceReward + 1),
		turnsSinceExploration: exploration ? 0 : Math.min(MAX_TURN, state.turnsSinceExploration + 1),
		recentModes: [...state.recentModes, plan.modeBias].slice(-MAX_RECENT_MODES),
		recentRewards: delivered
			? [...state.recentRewards, plan.reward.kind].slice(-MAX_RECENT_REWARDS)
			: [...state.recentRewards],
		rewardDebt,
		explorationDebt,
		degreeHistory: step.lastOutcome
			? [...state.degreeHistory, step.lastOutcome].slice(-MAX_DEGREE_HISTORY)
			: [...state.degreeHistory],
	};
}

/**
 * Planeja o turno atual e devolve o estado a persistir para o próximo.
 *
 * `plan.turn`/`plan.sceneIndex` espelham o estado ANTES do incremento; `next`
 * já tem `turn + 1`, modo recente, dívidas, `lastOutcome` e `sceneEnded`
 * aplicados. Não muta `input.state`.
 */
export function planTurn(input: NarrativeStepInput): { plan: NarrativePlan; next: NarrativeState } {
	const state = narrativeStateFromUnknown(input.state);
	const step: SanitizedStepInput = {
		lastOutcome: isOneOf(input.lastOutcome, DEGREE_VALUES) ? input.lastOutcome : undefined,
		sceneEnded: input.sceneEnded === true,
		requestedMode: isOneOf(input.requestedMode, MODE_VALUES) ? input.requestedMode : undefined,
	};
	const plan = buildPlan(state, step);
	const next = advanceState(state, plan, step);
	return { plan, next };
}

/** Resumo de uma linha do plano, para log/telemetria. */
export function describePlan(plan: NarrativePlan): string {
	const exploration = plan.exploration.allowed ? 'open' : 'closed';
	return (
		`Act ${plan.act}/5 ${plan.beat} · turn ${plan.turn} · scene ${plan.sceneIndex} · ` +
		`tension ${plan.tension}/5 · reward ${plan.reward.pacing} ${plan.reward.kind} · ` +
		`exploration ${exploration} (${plan.exploration.kind}) · mode ${plan.modeBias}`
	);
}
