/**
 * A6 — nenhum literal de modelo sobrevive em `services/ai`.
 *
 * Antes deste pivô, `openaiClient.ts` e `storyInitialization.ts` mandavam
 * `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano` e `gpt-image-1-mini`. Nenhum desses
 * ids existe no provedor novo: o OpenRouter recusa os quatro. Agora quem escolhe
 * é o registry (`constants/models.ts`), pela TAREFA — e é isso que estes testes
 * trancam.
 *
 * O QUE MUDOU NA ONDA 2: `MODEL_CONFIG` foi apagado. Ele era um mapa de nomes
 * internos para tarefas do registry (`gameMaster: 'gameMaster'`), e a chamada de
 * verdade escrevia `task: MODEL_CONFIG.gameMaster`. Agora cada chamada escreve a
 * tarefa direto, e o mapa não existe mais para ser testado.
 *
 * A PROTEÇÃO NÃO FOI REMOVIDA — FOI MOVIDA, e ficou mais forte. Ela afirmava
 * "o mapa diz X"; agora afirma "a chamada que sai desta função pede X". É a
 * mesma mutação vista de mais perto: trocar a entrada do registry nunca adiantou
 * se o call site pedisse outra tarefa, e o mapa não via isso. Cada função de
 * `services/ai` é EXECUTADA aqui, com `queryLLM` mockado, e o que se lê é o
 * `config.task` que chegou ao provedor.
 *
 * As cinco mutações que a suíte precisa continuar matando:
 *
 *   TEXT_MODELS.pro → flash                    (coberta em modelRegistry.test.ts)
 *   generateGameTurn pede 'textClassification' (o turno do jogo em Flash)
 *   generateUniverseContext pede 'fontOnly'    (maxTokens errado)
 *   updateHeavyContext pede 'colorsOnly'       (memória no tier cosmético)
 *   PHASE_TASKS.blueprint → 'keyValidation'    (mundo com maxTokens: 1)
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
import {
	analyzeCustomAction,
	classifyAndProcessPlayerInput,
	generateActionOptions,
	generateGameTurn,
	generateThemeColors,
	generateUniverseContext,
	normalizeNarrativeStyleBrief,
	processOnboardingStep,
	processPlayerMessage,
	updateGridPositions,
	updateHeavyContext,
} from '../../services/ai/openaiClient';
import { runStoryInitializationPipeline } from '../../services/ai/storyInitialization';
import { TASK_MODELS } from '../../constants/models';
import type { AiTask } from '../../constants/models';

const REGISTRY_TASKS = Object.keys(TASK_MODELS);

const KEY = 'sk-do-jogador';

/** O estado mínimo que os construtores de prompt leem. */
const gameState = () =>
	({
		id: 'game-1',
		title: 'Aethoria',
		turnCount: 3,
		lastPlayed: Date.now(),
		config: { universeName: 'Aethoria', universeType: 'original', language: 'pt', combatStyle: 'descriptive' },
		characters: {
			'player-1': {
				id: 'player-1',
				name: 'Rhea',
				description: 'uma batedora',
				isPlayer: true,
				locationId: 'loc-1',
				stats: { hp: 10 },
				inventory: [],
				relationships: {},
				state: 'idle',
			},
		},
		locations: { 'loc-1': { id: 'loc-1', name: 'Vilarejo', description: 'um vilarejo', connectedLocationIds: [] } },
		messages: [],
		events: [],
		playerCharacterId: 'player-1',
		currentLocationId: 'loc-1',
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	}) as any;

/** A resposta do turno anterior, para quem analisa o que acabou de acontecer. */
const recentResponse = () =>
	({
		messages: [{ type: 'narration', text: 'A porta se abre.' }],
		stateUpdates: { eventLog: 'a porta se abriu' },
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	}) as any;

/**
 * Cada chamada de `services/ai` que fala com o registry, e a tarefa que ela DEVE
 * pedir. A tarefa está escrita à mão: comparar contra a constante que se quer
 * afirmar seria tautologia.
 */
const CALL_SITES: ReadonlyArray<[string, AiTask, () => Promise<unknown>]> = [
	['generateGameTurn', 'gameMaster', () => generateGameTurn(KEY, 'ataco o goblin', gameState(), 'pt')],
	['generateActionOptions', 'actionOptions', () => generateActionOptions(KEY, gameState(), 'pt')],
	['analyzeCustomAction', 'customActionAnalysis', () => analyzeCustomAction(KEY, 'escalo o muro', gameState(), 'pt')],
	[
		'processPlayerMessage',
		'playerMessageProcessing',
		() => processPlayerMessage(KEY, 'oi, tudo bem?', gameState(), 'pt'),
	],
	[
		'classifyAndProcessPlayerInput',
		'textClassification',
		() => classifyAndProcessPlayerInput(KEY, 'olho o guarda e digo "boa noite"', gameState(), 'pt'),
	],
	['generateUniverseContext', 'universeContext', () => generateUniverseContext(KEY, 'Aethoria', 'original', 'pt')],
	['updateHeavyContext', 'heavyContext', () => updateHeavyContext(KEY, gameState(), recentResponse(), 'pt')],
	[
		'generateThemeColors',
		'themeColors',
		() => generateThemeColors(KEY, { universeName: 'Aethoria', universeType: 'original', language: 'pt' }),
	],
	['processOnboardingStep', 'onboarding', () => processOnboardingStep(KEY, [], 'original', 'pt')],
	['updateGridPositions', 'gridUpdate', () => updateGridPositions(KEY, gameState(), recentResponse(), 'pt', 3)],
	['normalizeNarrativeStyleBrief', 'narrativeStyleNormalize', () => normalizeNarrativeStyleBrief(KEY, 'noir chuvoso')],
];

