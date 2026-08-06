/**
 * §2.3 — orçamento de interações por `SceneKind`.
 * §3.5 — posição e efeito derivados sem pedir rolagem.
 *
 * Os dois blocos falsificam a mesma coisa por dois caminhos: **uma cena não é
 * uma cena de combate**. O orçamento fixo de 5/8 atrasava o corte do diálogo em
 * dois turnos; a posição fixa de `risky` tornava `<position>` decorativo no
 * prompt do Mestre.
 */

import type { SceneBudget, StoryClock } from '../../../types';
import {
	ADJACENT_DISTANCE,
	BASE_EFFECT,
	BASE_POSITION,
	DEFAULT_SCENE_KIND,
	LOW_HP_RATIO,
	SCENE_BUDGET_TABLE,
	THREAT_CLOCK_RATIO,
	deriveEffect,
	deriveOutcomeStance,
	derivePosition,
	deriveStanceAdjustments,
	hasActiveThreat,
	maxVisibleClockRatio,
	retargetSceneBudget,
	sceneBudgetFor,
	sceneBudgetLimits,
} from '../../../services/game/scene';
import { COMBAT_HARD_LIMIT, COMBAT_SOFT_LIMIT, createCombatBudget } from '../../../services/game/combat';

const clock = (over: Partial<StoryClock> = {}): StoryClock => ({
	id: 'clk',
	name: 'a guarda chega',
	filled: 0,
	segments: 4,
	hidden: false,
	createdTurn: 0,
	payoff: 'a porta fecha',
	...over,
});

describe('§2.3 — a tabela de orçamento por SceneKind', () => {
	it('congela os cinco pares da tabela', () => {
		expect(SCENE_BUDGET_TABLE).toEqual({
			dialogue: { softLimit: 4, hardLimit: 6 },
			exploration: { softLimit: 6, hardLimit: 9 },
			combat: { softLimit: 5, hardLimit: 8 },
			downtime: { softLimit: 3, hardLimit: 4 },
			travel: { softLimit: 2, hardLimit: 3 },
		});
	});

	it('abre toda cena com spent 0 e os limites do PRÓPRIO tipo', () => {
		expect(sceneBudgetFor('dialogue')).toEqual({ spent: 0, softLimit: 4, hardLimit: 6 });
		expect(sceneBudgetFor('exploration')).toEqual({ spent: 0, softLimit: 6, hardLimit: 9 });
		expect(sceneBudgetFor('combat')).toEqual({ spent: 0, softLimit: 5, hardLimit: 8 });
		expect(sceneBudgetFor('downtime')).toEqual({ spent: 0, softLimit: 3, hardLimit: 4 });
		expect(sceneBudgetFor('travel')).toEqual({ spent: 0, softLimit: 2, hardLimit: 3 });
	});

	/**
	 * O bug em números. `SCENE PRESSURE` é derivado em
	 * `services/ai/prompts/gameMaster.prompt.ts` a partir destes dois limites:
	 * `converging` em `spent === softLimit − 1`, `closing` em `spent >= softLimit`,
	 * `forced_exit` em `spent >= hardLimit`.
	 */
	it('o diálogo fecha 2 turnos antes do que fechava com o orçamento de combate', () => {
		const dialogue = sceneBudgetFor('dialogue');
		const combat = sceneBudgetFor('combat');

		// `closing` chega no turno `softLimit`.
		expect(dialogue.softLimit).toBe(4);
		expect(combat.softLimit).toBe(5);

		// O corte forçado chega no turno `hardLimit`.
		expect(combat.hardLimit - dialogue.hardLimit).toBe(2);
	});

	it('tipo desconhecido cai no mais LARGO, nunca no mais estreito', () => {
		expect(DEFAULT_SCENE_KIND).toBe('exploration');
		// A falha segura de um orçamento é dar turno demais, não cortar cena.
		const unknown = sceneBudgetFor('sonho' as never);
		expect(unknown).toEqual(sceneBudgetFor('exploration'));
		expect(sceneBudgetLimits('sonho' as never)).toEqual({ softLimit: 6, hardLimit: 9 });
	});

	it('combat.ts lê a linha de combate DAQUI, não uma segunda cópia', () => {
		expect(COMBAT_SOFT_LIMIT).toBe(SCENE_BUDGET_TABLE.combat.softLimit);
		expect(COMBAT_HARD_LIMIT).toBe(SCENE_BUDGET_TABLE.combat.hardLimit);
		expect(createCombatBudget()).toEqual(sceneBudgetFor('combat'));
	});

	it('mudar o tipo da cena troca os limites e PRESERVA o spent', () => {
		const spentDialogue: SceneBudget = { spent: 3, softLimit: 4, hardLimit: 6 };
		expect(retargetSceneBudget(spentDialogue, 'combat')).toEqual({ spent: 3, softLimit: 5, hardLimit: 8 });
	});

	it('sem orçamento anterior, a retomada começa em zero', () => {
		expect(retargetSceneBudget(undefined, 'travel')).toEqual({ spent: 0, softLimit: 2, hardLimit: 3 });
	});
});

