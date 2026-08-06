import React from 'react';
import { render, screen } from '@testing-library/react';
import { Settings } from 'lucide-react';
import { Heading } from '../../../components/atoms/Heading';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Heading', () => {
	it('renders an h2 by default', () => {
		render(<Heading>Settings</Heading>);
		expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Settings');
	});

	it.each([1, 2, 3, 4, 5, 6] as const)('renders level %i', (level) => {
		render(<Heading level={level}>Title</Heading>);
		expect(screen.getByRole('heading', { level })).toBeInTheDocument();
	});

	it('keeps the visual size independent from the semantic level', () => {
		render(
			<Heading level={4} size="xl">
				Big but deep
			</Heading>
		);
		const heading = screen.getByRole('heading', { level: 4 });
		expect(heading).toHaveClass('text-3xl');
	});

	it('uses the theme text colour and accepts an override', () => {
		const { rerender } = render(<Heading>Themed</Heading>);
		expect(screen.getByRole('heading')).toHaveStyle({ color: DEFAULT_THEME_COLORS.text });
		rerender(<Heading color="#ff00ff">Themed</Heading>);
		expect(screen.getByRole('heading')).toHaveStyle({ color: '#ff00ff' });
	});

	it('renders an icon and can opt out of uppercase', () => {
		const { container } = render(
			<Heading icon={Settings} uppercase={false}>
				Plain
			</Heading>
		);
		expect(container.querySelector('svg')).toBeTruthy();
		expect(screen.getByRole('heading')).not.toHaveClass('uppercase');
	});

	it('forwards an id for aria-labelledby wiring', () => {
		render(<Heading id="dialog-title">Title</Heading>);
		expect(screen.getByRole('heading')).toHaveAttribute('id', 'dialog-title');
	});
});
