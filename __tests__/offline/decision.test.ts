/**
 * DECISÃO offline — perguntas, chances (motor) e política.
 *
 * Os testes medem o contrato de §5/§7 da arquitetura offline:
 *  - o lote do turno tem os ids combinados (um por decisão) e é compacto;
 *  - o `score` do d1 vira degrau, mas as CHANCES saem sempre de `RUNG_TABLE`
 *    (nenhuma porcentagem do modelo é copiada);
 *  - o sorteio é determinístico e cobre os 6 graus;
 *  - a política mapeia veto/modo/posição/efeito/alvo/rótulos e grava confiança;
 *  - a heurística responde qualquer lote, determinística, sem d1.
 */

import type { Character, GameState, GridSnapshot, OutcomeDegree, SceneKind } from '../../types';
import type {
	DecisionAnswer,
	DecisionQuestion,
	NarrativePlan,
	SceneCharacterContext,
	SceneClockContext,
	SceneContext,
} from '../../services/offline/contracts';
import { RUNG_TABLE, outcomeBands } from '../../services/game/difficulty';
import { degreeFromRoll } from '../../services/game/difficulty';
import {
	BOND_EVENT_KINDS,
	MEMORY_KINDS,
	SCENE_MODES,
	SOCIAL_MOVES,
	buildAuditQuestions,
	buildDecisionState,
	buildMemoryQuestions,
	buildTurnQuestions,
	countQuestions,
	decodeDecisionState,
	decisionStateOf,
	type TurnQuestionInput,
} from '../../services/offline/decision/questions';
import {
	BLEND_RUNG_CONFIDENCE,
	MODEL_RUNG_CONFIDENCE,
	OUTCOME_DEGREE_ORDER,
	chanceBands,
	computeTurnChances,
	degreeFor,
	deterministicRoll,
	rungFromScore,
} from '../../services/offline/decision/chances';
import {
	BACKGROUND_THRESHOLD,
	captureStanceSignals,
	engineSceneMode,
	isSceneMode,
	resolveTurnChances,
	resolveTurnDecision,
	resolveVeto,
	type ResolveTurnDecisionResult,
} from '../../services/offline/decision/policy';
import {
	HEURISTIC_CONFIDENCE,
	HEURISTIC_MODEL_ID,
	WORLD_BREAKING_MARKERS,
	heuristicAnswers,
	heuristicDecisionProvider,
	heuristicDifficultyIndex,
} from '../../services/offline/decision/heuristic';

// ============================================================================
// Fixtures
// ============================================================================

const PLAN: NarrativePlan = {
	act: 2,
	beat: 'rising',
	turn: 6,
	sceneIndex: 1,
	tension: 3,
	reward: { pacing: 'small', kind: 'knowledge', reason: 'the clue pays off' },
	exploration: { allowed: true, kind: 'investigate', reason: 'the hall is new' },
	modeBias: 'social',
	directive: 'Keep the pressure slow; the NPC is still deciding.',
	balance: { reward: 0.3, exploration: 0.4, pressure: 0.5 },
};

const SERA: SceneCharacterContext = {
	id: 'npc_sera',
	name: 'Sera Vell',
	role: 'npc',
	description: 'The keeper of the gate, cold and tired.',
	want: 'to know why the player came back',
	patience: { band: 'tense', current: 2, max: 6 },
	bond: { band: 'neutral', affection: 5, trust: 2, fear: 0 },
	status: 'talking',
	hpBand: 'full',
	voiceHint: 'clipped, cold',
};

const BRAM: SceneCharacterContext = {
	id: 'npc_bram',
	name: 'Bram',
	role: 'npc',
	description: 'A guard who owes the player a favor.',
	want: 'to stay out of trouble',
	patience: { band: 'calm', current: 5, max: 6 },
	bond: { band: 'warm', affection: 12, trust: 8, fear: 0 },
	status: 'idle',
	hpBand: 'full',
};

const THREAT_CLOCK: SceneClockContext = {
	id: 'clock_threat',
	name: 'Guards arrive',
	filled: 2,
	segments: 4,
	hidden: false,
	payoff: 'the guard captain walks in',
};

function makeSceneContext(
	over: {
		onStage?: SceneCharacterContext[];
		clocks?: SceneClockContext[];
		kind?: SceneKind;
		tension?: 1 | 2 | 3 | 4 | 5;
	} = {}
): SceneContext {
	return {
		language: 'en',
		storyTitle: 'The Ashen Crown',
		genre: 'dark_fantasy',
		universe: 'the Duchy of Varell',
		location: {
			id: 'loc_hall',
			name: 'The Great Hall',
			description: 'Cold stone and faded banners.',
			exits: ['courtyard'],
		},
		scene: {
			id: 'scene_1',
			kind: over.kind ?? 'dialogue',
			status: 'active',
			objective: 'Convince Sera to open the gate.',
			spent: 2,
			softLimit: 4,
			hardLimit: 6,
			clocks: over.clocks ?? [THREAT_CLOCK],
		},
		player: {
			id: 'player',
			name: 'Aldric',
			role: 'player',
			description: 'A disgraced knight.',
			hpBand: 'stable',
			status: 'wounded arm',
		},
		onStage: over.onStage ?? [SERA, BRAM],
		memories: ['Sera saw the player lie to the captain.', 'The gate key is missing.'],
		recentBeats: ['The player entered the hall.', 'Sera refused to talk about the key.'],
		arc: { ...PLAN, tension: over.tension ?? PLAN.tension },
		facts: ['Sera is alive.', 'The gate is locked.'],
	};
}

