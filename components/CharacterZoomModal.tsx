/**
 * @fileoverview CharacterZoomModal organism — the enlarged character portrait.
 *
 * Migrated to the design system: the hand-rolled `${colors.text}99` backdrop is
 * now `Modal backdrop="themed"`, the bare close button is `ModalHeader`'s, and
 * the inline `12px 12px 0px` / `4px 4px 0px` shadows come from `retroShadow()`.
 *
 * Behaviour that changed with the move, on purpose:
 * - `Escape` is now handled by `Modal` on `document` (it used to be `window`),
 *   and only the top-most open dialog answers it — this component is opened
 *   from *inside* the player status dialog, so the old listener would have
 *   closed both at once.
 * - The backdrop dismisses on `mousedown` instead of `click`, so a drag that
 *   starts inside the dialog and ends on the backdrop no longer closes it.
 * - The dialog now traps focus, restores it on close and sets `aria-modal`.
 *
 * @module components/CharacterZoomModal
 */

import React, { useId } from 'react';
import { useThemeColors } from '../hooks/useThemeColors';
import { retroShadow } from '../constants/tokens';
import { Modal, ModalHeader } from './molecules';

interface CharacterZoomModalProps {
	isOpen: boolean;
	onClose: () => void;
	imageSrc: string | null;
	characterName: string;
}

/**
 * Modal component for displaying character avatar images in a larger view.
 * Clicking the backdrop or the X button closes the modal.
 * Pressing ESC also closes the modal.
 */
export const CharacterZoomModal: React.FC<CharacterZoomModalProps> = ({ isOpen, onClose, imageSrc, characterName }) => {
	const { colors } = useThemeColors();
	const titleId = `character-zoom-title-${useId()}`;

	if (!isOpen || !imageSrc) return null;

	return (
		<Modal
			isOpen={isOpen}
			onClose={onClose}
			size="lg"
			backdrop="themed"
			labelledBy={titleId}
			contentClassName="md:max-w-lg"
		>
			<ModalHeader title={characterName} titleId={titleId} onClose={onClose} />

			{/* Image Container */}
			<div className="p-4" style={{ backgroundColor: colors.backgroundAccent }}>
				<div
					className="w-full aspect-square border-2 overflow-hidden"
					style={{
						borderColor: colors.borderStrong,
						boxShadow: retroShadow(colors.shadow, 'sm'),
					}}
				>
					<img src={imageSrc} alt={characterName} className="w-full h-full object-cover" />
				</div>
			</div>
		</Modal>
	);
};
