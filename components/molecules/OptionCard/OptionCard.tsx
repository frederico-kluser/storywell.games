/**
 * @fileoverview OptionCard molecule — a large, selectable card.
 *
 * The shape used by the settings entries, the narrative-style presets, the voice
 * picker and the action options: icon + title + description, selectable, with a
 * disabled state that explains itself.
 *
 * @module components/molecules/OptionCard
 */

import React from 'react';
import { Check } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_SIZE_CLASS,
	IconComponent,
	retroShadow,
} from '../../../constants/tokens';
import { Text } from '../../atoms';

export interface OptionCardProps {
	/** Card title. */
	title: string;
	/** Supporting line below the title. */
	description?: string;
	/** Optional leading icon. */
	icon?: IconComponent;
	/** Highlights the card and sets `aria-pressed`/`aria-selected`. */
	selected?: boolean;
	/** Click handler. */
	onSelect?: () => void;
	/** Blocks interaction. */
	disabled?: boolean;
	/** Why it is disabled — surfaced as the `title` attribute. */
	disabledReason?: string;
	/** Renders the check mark when selected. Defaults to `true`. */
	showCheck?: boolean;
	/** Extra content rendered on the right (badges, previews, audio controls). */
	trailing?: React.ReactNode;
	/** Content rendered below the description. */
	children?: React.ReactNode;
	className?: string;
}

export const OptionCard: React.FC<OptionCardProps> = ({
	title,
	description,
	icon: Icon,
	selected = false,
	onSelect,
	disabled = false,
	disabledReason,
	showCheck = true,
	trailing,
	children,
	className = '',
}: OptionCardProps) => {
	const colors = useColorsSafe();

	return (
		<button
			type="button"
			onClick={onSelect}
			disabled={disabled}
			aria-pressed={selected}
			title={disabled ? disabledReason : undefined}
			className={[
				'w-full p-4 flex items-center gap-4 text-left transition-all',
				DISABLED_CLASS,
				FOCUS_RING_CLASS,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{
				backgroundColor: selected ? colors.backgroundAccent : colors.backgroundSecondary,
				color: colors.text,
				borderWidth: 2,
				borderStyle: disabled ? 'dashed' : 'solid',
				borderColor: selected ? colors.borderStrong : colors.border,
				boxShadow: selected && !disabled ? retroShadow(colors.shadow, 'sm') : undefined,
			}}
		>
			{Icon && (
				<span
					className="w-12 h-12 flex items-center justify-center flex-shrink-0"
					style={{ backgroundColor: colors.backgroundAccent }}
				>
					<Icon className={ICON_SIZE_CLASS.xl} style={{ color: colors.textAccent }} aria-hidden="true" />
				</span>
			)}

			<span className="flex-1 min-w-0 block">
				<Text as="span" weight="bold" uppercase size="sm" className="block">
					{title}
				</Text>
				{description && (
					<Text as="span" tone="secondary" size="xs" className="block">
						{description}
					</Text>
				)}
				{children}
			</span>

			{trailing}

			{showCheck && selected && (
				<Check className={`${ICON_SIZE_CLASS.lg} flex-shrink-0`} style={{ color: colors.success }} aria-hidden="true" />
			)}
		</button>
	);
};