function makeCharacter(over: Partial<Character> & { id: string; name: string }): Character {
	return {
		id: over.id,
		name: over.name,
		description: over.description ?? 'A character.',
		isPlayer: over.isPlayer ?? false,
		locationId: over.locationId ?? 'loc_hall',
		stats: over.stats ?? { hp: 100, maxHp: 100, gold: 5 },
		inventory: over.inventory ?? [],
		relationships: {},
		state: over.state ?? 'idle',
	};
}

function makeGridSnapshot(): GridSnapshot {
	return {
		id: 'grid_1',
		gameId: 'game_1',
		atMessageNumber: 1,
		timestamp: 0,
		locationId: 'loc_hall',
		locationName: 'The Great Hall',
		characterPositions: [
			{ characterId: 'player', characterName: 'Aldric', position: { x: 1, y: 1 }, isPlayer: true },
			{ characterId: 'npc_sera', characterName: 'Sera Vell', position: { x: 1, y: 3 }, isPlayer: false },
			{ characterId: 'npc_bram', characterName: 'Bram', position: { x: 4, y: 1 }, isPlayer: false },
		],
	};
}

function makeGameState(over: { grid?: boolean } = {}): GameState {
	return {
		id: 'game_1',
		title: 'The Ashen Crown',
		turnCount: 6,
		lastPlayed: 0,
		config: {
			universeType: 'original',
			universeName: 'Varell',
			combatStyle: 'descriptive',
			dialogueHeavy: true,
			language: 'en',
		},
		characters: {
			player: makeCharacter({
				id: 'player',
				name: 'Aldric',
				isPlayer: true,
				stats: { hp: 70, maxHp: 100, gold: 12 },
			}),
			npc_sera: makeCharacter({ id: 'npc_sera', name: 'Sera Vell', locationId: 'loc_hall', state: 'talking' }),
			npc_bram: makeCharacter({ id: 'npc_bram', name: 'Bram', locationId: 'loc_hall' }),
		},
		locations: {
			loc_hall: {
				id: 'loc_hall',
				name: 'The Great Hall',
				description: 'Cold stone and faded banners.',
				connectedLocationIds: ['loc_yard'],
			},
			loc_yard: {
				id: 'loc_yard',
				name: 'The Courtyard',
				description: 'Mud and rain.',
				connectedLocationIds: ['loc_hall'],
			},
		},
		messages: [],
		events: [],
		playerCharacterId: 'player',
		currentLocationId: 'loc_hall',
		scene: {
			id: 'scene_1',
			kind: 'dialogue',
			status: 'active',
			objective: 'Convince Sera to open the gate.',
			participantIds: ['npc_sera', 'npc_bram'],
			locationId: 'loc_hall',
			budget: { spent: 2, softLimit: 4, hardLimit: 6 },
			startedTurn: 2,
			clocks: [
				{
					id: 'clock_threat',
					name: 'Guards arrive',
					filled: 2,
					segments: 4,
					hidden: false,
					createdTurn: 2,
					payoff: 'the guard captain walks in',
				},
			],
			refusals: { sceneRefusals: 0, lastRefusalTurn: -1, reasonLastUsedTurn: {} },
		},
		bonds: {
			'npc_sera->player': {
				fromId: 'npc_sera',
				toId: 'player',
				affection: 5,
				trust: 2,
				fear: 0,
				lastEventTurn: 4,
			},
			'npc_bram->player': {
				fromId: 'npc_bram',
				toId: 'player',
				affection: 12,
				trust: 8,
				fear: 0,
				lastEventTurn: 4,
			},
		},
		...(over.grid === false ? {} : { gridSnapshots: [makeGridSnapshot()] }),
	};
}

function makeTurnInput(over: Partial<TurnQuestionInput> = {}): TurnQuestionInput {
	return {
		context: over.context ?? makeSceneContext(),
		story: over.story ?? makeGameState(),
		action: over.action ?? {
			text: 'I ask Sera what she wants in exchange for the gate key.',
			kind: 'custom',
		},
		enginePosition: over.enginePosition ?? 'risky',
		engineEffect: over.engineEffect ?? 'standard',
		...(over.memoryCandidates ? { memoryCandidates: over.memoryCandidates } : {}),
	};
}

// ============================================================================
// Ajudantes de resposta falsa do d1
// ============================================================================

const noul = (value: number): DecisionAnswer => ({ type: 'noul', noul: value });

const choiceAnswer = (value: string, confidence = 0.9): DecisionAnswer => ({
	type: 'choice',
	choice: value,
	probabilities: { [value]: confidence },
	confidence,
});

const scoreAnswer = (score: number, confidence = 0.9): DecisionAnswer => ({
	type: 'score',
	score,
	legend: {},
	probabilities: { [String(score)]: 1 },
	confidence,
});

