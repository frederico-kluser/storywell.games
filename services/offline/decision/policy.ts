/**
 * @fileoverview A POLÍTICA de decisão — das respostas do d1 ao `TurnDecision`.
 * PURO: mesma entrada, mesma saída; sem React, rede, `Date.now()` ou
 * `Math.random()`.
 *
 * A divisão de poderes de §5 da arquitetura offline vale linha a linha:
 *
 *  - o d1 devolve RÓTULOS e CONFIANÇA (`choice`, `noul`, `score`);
 *  - a POLÍTICA mapeia rótulo → campo do contrato e grava a confiança de cada
 *    decisão (contrato: `choice.confidence`; `noul` ⇒ `max(p, 1−p)`; `score` ⇒
 *    `answer.confidence`);
 *  - as CHANCES são SEMPRE do motor (`chances.ts` sobre `RUNG_TABLE`): nenhuma
 *    porcentagem da resposta do d1 chega ao `TurnChances`.
 *
 * Fallbacks existem para o modelo errar para baixo, nunca para inventar ficção:
 * resposta missing, valor fora do vocabulário ou confiança abaixo de
 * `ANSWER_CONFIDENCE_FLOOR` caem no valor que o MOTOR já derivou (posição/efeito
 * de §3.5, modo do diretor, etc.).
 *
 * O bilhete do veto (S4): `impossible ≥ 0.5` marca impossível; o veredito é a
 * resposta do d1 quando válida (senão `refuse`). Um impossível que NÃO foi
 * recusado é rebaixado a "temeridade": rung 6 + posição `desperate`, exatamente
 * como `evaluateRuling` faz no motor de nuvem (`DOWNGRADE_RUNG`/`DOWNGRADE_POSITION`).
 *
 * @module services/offline/decision/policy
 */

import type {
	ActionOption,
	ActionVerdict,
	BondEventKind,
	DifficultyRung,
	GameState,
	GridSnapshot,
	MemoryKind,
	OutcomeEffect,
	OutcomePosition,
	RefusalReason,
	SceneKind,
	SocialMove,
} from '../../../types';
import { clamp } from '../../game/math';
import { DOWNGRADE_POSITION, DOWNGRADE_RUNG } from '../../game/ruling';
import { deriveOutcomeStance, maxVisibleClockRatio, type StanceSignals } from '../../game/scene';
import type {
	DecisionAnswer,
	DecisionQuestion,
	OfflineSceneMode,
	SceneContext,
	SceneClockContext,
	TurnChances,
	TurnDecision,
	TurnVeto,
} from '../contracts';
import { computeTurnChances, rungFromScore } from './chances';
import {
	BOND_EVENT_KINDS,
	CLOCK_DELTAS,
	EFFECT_OPTIONS,
	IMAGE_KINDS,
	MEMORY_KINDS,
	POSITION_OPTIONS,
	REFUSAL_REASON_OPTIONS,
	SCENE_MODES,
	SOCIAL_MOVES,
	VERDICT_OPTIONS,
	buildTurnQuestions,
	type ImageKind,
	type TurnQuestionInput,
} from './questions';

// ============================================================================
// Limiares da política
// ============================================================================

/** `impossible` a partir daqui vETA a ação (S4). */
export const IMPOSSIBLE_THRESHOLD = 0.5;

/** `critical` sozinho, neste patamar, já marca momento crítico. */
export const CRITICAL_ALONE_THRESHOLD = 0.75;

/** `critical` combinado com tensão alta: precisa dos dois. */
export const CRITICAL_COMBINED_THRESHOLD = 0.6;

/** Tensão mínima para o combo de momento crítico. */
export const CRITICAL_TENSION = 4;

/** Gate de background: noul ≥ isto liga o gate. */
export const BACKGROUND_THRESHOLD = 0.5;

/** Confiança mínima para uma resposta `choice` do modelo ser usada. */
export const ANSWER_CONFIDENCE_FLOOR = 0.35;

