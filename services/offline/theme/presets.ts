/**
 * @fileoverview PRESETS de cor da edição offline.
 *
 * Decisão de produto (2026-12-12): um modelo de 1,7B NÃO gera hexadecimal. O
 * motor define um catálogo fechado de paletas legíveis e o d1-2B só ESCOLHE qual
 * preset combina com o universo; o tamanho da fonte também é uma escolha entre
 * degraus fixos. Nenhuma cor sai do modelo — só o índice da escolha.
 *
 * @module services/offline/theme/presets
 */

import type { NarrativeGenre, ThemeColors } from '../../../types';
import { DEFAULT_THEME_COLORS } from '../../../types';

export type ThemePresetId =
	'pedra' | 'pergaminho' | 'grimdark' | 'neon' | 'terminal' | 'espacial' | 'noir' | 'pastoral' | 'contraste';

export interface ThemePreset {
	id: ThemePresetId;
	label: string;
	/** Descrição para o d1 escolher; fala de clima, não de cor. */
	description: string;
	/** Gêneros em que este preset é a escolha padrão do MOTOR. */
	genres: NarrativeGenre[];
	colors: ThemeColors;
	/** Família de fonte (precisa existir em `constants/fonts.ts`). */
	fontFamily: string;
	/** Multiplicador base de fonte do preset. */
	fontSize: number;
}

const pergaminho: ThemeColors = {
	background: '#f4ecd8',
	backgroundSecondary: '#fbf6e9',
	backgroundAccent: '#e8dcc0',
	text: '#3b2a1a',
	textSecondary: '#7c5c3a',
	textAccent: '#8b4513',
	border: '#d9c9a3',
	borderStrong: '#3b2a1a',
	buttonPrimary: '#6b3f1d',
	buttonPrimaryText: '#fdf6e3',
	buttonSecondary: '#e8dcc0',
	buttonSecondaryText: '#3b2a1a',
	success: '#2f6d3a',
	warning: '#b7791f',
	danger: '#9b2c2c',
	shadow: '#3b2a1a',
	fontFamily: 'Cinzel',
	fontSize: 1,
};

const grimdark: ThemeColors = {
	background: '#0d0b0a',
	backgroundSecondary: '#171310',
	backgroundAccent: '#241c18',
	text: '#e6dccf',
	textSecondary: '#a89b8c',
	textAccent: '#c9a227',
	border: '#3a2f28',
	borderStrong: '#8b0000',
	buttonPrimary: '#8b0000',
	buttonPrimaryText: '#f5e9d7',
	buttonSecondary: '#241c18',
	buttonSecondaryText: '#e6dccf',
	success: '#4d7c4d',
	warning: '#b45309',
	danger: '#dc2626',
	shadow: '#000000',
	fontFamily: 'Cinzel Decorative',
	fontSize: 1,
};

const neon: ThemeColors = {
	background: '#0b0f19',
	backgroundSecondary: '#111827',
	backgroundAccent: '#1f2937',
	text: '#e5f9ff',
	textSecondary: '#7dd3fc',
	textAccent: '#22d3ee',
	border: '#1e3a5f',
	borderStrong: '#22d3ee',
	buttonPrimary: '#22d3ee',
	buttonPrimaryText: '#04121a',
	buttonSecondary: '#1f2937',
	buttonSecondaryText: '#e5f9ff',
	success: '#22c55e',
	warning: '#fbbf24',
	danger: '#f43f5e',
	shadow: '#22d3ee',
	fontFamily: 'Orbitron',
	fontSize: 1,
};

const terminal: ThemeColors = {
	background: '#0f380f',
	backgroundSecondary: '#0b2b0b',
	backgroundAccent: '#1c4b1c',
	text: '#9bbc0f',
	textSecondary: '#8bac0f',
	textAccent: '#c4e04a',
	border: '#306230',
	borderStrong: '#9bbc0f',
	buttonPrimary: '#9bbc0f',
	buttonPrimaryText: '#0f380f',
	buttonSecondary: '#1c4b1c',
	buttonSecondaryText: '#c4e04a',
	success: '#9bbc0f',
	warning: '#d9a400',
	danger: '#e04a4a',
	shadow: '#000000',
	fontFamily: 'Press Start 2P',
	fontSize: 0.85,
};

