/**
 * @fileoverview Entrada do jogador: reescrita na voz do personagem e separação
 * em segmentos de AÇÃO e FALA.
 *
 * `processPlayerMessage` adapta o texto ao personagem e devolve o tom de voz.
 * `classifyAndProcessPlayerInput` quebra "olho o guarda e digo 'boa noite'" em
 * dois segmentos ordenados, cada um transformado do seu jeito.
 *
 * @module services/ai/playerInput
 */

import { GameState, Language } from '../../types';
import { buildPlayerMessageProcessingPrompt, buildTextClassificationPrompt } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { isOfflineDesktop } from '../offline/desktop';
import { cleanJsonString } from '../../utils/helpers';

/**
 * Result of processing a player message
 */
export interface ProcessedPlayerMessage {
	text: string;
	voiceTone: string;
}

/**
 * Processes the player's raw input and rewrites it to match the character's voice and universe style.
 * This transforms casual user input into contextually appropriate character dialogue.
 * Also determines the emotional tone for text-to-speech.
 * @param apiKey - API Key.
 * @param rawInput - The original text typed by the user.
 * @param gameState - Current game state for context.
 * @param language - Target language.
 * @returns Object with processed text and voice tone for TTS.
 */
export const processPlayerMessage = async (
	apiKey: string,
	rawInput: string,
	gameState: GameState,
	language: Language
): Promise<ProcessedPlayerMessage> => {
	if (isOfflineDesktop()) return { text: rawInput.trim(), voiceTone: 'neutral' };
	const systemPrompt = buildPlayerMessageProcessingPrompt({
		gameState,
		rawInput,
		language,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemPrompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'playerMessageProcessing', // adaptação de mensagem + tom de voz
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback to original if LLM fails
			return { text: rawInput, voiceTone: 'neutral' };
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Clean up the text (remove quotes if LLM wrapped it)
		let processedText = (parsed.text || rawInput).trim();
		if (processedText.startsWith('"') && processedText.endsWith('"')) {
			processedText = processedText.slice(1, -1);
		}
		if (processedText.startsWith("'") && processedText.endsWith("'")) {
			processedText = processedText.slice(1, -1);
		}

		return {
			text: processedText,
			voiceTone: parsed.voiceTone || 'neutral',
		};
	} catch (error) {
		console.error('Player message processing failed:', error);
		// Return original on error to not block the game
		return { text: rawInput, voiceTone: 'neutral' };
	}
};

/**
 * A single segment of processed player input
 */
export interface ProcessedSegment {
	/** Type of segment: action (narrated) or speech (dialogue) */
	type: 'action' | 'speech';
	/** The original text from this segment */
	originalText: string;
	/** The transformed text:
	 * - Actions: third-person narrative
	 * - Speech: adapted to character voice
	 */
	processedText: string;
}

/**
 * Result of classifying and processing player input
 */
export interface ClassifiedPlayerInput {
	/** Array of separated segments (actions and speeches) */
	segments: ProcessedSegment[];
	/** Whether the input contained multiple segments */
	hasMultipleSegments: boolean;

	// Legacy fields for backwards compatibility
	/** @deprecated Use segments[0].type instead */
	type: 'action' | 'speech';
	/** @deprecated Use segments.map(s => s.processedText).join(' ') instead */
	processedText: string;
	/** Whether any text was modified */
	wasProcessed: boolean;
}

/**
 * Separação determinística de ação × fala para a edição offline.
 *
 * O classificador de nuvem reescrevia a ação em terceira pessoa com o LFM3 —
 * uma chamada extra por turno e uma reescrita que não acrescenta nada quando o
 * próprio Mestre local vai narrar o desfecho. Aqui: trechos entre aspas (ou
 * depois de um travessão) são fala; o resto é ação crua do jogador.
 */
function splitOfflineSegments(rawInput: string): ProcessedSegment[] {
	const input = rawInput.trim();
	if (!input) return [{ type: 'action', originalText: '', processedText: '' }];

	const segments: ProcessedSegment[] = [];
	const quotePattern = /["“”]([^"“”]{1,500})["“”]/g;
	let cursor = 0;
	let match: RegExpExecArray | null;
	while ((match = quotePattern.exec(input))) {
		const before = input.slice(cursor, match.index).replace(/^[\s—–-]+|[\s—–-]+$/g, '');
		if (before) segments.push({ type: 'action', originalText: before, processedText: before });
		const speech = match[1]!.trim();
		if (speech) segments.push({ type: 'speech', originalText: speech, processedText: speech });
		cursor = quotePattern.lastIndex;
	}
	const after = input.slice(cursor).replace(/^[\s—–-]+|[\s—–-]+$/g, '');
	if (after) segments.push({ type: 'action', originalText: after, processedText: after });
	if (segments.length === 0) segments.push({ type: 'action', originalText: input, processedText: input });
	return segments;
}

export function offlineClassifyPlayerInput(rawInput: string): ClassifiedPlayerInput {
	const segments = splitOfflineSegments(rawInput);
	const first = segments[0]!;
	return {
		segments,
		hasMultipleSegments: segments.length > 1,
		type: first.type,
		processedText: segments.map((segment) => segment.processedText).join(' '),
		wasProcessed: false,
	};
}

/**
 * Helper to clean text (remove surrounding quotes)
 */
const cleanSegmentText = (text: string): string => {
	let cleaned = text.trim();
	if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
		cleaned = cleaned.slice(1, -1);
	}
	if (cleaned.startsWith("'") && cleaned.endsWith("'")) {
		cleaned = cleaned.slice(1, -1);
	}
	return cleaned;
};

