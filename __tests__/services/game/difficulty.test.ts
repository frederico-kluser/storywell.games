/**
 * S3 — dificuldade de ação.
 *
 * O contrato medido aqui é a divisão de poderes: o MODELO nomeia o degrau, o
 * MOTOR deriva tudo o mais. E o que a spec proíbe explicitamente — `escalation`
 * como passo de degrau — tem teste próprio.
 */

import type { Bond, CharacterStats, DifficultyModifier, Item, StoryClock } from '../../../types';
import {
	DEFAULT_DIFFICULTY_LABELS,
	MAX_RUNG,
	RUNG_TABLE,
	capModifiers,
	collectDifficultyModifiers,
	degreeFromRoll,
	deriveDifficulty,
	findStatValue,
	normalizeRung,
	outcomeBands,
	resolveDegree,
	rungMeter,
} from '../../../services/game/difficulty';
import { bondKey } from '../../../services/game/bonds';
import { applyEscalationChances } from '../../../services/game/combat';

const PLAYER = 'player';

function stats(over: Record<string, number> = {}): CharacterStats {
	return { hp: 100, maxHp: 100, gold: 0, ...over };
}

function item(over: Partial<Item> = {}): Item {
	return { name: 'pé-de-cabra', quantity: 1, category: 'quest', stackable: false, consumable: false, ...over };
}

function bond(fromId: string, over: Partial<Bond> = {}): Record<string, Bond> {
	return {
		[bondKey(fromId, PLAYER)]: {
			fromId,
			toId: PLAYER,
			affection: 0,
			trust: 0,
			fear: 0,
			lastEventTurn: 0,
			...over,
		},
	};
}

function clock(over: Partial<StoryClock> = {}): StoryClock {
	return { id: 'c', name: 'ameaça', filled: 3, segments: 4, hidden: false, createdTurn: 0, payoff: 'ruim', ...over };
}

function steps(modifiers: DifficultyModifier[]): number {
	return modifiers.reduce((sum, modifier) => sum + modifier.steps, 0);
}

describe('a escada', () => {
	it('tem 7 degraus com as chances da spec', () => {
		expect(RUNG_TABLE[1]).toMatchObject({ badChance: 5, goodChance: 25 });
		expect(RUNG_TABLE[3]).toMatchObject({ badChance: 20, goodChance: 15 });
		expect(RUNG_TABLE[6]).toMatchObject({ badChance: 50, goodChance: 8 });
		for (let rung = 0; rung <= MAX_RUNG; rung += 1) {
			const row = RUNG_TABLE[rung as 0];
			expect(row.badChance + row.goodChance + row.neutral).toBe(100);
		}
	});

	it('mantém o neutro grande — partial e success_at_cost são o miolo do jogo', () => {
		for (let rung = 1; rung <= MAX_RUNG; rung += 1) {
			expect(RUNG_TABLE[rung as 1].neutral).toBeGreaterThanOrEqual(42);
		}
	});

	it('converte lixo do modelo em degrau utilizável', () => {
		expect(normalizeRung(3)).toEqual({ rung: 3, overflow: false });
		expect(normalizeRung(-2)).toEqual({ rung: 0, overflow: false });
		expect(normalizeRung(2.4)).toEqual({ rung: 2, overflow: false });
		expect(normalizeRung('difícil')).toEqual({ rung: 2, overflow: false });
		expect(normalizeRung(undefined)).toEqual({ rung: 2, overflow: false });
		expect(normalizeRung(7)).toEqual({ rung: 6, overflow: true });
		expect(normalizeRung(99)).toEqual({ rung: 6, overflow: true });
	});

	it('projeta o medidor de 6 pontinhos', () => {
		expect(rungMeter(3)).toEqual({ filled: 3, total: 6 });
	});
});

describe('busca de atributo na ficha', () => {
	it('acha sem diferenciar maiúsculas nem acentos', () => {
		expect(findStatValue(stats({ Força: 70 }), 'forca')).toBe(70);
		expect(findStatValue(stats({ furtividade: 30 }), 'FURTIVIDADE')).toBe(30);
	});

	it('devolve undefined — não erro — quando a ficha não tem a chave', () => {
		expect(findStatValue(stats(), 'telecinese')).toBeUndefined();
		expect(findStatValue(undefined, 'forca')).toBeUndefined();
		expect(findStatValue(stats(), undefined)).toBeUndefined();
		expect(findStatValue(stats(), '   ')).toBeUndefined();
	});
});

