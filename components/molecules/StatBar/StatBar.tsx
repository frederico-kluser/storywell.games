/**
 * @fileoverview StatBar molecule — a named character statistic with its bar.
 *
 * Label + numeric readout + {@link ProgressBar}, the shape used by HP, stamina
 * and the risk/reward meters of the fate roll.
 *
 * @module components/molecules/StatBar
 */

import React from 'react';
import { IconComponent, ICON_SIZE_CLASS } from '../../../constants/tokens';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { ProgressBar, ProgressBarTone, Text } from '../../atoms';

export interface StatBarProps {
	/** Statistic name, e.g. `HP`. */
	label: string;
	/** Current value. */
	value: number;
	/** Maximum value. Defaults to `100`. */
	max?: number;
	/** Optional leading icon. */
	icon?: IconComponent;
	/**
	 * Semantic colour. When omitted the tone is derived from how full the bar is
	 * (danger under 25%, warning under 50%, success above).
	 */
	tone?: ProgressBarTone;
	/** Renders `value / max` next to the label. Defaults to `true`. */
	showNumbers?: boolean;
	/** Unit suffix appended to the readout, e.g. `%`. */
	unit?: string;
	className?: string;
}

/** Picks a tone from the fill ratio when the caller has no opinion. */
export const deriveStatTone = (value: number, max: number): ProgressBarTone => {
	if (max <= 0) return 'danger';
	const ratio = value / max;
	if (ratio <= 0.25) return 'danger';
	if (ratio <= 0.5) return 'warning';
	return 'success';
};

export const StatBar: React.FC<StatBarProps> = ({
	label,
	value,
	max = 100,
	icon: Icon,
	tone,
	showNumbers = true,
	unit = '',
	className = '',
}: StatBarProps) => {
	const colors = useColorsSafe();
	const resolvedTone = tone ?? deriveStatTone(value, max);

	return (
		<div className={`flex flex-col gap-1 w-full ${className}`.trim()}>
			<div className="flex items-center justify-between gap-2">
				<span className="flex items-center gap-1.5 min-w-0">
					{Icon && <Icon className={ICON_SIZE_CLASS.sm} style={{ color: colors.textAccent }} aria-hidden="true" />}
					<Text as="span" size="xs" weight="bold" uppercase tone="secondary">
						{label}
					</Text>
				</span>
				{showNumbers && (
					<Text as="span" size="xs" weight="bold" className="tabular-nums">
						{`${value}${unit} / ${max}${unit}`}
					</Text>
				)}
			</div>
			<ProgressBar value={value} max={max} tone={resolvedTone} label={label} size="sm" />
		</div>
	);
};
