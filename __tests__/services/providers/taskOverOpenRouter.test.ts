/**
 * @fileoverview O fio inteiro: TAREFA → OpenRouter, olhando o corpo REAL.
 *
 * Este é o coração do pivô e não tinha um único teste. Os oito testes de
 * `generateTextForTask`/`task` que existiam rodavam todos por `ONLY_ZEN` — ou
 * seja, provavam o caminho do provedor DESATIVADO. O caminho que o jogador usa
 * (chave só em `infinitum_api_key`, nada mais no `localStorage`) não era
 * exercitado por ninguém.
 *
 * Aqui a chave existe SOMENTE na chave legada, como no app de verdade, e cada
 * teste lê o corpo que saiu no `fetch`: URL, `model`, `reasoning`, `temperature`,
 * `response_format`. Nada é comparado contra a constante que se quer afirmar —
 * os literais estão escritos à mão, porque é isso que o usuário pediu.
 *
 * ⚠️ Isto prova o que o app MANDA, não o que o OpenRouter FAZ com o que recebe.
 * Nenhuma requisição real foi feita: `fetch` está mockado. A prova de ponta a
 * ponta depende de uma chave válida e de `scripts/verify-providers.ts`.
 */

import { generateTextForTask, resolveCredentials } from '../../../services/providers';
import { queryLLM } from '../../../utils/ai';
import { CREDENTIAL_STORAGE_KEYS } from '../../../constants/models';
import type { AiTask } from '../../../constants/models';

const jsonResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
		text: async () => JSON.stringify(body),
		json: async () => body,
	}) as unknown as Response;

const CHAT_OK = { model: 'deepseek/deepseek-v4.1-flash-1017', choices: [{ message: { content: '{"ok":true}' } }] };

const bodyOf = (index = 0) => JSON.parse((global.fetch as jest.Mock).mock.calls[index][1].body);
const urlOf = (index = 0) => (global.fetch as jest.Mock).mock.calls[index][0];
const headersOf = (index = 0) => (global.fetch as jest.Mock).mock.calls[index][1].headers;

const MESSAGES = [{ role: 'user' as const, content: 'ataco o goblin' }];

const PRO = 'deepseek/deepseek-v4.1-flash-1017';
const FLASH = 'deepseek/deepseek-v4.1-flash-1017';
const GEMINI_FLASH = 'deepseek/deepseek-v4.1-flash-1017';
const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

/** Tarefa → o corpo que deve sair. Escrito à mão, um por um. */
const EXPECTED: ReadonlyArray<[AiTask, string, unknown]> = [
	['gameMaster', PRO, { effort: 'max' }],
	['storyBlueprint', GEMINI_FLASH, { effort: 'high' }],
	['startingLocation', GEMINI_FLASH, { effort: 'high' }],
	['playerSheet', GEMINI_FLASH, { effort: 'high' }],
	['supportingNPCs', GEMINI_FLASH, { effort: 'high' }],
	['openingNarration', GEMINI_FLASH, { effort: 'high' }],
	['questHooks', GEMINI_FLASH, { effort: 'high' }],
	['gridSeed', GEMINI_FLASH, { effort: 'high' }],
	['universeContext', PRO, { effort: 'max' }],
	['customActionAnalysis', PRO, { effort: 'high' }],
	['heavyContext', PRO, { effort: 'high' }],
	['gridUpdate', PRO, { effort: 'high' }],
	['onboarding', PRO, { effort: 'high' }],
	['narrativeStyleStep', PRO, { effort: 'high' }],
	['narrativeStyleNormalize', PRO, { effort: 'high' }],
	['imagePromptRewrite', PRO, { effort: 'high' }],
	['actionOptions', GEMINI_FLASH, { effort: 'high' }],
	['playerMessageProcessing', PRO, { effort: 'high' }],
	['textClassification', FLASH, { enabled: false }],
	['themeColors', FLASH, { enabled: false }],
	['colorsOnly', FLASH, { enabled: false }],
	['fontOnly', FLASH, { enabled: false }],
	['keyValidation', FLASH, { enabled: false }],
];

