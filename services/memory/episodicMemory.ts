/**
 * @fileoverview S5 — ciclo de vida da memória episódica.
 *
 * Divisão de trabalho, e ela é rígida: o MODELO emite fatos (`MemoryEmission`, no
 * máximo 2 por turno) e nada mais. O MOTOR — este módulo — atribui id, importância
 * final, `lastAccessTurn`, `pinned`, faz a pontuação, escolhe o que injetar, vence
 * prazos, resolve, quebra e consolida. Nenhuma função aqui chama LLM.
 *
 * Tudo é puro: recebe o array de memórias, devolve um array NOVO. Isso é o que
 * permite testar T5.1–T5.5 sem banco, sem React e sem rede.
 *
 * @module services/memory/episodicMemory
 */

import { MemoryEmission, MemoryItem, MemoryKind, MemoryStatus } from '../../types';
import { RetrievalContext, score } from './relevance';

/** Importância base por tipo. Tabela de S5.2; o modelo ajusta ±2 sobre ela. */
export const BASE_IMPORTANCE: Record<MemoryKind, number> = {
	betrayal: 9,
	death: 9,
	promise: 8,
	debt: 8,
	secret: 7,
	wound: 6,
	bargain: 6,
	discovery: 5,
	refusal: 4,
	scene_summary: 3,
};

/** Teto de emissão por turno. É o que impede o índice de virar um segundo log. */
export const MAX_EMISSIONS_PER_TURN = 2;
/** Quantas memórias entram no prompt por turno, somando fixadas e pontuadas. */
export const MEMORIES_PER_PROMPT = 8;
/** Teto de memórias FIXADAS dentro dessas 8. */
export const MAX_PINNED_IN_PROMPT = 4;
/** ≤ 6 palavras-chave por memória. */
export const MAX_KEYWORDS = 6;
/** Ajuste máximo de importância que o modelo pode pedir. */
export const MAX_IMPORTANCE_ADJUST = 2;
/** Teto absoluto de memórias vivas por jogo. */
export const MAX_MEMORIES_PER_GAME = 120;
/** A consolidação roda a cada N turnos. */
export const CONSOLIDATION_INTERVAL_TURNS = 20;
/** Idade mínima, em turnos sem acesso, para ser candidata à consolidação. */
export const CONSOLIDATION_AGE_TURNS = 20;
/** Importância máxima de uma candidata à consolidação. */
export const CONSOLIDATION_IMPORTANCE_CEILING = 4;
/** Quantas memórias são colapsadas quando o teto de 120 estoura. */
export const CONSOLIDATION_BATCH = 20;
/** Por quantos turnos uma promessa QUEBRADA continua fixada. */
export const BROKEN_PIN_TURNS = 15;

const clampImportance = (value: number): number => Math.min(10, Math.max(1, Math.round(value)));

const uniq = (values: string[]): string[] => Array.from(new Set(values.filter(Boolean)));

const newId = (): string =>
	typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
		? crypto.randomUUID()
		: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

/** Contexto de escrita: o que o motor sabe no fim do turno. */
export interface EmissionContext {
	gameId: string;
	currentTurn: number;
	locationId?: string;
	/** Gerador de id injetável — os testes precisam de ids estáveis. */
	generateId?: () => string;
}

/**
 * `pinned` é DERIVADO, nunca vem do modelo.
 *
 * - toda `promise` e toda `debt` com `status: 'open'`;
 * - toda `death` (o jogador não esquece quem morreu);
 * - uma promessa `broken` continua fixada por mais `BROKEN_PIN_TURNS` turnos.
 *
 * O prazo do pin de uma memória quebrada mora em `dueTurn`. `types.ts` está
 * congelado e não tem campo para isso, e a semântica não briga: `dueTurn` é "o
 * turno em que o motor precisa olhar para esta memória de novo" — prazo enquanto
 * `open`, expiração do pin depois de `broken`. `expireOverdueMemories` só age
 * sobre `status === 'open'`, então os dois usos nunca se cruzam.
 */
