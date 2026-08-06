/**
 * @fileoverview Modal molecule — backdrop + dialog container, with a focus trap,
 * `Escape` to dismiss and correct dialog semantics.
 *
 * Consolidates the 13 hand-rolled backdrops the app used to carry in five
 * variants (`bg-black/60`, `bg-black/70`, `bg-stone-900/50`, the theme-derived
 * `${colors.text}99` and `${colors.background}F0`), none of which trapped focus,
 * restored focus on close, or set `aria-modal`.
 *
 * Composition: pair it with `ModalHeader`, `ModalBody` and `ModalFooter`.
 *
 * Modals stack: a `ConfirmDialog` may be opened from inside another dialog, so
 * `Escape` and the focus trap are answered by the top-most dialog only — see
 * {@link isTopMostDialog}.
 *
 * @module components/molecules/Modal
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ANIMATION_CLASS, RADIUS, RadiusToken, RetroShadowToken, Z_INDEX_CLASS, retroShadow } from '../../../constants/tokens';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

/**
 * - `dark`   — `bg-black/60`, the most common existing backdrop.
 * - `darker` — `bg-black/70`.
 * - `themed` — derived from the theme text colour, like CharacterZoomModal.
 * - `solid`  — near-opaque theme background, like StoryCreationLoader.
 */
export type ModalBackdrop = 'dark' | 'darker' | 'themed' | 'solid';

export interface ModalProps {
	/** Controls visibility. When `false` nothing is rendered. */
	isOpen: boolean;
	/** Called on Escape, backdrop click and by the close controls inside. */
	onClose: () => void;
	/** Max width of the dialog. Defaults to `md`. */
	size?: ModalSize;
	/** Backdrop flavour. Defaults to `dark`. */
	backdrop?: ModalBackdrop;
	/** Blurs whatever is behind the backdrop. Defaults to `true`. */
	blur?: boolean;
	/** `id` of the element naming the dialog (usually the `ModalHeader` title). */
	labelledBy?: string;
	/** Accessible name when there is no visible title to reference. */
	ariaLabel?: string;
	/** `id` of the element describing the dialog. */
	describedBy?: string;
	/** Dismiss when the backdrop is clicked. Defaults to `true`. */
	closeOnBackdrop?: boolean;
	/** Dismiss on `Escape`. Defaults to `true`. */
	closeOnEsc?: boolean;
	/** Element focused when the dialog opens. Defaults to the first focusable. */
	initialFocusRef?: React.RefObject<HTMLElement | null>;
	/**
	 * Element focused when the dialog closes and the element that opened it is no
	 * longer in the document — a deleted story row, a menu that closed beneath
	 * it. Without it focus silently falls back to `document.body`.
	 */
	finalFocusRef?: React.RefObject<HTMLElement | null>;
	/** Retro offset shadow of the dialog. Defaults to `lg` (`12px 12px 0`). */
	shadow?: RetroShadowToken;
	/** Border radius of the dialog. Defaults to `none`. */
	radius?: RadiusToken;
	/** Classes for the backdrop element. */
	className?: string;
	/** Classes for the dialog container. */
	contentClassName?: string;
	children?: React.ReactNode;
}

const SIZE_CLASS: Record<ModalSize, string> = {
	sm: 'max-w-sm',
	md: 'max-w-md',
	lg: 'max-w-2xl',
	xl: 'max-w-4xl',
	full: 'max-w-full',
};

/**
 * The tabbable set inside the dialog.
 *
 * Exported so the trap boundary can be asserted directly. Two things matter and
 * both used to be wrong: `iframe`, media players with controls, `summary` and
 * `contenteditable` regions are tabbable and were missing, while
 * `button:not([disabled])` matched `tabindex="-1"` buttons, which are *not*
 * tabbable — a trailing one made the computed `last` element unreachable, so
 * Tab never wrapped. `:not([tabindex="-1"])` is therefore applied to every
 * branch rather than only to the generic `[tabindex]` one.
 */
export const FOCUSABLE_SELECTOR = [
	'a[href]',
	'button:not([disabled])',
	'input:not([disabled])',
	'select:not([disabled])',
	'textarea:not([disabled])',
	'iframe',
	'audio[controls]',
	'video[controls]',
	'[contenteditable]:not([contenteditable="false"])',
	'summary',
	'[tabindex]',
]
	.map((selector) => `${selector}:not([tabindex="-1"])`)
	.join(',');

/**
 * Dialog element of every currently open `Modal`.
 *
 * `Escape` and the focus trap belong to the top-most modal alone. The handler
 * used to run on the capture phase and call `stopPropagation`, which does not
 * silence other listeners bound to the same node — that would need
 * `stopImmediatePropagation` — so one Escape reached every mounted `Modal` and
 * cancelling a `ConfirmDialog` opened inside a `SettingsModal` closed both.
 */
const openDialogs = new Set<HTMLElement>();

/**
 * True when no other open modal sits above `element`.
 *
 * Decided by document order, not mount order: a `ConfirmDialog` rendered in the
 * children of another `Modal` runs its effects child-first, so mount order
 * would crown the wrong dialog. `DOCUMENT_POSITION_FOLLOWING` is also set for
 * descendants, so the nested case and the sibling case share one test.
 */
const isTopMostDialog = (element: HTMLElement | null): boolean => {
	if (!element) return false;
	for (const other of openDialogs) {
		if (other === element) continue;
		if (element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) return false;
	}
	return true;
};

