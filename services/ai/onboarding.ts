/**
 * @fileoverview Entrevista de criação de mundo (onboarding colaborativo).
 *
 * @module services/ai/onboarding
 */

import { Language } from '../../types';
import { buildOnboardingPrompt, onboardingSchema } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';

/**
 * Handles the collaborative onboarding process.
 * @param apiKey - API Key.
 * @param history - Array of previous Q&A.
 * @param universeType - 'original' or 'existing'.
 * @param language - Language.
 * @returns Next question step configuration.
 */
export const processOnboardingStep = async (
	apiKey: string,
	history: { question: string; answer: string }[],
	universeType: 'original' | 'existing',
	language: Language
): Promise<any> => {
	const prompt = buildOnboardingPrompt({ history, universeType, language });

	const onboardingSchemaStr = JSON.stringify(onboardingSchema, null, 2);

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: `You are an RPG world builder assistant. Always respond with valid JSON following this schema:\n${onboardingSchemaStr}`,
		},
		{
			role: 'user',
			content: prompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'onboarding', // entrevista de criação
			responseFormat: 'json',
		});

		return JSON.parse(cleanJsonString(response.text!));
	} catch (error) {
		console.error('Onboarding Error:', error);
		throw error;
	}
};
