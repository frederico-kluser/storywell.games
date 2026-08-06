/**
 * @fileoverview S5 — pontuação de recuperação de memória episódica.
 *
 * Modelada em *Generative Agents* (Park et al., arXiv:2304.03442): cada memória é
 * pontuada por **recência × importância × relevância**, com os três termos
 * normalizados e somados com peso 1.
 *
 * **Não há embeddings, de propósito.** O projeto não faz nenhuma chamada de
 * embedding e acrescentar uma seria a 7ª chamada de LLM por turno. A substituição é
 * sobreposição determinística de participantes e palavras-chave: offline, estável
 * entre execuções e de custo zero. Trocar por embeddings depois altera APENAS
 * `relevance()` — nada mais neste módulo depende de como a relevância é obtida.
 *
 * @module services/memory/relevance
 */

import { MemoryItem } from '../../types';

/**
 * Fator de decaimento por TURNO (o paper usa 0.995 por hora de relógio).
 *
 * Aqui um turno é uma batida de cena, não uma hora. Com 0.98, `0.98^35 ≈ 0.49`:
 * uma memória cai à metade em ~35 turnos, que é a ordem de grandeza de uma
 * campanha curta.
 */
export const RECENCY_DECAY_PER_TURN = 0.98;

/** Peso da sobreposição de participantes — o eixo de recuperação mais forte. */
export const WEIGHT_PARTICIPANTS = 0.5;
/** Peso da sobreposição de palavras-chave. */
export const WEIGHT_KEYWORDS = 0.3;
/** Peso de "esta memória aconteceu aqui". */
export const WEIGHT_LOCATION = 0.2;

/** O contexto do turno contra o qual as memórias são pontuadas. */
export interface RetrievalContext {
	/** Turno corrente. É contra ele que `lastAccessTurn` decai. */
	currentTurn: number;
	/** Quem está em cena agora (inclui o jogador). */
	onStageIds?: string[];
	/** Palavras-chave do turno — do que o jogador acabou de fazer/dizer. */
	turnKeywords?: string[];
	/** Onde a cena está acontecendo. */
	currentLocationId?: string;
}

/**
 * Normaliza um termo para comparação: minúsculas, sem acento, sem pontuação.
 * As palavras-chave são emitidas pelo modelo e chegam sujas com frequência.
 */
export const normalizeKeyword = (raw: string): string =>
	(raw || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '')
		.trim();

const normalizedSet = (values: string[] | undefined): Set<string> => {
	const set = new Set<string>();
	(values || []).forEach((value) => {
		const normalized = normalizeKeyword(value);
		if (normalized) set.add(normalized);
	});
	return set;
};

const overlap = (memberValues: string[] | undefined, contextSet: Set<string>, normalize: boolean): number => {
	const members = memberValues || [];
	if (members.length === 0 || contextSet.size === 0) return 0;

	let hits = 0;
	const seen = new Set<string>();
	for (const raw of members) {
		const key = normalize ? normalizeKeyword(raw) : raw;
		if (!key || seen.has(key)) continue;
		seen.add(key);
		if (contextSet.has(key)) hits += 1;
	}

	return hits / Math.max(1, seen.size);
};

/** `0.98 ^ (turnoAtual − lastAccessTurn)`. Decai o ÚLTIMO ACESSO, não a criação. */
export const recency = (memory: MemoryItem, currentTurn: number): number => {
	const age = Math.max(0, currentTurn - (memory.lastAccessTurn ?? memory.turn ?? 0));
	return Math.pow(RECENCY_DECAY_PER_TURN, age);
};

/** `importance / 10`, com a importância presa na faixa 1..10. */
export const importanceScore = (memory: MemoryItem): number => {
	const raw = Number.isFinite(memory.importance) ? memory.importance : 0;
	return Math.min(10, Math.max(0, raw)) / 10;
};

/**
 * `0.5 * participantOverlap + 0.3 * keywordOverlap + 0.2 * (mesmo local ? 1 : 0)`.
 *
 * É a ÚNICA função a trocar se um dia entrarem embeddings.
 */
export const relevance = (memory: MemoryItem, context: RetrievalContext): number => {
	const stage = new Set(context.onStageIds || []);
	const keywords = normalizedSet(context.turnKeywords);

	const participantOverlap = overlap(memory.participantIds, stage, false);
	const keywordOverlap = overlap(memory.keywords, keywords, true);
	const locationMatch =
		context.currentLocationId && memory.locationId && memory.locationId === context.currentLocationId ? 1 : 0;

	return WEIGHT_PARTICIPANTS * participantOverlap + WEIGHT_KEYWORDS * keywordOverlap + WEIGHT_LOCATION * locationMatch;
};

/** `score = recency + importance + relevance` (α = 1 nos três, como no paper). */
export const score = (memory: MemoryItem, context: RetrievalContext): number =>
	recency(memory, context.currentTurn) + importanceScore(memory) + relevance(memory, context);
