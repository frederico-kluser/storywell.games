/**
 * @fileoverview Os seis micro-blocos de resultado já RESOLVIDO pelo motor.
 *
 * Regra zero do projeto: o modelo de prosa NARRA um grau que não escolheu. Estes
 * blocos existem para que o LFM3-1.7B não precise inferir o que "sucesso com custo"
 * ou "falha para frente" significam — o conteúdo normativo de cada grau está em
 * `docs/rpg-design-guidelines.md` §3.3 e chega aqui em três linhas imperativas.
 *
 * Cada bloco é injetado no prompt de prosa do GM e no de reparo de grau. Nenhum
 * deles contém número de regra, porcentagem ou decisão: quem sorteou o grau foi o
 * motor, e a ficção só precisa mostrar o que ele já decidiu.
 *
 * @module services/offline/prompts/outcome
 */

import type { OutcomeDegree } from '../../../types';
import type { OutcomeBlockId } from '../contracts';

/** Conteúdo obrigatório de cada grau. Três linhas, imperativas, sem números. */
export const OUTCOME_BLOCKS: Record<OutcomeBlockId, string> = {
	OUTCOME_CRITICAL_FAILURE: [
		'Show the action backfiring with one lasting, named consequence.',
		'Make it physical and immediate: something breaks, is dropped, or is left behind.',
		'End on the new danger this created, not on the player being incompetent.',
	].join('\n'),
	OUTCOME_FAILURE_FORWARD: [
		'Show the method failing, then show the world moving on without it.',
		'Worsen the situation in one new, concrete way: ground lost, a resource spent, an alarm raised.',
		'Point at the route that just opened, and make it expensive.',
	].join('\n'),
	OUTCOME_PARTIAL: [
		'Show real progress that stops short of the goal.',
		'Change the situation so the same approach is no longer enough.',
		'Close by naming, concretely, what is still missing.',
	].join('\n'),
	OUTCOME_SUCCESS_AT_COST: [
		'Show the objective achieved without any ambiguity — it worked.',
		'Then show the price taken at once: a wound, a spent resource, a broken promise, lost ground.',
		'Final sentence: name the concrete gain and the concrete cost together.',
	].join('\n'),
	OUTCOME_SUCCESS: [
		'Show the objective achieved exactly as the player intended.',
		'State the new situation cleanly in one or two sentences.',
		'Stop there: no extra bonus, no hidden cost, no new complication.',
	].join('\n'),
	OUTCOME_CRITICAL_SUCCESS: [
		'Show the objective achieved cleanly and completely.',
		'Add one concrete bonus that changes the state: an item, an ally, a truth, better ground.',
		'End on the advantage the player now holds.',
	].join('\n'),
};

/** Grau sorteado pelo motor → bloco que o prompt deve narrar. */
export const OUTCOME_BLOCK_BY_DEGREE: Record<OutcomeDegree, OutcomeBlockId> = {
	critical_success: 'OUTCOME_CRITICAL_SUCCESS',
	success: 'OUTCOME_SUCCESS',
	success_at_cost: 'OUTCOME_SUCCESS_AT_COST',
	partial: 'OUTCOME_PARTIAL',
	failure_forward: 'OUTCOME_FAILURE_FORWARD',
	critical_failure: 'OUTCOME_CRITICAL_FAILURE',
};

/**
 * Texto do bloco para um grau já resolvido.
 *
 * Devolve `''` quando não há grau (turno de abertura, descrição pura, reparo sem
 * grau informado): quem chama decide o que dizer no lugar, mas nunca deve inventar
 * um resultado.
 */
export function outcomeBlockFor(degree?: OutcomeDegree): string {
	return degree ? OUTCOME_BLOCKS[OUTCOME_BLOCK_BY_DEGREE[degree]] : '';
}
