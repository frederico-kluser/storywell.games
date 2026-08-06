/**
 * @fileoverview Contexto narrativo: o documento do universo e a memória pesada.
 *
 * `generateUniverseContext` roda uma vez, na criação, e produz o documento que
 * fundamenta toda a narração. `updateHeavyContext` roda a cada turno e é
 * deliberadamente conservador: só grava quando algo mudou de verdade, e trunca
 * cada lista em 5 entradas — o modelo não tem schema imposto e devolve o que
 * quiser.
 *
 * @module services/ai/context
 */

import {
	GameState,
	GMResponse,
	GMResponseMessage,
	HeavyContext,
	Language,
	NarrativeGenre,
	NarrativeStyleMode,
} from '../../types';
import { buildHeavyContextPrompt, buildUniverseContextPrompt, heavyContextSchema } from './prompts';
import type { HeavyContextFieldChange, HeavyContextListChange, HeavyContextResponse } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';

/**
 * Generates a comprehensive narrative context for a new universe.
 * This context includes communication styles, slang, currency, culture, and more.
 * Called once during universe creation to establish the narrative foundation.
 *
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param universeName - Name of the universe (e.g., "Star Wars", "Middle Earth").
 * @param universeType - Type of universe ('original' or 'existing').
 * @param language - Target language for the context.
 * @returns The generated universe context as a string.
 */
