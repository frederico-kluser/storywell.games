import {
	buildChatBody,
	createOpenCodeZenProvider,
	isJsonSchemaRejection,
	isReasoningRejection,
	toNativeReasoningEffort,
} from '../../../services/providers/opencodeZen';
import { ProviderError } from '../../../services/providers/contracts';
import type { ProviderCredentials, TextRequest } from '../../../services/providers/contracts';
import { DEEPSEEK_NATIVE_EFFORT_ALIAS } from '../../../constants/models';

const mockResponse = (status: number, body: string): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: () => null },
		text: async () => body,
		json: async () => JSON.parse(body),
	}) as unknown as Response;

const OK_BODY = JSON.stringify({
	model: 'deepseek-v4-pro',
	choices: [{ message: { content: '{"resultado":true}', reasoning_content: 'pensei muito' } }],
	usage: {
		prompt_tokens: 100,
		completion_tokens: 20,
		total_tokens: 120,
		prompt_tokens_details: { cached_tokens: 64 },
	},
});

const creds: ProviderCredentials = { openrouter: '', opencode: 'sk-zen-test' };
const provider = createOpenCodeZenProvider({ retries: 0 });

const baseRequest: TextRequest = {
	messages: [{ role: 'user', content: 'oi' }],
	model: 'deepseek-v4-pro',
};

const lastBody = (call = 0): Record<string, unknown> =>
	JSON.parse((global.fetch as jest.Mock).mock.calls[call][1].body);

