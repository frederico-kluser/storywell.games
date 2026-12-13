/**
 * Testes da decisão do site: cliente da Decisions API + mapeamento para o motor.
 */

import { DECISION_MODEL } from '../../constants/models';
import { openRouterDecisionProvider } from '../../services/providers/decisions';
import { ProviderError } from '../../services/providers/contracts';
import type { DecisionRequest } from '../../services/providers/contracts';
import { decide } from '../../services/providers';
import {
	analyzeActionWithDecision,
	buildActionDecisionQuestions,
	buildActionDecisionState,
	buildOptionsDecisionQuestions,
	scoreActionOptionsWithDecision,
} from '../../services/ai/decision';
import type { ActionOption, GameState } from '../../types';

jest.mock('../../services/providers', () => ({
	decide: jest.fn(),
}));

const decideMock = decide as jest.MockedFunction<typeof decide>;

const CREDS = { openrouter: 'sk-or-test' };

const jsonResponse = (body: unknown): Response =>
	({
		ok: true,
		status: 200,
		headers: { get: () => 'application/json' },
		text: async () => JSON.stringify(body),
		json: async () => body,
	}) as unknown as Response;

const request: DecisionRequest = {
	model: DECISION_MODEL,
	state: 'a player tries to open a sealed door',
	questions: {
		allowed: {
			type: 'choice',
			instructions: 'Can the action happen?',
			criteria: { yes: 'possible', no: 'impossible' },
		},
		difficulty: {
			type: 'score',
			instructions: 'How hard?',
			criteria: ['easy', 'normal', 'hard'],
		},
	},
};

const story = (): GameState =>
	({
		id: 's1',
		playerCharacterId: 'player_1',
		currentLocationId: 'loc_1',
		characters: {
			player_1: {
				id: 'player_1',
				name: 'Íris',
				description: 'Cartógrafa.',
				isPlayer: true,
				stats: { strength: 4, wits: 7 },
			},
			npc_1: { id: 'npc_1', name: 'Vahl', description: 'Barqueiro.', isPlayer: false },
		},
		locations: { loc_1: { id: 'loc_1', name: 'Ponte', description: 'Pedra e névoa.' } },
		scene: { objective: 'Cruzar a ponte', kind: 'exploration', participantIds: ['player_1', 'npc_1'] },
		messages: [{ id: 'm1', senderId: 'GM', text: 'A névoa sobe.', type: 'narration' }],
	}) as unknown as GameState;

describe('openRouterDecisionProvider', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('chama /api/alpha/decisions com modelo, state e questions', async () => {
		const fetchSpy = jest.fn().mockResolvedValue(
			jsonResponse({
				model: DECISION_MODEL,
				answers: {
					allowed: { type: 'choice', choice: 'yes', confidence: 0.91, probabilities: { yes: 0.91, no: 0.09 } },
					difficulty: { type: 'score', score: 1.7, confidence: 0.8, legend: {}, probabilities: {} },
				},
			})
		);
		global.fetch = fetchSpy as unknown as typeof fetch;

		const response = await openRouterDecisionProvider.decide(request, CREDS);

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const [url, init] = fetchSpy.mock.calls[0]!;
		expect(String(url)).toBe('https://openrouter.ai/api/alpha/decisions');
		expect(init?.headers).toMatchObject({ Authorization: 'Bearer sk-or-test' });
		const body = JSON.parse(String(init?.body));
		expect(body.model).toBe(DECISION_MODEL);
		expect(body.state).toBe(request.state);
		expect(body.questions.allowed.type).toBe('choice');
		expect(response.answers.allowed).toEqual({
			type: 'choice',
			choice: 'yes',
			confidence: 0.91,
			probabilities: { yes: 0.91, no: 0.09 },
		});
		expect(response.answers.difficulty).toMatchObject({ type: 'score', score: 1.7 });
	});

	it('recusa resposta sem answers', async () => {
		global.fetch = jest.fn().mockResolvedValue(jsonResponse({ model: DECISION_MODEL })) as unknown as typeof fetch;
		await expect(openRouterDecisionProvider.decide(request, CREDS)).rejects.toBeInstanceOf(ProviderError);
	});

	it('exige chave', async () => {
		await expect(openRouterDecisionProvider.decide(request, { openrouter: '' })).rejects.toMatchObject({
			kind: 'invalid_key',
		});
	});
});