export const computePinned = (memory: MemoryItem, currentTurn: number): boolean => {
	if (memory.status === 'archived') return false;
	if (memory.status === 'broken') {
		return typeof memory.dueTurn === 'number' ? currentTurn <= memory.dueTurn : false;
	}
	if (memory.status === 'resolved') return false;
	if (memory.kind === 'promise' || memory.kind === 'debt') return true;
	if (memory.kind === 'death') return true;
	return false;
};

/** Converte uma emissão do modelo num `MemoryItem` completo. */
export function createMemoryFromEmission(emission: MemoryEmission, context: EmissionContext): MemoryItem {
	const adjust = Math.max(
		-MAX_IMPORTANCE_ADJUST,
		Math.min(MAX_IMPORTANCE_ADJUST, Number(emission.importanceAdjust) || 0)
	);

	const item: MemoryItem = {
		id: (context.generateId || newId)(),
		gameId: context.gameId,
		kind: emission.kind,
		text: (emission.text || '').trim(),
		participantIds: uniq(emission.participantIds || []),
		locationId: context.locationId,
		keywords: uniq((emission.keywords || []).map((k) => (k || '').trim().toLowerCase())).slice(0, MAX_KEYWORDS),
		importance: clampImportance(BASE_IMPORTANCE[emission.kind] + adjust),
		turn: context.currentTurn,
		lastAccessTurn: context.currentTurn,
		status: 'open',
		pinned: false,
		dueTurn: typeof emission.dueTurn === 'number' ? emission.dueTurn : undefined,
	};

	item.pinned = computePinned(item, context.currentTurn);
	return item;
}

/**
 * Aplica o teto de 2 emissões por turno e grava as sobreviventes.
 *
 * Se o modelo propuser mais, ganham as de maior importância — desempate pela ordem
 * em que ele emitiu, para o resultado ser determinístico.
 */
export function ingestEmissions(
	memories: MemoryItem[],
	emissions: MemoryEmission[] | undefined,
	context: EmissionContext
): { memories: MemoryItem[]; created: MemoryItem[] } {
	const list = Array.isArray(emissions) ? emissions.filter((e) => e && e.kind && e.text) : [];
	if (list.length === 0) {
		return { memories, created: [] };
	}

	const ranked = list
		.map((emission, index) => ({ emission, index }))
		.sort((a, b) => {
			const importanceA = BASE_IMPORTANCE[a.emission.kind] ?? 0;
			const importanceB = BASE_IMPORTANCE[b.emission.kind] ?? 0;
			return importanceB - importanceA || a.index - b.index;
		})
		.slice(0, MAX_EMISSIONS_PER_TURN)
		.sort((a, b) => a.index - b.index);

	const created = ranked.map(({ emission }) => createMemoryFromEmission(emission, context));
	return { memories: [...memories, ...created], created };
}

const patch = (memories: MemoryItem[], ids: string[], fn: (m: MemoryItem) => MemoryItem): MemoryItem[] => {
	const target = new Set(ids || []);
	if (target.size === 0) return memories;
	return memories.map((memory) => (target.has(memory.id) ? fn(memory) : memory));
};

/**
 * Promessa cumprida, dívida paga: `importance -= 3`, deixa de ser fixada,
 * **nunca é apagada** — o jogador cumpriu a palavra e isso precisa ser citável.
 */
export function resolveMemories(memories: MemoryItem[], ids: string[], currentTurn: number): MemoryItem[] {
	return patch(memories, ids, (memory) => ({
		...memory,
		status: 'resolved' as MemoryStatus,
		importance: clampImportance(memory.importance - 3),
		pinned: false,
		lastAccessTurn: currentTurn,
		dueTurn: undefined,
	}));
}

