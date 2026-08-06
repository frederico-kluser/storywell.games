/**
 * @fileoverview Design tokens — the single source of truth for the visual scales
 * of storywell.games (spacing, radius, retro shadows, icon sizes, z-index,
 * animation durations) and for the names of the `--theme-*` CSS custom properties.
 *
 * Why this file exists
 * --------------------
 * The codebase historically had three competing colour systems: CSS custom
 * properties declared in `index.html`, inline `style={{ ... colors.* }}` coming
 * from `useThemeColors()`, and hardcoded Tailwind utilities (`bg-stone-900`…).
 * Values such as the retro shadow `4px 4px 0px` were duplicated inline in five
 * components *and* in the stylesheet, and `z-50` was hardcoded in every modal.
 *
 * Tokens here are **static scales** (they never change at runtime). Anything
 * that *does* change at runtime — every colour, the font family and the font
 * size — is produced per story by the AI and must be read from
 * `useThemeColors()` / the `--theme-*` custom properties. `THEME_CSS_VARS`
 * below is the only place allowed to spell those property names as literals.
 *
 * @module constants/tokens
 */

import type React from 'react';
import type { ThemeColors } from '../types';

/* -------------------------------------------------------------------------- */
/* Icon / component typing helpers                                            */
/* -------------------------------------------------------------------------- */

/**
 * A renderable icon component. Compatible with every `lucide-react` icon
 * (the project's icon library) and with any custom SVG component that accepts
 * `className` / `style`.
 */
export type IconComponent = React.ComponentType<any>;

/* -------------------------------------------------------------------------- */
/* Spacing                                                                     */
/* -------------------------------------------------------------------------- */

/** Spacing scale, in `rem`. Mirrors the Tailwind 4px grid used across the app. */
export const SPACING = {
	none: '0rem',
	xs: '0.25rem',
	sm: '0.5rem',
	md: '0.75rem',
	lg: '1rem',
	xl: '1.5rem',
	'2xl': '2rem',
	'3xl': '3rem',
} as const;

export type SpacingToken = keyof typeof SPACING;

/** Equivalent Tailwind gap utilities, for components composed with classes. */
export const GAP_CLASS = {
	none: 'gap-0',
	xs: 'gap-1',
	sm: 'gap-2',
	md: 'gap-3',
	lg: 'gap-4',
	xl: 'gap-6',
	'2xl': 'gap-8',
	'3xl': 'gap-12',
} as const;

/* -------------------------------------------------------------------------- */
/* Radius                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Border radius scale. The retro aesthetic of the app is mostly square, so
 * `none` is the default for panels and buttons; `full` is reserved for pills,
 * avatars and toggles.
 */
export const RADIUS = {
	none: '0',
	sm: '0.125rem',
	md: '0.25rem',
	lg: '0.5rem',
	xl: '0.75rem',
	full: '9999px',
} as const;

export type RadiusToken = keyof typeof RADIUS;

/* -------------------------------------------------------------------------- */
/* Retro shadow                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Hard offset shadows that give the app its "retro sticker" look.
 * Previously inline in `App.tsx`, `CharacterZoomModal`, `TutorialModal` and
 * duplicated in the `.retro-btn` / `.retro-input` rules of `index.html`.
 */
export const RETRO_SHADOW_OFFSET = {
	none: '',
	sm: '4px 4px 0px',
	md: '8px 8px 0px',
	lg: '12px 12px 0px',
} as const;

export type RetroShadowToken = keyof typeof RETRO_SHADOW_OFFSET;

/** Halved offsets used while a control is pressed (`.retro-btn:active`). */
export const RETRO_SHADOW_PRESSED_OFFSET = {
	none: '',
	sm: '2px 2px 0px',
	md: '4px 4px 0px',
	lg: '6px 6px 0px',
} as const;

/**
 * Builds a `box-shadow` value from the retro scale and a runtime theme colour.
 *
 * @param color - Any CSS colour; in practice `colors.shadow` from `useThemeColors()`.
 * @param size - Token from {@link RETRO_SHADOW_OFFSET}. Defaults to `sm`.
 * @returns The `box-shadow` string, or `undefined` for the `none` token so it
 *          can be spread into a style object without emitting an empty value.
 *
 * @example
 * style={{ boxShadow: retroShadow(colors.shadow, 'lg') }}
 */
