/**
 * @fileoverview Badge atom — small status pill / counter.
 *
 * Replaces the badges that were written fully inline (`App.tsx` language pill
 * and the two literal copies at `App.tsx:914` / `:944`) and generalises
 * `QuestionBadge`, which was privately defined inside `TutorialModal.tsx`.
 *
 * @module components/atoms/Badge
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ICON_SIZE_CLASS, IconComponent, IconSizeToken } from '../../../constants/tokens';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export type BadgeSize = 'sm' | 'md' | 'lg';
export type BadgeVariant = 'solid' | 'outline';

export interface BadgeProps {
	/** Semantic colour. Defaults to `neutral`. */
	tone?: BadgeTone;
	/** Filled or outlined. Defaults to `outline`, matching the retro look. */
	variant?: BadgeVariant;
	/** Defaults to `md`. */
	size?: BadgeSize;
	/** Renders as a circle — for single characters and counters (`?`, `3`). */
	circular?: boolean;
	/** Optional leading icon. */
	icon?: IconComponent;
	/**
	 * Accessible label. When provided the badge is exposed as `role="status"`,
	 * which is what you want for live counters.
	 */
	label?: string;
	className?: string;
	children?: React.ReactNode;
}

const SIZE_CLASS: Record<BadgeSize, string> = {
	sm: 'text-[10px] px-1.5 py-0.5',
	md: 'text-xs px-2 py-0.5',
	lg: 'text-sm px-3 py-1',
};

const CIRCLE_SIZE_CLASS: Record<BadgeSize, string> = {
	sm: 'w-4 h-4 text-[10px]',
	md: 'w-5 h-5 text-xs',
	lg: 'w-8 h-8 text-lg',
};

const ICON_FOR_SIZE: Record<BadgeSize, IconSizeToken> = {
	sm: 'xs',
	md: 'xs',
	lg: 'sm',
};

export const Badge: React.FC<BadgeProps> = ({
	tone = 'neutral',
	variant = 'outline',
	size = 'md',
	circular = false,
	icon: Icon,
	label,
	className = '',
	children,
}: BadgeProps) => {
	const colors = useColorsSafe();

	const toneColor = (() => {
		switch (tone) {
			case 'accent':
				return colors.textAccent;
			case 'success':
				return colors.success;
			case 'warning':
				return colors.warning;
			case 'danger':
				return colors.danger;
			case 'neutral':
			default:
				return colors.textSecondary;
		}
	})();

	const style: React.CSSProperties =
		variant === 'solid'
			? { backgroundColor: toneColor, color: colors.background, borderColor: toneColor }
			: { backgroundColor: 'transparent', color: toneColor, borderColor: toneColor };

	return (
		<span
			role={label ? 'status' : undefined}
			aria-label={label}
			className={[
				'inline-flex items-center justify-center gap-1 border-2 font-black uppercase tracking-wider whitespace-nowrap',
				circular ? `rounded-full ${CIRCLE_SIZE_CLASS[size]}` : `rounded-full ${SIZE_CLASS[size]}`,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={style}
		>
			{Icon && <Icon className={ICON_SIZE_CLASS[ICON_FOR_SIZE[size]]} aria-hidden="true" />}
			{children}
		</span>
	);
};
