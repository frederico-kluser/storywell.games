/**
 * S6 — grafo de afinidade e emoção.
 *
 * O bloco final implementa os testes falsificáveis que a própria spec escreveu
 * (T6.1 a T6.6). Eles são o contrato de aceitação: se um deles falhar, o teste
 * vence e o motor está errado.
 */

import type { Bond } from '../../../types';
import {
	BETRAYAL_CLOCK_SEGMENTS,
	BOND_DELTAS,
	BOND_TURN_CAPS,
	MAX_EVENTS_PER_BOND,
	MAX_EVENTS_PER_TURN,
	affectionBand,
	affectionRank,
	applyBondStep,
	bandEdgeTowardZero,
	bondFromLegacyRelationship,
	bondGates,
	bondKey,
	createBetrayalClock,
	createBond,
	createBondLedger,
	decayBonds,
	drainPendingBonds,
	fearBand,
	fearRank,
	priceMultiplier,
	pruneNpcEdges,
	selectEventsWithinCountCaps,
	threatObedienceDelta,
	trustBand,
	trustRank,
} from '../../../services/game/bonds';
import { applyAffectionGate, createNpcSocialState } from '../../../services/game/social';

const PLAYER = 'player';

function bond(over: Partial<Bond> = {}): Bond {
	return { fromId: 'bram', toId: PLAYER, affection: 0, trust: 0, fear: 0, lastEventTurn: 0, ...over };
}

function bondsOf(...list: Bond[]): Record<string, Bond> {
	const map: Record<string, Bond> = {};
	for (const item of list) map[bondKey(item.fromId, item.toId)] = item;
	return map;
}

describe('faixas', () => {
	it('mapeia affection nos sete degraus, nas bordas exatas', () => {
		expect(affectionBand(-100)).toBe('nemesis');
		expect(affectionBand(-60)).toBe('nemesis');
		expect(affectionBand(-59)).toBe('hostile');
		expect(affectionBand(-25)).toBe('hostile');
		expect(affectionBand(-24)).toBe('wary');
		expect(affectionBand(-8)).toBe('wary');
		expect(affectionBand(-7)).toBe('neutral');
		expect(affectionBand(0)).toBe('neutral');
		expect(affectionBand(7)).toBe('neutral');
		expect(affectionBand(8)).toBe('warm');
		expect(affectionBand(24)).toBe('warm');
		expect(affectionBand(25)).toBe('loyal');
		expect(affectionBand(59)).toBe('loyal');
		expect(affectionBand(60)).toBe('devoted');
	});

	it('mapeia trust nos mesmos intervalos, com outros nomes', () => {
		expect(trustBand(-60)).toBe('betrayed');
		expect(trustBand(-25)).toBe('suspicious');
		expect(trustBand(-8)).toBe('guarded');
		expect(trustBand(0)).toBe('neutral');
		expect(trustBand(8)).toBe('open');
		expect(trustBand(25)).toBe('confiding');
		expect(trustBand(60)).toBe('unconditional');
	});

	it('mapeia fear em quatro faixas sem sinal', () => {
		expect(fearBand(0)).toBe('none');
		expect(fearBand(14)).toBe('none');
		expect(fearBand(15)).toBe('wary');
		expect(fearBand(39)).toBe('wary');
		expect(fearBand(40)).toBe('afraid');
		expect(fearBand(69)).toBe('afraid');
		expect(fearBand(70)).toBe('terrified');
		expect(fearBand(100)).toBe('terrified');
	});

	it('ordena as faixas para comparações do tipo "trust >= open"', () => {
		expect(trustRank('open')).toBeGreaterThan(trustRank('neutral'));
		expect(affectionRank('devoted')).toBeGreaterThan(affectionRank('warm'));
		expect(fearRank('terrified')).toBeGreaterThan(fearRank('afraid'));
	});

	it('resolve a borda mais próxima de 0 — e em neutral essa borda É 0', () => {
		expect(bandEdgeTowardZero(3)).toBe(0);
		expect(bandEdgeTowardZero(-5)).toBe(0);
		expect(bandEdgeTowardZero(31)).toBe(25);
		expect(bandEdgeTowardZero(-20)).toBe(-8);
		expect(bandEdgeTowardZero(-40)).toBe(-25);
		expect(bandEdgeTowardZero(80)).toBe(60);
		expect(bandEdgeTowardZero(12)).toBe(8);
		expect(bandEdgeTowardZero(-70)).toBe(-60);
	});
});