/** O lote completo de respostas "boas" para o fixture com 2 NPCs e 1 relógio. */
function fakeAnswers(): Record<string, DecisionAnswer> {
	return {
		difficulty: scoreAnswer(3, 0.9),
		impossible: noul(0.1),
		verdict: choiceAnswer('allow', 0.9),
		refusal_reason: choiceAnswer('not_in_world', 0.9),
		mode: choiceAnswer('combat', 0.8),
		position: choiceAnswer('controlled', 0.7),
		effect: choiceAnswer('great', 0.7),
		target: choiceAnswer('npc_sera', 0.9),
		critical: noul(0.8),
		tension: scoreAnswer(3, 0.8),
		heavy_context: noul(0.8),
		grid_update: noul(0.2),
		image_trigger: noul(0.8),
		image_kind: choiceAnswer('scene', 0.9),
		audio_trigger: noul(0.7),
		audio_emotion: choiceAnswer('tense', 0.8),
		clock: scoreAnswer(2, 0.6),
		memory_write: noul(0.8),
		memory_kind: choiceAnswer('promise', 0.7),
		social_npc_sera: choiceAnswer('new_question', 0.6),
		social_npc_bram: choiceAnswer('hostile_move', 0.6),
		bond_npc_sera: choiceAnswer('helped', 0.55),
		bond_npc_bram: choiceAnswer('none', 0.9),
	};
}

/** Valida a forma de toda pergunta do lote (contrato de `DecisionQuestion`). */
function expectValidQuestion(question: DecisionQuestion): void {
	expect(typeof question.instructions).toBe('string');
	expect(question.instructions.trim().length).toBeGreaterThan(0);
	if (question.type === 'noul') return;
	if (question.type === 'score') {
		expect(Array.isArray(question.criteria)).toBe(true);
		expect(question.criteria.length).toBeGreaterThanOrEqual(2);
		expect(question.criteria.length).toBeLessThanOrEqual(10);
		return;
	}
	const keys = Object.keys(question.criteria ?? {});
	expect(keys.length).toBeGreaterThanOrEqual(2);
	for (const key of keys) expect(typeof key).toBe('string');
}

// ============================================================================
// 1 — o lote do turno
// ============================================================================

describe('buildTurnQuestions — o lote do Portão 1', () => {
	it('emite todos os ids combinados para 2 NPCs e 1 relógio', () => {
		const questions = buildTurnQuestions(makeTurnInput());
		const expected = [
			'difficulty',
			'impossible',
			'verdict',
			'refusal_reason',
			'mode',
			'position',
			'effect',
			'target',
			'critical',
			'tension',
			'heavy_context',
			'grid_update',
			'image_trigger',
			'image_kind',
			'audio_trigger',
			'audio_emotion',
			'clock',
			'memory_write',
			'memory_kind',
			'social_npc_sera',
			'social_npc_bram',
			'bond_npc_sera',
			'bond_npc_bram',
		];
		for (const id of expected) expect(questions[id]).toBeDefined();
		expect(countQuestions(questions)).toBe(23);
	});

	it('mantém o vocabulário fechado de cada pergunta', () => {
		const questions = buildTurnQuestions(makeTurnInput());

		const difficulty = questions.difficulty;
		expect(difficulty.type).toBe('score');
		if (difficulty.type === 'score') {
			expect(difficulty.criteria).toEqual(['trivial', 'easy', 'moderate', 'hard', 'very hard', 'nearly impossible']);
		}

		const mode = questions.mode;
		expect(mode.type).toBe('choice');
		if (mode.type === 'choice') expect(Object.keys(mode.criteria)).toEqual([...SCENE_MODES]);

		const position = questions.position;
		if (position.type === 'choice')
			expect(Object.keys(position.criteria)).toEqual(['controlled', 'risky', 'desperate']);

		const effect = questions.effect;
		if (effect.type === 'choice') expect(Object.keys(effect.criteria)).toEqual(['limited', 'standard', 'great']);

		const target = questions.target;
		if (target.type === 'choice') expect(Object.keys(target.criteria)).toEqual(['npc_sera', 'npc_bram', 'none']);

		const social = questions.social_npc_sera;
		if (social.type === 'choice') expect(Object.keys(social.criteria)).toEqual([...SOCIAL_MOVES]);

		const bond = questions.bond_npc_sera;
		if (bond.type === 'choice') {
			expect(Object.keys(bond.criteria)).toEqual([...BOND_EVENT_KINDS, 'none']);
		}

		const memoryKind = questions.memory_kind;
		if (memoryKind.type === 'choice') expect(Object.keys(memoryKind.criteria)).toEqual([...MEMORY_KINDS]);

		const tension = questions.tension;
		if (tension.type === 'score') expect(tension.criteria).toHaveLength(5);
		const clock = questions.clock;
		if (clock.type === 'score') expect(clock.criteria).toHaveLength(5);

		for (const question of Object.values(questions)) expectValidQuestion(question);
	});

	it('NÃO inclui os auditores pós-narração no lote pré-turno', () => {
		const questions = buildTurnQuestions(makeTurnInput());
		expect(questions.degree_audit).toBeUndefined();
		expect(questions.agency_audit).toBeUndefined();
		expect(questions.language_audit).toBeUndefined();
		expect(questions.facts_audit).toBeUndefined();
	});

	it('omite target/social/bond/clock quando não há NPC nem relógio', () => {
		const questions = buildTurnQuestions(makeTurnInput({ context: makeSceneContext({ onStage: [], clocks: [] }) }));
		expect(questions.target).toBeUndefined();
		expect(questions.clock).toBeUndefined();
		expect(questions.social_npc_sera).toBeUndefined();
		expect(questions.bond_npc_sera).toBeUndefined();
		expect(countQuestions(questions)).toBe(17);
	});

	it('produz um estado compacto (< 4000 chars) que volta pelo decode', () => {
		const input = makeTurnInput();
		const state = buildDecisionState(input);
		expect(state.length).toBeLessThan(4000);
		expect(state.length).toBeLessThan(2500);
		const decoded = decodeDecisionState(state);
		expect(decoded).toBeDefined();
		expect(decoded?.action.text).toBe(input.action.text);
		expect(decoded?.scene.clocks).toHaveLength(1);
		expect(decoded?.onStage).toHaveLength(2);
		// O estado é JSON de UMA linha (o d1 lê tudo num único forward pass).
		expect(state.includes('\n')).toBe(false);
	});

	it('limita o texto da ação no estado — não infla com entrada longa', () => {
		const input = makeTurnInput({ action: { text: 'a '.repeat(4000), kind: 'custom' } });
		const state = buildDecisionState(input);
		expect(state.length).toBeLessThan(4000);
	});

	it('tolera estado corrompido sem lançar', () => {
		expect(decodeDecisionState('not json')).toBeUndefined();
		expect(decodeDecisionState('{"v":99}')).toBeUndefined();
		expect(decodeDecisionState(undefined)).toBeUndefined();
	});

	it('expõe o objeto do estado para inspeção (mesma forma do JSON)', () => {
		const snapshot = decisionStateOf(makeTurnInput());
		expect(snapshot.v).toBe(1);
		expect(snapshot.scene.kind).toBe('dialogue');
		expect(snapshot.scene.grid).toBe(true);
		expect(snapshot.engine).toEqual({ position: 'risky', effect: 'standard' });
		expect(snapshot.player.hpBand).toBe('stable');
	});
});

