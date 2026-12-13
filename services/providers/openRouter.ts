/**
 * @fileoverview OpenRouter — o provedor do jogo: TEXTO, IMAGEM, VOZ e TRANSCRIÇÃO.
 * @module services/providers/openRouter
 *
 * Base: `https://openrouter.ai/api/v1`.
 *
 * Contratos das rotas, verificados contra o serviço real (as respostas de
 * validação Zod do próprio OpenRouter revelam os campos obrigatórios):
 *
 * - `POST /images/generations` — obrigatórios `model` e `prompt`; `aspect_ratio` e
 *   `resolution` (`512` | `1K` | `2K` | `4K`) são opcionais e ACEITOS. Resposta:
 *   `{ created, data: [{ b64_json, media_type }], usage }`. As imagens vêm em
 *   BASE64 (`b64_json`); a rota não devolve URL.
 * - `POST /audio/speech` — `model` e `input` são obrigatórios; `voice`,
 *   `response_format` (`mp3` | `pcm` — só esses dois) e `speed` são opcionais.
 *   NÃO existe campo `instructions` nem `language`; ver
 *   `unsupportedSpeechDirectives`. Resposta: BYTESTREAM de áudio cru, não JSON.
 * - `POST /audio/transcriptions` — multipart (`file`, `model`). A rota existe.
 * - `POST /chat/completions` — o caminho PADRÃO de todo o texto do jogo. O id do
 *   modelo é sempre `autor/modelo` (`deepseek/deepseek-v4-pro`); o roteador
 *   recusa qualquer id sem a barra em vez de adivinhar o autor.
 *
 * `HTTP-Referer` e `X-Title` são recomendados pelo OpenRouter: identificam o app
 * nos rankings públicos e ajudam o suporte a rastrear tráfego.
 */

import {
	DEEPSEEK_DEFAULT_EFFORT,
	DEEPSEEK_SUPPORTED_EFFORTS,
	GEMINI_DEFAULT_EFFORT,
	GEMINI_SUPPORTED_EFFORTS,
	IMAGE_ASPECT_RATIO,
	IMAGE_RESOLUTION,
	PROVIDER_BASE_URLS,
} from '../../constants/models';
import { ProviderError } from './contracts';
import type {
	ImageProvider,
	ImageRequest,
	ImageResponse,
	ProviderCredentials,
	ProviderId,
	ReasoningEffort,
	SpeechProvider,
	SpeechRequest,
	SpeechResponse,
	TextProvider,
	TextRequest,
	TextResponse,
	TokenUsage,
	TranscriptionProvider,
	TranscriptionRequest,
	TranscriptionResponse,
} from './contracts';
import { fetchAndRead, fetchJson, isJsonSchemaRejection, isReasoningRejection } from './http';
import type { RequestOptions } from './http';

const PROVIDER: ProviderId = 'openrouter';

/** Identificação do app exigida pela etiqueta do OpenRouter. */
const APP_REFERER = 'https://storywell.games';
const APP_TITLE = 'storywell.games';

/** Vozes do conjunto OpenAI — mantidas para compatibilidade com o tipo `TTSVoice` de `utils/ai.ts`. A tradução para o modelo corrente é feita por `translateVoice`. */
export const OPENROUTER_VOICES = [
	'alloy',
	'ash',
	'ballad',
	'coral',
	'echo',
	'fable',
	'nova',
	'onyx',
	'sage',
	'shimmer',
	'verse',
] as const;