/**
 * Promessa quebrada: `importance += 1` e continua fixada por mais 15 turnos.
 * Quem emite o `BondEvent: broke_promise` (S6) é o motor de S6, com estes ids.
 */
export function breakMemories(memories: MemoryItem[], ids: string[], currentTurn: number): MemoryItem[] {
	return patch(memories, ids, (memory) => ({
		...memory,
		status: 'broken' as MemoryStatus,
		importance: clampImportance(memory.importance + 1),
		pinned: true,
		lastAccessTurn: currentTurn,
		dueTurn: currentTurn + BROKEN_PIN_TURNS,
	}));
}

/**
 * T5.4 — promessa com prazo vencido vira `broken` SEM o modelo pedir.
 *
 * Devolve os ids quebrados para que o chamador injete o fato no prompt do turno e
 * emita o `BondEvent` correspondente.
 */
export function expireOverdueMemories(
	memories: MemoryItem[],
	currentTurn: number
): { memories: MemoryItem[]; brokenIds: string[] } {
	const brokenIds = memories
		.filter((m) => m.status === 'open' && typeof m.dueTurn === 'number' && currentTurn > m.dueTurn)
		.map((m) => m.id);

	if (brokenIds.length === 0) {
		return { memories, brokenIds };
	}

	return { memories: breakMemories(memories, brokenIds, currentTurn), brokenIds };
}

/** Recalcula `pinned` de todas as memórias para o turno corrente. */
export function refreshPins(memories: MemoryItem[], currentTurn: number): MemoryItem[] {
	return memories.map((memory) => {
		const pinned = computePinned(memory, currentTurn);
		return pinned === memory.pinned ? memory : { ...memory, pinned };
	});
}

/** O que a seleção devolve: as escolhidas e o array com `lastAccessTurn` atualizado. */
export interface SelectionResult {
	selected: MemoryItem[];
	memories: MemoryItem[];
}

/**
 * Escolhe as 8 memórias do turno: até 4 fixadas + o resto pelas maiores pontuações.
 *
 * Regras que valem a pena ler antes de mexer:
 * - o teto de 4 fixadas é um TETO, não uma cota: fixadas que não couberem NÃO
 *   voltam pela porta da pontuação, senão o teto não teria efeito (T5.3 exige
 *   exatamente 4 + 4, nunca 6 + 8);
 * - entre fixadas, ganham as MAIS ANTIGAS — uma dívida velha incomoda mais que uma
 *   nova;
 * - `archived` nunca é injetada (já foi colapsada numa `scene_summary`);
 * - `lastAccessTurn` das ESCOLHIDAS vira o turno corrente. É o que faz a história
 *   que continua sendo tocada ficar quente e o resto esfriar sozinho.
 */
export function selectMemoriesForPrompt(
	memories: MemoryItem[],
	context: RetrievalContext,
	limit: number = MEMORIES_PER_PROMPT
): SelectionResult {
	const eligible = memories.filter((m) => m.status !== 'archived');
	if (eligible.length === 0 || limit <= 0) {
		return { selected: [], memories };
	}

	const pinnedFirst = eligible
		.filter((m) => m.pinned)
		.sort((a, b) => a.turn - b.turn || a.id.localeCompare(b.id))
		.slice(0, Math.min(MAX_PINNED_IN_PROMPT, limit));

	const chosen = new Set(pinnedFirst.map((m) => m.id));
	const remaining = limit - pinnedFirst.length;

	const scored =
		remaining > 0
			? eligible
					.filter((m) => !m.pinned)
					.map((memory) => ({ memory, value: score(memory, context) }))
					.sort((a, b) => b.value - a.value || a.memory.turn - b.memory.turn || a.memory.id.localeCompare(b.memory.id))
					.slice(0, remaining)
					.map((entry) => entry.memory)
			: [];

	scored.forEach((m) => chosen.add(m.id));

	// Ordem de apresentação: cronológica. O Mestre lê a história, não um ranking.
	const selected = eligible.filter((m) => chosen.has(m.id)).sort((a, b) => a.turn - b.turn || a.id.localeCompare(b.id));

	const touched = memories.map((memory) =>
		chosen.has(memory.id) && memory.lastAccessTurn !== context.currentTurn
			? { ...memory, lastAccessTurn: context.currentTurn }
			: memory
	);

	return { selected, memories: touched };
}

