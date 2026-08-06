/**
 * @fileoverview ProgressBar atom — themed determinate/indeterminate progress.
 *
 * @module components/atoms/ProgressBar
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ANIMATION_CLASS, RADIUS, RadiusToken } from '../../../constants/tokens';

export type ProgressBarTone = 'accent' | 'success' | 'warning' | 'danger';
export type ProgressBarSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ProgressBarProps {
	/** Current value. Ignored when `indeterminate` is set. */
	value?: number;
	/** Upper bound. Defaults to `100`. */
	max?: number;
	/** Renders a shimmering bar with no known completion. */
	indeterminate?: boolean;
	/** Semantic colour of the filled portion. Defaults to `accent`. */
	tone?: ProgressBarTone;
	/** Track height. Defaults to `sm`. */
	size?: ProgressBarSize;
	/** Border radius token. Defaults to `none`. */
	radius?: RadiusToken;
	/** Accessible name — required whenever there is no visible label nearby. */
	label?: string;
	/** Renders the percentage next to the bar. */
	showValue?: boolean;
	/** Colour override for the filled portion. */
	color?: string;
	className?: string;
}

const HEIGHT_CLASS: Record<ProgressBarSize, string> = {
	xs: 'h-1',
	sm: 'h-2',
	md: 'h-3',
	lg: 'h-4',
};

/** Clamps a raw value into the `0..max` range and converts it to a percentage. */
export const toPercent = (value: number, max: number): number => {
	if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
	return Math.min(100, Math.max(0, (value / max) * 100));
};

export const ProgressBar: React.FC<ProgressBarProps> = ({
	value = 0,
	max = 100,
	indeterminate = false,
	tone = 'accent',
	size = 'sm',
	radius = 'none',
	label,
	showValue = false,
	color,
	className = '',
}: ProgressBarProps) => {
	const colors = useColorsSafe();
	const percent = toPercent(value, max);

	const fillColor =
		color ??
		(tone === 'success'
			? colors.success
			: tone === 'warning'
				? colors.warning
				: tone === 'danger'
					? colors.danger
					: colors.textAccent);

	return (
		<div className={`flex items-center gap-2 w-full ${className}`.trim()}>
			<div
				role="progressbar"
				aria-label={label}
				aria-valuemin={indeterminate ? undefined : 0}
				aria-valuemax={indeterminate ? undefined : max}
				aria-valuenow={indeterminate ? undefined : Math.min(max, Math.max(0, value))}
				className={`relative w-full overflow-hidden ${HEIGHT_CLASS[size]}`}
				style={{
					backgroundColor: colors.backgroundAccent,
					borderRadius: RADIUS[radius],
					borderWidth: 2,
					borderStyle: 'solid',
					borderColor: colors.border,
				}}
			>
				{indeterminate ? (
					<div
						className={`absolute inset-y-0 w-1/3 ${ANIMATION_CLASS.shimmer}`}
						style={{ backgroundColor: fillColor, borderRadius: RADIUS[radius] }}
					/>
				) : (
					<div
						className="h-full transition-all"
						style={{ width: `${percent}%`, backgroundColor: fillColor, borderRadius: RADIUS[radius] }}
					/>
				)}
			</div>
			{showValue && !indeterminate && (
				<span className="text-xs font-bold tabular-nums" style={{ color: colors.textSecondary }}>
					{Math.round(percent)}%
				</span>
			)}
		</div>
	);
};
