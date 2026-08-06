/**
 * S5 — memória episódica. Os casos T5.1 a T5.5 da spec, mais o ciclo de vida.
 *
 * A spec escreveu estes testes antes da implementação. Se um deles reprovar a
 * implementação, o teste vence.
 */

import { MemoryEmission, MemoryItem } from '../../types';
import {
	BASE_IMPORTANCE,
	MAX_EMISSIONS_PER_TURN,
	MAX_PINNED_IN_PROMPT,
	MEMORIES_PER_PROMPT,
	RECENCY_DECAY_PER_TURN,
	breakMemories,
	buildMemoryBlock,
	consolidateMemories,
	createMemoryFromEmission,
	enforceMemoryCap,
	expireOverdueMemories,
	formatMemoryLine,
	importanceScore,
	ingestEmissions,
	recency,
	relevance,
	resolveMemories,
	runMemoryMaintenance,
	score,
	selectMemoriesForPrompt,
} from '../../services/memory';

let idCounter = 0;
const nextId = () => `mem-${++idCounter}`;

const makeMemory = (overrides: Partial<MemoryItem> = {}): MemoryItem => ({
	id: nextId(),
	gameId: 'g1',
	kind: 'discovery',
	text: 'Um fato qualquer.',
	participantIds: [],
	keywords: [],
	importance: 5,
	turn: 1,
	lastAccessTurn: 1,
	status: 'open',
	pinned: false,
	...overrides,
});

beforeEach(() => {
	idCounter = 0;
});

describe('T5.1 — a promessa do turno 5 ainda é devida no turno 40', () => {
	const promise = makeMemory({
		id: 'promise-bram',
		kind: 'promise',
		text: 'Você jurou trazer a insígnia antes do sino da noite.',
		participantIds: ['npc-bram'],
		keywords: ['insignia', 'sino'],
		importance: 8,
		turn: 5,
		lastAccessTurn: 5,
		pinned: true,
	});

	it('a conta da spec bate: score ≈ 1.94', () => {
		const context = {
			currentTurn: 40,
			onStageIds: ['npc-bram', 'player-1'],
			turnKeywords: ['insignia'],
			currentLocationId: 'loc-outro',
		};

		expect(recency(promise, 40)).toBeCloseTo(Math.pow(RECENCY_DECAY_PER_TURN, 35), 6);
		expect(recency(promise, 40)).toBeCloseTo(0.49, 2);
		expect(importanceScore(promise)).toBeCloseTo(0.8, 6);
		// 0.5 * 1.0 (Bram no palco) + 0.3 * 0.5 (1 de 2 keywords) + 0.2 * 0 (outro local)
		expect(relevance(promise, context)).toBeCloseTo(0.65, 6);
		expect(score(promise, context)).toBeCloseTo(1.94, 2);
	});

	it('ela entra no bloco do turno 40 mesmo cercada de memórias recentes', () => {
		const noise = Array.from({ length: 20 }, (_, i) =>
			makeMemory({ kind: 'discovery', importance: 5, turn: 30 + i, lastAccessTurn: 39 })
		);

		const { selected } = selectMemoriesForPrompt([promise, ...noise], {
			currentTurn: 40,
			onStageIds: ['npc-bram'],
			turnKeywords: ['insignia'],
		});

		expect(selected.map((m) => m.id)).toContain('promise-bram');
	});

	it('entra mesmo se NÃO estivesse fixada — o score sozinho basta', () => {
		const unpinned = { ...promise, pinned: false };
		const noise = Array.from({ length: 20 }, (_, i) =>
			makeMemory({ kind: 'refusal', importance: 4, turn: 20 + i, lastAccessTurn: 20 + i })
		);

		const { selected } = selectMemoriesForPrompt([unpinned, ...noise], {
			currentTurn: 40,
			onStageIds: ['npc-bram'],
			turnKeywords: ['insignia'],
		});

		expect(selected.map((m) => m.id)).toContain('promise-bram');
	});
});

