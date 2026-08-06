import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Settings } from 'lucide-react';
import { IconButton } from '../../../components/atoms/IconButton';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('IconButton', () => {
	it('requires and exposes an accessible label', () => {
		render(<IconButton icon={Settings} label="Open settings" />);
		const button = screen.getByRole('button', { name: 'Open settings' });
		expect(button).toHaveAttribute('title', 'Open settings');
	});

	it('calls onClick', () => {
		const onClick = jest.fn();
		render(<IconButton icon={Settings} label="Open" onClick={onClick} />);
		fireEvent.click(screen.getByRole('button'));
		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it('replaces the icon with a spinner while loading', () => {
		const { container } = render(<IconButton icon={Settings} label="Open" loading />);
		expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'true');
		expect(container.querySelector('.animate-spin')).toBeTruthy();
	});

	it('renders the solid variant with the primary button colour', () => {
		render(<IconButton icon={Settings} label="Open" variant="solid" />);
		expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.buttonPrimary });
	});

	it('renders the outline variant with a themed border', () => {
		render(<IconButton icon={Settings} label="Open" variant="outline" />);
		expect(screen.getByRole('button')).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.border });
	});

	it('can be rounded and shadowed', () => {
		render(<IconButton icon={Settings} label="Open" rounded shadow="sm" />);
		const button = screen.getByRole('button');
		expect(button).toHaveClass('rounded-full');
		expect(button.style.boxShadow).toContain('4px 4px 0px');
	});

	it('is disabled when requested', () => {
		render(<IconButton icon={Settings} label="Open" disabled />);
		expect(screen.getByRole('button')).toBeDisabled();
	});
});
