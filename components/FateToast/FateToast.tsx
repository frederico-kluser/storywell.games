/**
 * @fileoverview FateToast organism — the fate-roll notification.
 *
 * Migrated to the design system: the emerald/red Tailwind literals now come from
 * the runtime theme (`success` / `danger`), the close button is
 * {@link CloseButton} and the stacking layer is `Z_INDEX_CLASS.toast` instead of
 * a bare `z-50` — a fate toast raised while a dialog is open used to render
 * underneath it, because both sat on layer 50.
 *
 * Not migrated to the `Toast` molecule: this component owns its own enter/exit
 * transition (`opacity`/`translate` driven by local state, with a 300ms exit
 * delay before `onClose`), and `Toast` has no exit animation — swapping it in
 * would have made the toast disappear instantly.
 *
 * @module components/FateToast
 */

import React, { useEffect, useState } from 'react';
import { Sparkles, AlertTriangle } from 'lucide-react';
import { FateEventType } from '../../types';
import { useColorsSafe } from '../../hooks/useThemeColors';
import { DURATION_MS, ICON_SIZE_CLASS, Z_INDEX_CLASS } from '../../constants/tokens';
import { CloseButton, Text } from '../atoms';

interface FateToastProps {
	type: FateEventType;
	hint?: string;
	onClose: () => void;
	labels: {
		fateGood: string;
		fateBad: string;
	};
}

/** Alpha suffix that turns a theme colour into the pale panel background. */
const PANEL_ALPHA = '1f';

export const FateToast: React.FC<FateToastProps> = ({ type, hint, onClose, labels }) => {
	const colors = useColorsSafe();
	const [isVisible, setIsVisible] = useState(false);
	const [isExiting, setIsExiting] = useState(false);

	useEffect(() => {
		// Trigger enter animation
		requestAnimationFrame(() => setIsVisible(true));

		// Auto-close after 4 seconds
		const timer = setTimeout(() => {
			handleClose();
		}, 4000);

		return () => clearTimeout(timer);
	}, []);

	const handleClose = () => {
		setIsExiting(true);
		setTimeout(() => {
			onClose();
		}, DURATION_MS.normal);
	};

	// Don't render neutral toasts
	if (type === 'neutral') return null;

	const isGood = type === 'good';
	const toneColor = isGood ? colors.success : colors.danger;
	const Icon = isGood ? Sparkles : AlertTriangle;

	return (
		<div
			className={`
        fixed top-6 left-1/2 -translate-x-1/2 ${Z_INDEX_CLASS.toast}
        transition-all duration-300 ease-out
        ${isVisible && !isExiting ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'}
      `}
			role="status"
			aria-live="polite"
		>
			<div
				className="flex items-center gap-3 px-5 py-3 shadow-lg"
				style={{
					backgroundColor: `${toneColor}${PANEL_ALPHA}`,
					color: toneColor,
					borderWidth: 2,
					borderStyle: 'solid',
					borderColor: toneColor,
				}}
			>
				<Icon className={`${ICON_SIZE_CLASS.lg} animate-pulse`} style={{ color: toneColor }} aria-hidden="true" />
				<div className="flex flex-col">
					<Text as="span" size="sm" weight="bold" className="uppercase tracking-wider" style={{ color: toneColor }}>
						{isGood ? labels.fateGood : labels.fateBad}
					</Text>
					{hint && (
						<Text as="span" size="xs" className="opacity-80 max-w-xs truncate" style={{ color: toneColor }}>
							{hint}
						</Text>
					)}
				</div>
				<CloseButton
					onClose={handleClose}
					size="md"
					label={isGood ? labels.fateGood : labels.fateBad}
					className="ml-2"
					style={{ color: toneColor }}
				/>
			</div>
		</div>
	);
};
