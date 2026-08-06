/**
 * @fileoverview ThemeColorsModal organism — palette, font family and font size.
 *
 * This dialog already read every colour from the runtime theme, so the migration
 * is structural rather than chromatic: the hand-rolled `rgba(0,0,0,0.5)` backdrop
 * (which trapped no focus, answered no Escape and set no `aria-modal`) is now
 * {@link Modal}, the bare close button is {@link CloseButton}, the four
 * `<Loader2 className="animate-spin" />` are {@link Spinner}, the two hardcoded
 * textareas are {@link TextArea}, the six hand-styled buttons are {@link Button}
 * and {@link IconButton}, and the inline `8px 8px 0px` / `2px 2px 0px` shadows
 * now come from `retroShadow()`.
 *
 * @module components/ThemeColorsModal
 */

import React, { useId, useState } from 'react';
import { Minus, Palette, Plus, RefreshCw, Type } from 'lucide-react';
import { useThemeColors } from '../hooks/useThemeColors';
import { getFontByFamily } from '../constants/fonts';
import { VoiceInput } from './VoiceInput';
import { Language } from '../types';
import { RADIUS, retroShadow } from '../constants/tokens';
import { Button, Divider, Heading, IconButton, Text, TextArea } from './atoms';
import { Modal, ModalBody, ModalHeader } from './molecules';

interface ThemeColorsModalProps {
	isOpen: boolean;
	onClose: () => void;
	onRegenerateColors: (userConsiderations?: string) => Promise<void>;
	onRegenerateFont: (userConsiderations?: string) => Promise<void>;
	onFontSizeChange: (delta: number) => void;
	isGeneratingColors: boolean;
	isGeneratingFont: boolean;
	apiKey: string;
	language: Language;
}

// Font size limits
const MIN_FONT_SIZE = 0.7;
const MAX_FONT_SIZE = 1.5;
const FONT_SIZE_STEP = 0.1;

/**
 * Modal component for managing theme colors, font style, and font size.
 * Each setting can be configured independently without affecting the others.
 */