describe('T5.2 — conversa casual não vira memória', () => {
	it('nenhuma emissão significa nenhuma memória nova', () => {
		const before = [makeMemory()];
		const { memories, created } = ingestEmissions(before, [], { gameId: 'g1', currentTurn: 7 });
		expect(created).toEqual([]);
		expect(memories).toBe(before);
	});

	it('emissões sem kind ou sem texto são descartadas', () => {
		const { created } = ingestEmissions([], [{ text: 'sem kind' } as unknown as MemoryEmission], {
			gameId: 'g1',
			currentTurn: 7,
		});
		expect(created).toEqual([]);
	});

	it('o teto de 2 por turno é respeitado e ganham as mais importantes', () => {
		const emissions: MemoryEmission[] = [
			{ kind: 'refusal', text: 'recusou', participantIds: ['a'], keywords: [] },
			{ kind: 'death', text: 'morreu', participantIds: ['b'], keywords: [] },
			{ kind: 'promise', text: 'jurou', participantIds: ['c'], keywords: [] },
			{ kind: 'discovery', text: 'achou', participantIds: ['d'], keywords: [] },
		];

		const { created } = ingestEmissions([], emissions, {
			gameId: 'g1',
			currentTurn: 7,
			generateId: nextId,
		});

		expect(created).toHaveLength(MAX_EMISSIONS_PER_TURN);
		expect(created.map((m) => m.kind)).toEqual(['death', 'promise']);
	});
});

describe('T5.3 — 30 memórias, 6 fixadas: o prompt recebe 8 linhas, 4 + 4', () => {
	const build = () => {
		const pinned = Array.from({ length: 6 }, (_, i) =>
			makeMemory({
				id: `pin-${i}`,
				kind: 'promise',
				importance: 8,
				turn: i + 1,
				lastAccessTurn: i + 1,
				pinned: true,
			})
		);
		const rest = Array.from({ length: 24 }, (_, i) =>
			makeMemory({ id: `free-${i}`, importance: 5, turn: 10 + i, lastAccessTurn: 10 + i })
		);
		return [...pinned, ...rest];
	};

	it('exatamente 8 linhas, nunca 6 + 8', () => {
		const { selected } = selectMemoriesForPrompt(build(), { currentTurn: 40 });
		expect(selected).toHaveLength(MEMORIES_PER_PROMPT);
	});

	it('4 fixadas — as mais ANTIGAS — e 4 pontuadas', () => {
		const { selected } = selectMemoriesForPrompt(build(), { currentTurn: 40 });

		const pinnedSelected = selected.filter((m) => m.pinned);
		expect(pinnedSelected).toHaveLength(MAX_PINNED_IN_PROMPT);
		expect(pinnedSelected.map((m) => m.id)).toEqual(['pin-0', 'pin-1', 'pin-2', 'pin-3']);
		expect(selected.filter((m) => !m.pinned)).toHaveLength(4);
	});

	it('as fixadas que não couberam NÃO voltam pela porta do score', () => {
		const { selected } = selectMemoriesForPrompt(build(), { currentTurn: 40 });
		expect(selected.map((m) => m.id)).not.toContain('pin-4');
		expect(selected.map((m) => m.id)).not.toContain('pin-5');
	});

	it('lastAccessTurn das escolhidas — e só delas — vira o turno corrente', () => {
		const before = build();
		const { selected, memories } = selectMemoriesForPrompt(before, { currentTurn: 40 });
		const chosen = new Set(selected.map((m) => m.id));

		for (const memory of memories) {
			if (chosen.has(memory.id)) {
				expect(memory.lastAccessTurn).toBe(40);
			} else {
				expect(memory.lastAccessTurn).toBeLessThan(40);
			}
		}
	});

	it('memórias arquivadas nunca são injetadas', () => {
		const memories = [
			makeMemory({ id: 'live', importance: 5 }),
			makeMemory({ id: 'gone', importance: 10, status: 'archived' }),
		];
		const { selected } = selectMemoriesForPrompt(memories, { currentTurn: 2 });
		expect(selected.map((m) => m.id)).toEqual(['live']);
	});
});