/** Razão de recusa quando o d1 não respondeu (ou respondeu lixo). */
export const DEFAULT_REFUSAL_REASON: RefusalReason = 'not_in_world';

/** Tensão assumida quando o d1 não respondeu e o plano não tem tensão. */
export const DEFAULT_TENSION = 3;

/** Modo por tipo de cena — fallback determinístico quando o d1 não decide. */
const SCENE_KIND_MODE: Record<SceneKind, OfflineSceneMode> = {
	dialogue: 'social',
	exploration: 'exploration',
	combat: 'combat',
	downtime: 'downtime',
	travel: 'exploration',
};

// ============================================================================
// Leitura defensiva das respostas
// ============================================================================

const readConfidence = (value: unknown): number =>
	typeof value === 'number' && Number.isFinite(value) ? clamp(value, 0, 1) : 0;

/**
 * Probabilidade crua de um `noul` ("sim" = o campo `noul`). Fora de [0,1] ou
 * ausente ⇒ `undefined` (FAIL-CLOSED: sem sinal, não "sim" e não "não").
 */
export function readNoul(answer: DecisionAnswer | undefined): number | undefined {
	if (!answer || answer.type !== 'noul') return undefined;
	const value = answer.noul;
	if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
	if (value < 0 || value > 1) return undefined;
	return value;
}

/** Certeza de um `noul`: o contrato NÃO tem `confidence`, então é `max(p, 1−p)`. */
export function noulConfidence(probability: number): number {
	return Math.max(probability, 1 - probability);
}

export interface ReadChoiceResult {
	value: string;
	confidence: number;
	probabilities: Record<string, number>;
}

/** Lê um `choice` com probabilidades saneadas (as probabilidades são telemetria, não regra). */
export function readChoice(answer: DecisionAnswer | undefined): ReadChoiceResult | undefined {
	if (!answer || answer.type !== 'choice') return undefined;
	if (typeof answer.choice !== 'string' || answer.choice.length === 0) return undefined;
	const probabilities: Record<string, number> = {};
	const source = answer.probabilities;
	if (source && typeof source === 'object' && !Array.isArray(source)) {
		for (const [key, value] of Object.entries(source)) {
			if (typeof value === 'number' && Number.isFinite(value)) probabilities[key] = value;
		}
	}
	return { value: answer.choice, confidence: readConfidence(answer.confidence), probabilities };
}

export interface ReadScoreResult {
	/** Índice ponderado 0..N−1 da régua (NUNCA uma porcentagem do modelo). */
	score: number;
	confidence: number;
}

/** Lê um `score` (índice ponderado da régua + confiança). */
export function readScore(answer: DecisionAnswer | undefined): ReadScoreResult | undefined {
	if (!answer || answer.type !== 'score') return undefined;
	if (typeof answer.score !== 'number' || !Number.isFinite(answer.score)) return undefined;
	return { score: answer.score, confidence: readConfidence(answer.confidence) };
}

/** `{ probability, confidence }` de um `noul`; `undefined` quando não há sinal. */
function noulSignal(
	answers: Record<string, DecisionAnswer>,
	key: string
): { probability: number; confidence: number } | undefined {
	const probability = readNoul(answers[key]);
	if (probability === undefined) return undefined;
	return { probability, confidence: noulConfidence(probability) };
}

/** Um `choice` só vale se estiver no vocabulário fechado e acima do piso de confiança. */
function choose<T extends string>(
	answers: Record<string, DecisionAnswer>,
	key: string,
	allowed: readonly T[],
	floor: number = ANSWER_CONFIDENCE_FLOOR
): { value: T; confidence: number } | undefined {
	const answer = readChoice(answers[key]);
	if (!answer) return undefined;
	if (!(allowed as readonly string[]).includes(answer.value)) return undefined;
	if (answer.confidence < floor) return undefined;
	return { value: answer.value as T, confidence: answer.confidence };
}

