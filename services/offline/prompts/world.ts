/**
 * @fileoverview Os 3 micro-prompts de criação de mundo do modo offline.
 *
 * A criação é dividida em três chamadas de saída JSON ESTRITA para que o LFM3-1.7B
 * não precise devolver um documento enorme de uma vez: primeiro o universo e a
 * primeira cena, depois o jogador e os NPCs, depois a abertura, os ganchos e a
 * semente do grid. `thinking: false` MEDIDO: com raciocínio ligado o LFM3 gasta
 * o `max_tokens` inteiro pensando e devolve `content` vazio (medido 1890 chars
 * de reasoning e 0 de JSON em 4 chamadas). A coerência vem do schema estrito,
 * não do chain-of-thought.
 *
 * @module services/offline/prompts/world
 */

import type { PromptBuildInput, PromptDefinition, WorldPromptId } from '../contracts';
import { formatLanguageInstruction, formatSceneContext } from './context';

/** Persona estável do arquiteto de mundo (prefixo de KV cache). */
const WORLD_PERSONA = [
	'You are the world architect of a personal text RPG.',
	'You design one coherent campaign seed: named people, a place, a live problem.',
	'You return STRICT JSON only: one object, no markdown, no commentary.',
].join('\n');

/** Serializa o payload como DADO; sem payload, diz para inventar a partir da cena. */
function formatPayload(payload?: Record<string, unknown>): string {
	if (!payload || Object.keys(payload).length === 0) {
		return 'No extra payload. Build from the story seed above.';
	}
	return JSON.stringify(payload);
}

interface WorldModeSpec {
	id: WorldPromptId;
	/** Regras do modo; entram no `system` depois da persona. */
	rules: string;
	/** Contrato de saída (JSON). */
	schema: string;
	/** Regras de campo da saída. */
	fieldRules: string;
	/** Exemplo mínimo, quando a forma aninhada custa a acertar. */
	example?: string;
	maxTokens: number;
	/** Exceção de idioma para valores que ficam em inglês. */
	languageNote?: string;
}

function buildWorldPrompt(spec: WorldModeSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = [
		'[STORY SEED]',
		formatSceneContext(input.context),
		'',
		'[REQUEST — data]',
		formatPayload(input.payload),
		'',
		'[OUTPUT — STRICT JSON]',
		spec.schema,
		'',
		'[FIELD RULES]',
		spec.fieldRules,
	];

	if (spec.example) {
		blocks.push('', '[EXAMPLE]', spec.example);
	}

	blocks.push('', formatLanguageInstruction(input.context.language), 'Keys stay in English.');
	if (spec.languageNote) blocks.push(spec.languageNote);

	return {
		system: `${WORLD_PERSONA}\n\n${spec.rules}`,
		user: blocks.join('\n'),
	};
}

function worldDefinition(spec: WorldModeSpec): PromptDefinition {
	return {
		id: spec.id,
		family: 'world',
		targetTokens: [300, 650],
		maxTokens: spec.maxTokens,
		temperature: 0.7,
		thinking: false,
		build: (input) => buildWorldPrompt(spec, input),
	};
}

