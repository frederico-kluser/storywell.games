/**
 * @fileoverview IconButton atom — a square, icon-only button.
 *
 * Any icon-only control (toolbar actions, inline toggles, the header buttons in
 * `App.tsx`) should use this instead of hand-rolling a `<button>` with a
 * `hover:` class and an inline `style`. It requires an accessible label, which
 * most of the existing icon-only buttons in the codebase are missing.
 *
 * @module components/atoms/IconButton
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_CONTROL_SIZE_CLASS,
	ICON_SIZE_CLASS,
	IconComponent,
	IconSizeToken,
	RetroShadowToken,
	retroShadow,
} from '../../../constants/tokens';
import { Spinner } from '../Spinner';

export type IconButtonVariant = 'solid' | 'outline' | 'ghost';

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
	/** The icon to render. */
	icon: IconComponent;
	/** Required accessible name — an icon alone says nothing to a screen reader. */
	label: string;
	/** Visual weight. Defaults to `ghost`. */
	variant?: IconButtonVariant;
	/** Icon size token. Defaults to `lg` (20px). */
	size?: IconSizeToken;
	/** Padding around the icon. Defaults to `md`. */
	padding?: keyof typeof ICON_CONTROL_SIZE_CLASS;
	/** Shows a spinner in place of the icon and blocks clicks. */
	loading?: boolean;
	/** Retro offset shadow. Defaults to `none` — icon buttons are usually flat. */
	shadow?: RetroShadowToken;
	/** Overrides the icon colour; defaults to a theme colour per variant. */
	color?: string;
	/** Rounds the control fully (for avatar-like buttons). */
	rounded?: boolean;
	className?: string;
	ref?: React.Ref<HTMLButtonElement>;
}

export const IconButton: React.FC<IconButtonProps> = ({
	icon: Icon,
	label,
	variant = 'ghost',
	size = 'lg',
	padding = 'md',
	loading = false,
	shadow = 'none',
	color,
	rounded = false,
	className = '',
	disabled = false,
	type = 'button',
	style,
	ref,
	...rest
}: IconButtonProps) => {
	const colors = useColorsSafe();
	const isDisabled = disabled || loading;

	const variantStyle: React.CSSProperties = (() => {
		switch (variant) {
			case 'solid':
				return {
					backgroundColor: colors.buttonPrimary,
					color: color ?? colors.buttonPrimaryText,
					borderColor: colors.borderStrong,
					borderWidth: 2,
					borderStyle: 'solid',
				};
			case 'outline':
				return {
					backgroundColor: 'transparent',
					color: color ?? colors.text,
					borderColor: colors.border,
					borderWidth: 2,
					borderStyle: 'solid',
				};
			case 'ghost':
			default:
				return {
					backgroundColor: 'transparent',
					color: color ?? colors.text,
					borderColor: 'transparent',
					borderWidth: 0,
				};
		}
	})();

	return (
		<button
			ref={ref}
			type={type}
			aria-label={label}
			aria-busy={loading || undefined}
			disabled={isDisabled}
			title={label}
			className={[
				'inline-flex items-center justify-center transition-all hover:opacity-70',
				ICON_CONTROL_SIZE_CLASS[padding],
				rounded ? 'rounded-full' : '',
				DISABLED_CLASS,
				FOCUS_RING_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{
				...variantStyle,
				boxShadow: isDisabled ? undefined : retroShadow(colors.shadow, shadow),
				...style,
			}}
			{...rest}
		>
			{loading ? (
				<Spinner size={size} color={variantStyle.color as string} decorative />
			) : (
				<Icon className={ICON_SIZE_CLASS[size]} aria-hidden="true" />
			)}
		</button>
	);
};