describe('tabela de deltas', () => {
	it('tem os 17 rótulos, e só eles', () => {
		expect(Object.keys(BOND_DELTAS)).toHaveLength(17);
		expect(BOND_DELTAS.killed_ally).toEqual({ affection: -45, trust: -35, fear: 25 });
		expect(BOND_DELTAS.showed_mercy.fear).toBe(-10);
		expect(BOND_DELTAS.attacked.fear).toBe(30);
	});

	it('converte o campo legado relationships nos três eixos', () => {
		expect(bondFromLegacyRelationship(50)).toEqual({ affection: 0, trust: 0, fear: 0 });
		expect(bondFromLegacyRelationship(100)).toEqual({ affection: 100, trust: 50, fear: 0 });
		expect(bondFromLegacyRelationship(0)).toEqual({ affection: -100, trust: -50, fear: 0 });
	});
});

describe('tetos de contagem', () => {
	it('descarta o que passa de 4 eventos no turno, mantendo os de maior magnitude', () => {
		const { accepted, discarded } = selectEventsWithinCountCaps([
			{ targetId: 'a', kind: 'helped' },
			{ targetId: 'b', kind: 'killed_ally' },
			{ targetId: 'c', kind: 'insulted' },
			{ targetId: 'd', kind: 'attacked' },
			{ targetId: 'e', kind: 'gave_gift' },
		]);
		expect(accepted).toHaveLength(MAX_EVENTS_PER_TURN);
		// `helped` (5+3) é o de menor magnitude; `gave_gift` (8+2) sobrevive a ele.
		expect(discarded.map((event) => event.kind)).toEqual(['helped']);
		expect(accepted.map((event) => event.targetId)).toEqual(['b', 'c', 'd', 'e']);
	});

	it('descarta o que passa de 2 eventos no MESMO vínculo', () => {
		const { accepted, discarded } = selectEventsWithinCountCaps([
			{ targetId: 'bram', kind: 'insulted' },
			{ targetId: 'bram', kind: 'attacked' },
			{ targetId: 'bram', kind: 'helped' },
		]);
		expect(accepted).toHaveLength(MAX_EVENTS_PER_BOND);
		expect(discarded.map((event) => event.kind)).toEqual(['helped']);
	});

	it('descarta rótulo desconhecido sem quebrar', () => {
		const { accepted, discarded } = selectEventsWithinCountCaps([
			// @ts-expect-error — o modelo pode inventar um rótulo fora do enum
			{ targetId: 'bram', kind: 'sang_a_song' },
			{ targetId: 'bram', kind: 'helped' },
		]);
		expect(accepted.map((event) => event.kind)).toEqual(['helped']);
		expect(discarded).toHaveLength(1);
	});
});

