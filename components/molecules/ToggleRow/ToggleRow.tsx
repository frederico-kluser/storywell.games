/**
 * @fileoverview ToggleRow molecule — label + description + switch, on one row.
 *
 * Generalises the pattern repeated in SettingsModal and VoiceSettings, where the
 * switch was a bare `<button>` with a sliding `<div>` inside, no `role`, no
 * `aria-checked` and hardcoded stone colours.
 *
 * @module components/molecules/ToggleRow
 */

import React, { useId } from 'react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { DISABLED_CLASS, FOCUS_RING_CLASS, IconComponent, ICON_SIZE_CLASS } from '../../../constants/tokens';
import { Text } from '../../atoms';

export interface ToggleRowProps {
	/** Main label. */
	label: string;
	/** Current state. */
	checked: boolean;
	/** Called with the next state. */
	onChange: (checked: boolean) => void;
	/** Secondary line explaining what the toggle does. */
	description?: string;
	/** Optional icon before the label. */
	icon?: IconComponent;
	/** Blocks interaction. */
	disabled?: boolean;
	/** Why the row is disabled — surfaced as the `title`. */
	disabledReason?: string;
	className?: string;
}

export const ToggleRow: React.FC<ToggleRowProps> = ({
	label,
	checked,
	onChange,
	description,
	icon: Icon,
	disabled = false,
	disabledReason,
	className = '',
}: ToggleRowProps) => {
	const colors = useColorsSafe();
	const generatedId = useId();
	const labelId = `toggle-${generatedId}-label`;
	const descriptionId = description ? `toggle-${generatedId}-desc` : undefined;

	return (
		<div className={`flex items-center justify-between gap-4 ${className}`.trim()}>
			<div className="min-w-0 flex items-start gap-3">
				{Icon && (
					<Icon className={`${ICON_SIZE_CLASS.lg} mt-0.5`} style={{ color: colors.textAccent }} aria-hidden="true" />
				)}
				<div className="min-w-0">
					<Text id={labelId} as="span" size="xs" weight="bold" uppercase tone="secondary" className="block">
						{label}
					</Text>
					{description && (
						<Text id={descriptionId} as="span" size="xs" tone="secondary" className="block">
							{description}
						</Text>
					)}
				</div>
			</div>

			<button
				type="button"
				role="switch"
				aria-checked={checked}
				aria-labelledby={labelId}
				aria-describedby={descriptionId}
				disabled={disabled}
				title={disabled ? disabledReason : undefined}
				onClick={() => onChange(!checked)}
				className={`relative w-14 h-7 rounded-full transition-colors flex-shrink-0 ${DISABLED_CLASS} ${FOCUS_RING_CLASS}`}
				style={{
					backgroundColor: checked ? colors.buttonPrimary : colors.backgroundAccent,
					borderWidth: 2,
					borderStyle: 'solid',
					borderColor: colors.borderStrong,
				}}
			>
				<span
					className="absolute top-0.5 w-5 h-5 rounded-full transition-transform"
					style={{
						backgroundColor: checked ? colors.buttonPrimaryText : colors.backgroundSecondary,
						transform: checked ? 'translateX(1.75rem)' : 'translateX(0.125rem)',
					}}
				/>
			</button>
		</div>
	);
};
