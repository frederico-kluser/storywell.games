/**
 * A6 — nenhum literal de modelo sobrevive em `services/ai`.
 *
 * Antes deste pivô, `openaiClient.ts` e `storyInitialization.ts` mandavam
 * `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano` e `gpt-image-1-mini`. Nenhum desses
 * ids existe no provedor novo: o OpenRouter recusa os quatro. Agora quem escolhe
 * é o registry (`constants/models.ts`), pela TAREFA — e é isso que estes testes
 * trancam.
 */

jest.mock('../../utils/ai', () => ({
	queryLLM: jest.fn().mockResolvedValue({ text: 'ok' }),
	validateOpenAIKey: jest.fn().mockResolvedValue(true),
	transcribeAudioWithWhisper: jest.fn().mockResolvedValue(''),
	generateImage: jest.fn().mockResolvedValue(undefined),
	generateSpeechWithTTS: jest.fn().mockResolvedValue(undefined),
	getImageGenerationPreset: jest.fn().mockReturnValue({ imageSize: '1024x1024', quality: 'medium' }),
	applyImagePresetToBase64: jest.fn().mockImplementation((image: string) => Promise.resolve(image)),
	LLMMessage: jest.fn(),
}));

import { queryLLM } from '../../utils/ai';
import { MODEL_CONFIG, normalizeNarrativeStyleBrief } from '../../services/ai/openaiClient';
import { PHASE_TASKS } from '../../services/ai/storyInitialization';
import { TASK_MODELS } from '../../constants/models';

const REGISTRY_TASKS = Object.keys(TASK_MODELS);

