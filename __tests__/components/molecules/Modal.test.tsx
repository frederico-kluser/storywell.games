import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { FOCUSABLE_SELECTOR, Modal } from '../../../components/molecules/Modal';
import { DEFAULT_THEME_COLORS } from '../../../types';

describe('Modal', () => {
	it('renders nothing when closed', () => {
		render(
			<Modal isOpen={false} onClose={jest.fn()} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('renders a modal dialog with an accessible name', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		const dialog = screen.getByRole('dialog', { name: 'Settings' });
		expect(dialog).toHaveAttribute('aria-modal', 'true');
	});

	it('prefers labelledBy over ariaLabel', () => {
		render(
			<Modal isOpen onClose={jest.fn()} labelledBy="title" ariaLabel="ignored">
				<h2 id="title">Real title</h2>
			</Modal>
		);
		expect(screen.getByRole('dialog', { name: 'Real title' })).toBeInTheDocument();
	});

	it('closes on Escape', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	// Regression: the handler used to run on the capture phase and rely on
	// `stopPropagation`, which does not stop other listeners bound to the same
	// node. A single Escape therefore reached every mounted Modal at once.
	it('closes only the inner modal when two nested modals are open', () => {
		const outer = jest.fn();
		const inner = jest.fn();
		render(
			<Modal isOpen onClose={outer} ariaLabel="Outer">
				<p>Outer body</p>
				<Modal isOpen onClose={inner} ariaLabel="Inner">
					<p>Inner body</p>
				</Modal>
			</Modal>
		);

		fireEvent.keyDown(document, { key: 'Escape' });
		expect({ outer: outer.mock.calls.length, inner: inner.mock.calls.length }).toEqual({ outer: 0, inner: 1 });
	});

	it('closes only the last modal when two sibling modals are open', () => {
		const first = jest.fn();
		const second = jest.fn();
		render(
			<>
				<Modal isOpen onClose={first} ariaLabel="First">
					<p>First body</p>
				</Modal>
				<Modal isOpen onClose={second} ariaLabel="Second">
					<p>Second body</p>
				</Modal>
			</>
		);

		fireEvent.keyDown(document, { key: 'Escape' });
		expect({ first: first.mock.calls.length, second: second.mock.calls.length }).toEqual({ first: 0, second: 1 });
	});

	it('hands Escape back to the outer modal once the inner one closes', () => {
		const outer = jest.fn();
		const inner = jest.fn();
		const Nested: React.FC<{ innerOpen: boolean }> = ({ innerOpen }) => (
			<Modal isOpen onClose={outer} ariaLabel="Outer">
				<p>Outer body</p>
				<Modal isOpen={innerOpen} onClose={inner} ariaLabel="Inner">
					<p>Inner body</p>
				</Modal>
			</Modal>
		);

		const { rerender } = render(<Nested innerOpen />);
		rerender(<Nested innerOpen={false} />);

		fireEvent.keyDown(document, { key: 'Escape' });
		expect(outer).toHaveBeenCalledTimes(1);
		expect(inner).not.toHaveBeenCalled();
	});

	// A `<select>` or a combobox inside the dialog owns Escape: the first press
	// should close its popup, not the dialog around it.
	it('lets a control inside the dialog keep Escape for itself', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings">
				<select
					onKeyDown={(event: React.KeyboardEvent<HTMLSelectElement>) => {
						if (event.key === 'Escape') event.stopPropagation();
					}}
				>
					<option>One</option>
				</select>
			</Modal>
		);

		fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
		expect(onClose).not.toHaveBeenCalled();
	});

	it('still closes on an Escape that bubbles out of the dialog', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings">
				<select>
					<option>One</option>
				</select>
			</Modal>
		);

		fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('does not close on Escape when closeOnEsc is false', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings" closeOnEsc={false}>
				<p>Body</p>
			</Modal>
		);
		fireEvent.keyDown(document, { key: 'Escape' });
		expect(onClose).not.toHaveBeenCalled();
	});

	it('closes when the backdrop is clicked', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('does not close when the dialog itself is clicked', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		fireEvent.mouseDown(screen.getByRole('dialog'));
		expect(onClose).not.toHaveBeenCalled();
	});

	it('respects closeOnBackdrop=false', () => {
		const onClose = jest.fn();
		render(
			<Modal isOpen onClose={onClose} ariaLabel="Settings" closeOnBackdrop={false}>
				<p>Body</p>
			</Modal>
		);
		fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
		expect(onClose).not.toHaveBeenCalled();
	});

	it('moves focus to the first focusable element on open', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">First</button>
				<button type="button">Second</button>
			</Modal>
		);
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
	});

	it('honours initialFocusRef', () => {
		const Wrapper: React.FC = () => {
			const ref = React.useRef<HTMLButtonElement>(null);
			return (
				<Modal isOpen onClose={jest.fn()} ariaLabel="Settings" initialFocusRef={ref}>
					<button type="button">First</button>
					<button type="button" ref={ref}>
						Second
					</button>
				</Modal>
			);
		};
		render(<Wrapper />);
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Second' }));
	});

	it('restores focus to the trigger when it closes', () => {
		const trigger = document.createElement('button');
		document.body.appendChild(trigger);
		trigger.focus();

		const { rerender } = render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">Inside</button>
			</Modal>
		);
		expect(document.activeElement).not.toBe(trigger);

		rerender(
			<Modal isOpen={false} onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">Inside</button>
			</Modal>
		);
		expect(document.activeElement).toBe(trigger);
		trigger.remove();
	});

	it('falls back to finalFocusRef when the trigger left the DOM', () => {
		const Wrapper: React.FC<{ open: boolean }> = ({ open }) => {
			const fallback = React.useRef<HTMLButtonElement>(null);
			return (
				<>
					<button type="button" ref={fallback}>
						Fallback
					</button>
					<Modal isOpen={open} onClose={jest.fn()} ariaLabel="Settings" finalFocusRef={fallback}>
						<button type="button">Inside</button>
					</Modal>
				</>
			);
		};

		const trigger = document.createElement('button');
		document.body.appendChild(trigger);
		trigger.focus();

		const { rerender } = render(<Wrapper open />);
		// The row that opened the dialog is deleted while the dialog is up.
		trigger.remove();
		rerender(<Wrapper open={false} />);

		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fallback' }));
	});

	it('parks focus on the body when neither the trigger nor a fallback survives', () => {
		document.body.removeAttribute('tabindex');
		const trigger = document.createElement('button');
		document.body.appendChild(trigger);
		trigger.focus();

		const { rerender } = render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">Inside</button>
			</Modal>
		);
		trigger.remove();
		rerender(
			<Modal isOpen={false} onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">Inside</button>
			</Modal>
		);

		expect(document.body).toHaveAttribute('tabindex', '-1');
		expect(document.activeElement).toBe(document.body);
	});

	it('recaptures Tab from outside the dialog in both directions', () => {
		const outside = document.createElement('button');
		outside.textContent = 'Outside';
		document.body.appendChild(outside);

		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">First</button>
				<button type="button">Last</button>
			</Modal>
		);
		const first = screen.getByRole('button', { name: 'First' });
		const last = screen.getByRole('button', { name: 'Last' });

		outside.focus();
		fireEvent.keyDown(document, { key: 'Tab' });
		expect(document.activeElement).toBe(first);

		outside.focus();
		fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(last);

		outside.remove();
	});

	it('ignores tabindex="-1" controls when computing the trap boundary', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">First</button>
				<button type="button">Real last</button>
				<button type="button" tabIndex={-1}>
					Not tabbable
				</button>
			</Modal>
		);

		screen.getByRole('button', { name: 'Real last' }).focus();
		fireEvent.keyDown(document, { key: 'Tab' });
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
	});

	it('treats every natively tabbable element as focusable', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">Button</button>
				<button type="button" tabIndex={-1}>
					Skipped
				</button>
				<a href="#anchor">Anchor</a>
				<input readOnly />
				<select>
					<option>One</option>
				</select>
				<textarea readOnly />
				<iframe title="Frame" />
				<audio controls />
				<video controls />
				<div contentEditable suppressContentEditableWarning>
					Editable
				</div>
				<details>
					<summary>Summary</summary>
				</details>
				<span tabIndex={0}>Tabbable span</span>
			</Modal>
		);

		const dialog = screen.getByRole('dialog');
		const tags = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR)).map((el) => el.tagName.toLowerCase());
		expect(tags).toEqual([
			'button',
			'a',
			'input',
			'select',
			'textarea',
			'iframe',
			'audio',
			'video',
			'div',
			'summary',
			'span',
		]);
	});

	it('traps Tab inside the dialog', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<button type="button">First</button>
				<button type="button">Last</button>
			</Modal>
		);
		const first = screen.getByRole('button', { name: 'First' });
		const last = screen.getByRole('button', { name: 'Last' });

		last.focus();
		fireEvent.keyDown(document, { key: 'Tab' });
		expect(document.activeElement).toBe(first);

		first.focus();
		fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
		expect(document.activeElement).toBe(last);
	});

	it.each([
		['dark', 'rgba(0, 0, 0, 0.6)'],
		['darker', 'rgba(0, 0, 0, 0.7)'],
	] as const)('renders the %s backdrop', (backdrop, expected) => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings" backdrop={backdrop}>
				<p>Body</p>
			</Modal>
		);
		expect(screen.getByTestId('modal-backdrop')).toHaveStyle({ backgroundColor: expected });
	});

	it('renders theme-derived backdrops', () => {
		const { rerender } = render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings" backdrop="themed">
				<p>Body</p>
			</Modal>
		);
		expect(screen.getByTestId('modal-backdrop').style.backgroundColor).not.toBe('');

		rerender(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings" backdrop="solid">
				<p>Body</p>
			</Modal>
		);
		expect(screen.getByTestId('modal-backdrop').style.backgroundColor).not.toBe('');
	});

	it('uses the modal z-index token instead of a hardcoded value', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		expect(screen.getByTestId('modal-backdrop')).toHaveClass('z-50');
	});

	it('applies the themed container and the large retro shadow by default', () => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings">
				<p>Body</p>
			</Modal>
		);
		const dialog = screen.getByRole('dialog');
		expect(dialog).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.background });
		expect(dialog.style.boxShadow).toContain('12px 12px 0px');
	});

	it.each([
		['sm', 'max-w-sm'],
		['md', 'max-w-md'],
		['lg', 'max-w-2xl'],
		['xl', 'max-w-4xl'],
		['full', 'max-w-full'],
	] as const)('supports the %s size', (size, expected) => {
		render(
			<Modal isOpen onClose={jest.fn()} ariaLabel="Settings" size={size}>
				<p>Body</p>
			</Modal>
		);
		expect(screen.getByRole('dialog')).toHaveClass(expected);
	});
});
