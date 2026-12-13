/**
 * @fileoverview Roteador de capacidade — escolhe o provedor certo para cada tarefa.
 * @module services/providers
 *
 * Este é o ÚNICO ponto que o resto do app precisa importar. Ele resolve as
 * credenciais, decide qual implementação atende cada capacidade e aplica a
 * cadeia de modelos de reserva.
 *
 * ## Matriz de roteamento (com `OPENCODE_ZEN_ENABLED = false`, que é o padrão)
 * | Capacidade   | Com chave OpenRouter | Só com chave OpenCode   | Sem chave nenhuma       |
 * | ------------ | -------------------- | ----------------------- | ----------------------- |
 * | texto        | `openrouter`         | erro `invalid_key`      | erro `invalid_key`      |
 * | imagem       | `openrouter`         | erro `unsupported`      | erro `unsupported`      |
 * | voz          | `openrouter`         | `web-speech`            | `web-speech`            |
 * | transcrição  | `openrouter`         | `web-speech` (limitado) | `web-speech` (limitado) |
 *
 * **OpenRouter é o provedor único e obrigatório.** UMA chave cobre texto, imagem,
 * voz e transcrição.
 *
 * O OpenCode Zen continua no código como alternativa de texto, mas está
 * DESLIGADO por `OPENCODE_ZEN_ENABLED` — e o desligamento é OBEDECIDO aqui, não
 * só declarado no registry. Com a flag em `true` a coluna do meio volta a ser
 * `opencode-zen` para texto; para imagem e áudio ele nunca serve (rotas 404,
 * catálogo sem esses modelos).
 */

import {
	CREDENTIAL_STORAGE_KEYS,
	IMAGE_MODEL_CHAIN,
	OPENCODE_ZEN_ENABLED,
	PRIMARY_PROVIDER,
	SPEECH_MODEL_CHAIN,
	TASK_MODELS,
	TRANSCRIPTION_FALLBACK_MODEL,
	TRANSCRIPTION_MODEL,
} from '../../constants/models';
import type { AiTask } from '../../constants/models';
import { ProviderError } from './contracts';
import type {
	ChatMessageInput,
	DecisionProvider,
	DecisionRequest,
	DecisionResponse,
	ImageAspect,
	ImageProvider,
	ImageResponse,
	ProviderCredentials,
	SpeechProvider,
	SpeechResponse,
	TextProvider,
	TextRequest,
	TextResponse,
	TranscriptionProvider,
	TranscriptionResponse,
} from './contracts';
import { isFatalForChain } from './http';
import { opencodeZenProvider } from './opencodeZen';
import { openRouterDecisionProvider } from './decisions';
import { openRouterProvider } from './openRouter';
import { webSpeechProvider } from './webSpeech';

export * from './contracts';
export {
	ConcurrencyLimiter,
	computeBackoffDelay,
	fetchAndRead,
	fetchJson,
	fetchWithRetry,
	isFatalForChain,
	mapHttpError,
	parseRetryAfter,
	sharedLimiter,
	toProviderError,
} from './http';
export { parseJsonResponse, tryParseJsonResponse } from './json';
export { isInlineSynthesis, transcribeFromMicrophone, WEB_SPEECH_MIME } from './webSpeech';
export { opencodeZenProvider } from './opencodeZen';
export { openRouterDecisionProvider } from './decisions';
export { openRouterProvider } from './openRouter';
export { webSpeechProvider } from './webSpeech';

const readStorage = (key: string): string | undefined => {
	try {
		if (typeof localStorage === 'undefined') {
			return undefined;
		}
		return localStorage.getItem(key) ?? undefined;
	} catch {
		// Modo privado do Safari lança ao ler localStorage.
		return undefined;
	}
};

/** Primeiro valor não vazio; `''` conta como ausente. */
const firstFilled = (...values: Array<string | undefined>): string | undefined =>
	values.find((value) => Boolean(value?.trim()));

