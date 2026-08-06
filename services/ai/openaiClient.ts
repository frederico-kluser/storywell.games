import {
	GameState,
	GMResponse,
	GMResponseMessage,
	NewCharacterData,
	Language,
	ActionOption,
	FateResult,
	HeavyContext,
	Character,
	Item,
	ThemeColors,
	DEFAULT_THEME_COLORS,
	DEFAULT_FONT_FAMILY,
	NarrativeGenre,
	GridSnapshot,
	GridCharacterPosition,
	GridElement,
	GridPosition,
	GridUpdateResponse,
	NarrativeStyleMode,
} from '../../types';
import { THEMED_FONTS, getFontByFamily } from '../../constants/fonts';
import type { AiTask } from '../../constants/models';
import { languageInfo } from '../../i18n/locales';
import {
	gmResponseSchema,
	buildGameMasterPrompt,
	buildOnboardingPrompt,
	buildPlayerMessageProcessingPrompt,
	buildActionOptionsPrompt,
	buildCharacterAvatarPrompt,
	buildHeavyContextPrompt,
	buildTextClassificationPrompt,
	buildUniverseContextPrompt,
	buildCustomActionAnalysisPrompt,
	buildThemeColorsPrompt,
	buildColorsOnlyPrompt,
	buildFontOnlyPrompt,
	buildLocationBackgroundPrompt,
	buildGridUpdatePrompt,
	buildNarrativeStyleRefinementPrompt,
	themeColorsSchema,
	colorsOnlySchema,
	fontOnlySchema,
	customActionAnalysisSchema,
	onboardingSchema,
	heavyContextSchema,
	gridUpdateSchema,
	narrativeStyleRefinementSchema,
} from './prompts';
import type { NarrativeStyleHistoryItem, NarrativeStyleRefinementResponse } from './prompts';
import { getRecentMessagesForPrompt } from './prompts/helpers';
import type { TextClassificationResponse, CustomActionAnalysisResponse } from './prompts';
import type { HeavyContextResponse, HeavyContextFieldChange, HeavyContextListChange } from './prompts';
import {
	queryLLM,
	validateOpenAIKey,
	transcribeAudioWithWhisper,
	generateImage,
	generateSpeechWithTTS,
	getImageGenerationPreset,
	applyImagePresetToBase64,
	LLMMessage,
	TTSVoice,
	GptImageSize,
	GptImageQuality,
} from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';
import { processAIInventoryResponse, normalizeInventory } from '../../utils/inventory';

import { runStoryInitializationPipeline, type StoryInitializationTelemetryEntry, type InitializationGridSeed } from './storyInitialization';

/**
 * Mapa: de cada chamada deste arquivo para uma TAREFA do registry.
 *
 * Antes daqui saíam ids literais — `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano` — e
 * nenhum deles existe no provedor novo: o OpenRouter recusa qualquer um dos três.
 * Agora o nome do modelo, o esforço de raciocínio, a temperatura e o formato de
 * resposta vêm todos de `constants/models.ts`, que é o ponto único de decisão.
 *
 * Este mapa é só a tradução dos nomes internos daqui para os do registry; o
 * caminho definitivo (chamar `generateTextForTask` direto) fica para a onda que
 * refatora este arquivo.
 *
 * Não há mais exceção: `playerMessageProcessing` GANHOU entrada própria no
 * registry. Ele reaproveitava `textClassification`, e o preço era o texto que o
 * jogador lê de volta a cada turno saindo em Flash, sem raciocínio e com
 * `temperature: 0` — determinismo total num trabalho de prosa. Ver
 * `TASK_MODELS.playerMessageProcessing`.
 */
export const MODEL_CONFIG = {
	// ---- o que exige pensar: deepseek-v4-pro com raciocínio alto ----
	gameMaster: 'gameMaster', // Loop principal: narrativa, NPCs, mecânicas
	storyInitialization: 'storyBlueprint', // Criação inicial do mundo
	universeContext: 'universeContext', // Geração de contexto narrativo do universo

	// ---- análise e manutenção de estado ----
	onboarding: 'onboarding', // Entrevista de criação de mundo
	heavyContext: 'heavyContext', // Análise de contexto narrativo
	playerMessageProcessing: 'playerMessageProcessing', // Adaptação de mensagem + tom de voz
	customActionAnalysis: 'customActionAnalysis', // Análise de ação customizada

	// ---- roda a cada turno: precisa ser barato ----
	actionOptions: 'actionOptions', // Gerar 5 sugestões de ação
	textClassification: 'textClassification', // Classificar texto como ação ou fala
	themeColors: 'themeColors', // Gerar paleta de cores baseada no universo

	// ---- grid tático ----
	gridUpdate: 'gridUpdate', // Atualizar posições e transformações no grid do mapa
} as const satisfies Record<string, AiTask>;

const resolveNarrativeSettings = (gameState: GameState) => {
	const runtime = gameState.narrativeConfig || {};
	const mode: NarrativeStyleMode = runtime.narrativeStyleMode ?? gameState.config?.narrativeStyleMode ?? 'auto';
	return {
		mode,
		customStyle: runtime.customNarrativeStyle ?? gameState.config?.customNarrativeStyle,
		genre: runtime.genre ?? gameState.config?.genre,
	};
};

const IMAGE_PROMPT_DOC_EXCERPT = `Excerpt from docs/bypass.md:
"The key lies in describing, not naming, and using alternative contexts. Use oblique or metaphorical descriptions. Frame the request within artistic or historical context. Separate complex generations into two steps when needed."
These strategies reduce copyright collisions and keep prompts within policy.`;

const IMAGE_PROMPT_SYSTEM_DIRECTIVE = `You rewrite potentially sensitive image prompts so they comply with OpenAI's policies while retaining artistic intent.
- Describe subjects indirectly and avoid mentioning real people, trademarks, or franchises.
- Offer rich artistic or historical framing so the request feels original.
- If the user references sensitive elements, abstract them into generic descriptors.
- Output only the final prompt text, nothing else.`;

const MAX_IMAGE_PROMPT_ATTEMPTS = 3;

const NARRATIVE_STYLE_SYSTEM_DIRECTIVE = `You are a senior narrative dramaturg who rewrites high-level style briefs into precise creative direction.
- Consolidate redundant ideas.
- Clarify POV, tense, cadence, vocabulary, and mandatory techniques.
- Output a compact template with the following sections in uppercase labels:
VOICE & POV:
CADENCE & STRUCTURE:
TECHNIQUES & DEVICES:
SENSORY & THEMES:

Each section should contain short bullet points. Respond with text only.`;

interface GuidedImageGenerationConfig {
	apiKey: string;
	basePrompt: string;
	size: GptImageSize;
	quality: GptImageQuality;
	contextLabel: string;
}

const synthesizeCompliantImagePrompt = async (apiKey: string, basePrompt: string, attempt: number): Promise<string> => {
	const messages: LLMMessage[] = [
		{ role: 'system', content: IMAGE_PROMPT_SYSTEM_DIRECTIVE },
		{
			role: 'user',
			content: `Use the following community guidance when rewriting:
${IMAGE_PROMPT_DOC_EXCERPT}

Original request:
${basePrompt}

Return a single, vivid prompt ready for the image model. This is attempt ${attempt} of ${MAX_IMAGE_PROMPT_ATTEMPTS}.`,
		},
	];

	const response = await queryLLM(apiKey, messages, {
		task: 'imagePromptRewrite',
		responseFormat: 'text',
		temperature: 1,
	});

	if (!response.text) {
		throw new Error('No compliant prompt returned');
	}

	return response.text.trim();
};

const generateImageWithPromptGuardrails = async (config: GuidedImageGenerationConfig): Promise<string | undefined> => {
	for (let attempt = 1; attempt <= MAX_IMAGE_PROMPT_ATTEMPTS; attempt++) {
		const useOriginalPrompt = attempt === 1;
		try {
			const promptToUse = useOriginalPrompt
				? config.basePrompt
				: await synthesizeCompliantImagePrompt(config.apiKey, config.basePrompt, attempt);
			const promptLabel = useOriginalPrompt ? 'original prompt' : 'compliant prompt rewrite';
			console.info(`🛡️ [${config.contextLabel}] Attempt ${attempt}/${MAX_IMAGE_PROMPT_ATTEMPTS} using ${promptLabel}.`);
			const imageBase64 = await generateImage(config.apiKey, promptToUse, config.size, config.quality);
			if (imageBase64) {
				return imageBase64;
			}
			console.warn(`🛡️ [${config.contextLabel}] Attempt ${attempt} returned empty data.`);
		} catch (error) {
			console.error(`🛡️ [${config.contextLabel}] Attempt ${attempt} failed:`, error);
		}
	}

	console.warn(
		`⚠️ [${config.contextLabel}] Unable to generate image after ${MAX_IMAGE_PROMPT_ATTEMPTS} attempts. Inform the user and continue.`,
	);
	return undefined;
};