/**
 * Separates and transforms player input into distinct ACTION and SPEECH segments.
 * O modelo e a temperatura vem da tarefa `textClassification` no registry
 * (`constants/models.ts`). `gpt-4.1-nano`, que esta linha citava, nao existe mais
 * em lugar nenhum do app — o OpenRouter recusa o id.
 *
 * - ACTIONS: Transformed into third-person narrative
 * - SPEECH: Adapted to character voice and universe style
 *
 * When input contains both (e.g., "I look at the guard and say 'Hello'"),
 * it returns multiple segments in order:
 * 1. ACTION: "His gaze turns to the guard"
 * 2. SPEECH: "Good evening, sir"
 *
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param rawInput - The original text from the player.
 * @param gameState - Current game state for context.
 * @param language - Target language.
 * @returns Classified and processed segments.
 */
export const classifyAndProcessPlayerInput = async (
	apiKey: string,
	rawInput: string,
	gameState: GameState,
	language: Language
): Promise<ClassifiedPlayerInput> => {
	if (isOfflineDesktop()) return offlineClassifyPlayerInput(rawInput);
	const systemPrompt = buildTextClassificationPrompt({
		gameState,
		rawInput,
		language,
	});

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemPrompt,
		},
	];

	// Default fallback segment
	const fallbackSegment: ProcessedSegment = {
		type: 'action',
		originalText: rawInput,
		processedText: rawInput,
	};

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'textClassification', // classificação rápida
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback: treat as single action segment
			return {
				segments: [fallbackSegment],
				hasMultipleSegments: false,
				type: 'action',
				processedText: rawInput,
				wasProcessed: false,
			};
		}

		const parsed = JSON.parse(cleanJsonString(response.text));

		// Handle new format with segments array
		if (parsed.segments && Array.isArray(parsed.segments) && parsed.segments.length > 0) {
			const segments: ProcessedSegment[] = parsed.segments.map((seg: any) => ({
				type: seg.type || 'action',
				originalText: cleanSegmentText(seg.originalText || ''),
				processedText: cleanSegmentText(seg.processedText || seg.originalText || ''),
			}));

			// Build legacy fields from first segment
			const firstSegment = segments[0];
			const allProcessedText = segments.map((s) => s.processedText).join(' ');

			console.log(
				`[Text Classification] Segments: ${segments.length}, Types: ${segments.map((s) => s.type).join(' → ')}`
			);
			if (segments.length > 1) {
				console.log(`[Text Classification] Multi-segment input detected`);
				segments.forEach((seg, i) => {
					console.log(`  [${i + 1}] ${seg.type.toUpperCase()}: "${seg.processedText.substring(0, 50)}..."`);
				});
			}

			return {
				segments,
				hasMultipleSegments: segments.length > 1,
				// Legacy fields
				type: firstSegment.type,
				processedText: allProcessedText,
				wasProcessed: true,
			};
		}

		// Handle legacy format (single type/processedText)
		if (parsed.type && parsed.processedText) {
			const processedText = cleanSegmentText(parsed.processedText);
			const segment: ProcessedSegment = {
				type: parsed.type,
				originalText: rawInput,
				processedText,
			};

			console.log(`[Text Classification] Legacy format - Type: ${parsed.type}`);

			return {
				segments: [segment],
				hasMultipleSegments: false,
				type: parsed.type,
				processedText,
				wasProcessed: parsed.shouldProcess || false,
			};
		}

		// Fallback if parsing fails
		return {
			segments: [fallbackSegment],
			hasMultipleSegments: false,
			type: 'action',
			processedText: rawInput,
			wasProcessed: false,
		};
	} catch (error) {
		console.error('Text classification failed:', error);
		// Return original on error to not block the game
		return {
			segments: [fallbackSegment],
			hasMultipleSegments: false,
			type: 'action',
			processedText: rawInput,
			wasProcessed: false,
		};
	}
};
