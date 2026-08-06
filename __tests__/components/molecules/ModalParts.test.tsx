import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Settings } from 'lucide-react';
import { ModalBody } from '../../../components/molecules/ModalBody';
import { ModalFooter } from '../../../components/molecules/ModalFooter';
import { ModalHeader } from '../../../components/molecules/ModalHeader';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('ModalHeader', () => {
	it('renders the title as a level 2 heading', () => {
		render(<ModalHeader title="Settings" />);
		expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();
	});

	it('forwards the titleId used by aria-labelledby', () => {
		render(<ModalHeader title="Settings" titleId="settings-title" />);
		expect(screen.getByRole('heading')).toHaveAttribute('id', 'settings-title');
	});

	it('renders a close button only when onClose is provided', () => {
		const { rerender } = render(<ModalHeader title="Settings" />);
		expect(screen.queryByRole('button')).not.toBeInTheDocument();

		const onClose = jest.fn();
		rerender(<ModalHeader title="Settings" onClose={onClose} closeLabel="Fechar" />);
		fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it.each([
		['default', DEFAULT_THEME_COLORS.backgroundSecondary],
		['accent', DEFAULT_THEME_COLORS.backgroundAccent],
		['danger', DEFAULT_THEME_COLORS.danger],
		['inverted', DEFAULT_THEME_COLORS.buttonPrimary],
	] as const)('renders the %s tone', (tone, expected) => {
		const { container } = render(<ModalHeader title="T" tone={tone} />);
		expect(container.firstChild).toHaveStyle({ backgroundColor: expected });
	});

	it('renders an icon and extra actions', () => {
		const { container } = render(
			<ModalHeader title="Settings" icon={Settings} actions={<span>extra</span>} />
		);
		expect(container.querySelector('svg')).toBeTruthy();
		expect(screen.getByText('extra')).toBeInTheDocument();
	});
});

describe('ModalBody', () => {
	it('renders children and scrolls by default', () => {
		const { container } = render(<ModalBody>Content</ModalBody>);
		expect(screen.getByText('Content')).toBeInTheDocument();
		expect(container.firstChild).toHaveClass('overflow-y-auto');
	});

	it('can opt out of scrolling and customise spacing', () => {
		const { container } = render(
			<ModalBody scrollable={false} padding="p-2" spacing="space-y-1">
				Content
			</ModalBody>
		);
		expect(container.firstChild).not.toHaveClass('overflow-y-auto');
		expect(container.firstChild).toHaveClass('p-2', 'space-y-1');
	});
});

describe('ModalFooter', () => {
	it('aligns actions to the end by default and draws the separator', () => {
		const { container } = render(<ModalFooter>Actions</ModalFooter>);
		expect(container.firstChild).toHaveClass('justify-end');
		expect(container.firstChild).toHaveStyle({ borderTopWidth: '2px' });
	});

	it.each(['start', 'center', 'between'] as const)('supports the %s alignment', (align) => {
		const { container } = render(<ModalFooter align={align}>Actions</ModalFooter>);
		expect(container.firstChild).toHaveClass(`justify-${align}`);
	});

	it('can drop the separator', () => {
		const { container } = render(<ModalFooter bordered={false}>Actions</ModalFooter>);
		expect((container.firstChild as HTMLElement).getAttribute('style')).not.toContain('border-top');
	});
});