describe('aplicação de eventos', () => {
	it('soma os deltas nominais quando cabem no teto', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond()),
			subjectId: PLAYER,
			turnCount: 5,
			events: [{ targetId: 'bram', kind: 'helped', note: 'você levantou o telhado dele' }],
		});
		const updated = result.bonds[bondKey('bram', PLAYER)];
		expect(updated.affection).toBe(5);
		expect(updated.trust).toBe(3);
		expect(updated.note).toBe('você levantou o telhado dele');
		expect(updated.lastEventTurn).toBe(5);
		expect(updated.pendingAffection).toBeUndefined();
	});

	it('cria a aresta que ainda não existe', () => {
		const result = applyBondStep({
			bonds: {},
			subjectId: PLAYER,
			turnCount: 2,
			events: [{ targetId: 'sera', kind: 'gave_gift' }],
		});
		expect(result.bonds[bondKey('sera', PLAYER)].affection).toBe(8);
	});

	it('clampa cada eixo em [-100,100] e [0,100] sem gerar resíduo do clamp', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond({ affection: -95, trust: -95, fear: 95 })),
			subjectId: PLAYER,
			turnCount: 1,
			events: [{ targetId: 'bram', kind: 'attacked' }],
		});
		const updated = result.bonds[bondKey('bram', PLAYER)];
		expect(updated.affection).toBe(-100);
		expect(updated.trust).toBe(-100);
		expect(updated.fear).toBe(100);
	});

	it('relata a mudança de faixa que dispara os portões', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond({ affection: 24 })),
			subjectId: PLAYER,
			turnCount: 3,
			events: [{ targetId: 'bram', kind: 'helped' }],
		});
		const change = result.bandChanges.find((entry) => entry.axis === 'affection');
		expect(change).toMatchObject({ from: 'warm', to: 'loyal', value: 29 });
	});

	it('marca traição quando o trust cai 20 ou mais no turno', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond()),
			subjectId: PLAYER,
			turnCount: 4,
			events: [{ targetId: 'bram', kind: 'lied_caught' }],
		});
		expect(result.betrayals).toEqual(['bram']);
	});

	it('usa UM livro-caixa por vínculo para TODA origem no mesmo turno', () => {
		const ledger = createBondLedger();
		const engine = applyBondStep({
			bonds: bondsOf(bond()),
			subjectId: PLAYER,
			turnCount: 7,
			directDeltas: [threatObedienceDelta('bram')],
			ledger,
		});
		expect(engine.bonds[bondKey('bram', PLAYER)]).toMatchObject({ affection: -8, fear: 5 });

		const model = applyBondStep({
			bonds: engine.bonds,
			subjectId: PLAYER,
			turnCount: 7,
			events: [{ targetId: 'bram', kind: 'killed_ally' }],
			ledger,
			drainPending: false,
		});
		const updated = model.bonds[bondKey('bram', PLAYER)];
		// O motor já gastou −8 do teto de 25; sobram 17 para o evento do modelo.
		expect(updated.affection).toBe(-25);
		expect(updated.pendingAffection).toBe(-45 + 17);
		expect(ledger[bondKey('bram', PLAYER)].affection).toBe(-BOND_TURN_CAPS.affection);
	});

	it('descarta a fatia da testemunha que passa do teto DELA, sem criar resíduo', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond({ fromId: 'sera', affection: 0 })),
			subjectId: PLAYER,
			turnCount: 1,
			events: [
				{ targetId: 'bram', kind: 'killed_ally', witnessIds: ['sera'] },
				{ targetId: 'caio', kind: 'killed_ally', witnessIds: ['sera'] },
			],
		});
		const sera = result.bonds[bondKey('sera', PLAYER)];
		// 2 × trunc(−45 × 0.4) = −36, aparado no teto de 25 do vínculo dela.
		expect(sera.affection).toBe(-BOND_TURN_CAPS.affection);
		expect(sera.pendingAffection).toBeUndefined();
	});

	it('conta no máximo 3 testemunhas e ignora alvo e jogador na lista', () => {
		const result = applyBondStep({
			bonds: {},
			subjectId: PLAYER,
			turnCount: 1,
			events: [
				{
					targetId: 'bram',
					kind: 'insulted',
					witnessIds: ['w1', 'w2', 'w3', 'w4', 'bram', PLAYER],
				},
			],
		});
		expect(result.witnessApplications.map((entry) => entry.characterId)).toEqual(['w1', 'w2', 'w3']);
		expect(result.bonds[bondKey('w4', PLAYER)]).toBeUndefined();
		expect(result.bonds[bondKey(PLAYER, PLAYER)]).toBeUndefined();
	});

	it('não gera fatia de testemunha para evento sem Δaffection', () => {
		const result = applyBondStep({
			bonds: {},
			subjectId: PLAYER,
			turnCount: 1,
			events: [{ targetId: 'bram', kind: 'shared_secret', witnessIds: ['sera'] }],
		});
		// trunc(3 × 0.4) === 1 ⇒ existe fatia; já `refused_request` (−5) daria −2.
		expect(result.witnessApplications).toEqual([{ characterId: 'sera', affection: 1 }]);
	});
});