export const Modal: React.FC<ModalProps> = ({
	isOpen,
	onClose,
	size = 'md',
	backdrop = 'dark',
	blur = true,
	labelledBy,
	ariaLabel,
	describedBy,
	closeOnBackdrop = true,
	closeOnEsc = true,
	initialFocusRef,
	finalFocusRef,
	shadow = 'lg',
	radius = 'none',
	className = '',
	contentClassName = '',
	children,
}: ModalProps) => {
	const colors = useColorsSafe();
	const dialogRef = useRef<HTMLDivElement | null>(null);
	const previouslyFocused = useRef<HTMLElement | null>(null);

	const getFocusable = useCallback((): HTMLElement[] => {
		if (!dialogRef.current) return [];
		const nodes = dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR) as NodeListOf<HTMLElement>;
		// `offsetParent` is deliberately not used to detect visibility: it is always
		// null under jsdom, which would silently disable the trap in tests.
		return Array.from(nodes).filter(
			(el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true'
		);
	}, []);

	/**
	 * Hands focus back when the dialog closes.
	 *
	 * `focus()` on a detached node is a silent no-op, so a trigger that was
	 * removed while the dialog was open left focus on `<body>` implicitly and
	 * assistive technology lost the cursor. Each candidate is therefore checked
	 * for `isConnected` and confirmed against `document.activeElement`, and the
	 * last resort makes `<body>` programmatically focusable so screen readers
	 * restart from the top of the document instead of from nowhere.
	 */
	const restoreFocus = useCallback(() => {
		const candidates = [previouslyFocused.current, finalFocusRef?.current];

		for (const candidate of candidates) {
			if (!candidate?.isConnected) continue;
			candidate.focus();
			if (document.activeElement === candidate) return;
		}

		document.body.setAttribute('tabindex', '-1');
		document.body.focus();
	}, [finalFocusRef]);

	// Remember the trigger, move focus into the dialog, restore it on close.
	useEffect(() => {
		if (!isOpen) return;

		previouslyFocused.current = document.activeElement as HTMLElement | null;

		const target = initialFocusRef?.current ?? getFocusable()[0] ?? dialogRef.current;
		target?.focus();

		return restoreFocus;
	}, [isOpen, initialFocusRef, getFocusable, restoreFocus]);

	// Escape to dismiss + Tab cycling confined to the dialog.
	//
	// Bubble phase, on purpose: a `<select>` or a combobox inside the dialog owns
	// the first Escape (it should close its own popup) and can keep it by calling
	// `stopPropagation`. On the capture phase the dialog ran first and swallowed
	// it. Nothing is stopped on the way out either — the top-most guard, not
	// propagation, is what keeps other modals from reacting.
	useEffect(() => {
		if (!isOpen) return;

		const dialog = dialogRef.current;
		if (dialog) openDialogs.add(dialog);

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented) return;
			if (!isTopMostDialog(dialogRef.current)) return;

			if (event.key === 'Escape' && closeOnEsc) {
				onClose();
				return;
			}

			if (event.key !== 'Tab') return;

			const focusable = getFocusable();
			if (focusable.length === 0) {
				event.preventDefault();
				return;
			}

			const first = focusable[0];
			const last = focusable[focusable.length - 1];
			const active = document.activeElement as HTMLElement | null;
			// Focus parked outside the dialog (the trigger was re-focused, the page
			// behind was clicked) must be pulled back in whichever way Tab goes.
			const outside = !dialogRef.current?.contains(active);

			if (event.shiftKey && (active === first || outside)) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && (active === last || outside)) {
				event.preventDefault();
				first.focus();
			}
		};

		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('keydown', handleKeyDown);
			if (dialog) openDialogs.delete(dialog);
		};
	}, [isOpen, closeOnEsc, onClose, getFocusable]);

	if (!isOpen) return null;

	const backdropStyle: React.CSSProperties = (() => {
		switch (backdrop) {
			case 'darker':
				return { backgroundColor: 'rgba(0, 0, 0, 0.7)' };
			case 'themed':
				return { backgroundColor: `${colors.text}99` };
			case 'solid':
				return { backgroundColor: `${colors.background}F0` };
			case 'dark':
			default:
				return { backgroundColor: 'rgba(0, 0, 0, 0.6)' };
		}
	})();

	return (
		<div
			className={[
				'fixed inset-0 flex items-center justify-center p-4',
				Z_INDEX_CLASS.modal,
				blur ? 'backdrop-blur-sm' : '',
				ANIMATION_CLASS.fadeIn,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={backdropStyle}
			onMouseDown={(event) => {
				if (closeOnBackdrop && event.target === event.currentTarget) {
					onClose();
				}
			}}
			data-testid="modal-backdrop"
		>
			<div
				ref={dialogRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby={labelledBy}
				aria-label={labelledBy ? undefined : ariaLabel}
				aria-describedby={describedBy}
				tabIndex={-1}
				className={[
					'relative w-full max-h-[90vh] flex flex-col overflow-hidden outline-none',
					SIZE_CLASS[size],
					contentClassName,
				]
					.filter(Boolean)
					.join(' ')}
				style={{
					backgroundColor: colors.background,
					color: colors.text,
					borderWidth: 2,
					borderStyle: 'solid',
					borderColor: colors.borderStrong,
					borderRadius: RADIUS[radius],
					boxShadow: retroShadow(colors.shadow, shadow),
				}}
			>
				{children}
			</div>
		</div>
	);
};