/** Uma consolidação: as fontes arquivadas e o resumo que as substitui. */
export interface ConsolidationResult {
	memories: MemoryItem[];
	created: MemoryItem[];
	archivedIds: string[];
}

const isConsolidationCandidate = (memory: MemoryItem, currentTurn: number, ignoreAge: boolean): boolean =>
	memory.status !== 'archived' &&
	memory.kind !== 'scene_summary' &&
	!memory.pinned &&
	memory.importance <= CONSOLIDATION_IMPORTANCE_CEILING &&
	(ignoreAge || currentTurn - memory.lastAccessTurn > CONSOLIDATION_AGE_TURNS);

/** A consolidação periódica roda a cada 20 turnos. */
export const shouldConsolidate = (currentTurn: number): boolean =>
	currentTurn > 0 && currentTurn % CONSOLIDATION_INTERVAL_TURNS === 0;

/**
 * Agrupa candidatas por `locationId` e colapsa cada grupo numa `scene_summary`.
 *
 * A consolidação roda dentro da chamada de `updateHeavyContext` que já existe:
 * zero chamada nova de LLM. As fontes viram `archived` — permanecem no banco, só
 * param de ser injetadas.
 */
export function consolidateMemories(
	memories: MemoryItem[],
	currentTurn: number,
	options: { gameId?: string; generateId?: () => string; candidateIds?: string[]; ignoreAge?: boolean } = {}
): ConsolidationResult {
	const allowed = options.candidateIds ? new Set(options.candidateIds) : undefined;
	const candidates = memories.filter(
		(m) => isConsolidationCandidate(m, currentTurn, options.ignoreAge === true) && (!allowed || allowed.has(m.id))
	);

	if (candidates.length < 2) {
		return { memories, created: [], archivedIds: [] };
	}

	const groups = new Map<string, MemoryItem[]>();
	candidates.forEach((memory) => {
		const key = memory.locationId || '';
		const group = groups.get(key);
		if (group) group.push(memory);
		else groups.set(key, [memory]);
	});

	const created: MemoryItem[] = [];
	const archivedIds = new Set<string>();
	const generate = options.generateId || newId;

	groups.forEach((group, locationId) => {
		if (group.length < 2) return;

		const sorted = [...group].sort((a, b) => a.turn - b.turn || a.id.localeCompare(b.id));
		const summary: MemoryItem = {
			id: generate(),
			gameId: options.gameId || sorted[0].gameId,
			kind: 'scene_summary',
			text: sorted.map((m) => m.text).join(' '),
			participantIds: uniq(sorted.flatMap((m) => m.participantIds)),
			locationId: locationId || undefined,
			keywords: uniq(sorted.flatMap((m) => m.keywords)).slice(0, MAX_KEYWORDS),
			importance: BASE_IMPORTANCE.scene_summary,
			turn: sorted[0].turn,
			lastAccessTurn: currentTurn,
			status: 'open',
			pinned: false,
		};

		created.push(summary);
		sorted.forEach((m) => archivedIds.add(m.id));
	});

	if (created.length === 0) {
		return { memories, created: [], archivedIds: [] };
	}

	const next = memories.map((memory) =>
		archivedIds.has(memory.id) ? { ...memory, status: 'archived' as MemoryStatus, pinned: false } : memory
	);

	return { memories: [...next, ...created], created, archivedIds: Array.from(archivedIds) };
}

