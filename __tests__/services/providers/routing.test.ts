import {
	generateImage,
	generateText,
	generateTextForTask,
	getImageProvider,
	getSpeechProvider,
	getTextProvider,
	getTranscriptionProvider,
	hasOpenCodeKey,
	hasOpenRouterKey,
	resolveCredentials,
	synthesizeSpeech,
	transcribe,
	validateCredentials,
} from '../../../services/providers';
import { opencodeZenProvider } from '../../../services/providers/opencodeZen';
import {
	CREDENTIAL_STORAGE_KEYS,
	IMAGE_MODEL_CHAIN,
	OPENCODE_ZEN_ENABLED,
	TASK_MODELS,
	TRANSCRIPTION_FALLBACK_MODEL,
	TRANSCRIPTION_MODEL,
} from '../../../constants/models';

const jsonResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
		text: async () => JSON.stringify(body),
		json: async () => body,
	}) as unknown as Response;

const CHAT_OK = { model: 'deepseek/deepseek-v4-pro', choices: [{ message: { content: 'ok' } }] };

/** Um id já qualificado (`autor/modelo`), que é o que o OpenRouter exige. */
const QUALIFIED = 'deepseek/deepseek-v4-pro';

const BOTH = { openrouter: 'sk-or', opencode: 'sk-zen' };
const ONLY_ZEN = { openrouter: '', opencode: 'sk-zen' };
const ONLY_ROUTER = { openrouter: 'sk-or' };
const NONE = { openrouter: '' };

const bodyOf = (index = 0) => JSON.parse((global.fetch as jest.Mock).mock.calls[index][1].body);
const urlOf = (index = 0) => (global.fetch as jest.Mock).mock.calls[index][0];

