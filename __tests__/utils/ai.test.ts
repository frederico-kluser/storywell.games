import { queryLLM, validateOpenAIKey } from '../../utils/ai';
import { CREDENTIAL_STORAGE_KEYS, TASK_MODELS } from '../../constants/models';

const jsonResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
		text: async () => JSON.stringify(body),
		json: async () => body,
	}) as unknown as Response;

const CHAT_OK = { model: 'deepseek/deepseek-v4.1-flash-1017', choices: [{ message: { content: 'ok' } }] };

const bodyOf = (index = 0) => JSON.parse((global.fetch as jest.Mock).mock.calls[index][1].body);
const urlOf = (index = 0) => (global.fetch as jest.Mock).mock.calls[index][0];
const headersOf = (index = 0) => (global.fetch as jest.Mock).mock.calls[index][1].headers;

const MESSAGES = [{ role: 'user' as const, content: 'oi' }];

describe('utils/ai — a fachada depois do pivô para o OpenRouter', () => {
	beforeEach(() => {
		global.fetch = jest.fn().mockResolvedValue(jsonResponse(200, CHAT_OK));
		localStorage.clear();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	/**
	 * A1 — o estrangulamento real. `credentialsFor` registrava a chave digitada
	 * pelo jogador como credencial do OpenCode Zen, o que garantia
	 * `hasOpenCodeKey === true` e mandava TODO o texto para o Zen por mais que o
	 * roteador preferisse o OpenRouter.
	 */
	describe('A1 — a chave do jogador é a do OpenRouter', () => {
		it('manda o texto para o OpenRouter, não para o OpenCode Zen', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { model: 'deepseek/deepseek-v4.1-flash-1017' });

			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/chat/completions');
		});

		it('continua no OpenRouter mesmo com uma chave do Zen salva no storage', async () => {
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.opencode, 'sk-zen-antiga');

			await queryLLM('sk-do-jogador', MESSAGES, { model: 'deepseek/deepseek-v4.1-flash-1017' });

			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/chat/completions');
		});

		it('a chave digitada viaja no Authorization da requisição do OpenRouter', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { model: 'deepseek/deepseek-v4.1-flash-1017' });

			expect(headersOf(0).Authorization).toBe('Bearer sk-do-jogador');
		});

		it('validateOpenAIKey valida a chave contra o OpenRouter', async () => {
			(global.fetch as jest.Mock).mockResolvedValue(jsonResponse(200, { data: { label: 'k' } }));

			await expect(validateOpenAIKey('sk-do-jogador')).resolves.toBe(true);
			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/key');
		});

		/**
		 * D7 — `OPENCODE_ZEN_ENABLED` é `false` e agora o roteador OBEDECE. Antes
		 * este teste documentava o desvio; hoje ele documenta que o desvio não
		 * existe mais. Sem chave do OpenRouter o jogo pede a chave certa em vez de
		 * mandar o texto para um provedor que o registry declara desligado.
		 */
		it('sem chave do OpenRouter, uma chave do Zen NÃO salva a chamada', async () => {
			localStorage.setItem(CREDENTIAL_STORAGE_KEYS.opencode, 'sk-zen');

			await expect(queryLLM('', MESSAGES, { model: 'deepseek-v4-pro' })).rejects.toMatchObject({
				kind: 'invalid_key',
			});
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});

	/**
	 * A6 — os literais `gpt-4.1`, `gpt-4.1-mini` e `gpt-4.1-nano` não existem em
	 * nenhum provedor novo. Quem escolhe o modelo agora é o registry, pela tarefa.
	 */
	/**
	 * Estes testes rodavam TODOS com a chave do Zen no `localStorage` — ou seja,
	 * inspecionavam o corpo do provedor DESATIVADO. O caminho do jogador é a chave
	 * do OpenRouter, e é ele que passa a ser exercitado aqui.
	 */
	describe('A6 — a tarefa manda, não o literal de modelo', () => {
		it('usa o modelo que o registry escolheu para a tarefa', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', responseFormat: 'json' });

			expect(urlOf(0)).toBe('https://openrouter.ai/api/v1/chat/completions');
			expect(bodyOf(0).model).toBe('deepseek/deepseek-v4.1-flash-1017');
			expect(bodyOf(0).model).not.toMatch(/^gpt-/);
		});

		it('leva junto o esforço de raciocínio e a temperatura da tarefa', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', responseFormat: 'json' });

			expect(bodyOf(0).reasoning).toEqual({ effort: 'max' });
			expect(bodyOf(0).temperature).toBe(TASK_MODELS.gameMaster.temperature);
		});

		it('tarefa mecânica pede raciocínio mínimo', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'textClassification', responseFormat: 'json' });

			expect(bodyOf(0).reasoning).toEqual({ enabled: false });
			expect(bodyOf(0).model).toBe('deepseek/deepseek-v4.1-flash-1017');
		});

		it('temperatura explícita do chamador ainda ganha do registry', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, {
				task: 'gameMaster',
				responseFormat: 'json',
				temperature: 0.15,
			});

			expect(bodyOf(0).temperature).toBe(0.15);
		});

		it('maxTokens explícito do chamador ainda ganha do registry', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'keyValidation', maxTokens: 42 });

			expect(bodyOf(0).max_tokens).toBe(42);
		});

		it('o systemInstruction continua entrando como primeira mensagem', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', systemInstruction: 'seja breve' });

			expect(bodyOf(0).messages[0]).toEqual({ role: 'system', content: 'seja breve' });
		});

		it('avisa quando o chamador pede um formato diferente do registrado', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', responseFormat: 'text' });

			expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('gameMaster'));
			// e o registry vence: a tarefa é JSON.
			expect(bodyOf(0).response_format).toEqual({ type: 'json_object' });
		});

		it('não avisa nada quando o formato bate com o registry', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', responseFormat: 'json' });

			expect(console.warn).not.toHaveBeenCalled();
		});

		it('sem tarefa E sem modelo, falha em vez de mandar requisição sem modelo', async () => {
			await expect(queryLLM('sk-do-jogador', MESSAGES, {})).rejects.toMatchObject({ kind: 'unsupported' });
			expect(global.fetch).not.toHaveBeenCalled();
		});
	});
});
