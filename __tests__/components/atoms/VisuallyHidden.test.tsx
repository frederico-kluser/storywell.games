import React from 'react';
import { render, screen } from '@testing-library/react';
import { VisuallyHidden } from '../../../components/atoms/VisuallyHidden';

describe('VisuallyHidden', () => {
	it('keeps its content in the accessibility tree but clipped visually', () => {
		render(<VisuallyHidden>Audio is playing</VisuallyHidden>);
		const el = screen.getByText('Audio is playing');
		expect(el).toBeInTheDocument();
		expect(el).toHaveStyle({ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden' });
	});

	it('can render as another element and forward ARIA props', () => {
		render(
			<VisuallyHidden as="div" aria-live="polite">
				Live
			</VisuallyHidden>
		);
		const el = screen.getByText('Live');
		expect(el.tagName.toLowerCase()).toBe('div');
		expect(el).toHaveAttribute('aria-live', 'polite');
	});

	it('can name a control as a hidden label', () => {
		render(
			<>
				<VisuallyHidden as="label" htmlFor="query">
					Search
				</VisuallyHidden>
				<input id="query" />
			</>
		);
		const label = screen.getByText('Search');

		expect(label.tagName.toLowerCase()).toBe('label');
		expect(label).toHaveStyle({ position: 'absolute', width: '1px' });
		expect(screen.getByLabelText('Search')).toHaveAttribute('id', 'query');
	});
});
