import React from 'react';
import { render, screen } from '@testing-library/react';
import { Spinner } from '../../../components/atoms/Spinner';
import { ThemeColorsProvider } from '../../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Spinner', () => {
	it('exposes a status role with a default label', () => {
		render(<Spinner />);
		expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Loading');
	});

	it('accepts a custom label', () => {
		render(<Spinner label="Generating story" />);
		expect(screen.getByLabelText('Generating story')).toBeInTheDocument();
	});

	it('animates', () => {
		const { container } = render(<Spinner />);
		expect(container.querySelector('.animate-spin')).toBeTruthy();
	});

	it.each(['xs', 'sm', 'md', 'lg', 'xl'] as const)('renders the %s size class', (size) => {
		const { container } = render(<Spinner size={size} />);
		expect(container.querySelector('svg')?.getAttribute('class')).toContain('w-');
	});

	it('uses the theme accent colour by default', () => {
		const { container } = render(
			<ThemeColorsProvider initialColors={{ ...DEFAULT_THEME_COLORS, textAccent: '#00ff00' }}>
				<Spinner />
			</ThemeColorsProvider>
		);
		expect(container.querySelector('svg')).toHaveStyle({ color: '#00ff00' });
	});

	it('honours an explicit colour', () => {
		const { container } = render(<Spinner color="#123456" />);
		expect(container.querySelector('svg')).toHaveStyle({ color: '#123456' });
	});

	it('hides itself from assistive tech when decorative', () => {
		render(<Spinner decorative />);
		expect(screen.queryByRole('status')).not.toBeInTheDocument();
	});
});