// ============================================================================
// Sinais de cena (§3.5) — espelho de `hooks/turnPipeline.capturePositionSignals`
// ============================================================================

const latestGridForLocation = (story: GameState, locationId: string): GridSnapshot | undefined =>
	[...(story.gridSnapshots ?? [])].reverse().find((snapshot) => snapshot.locationId === locationId);

/**
 * Os sinais que o motor consegue VERIFICAR para derivar posição/efeito, lidos do
 * `GameState` — espelho de `hooks/turnPipeline.capturePositionSignals`, sem
 * importar React/hook (o motor puro não pode depender da camada de UI).
 *
 * Nenhum limiar mora aqui: hp cru, maior razão de relógio visível, menor
 * distância Manhattan, tipo da cena e `intent`. Quem interpreta é `scene.ts`.
 */
export function captureStanceSignals(story: GameState, option?: ActionOption): StanceSignals {
	const player = story.characters?.[story.playerCharacterId];
	const grid = latestGridForLocation(story, story.currentLocationId);
	const playerPosition = grid?.characterPositions.find((position) => position.isPlayer);
	const distances: number[] = [];
	if (grid && playerPosition) {
		for (const position of grid.characterPositions) {
			if (position.isPlayer) continue;
			distances.push(
				Math.abs(position.position.x - playerPosition.position.x) +
					Math.abs(position.position.y - playerPosition.position.y)
			);
		}
	}
	return {
		...(typeof player?.stats?.hp === 'number' ? { hp: player.stats.hp } : {}),
		...(typeof player?.stats?.maxHp === 'number' ? { maxHp: player.stats.maxHp } : {}),
		threatClockRatio: maxVisibleClockRatio(story.scene?.clocks),
		...(distances.length > 0 ? { nearestHostileDistance: Math.min(...distances) } : {}),
		...(story.scene?.kind ? { sceneKind: story.scene.kind } : {}),
		...(option?.intent ? { intent: option.intent } : {}),
	};
}

/** Posição/efeito derivados por §3.5 a partir do `GameState` (fallback profundo). */
function engineStance(input: TurnQuestionInput): { position: OutcomePosition; effect: OutcomeEffect } {
	const stance = deriveOutcomeStance(captureStanceSignals(input.story, input.action.option));
	return { position: stance.position, effect: stance.effect };
}

// ============================================================================
// Modo de cena
// ============================================================================

/** `true` quando o rótulo é um dos 8 modos de `OfflineSceneMode`. */
export function isSceneMode(value: string): value is OfflineSceneMode {
	return (SCENE_MODES as readonly string[]).includes(value);
}

/**
 * Modo que o MOTOR usaria: a preferência do diretor (`arc.modeBias`) e, se ela
 * faltar, o mapa direto tipo-de-cena → modo. O d1 pode contrariar; o diretor
 * arbitra depois (dívidas de §6 da arquitetura).
 */
export function engineSceneMode(context: SceneContext): OfflineSceneMode {
	const bias = context.arc?.modeBias;
	if (typeof bias === 'string' && isSceneMode(bias)) return bias;
	return SCENE_KIND_MODE[context.scene.kind] ?? 'exploration';
}

// ============================================================================
// Veto (S4)
// ============================================================================

/**
 * O bilhete do veto. `impossible` decide; o veredito é a resposta do d1 quando
 * for válida e confiável, senão `refuse` (o padrão duro do motor). O motivo só
 * existe numa recusa — `allow`/`translate` não precisam explicar nada.
 */