/**
 * Lê as credenciais salvas pelo jogador.
 *
 * A chave do OpenRouter é procurada em TRÊS lugares, nesta ordem: o que o chamador
 * passou, `storywell_openrouter_key` e, por último, `infinitum_api_key`.
 *
 * Essa última é a migração que faltava e que deixava o app morto: a UI atual grava
 * a chave em `infinitum_api_key` (`hooks/useGameEngine.ts`) e NADA no app jamais
 * escreveu `storywell_openrouter_key`. Sem ler a chave legada, `getImageProvider`
 * lançava `unsupported` e todo avatar, cenário, voz e transcrição voltavam vazios.
 * Lendo aqui, o app inteiro funciona sem tocar em um único componente.
 */
export const resolveCredentials = (overrides: Partial<ProviderCredentials> = {}): ProviderCredentials => {
	const openrouter =
		firstFilled(
			overrides.openrouter,
			readStorage(CREDENTIAL_STORAGE_KEYS.openrouter),
			readStorage(CREDENTIAL_STORAGE_KEYS.legacyOpenAi)
		) ?? '';
	const opencode = firstFilled(overrides.opencode, readStorage(CREDENTIAL_STORAGE_KEYS.opencode));
	return { openrouter, ...(opencode ? { opencode } : {}) };
};

/**
 * Há chave do Zen E o Zen está ligado. As duas coisas: `OPENCODE_ZEN_ENABLED`
 * é `false` e uma flag desligada que o roteador ignora não é uma flag, é um
 * comentário. Com ela em `false`, nenhuma chave salva em
 * `storywell_opencode_key` consegue desviar o texto do OpenRouter.
 */
export const hasOpenCodeKey = (credentials: ProviderCredentials): boolean =>
	OPENCODE_ZEN_ENABLED && Boolean(credentials.opencode?.trim());

export const hasOpenRouterKey = (credentials: ProviderCredentials): boolean => Boolean(credentials.openrouter?.trim());

/**
 * OpenRouter primeiro, sempre. O Zen só entra quando o jogador configurou a chave
 * dele, o OpenRouter não tem chave E `OPENCODE_ZEN_ENABLED` está ligado — é uma
 * alternativa explícita e hoje desativada, não o padrão.
 */
export const getTextProvider = (credentials: ProviderCredentials): TextProvider => {
	if (hasOpenRouterKey(credentials)) {
		return openRouterProvider;
	}
	if (hasOpenCodeKey(credentials)) {
		return opencodeZenProvider;
	}
	throw new ProviderError({
		kind: 'invalid_key',
		message: 'Nenhuma chave de IA configurada — informe a chave do OpenRouter para jogar',
		provider: PRIMARY_PROVIDER,
		retryable: false,
	});
};

export const getImageProvider = (credentials: ProviderCredentials): ImageProvider => {
	if (hasOpenRouterKey(credentials)) {
		return openRouterProvider;
	}
	throw new ProviderError({
		kind: 'unsupported',
		message: 'Geração de imagem exige a chave do OpenRouter — o OpenCode Zen não oferece modelos de imagem',
		provider: PRIMARY_PROVIDER,
		retryable: false,
	});
};

export const getSpeechProvider = (credentials: ProviderCredentials): SpeechProvider =>
	hasOpenRouterKey(credentials) ? openRouterProvider : webSpeechProvider;

export const getTranscriptionProvider = (credentials: ProviderCredentials): TranscriptionProvider =>
	hasOpenRouterKey(credentials) ? openRouterProvider : webSpeechProvider;

/**
 * Provedor de decisão (Liquid d1.3-ultra na Decisions API).
 *
 * Não tem fallback de provedor: se a conta não tiver acesso à alpha, o chamador
 * de `services/ai/decision.ts` trata a falha e usa o caminho de chat existente.
 */
export const getDecisionProvider = (credentials: ProviderCredentials): DecisionProvider => {
	if (hasOpenRouterKey(credentials)) {
		return openRouterDecisionProvider;
	}
	throw new ProviderError({
		kind: 'invalid_key',
		message: 'Decisão exige a chave do OpenRouter',
		provider: PRIMARY_PROVIDER,
		retryable: false,
	});
};

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------

/**
 * O OpenRouter identifica todo modelo por `autor/modelo`. O registry
 * (`constants/models.ts`) já entrega os ids qualificados — se um id chegar aqui
 * sem a barra, isso é um erro de registry, não algo para adivinhar: prefixar um
 * autor às cegas mandaria a requisição para um modelo que não existe e o jogador
 * receberia um 404 sem explicação.
 */
