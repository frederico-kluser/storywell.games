/**
 * @fileoverview NarrativeStyleModal organism — the guided narrative-style editor.
 *
 * Migrated to the design system. Gone: the hand-rolled `bg-black/70` backdrop,
 * the copied header bar, the copied close button, the two hand-rolled mode cards
 * (now {@link OptionCard}), two hardcoded textareas (now {@link TextArea}), three
 * ad-hoc `<Loader2 className="animate-spin" />` (now {@link Spinner}) and 43
 * lines' worth of `bg-stone-*` / `bg-green-*` / `text-red-*` literals that the
 * runtime theme could never reach.
 *
 * One deliberate visual change: the original wrote `border-3` in five places.
 * `border-3` is not a Tailwind utility, and Tailwind's preflight sets
 * `border-width: 0` on every element, so those five borders never rendered at
 * all. The atoms draw them at the design system's 2px.
 *
 * @module components/NarrativeStyleModal
 */

import React, { useEffect, useId, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Edit3, Info, MessageSquare, RotateCcw, Sparkles } from 'lucide-react';
import { VoiceInput } from '../VoiceInput';
import { Language, NarrativeStyleMode, NarrativeGenre } from '../../types';
import { processNarrativeStyleStep } from '../../services/ai/openaiClient';
import { useColorsSafe } from '../../hooks/useThemeColors';
import { useApiKey } from '../../contexts';
import { DISABLED_CLASS, FOCUS_RING_CLASS, ICON_SIZE_CLASS } from '../../constants/tokens';
import { Button, Spinner, Surface, Text, TextArea } from '../atoms';
import { Modal, ModalBody, ModalFooter, ModalHeader, OptionCard } from '../molecules';

interface NarrativeStyleHistoryItem {
	question: string;
	answer: string;
}

interface NarrativeStyleModalProps {
	isOpen: boolean;
	onClose: () => void;
	currentMode: NarrativeStyleMode;
	currentStyle?: string;
	genre?: NarrativeGenre;
	universeName?: string;
	onSave: (mode: NarrativeStyleMode, customStyle?: string) => Promise<void> | void;
	t: Record<string, string>;
	language: Language;
}

