/**
 * @fileoverview Análise da ação DIGITADA no modo offline (S3 + S4).
 *
 * O d1 responde dificuldade, impossibilidade, veredito e motivo. O motor escreve
 * as chances pela `RUNG_TABLE`; nada de porcentagem sai do modelo.
 *
 * @module services/offline/actions/customAction
 */

import type { ActionRuling, DifficultyRung, GameState, Language, RefusalReason } from '../../../types';
import { assessDifficulty } from '../../ai/difficulty';
import { RUNG_NAMES } from '../../game/difficulty';
import type { DecisionAnswer, DecisionProvider, DecisionQuestion, SceneContext } from '../contracts';
import { buildSceneContext } from '../context';
import { createNarrativeState, narrativeStateFromUnknown, planTurn } from '../narrative';
import {
	DIFFICULTY_LEVELS,
	REFUSAL_REASON_DESCRIPTIONS,
	REFUSAL_REASON_OPTIONS,
	VERDICT_DESCRIPTIONS,
	VERDICT_OPTIONS,
} from '../decision/questions';
import { computeTurnChances, rungFromScore } from '../decision/chances';

export interface OfflineCustomActionResult {
	goodChance: number;
	badChance: number;
	goodHint: string;
	badHint: string;
	reasoning: string;
	ruling?: ActionRuling;
	rung?: DifficultyRung;
	finalRung?: DifficultyRung;
	rungOverflow?: boolean;
}

function readNoul(answers: Record<string, DecisionAnswer>, key: string): number {
	const answer = answers[key];
	return answer?.type === 'noul' ? answer.noul : 0;
}

function readChoice(
	answers: Record<string, DecisionAnswer>,
	key: string,
	allowed: readonly string[]
): string | undefined {
	const answer = answers[key];
	if (answer?.type !== 'choice') return undefined;
	return allowed.includes(answer.choice) ? answer.choice : undefined;
}

/** Frase curta para o jogador — nunca a matemática interna da cascata. */
function reasoningFor(rung: DifficultyRung, language: Language): string {
	const name = language === 'pt' ? RUNG_NAMES[rung].pt : RUNG_NAMES[rung].en;
	if (language === 'pt') return `A ação é ${name.toLowerCase()} nas condições atuais.`;
	if (language === 'en') return `The action is ${name.toLowerCase()} under the current conditions.`;
	return `Difficulty: ${name}.`;
}

/** Perguntas mínimas de S3/S4 (não monta o lote social do turno inteiro). */
export function buildCustomActionQuestions(args: { context: SceneContext; action: string }): {
	state: string;
	questions: Record<string, DecisionQuestion>;
} {
	const state = JSON.stringify({
		scene: {
			kind: args.context.scene.kind,
			objective: args.context.scene.objective.slice(0, 180),
			location: args.context.location.name,
			locationDescription: args.context.location.description.slice(0, 160),
			player: {
				name: args.context.player.name,
				description: args.context.player.description.slice(0, 180),
				condition: args.context.player.hpBand,
			},
			onStage: args.context.onStage.slice(0, 4).map((npc) => ({
				name: npc.name,
				description: npc.description.slice(0, 120),
				want: npc.want?.slice(0, 100),
			})),
			facts: (args.context.facts ?? []).slice(0, 6),
		},
		action: args.action.slice(0, 400),
	});
	return {
		state,
		questions: {
			difficulty: {
				type: 'score',
				instructions: 'How hard is the action described in the state for this character, right now?',
				criteria: [...DIFFICULTY_LEVELS],
			},
			impossible: {
				type: 'noul',
				instructions:
					'Is the action impossible in this story world — physically impossible, absent from this universe, or contradicting an established fact?',
			},
			verdict: {
				type: 'choice',
				instructions: 'If the action cannot happen as described, what should the world do with it?',
				criteria: Object.fromEntries(VERDICT_OPTIONS.map((value) => [value, VERDICT_DESCRIPTIONS[value]])),
			},
			refusal_reason: {
				type: 'choice',
				instructions: 'If the action is stopped, why exactly is it not allowed here?',
				criteria: Object.fromEntries(
					REFUSAL_REASON_OPTIONS.map((value) => [value, REFUSAL_REASON_DESCRIPTIONS[value]])
				),
			},
		},
	};
}

/** Roda a análise local. Nunca lança: em falha, devolve o neutro do app. */
export async function analyzeOfflineAction(args: {
	story: GameState;
	action: string;
	language: Language;
	decision: DecisionProvider;
}): Promise<OfflineCustomActionResult> {
	const { story, action, language, decision } = args;
	const state = story.offlineNarrative
		? narrativeStateFromUnknown(story.offlineNarrative)
		: createNarrativeState({ turn: Math.max(1, story.turnCount || 1) });
	const plan = planTurn({ state, lastOutcome: state.degreeHistory[state.degreeHistory.length - 1] }).plan;
	const context = buildSceneContext({ story, language, plan });
	const batch = buildCustomActionQuestions({ context, action });

	let answers: Record<string, DecisionAnswer> = {};
	try {
		answers = (await decision.decide({ state: batch.state, questions: batch.questions })).answers;
	} catch {
		return { goodChance: 15, badChance: 15, goodHint: '', badHint: '', reasoning: 'offline decision unavailable' };
	}

	const difficultyAnswer = answers.difficulty;
	const modelRung = difficultyAnswer?.type === 'score' ? rungFromScore(difficultyAnswer.score) : 2;
	const confidence = difficultyAnswer?.type === 'score' ? difficultyAnswer.confidence : 0;
	const engineRung = assessDifficulty({}, story).finalRung;
	const chances = computeTurnChances({ rung: modelRung, confidence, engineRung });
	const impossible = readNoul(answers, 'impossible') >= 0.5;
	const verdict = readChoice(answers, 'verdict', VERDICT_OPTIONS);
	const reason = readChoice(answers, 'refusal_reason', REFUSAL_REASON_OPTIONS) as RefusalReason | undefined;

	if (impossible && verdict !== 'translate') {
		const ruling: ActionRuling = { verdict: 'refuse', ...(reason ? { reason } : { reason: 'not_in_world' }) };
		return {
			goodChance: 0,
			badChance: 0,
			goodHint: '',
			badHint: '',
			reasoning:
				language === 'pt' ? 'A ação não é possível neste mundo.' : 'This action is not possible in this world.',
			ruling,
			rungOverflow: true,
		};
	}

	if (impossible && verdict === 'translate') {
		// Temeridade: a ação acontece rebaixada ao pior degrau, com posição
		// `desperate` aplicada pelo motor de turno (S4). Aqui só a dificuldade.
		const assessment = assessDifficulty({ rung: 6 }, story);
		return {
			goodChance: assessment.goodChance,
			badChance: assessment.badChance,
			goodHint: '',
			badHint: '',
			reasoning:
				language === 'pt'
					? 'A ação só acontece de um jeito extremo e custoso.'
					: 'The action only happens in an extreme, costly way.',
			ruling: { verdict: 'translate', ...(reason ? { reason } : {}) },
			rung: 6,
			finalRung: assessment.finalRung,
			rungOverflow: false,
		};
	}

	const assessment = assessDifficulty({ rung: chances.rung }, story);
	const ruling: ActionRuling = { verdict: 'allow' };
	return {
		goodChance: assessment.goodChance,
		badChance: assessment.badChance,
		goodHint: '',
		badHint: '',
		reasoning: reasoningFor(assessment.finalRung, language),
		ruling,
		rung: chances.rung,
		finalRung: assessment.finalRung,
		rungOverflow: false,
	};
}