const assertQualifiedModel = (model: string): void => {
	if (!model.includes('/')) {
		throw new ProviderError({
			kind: 'unsupported',
			message:
				`[openrouter] o modelo "${model}" não está qualificado — o OpenRouter exige "autor/modelo" ` +
				'(ex.: "deepseek/deepseek-v4-pro"). Corrija o id em constants/models.ts.',
			provider: PRIMARY_PROVIDER,
			retryable: false,
		});
	}
};

export const generateText = async (
	request: TextRequest,
	credentials: ProviderCredentials = resolveCredentials()
): Promise<TextResponse> => {
	const provider = getTextProvider(credentials);
	if (provider.id === 'openrouter') {
		assertQualifiedModel(request.model);
	}
	return provider.generateText(request, credentials);
};

export interface TaskTextOverrides {
	temperature?: number;
	maxTokens?: number;
	jsonSchema?: { name: string; schema: Record<string, unknown> };
	signal?: AbortSignal;
}

/**
 * Atalho preferido para o resto do app: a tarefa escolhe modelo, esforço de
 * raciocínio, temperatura e formato — nenhum chamador precisa saber nome de modelo.
 */
export const generateTextForTask = async (
	task: AiTask,
	messages: ChatMessageInput[],
	credentials: ProviderCredentials = resolveCredentials(),
	overrides: TaskTextOverrides = {}
): Promise<TextResponse> => {
	const config = TASK_MODELS[task];
	return generateText(
		{
			messages,
			model: config.model,
			reasoningEffort: config.reasoningEffort,
			temperature: overrides.temperature ?? config.temperature,
			responseFormat: config.responseFormat,
			label: task,
			...((overrides.maxTokens ?? config.maxTokens) ? { maxTokens: overrides.maxTokens ?? config.maxTokens } : {}),
			...(overrides.jsonSchema && { jsonSchema: overrides.jsonSchema }),
			...(overrides.signal && { signal: overrides.signal }),
		},
		credentials
	);
};

/** Atalho para a Decisions API; mantém credenciais e modelo no registry. */
export const decide = async (
	request: DecisionRequest,
	credentials: ProviderCredentials = resolveCredentials()
): Promise<DecisionResponse> => {
	const provider = getDecisionProvider(credentials);
	return provider.decide(request, credentials);
};

// ---------------------------------------------------------------------------
// Imagem
// ---------------------------------------------------------------------------

export interface GenerateImageOptions {
	aspect?: ImageAspect;
	signal?: AbortSignal;
	label?: string;
	/** Sobrescreve a cadeia padrão; útil em teste. */
	models?: readonly string[];
	/** Resolucao. Ausente = IMAGE_RESOLUTION ('1K'); não usamos 4K. */
	resolution?: string;
}

/**
 * Percorre `IMAGE_MODEL_CHAIN` até um modelo entregar. Erros fatais (chave, quota,
 * cancelamento) interrompem a cadeia na hora — insistir só queimaria tempo.
 */
export const generateImage = async (
	prompt: string,
	credentials: ProviderCredentials = resolveCredentials(),
	options: GenerateImageOptions = {}
): Promise<ImageResponse> => {
	const provider = getImageProvider(credentials);
	const chain = options.models ?? IMAGE_MODEL_CHAIN;
	let lastError: unknown = null;

	for (const model of chain) {
		try {
			return await provider.generateImage(
				{
					prompt,
					model,
					aspect: options.aspect ?? 'square',
					...(options.signal && { signal: options.signal }),
					...(options.label && { label: options.label }),
					...(options.resolution && { resolution: options.resolution }),
				},
				credentials
			);
		} catch (error) {
			if (isFatalForChain(error)) {
				throw error;
			}
			console.warn(`🖼️ [Providers] modelo de imagem "${model}" falhou; tentando o próximo.`, error);
			lastError = error;
			// A cadeia atual é Nano Banana 3 em 1K. Não descer para 4K nem
			// trocar de resolução silenciosamente: o pedido do dono é barato.
		}
	}

	throw lastError instanceof ProviderError
		? lastError
		: new ProviderError({
				kind: 'unknown',
				message: 'Nenhum modelo da cadeia de imagem conseguiu gerar a imagem',
				provider: PRIMARY_PROVIDER,
				retryable: false,
			});
};

