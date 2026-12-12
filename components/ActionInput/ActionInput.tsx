import React, { useState, useEffect, useRef } from 'react';
import { Send, MoreHorizontal, Sparkles, AlertTriangle, X, Check, ShieldAlert, Gauge } from 'lucide-react';
import { VoiceInput } from '../VoiceInput';
import { FateToast, FateToastDegree } from '../FateToast';
import { ActionOutcome, ActionRuling, DifficultyAssessment, GameState, Language, ActionOption } from '../../types';
import {
	generateActionOptions,
	resolveAction,
	toFateResult,
	analyzeCustomAction,
	CustomActionAnalysisResult,
} from '../../services/ai/openaiClient';
import { RUNG_NAMES, rungMeter } from '../../services/game';
import { capturePositionSignals } from '../../hooks/turnPipeline';
import type { PlayerActionSubmission, TurnSubmissionResult } from '../../hooks/turnPipeline';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useApiKey } from '../../contexts';
import { translations } from '../../i18n/locales';
import { Spinner } from '../atoms';

/** O que o toast precisa saber, ou `null` quando o desfecho não abre toast. */
interface FateToastState {
	degree: FateToastDegree;
	hint?: string;
}

/**
 * Os quatro rótulos de mecânica desta tela, no idioma da HISTÓRIA.
 *
 * Vinham de um `UI_LABELS` escrito à mão aqui dentro porque `i18n/` estava fora
 * do escopo da onda anterior; agora moram em `i18n/locales.ts` como
 * `actionDifficulty`, `actionRefused`, `actionTurnNotSpent` e `actionSideDoor`,
 * e `npm run validate:translations` cobra os seis idiomas.
 *
 * O idioma é o da história, e não o da interface, de propósito: estes rótulos
 * aparecem colados ao texto que o modelo escreveu (a fala do mundo na recusa, o
 * nome do degrau, as etiquetas dos modificadores). Por isso se lê
 * `translations[language]` em vez do `t` que a tela recebe por prop — aquele é
 * o idioma da INTERFACE, e misturar os dois no mesmo parágrafo é exatamente o
 * bug que esta função evita.
 */
const mechanicsLabels = (language: Language) => {
	const t = translations[language] ?? translations.en;
	return {
		difficulty: t.actionDifficulty,
		refused: t.actionRefused,
		turnNotSpent: t.actionTurnNotSpent,
		sideDoor: t.actionSideDoor,
	};
};

const label = (key: keyof ReturnType<typeof mechanicsLabels>, language: Language): string =>
	mechanicsLabels(language)[key];

/** O degrau tem nome no MOTOR; só português e inglês, os demais caem no inglês. */
const rungName = (assessment: DifficultyAssessment, language: Language): string =>
	language === 'pt' ? RUNG_NAMES[assessment.finalRung].pt : RUNG_NAMES[assessment.finalRung].en;

/**
 * O **porquê** do degrau, na ordem em que o motor os aplicou.
 *
 * `capModifiers` já removeu da lista tudo que passou do teto do Cypher, então o
 * que aparece aqui é exatamente o que mexeu na conta — nada de etiqueta que não
 * valeu nada. Sem esta linha, o jogador não decide: só sorteia.
 */
const modifierSummary = (assessment: DifficultyAssessment): string =>
	assessment.modifiers.map((modifier) => `${modifier.label} ${modifier.steps < 0 ? '−1' : '+1'}`).join(' · ');

/**
 * Dos seis graus, só os dois críticos param a tela — e a dica que aparece é a
 * que o modelo escreveu para aquele lado: `goodHint` no sucesso crítico,
 * `badHint` no fracasso crítico.
 */
const toastFor = (option: ActionOption, outcome: ActionOutcome): FateToastState | null => {
	if (outcome.degree === 'critical_success') {
		return { degree: 'critical_success', hint: option.goodHint };
	}
	if (outcome.degree === 'critical_failure') {
		return { degree: 'critical_failure', hint: option.badHint };
	}
	return null;
};

