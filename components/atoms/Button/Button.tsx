/**
 * @fileoverview Button atom — the one retro button of the design system.
 *
 * Replaces the four literal copies of
 * `py-N bg-stone-900 text-white font-bold uppercase tracking-widest hover:bg-stone-700`
 * (ErrorModal, SettingsModal, VoiceSettings) and supersedes the `.retro-btn` /
 * `.retro-btn-primary` classes declared in `index.html`, which could not express
 * variants, sizes or a loading state.
 *
 * Unlike the classes it replaces, every colour comes from the runtime theme, so
 * the button follows the AI-generated palette of the active story.
 *
 * @module components/atoms/Button
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	CONTROL_SIZE_CLASS,
	ControlSizeToken,
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_SIZE_CLASS,
	IconComponent,
	IconSizeToken,
	RetroShadowToken,
	retroShadow,
} from '../../../constants/tokens';
import { Spinner } from '../Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	/** Visual weight. Defaults to `primary`. */
	variant?: ButtonVariant;
	/** Padding + font size. Defaults to `md`. */
	size?: ControlSizeToken;
	/** Shows a spinner, blocks clicks and sets `aria-busy`. */
	loading?: boolean;
	/** Stretches the button to the full width of its container. */
	fullWidth?: boolean;
	/** Optional leading/trailing icon (any `lucide-react` icon). */
	icon?: IconComponent;
	/** Side the icon sits on. Defaults to `left`. */
	iconPosition?: 'left' | 'right';
	/** Retro offset shadow token. `none` disables it. Defaults to `sm`. */
	shadow?: RetroShadowToken;
	/** Extra classes for composition. */
	className?: string;
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Native disabled state. */
	disabled?: boolean;
	/** Native button type. Defaults to `button` so it never submits a form by accident. */
	type?: 'button' | 'submit' | 'reset';
	/** Inline style overrides, merged after the themed styles. */
	style?: React.CSSProperties;
	/** React 19 ref-as-prop. */
	ref?: React.Ref<HTMLButtonElement>;
	children?: React.ReactNode;
}

/** Icon size that visually matches each control size. */
const ICON_FOR_SIZE: Record<ControlSizeToken, IconSizeToken> = {
	sm: 'sm',
	md: 'md',
	lg: 'lg',
};

export const Button: React.FC<ButtonProps> = ({
	variant = 'primary',
	size = 'md',
	loading = false,
	fullWidth = false,
	icon: Icon,
	iconPosition = 'left',
	shadow = 'sm',
	className = '',
	disabled = false,
	type = 'button',
	children,
	ref,
	style,
	...rest
}: ButtonProps) => {
	const colors = useColorsSafe();
	const isDisabled = disabled || loading;

	const variantStyle: React.CSSProperties = (() => {
		switch (variant) {
			case 'secondary':
				return {
					backgroundColor: colors.buttonSecondary,
					color: colors.buttonSecondaryText,
					borderColor: colors.borderStrong,
				};
			case 'ghost':
				return {
					backgroundColor: 'transparent',
					color: colors.text,
					borderColor: 'transparent',
				};
			case 'danger':
				return {
					backgroundColor: colors.danger,
					color: colors.buttonPrimaryText,
					borderColor: colors.borderStrong,
				};
			case 'primary':
			default:
				return {
					backgroundColor: colors.buttonPrimary,
					color: colors.buttonPrimaryText,
					borderColor: colors.borderStrong,
				};
		}
	})();

	const boxShadow = variant === 'ghost' || isDisabled ? undefined : retroShadow(colors.shadow, shadow);

	const iconSize = ICON_FOR_SIZE[size];
	const renderedIcon = loading ? (
		<Spinner size={iconSize} color={variantStyle.color as string} decorative />
	) : Icon ? (
		<Icon className={ICON_SIZE_CLASS[iconSize]} aria-hidden="true" />
	) : null;

	return (
		<button
			ref={ref}
			type={type}
			disabled={isDisabled}
			aria-busy={loading || undefined}
			className={[
				'inline-flex items-center justify-center gap-2 border-2 font-bold uppercase tracking-widest transition-all',
				CONTROL_SIZE_CLASS[size],
				fullWidth ? 'w-full' : '',
				DISABLED_CLASS,
				FOCUS_RING_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{ ...variantStyle, boxShadow, ...style }}
			{...rest}
		>
			{iconPosition === 'left' && renderedIcon}
			{children}
			{iconPosition === 'right' && renderedIcon}
		</button>
	);
};
