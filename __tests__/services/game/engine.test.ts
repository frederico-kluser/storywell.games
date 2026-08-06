/**
 * O motor visto de fora: o barril `services/game`, a aritmética compartilhada e
 * as costuras entre sistemas que a spec fixa em §8 (a matriz de precedência).
 *
 * Estes testes existem para o próximo consumidor (o motor de turno): eles são a
 * demonstração executável da ORDEM em que as funções são chamadas.
 */

import * as engine from '../../../services/game';
import { clamp, limitWords, normalizeKey, roundTowardZero, stepToward } from '../../../services/game/math';

describe('aritmética compartilhada', () => {
	it('clampa nos dois lados', () => {
		expect(clamp(5, 0, 3)).toBe(3);
		expect(clamp(-5, 0, 3)).toBe(0);
		expect(clamp(2, 0, 3)).toBe(2);
	});

	it('arredonda em direção a zero — é o que dá −4 e não −5 na testemunha', () => {
		expect(roundTowardZero(-4.8)).toBe(-4);
		expect(roundTowardZero(4.8)).toBe(4);
		expect(roundTowardZero(0)).toBe(0);
	});

	it('normaliza chave de ficha sem acento e sem caixa', () => {
		expect(normalizeKey('Força')).toBe('forca');
		expect(normalizeKey('  FURTIVIDADE ')).toBe('furtividade');
		expect(normalizeKey('hp')).toBe('hp');
	});

	it('anda até o alvo sem ultrapassar, nos dois sentidos', () => {
		expect(stepToward(10, 4, 2)).toBe(8);
		expect(stepToward(5, 4, 2)).toBe(4);
		expect(stepToward(-10, -4, 2)).toBe(-8);
		expect(stepToward(4, 4, 2)).toBe(4);
	});

	it('corta rótulo longo no número de palavras', () => {
		expect(limitWords('pé de cabra enferrujado do porão', 3)).toBe('pé de cabra');
		expect(limitWords('  cinto  ', 4)).toBe('cinto');
	});
});

describe('o barril services/game', () => {
	it('exporta os cinco sistemas por um ponto só', () => {
		expect(typeof engine.applySocialTurn).toBe('function');
		expect(typeof engine.advanceCombatRound).toBe('function');
		expect(typeof engine.deriveDifficulty).toBe('function');
		expect(typeof engine.evaluateRuling).toBe('function');
		expect(typeof engine.applyBondStep).toBe('function');
		expect(typeof engine.clamp).toBe('function');
	});

	it('não vaza dois significados para o mesmo nome de faixa', () => {
		expect(engine.affectionBand(30)).toBe('loyal');
		expect(engine.trustBand(30)).toBe('confiding');
	});
});

