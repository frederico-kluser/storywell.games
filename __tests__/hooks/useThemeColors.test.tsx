import React from 'react';
import { render, screen, act } from '@testing-library/react';
import {
	ThemeColorsProvider,
	getColor,
	mergeWithDefaults,
	useColors,
	useColorsSafe,
	useThemeColors,
} from '../../hooks/useThemeColors';
import { THEME_CSS_VARS, THEME_CSS_VAR_NAMES } from '../../constants/tokens';
import { DEFAULT_FONT_SIZE, DEFAULT_THEME_COLORS, ThemeColors } from '../../types';

const CYBERPUNK: ThemeColors = {
	...DEFAULT_THEME_COLORS,
	background: '#0a0a12',
	text: '#00ffcc',
	borderStrong: '#ff00aa',
	fontFamily: 'Orbitron',
	fontSize: 1.25,
};

const readVar = (name: string) => document.documentElement.style.getPropertyValue(name);

describe('mergeWithDefaults', () => {
	it('returns the defaults for a missing palette', () => {
		expect(mergeWithDefaults(undefined)).toEqual(DEFAULT_THEME_COLORS);
		expect(mergeWithDefaults(null)).toEqual(DEFAULT_THEME_COLORS);
	});

	it('fills the gaps of a partial palette', () => {
		const merged = mergeWithDefaults({ background: '#111111' });
		expect(merged.background).toBe('#111111');
		expect(merged.text).toBe(DEFAULT_THEME_COLORS.text);
		expect(merged.fontFamily).toBe(DEFAULT_THEME_COLORS.fontFamily);
	});

	it('keeps a font size of zero-ish values via ?? instead of ||', () => {
		expect(mergeWithDefaults({ fontSize: 0.5 }).fontSize).toBe(0.5);
	});
});

describe('getColor', () => {
	it('falls back to the default palette', () => {
		expect(getColor(undefined, 'text')).toBe(DEFAULT_THEME_COLORS.text);
		expect(getColor({}, 'danger')).toBe(DEFAULT_THEME_COLORS.danger);
	});

	it('returns the provided colour', () => {
		expect(getColor({ danger: '#ff0000' }, 'danger')).toBe('#ff0000');
	});

	it('always returns a string', () => {
		const value: string = getColor({ background: '#fff' }, 'background');
		expect(typeof value).toBe('string');
	});
});

