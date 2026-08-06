/**
 * @fileoverview S7 — renderização do bloco `<revisit>`.
 *
 * Injetado SOMENTE quando `visitCount >= 1`. Diz exatamente três coisas: você já
 * esteve aqui, foi assim, e você fez isto.
 *
 * @module services/scenes/format
 */

import { Character, LocationSnapshot } from '../../types';
import { DriftResult } from './locationSnapshot';

const nameOf = (characters: Record<string, Character> | undefined, id: string): string => characters?.[id]?.name || id;

/**
 * Monta o bloco `<revisit>`. Devolve string vazia numa primeira visita
 * (`visitCount < 1`), que é quando o caminho normal de geração deve rodar.
 */
export function buildRevisitBlock(
	drift: DriftResult,
	characters?: Record<string, Character>,
	elementLabel?: (elementId: string) => string
): string {
	const snapshot: LocationSnapshot = drift.snapshot;
	if ((snapshot.visitCount ?? 0) < 1) return '';

	const marks = (snapshot.playerChanges || []).join('; ');

	const state = (snapshot.elements || [])
		.map((element) => {
			const label = elementLabel ? elementLabel(element.id) : element.name;
			const elementState = snapshot.elementStates?.[element.id] || 'intact';
			return `[${element.symbol}] ${label} — ${elementState}`;
		})
		.join('\n');

	const who = (snapshot.npcPlacements || [])
		.map((placement) => {
			const name = nameOf(characters, placement.characterId);
			return placement.gone ? `${name} (gone — ${placement.whereNext || 'unknown'})` : name;
		})
		.join(', ');

	const lines = [
		'<revisit>',
		`You have been here ${snapshot.visitCount} times. Last visit: turn ${snapshot.lastVisitTurn} (${drift.elapsed} turns ago).`,
		'',
		'CANON — do not contradict, do not re-describe at length:',
		snapshot.canonicalDescription || '(no canon recorded)',
	];

	if (marks) {
		lines.push('', 'YOUR MARKS — things the player did to this place, still true:', marks);
	}

	if (state) {
		lines.push('', 'STATE:', state);
	}

	lines.push(
		'',
		`WHO WAS HERE: ${who || '(nobody)'}`,
		`LIGHT: ${snapshot.timeOfDay}   MOOD: ${snapshot.danger}`,
		`DRIFT ALLOWANCE: ${drift.driftSlots} new fact(s), of type: ${drift.allowedDriftTypes.join(' | ') || 'none'}`,
		'',
		'## THE RULE FOR RE-ENTRY',
		'Open with ONE sentence that names a MARK or a CHANGE. Never re-describe the room.',
		'  WRONG: "The tavern is warm and low-ceilinged, smelling of ale and woodsmoke..."',
		'  RIGHT: "The back door you broke is still hanging by one hinge, and someone has nailed a',
		'          notice to it."',
		'</revisit>'
	);

	return lines.join('\n');
}
