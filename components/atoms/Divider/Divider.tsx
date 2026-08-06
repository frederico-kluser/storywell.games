/**
 * @fileoverview Divider atom — themed separator line.
 *
 * @module components/atoms/Divider
 */

import React from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';

export interface DividerProps {
	/** Defaults to `horizontal`. */
	orientation?: 'horizontal' | 'vertical';
	/** Line thickness in pixels. Defaults to `2`, matching the retro borders. */
	thickness?: number;
	/** Uses the strong border colour instead of the regular one. */
	strong?: boolean;
	/** Optional inline label rendered in the middle of a horizontal divider. */
	label?: string;
	className?: string;
}

export const Divider: React.FC<DividerProps> = ({
	orientation = 'horizontal',
	thickness = 2,
	strong = false,
	label,
	className = '',
}: DividerProps) => {
	const colors = useColorsSafe();
	const lineColor = strong ? colors.borderStrong : colors.border;

	if (label) {
		return (
			<div className={`flex items-center gap-3 ${className}`.trim()} role="separator" aria-label={label}>
				<span
					className="flex-1"
					style={{ borderTopWidth: thickness, borderTopStyle: 'solid', borderColor: lineColor }}
				/>
				<span className="text-xs uppercase tracking-widest" style={{ color: colors.textSecondary }}>
					{label}
				</span>
				<span
					className="flex-1"
					style={{ borderTopWidth: thickness, borderTopStyle: 'solid', borderColor: lineColor }}
				/>
			</div>
		);
	}

	const isVertical = orientation === 'vertical';

	return (
		<hr
			role="separator"
			aria-orientation={orientation}
			className={[isVertical ? 'h-full w-0 self-stretch' : 'w-full', className].filter(Boolean).join(' ')}
			style={
				isVertical
					? { borderLeftWidth: thickness, borderLeftStyle: 'solid', borderColor: lineColor, borderTopWidth: 0 }
					: { borderTopWidth: thickness, borderTopStyle: 'solid', borderColor: lineColor }
			}
		/>
	);
};
