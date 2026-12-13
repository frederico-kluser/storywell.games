/**
 * @fileoverview Tema: paleta de cores e tipografia derivadas do universo.
 *
 * Nada do que o modelo devolve entra direto. Cada cor passa pelo teste de hex de
 * 6 dígitos e cada fonte tem de existir em `constants/fonts`; o que não passa cai
 * para o padrão. Sem JSON Schema imposto na requisição, esta validação é a única
 * barreira entre o modelo e o CSS do jogo.
 *
 * @module services/ai/theme
 */

import { DEFAULT_FONT_FAMILY, DEFAULT_THEME_COLORS, Language, NarrativeGenre, ThemeColors } from '../../types';
import { getFontByFamily } from '../../constants/fonts';
import { buildColorsOnlyPrompt, buildFontOnlyPrompt, buildThemeColorsPrompt } from './prompts';
import { colorsOnlySchema, fontOnlySchema, themeColorsSchema } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';
import { createDesktopDecisionProvider, isOfflineDesktop } from '../offline/desktop';
import type { ThemePresetId } from '../offline/theme/presets';

/**
 * Último preset escolhido por universo na edição offline. Serve só para o
 * "regerar" pedir uma paleta DIFERENTE — a decisão continua sendo do d1.
 */
const lastOfflinePreset = new Map<string, ThemePresetId>();

interface OfflineThemeChoice {
	colors: ThemeColors;
	fontFamily: string;
	presetId?: ThemePresetId;
}

/**
 * Escolha do preset pelo d1, carregada sob demanda.
 *
 * O `import()` dinâmico é deliberado: o catálogo de presets, os prompts e o
 * `jsonrepair` são código do desktop. Estaticamente, eles entrariam no bundle
 * web (~100 kB) sem nunca rodar no navegador.
 */
async function chooseOfflineThemeFor(params: GenerateThemeColorsParams): Promise<OfflineThemeChoice> {
	const { chooseOfflineTheme, fallbackThemeColors } = await import('../offline/theme/choose');
	const decision = createDesktopDecisionProvider();
	const input = {
		universeName: params.universeName,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
		...(lastOfflinePreset.has(params.universeName)
			? { currentPresetId: lastOfflinePreset.get(params.universeName) }
			: {}),
	};
	if (!decision) {
		const colors = fallbackThemeColors(input);
		return { colors, fontFamily: colors.fontFamily };
	}
	try {
		const chosen = await chooseOfflineTheme(input, decision);
		lastOfflinePreset.set(params.universeName, chosen.presetId);
		return { colors: chosen.colors, fontFamily: chosen.preset.fontFamily, presetId: chosen.presetId };
	} catch {
		const colors = fallbackThemeColors(input);
		return { colors, fontFamily: colors.fontFamily };
	}
}

/**
 * Parameters for generating theme colors.
 */
export interface GenerateThemeColorsParams {
	/** Name of the universe */
	universeName: string;
	/** Type of universe */
	universeType: 'original' | 'existing';
	/** Narrative genre (optional) */
	genre?: NarrativeGenre;
	/** Visual style reference (optional) */
	visualStyle?: string;
	/** User's custom considerations for color generation (optional) */
	userConsiderations?: string;
	/** Language for the response */
	language: Language;
}

/**
 * Generates a theme color palette and font based on the universe context.
 * Uses AI to create an atmospheric palette and select a matching font.
 *
 * @param apiKey - API Key.
 * @param params - Parameters for color/font generation.
 * @returns ThemeColors object with the generated palette and font, or defaults on error.
 */
