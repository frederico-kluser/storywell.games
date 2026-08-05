/**
 * @fileoverview Provider Contracts — interfaces congeladas da camada de IA.
 * @module services/providers/contracts
 *
 * Este módulo é o CONTRATO entre o app e os provedores de IA. Ele não contém
 * implementação e não importa nada — é o ponto fixo em torno do qual as
 * implementações (`opencodeZen`, `openRouter`, `webSpeech`) e os consumidores
 * (`services/ai/*`) evoluem de forma independente.
 *
 * Divisão de responsabilidade entre provedores (verificada empiricamente):
 * - **OpenCode Zen** (`https://opencode.ai/zen/v1`) — TEXTO apenas. As rotas
 *   `/images/generations`, `/audio/speech` e `/audio/transcriptions` retornam 404;
 *   o catálogo `/v1/models` não expõe nenhum modelo de imagem, áudio ou embedding.
 * - **OpenRouter** (`https://openrouter.ai/api/v1`) — IMAGEM e VOZ.
 * - **Web Speech API** — fallback de voz nativo do browser, sem chave e sem custo.
 */

/**
 * Esforço de raciocínio pedido ao modelo.
 *
 * Mapeamento para a API nativa da DeepSeek: `xhigh` ↔ `reasoning_effort: 'max'`,
 * `minimal` ↔ raciocínio desligado. O OpenRouter aceita estes valores diretamente
 * no campo normalizado `reasoning.effort`.
 */
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/** Provedores suportados. */
export type ProviderId = 'opencode-zen' | 'openrouter' | 'web-speech';

/** Capacidades que um provedor pode oferecer. */
export type ProviderCapability = 'text' | 'image' | 'speech' | 'transcription';

/** Papéis de mensagem aceitos pelos endpoints de chat. */
export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessageInput {
	role: ChatRole;
	content: string;
}

/**
 * Credenciais fornecidas pelo usuário na tela inicial.
 *
 * `opencode` é a chave PRINCIPAL (texto). `openrouter` habilita imagem e voz;
 * sem ela o app degrada graciosamente (imagem desabilitada, voz via Web Speech).
 */
export interface ProviderCredentials {
	opencode: string;
	openrouter?: string;
}

export interface TextRequest {
	messages: ChatMessageInput[];
	model: string;
	/** Ausente = o provedor não envia o campo e o modelo decide. */
	reasoningEffort?: ReasoningEffort;
	temperature?: number;
	maxTokens?: number;
	/** `json` pede um objeto JSON; `text` pede prosa livre. */
	responseFormat?: 'json' | 'text';
	/** Schema JSON para structured outputs, quando o modelo suportar. */
	jsonSchema?: { name: string; schema: Record<string, unknown> };
	/** Aborta a requisição — usado pelo timeout e pela troca de história. */
	signal?: AbortSignal;
	/** Rótulo curto para logs e telemetria (ex.: 'gameMaster'). */
	label?: string;
}

export interface TextResponse {
	text: string | null;
	/** Cadeia de raciocínio, quando o modelo a expõe. Nunca é mostrada ao jogador. */
	reasoning?: string | null;
	usage?: TokenUsage;
	model: string;
	provider: ProviderId;
}

export interface TokenUsage {
	promptTokens: number;
	completionTokens: number;
	totalTokens: number;
	/** Tokens servidos do cache do provedor, quando reportado. */
	cachedTokens?: number;
}

export type ImageAspect = 'square' | 'landscape' | 'portrait';

export interface ImageRequest {
	prompt: string;
	model: string;
	aspect: ImageAspect;
	signal?: AbortSignal;
	label?: string;
}

export interface ImageResponse {
	/** Data URI pronto para `<img src>`. */
	dataUri: string;
	model: string;
	provider: ProviderId;
}

export interface SpeechRequest {
	text: string;
	model: string;
	voice: string;
	/** Direção de tom/emoção, quando o modelo suportar. */
	instructions?: string;
	/** Código ISO do idioma, para provedores que aceitam a dica. */
	language?: string;
	signal?: AbortSignal;
	label?: string;
}

export interface SpeechResponse {
	/** Áudio MP3 em base64, SEM o prefixo `data:`. */
	audioBase64: string;
	mimeType: string;
	model: string;
	provider: ProviderId;
}

export interface TranscriptionRequest {
	audio: Blob;
	model: string;
	language?: string;
	signal?: AbortSignal;
	label?: string;
}

export interface TranscriptionResponse {
	text: string;
	model: string;
	provider: ProviderId;
}

/** Classificação de falha, estável entre provedores. */
export type ProviderErrorKind =
	| 'invalid_key'
	| 'insufficient_quota'
	| 'rate_limit'
	| 'timeout'
	| 'aborted'
	| 'content_policy'
	| 'bad_response'
	| 'network'
	| 'unsupported'
	| 'unknown';

export interface ProviderFailure {
	kind: ProviderErrorKind;
	message: string;
	/** Status HTTP, quando houve resposta. */
	status?: number;
	provider: ProviderId;
	/** Se true, a chamada pode ser repetida com backoff. */
	retryable: boolean;
}

/** Erro lançado por qualquer implementação de provedor. */
export class ProviderError extends Error implements ProviderFailure {
	public readonly kind: ProviderErrorKind;
	public readonly status?: number;
	public readonly provider: ProviderId;
	public readonly retryable: boolean;

	constructor(failure: ProviderFailure) {
		super(failure.message);
		this.name = 'ProviderError';
		this.kind = failure.kind;
		this.status = failure.status;
		this.provider = failure.provider;
		this.retryable = failure.retryable;
	}
}

export interface TextProvider {
	readonly id: ProviderId;
	generateText(request: TextRequest, credentials: ProviderCredentials): Promise<TextResponse>;
	/** Valida a credencial com a chamada mais barata possível. */
	validateCredential(credentials: ProviderCredentials): Promise<boolean>;
}

export interface ImageProvider {
	readonly id: ProviderId;
	generateImage(request: ImageRequest, credentials: ProviderCredentials): Promise<ImageResponse>;
}

export interface SpeechProvider {
	readonly id: ProviderId;
	synthesizeSpeech(request: SpeechRequest, credentials: ProviderCredentials): Promise<SpeechResponse>;
	/** Vozes disponíveis neste provedor. */
	listVoices(): readonly string[];
}

export interface TranscriptionProvider {
	readonly id: ProviderId;
	transcribe(request: TranscriptionRequest, credentials: ProviderCredentials): Promise<TranscriptionResponse>;
}