/**
 * Teto absoluto de 120 memórias VIVAS. Ao estourar, colapsa as 20 mais frias de
 * baixa importância — e nunca apaga nada.
 *
 * `consolidateMemories` só colapsa grupos com 2+ memórias do mesmo local. Isso é
 * certo para a consolidação periódica, mas deixava o teto absoluto sem efeito
 * numa campanha que viaja: com as 20 mais frias em 20 locais diferentes nenhum
 * grupo se forma, `archivedIds` voltava vazio e as vivas continuavam crescendo.
 * Como o teto é rígido (spec, "teto absoluto: 120 memórias por jogo"), as
 * candidatas que não formam grupo são arquivadas sem resumo — elas continuam no
 * save, só param de ser injetadas. Fixadas e importância alta seguem intocadas.
 */
export function enforceMemoryCap(
	memories: MemoryItem[],
	currentTurn: number,
	options: { gameId?: string; generateId?: () => string } = {}
): ConsolidationResult {
	const live = memories.filter((m) => m.status !== 'archived');
	if (live.length <= MAX_MEMORIES_PER_GAME) {
		return { memories, created: [], archivedIds: [] };
	}

	const coldest = live
		.filter((m) => !m.pinned && m.kind !== 'scene_summary' && m.importance <= CONSOLIDATION_IMPORTANCE_CEILING)
		.sort((a, b) => a.lastAccessTurn - b.lastAccessTurn || a.turn - b.turn || a.id.localeCompare(b.id))
		.slice(0, CONSOLIDATION_BATCH)
		.map((m) => m.id);

	if (coldest.length === 0) {
		return { memories, created: [], archivedIds: [] };
	}

	// `ignoreAge` é deliberado: o teto de 120 é rígido e precisa ceder mesmo numa
	// campanha que produziu 120 memórias em 30 turnos. As candidatas continuam
	// sendo só as frias e de baixa importância — o que muda é a exigência de idade.
	const consolidated = consolidateMemories(memories, currentTurn, {
		gameId: options.gameId,
		generateId: options.generateId,
		candidateIds: coldest,
		ignoreAge: true,
	});

	const collapsed = new Set(consolidated.archivedIds);
	const withoutGroup = coldest.filter((id) => !collapsed.has(id));
	if (withoutGroup.length === 0) {
		return consolidated;
	}

	const orphanIds = new Set(withoutGroup);
	const next = consolidated.memories.map((memory) =>
		orphanIds.has(memory.id) ? { ...memory, status: 'archived' as MemoryStatus, pinned: false } : memory
	);

	return {
		memories: next,
		created: consolidated.created,
		archivedIds: [...consolidated.archivedIds, ...withoutGroup],
	};
}

/** O relatório de uma manutenção completa de turno. */
export interface MaintenanceResult {
	memories: MemoryItem[];
	/** Promessas que venceram sozinhas neste turno — injete-as no prompt. */
	autoBrokenIds: string[];
	/** Resumos criados pela consolidação. */
	consolidated: MemoryItem[];
}

/**
 * A manutenção de um turno, na ordem que importa:
 * vencer prazos → recalcular pins → consolidar (periódica e por teto).
 *
 * Chamar isto uma vez por turno é tudo o que o motor precisa fazer com S5 fora da
 * seleção pré-prompt.
 */
export function runMemoryMaintenance(
	memories: MemoryItem[],
	currentTurn: number,
	options: { gameId?: string; generateId?: () => string; force?: boolean } = {}
): MaintenanceResult {
	const expired = expireOverdueMemories(memories, currentTurn);
	let next = refreshPins(expired.memories, currentTurn);
	const consolidated: MemoryItem[] = [];

	if (options.force || shouldConsolidate(currentTurn)) {
		const result = consolidateMemories(next, currentTurn, options);
		next = result.memories;
		consolidated.push(...result.created);
	}

	const capped = enforceMemoryCap(next, currentTurn, options);
	next = capped.memories;
	consolidated.push(...capped.created);

	return { memories: next, autoBrokenIds: expired.brokenIds, consolidated };
}