export const generateThemeColors = async (apiKey: string, params: GenerateThemeColorsParams): Promise<ThemeColors> => {
	/*
	 * Offline: o modelo de 1,7B NÃO gera hexadecimal. O d1-2B escolhe um preset
	 * fechado do catálogo (`services/offline/theme/presets.ts`) e o motor aplica.
	 * Sem provedor/JSON inválido, cai no preset heurístico do gênero.
	 */
	if (isOfflineDesktop()) {
		const chosen = await chooseOfflineThemeFor(params);
		return chosen.colors;
	}

	const prompt = buildThemeColorsPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		themeColorsSchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				"You are a UI/UX designer specializing in atmospheric color palettes and typography for games. Generate colors and select a font that evoke the universe's mood while maintaining readability. Always respond with valid JSON.",
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme] Generating palette and font for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'themeColors',
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme] No response, using defaults');
			return DEFAULT_THEME_COLORS;
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate that all required color fields are present and are valid hex colors
		const hexPattern = /^#[0-9A-Fa-f]{6}$/;
		const requiredColorFields = [
			'background',
			'backgroundSecondary',
			'backgroundAccent',
			'text',
			'textSecondary',
			'textAccent',
			'border',
			'borderStrong',
			'buttonPrimary',
			'buttonPrimaryText',
			'buttonSecondary',
			'buttonSecondaryText',
			'success',
			'warning',
			'danger',
			'shadow',
		];

		const validatedTheme: any = { ...DEFAULT_THEME_COLORS };

		for (const field of requiredColorFields) {
			if (parsed[field] && hexPattern.test(parsed[field])) {
				validatedTheme[field] = parsed[field];
			} else {
				console.warn(`[Theme] Invalid or missing color field "${field}", using default`);
			}
		}

		// Validate fontFamily - must be one of the available fonts
		if (parsed.fontFamily) {
			const fontExists = getFontByFamily(parsed.fontFamily);
			if (fontExists) {
				validatedTheme.fontFamily = parsed.fontFamily;
				console.log(`[Theme] Selected font: ${parsed.fontFamily}`);
			} else {
				console.warn(`[Theme] Invalid font "${parsed.fontFamily}", using default (${DEFAULT_FONT_FAMILY})`);
				validatedTheme.fontFamily = DEFAULT_FONT_FAMILY;
			}
		} else {
			console.warn(`[Theme] No font specified, using default (${DEFAULT_FONT_FAMILY})`);
			validatedTheme.fontFamily = DEFAULT_FONT_FAMILY;
		}

		console.log('[Theme] Generated palette and font successfully');
		return validatedTheme as ThemeColors;
	} catch (error) {
		console.error('[Theme] Generation failed:', error);
		return DEFAULT_THEME_COLORS;
	}
};

/**
 * Generates ONLY the color palette (without changing the font).
 * Use this when you want to regenerate colors independently of font.
 */
export const generateColorsOnly = async (
	apiKey: string,
	params: GenerateThemeColorsParams
): Promise<Partial<ThemeColors>> => {
	if (isOfflineDesktop()) {
		const chosen = await chooseOfflineThemeFor(params);
		return chosen.colors;
	}

	const prompt = buildColorsOnlyPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		colorsOnlySchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				"You are a UI/UX designer specializing in atmospheric color palettes for games. Generate colors that evoke the universe's mood while maintaining readability. Always respond with valid JSON.",
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme Colors Only] Generating palette for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'colorsOnly',
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme Colors Only] No response, returning empty');
			return {};
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate all hex colors
		const hexPattern = /^#[0-9A-Fa-f]{6}$/;
		const requiredColorFields = [
			'background',
			'backgroundSecondary',
			'backgroundAccent',
			'text',
			'textSecondary',
			'textAccent',
			'border',
			'borderStrong',
			'buttonPrimary',
			'buttonPrimaryText',
			'buttonSecondary',
			'buttonSecondaryText',
			'success',
			'warning',
			'danger',
			'shadow',
		];

		const validatedColors: Partial<ThemeColors> = {};

		for (const field of requiredColorFields) {
			if (parsed[field] && hexPattern.test(parsed[field])) {
				(validatedColors as any)[field] = parsed[field];
			}
		}

		console.log('[Theme Colors Only] Generated colors successfully');
		return validatedColors;
	} catch (error) {
		console.error('[Theme Colors Only] Generation failed:', error);
		return {};
	}
};

/**
 * Generates ONLY the font selection (without changing colors).
 * Use this when you want to change the font independently of colors.
 */
export const generateFontOnly = async (apiKey: string, params: GenerateThemeColorsParams): Promise<string | null> => {
	if (isOfflineDesktop()) {
		const chosen = await chooseOfflineThemeFor(params);
		return chosen.fontFamily;
	}

	const prompt = buildFontOnlyPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		fontOnlySchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				"You are a typography expert specializing in selecting fonts for games. Select a font that matches the universe's aesthetic. Always respond with valid JSON.",
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme Font Only] Selecting font for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'fontOnly',
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme Font Only] No response, returning null');
			return null;
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate fontFamily
		if (parsed.fontFamily) {
			const fontExists = getFontByFamily(parsed.fontFamily);
			if (fontExists) {
				console.log(`[Theme Font Only] Selected font: ${parsed.fontFamily}`);
				return parsed.fontFamily;
			} else {
				console.warn(`[Theme Font Only] Invalid font "${parsed.fontFamily}"`);
				return null;
			}
		}

		return null;
	} catch (error) {
		console.error('[Theme Font Only] Generation failed:', error);
		return null;
	}
};
