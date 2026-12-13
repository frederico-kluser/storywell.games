/**
 * @fileoverview Testes do diretor narrativo offline — curva de 5 atos,
 * recompensa × exploração, dívidas, anti-repetição, determinismo e save
 * corrompido.
 *
 * Estes testes são o contrato de balanceamento do §6 do
 * `offline/docs/OFFLINE-ARCHITECTURE.md`: em 30 turnos a história não vira só
 * combate nem só passeio.
 *
 * @module __tests__/offline/narrative
 */

import {
	NARRATIVE_STATE_VERSION,
	createNarrativeState,
	describePlan,
	narrativeStateFromUnknown,
	planTurn,
} from '../../services/offline/narrative';
import type { NarrativeBeat, NarrativePlan, OfflineSceneMode } from '../../services/offline/contracts';
import type { OutcomeDegree } from '../../types';

const BEAT_ORDER: NarrativeBeat[] = ['hook', 'inciting', 'rising', 'midpoint', 'crisis', 'climax', 'resolution'];

/** Tabela de atos por turno, escrita à mão para o teste não herdar a implementação. */
function expectedAct(turn: number): 1 | 2 | 3 | 4 | 5 {
	if (turn <= 4) return 1;
	if (turn <= 10) return 2;
	if (turn <= 16) return 3;
	if (turn <= 22) return 4;
	return 5;
}

/** Beat esperado quando a cena NÃO acabou (progressão pura por turno/ato). */
function expectedBeat(turn: number): NarrativeBeat {
	if (turn <= 2) return 'hook';
	if (turn <= 4) return 'inciting';
	if (turn <= 13) return 'rising';
	if (turn <= 16) return 'midpoint';
	if (turn <= 22) return 'crisis';
	if (turn <= 30) return 'climax';
	return 'resolution';
}

const BALANCE_BY_ACT = {
	1: { reward: 0.3, exploration: 0.6, pressure: 0.1 },
	2: { reward: 0.3, exploration: 0.5, pressure: 0.2 },
	3: { reward: 0.35, exploration: 0.4, pressure: 0.25 },
	4: { reward: 0.4, exploration: 0.3, pressure: 0.3 },
	5: { reward: 0.5, exploration: 0.2, pressure: 0.3 },
} as const;

const EXPLORATION_MODES: OfflineSceneMode[] = ['exploration', 'social', 'downtime'];
const OUTCOMES: OutcomeDegree[] = [
	'success',
	'partial',
	'failure_forward',
	'success_at_cost',
	'critical_success',
	'critical_failure',
];

