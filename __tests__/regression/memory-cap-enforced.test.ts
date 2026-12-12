/**
 * Regressão BUG-011 — `enforceMemoryCap` não impõe o teto ABSOLUTO de 120
 * memórias vivas quando as 20 candidatas mais frias estão cada uma num local.
 *
 * Contrato (docs/game-mechanics-spec.md, "Como envelhece e consolida"):
 *  - `MAX_MEMORIES_PER_GAME = 120` — teto absoluto de memórias vivas por jogo;
 *  - `CONSOLIDATION_BATCH = 20` — ao estourar o teto, colapsa as 20 mais frias
 *    de baixa importância.
 *
 * A implementação escolhia as 20 mais frias e delegava a `consolidateMemories`,
 * que agrupa por `locationId` e pula todo grupo com menos de 2 membros. Com uma
 * memória fria por local nada era arquivado: `archivedIds` voltava `[]` e as 130
 * vivas continuavam vivas — o teto não fazia nada.
 *
 * Repro do huu (`persistence/memory-cap-not-enforced.test.ts`), asserções
 * preservadas.
 */

import { describe, it, expect } from '@jest/globals';
import { CONSOLIDATION_BATCH, MAX_MEMORIES_PER_GAME, enforceMemoryCap } from '../../services/memory';
import type { MemoryItem } from '../../types';

const makeMemory = (index: number): MemoryItem => ({
	id: `m-${index}`,
	gameId: 'g1',
	kind: 'refusal',
	text: `A minor fact number ${index}.`,
	participantIds: [],
	// Cada memória fria nasceu no PRÓPRIO local: campanha que viaja muito, o
	// cenário exato que o teto absoluto precisa sobreviver.
	locationId: `loc-${index}`,
	keywords: [],
	importance: 3,
	turn: index + 1,
	lastAccessTurn: index + 1,
	status: 'open',
	pinned: false,
});

describe('enforceMemoryCap — teto absoluto de 120 memórias vivas', () => {
	it(`arquiva as ${CONSOLIDATION_BATCH} mais frias e mantém as vivas <= ${MAX_MEMORIES_PER_GAME}`, () => {
		const memories = Array.from({ length: MAX_MEMORIES_PER_GAME + 10 }, (_, i) => makeMemory(i));
		let generated = 0;
		const generateId = () => `summary-${++generated}`;

		const result = enforceMemoryCap(memories, 130, { gameId: 'g1', generateId });

		const live = result.memories.filter((memory) => memory.status !== 'archived');

		// O teto é documentado como ABSOLUTO: 130 vivas PRECISAM voltar a <= 120
		// colapsando as 20 mais frias (CONSOLIDATION_BATCH).
		expect(result.archivedIds).toHaveLength(CONSOLIDATION_BATCH);
		expect(live.length).toBeLessThanOrEqual(MAX_MEMORIES_PER_GAME);

		// As mais frias são as que devem sair (menor lastAccessTurn).
		expect(result.archivedIds.sort()).toEqual(Array.from({ length: CONSOLIDATION_BATCH }, (_, i) => `m-${i}`).sort());
	});

	it('o fallback sem grupos continua poupando fixadas e memórias de alta importância', () => {
		const pinned = Array.from({ length: 10 }, (_, i) => ({
			...makeMemory(i),
			pinned: true,
			importance: 4,
		}));
		const important = Array.from({ length: 10 }, (_, i) => ({
			...makeMemory(10 + i),
			importance: 9,
		}));
		const cold = Array.from({ length: 110 }, (_, i) => makeMemory(20 + i));
		const memories = [...pinned, ...important, ...cold];

		const result = enforceMemoryCap(memories, 130, { gameId: 'g1', generateId: () => 'summary-1' });

		// O lote sai do resto: as 20 mais frias elegíveis (m-20..m-39).
		expect(result.archivedIds.sort()).toEqual(
			Array.from({ length: CONSOLIDATION_BATCH }, (_, i) => `m-${20 + i}`).sort()
		);

		const archived = new Set(result.archivedIds);
		for (const memory of memories) {
			if (memory.pinned || memory.importance > 4) {
				expect(archived.has(memory.id)).toBe(false);
				expect(result.memories.find((m) => m.id === memory.id)!.status).not.toBe('archived');
			}
		}
	});
});