export const normalizeNarrativeStyleBrief = async (apiKey: string, rawBrief: string): Promise<string> => {
	const cleaned = rawBrief?.trim();
	if (!cleaned) {
		throw new Error('Empty narrative style brief');
	}

	const messages: LLMMessage[] = [
		{ role: 'system', content: NARRATIVE_STYLE_SYSTEM_DIRECTIVE },
		{
			role: 'user',
			content: `Player-provided description:\n${cleaned}`,
		},
	];

	const response = await queryLLM(apiKey, messages, {
		task: 'narrativeStyleNormalize',
		responseFormat: 'text',
		temperature: 0.2,
	});

	if (!response.text) {
		throw new Error('No formatted narrative style returned');
	}

	return response.text.trim();
};

/**
 * Processes a step in the narrative style refinement flow.
 * Analyzes the user's description and history, then either asks a clarifying
 * question with options or returns the final consolidated style.
 *
 * @param apiKey - OpenAI API Key.
 * @param initialDescription - The player's initial style description.
 * @param history - Previous Q&A pairs from the refinement flow.
 * @param language - Language for questions and options.
 * @param genre - Optional genre for context.
 * @param universeName - Optional universe name for context.
 * @returns Refinement result with next question or final style.
 */
export const processNarrativeStyleStep = async (
	apiKey: string,
	initialDescription: string,
	history: NarrativeStyleHistoryItem[],
	language: Language,
	genre?: string,
	universeName?: string,
): Promise<NarrativeStyleRefinementResponse> => {
	const prompt = buildNarrativeStyleRefinementPrompt({
		initialDescription,
		history,
		language,
		genre,
		universeName,
	});

	const schemaStr = JSON.stringify(narrativeStyleRefinementSchema, null, 2);

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: `You are a narrative style consultant. Always respond with valid JSON following this schema:\n${schemaStr}`,
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'narrativeStyleStep',
			responseFormat: 'json',
			temperature: 0.3,
		});

		const result = JSON.parse(cleanJsonString(response.text!));

		return {
			isComplete: result.isComplete ?? false,
			question: result.question,
			options: result.options,
			finalStyle: result.finalStyle,
		};
	} catch (error) {
		console.error('[Narrative Style] Refinement step error:', error);
		// On error, mark as complete with the raw description
		return {
			isComplete: true,
			finalStyle: initialDescription,
		};
	}
};

/**
 * Helper to transform stats array to object.
 */
const transformStats = (statsArr: any): Record<string, number> => {
	if (Array.isArray(statsArr)) {
		const statsMap: Record<string, number> = {};
		statsArr.forEach((s: any) => {
			if (s.key && s.value !== undefined) {
				statsMap[s.key] = s.value;
			}
		});
		return statsMap;
	}
	// If it's already an object, pass it through
	if (typeof statsArr === 'object' && statsArr !== null) return statsArr;
	return {};
};

/**
 * Helper to transform relationships array to object.
 */
const transformRelationships = (relArr: any): Record<string, number> => {
	if (Array.isArray(relArr)) {
		const relMap: Record<string, number> = {};
		relArr.forEach((r: any) => {
			if (r.targetId && r.score !== undefined) {
				relMap[r.targetId] = r.score;
			}
		});
		return relMap;
	}
	return relArr || {};
};

/**
 * Transforms NewCharacterData from a message into a proper Character object.
 * Handles inventory transformation from AI response format to Item[].
 */
const transformNewCharacterData = (data: NewCharacterData): Partial<Character> => {
	// Transform inventory: AI might return string[], Item[], or mixed format
	const inventory = data.inventory ? normalizeInventory(data.inventory) : [];

	return {
		id: data.id,
		name: data.name,
		description: data.description,
		locationId: data.locationId,
		state: data.state,
		inventory,
		stats: transformStats(data.stats),
		isPlayer: false,
		relationships: {},
	};
};

/**
 * Transforms the raw JSON from OpenAI into the typed GMResponse structure.
 * Handles:
 * - Normalization of Relationship arrays into Maps and Stats arrays into Objects
 * - Extraction of new characters from dialogue messages (newCharacterData)
 * - Support for both old format (senderName/text) and new format (characterName/dialogue)
 * @param raw - The parsed JSON object from the model.
 * @returns Normalized GMResponse with extracted new characters.
 */
