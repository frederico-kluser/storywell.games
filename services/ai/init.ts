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
