import React from 'react';
import { render, screen } from '@testing-library/react';
import { Divider } from '../../../components/atoms/Divider';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Divider', () => {
	it('renders a horizontal separator by default', () => {
		render(<Divider />);
		const separator = screen.getByRole('separator');
		expect(separator).toHaveAttribute('aria-orientation', 'horizontal');
		expect(separator).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.border });
	});

	it('renders a vertical separator', () => {
		render(<Divider orientation="vertical" />);
		expect(screen.getByRole('separator')).toHaveAttribute('aria-orientation', 'vertical');
	});

	it('uses the strong border colour when asked', () => {
		render(<Divider strong />);
		expect(screen.getByRole('separator')).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.borderStrong });
	});

	it('renders a labelled divider', () => {
		render(<Divider label="OR" />);
		expect(screen.getByRole('separator', { name: 'OR' })).toBeInTheDocument();
		expect(screen.getByText('OR')).toBeInTheDocument();
	});
});