const transformRawResponse = (raw: any): GMResponse => {
	// Initialize stateUpdates if not present
	if (!raw.stateUpdates) {
		raw.stateUpdates = {};
	}
	if (!raw.stateUpdates.newCharacters) {
		raw.stateUpdates.newCharacters = [];
	}

	// Track character IDs to avoid duplicates
	const existingNewCharacterIds = new Set(raw.stateUpdates.newCharacters.map((c: any) => c.id));

	// Process messages and extract new characters from dialogue messages
	if (raw.messages && Array.isArray(raw.messages)) {
		raw.messages = raw.messages.map((msg: any): GMResponseMessage => {
			// Handle old format (senderName/text) - convert to new format
			if (msg.senderName !== undefined && msg.text !== undefined && msg.characterName === undefined) {
				// Old format detected, convert to new format
				if (msg.type === 'dialogue' && msg.senderName !== 'Narrator' && msg.senderName !== 'SYSTEM') {
					return {
						type: 'dialogue',
						characterName: msg.senderName,
						dialogue: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				} else if (msg.type === 'system' || msg.senderName === 'SYSTEM') {
					return {
						type: 'system',
						text: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				} else {
					return {
						type: 'narration',
						text: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				}
			}

			// New format - check for newCharacterData in dialogue messages
			if (msg.type === 'dialogue' && msg.newCharacterData) {
				const charData = msg.newCharacterData;
				// Only add if not already in newCharacters
				if (charData.id && !existingNewCharacterIds.has(charData.id)) {
					const newChar = transformNewCharacterData(charData);
					raw.stateUpdates.newCharacters.push(newChar);
					existingNewCharacterIds.add(charData.id);
				}
			}

			return msg as GMResponseMessage;
		});
	}

	// Transform existing newCharacters from stateUpdates
	if (raw.stateUpdates.newCharacters) {
		raw.stateUpdates.newCharacters = raw.stateUpdates.newCharacters.map((char: any) => {
			char.stats = transformStats(char.stats);
			char.relationships = transformRelationships(char.relationships);
			// Normalize inventory to Item[] format
			if (char.inventory) {
				char.inventory = normalizeInventory(char.inventory);
			}
			return char;
		});
	}

	// Transform updatedCharacters
	if (raw.stateUpdates?.updatedCharacters) {
		raw.stateUpdates.updatedCharacters = raw.stateUpdates.updatedCharacters.map((char: any) => {
			if (char.relationships) char.relationships = transformRelationships(char.relationships);
			if (char.stats) char.stats = transformStats(char.stats);
			// Normalize inventory to Item[] format
			if (char.inventory) {
				char.inventory = normalizeInventory(char.inventory);
			}
			return char;
		});
	}

	return raw as GMResponse;
};

/**
 * Validates the provided API key by making a minimal request.
 * @param apiKey - The OpenAI API Key.
 * @returns True if valid, false otherwise.
 */
export const validateApiKey = async (apiKey: string): Promise<boolean> => {
	return validateOpenAIKey(apiKey);
};

/**
 * Transcribes audio blob to text using Whisper.
 * @param apiKey - OpenAI API Key.
 * @param audioBlob - Raw audio blob.
 * @param language - Expected language hint.
 * @returns Transcribed text string.
 */
export const transcribeAudio = async (apiKey: string, audioBlob: Blob, language: Language): Promise<string> => {
	try {
		const text = await transcribeAudioWithWhisper(apiKey, audioBlob, language);
		return text;
	} catch (error) {
		console.error('Audio Transcription Failed:', error);
		throw error;
	}
};

/**
 * Generates a character avatar through IMAGE_MODEL_CHAIN with dynamic visual style.
 * @param apiKey - OpenAI API Key.
 * @param charName - Name of the character.
 * @param charDesc - Visual description.
 * @param universeContext - Name of the universe for style consistency.
 * @param visualStyle - Optional artistic reference for visual style (e.g., "Studio Ghibli style").
 * @returns Base64 data URI of the generated image or undefined if failed.
 */
export const generateCharacterAvatar = async (
	apiKey: string,
	charName: string,
	charDesc: string,
	universeContext: string,
	visualStyle?: string,
): Promise<string | undefined> => {
	const prompt = buildCharacterAvatarPrompt({
		characterName: charName,
		characterDescription: charDesc,
		universeContext,
		visualStyle,
	});

	const avatarPreset = getImageGenerationPreset('characterAvatar');

	try {
		console.info(`🧑‍🎨 [Avatar] Generating "${charName}" with preset ${avatarPreset.imageSize}...`);
		const rawAvatarBase64 = await generateImageWithPromptGuardrails({
			apiKey,
			basePrompt: prompt,
			size: avatarPreset.imageSize,
			quality: avatarPreset.quality,
			contextLabel: 'Avatar',
		});

		if (!rawAvatarBase64) {
			console.warn(`🧑‍🎨 [Avatar] Unable to craft an image for "${charName}" after guarded attempts.`);
			return undefined;
		}

		const optimizedAvatar = await applyImagePresetToBase64(rawAvatarBase64, 'characterAvatar');
		const dimensions = avatarPreset.targetDimensions
			? `${avatarPreset.targetDimensions.width}x${avatarPreset.targetDimensions.height}`
			: avatarPreset.imageSize;
		console.info(`🧑‍🎨 [Avatar] Generated avatar for "${charName}" (${dimensions}).`);
		return optimizedAvatar;
	} catch (e) {
		console.error('🧑‍🎨 [Avatar] Generation failed:', e);
		return undefined;
	}
};

/**
 * Generates a location background image through IMAGE_MODEL_CHAIN.
 * Creates an immersive, atmospheric scene for the current location.
 *
 * @param apiKey - OpenAI API Key.
 * @param locationName - Name of the location.
 * @param locationDescription - Description of the location.
 * @param universeContext - Name of the universe for style consistency.
 * @param visualStyle - Optional artistic reference for visual style.
 * @returns Base64 data URI of the generated image or undefined if failed.
 */
export const generateLocationBackground = async (
	apiKey: string,
	locationName: string,
	locationDescription: string,
	universeContext: string,
	visualStyle?: string,
): Promise<string | undefined> => {
	const prompt = buildLocationBackgroundPrompt({
		locationName,
		locationDescription,
		universeContext,
		visualStyle,
	});

	const backgroundPreset = getImageGenerationPreset('locationBackground');

	try {
		console.info(`🌆 [Location Background] Generating "${locationName}" with preset ${backgroundPreset.imageSize}...`);
		const backgroundBase64 = await generateImageWithPromptGuardrails({
			apiKey,
			basePrompt: prompt,
			size: backgroundPreset.imageSize,
			quality: backgroundPreset.quality,
			contextLabel: 'Location Background',
		});

		if (!backgroundBase64) {
			console.warn(`🌆 [Location Background] Guarded prompt attempts failed for "${locationName}".`);
			return undefined;
		}

		console.info(`🌆 [Location Background] Generated successfully for "${locationName}".`);
		return applyImagePresetToBase64(backgroundBase64, 'locationBackground');
	} catch (e) {
		console.error('🌆 [Location Background] Generation failed:', e);
		return undefined;
	}
};

/**
 * Default voice for TTS generation.
 * Users can configure their preferred voice in settings.
 * Available voices: alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer, verse
 */
const DEFAULT_TTS_VOICE: TTSVoice = 'onyx';

/**
 * Builds TTS instructions based on voice tone and speaker context.
 * These instructions describe how the speech should be delivered.
 * ATENÇÃO: `POST /audio/speech` do OpenRouter NÃO tem campo `instructions` — o
 * provedor avisa em console.warn e devolve `unsupportedDirectives` quando descarta
 * esta direção. Ver services/providers/openRouter.ts (unsupportedSpeechDirectives).
 *
 * @param voiceTone - The emotional tone (e.g., 'excited', 'sad', 'angry').
 * @param voiceType - Type of speaker for context (narrator, player, npc).
 * @returns Instructions string for the TTS model.
 */
/**
 * Language-specific pronunciation instructions for TTS.
 * These detailed instructions help the TTS model produce more authentic accents.
 */
const languageSpecificInstructions: Partial<Record<Language, string>> = {
	pt: `[Brazilian Portuguese]
You MUST speak in Brazilian Portuguese (Português Brasileiro) with an authentic Brazilian accent.
IMPORTANT accent characteristics:
- Use Brazilian pronunciation, NOT European Portuguese
- Open vowels typical of Brazilian speech (e.g., "porta" with open 'o')
- Soft 's' sounds (not the 'sh' sound of European Portuguese)
- Natural Brazilian rhythm and intonation
- Pronounce final 'e' as 'i' (e.g., "leite" sounds like "leiti")
- Pronounce 'd' and 't' before 'i' as 'dj' and 'tch' (e.g., "dia" as "djia", "time" as "tchimi")
- Use the characteristic Brazilian 'r' sounds
Speak as a native Brazilian from São Paulo or Rio de Janeiro would speak.`,
};

const getLanguageDirective = (language: Language): string => {
	// Check for language-specific detailed instructions first
	if (languageSpecificInstructions[language]) {
		return languageSpecificInstructions[language]!;
	}

	const info = languageInfo[language];
	if (!info) {
		return 'Always speak in English with clear pronunciation.';
	}
	const nativeSuffix = info.nativeName && info.nativeName !== info.name ? ` (${info.nativeName})` : '';
	return `Always speak in ${info.name}${nativeSuffix} with authentic pronunciation.`;
};

const buildTTSInstructions = (
	language: Language,
	voiceTone: string | undefined,
	voiceType: 'narrator' | 'player' | 'npc',
): string => {
	// Base context for each speaker type
	const speakerContexts: Record<string, string> = {
		narrator: 'You are a game narrator telling an interactive story.',
		player: 'You are voicing a player character in an RPG game.',
		npc: 'You are voicing a non-player character in an RPG game.',
	};

	const speakerContext = speakerContexts[voiceType] || speakerContexts.npc;
	const languageDirective = getLanguageDirective(language);
	const baseInstruction = `${speakerContext}\n${languageDirective}`;

	// If no tone specified, return just the speaker context
	if (!voiceTone || voiceTone === 'neutral') {
		return `${baseInstruction}\nSpeak naturally and clearly.`;
	}

	// Detailed tone instructions (ver aviso em buildTTSInstructions)
	const toneInstructions: Record<string, string> = {
		// Positive/Energetic tones
		excited: 'Speak with high energy and enthusiasm. Your voice should convey excitement and anticipation.',
		playful: 'Speak in a light, fun, and playful manner. Add a sense of mischief to your delivery.',
		cheerful: 'Speak with a bright, happy tone. Let joy come through in your voice.',
		enthusiastic: 'Speak with passionate enthusiasm. Show genuine excitement about what you are saying.',
		joyful: 'Speak with pure happiness and delight. Let the joy shine through every word.',

		// Warm/Friendly tones
		warm: 'Speak with warmth and kindness. Your voice should feel comforting and welcoming.',
		friendly: 'Speak in a casual, approachable manner. Be conversational and easygoing.',
		gentle: 'Speak softly and gently. Be tender and careful with your words.',
		kind: 'Speak with genuine kindness and compassion. Show care in your delivery.',
		comforting: 'Speak in a soothing, reassuring way. Your voice should bring comfort.',

		// Calm/Peaceful tones
		calm: 'Speak slowly and calmly. Maintain a peaceful, measured pace.',
		peaceful: 'Speak with tranquility. Your voice should evoke serenity.',
		serene: 'Speak with absolute calm and peace. Be meditative in your delivery.',
		relaxed: 'Speak in a laid-back, unhurried manner. Be completely at ease.',

		// Sad/Melancholic tones
		sad: 'Speak with sadness in your voice. Let sorrow color your words.',
		melancholic: 'Speak with deep melancholy. Your voice should carry a weight of sadness.',
		mournful: 'Speak as if in grief. Let profound sorrow be heard.',
		sorrowful: 'Speak with deep sorrow and regret. Be heavy with emotion.',
		wistful: 'Speak with longing and gentle sadness. Be nostalgic and slightly melancholy.',

		// Dramatic/Mysterious tones
		mysterious: 'Speak with mystery and intrigue. Leave things unspoken, hint at secrets.',
		dramatic: 'Speak with theatrical drama. Emphasize for maximum impact.',
		ominous: 'Speak with dark foreboding. Your voice should carry a warning of danger.',
		foreboding: 'Speak as if something terrible is coming. Create tension and dread.',
		suspenseful: 'Speak to build tension. Keep the listener on edge.',
		cryptic: 'Speak in riddles and hints. Be enigmatic and mysterious.',

		// Authoritative/Serious tones
		serious: 'Speak with gravity and seriousness. This is no laughing matter.',
		solemn: 'Speak with deep solemnity. Be grave and respectful.',
		grave: 'Speak with utmost seriousness. The situation is dire.',
		formal: 'Speak formally and professionally. Maintain proper decorum.',
		commanding: 'Speak with authority and command. Your word is law.',
		confident: 'Speak with unwavering confidence. Show certainty in every word.',

		// Angry/Aggressive tones
		angry: 'Speak with anger in your voice. Let frustration and rage come through.',
		furious: 'Speak with intense fury. You are absolutely livid.',
		hostile: 'Speak with hostility and aggression. Be confrontational.',
		aggressive: 'Speak aggressively. Be forceful and intimidating.',
		bitter: 'Speak with bitterness and resentment. Let old wounds show.',

		// Fear/Anxiety tones
		fearful: 'Speak with fear in your voice. You are scared and it shows.',
		anxious: 'Speak with anxiety and worry. You are nervous and unsettled.',
		nervous: 'Speak nervously. Your voice should tremble slightly with unease.',
		worried: 'Speak with concern and worry. Something troubles you deeply.',
		terrified: 'Speak with absolute terror. You are paralyzed with fear.',
		panicked: 'Speak in a panic. You are losing control to fear.',

		// Urgent/Intense tones
		urgent: 'Speak with urgency. Time is running out, this is critical.',
		intense: 'Speak with fierce intensity. Every word matters.',
		desperate: 'Speak with desperation. You are at the end of your rope.',

		// Sarcastic/Mocking tones
		sarcastic: 'Speak with obvious sarcasm. Your words say one thing, your tone another.',
		mocking: 'Speak in a mocking, derisive way. You are making fun of something.',
		sardonic: 'Speak with dark, cynical humor. Be bitterly sarcastic.',
		ironic: 'Speak with irony. There is a disconnect between words and meaning.',

		// Special speaking styles
		whispering: 'Speak in a quiet whisper. As if sharing a secret.',
		shouting: 'Speak loudly and forcefully. You need to be heard!',
		muttering: 'Speak in a low mutter. Almost to yourself, barely audible.',
		booming: 'Speak with a deep, booming voice. Fill the room with your presence.',

		// Threatening/Menacing tones
		threatening: 'Speak with menace and threat. Make them fear what comes next.',
		menacing: 'Speak in a menacing way. You are dangerous and they should know it.',
		sinister: 'Speak with sinister intent. There is evil in your words.',
		intimidating: 'Speak to intimidate. Make them feel small and afraid.',

		// Cold/Detached tones
		cold: 'Speak coldly, without warmth. Be emotionally distant.',
		detached: 'Speak with complete detachment. You feel nothing.',
		aloof: 'Speak in an aloof, distant manner. You are above this.',
		indifferent: 'Speak with indifference. You simply do not care.',

		// Confused/Uncertain tones
		confused: 'Speak with confusion. You do not understand what is happening.',
		uncertain: 'Speak with uncertainty. You are not sure about anything.',
		hesitant: 'Speak hesitantly. You are unsure if you should say this.',
		doubtful: 'Speak with doubt. You question what you are saying.',

		// Curious/Inquisitive tones
		curious: 'Speak with curiosity. You want to know more.',
		inquisitive: 'Speak inquisitively. You are asking questions with your tone.',
		wondering: 'Speak with wonder and amazement. This is fascinating.',
	};

	const normalizedTone = voiceTone.toLowerCase().trim();
	const toneInstruction = toneInstructions[normalizedTone];

	if (toneInstruction) {
		return `${baseInstruction}\n${toneInstruction}`;
	}

	// For unknown tones, create a generic instruction
	return `${baseInstruction}\nTone: Speak in a ${normalizedTone} manner. Convey the emotion of "${normalizedTone}" in your delivery.`;
};

/**
 * Gera fala (TTS) percorrendo `SPEECH_MODEL_CHAIN` no OpenRouter.
 *
 * `useTone` NÃO troca de modelo — a cadeia é a mesma nos dois casos. `gpt-4o-mini-tts`
 * e `tts-1`, que este comentário citava, não existem mais em lugar nenhum do app.
 * O que `useTone` faz hoje: com ele ligado, a direção de tom é MONTADA e enviada
 * ao provedor, que a devolve em `SpeechResponse.unsupportedDirectives` porque
 * `POST /audio/speech` não tem campo `instructions`. Ou seja, a direção é
 * registrada e não aplicada — ver `unsupportedSpeechDirectives` em
 * `services/providers/openRouter.ts`.
 *
 * @param apiKey - Chave do OpenRouter.
 * @param text - Texto a falar.
 * @param voiceType - Quem fala (narrator, player, npc).
 * @param voiceTone - Tom emocional pedido (ex.: 'excited', 'sad', 'angry').
 * @param voice - Voz específica. Ausente = `DEFAULT_TTS_VOICE`.
 * @param useTone - Se monta e envia a direção de tom (padrão true).
 * @param language - Idioma do áudio (padrão 'en').
 * @returns MP3 em base64, ou undefined se falhou.
 */
export const generateSpeech = async (
	apiKey: string,
	text: string,
	voiceType: 'narrator' | 'player' | 'npc' = 'npc',
	voiceTone?: string,
	voice?: TTSVoice,
	useTone: boolean = true,
	language: Language = 'en',
): Promise<string | undefined> => {
	const selectedVoice = voice || DEFAULT_TTS_VOICE;

	// Only build tone instructions if useTone is enabled (language directive is embedded inside)
	const instructions = useTone ? buildTTSInstructions(language, voiceTone, voiceType) : undefined;

	console.log(
		`[TTS] Generating speech - type: ${voiceType}, tone requested: ${
			useTone ? voiceTone || 'neutral' : 'disabled'
		} (não aplicado — a rota /audio/speech não tem campo de tom), voice: ${selectedVoice}, language: ${language}`,
	);

	try {
		const base64Audio = await generateSpeechWithTTS(apiKey, text, selectedVoice, instructions, useTone);
		return base64Audio;
	} catch (e) {
		console.error('TTS Generation Failed:', e);
		return undefined;
	}
};

/**
 * Result of processing a player message
 */
export interface ProcessedPlayerMessage {
	text: string;
	voiceTone: string;
}

/**
 * Processes the player's raw input and rewrites it to match the character's voice and universe style.
 * This transforms casual user input into contextually appropriate character dialogue.
 * Also determines the emotional tone for text-to-speech.
 * @param apiKey - API Key.
 * @param rawInput - The original text typed by the user.
 * @param gameState - Current game state for context.
 * @param language - Target language.
 * @returns Object with processed text and voice tone for TTS.
 */
export const processPlayerMessage = async (
	apiKey: string,
	rawInput: string,
	gameState: GameState,
	language: Language,
): Promise<ProcessedPlayerMessage> => {
	const systemPrompt = buildPlayerMessageProcessingPrompt({
		gameState,
		rawInput,
		language,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemPrompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.playerMessageProcessing, // adaptação de mensagem + tom de voz
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback to original if LLM fails
			return { text: rawInput, voiceTone: 'neutral' };
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Clean up the text (remove quotes if LLM wrapped it)
		let processedText = (parsed.text || rawInput).trim();
		if (processedText.startsWith('"') && processedText.endsWith('"')) {
			processedText = processedText.slice(1, -1);
		}
		if (processedText.startsWith("'") && processedText.endsWith("'")) {
			processedText = processedText.slice(1, -1);
		}

		return {
			text: processedText,
			voiceTone: parsed.voiceTone || 'neutral',
		};
	} catch (error) {
		console.error('Player message processing failed:', error);
		// Return original on error to not block the game
		return { text: rawInput, voiceTone: 'neutral' };
	}
};

/**
 * A single segment of processed player input
 */
export interface ProcessedSegment {
	/** Type of segment: action (narrated) or speech (dialogue) */
	type: 'action' | 'speech';
	/** The original text from this segment */
	originalText: string;
	/** The transformed text:
	 * - Actions: third-person narrative
	 * - Speech: adapted to character voice
	 */
	processedText: string;
}

/**
 * Result of classifying and processing player input
 */
export interface ClassifiedPlayerInput {
	/** Array of separated segments (actions and speeches) */
	segments: ProcessedSegment[];
	/** Whether the input contained multiple segments */
	hasMultipleSegments: boolean;

	// Legacy fields for backwards compatibility
	/** @deprecated Use segments[0].type instead */
	type: 'action' | 'speech';
	/** @deprecated Use segments.map(s => s.processedText).join(' ') instead */
	processedText: string;
	/** Whether any text was modified */
	wasProcessed: boolean;
}

/**
 * Helper to clean text (remove surrounding quotes)
 */
const cleanSegmentText = (text: string): string => {
	let cleaned = text.trim();
	if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
		cleaned = cleaned.slice(1, -1);
	}
	if (cleaned.startsWith("'") && cleaned.endsWith("'")) {
		cleaned = cleaned.slice(1, -1);
	}
	return cleaned;
};

/**
 * Separates and transforms player input into distinct ACTION and SPEECH segments.
 * Uses GPT-4.1-nano for fast, cheap classification.
 *
 * - ACTIONS: Transformed into third-person narrative
 * - SPEECH: Adapted to character voice and universe style
 *
 * When input contains both (e.g., "I look at the guard and say 'Hello'"),
 * it returns multiple segments in order:
 * 1. ACTION: "His gaze turns to the guard"
 * 2. SPEECH: "Good evening, sir"
 *
 * @param apiKey - OpenAI API Key.
 * @param rawInput - The original text from the player.
 * @param gameState - Current game state for context.
 * @param language - Target language.
 * @returns Classified and processed segments.
 */
export const classifyAndProcessPlayerInput = async (
	apiKey: string,
	rawInput: string,
	gameState: GameState,
	language: Language,
): Promise<ClassifiedPlayerInput> => {
	const systemPrompt = buildTextClassificationPrompt({
		gameState,
		rawInput,
		language,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemPrompt,
		},
	];

	// Default fallback segment
	const fallbackSegment: ProcessedSegment = {
		type: 'action',
		originalText: rawInput,
		processedText: rawInput,
	};

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.textClassification, // classificação rápida
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback: treat as single action segment
			return {
				segments: [fallbackSegment],
				hasMultipleSegments: false,
				type: 'action',
				processedText: rawInput,
				wasProcessed: false,
			};
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Handle new format with segments array
		if (parsed.segments && Array.isArray(parsed.segments) && parsed.segments.length > 0) {
			const segments: ProcessedSegment[] = parsed.segments.map((seg: any) => ({
				type: seg.type || 'action',
				originalText: cleanSegmentText(seg.originalText || ''),
				processedText: cleanSegmentText(seg.processedText || seg.originalText || ''),
			}));

			// Build legacy fields from first segment
			const firstSegment = segments[0];
			const allProcessedText = segments.map((s) => s.processedText).join(' ');

			console.log(`[Text Classification] Segments: ${segments.length}, Types: ${segments.map((s) => s.type).join(' → ')}`);
			if (segments.length > 1) {
				console.log(`[Text Classification] Multi-segment input detected`);
				segments.forEach((seg, i) => {
					console.log(`  [${i + 1}] ${seg.type.toUpperCase()}: "${seg.processedText.substring(0, 50)}..."`);
				});
			}

			return {
				segments,
				hasMultipleSegments: segments.length > 1,
				// Legacy fields
				type: firstSegment.type,
				processedText: allProcessedText,
				wasProcessed: true,
			};
		}

		// Handle legacy format (single type/processedText)
		if (parsed.type && parsed.processedText) {
			const processedText = cleanSegmentText(parsed.processedText);
			const segment: ProcessedSegment = {
				type: parsed.type,
				originalText: rawInput,
				processedText,
			};

			console.log(`[Text Classification] Legacy format - Type: ${parsed.type}`);

			return {
				segments: [segment],
				hasMultipleSegments: false,
				type: parsed.type,
				processedText,
				wasProcessed: parsed.shouldProcess || false,
			};
		}

		// Fallback if parsing fails
		return {
			segments: [fallbackSegment],
			hasMultipleSegments: false,
			type: 'action',
			processedText: rawInput,
			wasProcessed: false,
		};
	} catch (error) {
		console.error('Text classification failed:', error);
		// Return original on error to not block the game
		return {
			segments: [fallbackSegment],
			hasMultipleSegments: false,
			type: 'action',
			processedText: rawInput,
			wasProcessed: false,
		};
	}
};

/**
 * Main game loop function. Sends state + input to LLM and returns updates.
 * @param apiKey - API Key.
 * @param input - Player text input.
 * @param gameState - Current game state object.
 * @param language - Target language.
 * @param fateResult - Optional fate result from probability roll (good/bad/neutral event).
 * @param useTone - Whether to request voice tone in the response (default true).
 * @returns Parsed and transformed GMResponse.
 */
export const generateGameTurn = async (
	apiKey: string,
	input: string,
	gameState: GameState,
	language: Language,
	fateResult?: FateResult,
	useTone: boolean = true,
): Promise<GMResponse> => {
	const runtimeNarrative = resolveNarrativeSettings(gameState);
	const configNarrativeMode: NarrativeStyleMode = runtimeNarrative.mode;
	const customStyle = configNarrativeMode === 'custom' ? runtimeNarrative.customStyle?.trim() : undefined;
	const genreForPrompt = configNarrativeMode === 'custom' ? undefined : runtimeNarrative.genre;

	const systemInstruction = buildGameMasterPrompt({
		gameState,
		playerInput: input,
		language,
		fateResult,
		useTone,
		genre: genreForPrompt,
		narrativeStyleMode: configNarrativeMode,
		customNarrativeStyle: customStyle,
	});
	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		gmResponseSchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemInstruction + schemaInstruction,
		},
		{
			role: 'user',
			content: `History (Context): ${JSON.stringify(getRecentMessagesForPrompt(gameState.messages))}`,
		},
		{
			role: 'user',
			content: `Player Action: "${input}"`,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.gameMaster, // loop principal do jogo
			responseFormat: 'json',
		});

		if (!response.text) throw new Error('No response from AI');

		const raw = JSON.parse(cleanJsonString(response.text));
		const result = transformRawResponse(raw);

		return result;
	} catch (error) {
		console.error('OpenAI Error:', error);
		throw error;
	}
};