/**
 * Tradução de vozes OpenAI → modelo específico.
 *
 * O tipo `TTSVoice` em `utils/ai.ts` é um enum fechado com nomes da OpenAI
 * (alloy, ash, ballad, ...). Cada modelo TTS tem seu próprio conjunto de vozes,
 * completamente diferente. Este mapa traduz os nomes OpenAI para a voz mais
 * próxima disponível no modelo corrente, SEM alterar o contrato público de
 * `TTSVoice` nem tocar em `utils/ai.ts`.
 *
 * Mapeamento para `hexgrad/kokoro-82m` (55 vozes, 8 idiomas):
 *   Prefijos: af=AmericanFemale, am=AmericanMale, bf=BritishFemale, bm=BritishMale,
 *   pf=PortugueseFemale(BR), pm=PortugueseMale(BR)
 *
 * Mapeamento para `microsoft/mai-voice-2-flash` (4 vozes):
 *   en-US-Harper:MAI-Voice-2, es-MX-Valeria:MAI-Voice-2,
 *   fr-FR-Soleil:MAI-Voice-2, de-DE-Klaus:MAI-Voice-2
 *
 * Mapeamento para `qwen/qwen-audio-3.0-tts-flash` (2 vozes):
 *   loongjohn, longanhuan_v3.6
 *
 * Vozes OpenAI sem correspondência mapeiam para a primeira voz do modelo (default).
 */
const MODEL_VOICE_MAP: Record<string, Record<string, string>> = {
	'hexgrad/kokoro-82m': {
		alloy: 'af_bella',
		echo: 'af_nicole',
		fable: 'bf_emma',
		onyx: 'am_adam',
		nova: 'af_sarah',
		shimmer: 'af_sky',
		ash: 'am_michael',
		sage: 'bf_isabella',
		coral: 'bm_george',
		verse: 'bm_lewis',
		ballad: 'pf_dora',
	},
	'microsoft/mai-voice-2-flash': {
		alloy: 'en-US-Harper:MAI-Voice-2',
		echo: 'es-MX-Valeria:MAI-Voice-2',
		fable: 'fr-FR-Soleil:MAI-Voice-2',
		onyx: 'de-DE-Klaus:MAI-Voice-2',
		nova: 'en-US-Harper:MAI-Voice-2',
		shimmer: 'en-US-Harper:MAI-Voice-2',
		ash: 'en-US-Harper:MAI-Voice-2',
		sage: 'en-US-Harper:MAI-Voice-2',
		coral: 'en-US-Harper:MAI-Voice-2',
		verse: 'en-US-Harper:MAI-Voice-2',
		ballad: 'en-US-Harper:MAI-Voice-2',
	},
	'qwen/qwen-audio-3.0-tts-flash': {
		alloy: 'loongjohn',
		echo: 'loongjohn',
		fable: 'loongjohn',
		nova: 'longanhuan_v3.6',
		shimmer: 'longanhuan_v3.6',
		ash: 'loongjohn',
		sage: 'loongjohn',
		coral: 'longanhuan_v3.6',
		verse: 'loongjohn',
		ballad: 'longanhuan_v3.6',
		onyx: 'loongjohn',
	},
};

/** Traduz uma voz OpenAI para a voz do modelo, ou devolve a voz original se o modelo for desconhecido. */
const translateVoice = (model: string, voice: string): string => {
	return MODEL_VOICE_MAP[model]?.[voice] ?? voice;
};
/**
 * O OpenRouter aceita a razão de aspecto como string `L:A`.
 *
 * NÃO é uma segunda tabela: é o MESMO mapa do registry, reexportado com o nome
 * que este módulo já usava. Havia duas cópias literais do mapa — aqui e em
 * `IMAGE_ASPECT_RATIO` — contra a regra do próprio registry ("não devem aparecer
 * em nenhum outro arquivo"). Concordavam por sorte; agora concordam por
 * construção.
 */
export const ASPECT_RATIOS = IMAGE_ASPECT_RATIO;

const requireKey = (credentials: ProviderCredentials): string => {
	const key = credentials.openrouter?.trim();
	if (!key) {
		throw new ProviderError({
			kind: 'unsupported',
			message: '[openrouter] nenhuma chave OpenRouter configurada — imagem e voz por API ficam indisponíveis',
			provider: PROVIDER,
			retryable: false,
		});
	}
	return key;
};