describe('services/providers — roteamento por capacidade', () => {
	beforeEach(() => {
		global.fetch = jest.fn();
		localStorage.clear();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		jest.spyOn(console, 'info').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	describe('resolveCredentials', () => {
		it('lê as duas chaves do localStorage', () => {
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.opencode, 'zen-key');
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.openrouter, 'router-key');

			expect(resolveCredentials()).toEqual({ openrouter: 'router-key', opencode: 'zen-key' });
		});

		it('omite opencode quando não está salva', () => {
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.openrouter, 'router-key');
			expect(resolveCredentials()).toEqual({ openrouter: 'router-key' });
		});

		it('deixa o chamador sobrescrever', () => {
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.openrouter, 'guardada');
			expect(resolveCredentials({ openrouter: 'explicita' }).openrouter).toBe('explicita');
		});

		it('devolve chave vazia quando nada foi salvo', () => {
			expect(resolveCredentials()).toEqual({ openrouter: '' });
		});

		/**
		 * A4 — a migração que faltava. A UI grava a chave em `infinitum_api_key`
		 * (`hooks/useGameEngine.ts`) e NADA no app jamais escreveu
		 * `storywell_openrouter_key`. Sem estes testes o app inteiro fica sem
		 * imagem, sem voz e sem transcrição.
		 */
		describe('A4 — migração da chave legada', () => {
			it('trata infinitum_api_key como credencial do OpenRouter', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'chave-do-usuario');

				expect(resolveCredentials()).toEqual({ openrouter: 'chave-do-usuario' });
			});

			it('a chave legada habilita imagem, voz e transcrição', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'chave-do-usuario');
				const credentials = resolveCredentials();

				expect(getImageProvider(credentials).id).toBe('openrouter');
				expect(getSpeechProvider(credentials).id).toBe('openrouter');
				expect(getTranscriptionProvider(credentials).id).toBe('openrouter');
			});

			it('a chave nova ganha da legada quando as duas existem', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.openrouter, 'nova');
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'legada');

				expect(resolveCredentials().openrouter).toBe('nova');
			});

			it('chave nova em branco não esconde a legada', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.openrouter, '   ');
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'legada');

				expect(resolveCredentials().openrouter).toBe('legada');
			});

			it('override do chamador ganha até da chave legada', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'legada');

				expect(resolveCredentials({ openrouter: 'digitada-agora' }).openrouter).toBe('digitada-agora');
			});

			it('NÃO confunde a chave legada com a do OpenCode Zen', () => {
				localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'chave-do-usuario');

				expect(resolveCredentials().opencode).toBeUndefined();
				expect(hasOpenCodeKey(resolveCredentials())).toBe(false);
			});
		});
	});

	describe('detectores de credencial', () => {
		it('ignora chave só com espaços', () => {
			expect(hasOpenCodeKey({ openrouter: 'x', opencode: '   ' })).toBe(false);
			expect(hasOpenRouterKey({ openrouter: '  ' })).toBe(false);
		});
	});

	describe('texto — o PIVÔ', () => {
		it('vai para o OpenRouter quando há a chave dele, mesmo com a do Zen presente', () => {
			expect(getTextProvider(BOTH).id).toBe('openrouter');
			expect(getTextProvider(ONLY_ROUTER).id).toBe('openrouter');
		});

		/**
		 * D7 — `OPENCODE_ZEN_ENABLED` é `false` e o roteador OBEDECE. Antes a flag
		 * era decorativa: o roteador olhava só a existência da chave, então uma
		 * chave do Zen no `localStorage` desviava TODO o texto do OpenRouter — o
		 * contrário do que o registry declara.
		 */
		it('a flag do Zen está desligada — este teste trava o padrão', () => {
			expect(OPENCODE_ZEN_ENABLED).toBe(false);
		});

		it('com a flag desligada, a chave do Zen NÃO desvia o texto', () => {
			expect(() => getTextProvider(ONLY_ZEN)).toThrow(/chave do OpenRouter/);
		});

		it('com a flag desligada, hasOpenCodeKey é falso mesmo com chave presente', () => {
			expect(hasOpenCodeKey({ openrouter: '', opencode: 'sk-zen' })).toBe(false);
		});

		it('falha pedindo a chave do OpenRouter — não a do OpenCode Zen', () => {
			expect(() => getTextProvider(NONE)).toThrow(/chave do OpenRouter/);
			expect(() => getTextProvider(NONE)).not.toThrow(/OpenCode Zen/);
		});

		it('manda o texto de fato para o OpenRouter quando as duas chaves existem', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateText({ messages: [{ role: 'user', content: 'oi' }], model: QUALIFIED }, BOTH);

			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/chat/completions');
		});

		it('nenhuma requisição sai para opencode.ai vindo do roteador', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateText({ messages: [{ role: 'user', content: 'oi' }], model: QUALIFIED }, BOTH);

			expect(urlOf(0)).not.toContain('opencode.ai');
		});

		/**
		 * O provedor do Zen continua existindo e continua correto — o que mudou é
		 * que o roteador não o alcança. Chamá-lo direto prova que ele não foi
		 * quebrado, sem ressuscitar o caminho de execução.
		 */
		it('o provedor do Zen, chamado direto, ainda mantém o nome cru do modelo', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await opencodeZenProvider.generateText(
				{ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek-v4-pro' },
				ONLY_ZEN
			);

			expect(urlOf(0)).toBe('https://opencode.ai/zen/v1/chat/completions');
			expect(bodyOf(0).model).toBe('deepseek-v4-pro');
		});
	});

	/**
	 * A5 — a função que prefixava `deepseek/` às cegas morreu. Prefixar um autor
	 * arbitrário produz um id que não existe no catálogo e o jogador recebe um 404
	 * sem explicação; recusar na hora, dizendo onde arrumar, é o comportamento certo.
	 */
	describe('A5 — o id do modelo não é adivinhado', () => {
		it('manda o id qualificado exatamente como veio', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateText({ messages: [{ role: 'user', content: 'oi' }], model: QUALIFIED }, ONLY_ROUTER);

			expect(bodyOf(0).model).toBe(QUALIFIED);
		});

		it('não inventa autor: id sem barra é recusado antes de qualquer requisição', async () => {
			await expect(
				generateText({ messages: [{ role: 'user', content: 'oi' }], model: 'deepseek-v4-pro' }, ONLY_ROUTER)
			).rejects.toMatchObject({ kind: 'unsupported' });

			expect(global.fetch).not.toHaveBeenCalled();
		});

		it('a mensagem diz onde arrumar o id', async () => {
			await expect(
				generateText({ messages: [{ role: 'user', content: 'x' }], model: 'gpt-4.1' }, ONLY_ROUTER)
			).rejects.toThrow(/constants\/models\.ts/);
		});

		it('a exigência vale só para o OpenRouter — o Zen aceita o nome curto', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await expect(
				opencodeZenProvider.generateText(
					{ messages: [{ role: 'user', content: 'x' }], model: 'deepseek-v4-pro' },
					ONLY_ZEN
				)
			).resolves.toMatchObject({ provider: 'opencode-zen' });
		});
	});

	describe('generateTextForTask', () => {
		it('aplica modelo, raciocínio, temperatura e formato do registry', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateTextForTask('gameMaster', [{ role: 'user', content: 'ataco' }], ONLY_ROUTER);

			const body = bodyOf(0);
			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/chat/completions');
			expect(body.model).toBe(TASK_MODELS.gameMaster.model);
			expect(body.reasoning).toEqual({ effort: 'xhigh' });
			expect(body.temperature).toBe(TASK_MODELS.gameMaster.temperature);
			expect(body.response_format).toEqual({ type: 'json_object' });
		});

		it('usa raciocínio mínimo nas tarefas mecânicas', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateTextForTask('textClassification', [{ role: 'user', content: 'x' }], ONLY_ROUTER);

			expect(bodyOf(0).reasoning).toEqual({ enabled: false });
			expect(bodyOf(0).model).toBe(TASK_MODELS.textClassification.model);
		});

		it('respeita o maxTokens do registry', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));
			await generateTextForTask('keyValidation', [{ role: 'user', content: 'x' }], ONLY_ROUTER);
			expect(bodyOf(0).max_tokens).toBe(1);
		});

		it('deixa o chamador sobrescrever temperatura', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));
			await generateTextForTask('gameMaster', [{ role: 'user', content: 'x' }], ONLY_ROUTER, {
				temperature: 0.1,
			});
			expect(bodyOf(0).temperature).toBe(0.1);
		});

		it('no OpenRouter o esforço do registry vai no objeto ANINHADO, não na raiz', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, CHAT_OK));

			await generateText(
				{
					messages: [{ role: 'user', content: 'x' }],
					model: QUALIFIED,
					reasoningEffort: TASK_MODELS.gameMaster.reasoningEffort,
					responseFormat: TASK_MODELS.gameMaster.responseFormat,
				},
				BOTH
			);

			expect(bodyOf(0).reasoning).toEqual({ effort: 'xhigh' });
			expect(bodyOf(0).reasoning_effort).toBeUndefined();
		});
	});

	describe('imagem', () => {
		it('exige OpenRouter', () => {
			expect(getImageProvider(BOTH).id).toBe('openrouter');
		});

		it('falha com mensagem legível quando só há a chave do Zen', () => {
			expect(() => getImageProvider(ONLY_ZEN)).toThrow(/OpenCode Zen não oferece modelos de imagem/);
		});

		/**
		 * D0 — este teste afirmava os literais `google/gemini-3-pro-image` e
		 * `openai/gpt-image-2`, que saíram da cadeia. Fixar nome aqui é o teste
		 * errado: o que ele existe para provar é que a cadeia é PERCORRIDA EM
		 * ORDEM, não qual é a ordem. Quem tranca os nomes é
		 * `__tests__/constants/modelRegistry.test.ts`, que é onde eles são contrato.
		 */
		it('desce a cadeia de modelos quando o primeiro falha', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(jsonResponse(400, { error: { message: 'model overloaded' } }))
				.mockResolvedValueOnce(jsonResponse(200, { data: [{ b64_json: 'QQ==', media_type: 'image/png' }] }));

			const result = await generateImage('um castelo', BOTH);

			expect(result.dataUri).toBe('data:image/png;base64,QQ==');
			expect(bodyOf(0).model).toBe(IMAGE_MODEL_CHAIN[0]);
			expect(bodyOf(1).model).toBe(IMAGE_MODEL_CHAIN[1]);
			expect(global.fetch).toHaveBeenCalledTimes(2);
		});

		it('vai até o fim da cadeia quando todos falham, sem pular nenhum', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(400, { error: { message: 'model overloaded' } }));

			await expect(generateImage('x', BOTH)).rejects.toBeDefined();

			const attempted = (global.fetch as jest.Mock).mock.calls.map((_call, index) => bodyOf(index).model);
			expect(attempted).toEqual([...IMAGE_MODEL_CHAIN]);
		});

		it('interrompe a cadeia de imediato em erro de chave', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(
				jsonResponse(401, { error: { message: 'User not found.', code: 401 } })
			);

			await expect(generateImage('x', BOTH)).rejects.toMatchObject({ kind: 'invalid_key' });
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('propaga a proporção pedida', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: [{ b64_json: 'QQ==' }] }));
			await generateImage('cenário', BOTH, { aspect: 'landscape' });
			expect(bodyOf(0).aspect_ratio).toBe('16:9');
		});
	});

	describe('voz', () => {
		it('usa OpenRouter quando há chave', () => {
			expect(getSpeechProvider(BOTH).id).toBe('openrouter');
		});

		it('cai para Web Speech sem chave do OpenRouter', () => {
			expect(getSpeechProvider(ONLY_ZEN).id).toBe('web-speech');
		});

		it('desce a cadeia de vozes quando o primeiro modelo falha', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(jsonResponse(400, { error: { message: 'model busy' } }))
				.mockResolvedValueOnce(jsonResponse(200, { audio: 'SUQz' }));

			const result = await synthesizeSpeech('era uma vez', BOTH);

			expect(result.audioBase64).toBe('SUQz');
			expect(bodyOf(0).model).toBe('hexgrad/kokoro-82m');
			expect(bodyOf(1).model).toBe('microsoft/mai-voice-2-flash');
		});
	});

	describe('transcrição', () => {
		it('usa OpenRouter quando há chave', () => {
			expect(getTranscriptionProvider(BOTH).id).toBe('openrouter');
		});

		it('cai para Web Speech sem chave', () => {
			expect(getTranscriptionProvider(ONLY_ZEN).id).toBe('web-speech');
		});

		it('usa o modelo de transcrição padrão', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { text: 'olá' }));
			const result = await transcribe(new Blob(['x'], { type: 'audio/mpeg' }), BOTH, { language: 'pt' });
			expect(result.text).toBe('olá');
			expect(result.model).toBe(TRANSCRIPTION_MODEL);
		});

		/**
		 * D7 — `TRANSCRIPTION_FALLBACK_MODEL` estava declarado no registry e não era
		 * chamado por ninguém. Com um modelo só, qualquer indisponibilidade do
		 * principal devolvia o microfone morto.
		 */
		it('cai para o modelo de reserva quando o principal falha', async () => {
			(global.fetch as jest.Mock)
				.mockResolvedValueOnce(jsonResponse(400, { error: { message: 'model not available here' } }))
				.mockResolvedValueOnce(jsonResponse(200, { text: 'olá' }));

			const result = await transcribe(new Blob(['x'], { type: 'audio/mpeg' }), BOTH);

			expect(result.model).toBe(TRANSCRIPTION_FALLBACK_MODEL);
			expect(TRANSCRIPTION_FALLBACK_MODEL).not.toBe(TRANSCRIPTION_MODEL);
		});

		it('modelo explícito do chamador desliga a cadeia', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { text: 'olá' }));

			const result = await transcribe(new Blob(['x'], { type: 'audio/mpeg' }), BOTH, {
				model: 'openai/gpt-audio',
			});

			expect(result.model).toBe('openai/gpt-audio');
			expect(global.fetch).toHaveBeenCalledTimes(1);
		});

		it('falha com unsupported ao tentar transcrever Blob sem OpenRouter', async () => {
			await expect(transcribe(new Blob(['x']), ONLY_ZEN)).rejects.toMatchObject({ kind: 'unsupported' });
		});
	});

	describe('validateCredentials', () => {
		it('valida pela via do OpenRouter quando a chave dele existe', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: { label: 'k' } }));
			await expect(validateCredentials(BOTH)).resolves.toBe(true);
			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/key');
		});

		it('com o Zen desligado, uma chave só dele não valida nada', async () => {
			await expect(validateCredentials(ONLY_ZEN)).rejects.toMatchObject({ kind: 'invalid_key' });
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});
});