describe('ThemeColorsProvider', () => {
	const Probe: React.FC = () => {
		const { colors, fontSize, fontFamily, getColor: get } = useThemeColors();
		return (
			<div>
				<span data-testid="bg">{colors.background}</span>
				<span data-testid="font">{fontFamily}</span>
				<span data-testid="size">{fontSize}</span>
				<span data-testid="accent">{get('textAccent')}</span>
			</div>
		);
	};

	it('applies the default palette on mount', () => {
		render(
			<ThemeColorsProvider>
				<Probe />
			</ThemeColorsProvider>
		);
		expect(screen.getByTestId('bg')).toHaveTextContent(DEFAULT_THEME_COLORS.background);
		expect(readVar(THEME_CSS_VARS.background)).toBe(DEFAULT_THEME_COLORS.background);
	});

	it('honours initialColors without flashing back to the defaults', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Probe />
			</ThemeColorsProvider>
		);
		// Regression guard: a second mount effect used to re-apply the defaults
		// *after* the [colors] effect, overwriting the initial theme.
		expect(readVar(THEME_CSS_VARS.background)).toBe(CYBERPUNK.background);
		expect(readVar(THEME_CSS_VARS.text)).toBe(CYBERPUNK.text);
		expect(document.body.style.backgroundColor).toBe('rgb(10, 10, 18)');
	});

	it('writes every --theme-* custom property declared in the token map', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Probe />
			</ThemeColorsProvider>
		);
		THEME_CSS_VAR_NAMES.forEach((name) => {
			expect(readVar(name)).not.toBe('');
		});
	});

	it('updates the document when setColors is called', () => {
		let setColors: (c: Partial<ThemeColors> | undefined | null) => void = () => undefined;
		const Setter: React.FC = () => {
			setColors = useThemeColors().setColors;
			return null;
		};

		render(
			<ThemeColorsProvider>
				<Setter />
				<Probe />
			</ThemeColorsProvider>
		);

		act(() => setColors({ background: '#123456' }));

		expect(screen.getByTestId('bg')).toHaveTextContent('#123456');
		expect(readVar(THEME_CSS_VARS.background)).toBe('#123456');
	});

	it('resets back to the defaults', () => {
		let reset: () => void = () => undefined;
		const Resetter: React.FC = () => {
			reset = useThemeColors().resetColors;
			return null;
		};

		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Resetter />
				<Probe />
			</ThemeColorsProvider>
		);

		act(() => reset());
		expect(screen.getByTestId('bg')).toHaveTextContent(DEFAULT_THEME_COLORS.background);
	});

	it('exposes the font family and size', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Probe />
			</ThemeColorsProvider>
		);
		expect(screen.getByTestId('font')).toHaveTextContent('Orbitron');
		expect(screen.getByTestId('size')).toHaveTextContent('1.25');
		expect(readVar(THEME_CSS_VARS.fontSize)).toBe('1.25');
	});

	it('injects the font override style tag exactly once', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Probe />
			</ThemeColorsProvider>
		);
		const tags = document.querySelectorAll('#storywell-theme-font-override');
		expect(tags).toHaveLength(1);
		expect(tags[0].textContent).toContain('Orbitron');
		expect(tags[0].textContent).toContain('125%');
	});

	it('exposes cssVariables for inline style usage', () => {
		let vars: Record<string, string> = {};
		const Reader: React.FC = () => {
			vars = useThemeColors().cssVariables as Record<string, string>;
			return null;
		};
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<Reader />
			</ThemeColorsProvider>
		);
		expect(vars[THEME_CSS_VARS.background]).toBe(CYBERPUNK.background);
		expect(Object.keys(vars)).toHaveLength(THEME_CSS_VAR_NAMES.length);
	});

	it('falls back to the default font size when none is stored', () => {
		render(
			<ThemeColorsProvider initialColors={{ ...DEFAULT_THEME_COLORS, fontSize: undefined }}>
				<Probe />
			</ThemeColorsProvider>
		);
		expect(screen.getByTestId('size')).toHaveTextContent(String(DEFAULT_FONT_SIZE));
	});
});

describe('useThemeColors outside a provider', () => {
	it('throws loudly', () => {
		const Broken: React.FC = () => {
			useThemeColors();
			return null;
		};
		const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		expect(() => render(<Broken />)).toThrow('useThemeColors must be used within a ThemeColorsProvider');
		spy.mockRestore();
	});
});

describe('useColors and useColorsSafe', () => {
	const ColorsProbe: React.FC<{ safe?: boolean }> = ({ safe = false }) => {
		const colors = safe ? useColorsSafe() : useColors();
		return <span data-testid="value">{colors.background}</span>;
	};

	it('useColors reads the active palette', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<ColorsProbe />
			</ThemeColorsProvider>
		);
		expect(screen.getByTestId('value')).toHaveTextContent(CYBERPUNK.background);
	});

	it('useColorsSafe reads the active palette inside a provider', () => {
		render(
			<ThemeColorsProvider initialColors={CYBERPUNK}>
				<ColorsProbe safe />
			</ThemeColorsProvider>
		);
		expect(screen.getByTestId('value')).toHaveTextContent(CYBERPUNK.background);
	});

	it('useColorsSafe falls back to the defaults outside a provider', () => {
		render(<ColorsProbe safe />);
		expect(screen.getByTestId('value')).toHaveTextContent(DEFAULT_THEME_COLORS.background);
	});
});
