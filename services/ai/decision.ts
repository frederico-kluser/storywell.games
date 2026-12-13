/**
 * @fileoverview Decisão tipada no site — Liquid d1.3-ultra via Decisions API.
 *
 * O d1 NÃO escreve texto: responde `choice`/`score` com probabilidade. Aqui ele
 * decide o que é decisão (veredito e dificuldade) e o motor do jogo continua
 * escrevendo as chances. Se a Decisions API não estiver disponível para a conta,
 * o chamador segue pelo caminho de chat — a decisão é enriquecimento, não um
 * ponto único de falha.
 *
 * @module services/ai/decision
 */

import { DECISION_MODEL } from '../../constants/models';
import { decide } from '../providers';
import type { DecisionAnswer, DecisionQuestion, DecisionRequest, ProviderCredentials } from '../providers/contracts';
import { assessDifficultyWithVeto } from './difficulty';
import type { ActionOption, ActionRuling, DifficultyRung, GameState, Language } from '../../types';
import { RUNG_NAMES } from '../game/difficulty';

const CONFIDENCE_FLOOR = 0.35;

/** Rótulos do degrau na ordem exata que a API score espera (0..6). */
const RUNG_CRITERIA = [
	'Routine, almost certain to work.',
	'Simple, one favorable circumstance away from working.',
	'Standard, contested but clearly possible.',
	'Demanding, needs competence and some luck.',
	'Difficult, real risk of failure and cost.',
	'Formidable, only a narrow path works.',
	'Heroic, borderline impossible without exceptional luck.',
] as const;

const VERDICT_CRITERIA: Record<'allow' | 'translate' | 'refuse', string> = {
	allow: 'The action is physically and socially possible in this world and does not contradict established facts.',
	translate: 'The action is possible but must be reinterpreted as a nearby plausible action.',
	refuse: 'The action is impossible here, targets someone off-stage, contradicts a fact, or breaks the genre.',
};

const REFUSAL_CRITERIA: Record<string, string> = {
	not_in_world: 'The world does not contain this element or capability.',
	character_cannot: 'The character lacks the body, skill, item, or knowledge right now.',
	contradicts_fact: 'The established state already denies this action.',
	off_stage: 'The target of the action is not present in the scene.',
	breaks_tone: 'The action imports an element the universe explicitly excludes.',
};

interface DecisionAnalysis {
	verdict: 'allow' | 'translate' | 'refuse';
	verdictConfidence: number;
	rung?: DifficultyRung;
	difficultyConfidence: number;
	statKey?: string;
	reason?: string;
}

const compactPlayer = (gameState: GameState) => {
	const player = gameState.characters?.[gameState.playerCharacterId];
	return {
		name: player?.name ?? 'Player',
		description: (player?.description ?? '').slice(0, 240),
		stats: player?.stats ?? {},
	};
};

const compactScene = (gameState: GameState) => ({
	location:
		gameState.locations?.[gameState.currentLocationId ?? '']?.name ??
		gameState.locations?.[gameState.currentLocationId ?? '']?.description ??
		'unknown',
	objective: gameState.scene?.objective ?? '',
	kind: gameState.scene?.kind ?? 'exploration',
	participants: (gameState.scene?.participantIds ?? [])
		.map((id) => gameState.characters?.[id]?.name)
		.filter((name): name is string => Boolean(name))
		.slice(0, 6),
	recent: (gameState.messages ?? []).slice(-4).map((message) => message.text.slice(0, 220)),
});

/** Estado compacto: o d1 lê narrativa, não o save inteiro. */
export const buildActionDecisionState = (gameState: GameState, action: string, language: Language): string =>
	JSON.stringify({
		language,
		action: action.slice(0, 500),
		player: compactPlayer(gameState),
		scene: compactScene(gameState),
		npcs: Object.values(gameState.characters ?? {})
			.filter((character) => !character.isPlayer)
			.slice(0, 4)
			.map((character) => ({
				name: character.name,
				description: (character.description ?? '').slice(0, 160),
			})),
	});

const statQuestion = (gameState: GameState): DecisionQuestion | null => {
	const stats = gameState.characters?.[gameState.playerCharacterId]?.stats;
	if (!stats) return null;
	const keys = Object.keys(stats).slice(0, 8);
	if (keys.length === 0) return null;
	const criteria: Record<string, string> = { none: 'The difficulty does not depend on one of these stats.' };
	for (const key of keys) criteria[key] = `The action tests the player's ${key}.`;
	return { type: 'choice', instructions: 'Which player stat does this action test, if any?', criteria };
};

/** Perguntas do veredito + dificuldade de uma ação digitada. */
export function buildActionDecisionQuestions(gameState: GameState): Record<string, DecisionQuestion> {
	const questions: Record<string, DecisionQuestion> = {
		verdict: {
			type: 'choice',
			instructions: 'Should the game master allow, translate, or refuse this action?',
			criteria: VERDICT_CRITERIA,
		},
		difficulty: {
			type: 'score',
			instructions: 'How hard is this action under the current fiction and the player state?',
			criteria: RUNG_CRITERIA,
		},
		refusal_reason: {
			type: 'choice',
			instructions: 'If the verdict is refuse, which is the single best refusal category?',
			criteria: REFUSAL_CRITERIA,
		},
	};
	const stat = statQuestion(gameState);
	if (stat) questions.stat = stat;
	return questions;
}

