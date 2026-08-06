import React from 'react';
import { render, screen } from '@testing-library/react';
import { ProgressBar, toPercent } from '../../../components/atoms/ProgressBar';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('toPercent', () => {
	it('clamps into 0..100', () => {
		expect(toPercent(-5, 100)).toBe(0);
		expect(toPercent(150, 100)).toBe(100);
		expect(toPercent(25, 50)).toBe(50);
	});

	it('guards against a non-positive or non-finite max', () => {
		expect(toPercent(10, 0)).toBe(0);
		expect(toPercent(10, -1)).toBe(0);
		expect(toPercent(Number.NaN, 100)).toBe(0);
	});
});

describe('ProgressBar', () => {
	it('exposes the ARIA progressbar contract', () => {
		render(<ProgressBar value={30} max={60} label="Loading assets" />);
		const bar = screen.getByRole('progressbar', { name: 'Loading assets' });
		expect(bar).toHaveAttribute('aria-valuenow', '30');
		expect(bar).toHaveAttribute('aria-valuemax', '60');
		expect(bar).toHaveAttribute('aria-valuemin', '0');
	});

	it('omits the value attributes when indeterminate', () => {
		render(<ProgressBar indeterminate label="Working" />);
		const bar = screen.getByRole('progressbar');
		expect(bar).not.toHaveAttribute('aria-valuenow');
	});

	it('shows the percentage when requested', () => {
		render(<ProgressBar value={50} max={200} showValue label="Half" />);
		expect(screen.getByText('25%')).toBeInTheDocument();
	});

	it.each([
		['success', DEFAULT_THEME_COLORS.success],
		['warning', DEFAULT_THEME_COLORS.warning],
		['danger', DEFAULT_THEME_COLORS.danger],
		['accent', DEFAULT_THEME_COLORS.textAccent],
	] as const)('fills with the %s theme colour', (tone, expected) => {
		const { container } = render(<ProgressBar value={50} tone={tone} label="x" />);
		const fill = container.querySelector('[role="progressbar"] > div') as HTMLElement;
		expect(fill).toHaveStyle({ backgroundColor: expected });
	});
});
