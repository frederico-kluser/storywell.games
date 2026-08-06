/**
 * @fileoverview ModalHeader molecule — title bar of a dialog.
 *
 * Replaces the four literal copies of
 * `p-5 border-b-2 border-stone-900 … flex justify-between items-center`
 * (ErrorModal, SettingsModal, VoiceSettings, StoryCreator), and wires the title
 * `id` that `Modal` needs for `aria-labelledby`.
 *
 * @module components/molecules/ModalHeader
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { IconComponent } from '../../../constants/tokens';
import { CloseButton, Heading } from '../../atoms';

export type ModalHeaderTone = 'default' | 'accent' | 'danger' | 'inverted';

export interface ModalHeaderProps {
	/** Visible title. */
	title: React.ReactNode;
	/** `id` forwarded to the heading, to be referenced by `Modal.labelledBy`. */
	titleId?: string;
	/** Optional icon shown before the title. */
	icon?: IconComponent;
	/** Background flavour of the bar. Defaults to `default`. */
	tone?: ModalHeaderTone;
	/** When provided, renders the dismiss button. */
	onClose?: () => void;
	/** Accessible name of the dismiss button. */
	closeLabel?: string;
	/** Extra content rendered between the title and the close button. */
	actions?: React.ReactNode;
	className?: string;
}

export const ModalHeader: React.FC<ModalHeaderProps> = ({
	title,
	titleId,
	icon,
	tone = 'default',
	onClose,
	closeLabel = 'Close',
	actions,
	className = '',
}: ModalHeaderProps) => {
	const colors = useColorsSafe();

	const { backgroundColor, foreground } = (() => {
		switch (tone) {
			case 'accent':
				return { backgroundColor: colors.backgroundAccent, foreground: colors.text };
			case 'danger':
				return { backgroundColor: colors.danger, foreground: colors.buttonPrimaryText };
			case 'inverted':
				return { backgroundColor: colors.buttonPrimary, foreground: colors.buttonPrimaryText };
			case 'default':
			default:
				return { backgroundColor: colors.backgroundSecondary, foreground: colors.text };
		}
	})();

	const isDarkBar = tone === 'danger' || tone === 'inverted';

	return (
		<div
			className={`p-5 flex justify-between items-center gap-3 flex-shrink-0 ${className}`.trim()}
			style={{
				backgroundColor,
				color: foreground,
				borderBottomWidth: 2,
				borderBottomStyle: 'solid',
				borderColor: colors.borderStrong,
			}}
		>
			<Heading id={titleId} level={2} size="md" icon={icon} color={foreground} className="min-w-0">
				{title}
			</Heading>
			<div className="flex items-center gap-2 flex-shrink-0">
				{actions}
				{onClose && <CloseButton onClose={onClose} tone={isDarkBar ? 'onDark' : 'onLight'} label={closeLabel} />}
			</div>
		</div>
	);
};
