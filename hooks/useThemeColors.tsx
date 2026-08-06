/**
 * @fileoverview Runtime theme provider. Colours, font family and font size are
 * generated per story by the AI and persisted with the save game, so everything
 * here must resolve at runtime — there is no build-time theme.
 *
 * The provider exposes the theme in two shapes so components can pick whichever
 * fits: a plain `ThemeColors` object (for inline `style={{}}`) and the
 * `--theme-*` CSS custom properties applied to `document.documentElement`
 * (for CSS and for the `.theme-*` / `.retro-*` utility classes in `index.html`).
 * The custom property **names** live in `constants/tokens.ts`; this module is
 * the only writer of their values.
 *
 * @module hooks/useThemeColors
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { ThemeColors, DEFAULT_THEME_COLORS, DEFAULT_FONT_FAMILY, DEFAULT_FONT_SIZE } from '../types';
import { getFontByFamily, buildFontFamily, DEFAULT_FONT } from '../constants/fonts';
import { THEME_CSS_VARS } from '../constants/tokens';

/**
 * Keys of {@link ThemeColors} whose value is a CSS colour.
 * Excludes `fontFamily` (a font name) and `fontSize` (a numeric multiplier),
 * which is what makes {@link getColor} able to promise a `string` return.
 */
export type ThemeColorName = Exclude<keyof ThemeColors, 'fontFamily' | 'fontSize'>;

/**
 * Merges partial theme colors with defaults, ensuring no undefined values.
 * Any missing or undefined color/font falls back to the default.
 */
export function mergeWithDefaults(colors: Partial<ThemeColors> | undefined | null): ThemeColors {
	if (!colors) return DEFAULT_THEME_COLORS;

	return {
		background: colors.background || DEFAULT_THEME_COLORS.background,
		backgroundSecondary: colors.backgroundSecondary || DEFAULT_THEME_COLORS.backgroundSecondary,
		backgroundAccent: colors.backgroundAccent || DEFAULT_THEME_COLORS.backgroundAccent,
		text: colors.text || DEFAULT_THEME_COLORS.text,
		textSecondary: colors.textSecondary || DEFAULT_THEME_COLORS.textSecondary,
		textAccent: colors.textAccent || DEFAULT_THEME_COLORS.textAccent,
		border: colors.border || DEFAULT_THEME_COLORS.border,
		borderStrong: colors.borderStrong || DEFAULT_THEME_COLORS.borderStrong,
		buttonPrimary: colors.buttonPrimary || DEFAULT_THEME_COLORS.buttonPrimary,
		buttonPrimaryText: colors.buttonPrimaryText || DEFAULT_THEME_COLORS.buttonPrimaryText,
		buttonSecondary: colors.buttonSecondary || DEFAULT_THEME_COLORS.buttonSecondary,
		buttonSecondaryText: colors.buttonSecondaryText || DEFAULT_THEME_COLORS.buttonSecondaryText,
		success: colors.success || DEFAULT_THEME_COLORS.success,
		warning: colors.warning || DEFAULT_THEME_COLORS.warning,
		danger: colors.danger || DEFAULT_THEME_COLORS.danger,
		shadow: colors.shadow || DEFAULT_THEME_COLORS.shadow,
		fontFamily: colors.fontFamily || DEFAULT_THEME_COLORS.fontFamily,
		fontSize: colors.fontSize ?? DEFAULT_THEME_COLORS.fontSize,
	};
}

/**
 * Gets a specific colour value with fallback to the default palette.
 * Use this when you need a single colour and want to ensure it is never undefined.
 *
 * @param colors - A partial (or missing) palette, e.g. the one stored on a save game.
 * @param key - A colour key. Font keys are intentionally not accepted; read
 *              `fontFamily` / `fontSize` from the context instead.
 */
export function getColor(colors: Partial<ThemeColors> | undefined | null, key: ThemeColorName): string {
	return colors?.[key] || DEFAULT_THEME_COLORS[key];
}

/**
 * Context value for theme colors and font management.
 */
interface ThemeColorsContextValue {
	/** Current active theme colors (always complete, never undefined) */
	colors: ThemeColors;
	/** Set colors directly (used when loading a game) - handles undefined/partial */
	setColors: (colors: Partial<ThemeColors> | undefined | null) => void;
	/** Reset to default colors */
	resetColors: () => void;
	/** Whether colors are currently being generated */
	isGenerating: boolean;
	/** Set the generating state */
	setIsGenerating: (generating: boolean) => void;
	/** CSS variables object for inline styles */
	cssVariables: React.CSSProperties;
	/** Get a single colour with fallback to default */
	getColor: (key: ThemeColorName) => string;
	/** Current font family name */
	fontFamily: string;
	/** CSS font-family value with fallbacks (e.g., "'Orbitron', sans-serif") */
	fontFamilyCSS: string;
	/** Current font size multiplier (1.0 = 100%) */
	fontSize: number;
}

