import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { CloseButton } from '../../../components/atoms/CloseButton';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('CloseButton', () => {
	it('has an accessible name and calls onClose', () => {
		const onClose = jest.fn();
		render(<CloseButton onClose={onClose} />);
		const button = screen.getByRole('button', { name: 'Close' });
		fireEvent.click(button);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('accepts a translated label', () => {
		render(<CloseButton onClose={jest.fn()} label="Fechar" />);
		expect(screen.getByRole('button', { name: 'Fechar' })).toHaveAttribute('title', 'Fechar');
	});

	it('renders white on dark bars', () => {
		render(<CloseButton onClose={jest.fn()} tone="onDark" />);
		expect(screen.getByRole('button')).toHaveStyle({ color: '#ffffff' });
	});

	it('renders the theme text colour on light surfaces', () => {
		render(<CloseButton onClose={jest.fn()} tone="onLight" />);
		expect(screen.getByRole('button')).toHaveStyle({ color: DEFAULT_THEME_COLORS.text });
	});

	it('renders a bordered secondary surface when themed', () => {
		render(<CloseButton onClose={jest.fn()} tone="themed" />);
		expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.buttonSecondary });
	});

	it('can float in the corner of a relative parent', () => {
		render(<CloseButton onClose={jest.fn()} floating />);
		expect(screen.getByRole('button')).toHaveClass('absolute', 'top-3', 'right-3');
	});

	it('matches the snapshot', () => {
		const { container } = render(<CloseButton onClose={jest.fn()} tone="onDark" />);
		expect(container.firstChild).toMatchSnapshot();
	});
});