const jsonHeaders = (key: string): Record<string, string> => ({
	'Content-Type': 'application/json',
	Authorization: `Bearer ${key}`,
	'HTTP-Referer': APP_REFERER,
	'X-Title': APP_TITLE,
});

const multipartHeaders = (key: string): Record<string, string> => ({
	// Sem `Content-Type`: o runtime precisa gerar o boundary do multipart.
	Authorization: `Bearer ${key}`,
	'HTTP-Referer': APP_REFERER,
	'X-Title': APP_TITLE,
});

/** `ArrayBuffer` → base64 em blocos, para não estourar a pilha com áudio longo. */
export const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
	const bytes = new Uint8Array(buffer);
	const chunkSize = 0x8000;
	let binary = '';
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + chunkSize)));
	}
	return btoa(binary);
};

// ---------------------------------------------------------------------------
// TEXTO (reserva)
// ---------------------------------------------------------------------------

interface ChatCompletionResponse {
	choices?: Array<{
		message?: {
			content?: string | null;
			reasoning?: string | null;
			reasoning_content?: string | null;
			images?: Array<{ image_url?: { url?: string }; type?: string }>;
		};
	}>;
	model?: string;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		total_tokens?: number;
		prompt_tokens_details?: { cached_tokens?: number };
	};
}

const mapUsage = (usage: ChatCompletionResponse['usage']): TokenUsage | undefined => {
	if (!usage) {
		return undefined;
	}
	const promptTokens = usage.prompt_tokens ?? 0;
	const completionTokens = usage.completion_tokens ?? 0;
	return {
		promptTokens,
		completionTokens,
		totalTokens: usage.total_tokens ?? promptTokens + completionTokens,
		...(usage.prompt_tokens_details?.cached_tokens !== undefined && {
			cachedTokens: usage.prompt_tokens_details.cached_tokens,
		}),
	};
};

export type OpenRouterReasoningField = { effort: ReasoningEffort | 'max' | 'low' } | { enabled: false };

/** Identifica modelos Google pelo prefixo do OpenRouter. */
const isGoogleModel = (model: string): boolean => model.startsWith('google/');

/**
 * O OpenRouter normaliza raciocínio no objeto ANINHADO `reasoning`, que aceita
 * `effort`, `max_tokens`, `enabled` e `exclude`.
 *
 * A semântica de `minimal` depende da família do modelo:
 * - **DeepSeek** (`mandatory: false`): raciocínio DESLIGADO (`{ enabled: false }`).
 * - **Google Gemini** (`mandatory: true`): o nível mais baixo de effort
 *   (`{ effort: "minimal" }`), porque raciocínio não pode ser desligado.
 *
 * O nível de topo aqui se chama **`xhigh`**. `max` é o nome na API NATIVA da
 * DeepSeek; mandar `max` para o OpenRouter é erro.
 */
export const buildReasoningField = (effort: ReasoningEffort, model?: string): OpenRouterReasoningField => {
	if (effort === 'minimal') {
		// Google Gemini tem mandatory reasoning — "minimal" é o effort mais baixo
		if (model && isGoogleModel(model)) {
			return { effort: 'minimal' };
		}
		return { enabled: false };
	}
	// DeepSeek V4.1 chama o topo de "max"; nosso vocabulário interno usa
	// "xhigh" para não vazar o nome nativo para o resto do app.
	const normalized = effort === 'xhigh' ? 'max' : effort;
	assertSupportedEffort(normalized, model);
	return { effort: normalized };
};

/**
 * A fronteira do adapter. A lista de efforts aceitos depende da família do modelo:
 * - DeepSeek V4.1 Flash 1017: `max`, `high`, `low`
 * - Google Gemini Flash: `high`, `medium`, `low`, `minimal`
 *
 * O tipo `ReasoningEffort` já não tem `low` nem `medium`, então o compilador barra
 * a reintrodução — mas o compilador não cobre chamada vinda de JavaScript, de
 * `JSON.parse` nem de um `as ReasoningEffort`. Aqui a recusa é em runtime, ANTES
 * da requisição, com a lista aceita escrita no erro.
 *
 * `minimal` não passa por aqui de propósito: ele é tratado em `buildReasoningField`
 * com a semântica correta para cada família.
 */
