/**
 * Testes do turno offline SEM modelo: provedores falsos no lugar do d1/LFM3.
 *
 * Cobrem a fiação que os testes de prompts/narrativa/decisão não veem:
 * lote → política → sorteio → prompt → texto → auditoria → estado persistido.
 */

import type { Character, GameState, Location, SceneState } from '../../types';
import { MessageType } from '../../types';
import type {
	DecisionAnswer,
	DecisionProvider,
	DecisionQuestion,
	DecisionRequest,
	TextProvider,
	TextRequest,
	TextResult,
} from '../../services/offline/contracts';
import { runOfflineTurn } from '../../services/offline/turn/orchestrator';
import { buildSceneContext } from '../../services/offline/context';
import { createNarrativeState, planTurn } from '../../services/offline/narrative';
import { languageMatches } from '../../services/offline/turn/language';
import { auditFromAnswers, withLanguageVerdict } from '../../services/offline/turn/audit';
import { generateOfflineOptions } from '../../services/offline/actions/options';
import { analyzeOfflineAction } from '../../services/offline/actions/customAction';

function character(overrides: Partial<Character> & Pick<Character, 'id' | 'name'>): Character {
	return {
		description: 'Uma pessoa com interesse neste lugar.',
		isPlayer: false,
		locationId: 'loc_bridge',
		stats: { hp: 30, maxHp: 30, gold: 5 },
		inventory: [],
		relationships: {},
		state: 'idle',
		avatarColor: '#44403c',
		...overrides,
	};
}

function story(): GameState {
	const location: Location = {
		id: 'loc_bridge',
		name: 'Ponte de Cinzas',
		description: 'Arcos partidos e névoa no rio.',
		connectedLocationIds: [],
	};
	const scene: SceneState = {
		id: 'scene_1',
		kind: 'dialogue',
		status: 'active',
		objective: 'Descobrir quem cortou a corda.',
		participantIds: ['player_1', 'npc_1'],
		locationId: location.id,
		budget: { spent: 1, softLimit: 4, hardLimit: 6 },
		startedTurn: 1,
		clocks: [
			{
				id: 'clock_1',
				name: 'Paciência',
				filled: 1,
				segments: 4,
				hidden: false,
				createdTurn: 1,
				payoff: 'Ele sai.',
			},
		],
	};
	return {
		id: 'test',
		title: 'Teste',
		turnCount: 1,
		lastPlayed: Date.now(),
		config: {
			universeType: 'original',
			universeName: 'Vale',
			combatStyle: 'descriptive',
			dialogueHeavy: true,
			language: 'pt',
		},
		characters: {
			player_1: character({ id: 'player_1', name: 'Íris', isPlayer: true, description: 'Cartógrafa.' }),
			npc_1: character({ id: 'npc_1', name: 'Vahl', description: 'Barqueiro.' }),
		},
		locations: { loc_bridge: location },
		messages: [
			{
				id: 'm1',
				senderId: 'GM',
				text: 'A névoa sobe do rio e cobre a ponte.',
				type: MessageType.NARRATION,
				timestamp: Date.now(),
				pageNumber: 1,
			},
		],
		events: [],
		playerCharacterId: 'player_1',
		currentLocationId: location.id,
		scene,
		npcSocial: {
			npc_1: {
				characterId: 'npc_1',
				role: 'gatekeeper',
				patience: 3,
				patienceMax: 4,
				status: 'engaged',
				want: 'Que a ponte continue caída.',
				wantProgress: 0,
				interests: [],
				topicsCovered: [],
				refusedDemands: [],
				lastInteractionTurn: 1,
			},
		},
		memories: [
			{
				id: 'mem1',
				gameId: 'test',
				kind: 'discovery',
				text: 'A corda foi cortada com lâmina.',
				participantIds: ['player_1'],
				locationId: 'loc_bridge',
				keywords: ['corda'],
				importance: 5,
				turn: 1,
				lastAccessTurn: 1,
				status: 'open',
				pinned: false,
			},
		],
	};
}