describe('resíduo', () => {
	it('drena contra o mesmo teto e mantém o que não couber', () => {
		const bonds = bondsOf(bond({ affection: -25, pendingAffection: -40 }));
		const result = drainPendingBonds(bonds, 9);
		const updated = result.bonds[bondKey('bram', PLAYER)];
		expect(updated.affection).toBe(-50);
		expect(updated.pendingAffection).toBe(-15);
		expect(result.drained[0].applied.affection).toBe(-25);
	});

	it('não toca em lastEventTurn: drenar não é interagir', () => {
		const result = drainPendingBonds(bondsOf(bond({ pendingTrust: -5, lastEventTurn: 2 })), 40);
		expect(result.bonds[bondKey('bram', PLAYER)].lastEventTurn).toBe(2);
	});

	it('ignora vínculos sem resíduo', () => {
		const result = drainPendingBonds(bondsOf(bond()), 3);
		expect(result.drained).toHaveLength(0);
	});
});

describe('decadência', () => {
	it('decai fear 5 por ciclo de 10 turnos, rumo a 0', () => {
		const result = decayBonds(bondsOf(bond({ fear: 22, lastEventTurn: 0 })), 30);
		expect(result.bonds[bondKey('bram', PLAYER)].fear).toBe(7);
	});

	it('descarta o resíduo pendente no mesmo passo', () => {
		const result = decayBonds(bondsOf(bond({ affection: 30, pendingAffection: -12, lastEventTurn: 0 })), 10);
		const updated = result.bonds[bondKey('bram', PLAYER)];
		expect(updated.pendingAffection).toBeUndefined();
		expect(updated.affection).toBe(28);
	});

	it('não decai antes de completar 10 turnos', () => {
		const result = decayBonds(bondsOf(bond({ affection: 30, lastEventTurn: 0 })), 9);
		expect(result.bonds[bondKey('bram', PLAYER)].affection).toBe(30);
		expect(result.decayed).toHaveLength(0);
	});

	it('é idempotente: chamar de novo no mesmo turno não decai duas vezes', () => {
		const first = decayBonds(bondsOf(bond({ affection: 40, lastEventTurn: 0 })), 25);
		const second = decayBonds(first.bonds, 25);
		expect(first.bonds[bondKey('bram', PLAYER)].affection).toBe(36);
		expect(second.bonds[bondKey('bram', PLAYER)].affection).toBe(36);
		expect(second.decayed).toHaveLength(0);
	});

	it('rancor não decai — nem por affection, nem por trust', () => {
		const rancor = decayBonds(bondsOf(bond({ affection: -70, fear: 50, lastEventTurn: 0 })), 100);
		expect(rancor.bonds[bondKey('bram', PLAYER)]).toMatchObject({ affection: -70, fear: 50 });

		const betrayed = decayBonds(bondsOf(bond({ affection: 10, trust: -80, lastEventTurn: 0 })), 100);
		expect(betrayed.bonds[bondKey('bram', PLAYER)].affection).toBe(10);
	});

	it('sobe em direção à borda quando o vínculo está abaixo dela, e para nela', () => {
		const fourTicks = decayBonds(bondsOf(bond({ affection: -20, lastEventTurn: 0 })), 40);
		expect(fourTicks.bonds[bondKey('bram', PLAYER)].affection).toBe(-12);

		const many = decayBonds(bondsOf(bond({ affection: -20, lastEventTurn: 0 })), 500);
		expect(many.bonds[bondKey('bram', PLAYER)].affection).toBe(-8);
	});
});