/**
 * Generates a comprehensive narrative context for a new universe.
 * This context includes communication styles, slang, currency, culture, and more.
 * Called once during universe creation to establish the narrative foundation.
 *
 * @param apiKey - OpenAI API Key.
 * @param universeName - Name of the universe (e.g., "Star Wars", "Middle Earth").
 * @param universeType - Type of universe ('original' or 'existing').
 * @param language - Target language for the context.
 * @returns The generated universe context as a string.
 */
export const generateUniverseContext = async (
	apiKey: string,
	universeName: string,
	universeType: 'original' | 'existing',
	language: Language,
	options?: {
		genre?: NarrativeGenre;
		narrativeStyleMode?: NarrativeStyleMode;
		customNarrativeStyle?: string;
	},
): Promise<string> => {
	const prompt = buildUniverseContextPrompt({
		universeName,
		universeType,
		language,
		genre: options?.genre,
		narrativeStyleMode: options?.narrativeStyleMode,
		customNarrativeStyle: options?.customNarrativeStyle,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a master world-builder and narrative designer. Your task is to create comprehensive, detailed universe context documents that will serve as the foundation for all storytelling in this world. Be thorough, creative, and authentic to the universe.',
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		console.log(`[Universe Context] Generating comprehensive context for "${universeName}" (${universeType})...`);

		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.universeContext, // geração de contexto complexo
			responseFormat: 'text', // Plain text response, not JSON
			maxTokens: 8000, // Allow for extensive context generation
		});

		if (!response.text) {
			throw new Error('No universe context generated');
		}

		console.log(`[Universe Context] Generated ${response.text.length} characters of context`);

		return response.text;
	} catch (error) {
		console.error('Universe Context Generation Failed:', error);
		// Return a minimal fallback context
		return `Universe: ${universeName}\nType: ${universeType}\n\nContext generation failed. Using minimal context.`;
	}
};

