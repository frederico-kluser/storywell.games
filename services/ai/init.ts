/**
 * @fileoverview Abertura da sessão: validação da chave e criação da história.
 *
 * `initializeStory` roda o pipeline de fases (`./storyInitialization`) e o
 * documento do universo (`./context`) EM PARALELO — são independentes, e o custo
 * de esperar um pelo outro é o tempo que o jogador olha a tela de carregamento.
 *
 * @module services/ai/init
 */

import { GMResponse, HeavyContext, Language, NarrativeStyleMode } from '../../types';
import { validateOpenAIKey } from '../../utils/ai';
import { createDesktopTextProvider, isOfflineDesktop } from '../offline/desktop';
import type { OfflineWorldConfig } from '../offline/world/createWorld';
import { generateCharacterAvatar } from './imageGeneration';
import { generateUniverseContext } from './context';
import {
	runStoryInitializationPipeline,
	type InitializationGridSeed,
	type StoryInitializationPhase,
	type StoryInitializationTelemetryEntry,
} from './storyInitialization';

/**
 * Validates the provided API key by making a minimal request.
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @returns True if valid, false otherwise.
 */
export const validateApiKey = async (apiKey: string): Promise<boolean> => {
	// No desktop offline não existe chave para validar: o motor local responde.
	if (isOfflineDesktop()) return true;
	return validateOpenAIKey(apiKey);
};

/**
 * Result of story initialization including universe context.
 */
export interface StoryInitializationResult {
	/** The GM response with initial state */
	gmResponse: GMResponse;
	/** The generated universe narrative context */
	universeContext: string;
	/** Seeded heavy context information */
	heavyContextSeed?: HeavyContext;
	/** Optional tactical grid seed to prime the first snapshot */
	gridSeed?: InitializationGridSeed;
	/** Telemetry entries for each LLM/job phase */
	telemetry: StoryInitializationTelemetryEntry[];
}

/**
 * Initializes a new game story based on wizard config.
 * Generates both the initial world state and a comprehensive universe context in parallel.
 *
 * @param apiKey - API Key.
 * @param config - Configuration object.
 * @param language - Language.
 * @returns Initial GMResponse with starting location/player AND the universe context.
 */
export const initializeStory = async (
	apiKey: string,
	config: any,
	language: Language,
	onPhaseChange?: (phase: StoryInitializationPhase, timing: { elapsedMs: number; model: string }) => void
): Promise<StoryInitializationResult> => {
	/*
	 * Desktop offline: três micro-prompts locais substituem o pipeline de sete
	 * chamadas da nuvem. Sem avatar local nesta fase (a imagem entra depois).
	 */
	if (isOfflineDesktop()) {
		const text = createDesktopTextProvider();
		if (!text) throw new Error('OFFLINE_BRIDGE_MISSING: preload do Electron não expôs a IA local');
		// Import dinâmico: o catálogo de prompts/mundo + jsonrepair só existem no
		// bundle do desktop; o site não paga por eles.
		const { initializeOfflineWorld } = await import('../offline/world/createWorld');
		const offlineConfig: OfflineWorldConfig = {
			universeName: config.universeName ?? 'Unnamed universe',
			universeType: config.universeType === 'existing' ? 'existing' : 'original',
			playerName: config.playerName ?? 'Traveler',
			playerDesc: config.playerDesc ?? config.background ?? '',
			startSituation: config.startSituation ?? '',
			background: config.background,
			memories: config.memories,
			genre: config.genre,
			visualStyle: config.visualStyle,
			combatStyle: config.combatStyle,
		};
		const result = await initializeOfflineWorld({
			config: offlineConfig,
			language,
			text,
			onPhase: (phase) => onPhaseChange?.(phase, { elapsedMs: 0, model: 'local/lfm3-1.7b' }),
		});
		return {
			gmResponse: result.gmResponse,
			universeContext: result.universeContext,
			gridSeed: result.gridSeed,
			telemetry: result.telemetry.map((entry) => ({
				phase: entry.phase,
				model: entry.model,
				durationMs: entry.durationMs,
				success: entry.success,
				...(entry.error ? { error: entry.error } : {}),
			})),
		};
	}

	const storyStyleMode: NarrativeStyleMode = config.narrativeStyleMode ?? 'auto';
	const customNarrativeStyle = storyStyleMode === 'custom' ? config.customNarrativeStyle?.trim() : undefined;
	const genreForUniverse = storyStyleMode === 'custom' ? undefined : config.genre;

	const pipelinePromise = runStoryInitializationPipeline({
		apiKey,
		config,
		language,
		enableGridSeed: config.combatStyle === 'tactical',
		onPhaseChange,
		generateAvatar: async ({ name, description }) => {
			try {
				return await generateCharacterAvatar(
					apiKey,
					name,
					description || config.playerDesc,
					config.universeName,
					config.visualStyle
				);
			} catch (error) {
				console.warn('Could not generate initial avatar, continuing story...', error);
				throw error;
			}
		},
	});

	const universePromise = generateUniverseContext(
		apiKey,
		config.universeName,
		config.universeType as 'original' | 'existing',
		language,
		{
			genre: genreForUniverse,
			narrativeStyleMode: storyStyleMode,
			customNarrativeStyle,
		}
	);

	try {
		const [pipeline, universeContext] = await Promise.all([pipelinePromise, universePromise]);
		if (pipeline.telemetry?.length) {
			const summary = pipeline.telemetry
				.map((entry) => `${entry.phase}:${entry.durationMs}${entry.success ? '' : ' (fallback)'}`)
				.join(', ');
			console.log(`[Story Init] Phase timings → ${summary}`);
		}

		return {
			gmResponse: pipeline.gmResponse,
			universeContext,
			heavyContextSeed: pipeline.heavyContextSeed,
			gridSeed: pipeline.gridSeed,
			telemetry: pipeline.telemetry,
		};
	} catch (error) {
		console.error('Story initialization pipeline failed:', error);
		throw new Error('Failed to initialize story. Please try again.');
	}
};