describe('T5.4 — dueTurn vencido vira broken sem o modelo pedir', () => {
	it('turno 21 quebra uma promessa com dueTurn 20', () => {
		const memories = [
			makeMemory({ id: 'p', kind: 'promise', importance: 8, turn: 5, lastAccessTurn: 5, dueTurn: 20, pinned: true }),
		];

		const { memories: next, brokenIds } = expireOverdueMemories(memories, 21);

		expect(brokenIds).toEqual(['p']);
		expect(next[0].status).toBe('broken');
		expect(next[0].importance).toBe(9);
		expect(next[0].pinned).toBe(true);
	});

	it('no turno 20 (o prazo em si) ela ainda está aberta', () => {
		const memories = [makeMemory({ id: 'p', kind: 'promise', dueTurn: 20 })];
		expect(expireOverdueMemories(memories, 20).brokenIds).toEqual([]);
	});

	it('a quebrada continua fixada por 15 turnos e depois solta', () => {
		const memories = breakMemories([makeMemory({ id: 'p', kind: 'promise' })], ['p'], 21);
		expect(memories[0].dueTurn).toBe(36);

		expect(runMemoryMaintenance(memories, 30).memories[0].pinned).toBe(true);
		expect(runMemoryMaintenance(memories, 37).memories[0].pinned).toBe(false);
	});

	it('runMemoryMaintenance devolve os ids quebrados sozinhos para o prompt do turno', () => {
		const memories = [makeMemory({ id: 'p', kind: 'promise', dueTurn: 20 })];
		expect(runMemoryMaintenance(memories, 21).autoBrokenIds).toEqual(['p']);
	});
});

describe('T5.5 — o bloco de histórico encolhe (medido, não presumido)', () => {
	it('8 linhas de memória custam menos que 100 mensagens em JSON', () => {
		const messages = Array.from({ length: 100 }, (_, i) => ({
			id: `msg-${i}`,
			gameId: 'g1',
			senderId: 'GM',
			text: 'Bram cruza a sala e encosta a mão no balcão, medindo você com o olhar antes de falar.',
			type: 'NARRATION',
			timestamp: 1700000000000 + i,
			pageNumber: i + 1,
			voiceTone: 'neutral',
		}));
		const before = JSON.stringify(messages).length;

		const selected = Array.from({ length: 8 }, (_, i) =>
			makeMemory({
				kind: 'promise',
				text: 'Você jurou trazer a insígnia antes do sino da noite.',
				participantIds: ['npc-bram'],
				turn: i + 1,
			})
		);
		const after = buildMemoryBlock(selected, (id) => (id === 'npc-bram' ? 'Bram' : id)).length;

		// Não é uma estimativa: são os dois tamanhos, medidos aqui.
		expect(after).toBeLessThan(before / 10);
	});

	it('a linha tem o formato da spec', () => {
		const memory = makeMemory({
			kind: 'promise',
			turn: 5,
			participantIds: ['npc-bram'],
			text: 'você jurou trazer a insígnia antes do sino da noite',
		});
		expect(formatMemoryLine(memory, (id) => (id === 'npc-bram' ? 'Bram' : id))).toBe(
			'[PROMESSA · t5 · Bram] você jurou trazer a insígnia antes do sino da noite'
		);
	});

	it('sem memória selecionada o bloco é vazio — nada de ruído no prompt', () => {
		expect(buildMemoryBlock([])).toBe('');
	});
});

