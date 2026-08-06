import React from 'react';
import { render, screen } from '@testing-library/react';
import { Star } from 'lucide-react';
import { Badge } from '../../../components/atoms/Badge';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Badge', () => {
	it('renders its content', () => {
		render(<Badge>NEW</Badge>);
		expect(screen.getByText('NEW')).toBeInTheDocument();
	});

	it.each([
		['success', DEFAULT_THEME_COLORS.success],
		['warning', DEFAULT_THEME_COLORS.warning],
		['danger', DEFAULT_THEME_COLORS.danger],
		['accent', DEFAULT_THEME_COLORS.textAccent],
		['neutral', DEFAULT_THEME_COLORS.textSecondary],
	] as const)('uses the theme colour for the %s tone', (tone, expected) => {
		render(<Badge tone={tone}>{tone}</Badge>);
		expect(screen.getByText(tone)).toHaveStyle({ color: expected });
	});

	it('inverts colours for the solid variant', () => {
		render(
			<Badge variant="solid" tone="danger">
				HOT
			</Badge>
		);
		expect(screen.getByText('HOT')).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.danger });
	});

	it('exposes a status role when labelled', () => {
		render(<Badge label="3 unread">3</Badge>);
		expect(screen.getByRole('status', { name: '3 unread' })).toBeInTheDocument();
	});

	it('renders as a circle for single characters', () => {
		render(
			<Badge circular size="lg">
				?
			</Badge>
		);
		expect(screen.getByText('?')).toHaveClass('rounded-full', 'w-8', 'h-8');
	});

	it('renders an optional icon', () => {
		const { container } = render(<Badge icon={Star}>Fav</Badge>);
		expect(container.querySelector('svg')).toBeTruthy();
	});
});