export const assertSupportedEffort = (effort: string, model?: string): void => {
	const supported =
		model && isGoogleModel(model)
			? (GEMINI_SUPPORTED_EFFORTS as readonly string[])
			: (DEEPSEEK_SUPPORTED_EFFORTS as readonly string[]);
	const defaultEffort = model && isGoogleModel(model) ? GEMINI_DEFAULT_EFFORT : DEEPSEEK_DEFAULT_EFFORT;

	if (!supported.includes(effort)) {
		throw new ProviderError({
			kind: 'unsupported',
			message:
				`[openrouter] esforço de raciocínio "${effort}" não é aceito para ${model ?? 'modelo atual'} — ` +
				`supported_efforts: [${supported.join(', ')}], mais "minimal" para desligar (DeepSeek) ` +
				`ou effort mínimo (Gemini). ` +
				`Omitir o campo usa o default do próprio modelo ("${defaultEffort}"). ` +
				'Corrija o valor em constants/models.ts.',
			provider: PROVIDER,
			retryable: false,
		});
	}
};

/** Quais campos opcionais ainda vão no corpo. Ver a degradação em `generateText`. */
export interface OpenRouterBodyFlags {
	includeReasoning: boolean;
	includeJsonSchema: boolean;
}

const FULL_BODY: OpenRouterBodyFlags = { includeReasoning: true, includeJsonSchema: true };

export const buildOpenRouterChatBody = (
	request: TextRequest,
	flags: OpenRouterBodyFlags = FULL_BODY
): Record<string, unknown> => {
	const body: Record<string, unknown> = {
		model: request.model,
		messages: request.messages.map((message) => ({ role: message.role, content: message.content })),
	};
	if (request.temperature !== undefined) {
		body.temperature = request.temperature;
	}
	if (request.maxTokens !== undefined) {
		body.max_tokens = request.maxTokens;
	}
	if (request.responseFormat === 'json') {
		body.response_format =
			request.jsonSchema && flags.includeJsonSchema
				? {
						type: 'json_schema',
						json_schema: { name: request.jsonSchema.name, schema: request.jsonSchema.schema, strict: true },
					}
				: { type: 'json_object' };
	}
	if (request.reasoningEffort && flags.includeReasoning) {
		body.reasoning = buildReasoningField(request.reasoningEffort, request.model);
	}
	return body;
};

// ---------------------------------------------------------------------------
// IMAGEM
// ---------------------------------------------------------------------------

interface ImageGenerationResponse {
	created?: number;
	data?: Array<{ b64_json?: string; media_type?: string; url?: string }>;
}

const dataUriFrom = (entry: { b64_json?: string; media_type?: string; url?: string }): string | null => {
	if (entry.b64_json) {
		return `data:${entry.media_type ?? 'image/png'};base64,${entry.b64_json}`;
	}
	// A rota dedicada documentada não devolve URL, mas alguns provedores por trás
	// do roteador já devolveram; aceitar é grátis e evita uma falha boba.
	if (entry.url) {
		return entry.url;
	}
	return null;
};

// ---------------------------------------------------------------------------
// VOZ
// ---------------------------------------------------------------------------

