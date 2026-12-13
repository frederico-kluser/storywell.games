/**
 * @fileoverview As CHANCES do turno — matemática do MOTOR, não do modelo. PURO.
 *
 * O d1-2B responde só dois rótulos de dificuldade: o nível da régua (`score`
 * 0..N−1, um ÍNDICE ponderado) e a `confidence` da resposta. Daqui para a
 * frente nenhum número do modelo é usado: o degrau final, a linha de
 * `RUNG_TABLE`, `goodChance`/`badChance` e as seis bandas são DERIVADOS.
 *
 * A cascata de confiança (§5 da arquitetura offline):
 *
 * ```
 * confidence ≥ 0.60  → degrau do MODELO           (source 'model')
 * 0.35–0.60          → média ponderada modelo×motor (source 'blend')
 * < 0.35             → degrau do MOTOR            (source 'engine')
 * ```
 *
 * A "média ponderada" é `round(modelRung·c + engineRung·(1−c))`; as notas do
 * `TurnChances` registram a conta inteira para o bilhete auditável. O sorteio
 * NÃO acontece aqui: `deterministicRoll` dá o número estável e `degreeFor` o
 * converte em `OutcomeDegree` com `degreeFromRoll` de `services/game/difficulty`.
 *
 * @module services/offline/decision/chances
 */

import type { DifficultyRung, OutcomeDegree } from '../../../types';
import { MAX_RUNG, RUNG_TABLE, degreeFromRoll, outcomeBands, type OutcomeBands } from '../../game/difficulty';
import { clamp } from '../../game/math';
import type { ChanceBand, TurnChances } from '../contracts';

// ============================================================================
// Constantes
// ============================================================================

/**
 * O maior degrau que uma RESPOSTA do modelo consegue pedir. A régua de
 * dificuldade tem 6 níveis → rungs 0..5; o rung 6 é do MOTOR (veto rebaixado
 * para "temeridade"), nunca de um `score` do d1.
 */
export const MAX_MODEL_RUNG: DifficultyRung = 5;

/** Piso de confiança para o degrau do modelo vencer sozinho. */
export const MODEL_RUNG_CONFIDENCE = 0.6;

/** Piso de confiança para a média ponderada entrar em cena. */
export const BLEND_RUNG_CONFIDENCE = 0.35;

/** Degrau assumido quando a resposta de dificuldade é lixo (Padrão, como `normalizeRung`). */
export const DEFAULT_SCORE_RUNG: DifficultyRung = 2;

/** Os 6 graus na ordem do roll (pior → melhor) — a ordem das bandas. */
export const OUTCOME_DEGREE_ORDER: readonly OutcomeDegree[] = [
	'critical_failure',
	'failure_forward',
	'partial',
	'success_at_cost',
	'success',
	'critical_success',
];

// ============================================================================
// Do score do modelo ao degrau
// ============================================================================

/**
 * Converte o `score` do d1 na escada de 7 degraus. O score do System One é o
 * índice ponderado 0..N−1 da régua (aqui 0..5), então: arredonda, prende em
 * [0, 5] e devolve. Lixo (NaN/Infinity) vira `rung 2` — o mesmo padrão de
 * `normalizeRung`, para o turno nunca morrer por uma resposta malformada.
 */
export function rungFromScore(score: number): DifficultyRung {
	const value = Number.isFinite(score) ? Math.round(score) : DEFAULT_SCORE_RUNG;
	return clamp(value, 0, MAX_MODEL_RUNG) as DifficultyRung;
}

// ============================================================================
// As seis bandas
// ============================================================================

/**
 * `outcomeBands` de `services/game/difficulty` devolve CONTAGENS inteiras sobre
 * 100 rolagens (ex.: 4/11/27/33/19/6), não fronteiras acumuladas. A conversão
 * para probabilidade 0–1 é dividir pelo total medido — dividir por 100 fixo
 * também somaria 1, mas usar o total medido é à prova de arredondamento futuro.
 *
 * A ordem devolvida é a do roll (pior → melhor), igual a `degreeFromRoll`.
 */
export function chanceBands(goodChance: number, badChance: number): ChanceBand[] {
	const bands: OutcomeBands = outcomeBands(goodChance, badChance);
	const counts: number[] = [
		bands.criticalFailure,
		bands.failureForward,
		bands.partial,
		bands.successAtCost,
		bands.success,
		bands.criticalSuccess,
	];
	const total = counts.reduce((sum, count) => sum + count, 0);
	const divisor = total > 0 ? total : 100;
	return OUTCOME_DEGREE_ORDER.map((degree, index) => ({
		degree,
		probability: counts[index] / divisor,
	}));
}

// ============================================================================
// A cascata de confiança
// ============================================================================

export interface ComputeTurnChancesArgs {
	/** Degrau que o MODELO pediu (0..6; na prática 0..5). */
	rung: DifficultyRung;
	/** `confidence` da resposta `score` (0..1). */
	confidence: number;
	/** Degrau que o MOTOR calculou por fora (S2/S3, diretor, veto). */
	engineRung: DifficultyRung;
	/**
	 * Extensão do MOTOR: um degrau FORÇADO (o rebaixamento de S4 — "temeridade é
	 * uma cena legítima; parede não é": rung 6 + posição `desperate`). Quando
	 * presente, vence a cascata e a fonte é 'engine'.
	 */
	forcedRung?: DifficultyRung;
}