interface ActionInputProps {
	language: Language;
	activeStory: GameState;
	inputValue: string;
	setInputValue: React.Dispatch<React.SetStateAction<string>>;
	isProcessing: boolean;
	isUpdatingContext?: boolean; // True while heavy context is being updated
	/**
	 * O segundo argumento deixou de ser um `FateResult` solto: agora é a jogada
	 * inteira, com o `ActionOutcome` que o `<resolution>` do Mestre esperava.
	 */
	onSendMessage: (directMessage?: string, submission?: PlayerActionSubmission) => Promise<TurnSubmissionResult | void>;
	onVoiceTranscription: (text: string) => void;
	t: Record<string, string>;
	isCollapsed: boolean; // Controlled from parent for mobile collapse state
	setIsCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
	onActionsCountChange?: (count: number) => void; // Notify parent of actions count for pulse animation
}

export const ActionInput: React.FC<ActionInputProps> = ({
	language,
	activeStory,
	inputValue,
	setInputValue,
	isProcessing,
	isUpdatingContext = false,
	onSendMessage,
	onVoiceTranscription,
	t,
	isCollapsed,
	setIsCollapsed,
	onActionsCountChange,
}) => {
	const { colors } = useThemeColors();
	/** A chave sai do contexto: esta tela é consumidora, nunca dona dela. */
	const apiKey = useApiKey();
	const isBlocked = isProcessing;
	const showBackgroundUpdate = isUpdatingContext && !isProcessing;
	const [options, setOptions] = useState<ActionOption[]>([]);
	const [isLoadingOptions, setIsLoadingOptions] = useState(false);
	const [showCustomInput, setShowCustomInput] = useState(false);
	const [lastMessageCount, setLastMessageCount] = useState(0);
	const [showFateToast, setShowFateToast] = useState<FateToastState | null>(null);

	// Custom action confirmation states
	const [isAnalyzingAction, setIsAnalyzingAction] = useState(false);
	const [customActionAnalysis, setCustomActionAnalysis] = useState<CustomActionAnalysisResult | null>(null);
	const [pendingCustomAction, setPendingCustomAction] = useState<string>('');
	/** S4 — a recusa que o jogador precisa VER: fala do mundo, porta lateral, turno intacto. */
	const [refusal, setRefusal] = useState<ActionRuling | null>(null);

	/*
	 * A9 — cancelamento. `loadOptions` não tinha nenhum: trocar de história no
	 * meio do `fetch` aplicava as opções da história ERRADA sobre a nova. Cada
	 * carga leva um número; só a última que ainda for a corrente escreve.
	 */
	const optionsRequestRef = useRef(0);
	/** A9 — `isLoadingOptions` era lido de uma closure velha dentro de `loadOptions`. */
	const isLoadingOptionsRef = useRef(false);
	const storyIdRef = useRef(activeStory.id);
	const seenStoryIdRef = useRef<string | null>(null);
	storyIdRef.current = activeStory.id;

	/*
	 * Trocar de história invalida qualquer carga em voo e limpa o que era da
	 * outra. Este efeito vem ANTES do que dispara `loadOptions`: React roda os
	 * efeitos na ordem de declaração, e invalidar DEPOIS mataria a carga que
	 * acabou de nascer.
	 */
	useEffect(() => {
		const isFirstMount = seenStoryIdRef.current === null;
		seenStoryIdRef.current = activeStory.id;
		if (isFirstMount) return;
		optionsRequestRef.current += 1;
		isLoadingOptionsRef.current = false;
		setIsLoadingOptions(false);
		setOptions([]);
		setRefusal(null);
		setLastMessageCount(0);
	}, [activeStory.id]);

	const loadOptions = async () => {
		if (!apiKey || isLoadingOptionsRef.current) return;
		if (!activeStory.messages.length) return;

		const requestId = optionsRequestRef.current + 1;
		optionsRequestRef.current = requestId;
		const requestStoryId = activeStory.id;

		isLoadingOptionsRef.current = true;
		setIsLoadingOptions(true);
		setShowCustomInput(false);
		setInputValue('');
		// Reset custom action states
		setCustomActionAnalysis(null);
		setPendingCustomAction('');
		setRefusal(null);

		try {
			const storyLang = activeStory.config?.language || language;
			const newOptions = await generateActionOptions(apiKey, activeStory, storyLang);
			// Chegou tarde, ou a história mudou: descarte em silêncio.
			if (optionsRequestRef.current !== requestId || storyIdRef.current !== requestStoryId) return;
			setOptions(newOptions);
		} catch (e) {
			console.error('Failed to load options:', e);
			if (optionsRequestRef.current !== requestId || storyIdRef.current !== requestStoryId) return;
			setOptions([]);
		} finally {
			if (optionsRequestRef.current === requestId) {
				isLoadingOptionsRef.current = false;
				setIsLoadingOptions(false);
			}
		}
	};

	// Generate options when messages change (new turn)
	useEffect(() => {
		const currentMessageCount = activeStory.messages.length;

		// Only regenerate if we have messages and the count changed (new turn happened)
		if (currentMessageCount > 0 && currentMessageCount !== lastMessageCount && !isProcessing) {
			setLastMessageCount(currentMessageCount);
			loadOptions();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [activeStory.messages.length, isProcessing, activeStory.id, activeStory.turnCount]);

	// Notify parent of actions count changes
	useEffect(() => {
		if (onActionsCountChange) {
			onActionsCountChange(options.length + 1); // +1 for custom action
		}
	}, [options.length, onActionsCountChange]);

	const handleOptionClick = async (option: ActionOption) => {
		if (isBlocked) return;
		setInputValue(option.text);
		setIsCollapsed(true); // Auto-collapse menu on mobile after selection
		setRefusal(null);

		/*
		 * O motor resolve a ação: seis graus, mais posição e efeito.
		 *
		 * `signals` é o que faz a POSIÇÃO variar. Sem ele, das cinco condições de
		 * [GUIDELINES §3.5] que `deriveOutcomeStance` implementa só `ESCALATE`
		 * chegava a valer — `intent` viaja na própria opção —, e as outras quatro
		 * (hp <= 25%, relógio visível >= 75%, corpo a corpo em combate, cena calma)
		 * ficavam mortas: toda ação saía `risky`. Quem lê o `GameState` e devolve os
		 * números crus é `capturePositionSignals`; nenhuma regra mora aqui.
		 */
		const outcome = resolveAction(option, {
			finalRung: option.difficulty?.finalRung,
			signals: capturePositionSignals(activeStory, option),
		});

		// Só os dois graus críticos param a tela.
		setShowFateToast(toastFor(option, outcome));

		/*
		 * O desfecho INTEIRO segue viagem. Antes só `toFateResult(...)` era
		 * passado — e nem ele chegava, porque o wrapper em `App.tsx` engolia o
		 * segundo argumento. Opção gerada não passa pelo veto de S4:
		 * `isTypedAction: false`.
		 */
		await onSendMessage(option.text, {
			fateResult: toFateResult(option, outcome),
			outcome,
			isTypedAction: false,
		});
		setShowCustomInput(false);
	};

	const handleCustomClick = () => {
		setShowCustomInput(true);
		setInputValue('');
		setIsCollapsed(true); // Auto-collapse menu on mobile after selection
		// Reset confirmation state
		setCustomActionAnalysis(null);
		setPendingCustomAction('');
	};

	// Analyze custom action and show confirmation
	const handleSend = async () => {
		if (!inputValue.trim() || isBlocked || isAnalyzingAction) return;

		setIsCollapsed(true); // Collapse menu on mobile after sending

		const actionText = inputValue.trim();
		setPendingCustomAction(actionText);
		setIsAnalyzingAction(true);

		try {
			const storyLang = activeStory.config?.language || language;
			const analysis = await analyzeCustomAction(apiKey, actionText, activeStory, storyLang);
			setCustomActionAnalysis(analysis);
		} catch (e) {
			console.error('Failed to analyze custom action:', e);
			// On error, use default moderate values
			setCustomActionAnalysis({
				goodChance: 15,
				badChance: 15,
				goodHint: '',
				badHint: '',
				reasoning: 'Analysis unavailable',
			});
		} finally {
			setIsAnalyzingAction(false);
		}
	};

	// Confirm and execute custom action
	const handleConfirmCustomAction = async () => {
		if (!customActionAnalysis || !pendingCustomAction || isBlocked) return;

		// Create action option from analysis for fate roll
		const customOption: ActionOption = {
			text: pendingCustomAction,
			goodChance: customActionAnalysis.goodChance,
			badChance: customActionAnalysis.badChance,
			goodHint: customActionAnalysis.goodHint,
			badHint: customActionAnalysis.badHint,
		};

		// Ação digitada: os MESMOS sinais de §3.5 da opção clicada. Uma ação escrita
		// à mão com o jogador em 20/100 de hp também é `desperate`.
		const outcome = resolveAction(customOption, {
			finalRung: customActionAnalysis.finalRung,
			signals: capturePositionSignals(activeStory, customOption),
		});

		// Só os dois graus críticos param a tela.
		setShowFateToast(toastFor(customOption, outcome));

		// Save action before clearing state
		const actionToSend = pendingCustomAction;
		const ruling = customActionAnalysis.ruling;

		// Reset states immediately so UI hides on confirm click
		setShowCustomInput(false);
		setCustomActionAnalysis(null);
		setPendingCustomAction('');
		setInputValue('');

		/*
		 * Ação DIGITADA: esta é a única que passa pelo veto de S4. O `ruling` do
		 * modelo vai junto; quem aplica a regra dura — 'refuse' não consome turno,
		 * orçamento, relógio, paciência nem sorteio — é o motor de turno.
		 *
		 * `rungOverflow` é o mesmo veto pelo outro lado: o modelo devolveu um
		 * degrau que não existe (`rung >= 7`), a análise já o marcou (BUG-009) e
		 * `turnPipeline`/`evaluateRuling` o transforma em `refuse`. Sem esta linha
		 * o sinal morria aqui e a ação impossível era sorteada como Heroica.
		 */
		const result = await onSendMessage(actionToSend, {
			fateResult: toFateResult(customOption, outcome),
			outcome,
			ruling,
			rungOverflow: customActionAnalysis.rungOverflow,
			isTypedAction: true,
		});

		if (result && result.status === 'refused') {
			// O turno NÃO foi gasto: a tela precisa dizer isso, e o texto do
			// jogador volta para a caixa para ele reescrever a partir dele.
			setShowFateToast(null);
			setRefusal(result.ruling ?? ruling ?? null);
			setShowCustomInput(true);
			setInputValue(actionToSend);
		}
	};

	// Cancel confirmation and allow retry
	const handleCancelConfirmation = () => {
		setCustomActionAnalysis(null);
		setPendingCustomAction('');
		// Keep the input value so user can modify and retry
	};

	const withAlpha = (hex: string, alpha: number) => {
		if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return hex;
		let normalized = hex.replace('#', '');
		if (normalized.length === 3) {
			normalized = normalized
				.split('')
				.map((char) => char + char)
				.join('');
		}
		if (normalized.length !== 6) return hex;
		const r = parseInt(normalized.slice(0, 2), 16);
		const g = parseInt(normalized.slice(2, 4), 16);
		const b = parseInt(normalized.slice(4, 6), 16);
		return `rgba(${r}, ${g}, ${b}, ${alpha})`;
	};

	const getRiskColor = (badChance: number) => {
		if (badChance >= 30) return colors.danger;
		if (badChance >= 15) return colors.warning;
		return colors.textSecondary;
	};

	const getLuckColor = (goodChance: number) => {
		if (goodChance >= 30) return colors.success;
		if (goodChance >= 15) return colors.textAccent;
		return colors.textSecondary;
	};

	// Fixed colors for Critical Success/Error hints - these should NEVER change
	// based on narrative theme or percentages
	const CRITICAL_SUCCESS_COLOR = '#166534'; // green-800 - always green for success
	const CRITICAL_ERROR_COLOR = '#dc2626'; // red-600 - always red for error

	/**
	 * A recusa que o jogador VÊ.
	 *
	 * Três coisas, e as três são obrigatórias: a fala do mundo (`inFiction`), a
	 * porta lateral (`sideDoor` — beco sem saída é bug, não decisão de design) e
	 * a linha que diz que o turno não foi gasto. Sem a terceira, uma recusa é
	 * indistinguível de uma falha, e o jogador aprende a coisa errada.
	 */
	const renderRefusal = () => {
		if (!refusal) return null;
		const storyLang = activeStory.config?.language || language;
		return (
			<div
				className="mb-3 p-3 md:p-4 border-2 space-y-2"
				style={{ borderColor: colors.warning, backgroundColor: withAlpha(colors.warning, 0.12) }}
				role="status"
			>
				<div
					className="flex items-center gap-2 text-xs md:text-sm font-bold uppercase tracking-wide"
					style={{ color: colors.warning }}
				>
					<ShieldAlert className="w-4 h-4 md:w-5 md:h-5 flex-shrink-0" />
					<span>{label('refused', storyLang)}</span>
				</div>
				{refusal.inFiction && (
					<div className="text-sm md:text-base italic" style={{ color: colors.text }}>
						“{refusal.inFiction}”
					</div>
				)}
				{refusal.sideDoor && (
					<div className="text-xs md:text-sm" style={{ color: colors.textSecondary }}>
						<span className="font-bold uppercase">{label('sideDoor', storyLang)}: </span>
						{refusal.sideDoor}
					</div>
				)}
				<div className="text-[10px] md:text-xs font-bold uppercase tracking-wide" style={{ color: colors.success }}>
					{label('turnNotSpent', storyLang)}
				</div>
			</div>
		);
	};

	/**
	 * O degrau e o PORQUÊ. Sem isto não há decisão, só sorte.
	 *
	 * Os pontinhos são o `rungMeter` do motor; as etiquetas são os
	 * `assessment.modifiers` que o motor de fato aplicou (`capModifiers` já
	 * removeu da lista o que passou do teto do Cypher).
	 */
	const renderDifficulty = (assessment: DifficultyAssessment | undefined) => {
		if (!assessment) return null;
		const storyLang = activeStory.config?.language || language;
		const meter = rungMeter(assessment.finalRung);
		const summary = modifierSummary(assessment);
		return (
			<div className="mt-2 pt-2 border-t space-y-1" style={{ borderColor: colors.border }}>
				<div className="flex items-center gap-1.5 flex-wrap text-[10px] md:text-xs" style={{ color: colors.textAccent }}>
					<Gauge className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
					<span className="font-bold uppercase tracking-wide">
						{label('difficulty', storyLang)}: {rungName(assessment, storyLang)}
					</span>
					<span
						className="flex items-center gap-0.5"
						aria-label={`${assessment.finalRung}/${meter.total}`}
						title={`${assessment.finalRung}/${meter.total}`}
					>
						{Array.from({ length: meter.total }, (_, index) => (
							<span
								key={index}
								className="w-1.5 h-1.5 rounded-full inline-block"
								style={{ backgroundColor: index < meter.filled ? colors.textAccent : colors.border }}
							/>
						))}
					</span>
				</div>
				{assessment.reason && (
					<div className="text-[10px] md:text-xs italic" style={{ color: colors.textSecondary }}>
						{assessment.reason}
					</div>
				)}
				{summary && (
					<div className="text-[10px] md:text-xs font-medium" style={{ color: colors.textSecondary }}>
						{summary}
					</div>
				)}
			</div>
		);
	};

	const renderContextSyncBadge = () => {
		if (!showBackgroundUpdate) return null;
		return (
			<div
				className="mb-3 flex items-center gap-2 text-[10px] md:text-xs font-bold uppercase tracking-wide"
				style={{ color: colors.textSecondary }}
			>
				<Spinner size="sm" color={colors.textSecondary} decorative />
				<span>{t.updatingContext || 'Atualizando memória...'}</span>
			</div>
		);
	};

	// Loading state
	if (isLoadingOptions) {
		return (
			<div
				className="p-2 md:p-6 border-t-2 w-full max-w-full overflow-hidden"
				style={{ backgroundColor: colors.backgroundSecondary, borderTopColor: colors.border }}
			>
				<div className="max-w-full md:max-w-5xl mx-auto">
					{renderContextSyncBadge()}
					<div className="flex flex-col items-center gap-3 py-4 md:py-6">
						{/* Animated loader icon */}
						<div className="relative">
							<div
								className="w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center"
								style={{ backgroundColor: colors.buttonPrimary }}
							>
								<Sparkles className="w-6 h-6 md:w-7 md:h-7 text-white animate-pulse" />
							</div>
							{/* Spinning border */}
							<div
								className="absolute inset-0 rounded-full border-3 border-t-transparent animate-spin"
								style={{
									borderColor: `${colors.buttonPrimary}40`,
									borderTopColor: 'transparent',
									borderWidth: '3px',
								}}
							/>
						</div>

						{/* Label */}
						<div className="text-sm md:text-base font-bold uppercase tracking-wide" style={{ color: colors.text }}>
							{t.generatingOptions}
						</div>

						{/* Animated progress bar */}
						<div className="w-48 md:w-64">
							<div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: colors.border }}>
								<div
									className="h-full rounded-full relative overflow-hidden animate-pulse"
									style={{
										width: '60%',
										backgroundColor: colors.success,
									}}
								>
									<div
										className="absolute inset-0 animate-shimmer"
										style={{
											background: `linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)`,
										}}
									/>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		);
	}

	// Custom input mode
	if (showCustomInput) {
		// Show confirmation modal if we have analysis
		if (customActionAnalysis) {
			return (
				<div
					className="p-2 md:p-6 border-t-2 w-full max-w-full overflow-hidden"
					style={{ backgroundColor: colors.backgroundSecondary, borderTopColor: colors.border }}
				>
					<div className="max-w-full md:max-w-5xl mx-auto space-y-3 md:space-y-4">
						{renderContextSyncBadge()}
						{/* Header */}
						<div className="text-xs md:text-sm font-bold uppercase" style={{ color: colors.textSecondary }}>
							{t.customActionRisk || 'Risk Analysis'}
						</div>

						{/* Action text */}
						<div
							className="p-3 md:p-4 border-2"
							style={{ backgroundColor: colors.backgroundAccent, borderColor: colors.border }}
						>
							<h3 className="text-base md:text-lg font-bold uppercase tracking-wide" style={{ color: colors.text }}>
								{t.confirmAction}
							</h3>
							<div className="text-sm md:text-base font-medium italic" style={{ color: colors.text }}>
								"{pendingCustomAction}"
							</div>
						</div>

						{/* Probabilities display */}
						<div className="grid grid-cols-2 gap-2 md:gap-4">
							{/* Good chance */}
							<div
								className="p-2 md:p-3 border-2 rounded"
								style={{ borderColor: colors.success, backgroundColor: withAlpha(colors.success, 0.12) }}
							>
								<div className="flex items-center gap-1.5 mb-1" style={{ color: colors.success }}>
									<Sparkles className="w-4 h-4 md:w-5 md:h-5" />
									<span className="text-lg md:text-2xl font-bold">{customActionAnalysis.goodChance}%</span>
								</div>
								{customActionAnalysis.goodHint && (
									<div className="text-[10px] md:text-xs line-clamp-2" style={{ color: colors.textSecondary }}>
										{customActionAnalysis.goodHint}
									</div>
								)}
							</div>

							{/* Bad chance */}
							<div
								className="p-2 md:p-3 border-2 rounded"
								style={{ borderColor: colors.danger, backgroundColor: withAlpha(colors.danger, 0.12) }}
							>
								<div className="flex items-center gap-1.5 mb-1" style={{ color: colors.danger }}>
									<AlertTriangle className="w-4 h-4 md:w-5 md:h-5" />
									<span className="text-lg md:text-2xl font-bold">{customActionAnalysis.badChance}%</span>
								</div>
								{customActionAnalysis.badHint && (
									<div className="text-[10px] md:text-xs line-clamp-2" style={{ color: colors.textSecondary }}>
										{customActionAnalysis.badHint}
									</div>
								)}
							</div>
						</div>

						{/* O degrau, quando o modelo o rotulou: o jogador confirma sabendo o que enfrenta. */}
						{customActionAnalysis.finalRung !== undefined &&
							renderDifficulty({
								rung: customActionAnalysis.rung ?? customActionAnalysis.finalRung,
								finalRung: customActionAnalysis.finalRung,
								reason: customActionAnalysis.reasoning,
								modifiers: [],
								goodChance: customActionAnalysis.goodChance,
								badChance: customActionAnalysis.badChance,
							})}

						{/* Reasoning */}
						{customActionAnalysis.reasoning && customActionAnalysis.finalRung === undefined && (
							<div className="text-[10px] md:text-xs italic" style={{ color: colors.textSecondary }}>
								{customActionAnalysis.reasoning}
							</div>
						)}

						{/* Action buttons */}
						<div className="flex gap-2 md:gap-3">
							<button
								onClick={handleCancelConfirmation}
								disabled={isBlocked}
								className="flex-1 p-2 md:p-3 border-2 font-bold uppercase text-xs md:text-sm transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
								style={{
									backgroundColor: colors.backgroundSecondary,
									borderColor: colors.border,
									color: colors.textSecondary,
								}}
							>
								<X className="w-3.5 h-3.5 md:w-4 md:h-4" />
								{t.cancelAction || 'Cancel'}
							</button>
							<button
								onClick={handleConfirmCustomAction}
								disabled={isBlocked}
								className="flex-1 p-2 md:p-3 font-bold uppercase text-xs md:text-sm transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
								style={{
									backgroundColor: colors.buttonPrimary,
									borderColor: colors.buttonPrimary,
									color: colors.buttonPrimaryText,
								}}
							>
								<Check className="w-3.5 h-3.5 md:w-4 md:h-4" />
								{t.proceedAction || 'Proceed'}
							</button>
						</div>

						{/* Back button */}
						<button
							onClick={() => {
								setShowCustomInput(false);
								setCustomActionAnalysis(null);
								setPendingCustomAction('');
							}}
							className="text-xs uppercase font-bold transition-colors"
							style={{ color: colors.textSecondary }}
						>
							&larr; {t.back}
						</button>
					</div>
				</div>
			);
		}

		// Analyzing state
		if (isAnalyzingAction) {
			return (
				<div
					className="p-2 md:p-6 border-t-2 w-full max-w-full overflow-hidden"
					style={{ backgroundColor: colors.backgroundSecondary, borderTopColor: colors.border }}
				>
					<div className="max-w-full md:max-w-5xl mx-auto">
						{renderContextSyncBadge()}
						<div className="flex flex-col items-center gap-3 py-4 md:py-6">
							{/* Animated loader icon */}
							<div className="relative">
								<div
									className="w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center"
									style={{ backgroundColor: colors.warning }}
								>
									<AlertTriangle className="w-6 h-6 md:w-7 md:h-7 text-white animate-pulse" />
								</div>
								{/* Spinning border */}
								<div
									className="absolute inset-0 rounded-full border-3 border-t-transparent animate-spin"
									style={{
										borderColor: `${colors.warning}40`,
										borderTopColor: 'transparent',
										borderWidth: '3px',
									}}
								/>
							</div>

							{/* Label */}
							<div className="text-sm md:text-base font-bold uppercase tracking-wide" style={{ color: colors.text }}>
								{t.analyzingAction || 'Analyzing action...'}
							</div>

							{/* Action text preview */}
							<div
								className="text-xs md:text-sm italic max-w-xs text-center truncate"
								style={{ color: colors.textSecondary }}
							>
								"{pendingCustomAction}"
							</div>

							{/* Animated progress bar */}
							<div className="w-48 md:w-64">
								<div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: colors.border }}>
									<div
										className="h-full rounded-full relative overflow-hidden animate-pulse"
										style={{
											width: '40%',
											backgroundColor: colors.warning,
										}}
									>
										<div
											className="absolute inset-0 animate-shimmer"
											style={{
												background: `linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)`,
											}}
										/>
									</div>
								</div>
							</div>
						</div>
					</div>
				</div>
			);
		}

		// Regular custom input mode
		return (
			<div
				className="p-2 md:p-6 border-t-2 w-full max-w-full overflow-hidden"
				style={{ backgroundColor: colors.backgroundSecondary, borderTopColor: colors.border }}
			>
				<div className="max-w-full md:max-w-5xl mx-auto space-y-2 md:space-y-3">
					{renderContextSyncBadge()}
					{renderRefusal()}
					<div className="flex items-center gap-2 md:gap-4">
						<VoiceInput
							language={activeStory.config?.language || language}
							onTranscription={onVoiceTranscription}
							disabled={isBlocked}
							className="rounded-none p-2 md:p-3 flex-shrink-0 transition-opacity"
						/>
						<div className="relative flex-1 min-w-0">
							<textarea
								autoFocus
								rows={4}
								value={inputValue}
								onChange={(e) => {
									setInputValue(e.target.value);
									// Auto-resize textarea
									e.target.style.height = 'auto';
									e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px';
								}}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && !e.shiftKey && !isBlocked) {
										e.preventDefault();
										handleSend();
									}
								}}
								placeholder={t.inputPlaceholder}
								disabled={isBlocked}
								className="retro-input w-full pl-3 md:pl-6 pr-14 md:pr-16 py-2.5 md:py-4 text-base md:text-xl transition-all disabled:opacity-50 resize-none overflow-y-auto"
								style={{
									minHeight: '120px',
									maxHeight: '200px',
									backgroundColor: colors.backgroundSecondary,
									color: colors.text,
									borderColor: colors.border,
								}}
							/>
							<button
								onClick={handleSend}
								disabled={!inputValue.trim() || isBlocked}
								className="absolute right-1.5 md:right-3 top-1.5 md:top-3 bottom-1.5 md:bottom-3 px-3 md:px-4 font-bold transition-opacity rounded-none flex items-center justify-center disabled:opacity-50"
								style={{
									backgroundColor: colors.buttonPrimary,
									color: colors.buttonPrimaryText,
								}}
							>
								<Send className="w-5 h-5 md:w-6 md:h-6" />
							</button>
						</div>
					</div>
					<button
						onClick={() => setShowCustomInput(false)}
						className="text-xs uppercase font-bold transition-colors"
						style={{ color: colors.textSecondary }}
					>
						&larr; {t.back}
					</button>
				</div>
			</div>
		);
	}

	// Options buttons mode (same style as StoryCreator)
	return (
		<>
			{showFateToast && (
				<FateToast
					degree={showFateToast.degree}
					hint={showFateToast.hint}
					onClose={() => setShowFateToast(null)}
					labels={{
						fateGood: t.fateGood || 'Fortune Smiles!',
						fateBad: t.fateBad || 'Misfortune Strikes!',
					}}
				/>
			)}
			<div
				className="border-t-2 w-full max-w-full overflow-hidden"
				style={{ backgroundColor: colors.backgroundSecondary, borderTopColor: colors.border }}
			>
				{/* Options container - collapsible on mobile (toggle button moved to navigation bar) */}
				<div className={`p-1.5 md:p-6 max-h-[50vh] md:max-h-none overflow-y-auto ${isCollapsed ? 'hidden md:block' : 'block'}`}>
					<div className="max-w-full md:max-w-5xl mx-auto">
						{renderContextSyncBadge()}
						{renderRefusal()}
						<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 md:gap-3">
							{options.map((opt, idx) => (
								<button
									key={idx}
									onClick={() => handleOptionClick(opt)}
									disabled={isBlocked}
									className="p-2.5 md:p-4 border-2 text-left transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:-translate-y-0.5 min-w-0 overflow-hidden"
									style={{
										backgroundColor: colors.backgroundSecondary,
										borderColor: colors.border,
										color: colors.text,
									}}
								>
									<div className="font-bold uppercase text-sm md:text-base tracking-wide md:tracking-wider mb-1.5 md:mb-2 line-clamp-2 break-words">
										{opt.text}
									</div>
									<div className="flex items-center gap-2 md:gap-4 text-xs md:text-sm flex-wrap">
										{opt.goodChance > 0 && (
											<span
												className="flex items-center gap-1 font-medium"
												style={{ color: getLuckColor(opt.goodChance) }}
												title={opt.goodHint || 'Chance of good event'}
											>
												<Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4" />
												{opt.goodChance}%
											</span>
										)}
										{opt.badChance > 0 && (
											<span
												className="flex items-center gap-1 font-medium"
												style={{ color: getRiskColor(opt.badChance) }}
												title={opt.badHint || 'Chance of bad event'}
											>
												<AlertTriangle className="w-3.5 h-3.5 md:w-4 md:h-4" />
												{opt.badChance}%
											</span>
										)}
										{opt.goodChance === 0 && opt.badChance === 0 && (
											<span className="text-xs md:text-sm font-medium tracking-wide" style={{ color: colors.textSecondary }}>{t.safe || 'Safe'}</span>
										)}
									</div>
									{/* Action hints - visible descriptive text */}
									{/* Critical Success/Error hints always use fixed green/red colors */}
									{(opt.goodHint || opt.badHint) && (
										<div className="mt-2 pt-2 border-t text-xs md:text-sm tracking-wide" style={{ borderColor: colors.border }}>
											{opt.goodHint && (
												<div className="flex items-start gap-1.5 mb-1" style={{ color: CRITICAL_SUCCESS_COLOR }}>
													<Sparkles className="w-3 h-3 mt-0.5 flex-shrink-0" />
													<span className="italic">{opt.goodHint}</span>
												</div>
											)}
											{opt.badHint && (
												<div className="flex items-start gap-1.5" style={{ color: CRITICAL_ERROR_COLOR }}>
													<AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
													<span className="italic">{opt.badHint}</span>
												</div>
											)}
										</div>
									)}
									{/* O degrau e o porquê — a diferença entre decidir e sortear. */}
									{renderDifficulty(opt.difficulty)}
								</button>
							))}
							<button
								onClick={handleCustomClick}
								disabled={isBlocked}
								className="p-2.5 md:p-4 border-2 border-dashed text-left font-bold uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed text-sm md:text-base tracking-wide md:tracking-wider flex items-center gap-2 md:gap-3 min-w-0 overflow-hidden"
								style={{
									borderColor: colors.border,
									backgroundColor: colors.backgroundAccent,
									color: colors.textSecondary,
								}}
							>
								<MoreHorizontal className="w-4 h-4 md:w-5 md:h-5 flex-shrink-0" />
								<span className="truncate">{t.customAction}</span>
							</button>
						</div>
					</div>
				</div>
			</div>
		</>
	);
};