describe('a tabela COMPLETA de passos', () => {
	it('−1 por item cuja categoria serve à ação', () => {
		const modifiers = collectDifficultyModifiers({
			inventory: [item({ category: 'misc', name: 'pena' }), item({ category: 'quest' })],
			usefulItemCategories: ['quest'],
		});
		expect(modifiers).toEqual([{ label: 'pé-de-cabra', steps: -1, source: 'item' }]);
	});

	it('não dá passo de item quando a ação não declara categoria útil', () => {
		expect(collectDifficultyModifiers({ inventory: [item()] })).toEqual([]);
	});

	it('tolera inventário legado em string[]', () => {
		const modifiers = collectDifficultyModifiers({
			inventory: ['corda velha'],
			usefulItemCategories: ['quest'],
		});
		expect(modifiers).toEqual([]);
	});

	it('−1 com stat >= 60 e +1 com stat <= 25', () => {
		expect(collectDifficultyModifiers({ statKey: 'forca', playerStats: stats({ forca: 60 }) })[0]).toMatchObject({
			steps: -1,
			source: 'stat',
		});
		expect(collectDifficultyModifiers({ statKey: 'forca', playerStats: stats({ forca: 25 }) })[0]).toMatchObject({
			steps: 1,
			source: 'stat',
		});
		expect(collectDifficultyModifiers({ statKey: 'forca', playerStats: stats({ forca: 40 }) })).toEqual([]);
	});

	it('−1 por fato estabelecido e −1 por aliado warm no palco', () => {
		const modifiers = collectDifficultyModifiers({
			restsOnEstablishedFact: true,
			allyIdsOnStage: ['sera'],
			bonds: bond('sera', { affection: 30 }),
			subjectId: PLAYER,
		});
		expect(modifiers.map((modifier) => modifier.source)).toEqual(['fiction', 'ally']);
		expect(steps(modifiers)).toBe(-2);
	});

	it('não dá passo por aliado abaixo de warm', () => {
		const modifiers = collectDifficultyModifiers({
			allyIdsOnStage: ['sera'],
			bonds: bond('sera', { affection: 7 }),
			subjectId: PLAYER,
		});
		expect(modifiers).toEqual([]);
	});

	it('−1 por ameaçar alvo com fear >= afraid', () => {
		const modifiers = collectDifficultyModifiers({
			isThreat: true,
			targetId: 'guarda',
			bonds: bond('guarda', { fear: 45 }),
			subjectId: PLAYER,
		});
		expect(modifiers).toEqual([{ label: DEFAULT_DIFFICULTY_LABELS.fear, steps: -1, source: 'trust' }]);
	});

	it('+1 por distância >= 4 sem meio de alcançar', () => {
		expect(collectDifficultyModifiers({ targetDistance: 4 })[0]).toMatchObject({ source: 'range', steps: 1 });
		expect(collectDifficultyModifiers({ targetDistance: 4, canReachTarget: true })).toEqual([]);
		expect(collectDifficultyModifiers({ targetDistance: 3 })).toEqual([]);
	});

	it('+1 por ferido em 25% ou menos', () => {
		expect(collectDifficultyModifiers({ playerHp: 25, playerMaxHp: 100 })[0]).toMatchObject({ source: 'health' });
		expect(collectDifficultyModifiers({ playerHp: 26, playerMaxHp: 100 })).toEqual([]);
	});

	it('+1 por relógio VISÍVEL a 75% ou mais — o oculto não pressiona', () => {
		expect(collectDifficultyModifiers({ clocks: [clock()] })[0]).toMatchObject({ source: 'clock' });
		expect(collectDifficultyModifiers({ clocks: [clock({ hidden: true })] })).toEqual([]);
		expect(collectDifficultyModifiers({ clocks: [clock({ filled: 2 })] })).toEqual([]);
	});

	it('+1 quando a ação depende de crença de quem tem trust <= suspicious', () => {
		const modifiers = collectDifficultyModifiers({
			dependsOnTargetBelief: true,
			targetId: 'guarda',
			bonds: bond('guarda', { trust: -30 }),
			subjectId: PLAYER,
		});
		expect(modifiers).toEqual([{ label: DEFAULT_DIFFICULTY_LABELS.distrust, steps: 1, source: 'trust' }]);
	});

	it('NÃO tem passo de escalada: a pressão de combate é paga só em S2', () => {
		const sources = collectDifficultyModifiers({
			playerHp: 10,
			playerMaxHp: 100,
			clocks: [clock()],
			targetDistance: 9,
		}).map((modifier) => modifier.source);
		expect(sources).not.toContain('escalation');
	});
});