describe('services/providers/opencodeZen', () => {
	beforeEach(() => {
		global.fetch = jest.fn();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	describe('toNativeReasoningEffort', () => {
		it('traduz xhigh para o "max" nativo da DeepSeek', () => {
			expect(toNativeReasoningEffort('xhigh')).toBe('max');
		});

		/**
		 * D6 — `low` e `medium` estavam nesta lista e no tipo `ReasoningEffort`.
		 * Saíram dos dois: o catálogo do DeepSeek V4 declara
		 * `supported_efforts: ["xhigh","high"]`, então mandá-los renderia 400.
		 * Sobrou o que existe de verdade — mais `minimal`, que é o desligamento.
		 */
		it.each(['minimal', 'high'] as const)('mantém %s', (effort) => {
			expect(toNativeReasoningEffort(effort)).toBe(effort);
		});

		it('a tradução vem do registry, não de uma segunda tabela aqui', () => {
			expect(toNativeReasoningEffort('xhigh')).toBe(DEEPSEEK_NATIVE_EFFORT_ALIAS.xhigh);
			expect(toNativeReasoningEffort('high')).toBe(DEEPSEEK_NATIVE_EFFORT_ALIAS.high);
		});
	});

	describe('buildChatBody', () => {
		const flags = { includeReasoning: true, includeJsonSchema: true };

		it('coloca reasoning_effort na RAIZ do corpo', () => {
			const body = buildChatBody({ ...baseRequest, reasoningEffort: 'xhigh' }, flags);
			expect(body.reasoning_effort).toBe('max');
			expect(body.reasoning).toBeUndefined();
		});

		it('nunca envia o campo "thinking" (é mutuamente exclusivo e dá 400)', () => {
			const body = buildChatBody({ ...baseRequest, reasoningEffort: 'high' }, flags);
			expect(body).not.toHaveProperty('thinking');
		});

		it('omite reasoning_effort quando não foi pedido', () => {
			expect(buildChatBody(baseRequest, flags)).not.toHaveProperty('reasoning_effort');
		});

		it('omite reasoning_effort quando a flag está desligada', () => {
			const body = buildChatBody({ ...baseRequest, reasoningEffort: 'xhigh' }, {
				includeReasoning: false,
				includeJsonSchema: true,
			});
			expect(body).not.toHaveProperty('reasoning_effort');
		});

		it('usa json_object para responseFormat json sem schema', () => {
			const body = buildChatBody({ ...baseRequest, responseFormat: 'json' }, flags);
			expect(body.response_format).toEqual({ type: 'json_object' });
		});

		it('usa json_schema estrito quando há schema', () => {
			const body = buildChatBody(
				{ ...baseRequest, responseFormat: 'json', jsonSchema: { name: 'Turn', schema: { type: 'object' } } },
				flags,
			);
			expect(body.response_format).toEqual({
				type: 'json_schema',
				json_schema: { name: 'Turn', schema: { type: 'object' }, strict: true },
			});
		});

		it('degrada para json_object quando a flag de schema está desligada', () => {
			const body = buildChatBody(
				{ ...baseRequest, responseFormat: 'json', jsonSchema: { name: 'Turn', schema: {} } },
				{ includeReasoning: true, includeJsonSchema: false },
			);
			expect(body.response_format).toEqual({ type: 'json_object' });
		});

		it('não envia response_format para texto livre', () => {
			expect(buildChatBody({ ...baseRequest, responseFormat: 'text' }, flags)).not.toHaveProperty(
				'response_format',
			);
		});
	});

	describe('generateText', () => {
		it('envia Authorization e devolve conteúdo, raciocínio e uso', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, OK_BODY));

			const result = await provider.generateText({ ...baseRequest, reasoningEffort: 'xhigh' }, creds);

			expect(result.text).toBe('{"resultado":true}');
			expect(result.reasoning).toBe('pensei muito');
			expect(result.provider).toBe('opencode-zen');
			expect(result.usage).toEqual({
				promptTokens: 100,
				completionTokens: 20,
				totalTokens: 120,
				cachedTokens: 64,
			});

			const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
			expect(url).toBe('https://opencode.ai/zen/v1/chat/completions');
			expect(init.headers.Authorization).toBe('Bearer sk-zen-test');
		});

		it('degrada removendo reasoning_effort quando o 400 reclama do campo', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(
					mockResponse(400, '{"error":{"message":"Unknown parameter: reasoning_effort"}}'),
				)
				.mockResolvedValueOnce(mockResponse(200, OK_BODY));

			const result = await provider.generateText({ ...baseRequest, reasoningEffort: 'xhigh' }, creds);

			expect(result.text).toBe('{"resultado":true}');
			expect(global.fetch).toHaveBeenCalledTimes(2);
			expect(lastBody(0).reasoning_effort).toBe('max');
			expect(lastBody(1)).not.toHaveProperty('reasoning_effort');
		});

		it('degrada de json_schema para json_object quando o 400 reclama do formato', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(
					mockResponse(400, '{"error":{"message":"response_format json_schema not supported"}}'),
				)
				.mockResolvedValueOnce(mockResponse(200, OK_BODY));

			await provider.generateText(
				{ ...baseRequest, responseFormat: 'json', jsonSchema: { name: 'T', schema: {} } },
				creds,
			);

			expect(global.fetch).toHaveBeenCalledTimes(2);
			expect(lastBody(0).response_format).toMatchObject({ type: 'json_schema' });
			expect(lastBody(1).response_format).toEqual({ type: 'json_object' });
		});

		it('não degrada em 400 que nada tem a ver com reasoning', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(400, '{"error":{"message":"messages must not be empty"}}'),
			);

			await expect(provider.generateText(baseRequest, creds)).rejects.toBeInstanceOf(ProviderError);
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('propaga o AuthError do Zen como invalid_key', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(401, '{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}'),
			);

			await expect(provider.generateText(baseRequest, creds)).rejects.toMatchObject({
				kind: 'invalid_key',
				retryable: false,
			});
		});

		it('falha com invalid_key quando não há chave', async () => {
			await expect(provider.generateText(baseRequest, { openrouter: '', opencode: '  ' })).rejects.toMatchObject({
				kind: 'invalid_key',
			});
			expect(global.fetch).not.toHaveBeenCalled();
		});

		it('devolve text null quando não há escolha na resposta', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, '{"choices":[]}'));
			const result = await provider.generateText(baseRequest, creds);
			expect(result.text).toBeNull();
		});
	});

	describe('validateCredential', () => {
		it('devolve true quando a chamada barata passa', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(200, OK_BODY));
			await expect(provider.validateCredential(creds)).resolves.toBe(true);
			expect(lastBody(0).max_tokens).toBe(1);
		});

		it('devolve false SÓ quando a chave é recusada', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(401, '{"type":"error","error":{"type":"AuthError","message":"Invalid API key."}}'),
			);
			await expect(provider.validateCredential(creds)).resolves.toBe(false);
		});

		it('RELANÇA erro de quota em vez de fingir chave inválida', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				mockResponse(429, '{"error":{"message":"You exceeded your quota"}}'),
			);
			await expect(provider.validateCredential(creds)).rejects.toMatchObject({
				kind: 'insufficient_quota',
			});
		});

		it('RELANÇA erro de rede em vez de fingir chave inválida', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(mockResponse(503, 'down'));
			await expect(provider.validateCredential(creds)).rejects.toMatchObject({ kind: 'network' });
		});
	});

	describe('detectores de degradação', () => {
		const err = (status: number, message: string) =>
			new ProviderError({ kind: 'bad_response', message, status, provider: 'opencode-zen', retryable: false });

		it('reconhece recusa de reasoning', () => {
			expect(isReasoningRejection(err(400, 'Unknown parameter: reasoning_effort'))).toBe(true);
			expect(isReasoningRejection(err(400, 'campo qualquer'))).toBe(false);
			expect(isReasoningRejection(err(500, 'reasoning_effort'))).toBe(false);
		});

		it('reconhece recusa de structured outputs', () => {
			expect(isJsonSchemaRejection(err(400, 'json_schema unsupported'))).toBe(true);
			expect(isJsonSchemaRejection(err(400, 'nada disso'))).toBe(false);
		});
	});
});
