import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
	GameState,
	ChatMessage,
	MessageType,
	Language,
	Character,
	HeavyContext,
	GMResponseMessage,
	ThemeColors,
	DEFAULT_THEME_COLORS,
	GridSnapshot,
	NarrativeStyleMode,
	NarrativeConfig,
} from '../types';
import {
	applyTurnSystems,
	captureHpSnapshot,
	createScene,
	evaluateTurnGate,
	type PlayerActionSubmission,
	type TurnSubmissionResult,
} from './turnPipeline';
import { TTSVoice } from '../utils/ai';
import { sanitizeMessages } from '../utils/messages';
import {
	generateGameTurn,
	initializeStory,
	validateApiKey,
	updateHeavyContext,
	classifyAndProcessPlayerInput,
	StoryInitializationResult,
	generateThemeColors,
	generateColorsOnly,
	generateFontOnly,
	generateLocationBackground,
	updateGridPositions,
	createInitialGridSnapshot,
	normalizeNarrativeStyleBrief,
	generateActionOptions,
	generateCharacterAvatar,
} from '../services/ai/openaiClient';
import { dbService, ExportedGameData } from '../services/db';
import { getBrowserLanguage, translations, setLanguageCookie } from '../i18n/locales';
import { parseOpenAIError } from '../utils/errorHandler';
import { ErrorType } from '../components/ErrorModal';
import { migrateGameState, needsMigration } from '../utils/migration';
import { DEFAULT_PLAYER_STATS, getStartingGold } from '../constants/economy';
import { useThemeColors } from './useThemeColors';
import type { StoryInitializationPhase } from '../services/ai/storyInitialization';
import { savePipelineTiming, UI_PHASE_PIPELINE_PHASES } from '../utils/etaTracking';
import { isOfflineDesktop } from '../services/offline/desktop';

/**
 * Sentinela da edição desktop offline. Não é uma credencial: existe para os
 * componentes que exibem "tem chave" continuarem funcionando sem pedir uma
 * chave que o motor local não usa.
 */
const OFFLINE_API_KEY = 'offline-local';

// Creation phase type for progress tracking
export type CreationPhase = 'initializing' | 'colors' | 'world' | 'characters' | 'avatar' | 'finalizing' | null;

// Processing phase type for message progress tracking
export type ProcessingPhase = 'classifying' | 'generating' | 'updating' | null;

/**
 * Interface for the Game Engine hook return value.
 * Exposes only what the View needs to render or trigger.
 */
interface UseGameEngineReturn {
	apiKey: string;
	setApiKey: (key: string) => void;
	stories: GameState[];
	currentStoryId: string | null;
	setCurrentStoryId: (id: string | null) => void;
	language: Language;
	setLanguage: (lang: Language) => void;
	inputValue: string;
	setInputValue: React.Dispatch<React.SetStateAction<string>>;
	isProcessing: boolean;
	isGenerating: boolean;
	isUpdatingContext: boolean; // True while heavy context is being updated
	showApiKeyModal: boolean;
	setShowApiKeyModal: (show: boolean) => void;
	keyError: string;
	validating: boolean;
	t: Record<string, string>;

	// Error Modal State
	showErrorModal: boolean;
	errorType: ErrorType;
	errorMessage: string;
	closeErrorModal: () => void;

	// Actions
	/**
	 * O turno inteiro. O segundo argumento deixou de ser um `FateResult` solto e
	 * passou a ser a jogada inteira (`outcome` incluído) — ver
	 * `PlayerActionSubmission`. Devolve o que aconteceu, para que a UI possa
	 * mostrar uma recusa que **não gastou o turno**.
	 */
	handleSendMessage: (directMessage?: string, submission?: PlayerActionSubmission) => Promise<TurnSubmissionResult>;
	handleCreateStory: (config: any) => Promise<void>;
	handleDeleteStory: (e: React.MouseEvent, id: string) => Promise<void>;
	handleSaveApiKey: (key: string) => Promise<void>;
	handleLogout: () => void;
	handleVoiceTranscription: (text: string) => void;
	handleExportJourney: () => Promise<void>;
	handleImportJourney: (file: File) => Promise<{ success: boolean; error?: string }>;

	// Helpers
	activeStory: GameState | undefined;
	player: Character | null | undefined;

	// Voice Settings
	selectedVoice: TTSVoice;
	setSelectedVoice: (voice: TTSVoice) => void;
	useTone: boolean;
	setUseTone: (useTone: boolean) => void;

	// Theme Colors (separated controls)
	regenerateThemeColors: (userConsiderations?: string) => Promise<void>;
	regenerateColorsOnly: (userConsiderations?: string) => Promise<void>;
	regenerateFontOnly: (userConsiderations?: string) => Promise<void>;
	updateFontSize: (delta: number) => void;
	isGeneratingColors: boolean;
	isGeneratingFont: boolean;

	// Location Background
	isGeneratingBackground: boolean;
	backgroundLocationName: string;

	// Creation Progress
	creationPhase: CreationPhase;
	lastCreatedStoryId: string | null;

	// Processing Progress
	processingPhase: ProcessingPhase;

	// Viewed Cards - Track which cards have been displayed with typewriter
	markCardAsViewed: (messageId: string) => void;
	updateNarrativeStyle: (mode: NarrativeStyleMode, customStyle?: string) => Promise<void>;

	// Grid Map - Track unviewed grid updates
	markGridAsViewed: (messageNumber: number) => void;
	hasUnviewedGridChanges: boolean;
	latestGridMessageNumber: number;
}

const stripDiacritics = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const normalizeSpeakerName = (value?: string | null) => {
	if (!value) return '';
	return stripDiacritics(value)
		.replace(/[^a-zA-Z0-9\s]/g, ' ')
		.toLowerCase()
		.trim();
};

/**
 * Finds a character by name using fuzzy matching.
 * Tries exact match first, then partial/fuzzy matches.
 * @param characters - Record of all characters
 * @param charName - Name to search for
 * @returns Found character or undefined
 */
const findCharacterByName = (characters: Record<string, Character>, charName: string): Character | undefined => {
	if (!charName) return undefined;

	const normalizedSearch = normalizeSpeakerName(charName);
	const charArray = Object.values(characters);

	// 1. Exact match (case insensitive)
	let found = charArray.find((c) => c.name.toLowerCase() === charName.toLowerCase());
	if (found) return found;

	// 2. Normalized match (ignoring accents/special chars)
	found = charArray.find((c) => normalizeSpeakerName(c.name) === normalizedSearch);
	if (found) return found;

	// 3. Partial match - search name contains character name or vice versa
	found = charArray.find((c) => {
		const normalizedCharName = normalizeSpeakerName(c.name);
		return normalizedCharName.includes(normalizedSearch) || normalizedSearch.includes(normalizedCharName);
	});
	if (found) return found;

	// 4. Word-based match - any significant word matches
	const searchWords = normalizedSearch.split(/\s+/).filter((w) => w.length > 2);
	if (searchWords.length > 0) {
		found = charArray.find((c) => {
			const charWords = normalizeSpeakerName(c.name)
				.split(/\s+/)
				.filter((w) => w.length > 2);
			return searchWords.some((sw) => charWords.some((cw) => cw === sw || cw.includes(sw) || sw.includes(cw)));
		});
	}

	return found;
};

const BASE_PROHIBITED_SPEAKERS = [
	'player',
	'the player',
	'you',
	'yourself',
	'jogador',
	'jogadora',
	'o jogador',
	'a jogadora',
	'tu',
	'tú',
	'voce',
	'você',
	'usted',
	'ustedes',
	'jugador',
	'jugadora',
	'el jugador',
	'la jugadora',
].map(normalizeSpeakerName);

