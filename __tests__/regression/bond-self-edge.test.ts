/**
 * BUG-014 (huu, base 9369785) — S6: evento de vínculo com `targetId` = jogador
 * virava aresta inválida `player->player`.
 *
 * O grafo de S6 é apenas NPC→jogador / NPC→NPC: `Bond.fromId` é "Quem SENTE.
 * Sempre um NPC." (types.ts) e §S6.2 ("Quem tem em relação a quem") exclui
 * jogador→NPC e qualquer self edge. §0.4 diz que todo teto desta spec é garantia
 * do MOTOR, não do schema: nunca confiar no que o modelo devolveu.
 *
 * `applyBondStep` já sanitizava os outros eixos do input — rótulo desconhecido
 * em `selectEventsWithinCountCaps` e o subject na lista de testemunhas — mas não
 * o `targetId`. Um evento mirando o jogador criava `bondKey('player', 'player')`
 * e sobrevivia para sempre no save, porque `pruneNpcEdges` trata toda chave cujo
 * `toId === subjectId` como aresta do jogador.
 *
 * Repro do bug hunt do huu (`repros/game/bond-self-edge.test.ts`), com as
 * asserções originais preservadas e um caso a mais para o aceite de não-regressão.
 */

import { describe, expect, it } from '@jest/globals';
import { applyBondStep, bondKey, createBond, createBondLedger } from '@/services/game/bonds';

const PLAYER = 'player';

describe('S6 — applyBondStep não pode montar self edge a partir do targetId do modelo', () => {
	it('descarta evento de vínculo que mira o subject em vez de criar player->player', () => {
		const result = applyBondStep({
			bonds: {},
			subjectId: PLAYER,
			turnCount: 5,
			// Forma em runtime: o modelo endereçou o jogador em vez de um NPC.
			events: [{ targetId: PLAYER, kind: 'attacked' }],
			ledger: createBondLedger(),
		});

		expect(Object.keys(result.bonds)).toEqual([]);
		expect(result.discardedEvents.map((event) => event.targetId)).toEqual([PLAYER]);
		expect(result.betrayals).toEqual([]);
	});

	it('mantém evento válido NPC→jogador e não gasta a cota de contagem com o inválido', () => {
		const result = applyBondStep({
			bonds: { [bondKey('bram', PLAYER)]: createBond('bram', PLAYER, 0) },
			subjectId: PLAYER,
			turnCount: 5,
			events: [
				{ targetId: PLAYER, kind: 'attacked' },
				{ targetId: 'bram', kind: 'helped' },
			],
		});

		const bram = result.bonds[bondKey('bram', PLAYER)];
		expect(bram.affection).toBe(5);
		expect(bram.trust).toBe(3);
		expect(result.bonds[bondKey(PLAYER, PLAYER)]).toBeUndefined();
		expect(result.acceptedEvents).toEqual([{ targetId: 'bram', kind: 'helped' }]);
		expect(result.discardedEvents.map((event) => event.targetId)).toEqual([PLAYER]);
	});

	it('descarta evento com targetId vazio, que também não nomeia NPC', () => {
		const result = applyBondStep({
			bonds: {},
			subjectId: PLAYER,
			turnCount: 5,
			events: [{ targetId: '', kind: 'attacked' }],
		});

		expect(Object.keys(result.bonds)).toEqual([]);
		expect(result.discardedEvents.map((event) => event.targetId)).toEqual(['']);
	});
});
