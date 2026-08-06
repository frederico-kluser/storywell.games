/**
 * @fileoverview VoiceSettings organism — the TTS voice picker.
 *
 * Migrated to the design system: hand-rolled backdrop, copied header bar, copied
 * white-on-dark close button, the bare `<button>` masquerading as a switch (no
 * `role`, no `aria-checked`), the `.retro-input`-style hardcoded input and the
 * `bg-stone-*` literals are gone. Every colour is now read from the runtime
 * theme, so this dialog follows the AI-generated palette of the active story.
 *
 * Why the voice row is not an `OptionCard`: the row carries a second interactive
 * control (the per-voice preview button). `OptionCard` renders a `<button>`, and
 * putting the preview button inside it would nest one button in another —
 * invalid HTML and an accessibility regression. The row is therefore composed
 * from atoms, with the select control and the preview control as siblings.
 *
 * @module components/VoiceSettings
 */

import React, { useId, useState } from 'react';
import { Check, Play, Volume2 } from 'lucide-react';
import { generateSpeechWithTTS, TTSVoice } from '../../utils/ai';
import { playMP3Audio } from '../../utils/ai';
import { useColorsSafe } from '../../hooks/useThemeColors';
import { useApiKey } from '../../contexts';
import { DISABLED_CLASS, FOCUS_RING_CLASS, ICON_SIZE_CLASS, retroShadow } from '../../constants/tokens';
import { Button, Input, Spinner, Text } from '../atoms';
import { FormField, Modal, ModalBody, ModalFooter, ModalHeader, ToggleRow } from '../molecules';

interface VoiceSettingsProps {
	isOpen: boolean;
	onClose: () => void;
	selectedVoice: TTSVoice;
	onVoiceChange: (voice: TTSVoice) => void;
	useTone: boolean;
	onUseToneChange: (useTone: boolean) => void;
	previewText?: string;
}

/**
 * Voice descriptions for each available TTS voice.
 */
const voiceDescriptions: Record<TTSVoice, { name: string; description: string }> = {
	alloy: { name: 'Alloy', description: 'Neutral, balanced, versatile' },
	ash: { name: 'Ash', description: 'Warm, conversational, friendly' },
	ballad: { name: 'Ballad', description: 'Expressive, melodic, storytelling' },
	coral: { name: 'Coral', description: 'Clear, professional, engaging' },
	echo: { name: 'Echo', description: 'Warm, soft, comforting' },
	fable: { name: 'Fable', description: 'Dramatic, British accent, theatrical' },
	nova: { name: 'Nova', description: 'Energetic, bright, youthful' },
	onyx: { name: 'Onyx', description: 'Deep, authoritative, masculine' },
	sage: { name: 'Sage', description: 'Calm, wise, measured' },
	shimmer: { name: 'Shimmer', description: 'Gentle, soft, feminine' },
	verse: { name: 'Verse', description: 'Poetic, artistic, expressive' },
};

const allVoices: TTSVoice[] = [
	'alloy',
	'ash',
	'ballad',
	'coral',
	'echo',
	'fable',
	'nova',
	'onyx',
	'sage',
	'shimmer',
	'verse',
];