/**
 * Um blueprint plausível. As seis fases que correm depois dele leem
 * `locationSeeds`/`playerSeed` para montar o próprio prompt, e `runPhase` monta
 * as mensagens DENTRO do try: um blueprint vazio faria a fase cair no fallback
 * sem nunca chegar ao provedor, e o teste mediria menos chamadas do que existem.
 */
const BLUEPRINT_STUB = JSON.stringify({
	locationSeeds: [
		{ id: 'loc_seed', name: 'Portao de Aethoria', environment: 'landmark', hook: 'a historia comeca', tone: 'tenso' },
	],
	playerSeed: {
		id: 'player_seed',
		name: 'Rhea',
		archetype: 'batedora',
		motivation: 'procura o irmao',
		visualTraits: 'capa esfarrapada',
		gearFocus: 'kit de viagem',
	},
	npcSeeds: [{ id: 'npc_seed_1', name: 'Guarda', role: 'guide' }],
	toneDirectives: ['Cinematic'],
	economyPreset: 'standard',
	questDifficultyTier: 'balanced',
});

/** Roda o pipeline inteiro e devolve as tarefas que chegaram ao provedor. */
const runPipeline = async (): Promise<string[]> => {
	(queryLLM as jest.Mock).mockClear();
	(queryLLM as jest.Mock).mockResolvedValue({ text: BLUEPRINT_STUB });
	await runStoryInitializationPipeline({
		apiKey: KEY,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		config: { universeName: 'Aethoria', universeType: 'original', playerName: 'Rhea', combatStyle: 'tactical' } as any,
		language: 'pt',
		enableGridSeed: true,
	}).catch(() => undefined);
	return (queryLLM as jest.Mock).mock.calls.map((call) => call[2].task);
};

const configOf = (index = 0) => (queryLLM as jest.Mock).mock.calls[index][2];

