import { DEFAULT_THEME_COLORS, type ThemeColors } from '../types';

/**
 * Paletas usadas pela toolbar do Storybook.
 *
 * O app gera cores por historia via IA (`services/ai/prompts/themeColors.prompt.ts`),
 * entao nao existe tema de build: estas paletas sao Fixtures. Elas existem para
 * testar a mesma tela em registros visuais diferentes — pedra, neon, pergaminho,
 * terror, espaco e alto contraste — e para exercitar o `fontSize` e a troca de
 * fonte que vem do `ThemeColors`.
 *
 * Nomes de `fontFamily` tem de existir em `constants/fonts.ts`; caso contrario o
 * `getFontByFamily` cai no fallback e a story mente sobre o resultado real.
 */
export interface ThemePreset {
	/** Rotulo mostrado na toolbar. */
	label: string;
	/** Paleta completa: o provider nao aceita campos em falta. */
	colors: ThemeColors;
}

const retroTerminal: ThemeColors = {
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
	fontSize: 0.8,
};

const cyberpunk: ThemeColors = {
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

const fantasy: ThemeColors = {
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

const horror: ThemeColors = {
	background: '#0a0908',
	backgroundSecondary: '#141210',
	backgroundAccent: '#1f1b18',
	text: '#e8e0d5',
	textSecondary: '#a89f91',
	textAccent: '#d6b98c',
	border: '#3a2f28',
	borderStrong: '#8b0000',
	buttonPrimary: '#8b0000',
	buttonPrimaryText: '#f5e9d7',
	buttonSecondary: '#1f1b18',
	buttonSecondaryText: '#e8e0d5',
	success: '#4d7c4d',
	warning: '#b45309',
	danger: '#dc2626',
	shadow: '#000000',
	fontFamily: 'Creepster',
	fontSize: 1,
};

const sciFi: ThemeColors = {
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

const highContrast: ThemeColors = {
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

export const THEME_PRESETS = {
	pedra: { label: 'Pedra (padrão)', colors: DEFAULT_THEME_COLORS },
	cyberpunk: { label: 'Cyberpunk', colors: cyberpunk },
	fantasia: { label: 'Fantasia', colors: fantasy },
	terror: { label: 'Terror', colors: horror },
	scifi: { label: 'Sci-fi', colors: sciFi },
	contraste: { label: 'Alto contraste', colors: highContrast },
	pixel: { label: 'Pixel 8-bit', colors: retroTerminal },
} as const satisfies Record<string, ThemePreset>;

export type ThemePresetName = keyof typeof THEME_PRESETS;

export const DEFAULT_PRESET: ThemePresetName = 'pedra';
