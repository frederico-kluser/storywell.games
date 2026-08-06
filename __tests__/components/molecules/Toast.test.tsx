import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Toast } from '../../../components/molecules/Toast';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Toast', () => {
	afterEach(() => {
		jest.useRealTimers();
	});

	it('renders nothing when closed', () => {
		render(<Toast isOpen={false} message="Saved" />);
		expect(screen.queryByText('Saved')).not.toBeInTheDocument();
	});

	it('announces politely for informational tones', () => {
		render(<Toast isOpen message="Saved" />);
		const toast = screen.getByRole('status');
		expect(toast).toHaveAttribute('aria-live', 'polite');
		expect(screen.getByText('Saved')).toBeInTheDocument();
	});

	it.each(['warning', 'danger'] as const)('announces assertively for the %s tone', (tone) => {
		render(<Toast isOpen message="Careful" tone={tone} />);
		expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
	});

	it('borders itself with the tone colour', () => {
		render(<Toast isOpen message="Done" tone="success" />);
		expect(screen.getByRole('status')).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.success });
	});

	it('renders an optional title', () => {
		render(<Toast isOpen message="Body" title="Heads up" />);
		expect(screen.getByText('Heads up')).toBeInTheDocument();
	});

	it('renders a close button only when onClose is provided', () => {
		const { rerender } = render(<Toast isOpen message="Saved" duration={0} />);
		expect(screen.queryByRole('button')).not.toBeInTheDocument();

		const onClose = jest.fn();
		rerender(<Toast isOpen message="Saved" onClose={onClose} duration={0} />);
		fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('auto-dismisses after the configured duration', () => {
		jest.useFakeTimers();
		const onClose = jest.fn();
		render(<Toast isOpen message="Saved" onClose={onClose} duration={1000} />);
		expect(onClose).not.toHaveBeenCalled();
		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('never auto-dismisses when duration is 0', () => {
		jest.useFakeTimers();
		const onClose = jest.fn();
		render(<Toast isOpen message="Saved" onClose={onClose} duration={0} />);
		act(() => {
			jest.advanceTimersByTime(60000);
		});
		expect(onClose).not.toHaveBeenCalled();
	});

	it('uses the toast layer above modals when floating, and none when inline', () => {
		const { rerender } = render(<Toast isOpen message="Saved" duration={0} />);
		expect(screen.getByRole('status')).toHaveClass('z-[60]');

		rerender(<Toast isOpen message="Saved" duration={0} inline />);
		expect(screen.getByRole('status')).not.toHaveClass('z-[60]');
	});

	it.each(['top', 'bottom', 'top-right', 'bottom-right'] as const)('supports the %s position', (position) => {
		render(<Toast isOpen message="Saved" duration={0} position={position} />);
		expect(screen.getByRole('status')).toHaveClass('fixed');
	});
});