// ---------------------------------------------------------------------------
// Voz
// ---------------------------------------------------------------------------

export interface SynthesizeSpeechOptions {
	voice?: string;
	instructions?: string;
	language?: string;
	signal?: AbortSignal;
	label?: string;
	models?: readonly string[];
}

export const synthesizeSpeech = async (
	text: string,
	credentials: ProviderCredentials = resolveCredentials(),
	options: SynthesizeSpeechOptions = {}
): Promise<SpeechResponse> => {
	const provider = getSpeechProvider(credentials);
	const chain = provider.id === 'openrouter' ? (options.models ?? SPEECH_MODEL_CHAIN) : ['web-speech'];
	let lastError: unknown = null;

	for (const model of chain) {
		try {
			return await provider.synthesizeSpeech(
				{
					text,
					model,
					voice: options.voice ?? 'alloy',
					...(options.instructions && { instructions: options.instructions }),
					...(options.language && { language: options.language }),
					...(options.signal && { signal: options.signal }),
					...(options.label && { label: options.label }),
				},
				credentials
			);
		} catch (error) {
			if (isFatalForChain(error)) {
				throw error;
			}
			console.warn(`🔊 [Providers] modelo de voz "${model}" falhou; tentando o próximo.`, error);
			lastError = error;
		}
	}

	throw lastError instanceof ProviderError
		? lastError
		: new ProviderError({
				kind: 'unknown',
				message: 'Nenhum modelo da cadeia de voz conseguiu sintetizar o áudio',
				provider: provider.id,
				retryable: false,
			});
};

// ---------------------------------------------------------------------------
// Transcrição
// ---------------------------------------------------------------------------

export interface TranscribeOptions {
	language?: string;
	model?: string;
	signal?: AbortSignal;
	label?: string;
}

/**
 * Transcreve percorrendo a mesma lógica de cadeia da imagem e da voz:
 * `TRANSCRIPTION_MODEL` e, se ele falhar de forma recuperável,
 * `TRANSCRIPTION_FALLBACK_MODEL` — que é de OUTRO fornecedor (Google contra
 * OpenAI), justamente para uma pane não derrubar os dois.
 *
 * A reserva estava declarada no registry e não era chamada por ninguém: com um
 * modelo só, qualquer indisponibilidade do principal devolvia o microfone morto.
 * `options.model` explícito continua ganhando e desliga a cadeia — quem escolhe
 * o modelo à mão não quer uma segunda tentativa surpresa.
 */
export const transcribe = async (
	audio: Blob,
	credentials: ProviderCredentials = resolveCredentials(),
	options: TranscribeOptions = {}
): Promise<TranscriptionResponse> => {
	const provider = getTranscriptionProvider(credentials);
	const chain = options.model ? [options.model] : [TRANSCRIPTION_MODEL, TRANSCRIPTION_FALLBACK_MODEL];
	let lastError: unknown = null;

	for (const model of chain) {
		try {
			return await provider.transcribe(
				{
					audio,
					model,
					...(options.language && { language: options.language }),
					...(options.signal && { signal: options.signal }),
					...(options.label && { label: options.label }),
				},
				credentials
			);
		} catch (error) {
			if (isFatalForChain(error)) {
				throw error;
			}
			console.warn(`🎙️ [Providers] modelo de transcrição "${model}" falhou; tentando o próximo.`, error);
			lastError = error;
		}
	}

	throw lastError instanceof ProviderError
		? lastError
		: new ProviderError({
				kind: 'unknown',
				message: 'Nenhum modelo da cadeia de transcrição conseguiu transcrever o áudio',
				provider: provider.id,
				retryable: false,
			});
};

/**
 * Valida a chave principal. Só devolve `false` quando a chave é REALMENTE
 * inválida; quota, limite de taxa e falha de rede são relançados para que a UI
 * mostre a causa certa em vez de acusar a chave.
 */
export const validateCredentials = async (
	credentials: ProviderCredentials = resolveCredentials()
): Promise<boolean> => {
	const provider = getTextProvider(credentials);
	return provider.validateCredential(credentials);
};