export const retroShadow = (color: string, size: RetroShadowToken = 'sm'): string | undefined => {
	const offset = RETRO_SHADOW_OFFSET[size];
	return offset ? `${offset} ${color}` : undefined;
};

/** Pressed-state counterpart of {@link retroShadow}. */
export const retroShadowPressed = (color: string, size: RetroShadowToken = 'sm'): string | undefined => {
	const offset = RETRO_SHADOW_PRESSED_OFFSET[size];
	return offset ? `${offset} ${color}` : undefined;
};

/* -------------------------------------------------------------------------- */
/* Icon & spinner sizes                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The five icon sizes that were previously written ad-hoc across the codebase
 * (`w-3`, `w-3.5`, `w-4`, `w-5`, `w-6`), now named.
 */
export const ICON_SIZE_CLASS = {
	xs: 'w-3 h-3',
	sm: 'w-3.5 h-3.5',
	md: 'w-4 h-4',
	lg: 'w-5 h-5',
	xl: 'w-6 h-6',
} as const;

export type IconSizeToken = keyof typeof ICON_SIZE_CLASS;

/** Same scale expressed in pixels, for SVG `size` props and inline styles. */
export const ICON_SIZE_PX = {
	xs: 12,
	sm: 14,
	md: 16,
	lg: 20,
	xl: 24,
} as const;

/** Avatar / thumbnail scale. */
export const AVATAR_SIZE_CLASS = {
	xs: 'w-6 h-6',
	sm: 'w-8 h-8',
	md: 'w-10 h-10',
	lg: 'w-14 h-14',
	xl: 'w-20 h-20',
} as const;

export type AvatarSizeToken = keyof typeof AVATAR_SIZE_CLASS;

/* -------------------------------------------------------------------------- */
/* Control sizes                                                               */
/* -------------------------------------------------------------------------- */

/** Padding + font size for interactive controls (buttons, inputs, selects). */
export const CONTROL_SIZE_CLASS = {
	sm: 'px-3 py-1.5 text-xs',
	md: 'px-4 py-2 text-sm',
	lg: 'px-6 py-3 text-base',
} as const;

export type ControlSizeToken = keyof typeof CONTROL_SIZE_CLASS;

/** Square padding for icon-only controls, aligned with {@link CONTROL_SIZE_CLASS}. */
export const ICON_CONTROL_SIZE_CLASS = {
	sm: 'p-1',
	md: 'p-1.5',
	lg: 'p-2',
} as const;

/* -------------------------------------------------------------------------- */
/* Layering                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Stacking order. Every modal in the app used a bare `z-50`; toasts had no
 * dedicated layer at all and could end up underneath a modal.
 */
export const Z_INDEX = {
	base: 0,
	dropdown: 10,
	sticky: 20,
	header: 30,
	overlay: 40,
	modal: 50,
	toast: 60,
	tooltip: 70,
} as const;

export type ZIndexToken = keyof typeof Z_INDEX;

/** Tailwind class equivalents of {@link Z_INDEX}. */
export const Z_INDEX_CLASS = {
	base: 'z-0',
	dropdown: 'z-10',
	sticky: 'z-20',
	header: 'z-30',
	overlay: 'z-40',
	modal: 'z-50',
	toast: 'z-[60]',
	tooltip: 'z-[70]',
} as const;

/* -------------------------------------------------------------------------- */
/* Motion                                                                      */
/* -------------------------------------------------------------------------- */

/** Animation / transition durations in milliseconds. */
export const DURATION_MS = {
	instant: 75,
	fast: 150,
	normal: 300,
	slow: 500,
	slower: 1000,
} as const;

export type DurationToken = keyof typeof DURATION_MS;

/** Same scale as CSS time values. */
export const DURATION = {
	instant: '75ms',
	fast: '150ms',
	normal: '300ms',
	slow: '500ms',
	slower: '1000ms',
} as const;