describe('§3.5 — o relógio de ameaça que a checklist lê', () => {
	it('ignora relógio OCULTO: pressão invisível não piora a posição sem aviso', () => {
		expect(maxVisibleClockRatio([clock({ filled: 4, segments: 4, hidden: true })])).toBe(0);
	});

	it('devolve a maior razão entre os visíveis', () => {
		expect(
			maxVisibleClockRatio([clock({ id: 'a', filled: 1, segments: 4 }), clock({ id: 'b', filled: 3, segments: 4 })])
		).toBe(0.75);
	});

	it('sem relógios, sem razão', () => {
		expect(maxVisibleClockRatio(undefined)).toBe(0);
		expect(maxVisibleClockRatio([])).toBe(0);
	});

	it('relógio de 0 segmentos não divide por zero', () => {
		expect(maxVisibleClockRatio([clock({ filled: 2, segments: 0 })])).toBe(0);
	});

	it('ameaça ativa é relógio visível no limiar OU cena de combate', () => {
		expect(hasActiveThreat({})).toBe(false);
		expect(hasActiveThreat({ threatClockRatio: THREAT_CLOCK_RATIO })).toBe(true);
		expect(hasActiveThreat({ threatClockRatio: 0.5 })).toBe(false);
		expect(hasActiveThreat({ sceneKind: 'combat' })).toBe(true);
	});
});

