/**
 * @fileoverview StoryCreator organism — the world-building wizard.
 *
 * The single largest concentration of hardcoded Tailwind in the app: 243
 * `bg-stone-*` / `text-amber-*` / `bg-green-*` occurrences that the AI-generated
 * palette could never reach, so the wizard stayed stone-and-amber no matter what
 * theme the story had. Every colour now comes from `useColorsSafe()`.
 *
 * Also removed here: the guided narrative-style refinement flow, which existed
 * as two near-identical ~160-line copies (before world creation and on the
 * completion screen). It is now one local {@link NarrativeStyleRefinement}
 * component parameterised by `showReset` / `onStart`.
 *
 * What was NOT migrated, and why: the overlay is still hand-rolled instead of
 * {@link Modal}. On mobile this wizard is a full-bleed sheet — `p-0`, no border,
 * `h-full` — and `Modal` hardcodes `p-4` on the backdrop plus `borderWidth: 2`
 * and `max-h-[90vh]` as inline styles on the dialog, none of which a caller can
 * override (there is no `contentStyle` prop and inline styles beat classes).
 * Wrapping it would have turned the mobile sheet into a 90vh dialog with a
 * 16px gutter. `role="dialog"`, `aria-modal` and `aria-labelledby` are wired by
 * hand here; the focus trap remains missing, as it was before.
 *
 * @module components/StoryCreator
 */

import React, { useState, useRef, useEffect, useId } from 'react';
import {
	Book,
	ArrowRight,
	X,
	MessageSquare,
	Check,
	Sparkles,
	Database,
	ChevronDown,
	Edit3,
	ArrowLeft,
	Info,
	RotateCcw,
} from 'lucide-react';
import { Language, ThemeColors } from '../types';
import { translations } from '../i18n/locales';
import { VoiceInput } from './VoiceInput';
import { processOnboardingStep, processNarrativeStyleStep } from '../services/ai/openaiClient';
import { useColorsSafe } from '../hooks/useThemeColors';
import { useApiKey } from '../contexts';
import {
	DISABLED_CLASS,
	FOCUS_RING_CLASS,
	ICON_SIZE_CLASS,
	IconComponent,
	Z_INDEX_CLASS,
	retroShadow,
} from '../constants/tokens';
import { Button, CloseButton, Heading, IconButton, Spinner, Surface, Text, TextArea } from './atoms';

interface StoryCreatorProps {
	onCreate: (config: any) => Promise<void>;
	isCreating: boolean;
	onCancel: () => void;
	language: Language;
}

interface OnboardingStep {
	question: string;
	controlType: 'select' | 'finish';
	options?: string[];
	isComplete: boolean;
	finalConfig?: any;
}

interface NarrativeStyleHistoryItem {
	question: string;
	answer: string;
}

/**
 * Appends an alpha channel to a theme colour.
 *
 * The wizard used `bg-amber-50` / `bg-green-100` as tinted panels. Those are
 * fixed colours; the theme only exposes the full-strength `warning` / `success`,
 * so the tint is produced here instead of being hardcoded.
 *
 * @param color - `#rrggbb` colour from the runtime theme.
 * @param alpha - Two hex digits, e.g. `'1f'` for ~12%.
 */
const withAlpha = (color: string, alpha: string): string =>
	color.startsWith('#') && color.length === 7 ? `${color}${alpha}` : color;

/** The auto/custom narrative-mode toggle pair. */
const MODE_TOGGLE_CLASS = `px-3 py-2 border-2 text-xs font-bold uppercase tracking-wide transition-colors ${FOCUS_RING_CLASS}`;

/**
 * The AI-generated answer chips. Deliberately not `Button`/`OptionCard`: both
 * uppercase their label, and these carry free text written by the model.
 */
const ANSWER_OPTION_CLASS = `w-full p-3 text-left font-bold transition-all ${DISABLED_CLASS} ${FOCUS_RING_CLASS}`;

/** One of the two "where does this world come from?" cards on the first screen. */
const StartCard: React.FC<{
	icon: IconComponent;
	title: string;
	description: string;
	colors: ThemeColors;
	onClick: () => void;
}> = ({ icon: Icon, title, description, colors, onClick }) => (
	<button
		type="button"
		onClick={onClick}
		className={`p-4 md:p-6 text-left transition-all group ${FOCUS_RING_CLASS}`}
		style={{
			backgroundColor: colors.backgroundSecondary,
			color: colors.text,
			borderWidth: 2,
			borderStyle: 'solid',
			borderColor: colors.border,
		}}
	>
		<Icon className="w-6 h-6 md:w-8 md:h-8 mb-3 md:mb-4" style={{ color: colors.textSecondary }} aria-hidden="true" />
		<Text as="span" size="lg" weight="bold" className="block uppercase mb-1">
			{title}
		</Text>
		<Text as="span" size="xs" tone="secondary" className="block">
			{description}
		</Text>
	</button>
);

interface NarrativeStyleRefinementProps {
	t: Record<string, string>;
	colors: ThemeColors;
	language: Language;
	/** The raw description the player typed before refinement started. */
	description: string;
	history: NarrativeStyleHistoryItem[];
	step: { question?: string; options?: string[]; isComplete: boolean; finalStyle?: string } | null;
	loading: boolean;
	customInputMode: boolean;
	customInputValue: string;
	onCustomInputModeChange: (value: boolean) => void;
	onCustomInputValueChange: (value: string) => void;
	onAnswer: (answer: string) => void;
	onReset: () => void;
	/** Shows the "start over" control in the panel header. */
	showReset?: boolean;
	/** When given, renders the "refine style" call to action at the bottom. */
	onStart?: () => void;
	className?: string;
}

