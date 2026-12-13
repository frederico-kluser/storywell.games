import {
	arrayBufferToBase64,
	ASPECT_RATIOS,
	assertSupportedEffort,
	buildOpenRouterChatBody,
	buildReasoningField,
	createOpenRouterProvider,
	OPENROUTER_VOICES,
	unsupportedSpeechDirectives,
} from '../../../services/providers/openRouter';
import type { ProviderCredentials, ReasoningEffort } from '../../../services/providers/contracts';
import { IMAGE_ASPECT_RATIO, IMAGE_RESOLUTION } from '../../../constants/models';

const jsonResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
		text: async () => JSON.stringify(body),
		json: async () => body,
	}) as unknown as Response;

const binaryResponse = (status: number, bytes: number[]): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'audio/mpeg' : null) },
		text: async () => '',
		arrayBuffer: async () => new Uint8Array(bytes).buffer,
	}) as unknown as Response;

const creds: ProviderCredentials = { openrouter: 'sk-or-test', opencode: 'sk-zen' };

/**
 * D6 — o catálogo do DeepSeek V4.1 declara `supported_efforts: [max, high, low]`.
 * O vocabulário interno continua `xhigh` (traduzido para `max` no adapter) e
 * `minimal` (desliga). O teste cobre quem chega por JavaScript ou por um `as`.
 */
describe('D6 — esforço de raciocínio recusado na fronteira do adapter', () => {
	it.each(['medium', 'xxhigh', ''])('recusa "%s" antes de qualquer requisição', (effort) => {
		expect(() => buildReasoningField(effort as ReasoningEffort)).toThrow(/não é aceito/);
	});

	it('a mensagem diz quais valores existem e onde arrumar', () => {
		expect(() => assertSupportedEffort('medium')).toThrow(/supported_efforts: \[max, high, low\]/);
		expect(() => assertSupportedEffort('medium')).toThrow(/constants\/models\.ts/);
	});

	it('o erro é um ProviderError de kind unsupported, não um Error solto', () => {
		expect(() => assertSupportedEffort('medium')).toThrow(
			expect.objectContaining({ name: 'ProviderError', kind: 'unsupported' })
		);
	});

	it.each(['high', 'low', 'max'] as const)('aceita %s, que o catálogo declara', (effort) => {
		expect(buildReasoningField(effort)).toEqual({ effort });
	});

	it('traduz xhigh para max antes de enviar', () => {
		expect(buildReasoningField('xhigh')).toEqual({ effort: 'max' });
	});

	it('minimal não passa pela validação — é desligar, não um effort', () => {
		expect(buildReasoningField('minimal')).toEqual({ enabled: false });
	});

	it('um esforço inválido não chega a virar requisição', () => {
		global.fetch = jest.fn();
		expect(() =>
			buildOpenRouterChatBody(
				{
					messages: [{ role: 'user', content: 'x' }],
					model: 'deepseek/deepseek-v4.1-flash-1017',
					reasoningEffort: 'medium' as ReasoningEffort,
				},
				{ includeReasoning: true, includeJsonSchema: true }
			)
		).toThrow(/não é aceito/);
		expect(global.fetch).not.toHaveBeenCalled();
	});
});
const provider = createOpenRouterProvider({ retries: 0 });

const callArgs = (index = 0) => (global.fetch as jest.Mock).mock.calls[index];