describe('bordas que só aparecem em uso real', () => {
	it('preço tem multiplicador em todas as faixas negociáveis', () => {
		expect(engine.priceMultiplier('loyal')).toBe(0.85);
		expect(engine.priceMultiplier('wary')).toBe(1.1);
		expect(engine.priceMultiplier('warm')).toBe(0.95);
	});

	it('desempata a poda de arestas por lastEventTurn e depois por chave', () => {
		const map: Record<string, ReturnType<typeof engine.createBond>> = {};
		for (let index = 0; index < 14; index += 1) {
			const id = `npc${index.toString().padStart(2, '0')}`;
			// Mesma |affection| em todas: o desempate tem que ser turno e depois chave.
			map[engine.bondKey(id, 'sera')] = engine.createBond(id, 'sera', index < 2 ? index : 5, { affection: 10 });
		}
		const pruned = engine.pruneNpcEdges(map, 'player');
		expect(Object.keys(pruned)).toHaveLength(12);
		expect(pruned[engine.bondKey('npc00', 'sera')]).toBeUndefined();
		expect(pruned[engine.bondKey('npc01', 'sera')]).toBeUndefined();
	});

	it('shouldEnterCombat sobrevive a um turno sem informação nenhuma', () => {
		expect(engine.shouldEnterCombat({})).toEqual({ enter: false });
		expect(engine.shouldExitCombat({})).toEqual({ exit: false });
	});

	it('advanceCombatRound usa a própria rodada como orçamento quando não recebe spent', () => {
		const combat = { ...engine.createCombatState({ sceneId: 's', hostileIds: ['a'] }), round: 8 };
		expect(engine.advanceCombatRound({ combat, hostiles: [] })).toMatchObject({
			closed: true,
			exitReason: 'budget_exhausted',
		});
	});

	it('releaseCombatants não mexe em quem já está idle', () => {
		const original = [{ id: 'a', state: 'idle' as const }];
		expect(engine.releaseCombatants(original)[0]).toBe(original[0]);
	});

	it('desempata respondente por id quando distância e hp empatam', () => {
		const hostiles = [
			{ id: 'c', hp: 50, maxHp: 100, distance: 2 },
			{ id: 'a', hp: 50, maxHp: 100, distance: 2 },
			{ id: 'b', hp: 50, maxHp: 100, distance: 2 },
		];
		expect(engine.chooseRespondents({ hostiles, escalation: 3 })).toEqual({
			respondentId: 'a',
			secondRespondentId: 'b',
		});
	});

	it('resolveDegree sorteia normalmente fora do degrau 0', () => {
		const roll = jest.fn(() => 0);
		const result = engine.resolveDegree({
			assessment: { finalRung: 4, goodChance: 12, badChance: 30 },
			roll,
		});
		expect(roll).toHaveBeenCalledTimes(1);
		expect(result).toEqual({ degree: 'critical_failure', rolled: true, roll: 0 });
	});

	it('verdictTurnEffect delega a recusa ao efeito que não consome nada', () => {
		expect(engine.verdictTurnEffect('refuse').advancesTurn).toBe(false);
	});

	it('o modelo pode declarar wantProgress direto na atualização social', () => {
		const state = engine.createNpcSocialState({
			characterId: 'bram',
			role: 'patron',
			want: 'a carta entregue',
			turnCount: 0,
		});
		const result = engine.applySocialTurn({
			states: { bram: state },
			updates: [{ characterId: 'bram', socialMove: 'new_question', wantProgress: 2, whereNext: 'na forja' }],
			turnCount: 1,
		});
		expect(result.states.bram.wantProgress).toBe(2);
		expect(result.states.bram.whereNext).toBe('na forja');
	});

	it('faixa wary tira um ponto de paciência', () => {
		expect(engine.computePatienceMax('patron', { affection: -15 })).toBe(5);
	});

	it('delta direto do motor também escreve a nota do vínculo', () => {
		const result = engine.applyBondStep({
			bonds: {},
			subjectId: 'player',
			turnCount: 1,
			directDeltas: [{ targetId: 'bram', fear: 5, note: 'você o encostou na parede' }],
		});
		expect(result.bonds[engine.bondKey('bram', 'player')].note).toBe('você o encostou na parede');
	});

	it('testemunha repetida conta uma vez só', () => {
		const result = engine.applyBondStep({
			bonds: {},
			subjectId: 'player',
			turnCount: 1,
			events: [{ targetId: 'bram', kind: 'insulted', witnessIds: ['sera', 'sera', 'sera'] }],
		});
		expect(result.witnessApplications).toEqual([{ characterId: 'sera', affection: -4 }]);
	});

	it('ignora id no palco que não tem estado social', () => {
		const result = engine.applySocialTurn({ states: {}, turnCount: 4, onStageIds: ['fantasma'] });
		expect(result.states.fantasma).toBeUndefined();
	});

	it('tolera inventário ausente e stat não numérico sem erro', () => {
		expect(engine.collectDifficultyModifiers({ usefulItemCategories: ['weapon'] })).toEqual([]);
		expect(engine.findStatValue({ hp: 10, maxHp: 10, gold: 0, forca: 'muita' } as never, 'forca')).toBeUndefined();
	});

	it('normaliza caractere fora do bloco de acentos sem descartá-lo', () => {
		expect(normalizeKey('Ωmega')).toBe('ωmega');
	});
});

// ============================================================================
// As costuras que §8 fixa
// ============================================================================