/** 3 chamadas de criação de mundo. O runtime chama na ordem. */
export const WORLD_PROMPTS: Record<WorldPromptId, PromptDefinition> = {
	WORLD_BLUEPRINT_AND_SCENE: worldDefinition({
		id: 'WORLD_BLUEPRINT_AND_SCENE',
		rules: [
			'MODE — BLUEPRINT AND FIRST SCENE.',
			'- Invent a universe with one named antagonist, one declared stake and one deadline.',
			'- The first scene must be playable immediately: a place, a problem and a reason to move.',
			'- Keep every field short enough to be read on a card; depth comes from concrete details, not adjectives.',
			'- Do not reuse proper nouns from the story seed unless the seed already names them.',
		].join('\n'),
		schema: [
			'{"universeName":"string","premise":"string","tone":"string","visualStyle":"string",',
			'"location":{"name":"string","description":"string","environment":"string","exits":["string"],"hook":"string"},',
			'"openingImage":"string"}',
		].join(''),
		fieldRules: [
			'- universeName: short, evocative, in the campaign language.',
			'- premise: 2 sentences — what is wrong, who profits and what happens if nobody acts.',
			'- tone: 3 to 5 words; visualStyle: a short art-direction phrase for an image model.',
			'- location: the starting place; description and environment physical, not lore; 3 to 5 exits; hook is one playable problem.',
			'- openingImage: one English image prompt with lighting, framing and palette; end with "no text in image".',
			'- No percentages, stat values or rules terms.',
		].join('\n'),
		languageNote: 'openingImage is the one value that must stay in English.',
		maxTokens: 700,
	}),
	WORLD_PLAYER_AND_NPCS: worldDefinition({
		id: 'WORLD_PLAYER_AND_NPCS',
		rules: [
			'MODE — PLAYER AND NPCS.',
			'- The player character is a person with a want and a flaw, not a class sheet.',
			'- Create 2 to 3 NPCs, each with a concrete want and a concrete fear that can collide with the others.',
			'- Give each NPC a one-line voice hint the narrator can imitate (rhythm, vocabulary, tic).',
			'- Bonds are short statements of history or debt between named people, not numbers.',
			'- Keep names distinct and easy to say aloud.',
		].join('\n'),
		schema: [
			'{"player":{"name":"string","description":"string","archetype":"string","motivation":"string","traits":["string"]},',
			'"npcs":[{"name":"string","description":"string","role":"string","want":"string","fear":"string","voiceHint":"string"}],',
			'"bonds":["string"]}',
		].join(''),
		fieldRules: [
			'- player.description: 2 sentences, physical and biographical; archetype: a short phrase, not a game class.',
			'- player.traits: 3 to 5 short words or phrases.',
			'- npcs: 2 to 3 entries; role is their place in this story, want and fear are concrete and playable.',
			'- voiceHint: one line, e.g. "short sentences, never finishes the last word".',
			'- bonds: 2 to 4 short statements naming both sides, e.g. "Vahl owes the captain an insignia".',
			'- No numbers, percentages or rules terms anywhere.',
		].join('\n'),
		maxTokens: 700,
	}),
	WORLD_OPENING_HOOKS_AND_GRID: worldDefinition({
		id: 'WORLD_OPENING_HOOKS_AND_GRID',
		rules: [
			'MODE — OPENING, HOOKS AND GRID SEED.',
			'- Write the first thing the player sees and the three problems behind it.',
			'- Hooks are actionable this session; each names a person, place or object.',
			'- The grid is a 10x10 tactical map: 4 to 6 elements, each cover, hazard, object or exit.',
			'- Do not contradict the blueprint or people already created.',
		].join('\n'),
		schema: [
			'{"openingNarration":"string","hooks":["string","string","string"],',
			'"gridSeed":[{"symbol":"A","x":0,"y":0,"kind":"cover","note":"string"}]}',
		].join(''),
		fieldRules: [
			'- openingNarration: 2 short paragraphs, second person, present tense; end on a decision the player must answer now.',
			'- hooks: exactly 3 strings; one sentence each, each a concrete lead.',
			'- gridSeed: 4 to 6 elements; symbol one unique letter A-Z; x and y integers 0-9;',
			'  kind is cover, hazard, object or exit; note says what it is and why it matters tactically.',
			'- No percentages, stat values or rules terms.',
		].join('\n'),
		example:
			'{"openingNarration":"Mist hides the bridge; a bell rings once, though it has no clapper.","hooks":["Find who cut the well rope.","Learn why the captain wants the map.","Cross before the tide."],"gridSeed":[{"symbol":"A","x":2,"y":3,"kind":"cover","note":"Chest-high stone"},{"symbol":"B","x":7,"y":4,"kind":"hazard","note":"Deep water"}]}',
		maxTokens: 700,
	}),
};
