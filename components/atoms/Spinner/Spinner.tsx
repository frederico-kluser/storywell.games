/**
 * @fileoverview Spinner atom — the single loading indicator of the design system.
 *
 * Replaces 20+ ad-hoc `<Loader2 className="w-N h-N animate-spin" />` usages that
 * came in five different sizes and mixed hardcoded colours (`text-green-400`,
 * `text-amber-600`, `text-stone-500`) with theme colours.
 *
 * @module components/atoms/Spinner
 */

import React from 'react';
import { Loader2 } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ICON_SIZE_CLASS, IconSizeToken } from '../../../constants/tokens';

export interface SpinnerProps {
	/** Size token. Defaults to `md` (16px). */
	size?: IconSizeToken;
	/**
	 * Explicit colour. Defaults to the current theme's accent text colour, so a
	 * cyberpunk theme gets a cyberpunk spinner without the caller doing anything.
	 */
	color?: string;
	/** Accessible label announced to assistive tech. */
	label?: string;
	/**
	 * When `true` the spinner is purely decorative (the surrounding control
	 * already announces the busy state) and is hidden from assistive tech.
	 */
	decorative?: boolean;
	/** Extra classes for composition. */
	className?: string;
}

export const Spinner: React.FC<SpinnerProps> = ({
	size = 'md',
	color,
	label = 'Loading',
	decorative = false,
	className = '',
}: SpinnerProps) => {
	const colors = useColorsSafe();
	const resolvedColor = color ?? colors.textAccent;

	const icon = (
		<Loader2
			className={`${ICON_SIZE_CLASS[size]} animate-spin ${decorative ? className : ''}`.trim()}
			style={{ color: resolvedColor }}
			aria-hidden="true"
		/>
	);

	if (decorative) {
		return icon;
	}

	return (
		<span role="status" aria-live="polite" aria-label={label} className={`inline-flex ${className}`.trim()}>
			{icon}
		</span>
	);
};