/** O mínimo que `buildPlayerMessageProcessingPrompt` lê do estado do jogo. */
const GAME_STATE_STUB = {
	config: { universeName: 'Aethoria', universeType: 'Fantasia Medieval' },
	characters: {},
	locations: {},
	playerCharacterId: 'player-1',
	currentLocationId: 'loc-1',
	messages: [],
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any;

const configOf = (index = 0) => (queryLLM as jest.Mock).mock.calls[index][2];

describe('A6 — services/ai só fala em tarefas do registry', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockClear();
		(queryLLM as jest.Mock).mockResolvedValue({ text: 'estilo normalizado' });
	});

	it('toda tarefa de openaiClient existe no registry', () => {
		for (const [name, task] of Object.entries(MODEL_CONFIG)) {
			expect({ name, task }).toEqual({ name, task: expect.any(String) });
			expect(REGISTRY_TASKS).toContain(task);
		}
	});

	it('toda fase de storyInitialization existe no registry', () => {
		for (const [phase, task] of Object.entries(PHASE_TASKS)) {
			expect({ phase, task }).toEqual({ phase, task: expect.any(String) });
			expect(REGISTRY_TASKS).toContain(task);
		}
	});

	/**
	 * Os dois testes acima verificam PERTINÊNCIA — propriedade que o
	 * `satisfies Record<string, AiTask>` já garante em compilação. Eles não
	 * verificam QUAL tarefa, e por isso trocar `gameMaster: 'gameMaster'` por
	 * `gameMaster: 'textClassification'` mandava o turno inteiro do jogo para
	 * Flash sem nenhum teste morrer. Os dois abaixo comparam o mapa INTEIRO,
	 * chave por chave.
	 */
	it('MODEL_CONFIG mapeia exatamente estas tarefas', () => {
		expect(MODEL_CONFIG).toEqual({
			gameMaster: 'gameMaster',
			storyInitialization: 'storyBlueprint',
			universeContext: 'universeContext',
			onboarding: 'onboarding',
			heavyContext: 'heavyContext',
			playerMessageProcessing: 'playerMessageProcessing',
			customActionAnalysis: 'customActionAnalysis',
			actionOptions: 'actionOptions',
			textClassification: 'textClassification',
			themeColors: 'themeColors',
			gridUpdate: 'gridUpdate',
		});
	});

	it('PHASE_TASKS mapeia exatamente estas fases', () => {
		expect(PHASE_TASKS).toEqual({
			blueprint: 'storyBlueprint',
			startingLocation: 'startingLocation',
			playerSheet: 'playerSheet',
			supportingNPCs: 'supportingNPCs',
			openingNarration: 'openingNarration',
			questHooks: 'questHooks',
			gridSeed: 'gridSeed',
		});
	});

	/**
	 * Os dois testes acima morrem se o MAPA mudar. Estes morrem se o COMPORTAMENTO
	 * mudar — é a mesma mutação vista pelo outro lado. Trocar
	 * `heavyContext: 'heavyContext'` por `'colorsOnly'` continua sendo uma tarefa
	 * válida do registry, continua compilando, e joga a memória persistente da
	 * campanha no tier cosmético: Flash, sem raciocínio. É isso que se afirma aqui.
	 */
	describe('o que o jogador lê resolve para o Pro, seja qual for o nome do meio', () => {
		const PRO = 'deepseek/deepseek-v4-pro';
		const PLAYER_FACING = [
			'gameMaster',
			'storyInitialization',
			'universeContext',
			'onboarding',
			'heavyContext',
			'playerMessageProcessing',
			'customActionAnalysis',
			'actionOptions',
			'gridUpdate',
		] as const;

		it.each(PLAYER_FACING)('MODEL_CONFIG.%s resolve para o Pro', (name) => {
			expect(TASK_MODELS[MODEL_CONFIG[name]].model).toBe(PRO);
		});

		it.each(PLAYER_FACING)('MODEL_CONFIG.%s resolve com raciocínio ligado', (name) => {
			expect(TASK_MODELS[MODEL_CONFIG[name]].reasoningEffort).not.toBe('minimal');
		});

		it('universeContext resolve para a tarefa com teto de 8000 tokens e saída em texto', () => {
			const config = TASK_MODELS[MODEL_CONFIG.universeContext];
			expect(config.maxTokens).toBe(8000);
			expect(config.responseFormat).toBe('text');
		});

		it('toda fase de criação de mundo resolve para o Pro no topo do raciocínio', () => {
			for (const [phase, task] of Object.entries(PHASE_TASKS)) {
				const config = TASK_MODELS[task];
				expect({ phase, model: config.model, effort: config.reasoningEffort }).toEqual({
					phase,
					model: PRO,
					effort: 'xhigh',
				});
			}
		});
	});

	/**
	 * D2 — a mensagem do jogador reescrita na voz do personagem reaproveitava
	 * `textClassification`, ou seja, saía em Flash com `temperature: 0` e sem
	 * raciocínio. É o texto que ele lê de volta na tela a cada turno.
	 */
	it('playerMessageProcessing não reaproveita mais textClassification', () => {
		expect(MODEL_CONFIG.playerMessageProcessing).toBe('playerMessageProcessing');
		expect(MODEL_CONFIG.playerMessageProcessing).not.toBe(MODEL_CONFIG.textClassification);
		expect(TASK_MODELS[MODEL_CONFIG.playerMessageProcessing].model).toBe(TASK_MODELS.gameMaster.model);
	});

	it('nenhuma fase de criação de mundo herda um teto de 1 token', () => {
		for (const task of Object.values(PHASE_TASKS)) {
			expect({ task, maxTokens: TASK_MODELS[task].maxTokens }).toEqual({ task, maxTokens: undefined });
		}
	});

	it('nenhum mapa carrega um id de modelo disfarçado de tarefa', () => {
		const all = [...Object.values(MODEL_CONFIG), ...Object.values(PHASE_TASKS)];
		for (const task of all) {
			expect(task).not.toMatch(/^gpt-|^deepseek|\//);
		}
	});

	it('a chamada de verdade viaja com `task`, nunca com um `model` literal', async () => {
		await normalizeNarrativeStyleBrief('sk-do-jogador', 'noir chuvoso, frases curtas');

		const config = configOf(0);
		expect(config.task).toBe('narrativeStyleNormalize');
		expect(REGISTRY_TASKS).toContain(config.task);
		expect(config.model).toBeUndefined();
	});

	/**
	 * D2, do outro lado: o CALL SITE. Trocar a entrada do registry não adianta se
	 * `processPlayerMessage` continuar pedindo outra tarefa.
	 */
	it('processPlayerMessage pede a tarefa própria dele', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({ text: '{"text":"Salve!","voiceTone":"friendly"}' });
		const { processPlayerMessage } = await import('../../services/ai/openaiClient');

		await processPlayerMessage('sk-do-jogador', 'oi, tudo bem?', GAME_STATE_STUB, 'pt');

		expect(configOf(0).task).toBe('playerMessageProcessing');
		expect(configOf(0).task).not.toBe('textClassification');
	});
});