describe('services/providers/openRouter', () => {
	beforeEach(() => {
		global.fetch = jest.fn();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		jest.spyOn(console, 'info').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	describe('arrayBufferToBase64', () => {
		it('converte bytes em base64', () => {
			expect(arrayBufferToBase64(new Uint8Array([73, 68, 51]).buffer)).toBe(btoa('ID3'));
		});

		it('lida com buffers maiores que o bloco de 32KB', () => {
			const bytes = new Uint8Array(70000).fill(65);
			expect(arrayBufferToBase64(bytes.buffer)).toBe(btoa('A'.repeat(70000)));
		});
	});

	describe('cabeçalhos de etiqueta', () => {
		it('envia HTTP-Referer e X-Title em toda chamada JSON', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { data: [{ b64_json: 'AAA', media_type: 'image/png' }] })
			);
			await provider.generateImage({ prompt: 'gato', model: 'google/gemini-3-pro-image', aspect: 'square' }, creds);

			const headers = callArgs(0)[1].headers;
			expect(headers['HTTP-Referer']).toBe('https://storywell.games');
			expect(headers['X-Title']).toBe('storywell.games');
			expect(headers.Authorization).toBe('Bearer sk-or-test');
		});
	});

	describe('generateImage', () => {
		it('usa a rota dedicada e monta o data URI a partir de b64_json', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { created: 1, data: [{ b64_json: 'QUJD', media_type: 'image/png' }] })
			);

			const result = await provider.generateImage(
				{ prompt: 'um dragão', model: 'google/gemini-3-pro-image', aspect: 'landscape' },
				creds
			);

			expect(result.dataUri).toBe('data:image/png;base64,QUJD');
			expect(result.provider).toBe('openrouter');

			const [url, init] = callArgs(0);
			expect(url).toBe('https://openrouter.ai/api/v1/images/generations');
			const body = JSON.parse(init.body);
			expect(body).toMatchObject({
				model: 'google/gemini-3-pro-image',
				prompt: 'um dragão',
				n: 1,
				aspect_ratio: '16:9',
			});
		});

		it('mapeia as três proporções', () => {
			expect(ASPECT_RATIOS).toEqual({ square: '1:1', landscape: '16:9', portrait: '9:16' });
		});

		/**
		 * D7 — o mapa de aspecto existia DUAS vezes, aqui e em `IMAGE_ASPECT_RATIO`,
		 * contra a regra do próprio registry. Concordavam por sorte. `toBe` (e não
		 * `toEqual`) é o ponto: tem de ser o MESMO objeto, não um clone que possa
		 * divergir amanhã.
		 */
		it('não existe segunda tabela de proporção — é o mesmo objeto do registry', () => {
			expect(ASPECT_RATIOS).toBe(IMAGE_ASPECT_RATIO);
		});

		/**
		 * D7 — `IMAGE_RESOLUTION` estava declarado no registry, com a conta inteira
		 * de bytes no IndexedDB escrita ao lado, e não era enviado a ninguém: o
		 * modelo escolhia o default dele, que pode ser 2K (4x os pixels de 1K).
		 */
		it('manda a resolução do registry no corpo', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { data: [{ b64_json: 'QUJD', media_type: 'image/png' }] })
			);

			await provider.generateImage({ prompt: 'um dragão', model: 'qwen/qwen-image-3', aspect: 'square' }, creds);

			expect(JSON.parse(callArgs(0)[1].body).resolution).toBe(IMAGE_RESOLUTION);
		});

		/**
		 * D7.1 — o request pode sobrescrever a resolucao para avatar em 512
		 * (IMAGE_RESOLUTION_AVATAR). Sem override, o default e IMAGE_RESOLUTION.
		 */
		it('permite sobrescrever a resolucao via request.resolution', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { data: [{ b64_json: 'QUJD', media_type: 'image/png' }] })
			);

			await provider.generateImage(
				{ prompt: 'avatar', model: 'google/gemini-3.1-flash-image', aspect: 'square', resolution: '512' },
				creds
			);

			expect(JSON.parse(callArgs(0)[1].body).resolution).toBe('512');
		});

		it('respeita o media_type devolvido', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { data: [{ b64_json: 'PHN2Zz4=', media_type: 'image/svg+xml' }] })
			);
			const result = await provider.generateImage({ prompt: 'x', model: 'm', aspect: 'square' }, creds);
			expect(result.dataUri).toBe('data:image/svg+xml;base64,PHN2Zz4=');
		});

		it('cai para /chat/completions quando a rota dedicada some (404)', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(jsonResponse(404, { error: { message: 'not found' } }))
				.mockResolvedValueOnce(
					jsonResponse(200, {
						choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,ZZZ' } }] } }],
					})
				);

			const result = await provider.generateImage(
				{ prompt: 'x', model: 'google/gemini-3-pro-image', aspect: 'square' },
				creds
			);

			expect(result.dataUri).toBe('data:image/png;base64,ZZZ');
			expect(callArgs(1)[0]).toBe('https://openrouter.ai/api/v1/chat/completions');
			expect(JSON.parse(callArgs(1)[1].body).modalities).toEqual(['image', 'text']);
		});

		it('falha com bad_response quando não vem b64_json', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: [{}] }));
			await expect(provider.generateImage({ prompt: 'x', model: 'm', aspect: 'square' }, creds)).rejects.toMatchObject({
				kind: 'bad_response',
			});
		});

		it('falha com unsupported quando falta a chave do OpenRouter', async () => {
			await expect(
				provider.generateImage({ prompt: 'x', model: 'm', aspect: 'square' }, { openrouter: '', opencode: 'sk-zen' })
			).rejects.toMatchObject({ kind: 'unsupported' });
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});

	describe('synthesizeSpeech', () => {
		it('posta model/input/voice e converte o bytestream em base64', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech(
				{ text: 'olá mundo', model: 'hexgrad/kokoro-82m', voice: 'nova' },
				creds
			);

			expect(result.audioBase64).toBe(arrayBufferToBase64(new Uint8Array([73, 68, 51, 4]).buffer));
			expect(result.mimeType).toBe('audio/mpeg');

			const [url, init] = callArgs(0);
			expect(url).toBe('https://openrouter.ai/api/v1/audio/speech');
			expect(JSON.parse(init.body)).toEqual({
				model: 'hexgrad/kokoro-82m',
				input: 'olá mundo',
				voice: 'af_sarah',
				response_format: 'mp3',
			});
		});

		it('aceita também a variante JSON com base64', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { audio: 'SUQz' }));
			const result = await provider.synthesizeSpeech({ text: 'x', model: 'hexgrad/kokoro-82m', voice: 'alloy' }, creds);
			expect(result.audioBase64).toBe('SUQz');
		});

		it('falha com bad_response em áudio vazio', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, []));
			await expect(provider.synthesizeSpeech({ text: 'x', model: 'm', voice: 'alloy' }, creds)).rejects.toMatchObject({
				kind: 'bad_response',
			});
		});

		it('expõe o conjunto de vozes da OpenAI', () => {
			expect(provider.listVoices()).toBe(OPENROUTER_VOICES);
			expect(provider.listVoices()).toContain('alloy');
			expect(provider.listVoices()).toContain('verse');
		});
	});

	describe('transcribe', () => {
		it('envia multipart e devolve o texto', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { text: 'olá mundo' }));

			const blob = new Blob(['fake'], { type: 'audio/mpeg' });
			const result = await provider.transcribe({ audio: blob, model: 'openai/gpt-audio-mini', language: 'pt' }, creds);

			expect(result.text).toBe('olá mundo');

			const [url, init] = callArgs(0);
			expect(url).toBe('https://openrouter.ai/api/v1/audio/transcriptions');
			expect(init.body).toBeInstanceOf(FormData);
			expect(init.body.get('model')).toBe('openai/gpt-audio-mini');
			expect(init.body.get('language')).toBe('pt');
			// Sem Content-Type: o runtime precisa gerar o boundary.
			expect(init.headers['Content-Type']).toBeUndefined();
		});

		it('falha com bad_response quando não vem campo text', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, {}));
			await expect(provider.transcribe({ audio: new Blob(['x']), model: 'm' }, creds)).rejects.toMatchObject({
				kind: 'bad_response',
			});
		});
	});

	// -------------------------------------------------------------------------
	// D3 — instructions e language não podem morrer em silêncio
	// -------------------------------------------------------------------------

	describe('D3 — direções de voz que a rota não carrega', () => {
		it('lista instructions e language como não suportadas', () => {
			expect(
				unsupportedSpeechDirectives({
					text: 'x',
					model: 'hexgrad/kokoro-82m',
					voice: 'nova',
					instructions: 'Fale com raiva contida.',
					language: 'pt-BR',
				})
			).toEqual(['instructions="Fale com raiva contida."', 'language="pt-BR"']);
		});

		it('não lista nada quando o chamador não pediu direção', () => {
			expect(unsupportedSpeechDirectives({ text: 'x', model: 'm', voice: 'nova' })).toEqual([]);
		});

		it('avisa em console.warn quando o tom é descartado', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			await provider.synthesizeSpeech(
				{ text: 'olá', model: 'hexgrad/kokoro-82m', voice: 'nova', instructions: 'Sussurre.' },
				creds
			);

			expect(console.info).toHaveBeenCalledWith(expect.stringContaining('instructions="Sussurre."'));
		});

		it('devolve as direções descartadas na resposta, para a UI poder contar', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech(
				{ text: 'olá', model: 'hexgrad/kokoro-82m', voice: 'nova', instructions: 'Sussurre.', language: 'pt-BR' },
				creds
			);

			expect(result.unsupportedDirectives).toEqual(['instructions="Sussurre."', 'language="pt-BR"']);
		});

		it('não avisa nada quando não há direção a descartar', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech({ text: 'olá', model: 'm', voice: 'nova' }, creds);

			expect(console.info).not.toHaveBeenCalled();
			expect(result.unsupportedDirectives).toBeUndefined();
		});

		/**
		 * D5 — o nome antigo deste teste dizia "a rota rejeita o campo". Ela NÃO
		 * rejeita: sondado em 2026-08-06, um corpo válido com `instructions` junto
		 * devolve 401 (auth), não 400 — o Zod descarta o que não conhece. Não
		 * mandar é decisão NOSSA, e é a mais segura: mandar não daria erro e a
		 * direção sumiria em silêncio, exatamente o que não pode acontecer.
		 */
		it('não manda instructions nem language no corpo — a rota os descartaria em silêncio', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			await provider.synthesizeSpeech(
				{ text: 'olá', model: 'm', voice: 'nova', instructions: 'Sussurre.', language: 'pt-BR' },
				creds
			);

			const body = JSON.parse(callArgs(0)[1].body);
			expect(body).toEqual({ model: 'm', input: 'olá', voice: 'nova', response_format: 'mp3' });
		});

		it('o response_format pedido é um dos dois que a rota aceita', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			await provider.synthesizeSpeech({ text: 'olá', model: 'm', voice: 'nova' }, creds);

			// O enum real é ["mp3","pcm"] — `wav` nunca existiu, apesar do que o
			// comentário do adapter e o docs/providers.md afirmavam.
			expect(['mp3', 'pcm']).toContain(JSON.parse(callArgs(0)[1].body).response_format);
		});
	});

	// -------------------------------------------------------------------------
	// D6 — degradação de reasoning e json_schema
	// -------------------------------------------------------------------------

	describe('D6 — degradação no OpenRouter', () => {
		const rejection = (message: string): Response => jsonResponse(400, { error: { message } });
		const okText = { model: 'deepseek/deepseek-v4.1-flash-1017', choices: [{ message: { content: 'ok' } }] };

		it('repete sem reasoning quando o modelo recusa o campo', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(rejection('Unsupported parameter: reasoning.effort'))
				.mockResolvedValueOnce(jsonResponse(200, okText));

			const result = await provider.generateText(
				{
					messages: [{ role: 'user', content: 'oi' }],
					model: 'deepseek/deepseek-v4.1-flash-1017',
					reasoningEffort: 'xhigh',
				},
				creds
			);

			expect(result.text).toBe('ok');
			expect(JSON.parse(callArgs(0)[1].body).reasoning).toEqual({ effort: 'max' });
			expect(JSON.parse(callArgs(1)[1].body)).not.toHaveProperty('reasoning');
		});

		it('NUNCA degrada para um nível intermediário — remove o campo inteiro', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(rejection('invalid reasoning effort'))
				.mockResolvedValueOnce(jsonResponse(200, okText));

			await provider.generateText(
				{
					messages: [{ role: 'user', content: 'oi' }],
					model: 'deepseek/deepseek-v4.1-flash-1017',
					reasoningEffort: 'xhigh',
				},
				creds
			);

			const second = JSON.parse(callArgs(1)[1].body);
			expect(second.reasoning).toBeUndefined();
		});

		it('repete com json_object quando structured outputs é recusado', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(rejection('json_schema is not supported by this model'))
				.mockResolvedValueOnce(jsonResponse(200, okText));

			await provider.generateText(
				{
					messages: [{ role: 'user', content: 'oi' }],
					model: 'deepseek/deepseek-v4.1-flash-1017',
					responseFormat: 'json',
					jsonSchema: { name: 'x', schema: { type: 'object' } },
				},
				creds
			);

			expect(JSON.parse(callArgs(0)[1].body).response_format.type).toBe('json_schema');
			expect(JSON.parse(callArgs(1)[1].body).response_format).toEqual({ type: 'json_object' });
		});

		it('não degrada em 400 genérico', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(rejection('context length exceeded'));

			await expect(
				provider.generateText(
					{
						messages: [{ role: 'user', content: 'oi' }],
						model: 'deepseek/deepseek-v4.1-flash-1017',
						reasoningEffort: 'high',
					},
					creds
				)
			).rejects.toMatchObject({ kind: 'bad_response' });

			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('limita a degradação a 3 passes', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(rejection('reasoning and json_schema rejected'));

			await expect(
				provider.generateText(
					{
						messages: [{ role: 'user', content: 'oi' }],
						model: 'deepseek/deepseek-v4.1-flash-1017',
						reasoningEffort: 'xhigh',
						responseFormat: 'json',
						jsonSchema: { name: 'x', schema: {} },
					},
					creds
				)
			).rejects.toMatchObject({ kind: 'bad_response' });

			expect(global.fetch).toHaveBeenCalledTimes(3);
		});

		it('minimal vira raciocínio DESLIGADO, não um effort inválido', () => {
			const body = buildOpenRouterChatBody({
				messages: [{ role: 'user', content: 'oi' }],
				model: 'deepseek/deepseek-v4.1-flash-1017',
				reasoningEffort: 'minimal',
			});
			expect(body.reasoning).toEqual({ enabled: false });
		});

		it('buildReasoningField traduz xhigh para max', () => {
			expect(buildReasoningField('xhigh')).toEqual({ effort: 'max' });
			expect(buildReasoningField('high')).toEqual({ effort: 'high' });
			expect(buildReasoningField('minimal')).toEqual({ enabled: false });
		});
	});

	describe('generateText (reserva)', () => {
		it('usa o objeto ANINHADO reasoning.effort e traduz xhigh', () => {
			const body = buildOpenRouterChatBody({
				messages: [{ role: 'user', content: 'oi' }],
				model: 'deepseek/deepseek-v4.1-flash-1017',
				reasoningEffort: 'xhigh',
			});
			expect(body.reasoning).toEqual({ effort: 'max' });
			expect(body).not.toHaveProperty('reasoning_effort');
		});

		it('devolve conteúdo e raciocínio normalizados', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, {
					model: 'deepseek/deepseek-v4.1-flash-1017',
					choices: [{ message: { content: 'oi', reasoning: 'pensei' } }],
					usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
				})
			);

			const result = await provider.generateText(
				{ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek/deepseek-v4.1-flash-1017' },
				creds
			);

			expect(result.text).toBe('oi');
			expect(result.reasoning).toBe('pensei');
			expect(result.usage?.totalTokens).toBe(7);
		});
	});

	describe('validateCredential', () => {
		it('consulta /key e devolve true', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: { label: 'x' } }));
			await expect(provider.validateCredential(creds)).resolves.toBe(true);
			expect(callArgs(0)[0]).toBe('https://openrouter.ai/api/v1/key');
		});

		it('devolve false em 401', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(401, { error: { message: 'User not found.', code: 401 } })
			);
			await expect(provider.validateCredential(creds)).resolves.toBe(false);
		});

		it('devolve false sem chave, sem chamar a rede', async () => {
			await expect(provider.validateCredential({ openrouter: '' })).resolves.toBe(false);
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});
});