// ============================================================================
// 2 — chances: escada, bandas e cascata
// ============================================================================

describe('rungFromScore — do índice do score ao degrau', () => {
	it('arredonda e prende o score em 0..5 (rung 6 é do motor)', () => {
		expect(rungFromScore(-3)).toBe(0);
		expect(rungFromScore(0)).toBe(0);
		expect(rungFromScore(2.4)).toBe(2);
		expect(rungFromScore(2.6)).toBe(3);
		expect(rungFromScore(5)).toBe(5);
		expect(rungFromScore(9)).toBe(5);
	});

	it('lixo vira o degrau padrão (2), nunca NaN', () => {
		expect(rungFromScore(Number.NaN)).toBe(2);
		expect(rungFromScore(Number.POSITIVE_INFINITY)).toBe(2);
	});
});

describe('computeTurnChances — cascata de confiança', () => {
	it('usa o degrau do modelo com confiança ≥ 0.60', () => {
		const chances = computeTurnChances({ rung: 3, confidence: 0.8, engineRung: 1 });
		expect(chances.source).toBe('model');
		expect(chances.rung).toBe(3);
		expect(chances.goodChance).toBe(RUNG_TABLE[3].goodChance);
		expect(chances.badChance).toBe(RUNG_TABLE[3].badChance);
		expect(chances.notes.length).toBeGreaterThan(0);
	});

	it('usa o degrau do MOTOR com confiança < 0.35', () => {
		const chances = computeTurnChances({ rung: 4, confidence: 0.2, engineRung: 5 });
		expect(chances.source).toBe('engine');
		expect(chances.rung).toBe(5);
		expect(chances.confidence).toBe(0.2);
	});

	it('faz a média ponderada e arredonda no meio (blend)', () => {
		// 4×0.5 + 1×0.5 = 2.5 → 3
		const chances = computeTurnChances({ rung: 4, confidence: 0.5, engineRung: 1 });
		expect(chances.source).toBe('blend');
		expect(chances.rung).toBe(3);
		// 2×0.4 + 5×0.6 = 3.8 → 4
		const other = computeTurnChances({ rung: 2, confidence: 0.4, engineRung: 5 });
		expect(other.source).toBe('blend');
		expect(other.rung).toBe(4);
	});

	it('respeita os limiares exatos 0.60 e 0.35', () => {
		expect(computeTurnChances({ rung: 3, confidence: 0.6, engineRung: 1 }).source).toBe('model');
		expect(computeTurnChances({ rung: 3, confidence: 0.59, engineRung: 1 }).source).toBe('blend');
		expect(computeTurnChances({ rung: 3, confidence: 0.35, engineRung: 1 }).source).toBe('blend');
		expect(computeTurnChances({ rung: 3, confidence: 0.3499, engineRung: 1 }).source).toBe('engine');
		expect(MODEL_RUNG_CONFIDENCE).toBe(0.6);
		expect(BLEND_RUNG_CONFIDENCE).toBe(0.35);
	});

	it('clampa a confiança em [0,1]', () => {
		expect(computeTurnChances({ rung: 3, confidence: 1.5, engineRung: 1 }).confidence).toBe(1);
		expect(computeTurnChances({ rung: 3, confidence: -0.4, engineRung: 1 }).confidence).toBe(0);
	});

	it('deixa o degrau forçado vencer a cascata (rebaixamento de veto)', () => {
		const chances = computeTurnChances({ rung: 0, confidence: 0.9, engineRung: 2, forcedRung: 6 });
		expect(chances.source).toBe('engine');
		expect(chances.rung).toBe(6);
		expect(chances.goodChance).toBe(RUNG_TABLE[6].goodChance);
		expect(chances.badChance).toBe(RUNG_TABLE[6].badChance);
		expect(chances.notes[0]).toContain('forced rung 6');
	});

	it('lê goodChance/badChance SEMPRE da RUNG_TABLE do degrau final', () => {
		for (let rung = 0; rung <= 6; rung += 1) {
			const chances = computeTurnChances({ rung: rung as 0, confidence: 1, engineRung: 1 });
			expect(chances.goodChance).toBe(RUNG_TABLE[rung as 0].goodChance);
			expect(chances.badChance).toBe(RUNG_TABLE[rung as 0].badChance);
		}
	});

	it('converte as 6 bandas de outcomeBands em probabilidades que somam 1', () => {
		const chances = computeTurnChances({ rung: 3, confidence: 1, engineRung: 1 });
		const expected = outcomeBands(chances.goodChance, chances.badChance);
		const counts = [
			expected.criticalFailure,
			expected.failureForward,
			expected.partial,
			expected.successAtCost,
			expected.success,
			expected.criticalSuccess,
		];
		const total = counts.reduce((sum, count) => sum + count, 0);
		expect(total).toBe(100);
		expect(chances.bands.map((band) => band.degree)).toEqual([...OUTCOME_DEGREE_ORDER]);
		const sum = chances.bands.reduce((accumulator, band) => accumulator + band.probability, 0);
		expect(Math.abs(sum - 1)).toBeLessThanOrEqual(1e-9);
		chances.bands.forEach((band, index) => {
			expect(band.probability).toBeCloseTo(counts[index] / 100, 10);
		});
	});

	it('chanceBands cobre o roll inteiro (ruim → bom)', () => {
		const bands = chanceBands(25, 15);
		expect(bands).toHaveLength(6);
		expect(bands[0].degree).toBe('critical_failure');
		expect(bands[5].degree).toBe('critical_success');
		expect(bands.reduce((sum, band) => sum + band.probability, 0)).toBeCloseTo(1, 10);
	});
});

