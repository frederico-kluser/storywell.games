/**
 * @fileoverview VisuallyHidden atom — content exposed to assistive technology
 * but not painted on screen.
 *
 * Used for live-region announcements (audio playback state, dice results), for
 * naming controls whose visible label is an icon, and — as `as="label"` — for
 * form labels that are hidden but still have to name their control.
 *
 * @module components/atoms/VisuallyHidden
 */

import React from 'react';

export interface VisuallyHiddenProps extends React.HTMLAttributes<HTMLElement> {
	/** Element to render. Defaults to `span`. */
	as?: 'span' | 'div' | 'p' | 'label';
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Inline style overrides. */
	style?: React.CSSProperties;
	/** `id` of the control this names. Only meaningful with `as="label"`. */
	htmlFor?: string;
	className?: string;
	children?: React.ReactNode;
}

/**
 * The classic clip-rect recipe. Inline styles are used on purpose: Tailwind
 * arrives via CDN in this project and `sr-only` is not guaranteed to be present
 * before hydration.
 */
const HIDDEN_STYLE: React.CSSProperties = {
	position: 'absolute',
	width: '1px',
	height: '1px',
	padding: 0,
	margin: '-1px',
	overflow: 'hidden',
	clip: 'rect(0, 0, 0, 0)',
	whiteSpace: 'nowrap',
	borderWidth: 0,
};

export const VisuallyHidden: React.FC<VisuallyHiddenProps> = ({
	as: Component = 'span',
	style,
	children,
	...rest
}: VisuallyHiddenProps) => (
	<Component style={{ ...HIDDEN_STYLE, ...style }} {...rest}>
		{children}
	</Component>
);