describe('diretor narrativo — 30 turnos', () => {
	it('mantém atos/beats monotônicos, tensão válida e dívidas controladas', () => {
		let state = createNarrativeState();
		const modes: OfflineSceneMode[] = [];
		const acts: number[] = [];
		let previousBeat = -1;
		let rewards = 0;
		let explorations = 0;

		for (let turn = 1; turn <= 30; turn += 1) {
			const lastOutcome = OUTCOMES[(turn - 1) % OUTCOMES.length];
			const { plan, next } = planTurn({ state, lastOutcome });

			// Plano do turno espelha o estado ANTES do incremento.
			expect(plan.turn).toBe(turn);
			expect(plan.sceneIndex).toBe(state.sceneIndex);
			expect(next.turn).toBe(turn + 1);

			// Ato/beat pela tabela exata.
			expect(plan.act).toBe(expectedAct(turn));
			expect(BEAT_ORDER.indexOf(plan.beat)).toBeGreaterThanOrEqual(0);
			expect(BEAT_ORDER.indexOf(plan.beat)).toBeGreaterThanOrEqual(previousBeat);
			expect(plan.beat).toBe(expectedBeat(turn));
			previousBeat = BEAT_ORDER.indexOf(plan.beat);

			// Tensão sempre 1–5; balance é a tabela do ato.
			expect(plan.tension).toBeGreaterThanOrEqual(1);
			expect(plan.tension).toBeLessThanOrEqual(5);
			expect(plan.balance).toEqual(BALANCE_BY_ACT[plan.act]);

			// Recompensa não passa de 3 (exigido); exploração só precisa ser inteira >= 0.
			expect(next.rewardDebt).toBeLessThanOrEqual(3);
			expect(Number.isInteger(next.explorationDebt)).toBe(true);
			expect(next.explorationDebt).toBeGreaterThanOrEqual(0);
			expect(next.recentModes).toHaveLength(Math.min(turn, 6));
			expect(next.degreeHistory.length).toBeLessThanOrEqual(12);

			if (plan.reward.pacing !== 'none') rewards += 1;
			if (plan.exploration.allowed) explorations += 1;
			modes.push(plan.modeBias);
			acts.push(plan.act);
			state = next;
		}

		// Em 30 turnos a história entrega recompensa e abre exploração com folga.
		expect(rewards).toBeGreaterThanOrEqual(6);
		expect(explorations).toBeGreaterThanOrEqual(5);

		// Nenhum modo repete 3× seguidas — exceto o clímax do ato 5 (documentado).
		for (let index = 2; index < modes.length; index += 1) {
			const mode = modes[index];
			const repeats = modes[index - 1] === mode && modes[index - 2] === mode;
			if (!repeats) continue;
			const exempt = (mode === 'climax' && acts[index] === 5) || mode === 'veto_recovery';
			expect({ turn: index + 1, mode, exempt }).toMatchObject({ exempt: true });
		}
	});

	it('createNarrativeState começa no estado mínimo documentado', () => {
		expect(createNarrativeState()).toEqual({
			act: 1,
			beat: 'hook',
			turn: 1,
			sceneIndex: 1,
			turnsSinceReward: 0,
			turnsSinceExploration: 0,
			recentModes: [],
			recentRewards: [],
			rewardDebt: 0,
			explorationDebt: 0,
			degreeHistory: [],
		});
		expect(NARRATIVE_STATE_VERSION).toBe(1);
		// O ato/beat acompanham o turno mesmo quando só o turno é sobrescrito.
		expect(createNarrativeState({ turn: 14 }).act).toBe(3);
		expect(createNarrativeState({ turn: 14 }).beat).toBe('midpoint');
	});
});

describe('cadência de recompensa', () => {
	it('na act 1 nunca passa 3 turnos sem recompensa, para qualquer lastOutcome', () => {
		const variants: Array<OutcomeDegree | undefined> = [
			undefined,
			'critical_failure',
			'critical_success',
			'failure_forward',
			'success_at_cost',
		];

		for (const lastOutcome of variants) {
			let state = createNarrativeState();
			let withoutReward = 0;

			for (let turn = 1; turn <= 4; turn += 1) {
				const { plan, next } = planTurn({ state, lastOutcome });
				expect(plan.act).toBe(1);

				if (plan.reward.pacing === 'none') withoutReward += 1;
				else withoutReward = 0;

				expect(withoutReward).toBeLessThanOrEqual(3);
				state = next;
			}
		}

		// Dívida vencida força entrega mesmo sem turnos anteriores.
		const forced = planTurn({ state: createNarrativeState({ rewardDebt: 3, turn: 6 }) });
		expect(forced.plan.reward.pacing).not.toBe('none');
		expect(forced.plan.reward.kind).toMatch(/^(discovery|knowledge|ally|loot|power|safety)$/);
		expect(forced.plan.reward.reason).toMatch(/reward/i);
	});
});

describe('tensão', () => {
	it('sobe com falha crítica (cap 5) e acalma com sucesso crítico (piso do beat)', () => {
		const hook = createNarrativeState({ turn: 1 });

		const rise = planTurn({ state: hook, lastOutcome: 'critical_failure' });
		expect(rise.plan.beat).toBe('hook');
		expect(rise.plan.tension).toBe(3); // 2 base + 1

		const calm = planTurn({ state: hook, lastOutcome: 'critical_success' });
		expect(calm.plan.tension).toBe(1); // 2 base - 1, fica no piso 1

		const climax = createNarrativeState({ turn: 23 });
		expect(planTurn({ state: climax, lastOutcome: 'critical_failure' }).plan.tension).toBe(5);
	});
});

