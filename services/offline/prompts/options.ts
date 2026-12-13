/**
 * @fileoverview Os 4 micro-prompts de geração de opções de ação do modo offline.
 *
 * Contrato comum: a saída é JSON ESTRITO, com poucas opções curtas, concretas e
 * mutuamente distintas. O prompt NUNCA pontua, ranqueia ou declara dificuldade —
 * quem escolhe as probabilidades é o modelo de decisão, depois, e quem cobra o
 * custo é o motor. Aqui só se propõe o que o jogador PODERIA tentar.
 *
 * @module services/offline/prompts/options
 */

import type { OptionsPromptId, PromptBuildInput, PromptDefinition } from '../contracts';
import { formatLanguageInstruction, formatSceneContext } from './context';

/** Persona estável do gerador de opções (prefixo de KV cache). */
const OPTIONS_PERSONA = [
	'You propose player action options for a text RPG.',
	'You do not resolve, score or judge actions; a separate decision model does that later.',
	'You only name distinct, concrete moves the player could choose right now.',
].join('\n');

/** Forma exata da saída. É o único formato aceito pelo parser. */
const OPTIONS_SHAPE = '{"options":[{"text":"...","intent":"PRESS"|"LEVERAGE"|"PROBE"|"SIDESTEP"|"ESCALATE"}]}';

/** Lê opções anteriores do payload sem confiar no formato (dado, não regra). */
function readPreviousOptions(payload?: Record<string, unknown>): string[] {
	const raw = payload?.previousOptions;
	if (!Array.isArray(raw)) return [];

	return raw
		.map((item) => {
			if (typeof item === 'string') return item;
			if (item && typeof item === 'object' && 'text' in item) return String((item as { text: unknown }).text);
			return '';
		})
		.map((text) => text.trim())
		.filter(Boolean)
		.slice(0, 8);
}

interface OptionsModeSpec {
	id: OptionsPromptId;
	/** Regras do modo; entram no `system` depois da persona. */
	rules: string;
	/** Exemplo em JSON válido, com a MESMA contagem de opções pedida. */
	example: string;
	/** Contagem como texto, para a frase "Return exactly ...". */
	countText: string;
}

function buildOptionsPrompt(spec: OptionsModeSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = ['[SCENE CONTEXT]', formatSceneContext(input.context)];

	if (input.directive?.trim()) {
		blocks.push('', '[DIRECTIVE]', input.directive.trim());
	}

	const previous = readPreviousOptions(input.payload);
	if (previous.length) {
		blocks.push('', '[PREVIOUS OPTIONS — do not repeat these]', previous.map((text) => `- ${text}`).join('\n'));
	}

	blocks.push(
		'',
		'[YOU MUST]',
		'- Concrete, mutually distinct moves a person could actually try in this scene.',
		'- Each text: at most 14 words; no built-in result, difficulty, percentage or rules numbers.',
		'- Put the intent ONLY in the "intent" field. Never write the intent name, or a translation of it, inside "text".',
		'- "text" is an imperative the player can choose (e.g. "Force the sealed door"), never a third-person sentence.',
		"- Do not take the player's action as granted; the player still chooses.",
		'- Never mention the engine, scores, chances or outcomes.',
		'',
		'[OUTPUT — STRICT JSON ONLY]',
		OPTIONS_SHAPE,
		`Return exactly ${spec.countText} options. Nothing before or after the JSON: no markdown, no commentary.`,
		'',
		'[EXAMPLE — valid JSON with the same shape]',
		spec.example,
		'',
		formatLanguageInstruction(input.context.language),
		'Every option text must be in that language.'
	);

	return {
		system: `${OPTIONS_PERSONA}\n\n${spec.rules}`,
		user: blocks.join('\n'),
	};
}

function optionsDefinition(spec: OptionsModeSpec): PromptDefinition {
	return {
		id: spec.id,
		family: 'options',
		targetTokens: [300, 650],
		maxTokens: 220,
		temperature: 0.35,
		thinking: false,
		build: (input) => buildOptionsPrompt(spec, input),
	};
}

