import React from 'react';
import { render, screen } from '@testing-library/react';
import { Text } from '../../../components/atoms/Text';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Text', () => {
	it('renders a paragraph by default', () => {
		render(<Text>Body</Text>);
		expect(screen.getByText('Body').tagName.toLowerCase()).toBe('p');
	});

	it.each([
		['primary', DEFAULT_THEME_COLORS.text],
		['secondary', DEFAULT_THEME_COLORS.textSecondary],
		['accent', DEFAULT_THEME_COLORS.textAccent],
		['success', DEFAULT_THEME_COLORS.success],
		['warning', DEFAULT_THEME_COLORS.warning],
		['danger', DEFAULT_THEME_COLORS.danger],
	] as const)('maps the %s tone to a theme colour', (tone, expected) => {
		render(<Text tone={tone}>{tone}</Text>);
		expect(screen.getByText(tone)).toHaveStyle({ color: expected });
	});

	it('renders as another element', () => {
		render(<Text as="span">Inline</Text>);
		expect(screen.getByText('Inline').tagName.toLowerCase()).toBe('span');
	});

	it('applies size, weight, uppercase and mono modifiers', () => {
		render(
			<Text size="xs" weight="black" uppercase mono>
				Meta
			</Text>
		);
		expect(screen.getByText('Meta')).toHaveClass('text-xs', 'font-black', 'uppercase', 'font-mono');
	});

	it('forwards id and role for validation messages', () => {
		render(
			<Text id="field-error" role="alert" tone="danger">
				Required
			</Text>
		);
		expect(screen.getByRole('alert')).toHaveAttribute('id', 'field-error');
	});
});