/** Responde qualquer lote de forma determinística, como o d1 faria. */
function answersFor(questions: Record<string, DecisionQuestion>): Record<string, DecisionAnswer> {
	const answers: Record<string, DecisionAnswer> = {};
	for (const [key, question] of Object.entries(questions)) {
		if (question.type === 'noul') {
			const yes = key.endsWith('_audit');
			answers[key] = { type: 'noul', noul: yes ? 0.92 : 0.08 };
		} else if (question.type === 'score') {
			let score = 2;
			if (key === 'tension') score = 3;
			else if (key === 'clock') score = 2;
			answers[key] = {
				type: 'score',
				score,
				legend: {},
				probabilities: {},
				confidence: 0.8,
			};
		} else {
			const options = Object.keys(question.criteria);
			const preferred =
				key === 'mode'
					? 'social'
					: key === 'position'
						? 'risky'
						: key === 'effect'
							? 'standard'
							: key === 'verdict'
								? 'allow'
								: key === 'refusal_reason'
									? 'not_in_world'
									: key === 'image_kind'
										? 'none'
										: key === 'audio_emotion'
											? 'calm'
											: key.startsWith('bond_')
												? 'none'
												: key.startsWith('social_')
													? 'new_question'
													: (options[0] ?? 'none');
			const choice = options.includes(preferred) ? preferred : (options[0] ?? 'none');
			answers[key] = {
				type: 'choice',
				choice,
				probabilities: { [choice]: 0.8 },
				confidence: 0.8,
			};
		}
	}
	return answers;
}

function fakeDecision(): DecisionProvider {
	return {
		async decide(request: DecisionRequest) {
			return { answers: answersFor(request.questions), model: 'fake-d1', latencyMs: 1 };
		},
	};
}

function fakeText(narration = 'A névoa cede. Vahl encosta a lanterna na pedra e espera.'): TextProvider & {
	calls: TextRequest[];
} {
	const calls: TextRequest[] = [];
	return {
		calls,
		async generate(request: TextRequest): Promise<TextResult> {
			calls.push(request);
			if (request.user.includes('STRICT JSON')) {
				return {
					text: JSON.stringify({
						options: [
							{ text: 'Examinar a corda.', intent: 'PROBE' },
							{ text: 'Oferecer o mapa.', intent: 'LEVERAGE' },
							{ text: 'Pressionar Vahl.', intent: 'PRESS' },
							{ text: 'Recuar para a névoa.', intent: 'SIDESTEP' },
							{ text: 'Gritar pelo barqueiro.', intent: 'ESCALATE' },
						],
					}),
				};
			}
			return { text: narration };
		},
	};
}

describe('runOfflineTurn', () => {
	it('monta o turno completo sem rede e persiste o estado narrativo', async () => {
		const input = story();
		const text = fakeText();
		const result = await runOfflineTurn(
			{ story: input, language: 'pt', action: { text: 'Eu examino a corda e pergunto a Vahl.', kind: 'custom' } },
			{ decision: fakeDecision(), text }
		);

		expect(result.promptId).toBe('GM_SOCIAL_NEGOTIATION');
		expect(result.outcome.position).toBe('risky');
		expect(result.outcome.effect).toBe('standard');
		expect(result.chances.bands.reduce((sum, band) => sum + band.probability, 0)).toBeCloseTo(1, 9);
		expect(result.audit.repairs).toEqual([]);
		expect(result.narration).toContain('névoa');
		expect(result.narrativeState.turn).toBe(2);
		expect(result.narrativeState.degreeHistory).toHaveLength(1);
		expect(result.decision.mode).toBe('social');
		expect(text.calls.length).toBeGreaterThan(0);
	});

	it('o diretor veta combate quando a recompensa está atrasada', async () => {
		const input = story();
		input.offlineNarrative = createNarrativeState({ turn: 8, rewardDebt: 2, recentModes: ['combat', 'combat'] });
		const decision: DecisionProvider = {
			async decide(request) {
				const answers = answersFor(request.questions);
				answers.mode = { type: 'choice', choice: 'combat', probabilities: { combat: 0.9 }, confidence: 0.9 };
				return { answers, model: 'fake-d1', latencyMs: 1 };
			},
		};
		const result = await runOfflineTurn(
			{ story: input, language: 'pt', action: { text: 'Eu saco a faca.', kind: 'custom' } },
			{ decision, text: fakeText() }
		);
		expect(result.decision.mode).not.toBe('combat');
	});

	it('re-tenta prosa vazia desligando o raciocínio', async () => {
		const text = fakeText('');
		let call = 0;
		const provider: TextProvider = {
			async generate(request) {
				call += 1;
				if (call === 1) return { text: '' };
				return { text: 'A ponte range e Vahl ergue a lanterna.' };
			},
		};
		const result = await runOfflineTurn(
			{ story: story(), language: 'pt', action: { text: 'Eu espero.', kind: 'custom' } },
			{ decision: fakeDecision(), text: provider }
		);
		expect(call).toBeGreaterThanOrEqual(2);
		expect(result.narration.length).toBeGreaterThan(10);
		void text;
	});
});

