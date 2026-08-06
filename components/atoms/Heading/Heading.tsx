/**
 * @fileoverview Heading atom — themed section title with an enforced heading level.
 *
 * Keeps the document outline honest: `level` drives the rendered tag while
 * `size` drives the look, so a visually small title can still be an `<h2>`.
 *
 * @module components/atoms/Heading
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ICON_SIZE_CLASS, IconComponent, IconSizeToken } from '../../../constants/tokens';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type HeadingSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface HeadingProps extends React.HTMLAttributes<HTMLHeadingElement> {
	/** Semantic level — becomes `h1`…`h6`. Defaults to `2`. */
	level?: HeadingLevel;
	/** Visual size, independent of `level`. Defaults to `md`. */
	size?: HeadingSize;
	/** Optional leading icon, as used by every modal header in the app. */
	icon?: IconComponent;
	/** Colour override; defaults to the theme text colour. */
	color?: string;
	/** Uppercase + wide tracking. Defaults to `true` (the app's house style). */
	uppercase?: boolean;
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Inline style overrides. */
	style?: React.CSSProperties;
	/** DOM id — used by `Modal`'s `aria-labelledby`. */
	id?: string;
	className?: string;
	children?: React.ReactNode;
}

const SIZE_CLASS: Record<HeadingSize, string> = {
	xs: 'text-xs',
	sm: 'text-sm',
	md: 'text-xl',
	lg: 'text-2xl',
	xl: 'text-3xl',
};

const ICON_FOR_SIZE: Record<HeadingSize, IconSizeToken> = {
	xs: 'sm',
	sm: 'md',
	md: 'xl',
	lg: 'xl',
	xl: 'xl',
};

export const Heading: React.FC<HeadingProps> = ({
	level = 2,
	size = 'md',
	icon: Icon,
	color,
	uppercase = true,
	className = '',
	style,
	children,
	...rest
}: HeadingProps) => {
	const colors = useColorsSafe();
	const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

	return (
		<Tag
			className={[
				'font-black flex items-center gap-3',
				SIZE_CLASS[size],
				uppercase ? 'uppercase tracking-tight' : '',
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{ color: color ?? colors.text, ...style }}
			{...rest}
		>
			{Icon && <Icon className={ICON_SIZE_CLASS[ICON_FOR_SIZE[size]]} aria-hidden="true" />}
			{children}
		</Tag>
	);
};