/**
 * Parameters for generating theme colors.
 */
export interface GenerateThemeColorsParams {
	/** Name of the universe */
	universeName: string;
	/** Type of universe */
	universeType: 'original' | 'existing';
	/** Narrative genre (optional) */
	genre?: NarrativeGenre;
	/** Visual style reference (optional) */
	visualStyle?: string;
	/** User's custom considerations for color generation (optional) */
	userConsiderations?: string;
	/** Language for the response */
	language: Language;
}

/**
 * Generates a theme color palette and font based on the universe context.
 * Uses AI to create an atmospheric palette and select a matching font.
 *
 * @param apiKey - API Key.
 * @param params - Parameters for color/font generation.
 * @returns ThemeColors object with the generated palette and font, or defaults on error.
 */
export const generateThemeColors = async (apiKey: string, params: GenerateThemeColorsParams): Promise<ThemeColors> => {
	const prompt = buildThemeColorsPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		themeColorsSchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				"You are a UI/UX designer specializing in atmospheric color palettes and typography for games. Generate colors and select a font that evoke the universe's mood while maintaining readability. Always respond with valid JSON.",
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme] Generating palette and font for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.themeColors,
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme] No response, using defaults');
			return DEFAULT_THEME_COLORS;
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate that all required color fields are present and are valid hex colors
		const hexPattern = /^#[0-9A-Fa-f]{6}$/;
		const requiredColorFields = [
			'background',
			'backgroundSecondary',
			'backgroundAccent',
			'text',
			'textSecondary',
			'textAccent',
			'border',
			'borderStrong',
			'buttonPrimary',
			'buttonPrimaryText',
			'buttonSecondary',
			'buttonSecondaryText',
			'success',
			'warning',
			'danger',
			'shadow',
		];

		const validatedTheme: any = { ...DEFAULT_THEME_COLORS };

		for (const field of requiredColorFields) {
			if (parsed[field] && hexPattern.test(parsed[field])) {
				validatedTheme[field] = parsed[field];
			} else {
				console.warn(`[Theme] Invalid or missing color field "${field}", using default`);
			}
		}

		// Validate fontFamily - must be one of the available fonts
		if (parsed.fontFamily) {
			const fontExists = getFontByFamily(parsed.fontFamily);
			if (fontExists) {
				validatedTheme.fontFamily = parsed.fontFamily;
				console.log(`[Theme] Selected font: ${parsed.fontFamily}`);
			} else {
				console.warn(`[Theme] Invalid font "${parsed.fontFamily}", using default (${DEFAULT_FONT_FAMILY})`);
				validatedTheme.fontFamily = DEFAULT_FONT_FAMILY;
			}
		} else {
			console.warn(`[Theme] No font specified, using default (${DEFAULT_FONT_FAMILY})`);
			validatedTheme.fontFamily = DEFAULT_FONT_FAMILY;
		}

		console.log('[Theme] Generated palette and font successfully');
		return validatedTheme as ThemeColors;
	} catch (error) {
		console.error('[Theme] Generation failed:', error);
		return DEFAULT_THEME_COLORS;
	}
};

/**
 * Generates ONLY the color palette (without changing the font).
 * Use this when you want to regenerate colors independently of font.
 */