export function resolveVeto(answers: Record<string, DecisionAnswer>): TurnVeto {
	const signal = noulSignal(answers, 'impossible');
	const probability = signal?.probability ?? 0;
	const confidence = signal?.confidence ?? 0;
	const impossible = probability >= IMPOSSIBLE_THRESHOLD;
	if (!impossible) return { impossible: false, probability, verdict: 'allow', confidence };

	const verdictChoice = choose(answers, 'verdict', VERDICT_OPTIONS);
	const verdict: ActionVerdict = verdictChoice?.value ?? 'refuse';
	let reason: RefusalReason | undefined;
	if (verdict === 'refuse') {
		reason = choose(answers, 'refusal_reason', REFUSAL_REASON_OPTIONS)?.value ?? DEFAULT_REFUSAL_REASON;
	}
	return { impossible: true, probability, verdict, ...(reason ? { reason } : {}), confidence };
}

/** `true` quando o veto impossibilita a ação mas o d1 mandou traduzir/allow. */
function isDowngradedImpossible(veto: TurnVeto): boolean {
	return veto.impossible && veto.verdict !== 'refuse';
}

// ============================================================================
// Chances do turno
// ============================================================================

export interface ResolveTurnChancesInput {
	answers: Record<string, DecisionAnswer>;
	/** Degrau calculado pelo MOTOR (por fora do d1). */
	engineRung: DifficultyRung;
	/** Degrau forçado (rebaixamento de S4) — vence a cascata. */
	forcedRung?: DifficultyRung;
}

/**
 * A cascata de confiança a partir das respostas cruas: degrau do modelo vem de
 * `rungFromScore(answer.score)`, confiança de `answer.confidence`; o resto é
 * `computeTurnChances` (tabela + bandas do motor).
 */
export function resolveTurnChances(input: ResolveTurnChancesInput): TurnChances {
	const difficulty = readScore(input.answers.difficulty);
	const modelRung = rungFromScore(difficulty?.score ?? 0);
	const confidence = difficulty?.confidence ?? 0;
	return computeTurnChances({
		rung: modelRung,
		confidence,
		engineRung: input.engineRung,
		...(input.forcedRung !== undefined ? { forcedRung: input.forcedRung } : {}),
	});
}

// ============================================================================
// A decisão do turno
// ============================================================================

export interface ResolveTurnDecisionInput {
	input: TurnQuestionInput;
	answers: Record<string, DecisionAnswer>;
	/** Degrau do MOTOR (S2/S3 — `deriveDifficulty`), fora do d1. */
	engineRung: DifficultyRung;
	/** Override explícito do chamador para o fallback de posição. */
	enginePosition?: OutcomePosition;
	/** Override explícito do chamador para o fallback de efeito. */
	engineEffect?: OutcomeEffect;
	/** Perguntas DE FATO enviadas (telemetria); sem isto, o lote é reconstruído. */
	questions?: Record<string, DecisionQuestion>;
}

export interface ResolveTurnDecisionResult {
	decision: TurnDecision;
	chances: TurnChances;
}

/**
 * As respostas do d1 → o contrato do turno. A ordem importa:
 *
 * 1. veto (S4) primeiro, porque um impossível rebaixado FORÇA rung 6 + `desperate`;
 * 2. chances (S3) sobre o degrau do modelo/motor, já com o forçado quando houver;
 * 3. modo/posição/efeito/target — com fallback determinístico do motor;
 * 4. momento crítico (noul + tensão);
 * 5. gates de background (portão 3, respondidos no mesmo lote);
 * 6. rótulos de S1/S5/S6 e o relógio.
 */