/**
 * Animation utility classes declared in `index.html`. Referencing them through
 * this map keeps the set discoverable and prevents typos in class strings.
 */
export const ANIMATION_CLASS = {
	fadeIn: 'animate-fade-in',
	slideUp: 'animate-slide-up',
	slideLeft: 'animate-slide-left',
	slideRight: 'animate-slide-right',
	scaleIn: 'animate-scale-in',
	shimmer: 'animate-shimmer',
	pulseGlow: 'animate-pulse-glow',
	spin: 'animate-spin',
} as const;

export type AnimationToken = keyof typeof ANIMATION_CLASS;

/* -------------------------------------------------------------------------- */
/* Shared interaction classes                                                  */
/* -------------------------------------------------------------------------- */

/** Focus ring applied to every focusable atom, for keyboard accessibility. */
export const FOCUS_RING_CLASS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1';

/** Disabled affordance shared by every interactive atom. */
export const DISABLED_CLASS = 'disabled:opacity-50 disabled:cursor-not-allowed';

/** Opacity used for disabled non-button elements. */
export const DISABLED_OPACITY = 0.5;

/* -------------------------------------------------------------------------- */
/* Theme CSS custom properties                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Maps each {@link ThemeColors} key to the `--theme-*` CSS custom property that
 * carries it at runtime.
 *
 * This is the **only** module allowed to spell those property names literally;
 * `hooks/useThemeColors.tsx` writes them through this map, and any consumer that
 * needs `var(--theme-…)` should go through {@link themeVar}.
 */
export const THEME_CSS_VARS = {
	background: '--theme-bg',
	backgroundSecondary: '--theme-bg-secondary',
	backgroundAccent: '--theme-bg-accent',
	text: '--theme-text',
	textSecondary: '--theme-text-secondary',
	textAccent: '--theme-text-accent',
	border: '--theme-border',
	borderStrong: '--theme-border-strong',
	buttonPrimary: '--theme-btn-primary',
	buttonPrimaryText: '--theme-btn-primary-text',
	buttonSecondary: '--theme-btn-secondary',
	buttonSecondaryText: '--theme-btn-secondary-text',
	success: '--theme-success',
	warning: '--theme-warning',
	danger: '--theme-danger',
	shadow: '--theme-shadow',
	fontFamily: '--theme-font',
	fontSize: '--theme-font-size',
} as const satisfies Record<keyof ThemeColors, string>;

export type ThemeColorKey = keyof typeof THEME_CSS_VARS;
export type ThemeCssVarName = (typeof THEME_CSS_VARS)[ThemeColorKey];

/** All `--theme-*` property names, in declaration order. */
export const THEME_CSS_VAR_NAMES = Object.values(THEME_CSS_VARS) as ThemeCssVarName[];

/**
 * Returns the `var(--theme-*)` reference for a theme key.
 *
 * @example
 * <div style={{ color: themeVar('textAccent') }} />
 */
export const themeVar = (key: ThemeColorKey): string => `var(${THEME_CSS_VARS[key]})`;

/**
 * Returns the `var(--theme-*, fallback)` reference for a theme key.
 * Useful when the element may render before the provider has applied the theme.
 */
export const themeVarWithFallback = (key: ThemeColorKey, fallback: string): string =>
	`var(${THEME_CSS_VARS[key]}, ${fallback})`;

/* -------------------------------------------------------------------------- */
/* Aggregate                                                                   */
/* -------------------------------------------------------------------------- */

/** Every static scale in one object, handy for documentation and tests. */
export const TOKENS = {
	spacing: SPACING,
	radius: RADIUS,
	retroShadow: RETRO_SHADOW_OFFSET,
	iconSize: ICON_SIZE_CLASS,
	iconSizePx: ICON_SIZE_PX,
	avatarSize: AVATAR_SIZE_CLASS,
	controlSize: CONTROL_SIZE_CLASS,
	zIndex: Z_INDEX,
	duration: DURATION_MS,
	animation: ANIMATION_CLASS,
	themeCssVars: THEME_CSS_VARS,
} as const;