// ============================================================================
// 3 — sorteio determinístico
// ============================================================================

describe('deterministicRoll e degreeFor', () => {
	it('é estável e cai em [0,1)', () => {
		for (const seed of ['', 'game_1:6:0', 'game_1:6:1', 'ação com acento']) {
			const first = deterministicRoll(seed);
			const second = deterministicRoll(seed);
			expect(first).toBe(second);
			expect(first).toBeGreaterThanOrEqual(0);
			expect(first).toBeLessThan(1);
		}
	});

	it('seeds diferentes produzem números diferentes (não é constante)', () => {
		const values = new Set(Array.from({ length: 50 }, (_, index) => deterministicRoll(`turn-${index}`)));
		expect(values.size).toBeGreaterThan(45);
	});

	it('converte o roll no grau com as chances do motor', () => {
		const chances = computeTurnChances({ rung: 3, confidence: 1, engineRung: 3 });
		expect(degreeFor(chances, 0)).toBe('critical_failure');
		expect(degreeFor(chances, 0.5)).toBe(degreeFromRoll(50, chances.goodChance, chances.badChance));
		expect(degreeFor(chances, 0.999)).toBe('critical_success');
	});

	it('é monotônico: roll maior nunca piora o grau', () => {
		const chances = computeTurnChances({ rung: 2, confidence: 1, engineRung: 2 });
		let last = -1;
		for (let step = 0; step <= 100; step += 1) {
			const degree = degreeFor(chances, step / 100);
			const index = OUTCOME_DEGREE_ORDER.indexOf(degree as OutcomeDegree);
			expect(index).toBeGreaterThanOrEqual(last);
			last = index;
		}
	});
});

// ============================================================================
// 4 — a política
// ============================================================================