describe('portões', () => {
	it('nemesis não conversa e não negocia', () => {
		const gates = bondGates({ affection: -70, trust: 0, fear: 0 });
		expect(gates.refusesConversation).toBe(true);
		expect(gates.priceMultiplier).toBeNull();
	});

	it('ajuda de graça exige trust >= open E affection >= warm', () => {
		expect(bondGates({ affection: 10, trust: 10, fear: 0 }).freeHelp).toBe(true);
		expect(bondGates({ affection: 10, trust: 0, fear: 0 }).freeHelp).toBe(false);
		expect(bondGates({ affection: 0, trust: 30, fear: 0 }).freeHelp).toBe(false);
	});

	it('abre segredos em confiding, obediência em afraid e traição em terrified + hostile', () => {
		expect(bondGates({ affection: 0, trust: 30, fear: 0 }).secretsReachable).toBe(true);
		expect(bondGates({ affection: 0, trust: 0, fear: 45 }).threatObedience).toBe(true);
		expect(bondGates({ affection: -30, trust: 0, fear: 75 }).betrayalClock).toBe(true);
		expect(bondGates({ affection: 10, trust: 0, fear: 75 }).betrayalClock).toBe(false);
	});

	it('avisa quando o NPC pode recusar pedidos que lhe custem algo', () => {
		expect(bondGates({ affection: -30, trust: 0, fear: 0 }).mayRefuseCostlyRequests).toBe(true);
		expect(bondGates({ affection: 0, trust: -30, fear: 0 }).mayRefuseCostlyRequests).toBe(true);
		expect(bondGates({ affection: 0, trust: 0, fear: 0 }).mayRefuseCostlyRequests).toBe(false);
	});

	it('tem um multiplicador de preço por faixa', () => {
		expect(priceMultiplier('devoted')).toBe(0.75);
		expect(priceMultiplier('neutral')).toBe(1);
		expect(priceMultiplier('hostile')).toBe(1.3);
		expect(priceMultiplier('nemesis')).toBeNull();
	});

	it('cobra +5 fear / −8 affection por cada uso de obediência sob ameaça', () => {
		expect(threatObedienceDelta('bram')).toMatchObject({ targetId: 'bram', affection: -8, fear: 5 });
	});
});

describe('arestas NPC→NPC', () => {
	it('mantém 12 e descarta a de menor |affection|, sem tocar nas do jogador', () => {
		const bonds: Record<string, Bond> = {};
		for (let index = 0; index < 14; index += 1) {
			const key = bondKey(`npc${index}`, 'sera');
			bonds[key] = createBond(`npc${index}`, 'sera', 0, { affection: index });
		}
		bonds[bondKey('bram', PLAYER)] = createBond('bram', PLAYER, 0, { affection: 0 });

		const pruned = pruneNpcEdges(bonds, PLAYER);
		expect(Object.keys(pruned)).toHaveLength(13);
		expect(pruned[bondKey('bram', PLAYER)]).toBeDefined();
		expect(pruned[bondKey('npc0', 'sera')]).toBeUndefined();
		expect(pruned[bondKey('npc1', 'sera')]).toBeUndefined();
		expect(pruned[bondKey('npc13', 'sera')]).toBeDefined();
	});

	it('não mexe em nada quando cabe no teto', () => {
		const bonds = bondsOf(bond(), createBond('bram', 'sera', 0));
		expect(Object.keys(pruneNpcEdges(bonds, PLAYER))).toHaveLength(2);
	});
});

// ============================================================================
// Os testes falsificáveis da spec (S6.7)
// ============================================================================

