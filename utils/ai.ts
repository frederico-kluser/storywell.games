/**
 * @fileoverview Fachada de IA — superfície estável sobre a camada de provedores.
 * @module utils/ai
 *
 * Antes, este arquivo instanciava `new OpenAI({ dangerouslyAllowBrowser: true })`
 * cinco vezes, uma por chamada, sem timeout, sem retry e sem teto de concorrência.
 * Agora ele só traduz: cada função delega para `services/providers`, que resolve
 * credenciais, escolhe o provedor por capacidade e endurece o transporte.
 *
 * A superfície pública é a MESMA de antes (mesmos nomes, mesmas assinaturas), para
 * que `services/ai/*` e os componentes continuem compilando sem alteração. O que
 * mudou é o que acontece por trás:
 *
 * | Função                      | Antes                     | Agora                        |
 * | --------------------------- | ------------------------- | ---------------------------- |
 * | `queryLLM`                  | OpenAI `chat.completions` | OpenRouter (Zen só se pedido)|
 * | `generateImage`             | `gpt-image-1-mini`        | cadeia `IMAGE_MODEL_CHAIN`   |
 * | `generateSpeechWithTTS`     | `gpt-4o-mini-tts`/`tts-1` | `SPEECH_MODEL_CHAIN`/Web Speech |
 * | `transcribeAudioWithWhisper`| `whisper-1`               | OpenRouter `/audio/transcriptions` |
 * | `validateOpenAIKey`         | `false` em QUALQUER erro  | `false` só se a chave for inválida |
 *
 * Os utilitários de imagem (`resizeBase64Image`, presets) não tocam em rede e
 * continuam idênticos.
 */

import { TASK_MODELS } from '../constants/models';
import type { AiTask } from '../constants/models';
import {
	generateImage as providerGenerateImage,
	generateTextForTask as providerGenerateTextForTask,
	isInlineSynthesis,
	ProviderError,
	resolveCredentials,
	synthesizeSpeech as providerSynthesizeSpeech,
	transcribe as providerTranscribe,
	generateText as providerGenerateText,
	validateCredentials,
} from '../services/providers';
import type { ImageAspect, ProviderCredentials, ReasoningEffort } from '../services/providers';
import { createDesktopTextProvider, isOfflineDesktop } from '../services/offline/desktop';

export interface LLMRequestConfig {
	/**
	 * Tarefa do registry (`constants/models.ts`). É o caminho PREFERIDO: o registry
	 * decide modelo, esforço de raciocínio e formato de resposta, e nenhum chamador
	 * precisa saber nome de modelo. Quando presente, `model` é ignorado.
	 */
	task?: AiTask;
	/**
	 * Id cru de modelo. Sobra apenas para caminhos que ainda não têm tarefa no
	 * registry. Todo id novo tem de ser qualificado (`autor/modelo`) — o OpenRouter
	 * recusa qualquer outro, e nada aqui adivinha o autor.
	 */
	model?: string;
	systemInstruction?: string;
	responseFormat?: 'json' | 'text';
	temperature?: number;
	maxTokens?: number;
	/** Novo: esforço de raciocínio. Ausente = o provedor não envia o campo. */
	reasoningEffort?: ReasoningEffort;
}

export interface LLMMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface LLMResponse {
	text: string | null;
}

/**
 * Tamanhos de imagem aceitos pela fachada.
 * - 1024x1024: quadrado (padrão)
 * - 1536x1024: paisagem/widescreen
 * - 1024x1536: retrato
 */
export type GptImageSize = '1024x1024' | '1536x1024' | '1024x1536' | 'auto';

/**
 * Níveis de qualidade. Mantidos por compatibilidade da assinatura; a cadeia de
 * modelos atual do OpenRouter decide a qualidade pelo modelo escolhido.
 */
export type GptImageQuality = 'low' | 'medium' | 'high' | 'auto';

interface ImageSizePresetConfig {
	imageSize: GptImageSize;
	quality: GptImageQuality;
	targetDimensions?: { width: number; height: number };
	description: string;
}

export const IMAGE_SIZE_PRESETS = {
	characterAvatar: {
		imageSize: '1024x1024',
		quality: 'medium',
		targetDimensions: { width: 124, height: 124 },
		description: 'Character avatars scaled down to 124px squares.',
	},
	locationBackground: {
		imageSize: '1024x1024',
		quality: 'medium',
		targetDimensions: { width: 768, height: 768 },
		description: 'Square backgrounds for locations (under 85% opacity overlay).',
	},
} as const satisfies Record<string, ImageSizePresetConfig>;

export type ImageGenerationPreset = keyof typeof IMAGE_SIZE_PRESETS;