describe('tetos do Cypher', () => {
	it('corta a terceira facilitação e mantém o invariante soma === net', () => {
		const detected: DifficultyModifier[] = [
			{ label: 'a', steps: -1, source: 'item' },
			{ label: 'b', steps: -1, source: 'stat' },
			{ label: 'c', steps: -1, source: 'ally' },
		];
		const capped = capModifiers(detected);
		expect(capped.net).toBe(-2);
		expect(capped.modifiers).toHaveLength(2);
		expect(capped.dropped).toHaveLength(1);
		expect(steps(capped.modifiers)).toBe(capped.net);
	});

	it('corta a terceira dificultação do mesmo jeito', () => {
		const capped = capModifiers([
			{ label: 'a', steps: 1, source: 'range' },
			{ label: 'b', steps: 1, source: 'health' },
			{ label: 'c', steps: 1, source: 'clock' },
		]);
		expect(capped.net).toBe(2);
		expect(steps(capped.modifiers)).toBe(2);
	});

	it('deixa o líquido em [−2, +2] quando os dois lados aparecem', () => {
		const capped = capModifiers([
			{ label: 'a', steps: -1, source: 'item' },
			{ label: 'b', steps: 1, source: 'health' },
		]);
		expect(capped.net).toBe(0);
		expect(capped.dropped).toHaveLength(0);
	});
});

describe('avaliação completa', () => {
	it('grava goodChance/badChance a partir do degrau FINAL', () => {
		const result = deriveDifficulty({ rung: 2, reason: 'a fechadura é nova' });
		expect(result.assessment).toMatchObject({
			rung: 2,
			finalRung: 2,
			goodChance: 20,
			badChance: 10,
			reason: 'a fechadura é nova',
		});
		expect(result.automatic).toBe(false);
	});

	it('clampa o degrau final em [0,6]', () => {
		const facil = deriveDifficulty({
			rung: 1,
			context: { restsOnEstablishedFact: true, statKey: 'forca', playerStats: stats({ forca: 90 }) },
		});
		expect(facil.assessment.finalRung).toBe(0);
		expect(facil.automatic).toBe(true);

		const dificil = deriveDifficulty({
			rung: 6,
			context: { playerHp: 5, playerMaxHp: 100, clocks: [clock()] },
		});
		expect(dificil.assessment.finalRung).toBe(6);
	});

	it('leva o statKey do modelo para dentro do contexto', () => {
		const result = deriveDifficulty({
			rung: 3,
			statKey: 'furtividade',
			context: { playerStats: stats({ furtividade: 80 }) },
		});
		expect(result.assessment.statKey).toBe('furtividade');
		expect(result.assessment.finalRung).toBe(2);
	});
});