const ThemeColorsContext = createContext<ThemeColorsContextValue | undefined>(undefined);

/**
 * Gets the CSS font-family value with fallbacks for a given font family name.
 */
function getFontFamilyCSSValue(fontFamilyName: string | undefined): string {
	const font = fontFamilyName ? getFontByFamily(fontFamilyName) : DEFAULT_FONT;
	if (font) {
		return buildFontFamily(font);
	}
	// Fallback if font not found
	return `'${fontFamilyName || DEFAULT_FONT_FAMILY}', sans-serif`;
}

/**
 * Resolves the `--theme-*` values for a complete palette.
 * Single source for both {@link colorsToCssVariables} and {@link applyColorsToRoot},
 * so the two can never drift apart.
 */
function resolveThemeCssVarEntries(colors: ThemeColors): Array<[string, string]> {
	const fontFamilyCSS = getFontFamilyCSSValue(colors.fontFamily);
	const fontSize = colors.fontSize ?? DEFAULT_FONT_SIZE;

	return [
		[THEME_CSS_VARS.background, colors.background],
		[THEME_CSS_VARS.backgroundSecondary, colors.backgroundSecondary],
		[THEME_CSS_VARS.backgroundAccent, colors.backgroundAccent],
		[THEME_CSS_VARS.text, colors.text],
		[THEME_CSS_VARS.textSecondary, colors.textSecondary],
		[THEME_CSS_VARS.textAccent, colors.textAccent],
		[THEME_CSS_VARS.border, colors.border],
		[THEME_CSS_VARS.borderStrong, colors.borderStrong],
		[THEME_CSS_VARS.buttonPrimary, colors.buttonPrimary],
		[THEME_CSS_VARS.buttonPrimaryText, colors.buttonPrimaryText],
		[THEME_CSS_VARS.buttonSecondary, colors.buttonSecondary],
		[THEME_CSS_VARS.buttonSecondaryText, colors.buttonSecondaryText],
		[THEME_CSS_VARS.success, colors.success],
		[THEME_CSS_VARS.warning, colors.warning],
		[THEME_CSS_VARS.danger, colors.danger],
		[THEME_CSS_VARS.shadow, colors.shadow],
		[THEME_CSS_VARS.fontFamily, fontFamilyCSS],
		[THEME_CSS_VARS.fontSize, `${fontSize}`],
	];
}

/**
 * Converts ThemeColors to CSS custom properties for use in style attributes.
 */
function colorsToCssVariables(colors: ThemeColors): React.CSSProperties {
	const style: Record<string, string> = {};
	for (const [name, value] of resolveThemeCssVarEntries(colors)) {
		style[name] = value;
	}
	return style as React.CSSProperties;
}

/** ID for the injected theme style tag */
const THEME_STYLE_ID = 'storywell-theme-font-override';

/**
 * Injects or updates a style tag with `!important` font rules.
 *
 * NOTE: this is a specificity hammer that exists because most organisms still
 * style themselves with inline `style={{}}`, which no stylesheet rule can beat.
 * As components migrate to the atoms in `components/atoms` (which read the font
 * from the cascade instead of inlining it), this selector can be shrunk and
 * eventually deleted.
 */
function injectFontStyleTag(fontFamilyCSS: string, fontSize: number): void {
	let styleTag = document.getElementById(THEME_STYLE_ID) as HTMLStyleElement | null;

	if (!styleTag) {
		styleTag = document.createElement('style');
		styleTag.id = THEME_STYLE_ID;
		document.head.appendChild(styleTag);
	}

	// Use high specificity and !important to override all inline styles
	styleTag.textContent = `
		/* Theme Font Override - Injected by useThemeColors */
		html {
			font-size: ${fontSize * 100}% !important;
		}

		html, body, #root, #root *,
		div, span, p, h1, h2, h3, h4, h5, h6,
		button, input, textarea, select, label,
		a, li, ul, ol, table, th, td {
			font-family: ${fontFamilyCSS} !important;
		}

		/* Ensure CSS variable is also updated */
		:root {
			${THEME_CSS_VARS.fontFamily}: ${fontFamilyCSS};
			${THEME_CSS_VARS.fontSize}: ${fontSize};
		}

		body {
			font-family: ${fontFamilyCSS} !important;
		}

		.retro-input {
			font-family: ${fontFamilyCSS} !important;
		}
	`;
}

