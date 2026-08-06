/**
 * @fileoverview SettingsModal organism — the app's settings dialog.
 *
 * Migrated to the design system. What went away: the hand-rolled backdrop, the
 * copied header class string, the copied white-on-dark close button, five copies
 * of the `w-full p-4 border-2 bg-white … group` option card, two open-coded
 * confirmation panels (now {@link ConfirmDialog}) and 41 lines' worth of
 * `bg-stone-*` / `text-red-*` / `text-orange-*` literals that ignored the runtime
 * theme entirely. The dialog now follows the AI-generated palette of the active
 * story and gets a focus trap, Escape-to-dismiss and `aria-modal` for free.
 *
 * @module components/SettingsModal
 */

import React, { useId, useState } from 'react';
import { AlertTriangle, Edit3, Key, Palette, Settings, Trash2, Volume2 } from 'lucide-react';
import { useColorsSafe } from '../../hooks/useThemeColors';
import { Button } from '../atoms';
import { ConfirmDialog, Modal, ModalBody, ModalFooter, ModalHeader, OptionCard } from '../molecules';

interface SettingsModalProps {
	isOpen: boolean;
	onClose: () => void;
	onOpenVoiceSettings: () => void;
	onOpenNarrativeStyle: () => void;
	onOpenThemeColors: () => void;
	onDeleteDatabase: () => Promise<void>;
	onDeleteApiKey: () => void;
	canEditNarrativeStyle: boolean;
	canEditThemeColors: boolean;
	t: Record<string, string>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
	isOpen,
	onClose,
	onOpenVoiceSettings,
	onOpenNarrativeStyle,
	onOpenThemeColors,
	onDeleteDatabase,
	onDeleteApiKey,
	canEditNarrativeStyle,
	canEditThemeColors,
	t,
}) => {
	const colors = useColorsSafe();
	const titleId = `settings-modal-title-${useId()}`;
	const [showDeleteDbConfirm, setShowDeleteDbConfirm] = useState(false);
	const [showDeleteKeyConfirm, setShowDeleteKeyConfirm] = useState(false);
	const [isDeletingDb, setIsDeletingDb] = useState(false);

	if (!isOpen) return null;

	const handleOpenVoiceSettings = () => {
		onClose();
		onOpenVoiceSettings();
	};

	const handleOpenNarrativeStyle = () => {
		if (!canEditNarrativeStyle) return;
		onClose();
		onOpenNarrativeStyle();
	};

	const handleOpenThemeColors = () => {
		if (!canEditThemeColors) return;
		onClose();
		onOpenThemeColors();
	};

	const handleDeleteDatabase = async () => {
		setIsDeletingDb(true);
		try {
			await onDeleteDatabase();
			setShowDeleteDbConfirm(false);
			onClose();
		} catch (error) {
			console.error('Failed to delete database:', error);
		} finally {
			setIsDeletingDb(false);
		}
	};

	const handleDeleteApiKey = () => {
		onDeleteApiKey();
		setShowDeleteKeyConfirm(false);
		onClose();
	};

	return (
		<Modal isOpen={isOpen} onClose={onClose} size="md" backdrop="dark" labelledBy={titleId}>
			<ModalHeader
				title={t.settings || 'Settings'}
				titleId={titleId}
				icon={Settings}
				tone="inverted"
				onClose={onClose}
				closeLabel={t.settingsClose || 'Close'}
			/>

			<ModalBody padding="p-4" spacing="space-y-3">
				<OptionCard
					icon={Edit3}
					title={t.settingsNarrativeStyle || 'Edit Narrative Style'}
					description={
						canEditNarrativeStyle
							? t.settingsNarrativeStyleDesc || 'Adjust tone presets or inject a custom writing brief.'
							: t.settingsNarrativeStyleDisabled || 'Start a story to edit its narrative tone.'
					}
					disabled={!canEditNarrativeStyle}
					onSelect={handleOpenNarrativeStyle}
				/>

				<OptionCard
					icon={Palette}
					title={t.settingsThemeColors || 'Theme Colors'}
					description={
						canEditThemeColors
							? t.settingsThemeColorsDesc || 'Customize colors, fonts and text size.'
							: t.settingsThemeColorsDisabled || 'Start a story to customize its theme.'
					}
					disabled={!canEditThemeColors}
					onSelect={handleOpenThemeColors}
				/>

				<OptionCard
					icon={Volume2}
					title={t.settingsVoice || 'Voice Settings'}
					description={t.settingsVoiceDesc || 'Configure TTS voice and tone options'}
					onSelect={handleOpenVoiceSettings}
				/>

				<OptionCard
					icon={Trash2}
					title={t.settingsDeleteDb || 'Delete All Saves'}
					description={t.settingsDeleteDbDesc || 'Remove all stories from local storage'}
					onSelect={() => setShowDeleteDbConfirm(true)}
				/>

				<OptionCard
					icon={Key}
					title={t.settingsDeleteKey || 'Remove API Key'}
					description={t.settingsDeleteKeyDesc || 'Clear saved OpenRouter key and return to start'}
					onSelect={() => setShowDeleteKeyConfirm(true)}
				/>
			</ModalBody>

			<ModalFooter align="center" style={{ borderColor: colors.border, backgroundColor: colors.backgroundSecondary }}>
				<Button variant="primary" fullWidth onClick={onClose}>
					{t.settingsClose || 'Close'}
				</Button>
			</ModalFooter>

			{/*
			 * Both confirmations are `ConfirmDialog`s nested inside this dialog. There is
			 * no portal in the design system, so they render inside the dialog element —
			 * which is fine: the backdrop is `position: fixed` and its containing block is
			 * this modal's own full-viewport backdrop, so `overflow-hidden` on the dialog
			 * does not clip it, and `Modal` answers Escape on the top-most dialog only.
			 */}
			<ConfirmDialog
				isOpen={showDeleteDbConfirm}
				onCancel={() => setShowDeleteDbConfirm(false)}
				onConfirm={handleDeleteDatabase}
				destructive
				loading={isDeletingDb}
				icon={AlertTriangle}
				title={t.settingsConfirmDelete || 'Confirm Deletion'}
				message={
					t.settingsDeleteDbWarning ||
					'This will permanently delete all your saved stories. This action cannot be undone.'
				}
				confirmLabel={isDeletingDb ? t.settingsDeleting || 'Deleting...' : t.settingsDeleteConfirm || 'Delete All'}
				cancelLabel={t.cancel || 'Cancel'}
			/>

			<ConfirmDialog
				isOpen={showDeleteKeyConfirm}
				onCancel={() => setShowDeleteKeyConfirm(false)}
				onConfirm={handleDeleteApiKey}
				destructive
				icon={AlertTriangle}
				title={t.settingsConfirmDelete || 'Confirm Deletion'}
				message={
					t.settingsDeleteKeyWarning ||
					'This will remove your API key. You will need to enter it again to continue playing.'
				}
				confirmLabel={t.settingsRemoveKey || 'Remove Key'}
				cancelLabel={t.cancel || 'Cancel'}
			/>
		</Modal>
	);
};
