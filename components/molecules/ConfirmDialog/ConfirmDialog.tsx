/**
 * @fileoverview ConfirmDialog molecule — "are you sure?" prompt.
 *
 * Covers the destructive confirmations currently open-coded in SettingsModal
 * (delete API key, wipe the local database) and in the story list.
 *
 * @module components/molecules/ConfirmDialog
 */

import React, { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { IconComponent } from '../../../constants/tokens';
import { Button, Text } from '../../atoms';
import { Modal } from '../Modal';
import { ModalBody } from '../ModalBody';
import { ModalFooter } from '../ModalFooter';
import { ModalHeader } from '../ModalHeader';

export interface ConfirmDialogProps {
	isOpen: boolean;
	/** Dismiss without acting. Also fired on Escape and backdrop click. */
	onCancel: () => void;
	/** The user confirmed. */
	onConfirm: () => void;
	title: string;
	/** Body copy explaining the consequence. */
	message: React.ReactNode;
	/** Label of the confirm button. Defaults to `Confirm`. */
	confirmLabel?: string;
	/** Label of the cancel button. Defaults to `Cancel`. */
	cancelLabel?: string;
	/**
	 * Accessible name of the header dismiss control. Kept distinct from
	 * `cancelLabel` so the two controls never share an accessible name.
	 */
	closeLabel?: string;
	/** Styles the confirm button as destructive. Defaults to `false`. */
	destructive?: boolean;
	/** Shows a spinner on the confirm button and blocks both actions. */
	loading?: boolean;
	/** Icon in the header. Defaults to `AlertTriangle`. */
	icon?: IconComponent;
	className?: string;
}

let confirmDialogCounter = 0;

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
	isOpen,
	onCancel,
	onConfirm,
	title,
	message,
	confirmLabel = 'Confirm',
	cancelLabel = 'Cancel',
	closeLabel = 'Close',
	destructive = false,
	loading = false,
	icon = AlertTriangle,
	className = '',
}: ConfirmDialogProps) => {
	// Stable per-instance id so the dialog can point `aria-labelledby` at its title.
	const titleId = useRef(`confirm-dialog-title-${(confirmDialogCounter += 1)}`).current;
	const cancelRef = useRef<HTMLButtonElement | null>(null);

	return (
		<Modal
			isOpen={isOpen}
			onClose={onCancel}
			size="sm"
			labelledBy={titleId}
			initialFocusRef={cancelRef}
			closeOnBackdrop={!loading}
			closeOnEsc={!loading}
			contentClassName={className}
		>
			<ModalHeader
				title={title}
				titleId={titleId}
				icon={icon}
				tone={destructive ? 'danger' : 'default'}
				onClose={loading ? undefined : onCancel}
				closeLabel={closeLabel}
			/>
			<ModalBody>
				{typeof message === 'string' ? <Text tone="secondary">{message}</Text> : message}
			</ModalBody>
			<ModalFooter>
				<Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={loading}>
					{cancelLabel}
				</Button>
				<Button variant={destructive ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
					{confirmLabel}
				</Button>
			</ModalFooter>
		</Modal>
	);
};
