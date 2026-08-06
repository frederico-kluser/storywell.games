import {
	AVATAR_SIZE_CLASS,
	CONTROL_SIZE_CLASS,
	DURATION,
	DURATION_MS,
	ICON_SIZE_CLASS,
	ICON_SIZE_PX,
	RETRO_SHADOW_OFFSET,
	RETRO_SHADOW_PRESSED_OFFSET,
	THEME_CSS_VARS,
	THEME_CSS_VAR_NAMES,
	TOKENS,
	Z_INDEX,
	Z_INDEX_CLASS,
	retroShadow,
	retroShadowPressed,
	themeVar,
	themeVarWithFallback,
} from '../../constants/tokens';
import { DEFAULT_THEME_COLORS } from '../../types';

describe('retro shadow tokens', () => {
	it('exposes the three offsets that were previously inlined', () => {
		expect(RETRO_SHADOW_OFFSET.sm).toBe('4px 4px 0px');
		expect(RETRO_SHADOW_OFFSET.md).toBe('8px 8px 0px');
		expect(RETRO_SHADOW_OFFSET.lg).toBe('12px 12px 0px');
	});

	it('builds a box-shadow from a runtime colour', () => {
		expect(retroShadow('#1c1917', 'lg')).toBe('12px 12px 0px #1c1917');
		expect(retroShadow('#1c1917')).toBe('4px 4px 0px #1c1917');
	});

	it('returns undefined for the none token so it can be spread safely', () => {
		expect(retroShadow('#000', 'none')).toBeUndefined();
		expect(retroShadowPressed('#000', 'none')).toBeUndefined();
	});

	it('halves the offset for the pressed state', () => {
		expect(retroShadowPressed('#000', 'sm')).toBe('2px 2px 0px #000');
		expect(RETRO_SHADOW_PRESSED_OFFSET.lg).toBe('6px 6px 0px');
	});
});

describe('theme CSS custom properties', () => {
	it('covers every ThemeColors key', () => {
		const themeKeys = Object.keys(DEFAULT_THEME_COLORS).sort();
		expect(Object.keys(THEME_CSS_VARS).sort()).toEqual(themeKeys);
	});

	it('maps to unique --theme-* names', () => {
		const names = Object.values(THEME_CSS_VARS);
		expect(new Set(names).size).toBe(names.length);
		names.forEach((name) => expect(name.startsWith('--theme-')).toBe(true));
	});

	it('exposes the names as an array', () => {
		expect(THEME_CSS_VAR_NAMES).toHaveLength(Object.keys(THEME_CSS_VARS).length);
	});

	it('builds var() references', () => {
		expect(themeVar('background')).toBe('var(--theme-bg)');
		expect(themeVarWithFallback('text', '#000')).toBe('var(--theme-text, #000)');
	});
});

describe('scales', () => {
	it('names the five icon sizes that were previously ad-hoc', () => {
		expect(Object.keys(ICON_SIZE_CLASS)).toEqual(['xs', 'sm', 'md', 'lg', 'xl']);
		expect(ICON_SIZE_CLASS.xs).toBe('w-3 h-3');
		expect(ICON_SIZE_CLASS.sm).toBe('w-3.5 h-3.5');
		expect(ICON_SIZE_PX.xl).toBe(24);
	});

	it('keeps modals below toasts in the stacking order', () => {
		expect(Z_INDEX.modal).toBeLessThan(Z_INDEX.toast);
		expect(Z_INDEX_CLASS.modal).toBe('z-50');
		expect(Z_INDEX_CLASS.toast).toBe('z-[60]');
	});

	it('keeps the ms and CSS duration scales in sync', () => {
		Object.keys(DURATION_MS).forEach((key) => {
			const token = key as keyof typeof DURATION_MS;
			expect(DURATION[token]).toBe(`${DURATION_MS[token]}ms`);
		});
	});

	it('exposes control and avatar scales', () => {
		expect(Object.keys(CONTROL_SIZE_CLASS)).toEqual(['sm', 'md', 'lg']);
		expect(Object.keys(AVATAR_SIZE_CLASS)).toEqual(['xs', 'sm', 'md', 'lg', 'xl']);
	});

	it('aggregates every scale under TOKENS', () => {
		expect(TOKENS.retroShadow).toBe(RETRO_SHADOW_OFFSET);
		expect(TOKENS.themeCssVars).toBe(THEME_CSS_VARS);
	});
});
