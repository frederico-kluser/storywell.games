import {
	arrayBufferToBase64,
	ASPECT_RATIOS,
	buildOpenRouterChatBody,
	buildReasoningField,
	createOpenRouterProvider,
	OPENROUTER_VOICES,
	unsupportedSpeechDirectives,
} from '../../../services/providers/openRouter';
import type { ProviderCredentials } from '../../../services/providers/contracts';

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
const provider = createOpenRouterProvider({ retries: 0 });

const callArgs = (index = 0) => (global.fetch as jest.Mock).mock.calls[index];

describe('services/providers/openRouter', () => {
	beforeEach(() => {
		global.fetch = jest.fn();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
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
				jsonResponse(200, { data: [{ b64_json: 'AAA', media_type: 'image/png' }] }),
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
				jsonResponse(200, { created: 1, data: [{ b64_json: 'QUJD', media_type: 'image/png' }] }),
			);

			const result = await provider.generateImage(
				{ prompt: 'um dragão', model: 'google/gemini-3-pro-image', aspect: 'landscape' },
				creds,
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

		it('respeita o media_type devolvido', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, { data: [{ b64_json: 'PHN2Zz4=', media_type: 'image/svg+xml' }] }),
			);
			const result = await provider.generateImage(
				{ prompt: 'x', model: 'm', aspect: 'square' },
				creds,
			);
			expect(result.dataUri).toBe('data:image/svg+xml;base64,PHN2Zz4=');
		});

		it('cai para /chat/completions quando a rota dedicada some (404)', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(jsonResponse(404, { error: { message: 'not found' } }))
				.mockResolvedValueOnce(
					jsonResponse(200, {
						choices: [
							{ message: { images: [{ image_url: { url: 'data:image/png;base64,ZZZ' } }] } },
						],
					}),
				);

			const result = await provider.generateImage(
				{ prompt: 'x', model: 'google/gemini-3-pro-image', aspect: 'square' },
				creds,
			);

			expect(result.dataUri).toBe('data:image/png;base64,ZZZ');
			expect(callArgs(1)[0]).toBe('https://openrouter.ai/api/v1/chat/completions');
			expect(JSON.parse(callArgs(1)[1].body).modalities).toEqual(['image', 'text']);
		});

		it('falha com bad_response quando não vem b64_json', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: [{}] }));
			await expect(
				provider.generateImage({ prompt: 'x', model: 'm', aspect: 'square' }, creds),
			).rejects.toMatchObject({ kind: 'bad_response' });
		});

		it('falha com unsupported quando falta a chave do OpenRouter', async () => {
			await expect(
				provider.generateImage({ prompt: 'x', model: 'm', aspect: 'square' }, { openrouter: '', opencode: 'sk-zen' }),
			).rejects.toMatchObject({ kind: 'unsupported' });
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});

	describe('synthesizeSpeech', () => {
		it('posta model/input/voice e converte o bytestream em base64', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech(
				{ text: 'olá mundo', model: 'openai/gpt-audio-mini', voice: 'nova' },
				creds,
			);

			expect(result.audioBase64).toBe(arrayBufferToBase64(new Uint8Array([73, 68, 51, 4]).buffer));
			expect(result.mimeType).toBe('audio/mpeg');

			const [url, init] = callArgs(0);
			expect(url).toBe('https://openrouter.ai/api/v1/audio/speech');
			expect(JSON.parse(init.body)).toEqual({
				model: 'openai/gpt-audio-mini',
				input: 'olá mundo',
				voice: 'nova',
				response_format: 'mp3',
			});
		});

		it('aceita também a variante JSON com base64', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { audio: 'SUQz' }));
			const result = await provider.synthesizeSpeech(
				{ text: 'x', model: 'openai/gpt-audio', voice: 'alloy' },
				creds,
			);
			expect(result.audioBase64).toBe('SUQz');
		});

		it('falha com bad_response em áudio vazio', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, []));
			await expect(
				provider.synthesizeSpeech({ text: 'x', model: 'm', voice: 'alloy' }, creds),
			).rejects.toMatchObject({ kind: 'bad_response' });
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
			const result = await provider.transcribe(
				{ audio: blob, model: 'openai/gpt-audio-mini', language: 'pt' },
				creds,
			);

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
			await expect(
				provider.transcribe({ audio: new Blob(['x']), model: 'm' }, creds),
			).rejects.toMatchObject({ kind: 'bad_response' });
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
					model: 'openai/gpt-audio',
					voice: 'nova',
					instructions: 'Fale com raiva contida.',
					language: 'pt-BR',
				}),
			).toEqual(['instructions="Fale com raiva contida."', 'language="pt-BR"']);
		});

		it('não lista nada quando o chamador não pediu direção', () => {
			expect(unsupportedSpeechDirectives({ text: 'x', model: 'm', voice: 'nova' })).toEqual([]);
		});

		it('avisa em console.warn quando o tom é descartado', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			await provider.synthesizeSpeech(
				{ text: 'olá', model: 'openai/gpt-audio', voice: 'nova', instructions: 'Sussurre.' },
				creds,
			);

			expect(console.warn).toHaveBeenCalledWith(
				expect.stringContaining('instructions="Sussurre."'),
			);
		});

		it('devolve as direções descartadas na resposta, para a UI poder contar', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech(
				{ text: 'olá', model: 'openai/gpt-audio', voice: 'nova', instructions: 'Sussurre.', language: 'pt-BR' },
				creds,
			);

			expect(result.unsupportedDirectives).toEqual(['instructions="Sussurre."', 'language="pt-BR"']);
		});

		it('não avisa nada quando não há direção a descartar', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			const result = await provider.synthesizeSpeech({ text: 'olá', model: 'm', voice: 'nova' }, creds);

			expect(console.warn).not.toHaveBeenCalled();
			expect(result.unsupportedDirectives).toBeUndefined();
		});

		it('continua sem mandar instructions no corpo (a rota rejeita o campo)', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(binaryResponse(200, [73, 68, 51, 4]));

			await provider.synthesizeSpeech(
				{ text: 'olá', model: 'm', voice: 'nova', instructions: 'Sussurre.', language: 'pt-BR' },
				creds,
			);

			const body = JSON.parse(callArgs(0)[1].body);
			expect(body).toEqual({ model: 'm', input: 'olá', voice: 'nova', response_format: 'mp3' });
		});
	});

	// -------------------------------------------------------------------------
	// D6 — degradação de reasoning e json_schema
	// -------------------------------------------------------------------------

	describe('D6 — degradação no OpenRouter', () => {
		const rejection = (message: string): Response => jsonResponse(400, { error: { message } });
		const okText = { model: 'deepseek/deepseek-v4-pro', choices: [{ message: { content: 'ok' } }] };

		it('repete sem reasoning quando o modelo recusa o campo', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(rejection('Unsupported parameter: reasoning.effort'))
				.mockResolvedValueOnce(jsonResponse(200, okText));

			const result = await provider.generateText(
				{
					messages: [{ role: 'user', content: 'oi' }],
					model: 'deepseek/deepseek-v4-pro',
					reasoningEffort: 'xhigh',
				},
				creds,
			);

			expect(result.text).toBe('ok');
			expect(JSON.parse(callArgs(0)[1].body).reasoning).toEqual({ effort: 'xhigh' });
			expect(JSON.parse(callArgs(1)[1].body)).not.toHaveProperty('reasoning');
		});

		it('NUNCA degrada para um nível intermediário — remove o campo inteiro', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(rejection('invalid reasoning effort'))
				.mockResolvedValueOnce(jsonResponse(200, okText));

			await provider.generateText(
				{ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek/deepseek-v4-pro', reasoningEffort: 'xhigh' },
				creds,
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
					model: 'deepseek/deepseek-v4-pro',
					responseFormat: 'json',
					jsonSchema: { name: 'x', schema: { type: 'object' } },
				},
				creds,
			);

			expect(JSON.parse(callArgs(0)[1].body).response_format.type).toBe('json_schema');
			expect(JSON.parse(callArgs(1)[1].body).response_format).toEqual({ type: 'json_object' });
		});

		it('não degrada em 400 genérico', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(rejection('context length exceeded'));

			await expect(
				provider.generateText(
					{ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek/deepseek-v4-pro', reasoningEffort: 'high' },
					creds,
				),
			).rejects.toMatchObject({ kind: 'bad_response' });

			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('limita a degradação a 3 passes', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(rejection('reasoning and json_schema rejected'));

			await expect(
				provider.generateText(
					{
						messages: [{ role: 'user', content: 'oi' }],
						model: 'deepseek/deepseek-v4-pro',
						reasoningEffort: 'xhigh',
						responseFormat: 'json',
						jsonSchema: { name: 'x', schema: {} },
					},
					creds,
				),
			).rejects.toMatchObject({ kind: 'bad_response' });

			expect(global.fetch).toHaveBeenCalledTimes(3);
		});

		it('minimal vira raciocínio DESLIGADO, não um effort inválido', () => {
			const body = buildOpenRouterChatBody({
				messages: [{ role: 'user', content: 'oi' }],
				model: 'deepseek/deepseek-v4-pro',
				reasoningEffort: 'minimal',
			});
			expect(body.reasoning).toEqual({ enabled: false });
		});

		it('buildReasoningField mantém xhigh (nome do OpenRouter, não "max")', () => {
			expect(buildReasoningField('xhigh')).toEqual({ effort: 'xhigh' });
			expect(buildReasoningField('high')).toEqual({ effort: 'high' });
			expect(buildReasoningField('minimal')).toEqual({ enabled: false });
		});
	});

	describe('generateText (reserva)', () => {
		it('usa o objeto ANINHADO reasoning.effort e mantém xhigh', () => {
			const body = buildOpenRouterChatBody({
				messages: [{ role: 'user', content: 'oi' }],
				model: 'deepseek/deepseek-v4-pro',
				reasoningEffort: 'xhigh',
			});
			expect(body.reasoning).toEqual({ effort: 'xhigh' });
			expect(body).not.toHaveProperty('reasoning_effort');
		});

		it('devolve conteúdo e raciocínio normalizados', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(200, {
					model: 'deepseek/deepseek-v4-pro',
					choices: [{ message: { content: 'oi', reasoning: 'pensei' } }],
					usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
				}),
			);

			const result = await provider.generateText(
				{ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek/deepseek-v4-pro' },
				creds,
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
				jsonResponse(401, { error: { message: 'User not found.', code: 401 } }),
			);
			await expect(provider.validateCredential(creds)).resolves.toBe(false);
		});

		it('devolve false sem chave, sem chamar a rede', async () => {
			await expect(provider.validateCredential({ openrouter: '' })).resolves.toBe(false);
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});
});