/** As notas do bilhete auditável: curtas, determinísticas, sem prosa. */
function cascadeNotes(args: {
	source: TurnChances['source'];
	confidence: number;
	modelRung: DifficultyRung;
	engineRung: DifficultyRung;
	rung: DifficultyRung;
	forcedRung?: DifficultyRung;
}): string[] {
	const notes: string[] = [];
	if (args.forcedRung !== undefined) {
		notes.push(`forced rung ${args.forcedRung}: engine override (veto downgrade)`);
	} else if (args.source === 'model') {
		notes.push(
			`confidence ${args.confidence.toFixed(2)} >= ${MODEL_RUNG_CONFIDENCE.toFixed(2)}: model rung ${args.modelRung} wins`
		);
	} else if (args.source === 'blend') {
		notes.push(
			`confidence ${args.confidence.toFixed(2)} in [${BLEND_RUNG_CONFIDENCE.toFixed(2)}, ${MODEL_RUNG_CONFIDENCE.toFixed(2)}): round(model ${args.modelRung} * ${args.confidence.toFixed(2)} + engine ${args.engineRung} * ${(1 - args.confidence).toFixed(2)}) = ${args.rung}`
		);
	} else {
		notes.push(
			`confidence ${args.confidence.toFixed(2)} < ${BLEND_RUNG_CONFIDENCE.toFixed(2)}: engine rung ${args.engineRung} wins`
		);
	}
	const table = RUNG_TABLE[args.rung];
	notes.push(
		`RUNG_TABLE[${args.rung}]: good ${table.goodChance}% / bad ${table.badChance}% / neutral ${table.neutral}%`
	);
	const bands = chanceBands(table.goodChance, table.badChance);
	notes.push(
		`bands (roll order): ${bands.map((band) => band.probability.toFixed(2)).join('/')} — engine-owned, never from the d1`
	);
	return notes;
}

/**
 * A cascata inteira num objeto auditável. Nenhum número vem do d1 além do
 * degrau (que é rebaixado/arredondado) e da confiança (que só escolhe a fonte).
 *
 * Regra de ouro: `goodChance`/`badChance` são lidos DE `RUNG_TABLE[rung]`; as
 * probabilidades de cada um dos 6 graus saem de `outcomeBands` sobre esses dois
 * números do MOTOR.
 */
export function computeTurnChances(args: ComputeTurnChancesArgs): TurnChances {
	const confidence = clamp(Number.isFinite(args.confidence) ? args.confidence : 0, 0, 1);
	const modelRung = clamp(args.rung, 0, MAX_RUNG) as DifficultyRung;
	const engineRung = clamp(args.engineRung, 0, MAX_RUNG) as DifficultyRung;
	const forcedRung =
		args.forcedRung === undefined ? undefined : (clamp(args.forcedRung, 0, MAX_RUNG) as DifficultyRung);

	let source: TurnChances['source'];
	let rung: DifficultyRung;
	if (forcedRung !== undefined) {
		source = 'engine';
		rung = forcedRung;
	} else if (confidence >= MODEL_RUNG_CONFIDENCE) {
		source = 'model';
		rung = modelRung;
	} else if (confidence >= BLEND_RUNG_CONFIDENCE) {
		source = 'blend';
		rung = clamp(Math.round(modelRung * confidence + engineRung * (1 - confidence)), 0, MAX_RUNG) as DifficultyRung;
	} else {
		source = 'engine';
		rung = engineRung;
	}

	const table = RUNG_TABLE[rung];
	return {
		rung,
		goodChance: table.goodChance,
		badChance: table.badChance,
		bands: chanceBands(table.goodChance, table.badChance),
		source,
		confidence,
		notes: cascadeNotes({
			source,
			confidence,
			modelRung,
			engineRung,
			rung,
			...(forcedRung !== undefined ? { forcedRung } : {}),
		}),
	};
}

// ============================================================================
// Sorteio determinístico
// ============================================================================

/** Bases do FNV-1a de 32 bits. */
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * Hash determinístico (FNV-1a 32 bits) → [0, 1). Sem `Math.random()` e sem
 * `Date.now()`: a mesma seed sempre dá o mesmo número, no mesmo processo e em
 * qualquer máquina. Quem monta a seed é o orquestrador (ex.: `${gameId}:${turn}:
 * ${actionIndex}`), não este módulo.
 */
export function deterministicRoll(seed: string): number {
	let hash = FNV_OFFSET_BASIS;
	for (let index = 0; index < seed.length; index += 1) {
		hash ^= seed.charCodeAt(index);
		hash = Math.imul(hash, FNV_PRIME) >>> 0;
	}
	return hash / 0x100000000;
}

/**
 * Converte o roll do motor em `OutcomeDegree`. `roll` é a fração [0,1) que sai
 * de `deterministicRoll`; aqui ela vira a porcentagem [0,100] que
 * `degreeFromRoll` espera. As chances continuam vindo de `chances`.
 */
export function degreeFor(chances: TurnChances, roll: number): OutcomeDegree {
	const fraction = clamp(Number.isFinite(roll) ? roll : 0, 0, 1);
	return degreeFromRoll(fraction * 100, chances.goodChance, chances.badChance);
}
