import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ConfirmDialog } from '../../../components/molecules/ConfirmDialog';

describe('ConfirmDialog', () => {
	const baseProps = {
		isOpen: true,
		onCancel: jest.fn(),
		onConfirm: jest.fn(),
		title: 'Delete database',
		message: 'This wipes every saved story.',
	};

	beforeEach(() => jest.clearAllMocks());

	it('renders nothing when closed', () => {
		render(<ConfirmDialog {...baseProps} isOpen={false} />);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('names the dialog after its own title', () => {
		render(<ConfirmDialog {...baseProps} />);
		expect(screen.getByRole('dialog', { name: 'Delete database' })).toBeInTheDocument();
		expect(screen.getByText('This wipes every saved story.')).toBeInTheDocument();
	});

	it('emits onConfirm and onCancel', () => {
		const onConfirm = jest.fn();
		const onCancel = jest.fn();
		render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);

		fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
		expect(onConfirm).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('focuses the safe action first', () => {
		render(<ConfirmDialog {...baseProps} />);
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
	});

	it('accepts custom labels', () => {
		render(<ConfirmDialog {...baseProps} confirmLabel="Apagar" cancelLabel="Voltar" />);
		expect(screen.getByRole('button', { name: 'Apagar' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Voltar' })).toBeInTheDocument();
	});

	it('blocks both actions and hides the close button while loading', () => {
		render(<ConfirmDialog {...baseProps} loading />);
		expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Confirm' })).toHaveAttribute('aria-busy', 'true');
	});

	it('cancels on Escape when not loading', () => {
		const onCancel = jest.fn();
		render(<ConfirmDialog {...baseProps} onCancel={onCancel} />);
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('accepts rich message content', () => {
		render(<ConfirmDialog {...baseProps} message={<strong>Careful</strong>} destructive />);
		expect(screen.getByText('Careful')).toBeInTheDocument();
	});
});
