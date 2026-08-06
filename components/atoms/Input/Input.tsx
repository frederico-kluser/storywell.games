/**
 * @fileoverview Input atom — themed single-line text field.
 *
 * Supersedes the `.retro-input` class from `index.html` and the hardcoded
 * `bg-stone-50 border-2 border-stone-300 …` inputs in VoiceSettings and
 * StoryCreator, which ignored the AI-generated palette entirely.
 *
 * @module components/atoms/Input
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	CONTROL_SIZE_CLASS,
	ControlSizeToken,
	DISABLED_CLASS,
	ICON_SIZE_CLASS,
	IconComponent,
	retroShadow,
} from '../../../constants/tokens';

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
	/** Padding + font size. Defaults to `md`. */
	inputSize?: ControlSizeToken;
	/** Marks the field as invalid: red border and `aria-invalid`. */
	invalid?: boolean;
	/** Optional leading icon rendered inside the field. */
	icon?: IconComponent;
	/** Stretches to the container width. Defaults to `true`. */
	fullWidth?: boolean;
	/** Draws the retro offset shadow. Defaults to `true`. */
	elevated?: boolean;
	/** Classes for the outer wrapper (only relevant when `icon` is set). */
	wrapperClassName?: string;
	className?: string;
	ref?: React.Ref<HTMLInputElement>;
}

export const Input: React.FC<InputProps> = ({
	inputSize = 'md',
	invalid = false,
	icon: Icon,
	fullWidth = true,
	elevated = true,
	wrapperClassName = '',
	className = '',
	disabled = false,
	style,
	ref,
	...rest
}: InputProps) => {
	const colors = useColorsSafe();
	const borderColor = invalid ? colors.danger : colors.borderStrong;

	const field = (
		<input
			ref={ref}
			disabled={disabled}
			aria-invalid={invalid || undefined}
			className={[
				'border-2 outline-none transition-colors',
				CONTROL_SIZE_CLASS[inputSize],
				fullWidth ? 'w-full' : '',
				Icon ? 'pl-9' : '',
				DISABLED_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{
				backgroundColor: colors.backgroundSecondary,
				color: colors.text,
				borderColor,
				boxShadow: elevated && !disabled ? retroShadow(colors.shadow, 'sm') : undefined,
				...style,
			}}
			{...rest}
		/>
	);

	if (!Icon) return field;

	return (
		<span className={['relative inline-block', fullWidth ? 'w-full' : '', wrapperClassName].filter(Boolean).join(' ')}>
			<Icon
				className={`absolute left-3 top-1/2 -translate-y-1/2 ${ICON_SIZE_CLASS.md}`}
				style={{ color: colors.textSecondary }}
				aria-hidden="true"
			/>
			{field}
		</span>
	);
};
