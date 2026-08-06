/**
 * @fileoverview ModalFooter molecule — action bar of a dialog.
 *
 * @module components/molecules/ModalFooter
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';

export interface ModalFooterProps extends React.HTMLAttributes<HTMLDivElement> {
	/** Horizontal alignment of the actions. Defaults to `end`. */
	align?: 'start' | 'center' | 'end' | 'between';
	/** Draws the 2px separator above the bar. Defaults to `true`. */
	bordered?: boolean;
	/** Padding utility class. Defaults to `p-4`. */
	padding?: string;
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Inline style overrides. */
	style?: React.CSSProperties;
	className?: string;
	children?: React.ReactNode;
}

const ALIGN_CLASS: Record<NonNullable<ModalFooterProps['align']>, string> = {
	start: 'justify-start',
	center: 'justify-center',
	end: 'justify-end',
	between: 'justify-between',
};

export const ModalFooter: React.FC<ModalFooterProps> = ({
	align = 'end',
	bordered = true,
	padding = 'p-4',
	className = '',
	style,
	children,
	...rest
}: ModalFooterProps) => {
	const colors = useColorsSafe();

	return (
		<div
			className={['flex items-center gap-3 flex-shrink-0', ALIGN_CLASS[align], padding, className]
				.filter(Boolean)
				.join(' ')}
			style={{
				borderTopWidth: bordered ? 2 : 0,
				borderTopStyle: bordered ? 'solid' : 'none',
				borderColor: colors.borderStrong,
				...style,
			}}
			{...rest}
		>
			{children}
		</div>
	);
};