export const getImageGenerationPreset = (preset: ImageGenerationPreset): ImageSizePresetConfig =>
	IMAGE_SIZE_PRESETS[preset];

type CanvasSurface = HTMLCanvasElement | OffscreenCanvas;

const ensureSurface = (width: number, height: number): CanvasSurface | null => {
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(width, height);
	}
	if (typeof document !== 'undefined') {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		return canvas;
	}
	return null;
};

const isDataUriImage = (source: string): boolean => /^data:image\//i.test(source);

const blobToDataUrl = async (blob: Blob): Promise<string> => {
	const arrayBuffer = await blob.arrayBuffer();
	const bytes = new Uint8Array(arrayBuffer);
	let binary = '';
	bytes.forEach((byte) => {
		binary += String.fromCharCode(byte);
	});
	return `data:image/png;base64,${btoa(binary)}`;
};

const surfaceToDataUrl = async (surface: CanvasSurface): Promise<string> => {
	if (typeof OffscreenCanvas !== 'undefined' && surface instanceof OffscreenCanvas) {
		const blob = await surface.convertToBlob({ type: 'image/png' });
		return blobToDataUrl(blob);
	}
	return (surface as HTMLCanvasElement).toDataURL('image/png');
};

export const resizeBase64Image = async (base64: string, width: number, height: number): Promise<string> => {
	if (!isDataUriImage(base64)) {
		console.warn('🖼️ [ImageHelper] Input is not a base64 data URI, skipping resize.');
		return base64;
	}

	if (typeof Image === 'undefined') {
		console.warn('🖼️ [ImageHelper] Image constructor unavailable, skipping resize.');
		return base64;
	}

	const surface = ensureSurface(width, height);
	if (!surface) {
		console.warn('🖼️ [ImageHelper] Canvas APIs unavailable, skipping resize.');
		return base64;
	}

	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		img.onload = async () => {
			try {
				// O tipo do contexto precisa ser fixado: sem o SDK `openai` no programa,
				// o TS resolve a sobrecarga genérica de `getContext` e perde clearRect/drawImage.
				const ctx = surface.getContext('2d') as
					| CanvasRenderingContext2D
					| OffscreenCanvasRenderingContext2D
					| null;
				if (!ctx) {
					console.warn('🖼️ [ImageHelper] 2D context unavailable, keeping original image.');
					resolve(base64);
					return;
				}
				ctx.clearRect(0, 0, width, height);
				ctx.drawImage(img, 0, 0, width, height);
				const dataUrl = await surfaceToDataUrl(surface);
				console.info(`🖼️ [ImageHelper] Resized image to ${width}x${height}.`);
				resolve(dataUrl);
			} catch (error) {
				console.error('🖼️ [ImageHelper] Resize failed, returning original image.', error);
				resolve(base64);
			}
		};
		img.onerror = () => {
			console.error('🖼️ [ImageHelper] Image load failed, returning original image.');
			resolve(base64);
		};
		img.src = base64;
	});
};

export const applyImagePresetToBase64 = async (base64: string, preset: ImageGenerationPreset): Promise<string> => {
	const config = getImageGenerationPreset(preset);
	if (!config.targetDimensions) {
		return base64;
	}

	return resizeBase64Image(base64, config.targetDimensions.width, config.targetDimensions.height);
};

/**
 * Monta as credenciais a partir da chave que o jogador digitou.
 *
 * Essa chave É a do OpenRouter — o provedor único de texto, imagem, voz e
 * transcrição. Antes ela era registrada como credencial do OpenCode Zen, o que
 * garantia `hasOpenCodeKey === true` e mandava TODO o texto para o Zen, por mais
 * que o roteador preferisse o OpenRouter. Era o ponto de estrangulamento real do
 * pivô. A chave do Zen, se existir, continua vindo do `localStorage`.
 */
const credentialsFor = (apiKey: string): ProviderCredentials => resolveCredentials({ openrouter: apiKey });

/**
 * Wrapper universal de chamada a LLM.
 *
 * Dois modos:
 * - **`task`** (preferido) — delega a `generateTextForTask`, e o registry escolhe
 *   modelo, esforço e formato. `temperature` e `maxTokens` continuam valendo como
 *   sobrescrita explícita do chamador.
 * - **`model`** — id cru, para o que ainda não tem tarefa no registry. Temperatura
 *   padrão 0, como antes.
 *
 * @param apiKey - Chave do OpenRouter (o provedor único).
 * @param messages - Mensagens do prompt (system, user, assistant).
 * @param config - Tarefa (ou modelo) e parâmetros da requisição.
 * @returns Objeto com o texto da resposta.
 */
