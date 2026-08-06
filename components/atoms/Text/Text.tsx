/**
 * @fileoverview Text atom — themed body copy.
 *
 * Replaces the `text-stone-500` / `text-stone-700` literals sprinkled across the
 * organisms, which stayed grey no matter what palette the AI generated.
 *
 * @module components/atoms/Text
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';

export type TextTone = 'primary' | 'secondary' | 'accent' | 'success' | 'warning' | 'danger';
export type TextSize = 'xs' | 'sm' | 'md' | 'lg';
export type TextWeight = 'normal' | 'bold' | 'black';

export interface TextProps extends React.HTMLAttributes<HTMLElement> {
	/** Semantic colour. Defaults to `primary`. */
	tone?: TextTone;
	/** Defaults to `md`. */
	size?: TextSize;
	/** Defaults to `normal`. */
	weight?: TextWeight;
	/** Element to render. Defaults to `p`. */
	as?: 'p' | 'span' | 'div' | 'label' | 'small' | 'strong';
	/** Uppercase + wide tracking, for the retro labels. */
	uppercase?: boolean;
	/** Renders with a monospace stack, for API keys and raw error payloads. */
	mono?: boolean;
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Inline style overrides. */
	style?: React.CSSProperties;
	/** DOM id — used to wire `aria-describedby` from `FormField`. */
	id?: string;
	/** ARIA role, e.g. `alert` for validation messages. */
	role?: string;
	className?: string;
	children?: React.ReactNode;
}

const SIZE_CLASS: Record<TextSize, string> = {
	xs: 'text-xs',
	sm: 'text-sm',
	md: 'text-base',
	lg: 'text-lg',
};

const WEIGHT_CLASS: Record<TextWeight, string> = {
	normal: 'font-normal',
	bold: 'font-bold',
	black: 'font-black',
};

export const Text: React.FC<TextProps> = ({
	tone = 'primary',
	size = 'md',
	weight = 'normal',
	as: Component = 'p',
	uppercase = false,
	mono = false,
	className = '',
	style,
	children,
	...rest
}: TextProps) => {
	const colors = useColorsSafe();

	const color = (() => {
		switch (tone) {
			case 'secondary':
				return colors.textSecondary;
			case 'accent':
				return colors.textAccent;
			case 'success':
				return colors.success;
			case 'warning':
				return colors.warning;
			case 'danger':
				return colors.danger;
			case 'primary':
			default:
				return colors.text;
		}
	})();

	return (
		<Component
			className={[
				SIZE_CLASS[size],
				WEIGHT_CLASS[weight],
				uppercase ? 'uppercase tracking-widest' : '',
				mono ? 'font-mono' : '',
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{ color, ...style }}
			{...rest}
		>
			{children}
		</Component>
	);
};