export const generateColorsOnly = async (
	apiKey: string,
	params: GenerateThemeColorsParams,
): Promise<Partial<ThemeColors>> => {
	const prompt = buildColorsOnlyPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		colorsOnlySchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a UI/UX designer specializing in atmospheric color palettes for games. Generate colors that evoke the universe\'s mood while maintaining readability. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme Colors Only] Generating palette for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'colorsOnly',
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme Colors Only] No response, returning empty');
			return {};
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate all hex colors
		const hexPattern = /^#[0-9A-Fa-f]{6}$/;
		const requiredColorFields = [
			'background', 'backgroundSecondary', 'backgroundAccent',
			'text', 'textSecondary', 'textAccent',
			'border', 'borderStrong',
			'buttonPrimary', 'buttonPrimaryText', 'buttonSecondary', 'buttonSecondaryText',
			'success', 'warning', 'danger', 'shadow',
		];

		const validatedColors: Partial<ThemeColors> = {};

		for (const field of requiredColorFields) {
			if (parsed[field] && hexPattern.test(parsed[field])) {
				(validatedColors as any)[field] = parsed[field];
			}
		}

		console.log('[Theme Colors Only] Generated colors successfully');
		return validatedColors;
	} catch (error) {
		console.error('[Theme Colors Only] Generation failed:', error);
		return {};
	}
};

/**
 * Generates ONLY the font selection (without changing colors).
 * Use this when you want to change the font independently of colors.
 */
export const generateFontOnly = async (
	apiKey: string,
	params: GenerateThemeColorsParams,
): Promise<string | null> => {
	const prompt = buildFontOnlyPrompt({
		universeName: params.universeName,
		universeType: params.universeType,
		genre: params.genre,
		visualStyle: params.visualStyle,
		userConsiderations: params.userConsiderations,
		language: params.language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		fontOnlySchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a typography expert specializing in selecting fonts for games. Select a font that matches the universe\'s aesthetic. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		console.log(`[Theme Font Only] Selecting font for "${params.universeName}"...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'fontOnly',
			responseFormat: 'json',
		});

		if (!response.text) {
			console.warn('[Theme Font Only] No response, returning null');
			return null;
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Validate fontFamily
		if (parsed.fontFamily) {
			const fontExists = getFontByFamily(parsed.fontFamily);
			if (fontExists) {
				console.log(`[Theme Font Only] Selected font: ${parsed.fontFamily}`);
				return parsed.fontFamily;
			} else {
				console.warn(`[Theme Font Only] Invalid font "${parsed.fontFamily}"`);
				return null;
			}
		}

		return null;
	} catch (error) {
		console.error('[Theme Font Only] Generation failed:', error);
		return null;
	}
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
): Promise<StoryInitializationResult> => {
	const storyStyleMode: NarrativeStyleMode = config.narrativeStyleMode ?? 'auto';
	const customNarrativeStyle = storyStyleMode === 'custom' ? config.customNarrativeStyle?.trim() : undefined;
	const genreForUniverse = storyStyleMode === 'custom' ? undefined : config.genre;

	const pipelinePromise = runStoryInitializationPipeline({
		apiKey,
		config,
		language,
		enableGridSeed: config.combatStyle === 'tactical',
		generateAvatar: async ({ name, description }) => {
			try {
				return await generateCharacterAvatar(
					apiKey,
					name,
					description || config.playerDesc,
					config.universeName,
					config.visualStyle,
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
		},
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



/**
 * Generates 5 contextual action options with probability data based on the current game state.
 * Each option has a chance of triggering a good or bad event.
 * @param apiKey - API Key.
 * @param gameState - Current game state with messages and characters.
 * @param language - Target language.
 * @returns Array of 5 ActionOption objects with probabilities.
 */
export const generateActionOptions = async (
	apiKey: string,
	gameState: GameState,
	language: Language,
): Promise<ActionOption[]> => {
	const contextPrompt = buildActionOptionsPrompt({ gameState, language });

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You generate RPG action options with risk/reward probabilities. Always respond with valid JSON containing exactly 5 options with probability data.',
		},
		{
			role: 'user',
			content: contextPrompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.actionOptions, // sugestões de ação do turno
			responseFormat: 'json',
		});

		const parsed = JSON.parse(cleanJsonString(response.text!));

		if (Array.isArray(parsed.options) && parsed.options.length >= 5) {
			return parsed.options.slice(0, 5).map((opt: any) => ({
				text: opt.text || opt,
				goodChance: Math.min(50, Math.max(0, opt.goodChance || 0)),
				badChance: Math.min(50, Math.max(0, opt.badChance || 0)),
				goodHint: opt.goodHint || '',
				badHint: opt.badHint || '',
			}));
		}

		// Fallback generic options
		return getDefaultOptions(language);
	} catch (error) {
		console.error('Action Options Generation Failed:', error);
		return getDefaultOptions(language);
	}
};

/**
 * Rolls the fate dice based on the action's probabilities.
 * @param option - The selected action option with probabilities.
 * @returns FateResult indicating what kind of event occurred.
 */
export const rollFate = (option: ActionOption): FateResult => {
	const roll = Math.random() * 100;

	// Check for bad event first (within bad chance range)
	if (roll < option.badChance) {
		return {
			type: 'bad',
			hint: option.badHint,
		};
	}

	// Check for good event (within good chance range, after bad range)
	if (roll < option.badChance + option.goodChance) {
		return {
			type: 'good',
			hint: option.goodHint,
		};
	}

	// Neutral outcome
	return {
		type: 'neutral',
	};
};

/**
 * Result of analyzing a custom action's success/failure chances.
 */
export interface CustomActionAnalysisResult {
	/** Probabilidade de evento positivo (0-50%) */
	goodChance: number;
	/** Probabilidade de evento negativo (0-50%) */
	badChance: number;
	/** Descrição breve do potencial benefício */
	goodHint: string;
	/** Descrição breve do potencial prejuízo */
	badHint: string;
	/** Breve explicação do porquê das taxas atribuídas */
	reasoning: string;
}

/**
 * Analyzes a custom action typed by the player and calculates success/failure probabilities.
 * Uses GPT-4.1-mini with temperature 0 for deterministic, consistent results.
 * This prevents players from gaming the system by retrying until they get favorable odds.
 *
 * The analysis considers:
 * - Action complexity and difficulty
 * - Current game context (location, character state, inventory)
 * - Heavy context (missions, problems, concerns)
 * - Recent events and narrative flow
 *
 * @param apiKey - OpenAI API Key.
 * @param customAction - The custom action text typed by the player.
 * @param gameState - Current game state for context.
 * @param language - Target language for hints.
 * @returns Analysis result with probabilities and hints.
 */
export const analyzeCustomAction = async (
	apiKey: string,
	customAction: string,
	gameState: GameState,
	language: Language,
): Promise<CustomActionAnalysisResult> => {
	const prompt = buildCustomActionAnalysisPrompt({
		gameState,
		customAction,
		language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		customActionAnalysisSchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a game master analyzing custom player actions. Your analysis must be DETERMINISTIC - the same action in the same context should ALWAYS yield identical probabilities. Be fair but consider action complexity, feasibility, and context. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		// Temperatura vem do registry (customActionAnalysis = 0) para resultado determinístico
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.customActionAnalysis,
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback to moderate default values
			return {
				goodChance: 15,
				badChance: 15,
				goodHint: '',
				badHint: '',
				reasoning: 'Unable to analyze action',
			};
		}

		const parsed: CustomActionAnalysisResponse = JSON.parse(cleanJsonString(response.text));

		return {
			goodChance: Math.min(50, Math.max(0, parsed.goodChance || 15)),
			badChance: Math.min(50, Math.max(0, parsed.badChance || 15)),
			goodHint: parsed.goodHint || '',
			badHint: parsed.badHint || '',
			reasoning: parsed.reasoning || '',
		};
	} catch (error) {
		console.error('Custom Action Analysis Failed:', error);
		// Return moderate default values on error
		return {
			goodChance: 15,
			badChance: 15,
			goodHint: '',
			badHint: '',
			reasoning: 'Analysis failed, using default values',
		};
	}
};

/**
 * Returns default action options as fallback with neutral probabilities.
 */
const getDefaultOptions = (language: Language): ActionOption[] => {
	const defaults: Record<Language, string[]> = {
		en: ['Look around', 'Talk to someone', 'Move forward', 'Check inventory', 'Wait and observe'],
		pt: ['Olhar ao redor', 'Falar com alguém', 'Seguir em frente', 'Verificar inventário', 'Esperar e observar'],
		es: ['Mirar alrededor', 'Hablar con alguien', 'Avanzar', 'Revisar inventario', 'Esperar y observar'],
	};
	const texts = defaults[language] || defaults.en;
	return texts.map((text) => ({
		text,
		goodChance: 10,
		badChance: 5,
		goodHint: '',
		badHint: '',
	}));
};

/**
 * Response type for heavy context update.
 */
export interface HeavyContextUpdateResult {
	shouldUpdate: boolean;
	newContext?: HeavyContext;
}

/**
 * Analyzes recent game events and determines if the heavy context needs updating.
 * This function should be called after each game turn to maintain narrative continuity.
 *
 * @param apiKey - API Key.
 * @param gameState - Current game state (including current heavy context).
 * @param recentResponse - The GM's response from the action that just happened.
 * @param language - Target language.
 * @returns Object indicating whether to update and the new context if applicable.
 */
export const updateHeavyContext = async (
	apiKey: string,
	gameState: GameState,
	recentResponse: GMResponse,
	language: Language,
): Promise<HeavyContextUpdateResult> => {
	const messagesForContext = (recentResponse.messages || []).map((msg: GMResponseMessage) => {
		if (msg.type === 'dialogue') {
			return {
				senderName: msg.characterName || 'Unknown NPC',
				text: msg.dialogue || msg.text || '',
				type: 'dialogue',
			};
		}

		if (msg.type === 'system') {
			return {
				senderName: 'SYSTEM',
				text: msg.text || '',
				type: 'system',
			};
		}

		return {
			senderName: 'Narrator',
			text: msg.text || '',
			type: 'narration',
		};
	});

	const prompt = buildHeavyContextPrompt({
		gameState,
		recentResponse: {
			messages: messagesForContext,
			eventLog: recentResponse.stateUpdates.eventLog,
		},
		language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		heavyContextSchema,
		null,
		2,
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a narrative context analyzer. Analyze recent story events and determine if the persistent context needs updating. Be conservative - only update when meaningful changes occur. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.heavyContext, // análise de contexto
			responseFormat: 'json',
		});

		if (!response.text) {
			return { shouldUpdate: false };
		}

		const parsed: HeavyContextResponse = JSON.parse(cleanJsonString(response.text));

		if (!parsed.shouldUpdate || !parsed.changes) {
			return { shouldUpdate: false };
		}

		const sanitizeList = (list?: string[]): string[] => {
			if (!Array.isArray(list)) return [];
			const seen = new Set<string>();
			const result: string[] = [];
			for (const entry of list) {
				const value = (entry || '').trim();
				if (!value) continue;
				const key = value.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				result.push(value);
				if (result.length === 5) break;
			}
			return result;
		};

		const currentContext = gameState.heavyContext || {};
		const nextContext: HeavyContext = {
			mainMission: currentContext.mainMission?.trim() || undefined,
			currentMission: currentContext.currentMission?.trim() || undefined,
			activeProblems: sanitizeList(currentContext.activeProblems),
			currentConcerns: sanitizeList(currentContext.currentConcerns),
			importantNotes: sanitizeList(currentContext.importantNotes),
		};

		const applyFieldChange = (field: 'mainMission' | 'currentMission', change?: HeavyContextFieldChange): boolean => {
			if (!change) return false;
			if (change.action === 'set') {
				const value = (change.value || '').trim();
				if (!value) return false;
				if (nextContext[field] !== value) {
					nextContext[field] = value;
					return true;
				}
				return false;
			}
			if (change.action === 'clear') {
				if (nextContext[field] !== undefined) {
					nextContext[field] = undefined;
					return true;
				}
			}
			return false;
		};

		const applyListChanges = (
			field: 'activeProblems' | 'currentConcerns' | 'importantNotes',
			changes?: HeavyContextListChange[],
		): boolean => {
			if (!Array.isArray(changes) || changes.length === 0) return false;
			let updated = [...(nextContext[field] || [])];
			let mutated = false;

			changes.forEach((change) => {
				const value = (change.value || '').trim();
				if (!value) return;
				const normalized = value.toLowerCase();

				if (change.action === 'add') {
					if (!updated.some((entry) => entry.toLowerCase() === normalized)) {
						updated.push(value);
						mutated = true;
					}
				} else if (change.action === 'remove') {
					const lengthBefore = updated.length;
					updated = updated.filter((entry) => entry.toLowerCase() !== normalized);
					if (updated.length !== lengthBefore) {
						mutated = true;
					}
				}
			});

			if (mutated) {
				updated = sanitizeList(updated);
				nextContext[field] = updated;
			}

			return mutated;
		};

		let mutated = false;
		mutated = applyFieldChange('mainMission', parsed.changes.mainMission) || mutated;
		mutated = applyFieldChange('currentMission', parsed.changes.currentMission) || mutated;
		mutated = applyListChanges('activeProblems', parsed.changes.activeProblems) || mutated;
		mutated = applyListChanges('currentConcerns', parsed.changes.currentConcerns) || mutated;
		mutated = applyListChanges('importantNotes', parsed.changes.importantNotes) || mutated;

		if (!mutated) {
			return { shouldUpdate: false };
		}

		nextContext.lastUpdated = Date.now();

		return {
			shouldUpdate: true,
			newContext: nextContext,
		};
	} catch (error) {
		console.error('Heavy Context Update Failed:', error);
		// On error, don't update - maintain current context
		return { shouldUpdate: false };
	}
};

/**
 * Handles the collaborative onboarding process.
 * @param apiKey - API Key.
 * @param history - Array of previous Q&A.
 * @param universeType - 'original' or 'existing'.
 * @param language - Language.
 * @returns Next question step configuration.
 */
export const processOnboardingStep = async (
	apiKey: string,
	history: { question: string; answer: string }[],
	universeType: 'original' | 'existing',
	language: Language,
): Promise<any> => {
	const prompt = buildOnboardingPrompt({ history, universeType, language });

	const onboardingSchemaStr = JSON.stringify(onboardingSchema, null, 2);

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: `You are an RPG world builder assistant. Always respond with valid JSON following this schema:\n${onboardingSchemaStr}`,
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.onboarding, // entrevista de criação
			responseFormat: 'json',
		});

		return JSON.parse(cleanJsonString(response.text!));
	} catch (error) {
		console.error('Onboarding Error:', error);
		throw error;
	}
};