export const queryLLM = async (
	apiKey: string,
	messages: LLMMessage[],
	config: LLMRequestConfig,
): Promise<LLMResponse> => {
	const withSystem: LLMMessage[] = config.systemInstruction
		? [{ role: 'system', content: config.systemInstruction }, ...messages]
		: messages;

	/*
	 * Edição desktop offline: a ponte do Electron entrega o LFM3 local. Este é o
	 * caminho de COMPATIBILIDADE — os prompts antigos continuam funcionando até as
	 * superfícies migrarem para `services/offline` (micro-prompts + decisão).
	 */
	if (isOfflineDesktop()) {
		const local = createDesktopTextProvider();
		if (!local) throw new Error('OFFLINE_BRIDGE_MISSING: preload do Electron não expôs a IA local');
		const system = withSystem
			.filter((message) => message.role === 'system')
			.map((message) => message.content)
			.join('\n\n');
		const user = withSystem
			.filter((message) => message.role !== 'system')
			.map((message) => message.content)
			.join('\n\n');
		const result = await local.generate({
			system,
			user,
			maxTokens: config.maxTokens ?? 1024,
			temperature: config.temperature ?? 0.3,
			thinking: false,
			...(config.responseFormat === 'json' ? { jsonMode: true } : {}),
		});
		return { text: result.text };
	}

	if (config.task) {
		// O registry manda no formato. Se o chamador pediu outro, ele está errado
		// sobre a tarefa — e é melhor gritar do que devolver o formato errado calado.
		const expected = TASK_MODELS[config.task].responseFormat;
		if (config.responseFormat && config.responseFormat !== expected) {
			console.warn(
				`🤖 [AI] a tarefa "${config.task}" está registrada como "${expected}" mas o chamador pediu ` +
					`"${config.responseFormat}". Vale o registry (constants/models.ts).`,
			);
		}

		const response = await providerGenerateTextForTask(
			config.task,
			withSystem,
			credentialsFor(apiKey),
			{
				...(config.temperature !== undefined && { temperature: config.temperature }),
				...(config.maxTokens !== undefined && { maxTokens: config.maxTokens }),
			},
		);

		return { text: response.text ?? null };
	}

	if (!config.model) {
		throw new ProviderError({
			kind: 'unsupported',
			message: 'queryLLM exige "task" (preferido) ou "model" — nenhum dos dois foi informado',
			provider: 'openrouter',
			retryable: false,
		});
	}

	const response = await providerGenerateText(
		{
			messages: withSystem,
			model: config.model,
			temperature: config.temperature ?? 0,
			responseFormat: config.responseFormat === 'json' ? 'json' : 'text',
			...(config.maxTokens !== undefined && { maxTokens: config.maxTokens }),
			...(config.reasoningEffort && { reasoningEffort: config.reasoningEffort }),
		},
		credentialsFor(apiKey),
	);

	return { text: response.text ?? null };
};

/**
 * Transcreve áudio. Requer chave do OpenRouter — a Web Speech API só reconhece o
 * microfone ao vivo e não aceita um `Blob`.
 *
 * @param apiKey - Chave do OpenRouter.
 * @param audioBlob - Áudio a transcrever.
 * @param language - Dica de idioma (código ISO).
 */
export const transcribeAudioWithWhisper = async (
	apiKey: string,
	audioBlob: Blob,
	language: string,
): Promise<string> => {
	const result = await providerTranscribe(audioBlob, credentialsFor(apiKey), { language });
	return result.text;
};

/**
 * Valida a chave principal com a chamada mais barata possível.
 *
 * Corrige o defeito antigo: qualquer exceção devolvia `false`, então um 429 ou uma
 * queda de rede eram apresentados ao jogador como "chave inválida". Agora só um
 * erro de autenticação de verdade devolve `false`; quota, limite de taxa e rede
 * devolvem `true` (a chave existe) e deixam o erro real aparecer na chamada seguinte.
 */
export const validateOpenAIKey = async (apiKey: string): Promise<boolean> => {
	// Sem chave no desktop offline: quem responde é o motor local.
	if (isOfflineDesktop()) return true;
	try {
		return await validateCredentials(credentialsFor(apiKey));
	} catch (error) {
		if (error instanceof ProviderError && error.kind === 'invalid_key') {
			return false;
		}
		console.warn('🔑 [AI] Validação inconclusiva (a chave não foi recusada):', error);
		return true;
	}
};

const SIZE_TO_ASPECT: Record<GptImageSize, ImageAspect> = {
	'1024x1024': 'square',
	'1536x1024': 'landscape',
	'1024x1536': 'portrait',
	auto: 'square',
};

