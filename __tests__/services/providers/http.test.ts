import {
	ConcurrencyLimiter,
	classifyHttpFailure,
	computeBackoffDelay,
	fetchAndRead,
	fetchJson,
	fetchWithRetry,
	isFatalForChain,
	mapHttpError,
	parseProviderErrorBody,
	parseRetryAfter,
	toProviderError,
} from '../../../services/providers/http';
import { ProviderError } from '../../../services/providers/contracts';

const mockResponse = (
	status: number,
	body: string,
	headers: Record<string, string> = {},
): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
		text: async () => body,
		json: async () => JSON.parse(body),
		arrayBuffer: async () => new ArrayBuffer(0),
	}) as unknown as Response;

const abortError = (): Error => {
	const error = new Error('The operation was aborted.');
	error.name = 'AbortError';
	return error;
};

describe('services/providers/http', () => {
	beforeEach(() => {
		global.fetch = jest.fn();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	describe('ConcurrencyLimiter', () => {
		it('nunca ultrapassa o teto de tarefas simultâneas', async () => {
			const limiter = new ConcurrencyLimiter(2);
			let running = 0;
			let peak = 0;

			const task = () =>
				limiter.run(async () => {
					running += 1;
					peak = Math.max(peak, running);
					await new Promise((resolve) => setTimeout(resolve, 5));
					running -= 1;
					return true;
				});

			await Promise.all([task(), task(), task(), task(), task()]);

			expect(peak).toBe(2);
			expect(limiter.running).toBe(0);
			expect(limiter.pending).toBe(0);
		});

		it('libera a vaga mesmo quando a tarefa falha', async () => {
			const limiter = new ConcurrencyLimiter(1);
			await expect(limiter.run(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
			await expect(limiter.run(async () => 'ok')).resolves.toBe('ok');
			expect(limiter.running).toBe(0);
		});

		it('atende a fila em ordem FIFO', async () => {
			const limiter = new ConcurrencyLimiter(1);
			const order: number[] = [];
			await Promise.all(
				[1, 2, 3].map((n) =>
					limiter.run(async () => {
						order.push(n);
					}),
				),
			);
			expect(order).toEqual([1, 2, 3]);
		});

		it('trata teto inválido como 1', async () => {
			const limiter = new ConcurrencyLimiter(0);
			await expect(limiter.run(async () => 'ok')).resolves.toBe('ok');
		});
	});

	describe('computeBackoffDelay', () => {
		it('cresce exponencialmente', () => {
			expect(computeBackoffDelay(0, 1000, 60000, () => 0)).toBe(500);
			expect(computeBackoffDelay(1, 1000, 60000, () => 0)).toBe(1000);
			expect(computeBackoffDelay(2, 1000, 60000, () => 0)).toBe(2000);
		});

		it('aplica jitter entre 50% e 100% do valor exponencial', () => {
			expect(computeBackoffDelay(1, 1000, 60000, () => 0)).toBe(1000);
			expect(computeBackoffDelay(1, 1000, 60000, () => 1)).toBe(2000);
			expect(computeBackoffDelay(1, 1000, 60000, () => 0.5)).toBe(1500);
		});

		it('respeita o teto máximo', () => {
			expect(computeBackoffDelay(20, 1000, 4000, () => 1)).toBe(4000);
		});
	});

	describe('parseProviderErrorBody', () => {
		it('entende o formato do OpenCode Zen', () => {
			const raw = '{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}';
			expect(parseProviderErrorBody(raw)).toEqual({ message: 'Invalid API key.', code: 'AuthError' });
		});

		it('entende o formato do OpenRouter com code numérico', () => {
			const raw = '{"error":{"message":"User not found.","code":401}}';
			expect(parseProviderErrorBody(raw)).toEqual({ message: 'User not found.', status: 401 });
		});

		it('entende o formato de validação Zod do OpenRouter', () => {
			const raw = '{"success":false,"error":{"name":"ZodError","message":"campo faltando"}}';
			expect(parseProviderErrorBody(raw)).toEqual({ message: 'campo faltando', code: 'ZodError' });
		});

		it('entende o formato clássico da OpenAI', () => {
			const raw = '{"error":{"message":"Você excedeu a cota","code":"insufficient_quota"}}';
			expect(parseProviderErrorBody(raw)).toEqual({
				message: 'Você excedeu a cota',
				code: 'insufficient_quota',
			});
		});

		it('devolve vazio para HTML (landing page do 404)', () => {
			expect(parseProviderErrorBody('<!DOCTYPE html><html></html>')).toEqual({});
		});

		it('devolve vazio para corpo ausente', () => {
			expect(parseProviderErrorBody(null)).toEqual({});
			expect(parseProviderErrorBody('')).toEqual({});
		});

		it('usa texto puro como mensagem', () => {
			expect(parseProviderErrorBody('Service Unavailable')).toEqual({ message: 'Service Unavailable' });
		});
	});

	describe('classifyHttpFailure', () => {
		it.each([
			[401, {}, 'invalid_key', false],
			[403, {}, 'invalid_key', false],
			[402, {}, 'insufficient_quota', false],
			[404, {}, 'unsupported', false],
			[408, {}, 'timeout', true],
			[422, {}, 'bad_response', false],
			[429, {}, 'rate_limit', true],
			[500, {}, 'network', true],
			[503, {}, 'network', true],
			[418, {}, 'unknown', false],
		])('status %i => %s', (status, body, kind, retryable) => {
			expect(classifyHttpFailure(status as number, body)).toEqual({ kind, retryable });
		});

		it('429 que menciona quota vira insufficient_quota e não é retentável', () => {
			expect(classifyHttpFailure(429, { message: 'You exceeded your quota' })).toEqual({
				kind: 'insufficient_quota',
				retryable: false,
			});
		});

		it('400 de política de conteúdo é classificado como content_policy', () => {
			expect(classifyHttpFailure(400, { message: 'Rejected by content policy' })).toEqual({
				kind: 'content_policy',
				retryable: false,
			});
		});

		it('400 comum é bad_response', () => {
			expect(classifyHttpFailure(400, { message: 'missing field' })).toEqual({
				kind: 'bad_response',
				retryable: false,
			});
		});

		it('AuthError do Zen vira invalid_key mesmo com status estranho', () => {
			expect(classifyHttpFailure(500, { code: 'AuthError' })).toEqual({
				kind: 'invalid_key',
				retryable: false,
			});
		});
	});

	describe('mapHttpError / toProviderError', () => {
		it('marca o provedor na mensagem', () => {
			const error = mapHttpError(401, '{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}', 'opencode-zen');
			expect(error).toBeInstanceOf(ProviderError);
			expect(error.kind).toBe('invalid_key');
			expect(error.status).toBe(401);
			expect(error.provider).toBe('opencode-zen');
			expect(error.message).toContain('[opencode-zen]');
			expect(error.message).toContain('Invalid API key.');
		});

		it('classifica AbortError como aborted', () => {
			expect(toProviderError(abortError(), 'openrouter').kind).toBe('aborted');
		});

		it('classifica erro genérico como network retentável', () => {
			const error = toProviderError(new TypeError('Failed to fetch'), 'openrouter');
			expect(error.kind).toBe('network');
			expect(error.retryable).toBe(true);
		});

		it('devolve o mesmo ProviderError sem re-embrulhar', () => {
			const original = new ProviderError({
				kind: 'rate_limit',
				message: 'x',
				provider: 'openrouter',
				retryable: true,
			});
			expect(toProviderError(original, 'openrouter')).toBe(original);
		});
	});

	describe('fetchWithRetry', () => {
		const options = { provider: 'opencode-zen' as const, sleep: async () => undefined, random: () => 0 };

		it('devolve a resposta quando dá certo de primeira', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, '{"ok":true}'));
			const response = await fetchWithRetry('https://x', {}, options);
			expect(response.status).toBe(200);
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('repete em 500 e sucede na segunda tentativa', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(mockResponse(500, 'boom'))
				.mockResolvedValueOnce(mockResponse(200, '{"ok":true}'));

			const response = await fetchWithRetry('https://x', {}, options);
			expect(response.status).toBe(200);
			expect(global.fetch).toHaveBeenCalledTimes(2);
		});

		it('repete em 429 até esgotar e então lança rate_limit', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(429, 'slow down'));

			await expect(fetchWithRetry('https://x', {}, { ...options, retries: 2 })).rejects.toMatchObject({
				kind: 'rate_limit',
			});
			expect(global.fetch).toHaveBeenCalledTimes(3);
		});

		it('NÃO repete em 401', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(401, '{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}'),
			);

			await expect(fetchWithRetry('https://x', {}, options)).rejects.toMatchObject({ kind: 'invalid_key' });
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('NÃO repete em 404 (rota inexistente)', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(404, '<!DOCTYPE html>'));

			await expect(fetchWithRetry('https://x', {}, options)).rejects.toMatchObject({ kind: 'unsupported' });
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('honra retries: 0', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(503, 'down'));
			await expect(fetchWithRetry('https://x', {}, { ...options, retries: 0 })).rejects.toMatchObject({
				kind: 'network',
			});
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('aplica o atraso calculado entre tentativas', async () => {
			const sleepSpy = jest.fn(async () => undefined);
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(mockResponse(500, 'boom'))
				.mockResolvedValueOnce(mockResponse(200, 'ok'));

			await fetchWithRetry(
				'https://x',
				{},
				{ provider: 'opencode-zen', sleep: sleepSpy, random: () => 0, baseDelayMs: 1000 },
			);

			expect(sleepSpy).toHaveBeenCalledTimes(1);
			expect(sleepSpy).toHaveBeenCalledWith(500);
		});

		it('rejeita de imediato quando o signal já veio abortado', async () => {
			const controller = new AbortController();
			controller.abort();

			await expect(
				fetchWithRetry('https://x', {}, { ...options, signal: controller.signal }),
			).rejects.toMatchObject({ kind: 'aborted' });
			expect(global.fetch).not.toHaveBeenCalled();
		});

		it('classifica estouro de tempo como timeout (timers falsos)', async () => {
			jest.useFakeTimers();
			(global.fetch as jest.Mock).mockImplementation(
				(_url: string, init: RequestInit) =>
					new Promise((_resolve, reject) => {
						init.signal?.addEventListener('abort', () => reject(abortError()));
					}),
			);

			const promise = fetchWithRetry(
				'https://x',
				{},
				{ provider: 'opencode-zen', timeoutMs: 1000, retries: 0, sleep: async () => undefined },
			);
			const assertion = expect(promise).rejects.toMatchObject({ kind: 'timeout', retryable: true });

			await jest.advanceTimersByTimeAsync(1000);
			await assertion;
			jest.useRealTimers();
		});

		it('faz backoff real com timers falsos', async () => {
			jest.useFakeTimers();
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(mockResponse(500, 'boom'))
				.mockResolvedValueOnce(mockResponse(200, 'ok'));

			const promise = fetchWithRetry(
				'https://x',
				{},
				{ provider: 'opencode-zen', retries: 1, baseDelayMs: 1000, random: () => 0 },
			);

			await jest.advanceTimersByTimeAsync(500);
			await expect(promise).resolves.toMatchObject({ status: 200 });
			jest.useRealTimers();
		});
	});

	describe('fetchJson', () => {
		it('parseia o corpo JSON', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, '{"a":1}'));
			await expect(fetchJson('https://x', {}, { provider: 'openrouter' })).resolves.toEqual({ a: 1 });
		});

		it('lança bad_response quando o corpo não é JSON', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, 'não é json'));
			await expect(fetchJson('https://x', {}, { provider: 'openrouter' })).rejects.toMatchObject({
				kind: 'bad_response',
			});
		});
	});

	// -------------------------------------------------------------------------
	// D4 — o prazo precisa cobrir a LEITURA do corpo, não só os cabeçalhos
	// -------------------------------------------------------------------------

	describe('D4 — timeout cobre o consumo do corpo', () => {
		/**
		 * Gateway que manda os CABEÇALHOS na hora e trava o stream do corpo.
		 * Como no `fetch` de verdade, o corpo só rejeita se o `signal` abortar —
		 * então este mock prova que o prazo continua armado durante a leitura.
		 */
		const mockStalledBody = (): void => {
			(global.fetch as jest.Mock).mockImplementation((_url: string, init: RequestInit) => {
				const never = <T>(): Promise<T> =>
					new Promise<T>((_resolve, reject) => {
						init.signal?.addEventListener('abort', () => reject(abortError()));
					});
				return Promise.resolve({
					ok: true,
					status: 200,
					headers: { get: () => null },
					text: () => never<string>(),
					json: () => never<unknown>(),
					arrayBuffer: () => never<ArrayBuffer>(),
				} as unknown as Response);
			});
		};

		it('fetchJson estoura timeout quando o corpo trava', async () => {
			jest.useFakeTimers();
			mockStalledBody();

			const promise = fetchJson(
				'https://x',
				{},
				{ provider: 'openrouter', timeoutMs: 50, retries: 0, sleep: async () => undefined },
			);
			const assertion = expect(promise).rejects.toMatchObject({ kind: 'timeout', retryable: true });

			await jest.advanceTimersByTimeAsync(60);
			await assertion;
			jest.useRealTimers();
		});

		it('fetchAndRead aplica o mesmo prazo a um consumidor binário', async () => {
			jest.useFakeTimers();
			mockStalledBody();

			const promise = fetchAndRead(
				'https://x',
				{},
				{ provider: 'openrouter', timeoutMs: 50, retries: 0, sleep: async () => undefined },
				(response) => response.arrayBuffer(),
			);
			const assertion = expect(promise).rejects.toMatchObject({ kind: 'timeout' });

			await jest.advanceTimersByTimeAsync(60);
			await assertion;
			jest.useRealTimers();
		});

		it('devolve o valor consumido quando o corpo chega a tempo', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, 'texto'));
			await expect(
				fetchAndRead('https://x', {}, { provider: 'openrouter', retries: 0 }, (response) => response.text()),
			).resolves.toBe('texto');
		});

		it('não repete quando o consumidor falha com erro definitivo', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, 'não é json'));
			await expect(
				fetchJson('https://x', {}, { provider: 'openrouter', retries: 2, sleep: async () => undefined }),
			).rejects.toMatchObject({ kind: 'bad_response' });
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});
	});

	// -------------------------------------------------------------------------
	// D5 — Retry-After
	// -------------------------------------------------------------------------

	describe('D5 — parseRetryAfter', () => {
		it('lê segundos', () => {
			expect(parseRetryAfter('120')).toBe(120_000);
		});

		it('lê segundos com espaços em volta', () => {
			expect(parseRetryAfter('  3 ')).toBe(3_000);
		});

		it('lê data HTTP e devolve a espera em ms', () => {
			const now = Date.UTC(2026, 0, 1, 0, 0, 0);
			expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:30 GMT', now)).toBe(30_000);
		});

		it('trata data no passado como zero', () => {
			const now = Date.UTC(2026, 0, 1, 0, 1, 0);
			expect(parseRetryAfter('Thu, 01 Jan 2026 00:00:30 GMT', now)).toBe(0);
		});

		it('devolve null para ausente ou ilegível', () => {
			expect(parseRetryAfter(null)).toBeNull();
			expect(parseRetryAfter('')).toBeNull();
			expect(parseRetryAfter('logo ali')).toBeNull();
			expect(parseRetryAfter('-5')).toBeNull();
		});
	});

	describe('D5 — o retry respeita Retry-After', () => {
		it('espera o que o servidor pediu, não o backoff', async () => {
			const waits: number[] = [];
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(mockResponse(429, '{"error":{"message":"slow down"}}', { 'retry-after': '5' }))
				.mockResolvedValueOnce(mockResponse(200, '{"ok":true}'));

			await expect(
				fetchJson(
					'https://x',
					{},
					{
						provider: 'openrouter',
						retries: 1,
						baseDelayMs: 500,
						random: () => 0,
						sleep: async (ms) => {
							waits.push(ms);
						},
					},
				),
			).resolves.toEqual({ ok: true });

			expect(waits).toEqual([5_000]);
		});

		it('desiste em vez de fingir espera quando o servidor pede mais que o teto', async () => {
			const waits: number[] = [];
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(429, '{"error":{"message":"slow down"}}', { 'retry-after': '600' }),
			);

			await expect(
				fetchJson(
					'https://x',
					{},
					{
						provider: 'openrouter',
						retries: 2,
						sleep: async (ms) => {
							waits.push(ms);
						},
					},
				),
			).rejects.toMatchObject({ kind: 'rate_limit' });

			expect(global.fetch).toHaveBeenCalledTimes(1);
			expect(waits).toEqual([]);
		});

		it('mantém o backoff exponencial quando o header não vem', async () => {
			const waits: number[] = [];
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(mockResponse(500, 'boom'))
				.mockResolvedValueOnce(mockResponse(200, '{"ok":true}'));

			await fetchJson(
				'https://x',
				{},
				{
					provider: 'openrouter',
					retries: 1,
					baseDelayMs: 1000,
					random: () => 0,
					sleep: async (ms) => {
						waits.push(ms);
					},
				},
			);

			expect(waits).toEqual([500]);
		});
	});

	// -------------------------------------------------------------------------
	// D9 — a mesma regra de cadeia usada pelo roteador e pelo script
	// -------------------------------------------------------------------------

	describe('isFatalForChain', () => {
		it('interrompe a cadeia em chave, quota e cancelamento', () => {
			for (const kind of ['invalid_key', 'insufficient_quota', 'aborted'] as const) {
				expect(
					isFatalForChain(new ProviderError({ kind, message: 'x', provider: 'openrouter', retryable: false })),
				).toBe(true);
			}
		});

		it('deixa a cadeia continuar em falha de modelo', () => {
			expect(
				isFatalForChain(
					new ProviderError({ kind: 'bad_response', message: 'x', provider: 'openrouter', retryable: false }),
				),
			).toBe(false);
			expect(isFatalForChain(new Error('qualquer'))).toBe(false);
		});
	});
});