describe('resolveTurnDecision — respostas → TurnDecision', () => {
	it('mapeia rung/modo/posição/efeito/alvo/background/rótulos', () => {
		const input = makeTurnInput();
		const result = resolveTurnDecision({ input, answers: fakeAnswers(), engineRung: 2 });
		const { decision, chances } = result;

		expect(chances.source).toBe('model');
		expect(chances.rung).toBe(3);
		expect(decision.rung).toBe(3);
		expect(decision.rungSource).toBe('model');
		expect(decision.rungConfidence).toBe(0.9);
		expect(chances.goodChance).toBe(RUNG_TABLE[3].goodChance);
		expect(chances.badChance).toBe(RUNG_TABLE[3].badChance);

		expect(decision.veto).toMatchObject({ impossible: false, verdict: 'allow', probability: 0.1 });
		expect(decision.mode).toBe('combat');
		expect(decision.modeConfidence).toBe(0.8);
		expect(decision.position).toBe('controlled');
		expect(decision.effect).toBe('great');
		expect(decision.targetId).toBe('npc_sera');
		expect(decision.critical).toEqual({ active: true, tension: 4 });
		expect(decision.background).toEqual({
			heavyContext: true,
			gridUpdate: false,
			image: 'scene',
			audio: true,
		});
		expect(decision.labels.socialMoves).toEqual([
			{ npcId: 'npc_sera', move: 'new_question', confidence: 0.6 },
			{ npcId: 'npc_bram', move: 'hostile_move', confidence: 0.6 },
		]);
		expect(decision.labels.bondEvent).toEqual({ npcId: 'npc_sera', kind: 'helped', confidence: 0.55 });
		expect(decision.labels.clock).toEqual({ id: 'clock_threat', delta: 1, confidence: 0.6 });
		expect(decision.labels.memory).toEqual({ shouldWrite: true, kind: 'promise', confidence: 0.8 });
		expect(decision.questions.difficulty).toBeDefined();
	});

	it('reconstrói o lote na telemetria quando o chamador não passa um', () => {
		const input = makeTurnInput();
		const { decision } = resolveTurnDecision({ input, answers: fakeAnswers(), engineRung: 2 });
		expect(Object.keys(decision.questions)).toEqual(Object.keys(buildTurnQuestions(input)));
	});

	it('respeita as perguntas de fato enviadas quando o chamador as passa', () => {
		const input = makeTurnInput();
		const questions = { difficulty: buildTurnQuestions(input).difficulty };
		const { decision } = resolveTurnDecision({ input, answers: fakeAnswers(), engineRung: 2, questions });
		expect(decision.questions).toBe(questions);
	});

	it('caem no fallback do motor: modo inválido/pouco confiável, alvo fora do palco', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		answers.mode = choiceAnswer('sneaky', 0.99);
		answers.target = choiceAnswer('npc_ghost', 0.95);
		answers.position = choiceAnswer('controlled', 0.05);
		answers.effect = choiceAnswer('great', 0.01);
		const { decision } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.mode).toBe('social'); // modeBias do plano
		expect(decision.modeConfidence).toBe(0);
		expect(decision.targetId).toBeUndefined();
		expect(decision.position).toBe('risky'); // enginePosition do input
		expect(decision.effect).toBe('standard');
	});

	it('devolve tensão do plano quando o d1 não respondeu', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		delete answers.tension;
		answers.critical = noul(0.65); // abaixo de 0.75 e tensão 3 < 4 ⇒ inativo
		const { decision } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.critical).toEqual({ active: false, tension: 3 });
	});

	it('marca momento crítico com noul ≥ 0.75 sozinho', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		answers.tension = scoreAnswer(0, 0.9); // índice 0 → tensão 1
		answers.critical = noul(0.8);
		const { decision } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.critical.active).toBe(true);
		expect(decision.critical.tension).toBe(1);
	});

	it('marca momento crítico no combo noul ≥ 0.60 + tensão ≥ 4', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		answers.critical = noul(0.62);
		answers.tension = scoreAnswer(3, 0.9); // tensão 4
		const { decision } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.critical.active).toBe(true);
	});
});

describe('resolveVeto — S4', () => {
	it('impossible ≥ 0.5 recusa por padrão', () => {
		const answers = fakeAnswers();
		answers.impossible = noul(0.9);
		delete answers.verdict;
		const veto = resolveVeto(answers);
		expect(veto.impossible).toBe(true);
		expect(veto.verdict).toBe('refuse');
		expect(veto.reason).toBe('not_in_world');
		expect(veto.probability).toBe(0.9);
		expect(veto.confidence).toBeCloseTo(0.9, 10);
	});

	it('usa o motivo do d1 quando válido', () => {
		const answers = fakeAnswers();
		answers.impossible = noul(0.8);
		answers.verdict = choiceAnswer('refuse');
		answers.refusal_reason = choiceAnswer('contradicts_fact');
		const veto = resolveVeto(answers);
		expect(veto.verdict).toBe('refuse');
		expect(veto.reason).toBe('contradicts_fact');
	});

	it('sem sinal de impossible, veredito é allow', () => {
		expect(resolveVeto(fakeAnswers())).toMatchObject({ impossible: false, verdict: 'allow' });
		expect(resolveVeto({}).confidence).toBe(0);
	});

	it('um impossível NÃO recusado vira temeridade: rung 6 + desperate', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		answers.impossible = noul(0.9);
		answers.verdict = choiceAnswer('translate', 0.9);
		answers.position = choiceAnswer('controlled', 0.9);
		const { decision, chances } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.veto).toMatchObject({ impossible: true, verdict: 'translate' });
		expect(decision.position).toBe('desperate');
		expect(decision.rung).toBe(6);
		expect(decision.rungSource).toBe('engine');
		expect(chances.rung).toBe(6);
		expect(chances.goodChance).toBe(RUNG_TABLE[6].goodChance);
		expect(chances.notes[0]).toContain('forced rung 6');
	});
});

describe('resolveTurnChances — confiança baixa cai no degrau do motor', () => {
	it('com confidence 0.1, o degrau do motor vence', () => {
		const answers = fakeAnswers();
		answers.difficulty = scoreAnswer(5, 0.1);
		const chances = resolveTurnChances({ answers, engineRung: 2 });
		expect(chances.source).toBe('engine');
		expect(chances.rung).toBe(2);
		const { decision } = resolveTurnDecision({ input: makeTurnInput(), answers, engineRung: 2 });
		expect(decision.rung).toBe(2);
		expect(decision.rungConfidence).toBe(0.1);
	});

	it('sem resposta de dificuldade, usa o degrau do motor', () => {
		const chances = resolveTurnChances({ answers: {}, engineRung: 4 });
		expect(chances.source).toBe('engine');
		expect(chances.rung).toBe(4);
		expect(chances.confidence).toBe(0);
	});
});