/**
 * Applies theme colors and font to the document root as CSS variables.
 * This allows global access to theme colors via CSS var(--theme-*).
 * Font is injected via style tag with !important to override all inline styles.
 */
function applyColorsToRoot(colors: ThemeColors): void {
	const root = document.documentElement;

	for (const [name, value] of resolveThemeCssVarEntries(colors)) {
		root.style.setProperty(name, value);
	}

	// Inject font override style tag with !important
	injectFontStyleTag(getFontFamilyCSSValue(colors.fontFamily), colors.fontSize ?? DEFAULT_FONT_SIZE);

	// Also update body background and text color for immediate visual effect
	document.body.style.backgroundColor = colors.background;
	document.body.style.color = colors.text;
}

interface ThemeColorsProviderProps {
	children: ReactNode;
	/** Initial colors (optional, defaults to DEFAULT_THEME_COLORS) */
	initialColors?: ThemeColors;
}

/**
 * Provider component for the theme colors context.
 * Wrap your app with this to enable dynamic theming.
 */
export const ThemeColorsProvider: React.FC<ThemeColorsProviderProps> = ({ children, initialColors }) => {
	const [colors, setColorsState] = useState<ThemeColors>(initialColors || DEFAULT_THEME_COLORS);
	const [isGenerating, setIsGenerating] = useState(false);

	// Apply colors to the document root whenever they change.
	// This also covers the initial mount, so `initialColors` is honoured on the
	// very first paint instead of being briefly overwritten by the defaults.
	useEffect(() => {
		applyColorsToRoot(colors);
	}, [colors]);

	const setColors = useCallback((newColors: Partial<ThemeColors> | undefined | null) => {
		// Always merge with defaults to ensure no undefined values
		setColorsState(mergeWithDefaults(newColors));
	}, []);

	const resetColors = useCallback(() => {
		setColorsState(DEFAULT_THEME_COLORS);
	}, []);

	// Helper to get a single colour with fallback
	const getColorFromContext = useCallback(
		(key: ThemeColorName): string => colors[key] || DEFAULT_THEME_COLORS[key],
		[colors]
	);

	const cssVariables = useMemo(() => colorsToCssVariables(colors), [colors]);

	// Font values
	const fontFamily = colors.fontFamily || DEFAULT_FONT_FAMILY;
	const fontFamilyCSS = useMemo(() => getFontFamilyCSSValue(colors.fontFamily), [colors.fontFamily]);
	const fontSize = colors.fontSize ?? DEFAULT_FONT_SIZE;

	const value = useMemo(
		() => ({
			colors,
			setColors,
			resetColors,
			isGenerating,
			setIsGenerating,
			cssVariables,
			getColor: getColorFromContext,
			fontFamily,
			fontFamilyCSS,
			fontSize,
		}),
		[
			colors,
			setColors,
			resetColors,
			isGenerating,
			cssVariables,
			getColorFromContext,
			fontFamily,
			fontFamilyCSS,
			fontSize,
		]
	);

	return <ThemeColorsContext.Provider value={value}>{children}</ThemeColorsContext.Provider>;
};

/**
 * Hook to access and manage theme colors.
 * Must be used within a ThemeColorsProvider.
 */
export const useThemeColors = (): ThemeColorsContextValue => {
	const context = useContext(ThemeColorsContext);
	if (!context) {
		throw new Error('useThemeColors must be used within a ThemeColorsProvider');
	}
	return context;
};

/**
 * Utility hook to get just the colors without the setters.
 * Useful for components that only need to read colors.
 */
export const useColors = (): ThemeColors => {
	const { colors } = useThemeColors();
	return colors;
};

/**
 * Non-throwing variant of {@link useColors}: falls back to
 * {@link DEFAULT_THEME_COLORS} when rendered outside a `ThemeColorsProvider`.
 *
 * This is what the design-system atoms use. Atoms are leaf presentational
 * components and must stay renderable in isolation (tests, previews, error
 * boundaries) without every call site having to install a provider. Application
 * code that *manages* the theme should keep using {@link useThemeColors}, which
 * fails loudly when the provider is missing.
 */
export const useColorsSafe = (): ThemeColors => {
	const context = useContext(ThemeColorsContext);
	return context ? context.colors : DEFAULT_THEME_COLORS;
};

export default useThemeColors;