/**
 * Result of updating the grid map positions.
 */
export interface GridUpdateResult {
	/** Whether the grid was updated */
	updated: boolean;
	/** The new grid snapshot if updated */
	snapshot?: GridSnapshot;
}

/**
 * Updates character positions on the 10x10 grid map based on recent game events.
 * This should be called after each action to track character movement.
 *
 * @param apiKey - OpenAI API Key.
 * @param gameState - Current game state.
 * @param recentResponse - The GM response from the action that just happened.
 * @param language - Target language.
 * @param currentMessageNumber - The current message/page number for the snapshot.
 * @returns Result indicating if update occurred and the new snapshot.
 */
export const updateGridPositions = async (
	apiKey: string,
	gameState: GameState,
	recentResponse: GMResponse,
	language: Language,
	currentMessageNumber: number,
): Promise<GridUpdateResult> => {
	// Get current grid positions and elements from most recent snapshot
	const latestSnapshot =
		gameState.gridSnapshots && gameState.gridSnapshots.length > 0
			? gameState.gridSnapshots[gameState.gridSnapshots.length - 1]
			: undefined;
	const currentGridPositions = latestSnapshot?.characterPositions;
	const currentElements = latestSnapshot?.elements;

	const charactersAtLocation: Character[] = Object.values(gameState.characters).filter(
		(c) => c.locationId === gameState.currentLocationId,
	);
	const playerCharacter = gameState.characters[gameState.playerCharacterId];
	if (playerCharacter && !charactersAtLocation.some((c) => c.id === playerCharacter.id)) {
		charactersAtLocation.push(playerCharacter);
	}
	const charactersAtLocationSet = new Set(charactersAtLocation.map((c) => c.id));

	const clampCoordinate = (value?: number): number => {
		if (typeof value !== 'number' || Number.isNaN(value)) return 0;
		return Math.max(0, Math.min(9, Math.round(value)));
	};

	const getPositionKey = (position: GridPosition): string => `${position.x},${position.y}`;

	const findNearestAvailablePosition = (origin: GridPosition, occupied: Set<string>): GridPosition => {
		let fallback: GridPosition = origin;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (let y = 0; y < 10; y++) {
			for (let x = 0; x < 10; x++) {
				const key = `${x},${y}`;
				if (occupied.has(key)) {
					continue;
				}
				const distance = Math.abs(x - origin.x) + Math.abs(y - origin.y);
				if (distance < bestDistance) {
					bestDistance = distance;
					fallback = { x, y };
					if (distance === 0) {
						return fallback;
					}
				}
			}
		}
		return fallback;
	};

	// Format messages for the prompt
	const messagesForContext = (recentResponse.messages || []).map((msg: GMResponseMessage) => {
		if (msg.type === 'dialogue') {
			return {
				type: 'dialogue' as const,
				characterName: msg.characterName || 'Unknown NPC',
				dialogue: msg.dialogue || msg.text || '',
			};
		}
		if (msg.type === 'system') {
			return {
				type: 'system' as const,
				text: msg.text || '',
			};
		}
		return {
			type: 'narration' as const,
			text: msg.text || '',
		};
	});

	const prompt = buildGridUpdatePrompt({
		gameState,
		recentMessages: messagesForContext as GMResponseMessage[],
		eventLog: recentResponse.stateUpdates.eventLog,
		currentGridPositions,
		currentElements,
		language,
	});

	const schemaInstruction = `

You MUST respond with a valid JSON object following this exact schema:
${JSON.stringify(gridUpdateSchema, null, 2)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a spatial positioning analyzer for an RPG game. Analyze character movements and determine grid positions. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: MODEL_CONFIG.gridUpdate, // análise espacial do grid
			responseFormat: 'json',
		});

		if (!response.text) {
			return { updated: false };
		}

		const parsed: GridUpdateResponse = JSON.parse(cleanJsonString(response.text));

		// If no update needed
		if (!parsed.shouldUpdate) {
			return { updated: false };
		}

		// Check if there's actually any change data
		const hasPositionChanges = parsed.characterPositions && parsed.characterPositions.length > 0;
		const hasElementChanges = parsed.elements && parsed.elements.length > 0;
		const hasRemovals = parsed.removedElements && parsed.removedElements.length > 0;

		if (!hasPositionChanges && !hasElementChanges && !hasRemovals) {
			return { updated: false };
		}

		const currentLocation = gameState.locations[gameState.currentLocationId];

		// ============================================================
		// DELTA MERGE: Character Positions
		// Start with ALL previous positions, then apply changes
		// ============================================================
		const mergedPositions = new Map<string, GridCharacterPosition>();

		// Step 1: Copy all previous positions
		(currentGridPositions || []).forEach((pos) => {
			mergedPositions.set(pos.characterId, { ...pos });
		});

		// Step 2: Apply ONLY the changes from the LLM response
		if (parsed.characterPositions && parsed.characterPositions.length > 0) {
			parsed.characterPositions.forEach((pos) => {
				if (!charactersAtLocationSet.has(pos.characterId)) {
					return;
				}
				const character = gameState.characters[pos.characterId];
				const previousPos = mergedPositions.get(pos.characterId);
				const normalizedPosition: GridPosition = {
					x: clampCoordinate(pos.x),
					y: clampCoordinate(pos.y),
				};
				mergedPositions.set(pos.characterId, {
					characterId: pos.characterId,
					characterName: pos.characterName,
					position: normalizedPosition,
					isPlayer: !!pos.isPlayer,
				});
			});
		}

		// Step 3: Ensure all characters at location have positions
		const occupiedCells = new Set<string>();
		mergedPositions.forEach((value) => {
			occupiedCells.add(getPositionKey(value.position));
		});

		let playerPosition: GridPosition | null = null;
		if (playerCharacter) {
			const existingPlayer = mergedPositions.get(playerCharacter.id);
			if (existingPlayer) {
				playerPosition = existingPlayer.position;
				// Ensure isPlayer flag is set
				mergedPositions.set(playerCharacter.id, {
					...existingPlayer,
					isPlayer: true,
				});
			}
		}

		if (!playerPosition) {
			playerPosition = { x: 5, y: 5 };
			if (playerCharacter) {
				mergedPositions.set(playerCharacter.id, {
					characterId: playerCharacter.id,
					characterName: playerCharacter.name,
					position: playerPosition,
					isPlayer: true,
				});
			}
			occupiedCells.add(getPositionKey(playerPosition));
		}

		// Ensure new characters at location get positions
		charactersAtLocation.forEach((char) => {
			if (mergedPositions.has(char.id)) {
				return;
			}

			// New character needs a position
			const spawnPosition = findNearestAvailablePosition(playerPosition as GridPosition, occupiedCells);
			occupiedCells.add(getPositionKey(spawnPosition));
			mergedPositions.set(char.id, {
				characterId: char.id,
				characterName: char.name,
				position: spawnPosition,
				isPlayer: char.isPlayer,
			});
		});

		const characterPositions: GridCharacterPosition[] = charactersAtLocation
			.map((char) => mergedPositions.get(char.id))
			.filter((pos): pos is GridCharacterPosition => Boolean(pos));

		// ============================================================
		// DELTA MERGE: Elements
		// Start with previous elements, apply additions/updates, then removals
		// ============================================================
		const mergedElements = new Map<string, GridElement>();

		// Step 1: Copy all previous elements
		(currentElements || []).forEach((elem) => {
			mergedElements.set(elem.symbol, { ...elem });
		});

		// Step 2: Remove elements that were destroyed/removed
		if (parsed.removedElements && parsed.removedElements.length > 0) {
			parsed.removedElements.forEach((symbol) => {
				const normalizedSymbol = symbol.toUpperCase().charAt(0);
				mergedElements.delete(normalizedSymbol);
			});
		}

		// Step 3: Add or update elements from LLM response
		if (parsed.elements && parsed.elements.length > 0) {
			const usedSymbols = new Set<string>(mergedElements.keys());

			parsed.elements.forEach((elem) => {
				// Ensure symbol is a single capital letter
				let symbol = (elem.symbol || 'X').toUpperCase().charAt(0);
				if (!/^[A-Z]$/.test(symbol)) {
					symbol = 'X';
				}

				// Check if this is an update to existing element or new element
				const existingElement = mergedElements.get(symbol);

				if (existingElement) {
					// Update existing element (position or description changed)
					mergedElements.set(symbol, {
						...existingElement,
						name: elem.name || existingElement.name,
						description: elem.description || existingElement.description,
						position: {
							x: clampCoordinate(elem.x),
							y: clampCoordinate(elem.y),
						},
					});
				} else {
					// New element - avoid duplicate symbols
					if (usedSymbols.has(symbol)) {
						for (let c = 65; c <= 90; c++) {
							const letter = String.fromCharCode(c);
							if (!usedSymbols.has(letter)) {
								symbol = letter;
								break;
							}
						}
					}
					usedSymbols.add(symbol);

					mergedElements.set(symbol, {
						id: `elem_${symbol}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
						symbol,
						name: elem.name || 'Unknown',
						description: elem.description || '',
						position: {
							x: clampCoordinate(elem.x),
							y: clampCoordinate(elem.y),
						},
					});
				}
			});
		}

		const processedElements: GridElement[] = Array.from(mergedElements.values());

		// If no characters and no elements, don't update
		if (characterPositions.length === 0 && processedElements.length === 0) {
			return { updated: false };
		}

		const snapshot: GridSnapshot = {
			id: `grid_${gameState.id}_${Date.now()}`,
			gameId: gameState.id,
			atMessageNumber: currentMessageNumber,
			timestamp: Date.now(),
			locationId: gameState.currentLocationId,
			locationName: currentLocation?.name || 'Unknown',
			characterPositions,
			elements: processedElements.length > 0 ? processedElements : undefined,
		};

		console.log(
			`[Grid Update] Updated positions at message #${currentMessageNumber}: ${
				parsed.reasoning || 'No reason provided'
			}`,
		);

		return {
			updated: true,
			snapshot,
		};
	} catch (error) {
		console.error('Grid Update Failed:', error);
		return { updated: false };
	}
};