/**
 * The guided refinement conversation.
 *
 * Previously written twice, verbatim, in this same file — once before world
 * creation and once on the completion screen. The only differences were whether
 * the reset control and the start button were rendered, which are now props.
 */
const NarrativeStyleRefinement: React.FC<NarrativeStyleRefinementProps> = ({
	t,
	colors,
	language,
	description,
	history,
	step,
	loading,
	customInputMode,
	customInputValue,
	onCustomInputModeChange,
	onCustomInputValueChange,
	onAnswer,
	onReset,
	showReset = false,
	onStart,
	className = '',
}) => (
	<div
		className={`p-4 space-y-4 ${className}`.trim()}
		style={{
			backgroundColor: withAlpha(colors.warning, '14'),
			borderWidth: 2,
			borderStyle: 'solid',
			borderColor: withAlpha(colors.warning, '99'),
		}}
	>
		{/* Header */}
		<div className="flex items-center justify-between">
			<span className="flex items-center gap-2">
				<Sparkles className={ICON_SIZE_CLASS.lg} style={{ color: colors.warning }} aria-hidden="true" />
				<Text as="span" size="sm" weight="black" uppercase style={{ color: colors.warning }}>
					{t.narrativeStyleRefiningTitle || 'Refining Your Style'}
				</Text>
			</span>
			{showReset && (
				<Button
					variant="ghost"
					size="sm"
					icon={RotateCcw}
					shadow="none"
					onClick={onReset}
					style={{ color: colors.warning }}
				>
					{t.reset || 'Reset'}
				</Button>
			)}
		</div>

		{/* Original Description */}
		<Surface tone="secondary" padding="p-3" strongBorder={false} shadow="none">
			<Text as="span" size="xs" weight="bold" uppercase className="block mb-1" style={{ color: colors.warning }}>
				{t.narrativeStyleYourDescription || 'Your description'}
			</Text>
			<Text size="sm" tone="accent">
				{description}
			</Text>
		</Surface>

		{/* Refinement History */}
		{history.map((item, idx) => (
			<div key={idx} className="space-y-2">
				<div className="flex gap-2">
					<span
						className="w-7 h-7 flex items-center justify-center flex-shrink-0"
						style={{
							backgroundColor: withAlpha(colors.warning, '33'),
							borderWidth: 2,
							borderStyle: 'solid',
							borderColor: withAlpha(colors.warning, '99'),
						}}
					>
						<MessageSquare className={ICON_SIZE_CLASS.md} style={{ color: colors.warning }} aria-hidden="true" />
					</span>
					<Surface tone="secondary" padding="p-3" strongBorder={false} shadow="none" className="flex-1">
						<Text size="sm" tone="accent">
							{item.question}
						</Text>
					</Surface>
				</div>
				<div className="flex gap-2 justify-end">
					<div className="p-3 max-w-[80%]" style={{ backgroundColor: colors.warning }}>
						<Text size="sm" weight="bold" style={{ color: colors.buttonPrimaryText }}>
							{item.answer}
						</Text>
					</div>
				</div>
			</div>
		))}

		{/* Current Question */}
		{step && !step.isComplete && (
			<div className="flex gap-2">
				<span
					className="w-7 h-7 flex items-center justify-center flex-shrink-0"
					style={{
						backgroundColor: colors.warning,
						color: colors.buttonPrimaryText,
						borderWidth: 2,
						borderStyle: 'solid',
						borderColor: colors.warning,
					}}
				>
					<Sparkles className={ICON_SIZE_CLASS.md} aria-hidden="true" />
				</span>
				<Surface
					tone="secondary"
					padding="p-3"
					shadow="none"
					className="flex-1"
					style={{ borderColor: colors.warning }}
				>
					<Text weight="bold">{step.question}</Text>
				</Surface>
			</div>
		)}

		{/* Loading */}
		{loading && (
			<div className="flex gap-2 items-center">
				<span
					className="w-7 h-7 flex items-center justify-center flex-shrink-0"
					style={{
						backgroundColor: withAlpha(colors.warning, '33'),
						borderWidth: 2,
						borderStyle: 'solid',
						borderColor: withAlpha(colors.warning, '99'),
					}}
				>
					<Spinner size="md" color={colors.warning} label={t.narrativeStyleAnalyzing || 'Analyzing your style...'} />
				</span>
				<Text size="sm" className="italic" style={{ color: colors.warning }}>
					{t.narrativeStyleAnalyzing || 'Analyzing your style...'}
				</Text>
			</div>
		)}

		{/* Complete */}
		{step?.isComplete && (
			<div
				className="p-4"
				style={{
					backgroundColor: withAlpha(colors.success, '1f'),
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
				<Surface tone="secondary" padding="p-3" strongBorder={false} shadow="none" className="max-h-32 overflow-y-auto">
					<Text size="xs" tone="secondary" mono className="whitespace-pre-wrap">
						{step.finalStyle}
					</Text>
				</Surface>
			</div>
		)}

		{/* Options for current question */}
		{step && !step.isComplete && step.options && !loading && (
			<div className="space-y-2">
				{!customInputMode ? (
					<div className="grid grid-cols-1 gap-2">
						{step.options.map((opt, idx) => (
							<button
								key={idx}
								type="button"
								onClick={() => onAnswer(opt)}
								disabled={loading}
								className={`${ANSWER_OPTION_CLASS} text-sm`}
								style={{
									backgroundColor: colors.backgroundSecondary,
									color: colors.text,
									borderWidth: 2,
									borderStyle: 'solid',
									borderColor: withAlpha(colors.warning, '66'),
								}}
							>
								{opt}
							</button>
						))}
						<button
							type="button"
							onClick={() => onCustomInputModeChange(true)}
							disabled={loading}
							className={`${ANSWER_OPTION_CLASS} text-sm flex items-center gap-2`}
							style={{
								backgroundColor: colors.backgroundSecondary,
								color: colors.warning,
								borderWidth: 2,
								borderStyle: 'dashed',
								borderColor: withAlpha(colors.warning, '99'),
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
								onCustomInputModeChange(false);
								onCustomInputValueChange('');
							}}
							style={{ color: colors.warning }}
						>
							{t.backToOptions || 'Back to options'}
						</Button>
						<div className="flex gap-2">
							<div className="relative flex-1">
								<TextArea
									rows={2}
									value={customInputValue}
									onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onCustomInputValueChange(e.target.value)}
									onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
										if (e.key === 'Enter' && !e.shiftKey && customInputValue.trim()) {
											e.preventDefault();
											onAnswer(customInputValue);
										}
									}}
									className="pr-10 text-sm"
									elevated={false}
									placeholder={t.typeYourAnswer || 'Type your answer...'}
									disabled={loading}
									autoFocus
									style={{ borderColor: withAlpha(colors.warning, '99') }}
								/>
								<div className="absolute right-2 top-2">
									<VoiceInput language={language} onTranscription={(text) => onCustomInputValueChange(text)} />
								</div>
							</div>
							<Button
								variant="primary"
								icon={ArrowRight}
								shadow="none"
								aria-label={t.typeYourAnswer || 'Send answer'}
								onClick={() => onAnswer(customInputValue)}
								disabled={!customInputValue.trim() || loading}
								className="px-4"
								style={{ backgroundColor: colors.warning, borderColor: colors.warning }}
							/>
						</div>
					</div>
				)}
			</div>
		)}

		{/* Start refinement button (shown when not yet started) */}
		{onStart && (
			<Button
				variant="primary"
				fullWidth
				icon={Sparkles}
				loading={loading}
				disabled={loading}
				onClick={onStart}
				style={{
					backgroundColor: colors.warning,
					borderColor: colors.warning,
					paddingTop: '0.75rem',
					paddingBottom: '0.75rem',
				}}
			>
				{t.narrativeStyleRefineBtn || 'Refine Style'}
			</Button>
		)}
	</div>
);

