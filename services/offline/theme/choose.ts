/**
 * @fileoverview O d1-2B ESCOLHE o preset de cor; o motor aplica a paleta.
 *
 *  - `preset`: `choice` sobre os 9 presets do catálogo;
 *  - `font_size`: `score` de 3 degraus fixos.
 *
 * O modelo nunca devolve hexadecimal, família de fonte nem multiplicador. Se não
 * responder, confiança baixa ou escolha inválida, o MOTOR cai no preset heurístico
 * do gênero/estilo visual. Nenhuma cor é inventada em runtime.
 *
 * @module services/offline/theme/choose
 */

import type { Language, ThemeColors } from '../../../types';
import type { ChoiceQuestion, DecisionProvider, DecisionQuestion, ScoreQuestion } from '../contracts';
import {
	FONT_SIZE_CHOICES,
	THEME_PRESETS,
	THEME_PRESET_IDS,
	colorsFromPreset,
	fontSizeMultiplier,
	heuristicThemePreset,
	isThemePresetId,
	type ThemePreset,
	type ThemePresetId,
} from './presets';

export interface ThemeChoiceInput {
	universeName: string;
	genre?: string;
	visualStyle?: string;
	userConsiderations?: string;
	language: Language;
	/** Em "regerar", o motor pede uma paleta diferente desta. */
	currentPresetId?: ThemePresetId;
}

export interface ThemeChoiceResult {
	preset: ThemePreset;
	presetId: ThemePresetId;
	/** Índice 0..2 do degrau de fonte. */
	fontSizeIndex: 0 | 1 | 2;
	colors: ThemeColors;
	confidence: number;
	source: 'model' | 'heuristic';
	questions: Record<string, DecisionQuestion>;
}

const CONFIDENCE_FLOOR = 0.35;

/** Monta as duas perguntas (exportado para teste/telemetria). */
export function buildThemeQuestions(input: ThemeChoiceInput): Record<string, DecisionQuestion> {
	const criteria: Record<string, string> = {};
	for (const id of THEME_PRESET_IDS) {
		criteria[id] = THEME_PRESETS[id].description;
	}
	const preset: ChoiceQuestion = {
		type: 'choice',
		instructions: [
			'Choose the color preset that best fits this universe.',
			input.currentPresetId ? `Prefer a preset different from "${input.currentPresetId}".` : '',
			'Pick by mood and readability, not by personal taste.',
		]
			.filter(Boolean)
			.join(' '),
		criteria,
	};
	const fontSize: ScoreQuestion = {
		type: 'score',
		instructions: 'How large should the on-screen text be for this campaign? Most campaigns use balanced.',
		criteria: FONT_SIZE_CHOICES.map((choice) => choice.description),
	};
	return { preset, font_size: fontSize };
}

/** Estado compacto que o d1 lê — só clima/nome/estilo, nunca cores. */
export function buildThemeState(input: ThemeChoiceInput): string {
	return JSON.stringify({
		universeName: input.universeName.slice(0, 120),
		genre: input.genre ?? null,
		visualStyle: input.visualStyle?.slice(0, 160) ?? null,
		userConsiderations: input.userConsiderations?.slice(0, 240) ?? null,
		language: input.language,
	});
}

function readPreset(
	answers: Record<string, unknown>,
	fallback: ThemePreset
): { preset: ThemePreset; confidence: number } {
	const answer = answers.preset as { type?: string; choice?: string; confidence?: number } | undefined;
	if (!answer || answer.type !== 'choice' || !isThemePresetId(answer.choice)) {
		return { preset: fallback, confidence: 0 };
	}
	return { preset: THEME_PRESETS[answer.choice], confidence: Number(answer.confidence ?? 0) };
}

function readFontSize(answers: Record<string, unknown>): { index: 0 | 1 | 2; confidence: number } {
	const answer = answers.font_size as { type?: string; score?: number; confidence?: number } | undefined;
	if (!answer || answer.type !== 'score' || typeof answer.score !== 'number') return { index: 1, confidence: 0 };
	const clamped = Math.max(0, Math.min(2, Math.round(answer.score))) as 0 | 1 | 2;
	return { index: clamped, confidence: Number(answer.confidence ?? 0) };
}

/**
 * Pede ao d1 o preset e o tamanho; cai na heurística do motor se preciso.
 * Nunca lança: a criação da história não pode falhar por causa da cor.
 */
export async function chooseOfflineTheme(
	input: ThemeChoiceInput,
	decision: DecisionProvider
): Promise<ThemeChoiceResult> {
	const questions = buildThemeQuestions(input);
	const fallback = heuristicThemePreset(input);
	let answers: Record<string, unknown> = {};
	try {
		const result = await decision.decide({
			state: buildThemeState(input),
			questions,
		});
		answers = result.answers as Record<string, unknown>;
	} catch {
		answers = {};
	}

	const chosen = readPreset(answers, fallback);
	const size = readFontSize(answers);
	const useModel = chosen.confidence >= CONFIDENCE_FLOOR;
	const preset = useModel ? chosen.preset : fallback;
	const fontSizeIndex = size.confidence >= CONFIDENCE_FLOOR ? size.index : 1;
	return {
		preset,
		presetId: preset.id,
		fontSizeIndex,
		colors: colorsFromPreset(preset, fontSizeMultiplier(fontSizeIndex)),
		confidence: useModel ? chosen.confidence : 0,
		source: useModel ? 'model' : 'heuristic',
		questions,
	};
}

/** Atalho puro para o caminho de emergência (sem provedor de decisão). */
export function fallbackThemeColors(input: ThemeChoiceInput): ThemeColors {
	const preset = heuristicThemePreset(input);
	return colorsFromPreset(preset, 1);
}

/** Reexport para consumidores que só querem o catálogo. */
export { THEME_PRESETS, type ThemePreset, type ThemePresetId };
