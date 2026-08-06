/**
 * @fileoverview CloseButton atom — the dismiss (X) control.
 *
 * Consolidates the 13 close buttons the app used to carry in six different
 * styles: the white-on-dark header variant (ErrorModal, SettingsModal,
 * VoiceSettings), the padded hover-background variant (NarrativeStyleModal),
 * the theme-coloured variants (CharacterZoomModal, ThemeColorsModal,
 * TutorialModal, App.tsx) and the `p-1 hover:opacity-70` variant repeated three
 * times in LandingPage.
 *
 * @module components/atoms/CloseButton
 */

import React from 'react';
import { X } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { DISABLED_CLASS, FOCUS_RING_CLASS, ICON_SIZE_CLASS, IconSizeToken } from '../../../constants/tokens';

/**
 * - `onDark`  — sits on a dark/coloured header bar (white icon).
 * - `onLight` — sits on a light surface (theme text colour).
 * - `themed`  — fully theme-driven, with a bordered secondary background.
 */
export type CloseButtonTone = 'onDark' | 'onLight' | 'themed';

export interface CloseButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
	/** Click handler — dismissing whatever contains the button. */
	onClose: () => void;
	/** Surface the button sits on. Defaults to `onLight`. */
	tone?: CloseButtonTone;
	/** Icon size token. Defaults to `xl` (24px), matching the modal headers. */
	size?: IconSizeToken;
	/** Accessible name. Defaults to `'Close'`; pass a translated string. */
	label?: string;
	/** Absolutely positions the button at the top-right of its relative parent. */
	floating?: boolean;
	className?: string;
	ref?: React.Ref<HTMLButtonElement>;
}

export const CloseButton: React.FC<CloseButtonProps> = ({
	onClose,
	tone = 'onLight',
	size = 'xl',
	label = 'Close',
	floating = false,
	className = '',
	type = 'button',
	style,
	ref,
	...rest
}: CloseButtonProps) => {
	const colors = useColorsSafe();

	const toneStyle: React.CSSProperties = (() => {
		switch (tone) {
			case 'onDark':
				return { color: '#ffffff' };
			case 'themed':
				return {
					color: colors.text,
					backgroundColor: colors.buttonSecondary,
					borderColor: colors.border,
					borderWidth: 1,
					borderStyle: 'solid',
				};
			case 'onLight':
			default:
				return { color: colors.text };
		}
	})();

	return (
		<button
			ref={ref}
			type={type}
			onClick={onClose}
			aria-label={label}
			title={label}
			className={[
				'inline-flex items-center justify-center p-1 transition-opacity hover:opacity-70',
				tone === 'onDark' ? 'opacity-70 hover:opacity-100' : '',
				floating ? 'absolute top-3 right-3' : '',
				DISABLED_CLASS,
				FOCUS_RING_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{ ...toneStyle, ...style }}
			{...rest}
		>
			<X className={ICON_SIZE_CLASS[size]} aria-hidden="true" />
		</button>
	);
};