describe('builders de decisão', () => {
	it('o estado leva ação, jogador e cena', () => {
		const state = JSON.parse(buildActionDecisionState(story(), 'Abrir a porta', 'pt'));
		expect(state.action).toBe('Abrir a porta');
		expect(state.player.name).toBe('Íris');
		expect(state.scene.location).toBe('Ponte');
	});

	it('as perguntas incluem veredito, dificuldade e categoria de recusa', () => {
		const questions = buildActionDecisionQuestions(story());
		expect(questions.verdict?.type).toBe('choice');
		expect(questions.difficulty?.type).toBe('score');
		expect(questions.refusal_reason?.type).toBe('choice');
		expect(questions.stat?.type).toBe('choice');
	});

	it('as opções viram N perguntas score', () => {
		const options = [{ text: 'A' }, { text: 'B' }] as ActionOption[];
		const questions = buildOptionsDecisionQuestions(story(), options);
		expect(Object.keys(questions)).toEqual(['option_0', 'option_1']);
	});
});

describe('analyzeActionWithDecision', () => {
	afterEach(() => jest.resetAllMocks());

	it('mapeia veredito allow e dificuldade para o motor', async () => {
		decideMock.mockResolvedValue({
			model: DECISION_MODEL,
			provider: 'openrouter',
			answers: {
				verdict: { type: 'choice', choice: 'allow', confidence: 0.9, probabilities: { allow: 0.9 } },
				difficulty: { type: 'score', score: 2, confidence: 0.9, legend: {}, probabilities: {} },
				stat: { type: 'choice', choice: 'wits', confidence: 0.8, probabilities: { wits: 0.8 } },
			},
		});
		const result = await analyzeActionWithDecision('k', story(), 'Examinar a corda', 'pt');
		expect(result).toMatchObject({ verdict: 'allow', rung: 2, statKey: 'wits' });
	});

	it('devolve null com confiança baixa ou erro', async () => {
		decideMock.mockResolvedValue({
			model: DECISION_MODEL,
			provider: 'openrouter',
			answers: {
				verdict: { type: 'choice', choice: 'allow', confidence: 0.1, probabilities: {} },
			},
		});
		await expect(analyzeActionWithDecision('k', story(), 'x', 'pt')).resolves.toBeNull();

		decideMock.mockRejectedValueOnce(new Error('alpha off'));
		await expect(analyzeActionWithDecision('k', story(), 'x', 'pt')).resolves.toBeNull();
	});
});

describe('scoreActionOptionsWithDecision', () => {
	afterEach(() => jest.resetAllMocks());

	it('substitui o degrau quando o score tem confiança', async () => {
		decideMock.mockResolvedValue({
			model: DECISION_MODEL,
			provider: 'openrouter',
			answers: {
				option_0: { type: 'score', score: 1, confidence: 0.9, legend: {}, probabilities: {} },
			},
		});
		const options: ActionOption[] = [
			{ text: 'A', goodChance: 5, badChance: 5, goodHint: '', badHint: '' },
			{ text: 'B', goodChance: 5, badChance: 5, goodHint: '', badHint: '' },
		];
		const scored = await scoreActionOptionsWithDecision('k', story(), options, 'pt');
		expect(scored[0]?.difficulty?.rung).toBe(1);
		expect(scored[0]?.goodChance).toBeGreaterThan(0);
		expect(scored[1]).toEqual(options[1]);
	});

	it('mantém as opções se a decisão falhar', async () => {
		decideMock.mockRejectedValueOnce(new Error('offline'));
		const options: ActionOption[] = [{ text: 'A', goodChance: 5, badChance: 5, goodHint: '', badHint: '' }];
		await expect(scoreActionOptionsWithDecision('k', story(), options, 'pt')).resolves.toEqual(options);
	});
});