/**
 * Gera uma imagem percorrendo `IMAGE_MODEL_CHAIN` no OpenRouter.
 *
 * @param apiKey - Chave do OpenRouter.
 * @param prompt - Descrição da imagem.
 * @param size - Proporção desejada.
 * @param quality - Mantido por compatibilidade de assinatura.
 * @param resolution - Resolução ('512' | '1K' | '2K' | '4K'). Ausente = IMAGE_RESOLUTION ('1K').
 * @returns Data URI da imagem, ou `undefined` se nenhum modelo entregou.
 */
export const generateImage = async (
	apiKey: string,
	prompt: string,
	size: GptImageSize = '1024x1024',
	quality: GptImageQuality = 'medium',
	resolution?: string,
): Promise<string | undefined> => {
	void quality;
	try {
		const result = await providerGenerateImage(prompt, credentialsFor(apiKey), {
			aspect: SIZE_TO_ASPECT[size] ?? 'square',
			label: 'image',
			...(resolution && { resolution }),
		});
		return result.dataUri;
	} catch (error) {
		console.error('🖼️ [AI] Geração de imagem falhou:', error);
		return undefined;
	}
};

/**
 * @deprecated Use `generateImage`. Mantido por compatibilidade.
 */
export const generateImageWithDallE = generateImage;

/** Vozes disponíveis no provedor de voz por API. */
export type TTSVoice =
	| 'alloy'
	| 'ash'
	| 'ballad'
	| 'coral'
	| 'echo'
	| 'fable'
	| 'nova'
	| 'onyx'
	| 'sage'
	| 'shimmer'
	| 'verse';

/**
 * Sintetiza fala.
 *
 * Com chave do OpenRouter, percorre `SPEECH_MODEL_CHAIN` e devolve o MP3 em
 * base64. Sem ela, cai na Web Speech API, que FALA na hora e não entrega bytes —
 * nesse caso a função devolve `undefined` depois de já ter falado, e o chamador
 * não deve tentar tocar nada.
 *
 * @param apiKey - Chave do OpenRouter.
 * @param text - Texto a falar.
 * @param voice - Voz desejada.
 * @param instructions - Direção de tom/emoção (quando o modelo suportar).
 * @param useTone - Mantido por compatibilidade de assinatura.
 * @returns Áudio em base64, ou `undefined`.
 */
export const generateSpeechWithTTS = async (
	apiKey: string,
	text: string,
	voice: TTSVoice = 'alloy',
	instructions?: string,
	useTone: boolean = true,
): Promise<string | undefined> => {
	try {
		const result = await providerSynthesizeSpeech(text, credentialsFor(apiKey), {
			voice,
			...(useTone && instructions ? { instructions } : {}),
		});

		if (isInlineSynthesis(result)) {
			console.info('🔊 [AI] Web Speech já reproduziu o texto; não há áudio para armazenar.');
			return undefined;
		}

		return result.audioBase64;
	} catch (error) {
		console.error('🔊 [AI] Síntese de voz falhou:', error);
		return undefined;
	}
};

/**
 * Toca um MP3 a partir de base64.
 *
 * `play()` devolve uma Promise que o navegador REJEITA quando recusa a
 * reprodução — `NotAllowedError` da política de autoplay, formato não suportado.
 * Essa rejeição precisa ser observada: sem isso a Promise externa nunca resolvia
 * (não havia `onended`) nem rejeitava, e o `try/finally` de
 * `VoiceSettings.handlePreview` travava em "previewing" para sempre (BUG-015).
 * Navegadores antigos devolvem `undefined` em vez de Promise; nesse caso quem
 * assenta a reprodução são os handlers de mídia.
 *
 * @param base64Audio - Áudio MP3 em base64.
 * @returns Promise que resolve quando a reprodução termina e rejeita quando o
 * navegador recusa ou erra a mídia.
 */
export const playMP3Audio = (base64Audio: string): Promise<void> => {
	return new Promise((resolve, reject) => {
		try {
			const audio = new Audio(`data:audio/mp3;base64,${base64Audio}`);
			// Handlers são removidos ao assentar para o elemento não reter closures
			// nem disparar um segundo desfecho depois que a Promise já foi resolvida.
			const detach = (): void => {
				audio.onended = null;
				audio.onerror = null;
			};
			audio.onended = () => {
				detach();
				resolve();
			};
			audio.onerror = (event) => {
				detach();
				reject(event);
			};
			const playback = audio.play() as Promise<void> | undefined;
			// `play()` pode não devolver Promise em navegador antigo; sem `catch` a
			// rejeição (recusa do navegador) ficaria sem handler e a Promise externa
			// pendente para sempre.
			if (playback && typeof playback.catch === 'function') {
				playback.catch((error: unknown) => {
					detach();
					reject(error);
				});
			}
		} catch (e) {
			reject(e);
		}
	});
};