describe('S5 — emissão, pins e importância', () => {
	it('a importância base sai da tabela e o ajuste do modelo é limitado a ±2', () => {
		const item = createMemoryFromEmission(
			{ kind: 'secret', text: 'x', participantIds: ['a'], keywords: [], importanceAdjust: 9 },
			{ gameId: 'g1', currentTurn: 3, generateId: nextId }
		);
		expect(item.importance).toBe(BASE_IMPORTANCE.secret + 2);
		expect(item.turn).toBe(3);
		expect(item.lastAccessTurn).toBe(3);
		expect(item.status).toBe('open');
	});

	it('keywords são normalizadas e cortadas em 6', () => {
		const item = createMemoryFromEmission(
			{
				kind: 'debt',
				text: 'x',
				participantIds: ['a'],
				keywords: ['UM', 'dois', 'tres', 'quatro', 'cinco', 'seis', 'sete'],
			},
			{ gameId: 'g1', currentTurn: 1, generateId: nextId }
		);
		expect(item.keywords).toEqual(['um', 'dois', 'tres', 'quatro', 'cinco', 'seis']);
	});

	it('promessa, dívida e morte nascem fixadas; descoberta não', () => {
		const pin = (kind: MemoryEmission['kind']) =>
			createMemoryFromEmission(
				{ kind, text: 'x', participantIds: ['a'], keywords: [] },
				{
					gameId: 'g1',
					currentTurn: 1,
					generateId: nextId,
				}
			).pinned;

		expect(pin('promise')).toBe(true);
		expect(pin('debt')).toBe(true);
		expect(pin('death')).toBe(true);
		expect(pin('discovery')).toBe(false);
		expect(pin('refusal')).toBe(false);
	});

	it('resolvida: importance −3, deixa de ser fixada, e NUNCA é apagada', () => {
		const memories = resolveMemories(
			[makeMemory({ id: 'p', kind: 'promise', importance: 8, pinned: true })],
			['p'],
			12
		);
		expect(memories).toHaveLength(1);
		expect(memories[0].status).toBe('resolved');
		expect(memories[0].importance).toBe(5);
		expect(memories[0].pinned).toBe(false);
	});

	it('uma resolvida continua citável — entra no prompt pelo score', () => {
		const memories = resolveMemories(
			[makeMemory({ id: 'p', kind: 'promise', importance: 8, pinned: true })],
			['p'],
			12
		);
		const { selected } = selectMemoriesForPrompt(memories, { currentTurn: 13 });
		expect(selected.map((m) => m.id)).toEqual(['p']);
	});
});

