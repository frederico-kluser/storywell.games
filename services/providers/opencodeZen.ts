/**
 * @fileoverview OpenCode Zen — provedor de TEXTO (e só de texto).
 * @module services/providers/opencodeZen
 *
 * Base: `https://opencode.ai/zen/v1`, compatível com a API de chat da OpenAI.
 *
 * Fatos verificados empiricamente contra o serviço real:
 * - `GET /models` responde 200 sem autenticação e lista 61 modelos, entre eles
 *   `deepseek-v4-pro`, `deepseek-v4-flash` e `deepseek-v4-flash-free`.
 * - `POST /images/generations`, `/audio/speech` e `/audio/transcriptions` devolvem
 *   404 (HTML da landing page). O catálogo não tem nenhum modelo de imagem, áudio
 *   ou embedding. Por isso este módulo implementa APENAS `TextProvider`.
 * - Erro de autenticação vem em formato PRÓPRIO, diferente do da OpenAI:
 *   `{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}`
 *
 * ## Reasoning — PREMISSA HERDADA, NÃO FATO SONDADO
 * Duas coisas aqui são premissas que NÃO foi possível verificar contra o serviço:
 *
 * 1. que `reasoning_effort` vai no NÍVEL RAIZ do corpo (e não aninhado);
 * 2. que `reasoning_effort` e `thinking` são MUTUAMENTE EXCLUSIVOS (mandar os dois
 *    daria HTTP 400), razão pela qual este módulo nunca envia `thinking`.
 *
 * O motivo de continuarem premissas é concreto: `/chat/completions` autentica
 * ANTES de validar o corpo, e não há chave válida disponível — toda tentativa de
 * sondagem devolve 401 sem chegar perto do validador. Quem tiver uma chave válida
 * deve confirmar as duas e trocar este bloco por fato.
 *
 * O que É fato sondado: o nome do nível máximo. Na API nativa da DeepSeek ele se
 * chama `max`; no OpenRouter, `xhigh`. Daí o mapeamento em `toNativeReasoningEffort`,
 * que só existe para o Zen — o OpenRouter recebe `xhigh` sem tradução.
 *
 * Como o Zen não documenta qual convenção aceita, o provedor DEGRADA: se um 400
 * mencionar o parâmetro de raciocínio, a chamada é repetida uma vez sem ele. Uma
 * requisição jamais falha só porque o modelo ignorava um campo opcional. É essa
 * degradação que torna as premissas acima seguras de carregar: se estiverem
 * erradas, o pedido continua funcionando, só que sem raciocínio explícito.
 */

import { DEEPSEEK_NATIVE_EFFORT_ALIAS, PROVIDER_BASE_URLS } from '../../constants/models';
import { ProviderError } from './contracts';
import type {
	ProviderCredentials,
	ProviderId,
	ReasoningEffort,
	TextProvider,
	TextRequest,
	TextResponse,
	TokenUsage,
} from './contracts';
import { fetchJson, isJsonSchemaRejection, isReasoningRejection } from './http';
import type { RequestOptions } from './http';

const PROVIDER: ProviderId = 'opencode-zen';

/**
 * Converte o esforço normalizado para a convenção NATIVA da DeepSeek.
 * `xhigh` (nome OpenRouter) vira `max` (nome DeepSeek); o resto passa igual.
 *
 * A tabela é `DEEPSEEK_NATIVE_EFFORT_ALIAS`, do registry — não uma segunda cópia
 * do mapeamento aqui. `minimal` não está na tabela porque não é um effort: é o
 * desligamento do raciocínio, e passa cru.
 */
export const toNativeReasoningEffort = (effort: ReasoningEffort): string =>
	DEEPSEEK_NATIVE_EFFORT_ALIAS[effort] ?? effort;

interface ChatCompletionChoice {
	message?: {
		content?: string | null;
		/** Nome nativo da DeepSeek para a cadeia de raciocínio. */
		reasoning_content?: string | null;
		/** Nome normalizado que alguns gateways usam. */
		reasoning?: string | null;
	};
	finish_reason?: string;
}

interface ChatCompletionResponse {
	choices?: ChatCompletionChoice[];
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

interface BodyFlags {
	includeReasoning: boolean;
	includeJsonSchema: boolean;
}

export const buildChatBody = (request: TextRequest, flags: BodyFlags): Record<string, unknown> => {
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
		if (request.jsonSchema && flags.includeJsonSchema) {
			body.response_format = {
				type: 'json_schema',
				json_schema: { name: request.jsonSchema.name, schema: request.jsonSchema.schema, strict: true },
			};
		} else {
			body.response_format = { type: 'json_object' };
		}
	}