export const generateUniverseContext = async (
	apiKey: string,
	universeName: string,
	universeType: 'original' | 'existing',
	language: Language,
	options?: {
		genre?: NarrativeGenre;
		narrativeStyleMode?: NarrativeStyleMode;
		customNarrativeStyle?: string;
	}
): Promise<string> => {
	const prompt = buildUniverseContextPrompt({
		universeName,
		universeType,
		language,
		genre: options?.genre,
		narrativeStyleMode: options?.narrativeStyleMode,
		customNarrativeStyle: options?.customNarrativeStyle,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a master world-builder and narrative designer. Your task is to create comprehensive, detailed universe context documents that will serve as the foundation for all storytelling in this world. Be thorough, creative, and authentic to the universe.',
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		console.log(`[Universe Context] Generating comprehensive context for "${universeName}" (${universeType})...`);

		const response = await queryLLM(apiKey, messages, {
			task: 'universeContext', // geração de contexto complexo
			responseFormat: 'text', // Plain text response, not JSON
			maxTokens: 8000, // Allow for extensive context generation
		});

		if (!response.text) {
			throw new Error('No universe context generated');
		}

		console.log(`[Universe Context] Generated ${response.text.length} characters of context`);

		return response.text;
	} catch (error) {
		console.error('Universe Context Generation Failed:', error);
		// Return a minimal fallback context
		return `Universe: ${universeName}\nType: ${universeType}\n\nContext generation failed. Using minimal context.`;
	}
};

/**
 * Response type for heavy context update.
 */
export interface HeavyContextUpdateResult {
	shouldUpdate: boolean;
	newContext?: HeavyContext;
}

/**
 * Analyzes recent game events and determines if the heavy context needs updating.
 * This function should be called after each game turn to maintain narrative continuity.
 *
 * @param apiKey - API Key.
 * @param gameState - Current game state (including current heavy context).
 * @param recentResponse - The GM's response from the action that just happened.
 * @param language - Target language.
 * @returns Object indicating whether to update and the new context if applicable.
 */
export const updateHeavyContext = async (
	apiKey: string,
	gameState: GameState,
	recentResponse: GMResponse,
	language: Language
): Promise<HeavyContextUpdateResult> => {
	const messagesForContext = (recentResponse.messages || []).map((msg: GMResponseMessage) => {
		if (msg.type === 'dialogue') {
			return {
				senderName: msg.characterName || 'Unknown NPC',
				text: msg.dialogue || msg.text || '',
				type: 'dialogue',
			};
		}

		if (msg.type === 'system') {
			return {
				senderName: 'SYSTEM',
				text: msg.text || '',
				type: 'system',
			};
		}

		return {
			senderName: 'Narrator',
			text: msg.text || '',
			type: 'narration',
		};
	});

	const prompt = buildHeavyContextPrompt({
		gameState,
		recentResponse: {
			messages: messagesForContext,
			eventLog: recentResponse.stateUpdates.eventLog,
		},
		language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		heavyContextSchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a narrative context analyzer. Analyze recent story events and determine if the persistent context needs updating. Be conservative - only update when meaningful changes occur. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'heavyContext', // análise de contexto
			responseFormat: 'json',
		});

		if (!response.text) {
			return { shouldUpdate: false };
		}

		const parsed: HeavyContextResponse = JSON.parse(cleanJsonString(response.text));

		if (!parsed.shouldUpdate || !parsed.changes) {
			return { shouldUpdate: false };
		}

		const sanitizeList = (list?: string[]): string[] => {
			if (!Array.isArray(list)) return [];
			const seen = new Set<string>();
			const result: string[] = [];
			for (const entry of list) {
				const value = (entry || '').trim();
				if (!value) continue;
				const key = value.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				result.push(value);
				if (result.length === 5) break;
			}
			return result;
		};

		const currentContext = gameState.heavyContext || {};
		const nextContext: HeavyContext = {
			mainMission: currentContext.mainMission?.trim() || undefined,
			currentMission: currentContext.currentMission?.trim() || undefined,
			activeProblems: sanitizeList(currentContext.activeProblems),
			currentConcerns: sanitizeList(currentContext.currentConcerns),
			importantNotes: sanitizeList(currentContext.importantNotes),
		};

		const applyFieldChange = (field: 'mainMission' | 'currentMission', change?: HeavyContextFieldChange): boolean => {
			if (!change) return false;
			if (change.action === 'set') {
				const value = (change.value || '').trim();
				if (!value) return false;
				if (nextContext[field] !== value) {
					nextContext[field] = value;
					return true;
				}
				return false;
			}
			if (change.action === 'clear') {
				if (nextContext[field] !== undefined) {
					nextContext[field] = undefined;
					return true;
				}
			}
			return false;
		};

		const applyListChanges = (
			field: 'activeProblems' | 'currentConcerns' | 'importantNotes',
			changes?: HeavyContextListChange[]
		): boolean => {
			if (!Array.isArray(changes) || changes.length === 0) return false;
			let updated = [...(nextContext[field] || [])];
			let mutated = false;

			changes.forEach((change) => {
				const value = (change.value || '').trim();
				if (!value) return;
				const normalized = value.toLowerCase();

				if (change.action === 'add') {
					if (!updated.some((entry) => entry.toLowerCase() === normalized)) {
						updated.push(value);
						mutated = true;
					}
				} else if (change.action === 'remove') {
					const lengthBefore = updated.length;
					updated = updated.filter((entry) => entry.toLowerCase() !== normalized);
					if (updated.length !== lengthBefore) {
						mutated = true;
					}
				}
			});

			if (mutated) {
				updated = sanitizeList(updated);
				nextContext[field] = updated;
			}

			return mutated;
		};

		let mutated = false;
		mutated = applyFieldChange('mainMission', parsed.changes.mainMission) || mutated;
		mutated = applyFieldChange('currentMission', parsed.changes.currentMission) || mutated;
		mutated = applyListChanges('activeProblems', parsed.changes.activeProblems) || mutated;
		mutated = applyListChanges('currentConcerns', parsed.changes.currentConcerns) || mutated;
		mutated = applyListChanges('importantNotes', parsed.changes.importantNotes) || mutated;

		if (!mutated) {
			return { shouldUpdate: false };
		}

		nextContext.lastUpdated = Date.now();

		return {
			shouldUpdate: true,
			newContext: nextContext,
		};
	} catch (error) {
		console.error('Heavy Context Update Failed:', error);
		// On error, don't update - maintain current context
		return { shouldUpdate: false };
	}
};