export const ThemeColorsModal: React.FC<ThemeColorsModalProps> = ({
	isOpen,
	onClose,
	onRegenerateColors,
	onRegenerateFont,
	onFontSizeChange,
	isGeneratingColors,
	isGeneratingFont,
	apiKey,
	language,
}) => {
	const [colorInput, setColorInput] = useState('');
	const [fontInput, setFontInput] = useState('');
	const { colors, fontFamily, fontFamilyCSS, fontSize } = useThemeColors();
	const titleId = `theme-colors-title-${useId()}`;

	// Get font info for display
	const currentFont = getFontByFamily(fontFamily);

	if (!isOpen) return null;

	const handleRegenerateColors = async () => {
		await onRegenerateColors(colorInput.trim() || undefined);
		setColorInput('');
	};

	const handleRegenerateFont = async () => {
		await onRegenerateFont(fontInput.trim() || undefined);
		setFontInput('');
	};

	const handleQuickRegenerateColors = async () => {
		await onRegenerateColors();
	};

	const handleQuickRegenerateFont = async () => {
		await onRegenerateFont();
	};

	const handleFontSizeDecrease = () => {
		if (fontSize > MIN_FONT_SIZE) {
			onFontSizeChange(-FONT_SIZE_STEP);
		}
	};

	const handleFontSizeIncrease = () => {
		if (fontSize < MAX_FONT_SIZE) {
			onFontSizeChange(FONT_SIZE_STEP);
		}
	};

	const handleColorVoiceInput = (text: string) => {
		setColorInput((prev) => (prev ? prev + ' ' + text : text));
	};

	const handleFontVoiceInput = (text: string) => {
		setFontInput((prev) => (prev ? prev + ' ' + text : text));
	};

	const isAnyGenerating = isGeneratingColors || isGeneratingFont;

	/** The action buttons are `xs`-sized with a half-height retro shadow. */
	const actionShadow = { boxShadow: retroShadow(colors.shadow, 'sm') };

	/** Preview boxes and the input surfaces sit on the base background. */
	const inspectorSurface: React.CSSProperties = {
		backgroundColor: colors.background,
		borderWidth: 2,
		borderStyle: 'solid',
		borderColor: colors.border,
	};

	return (
		<Modal
			isOpen={isOpen}
			onClose={onClose}
			size="lg"
			backdrop="dark"
			shadow="md"
			labelledBy={titleId}
			contentClassName="md:max-w-lg"
		>
			<ModalHeader title="Theme Settings" titleId={titleId} icon={Palette} tone="accent" onClose={onClose} />

			<ModalBody padding="p-6" spacing="space-y-6">
				{/* ===== COLORS SECTION ===== */}
				<section>
					<Heading level={3} size="sm" icon={Palette} color={colors.textSecondary} className="mb-3">
						Color Palette
					</Heading>

					{/* Current Colors Preview */}
					<div className="mb-3">
						<div className="flex gap-1 flex-wrap">
							{[
								colors.background,
								colors.backgroundSecondary,
								colors.backgroundAccent,
								colors.text,
								colors.buttonPrimary,
								colors.success,
								colors.warning,
								colors.danger,
							].map((color, idx) => (
								<div
									key={idx}
									className="w-8 h-8"
									style={{
										backgroundColor: color,
										border: `1px solid ${colors.border}`,
										borderRadius: RADIUS.sm,
									}}
									title={color}
								/>
							))}
						</div>
					</div>

					{/* Color Input with Voice */}
					<div className="flex gap-2 mb-3">
						<TextArea
							value={colorInput}
							onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setColorInput(e.target.value)}
							placeholder="e.g., 'darker tones', 'more vibrant', 'cyberpunk neon'..."
							rows={2}
							noResize
							elevated={false}
							disabled={isAnyGenerating}
							className="flex-1"
							style={{ backgroundColor: colors.background, borderColor: colors.border }}
						/>
						<VoiceInput
							onTranscription={handleColorVoiceInput}
							apiKey={apiKey}
							language={language}
							disabled={isAnyGenerating}
							className="self-end"
						/>
					</div>

					{/* Color Action Buttons */}
					<div className="flex gap-2">
						<Button
							variant="secondary"
							size="sm"
							icon={RefreshCw}
							loading={isGeneratingColors}
							disabled={isAnyGenerating}
							onClick={handleQuickRegenerateColors}
							className="flex-1"
							style={actionShadow}
						>
							Quick
						</Button>
						<Button
							variant={colorInput.trim() ? 'primary' : 'secondary'}
							size="sm"
							icon={Palette}
							loading={isGeneratingColors}
							disabled={isAnyGenerating || !colorInput.trim()}
							onClick={handleRegenerateColors}
							className="flex-1"
							style={actionShadow}
						>
							Apply
						</Button>
					</div>
				</section>

				<Divider />

				{/* ===== FONT STYLE SECTION ===== */}
				<section>
					<Heading level={3} size="sm" icon={Type} color={colors.textSecondary} className="mb-3">
						Font Style
					</Heading>

					{/* Current Font Preview */}
					<div className="p-3 mb-3" style={{ ...inspectorSurface, borderRadius: RADIUS.sm }}>
						<Text size="lg" className="mb-1" style={{ fontFamily: fontFamilyCSS }}>
							{fontFamily}
						</Text>
						{currentFont && (
							<Text size="xs" tone="secondary">
								{currentFont.category.toUpperCase()} — {currentFont.description.split('.')[0]}
							</Text>
						)}
					</div>

					{/* Font Input with Voice */}
					<div className="flex gap-2 mb-3">
						<TextArea
							value={fontInput}
							onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setFontInput(e.target.value)}
							placeholder="e.g., 'pixel font', 'elegant serif', 'sci-fi style'..."
							rows={2}
							noResize
							elevated={false}
							disabled={isAnyGenerating}
							className="flex-1"
							style={{ backgroundColor: colors.background, borderColor: colors.border }}
						/>
						<VoiceInput
							onTranscription={handleFontVoiceInput}
							apiKey={apiKey}
							language={language}
							disabled={isAnyGenerating}
							className="self-end"
						/>
					</div>

					{/* Font Action Buttons */}
					<div className="flex gap-2">
						<Button
							variant="secondary"
							size="sm"
							icon={RefreshCw}
							loading={isGeneratingFont}
							disabled={isAnyGenerating}
							onClick={handleQuickRegenerateFont}
							className="flex-1"
							style={actionShadow}
						>
							Quick
						</Button>
						<Button
							variant={fontInput.trim() ? 'primary' : 'secondary'}
							size="sm"
							icon={Type}
							loading={isGeneratingFont}
							disabled={isAnyGenerating || !fontInput.trim()}
							onClick={handleRegenerateFont}
							className="flex-1"
							style={actionShadow}
						>
							Apply
						</Button>
					</div>
				</section>

				<Divider />

				{/* ===== FONT SIZE SECTION ===== */}
				<section>
					<Heading level={3} size="sm" icon={Type} color={colors.textSecondary} className="mb-3">
						Font Size
					</Heading>

					<div className="flex items-center justify-center gap-4">
						<IconButton
							icon={Minus}
							label="Decrease text size"
							variant="solid"
							shadow="sm"
							padding="lg"
							color={colors.buttonSecondaryText}
							disabled={fontSize <= MIN_FONT_SIZE || isAnyGenerating}
							onClick={handleFontSizeDecrease}
							style={{ backgroundColor: colors.buttonSecondary, borderColor: colors.borderStrong }}
						/>

						<div className="px-6 py-3 min-w-[100px] text-center" style={inspectorSurface}>
							<Text as="span" size="lg" weight="bold">
								{Math.round(fontSize * 100)}%
							</Text>
						</div>

						<IconButton
							icon={Plus}
							label="Increase text size"
							variant="solid"
							shadow="sm"
							padding="lg"
							color={colors.buttonSecondaryText}
							disabled={fontSize >= MAX_FONT_SIZE || isAnyGenerating}
							onClick={handleFontSizeIncrease}
							style={{ backgroundColor: colors.buttonSecondary, borderColor: colors.borderStrong }}
						/>
					</div>

					<Text size="xs" tone="secondary" className="text-center mt-2">
						Adjust the overall text size ({Math.round(MIN_FONT_SIZE * 100)}% - {Math.round(MAX_FONT_SIZE * 100)}%)
					</Text>
				</section>

				{/* Info Text */}
				<Text
					size="xs"
					tone="secondary"
					className="text-center pt-2"
					style={{ borderTop: `1px solid ${colors.border}` }}
				>
					All changes are saved to this game only. Colors and fonts are generated based on your universe.
				</Text>
			</ModalBody>
		</Modal>
	);
};

export default ThemeColorsModal;