describe('generateOfflineOptions', () => {
	it('devolve opções com dificuldade do motor', async () => {
		const options = await generateOfflineOptions({
			story: story(),
			language: 'pt',
			decision: fakeDecision(),
			text: fakeText(),
		});
		expect(options).toHaveLength(5);
		for (const option of options) {
			expect(option.difficulty).toBeDefined();
			expect(option.goodChance).toBeGreaterThanOrEqual(0);
			expect(option.badChance).toBeGreaterThanOrEqual(0);
		}
	});
});

describe('analyzeOfflineAction', () => {
	it('recusa o impossível sem chances jogáveis', async () => {
		const decision: DecisionProvider = {
			async decide(request) {
				const answers = answersFor(request.questions);
				answers.impossible = { type: 'noul', noul: 0.94 };
				answers.verdict = { type: 'choice', choice: 'refuse', probabilities: { refuse: 0.9 }, confidence: 0.9 };
				return { answers, model: 'fake-d1', latencyMs: 1 };
			},
		};
		const result = await analyzeOfflineAction({
			story: story(),
			action: 'Eu voo até a lua.',
			language: 'pt',
			decision,
		});
		expect(result.goodChance).toBe(0);
		expect(result.badChance).toBe(0);
		expect(result.ruling?.verdict).toBe('refuse');
	});
});

describe('languageMatches', () => {
	it('detecta prosa portuguesa e deriva de idioma no meio', () => {
		expect(languageMatches('A névoa sobe do rio e cobre a ponte partida enquanto Vahl espera.', 'pt').matches).toBe(
			true
		);
		expect(
			languageMatches(
				'Mestre Vahl turns the lantern over and watches the river. A névoa sobe do rio e cobre a ponte partida.',
				'pt'
			).matches
		).toBe(false);
		expect(languageMatches('Проверка текста на русском языке здесь.', 'ru').matches).toBe(true);
	});
});

describe('auditoria', () => {
	it('o veredito de idioma recalcula os reparos', () => {
		const base = auditFromAnswers({
			degree_audit: { type: 'noul', noul: 0.9 },
			agency_audit: { type: 'noul', noul: 0.9 },
			language_audit: { type: 'noul', noul: 0.1 },
			facts_audit: { type: 'noul', noul: 0.9 },
		});
		expect(base.repairs).toContain('language');
		expect(withLanguageVerdict(base, true).repairs).toEqual([]);
	});
});

describe('buildSceneContext', () => {
	it('traduz o save em faixas e preserva a cena', () => {
		const plan = planTurn({ state: createNarrativeState({ turn: 2 }) }).plan;
		const context = buildSceneContext({ story: story(), language: 'pt', plan });
		expect(context.onStage.map((npc) => npc.name)).toEqual(['Vahl']);
		expect(context.player.name).toBe('Íris');
		expect(context.memories).toHaveLength(1);
		expect(context.scene.clocks).toHaveLength(1);
		expect(context.arc.beat).toBe(plan.beat);
	});
});
