/**
 * @fileoverview Provider Contracts — interfaces congeladas da camada de IA.
 * @module services/providers/contracts
 *
 * Este módulo é o CONTRATO entre o app e os provedores de IA. Ele não contém
 * implementação e não importa nada — é o ponto fixo em torno do qual as
 * implementações (`opencodeZen`, `openRouter`, `webSpeech`) e os consumidores
 * (`services/ai/*`) evoluem de forma independente.
 *
 * Divisão de responsabilidade entre provedores:
 * - **OpenRouter** (`https://openrouter.ai/api/v1`) — provedor ÚNICO e obrigatório:
 *   TEXTO, IMAGEM, VOZ e TRANSCRIÇÃO. Uma chave só cobre o jogo inteiro.
 * - **OpenCode Zen** (`https://opencode.ai/zen/v1`) — alternativa OPCIONAL, e só
 *   para TEXTO. As rotas `/images/generations`, `/audio/speech` e
 *   `/audio/transcriptions` retornam 404 e o catálogo `/v1/models` não expõe
 *   nenhum modelo de imagem, áudio ou embedding (verificado empiricamente).
 * - **Web Speech API** — fallback de voz nativo do browser, sem chave e sem custo.
 */

/**
 * Esforço de raciocínio pedido ao modelo.
 *
 * No OpenRouter o nível de topo se chama `xhigh` e vai no objeto aninhado
 * `reasoning: { effort }`; `minimal` vira raciocínio DESLIGADO
 * (`reasoning: { enabled: false }`), porque não é um effort aceito pelo catálogo
 * do DeepSeek V4 — que declara só `xhigh` e `high`, com `mandatory: false`.
 *
 * O nome `max` pertence à API NATIVA da DeepSeek, não ao OpenRouter.
 *
 * ESTE TIPO É FECHADO DE PROPÓSITO. `low` e `medium` existiam aqui e o adapter
 * os mandava crus para o OpenRouter — que responderia 400, porque
 * `GET /models` declara `supported_efforts: ["xhigh","high"]` para o Pro E para
 * o Flash. Tirá-los da união faz o compilador recusar a reintrodução; para quem
 * chega por JavaScript ou por um `as`, o adapter ainda valida na fronteira
 * (`assertSupportedEffort` em `openRouter.ts`) e falha com a lista aceita no
 * texto do erro, em vez de deixar o jogador ver um 400 sem explicação.
 */
export type ReasoningEffort = 'minimal' | 'high' | 'xhigh';

/**
 * Provedores suportados. `openrouter` é o padrão de TODAS as capacidades;
 * `opencode-zen` é uma alternativa opcional de texto; `web-speech` é o fallback
 * de voz sem chave.
 */
export type ProviderId = 'openrouter' | 'opencode-zen' | 'web-speech';

/** Capacidades que um provedor pode oferecer. */
export type ProviderCapability = 'text' | 'image' | 'speech' | 'transcription' | 'decision';

/** Papéis de mensagem aceitos pelos endpoints de chat. */
export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessageInput {
	role: ChatRole;
	content: string;
}

/**
 * Credenciais fornecidas pelo usuário na tela inicial.
 *
 * `openrouter` é a chave PRINCIPAL e ÚNICA: texto, imagem, voz e transcrição
 * saem todos por ela. `opencode` é OPCIONAL e só existe para quem quiser rotear
 * o texto pelo OpenCode Zen; nenhum caminho do jogo depende dela.
 */
export interface ProviderCredentials {
	openrouter: string;
	opencode?: string;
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
	/** Resolucao ('512' | '1K' | '2K' | '4K'). Ausente = quem chama decide o default. */
	resolution?: string;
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
	/**
	 * Direções pedidas que o provedor NÃO conseguiu aplicar (ex.: tom de voz numa
	 * rota que não tem o campo). Presente só quando algo foi descartado — assim a
	 * limitação fica visível para o chamador, e não só no log.
	 */
	unsupportedDirectives?: readonly string[];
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

/**
 * Pergunta tipada da Decisions API do OpenRouter.
 *
 * O modelo de decisão NÃO gera texto: devolve probabilidade por rótulo. É o
 * contrato que o site usa para o `liquid/d1.3-ultra`.
 */
export type DecisionQuestion =
	| {
			type: 'noul';
			instructions: string;
			criteria: { true: string; false: string };
	  }
	| {
			type: 'choice';
			instructions: string;
			criteria: Record<string, string>;
	  }
	| {
			type: 'score';
			instructions: string;
			criteria: readonly string[];
	  };

export interface DecisionRequest {
	model: string;
	state: string | Record<string, unknown> | unknown[];
	questions: Record<string, DecisionQuestion>;
	signal?: AbortSignal;
	label?: string;
}

export type DecisionAnswer =
	| {
			type: 'noul';
			noul: number;
	  }
	| {
			type: 'choice';
			choice: string;
			confidence: number;
			probabilities: Record<string, number>;
	  }
	| {
			type: 'score';
			score: number;
			confidence: number;
			legend: Record<string, string>;
			probabilities: Record<string, number>;
	  }
	| {
			type: 'refusal';
			reason?: string;
	  };

export interface DecisionResponse {
	answers: Record<string, DecisionAnswer>;
	model: string;
	provider: ProviderId;
	usage?: TokenUsage;
}

export interface DecisionProvider {
	readonly id: ProviderId;
	decide(request: DecisionRequest, credentials: ProviderCredentials): Promise<DecisionResponse>;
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