describe('nenhuma porcentagem vem do d1', () => {
	it('as probabilidades do answer não alteram good/bad/bans', () => {
		const input = makeTurnInput();
		const answers = fakeAnswers();
		// A distribuição do modelo "promete" 90% de sucesso; o score diz degrau 1.
		answers.difficulty = {
			type: 'score',
			score: 1,
			legend: {},
			probabilities: { '0': 0.05, '1': 0.05, '5': 0.9 },
			confidence: 0.9,
		};
		const { decision, chances } = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(decision.rung).toBe(1);
		expect(chances.goodChance).toBe(RUNG_TABLE[1].goodChance);
		expect(chances.badChance).toBe(RUNG_TABLE[1].badChance);
		const bandTotal = chances.bands.reduce((sum, band) => sum + band.probability, 0);
		expect(bandTotal).toBeCloseTo(1, 10);
	});

	it('confidence de choice não move as chances do turno', () => {
		const input = makeTurnInput();
		const low = fakeAnswers();
		low.mode = choiceAnswer('combat', 0.01);
		const high = fakeAnswers();
		high.mode = choiceAnswer('combat', 0.99);
		const a = resolveTurnDecision({ input, answers: low, engineRung: 2 });
		const b = resolveTurnDecision({ input, answers: high, engineRung: 2 });
		expect(a.chances).toEqual(b.chances);
	});
});

describe('captureStanceSignals — espelho do hook', () => {
	it('lê hp, relógio, distância e tipo de cena do save', () => {
		const signals = captureStanceSignals(makeGameState());
		expect(signals.hp).toBe(70);
		expect(signals.maxHp).toBe(100);
		expect(signals.threatClockRatio).toBe(0.5);
		expect(signals.nearestHostileDistance).toBe(2);
		expect(signals.sceneKind).toBe('dialogue');
	});

	it('sem grid, não inventa distância', () => {
		const signals = captureStanceSignals(makeGameState({ grid: false }));
		expect(signals.nearestHostileDistance).toBeUndefined();
	});

	it('engineSceneMode usa o bias do diretor quando ele é um modo válido', () => {
		const context = makeSceneContext({ kind: 'combat' });
		const biased = { ...context, arc: { ...context.arc, modeBias: 'climax' as const } };
		expect(engineSceneMode(biased)).toBe('climax');
		expect(isSceneMode('climax')).toBe(true);
		expect(isSceneMode('sneaky')).toBe(false);
	});
});

// ============================================================================
// 5 — heurística determinística
// ============================================================================

describe('heuristicDecisionProvider', () => {
	it('responde TODOS os ids do lote do turno com o tipo certo', async () => {
		const input = makeTurnInput();
		const questions = buildTurnQuestions(input);
		const result = await heuristicDecisionProvider.decide({
			state: buildDecisionState(input),
			questions,
		});
		expect(result.model).toBe(HEURISTIC_MODEL_ID);
		expect(result.latencyMs).toBe(0);
		expect(Object.keys(result.answers)).toHaveLength(Object.keys(questions).length);
		for (const key of Object.keys(questions)) {
			expect(result.answers[key]).toBeDefined();
			expect(result.answers[key].type).toBe(questions[key].type);
		}
	});

	it('é determinística: mesma entrada ⇒ mesma saída', async () => {
		const input = makeTurnInput();
		const request = { state: buildDecisionState(input), questions: buildTurnQuestions(input) };
		const first = await heuristicDecisionProvider.decide(request);
		const second = await heuristicDecisionProvider.decide(request);
		expect(second).toEqual(first);
	});

	it('responde qualquer lote, inclusive ids que não conhece', async () => {
		const input = makeTurnInput();
		const questions: Record<string, DecisionQuestion> = {
			...buildTurnQuestions(input),
			foo: { type: 'noul', instructions: 'Is the foo present?' },
			bar: { type: 'choice', instructions: 'Pick one.', criteria: { a: 'the first', b: 'the second' } },
			baz: { type: 'score', instructions: 'Rate it.', criteria: ['low', 'mid', 'high'] },
		};
		const result = await heuristicDecisionProvider.decide({
			state: buildDecisionState(input),
			questions,
		});
		expect(result.answers.foo).toEqual({ type: 'noul', noul: 0.5 });
		expect(result.answers.bar).toMatchObject({ type: 'choice', choice: 'a', confidence: HEURISTIC_CONFIDENCE });
		expect(result.answers.baz).toMatchObject({ type: 'score', score: 1, confidence: HEURISTIC_CONFIDENCE });
	});

	it('marca impossível só com marcador óbvio de quebra de mundo', async () => {
		const input = makeTurnInput({ action: { text: 'I teleport to the moon and take the crown.', kind: 'custom' } });
		const questions = buildTurnQuestions(input);
		const result = await heuristicDecisionProvider.decide({
			state: buildDecisionState(input),
			questions,
		});
		const impossible = result.answers.impossible;
		expect(impossible.type).toBe('noul');
		if (impossible.type === 'noul') expect(impossible.noul).toBeGreaterThanOrEqual(0.5);
		const verdict = result.answers.verdict;
		expect(verdict).toMatchObject({ type: 'choice', choice: 'refuse' });
		expect(WORLD_BREAKING_MARKERS.length).toBeGreaterThan(0);

		const normal = makeTurnInput();
		const normalResult = await heuristicDecisionProvider.decide({
			state: buildDecisionState(normal),
			questions: buildTurnQuestions(normal),
		});
		const normalImpossible = normalResult.answers.impossible;
		if (normalImpossible.type === 'noul') expect(normalImpossible.noul).toBeLessThan(0.5);
	});

	it('respeita o piso de tensão para o momento crítico', async () => {
		const low = makeTurnInput({ context: makeSceneContext({ tension: 2 }) });
		const high = makeTurnInput({ context: makeSceneContext({ tension: 5 }) });
		const lowAnswers = heuristicAnswers(buildTurnQuestions(low), buildDecisionState(low));
		const highAnswers = heuristicAnswers(buildTurnQuestions(high), buildDecisionState(high));
		expect(lowAnswers.critical).toEqual({ type: 'noul', noul: 0.05 });
		expect(highAnswers.critical.type).toBe('noul');
		if (highAnswers.critical.type === 'noul') expect(highAnswers.critical.noul).toBeGreaterThanOrEqual(0.5);
	});

	it('mantém a dificuldade na faixa 0..5 e determinística', () => {
		const input = makeTurnInput();
		const state = decisionStateOf(input);
		const first = heuristicDifficultyIndex(state);
		expect(first).toBeGreaterThanOrEqual(0);
		expect(first).toBeLessThanOrEqual(5);
		expect(heuristicDifficultyIndex(state)).toBe(first);
		expect(heuristicDifficultyIndex(undefined)).toBe(2);
	});

	it('liga grid_update só quando o estado tem referência de grid', () => {
		const withGrid = makeTurnInput();
		const withoutGrid = makeTurnInput({ story: makeGameState({ grid: false }) });
		const a = heuristicAnswers(buildTurnQuestions(withGrid), buildDecisionState(withGrid));
		const b = heuristicAnswers(buildTurnQuestions(withoutGrid), buildDecisionState(withoutGrid));
		expect(a.grid_update.type).toBe('noul');
		if (a.grid_update.type === 'noul') expect(a.grid_update.noul).toBeGreaterThanOrEqual(BACKGROUND_THRESHOLD);
		if (b.grid_update.type === 'noul') expect(b.grid_update.noul).toBeLessThan(BACKGROUND_THRESHOLD);
	});

	it('aprova os auditores e responde sem estado', async () => {
		const audit = buildAuditQuestions({
			narration: 'A porta range.',
			outcome: { degree: 'partial', position: 'risky', effect: 'standard' },
			languageName: 'English',
			facts: ['Sera is alive.'],
		});
		const result = await heuristicDecisionProvider.decide({ state: undefined, questions: audit });
		for (const key of Object.keys(audit)) {
			expect(result.answers[key].type).toBe('noul');
			if (result.answers[key].type === 'noul') {
				expect((result.answers[key] as { noul: number }).noul).toBeGreaterThanOrEqual(0.5);
			}
		}
	});

	it('fecha o pipeline: respostas da heurística viram uma decisão válida', () => {
		const input = makeTurnInput();
		const answers = heuristicAnswers(buildTurnQuestions(input), buildDecisionState(input));
		const result: ResolveTurnDecisionResult = resolveTurnDecision({ input, answers, engineRung: 2 });
		expect(OUTCOME_DEGREE_ORDER).toContain(
			degreeFor(result.chances, deterministicRoll(`${input.story.id}:${input.story.turnCount}:0`))
		);
		expect(SCENE_MODES).toContain(result.decision.mode);
		expect(result.decision.veto.verdict).toBe('allow');
		expect(result.decision.labels.memory.shouldWrite).toBe(false);
		expect(result.chances.bands).toHaveLength(6);
	});
});

