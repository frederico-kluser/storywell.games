/**
 * @fileoverview ErrorModal organism — the API/network failure dialog.
 *
 * Migrated to the design system: the hand-rolled backdrop, the copied header
 * class string, the copied primary button and the `bg-stone-*` / `text-red-*`
 * literals are gone. Every colour now comes from the runtime theme, so the
 * dialog follows the AI-generated palette of the active story instead of staying
 * stone-grey forever.
 *
 * @module components/ErrorModal
 */

import React, { useId } from 'react';
import { AlertTriangle, CreditCard, ExternalLink } from 'lucide-react';
import { useColorsSafe } from '../hooks/useThemeColors';
import {
	CONTROL_SIZE_CLASS,
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_SIZE_CLASS,
	retroShadow,
} from '../constants/tokens';
import { Button, Text } from './atoms';
import { Modal, ModalBody, ModalHeader } from './molecules';
import { translations } from '../i18n/locales';
import { Language } from '../types';

/** The action row is taller than the `md` control size (the original used `py-3`). */
const TALL_CONTROL_STYLE: React.CSSProperties = { paddingTop: '0.75rem', paddingBottom: '0.75rem' };

export type ErrorType = 'insufficient_quota' | 'invalid_key' | 'rate_limit' | 'network' | 'generic';

interface ErrorModalProps {
	isOpen: boolean;
	onClose: () => void;
	errorType: ErrorType;
	errorMessage?: string;
	language: Language;
}

type ErrorContentEntry = { title: string; description: string; action: string; link?: string };

const getErrorContent = (t: Record<string, string>): Record<ErrorType, ErrorContentEntry> => ({
	insufficient_quota: {
		title: t.errorModal_insufficientCredits_title,
		description: t.errorModal_insufficientCredits_desc,
		action: t.errorModal_insufficientCredits_action,
		link: 'https://openrouter.ai/credits',
	},
	invalid_key: {
		title: t.errorModal_invalidKey_title,
		description: t.errorModal_invalidKey_desc,
		action: t.errorModal_invalidKey_action,
		link: 'https://openrouter.ai/keys',
	},
	rate_limit: {
		title: t.errorModal_rateLimit_title,
		description: t.errorModal_rateLimit_desc,
		action: t.errorModal_rateLimit_action,
	},
	network: {
		title: t.errorModal_network_title,
		description: t.errorModal_network_desc,
		action: t.errorModal_network_action,
	},
	generic: {
		title: t.errorModal_generic_title,
		description: t.errorModal_generic_desc,
		action: t.errorModal_generic_action,
	},
});

export const ErrorModal: React.FC<ErrorModalProps> = ({ isOpen, onClose, errorType, errorMessage, language }) => {
	const t = translations[language] ?? translations.en;
	const colors = useColorsSafe();
	const titleId = `error-modal-title-${useId()}`;

	if (!isOpen) return null;

	const content = getErrorContent(t)[errorType];
	const BadgeIcon = errorType === 'insufficient_quota' ? CreditCard : AlertTriangle;

	/**
	 * The primary action is an anchor for the two error types that link out, and a
	 * button otherwise. `Button` renders a `<button>` only, so the anchor keeps the
	 * shared class/style recipe inline instead of losing `href`, `target` and
	 * `rel` — see the handoff note about a polymorphic `as`/`href` prop.
	 */
	const primaryClassName = [
		'flex-1 inline-flex items-center justify-center gap-2 border-2 font-bold uppercase tracking-widest transition-all',
		CONTROL_SIZE_CLASS.md,
		DISABLED_CLASS,
		FOCUS_RING_CLASS,
	].join(' ');

	const primaryStyle: React.CSSProperties = {
		backgroundColor: colors.buttonPrimary,
		color: colors.buttonPrimaryText,
		borderColor: colors.borderStrong,
		boxShadow: retroShadow(colors.shadow, 'sm'),
		...TALL_CONTROL_STYLE,
	};

	return (
		<Modal isOpen={isOpen} onClose={onClose} size="md" backdrop="dark" labelledBy={titleId}>
			<ModalHeader title={content.title} titleId={titleId} icon={AlertTriangle} tone="danger" onClose={onClose} />

			<ModalBody>
				<div className="flex items-start gap-4">
					<span
						className="w-12 h-12 flex items-center justify-center flex-shrink-0"
						style={{
							backgroundColor: `${colors.danger}1f`,
							borderWidth: 2,
							borderStyle: 'solid',
							borderColor: `${colors.danger}66`,
						}}
					>
						<BadgeIcon className={ICON_SIZE_CLASS.xl} style={{ color: colors.danger }} aria-hidden="true" />
					</span>
					<div>
						<Text tone="accent" size="sm" mono className="leading-relaxed">
							{content.description}
						</Text>
						{errorMessage && (
							<Text
								tone="secondary"
								size="xs"
								mono
								className="mt-2 p-2"
								style={{
									backgroundColor: colors.backgroundAccent,
									borderWidth: 1,
									borderStyle: 'solid',
									borderColor: colors.border,
								}}
							>
								{errorMessage}
							</Text>
						)}
					</div>
				</div>

				<div className="flex gap-3 pt-4">
					{content.link ? (
						<a
							href={content.link}
							target="_blank"
							rel="noopener noreferrer"
							className={primaryClassName}
							style={primaryStyle}
						>
							<ExternalLink className={ICON_SIZE_CLASS.md} aria-hidden="true" />
							{content.action}
						</a>
					) : (
						<Button variant="primary" className="flex-1" onClick={onClose} style={TALL_CONTROL_STYLE}>
							{content.action}
						</Button>
					)}
					<Button
						variant="ghost"
						onClick={onClose}
						shadow="none"
						className="px-6"
						style={{
							...TALL_CONTROL_STYLE,
							color: colors.textAccent,
							borderColor: colors.border,
						}}
					>
						{t.close}
					</Button>
				</div>

				{errorType === 'insufficient_quota' && t.errorModal_creditTip && (
					<Text tone="secondary" size="xs" mono className="text-center">
						{t.errorModal_creditTip}
					</Text>
				)}
			</ModalBody>
		</Modal>
	);
};