/**
 * Direções que o contrato aceita mas que `POST /audio/speech` NÃO carrega.
 *
 * O schema da rota foi extraído dos erros de validação Zod do próprio OpenRouter
 * (ela valida o corpo ANTES de autenticar): `model` e `input` obrigatórios, mais
 * `voice`, `response_format` e `speed` — nada de `instructions`, nada de
 * `language`.
 *
 * E o Zod não RECUSA o que não conhece: ele descarta. Um corpo válido com
 * `instructions` junto devolve 401, não 400. Ou seja, mandar a direção "só para
 * ver" não daria erro nenhum — ela evaporaria em silêncio, que é exatamente o
 * defeito que esta função existe para impedir.
 *
 * Deliberadamente NÃO fundimos a direção de tom dentro do `input`: o modelo leria
 * "fale com raiva contida" em voz alta no meio da narração. Entre entregar áudio
 * corrompido e entregar áudio correto com a limitação declarada em voz alta no
 * log e no campo `unsupportedDirectives` da resposta, escolhemos o segundo — o
 * que não podia continuar era a direção sumir sem erro e sem aviso.
 */
export const unsupportedSpeechDirectives = (request: SpeechRequest): string[] => {
	const dropped: string[] = [];
	if (request.instructions?.trim()) {
		dropped.push(`instructions="${request.instructions.trim()}"`);
	}
	if (request.language?.trim()) {
		dropped.push(`language="${request.language.trim()}"`);
	}
	return dropped;
};

export interface OpenRouterOptions {
	timeoutMs?: number;
	retries?: number;
	requestOverrides?: Partial<RequestOptions>;
}