export const NarrativeStyleModal: React.FC<NarrativeStyleModalProps> = ({
	isOpen,
	onClose,
	currentMode,
	currentStyle,
	genre,
	universeName,
	onSave,
	t,
	language,
}) => {
	const colors = useColorsSafe();
	// O refinamento guiado conversa com o OpenRouter; a chave vem do contexto.
	const apiKey = useApiKey();
	const titleId = `narrative-style-title-${useId()}`;

	// Mode selection
	const [mode, setMode] = useState<NarrativeStyleMode>(currentMode);

	// Initial description input
	const [initialDescription, setInitialDescription] = useState<string>('');

	// Refinement flow state
	const [isRefining, setIsRefining] = useState(false);
	const [history, setHistory] = useState<NarrativeStyleHistoryItem[]>([]);
	const [currentStep, setCurrentStep] = useState<{
		question?: string;
		options?: string[];
		isComplete: boolean;
		finalStyle?: string;
	} | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [customInputMode, setCustomInputMode] = useState(false);
	const [customInputValue, setCustomInputValue] = useState('');

	// Save state
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// Reset state when modal opens
	useEffect(() => {
		if (isOpen) {
			setMode(currentMode);
			setInitialDescription(currentStyle || '');
			setIsRefining(false);
			setHistory([]);
			setCurrentStep(null);
			setCustomInputMode(false);
			setCustomInputValue('');
			setError(null);
		}
	}, [isOpen, currentMode, currentStyle]);

	if (!isOpen) return null;

	// Start the refinement process
	const handleStartRefinement = async () => {
		const trimmed = initialDescription.trim();
		if (!trimmed) {
			setError(t.narrativeStyleRequired || 'Please describe your preferred narrative style.');
			return;
		}

		setError(null);
		setIsLoading(true);
		setIsRefining(true);

		try {
			const result = await processNarrativeStyleStep(apiKey, trimmed, [], language, genre, universeName);

			if (result.isComplete) {
				setCurrentStep({
					isComplete: true,
					finalStyle: result.finalStyle || trimmed,
				});
			} else {
				setCurrentStep({
					isComplete: false,
					question: result.question,
					options: result.options,
				});
			}
		} catch (e) {
			console.error('[Narrative Style] Start refinement error:', e);
			setCurrentStep({
				isComplete: true,
				finalStyle: trimmed,
			});
		} finally {
			setIsLoading(false);
		}
	};

	// Handle answer to refinement question
	const handleAnswer = async (answer: string) => {
		if (!currentStep || currentStep.isComplete) return;

		const questionAsked = currentStep.question || '';
		setCurrentStep(null);
		setCustomInputMode(false);
		setCustomInputValue('');
		setIsLoading(true);

		const newHistory = [...history, { question: questionAsked, answer }];
		setHistory(newHistory);

		try {
			const result = await processNarrativeStyleStep(
				apiKey,
				initialDescription.trim(),
				newHistory,
				language,
				genre,
				universeName
			);

			if (result.isComplete) {
				setCurrentStep({
					isComplete: true,
					finalStyle: result.finalStyle,
				});
			} else {
				setCurrentStep({
					isComplete: false,
					question: result.question,
					options: result.options,
				});
			}
		} catch (e) {
			console.error('[Narrative Style] Answer error:', e);
			setCurrentStep({
				isComplete: true,
				finalStyle: initialDescription.trim(),
			});
		} finally {
			setIsLoading(false);
		}
	};

	// Reset refinement flow
	const handleReset = () => {
		setIsRefining(false);
		setHistory([]);
		setCurrentStep(null);
		setCustomInputMode(false);
		setCustomInputValue('');
	};

	// Save the final style
	const handleSave = async () => {
		if (mode === 'auto') {
			setSaving(true);
			try {
				await onSave('auto', undefined);
				onClose();
			} catch (err) {
				setError(t.narrativeStyleUpdateError || 'Failed to save. Please try again.');
			} finally {
				setSaving(false);
			}
			return;
		}

		// Custom mode
		if (!currentStep?.isComplete || !currentStep.finalStyle) {
			setError(t.narrativeStyleCompleteFirst || 'Complete the style refinement first.');
			return;
		}

		setSaving(true);
		try {
			await onSave('custom', currentStep.finalStyle);
			onClose();
		} catch (err) {
			setError(t.narrativeStyleUpdateError || 'Failed to save. Please try again.');
		} finally {
			setSaving(false);
		}
	};

	const handleVoiceTranscription = (text: string) => {
		if (customInputMode) {
			setCustomInputValue((prev) => (prev ? `${prev} ${text}` : text));
		} else {
			setInitialDescription((prev) => (prev ? `${prev} ${text}` : text));
		}
		setError(null);
	};

	/** Shared recipe for the AI-generated answer chips (free text: never uppercased). */
	const optionButtonClassName = [
		'w-full p-3 text-left font-bold text-sm transition-all',
		DISABLED_CLASS,
		FOCUS_RING_CLASS,
	].join(' ');

	return (
		<Modal
			isOpen={isOpen}
			onClose={onClose}
			size="lg"
			backdrop="darker"
			shadow="md"
			labelledBy={titleId}
			closeOnBackdrop={!saving}
		>
			<ModalHeader
				title={t.narrativeStyleEditorTitle || 'Narrative Style'}
				titleId={titleId}
				icon={Sparkles}
				tone="inverted"
				onClose={onClose}
				closeLabel={t.cancel || 'Cancel'}
			/>

			<ModalBody padding="p-5" spacing="space-y-5">
				{/* Mode Selection */}
				<div className="grid grid-cols-2 gap-3">
					<OptionCard
						title={t.narrativeStyleAutoTitle || 'Auto Mode'}
						description={t.narrativeStyleAutoDesc || 'AI adapts to each scene automatically'}
						selected={mode === 'auto'}
						showCheck={false}
						onSelect={() => {
							setMode('auto');
							handleReset();
						}}
					/>
					<OptionCard
						title={t.narrativeStyleCustomTitle || 'Custom Style'}
						description={t.narrativeStyleCustomDesc || 'Define your preferred writing style'}
						selected={mode === 'custom'}
						showCheck={false}
						onSelect={() => setMode('custom')}
					/>
				</div>

				{/* Custom Mode Content */}
				{mode === 'custom' && (
					<div className="space-y-4">
						{/* Initial Description Input (before refinement) */}
						{!isRefining && (
							<>
								<Surface tone="accent" padding="p-3" strongBorder={false} shadow="none" className="flex gap-3">
									<Info
										className={`${ICON_SIZE_CLASS.lg} flex-shrink-0 mt-0.5`}
										style={{ color: colors.textSecondary }}
										aria-hidden="true"
									/>
									<div>
										<Text as="span" size="xs" weight="bold" uppercase tone="accent" className="block">
											{t.narrativeStyleInfoTitle || 'How to describe your style'}
										</Text>
										<Text as="span" size="xs" tone="accent" className="block mt-1 leading-relaxed">
											{t.narrativeStyleInfoBody ||
												'Describe how you want the story to be told: detail level, pacing, tone, or reference authors/works you like.'}
										</Text>
									</div>
								</Surface>

								<div className="relative">
									<TextArea
										value={initialDescription}
										onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
											setInitialDescription(e.target.value);
											if (error) setError(null);
										}}
										className="pr-12 min-h-[120px] font-medium"
										elevated={false}
										placeholder={
											t.narrativeStylePlaceholder ||
											'e.g., "Short sentences, fast pacing, minimal descriptions" or "Like Game of Thrones - dark and political"'
										}
									/>
									<div className="absolute top-3 right-3">
										<VoiceInput language={language} onTranscription={handleVoiceTranscription} />
									</div>
								</div>

								<Button
									variant="primary"
									fullWidth
									icon={Sparkles}
									loading={isLoading}
									onClick={handleStartRefinement}
									disabled={!initialDescription.trim() || isLoading}
									style={{ paddingTop: '0.75rem', paddingBottom: '0.75rem' }}
								>
									{t.narrativeStyleRefineBtn || 'Refine Style'}
								</Button>
							</>
						)}

						{/* Refinement Flow */}
						{isRefining && (
							<Surface tone="base" padding="p-4" shadow="none" className="space-y-4">
								{/* Header with Reset */}
								<div className="flex items-center justify-between">
									<span className="flex items-center gap-2">
										<Sparkles className={ICON_SIZE_CLASS.lg} style={{ color: colors.textAccent }} aria-hidden="true" />
										<Text as="span" size="sm" weight="black" uppercase tone="accent">
											{t.narrativeStyleRefiningTitle || 'Refining Your Style'}
										</Text>
									</span>
									<Button variant="ghost" size="sm" icon={RotateCcw} shadow="none" onClick={handleReset}>
										{t.reset || 'Reset'}
									</Button>
								</div>

								{/* Original Description */}
								<Surface tone="secondary" padding="p-3" strongBorder={false} shadow="none">
									<Text as="span" size="xs" weight="bold" uppercase tone="secondary" className="block mb-1">
										{t.narrativeStyleYourDescription || 'Your description'}
									</Text>
									<Text size="sm" tone="accent">
										{initialDescription}
									</Text>
								</Surface>

								{/* History */}
								{history.map((item, idx) => (
									<div key={idx} className="space-y-2">
										<div className="flex gap-2">
											<span
												className="w-7 h-7 flex items-center justify-center flex-shrink-0"
												style={{
													backgroundColor: colors.backgroundAccent,
													borderWidth: 2,
													borderStyle: 'solid',
													borderColor: colors.border,
												}}
											>
												<MessageSquare
													className={ICON_SIZE_CLASS.md}
													style={{ color: colors.textAccent }}
													aria-hidden="true"
												/>
											</span>
											<Surface tone="secondary" padding="p-3" strongBorder={false} shadow="none" className="flex-1">
												<Text size="sm" tone="accent">
													{item.question}
												</Text>
											</Surface>
										</div>
										<div className="flex gap-2 justify-end">
											<div
												className="p-3 max-w-[80%]"
												style={{ backgroundColor: colors.buttonPrimary, color: colors.buttonPrimaryText }}
											>
												<Text size="sm" weight="bold" style={{ color: colors.buttonPrimaryText }}>
													{item.answer}
												</Text>
											</div>
										</div>
									</div>
								))}

								{/* Current Question */}
								{currentStep && !currentStep.isComplete && (
									<div className="flex gap-2">
										<span
											className="w-7 h-7 flex items-center justify-center flex-shrink-0"
											style={{
												backgroundColor: colors.buttonPrimary,
												color: colors.buttonPrimaryText,
												borderWidth: 2,
												borderStyle: 'solid',
												borderColor: colors.borderStrong,
											}}
										>
											<Sparkles className={ICON_SIZE_CLASS.md} aria-hidden="true" />
										</span>
										<Surface tone="secondary" padding="p-3" shadow="none" className="flex-1">
											<Text weight="bold">{currentStep.question}</Text>
										</Surface>
									</div>
								)}

								{/* Loading */}
								{isLoading && (
									<div className="flex gap-2 items-center">
										<span
											className="w-7 h-7 flex items-center justify-center flex-shrink-0"
											style={{
												backgroundColor: colors.backgroundAccent,
												borderWidth: 2,
												borderStyle: 'solid',
												borderColor: colors.border,
											}}
										>
											<Spinner size="md" color={colors.textAccent} label={t.narrativeStyleAnalyzing} />
										</span>
										<Text size="sm" tone="secondary" className="italic">
											{t.narrativeStyleAnalyzing || 'Analyzing your style...'}
										</Text>
									</div>
								)}

								{/* Complete */}
								{currentStep?.isComplete && (
									<div
										className="p-4"
										style={{
											backgroundColor: `${colors.success}1f`,
											borderWidth: 2,
											borderStyle: 'solid',
											borderColor: colors.success,
										}}
									>
										<div className="flex items-center gap-2 mb-3">
											<Check className={ICON_SIZE_CLASS.lg} style={{ color: colors.success }} aria-hidden="true" />
											<Text as="span" size="sm" weight="black" uppercase tone="success">
												{t.narrativeStyleComplete || 'Style Defined'}
											</Text>
										</div>
										<Surface
											tone="secondary"
											padding="p-3"
											strongBorder={false}
											shadow="none"
											className="max-h-40 overflow-y-auto"
										>
											<Text size="xs" tone="secondary" mono className="whitespace-pre-wrap">
												{currentStep.finalStyle}
											</Text>
										</Surface>
									</div>
								)}

								{/* Options */}
								{currentStep && !currentStep.isComplete && currentStep.options && !isLoading && (
									<div className="space-y-2">
										{!customInputMode ? (
											<div className="grid grid-cols-1 gap-2">
												{currentStep.options.map((opt, idx) => (
													<button
														key={idx}
														type="button"
														onClick={() => handleAnswer(opt)}
														disabled={isLoading}
														className={optionButtonClassName}
														style={{
															backgroundColor: colors.backgroundSecondary,
															color: colors.text,
															borderWidth: 2,
															borderStyle: 'solid',
															borderColor: colors.border,
														}}
													>
														{opt}
													</button>
												))}
												<button
													type="button"
													onClick={() => setCustomInputMode(true)}
													disabled={isLoading}
													className={`${optionButtonClassName} flex items-center gap-2`}
													style={{
														backgroundColor: colors.backgroundSecondary,
														color: colors.textAccent,
														borderWidth: 2,
														borderStyle: 'dashed',
														borderColor: colors.border,
													}}
												>
													<Edit3 className={ICON_SIZE_CLASS.md} aria-hidden="true" />
													{t.otherOption || 'Other...'}
												</button>
											</div>
										) : (
											<div className="space-y-2">
												<Button
													variant="ghost"
													size="sm"
													icon={ArrowLeft}
													shadow="none"
													onClick={() => {
														setCustomInputMode(false);
														setCustomInputValue('');
													}}
												>
													{t.backToOptions || 'Back to options'}
												</Button>
												<div className="flex gap-2">
													<div className="relative flex-1">
														<TextArea
															rows={2}
															value={customInputValue}
															onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
																setCustomInputValue(e.target.value)
															}
															onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
																if (e.key === 'Enter' && !e.shiftKey && customInputValue.trim()) {
																	e.preventDefault();
																	handleAnswer(customInputValue);
																}
															}}
															className="pr-10"
															elevated={false}
															placeholder={t.typeYourAnswer || 'Type your answer...'}
															disabled={isLoading}
															autoFocus
														/>
														<div className="absolute right-2 top-2">
															<VoiceInput language={language} onTranscription={handleVoiceTranscription} />
														</div>
													</div>
													<Button
														variant="primary"
														icon={ArrowRight}
														shadow="none"
														aria-label={t.typeYourAnswer || 'Send answer'}
														onClick={() => handleAnswer(customInputValue)}
														disabled={!customInputValue.trim() || isLoading}
														className="px-4"
													/>
												</div>
											</div>
										)}
									</div>
								)}
							</Surface>
						)}
					</div>
				)}

				{/* Error */}
				{error && (
					<div
						role="alert"
						className="p-3"
						style={{
							backgroundColor: `${colors.danger}1f`,
							borderWidth: 2,
							borderStyle: 'solid',
							borderColor: colors.danger,
						}}
					>
						<Text size="sm" weight="bold" tone="danger">
							{error}
						</Text>
					</div>
				)}
			</ModalBody>

			{/* Footer */}
			<ModalFooter align="between" style={{ backgroundColor: colors.backgroundAccent }}>
				<Button
					variant="secondary"
					className="flex-1"
					onClick={onClose}
					disabled={saving}
					style={{ paddingTop: '0.75rem', paddingBottom: '0.75rem' }}
				>
					{t.cancel || 'Cancel'}
				</Button>
				<Button
					variant="primary"
					className="flex-1"
					onClick={handleSave}
					loading={saving}
					disabled={
						saving || isLoading || (mode === 'custom' && (!currentStep?.isComplete || !currentStep?.finalStyle))
					}
					style={{ paddingTop: '0.75rem', paddingBottom: '0.75rem' }}
				>
					{t.save || 'Save'}
				</Button>
			</ModalFooter>
		</Modal>
	);
};
