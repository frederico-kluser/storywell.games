/**
 * @fileoverview Estilo narrativo: normalização do briefing e refino guiado.
 *
 * Duas etapas distintas. `normalizeNarrativeStyleBrief` transforma a descrição
 * solta do jogador num template fechado; `processNarrativeStyleStep` conduz o
 * diálogo de refino, pergunta a pergunta, até fechar o estilo.
 *
 * @module services/ai/narrativeStyle
 */

import { Language } from '../../types';
import { buildNarrativeStyleRefinementPrompt, narrativeStyleRefinementSchema } from './prompts';
import type { NarrativeStyleHistoryItem, NarrativeStyleRefinementResponse } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';

const NARRATIVE_STYLE_SYSTEM_DIRECTIVE = `You are a senior narrative dramaturg who rewrites high-level style briefs into precise creative direction.
- Consolidate redundant ideas.
- Clarify POV, tense, cadence, vocabulary, and mandatory techniques.
- Output a compact template with the following sections in uppercase labels:
VOICE & POV:
CADENCE & STRUCTURE:
TECHNIQUES & DEVICES:
SENSORY & THEMES:

Each section should contain short bullet points. Respond with text only.`;

export const normalizeNarrativeStyleBrief = async (apiKey: string, rawBrief: string): Promise<string> => {
	const cleaned = rawBrief?.trim();
	if (!cleaned) {
		throw new Error('Empty narrative style brief');
	}

	const messages: LLMMessage[] = [
		{ role: 'system', content: NARRATIVE_STYLE_SYSTEM_DIRECTIVE },
		{
			role: 'user',
			content: `Player-provided description:\n${cleaned}`,
		},
	];

	const response = await queryLLM(apiKey, messages, {
		task: 'narrativeStyleNormalize',
		responseFormat: 'text',
		temperature: 0.2,
	});

	if (!response.text) {
		throw new Error('No formatted narrative style returned');
	}

	return response.text.trim();
};

/**
 * Processes a step in the narrative style refinement flow.
 * Analyzes the user's description and history, then either asks a clarifying
 * question with options or returns the final consolidated style.
 *
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param initialDescription - The player's initial style description.
 * @param history - Previous Q&A pairs from the refinement flow.
 * @param language - Language for questions and options.
 * @param genre - Optional genre for context.
 * @param universeName - Optional universe name for context.
 * @returns Refinement result with next question or final style.
 */
export const processNarrativeStyleStep = async (
	apiKey: string,
	initialDescription: string,
	history: NarrativeStyleHistoryItem[],
	language: Language,
	genre?: string,
	universeName?: string
): Promise<NarrativeStyleRefinementResponse> => {
	const prompt = buildNarrativeStyleRefinementPrompt({
		initialDescription,
		history,
		language,
		genre,
		universeName,
	});

	const schemaStr = JSON.stringify(narrativeStyleRefinementSchema, null, 2);

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: `You are a narrative style consultant. Always respond with valid JSON following this schema:\n${schemaStr}`,
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'narrativeStyleStep',
			responseFormat: 'json',
			temperature: 0.3,
		});

		const result = JSON.parse(cleanJsonString(response.text!));

		return {
			isComplete: result.isComplete ?? false,
			question: result.question,
			options: result.options,
			finalStyle: result.finalStyle,
		};
	} catch (error) {
		console.error('[Narrative Style] Refinement step error:', error);
		// On error, mark as complete with the raw description
		return {
			isComplete: true,
			finalStyle: initialDescription,
		};
	}
};