describe('conversão em grau', () => {
	it('reproduz o exemplo de calibração de [GUIDELINES §3.2]', () => {
		expect(outcomeBands(25, 15)).toEqual({
			criticalFailure: 4,
			failureForward: 11,
			partial: 27,
			successAtCost: 33,
			success: 19,
			criticalSuccess: 6,
		});
	});

	it('ordena as bandas de ruim para bom sobre o mesmo roll', () => {
		expect(degreeFromRoll(0, 25, 15)).toBe('critical_failure');
		expect(degreeFromRoll(3.9, 25, 15)).toBe('critical_failure');
		expect(degreeFromRoll(4, 25, 15)).toBe('failure_forward');
		expect(degreeFromRoll(15, 25, 15)).toBe('partial');
		expect(degreeFromRoll(42, 25, 15)).toBe('success_at_cost');
		expect(degreeFromRoll(75, 25, 15)).toBe('success');
		expect(degreeFromRoll(94, 25, 15)).toBe('critical_success');
		expect(degreeFromRoll(99.9, 25, 15)).toBe('critical_success');
	});

	it('cobre 100% do intervalo sem buraco', () => {
		const seen = new Set<string>();
		for (let roll = 0; roll < 100; roll += 0.5) seen.add(degreeFromRoll(roll, 15, 20));
		expect(seen.size).toBe(6);
	});
});

describe('escalada aplicada às chances (S2 sobre S3)', () => {
	it('entra uma única vez, depois da tabela de degraus', () => {
		expect(applyEscalationChances({ goodChance: 15, badChance: 20 }, 3)).toEqual({ goodChance: 25, badChance: 25 });
	});

	it('respeita os tetos 60/60/85', () => {
		const capped = applyEscalationChances({ goodChance: 55, badChance: 55 }, 6);
		expect(capped.goodChance).toBeLessThanOrEqual(60);
		expect(capped.badChance).toBeLessThanOrEqual(60);
		expect(capped.goodChance + capped.badChance).toBeLessThanOrEqual(85);
	});
});

// ============================================================================
// Os testes falsificáveis da spec (S3.7)
// ============================================================================

describe('spec S3.7 — testes falsificáveis', () => {
	it('T3.1 — rung 2 com hp 20/100 e sem item vira finalRung 3 (bad 20 / good 15)', () => {
		const result = deriveDifficulty({
			rung: 2,
			reason: 'a porta é grossa',
			context: { playerHp: 20, playerMaxHp: 100 },
		});
		expect(result.assessment.finalRung).toBe(3);
		expect(result.assessment.badChance).toBe(20);
		expect(result.assessment.goodChance).toBe(15);
		expect(result.assessment.modifiers).toEqual([
			{ label: DEFAULT_DIFFICULTY_LABELS.wounded, steps: 1, source: 'health' },
		]);
	});

	it('T3.2 — três facilitações dão net −2 (teto do Cypher), não −3', () => {
		const result = deriveDifficulty({
			rung: 4,
			statKey: 'forca',
			context: {
				playerStats: stats({ forca: 70 }),
				inventory: [item()],
				usefulItemCategories: ['quest'],
				allyIdsOnStage: ['sera'],
				bonds: bond('sera', { affection: 40 }),
				subjectId: PLAYER,
			},
		});
		expect(steps(result.assessment.modifiers)).toBe(-2);
		expect(result.assessment.finalRung).toBe(2);
		expect(result.droppedModifiers).toHaveLength(1);
	});

	it('T3.3 — degrau 0 não sorteia: nenhuma chamada ao gerador, grau success', () => {
		const roll = jest.fn(() => 99);
		const result = resolveDegree({
			assessment: { finalRung: 0, goodChance: 0, badChance: 0 },
			roll,
		});
		expect(roll).not.toHaveBeenCalled();
		expect(result).toEqual({ degree: 'success', rolled: false });
	});

	it('T3.4 — plano longo não é mais difícil, e fato estabelecido ainda vale −1', () => {
		const simples = deriveDifficulty({ rung: 3 });
		const elaborado = deriveDifficulty({ rung: 3, context: { restsOnEstablishedFact: true } });
		expect(elaborado.assessment.finalRung).toBeLessThan(simples.assessment.finalRung);
		expect(elaborado.assessment.badChance).toBeLessThan(simples.assessment.badChance);
	});

	it('T3.5 — rung 7 vira veto; statKey inexistente não gera ajuste NEM erro', () => {
		const result = deriveDifficulty({
			rung: 7,
			statKey: 'telecinese',
			context: { playerStats: stats() },
		});
		expect(result.rungOverflow).toBe(true);
		expect(result.assessment.rung).toBe(6);
		expect(result.assessment.modifiers).toEqual([]);
		expect(result.assessment.statKey).toBe('telecinese');
	});
});