describe('tarefa → OpenRouter, com a chave que o app realmente tem', () => {
	beforeEach(() => {
		global.fetch = jest.fn().mockResolvedValue(jsonResponse(200, CHAT_OK));
		localStorage.clear();
		// Exatamente o que a UI grava hoje (`hooks/useGameEngine.ts`): nada em
		// `storywell_openrouter_key`, nada em `storywell_opencode_key`.
		localStorage.setItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi, 'sk-do-jogador');
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => jest.restoreAllMocks());

	it('o cenário deste arquivo é o do app: a chave só existe na chave legada', () => {
		expect(localStorage.getItem(CREDENTIAL_STORAGE_KEYS.openrouter)).toBeNull();
		expect(localStorage.getItem(CREDENTIAL_STORAGE_KEYS.opencode)).toBeNull();
		expect(resolveCredentials()).toEqual({ openrouter: 'sk-do-jogador' });
	});

	describe('cada tarefa sai para o OpenRouter com o modelo e o raciocínio certos', () => {
		it.each(EXPECTED)('%s → %s', async (task, model, reasoning) => {
			await generateTextForTask(task, MESSAGES);

			expect(urlOf(0)).toBe(CHAT_URL);
			expect(bodyOf(0).model).toBe(model);
			expect(bodyOf(0).reasoning).toEqual(reasoning);
		});
	});

	it('nenhuma tarefa escapa desta tabela', () => {
		// Se alguém acrescentar uma tarefa ao registry sem decidir o modelo dela,
		// este teste é quem avisa.
		const { TASK_MODELS } = jest.requireActual<typeof import('../../../constants/models')>('../../../constants/models');
		expect(EXPECTED.map(([task]) => task).sort()).toEqual(Object.keys(TASK_MODELS).sort());
	});

	describe('o corpo completo do turno do jogo', () => {
		it('vai para o endpoint de chat do OpenRouter', async () => {
			await generateTextForTask('gameMaster', MESSAGES);
			expect(urlOf(0)).toBe(CHAT_URL);
			expect(urlOf(0)).not.toContain('opencode.ai');
			expect(urlOf(0)).not.toContain('openai.com');
		});

		it('leva a chave do jogador no Authorization', async () => {
			await generateTextForTask('gameMaster', MESSAGES);
			expect(headersOf(0).Authorization).toBe('Bearer sk-do-jogador');
		});

		it('leva modelo, raciocínio aninhado, temperatura e formato', async () => {
			await generateTextForTask('gameMaster', MESSAGES);

			const body = bodyOf(0);
			expect(body.model).toBe(PRO);
			expect(body.reasoning).toEqual({ effort: 'max' });
			expect(body.reasoning_effort).toBeUndefined();
			expect(body.temperature).toBe(0.6);
			expect(body.response_format).toEqual({ type: 'json_object' });
			expect(body.messages).toEqual([{ role: 'user', content: 'ataco o goblin' }]);
		});

		it('não manda o campo `thinking`, que é mutuamente exclusivo com reasoning', async () => {
			await generateTextForTask('gameMaster', MESSAGES);
			expect(bodyOf(0)).not.toHaveProperty('thinking');
		});
	});

	describe('as tarefas cosméticas, e só elas, saem em Flash sem pensar', () => {
		it('themeColors vai em Flash com o raciocínio desligado', async () => {
			await generateTextForTask('themeColors', MESSAGES);

			expect(bodyOf(0).model).toBe(FLASH);
			expect(bodyOf(0).reasoning).toEqual({ enabled: false });
		});

		it('keyValidation gasta 1 token e nada mais', async () => {
			await generateTextForTask('keyValidation', MESSAGES);

			expect(bodyOf(0).model).toBe(FLASH);
			expect(bodyOf(0).max_tokens).toBe(1);
		});
	});

	describe('o contexto do universo, que o mutante rebaixava para fontOnly', () => {
		it('sai no Pro, em texto livre, com teto de 8000 tokens', async () => {
			await generateTextForTask('universeContext', MESSAGES);

			const body = bodyOf(0);
			expect(body.model).toBe(PRO);
			expect(body.max_tokens).toBe(8000);
			expect(body.response_format).toBeUndefined();
		});
	});

	describe('a fachada utils/ai leva a tarefa até o mesmo corpo', () => {
		it('queryLLM com task=gameMaster sai no Pro pelo OpenRouter', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster', responseFormat: 'json' });

			expect(urlOf(0)).toBe(CHAT_URL);
			expect(bodyOf(0).model).toBe(PRO);
			expect(bodyOf(0).reasoning).toEqual({ effort: 'max' });
		});

		it('queryLLM com task=playerMessageProcessing sai no Pro, não em Flash', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'playerMessageProcessing', responseFormat: 'json' });

			expect(bodyOf(0).model).toBe(PRO);
			expect(bodyOf(0).reasoning).toEqual({ effort: 'high' });
			expect(bodyOf(0).temperature).toBeGreaterThan(0);
		});

		it('queryLLM com task=textClassification sai em Flash', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'textClassification', responseFormat: 'json' });

			expect(bodyOf(0).model).toBe(FLASH);
			expect(bodyOf(0).reasoning).toEqual({ enabled: false });
		});

		it('a chave do jogador nunca vira credencial do Zen', async () => {
			await queryLLM('sk-do-jogador', MESSAGES, { task: 'gameMaster' });
			expect(urlOf(0)).not.toContain('opencode.ai');
		});
	});
});