describe('quota de exploração', () => {
	it('força exploração quando a dívida vence', () => {
		const state = createNarrativeState({
			turn: 14,
			rewardDebt: 1,
			explorationDebt: 3,
			recentModes: ['combat', 'stealth', 'combat', 'stealth', 'combat', 'stealth'],
		});
		const { plan } = planTurn({ state });

		expect(plan.exploration.allowed).toBe(true);
		expect(EXPLORATION_MODES).toContain(plan.modeBias);
		expect(plan.modeBias).not.toBe('combat');
		expect(plan.modeBias).not.toBe('climax');
		expect(plan.exploration.reason).toMatch(/exploration/i);
	});

	it('força exploração quando os 6 modos recentes não têm respiro', () => {
		const state = createNarrativeState({
			turn: 14,
			rewardDebt: 1,
			explorationDebt: 0,
			recentModes: ['combat', 'stealth', 'combat', 'stealth', 'combat', 'stealth'],
		});
		const { plan } = planTurn({ state });

		expect(plan.exploration.allowed).toBe(true);
		expect(EXPLORATION_MODES).toContain(plan.modeBias);
	});

	it('documenta a exceção: clímax do ato 5 com dívida de recompensa zerada', () => {
		const state = createNarrativeState({
			turn: 30,
			rewardDebt: 0,
			explorationDebt: 5,
			recentModes: ['combat', 'stealth', 'combat', 'stealth', 'combat', 'stealth'],
		});
		const { plan } = planTurn({ state });

		expect(plan.act).toBe(5);
		expect(plan.beat).toBe('climax');
		expect(plan.tension).toBeGreaterThanOrEqual(4);
		expect(plan.exploration.allowed).toBe(false);
		expect(plan.modeBias).toBe('climax');
	});
});

describe('determinismo', () => {
	it('a mesma entrada gera plano e próximo estado idênticos', () => {
		const state = createNarrativeState({ turn: 6, rewardDebt: 2, recentModes: ['social', 'exploration'] });
		const snapshot = JSON.parse(JSON.stringify(state));

		const first = planTurn({ state, lastOutcome: 'success' });
		const second = planTurn({ state, lastOutcome: 'success' });

		expect(first).toEqual(second);
		expect(state).toEqual(snapshot); // planTurn não muta a entrada

		// Turno diferente muda o tipo de recompensa (rotação semeada pelo turno).
		const otherTurn = planTurn({ state: { ...state, turn: 7 }, lastOutcome: 'success' });
		expect(otherTurn.plan.reward.kind).not.toBe(first.plan.reward.kind);
	});
});

describe('fim de cena', () => {
	it('incrementa sceneIndex e avança o ato depois de turnos suficientes', () => {
		const first = planTurn({ state: createNarrativeState(), sceneEnded: true });
		expect(first.plan.sceneIndex).toBe(1);
		expect(first.next.sceneIndex).toBe(2);

		let state = createNarrativeState();
		const acts: Array<NarrativePlan['act']> = [];

		for (let turn = 1; turn <= 10; turn += 1) {
			const { plan, next } = planTurn({ state, sceneEnded: turn % 2 === 0 });
			acts.push(plan.act);
			state = next;
			expect(next.sceneIndex).toBe(1 + Math.floor(turn / 2));
		}

		expect(acts.slice(0, 4)).toEqual([1, 1, 1, 1]);
		expect(acts[4]).toBe(2); // turno 5 = começo da act 2
		expect(acts[9]).toBe(2);
		expect(state.turn).toBe(11);
	});

	it('entra em resolução no ato 5 só depois de 8 turnos de clímax', () => {
		expect(createNarrativeState({ turn: 30 }).beat).toBe('climax');
		expect(createNarrativeState({ turn: 31 }).beat).toBe('resolution');
		expect(planTurn({ state: createNarrativeState({ turn: 31 }) }).plan.tension).toBe(2);
	});
});