export const useGameEngine = (): UseGameEngineReturn => {
	const [apiKey, setApiKey] = useState<string>('');
	const [stories, setStories] = useState<GameState[]>([]);
	const [currentStoryId, setCurrentStoryId] = useState<string | null>(null);
	const [isGenerating, setIsGenerating] = useState(false);
	const [isProcessing, setIsProcessing] = useState(false);
	const [isUpdatingContext, setIsUpdatingContext] = useState(false);
	const [inputValue, setInputValue] = useState('');
	const [showApiKeyModal, setShowApiKeyModal] = useState(false);
	const [language, setLanguage] = useState<Language>('en');
	const [validating, setValidating] = useState(false);
	const [keyError, setKeyError] = useState('');

	// Error Modal State
	const [showErrorModal, setShowErrorModal] = useState(false);
	const [errorType, setErrorType] = useState<ErrorType>('generic');
	const [errorMessage, setErrorMessage] = useState('');

	// Voice Settings
	const [selectedVoice, setSelectedVoiceState] = useState<TTSVoice>('coral');
	const [useTone, setUseToneState] = useState<boolean>(true);

	// Theme Colors
	const { setColors, setIsGenerating: setIsGeneratingColors, isGenerating: isGeneratingColors } = useThemeColors();
	const [isGeneratingFont, setIsGeneratingFont] = useState(false);

	// Location Background
	const [isGeneratingBackground, setIsGeneratingBackground] = useState(false);
	const [backgroundLocationName, setBackgroundLocationName] = useState('');
	const generatingBackgroundRef = useRef<Set<string>>(new Set()); // Track which locations are currently generating
	const pendingAvatarRef = useRef<Set<string>>(new Set());

	// Creation Progress
	const [creationPhase, setCreationPhase] = useState<CreationPhase>(null);
	const [lastCreatedStoryId, setLastCreatedStoryId] = useState<string | null>(null);

	// Processing Progress
	const [processingPhase, setProcessingPhase] = useState<ProcessingPhase>(null);

	const loadingStoryRef = useRef<string | null>(null);
	const loadedStoriesRef = useRef<Set<string>>(new Set());
	const storiesRef = useRef<GameState[]>([]); // Ref to access stories without re-triggering effects
	/** Evita a closure velha de `currentStoryId` dentro de tarefas assíncronas. */
	const currentStoryIdRef = useRef<string | null>(null);
	/**
	 * A3 — o portão de reentrada. `isProcessing` é ESTADO: dois cliques no mesmo
	 * tique de evento leem o mesmo `false` e abrem dois turnos concorrentes. O ref
	 * fecha na hora.
	 */
	const isProcessingRef = useRef(false);
	/**
	 * A3 — o número de sequência do turno, por história. Toda tarefa de fundo
	 * carrega o seu; quando ela volta com um número velho, o resultado é
	 * DESCARTADO em vez de escrever por cima do turno seguinte (lost update).
	 */
	const turnSeqRef = useRef<Map<string, number>>(new Map());
	/**
	 * A3 — as tarefas de fundo de uma mesma história rodam EM FILA. Dois
	 * `gridUpdatePromise` concorrentes produziam snapshots fora de ordem.
	 */
	const backgroundChainRef = useRef<Map<string, Promise<void>>>(new Map());
	/**
	 * A2 — avatar que chegou enquanto a história estava descarregada. Em vez de
	 * ser descartado em silêncio, espera aqui e é aplicado quando ela volta.
	 */
	const pendingAvatarResultsRef = useRef<Map<string, Map<string, string>>>(new Map());
	const t = translations[language];

	// Keep storiesRef in sync with stories state
	storiesRef.current = stories;
	currentStoryIdRef.current = currentStoryId;

	/**
	 * A1 — o único ponto que escreve `stories`.
	 *
	 * O efeito colateral (`dbService`) ficava DENTRO do updater de `setStories`.
	 * Com `<React.StrictMode>` (`index.tsx`) o updater roda duas vezes em dev, e
	 * cada interação gravava DUAS vezes no IndexedDB. Aqui o estado novo é
	 * calculado antes, o efeito acontece uma vez, e `setStories` recebe um valor
	 * pronto — não um updater.
	 */
	const commitStories = useCallback((next: GameState[]) => {
		storiesRef.current = next;
		setStories(next);
	}, []);

	/**
	 * Shows the error modal with the appropriate error type.
	 */
	const showError = (error: any) => {
		const parsed = parseOpenAIError(error);
		setErrorType(parsed.errorType);
		setErrorMessage(parsed.message || '');
		setShowErrorModal(true);
	};

	const closeErrorModal = () => {
		setShowErrorModal(false);
		setErrorMessage('');
	};

	// Initialization
	useEffect(() => {
		const init = async () => {
			const detected = getBrowserLanguage();
			setLanguage(detected);

			/*
			 * Desktop offline: não existe chave de API. O motor local responde e a
			 * tela de chave não aparece. No site, o comportamento continua igual.
			 */
			if (isOfflineDesktop()) {
				setApiKey(OFFLINE_API_KEY);
				setShowApiKeyModal(false);
			} else {
				const savedApiKey = localStorage.getItem('infinitum_api_key');
				if (savedApiKey) setApiKey(savedApiKey);
				else setShowApiKeyModal(true);
			}

			// Load voice preference
			const savedVoice = localStorage.getItem('infinitum_tts_voice') as TTSVoice | null;
			if (savedVoice) setSelectedVoiceState(savedVoice);

			// Load tone preference (default true for backwards compatibility)
			const savedUseTone = localStorage.getItem('infinitum_tts_use_tone');
			if (savedUseTone !== null) setUseToneState(savedUseTone === 'true');

			const loadedStories = await dbService.loadGames();
			commitStories(loadedStories);
		};
		init();
	}, []);

	// Load full story data when selecting a story
	useEffect(() => {
		/*
		 * A11 — `previousStoryIdRef` era atualizado ANTES do carregamento
		 * assíncrono: trocar de história duas vezes depressa deixava a do meio
		 * carregada para sempre, porque o "anterior" já tinha avançado.
		 *
		 * O ref sumiu. A verdade agora é `loadedStoriesRef`: descarregue TUDO que
		 * está carregado e não é a história corrente. É idempotente e não depende
		 * de ordem de chegada.
		 */
		const idsToUnload = [...loadedStoriesRef.current].filter((id) => id !== currentStoryId);
		if (idsToUnload.length > 0) {
			idsToUnload.forEach((id) => loadedStoriesRef.current.delete(id));
			const unloadSet = new Set(idsToUnload);
			commitStories(
				storiesRef.current.map((s) => {
					if (!unloadSet.has(s.id)) return s;
					// Strip all heavy collections; keep only lightweight metadata
					return {
						...s,
						messages: [],
						characters: {},
						locations: {},
						events: [],
						gridSnapshots: [],
						memories: [],
						locationSnapshots: {},
					};
				}),
			);
		}

		const loadFullStory = async () => {
			if (!currentStoryId) return;

			// Skip if this story was already fully loaded
			if (loadedStoriesRef.current.has(currentStoryId)) return;

			// Skip if already loading this story (prevents race condition)
			if (loadingStoryRef.current === currentStoryId) return;

			// Check if story already has messages loaded in current state (use ref to avoid stale closure)
			const currentStory = storiesRef.current.find((s) => s.id === currentStoryId);
			if (currentStory && currentStory.messages.length > 0) {
				loadedStoriesRef.current.add(currentStoryId);
				return;
			}

			// Mark as loading to prevent duplicate loads
			loadingStoryRef.current = currentStoryId;

			try {
				// Load full story from DB
				let fullStory = await dbService.loadGame(currentStoryId);

				// Only update if we're still on the same story. `currentStoryIdRef` é a
				// verdade viva: sem ela, uma carga lenta reinjetava a história errada.
				if (fullStory && loadingStoryRef.current === currentStoryId && currentStoryIdRef.current === currentStoryId) {
					// Check if migration is needed (legacy string[] inventory to Item[])
					if (needsMigration(fullStory)) {
						console.log(`[Migration] Game "${fullStory.title}" needs migration...`);
						const { migrated, changes, gameState } = migrateGameState(fullStory);
						if (migrated) {
							console.log('[Migration] Changes applied:', changes);
							fullStory = gameState;
							// Save migrated state back to DB
							await dbService.saveGame(fullStory);
						}
					}

					loadedStoriesRef.current.add(currentStoryId);
					const loaded = fullStory;
					// Merge: preserve any messages added to state during loading, then add DB messages
					commitStories(
						storiesRef.current.map((s) => {
							if (s.id !== currentStoryId) return s;

							// Get IDs of messages already in state (may have been added during loading)
							const stateMessageIds = new Set(s.messages.map((m) => m.id));

							// Filter DB messages to exclude any that are already in state
							const dbMessagesNotInState = loaded.messages.filter((m) => !stateMessageIds.has(m.id));

							// Combine state + DB messages, then sanitize to remove accidental duplicates
							const mergedMessages = sanitizeMessages([...s.messages, ...dbMessagesNotInState]);

							// A2 — avatares que chegaram enquanto esta história estava
							// descarregada. Eles esperavam aqui em vez de sumir.
							const pendingAvatars = pendingAvatarResultsRef.current.get(currentStoryId);
							const characters = { ...loaded.characters };
							if (pendingAvatars) {
								pendingAvatars.forEach((avatarBase64, charId) => {
									const existing = characters[charId];
									if (existing && !existing.avatarBase64) {
										characters[charId] = { ...existing, avatarBase64 };
									}
								});
								pendingAvatarResultsRef.current.delete(currentStoryId);
							}

							return {
								...loaded,
								characters,
								messages: mergedMessages,
							};
						}),
					);
				}
			} finally {
				// Clear loading state
				if (loadingStoryRef.current === currentStoryId) {
					loadingStoryRef.current = null;
				}
			}
		};

		loadFullStory();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [currentStoryId]); // Removed 'stories' dependency to prevent re-triggering on every message

	/*
	 * A9 — este efeito dependia de `stories` INTEIRO: rodava a cada mensagem, a
	 * cada avatar e a cada snapshot de grid, reaplicando a mesma paleta. Agora
	 * depende só da paleta da história ativa.
	 */
	const activeThemeColors = stories.find((s) => s.id === currentStoryId)?.themeColors;

	// Apply theme colors when active story changes
	useEffect(() => {
		if (activeThemeColors) {
			setColors(activeThemeColors);
		} else if (!currentStoryId) {
			// Reset to default when no story is selected
			setColors(DEFAULT_THEME_COLORS);
		}
	}, [currentStoryId, activeThemeColors, setColors]);

	/*
	 * A9 — mesma doença, mesma cura: o gatilho é o LOCAL sem imagem, não o array
	 * de histórias. A geração de cenário disparava reavaliação a cada mensagem.
	 */
	const activeStoryForBackground = stories.find((s) => s.id === currentStoryId);
	const backgroundTargetId = activeStoryForBackground?.locations?.[activeStoryForBackground.currentLocationId]
		?.backgroundImage
		? null
		: activeStoryForBackground?.currentLocationId ?? null;

	// Generate location background when location changes
	useEffect(() => {
		const generateBackgroundIfNeeded = async () => {
			if (!currentStoryId || !apiKey || !backgroundTargetId) return;

			const activeStory = storiesRef.current.find((s) => s.id === currentStoryId);
			if (!activeStory) return;

			const currentLocation = activeStory.locations[backgroundTargetId];
			if (!currentLocation) return;

			// Skip if already has background image
			if (currentLocation.backgroundImage) return;

			// Skip if already generating for this location
			if (generatingBackgroundRef.current.has(currentLocation.id)) return;

			// Mark as generating
			generatingBackgroundRef.current.add(currentLocation.id);
			setIsGeneratingBackground(true);
			setBackgroundLocationName(currentLocation.name);

			try {
				const backgroundImage = await generateLocationBackground(
					apiKey,
					currentLocation.name,
					currentLocation.description,
					activeStory.config.universeName,
					activeStory.config.visualStyle,
				);

				if (backgroundImage) {
					// A1 — a gravação em disco saiu de dentro do updater de `setStories`.
					safeUpdateStory(
						(story) => ({
							...story,
							locations: {
								...story.locations,
								[currentLocation.id]: { ...story.locations[currentLocation.id], backgroundImage },
							},
						}),
						currentStoryId,
					);
				}
			} catch (error) {
				console.error('Failed to generate location background:', error);
			} finally {
				generatingBackgroundRef.current.delete(currentLocation.id);
				setIsGeneratingBackground(false);
				setBackgroundLocationName('');
			}
		};

		generateBackgroundIfNeeded();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [currentStoryId, backgroundTargetId, apiKey]);

	const handleLanguageChange = (lang: Language) => {
		setLanguage(lang);
		setLanguageCookie(lang);
	};

	/**
	 * Updates the selected TTS voice and persists to localStorage.
	 */
	const setSelectedVoice = (voice: TTSVoice) => {
		setSelectedVoiceState(voice);
		localStorage.setItem('infinitum_tts_voice', voice);
	};

	/**
	 * Updates the useTone setting and persists to localStorage.
	 * When false, uses tts-1 model without tone instructions.
	 * When true, uses gpt-4o-mini-tts with tone instructions.
	 */
	const setUseTone = (value: boolean) => {
		setUseToneState(value);
		localStorage.setItem('infinitum_tts_use_tone', String(value));
	};

	/**
	 * Persists state changes to IndexedDB immediately after React state updates.
	 * Automatically deduplicates messages to prevent duplicates from entering state.
	 */
	const safeUpdateStory = (updater: (s: GameState) => GameState, targetStoryId?: string | null): GameState | null => {
		const effectiveId = targetStoryId ?? currentStoryIdRef.current;
		if (!effectiveId) return null;

		const prevStories = storiesRef.current;
		const index = prevStories.findIndex((s) => s.id === effectiveId);
		if (index === -1) return null;

		const newStory = updater(prevStories[index]);
		const sanitizedStory: GameState = {
			...newStory,
			messages: sanitizeMessages(newStory.messages),
		};

		const newStories = [...prevStories];
		newStories[index] = sanitizedStory;
		commitStories(newStories);

		dbService.saveGame(sanitizedStory).catch((e) => console.error('Auto-save failed', e));
		return sanitizedStory;
	};

	/**
	 * Updates story state and persists ONLY the lightweight metadata (GAMES store).
	 * Use for UI-only changes like viewedCards or gridLastViewedMessageNumber to avoid
	 * re-writing all heavy stores (messages, characters, etc.) on trivial interactions.
	 */
	const lightUpdateStory = (updater: (s: GameState) => GameState, targetStoryId?: string | null) => {
		const effectiveId = targetStoryId ?? currentStoryIdRef.current;
		if (!effectiveId) return;

		const prevStories = storiesRef.current;
		const index = prevStories.findIndex((s) => s.id === effectiveId);
		if (index === -1) return;

		const oldStory = prevStories[index];
		const newStory = updater(oldStory);
		// Um updater que devolve o mesmo objeto declarou "nada mudou": sem render,
		// sem escrita. Antes, o `saveGameMeta` acontecia mesmo assim.
		if (newStory === oldStory) return;

		const newStories = [...prevStories];
		newStories[index] = newStory;
		commitStories(newStories);

		dbService.saveGameMeta(newStory).catch((e) => console.error('Light save failed', e));
	};

	const updateNarrativeStyle = async (mode: NarrativeStyleMode, customStyle?: string) => {
		if (!currentStoryId) return;
		const trimmedStyle = customStyle?.trim();
		if (mode === 'custom' && !trimmedStyle) {
			throw new Error('Narrative style text is required for custom mode.');
		}

		// The customStyle now comes already refined from NarrativeStyleModal
		// No need to call normalizeNarrativeStyleBrief again
		safeUpdateStory((story) => {
			const previousNarrative: NarrativeConfig = story.narrativeConfig || {};
			const nextNarrativeConfig: NarrativeConfig = {
				...previousNarrative,
				genre: previousNarrative.genre ?? story.config?.genre,
				narrativeStyleMode: mode,
				customNarrativeStyle: mode === 'custom' ? trimmedStyle : undefined,
				customNarrativeStyleRaw: mode === 'custom' ? trimmedStyle : undefined,
			};

			const nextConfig = {
				...story.config,
				narrativeStyleMode: mode,
				customNarrativeStyle: mode === 'custom' ? trimmedStyle : undefined,
				customNarrativeStyleRaw: mode === 'custom' ? trimmedStyle : undefined,
			};

			return {
				...story,
				config: nextConfig,
				narrativeConfig: nextNarrativeConfig,
			};
		});
	};

	const handleCreateStory = async (config: any) => {
		if (!apiKey) return;
		setIsGenerating(true);
		setIsGeneratingColors(true);
		setCreationPhase('initializing');

		try {
			let preparedConfig = { ...config };
			const narrativeMode: NarrativeStyleMode = preparedConfig.narrativeStyleMode ?? 'auto';
			if (narrativeMode === 'custom') {
				const rawBrief = (preparedConfig.customNarrativeStyleRaw ?? preparedConfig.customNarrativeStyle ?? '').trim();
				if (!rawBrief) {
					throw new Error('Narrative style text is required when using custom mode.');
				}
				const formattedBrief = await normalizeNarrativeStyleBrief(apiKey, rawBrief);
				preparedConfig = {
					...preparedConfig,
					customNarrativeStyleRaw: rawBrief,
					customNarrativeStyle: formattedBrief,
				};
			} else {
				preparedConfig = {
					...preparedConfig,
					customNarrativeStyleRaw: undefined,
					customNarrativeStyle: undefined,
				};
			}

			const storyConfig = preparedConfig;

			// Phase 1: Colors - Start colors generation
			setCreationPhase('colors');

			// Track pipeline phase completions so we can advance UI phases naturally.
			const completedPipelinePhases = new Set<StoryInitializationPhase>();

			const onPhaseChange = (pipelinePhase: StoryInitializationPhase, timing: { elapsedMs: number; model: string }) => {
				// END event — record the measured duration for future ETA estimates.
				if (timing.elapsedMs > 0) {
					completedPipelinePhases.add(pipelinePhase);
					savePipelineTiming(pipelinePhase, timing.elapsedMs);
				}

				// Advance to the first UI phase whose pipeline phases are not yet ALL done.
				const orderedUIPhases: CreationPhase[] = ['world', 'characters', 'avatar', 'finalizing'];
				for (const uiPhase of orderedUIPhases) {
					const pipelinePhases = UI_PHASE_PIPELINE_PHASES[uiPhase];
					if (pipelinePhases.length === 0) continue;
					const allDone = pipelinePhases.every((pp) => completedPipelinePhases.has(pp));
					if (!allDone) {
						setCreationPhase(uiPhase);
						return;
					}
				}
			};

			// Run story initialization and theme colors generation in parallel
			const colorsPromise = generateThemeColors(apiKey, {
				universeName: storyConfig.universeName,
				universeType: storyConfig.universeType as 'original' | 'existing',
				genre: storyConfig.genre,
				visualStyle: storyConfig.visualStyle,
				language,
			});

			// Start story initialization with phase-change callback
			setCreationPhase('world');
			const initPromise = initializeStory(apiKey, storyConfig, language, onPhaseChange);

			// Wait for colors first
			const themeColors = await colorsPromise;
			setIsGeneratingColors(false);
			setColors(themeColors);

			// Wait for story initialization
			const initResult = await initPromise;

			// Extract GM response and universe context from result
			const initResponse = initResult.gmResponse;
			const universeContext = initResult.universeContext;

			console.log(`[Universe Context] Generated ${universeContext.length} characters of narrative context`);

			const newStoryId = Date.now().toString();

			// Robust extraction: Handle cases where AI returns slightly different names or empty lists
			const generatedCharacters = initResponse.stateUpdates.newCharacters || [];
			const generatedLocations = initResponse.stateUpdates.newLocations || [];

			// 1. Resolve Initial Location
			let initialLocation = generatedLocations[0];
			if (!initialLocation) {
				// Fallback if AI failed to create a room
				initialLocation = {
					id: 'start_fallback',
					name: 'Starting Point',
					description: 'You stand at the beginning of your journey. The world is forming around you.',
					connectedLocationIds: [],
				};
				generatedLocations.push(initialLocation);
			}

			// 2. Resolve Player Character
			// Fuzzy match name OR take the first character if list is small, OR create fallback
			let playerChar = generatedCharacters.find((c: any) =>
				c.name.toLowerCase().includes(storyConfig.playerName.toLowerCase()),
			);

			if (!playerChar && generatedCharacters.length > 0) {
				// Assume the first created character is the player if name doesn't match
				playerChar = generatedCharacters[0];
			}

			if (!playerChar) {
				// Fallback creation with default stats including gold
				const startingGold = getStartingGold(storyConfig.universeName);
				playerChar = {
					id: 'player_fallback',
					name: storyConfig.playerName,
					description: storyConfig.playerDesc,
					isPlayer: true,
					locationId: initialLocation.id,
					stats: {
						hp: DEFAULT_PLAYER_STATS.hp,
						maxHp: DEFAULT_PLAYER_STATS.maxHp,
						gold: startingGold,
					},
					inventory: [],
					relationships: {},
					state: 'idle',
				};
				generatedCharacters.push(playerChar);
			}

			// Ensure linkage is correct
			playerChar.isPlayer = true;
			playerChar.locationId = initialLocation.id;
			// Assign random color if missing
			if (!playerChar.avatarColor) playerChar.avatarColor = '#57534e';

			// 3. Construct Runtime State Maps
			const charsMap: Record<string, Character> = {};
			generatedCharacters.forEach((c: any) => (charsMap[c.id] = c));

			const locsMap: Record<string, any> = {};
			generatedLocations.forEach((l: any) => (locsMap[l.id] = l));

			const newState: GameState = {
				id: newStoryId,
				title: `${storyConfig.universeName} - ${storyConfig.playerName}`,
				turnCount: 0,
				lastPlayed: Date.now(),
				config: { ...storyConfig, language },
				narrativeConfig: {
					genre: storyConfig.genre,
					narrativeStyleMode: storyConfig.narrativeStyleMode ?? 'auto',
					customNarrativeStyle:
						(storyConfig.narrativeStyleMode ?? 'auto') === 'custom' ? storyConfig.customNarrativeStyle : undefined,
					customNarrativeStyleRaw:
						(storyConfig.narrativeStyleMode ?? 'auto') === 'custom' ? storyConfig.customNarrativeStyleRaw : undefined,
				},
				playerCharacterId: playerChar.id,
				currentLocationId: initialLocation.id,
				characters: charsMap,
				locations: locsMap,
				messages: [],
				events: [],
		heavyContext: initResult.heavyContextSeed,
				universeContext, // Store the generated universe narrative context
				themeColors, // Store the generated theme colors
				gridSnapshots: [], // Initialize empty grid snapshots array
				/*
				 * §8.8 — a casa de `SceneState` existia em `types.ts` e nascia vazia.
				 * Sem ela S1 (paciência), S2 (combate) e S4 (o `RefusalLedger`) não
				 * têm onde escrever, e o prompt do Mestre nunca vê `<scene_budget>`.
				 */
				scene: createScene({
					id: `scene_${newStoryId}_0`,
					kind: 'exploration',
					objective: '',
					locationId: initialLocation.id,
					participantIds: generatedCharacters
						.filter((c: any) => c.id !== playerChar.id && c.locationId === initialLocation.id)
						.map((c: any) => c.id),
					turnCount: 0,
				}),
				npcSocial: {},
				bonds: {},
				memories: [],
				locationSnapshots: {},
			};

			// 4. Populate Initial Messages (support both old and new format)
			const newMessages: ChatMessage[] = (initResponse.messages || []).map((m: any, idx: number) => {
				let messageText = '';
				let senderId = 'GM';
				let messageType = MessageType.NARRATION;

				if (m.type === 'system') {
					messageType = MessageType.SYSTEM;
					senderId = 'SYSTEM';
					messageText = m.text || '';
				} else if (m.type === 'dialogue') {
					messageType = MessageType.DIALOGUE;
					// Support both old format (senderName/text) and new format (characterName/dialogue)
					const charName = m.characterName || m.senderName;
					messageText = m.dialogue || m.text || '';

					// Try to find character in the newly created characters using fuzzy matching
					if (charName && charName !== 'Narrator') {
						// Convert array to record temporarily for findCharacterByName
						const charsRecord: Record<string, Character> = {};
						generatedCharacters.forEach((c: any) => {
							charsRecord[c.id] = c;
						});
						const char = findCharacterByName(charsRecord, charName);
						if (char) {
							senderId = char.id;
						} else {
							// Character not found - use charName as senderId so it displays correctly
							console.warn(`[Story Init] Character "${charName}" not found, using name as senderId`);
							senderId = charName;
						}
					}
				} else {
					// Narration
					messageType = MessageType.NARRATION;
					senderId = 'GM';
					messageText = m.text || '';
				}

				return {
					id: `${Date.now()}_${idx}`,
					senderId,
					text: messageText,
					type: messageType,
					timestamp: Date.now(),
					pageNumber: idx + 1,
					voiceTone: m.voiceTone || 'neutral',
				};
			});

			// Add a fallback intro message if AI returned none
			if (newMessages.length === 0) {
				newMessages.push({
					id: `${Date.now()}_intro`,
					senderId: 'GM',
					text: initialLocation.description,
					type: MessageType.NARRATION,
					timestamp: Date.now(),
					pageNumber: newMessages.length + 1,
					voiceTone: 'mysterious',
				});
			}

			newState.messages = sanitizeMessages(newMessages);

			// Create initial grid snapshot for the new story
			const initialGridSnapshot = createInitialGridSnapshot(newState, newMessages.length, initResult.gridSeed);
			newState.gridSnapshots = [initialGridSnapshot];
			console.log('[Grid] Created initial grid snapshot for new story');

			await dbService.saveGame(newState);
			loadedStoriesRef.current.add(newStoryId);
			commitStories([...storiesRef.current, newState]);
			setCurrentStoryId(newStoryId);
			setLastCreatedStoryId(newStoryId);
			queueAvatarGeneration(newState, Object.keys(newState.characters));
			setIsGenerating(false);
			setCreationPhase(null);
		} catch (e: any) {
			console.error('Creation Error:', e);
			showError(e);
			setIsGenerating(false);
			setIsGeneratingColors(false);
			setCreationPhase(null);
		}
	};

	/**
	 * Regenerates theme colors for the active story with optional user considerations.
	 * Used for the "retry" feature on the options screen.
	 */
	const regenerateThemeColors = async (userConsiderations?: string) => {
		if (!apiKey || !currentStoryId) return;

		const activeStory = stories.find((s) => s.id === currentStoryId);
		if (!activeStory) return;

		setIsGeneratingColors(true);

		try {
			const newColors = await generateThemeColors(apiKey, {
				universeName: activeStory.config.universeName,
				universeType: activeStory.config.universeType,
				genre: activeStory.config.genre,
				visualStyle: activeStory.config.visualStyle,
				userConsiderations,
				language: activeStory.config.language || language,
			});

			// Apply the new colors immediately
			setColors(newColors);

			// Update the story state with new colors
			safeUpdateStory((s) => ({
				...s,
				themeColors: newColors,
			}));

			console.log('[Theme Colors] Regenerated successfully with user considerations');
		} catch (e: any) {
			console.error('Color regeneration failed:', e);
			// Don't show error modal for color regeneration - non-critical
		} finally {
			setIsGeneratingColors(false);
		}
	};

	/**
	 * Regenerates ONLY the color palette, keeping the current font.
	 */
	const regenerateColorsOnly = async (userConsiderations?: string) => {
		if (!apiKey || !currentStoryId) return;

		const activeStory = stories.find((s) => s.id === currentStoryId);
		if (!activeStory) return;

		setIsGeneratingColors(true);

		try {
			const newColors = await generateColorsOnly(apiKey, {
				universeName: activeStory.config.universeName,
				universeType: activeStory.config.universeType,
				genre: activeStory.config.genre,
				visualStyle: activeStory.config.visualStyle,
				userConsiderations,
				language: activeStory.config.language || language,
			});

			if (Object.keys(newColors).length > 0) {
				// Merge new colors with existing theme (preserve font settings)
				const currentTheme = activeStory.themeColors || DEFAULT_THEME_COLORS;
				const mergedTheme: ThemeColors = {
					...currentTheme,
					...newColors,
					// Preserve font settings
					fontFamily: currentTheme.fontFamily,
					fontSize: currentTheme.fontSize,
				};

				// Apply the new colors immediately
				setColors(mergedTheme);

				// Update the story state with new colors
				safeUpdateStory((s) => ({
					...s,
					themeColors: mergedTheme,
				}));

				console.log('[Colors Only] Regenerated colors successfully');
			}
		} catch (e: any) {
			console.error('Colors regeneration failed:', e);
		} finally {
			setIsGeneratingColors(false);
		}
	};

	/**
	 * Regenerates ONLY the font, keeping the current colors.
	 */
	const regenerateFontOnly = async (userConsiderations?: string) => {
		if (!apiKey || !currentStoryId) return;

		const activeStory = stories.find((s) => s.id === currentStoryId);
		if (!activeStory) return;

		setIsGeneratingFont(true);

		try {
			const newFont = await generateFontOnly(apiKey, {
				universeName: activeStory.config.universeName,
				universeType: activeStory.config.universeType,
				genre: activeStory.config.genre,
				visualStyle: activeStory.config.visualStyle,
				userConsiderations,
				language: activeStory.config.language || language,
			});

			if (newFont) {
				// Update the font while keeping colors
				const currentTheme = activeStory.themeColors || DEFAULT_THEME_COLORS;
				const mergedTheme: ThemeColors = {
					...currentTheme,
					fontFamily: newFont,
				};

				// Apply the new font immediately
				setColors(mergedTheme);

				// Update the story state with new font
				safeUpdateStory((s) => ({
					...s,
					themeColors: mergedTheme,
				}));

				console.log('[Font Only] Changed font to:', newFont);
			}
		} catch (e: any) {
			console.error('Font regeneration failed:', e);
		} finally {
			setIsGeneratingFont(false);
		}
	};

	/**
	 * Updates the font size multiplier by a delta amount.
	 * @param delta - The change to apply (positive to increase, negative to decrease)
	 */
	const updateFontSize = (delta: number) => {
		if (!currentStoryId) return;

		const activeStory = stories.find((s) => s.id === currentStoryId);
		if (!activeStory) return;

		const currentTheme = activeStory.themeColors || DEFAULT_THEME_COLORS;
		const currentSize = currentTheme.fontSize ?? 1.0;
		const newSize = Math.max(0.7, Math.min(1.5, currentSize + delta));

		// Round to 1 decimal place to avoid floating point issues
		const roundedSize = Math.round(newSize * 10) / 10;

		const mergedTheme: ThemeColors = {
			...currentTheme,
			fontSize: roundedSize,
		};

		// Apply immediately
		setColors(mergedTheme);

		// Save to story state
		safeUpdateStory((s) => ({
			...s,
			themeColors: mergedTheme,
		}));

		console.log('[Font Size] Updated to:', roundedSize);
	};


	const queueAvatarGeneration = (story: GameState, characterIds: string[]) => {
		if (!apiKey || !characterIds.length) return;
		const universeName = story.config?.universeName;
		if (!universeName) return;
		const visualStyle = story.config?.visualStyle;

		characterIds.forEach((charId) => {
			const character = story.characters[charId];
			if (!character || character.avatarBase64) return;
			const characterName = character.name || 'Unknown Character';
			const queueKey = `${story.id}:${charId}`;
			if (pendingAvatarRef.current.has(queueKey)) return;
			pendingAvatarRef.current.add(queueKey);

			(async () => {
				try {
					const avatarBase64 = await generateCharacterAvatar(
						apiKey,
						characterName,
						character.description || '',
						universeName,
						visualStyle,
					);
					if (avatarBase64) {
						/*
						 * A2 — o avatar era gerado e DESCARTADO em silêncio quando o
						 * jogador trocava de história no meio da geração: a história
						 * alvo já tinha sido descarregada, `prev.characters[charId]`
						 * era `undefined`, o updater devolvia `prev` e ninguém tentava
						 * de novo. Agora ele espera a história voltar.
						 */
						const targetLoaded = loadedStoriesRef.current.has(story.id);
						const applied = targetLoaded
							? safeUpdateStory((prev) => {
									const existing = prev.characters[charId];
									if (!existing || existing.avatarBase64) {
										return prev;
									}
									return {
										...prev,
										characters: {
											...prev.characters,
											[charId]: {
												...existing,
												avatarBase64,
											},
										},
									};
								}, story.id)
							: null;

						if (!applied || !applied.characters[charId]?.avatarBase64) {
							const queue = pendingAvatarResultsRef.current.get(story.id) ?? new Map<string, string>();
							queue.set(charId, avatarBase64);
							pendingAvatarResultsRef.current.set(story.id, queue);
						}
					}
				} catch (error) {
					console.error(`Avatar generation failed for ${characterName}:`, error);
				} finally {
					pendingAvatarRef.current.delete(queueKey);
				}
			})();
		});
	};

	/**
	 * O turno, na ordem de §8.
	 *
	 * O que mudou de mais importante aqui: o segundo argumento. `ActionInput`
	 * sempre mandou o desfecho resolvido, `App.tsx` sempre engoliu o segundo
	 * argumento e o `<resolution>` do prompt do Mestre NUNCA recebeu grau nenhum
	 * vindo da UI. Agora `submission.outcome` atravessa até `generateGameTurn`.
	 */
	const handleSendMessage = async (
		directMessage?: string,
		submission?: PlayerActionSubmission,
	): Promise<TurnSubmissionResult> => {
		const rawText = directMessage || inputValue;
		if (!rawText.trim() || !apiKey || !currentStoryId || isProcessing || isProcessingRef.current) {
			return { status: 'skipped' };
		}
		const activeStoryId = currentStoryId;

		const storyBeforeTurn = storiesRef.current.find((s) => s.id === activeStoryId);
		if (!storyBeforeTurn) return { status: 'skipped' };

		// --------------------------------------------------------------
		// §8.1 — o VETO, antes de qualquer chamada. `refuse` PARA AQUI.
		// --------------------------------------------------------------
		const gate = evaluateTurnGate({
			story: storyBeforeTurn,
			input: rawText,
			ruling: submission?.ruling,
			rungOverflow: submission?.rungOverflow,
			isTypedAction: submission?.isTypedAction ?? false,
		});

		if (!gate.effect.advancesTurn) {
			/*
			 * A regra dura de S4: recusa NÃO consome turno, orçamento de cena,
			 * relógio, paciência nem sorteio — e poupa 4 chamadas de LLM. Só o
			 * `RefusalLedger` avança, porque é ele que impede o Mestre de vetar
			 * demais. O texto do jogador PERMANECE na caixa: é a prova visual de
			 * que nada foi consumido.
			 */
			console.info('[S4] Ação recusada; turno não consumido. Chamadas poupadas:', gate.effect.skippedCalls);
			lightUpdateStory(
				(s) => (s.scene ? { ...s, scene: { ...s.scene, refusals: gate.refusalLedger } } : s),
				activeStoryId,
			);
			return { status: 'refused', ruling: gate.ruling, effect: gate.effect };
		}

		// `translate` executa a ação traduzida, não a digitada.
		const effectiveText = gate.effectiveInput || rawText;

		/*
		 * S4 — o REBAIXAMENTO do veto, que estava sendo jogado fora.
		 *
		 * Quando o Mestre pede `refuse` mas a recusa não passa nos freios (sem porta
		 * lateral, teto da cena, recusas seguidas, cooldown de categoria), o motor
		 * NÃO recusa: ele deixa o jogador tentar em posição `desperate`
		 * (`DOWNGRADE_POSITION`, `services/game/ruling.ts`). `evaluateTurnGate` já
		 * devolvia esse `forcedPosition` e ninguém o lia — a ação seguia com a
		 * posição derivada em `ActionInput`, e o castigo declarado sumia do
		 * `<resolution>` do prompt. É a diferença entre "o Mestre te deixou tentar,
		 * mas em posição desesperada" e "nada aconteceu".
		 *
		 * Só a POSIÇÃO é imposta: o grau já foi sorteado na UI e re-sortear aqui
		 * daria dois sorteios para a mesma ação.
		 */
		const resolvedOutcome =
			gate.forcedPosition && submission?.outcome
				? { ...submission.outcome, position: gate.forcedPosition }
				: submission?.outcome;

		// A5 — o input só é limpo depois de o turno ser autorizado, e volta ao
		// campo se qualquer etapa falhar. Antes ele era apagado antes do primeiro
		// `await` e o jogador perdia o que tinha escrito.
		setInputValue('');
		isProcessingRef.current = true;
		setIsProcessing(true);
		setProcessingPhase('classifying');

		const turnSeq = (turnSeqRef.current.get(activeStoryId) ?? 0) + 1;
		turnSeqRef.current.set(activeStoryId, turnSeq);

		try {
			const currentStoryRef = storyBeforeTurn;

			const storyLang = currentStoryRef.config.language || language;
			const previousLocationId = currentStoryRef.currentLocationId;
			const hpBefore = captureHpSnapshot(currentStoryRef);

			// 1. Classify and process the player's input (separates actions from speech)
			// Uses GPT-4.1-nano to identify segments and transform them appropriately
			const classified = await classifyAndProcessPlayerInput(apiKey, effectiveText, currentStoryRef, storyLang);

			console.log(`[Text Classification] Segments: ${classified.segments.length}, HasMultiple: ${classified.hasMultipleSegments}`);

			// 2. Create messages for each segment:
			// - ACTION segments → NARRATION (third-person narrative by GM)
			// - SPEECH segments → DIALOGUE (player's character speaks)
			const playerMessages: ChatMessage[] = [];
			let pageOffset = currentStoryRef.messages.length;

			for (let i = 0; i < classified.segments.length; i++) {
				const segment = classified.segments[i];
				const msgId = `${Date.now()}_player_${i}`;

				if (segment.type === 'speech') {
					// Speech: Player dialogue with their avatar
					playerMessages.push({
						id: msgId,
						senderId: currentStoryRef.playerCharacterId,
						text: segment.processedText,
						type: MessageType.DIALOGUE,
						timestamp: Date.now() + i * 10,
						pageNumber: pageOffset + i + 1,
						voiceTone: 'neutral',
					});
				} else {
					// Action: Narrated in third person by the narrator
					playerMessages.push({
						id: msgId,
						senderId: 'GM',
						text: segment.processedText,
						type: MessageType.NARRATION,
						timestamp: Date.now() + i * 10,
						pageNumber: pageOffset + i + 1,
						voiceTone: 'neutral',
					});
				}
			}

			safeUpdateStory(
				(s) => ({
					...s,
					messages: [...s.messages, ...playerMessages],
				}),
				activeStoryId,
			);

			// 3. Build context with the processed player messages for game turn
			// Use the combined text for the GM prompt (maintains full context)
			const combinedPlayerInput = classified.segments.map((s) => s.processedText).join(' ');
			const contextStory = {
				...currentStoryRef,
				messages: [...currentStoryRef.messages, ...playerMessages],
			};

			// 4. Generate game turn response based on the processed input
			setProcessingPhase('generating');
			/*
			 * A LINHA QUE ESTAVA FALTANDO: o 7º argumento.
			 *
			 * `generateGameTurn` aceita `outcome?: ActionOutcome` desde a onda 2 e
			 * já o encaminha a `buildGameMasterPrompt`, que o transforma no bloco
			 * `<resolution>` com os seis graus, `<position>`, `<effect>` e a tabela
			 * de gravidade. Faltava o chamador. Sem ele o prompt caía sempre na
			 * banda do meio, e o grau sorteado na UI não chegava ao Mestre.
			 */
			const response = await generateGameTurn(
				apiKey,
				combinedPlayerInput,
				contextStory,
				storyLang,
				submission?.fateResult,
				useTone,
				resolvedOutcome,
			);

			// 5. Logic & State Resolution
			safeUpdateStory((prev) => {
				const next = { ...prev };
				next.turnCount += 1;
				// S9 — o diretor narrativo offline persiste junto com o save. No site
				// o campo não existe e o spread simplesmente mantém o valor anterior.
				if (response.offlineNarrative !== undefined) {
					next.offlineNarrative = response.offlineNarrative;
				}
				/*
				 * §8.7 — `spent` sobe no MESMO e ÚNICO ponto em que `turnCount` sobe.
				 * A regra "recusa não consome" depende disto ter uma só fonte de
				 * verdade: a recusa já retornou lá em cima, e nem esta linha nem a
				 * anterior chegam a rodar.
				 *
				 * Um save anterior a esta onda não tem `scene`. Em vez de ficar sem
				 * orçamento para sempre, ele ganha uma cena aqui, no primeiro turno
				 * jogado depois da atualização.
				 */
				const baseScene =
					next.scene ??
					createScene({
						id: `scene_${next.id}_${next.turnCount}`,
						kind: 'exploration',
						objective: '',
						locationId: next.currentLocationId,
						participantIds: Object.values(next.characters)
							.filter((c) => c.id !== next.playerCharacterId && c.locationId === next.currentLocationId)
							.map((c) => c.id),
						turnCount: next.turnCount,
					});
				next.scene = { ...baseScene, budget: { ...baseScene.budget, spent: baseScene.budget.spent + 1 } };
				next.lastPlayed = Date.now();

				if (response.stateUpdates.newLocations) {
					response.stateUpdates.newLocations.forEach((l) => {
						const existingLocation = next.locations[l.id];
						// Preserve existing backgroundImage when updating a location
						next.locations[l.id] = {
							...l,
							backgroundImage: existingLocation?.backgroundImage || l.backgroundImage,
						};
					});
				}

				if (response.stateUpdates.newCharacters) {
					response.stateUpdates.newCharacters.forEach((c) => {
						const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'];
						// Preserve stats from AI response or use defaults for NPCs
						const defaultNpcStats = { hp: 100, maxHp: 100, gold: 0 };
						next.characters[c.id] = {
							...c,
							isPlayer: false,
							inventory: c.inventory || [],
							relationships: c.relationships || {},
							stats: c.stats && Object.keys(c.stats).length > 0 ? c.stats : defaultNpcStats,
							avatarColor: c.avatarColor || colors[Math.floor(Math.random() * colors.length)],
						};
					});
				}

				if (response.stateUpdates.updatedCharacters) {
					response.stateUpdates.updatedCharacters.forEach((u) => {
						if (u.id && next.characters[u.id]) {
							const existing = next.characters[u.id];
							next.characters[u.id] = {
								...existing,
								...u,
								stats: u.stats ? { ...existing.stats, ...u.stats } : existing.stats,
								relationships: u.relationships
									? { ...existing.relationships, ...u.relationships }
									: existing.relationships,
								inventory: u.inventory !== undefined ? u.inventory : existing.inventory,
							};
						}
					});
				}

				if (response.stateUpdates.locationChange) {
					const newLocationId = response.stateUpdates.locationChange;
					next.currentLocationId = newLocationId;
					/*
					 * BUG-007 — o local do jogador é o MESMO fato que
					 * `currentLocationId`, como a criação da história já garante
					 * (`playerChar.locationId = initialLocation.id`). Sem sincronizar
					 * os dois, o personagem do jogador ficava no local antigo e
					 * consumidores que assumem a coerência davam resultado errado: o
					 * contador do cabeçalho subtraía o jogador de uma lista onde ele
					 * não estava (local vazio renderizava "-1") e `services/ai/grid.ts`
					 * precisava empurrá-lo na mão para a lista do local.
					 *
					 * Cópia rasa em `characters` de propósito: `next` é um spread de
					 * `prev`, então sobrescrever o mapa (em vez de mutar o personagem
					 * compartilhado) evita vazar a mudança para o estado anterior.
					 */
					const playerId = next.playerCharacterId;
					const playerCharacter = playerId ? next.characters[playerId] : undefined;
					if (playerId && playerCharacter) {
						next.characters = {
							...next.characters,
							[playerId]: { ...playerCharacter, locationId: newLocationId },
						};
					}
				}

				const playerCharacter = next.characters[next.playerCharacterId];
				const normalizedPlayerName = normalizeSpeakerName(playerCharacter?.name);
				const playerNameTokens = normalizedPlayerName ? normalizedPlayerName.split(/\s+/).filter(Boolean) : [];
				const dynamicForbidden = new Set<string>(BASE_PROHIBITED_SPEAKERS);
				if (normalizedPlayerName) {
					dynamicForbidden.add(normalizedPlayerName);
				}
				playerNameTokens.forEach((token) => dynamicForbidden.add(token));
				const significantTokens = playerNameTokens.filter((token) => token.length > 2);

				const isForbiddenSpeaker = (speaker?: string | null) => {
					const normalizedSpeaker = normalizeSpeakerName(speaker);
					if (!normalizedSpeaker) return false;
					if (dynamicForbidden.has(normalizedSpeaker)) return true;
					if (
						normalizedPlayerName &&
						(normalizedSpeaker.includes(normalizedPlayerName) || normalizedPlayerName.includes(normalizedSpeaker))
					) {
						return true;
					}
					if (
						significantTokens.some((token) => normalizedSpeaker.includes(token) || token.includes(normalizedSpeaker))
					) {
						return true;
					}
					return false;
				};

				const isPlayerSpeaker = (speaker?: string | null) => {
					if (!speaker) return false;
					const matchedCharacter = findCharacterByName(next.characters, speaker);
					if (matchedCharacter) {
						return matchedCharacter.id === next.playerCharacterId || matchedCharacter.isPlayer === true;
					}
					return isForbiddenSpeaker(speaker);
				};

				const filteredMessages = (response.messages || []).filter((m: GMResponseMessage) => {
					if (m.type !== 'dialogue') return true;
					const speakerName = m.characterName || (m as any).senderName;
					if (isPlayerSpeaker(speakerName)) {
						console.warn('[Player Agency] Blocked AI dialogue from:', speakerName);
						return false;
					}
					return true;
				});

				const startingPage = next.messages.length;

				// Transform GMResponseMessage to ChatMessage
				const botMessages: ChatMessage[] = filteredMessages.map((m: GMResponseMessage, idx: number) => {
					let sId = 'GM';
					let mType = MessageType.NARRATION;
					let messageText = '';

					if (m.type === 'system') {
						// System message - use text field
						mType = MessageType.SYSTEM;
						sId = 'SYSTEM';
						messageText = m.text || '';
					} else if (m.type === 'dialogue') {
						// Dialogue message - use characterName and dialogue fields
						mType = MessageType.DIALOGUE;
						const charName = m.characterName || '';
						messageText = m.dialogue || m.text || '';

						// Find character by name using fuzzy matching
						const char = findCharacterByName(next.characters, charName);
						if (char) {
							sId = char.id;
						} else if (charName) {
							// Character not found but we have a name - log warning but use charName as fallback
							console.warn(
								`[Character Lookup] Character "${charName}" not found in characters map, using name as senderId`,
							);
							sId = charName; // Use the character name as senderId so it displays correctly
						} else {
							sId = 'GM';
						}
					} else {
						// Narration message - use text field
						mType = MessageType.NARRATION;
						sId = 'GM';
						messageText = m.text || '';
					}

					return {
						id: `${Date.now()}_bot_${idx}`,
						senderId: sId,
						text: messageText,
						type: mType,
						timestamp: Date.now() + idx * 100,
						pageNumber: startingPage + idx + 1,
						voiceTone: m.voiceTone || 'neutral',
					};
				});

				next.messages = [...next.messages, ...botMessages];
				return next;
			}, activeStoryId);

			// ----------------------------------------------------------
			// §8.4 a §8.6 — o MOTOR. Deriva de cenário (S7) antes da regen de
			// paciência (S1); manutenção de memória (S5) uma vez; vínculos (S6)
			// com UM `ledger`. A ordem inteira vive em `hooks/turnPipeline.ts`.
			// ----------------------------------------------------------
			const merged = storiesRef.current.find((s) => s.id === activeStoryId);
			let systems: ReturnType<typeof applyTurnSystems> | null = null;
			if (merged) {
				systems = applyTurnSystems({
					story: merged,
					response,
					previousLocationId,
					hpBefore,
				});
				safeUpdateStory(
					(prev) => ({
						...prev,
						...systems!.story,
						messages: prev.messages,
					}),
					activeStoryId,
				);
				if (systems.leavingIds.length > 0) {
					console.info('[S1] NPCs sem paciência neste turno:', systems.leavingIds);
				}
			}

			const newCharacterIds = (response.stateUpdates.newCharacters || [])
				.map((char) => char.id)
				.filter((id): id is string => Boolean(id));

			const storyAfterTurn = storiesRef.current.find((s) => s.id === activeStoryId);
			if (storyAfterTurn) {
				if (newCharacterIds.length > 0) {
					queueAvatarGeneration(storyAfterTurn, newCharacterIds);
				}
			}

			// 6. Kick off post-turn tasks in parallel
			isProcessingRef.current = false;
			setProcessingPhase(null);
			setIsProcessing(false);

			/*
			 * A4 — `contextStory` foi congelado ANTES do turno. Passá-lo ao heavy
			 * context fazia o julgamento da cena usar a location ANTERIOR sempre
			 * que houve `locationChange`. O contexto pesado agora lê o estado do
			 * fim do turno.
			 */
			const storyForContext = storyAfterTurn ?? contextStory;

			const heavyContextPromise = (async () => {
				setIsUpdatingContext(true);
				try {
					const contextUpdate = await updateHeavyContext(apiKey, storyForContext, response, storyLang);

					/*
					 * A3 — lost update. `isProcessing` é liberado antes das tarefas de
					 * fundo, então o `updateHeavyContext` do turno N voltava DEPOIS do
					 * turno N+1 e escrevia por cima dele. Um resultado velho agora é
					 * descartado.
					 */
					if (turnSeqRef.current.get(activeStoryId) !== turnSeq) {
						console.info('[A3] Heavy context de um turno vencido descartado.');
						return;
					}

					if (contextUpdate.shouldUpdate && contextUpdate.newContext) {
						safeUpdateStory(
							(prev) => ({
								...prev,
								heavyContext: contextUpdate.newContext,
							}),
							activeStoryId,
						);
					}
				} catch (contextErr) {
					console.error('Heavy context update failed:', contextErr);
				} finally {
					setIsUpdatingContext(false);
				}
			})();

			const runGridUpdate = async () => {
				try {
					const latestStory = storiesRef.current.find((s) => s.id === activeStoryId);
					const storyForSnapshot = latestStory || contextStory;
					if (!storyForSnapshot) return;

					const currentMessageNumber = latestStory
						? latestStory.messages.length
						: contextStory.messages.length + (response.messages?.length || 0);
					const hasGridSnapshots = Boolean(storyForSnapshot.gridSnapshots && storyForSnapshot.gridSnapshots.length > 0);

					const appendSnapshot = (snapshot: GridSnapshot) => {
						safeUpdateStory(
							(prev) => ({
								...prev,
								gridSnapshots: [...(prev.gridSnapshots || []), snapshot],
							}),
							activeStoryId,
						);
					};

					/*
					 * §8.4 — S7 paga o próprio preço aqui. Ao REENTRAR num local já
					 * visitado, `buildGridSnapshotFromLocation` reconstrói o tabuleiro
					 * a partir do `LocationSnapshot` derivado. Isso substitui
					 * `createInitialGridSnapshot` (que inventava uma sala vazia) E
					 * dispensa `updateGridPositions` — a chamada de LLM economizada.
					 */
					if (systems?.rebuiltGrid) {
						appendSnapshot(systems.rebuiltGrid);
						console.info('[S7] Grid reconstruído do snapshot; updateGridPositions dispensado.');
						return;
					}

					const ensureLocationSnapshot = () => {
						const refreshedStory = storiesRef.current.find((s) => s.id === activeStoryId) || storyForSnapshot;
						if (!refreshedStory) return;
						const snapshots = refreshedStory.gridSnapshots || [];
						const lastSnapshot = snapshots[snapshots.length - 1];
						if (!lastSnapshot || lastSnapshot.locationId !== refreshedStory.currentLocationId) {
							const fallbackSnapshot = createInitialGridSnapshot(refreshedStory, currentMessageNumber);
							appendSnapshot(fallbackSnapshot);
						}
					};

					if (!hasGridSnapshots) {
						const initialSnapshot = createInitialGridSnapshot(storyForSnapshot, currentMessageNumber);
						appendSnapshot(initialSnapshot);
						console.info('[Grid] Created initial grid snapshot');
					} else {
						const gridResult = await updateGridPositions(
							apiKey,
							storyForSnapshot,
							response,
							storyLang,
							currentMessageNumber,
						);

						// A3 — dois `gridUpdatePromise` concorrentes produziam snapshots
						// fora de ordem. A fila abaixo os serializa; esta guarda ainda
						// descarta o que voltou de um turno vencido.
						if (turnSeqRef.current.get(activeStoryId) !== turnSeq) {
							console.info('[A3] Snapshot de grid de um turno vencido descartado.');
							return;
						}

						if (gridResult.updated && gridResult.snapshot) {
							appendSnapshot(gridResult.snapshot);
						}
					}

					ensureLocationSnapshot();
				} catch (gridErr) {
					console.error('Grid update failed:', gridErr);
				}
			};

			// A3 — uma FILA por história: o grid do turno N+1 nunca começa antes
			// de o do turno N terminar, então os snapshots saem em ordem.
			const previousChain = backgroundChainRef.current.get(activeStoryId) ?? Promise.resolve();
			const gridUpdatePromise = previousChain.then(runGridUpdate, runGridUpdate);
			backgroundChainRef.current.set(activeStoryId, gridUpdatePromise);

			Promise.allSettled([heavyContextPromise, gridUpdatePromise]).catch((err) =>
				console.error('Post-turn background tasks failed:', err),
			);

			return { status: 'resolved', ruling: gate.ruling, effectiveInput: effectiveText, downgradedFrom: gate.downgradedFrom };
		} catch (err: any) {
			console.error(err);

			// A5 — o que o jogador escreveu volta para a caixa: uma falha de rede
			// não pode custar o texto dele.
			setInputValue((current) => current || rawText);

			// Check if it's a quota/billing error - show modal
			const parsed = parseOpenAIError(err);
			if (parsed.errorType === 'insufficient_quota' || parsed.errorType === 'invalid_key') {
				showError(err);
			} else {
				// For other errors, show in-game message
				safeUpdateStory(
					(s) => ({
						...s,
						messages: [
							...s.messages,
							{
								id: Date.now().toString(),
								senderId: 'GM',
								text: t.gmError,
								type: MessageType.SYSTEM,
								timestamp: Date.now(),
								pageNumber: s.messages.length + 1,
							},
						],
					}),
					activeStoryId,
				);
			}
			return { status: 'failed' };
		} finally {
			isProcessingRef.current = false;
			setIsProcessing(false);
			setProcessingPhase(null);
		}
	};

	const handleDeleteStory = async (e: React.MouseEvent, id: string) => {
		e.stopPropagation();
		if (confirm('DELETE RECORD?')) {
			await dbService.deleteGame(id);
			loadedStoriesRef.current.delete(id);
			commitStories(storiesRef.current.filter((s) => s.id !== id));
			turnSeqRef.current.delete(id);
			backgroundChainRef.current.delete(id);
			pendingAvatarResultsRef.current.delete(id);
			if (currentStoryId === id) setCurrentStoryId(null);
		}
	};

	const handleSaveApiKey = async (key: string) => {
		if (isOfflineDesktop()) {
			setApiKey(OFFLINE_API_KEY);
			setShowApiKeyModal(false);
			return;
		}
		setValidating(true);
		setKeyError('');

		try {
			const isValid = await validateApiKey(key);
			setValidating(false);

			if (isValid) {
				setApiKey(key);
				localStorage.setItem('infinitum_api_key', key);
				setShowApiKeyModal(false);
			} else {
				setKeyError(t.invalidKey);
			}
		} catch (err: any) {
			setValidating(false);
			// Check for quota error during validation
			const parsed = parseOpenAIError(err);
			if (parsed.errorType === 'insufficient_quota') {
				// Save the key anyway but show quota error
				setApiKey(key);
				localStorage.setItem('infinitum_api_key', key);
				setShowApiKeyModal(false);
				showError(err);
			} else {
				setKeyError(t.invalidKey);
			}
		}
	};

	const handleLogout = () => {
		if (isOfflineDesktop()) {
			// Offline não tem credencial para apagar: o motor local continua válido.
			setApiKey(OFFLINE_API_KEY);
			setShowApiKeyModal(false);
			return;
		}
		setApiKey('');
		localStorage.removeItem('infinitum_api_key');
		setShowApiKeyModal(true);
	};

	const handleVoiceTranscription = (text: string) => {
		setInputValue((prev) => (prev ? `${prev} ${text}` : text));
	};

	/**
	 * Exports the current active story as a JSON file download.
	 */
	const handleExportJourney = async () => {
		if (!currentStoryId) return;

		const exportData = await dbService.exportGame(currentStoryId);
		if (!exportData) return;

		const activeStoryData = stories.find((s) => s.id === currentStoryId);
		const fileName = `infinitum_${
			activeStoryData?.title.replace(/[^a-zA-Z0-9]/g, '_') || 'journey'
		}_${Date.now()}.json`;

		const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = fileName;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	};

	/**
	 * Imports a journey from a JSON file.
	 */
	const handleImportJourney = async (file: File): Promise<{ success: boolean; error?: string }> => {
		try {
			const text = await file.text();
			const data = JSON.parse(text) as ExportedGameData;

			const validation = dbService.validateImport(data);
			if (!validation.valid) {
				return {
					success: false,
					error: validation.error === 'version' ? 'version' : 'format',
				};
			}

			const newId = await dbService.importGame(data);

			// Reload stories list
			const loadedStories = await dbService.loadGames();
			commitStories(loadedStories);

			// Select the imported story
			setCurrentStoryId(newId);

			return { success: true };
		} catch (e) {
			console.error('Import error:', e);
			return { success: false, error: 'format' };
		}
	};

	const activeStory = stories.find((s) => s.id === currentStoryId);
	const player = activeStory ? activeStory.characters[activeStory.playerCharacterId] : null;

	/**
	 * Marks a card as viewed so it won't show the typewriter effect again.
	 * @param messageId - The ID of the message that was displayed with typewriter
	 */
	const markCardAsViewed = (messageId: string) => {
		if (!currentStoryId) return;

		lightUpdateStory((prev) => {
			const viewedCards = prev.viewedCards || [];
			// Only add if not already viewed
			if (viewedCards.includes(messageId)) return prev;

			return {
				...prev,
				viewedCards: [...viewedCards, messageId],
			};
		});
	};

	/**
	 * Marks the grid as viewed at the current message number.
	 * @param messageNumber - The message number where the grid was viewed
	 */
	const markGridAsViewed = (messageNumber: number) => {
		if (!currentStoryId) return;

		lightUpdateStory((prev) => {
			// Only update if the new message number is greater than the last viewed
			if (prev.gridLastViewedMessageNumber !== undefined && prev.gridLastViewedMessageNumber >= messageNumber) {
				return prev;
			}

			return {
				...prev,
				gridLastViewedMessageNumber: messageNumber,
			};
		});
	};

	// Calculate if there are unviewed grid changes
	const latestGridMessageNumber = useMemo(() => {
		if (!activeStory?.gridSnapshots?.length) return 0;
		return Math.max(...activeStory.gridSnapshots.map((g) => g.atMessageNumber));
	}, [activeStory?.gridSnapshots]);

	const hasUnviewedGridChanges = useMemo(() => {
		if (!activeStory?.gridSnapshots?.length) return false;
		const lastViewed = activeStory.gridLastViewedMessageNumber ?? 0;
		return latestGridMessageNumber > lastViewed;
	}, [activeStory?.gridSnapshots, activeStory?.gridLastViewedMessageNumber, latestGridMessageNumber]);

	return {
		apiKey,
		setApiKey,
		stories,
		currentStoryId,
		setCurrentStoryId,
		language,
		setLanguage: handleLanguageChange,
		inputValue,
		setInputValue,
		isProcessing,
		isGenerating,
		isUpdatingContext,
		showApiKeyModal,
		setShowApiKeyModal,
		keyError,
		validating,
		t,
		// Error Modal
		showErrorModal,
		errorType,
		errorMessage,
		closeErrorModal,
		// Actions
		handleSendMessage,
		handleCreateStory,
		handleDeleteStory,
		handleSaveApiKey,
		handleLogout,
		handleVoiceTranscription,
		handleExportJourney,
		handleImportJourney,
		activeStory,
		player,
		// Voice Settings
		selectedVoice,
		setSelectedVoice,
		useTone,
		setUseTone,
		// Theme Colors (separated controls)
		regenerateThemeColors,
		regenerateColorsOnly,
		regenerateFontOnly,
		updateFontSize,
		isGeneratingColors,
		isGeneratingFont,
		// Location Background
		isGeneratingBackground,
		backgroundLocationName,
		// Creation Progress
		creationPhase,
		lastCreatedStoryId,
		// Processing Progress
		processingPhase,
		// Viewed Cards
		markCardAsViewed,
		updateNarrativeStyle,
		// Grid Map
		markGridAsViewed,
		hasUnviewedGridChanges,
		latestGridMessageNumber,
	};
};
