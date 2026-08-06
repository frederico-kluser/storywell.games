/**
 * @fileoverview EmptyState molecule — placeholder for empty lists and zero results.
 *
 * @module components/molecules/EmptyState
 */

import React from 'react';
import { Inbox } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import { IconComponent } from '../../../constants/tokens';
import { Button, Heading, Text } from '../../atoms';

export interface EmptyStateProps {
	/** Headline, e.g. "No stories yet". */
	title: string;
	/** Supporting copy explaining what to do next. */
	description?: string;
	/** Illustration icon. Defaults to lucide's `Inbox`. */
	icon?: IconComponent;
	/** Label of the primary call to action. Requires `onAction`. */
	actionLabel?: string;
	/** Primary call to action. */
	onAction?: () => void;
	/** Custom content rendered below the description, instead of the button. */
	children?: React.ReactNode;
	className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
	title,
	description,
	icon: Icon = Inbox,
	actionLabel,
	onAction,
	children,
	className = '',
}: EmptyStateProps) => {
	const colors = useColorsSafe();

	return (
		<div
			className={`flex flex-col items-center justify-center text-center gap-3 p-8 ${className}`.trim()}
			role="status"
		>
			<Icon className="w-12 h-12" style={{ color: colors.textSecondary }} aria-hidden="true" />
			<Heading level={3} size="sm">
				{title}
			</Heading>
			{description && (
				<Text tone="secondary" size="sm" className="max-w-prose">
					{description}
				</Text>
			)}
			{children}
			{actionLabel && onAction && (
				<Button variant="primary" size="md" onClick={onAction}>
					{actionLabel}
				</Button>
			)}
		</div>
	);
};