// ============================================================================
// 6 — auditores pós-narração
// ============================================================================

describe('buildAuditQuestions', () => {
	const narration = 'The door groans. Sera lifts her eyes. "What do you want, Aldric?"';

	function buildAudit() {
		return buildAuditQuestions({
			narration,
			outcome: {
				degree: 'partial',
				position: 'risky',
				effect: 'standard',
				cost: 'a guard hears the noise',
			},
			languageName: 'Brazilian Portuguese',
			facts: ['Sera is alive.', 'The gate is locked.'],
		});
	}

	it('tem os 4 auditores como noul', () => {
		const questions = buildAudit();
		expect(Object.keys(questions)).toEqual(['degree_audit', 'agency_audit', 'language_audit', 'facts_audit']);
		for (const question of Object.values(questions)) expect(question.type).toBe('noul');
		expect(countQuestions(questions)).toBe(4);
	});

	it('embute a narração como dado em cada auditor', () => {
		const questions = buildAudit();
		for (const key of Object.keys(questions)) {
			const question = questions[key];
			expect(question.instructions).toContain('[NARRATION]');
			expect(question.instructions).toContain(narration);
		}
	});

	it('embute grau/posição/efeito/custo no degree_audit', () => {
		const questions = buildAudit();
		const degree = questions.degree_audit;
		expect(degree.instructions).toContain('partial');
		expect(degree.instructions).toContain('risky');
		expect(degree.instructions).toContain('a guard hears the noise');
	});

	it('embute o idioma no language_audit e os fatos no facts_audit', () => {
		const questions = buildAudit();
		expect(questions.language_audit.instructions).toContain('Brazilian Portuguese');
		expect(questions.facts_audit.instructions).toContain('[VERIFIED FACTS]');
		expect(questions.facts_audit.instructions).toContain('Sera is alive.');
		expect(questions.facts_audit.instructions).toContain('The gate is locked.');
	});
});

describe('buildMemoryQuestions', () => {
	it('monta o par write/kind com o resumo como dado', () => {
		const questions = buildMemoryQuestions({ turnSummary: 'The player promised Sera a place at court.' });
		expect(questions.memory_write.type).toBe('noul');
		expect(questions.memory_write.instructions).toContain('place at court');
		expect(questions.memory_kind.type).toBe('choice');
		if (questions.memory_kind.type === 'choice') {
			expect(Object.keys(questions.memory_kind.criteria)).toEqual([...MEMORY_KINDS]);
		}
	});
});