	// Raiz do corpo, nunca junto de `thinking` — PREMISSA herdada, não sondada.
	// Ver o bloco "## Reasoning" no topo do arquivo antes de mexer aqui.
	if (request.reasoningEffort && flags.includeReasoning) {
		body.reasoning_effort = toNativeReasoningEffort(request.reasoningEffort);
	}

	return body;
};

/**
 * As regras de degradação vivem em `http.ts` desde que o OpenRouter passou a
 * precisar das MESMAS: com o pivô, todo o jogo passa pelo OpenRouter, e duas
 * cópias da heurística divergiriam no primeiro ajuste.
 */
export { isJsonSchemaRejection, isReasoningRejection } from './http';

const requireKey = (credentials: ProviderCredentials): string => {
	const key = credentials.opencode?.trim();
	if (!key) {
		throw new ProviderError({
			kind: 'invalid_key',
			message: '[opencode-zen] nenhuma chave OpenCode Zen configurada',
			provider: PROVIDER,
			retryable: false,
		});
	}
	return key;
};

export interface OpenCodeZenOptions {
	timeoutMs?: number;
	retries?: number;
	/** Injetável em teste. */
	requestOverrides?: Partial<RequestOptions>;
}

export const createOpenCodeZenProvider = (options: OpenCodeZenOptions = {}): TextProvider => {
	const endpoint = `${PROVIDER_BASE_URLS.opencodeZen}/chat/completions`;

	const call = async (
		request: TextRequest,
		credentials: ProviderCredentials,
		flags: BodyFlags,
	): Promise<ChatCompletionResponse> => {
		const key = requireKey(credentials);
		return fetchJson<ChatCompletionResponse>(
			endpoint,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${key}`,
				},
				body: JSON.stringify(buildChatBody(request, flags)),
			},
			{
				provider: PROVIDER,
				signal: request.signal,
				label: request.label,
				...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
				...(options.retries !== undefined && { retries: options.retries }),
				...options.requestOverrides,
			},
		);
	};

	const generateText = async (
		request: TextRequest,
		credentials: ProviderCredentials,
	): Promise<TextResponse> => {
		const flags: BodyFlags = { includeReasoning: true, includeJsonSchema: true };
		let payload: ChatCompletionResponse | null = null;

		// Até 3 passagens: completa, sem schema, sem reasoning. Cada degradação
		// acontece no máximo uma vez e só em resposta a um 400 específico.
		for (let pass = 0; pass < 3 && payload === null; pass += 1) {
			try {
				payload = await call(request, credentials, flags);
			} catch (error) {
				if (!(error instanceof ProviderError)) {
					throw error;
				}
				if (flags.includeJsonSchema && isJsonSchemaRejection(error)) {
					console.warn('🤖 [OpenCodeZen] structured outputs recusado; repetindo com json_object.');
					flags.includeJsonSchema = false;
					continue;
				}
				if (flags.includeReasoning && isReasoningRejection(error)) {
					console.warn('🤖 [OpenCodeZen] reasoning_effort recusado; repetindo sem o campo.');
					flags.includeReasoning = false;
					continue;
				}
				throw error;
			}
		}

		const choice = payload?.choices?.[0];
		const text = choice?.message?.content ?? null;

		return {
			text,
			reasoning: choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? null,
			usage: mapUsage(payload?.usage),
			model: payload?.model ?? request.model,
			provider: PROVIDER,
		};
	};

	/**
	 * Valida a credencial com a chamada mais barata possível.
	 *
	 * Distingue explicitamente "chave inválida" de "chave boa, problema outro":
	 * só `invalid_key` devolve `false`. Quota estourada, 429 e queda de rede são
	 * RELANÇADOS, porque tratá-los como chave inválida foi exatamente o bug que
	 * mandava o jogador reconfigurar uma chave que estava correta.
	 */
	const validateCredential = async (credentials: ProviderCredentials): Promise<boolean> => {
		try {
			await call(
				{
					messages: [{ role: 'user', content: 'ping' }],
					model: 'deepseek-v4-flash',
					maxTokens: 1,
					temperature: 0,
					label: 'keyValidation',
				},
				credentials,
				{ includeReasoning: false, includeJsonSchema: false },
			);
			return true;
		} catch (error) {
			if (error instanceof ProviderError && error.kind === 'invalid_key') {
				return false;
			}
			throw error;
		}
	};

	return { id: PROVIDER, generateText, validateCredential };
};

/** Instância padrão usada pelo roteador. */
export const opencodeZenProvider: TextProvider = createOpenCodeZenProvider();