export const StoryCreator: React.FC<StoryCreatorProps> = ({ onCreate, isCreating, onCancel, language }) => {
	/*
	 * A chave vem do contexto, e não mais de um `localStorage.getItem` cravado
	 * aqui: o nome da chave de armazenamento é assunto de `contexts/` e de
	 * `services/providers`, não do assistente de criação de mundo.
	 */
	const apiKey = useApiKey();
	const t = translations[language];
	const colors = useColorsSafe();
	const titleId = `story-creator-title-${useId()}`;

	// State for the Dynamic Flow
	const [started, setStarted] = useState(false);
	const [universeType, setUniverseType] = useState<'original' | 'existing'>('original');

	const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
	const [currentStep, setCurrentStep] = useState<OnboardingStep | null>(null);

	const [inputValue, setInputValue] = useState('');
	const [isLoading, setIsLoading] = useState(false);
	const [isCustomInput, setIsCustomInput] = useState(false);

	// Edit history states
	const [editingIndex, setEditingIndex] = useState<number | null>(null);
	const [hoveringIndex, setHoveringIndex] = useState<number | null>(null);
	const [editValue, setEditValue] = useState('');
	const [narrativeStyleMode, setNarrativeStyleMode] = useState<'auto' | 'custom'>('auto');
	const [customNarrativeStyle, setCustomNarrativeStyle] = useState('');

	// Narrative style refinement state
	const [narrativeStyleHistory, setNarrativeStyleHistory] = useState<NarrativeStyleHistoryItem[]>([]);
	const [narrativeStyleStep, setNarrativeStyleStep] = useState<{
		question?: string;
		options?: string[];
		isComplete: boolean;
		finalStyle?: string;
	} | null>(null);
	const [isNarrativeStyleRefining, setIsNarrativeStyleRefining] = useState(false);
	const [narrativeStyleLoading, setNarrativeStyleLoading] = useState(false);
	const [narrativeStyleInputValue, setNarrativeStyleInputValue] = useState('');
	const [isNarrativeStyleCustomInput, setIsNarrativeStyleCustomInput] = useState(false);

	const prepChecklist = [
		{ title: t.wizTheme, helper: t.wizThemePlace },
		{ title: `${t.wizChar} // ${t.wizCharName}`, helper: t.wizCharDesc },
		{ title: t.wizStartSit, helper: t.wizStartSitPlace },
	];

	const systemDialSpecs = [t.wizMech, t.wizCombat, t.wizDesc, t.wizTac, t.wizDial, t.wizDialRich];

	const messagesEndRef = useRef<HTMLDivElement>(null);

	// Auto-scroll logic
	useEffect(() => {
		if (messagesEndRef.current) {
			messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
		}
	}, [history, currentStep, isLoading, narrativeStyleHistory, narrativeStyleStep, narrativeStyleLoading]);

	// Reset narrative style refinement when switching modes
	useEffect(() => {
		if (narrativeStyleMode === 'auto') {
			setIsNarrativeStyleRefining(false);
			setNarrativeStyleStep(null);
			setNarrativeStyleHistory([]);
			setNarrativeStyleInputValue('');
			setIsNarrativeStyleCustomInput(false);
		}
	}, [narrativeStyleMode]);

	// Initial Step: Trigger AI or Manual Input based on selection
	const handleStart = async (type: 'original' | 'existing') => {
		setUniverseType(type);
		setStarted(true);

		if (type === 'existing') {
			// For existing universes, provide popular universe options
			const manualQuestion =
				language === 'pt'
					? 'Qual é o nome do Universo onde você quer jogar?'
					: language === 'es'
						? '¿Cuál es el nombre del Universo donde quieres jugar?'
						: language === 'fr'
							? "Quel est le nom de l'Univers où vous voulez jouer ?"
							: language === 'ru'
								? 'Как называется Вселенная, в которой вы хотите играть?'
								: language === 'zh'
									? '你想在哪个宇宙中进行游戏？'
									: 'What is the name of the Universe where you want to play?';

			setCurrentStep({
				question: manualQuestion,
				controlType: 'select',
				options: ['Harry Potter', 'Star Wars', 'The Lord of the Rings', 'Arcane: League of Legends'],
				isComplete: false,
			});
		} else {
			// Start AI-powered onboarding
			setIsLoading(true);
			try {
				const response = await processOnboardingStep(apiKey, [], universeType, language);
				setCurrentStep(response);
			} catch {
				console.error('Onboarding error');
				setCurrentStep({
					question: 'An error occurred. Please try again or describe your universe.',
					controlType: 'select',
					isComplete: false,
				});
			} finally {
				setIsLoading(false);
			}
		}
	};

	const handleAnswer = async (answer: string) => {
		if (!currentStep) return;

		const previousStep = currentStep;
		setHistory([...history, { question: currentStep.question, answer }]);
		setCurrentStep(null);
		setInputValue('');
		setIsCustomInput(false);
		setIsLoading(true);

		try {
			const response = await processOnboardingStep(
				apiKey,
				[...history, { question: currentStep.question, answer }],
				universeType,
				language
			);
			setCurrentStep(response);
		} catch {
			console.error('Error processing answer');
			setCurrentStep(previousStep);
			// Remove the failed answer from history
			setHistory(history);
		} finally {
			setIsLoading(false);
		}
	};

	// Handle editing a previous answer
	const handleStartEdit = (index: number) => {
		setEditingIndex(index);
		setEditValue(history[index].answer);
	};

	const handleCancelEdit = () => {
		setEditingIndex(null);
		setEditValue('');
	};

	const handleConfirmEdit = async () => {
		if (editingIndex === null || !editValue.trim()) return;

		const editedQuestion = history[editingIndex].question;
		const newAnswer = editValue.trim();

		// Truncate history to only include items before the edited one
		const truncatedHistory = history.slice(0, editingIndex);

		// Reset states
		setEditingIndex(null);
		setEditValue('');
		setHoveringIndex(null);

		// Update history with the new answer
		setHistory([...truncatedHistory, { question: editedQuestion, answer: newAnswer }]);
		setCurrentStep(null);
		setIsLoading(true);

		try {
			const response = await processOnboardingStep(
				apiKey,
				[...truncatedHistory, { question: editedQuestion, answer: newAnswer }],
				universeType,
				language
			);
			setCurrentStep(response);
		} catch {
			console.error('Error processing edited answer');
			// Restore original history on error
			setHistory(history);
		} finally {
			setIsLoading(false);
		}
	};

	// Start narrative style refinement
	const handleStartNarrativeStyleRefinement = async () => {
		const trimmed = customNarrativeStyle.trim();
		if (!trimmed) return;

		setNarrativeStyleLoading(true);
		setIsNarrativeStyleRefining(true);

		try {
			const result = await processNarrativeStyleStep(
				apiKey,
				trimmed,
				[],
				language,
				currentStep?.finalConfig?.genre,
				currentStep?.finalConfig?.universeName
			);

			if (result.isComplete) {
				setNarrativeStyleStep({
					isComplete: true,
					finalStyle: result.finalStyle || trimmed,
				});
			} else {
				setNarrativeStyleStep({
					isComplete: false,
					question: result.question,
					options: result.options,
				});
			}
		} catch (e) {
			console.error('[Narrative Style] Start refinement error:', e);
			setNarrativeStyleStep({
				isComplete: true,
				finalStyle: trimmed,
			});
		} finally {
			setNarrativeStyleLoading(false);
		}
	};

	// Handle answer to narrative style refinement question
	const handleNarrativeStyleAnswer = async (answer: string) => {
		if (!narrativeStyleStep || narrativeStyleStep.isComplete) return;

		const questionAsked = narrativeStyleStep.question || '';
		setNarrativeStyleStep(null);
		setNarrativeStyleInputValue('');
		setIsNarrativeStyleCustomInput(false);
		setNarrativeStyleLoading(true);

		const newHistory = [...narrativeStyleHistory, { question: questionAsked, answer }];
		setNarrativeStyleHistory(newHistory);

		try {
			const result = await processNarrativeStyleStep(
				apiKey,
				customNarrativeStyle.trim(),
				newHistory,
				language,
				currentStep?.finalConfig?.genre,
				currentStep?.finalConfig?.universeName
			);

			if (result.isComplete) {
				setNarrativeStyleStep({
					isComplete: true,
					finalStyle: result.finalStyle,
				});
			} else {
				setNarrativeStyleStep({
					isComplete: false,
					question: result.question,
					options: result.options,
				});
			}
		} catch (e) {
			console.error('[Narrative Style] Answer error:', e);
			setNarrativeStyleStep({
				isComplete: true,
				finalStyle: customNarrativeStyle.trim(),
			});
		} finally {
			setNarrativeStyleLoading(false);
		}
	};

	// Reset narrative style refinement
	const handleResetNarrativeStyle = () => {
		setIsNarrativeStyleRefining(false);
		setNarrativeStyleStep(null);
		setNarrativeStyleHistory([]);
		setNarrativeStyleInputValue('');
		setIsNarrativeStyleCustomInput(false);
	};

	const handleFinalSubmit = () => {
		if (!currentStep?.isComplete) return;

		if (!currentStep.finalConfig) {
			console.error('Missing finalConfig in completed step');
			alert('Configuration error. Please try again.');
			return;
		}

		const trimmedStyle = customNarrativeStyle.trim();
		if (narrativeStyleMode === 'custom' && !trimmedStyle) {
			alert(t.narrativeStyleRequired || 'Describe your narrative style before continuing.');
			return;
		}

		// Check if custom mode needs refinement
		if (narrativeStyleMode === 'custom' && !isNarrativeStyleRefining && !narrativeStyleStep?.isComplete) {
			handleStartNarrativeStyleRefinement();
			return;
		}

		// Use the refined style if available
		const finalNarrativeStyle =
			narrativeStyleMode === 'custom' ? narrativeStyleStep?.finalStyle || trimmedStyle : undefined;

		// Merge AI config with defaults
		const fullConfig = {
			...currentStep.finalConfig,
			universeType,
			combatStyle: 'descriptive',
			dialogueHeavy: true,
			narrativeStyleMode,
			customNarrativeStyle: finalNarrativeStyle,
			customNarrativeStyleRaw: narrativeStyleMode === 'custom' ? trimmedStyle : undefined,
		};
		onCreate(fullConfig);
	};

	// Check if ready to submit
	const isReadyToSubmit =
		currentStep?.isComplete &&
		(narrativeStyleMode === 'auto' || (narrativeStyleMode === 'custom' && narrativeStyleStep?.isComplete));

	return (
		<div
			className={`fixed inset-0 ${Z_INDEX_CLASS.modal} flex items-center justify-center p-0 md:p-4 backdrop-blur-sm`}
			style={{ backgroundColor: `${colors.text}80` }}
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="w-full md:max-w-2xl flex flex-col h-full md:h-[80vh]"
				style={{
					backgroundColor: colors.background,
					color: colors.text,
					borderWidth: 2,
					borderStyle: 'solid',
					borderColor: colors.borderStrong,
					boxShadow: retroShadow(colors.shadow, 'lg'),
				}}
			>
				{/* Header */}
				<div
					className="p-4 md:p-5 flex justify-between items-center flex-shrink-0"
					style={{
						backgroundColor: colors.backgroundSecondary,
						borderBottomWidth: 2,
						borderBottomStyle: 'solid',
						borderColor: colors.borderStrong,
					}}
				>
					<Heading id={titleId} level={2} size="md" icon={Book} className="min-w-0">
						{t.wizTitle}
					</Heading>
					<CloseButton onClose={onCancel} tone="onLight" label={t.cancel} />
				</div>

				{/* Content Area */}
				<div className="flex-1 overflow-y-auto p-4 md:p-6 font-mono flex flex-col">
					<div className="mb-4">
						<Surface tone="secondary" padding="p-4 md:p-5">
							<div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
								<div>
									<Text as="span" size="xs" weight="bold" uppercase tone="secondary" className="block">
										{t.narrativeStyleHeading}
									</Text>
									<Text as="span" size="xs" tone="secondary" className="block">
										{t.narrativeStyleHelper}
									</Text>
								</div>
								<div className="flex gap-2">
									<button
										type="button"
										aria-pressed={narrativeStyleMode === 'auto'}
										onClick={() => setNarrativeStyleMode('auto')}
										className={MODE_TOGGLE_CLASS}
										style={
											narrativeStyleMode === 'auto'
												? {
														backgroundColor: colors.buttonPrimary,
														color: colors.buttonPrimaryText,
														borderColor: colors.borderStrong,
													}
												: {
														backgroundColor: colors.backgroundSecondary,
														color: colors.textSecondary,
														borderColor: colors.border,
													}
										}
									>
										{t.narrativeStyleAuto}
									</button>
									<button
										type="button"
										aria-pressed={narrativeStyleMode === 'custom'}
										onClick={() => setNarrativeStyleMode('custom')}
										className={MODE_TOGGLE_CLASS}
										style={
											narrativeStyleMode === 'custom'
												? {
														backgroundColor: colors.warning,
														color: colors.buttonPrimaryText,
														borderColor: colors.warning,
													}
												: {
														backgroundColor: colors.backgroundSecondary,
														color: colors.textSecondary,
														borderColor: colors.border,
													}
										}
									>
										{t.narrativeStyleCustom}
									</button>
								</div>
							</div>

							{narrativeStyleMode === 'custom' && !isNarrativeStyleRefining && (
								<div className="mt-4 space-y-3">
									<div
										className="flex gap-3 p-3"
										style={{
											backgroundColor: withAlpha(colors.warning, '14'),
											borderWidth: 2,
											borderStyle: 'solid',
											borderColor: withAlpha(colors.warning, '55'),
										}}
									>
										<Info
											className={`${ICON_SIZE_CLASS.md} mt-0.5 flex-shrink-0`}
											style={{ color: colors.warning }}
											aria-hidden="true"
										/>
										<div>
											<Text
												as="span"
												size="xs"
												weight="bold"
												uppercase
												className="block"
												style={{ color: colors.warning }}
											>
												{t.narrativeStyleInfoTitle}
											</Text>
											<Text as="span" size="xs" tone="accent" className="block leading-snug">
												{t.narrativeStyleInfoBody}
											</Text>
										</div>
									</div>

									<div className="relative">
										<TextArea
											value={customNarrativeStyle}
											onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCustomNarrativeStyle(e.target.value)}
											className="pr-12 min-h-[100px]"
											elevated={false}
											placeholder={t.narrativeStylePlaceholder}
										/>
										<div className="absolute right-3 top-3">
											<VoiceInput
												language={language}
												onTranscription={(text) => setCustomNarrativeStyle((prev) => (prev ? `${prev} ${text}` : text))}
											/>
										</div>
									</div>

									{/* Refine Style button - visible when there's text */}
									{customNarrativeStyle.trim() && (
										<Button
											variant="primary"
											fullWidth
											icon={Sparkles}
											loading={narrativeStyleLoading}
											disabled={narrativeStyleLoading}
											onClick={handleStartNarrativeStyleRefinement}
											style={{
												backgroundColor: colors.warning,
												borderColor: colors.warning,
												paddingTop: '0.75rem',
												paddingBottom: '0.75rem',
											}}
										>
											{t.narrativeStyleRefineBtn || 'Refine Style'}
										</Button>
									)}
								</div>
							)}

							{/* Narrative Style Refinement Flow (shown when refining, before world creation) */}
							{narrativeStyleMode === 'custom' && isNarrativeStyleRefining && (
								<NarrativeStyleRefinement
									className="mt-4"
									t={t}
									colors={colors}
									language={language}
									description={customNarrativeStyle}
									history={narrativeStyleHistory}
									step={narrativeStyleStep}
									loading={narrativeStyleLoading}
									customInputMode={isNarrativeStyleCustomInput}
									customInputValue={narrativeStyleInputValue}
									onCustomInputModeChange={setIsNarrativeStyleCustomInput}
									onCustomInputValueChange={setNarrativeStyleInputValue}
									onAnswer={handleNarrativeStyleAnswer}
									onReset={handleResetNarrativeStyle}
									showReset
								/>
							)}
						</Surface>
					</div>

					{/* Phase 1: Selection */}
					{!started && (
						<div className="flex-1 flex flex-col justify-center space-y-6 md:space-y-8 animate-fade-in">
							<div className="text-center">
								<Heading level={3} size="lg" className="justify-center mb-2">
									{t.wizWorld}
								</Heading>
								<Text size="sm" tone="secondary" className="md:text-base">
									Select source data for world generation.
								</Text>
							</div>

							<div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
								<StartCard
									icon={Sparkles}
									title={t.wizOriginal}
									description={t.wizOriginalDesc}
									colors={colors}
									onClick={() => handleStart('original')}
								/>
								<StartCard
									icon={Database}
									title={t.wizExisting}
									description={t.wizExistingDesc}
									colors={colors}
									onClick={() => handleStart('existing')}
								/>
							</div>

							<div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3">
								{prepChecklist.map((item) => (
									<div
										key={item.title}
										className="p-3 text-left"
										style={{
											backgroundColor: colors.backgroundSecondary,
											borderWidth: 2,
											borderStyle: 'dashed',
											borderColor: colors.border,
										}}
									>
										<Text as="span" size="xs" weight="bold" uppercase tone="accent" className="block">
											{item.title}
										</Text>
										<Text as="span" size="xs" tone="secondary" className="block mt-1">
											{item.helper}
										</Text>
									</div>
								))}
							</div>

							<Surface tone="secondary" padding="p-3" shadow="none">
								<div className="grid grid-cols-2 gap-2">
									{systemDialSpecs.map((label) => (
										<Text
											key={label}
											as="span"
											size="xs"
											weight="bold"
											tone="secondary"
											className="flex items-center gap-1 uppercase tracking-tight"
										>
											<ArrowRight className={ICON_SIZE_CLASS.xs} aria-hidden="true" /> {label}
										</Text>
									))}
								</div>
								<Text size="xs" tone="secondary" className="mt-3">
									{t.wizNote}
								</Text>
							</Surface>
						</div>
					)}

					{/* Phase 2: Collaborative Chat */}
					{started && (
						<div className="flex-1 flex flex-col space-y-4">
							{/* Chat History */}
							<div className="flex-1 space-y-6 pb-4">
								{history.map((item, idx) => (
									<div key={idx} className="space-y-2 animate-fade-in">
										<div className="flex gap-3">
											<span
												className="w-8 h-8 flex items-center justify-center flex-shrink-0"
												style={{
													backgroundColor: colors.backgroundAccent,
													borderWidth: 1,
													borderStyle: 'solid',
													borderColor: colors.border,
												}}
											>
												<MessageSquare
													className={ICON_SIZE_CLASS.md}
													style={{ color: colors.textSecondary }}
													aria-hidden="true"
												/>
											</span>
											<div
												className="p-3 rounded-tr-lg rounded-br-lg rounded-bl-lg"
												style={{
													backgroundColor: colors.backgroundSecondary,
													borderWidth: 1,
													borderStyle: 'solid',
													borderColor: colors.border,
												}}
											>
												<Text tone="accent">{item.question}</Text>
											</div>
										</div>
										<div
											className="flex gap-3 justify-end"
											onMouseEnter={() => !isLoading && editingIndex === null && setHoveringIndex(idx)}
											onMouseLeave={() => setHoveringIndex(null)}
										>
											{editingIndex === idx ? (
												// Edit mode
												<div className="flex flex-col gap-2 w-full max-w-[80%]">
													<TextArea
														value={editValue}
														onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEditValue(e.target.value)}
														onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
															if (e.key === 'Enter' && !e.shiftKey && editValue.trim()) {
																e.preventDefault();
																handleConfirmEdit();
															}
															if (e.key === 'Escape') {
																handleCancelEdit();
															}
														}}
														className="text-sm font-bold"
														noResize
														elevated={false}
														rows={2}
														autoFocus
														style={{ borderColor: colors.warning }}
													/>
													<div className="flex gap-2 justify-end">
														<Button variant="secondary" size="sm" icon={X} shadow="none" onClick={handleCancelEdit}>
															{t.cancel}
														</Button>
														<Button
															variant="primary"
															size="sm"
															icon={Check}
															shadow="none"
															disabled={!editValue.trim()}
															onClick={handleConfirmEdit}
															style={{ backgroundColor: colors.warning, borderColor: colors.warning }}
														>
															{t.confirm || 'Confirm'}
														</Button>
													</div>
												</div>
											) : (
												// Display mode with edit button on hover
												<div className="relative group">
													<div
														className="p-3 rounded-tl-lg rounded-bl-lg rounded-br-lg"
														style={{
															backgroundColor: colors.buttonPrimary,
															color: colors.buttonPrimaryText,
															borderWidth: 1,
															borderStyle: 'solid',
															borderColor: colors.borderStrong,
														}}
													>
														<Text weight="bold" style={{ color: colors.buttonPrimaryText }}>
															{item.answer}
														</Text>
													</div>
													{hoveringIndex === idx && !isLoading && (
														<IconButton
															icon={Edit3}
															label={t.edit || 'Edit'}
															size="sm"
															padding="sm"
															rounded
															variant="solid"
															className="absolute -top-2 -right-2 transform hover:scale-110"
															color={colors.buttonPrimaryText}
															onClick={() => handleStartEdit(idx)}
															style={{
																backgroundColor: colors.warning,
																borderColor: colors.backgroundSecondary,
															}}
														/>
													)}
												</div>
											)}
										</div>
									</div>
								))}

								{/* Current Question (AI) */}
								{currentStep && !currentStep.isComplete && (
									<div className="flex gap-3 animate-fade-in">
										<span
											className="w-8 h-8 flex items-center justify-center flex-shrink-0"
											style={{
												backgroundColor: colors.buttonPrimary,
												color: colors.buttonPrimaryText,
												borderWidth: 1,
												borderStyle: 'solid',
												borderColor: colors.borderStrong,
											}}
										>
											<Sparkles className={ICON_SIZE_CLASS.md} aria-hidden="true" />
										</span>
										<Surface tone="secondary" padding="p-4">
											<Text size="lg" weight="bold">
												{currentStep.question}
											</Text>
										</Surface>
									</div>
								)}

								{isLoading && (
									<div className="flex gap-3 animate-pulse">
										<span
											className="w-8 h-8 flex items-center justify-center flex-shrink-0"
											style={{
												backgroundColor: colors.backgroundAccent,
												borderWidth: 1,
												borderStyle: 'solid',
												borderColor: colors.border,
											}}
										>
											<Spinner size="md" color={colors.textSecondary} label="System processing" />
										</span>
										<Text size="sm" tone="secondary" className="italic py-2 flex items-center gap-2">
											System processing...
										</Text>
									</div>
								)}

								<div ref={messagesEndRef} />
							</div>

							{/* Completion Screen with Narrative Style Refinement */}
							{currentStep?.isComplete && (
								<div className="space-y-4 animate-fade-in">
									{/* World Configuration Complete */}
									<div
										className="p-4 text-center"
										style={{
											backgroundColor: withAlpha(colors.success, '1f'),
											borderWidth: 2,
											borderStyle: 'solid',
											borderColor: colors.success,
										}}
									>
										<Check className="w-10 h-10 mx-auto mb-2" style={{ color: colors.success }} aria-hidden="true" />
										<Heading level={3} size="sm" color={colors.success} className="justify-center text-lg">
											{t.configComplete || 'World Configuration Complete'}
										</Heading>
										<Text size="sm" tone="success">
											{t.worldGenerated || 'The world has been generated successfully.'}
										</Text>
									</div>

									{/* Narrative Style Refinement Flow (only for custom mode) */}
									{narrativeStyleMode === 'custom' && customNarrativeStyle.trim() && (
										<NarrativeStyleRefinement
											t={t}
											colors={colors}
											language={language}
											description={customNarrativeStyle}
											history={narrativeStyleHistory}
											step={narrativeStyleStep}
											loading={narrativeStyleLoading}
											customInputMode={isNarrativeStyleCustomInput}
											customInputValue={narrativeStyleInputValue}
											onCustomInputModeChange={setIsNarrativeStyleCustomInput}
											onCustomInputValueChange={setNarrativeStyleInputValue}
											onAnswer={handleNarrativeStyleAnswer}
											onReset={handleResetNarrativeStyle}
											showReset={isNarrativeStyleRefining}
											onStart={
												!isNarrativeStyleRefining && !narrativeStyleStep
													? handleStartNarrativeStyleRefinement
													: undefined
											}
										/>
									)}

									{/* Final Submit Button */}
									<Button
										variant="primary"
										fullWidth
										loading={isCreating || narrativeStyleLoading}
										disabled={isCreating || narrativeStyleLoading || !isReadyToSubmit}
										onClick={handleFinalSubmit}
										style={{
											backgroundColor: colors.success,
											borderColor: colors.success,
											paddingTop: '1rem',
											paddingBottom: '1rem',
										}}
									>
										{narrativeStyleMode === 'custom' && !narrativeStyleStep?.isComplete
											? t.narrativeStyleRefineAndStart || 'Refine Style & Start'
											: t.startJourney}
									</Button>
								</div>
							)}
						</div>
					)}
				</div>

				{/* Input Area (Only visible during active conversation and NOT loading) */}
				{started && currentStep && !currentStep.isComplete && !isLoading && (
					<div
						className="p-3 md:p-4 flex flex-col gap-3 animate-slide-up flex-shrink-0"
						style={{
							backgroundColor: colors.backgroundSecondary,
							borderTopWidth: 2,
							borderTopStyle: 'solid',
							borderColor: colors.borderStrong,
						}}
					>
						{currentStep.controlType === 'select' && currentStep.options && !isCustomInput ? (
							<div className="relative">
								{/* Label for mobile */}
								<div className="md:hidden flex items-center justify-between mb-2 px-1">
									<Text as="span" size="xs" weight="bold" uppercase tone="secondary">
										Escolha uma opcao
									</Text>
									{currentStep.options.length > 3 && (
										<Text as="span" size="xs" tone="secondary" className="flex items-center gap-1">
											<ChevronDown className={`${ICON_SIZE_CLASS.xs} animate-bounce`} aria-hidden="true" />
											scroll
										</Text>
									)}
								</div>
								{/* Options container */}
								<div className="max-h-[35vh] md:max-h-none overflow-y-auto scrollbar-hide rounded-lg md:rounded-none">
									<div className="grid grid-cols-1 gap-2 p-1 md:p-0">
										{currentStep.options.map((opt) => (
											<button
												key={opt}
												type="button"
												onClick={() => handleAnswer(opt)}
												disabled={isLoading}
												className={`${ANSWER_OPTION_CLASS} uppercase text-sm md:text-base`}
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
										{/* Other option button */}
										<button
											type="button"
											onClick={() => setIsCustomInput(true)}
											disabled={isLoading}
											className={`${ANSWER_OPTION_CLASS} uppercase text-sm md:text-base flex items-center gap-2`}
											style={{
												backgroundColor: colors.background,
												color: colors.textAccent,
												borderWidth: 2,
												borderStyle: 'dashed',
												borderColor: colors.border,
											}}
										>
											<Edit3 className={ICON_SIZE_CLASS.md} aria-hidden="true" />
											{t.otherOption}
										</button>
									</div>
								</div>
							</div>
						) : (
							<div className="flex flex-col gap-2">
								{/* Back to options button (only shown when in custom input mode from select) */}
								{isCustomInput && currentStep.controlType === 'select' && (
									<Button
										variant="ghost"
										size="sm"
										icon={ArrowLeft}
										shadow="none"
										className="self-start"
										onClick={() => {
											setIsCustomInput(false);
											setInputValue('');
										}}
									>
										{t.backToOptions}
									</Button>
								)}
								<div className="relative group flex gap-2">
									<div className="relative flex-1">
										<TextArea
											rows={3}
											value={inputValue}
											onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
												setInputValue(e.target.value);
												// Auto-resize textarea
												e.target.style.height = 'auto';
												e.target.style.height = Math.min(e.target.scrollHeight, 150) + 'px';
											}}
											onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
												if (e.key === 'Enter' && !e.shiftKey && inputValue.trim()) {
													e.preventDefault();
													handleAnswer(inputValue);
												}
											}}
											className="pr-10 md:pr-12 text-base md:text-lg font-mono shadow-inner"
											noResize
											elevated={false}
											style={{ minHeight: '80px', maxHeight: '150px', overflowY: 'auto' }}
											placeholder={t.typeYourAnswer}
											disabled={isLoading}
											autoFocus
										/>
										<div className="absolute right-2 top-2.5 md:top-3">
											<VoiceInput language={language} onTranscription={(text) => setInputValue(text)} />
										</div>
									</div>
									<Button
										variant="primary"
										icon={ArrowRight}
										shadow="none"
										aria-label={t.typeYourAnswer}
										onClick={() => handleAnswer(inputValue)}
										disabled={!inputValue.trim() || isLoading}
										className="px-4 md:px-6"
									/>
								</div>
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
};