describe('S5 — consolidação e teto de 120', () => {
	it('agrupa por local memórias frias e de baixa importância', () => {
		const memories = [
			makeMemory({ id: 'a', importance: 4, locationId: 'taverna', turn: 1, lastAccessTurn: 1 }),
			makeMemory({ id: 'b', importance: 3, locationId: 'taverna', turn: 2, lastAccessTurn: 2 }),
			makeMemory({ id: 'c', importance: 4, locationId: 'floresta', turn: 3, lastAccessTurn: 3 }),
			makeMemory({ id: 'quente', importance: 4, locationId: 'taverna', turn: 4, lastAccessTurn: 39 }),
			makeMemory({ id: 'importante', importance: 9, locationId: 'taverna', turn: 5, lastAccessTurn: 5 }),
		];

		const result = consolidateMemories(memories, 40, { gameId: 'g1', generateId: nextId });

		expect(result.archivedIds.sort()).toEqual(['a', 'b']);
		expect(result.created).toHaveLength(1);
		expect(result.created[0].kind).toBe('scene_summary');
		expect(result.created[0].importance).toBe(3);
		expect(result.created[0].locationId).toBe('taverna');

		// 'c' está sozinho no seu grupo, 'quente' foi tocado há pouco e 'importante'
		// tem importância alta: nenhum é candidato.
		const byId = new Map(result.memories.map((m) => [m.id, m]));
		expect(byId.get('c')!.status).toBe('open');
		expect(byId.get('quente')!.status).toBe('open');
		expect(byId.get('importante')!.status).toBe('open');
	});

	it('as fontes viram archived mas continuam no banco', () => {
		const memories = [
			makeMemory({ id: 'a', importance: 4, locationId: 'x', lastAccessTurn: 1 }),
			makeMemory({ id: 'b', importance: 4, locationId: 'x', lastAccessTurn: 1 }),
		];
		const result = consolidateMemories(memories, 40, { generateId: nextId });
		expect(result.memories.filter((m) => m.status === 'archived')).toHaveLength(2);
		expect(result.memories).toHaveLength(3);
	});

	it('memórias fixadas nunca são consolidadas', () => {
		const memories = [
			makeMemory({ id: 'a', kind: 'promise', importance: 4, locationId: 'x', lastAccessTurn: 1, pinned: true }),
			makeMemory({ id: 'b', kind: 'debt', importance: 4, locationId: 'x', lastAccessTurn: 1, pinned: true }),
		];
		expect(consolidateMemories(memories, 40, { generateId: nextId }).created).toEqual([]);
	});

	it('o teto de 120 dispara mesmo com as memórias recentes', () => {
		const memories = Array.from({ length: 130 }, (_, i) =>
			makeMemory({ id: `m-${i}`, kind: 'refusal', importance: 4, locationId: 'x', turn: i, lastAccessTurn: i })
		);

		const result = enforceMemoryCap(memories, 130, { gameId: 'g1', generateId: nextId });

		expect(result.archivedIds).toHaveLength(20);
		// As 20 mais frias, não 20 quaisquer.
		expect(result.archivedIds.sort()).toEqual(Array.from({ length: 20 }, (_, i) => `m-${i}`).sort());
		expect(result.memories.filter((m) => m.status !== 'archived')).toHaveLength(111);
	});

	it('abaixo de 120 o teto não faz nada', () => {
		const memories = Array.from({ length: 100 }, (_, i) => makeMemory({ id: `m-${i}` }));
		const result = enforceMemoryCap(memories, 100);
		expect(result.created).toEqual([]);
		expect(result.memories).toBe(memories);
	});

	it('a consolidação periódica roda a cada 20 turnos', () => {
		const memories = [
			makeMemory({ id: 'a', importance: 4, locationId: 'x', lastAccessTurn: 1 }),
			makeMemory({ id: 'b', importance: 4, locationId: 'x', lastAccessTurn: 1 }),
		];
		expect(runMemoryMaintenance(memories, 39, { generateId: nextId }).consolidated).toHaveLength(0);
		expect(runMemoryMaintenance(memories, 40, { generateId: nextId }).consolidated).toHaveLength(1);
	});
});

describe('S5 — relevância determinística, sem embeddings', () => {
	it('sobreposição de participantes pesa 0.5', () => {
		const memory = makeMemory({ participantIds: ['a', 'b'] });
		expect(relevance(memory, { currentTurn: 1, onStageIds: ['a', 'b'] })).toBeCloseTo(0.5, 6);
		expect(relevance(memory, { currentTurn: 1, onStageIds: ['a'] })).toBeCloseTo(0.25, 6);
		expect(relevance(memory, { currentTurn: 1, onStageIds: ['z'] })).toBeCloseTo(0, 6);
	});

	it('palavras-chave pesam 0.3 e ignoram acento e caixa', () => {
		const memory = makeMemory({ keywords: ['insignia', 'sino'] });
		expect(relevance(memory, { currentTurn: 1, turnKeywords: ['INSÍGNIA', 'Sino'] })).toBeCloseTo(0.3, 6);
	});

	it('mesmo local pesa 0.2', () => {
		const memory = makeMemory({ locationId: 'taverna' });
		expect(relevance(memory, { currentTurn: 1, currentLocationId: 'taverna' })).toBeCloseTo(0.2, 6);
		expect(relevance(memory, { currentTurn: 1, currentLocationId: 'floresta' })).toBeCloseTo(0, 6);
	});

	it('a mesma entrada dá sempre a mesma saída', () => {
		const memory = makeMemory({ participantIds: ['a'], keywords: ['x'], locationId: 'l' });
		const context = { currentTurn: 9, onStageIds: ['a'], turnKeywords: ['x'], currentLocationId: 'l' };
		expect(score(memory, context)).toBe(score(memory, context));
	});
});
