/**
 * @fileoverview TextArea atom — themed multi-line text field.
 *
 * Same contract as {@link Input}, for the long-form fields used by the custom
 * action box, the narrative brief and the story creator.
 *
 * @module components/atoms/TextArea
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { CONTROL_SIZE_CLASS, ControlSizeToken, DISABLED_CLASS, retroShadow } from '../../../constants/tokens';

export interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
	/** Padding + font size. Defaults to `md`. */
	inputSize?: ControlSizeToken;
	/** Marks the field as invalid: red border and `aria-invalid`. */
	invalid?: boolean;
	/** Stretches to the container width. Defaults to `true`. */
	fullWidth?: boolean;
	/** Draws the retro offset shadow. Defaults to `true`. */
	elevated?: boolean;
	/** Disables manual resizing. Defaults to `false`. */
	noResize?: boolean;
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Native disabled state. */
	disabled?: boolean;
	/** Visible rows. Defaults to `4`. */
	rows?: number;
	/** Inline style overrides. */
	style?: React.CSSProperties;
	className?: string;
	ref?: React.Ref<HTMLTextAreaElement>;
}

export const TextArea: React.FC<TextAreaProps> = ({
	inputSize = 'md',
	invalid = false,
	fullWidth = true,
	elevated = true,
	noResize = false,
	className = '',
	disabled = false,
	rows = 4,
	style,
	ref,
	...rest
}: TextAreaProps) => {
	const colors = useColorsSafe();

	return (
		<textarea
			ref={ref}
			rows={rows}
			disabled={disabled}
			aria-invalid={invalid || undefined}
			className={[
				'border-2 outline-none transition-colors',
				CONTROL_SIZE_CLASS[inputSize],
				fullWidth ? 'w-full' : '',
				noResize ? 'resize-none' : '',
				DISABLED_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{
				backgroundColor: colors.backgroundSecondary,
				color: colors.text,
				borderColor: invalid ? colors.danger : colors.borderStrong,
				boxShadow: elevated && !disabled ? retroShadow(colors.shadow, 'sm') : undefined,
				...style,
			}}
			{...rest}
		/>
	);
};
