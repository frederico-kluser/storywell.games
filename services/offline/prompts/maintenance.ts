/**
 * @fileoverview Os 4 micro-prompts de manutenção de estado do modo offline.
 *
 * São funções de transformação, não de narração: recebem matéria-prima no
 * `payload` e devolvem JSON ESTRITO. Temperatura baixíssima (0.1) porque aqui
 * criatividade é defeito — o motor valida e aplica o resultado no save. Nenhum
 * prompt inventa id, número ou nome que não esteja no payload; sem payload, a
 * saída é a forma vazia e válida mostrada no exemplo.
 *
 * @module services/offline/prompts/maintenance
 */

import type { MaintenancePromptId, PromptBuildInput, PromptDefinition } from '../contracts';
import { LANGUAGE_NAME } from './context';

/** Persona estável do mantenedor de estado (prefixo de KV cache). */
const MAINTENANCE_PERSONA = [
	'You are a deterministic state-maintenance function for a text RPG engine.',
	'You transform raw material into STRICT JSON and nothing else.',
	'You never invent facts, names, ids or numbers that are not in the payload.',
	'When the payload is missing or empty, you return the empty-but-valid shape requested.',
].join('\n');

/** Payload grande é truncado pelo motor; o prompt tem teto de tokens. */
const MAX_PAYLOAD_CHARS = 6000;

/** Serializa a matéria-prima como dado; sem payload, avisa para usar a forma vazia. */
function formatPayload(payload?: Record<string, unknown>): string {
	if (!payload || Object.keys(payload).length === 0) {
		return 'MISSING — no payload was provided. Return the empty-but-valid shape shown below.';
	}

	const serialized = JSON.stringify(payload);
	return serialized.length > MAX_PAYLOAD_CHARS
		? `${serialized.slice(0, MAX_PAYLOAD_CHARS)}\n[truncated by the engine — use only what is readable above]`
		: serialized;
}

interface MaintenanceModeSpec {
	id: MaintenancePromptId;
	/** Regras da tarefa; entram no `system` depois da persona. */
	rules: string;
	/** Contrato de saída (JSON). */
	schema: string;
	/** Regras de campo da saída. */
	fieldRules: string;
	/** Forma vazia e válida, usada quando falta payload. */
	emptyExample: string;
	maxTokens: number;
}

function buildMaintenancePrompt(spec: MaintenanceModeSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = [
		'[RAW MATERIAL — payload from the engine]',
		formatPayload(input.payload),
		'',
		'[OUTPUT — STRICT JSON ONLY]',
		spec.schema,
		'',
		'[FIELD RULES]',
		spec.fieldRules,
		'',
		'[EMPTY-BUT-VALID EXAMPLE — use exactly this when the payload line says MISSING]',
		spec.emptyExample,
		'',
		`Text values in ${LANGUAGE_NAME[input.context.language]}; keys and enum values exactly as shown above.`,
		'No markdown, no commentary, no code fences.',
	];

	return {
		system: `${MAINTENANCE_PERSONA}\n\n${spec.rules}`,
		user: blocks.join('\n'),
	};
}

function maintenanceDefinition(spec: MaintenanceModeSpec): PromptDefinition {
	return {
		id: spec.id,
		family: 'maintenance',
		targetTokens: [300, 650],
		maxTokens: spec.maxTokens,
		temperature: 0.1,
		thinking: false,
		build: (input) => buildMaintenancePrompt(spec, input),
	};
}

