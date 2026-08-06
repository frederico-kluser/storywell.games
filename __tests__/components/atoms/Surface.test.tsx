import React from 'react';
import { render, screen } from '@testing-library/react';
import { Panel, Surface } from '../../../components/atoms/Surface';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Surface', () => {
	it('renders children inside a themed card', () => {
		render(<Surface>Content</Surface>);
		const el = screen.getByText('Content');
		expect(el).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.backgroundSecondary });
	});

	it.each([
		['base', DEFAULT_THEME_COLORS.background],
		['secondary', DEFAULT_THEME_COLORS.backgroundSecondary],
		['accent', DEFAULT_THEME_COLORS.backgroundAccent],
	] as const)('renders the %s tone', (tone, expected) => {
		render(<Surface tone={tone}>{tone}</Surface>);
		expect(screen.getByText(tone)).toHaveStyle({ backgroundColor: expected });
	});

	it.each([
		['sm', '4px 4px 0px'],
		['md', '8px 8px 0px'],
		['lg', '12px 12px 0px'],
	] as const)('applies the %s retro shadow', (shadow, expected) => {
		render(<Surface shadow={shadow}>{shadow}</Surface>);
		expect(screen.getByText(shadow).style.boxShadow).toContain(expected);
	});

	it('omits the shadow for the none token', () => {
		render(<Surface shadow="none">flat</Surface>);
		expect(screen.getByText('flat').style.boxShadow).toBe('');
	});

	it('can drop the border and change the element', () => {
		render(
			<Surface as="section" bordered={false}>
				sectioned
			</Surface>
		);
		const el = screen.getByText('sectioned');
		expect(el.tagName.toLowerCase()).toBe('section');
		expect(el).toHaveStyle({ borderWidth: '0px' });
	});

	// `expect(Panel).toBe(Surface)` alone would still pass if both rendered
	// nothing, so the alias is checked through what it actually paints.
	it('exposes Panel as an alias that renders the same themed card', () => {
		const { container: surfaceContainer } = render(<Surface shadow="md">Aliased</Surface>);
		const { container: panelContainer } = render(<Panel shadow="md">Aliased</Panel>);
		const panel = panelContainer.firstChild as HTMLElement;

		expect(panelContainer.innerHTML).toBe(surfaceContainer.innerHTML);
		expect(panel).toHaveTextContent('Aliased');
		expect(panel).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.backgroundSecondary });
		expect(panel.style.boxShadow).toContain('8px 8px 0px');
	});

	it('matches the snapshot', () => {
		const { container } = render(<Surface shadow="lg">Snap</Surface>);
		expect(container.firstChild).toMatchSnapshot();
	});
});
