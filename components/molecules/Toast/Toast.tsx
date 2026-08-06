/**
 * @fileoverview Toast molecule — transient, non-blocking notification.
 *
 * Generalises the ad-hoc floating banners in the app and gives toasts their own
 * stacking layer (`Z_INDEX.toast`), above modals, so a notification raised while
 * a dialog is open is not swallowed by it.
 *
 * @module components/molecules/Toast
 */

import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { useColorsSafe } from '../../../hooks/useThemeColors';
import {
	ANIMATION_CLASS,
	DURATION_MS,
	ICON_SIZE_CLASS,
	IconComponent,
	Z_INDEX_CLASS,
	retroShadow,
} from '../../../constants/tokens';
import { CloseButton, Text } from '../../atoms';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';
export type ToastPosition = 'top' | 'bottom' | 'top-right' | 'bottom-right';

export interface ToastProps {
	/** Controls visibility. */
	isOpen: boolean;
	/** Main message. */
	message: React.ReactNode;
	/** Optional bold title above the message. */
	title?: string;
	/** Semantic colour. Defaults to `info`. */
	tone?: ToastTone;
	/** Dismiss handler. When omitted the toast has no close button. */
	onClose?: () => void;
	/**
	 * Auto-dismiss delay in ms. `0` disables it. Defaults to 5000.
	 * Requires `onClose`.
	 */
	duration?: number;
	/** Where it floats. Defaults to `top`. */
	position?: ToastPosition;
	/** Icon override; defaults to one per tone. */
	icon?: IconComponent;
	/** Renders in place instead of floating over the page. */
	inline?: boolean;
	/** Accessible name of the close control. */
	closeLabel?: string;
	className?: string;
}

const POSITION_CLASS: Record<ToastPosition, string> = {
	top: 'fixed top-4 left-1/2 -translate-x-1/2',
	bottom: 'fixed bottom-4 left-1/2 -translate-x-1/2',
	'top-right': 'fixed top-4 right-4',
	'bottom-right': 'fixed bottom-4 right-4',
};

const DEFAULT_ICON: Record<ToastTone, IconComponent> = {
	info: Info,
	success: CheckCircle2,
	warning: AlertTriangle,
	danger: XCircle,
};

export const Toast: React.FC<ToastProps> = ({
	isOpen,
	message,
	title,
	tone = 'info',
	onClose,
	duration = DURATION_MS.slower * 5,
	position = 'top',
	icon,
	inline = false,
	closeLabel = 'Dismiss notification',
	className = '',
}: ToastProps) => {
	const colors = useColorsSafe();

	useEffect(() => {
		if (!isOpen || !onClose || duration <= 0) return;
		const timer = setTimeout(onClose, duration);
		return () => clearTimeout(timer);
	}, [isOpen, onClose, duration]);

	if (!isOpen) return null;

	const toneColor =
		tone === 'success'
			? colors.success
			: tone === 'warning'
				? colors.warning
				: tone === 'danger'
					? colors.danger
					: colors.textAccent;

	const Icon = icon ?? DEFAULT_ICON[tone];
	const isAlert = tone === 'danger' || tone === 'warning';

	return (
		<div
			role={isAlert ? 'alert' : 'status'}
			aria-live={isAlert ? 'assertive' : 'polite'}
			className={[
				'flex items-start gap-3 p-4 max-w-md',
				inline ? 'w-full' : `${POSITION_CLASS[position]} ${Z_INDEX_CLASS.toast}`,
				ANIMATION_CLASS.fadeIn,
				className,
			]
				.filter(Boolean)
				.join(' ')}
			style={{
				backgroundColor: colors.backgroundSecondary,
				color: colors.text,
				borderWidth: 2,
				borderStyle: 'solid',
				borderColor: toneColor,
				boxShadow: retroShadow(colors.shadow, 'sm'),
			}}
		>
			<Icon className={`${ICON_SIZE_CLASS.lg} flex-shrink-0 mt-0.5`} style={{ color: toneColor }} aria-hidden="true" />
			<div className="min-w-0 flex-1">
				{title && (
					<Text as="span" weight="bold" uppercase size="xs" className="block" style={{ color: toneColor }}>
						{title}
					</Text>
				)}
				{typeof message === 'string' ? (
					<Text as="span" size="sm" className="block">
						{message}
					</Text>
				) : (
					message
				)}
			</div>
			{onClose && <CloseButton onClose={onClose} size="md" label={closeLabel} className="flex-shrink-0" />}
		</div>
	);
};
