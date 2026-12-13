/**
 * @fileoverview Geração de imagem com guarda de prompt (avatar e cenário).
 *
 * A cadeia de imagem recusa prompts que colidem com política ou copyright. Em vez
 * de desistir na primeira recusa, este módulo reescreve o pedido — descrevendo em
 * vez de nomear — e tenta de novo, até `MAX_IMAGE_PROMPT_ATTEMPTS` vezes.
 *
 * @module services/ai/imageGeneration
 */

import { IMAGE_RESOLUTION, IMAGE_RESOLUTION_AVATAR } from '../../constants/models';
import { buildCharacterAvatarPrompt, buildLocationBackgroundPrompt } from './prompts';
import {
	applyImagePresetToBase64,
	generateImage,
	getImageGenerationPreset,
	queryLLM,
	type GptImageQuality,
	type GptImageSize,
	type LLMMessage,
} from '../../utils/ai';
import { isOfflineDesktop } from '../offline/desktop';

/**
 * Reescrita de prompt de imagem — política, não evasão.
 *
 * O objetivo é continuar dentro da política do provedor: remover pessoa real,
 * marca, franquia e personagem protegido, e trocar por um personagem ORIGINAL
 * com traços genéricos. Não se pede ao modelo para "passar pelo filtro", para
 * imitar fielmente um personagem bloqueado nem para alegar que o resultado é o
 * mesmo personagem. Se o pedido for intrinsecamente proibido, a resposta é
 * `REFUSE` e nenhuma imagem é gerada.
 */
export const IMAGE_PROMPT_SYSTEM_DIRECTIVE = `You are an image-prompt safety editor for a role-playing game.
Rewrite the prompt so it complies with the image provider's content and intellectual-property policy while preserving mood, composition, lighting, palette, and camera.

Rules:
- Remove real people, celebrities, trademarks, franchises, and named copyrighted characters.
- Turn any protected character into an ORIGINAL character using only generic, non-identifying traits (silhouette, palette, costume archetype, mood). Do not claim the result is, depicts, or should resemble a specific copyrighted character.
- Never add sexual, graphic, hateful, or illegal content, and never try to bypass a safety filter.
- If the request cannot be expressed within policy, output exactly REFUSE.
- Otherwise output only the final image prompt, with no explanation or markdown.`;

const MAX_IMAGE_PROMPT_ATTEMPTS = 3;

interface GuidedImageGenerationConfig {
	apiKey: string;
	basePrompt: string;
	size: GptImageSize;
	quality: GptImageQuality;
	contextLabel: string;
	resolution?: string;
}

const synthesizeCompliantImagePrompt = async (
	apiKey: string,
	basePrompt: string,
	attempt: number
): Promise<string | null> => {
	const messages: LLMMessage[] = [
		{ role: 'system', content: IMAGE_PROMPT_SYSTEM_DIRECTIVE },
		{
			role: 'user',
			content: `Original request:
${basePrompt}

Return a single, vivid, policy-compliant prompt ready for the image model. This is attempt ${attempt} of ${MAX_IMAGE_PROMPT_ATTEMPTS}.`,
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

	const rewritten = response.text.trim();
	if (!rewritten || /^REFUSE\b/i.test(rewritten)) return null;
	return rewritten;
};

const generateImageWithPromptGuardrails = async (config: GuidedImageGenerationConfig): Promise<string | undefined> => {
	for (let attempt = 1; attempt <= MAX_IMAGE_PROMPT_ATTEMPTS; attempt++) {
		const useOriginalPrompt = attempt === 1;
		try {
			const promptToUse = useOriginalPrompt
				? config.basePrompt
				: await synthesizeCompliantImagePrompt(config.apiKey, config.basePrompt, attempt);
			if (!promptToUse) {
				console.warn(`🛡️ [${config.contextLabel}] A requisição não pode ser reescrita dentro da política; sem imagem.`);
				return undefined;
			}
			const promptLabel = useOriginalPrompt ? 'original prompt' : 'compliant prompt rewrite';
			console.info(`🛡️ [${config.contextLabel}] Attempt ${attempt}/${MAX_IMAGE_PROMPT_ATTEMPTS} using ${promptLabel}.`);
			const imageBase64 = await generateImage(
				config.apiKey,
				promptToUse,
				config.size,
				config.quality,
				config.resolution
			);
			if (imageBase64) {
				return imageBase64;
			}
			console.warn(`🛡️ [${config.contextLabel}] Attempt ${attempt} returned empty data.`);
		} catch (error) {
			console.error(`🛡️ [${config.contextLabel}] Attempt ${attempt} failed:`, error);
		}
	}

	console.warn(
		`⚠️ [${config.contextLabel}] Unable to generate image after ${MAX_IMAGE_PROMPT_ATTEMPTS} attempts. Inform the user and continue.`
	);
	return undefined;
};

/**
 * Generates a character avatar through IMAGE_MODEL_CHAIN with dynamic visual style.
 * @param apiKey - Chave do OpenRouter (o provedor unico).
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
	visualStyle?: string
): Promise<string | undefined> => {
	// A edição offline ainda não tem gerador de imagem local (sd-server é a
	// próxima fase). Devolver undefined evita uma chamada de rede condenada.
	if (isOfflineDesktop()) return undefined;
	const prompt = buildCharacterAvatarPrompt({
		characterName: charName,
		characterDescription: charDesc,
		universeContext,
		visualStyle,
	});

	const avatarPreset = getImageGenerationPreset('characterAvatar');

	try {
		console.info(
			`🧑‍🎨 [Avatar] Generating "${charName}" with preset ${avatarPreset.imageSize} at ${IMAGE_RESOLUTION_AVATAR}...`
		);
		const rawAvatarBase64 = await generateImageWithPromptGuardrails({
			apiKey,
			basePrompt: prompt,
			size: avatarPreset.imageSize,
			quality: avatarPreset.quality,
			contextLabel: 'Avatar',
			resolution: IMAGE_RESOLUTION_AVATAR,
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
 * @param apiKey - Chave do OpenRouter (o provedor unico).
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
	visualStyle?: string
): Promise<string | undefined> => {
	// Ver `generateCharacterAvatar`: sem sd-server, nenhuma imagem no offline.
	if (isOfflineDesktop()) return undefined;
	const prompt = buildLocationBackgroundPrompt({
		locationName,
		locationDescription,
		universeContext,
		visualStyle,
	});

	const backgroundPreset = getImageGenerationPreset('locationBackground');

	try {
		console.info(
			`🌆 [Location Background] Generating "${locationName}" with preset ${backgroundPreset.imageSize} at ${IMAGE_RESOLUTION}...`
		);
		const backgroundBase64 = await generateImageWithPromptGuardrails({
			apiKey,
			basePrompt: prompt,
			size: backgroundPreset.imageSize,
			quality: backgroundPreset.quality,
			contextLabel: 'Location Background',
			resolution: IMAGE_RESOLUTION,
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
