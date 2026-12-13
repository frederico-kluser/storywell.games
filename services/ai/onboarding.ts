/**
 * @fileoverview Entrevista de criação de mundo (onboarding colaborativo).
 *
 * @module services/ai/onboarding
 */

import { Language } from '../../types';
import { buildOnboardingPrompt, onboardingSchema } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';
import { isOfflineDesktop } from '../offline/desktop';

/**
 * Entrevista determinística da edição offline.
 *
 * O onboarding não é mestragem: são 6 perguntas de configuração. Rodar um modelo
 * de 1,7B nisso custava ~6 chamadas, repetia pergunta (medido: a mesma pergunta
 * voltou 3×) e não tinha ganho de qualidade. Aqui a ordem é fixa e o
 * `finalConfig` é montado das respostas — zero chamadas de modelo.
 */
type OfflineQuestion = { question: string; options: string[] };

const OFFLINE_QUESTIONS: Record<'en' | 'pt', OfflineQuestion[]> = {
	pt: [
		{
			question: 'Qual é o nome do universo onde a história acontece?',
			options: ['Vale de Meridian', 'Cidade de Neon', 'Ilha de Cinzas', 'Reino de Vidro'],
		},
		{
			question: 'Qual é o tom da história?',
			options: ['Fantasia sombria', 'Alta fantasia', 'Cyberpunk', 'Horror cósmico', 'Noir', 'Ficção científica'],
		},
		{
			question: 'Qual é o nome do protagonista?',
			options: ['Íris', 'Kael', 'Vera', 'Doran'],
		},
		{
			question: 'Como você descreveria o protagonista em uma frase?',
			options: [
				'Uma cartógrafa de estradas afogadas, prática e teimosa.',
				'Um mercenário cansado que só confia no próprio aço.',
				'Uma nobre exilada que aprendeu a sobreviver no porto.',
				'Um detetive que investiga o que a cidade prefere esquecer.',
			],
		},
		{
			question: 'Onde e como a história começa?',
			options: [
				'Numa ponte de pedra que desabou na cheia, com um barqueiro que sabe demais.',
				'Numa taverna de fronteira na noite em que o sino toca sem vento.',
				'No cais abandonado, diante de um barco que voltou sem tripulação.',
				'Numa estrada de neve, seguindo pegadas que não deveriam existir.',
			],
		},
		{
			question: 'O que o protagonista carrega do passado?',
			options: [
				'A perda de alguém na mesma curva do rio que agora precisa atravessar.',
				'Uma promessa que não conseguiu cumprir e uma dívida que ainda cobra juros.',
				'Um mapa que muda quando a maré sobe e ninguém sabe quem o fez.',
				'Um nome falso que funcionou por tempo demais.',
			],
		},
	],
	en: [
		{
			question: 'What is the name of the universe where the story takes place?',
			options: ['Vale of Meridian', 'Neon City', 'Isle of Ashes', 'Glass Kingdom'],
		},
		{
			question: 'What is the tone of the story?',
			options: ['Dark fantasy', 'High fantasy', 'Cyberpunk', 'Cosmic horror', 'Noir', 'Science fiction'],
		},
		{
			question: 'What is the protagonist name?',
			options: ['Iris', 'Kael', 'Vera', 'Doran'],
		},
		{
			question: 'How would you describe the protagonist in one sentence?',
			options: [
				'A cartographer of drowned roads, practical and stubborn.',
				'A tired mercenary who trusts only their own steel.',
				'An exiled noble who learned to survive in the harbor.',
				'A detective investigating what the city prefers to forget.',
			],
		},
		{
			question: 'Where and how does the story begin?',
			options: [
				'On a stone bridge that collapsed in the flood, with a ferryman who knows too much.',
				'In a frontier tavern on the night the bell rings without wind.',
				'On an abandoned dock, facing a boat that returned without its crew.',
				'On a snow road, following tracks that should not exist.',
			],
		},
		{
			question: 'What does the protagonist carry from the past?',
			options: [
				'The loss of someone at the same bend of the river they must cross now.',
				'A broken promise and a debt that still collects interest.',
				'A map that changes when the tide rises, made by no one they can name.',
				'A false name that worked for too long.',
			],
		},
	],
};

const GENRE_BY_OPTION: Array<{ needle: RegExp; genre: string; visualStyle: string }> = [
	{ needle: /cyberpunk/i, genre: 'cyberpunk', visualStyle: 'neon noir, rain, reflective surfaces' },
	{ needle: /horror|terror/i, genre: 'cosmic_horror', visualStyle: 'oil painting, deep shadows, wrong geometry' },
	{ needle: /noir/i, genre: 'noir', visualStyle: 'high contrast black and white, hard shadows' },
	{
		needle: /científica|science|sci-?fi/i,
		genre: 'sci_fi_space',
		visualStyle: 'clean industrial sci-fi, volumetric light',
	},
	{
		needle: /alta fantasia|high fantasy/i,
		genre: 'epic_fantasy',
		visualStyle: 'romantic oil painting, sweeping landscapes',
	},
	{
		needle: /sombria|dark fantasy/i,
		genre: 'dark_fantasy',
		visualStyle: 'dark oil painting, lantern light, muted palette',
	},
];

function offlineLanguage(language: Language): 'en' | 'pt' {
	return language === 'pt' ? 'pt' : 'en';
}

function finalConfigFrom(
	history: { question: string; answer: string }[],
	universeType: 'original' | 'existing',
	language: Language
) {
	const pick = (index: number, fallback: string): string => history[index]?.answer?.trim() || fallback;
	const toneAnswer = pick(1, 'Fantasia sombria');
	const matched = GENRE_BY_OPTION.find((entry) => entry.needle.test(toneAnswer));
	const playerName = pick(2, language === 'pt' ? 'Íris' : 'Iris');
	const playerDesc = pick(
		3,
		language === 'pt' ? 'Uma andarilha prática e teimosa.' : 'A practical, stubborn wanderer.'
	);
	return {
		universeName: pick(0, language === 'pt' ? 'Vale de Meridian' : 'Vale of Meridian'),
		universeType,
		playerName,
		playerDesc,
		startSituation: pick(
			4,
			language === 'pt' ? 'Uma ponte desabou e alguém sabe por quê.' : 'A bridge collapsed and someone knows why.'
		),
		background: pick(
			5,
			language === 'pt' ? 'Carrega uma perda que não consegue nomear.' : 'Carries a loss they cannot name.'
		),
		memories: pick(5, language === 'pt' ? 'Lembra do dia em que a água subiu.' : 'Remembers the day the water rose.'),
		genre: matched?.genre ?? 'dark_fantasy',
		visualStyle: matched?.visualStyle ?? 'dark oil painting, lantern light, muted palette',
	};
}

function offlineOnboardingStep(
	history: { question: string; answer: string }[],
	universeType: 'original' | 'existing',
	language: Language
): Record<string, unknown> {
	const questions = OFFLINE_QUESTIONS[offlineLanguage(language)];
	if (history.length >= questions.length) {
		return {
			question:
				language === 'pt' ? 'Mundo pronto. Revise e comece a jornada.' : 'World ready. Review and start the journey.',
			controlType: 'finish',
			isComplete: true,
			finalConfig: finalConfigFrom(history, universeType, language),
		};
	}
	return {
		question: questions[history.length]!.question,
		controlType: 'select',
		options: questions[history.length]!.options,
		isComplete: false,
	};
}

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
	if (isOfflineDesktop()) {
		return offlineOnboardingStep(history, universeType, language);
	}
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
