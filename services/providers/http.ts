/**
 * @fileoverview HTTP core da camada de provedores — timeout, retry e concorrência.
 * @module services/providers/http
 *
 * Todo tráfego de rede da camada de IA passa por aqui. O módulo resolve os três
 * defeitos estruturais da implementação anterior (que usava o SDK `openai` cru):
 *
 * 1. **Timeout** — nenhuma chamada podia travar para sempre; agora todo `fetch`
 *    nasce com um `AbortController` armado.
 * 2. **Retry** — falhas transitórias (429, 5xx, rede) são repetidas com backoff
 *    exponencial + jitter. Falhas definitivas (401, 402, 404) NUNCA são repetidas.
 * 3. **Concorrência** — a inicialização de história dispara 6+ chamadas em paralelo
 *    e a fila de avatares dispara N; sem teto isso vira 429 garantido. O limitador
 *    serializa o excedente em vez de derrubá-lo.
 *
 * Os formatos de erro dos dois provedores foram capturados empiricamente e são
 * ambos tratados por `parseProviderErrorBody`:
 * - OpenCode Zen: `{"type":"error","error":{"type":"AuthError","message":"..."}}`
 * - OpenRouter:   `{"error":{"message":"...","code":401}}` (note: `code` é NÚMERO)
 * - OpenRouter (validação): `{"success":false,"error":{"name":"ZodError","message":"..."}}`
 */

import { ProviderError } from './contracts';
import type { ProviderErrorKind, ProviderId } from './contracts';

/** Teto de tempo por tentativa. Geração de imagem é o caso lento. */
export const DEFAULT_TIMEOUT_MS = 90_000;
/** Tentativas EXTRA além da primeira. 2 => até 3 chamadas. */
export const DEFAULT_RETRIES = 2;
export const DEFAULT_BASE_DELAY_MS = 500;
export const DEFAULT_MAX_DELAY_MS = 8_000;
/**
 * Espera máxima que aceitamos de um `Retry-After`. Acima disso não adianta
 * fingir que vamos esperar: repetir antes do prazo do servidor dá 429 de novo, e
 * congelar a UI por minutos é pior do que dizer ao jogador o que aconteceu.
 */
export const DEFAULT_MAX_RETRY_AFTER_MS = 30_000;
/** Chamadas simultâneas por processo. 4 é o ponto em que o 429 some. */
export const DEFAULT_CONCURRENCY = 4;

/**
 * Limitador de concorrência por contagem. Não descarta trabalho: enfileira.
 *
 * A ordem de liberação é FIFO, então a primeira chamada pedida é a primeira
 * atendida — importante para a narrativa, que não pode ficar atrás de 20 avatares.
 */
export class ConcurrencyLimiter {
	private readonly max: number;
	private active = 0;
	private readonly waiting: Array<() => void> = [];

	constructor(max: number = DEFAULT_CONCURRENCY) {
		this.max = Math.max(1, Math.floor(max));
	}

	/** Quantas tarefas estão executando agora. */
	get running(): number {
		return this.active;
	}

	/** Quantas tarefas estão na fila esperando vaga. */
	get pending(): number {
		return this.waiting.length;
	}

	async run<T>(task: () => Promise<T>): Promise<T> {
		await this.acquire();
		try {
			return await task();
		} finally {
			this.release();
		}
	}

	private acquire(): Promise<void> {
		if (this.active < this.max) {
			this.active += 1;
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			this.waiting.push(() => {
				this.active += 1;
				resolve();
			});
		});
	}

	private release(): void {
		this.active = Math.max(0, this.active - 1);
		const next = this.waiting.shift();
		if (next) {
			next();
		}
	}
}

/** Limitador compartilhado por toda a aplicação. */
export const sharedLimiter = new ConcurrencyLimiter(DEFAULT_CONCURRENCY);

export interface RequestOptions {
	provider: ProviderId;
	timeoutMs?: number;
	/** Tentativas extra. 0 desliga o retry. */
	retries?: number;
	baseDelayMs?: number;
	maxDelayMs?: number;
	/** Cancelamento externo (troca de história, unmount). */
	signal?: AbortSignal;
	label?: string;
	limiter?: ConcurrencyLimiter;
	/** Injetável para tornar o jitter determinístico em teste. */
	random?: () => number;
	/** Injetável para teste; por padrão usa `setTimeout`. */
	sleep?: (ms: number) => Promise<void>;
	/** Espera máxima aceita de um `Retry-After`. Acima disso a chamada desiste. */
	maxRetryAfterMs?: number;
}

export const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

/**
 * Backoff exponencial com jitter parcial: o atraso fica entre 50% e 100% do
 * valor exponencial. Jitter evita o "thundering herd" de N avatares repetindo
 * exatamente no mesmo milissegundo.
 */
