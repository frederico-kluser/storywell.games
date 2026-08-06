/**
 * @fileoverview Surface atom (aliased as `Panel`) — the themed card/box.
 *
 * Centralises the retro sticker look: themed background, 2px border and the
 * hard offset shadow that used to be written inline as
 * `boxShadow: '4px 4px 0px …'` in five places and duplicated again in the
 * `.retro-btn` / `.retro-input` rules of `index.html`.
 *
 * @module components/atoms/Surface
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { RADIUS, RadiusToken, RetroShadowToken, retroShadow } from '../../../constants/tokens';

export type SurfaceTone = 'base' | 'secondary' | 'accent';

export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
	/** Which background layer to use. Defaults to `secondary` (card-like). */
	tone?: SurfaceTone;
	/** Retro offset shadow token. Defaults to `sm`. */
	shadow?: RetroShadowToken;
	/** Border radius token. Defaults to `none` — the app is square by design. */
	radius?: RadiusToken;
	/** Draws the 2px themed border. Defaults to `true`. */
	bordered?: boolean;
	/** Uses the strong border colour instead of the regular one. */
	strongBorder?: boolean;
	/** Padding utility class. Defaults to `p-4`; pass `''` to opt out. */
	padding?: string;
	/** Element to render as. Defaults to `div`. */
	as?: 'div' | 'section' | 'article' | 'aside';
	/**
	 * NOTE: the props below are also declared by the extended DOM attribute type.
	 * They are restated explicitly because `@types/react` is not installed in this
	 * project, so `React.*Attributes` resolves to `any` and its members would not
	 * be visible to the compiler here.
	 */
	/** Inline style overrides. */
	style?: React.CSSProperties;
	className?: string;
	ref?: React.Ref<HTMLDivElement>;
	children?: React.ReactNode;
}

export const Surface: React.FC<SurfaceProps> = ({
	tone = 'secondary',
	shadow = 'sm',
	radius = 'none',
	bordered = true,
	strongBorder = true,
	padding = 'p-4',
	as: Component = 'div',
	className = '',
	style,
	ref,
	children,
	...rest
}: SurfaceProps) => {
	const colors = useColorsSafe();

	const backgroundColor =
		tone === 'base' ? colors.background : tone === 'accent' ? colors.backgroundAccent : colors.backgroundSecondary;

	return (
		<Component
			ref={ref}
			className={[padding, className].filter(Boolean).join(' ')}
			style={{
				backgroundColor,
				color: colors.text,
				borderWidth: bordered ? 2 : 0,
				borderStyle: bordered ? 'solid' : undefined,
				borderColor: bordered ? (strongBorder ? colors.borderStrong : colors.border) : undefined,
				borderRadius: RADIUS[radius],
				boxShadow: retroShadow(colors.shadow, shadow),
				...style,
			}}
			{...rest}
		>
			{children}
		</Component>
	);
};

/** Semantic alias — some call sites read better as `Panel`. */
export const Panel = Surface;