describe('§3.5 — as 5 condições que o motor consegue verificar', () => {
	it('sem sinal nenhum, o padrão de Blades: risky / standard', () => {
		expect(derivePosition()).toBe(BASE_POSITION);
		expect(deriveEffect()).toBe(BASE_EFFECT);
		expect(deriveStanceAdjustments()).toEqual([]);
		expect(deriveOutcomeStance()).toEqual({ position: 'risky', effect: 'standard', adjustments: [] });
		expect(derivePosition({})).toBe('risky');
	});

	it('P1 — hp <= 25% do máximo tira um degrau de posição', () => {
		expect(derivePosition({ hp: 25, maxHp: 100 })).toBe('desperate');
		expect(derivePosition({ hp: 26, maxHp: 100 })).toBe('risky');
		expect(LOW_HP_RATIO).toBe(0.25);
	});

	it('P1 — hp sem maxHp (ou maxHp 0) não concede ajuste nenhum', () => {
		expect(derivePosition({ hp: 1 })).toBe('risky');
		expect(derivePosition({ hp: 1, maxHp: 0 })).toBe('risky');
		expect(derivePosition({ maxHp: 100 })).toBe('risky');
	});

	it('P2 — inimigo colado só piora a posição DENTRO de combate', () => {
		expect(derivePosition({ sceneKind: 'combat', nearestHostileDistance: ADJACENT_DISTANCE })).toBe('desperate');
		expect(derivePosition({ sceneKind: 'combat', nearestHostileDistance: 2 })).toBe('risky');
		// Fora de combate, estar perto de alguém é conversa, não perigo.
		expect(derivePosition({ sceneKind: 'dialogue', nearestHostileDistance: 0 })).toBe('risky');
		expect(derivePosition({ sceneKind: 'combat' })).toBe('risky');
	});

	it('P3 — relógio visível a 75% ou mais tira um degrau', () => {
		expect(derivePosition({ threatClockRatio: 0.75 })).toBe('desperate');
		expect(derivePosition({ threatClockRatio: 0.74 })).toBe('risky');
	});

	it('P8 — downtime e travel SEM ameaça ativa ganham um degrau', () => {
		expect(derivePosition({ sceneKind: 'downtime' })).toBe('controlled');
		expect(derivePosition({ sceneKind: 'travel' })).toBe('controlled');
		// Com o relógio quase cheio o +1 não é concedido e o −1 de P3 fica sozinho.
		expect(derivePosition({ sceneKind: 'downtime', threatClockRatio: 0.9 })).toBe('desperate');
		// Exploração não é cena calma: nem ganha nem perde.
		expect(derivePosition({ sceneKind: 'exploration' })).toBe('risky');
	});

	it('E6 — ESCALATE troca posição por efeito, nos dois eixos de uma vez', () => {
		const stance = deriveOutcomeStance({ intent: 'ESCALATE' });
		expect(stance).toEqual({
			position: 'desperate',
			effect: 'great',
			adjustments: [
				{ axis: 'position', step: -1, reason: 'escalate' },
				{ axis: 'effect', step: 1, reason: 'escalate' },
			],
		});
	});

	it('as outras quatro intenções não movem eixo nenhum', () => {
		for (const intent of ['PRESS', 'LEVERAGE', 'PROBE', 'SIDESTEP'] as const) {
			expect(deriveOutcomeStance({ intent })).toEqual({ position: 'risky', effect: 'standard', adjustments: [] });
		}
	});

	it('os ajustes SOMAM e o resultado clampa nas duas pontas', () => {
		// Três −1 de uma vez: hp baixo, inimigo colado e relógio cheio.
		const desperate = deriveOutcomeStance({
			hp: 1,
			maxHp: 100,
			sceneKind: 'combat',
			nearestHostileDistance: 0,
			threatClockRatio: 1,
		});
		expect(desperate.adjustments).toHaveLength(3);
		expect(desperate.position).toBe('desperate');

		// Um +1 sozinho não passa de `controlled`.
		expect(derivePosition({ sceneKind: 'travel' })).toBe('controlled');

		// +1 de cena calma contra −1 de hp: os dois se anulam e voltamos ao padrão.
		expect(derivePosition({ sceneKind: 'downtime', hp: 10, maxHp: 100 })).toBe('risky');
	});

	it('ESCALATE numa cena calma sobe o efeito sem afundar a posição', () => {
		// +1 de P8 contra −1 de E6 na posição; o +1 de efeito fica de pé sozinho.
		expect(deriveOutcomeStance({ sceneKind: 'downtime', intent: 'ESCALATE' })).toEqual({
			position: 'risky',
			effect: 'great',
			adjustments: [
				{ axis: 'position', step: 1, reason: 'calm_scene' },
				{ axis: 'position', step: -1, reason: 'escalate' },
				{ axis: 'effect', step: 1, reason: 'escalate' },
			],
		});
	});

	/**
	 * A prova de que as nove condições de fora ficaram MESMO de fora: nenhum
	 * campo que não seja um dos cinco sinais muda coisa alguma. Se alguém
	 * "melhorar" a checklist com um sinal inventado, este teste reprova.
	 */
	it('nenhum sinal fora dos cinco verificáveis move a posição', () => {
		const noise = {
			previousDegree: 'critical_failure',
			hasUsefulItem: true,
			restsOnEstablishedFact: true,
			oppositionScale: 3,
			hasCover: true,
		} as never;
		expect(derivePosition(noise)).toBe('risky');
		expect(deriveEffect(noise)).toBe('standard');
	});
});