export function resolveTurnDecision(input: ResolveTurnDecisionInput): ResolveTurnDecisionResult {
	const answers = input.answers;
	const context = input.input.context;
	const stance = engineStance(input.input);
	const fallbackPosition = input.enginePosition ?? input.input.enginePosition ?? stance.position;
	const fallbackEffect = input.engineEffect ?? input.input.engineEffect ?? stance.effect;

	// 1 — veto (S4)
	const veto = resolveVeto(answers);
	const forcedRung = isDowngradedImpossible(veto) ? DOWNGRADE_RUNG : undefined;

	// 2 — chances (S3): o número do modelo só escolhe a linha da RUNG_TABLE
	const chances = resolveTurnChances({
		answers,
		engineRung: input.engineRung,
		...(forcedRung !== undefined ? { forcedRung } : {}),
	});

	// 3 — eixos e alvo
	const modeAnswer = choose(answers, 'mode', SCENE_MODES);
	const mode = modeAnswer?.value ?? engineSceneMode(context);
	const modeConfidence = modeAnswer?.confidence ?? 0;

	const positionAnswer = choose(answers, 'position', POSITION_OPTIONS);
	const position = forcedRung !== undefined ? DOWNGRADE_POSITION : (positionAnswer?.value ?? fallbackPosition);

	const effectAnswer = choose(answers, 'effect', EFFECT_OPTIONS);
	const effect = effectAnswer?.value ?? fallbackEffect;

	// O alvo só vale se estiver EM CENA — o motor nunca aceita alvo fora do palco.
	const stageIds = new Set(context.onStage.map((npc) => npc.id));
	const targetAnswer = readChoice(answers.target);
	const targetId = targetAnswer && stageIds.has(targetAnswer.value) ? targetAnswer.value : undefined;

	// 4 — momento crítico: sozinho ≥ 0.75, ou ≥ 0.60 COM tensão ≥ 4
	const tension = resolveTension(answers, context);
	const criticalSignal = noulSignal(answers, 'critical');
	const criticalProbability = criticalSignal?.probability ?? 0;
	const criticalActive =
		criticalProbability >= CRITICAL_ALONE_THRESHOLD ||
		(criticalProbability >= CRITICAL_COMBINED_THRESHOLD && tension >= CRITICAL_TENSION);

	// 5 — background (gate barato; tudo ≥ 0.5)
	const heavySignal = noulSignal(answers, 'heavy_context');
	const gridSignal = noulSignal(answers, 'grid_update');
	const imageSignal = noulSignal(answers, 'image_trigger');
	const audioSignal = noulSignal(answers, 'audio_trigger');
	const image = resolveImageKind(answers, (imageSignal?.probability ?? 0) >= BACKGROUND_THRESHOLD);

	// 6 — rótulos
	const socialMoves = resolveSocialMoves(answers, context);
	const bondEvent = resolveBondEvent(answers, context);
	const clock = resolveClock(answers, context);
	const memory = resolveMemory(answers);

	const decision: TurnDecision = {
		rung: chances.rung,
		rungConfidence: chances.confidence,
		rungSource: chances.source,
		veto,
		mode,
		modeConfidence,
		position,
		effect,
		...(targetId ? { targetId } : {}),
		critical: { active: criticalActive, tension },
		background: {
			heavyContext: (heavySignal?.probability ?? 0) >= BACKGROUND_THRESHOLD,
			gridUpdate: (gridSignal?.probability ?? 0) >= BACKGROUND_THRESHOLD,
			image,
			audio: (audioSignal?.probability ?? 0) >= BACKGROUND_THRESHOLD,
		},
		labels: {
			socialMoves,
			...(bondEvent ? { bondEvent } : {}),
			...(clock ? { clock } : {}),
			memory,
		},
		questions: input.questions ?? buildTurnQuestions(input.input),
	};

	return { decision, chances };
}

// ============================================================================
// Ajudantes de resolução (um por grupo de rótulos)
// ============================================================================

/** Tensão 1..5: índice do score (0..4) + 1, com fallback no plano do diretor. */
function resolveTension(answers: Record<string, DecisionAnswer>, context: SceneContext): 1 | 2 | 3 | 4 | 5 {
	const answer = readScore(answers.tension);
	const raw = answer ? Math.round(answer.score) + 1 : (context.arc?.tension ?? DEFAULT_TENSION);
	return clamp(raw, 1, 5) as 1 | 2 | 3 | 4 | 5;
}