export const computeBackoffDelay = (
	attempt: number,
	baseDelayMs: number = DEFAULT_BASE_DELAY_MS,
	maxDelayMs: number = DEFAULT_MAX_DELAY_MS,
	random: () => number = Math.random,
): number => {
	const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt));
	const half = exponential / 2;
	return Math.round(half + half * random());
};

/**
 * Lê o `Retry-After` (RFC 9110 §10.2.3), que vem em UM de dois formatos:
 * `delay-seconds` (`Retry-After: 120`) ou `HTTP-date`
 * (`Retry-After: Thu, 01 Jan 2026 00:00:30 GMT`).
 *
 * @returns Espera em milissegundos, ou `null` quando o header não veio ou não é
 *          nenhum dos dois formatos. Data no passado vira `0` — o servidor já
 *          liberou.
 */
export const parseRetryAfter = (value: string | null | undefined, now: number = Date.now()): number | null => {
	if (!value) {
		return null;
	}
	const trimmed = value.trim();
	if (!trimmed) {
		return null;
	}

	if (/^\d+$/.test(trimmed)) {
		return Number(trimmed) * 1000;
	}

	// Numérico mas fora do formato (`-5`, `1.5`): NÃO é delay-seconds válido, e
	// `Date.parse` aceitaria `-5` como um ano. Recusar é mais honesto que adivinhar.
	if (/^[+-]?[\d.]+$/.test(trimmed)) {
		return null;
	}

	const timestamp = Date.parse(trimmed);
	if (Number.isNaN(timestamp)) {
		return null;
	}
	return Math.max(0, timestamp - now);
};

/**
 * Falhas que não adianta tentar no PRÓXIMO MODELO da cadeia — a chave, a conta
 * ou o cancelamento valem para todos eles igualmente.
 *
 * Vive aqui (e não no roteador) para que o roteador e `scripts/verify-providers`
 * usem literalmente a MESMA regra: duas cópias divergiriam, e foi exatamente isso
 * que fez o script queimar 6 requisições para redescobrir o mesmo 401.
 */
export const isFatalForChain = (error: unknown): boolean =>
	error instanceof ProviderError &&
	(error.kind === 'invalid_key' || error.kind === 'insufficient_quota' || error.kind === 'aborted');

export interface ParsedProviderErrorBody {
	message?: string;
	/** Código textual (`insufficient_quota`, `AuthError`, ...). */
	code?: string;
	/** Código numérico, quando o provedor manda status no corpo. */
	status?: number;
}

/**
 * Normaliza os três formatos de erro observados em produção num só objeto.
 * Corpo em HTML (a landing page que o Zen devolve em rota 404) vira `{}`.
 */
export const parseProviderErrorBody = (raw: string | null | undefined): ParsedProviderErrorBody => {
	if (!raw) {
		return {};
	}
	const trimmed = raw.trim();
	if (!trimmed || trimmed.startsWith('<')) {
		return {};
	}

	let payload: unknown;
	try {
		payload = JSON.parse(trimmed);
	} catch {
		// Corpo em texto puro: aproveita como mensagem, truncado.
		return { message: trimmed.slice(0, 400) };
	}

	if (!payload || typeof payload !== 'object') {
		return { message: trimmed.slice(0, 400) };
	}

	const root = payload as Record<string, unknown>;
	const inner = (root.error ?? root) as Record<string, unknown>;
	if (!inner || typeof inner !== 'object') {
		return {};
	}

	const result: ParsedProviderErrorBody = {};

	const message = inner.message ?? root.message;
	if (typeof message === 'string') {
		result.message = message;
	}

	// `code` textual (OpenAI), `type` textual (OpenCode Zen), `name` (ZodError).
	const rawCode = inner.code ?? inner.type ?? inner.name;
	if (typeof rawCode === 'string') {
		result.code = rawCode;
	} else if (typeof rawCode === 'number') {
		result.status = rawCode;
	}

	return result;
};

const mentions = (error: ProviderError, patterns: readonly string[]): boolean => {
	const message = error.message.toLowerCase();
	return patterns.some((pattern) => message.includes(pattern));
};

/**
 * Um 400 que reclama do campo de raciocínio — degradável removendo o campo.
 *
 * Exige status 400 **E** menção explícita ao parâmetro: um 400 genérico (contexto
 * estourado, prompt inválido) não pode disparar degradação, senão mascararíamos
 * o erro real repetindo uma chamada que ia falhar de novo.
 */
export const isReasoningRejection = (error: ProviderError): boolean =>
	error.status === 400 && mentions(error, ['reasoning', 'thinking', 'effort']);

/** Um 400 que reclama de structured outputs — degradável para `json_object`. */
export const isJsonSchemaRejection = (error: ProviderError): boolean =>
	error.status === 400 && mentions(error, ['json_schema', 'response_format', 'structured']);