const espacial: ThemeColors = {
	background: '#07111f',
	backgroundSecondary: '#0d1b2a',
	backgroundAccent: '#16293d',
	text: '#dbeafe',
	textSecondary: '#7f9bb5',
	textAccent: '#67e8f9',
	border: '#1e3a5f',
	borderStrong: '#38bdf8',
	buttonPrimary: '#38bdf8',
	buttonPrimaryText: '#04121a',
	buttonSecondary: '#16293d',
	buttonSecondaryText: '#dbeafe',
	success: '#34d399',
	warning: '#fbbf24',
	danger: '#fb7185',
	shadow: '#020617',
	fontFamily: 'Audiowide',
	fontSize: 1,
};

const noir: ThemeColors = {
	background: '#101010',
	backgroundSecondary: '#1a1a1a',
	backgroundAccent: '#262626',
	text: '#f5f5f5',
	textSecondary: '#a3a3a3',
	textAccent: '#f59e0b',
	border: '#333333',
	borderStrong: '#f5f5f5',
	buttonPrimary: '#f59e0b',
	buttonPrimaryText: '#101010',
	buttonSecondary: '#262626',
	buttonSecondaryText: '#f5f5f5',
	success: '#22c55e',
	warning: '#f59e0b',
	danger: '#ef4444',
	shadow: '#000000',
	fontFamily: 'Special Elite',
	fontSize: 1,
};

const pastoral: ThemeColors = {
	background: '#fbf7ef',
	backgroundSecondary: '#fffdf8',
	backgroundAccent: '#efe6d5',
	text: '#3f3a32',
	textSecondary: '#7a6f5f',
	textAccent: '#557a46',
	border: '#ddd2bf',
	borderStrong: '#3f3a32',
	buttonPrimary: '#557a46',
	buttonPrimaryText: '#ffffff',
	buttonSecondary: '#efe6d5',
	buttonSecondaryText: '#3f3a32',
	success: '#4f7a46',
	warning: '#b07d2b',
	danger: '#a33a3a',
	shadow: '#3f3a32',
	fontFamily: 'Playfair Display',
	fontSize: 1.05,
};

const contraste: ThemeColors = {
	background: '#ffffff',
	backgroundSecondary: '#ffffff',
	backgroundAccent: '#f2f2f2',
	text: '#000000',
	textSecondary: '#3d3d3d',
	textAccent: '#0033cc',
	border: '#000000',
	borderStrong: '#000000',
	buttonPrimary: '#000000',
	buttonPrimaryText: '#ffffff',
	buttonSecondary: '#f2f2f2',
	buttonSecondaryText: '#000000',
	success: '#005a23',
	warning: '#8a4b00',
	danger: '#b30000',
	shadow: '#000000',
	fontFamily: 'Inter',
	fontSize: 1.1,
};

export const THEME_PRESETS: Record<ThemePresetId, ThemePreset> = {
	pedra: {
		id: 'pedra',
		label: 'Pedra',
		description: 'Grounded, neutral stone and paper; the default reading surface.',
		genres: [],
		colors: DEFAULT_THEME_COLORS,
		fontFamily: DEFAULT_THEME_COLORS.fontFamily,
		fontSize: DEFAULT_THEME_COLORS.fontSize,
	},
	pergaminho: {
		id: 'pergaminho',
		label: 'Pergaminho',
		description: 'Warm parchment, ink and brass; high fantasy, myth, historical courts.',
		genres: ['epic_fantasy', 'historical', 'sword_sorcery', 'romance'],
		colors: pergaminho,
		fontFamily: 'Cinzel',
		fontSize: 1,
	},
	grimdark: {
		id: 'grimdark',
		label: 'Grimdark',
		description: 'Black stone, dried blood and candle gold; cruel worlds, cosmic dread.',
		genres: ['dark_fantasy', 'cosmic_horror', 'post_apocalyptic'],
		colors: grimdark,
		fontFamily: 'Cinzel Decorative',
		fontSize: 1,
	},
	neon: {
		id: 'neon',
		label: 'Neon',
		description: 'Night blue with cyan and magenta glow; cyberpunk, hackers, megacities.',
		genres: ['cyberpunk', 'sci_fi_space', 'superhero'],
		colors: neon,
		fontFamily: 'Orbitron',
		fontSize: 1,
	},
	terminal: {
		id: 'terminal',
		label: 'Terminal',
		description: 'Green phosphor on black; retro computers, arcades, playful console worlds.',
		genres: ['comedy', 'superhero'],
		colors: terminal,
		fontFamily: 'Press Start 2P',
		fontSize: 0.85,
	},
	espacial: {
		id: 'espacial',
		label: 'Espacial',
		description: 'Deep space blue with ice cyan; space opera, stations and alien ruins.',
		genres: ['sci_fi_space', 'steampunk'],
		colors: espacial,
		fontFamily: 'Audiowide',
		fontSize: 1,
	},
	noir: {
		id: 'noir',
		label: 'Noir',
		description: 'Ink black with amber streetlight; detectives, rain, moral fog.',
		genres: ['noir', 'mystery'],
		colors: noir,
		fontFamily: 'Special Elite',
		fontSize: 1,
	},
	pastoral: {
		id: 'pastoral',
		label: 'Pastoral',
		description: 'Cream, moss and afternoon light; slice of life, romance, quiet villages.',
		genres: ['slice_of_life', 'romance'],
		colors: pastoral,
		fontFamily: 'Playfair Display',
		fontSize: 1.05,
	},
	contraste: {
		id: 'contraste',
		label: 'Alto contraste',
		description: 'Maximum readability: black on white, strong blue accent, larger type.',
		genres: [],
		colors: contraste,
		fontFamily: 'Inter',
		fontSize: 1.1,
	},
};