describe('narrativeStateFromUnknown', () => {
	it('toleriza save ausente, lixo e números fora da faixa', () => {
		const fallback = createNarrativeState();

		expect(narrativeStateFromUnknown(null)).toEqual(fallback);
		expect(narrativeStateFromUnknown(undefined)).toEqual(fallback);
		expect(narrativeStateFromUnknown('garbage')).toEqual(fallback);
		expect(narrativeStateFromUnknown({})).toEqual(fallback);
		expect(narrativeStateFromUnknown([])).toEqual(fallback);

		const dirty = narrativeStateFromUnknown({
			act: 99,
			beat: 'nope',
			turn: -7,
			sceneIndex: -3,
			turnsSinceReward: -1,
			turnsSinceExploration: -2,
			recentModes: ['combat', 42, 'nope', 'social'],
			recentRewards: ['loot', 'bogus'],
			rewardDebt: -5,
			explorationDebt: Number.NaN,
			degreeHistory: ['success', 'junk', 'critical_failure'],
		});

		expect(dirty.turn).toBe(1);
		expect(dirty.act).toBe(1);
		expect(dirty.beat).toBe('hook');
		expect(dirty.sceneIndex).toBe(1);
		expect(dirty.turnsSinceReward).toBe(0);
		expect(dirty.turnsSinceExploration).toBe(0);
		expect(dirty.recentModes).toEqual(['combat', 'social']);
		expect(dirty.recentRewards).toEqual(['loot']);
		expect(dirty.rewardDebt).toBe(0);
		expect(dirty.explorationDebt).toBe(0);
		expect(dirty.degreeHistory).toEqual(['success', 'critical_failure']);
	});

	it('corta excesso de histórico e realinha ato/beat com o turno salvo', () => {
		const crowded = narrativeStateFromUnknown({
			turn: 23,
			recentModes: ['combat', 'stealth', 'combat', 'stealth', 'combat', 'stealth', 'combat', 'stealth'],
			degreeHistory: OUTCOMES.concat(OUTCOMES, OUTCOMES),
		});
		expect(crowded.recentModes).toHaveLength(6);
		expect(crowded.degreeHistory).toHaveLength(12);
		expect(crowded.act).toBe(5);
		expect(crowded.beat).toBe('climax');

		// Save antigo com ato/beat atrasados é corrigido pela tabela.
		const late = narrativeStateFromUnknown({ turn: 14, act: 1, beat: 'hook' });
		expect(late.act).toBe(3);
		expect(late.beat).toBe('midpoint');
	});
});

describe('requestedMode (proposta do d1)', () => {
	it('com dívida de recompensa vencida, combate é rebaixado e o motivo é registrado', () => {
		const state = createNarrativeState({ turn: 7, rewardDebt: 2, recentModes: ['social', 'exploration'] });
		const { plan } = planTurn({ state, requestedMode: 'combat' });

		expect(plan.modeBias).not.toBe('combat');
		expect(plan.reward.pacing).not.toBe('none');
		expect(plan.reward.reason).toMatch(/reward/i);
		expect(plan.reward.reason).toMatch(/overridden/i);
	});

	it('sem dívida e sem repetição, o modo pedido é honrado', () => {
		const { plan } = planTurn({ state: createNarrativeState(), requestedMode: 'social' });

		expect(plan.modeBias).toBe('social');
		expect(plan.exploration.allowed).toBe(true);
		expect(plan.reward.reason).not.toMatch(/overridden/i);
		expect(plan.exploration.reason).not.toMatch(/overridden/i);
	});

	it('rejeita a terceira repetição consecutiva do modo pedido', () => {
		const state = createNarrativeState({ turn: 7, recentModes: ['stealth', 'stealth'] });
		const { plan } = planTurn({ state, requestedMode: 'stealth' });

		expect(plan.modeBias).not.toBe('stealth');
		expect(plan.exploration.reason).toMatch(/third repeat/i);
	});
});

describe('diretriz e descrição', () => {
	it('gera diretriz curta com tensão, recompensa/exploração e resumo de uma linha', () => {
		let state = createNarrativeState();

		for (let turn = 1; turn <= 30; turn += 1) {
			const lastOutcome = OUTCOMES[(turn - 1) % OUTCOMES.length];
			const { plan, next } = planTurn({ state, lastOutcome });

			expect(plan.directive.trim().length).toBeGreaterThan(0);
			expect(plan.directive.length).toBeLessThanOrEqual(220);
			expect(plan.directive).toMatch(/tension/i);
			expect(plan.directive).toMatch(/reward|exploration/i);

			expect(plan.reward.reason.trim().length).toBeGreaterThan(0);
			expect(plan.exploration.reason.trim().length).toBeGreaterThan(0);

			const described = describePlan(plan);
			expect(described).not.toContain('\n');
			expect(described).toMatch(/act/i);
			expect(described).toContain(`tension ${plan.tension}/5`);
			expect(described).toContain(`mode ${plan.modeBias}`);

			state = next;
		}
	});
});