/** Tipo de imagem: o `choice` só vale quando o `noul` de gatilho passou de 0.5. */
function resolveImageKind(answers: Record<string, DecisionAnswer>, triggered: boolean): ImageKind {
	if (!triggered) return 'none';
	const answer = readChoice(answers.image_kind);
	if (!answer) return 'none';
	if (!(IMAGE_KINDS as readonly string[]).includes(answer.value)) return 'none';
	if (answer.confidence < ANSWER_CONFIDENCE_FLOOR) return 'none';
	return answer.value as ImageKind;
}

/** Um `SocialMove` por NPC em cena; NPC sem resposta válida simplesmente não aparece. */
function resolveSocialMoves(
	answers: Record<string, DecisionAnswer>,
	context: SceneContext
): TurnDecision['labels']['socialMoves'] {
	const moves: TurnDecision['labels']['socialMoves'] = [];
	for (const npc of context.onStage) {
		const answer = readChoice(answers[`social_${npc.id}`]);
		if (!answer) continue;
		if (!(SOCIAL_MOVES as readonly string[]).includes(answer.value)) continue;
		moves.push({ npcId: npc.id, move: answer.value as SocialMove, confidence: answer.confidence });
	}
	return moves;
}

/**
 * O contrato só tem UM `bondEvent` por turno (o teto de S6 é por turno). Quando
 * mais de um NPC responde, vence o de MAIOR confiança — `none` nunca vira evento.
 */
function resolveBondEvent(
	answers: Record<string, DecisionAnswer>,
	context: SceneContext
): TurnDecision['labels']['bondEvent'] {
	let chosen: TurnDecision['labels']['bondEvent'];
	for (const npc of context.onStage) {
		const answer = readChoice(answers[`bond_${npc.id}`]);
		if (!answer || answer.value === 'none') continue;
		if (!(BOND_EVENT_KINDS as readonly string[]).includes(answer.value)) continue;
		if (!chosen || answer.confidence > chosen.confidence) {
			chosen = { npcId: npc.id, kind: answer.value as BondEventKind, confidence: answer.confidence };
		}
	}
	return chosen;
}

/**
 * O relógio que o motor moveria: o VISÍVEL mais cheio (empate ⇒ o primeiro);
 * sem visível, o primeiro da cena. Delta 0 não vira rótulo: o campo é ausente
 * quando nada se move.
 */
function pickClock(clocks: readonly SceneClockContext[]): SceneClockContext {
	let chosen = clocks[0];
	let bestRatio = -1;
	for (const clock of clocks) {
		if (clock.hidden || clock.segments <= 0) continue;
		const ratio = clock.filled / clock.segments;
		if (ratio > bestRatio) {
			chosen = clock;
			bestRatio = ratio;
		}
	}
	return chosen;
}

function resolveClock(answers: Record<string, DecisionAnswer>, context: SceneContext): TurnDecision['labels']['clock'] {
	if (context.scene.clocks.length === 0) return undefined;
	const answer = readScore(answers.clock);
	if (!answer) return undefined;
	const index = clamp(Math.round(answer.score), 0, CLOCK_DELTAS.length - 1);
	const delta = CLOCK_DELTAS[index];
	if (delta === 0) return undefined;
	return { id: pickClock(context.scene.clocks).id, delta, confidence: answer.confidence };
}

/** Memória de S5: `shouldWrite` do noul; o `kind` só importa quando escreve. */
function resolveMemory(answers: Record<string, DecisionAnswer>): TurnDecision['labels']['memory'] {
	const signal = noulSignal(answers, 'memory_write');
	if (!signal || signal.probability < BACKGROUND_THRESHOLD) {
		return { shouldWrite: false, confidence: signal?.confidence ?? 0 };
	}
	const answer = readChoice(answers.memory_kind);
	const kind =
		answer && (MEMORY_KINDS as readonly string[]).includes(answer.value) ? (answer.value as MemoryKind) : undefined;
	return { shouldWrite: true, ...(kind ? { kind } : {}), confidence: signal.confidence };
}