const CONTENT_POLICY_HINTS = ['content_policy', 'content policy', 'safety', 'moderation', 'not allowed'];
const QUOTA_HINTS = ['quota', 'insufficient_credit', 'insufficient credits', 'billing', 'payment required'];

const includesAny = (haystack: string, needles: readonly string[]): boolean =>
	needles.some((needle) => haystack.includes(needle));

/** Classificação textual — vale para os códigos que os provedores mandam no corpo. */
const classifyCode = (code: string): ProviderErrorKind | null => {
	const normalized = code.toLowerCase();
	if (normalized === 'autherror' || normalized === 'invalid_api_key' || normalized === 'invalid_request_key') {
		return 'invalid_key';
	}
	if (normalized === 'insufficient_quota') {
		return 'insufficient_quota';
	}
	if (normalized === 'rate_limit_exceeded' || normalized === 'ratelimiterror') {
		return 'rate_limit';
	}
	if (normalized === 'content_policy_violation') {
		return 'content_policy';
	}
	if (normalized === 'zoderror') {
		return 'bad_response';
	}
	return null;
};

const RETRYABLE_KINDS: ReadonlySet<ProviderErrorKind> = new Set<ProviderErrorKind>([
	'rate_limit',
	'timeout',
	'network',
]);

/** Traduz status HTTP + corpo em uma falha classificada e estável. */
export const classifyHttpFailure = (
	status: number,
	body: ParsedProviderErrorBody,
): { kind: ProviderErrorKind; retryable: boolean } => {
	const haystack = `${body.code ?? ''} ${body.message ?? ''}`.toLowerCase();

	if (body.code) {
		const byCode = classifyCode(body.code);
		if (byCode) {
			return { kind: byCode, retryable: RETRYABLE_KINDS.has(byCode) };
		}
	}

	switch (status) {
		case 400:
			if (includesAny(haystack, CONTENT_POLICY_HINTS)) {
				return { kind: 'content_policy', retryable: false };
			}
			return { kind: 'bad_response', retryable: false };
		case 401:
		case 403:
			return { kind: 'invalid_key', retryable: false };
		case 402:
			return { kind: 'insufficient_quota', retryable: false };
		case 404:
		case 405:
			return { kind: 'unsupported', retryable: false };
		case 408:
			return { kind: 'timeout', retryable: true };
		case 413:
		case 422:
			return { kind: 'bad_response', retryable: false };
		case 429:
			if (includesAny(haystack, QUOTA_HINTS)) {
				return { kind: 'insufficient_quota', retryable: false };
			}
			return { kind: 'rate_limit', retryable: true };
		default:
			break;
	}

	if (status >= 500) {
		return { kind: 'network', retryable: true };
	}
	return { kind: 'unknown', retryable: false };
};

/** Constrói o `ProviderError` a partir de uma resposta HTTP malsucedida. */
export const mapHttpError = (status: number, rawBody: string | null, provider: ProviderId): ProviderError => {
	const body = parseProviderErrorBody(rawBody);
	const { kind, retryable } = classifyHttpFailure(status, body);
	const detail = body.message ?? body.code ?? `HTTP ${status}`;
	return new ProviderError({
		kind,
		message: `[${provider}] ${detail}`,
		status,
		provider,
		retryable,
	});
};

/** Envelopa qualquer exceção de rede/abort num `ProviderError` classificado. */
export const toProviderError = (error: unknown, provider: ProviderId): ProviderError => {
	if (error instanceof ProviderError) {
		return error;
	}
	const message = error instanceof Error ? error.message : String(error);
	const name = error instanceof Error ? error.name : '';
	if (name === 'AbortError') {
		return new ProviderError({ kind: 'aborted', message: `[${provider}] ${message}`, provider, retryable: false });
	}
	return new ProviderError({ kind: 'network', message: `[${provider}] ${message}`, provider, retryable: true });
};

const readBodySafely = async (response: Response): Promise<string | null> => {
	try {
		return await response.text();
	} catch {
		return null;
	}
};

const readRetryAfter = (response: Response): number | null => {
	// Os mocks de teste montam `headers` como um objeto simples; o encadeamento
	// opcional evita explodir quando `get` não existe.
	const raw = response.headers?.get?.('retry-after') ?? null;
	return parseRetryAfter(raw);
};

/**
 * `fetch` endurecido: passa pelo limitador, arma timeout por tentativa e repete
 * apenas o que faz sentido repetir.
 *
 * O `consume` roda DENTRO da janela de timeout. Essa é a diferença que importa:
 * um gateway que devolve cabeçalhos e trava o stream do corpo penduraria a
 * promessa para sempre se o prazo terminasse ao receber os cabeçalhos.
 */