describe('spec S6.7 — testes falsificáveis', () => {
	it('T6.1 — killed_ally aplica o teto no turno T e drena o resíduo em T+1', () => {
		const turnT = applyBondStep({
			bonds: bondsOf(bond()),
			subjectId: PLAYER,
			turnCount: 10,
			events: [{ targetId: 'bram', kind: 'killed_ally' }],
		});
		const atT = turnT.bonds[bondKey('bram', PLAYER)];
		expect(atT.affection).toBe(-25);
		expect(atT.pendingAffection).toBe(-20);
		expect(atT.trust).toBe(-25);
		expect(atT.pendingTrust).toBe(-10);
		expect(atT.fear).toBe(25);
		expect(atT.pendingFear ?? 0).toBe(0);

		const turnNext = applyBondStep({ bonds: turnT.bonds, subjectId: PLAYER, turnCount: 11 });
		const atNext = turnNext.bonds[bondKey('bram', PLAYER)];
		expect(atNext.affection).toBe(-45);
		expect(atNext.pendingAffection).toBe(0);
		expect(atNext.trust).toBe(-35);
		expect(atNext.pendingTrust).toBe(0);
		expect(atNext.fear).toBe(25);
	});

	it('T6.2 — a testemunha recebe 40% do Δaffection NOMINAL, sem resíduo', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond(), bond({ fromId: 'sera' })),
			subjectId: PLAYER,
			turnCount: 3,
			events: [{ targetId: 'bram', kind: 'insulted', witnessIds: ['sera'] }],
		});
		expect(result.bonds[bondKey('bram', PLAYER)].affection).toBe(-10);
		const sera = result.bonds[bondKey('sera', PLAYER)];
		expect(sera.affection).toBe(-4);
		expect(sera.pendingAffection).toBeUndefined();
	});

	it('T6.3 — loyal +31 sem interação por 30 turnos para no piso da faixa (+25)', () => {
		const result = decayBonds(bondsOf(bond({ affection: 31, lastEventTurn: 0 })), 30);
		expect(result.bonds[bondKey('bram', PLAYER)].affection).toBe(25);
		expect(affectionBand(result.bonds[bondKey('bram', PLAYER)].affection)).toBe('loyal');
	});

	it('T6.4 — nemesis para de conversar e o vínculo não decai mais', () => {
		const bonds = bondsOf(bond({ affection: -65, lastEventTurn: 0 }));
		const social = createNpcSocialState({
			characterId: 'bram',
			role: 'bystander',
			want: 'ser deixado em paz',
			turnCount: 0,
		});
		const gated = applyAffectionGate(social, bonds[bondKey('bram', PLAYER)].affection);
		expect(gated.status).toBe('refusing');

		const decayed = decayBonds(bonds, 200);
		expect(decayed.bonds[bondKey('bram', PLAYER)].affection).toBe(-65);
		expect(bondGates(bonds[bondKey('bram', PLAYER)]).refusesConversation).toBe(true);
	});

	it('T6.5 — fear 75 com affection −30 cria um relógio OCULTO de 6 segmentos', () => {
		const result = applyBondStep({
			bonds: bondsOf(bond({ affection: -30, fear: 50 })),
			subjectId: PLAYER,
			turnCount: 12,
			events: [{ targetId: 'bram', kind: 'threatened' }],
		});
		const updated = result.bonds[bondKey('bram', PLAYER)];
		expect(updated.fear).toBe(70);
		expect(result.betrayalClockTargets).toEqual(['bram']);

		const clock = createBetrayalClock({ id: 'clock-1', characterName: 'Bram', turnCount: 12 });
		expect(clock.hidden).toBe(true);
		expect(clock.segments).toBe(BETRAYAL_CLOCK_SEGMENTS);
		expect(clock.name).toContain('Bram');
		expect(clock.filled).toBe(0);
	});

	it('T6.6 — neutral +3 decai até 0 e PARA em 0, sem cruzar para nenhum lado', () => {
		const result = decayBonds(bondsOf(bond({ affection: 3, lastEventTurn: 0 })), 20);
		expect(result.bonds[bondKey('bram', PLAYER)].affection).toBe(0);

		const negative = decayBonds(bondsOf(bond({ affection: -5, lastEventTurn: 0 })), 100);
		expect(negative.bonds[bondKey('bram', PLAYER)].affection).toBe(0);
	});
});