export const VoiceSettings: React.FC<VoiceSettingsProps> = ({
	isOpen,
	onClose,
	selectedVoice,
	onVoiceChange,
	useTone,
	onUseToneChange,
	previewText = 'Hello! This is a preview of how I sound. Each voice has its own unique character and personality.',
}) => {
	const colors = useColorsSafe();
	// A prévia de voz fala com o OpenRouter; a chave vem do contexto.
	const apiKey = useApiKey();
	const titleId = `voice-settings-title-${useId()}`;
	const [previewingVoice, setPreviewingVoice] = useState<TTSVoice | null>(null);
	const [customPreviewText, setCustomPreviewText] = useState(previewText);

	if (!isOpen) return null;

	const handlePreview = async (voice: TTSVoice) => {
		if (previewingVoice) return; // Already previewing

		setPreviewingVoice(voice);
		try {
			// Use tone instructions only if useTone is enabled
			const instructions = useTone ? 'Speak naturally and clearly, as if introducing yourself.' : undefined;
			const audio = await generateSpeechWithTTS(apiKey, customPreviewText, voice, instructions, useTone);

			if (audio) {
				await playMP3Audio(audio);
			}
		} catch (e) {
			console.error('Preview failed:', e);
		} finally {
			setPreviewingVoice(null);
		}
	};

	const handleSelectVoice = (voice: TTSVoice) => {
		onVoiceChange(voice);
	};

	/** Divider between the two fixed sections and the scrolling list. */
	const sectionStyle: React.CSSProperties = {
		backgroundColor: colors.backgroundSecondary,
		borderBottomWidth: 2,
		borderBottomStyle: 'solid',
		borderColor: colors.border,
	};

	return (
		<Modal isOpen={isOpen} onClose={onClose} size="lg" backdrop="dark" labelledBy={titleId}>
			<ModalHeader title="Voice Settings" titleId={titleId} icon={Volume2} tone="inverted" onClose={onClose} />

			{/* Tone Mode Toggle */}
			<div className="p-4 flex-shrink-0" style={sectionStyle}>
				<ToggleRow
					label="Voice Tone"
					checked={useTone}
					onChange={onUseToneChange}
					description={
						useTone
							? 'Asks the story model for an emotional tone on every line.'
							: 'Skips the emotional tone request, saving tokens each turn.'
					}
				/>
				<Text tone="secondary" size="xs" className="mt-1 italic">
					Either way the audio is the same: the speech provider has no tone field, so the tone is recorded and reported,
					never spoken.
				</Text>
			</div>

			{/* Preview Text Input */}
			<div className="p-4 flex-shrink-0" style={sectionStyle}>
				<FormField label="Preview Text">
					{({ id }) => (
						<Input
							id={id}
							type="text"
							value={customPreviewText}
							onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCustomPreviewText(e.target.value)}
							placeholder="Type text to preview..."
							className="font-mono"
							inputSize="md"
							elevated={false}
						/>
					)}
				</FormField>
			</div>

			{/* Voice List */}
			<ModalBody padding="p-4" spacing="">
				<div className="grid gap-3">
					{allVoices.map((voice) => {
						const info = voiceDescriptions[voice];
						const isSelected = voice === selectedVoice;
						const isPreviewing = voice === previewingVoice;

						return (
							<div
								key={voice}
								className="p-4 flex items-center justify-between gap-3 transition-all"
								style={{
									backgroundColor: isSelected ? colors.buttonPrimary : colors.backgroundSecondary,
									color: isSelected ? colors.buttonPrimaryText : colors.textAccent,
									borderWidth: 2,
									borderStyle: 'solid',
									borderColor: isSelected ? colors.buttonPrimary : colors.border,
									boxShadow: isSelected ? retroShadow(colors.shadow, 'sm') : undefined,
								}}
							>
								<button
									type="button"
									aria-pressed={isSelected}
									onClick={() => handleSelectVoice(voice)}
									className={`flex-1 min-w-0 flex items-center gap-3 text-left clickable click-card cursor-pointer ${FOCUS_RING_CLASS}`}
								>
									{isSelected && (
										<span
											className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0"
											style={{ backgroundColor: colors.success }}
										>
											<Check
												className={ICON_SIZE_CLASS.md}
												style={{ color: colors.buttonPrimaryText }}
												aria-hidden="true"
											/>
										</span>
									)}
									<span className="min-w-0">
										<Text
											as="span"
											weight="bold"
											size="lg"
											className="block uppercase"
											style={{ color: isSelected ? colors.buttonPrimaryText : colors.text }}
										>
											{info.name}
										</Text>
										<Text
											as="span"
											size="xs"
											className="block"
											style={{ color: isSelected ? colors.border : colors.textSecondary }}
										>
											{info.description}
										</Text>
									</span>
								</button>

								<button
									type="button"
									onClick={() => handlePreview(voice)}
									disabled={previewingVoice !== null}
									title="Preview voice"
									aria-label={`Preview voice ${info.name}`}
									className={`p-3 flex-shrink-0 transition-colors ${DISABLED_CLASS} ${FOCUS_RING_CLASS}`}
									style={{
										backgroundColor: isSelected ? `${colors.buttonPrimaryText}33` : colors.backgroundAccent,
										color: isSelected ? colors.buttonPrimaryText : colors.textAccent,
									}}
								>
									{isPreviewing ? (
										<Spinner size="lg" color={isSelected ? colors.buttonPrimaryText : colors.textAccent} decorative />
									) : (
										<Play className={ICON_SIZE_CLASS.lg} aria-hidden="true" />
									)}
								</button>
							</div>
						);
					})}
				</div>
			</ModalBody>

			{/* Footer */}
			<ModalFooter align="between" style={{ borderColor: colors.border, backgroundColor: colors.backgroundSecondary }}>
				<Text tone="secondary" size="xs" mono>
					Selected:{' '}
					<Text as="strong" weight="bold" size="xs" className="inline">
						{voiceDescriptions[selectedVoice].name}
					</Text>
				</Text>
				<Button variant="primary" onClick={onClose} className="px-6">
					Done
				</Button>
			</ModalFooter>
		</Modal>
	);
};