export const fetchAndRead = async <T>(
	url: string,
	init: RequestInit,
	options: RequestOptions,
	consume: (response: Response) => Promise<T>,
): Promise<T> => {
	const {
		provider,
		timeoutMs = DEFAULT_TIMEOUT_MS,
		retries = DEFAULT_RETRIES,
		baseDelayMs = DEFAULT_BASE_DELAY_MS,
		maxDelayMs = DEFAULT_MAX_DELAY_MS,
		maxRetryAfterMs = DEFAULT_MAX_RETRY_AFTER_MS,
		signal,
		limiter = sharedLimiter,
		random = Math.random,
		sleep: sleepFn = sleep,
	} = options;

	const execute = async (): Promise<T> => {
		let lastError: ProviderError | null = null;

		for (let attempt = 0; attempt <= retries; attempt += 1) {
			if (signal?.aborted) {
				throw new ProviderError({
					kind: 'aborted',
					message: `[${provider}] request aborted by caller`,
					provider,
					retryable: false,
				});
			}

			const controller = new AbortController();
			let timedOut = false;
			let retryAfterMs: number | null = null;
			const timer = setTimeout(() => {
				timedOut = true;
				controller.abort();
			}, timeoutMs);

			const forwardAbort = () => controller.abort();
			signal?.addEventListener('abort', forwardAbort);

			try {
				const response = await fetch(url, { ...init, signal: controller.signal });

				if (response.ok) {
					// Ainda sob o mesmo timer: se o corpo travar, o abort dispara.
					return await consume(response);
				}

				retryAfterMs = readRetryAfter(response);
				const rawBody = await readBodySafely(response);
				lastError = mapHttpError(response.status, rawBody, provider);
			} catch (error) {
				if (timedOut) {
					lastError = new ProviderError({
						kind: 'timeout',
						message: `[${provider}] request timed out after ${timeoutMs}ms`,
						provider,
						retryable: true,
					});
				} else if (signal?.aborted) {
					lastError = new ProviderError({
						kind: 'aborted',
						message: `[${provider}] request aborted by caller`,
						provider,
						retryable: false,
					});
				} else {
					lastError = toProviderError(error, provider);
				}
			} finally {
				clearTimeout(timer);
				signal?.removeEventListener('abort', forwardAbort);
			}

			if (!lastError.retryable || attempt === retries) {
				throw lastError;
			}

			// O servidor mandou quando voltar: essa é a única espera que funciona.
			// Se ele pediu mais do que podemos esperar, desistimos AGORA — repetir
			// antes do prazo só devolveria o mesmo 429 e queimaria as tentativas.
			if (retryAfterMs !== null) {
				if (retryAfterMs > maxRetryAfterMs) {
					console.warn(
						`⏳ [${provider}] Retry-After pediu ${Math.round(retryAfterMs / 1000)}s, acima do teto de ` +
							`${Math.round(maxRetryAfterMs / 1000)}s — desistindo em vez de repetir cedo demais.`,
					);
					throw lastError;
				}
				await sleepFn(retryAfterMs);
				continue;
			}

			await sleepFn(computeBackoffDelay(attempt, baseDelayMs, maxDelayMs, random));
		}

		/* istanbul ignore next -- o laço sempre retorna ou lança antes daqui. */
		throw (
			lastError ??
			new ProviderError({ kind: 'unknown', message: `[${provider}] request failed`, provider, retryable: false })
		);
	};

	return limiter.run(execute);
};

/**
 * Variante que entrega a `Response` ainda não consumida.
 *
 * ATENÇÃO: aqui o prazo cobre só até os CABEÇALHOS — quem consome o corpo depois
 * fica sem rede de segurança. Prefira `fetchAndRead`, que mantém o timeout armado
 * durante a leitura. Mantida porque faz parte da superfície pública do módulo.
 */
export const fetchWithRetry = async (
	url: string,
	init: RequestInit,
	options: RequestOptions,
): Promise<Response> => fetchAndRead(url, init, options, async (response) => response);

/** Açúcar para as rotas JSON, que são a maioria. */
export const fetchJson = async <T>(url: string, init: RequestInit, options: RequestOptions): Promise<T> =>
	fetchAndRead(url, init, options, async (response) => {
		// `.text()` DIRETO, sem engolir a exceção: se o corpo travar, o abort do
		// timeout precisa subir para ser classificado como `timeout` (retentável)
		// em vez de virar um `bad_response` que mente sobre a causa.
		const raw = await response.text();
		if (!raw) {
			throw new ProviderError({
				kind: 'bad_response',
				message: `[${options.provider}] empty response body`,
				provider: options.provider,
				retryable: false,
			});
		}
		try {
			return JSON.parse(raw) as T;
		} catch {
			throw new ProviderError({
				kind: 'bad_response',
				message: `[${options.provider}] response was not valid JSON: ${raw.slice(0, 200)}`,
				provider: options.provider,
				retryable: false,
			});
		}
	});