export const createOpenRouterProvider = (
	options: OpenRouterOptions = {}
): TextProvider & ImageProvider & SpeechProvider & TranscriptionProvider => {
	const base = PROVIDER_BASE_URLS.openRouter;

	const requestOptions = (request: { signal?: AbortSignal; label?: string }): RequestOptions => ({
		provider: PROVIDER,
		signal: request.signal,
		label: request.label,
		...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
		...(options.retries !== undefined && { retries: options.retries }),
		...options.requestOverrides,
	});

	const callChat = async (
		request: TextRequest,
		credentials: ProviderCredentials,
		flags: OpenRouterBodyFlags
	): Promise<ChatCompletionResponse> => {
		const key = requireKey(credentials);
		return fetchJson<ChatCompletionResponse>(
			`${base}/chat/completions`,
			{
				method: 'POST',
				headers: jsonHeaders(key),
				body: JSON.stringify(buildOpenRouterChatBody(request, flags)),
			},
			requestOptions(request)
		);
	};

	/**
	 * Com o pivô, TODO o texto do jogo passa por aqui — então a degradação que só
	 * existia no OpenCode Zen virou obrigatória: o primeiro modelo do catálogo que
	 * recusar `reasoning` ou `json_schema` derrubaria a partida com um 400 seco.
	 *
	 * A degradação REMOVE o campo; ela nunca troca o nível de esforço. Descer de
	 * `xhigh` para `medium` produziria outro 400, porque o DeepSeek V4 só declara
	 * `xhigh` e `high` como efforts suportados.
	 */
	const generateText = async (request: TextRequest, credentials: ProviderCredentials): Promise<TextResponse> => {
		const flags: OpenRouterBodyFlags = { includeReasoning: true, includeJsonSchema: true };
		let payload: ChatCompletionResponse | null = null;

		// Até 3 passagens: completa, sem schema, sem reasoning. Cada degradação
		// acontece no máximo uma vez e só em resposta a um 400 específico.
		for (let pass = 0; pass < 3 && payload === null; pass += 1) {
			try {
				payload = await callChat(request, credentials, flags);
			} catch (error) {
				if (!(error instanceof ProviderError)) {
					throw error;
				}
				if (flags.includeJsonSchema && isJsonSchemaRejection(error)) {
					console.warn('🤖 [OpenRouter] structured outputs recusado; repetindo com json_object.');
					flags.includeJsonSchema = false;
					continue;
				}
				if (flags.includeReasoning && isReasoningRejection(error)) {
					console.warn('🤖 [OpenRouter] reasoning recusado; repetindo sem o campo.');
					flags.includeReasoning = false;
					continue;
				}
				throw error;
			}
		}

		const choice = payload?.choices?.[0];
		return {
			text: choice?.message?.content ?? null,
			reasoning: choice?.message?.reasoning ?? choice?.message?.reasoning_content ?? null,
			usage: mapUsage(payload?.usage),
			model: payload?.model ?? request.model,
			provider: PROVIDER,
		};
	};

	const validateCredential = async (credentials: ProviderCredentials): Promise<boolean> => {
		const key = credentials.openrouter?.trim();
		if (!key) {
			return false;
		}
		try {
			await fetchJson<{ data?: unknown }>(
				`${base}/key`,
				{ method: 'GET', headers: jsonHeaders(key) },
				{ provider: PROVIDER, retries: 0, ...options.requestOverrides }
			);
			return true;
		} catch (error) {
			if (error instanceof ProviderError && error.kind === 'invalid_key') {
				return false;
			}
			throw error;
		}
	};

	/**
	 * Caminho de reserva: pedir a imagem pelo `/chat/completions` com
	 * `modalities: ['image','text']`. Só é acionado se a rota dedicada responder
	 * 404/`unsupported`, o que hoje não acontece — mas custa pouco e protege o app
	 * de uma mudança de rota do lado do OpenRouter.
	 */
	const generateImageViaChat = async (request: ImageRequest, key: string): Promise<ImageResponse> => {
		const payload = await fetchJson<ChatCompletionResponse>(
			`${base}/chat/completions`,
			{
				method: 'POST',
				headers: jsonHeaders(key),
				body: JSON.stringify({
					model: request.model,
					messages: [{ role: 'user', content: request.prompt }],
					modalities: ['image', 'text'],
				}),
			},
			requestOptions(request)
		);
		const url = payload.choices?.[0]?.message?.images?.[0]?.image_url?.url;
		if (!url) {
			throw new ProviderError({
				kind: 'bad_response',
				message: `[openrouter] ${request.model} não devolveu imagem no /chat/completions`,
				provider: PROVIDER,
				retryable: false,
			});
		}
		return { dataUri: url, model: request.model, provider: PROVIDER };
	};

	const generateImage = async (request: ImageRequest, credentials: ProviderCredentials): Promise<ImageResponse> => {
		const key = requireKey(credentials);

		let payload: ImageGenerationResponse;
		try {
			payload = await fetchJson<ImageGenerationResponse>(
				`${base}/images/generations`,
				{
					method: 'POST',
					headers: jsonHeaders(key),
					body: JSON.stringify({
						model: request.model,
						prompt: request.prompt,
						n: 1,
						aspect_ratio: ASPECT_RATIOS[request.aspect],
						// `1K` é o default da cadeia e o que cabe no IndexedDB — ver a
						// justificativa completa em `IMAGE_RESOLUTION`. Permite override por
						// request para avatares em 512 (IMAGE_RESOLUTION_AVATAR).
						resolution: request.resolution ?? IMAGE_RESOLUTION,
					}),
				},
				requestOptions(request)
			);
		} catch (error) {
			if (error instanceof ProviderError && error.kind === 'unsupported') {
				console.warn('🖼️ [OpenRouter] rota dedicada indisponível; tentando /chat/completions.');
				return generateImageViaChat(request, key);
			}
			throw error;
		}

		const dataUri = payload.data?.map(dataUriFrom).find((value): value is string => Boolean(value));
		if (!dataUri) {
			throw new ProviderError({
				kind: 'bad_response',
				message: `[openrouter] ${request.model} respondeu sem b64_json utilizável`,
				provider: PROVIDER,
				retryable: false,
			});
		}

		return { dataUri, model: request.model, provider: PROVIDER };
	};

	const synthesizeSpeech = async (
		request: SpeechRequest,
		credentials: ProviderCredentials
	): Promise<SpeechResponse> => {
		const key = requireKey(credentials);

		// A rota valida o corpo antes de autenticar, e o erro Zod expôs o schema:
		// `model` e `input` obrigatórios, mais `voice`, `response_format` e `speed`.
		// Campo desconhecido NÃO é recusado — enviar `instructions` num corpo válido
		// devolve 401 (auth), não 400: o Zod simplesmente o DESCARTA. É por isso que
		// a direção de tom precisa sair em aviso e em `unsupportedDirectives`; se
		// fosse recusada com 400 dava para descobrir sozinho, mas ela some calada.
		const dropped = unsupportedSpeechDirectives(request);
		if (dropped.length > 0) {
			// console.info em vez de warn: o código já documenta que /audio/speech
			// não aceita `instructions` — repetir o aviso a cada chamada flooda o
			// console sem benefício. O campo `unsupportedDirectives` na resposta
			// permite que a UI exponha a limitação se quiser.
			console.info(
				`🔊 [OpenRouter] /audio/speech descartou estes campos (não foram aplicados): ${dropped.join(', ')}. ` +
					'A rota só recebe model, input, voice e response_format.'
			);
		}

		const withDirectives = <T extends SpeechResponse>(response: T): T =>
			dropped.length > 0 ? { ...response, unsupportedDirectives: dropped } : response;

		return fetchAndRead(
			`${base}/audio/speech`,
			{
				method: 'POST',
				headers: jsonHeaders(key),
				body: JSON.stringify({
					model: request.model,
					input: request.text,
					voice: translateVoice(request.model, request.voice),
					response_format: 'mp3',
				}),
			},
			requestOptions(request),
			async (response) => {
				// A rota devolve bytestream cru. Alguns gateways intermediários devolvem
				// JSON com base64; aceitamos os dois para não quebrar por causa disso.
				const contentType = response.headers?.get?.('content-type') ?? '';
				if (contentType.includes('application/json')) {
					const payload = (await response.json()) as { audio?: string; data?: string; b64_json?: string };
					const audioBase64 = payload.audio ?? payload.data ?? payload.b64_json;
					if (!audioBase64) {
						throw new ProviderError({
							kind: 'bad_response',
							message: `[openrouter] ${request.model} respondeu JSON sem áudio em base64`,
							provider: PROVIDER,
							retryable: false,
						});
					}
					return withDirectives({ audioBase64, mimeType: 'audio/mpeg', model: request.model, provider: PROVIDER });
				}

				const buffer = await response.arrayBuffer();
				if (!buffer || buffer.byteLength === 0) {
					throw new ProviderError({
						kind: 'bad_response',
						message: `[openrouter] ${request.model} devolveu áudio vazio`,
						provider: PROVIDER,
						retryable: false,
					});
				}

				return withDirectives({
					audioBase64: arrayBufferToBase64(buffer),
					mimeType: 'audio/mpeg',
					model: request.model,
					provider: PROVIDER,
				});
			}
		);
	};

	const transcribe = async (
		request: TranscriptionRequest,
		credentials: ProviderCredentials
	): Promise<TranscriptionResponse> => {
		const key = requireKey(credentials);
		const form = new FormData();
		const fileName =
			request.audio.type.includes('mp3') || request.audio.type.includes('mpeg') ? 'audio.mp3' : 'audio.webm';
		form.append('file', request.audio, fileName);
		form.append('model', request.model);
		if (request.language) {
			form.append('language', request.language);
		}

		const payload = await fetchJson<{ text?: string }>(
			`${base}/audio/transcriptions`,
			{ method: 'POST', headers: multipartHeaders(key), body: form },
			requestOptions(request)
		);

		if (typeof payload.text !== 'string') {
			throw new ProviderError({
				kind: 'bad_response',
				message: `[openrouter] transcrição sem campo "text"`,
				provider: PROVIDER,
				retryable: false,
			});
		}

		return { text: payload.text, model: request.model, provider: PROVIDER };
	};

	const listVoices = (): readonly string[] => OPENROUTER_VOICES;

	return { id: PROVIDER, generateText, validateCredential, generateImage, synthesizeSpeech, listVoices, transcribe };
};

/** Instância padrão usada pelo roteador. */
export const openRouterProvider = createOpenRouterProvider();