export const THEME_PRESET_IDS = Object.keys(THEME_PRESETS) as ThemePresetId[];

export function isThemePresetId(value: unknown): value is ThemePresetId {
	return typeof value === 'string' && value in THEME_PRESETS;
}

export function themePreset(id: ThemePresetId): ThemePreset {
	return THEME_PRESETS[id];
}

/** Preset padrão do MOTOR quando o d1 não responde ou escolhe algo inválido. */
export function heuristicThemePreset(options: {
	genre?: string;
	visualStyle?: string;
	universeName?: string;
}): ThemePreset {
	const genre = (options.genre ?? '').toLowerCase();
	const style = (options.visualStyle ?? '').toLowerCase();
	if (/cyber|neon|hacker|corp/.test(genre) || /neon|cyber/.test(style)) return THEME_PRESETS.neon;
	if (/cosmic|horror|dark|grim|apocal/.test(genre) || /dark|oil|gothic/.test(style)) return THEME_PRESETS.grimdark;
	if (/sci|space|steam/.test(genre) || /sci-?fi|space|industrial/.test(style)) return THEME_PRESETS.espacial;
	if (/noir|mystery|detective/.test(genre) || /noir|black and white/.test(style)) return THEME_PRESETS.noir;
	if (/fantasy|historical|medieval|sword/.test(genre) || /parchment|medieval|painterly/.test(style)) {
		return THEME_PRESETS.pergaminho;
	}
	if (/comedy|superhero|arcade|pixel/.test(genre) || /pixel|retro game|phosphor|arcade|terminal/.test(style)) {
		return THEME_PRESETS.terminal;
	}
	if (/romance|slice|daily/.test(genre) || /pastel|warm|soft/.test(style)) return THEME_PRESETS.pastoral;
	return THEME_PRESETS.pedra;
}

/** Degraus de tamanho — o d1 escolhe um índice, o motor aplica o multiplicador. */
export interface FontSizeChoice {
	id: 'compacto' | 'normal' | 'grande';
	multiplier: number;
	description: string;
}

export const FONT_SIZE_CHOICES: readonly FontSizeChoice[] = [
	{ id: 'compacto', multiplier: 0.9, description: 'Dense text for long reading sessions.' },
	{ id: 'normal', multiplier: 1, description: 'Balanced default.' },
	{ id: 'grande', multiplier: 1.15, description: 'Larger text for comfort and accessibility.' },
];

export function fontSizeMultiplier(index: number): number {
	const clamped = Math.max(0, Math.min(FONT_SIZE_CHOICES.length - 1, Math.round(index)));
	return FONT_SIZE_CHOICES[clamped]!.multiplier;
}

/** Aplica um preset + multiplicador num `ThemeColors` completo. */
export function colorsFromPreset(preset: ThemePreset, multiplier = 1): ThemeColors {
	const fontSize = Math.round(preset.fontSize * multiplier * 100) / 100;
	return {
		...preset.colors,
		fontFamily: preset.fontFamily,
		fontSize: Math.min(1.3, Math.max(0.8, fontSize)),
	};
}
