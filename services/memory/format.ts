/**
 * @fileoverview S5 — renderização do bloco `<memory>` do prompt.
 *
 * Uma memória vale ~30 tokens nesta forma. O mesmo fato como objeto JSON custa
 * 4-5 vezes isso, e o excedente é `id`, `gameId` e `lastAccessTurn` — campos que o
 * modelo não pode usar para nada.
 *
 * @module services/memory/format
 */

import { MemoryItem, MemoryKind } from '../../types';

/** Rótulo de cada tipo dentro do colchete. Em PT porque é o idioma do jogo. */
export const MEMORY_LABEL: Record<MemoryKind, string> = {
	promise: 'PROMESSA',
	debt: 'DÍVIDA',
	secret: 'SEGREDO',
	betrayal: 'TRAIÇÃO',
	wound: 'FERIDA',
	death: 'MORTE',
	bargain: 'BARGANHA',
	discovery: 'DESCOBERTA',
	refusal: 'RECUSA',
	scene_summary: 'RESUMO',
};

/** Resolve o nome exibível de um participante a partir do id. */
export type ParticipantNameResolver = (characterId: string) => string;

const defaultResolver: ParticipantNameResolver = (id) => id;

/** `[PROMESSA · t5 · Bram] você jurou trazer a insígnia antes do sino da noite` */
export function formatMemoryLine(memory: MemoryItem, resolveName: ParticipantNameResolver = defaultResolver): string {
	const who = (memory.participantIds || [])
		.map((id) => resolveName(id))
		.filter(Boolean)
		.join(', ');
	const head = [MEMORY_LABEL[memory.kind] || memory.kind, `t${memory.turn}`, who].filter(Boolean).join(' · ');
	const overdue = memory.status === 'broken' ? ' (QUEBRADA)' : '';
	return `[${head}]${overdue} ${memory.text}`.trim();
}

/**
 * Monta o bloco `<memory>` inteiro. Devolve string vazia quando não há memória —
 * um bloco vazio no prompt é ruído puro.
 */
export function buildMemoryBlock(
	selected: MemoryItem[],
	resolveName: ParticipantNameResolver = defaultResolver
): string {
	if (!Array.isArray(selected) || selected.length === 0) return '';

	const lines = selected.map((memory) => formatMemoryLine(memory, resolveName)).join('\n');

	return [
		'<memory>',
		'# What This Story Already Established',
		'These are FACTS. You may not contradict them. When one of them touches what is happening',
		'now, USE IT — by name, in the fiction, not as a summary.',
		'',
		lines,
		'',
		'## Rules',
		'- A promise made at turn 5 is still owed at turn 40. Nobody forgets a debt because time passed.',
		'- If a memory above is marked PROMESSA or DÍVIDA and its holder is on stage, they may bring it',
		'  up. If it is overdue, they DO bring it up.',
		'- Do not restate a memory as exposition. Let a character act on it.',
		'</memory>',
	].join('\n');
}