/** 4 modos de opções. O motor escolhe UM conforme o modo da cena. */
export const OPTIONS_PROMPTS: Record<OptionsPromptId, PromptDefinition> = {
	OPTIONS_STANDARD_5: optionsDefinition({
		id: 'OPTIONS_STANDARD_5',
		rules: [
			'MODE — STANDARD TURN.',
			'- Cover all five intents exactly once, in this order: PRESS, LEVERAGE, PROBE, SIDESTEP, ESCALATE.',
			'- PRESS attacks the objective; LEVERAGE spends a resource; PROBE tests or learns; SIDESTEP repositions; ESCALATE forces it all.',
			'- At least two options must cost something the player holds: an item, time, a favor, a promise.',
		].join('\n'),
		example:
			'{"options":[{"text":"Force the sealed door.","intent":"PRESS"},{"text":"Offer the map for passage.","intent":"LEVERAGE"},{"text":"Read the cut rope first.","intent":"PROBE"},{"text":"Step back into the fog.","intent":"SIDESTEP"},{"text":"Shout for Vahl.","intent":"ESCALATE"}]}',
		countText: '5',
	}),
	OPTIONS_SOCIAL_PRESSURE_5: optionsDefinition({
		id: 'OPTIONS_SOCIAL_PRESSURE_5',
		rules: [
			'MODE — SOCIAL PRESSURE.',
			'- A conversation on a short fuse: options are things the player says or does in the exchange.',
			'- Cover all five intents exactly once, in this order: PRESS, LEVERAGE, PROBE, SIDESTEP, ESCALATE.',
			'- One option concedes something; one calls the NPC bluff.',
			'- No option may assume the NPC agrees; the NPC must still be able to refuse.',
		].join('\n'),
		example:
			'{"options":[{"text":"Tell Vahl he owes the truth.","intent":"PRESS"},{"text":"Offer the insignia for the key.","intent":"LEVERAGE"},{"text":"Ask about the silent bell.","intent":"PROBE"},{"text":"Let the silence sit.","intent":"SIDESTEP"},{"text":"Threaten to tell the guard.","intent":"ESCALATE"}]}',
		countText: '5',
	}),
	OPTIONS_COMBAT_DECISION_3: optionsDefinition({
		id: 'OPTIONS_COMBAT_DECISION_3',
		rules: [
			'MODE — COMBAT DECISION BEAT.',
			'- The fight is ending. Offer exactly three exits, all genuinely viable.',
			'- Use three distinct intents: PRESS (keep fighting), SIDESTEP (get out), LEVERAGE or ESCALATE (talk or force it).',
			'- Each option is a complete dramatic choice with a visible cost; no filler.',
			'- No option may promise survival, victory or escape — only the attempt.',
		].join('\n'),
		example:
			'{"options":[{"text":"Drive the guard back with the table.","intent":"PRESS"},{"text":"Drop under the rail to the mud.","intent":"SIDESTEP"},{"text":"Throw the lantern into the reeds.","intent":"ESCALATE"}]}',
		countText: '3',
	}),
	OPTIONS_CRITICAL_DILEMMA: optionsDefinition({
		id: 'OPTIONS_CRITICAL_DILEMMA',
		rules: [
			'MODE — CRITICAL DILEMMA.',
			'- A permanent choice is on the table. Offer exactly 3 or exactly 4 options.',
			'- Use distinct intents from PRESS, LEVERAGE, PROBE, SIDESTEP, ESCALATE — never the same intent twice.',
			'- One option trades something the player cannot get back; one leaves a door open.',
			'- No option is obviously correct; the player should feel the weight of each.',
		].join('\n'),
		example:
			'{"options":[{"text":"Accept the terms, hand over the map.","intent":"LEVERAGE"},{"text":"Ask what the captain fears.","intent":"PROBE"},{"text":"Keep the map and walk into the fog.","intent":"SIDESTEP"},{"text":"Tear the map and call his fleet.","intent":"ESCALATE"}]}',
		countText: '3 or 4',
	}),
};