/** Perguntas de dificuldade para as opções já geradas pelo modelo de texto. */
export function buildOptionsDecisionQuestions(
	gameState: GameState,
	options: readonly ActionOption[]
): Record<string, DecisionQuestion> {
	const questions: Record<string, DecisionQuestion> = {};
	options.forEach((option, index) => {
		questions[`option_${index}`] = {
			type: 'score',
			instructions: `How hard is option ${index + 1}: "${option.text.slice(0, 220)}"?`,
			criteria: RUNG_CRITERIA,
		};
	});
	return questions;
}

const readChoice = (
	answers: Record<string, DecisionAnswer>,
	key: string
): { label: string; confidence: number } | null => {
	const answer = answers[key];
	if (!answer || answer.type !== 'choice') return null;
	return { label: answer.choice, confidence: answer.confidence };
};

const readScore = (
	answers: Record<string, DecisionAnswer>,
	key: string
): { score: number; confidence: number } | null => {
	const answer = answers[key];
	if (!answer || answer.type !== 'score') return null;
	return { score: answer.score, confidence: answer.confidence };
};

const clampRung = (score: number): DifficultyRung => {
	const rounded = Math.round(score);
	return Math.max(0, Math.min(6, rounded)) as DifficultyRung;
};

const reasonFor = (rung: DifficultyRung, language: Language): string => {
	const names = RUNG_NAMES[rung];
	const label = language === 'pt' ? names.pt : names.en;
	if (language === 'pt') return `Dificuldade ${label.toLowerCase()} para esta ação no estado atual.`;
	return `${label} difficulty for this action in the current state.`;
};

const credentialsFor = (apiKey: string): ProviderCredentials => ({ openrouter: apiKey });

/**
 * Analisa uma ação digitada com o d1. Nunca lança: devolve `null` quando a
 * decisão não está disponível ou não tem confiança suficiente.
 */
export async function analyzeActionWithDecision(
	apiKey: string,
	gameState: GameState,
	action: string,
	language: Language,
	signal?: AbortSignal
): Promise<DecisionAnalysis | null> {
	try {
		const request: DecisionRequest = {
			model: DECISION_MODEL,
			state: buildActionDecisionState(gameState, action, language),
			questions: buildActionDecisionQuestions(gameState),
			...(signal ? { signal } : {}),
			label: 'custom-action',
		};
		const response = await decide(request, credentialsFor(apiKey));
		const verdict = readChoice(response.answers, 'verdict');
		if (!verdict || verdict.confidence < CONFIDENCE_FLOOR) return null;
		if (!(verdict.label in VERDICT_CRITERIA)) return null;
		const difficulty = readScore(response.answers, 'difficulty');
		const stat = readChoice(response.answers, 'stat');
		const rung = difficulty && difficulty.confidence >= CONFIDENCE_FLOOR ? clampRung(difficulty.score) : undefined;
		return {
			verdict: verdict.label as DecisionAnalysis['verdict'],
			verdictConfidence: verdict.confidence,
			difficultyConfidence: difficulty?.confidence ?? 0,
			...(rung !== undefined ? { rung } : {}),
			...(stat && stat.confidence >= CONFIDENCE_FLOOR && stat.label !== 'none' ? { statKey: stat.label } : {}),
			...(rung !== undefined ? { reason: reasonFor(rung, language) } : {}),
		};
	} catch (error) {
		console.warn('[Decision] d1.3-ultra indisponível; seguindo pelo caminho de chat.', error);
		return null;
	}
}

/**
 * Aplica o d1 às opções: uma chamada score para N opções. Só substitui o degrau
 * quando a confiança passa do piso; caso contrário preserva o rótulo do texto.
 */
export async function scoreActionOptionsWithDecision(
	apiKey: string,
	gameState: GameState,
	options: readonly ActionOption[],
	language: Language,
	signal?: AbortSignal
): Promise<ActionOption[]> {
	if (options.length === 0) return [...options];
	try {
		const request: DecisionRequest = {
			model: DECISION_MODEL,
			state: JSON.stringify({
				language,
				player: compactPlayer(gameState),
				scene: compactScene(gameState),
				options: options.map((option) => option.text),
			}),
			questions: buildOptionsDecisionQuestions(gameState, options),
			...(signal ? { signal } : {}),
			label: 'action-options',
		};
		const response = await decide(request, credentialsFor(apiKey));
		return options.map((option, index) => {
			const score = readScore(response.answers, `option_${index}`);
			if (!score || score.confidence < CONFIDENCE_FLOOR) return option;
			const rung = clampRung(score.score);
			return { ...option, ...applyDifficulty(rung, gameState) };
		});
	} catch (error) {
		console.warn('[Decision] score das opções indisponível; mantendo rótulos do texto.', error);
		return [...options];
	}
}

const applyDifficulty = (
	rung: DifficultyRung,
	gameState: GameState
): Pick<ActionOption, 'difficulty' | 'goodChance' | 'badChance'> => {
	const { assessment } = assessDifficultyWithVeto({ rung }, gameState);
	return {
		difficulty: assessment,
		goodChance: assessment.goodChance,
		badChance: assessment.badChance,
	};
};

/** Reexport para quem precisa montar o `ruling` de allow a partir do d1. */
export const allowRuling = (): ActionRuling => ({ verdict: 'allow' });
