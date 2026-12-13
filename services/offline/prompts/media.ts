/**
 * @fileoverview Os 5 micro-prompts de mídia e reparo do modo offline.
 *
 * Dois deles compõem prompt visual em INGLÊS para um modelo de imagem (lighting,
 * framing, palette, "no text in image"). Três reparam prosa já gerada: violação de
 * agência, grau de resultado trocado e deriva de idioma. Reparo é cirúrgico por
 * contrato — só o trecho ofensivo é reescrito, o resto fica o mais próximo possível
 * do original, e o texto final continua na língua da campanha.
 *
 * @module services/offline/prompts/media
 */

import type { OutcomeDegree } from '../../../types';
import type { MediaPromptId, PromptBuildInput, PromptDefinition } from '../contracts';
import { formatLanguageInstruction, formatSceneContext } from './context';
import { outcomeBlockFor } from './outcome';

/** Persona estável de composição visual (prefixo de KV cache). */
const VISUAL_PERSONA = [
	'You are a visual prompt composer for a text RPG.',
	'You translate a scene or a character into ONE English image-generation prompt.',
	'You output only the prompt text: no JSON, no markdown, no commentary.',
].join('\n');

/** Persona estável de reparo de prosa (prefixo de KV cache). */
const REPAIR_PERSONA = [
	'You are a prose repair function for a text RPG.',
	'You fix exactly the defect named below and leave the rest of the passage as close to the original as possible.',
	'You output only the repaired passage: no JSON, no quotes, no commentary.',
].join('\n');

const MAX_PAYLOAD_CHARS = 3000;

/** Serializa a matéria-prima como dado; nunca como regra. */
function formatPayload(payload?: Record<string, unknown>): string {
	if (!payload || Object.keys(payload).length === 0) return 'MISSING — no payload was provided.';
	const serialized = JSON.stringify(payload);
	return serialized.length > MAX_PAYLOAD_CHARS
		? `${serialized.slice(0, MAX_PAYLOAD_CHARS)}\n[truncated by the engine]`
		: serialized;
}

/** Lê um texto do payload sem confiar no formato. */
function payloadText(payload: Record<string, unknown> | undefined, key: string): string {
	const value = payload?.[key];
	return typeof value === 'string' ? value.trim() : '';
}

function buildImagePrompt(spec: ImageSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = [
		'[SCENE CONTEXT]',
		formatSceneContext(input.context),
		'',
		`[${spec.payloadLabel} — payload from the engine]`,
		formatPayload(input.payload),
	];

	if (input.directive?.trim()) {
		blocks.push('', '[DIRECTIVE]', input.directive.trim());
	}

	blocks.push('', '[OUTPUT — ONE ENGLISH PARAGRAPH ONLY, NOT JSON]', spec.rules);

	return {
		system: VISUAL_PERSONA,
		user: blocks.join('\n'),
	};
}

function buildRepairPrompt(spec: RepairSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = ['[SCENE CONTEXT — for names, tone and facts only]', formatSceneContext(input.context)];

	if (spec.degreeBlock) {
		blocks.push('', '[OUTCOME DEGREE — ALREADY RESOLVED BY THE ENGINE]', spec.degreeBlock);
	}

	blocks.push('', `[${spec.payloadLabel} — repair only this]`, formatPayload(input.payload));

	if (input.directive?.trim()) {
		blocks.push('', '[DIRECTIVE]', input.directive.trim());
	}

	blocks.push('', '[RULES]', spec.rules, '', '[EXAMPLE — shape only]', spec.example, '');
	blocks.push(formatLanguageInstruction(input.context.language));

	return {
		system: REPAIR_PERSONA,
		user: blocks.join('\n'),
	};
}

interface ImageSpec {
	payloadLabel: string;
	rules: string;
}

interface RepairSpec {
	payloadLabel: string;
	rules: string;
	example: string;
	maxTokens: number;
	degreeBlock?: string;
}

const IMAGE_METADATA = {
	maxTokens: 400,
	temperature: 0.4,
	thinking: false,
	targetTokens: [300, 650] as [number, number],
};