describe('§8 — costuras entre sistemas', () => {
	it('S6 → S1: a faixa de afeto sobe e a paciência recebe a DIFERENÇA', () => {
		const player = 'player';
		let social = engine.createNpcSocialState({
			characterId: 'bram',
			role: 'bystander',
			want: 'ser pago',
			turnCount: 0,
		});
		// Gasta 3 dos 4 pontos.
		social = engine.applySocialTurn({
			states: { bram: social },
			updates: [{ characterId: 'bram', socialMove: 'repeat_topic', topicKey: 'divida' }],
			turnCount: 1,
		}).states.bram;
		social = engine.applySocialTurn({
			states: { bram: social },
			updates: [{ characterId: 'bram', socialMove: 'new_question', topicKey: 'chave' }],
			turnCount: 2,
		}).states.bram;
		expect(social.patience).toBe(1);

		const step = engine.applyBondStep({
			bonds: {},
			subjectId: player,
			turnCount: 3,
			events: [{ targetId: 'bram', kind: 'gave_gift' }],
		});
		const change = step.bandChanges.find((entry) => entry.axis === 'affection');
		expect(change).toMatchObject({ from: 'neutral', to: 'warm' });

		const bond = step.bonds[engine.bondKey('bram', player)];
		const recalculated = engine.applyBandChangeToPatience(social, bond);
		expect(recalculated.delta).toBe(1);
		expect(recalculated.state.patience).toBe(2);
		expect(recalculated.state.patience).toBeLessThan(recalculated.state.patienceMax);
	});

	it('S3 → S2: a escalada entra UMA vez, depois do degrau, e não como passo', () => {
		const derived = engine.deriveDifficulty({ rung: 3, reason: 'ele tem alcance melhor' });
		expect(derived.assessment.modifiers.every((modifier) => modifier.source !== ('escalation' as never))).toBe(true);

		const inCombat = engine.applyEscalationChances(derived.assessment, 3);
		expect(inCombat).toEqual({ goodChance: 25, badChance: 25 });

		// Se a escalada também virasse um degrau, o resultado seria good 30 / bad 15 —
		// invertendo a assimetria que S2 existe para criar.
		const wrong = engine.applyEscalationChances(engine.RUNG_TABLE[2], 3);
		expect(wrong).not.toEqual(inCombat);
		expect(wrong.goodChance).toBe(30);
	});

	it('S4 → S1: recusa não gasta paciência de ninguém', () => {
		const state = engine.createNpcSocialState({
			characterId: 'bram',
			role: 'gatekeeper',
			want: 'que você vá embora',
			turnCount: 0,
		});
		const ruling = engine.evaluateRuling({
			ruling: {
				verdict: 'refuse',
				reason: 'off_stage',
				inFiction: 'Bram está na forja, do outro lado da praça.',
				sideDoor: 'atravesse a praça até a forja',
			},
			turnCount: 5,
			input: 'falo com o Bram',
		});

		expect(ruling.effect.spendsPatience).toBe(false);
		// O motor de turno obedece ao efeito: sem `spendsPatience`, S1 nem roda.
		const states = ruling.effect.spendsPatience
			? engine.applySocialTurn({
					states: { bram: state },
					updates: [{ characterId: 'bram', socialMove: 'new_question' }],
					turnCount: 5,
				}).states
			: { bram: state };
		expect(states.bram.patience).toBe(state.patienceMax);
	});

	it('S7 → S1: a regen só roda para quem sobrou no palco depois da deriva', () => {
		const withdrawn = {
			...engine.createNpcSocialState({
				characterId: 'bram',
				role: 'bystander',
				want: 'sumir',
				turnCount: 12,
			}),
			status: 'withdrawn' as const,
			patience: 0,
			lastInteractionTurn: 12,
			whereNext: 'no mercado',
		};

		// A deriva de S7 (5-14 turnos) remove quem está `withdrawn` ANTES da regen:
		// o palco reconstruído não o contém, então `openSceneSocial` não o toca.
		const participantsAfterDrift: string[] = [];
		const opened = engine.openSceneSocial({
			states: { bram: withdrawn },
			participantIds: participantsAfterDrift,
			turnCount: 25,
		});
		expect(opened.states.bram.status).toBe('withdrawn');
		expect(opened.states.bram.patience).toBe(0);

		// Quando o jogador o encontra no `whereNext`, aí sim a regen roda (T1.4).
		const found = engine.openSceneSocial({
			states: { bram: withdrawn },
			participantIds: ['bram'],
			turnCount: 25,
		});
		expect(found.states.bram.status).toBe('engaged');
		expect(found.states.bram.patience).toBe(4);
	});
});
