/**
 * @fileoverview Lote de decisão para as opções de ação.
 *
 * As opções são escritas pelo LFM3 SEM números; o d1-2B pontua cada uma no mesmo
 * `score` de 6 níveis usado para a ação digitada. Uma chamada, N perguntas.
 *
 * @module services/offline/decision/optionsBatch
 */

import type { GameState } from '../../../types';
import type { DecisionQuestion, SceneContext } from '../contracts';
import { DIFFICULTY_LEVELS } from './questions';

export interface OptionScoreInput {
	context: SceneContext;
	story: GameState;
	options: string[];
}

export interface OptionScoreBatch {
	state: string;
	questions: Record<string, DecisionQuestion>;
}

/** Monta o lote `opt_<i>` (score 0..6) para as opções do turno. */
export function buildOptionScoreBatch(input: OptionScoreInput): OptionScoreBatch {
	const { context } = input;
	const state = JSON.stringify({
		scene: {
			kind: context.scene.kind,
			objective: context.scene.objective.slice(0, 180),
			location: context.location.name,
			player: context.player.name,
			playerCondition: context.player.hpBand,
			onStage: context.onStage.slice(0, 4).map((npc) => ({
				name: npc.name,
				want: npc.want?.slice(0, 120),
				patience: npc.patience?.band,
			})),
		},
		options: input.options.slice(0, 6),
	});
	const questions: Record<string, DecisionQuestion> = {};
	input.options.forEach((text, index) => {
		questions[`opt_${index}`] = {
			type: 'score',
			instructions: `How hard is this action for the player right now? Option ${index + 1}: "${text.slice(0, 220)}"`,
			criteria: [...DIFFICULTY_LEVELS],
		};
	});
	return { state, questions };
}