/** Executa a função e devolve o `config` que chegou ao provedor. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const drive = async (run: () => Promise<unknown>): Promise<any> => {
	(queryLLM as jest.Mock).mockClear();
	// Resposta genérica válida: nenhuma função deve morrer no parse antes da hora.
	(queryLLM as jest.Mock).mockResolvedValue({ text: '{}' });
	await run().catch(() => undefined);
	expect(queryLLM as jest.Mock).toHaveBeenCalled();
	return configOf(0);
};

describe('A6 — services/ai só fala em tarefas do registry', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockClear();
		(queryLLM as jest.Mock).mockResolvedValue({ text: '{}' });
	});

	/**
	 * O coração da proteção migrada. Um teste por CHAMADA, não por entrada de
	 * mapa: trocar a tarefa dentro de qualquer uma destas funções mata o teste
	 * dela, com o nome da função no relatório.
	 */
	describe('cada chamada pede exatamente a sua tarefa', () => {
		it.each(CALL_SITES)('%s pede a tarefa "%s"', async (_name, task, run) => {
			const config = await drive(run);

			expect(config.task).toBe(task);
		});

		it.each(CALL_SITES)('%s viaja com `task`, nunca com um `model` literal', async (_name, _task, run) => {
			const config = await drive(run);

			expect(config.model).toBeUndefined();
			expect(REGISTRY_TASKS).toContain(config.task);
		});
	});

	/**
	 * O pipeline de criação de mundo, pelo mesmo critério: `PHASE_TASKS` também
	 * era ponte — um despacho de fase para tarefa lido de dentro do helper. Agora
	 * cada fase declara a tarefa no próprio `runPhase`, e o que se afirma é o
	 * conjunto de tarefas que SAIU do pipeline. Conjunto, não sequência: seis das
	 * sete fases correm em paralelo e a ordem entre elas não é contrato.
	 */
	describe('o pipeline de criação de mundo pede exatamente estas sete tarefas', () => {
		const PHASE_TASKS_EXPECTED = [
			'storyBlueprint',
			'startingLocation',
			'playerSheet',
			'supportingNPCs',
			'openingNarration',
			'questHooks',
			'gridSeed',
		];

		it('pede as sete, sem faltar nem sobrar nenhuma', async () => {
			const tasks = await runPipeline();

			expect([...tasks].sort()).toEqual([...PHASE_TASKS_EXPECTED].sort());
		});

		it('toda tarefa que sai do pipeline existe no registry', async () => {
			const tasks = await runPipeline();

			for (const task of tasks) {
				expect(REGISTRY_TASKS).toContain(task);
			}
		});

		it('nenhuma fase viaja com um `model` literal', async () => {
			await runPipeline();

			for (const call of (queryLLM as jest.Mock).mock.calls) {
				expect(call[2].model).toBeUndefined();
			}
		});
	});

	/**
	 * Os testes acima morrem se a TAREFA PEDIDA mudar. Estes morrem se o
	 * COMPORTAMENTO da tarefa pedida mudar — é a mesma mutação vista pelo outro
	 * lado. Fazer `updateHeavyContext` pedir `'colorsOnly'` continua sendo uma
	 * tarefa válida do registry, continua compilando, e joga a memória
	 * persistente da campanha no tier cosmético: Flash, sem raciocínio.
	 */
	describe('o que o jogador lê resolve para o Pro, seja qual for o nome do meio', () => {
		const PRO = 'deepseek/deepseek-v4.1-flash-1017';

		/** As chamadas cuja saída o jogador LÊ ou entre as quais ele ESCOLHE. */
		const PLAYER_FACING = CALL_SITES.filter(([name]) =>
			[
				'generateGameTurn',
				'analyzeCustomAction',
				'processPlayerMessage',
				'generateUniverseContext',
				'updateHeavyContext',
				'processOnboardingStep',
				'updateGridPositions',
			].includes(name)
		);

		it.each(PLAYER_FACING)('%s resolve para o Pro', async (_name, _task, run) => {
			const config = await drive(run);

			expect(TASK_MODELS[config.task as AiTask].model).toBe(PRO);
		});

		it.each(PLAYER_FACING)('%s resolve com raciocínio ligado', async (_name, _task, run) => {
			const config = await drive(run);

			expect(TASK_MODELS[config.task as AiTask].reasoningEffort).not.toBe('minimal');
		});

		it('generateUniverseContext resolve para a tarefa com teto de 8000 tokens e saída em texto', async () => {
			const config = await drive(() => generateUniverseContext(KEY, 'Aethoria', 'original', 'pt'));

			const registered = TASK_MODELS[config.task as AiTask];
			expect(registered.maxTokens).toBe(8000);
			expect(registered.responseFormat).toBe('text');
		});

		it('toda fase de criação de mundo resolve com raciocínio ligado', async () => {
			await runPipeline();

			const WORLD_CREATION_TASKS = new Set([
				'storyBlueprint',
				'startingLocation',
				'playerSheet',
				'supportingNPCs',
				'openingNarration',
				'questHooks',
				'gridSeed',
				'universeContext',
			]);

			for (const call of (queryLLM as jest.Mock).mock.calls) {
				const task = call[2].task as AiTask;
				const config = TASK_MODELS[task];
				if (!WORLD_CREATION_TASKS.has(task)) continue;

				// Todos os tasks de criação de mundo têm raciocínio ligado
				expect(config.reasoningEffort).not.toBe('minimal');
				expect(['high', 'xhigh']).toContain(config.reasoningEffort);
			}
		});
	});

	/**
	 * D2 — a mensagem do jogador reescrita na voz do personagem reaproveitava
	 * `textClassification`, ou seja, saía em Flash com `temperature: 0` e sem
	 * raciocínio. É o texto que ele lê de volta na tela a cada turno. Agora se
	 * afirma nos dois call sites de uma vez: eles NÃO podem pedir a mesma coisa.
	 */
	it('processPlayerMessage não reaproveita a tarefa de classificação', async () => {
		const processing = await drive(() => processPlayerMessage(KEY, 'oi, tudo bem?', gameState(), 'pt'));
		const classification = await drive(() =>
			classifyAndProcessPlayerInput(KEY, 'olho o guarda e digo "boa noite"', gameState(), 'pt')
		);

		expect(processing.task).toBe('playerMessageProcessing');
		expect(processing.task).not.toBe(classification.task);
		expect(TASK_MODELS[processing.task as AiTask].model).toBe(TASK_MODELS.gameMaster.model);
	});

	it('nenhuma fase de criação de mundo herda um teto de 1 token', async () => {
		await runPipeline();

		expect((queryLLM as jest.Mock).mock.calls.length).toBe(7);
		for (const call of (queryLLM as jest.Mock).mock.calls) {
			const task = call[2].task as AiTask;
			expect({ task, maxTokens: TASK_MODELS[task].maxTokens }).toEqual({ task, maxTokens: undefined });
		}
	});

	it('nenhuma chamada carrega um id de modelo disfarçado de tarefa', async () => {
		const fromCallSites: string[] = [];
		for (const [, , run] of CALL_SITES) {
			fromCallSites.push((await drive(run)).task);
		}

		for (const task of fromCallSites) {
			expect(task).not.toMatch(/^gpt-|^deepseek|\//);
		}
	});
});