/** 4 rotinas de manutenção. Rodam fora do turno, em background. */
export const MAINTENANCE_PROMPTS: Record<MaintenancePromptId, PromptDefinition> = {
	STATE_ENTITY_DIFF: maintenanceDefinition({
		id: 'STATE_ENTITY_DIFF',
		rules: [
			'MODE — ENTITY DIFF.',
			'- Compare the raw material with the current state and return only what changed.',
			'- Never restate unchanged entities or unchanged fields.',
			'- Keep ids exactly as the payload spells them; never invent an id, name or item.',
		].join('\n'),
		schema: [
			'{"characterDeltas":[{"id":"string","hp":0,"gold":0,"state":"string",',
			'"itemsGained":["string"],"itemsLost":["string"]}],',
			'"newCharacters":[{"id":"string","name":"string","description":"string","role":"string"}],',
			'"newLocations":[{"id":"string","name":"string","description":"string","exits":["string"]}]}',
		].join(''),
		fieldRules: [
			'- hp and gold are DELTAS (integer change), not totals: +6 means gained 6, -3 means lost 3, 0 means unchanged.',
			'- state: the new condition label only when it changed; otherwise repeat the current label.',
			'- itemsGained and itemsLost: item names from the payload; empty arrays when nothing moved.',
			'- newCharacters and newLocations: only entities the payload proves are new; empty arrays otherwise.',
			'- Arrays may be empty, but every array must be present.',
		].join('\n'),
		emptyExample: '{"characterDeltas":[],"newCharacters":[],"newLocations":[]}',
		maxTokens: 420,
	}),
	MEMORY_COMPACT_SUMMARIZER: maintenanceDefinition({
		id: 'MEMORY_COMPACT_SUMMARIZER',
		rules: [
			'MODE — MEMORY COMPACTOR.',
			'- Compress one event into the smallest fact worth remembering forever.',
			'- Facts only: what changed, who owes what, what was decided. No mood, no adjectives, no scene prose.',
			'- Proper nouns stay in full; never write "the NPC", "the man" or "he".',
		].join('\n'),
		schema:
			'{"summary":"string (max 25 words, factual, no adjectives)","keywords":["string","string","string"],"kind":"promise|debt|secret|betrayal|wound|death|bargain|discovery|refusal"}',
		fieldRules: [
			'- summary: at most 25 words, one clause; name the person and the concrete consequence.',
			'- keywords: exactly 3 short lowercase terms, names included.',
			'- kind: exactly one value from the enum; pick the closest, never invent a new one.',
		].join('\n'),
		emptyExample: '{"summary":"","keywords":[],"kind":"discovery"}',
		maxTokens: 200,
	}),
	SCENE_ARC_COMPRESSOR: maintenanceDefinition({
		id: 'SCENE_ARC_COMPRESSOR',
		rules: [
			'MODE — SCENE ARC COMPRESSOR.',
			'- Compress a closed scene or a short arc into exactly 3 sentences.',
			'- Consequence over event: write what changed in the world, what it cost and what is still owed.',
			'- No adjectives, no atmosphere, no dialogue.',
		].join('\n'),
		schema: '{"arcSummary":"string (exactly 3 sentences)","openThreads":["string"]}',
		fieldRules: [
			'- arcSummary: exactly 3 sentences; sentence 1 is the decision, sentence 2 the cost, sentence 3 the open threat.',
			'- openThreads: 0 to 5 short phrases, each a concrete unresolved thing with a name or a place.',
		].join('\n'),
		emptyExample: '{"arcSummary":"","openThreads":[]}',
		maxTokens: 240,
	}),
	GRID_DELTA_UPDATE: maintenanceDefinition({
		id: 'GRID_DELTA_UPDATE',
		rules: [
			'MODE — GRID DELTA.',
			'- Return only the grid changes proven by the raw material.',
			'- Coordinates are integers on the 10x10 board, from 0 to 9; keep every character inside it.',
			'- Never move an entity the payload does not move; never invent an element.',
		].join('\n'),
		schema: [
			'{"positions":[{"id":"string","x":0,"y":0}],',
			'"elements":[{"symbol":"string","name":"string","description":"string","x":0,"y":0,',
			'"kind":"cover|hazard|object|exit"}]}',
		].join(''),
		fieldRules: [
			'- positions: one entry per entity whose square changed; id is the identifier the payload uses.',
			'- elements: new or changed board elements; kind is exactly one of cover, hazard, object, exit.',
			'- positions and elements may be empty arrays, but both keys must be present.',
		].join('\n'),
		emptyExample: '{"positions":[],"elements":[]}',
		maxTokens: 300,
	}),
};