/** 5 prompts de mídia/reparo. Não participam do turno narrativo principal. */
export const MEDIA_PROMPTS: Record<MediaPromptId, PromptDefinition> = {
	IMAGE_SCENE_COMPOSER: {
		id: 'IMAGE_SCENE_COMPOSER',
		family: 'media',
		...IMAGE_METADATA,
		build: (input) =>
			buildImagePrompt(
				{
					payloadLabel: 'SCENE AND THEME',
					rules: [
						'Compose one image prompt in English, 60 to 110 words, single paragraph.',
						'Use the scene and theme from the payload; keep the place and the people the context names.',
						'Describe: subject and action already complete, environment, lighting, framing and camera angle, palette, mood, art style.',
						'Do not show text, letters, signs, captions, logos or UI anywhere in the image; end the paragraph with "no text in image".',
						'Do not write player choices, thoughts or dialogue; do not invent a result that contradicts the context.',
					].join('\n'),
				},
				input
			),
	},
	IMAGE_NPC_PORTRAIT_SHEET: {
		id: 'IMAGE_NPC_PORTRAIT_SHEET',
		family: 'media',
		...IMAGE_METADATA,
		build: (input) =>
			buildImagePrompt(
				{
					payloadLabel: 'CHARACTER SHEET',
					rules: [
						'Compose one image prompt in English for a character reference sheet, 60 to 110 words, single paragraph.',
						'Show the same person in front, three-quarter and profile views, chest-up framing at eye level, neutral background.',
						'Preserve every fixed physical trait from the payload exactly: age, build, skin, hair, eyes, scars, marks, clothing and gear.',
						'Describe lighting, palette and art style for a consistent illustration.',
						'Do not invent new traits, do not change listed traits, and do not show text, letters, captions or logos; end with "no text in image".',
					].join('\n'),
				},
				input
			),
	},
	REPAIR_AGENCY_VIOLATION: {
		id: 'REPAIR_AGENCY_VIOLATION',
		family: 'media',
		maxTokens: 400,
		temperature: 0.4,
		thinking: false,
		targetTokens: [300, 650],
		build: (input) =>
			buildRepairPrompt(
				{
					payloadLabel: 'PASSAGE TO REPAIR',
					maxTokens: 400,
					rules: [
						'Rewrite only the offending sentences, keeping every other sentence as close to the original as possible.',
						'Remove everything the passage imposes on the player character: actions, decisions, thoughts, feelings, spoken lines and physical reactions.',
						"Stop the passage at the moment the player must respond; never write the player's response.",
						'Keep the same language, tense and point of view; keep proper nouns.',
						'Do not add new events, numbers or rules; output the repaired passage only.',
					].join('\n'),
					example:
						'Before: "You draw your blade and charge the guard." After: "The guard\'s blade clears its scabbard. The space between you shrinks to a single step."',
				},
				input
			),
	},
	REPAIR_DEGREE_MISMATCH: {
		id: 'REPAIR_DEGREE_MISMATCH',
		family: 'media',
		maxTokens: 400,
		temperature: 0.4,
		thinking: false,
		targetTokens: [300, 650],
		build: (input) => {
			const degree = degreeFromInput(input);
			const degreeBlock = degree
				? outcomeBlockFor(degree)
				: 'No degree block was supplied. Keep the passage outcome exactly as written and rewrite nothing beyond the language.';

			return buildRepairPrompt(
				{
					payloadLabel: 'PASSAGE TO REPAIR',
					maxTokens: 400,
					degreeBlock,
					rules: [
						'Rewrite only the sentences that narrate the outcome, so they match the resolved degree block above.',
						'Keep setup, description and dialogue as close to the original as possible; keep proper nouns and the same language.',
						"Do not change the player character's actions, do not add a new complication, and never state chances, numbers or rules.",
						'Output only the corrected passage, same length scale as the original.',
					].join('\n'),
					example:
						'Original: "The lock gives on the first try." With success at a cost: "The lock turns; the pick snaps and stays jammed in the mechanism."',
				},
				input
			);
		},
	},
	REPAIR_LANGUAGE_DRIFT: {
		id: 'REPAIR_LANGUAGE_DRIFT',
		family: 'media',
		maxTokens: 400,
		temperature: 0.4,
		thinking: false,
		targetTokens: [300, 650],
		build: (input) => {
			const targetLanguage = payloadText(input.payload, 'targetLanguage');
			const note = targetLanguage
				? `The passage drifted from the campaign language. Rewrite it in ${targetLanguage}.`
				: 'The passage drifted from the campaign language. Rewrite it in the language of the instruction below.';

			return buildRepairPrompt(
				{
					payloadLabel: 'PASSAGE TO REPAIR',
					maxTokens: 400,
					rules: [
						note,
						'Translate and adapt, not literal word-for-word: keep the voice and rhythm of the original prose.',
						'Keep proper nouns, invented terms, place names and titles exactly as they are written.',
						'Do not add, remove or reorder events; fix only the language.',
						'Output only the rewritten passage, no commentary.',
					].join('\n'),
					example:
						'Original: "The bridge was gone, and the fog ate the rest of the road." Target: a Portuguese line with the same names and tone.',
				},
				input
			);
		},
	},
};

/** Lê o grau do payload (dado já resolvido) ou do outcome explícito. */
function degreeFromInput(input: PromptBuildInput): OutcomeDegree | undefined {
	if (input.outcome?.degree) return input.outcome.degree;

	const raw = input.payload?.degree;
	const valid: OutcomeDegree[] = [
		'critical_success',
		'success',
		'success_at_cost',
		'partial',
		'failure_forward',
		'critical_failure',
	];
	return typeof raw === 'string' && valid.includes(raw as OutcomeDegree) ? (raw as OutcomeDegree) : undefined;
}