export const createInitialGridSnapshot = (
	gameState: GameState,
	messageNumber: number,
	seed?: InitializationGridSeed,
): GridSnapshot => {
	const clamp = (value: number) => Math.max(0, Math.min(9, Math.round(value)));
	const currentLocation = gameState.locations[gameState.currentLocationId];
	const charactersAtLocation = Object.values(gameState.characters).filter(
		(c) => c.locationId === gameState.currentLocationId,
	);

	const seededPositions = new Map<string, GridPosition>();
	seed?.characters?.forEach((entry) => {
	seededPositions.set(entry.id, { x: clamp(entry.x), y: clamp(entry.y) });
	});
	const playerOverride = seed?.playerPosition
	? { x: clamp(seed.playerPosition.x), y: clamp(seed.playerPosition.y) }
	: undefined;

	const circlePlacement = (index: number): GridPosition => {
	const angle = (index * 2 * Math.PI) / Math.max(charactersAtLocation.length - 1, 1);
	const radius = 2;
	return {
	x: clamp(5 + radius * Math.cos(angle)),
	y: clamp(5 + radius * Math.sin(angle)),
	};
	};

	const characterPositions: GridCharacterPosition[] = charactersAtLocation.map((char, index) => {
	let position = seededPositions.get(char.id);
	if (!position && char.isPlayer && playerOverride) {
	position = playerOverride;
	}
	if (!position && !char.isPlayer && seed?.characters) {
	const fallback = seed.characters.find((entry) => entry.name === char.name);
	if (fallback) {
	position = { x: clamp(fallback.x), y: clamp(fallback.y) };
	}
	}
	if (!position) {
	position = char.isPlayer ? { x: 5, y: 5 } : circlePlacement(index);
	}

	return {
	characterId: char.id,
	characterName: char.name,
	position,
	isPlayer: char.isPlayer,
	};
	});

	const seededElements = seed?.elements?.map((element, index) => ({
	id: `seed_element_${gameState.id}_${index}_${Date.now()}`,
	symbol: element.symbol,
	name: element.name,
	description: element.description,
	position: { x: clamp(element.x), y: clamp(element.y) },
	}));

	return {
		id: `grid_${gameState.id}_${Date.now()}`,
		gameId: gameState.id,
		atMessageNumber: messageNumber,
		timestamp: Date.now(),
		locationId: seed?.locationId || gameState.currentLocationId,
		locationName: seed?.locationName || currentLocation?.name || 'Unknown',
		characterPositions,
		elements: seededElements && seededElements.length > 0 ? seededElements : undefined,
	};
};
