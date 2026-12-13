/**
 * @fileoverview Opções de ação no modo offline.
 *
 * 1. o LFM3 escreve 3–5 opções em JSON (sem números, sem dificuldade);
 * 2. o d1-2B pontua todas em UM lote (`score` 0..6);
 * 3. o motor escreve `goodChance`/`badChance` pela `RUNG_TABLE` e monta o
 *    `DifficultyAssessment` que a UI e `resolveAction` já conhecem.
 *
 * @module services/offline/actions/options
 */

import type { ActionIntent, ActionOption, DifficultyAssessment, GameState, Language } from '../../../types';
import { assessDifficulty } from '../../ai/difficulty';
import { cleanJsonString } from '../../../utils/helpers';
import type { DecisionProvider, NarrativePlan, SceneContext, TextProvider } from '../contracts';
import { buildSceneContext } from '../context';
import { createNarrativeState, narrativeStateFromUnknown, planTurn } from '../narrative';
import { buildPrompt, selectOptionsPrompt } from '../prompts/registry';
import { buildOptionScoreBatch } from '../decision/optionsBatch';
import { computeTurnChances, rungFromScore } from '../decision/chances';

const VALID_INTENTS: readonly ActionIntent[] = ['PRESS', 'LEVERAGE', 'PROBE', 'SIDESTEP', 'ESCALATE'];

const DEFAULT_OPTIONS: Record<Language, string[]> = {
	en: ['Look around', 'Talk to someone', 'Move forward', 'Check inventory', 'Wait and observe'],
	pt: ['Olhar ao redor', 'Falar com alguém', 'Seguir em frente', 'Verificar inventário', 'Esperar e observar'],
	es: ['Mirar alrededor', 'Hablar con alguien', 'Avanzar', 'Revisar inventario', 'Esperar y observar'],
	fr: ['Regarder autour de soi', 'Parler à quelqu’un', 'Avancer', 'Vérifier l’inventaire', 'Attendre et observer'],
	ru: ['Осмотреться', 'Заговорить с кем-нибудь', 'Идти вперёд', 'Проверить инвентарь', 'Подождать и понаблюдать'],
	zh: ['环顾四周', '与人交谈', '继续前进', '查看物品栏', '等待并观察'],
};

export function fallbackOptions(language: Language): ActionOption[] {
	return DEFAULT_OPTIONS[language].map((text) => ({ text, goodChance: 10, badChance: 5, goodHint: '', badHint: '' }));
}

interface ParsedOption {
	text: string;
	intent?: ActionIntent;
}

function parseOptions(text: string, expected: number): ParsedOption[] {
	const candidates: ParsedOption[] = [];
	const clean = (value: string): string =>
		value
			.replace(/^(?:PRESS|LEVERAGE|PROBE|SIDESTEP|ESCALATE)\s*[:\-–—]\s*/i, '')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 160);
	const push = (value: unknown): void => {
		if (typeof value === 'string' && value.trim()) {
			candidates.push({ text: clean(value) });
			return;
		}
		if (value && typeof value === 'object') {
			const record = value as Record<string, unknown>;
			const optionText = typeof record.text === 'string' ? record.text.trim() : '';
			if (!optionText) return;
			const intent = typeof record.intent === 'string' ? record.intent.toUpperCase() : '';
			candidates.push({
				text: clean(optionText),
				...(VALID_INTENTS.includes(intent as ActionIntent) ? { intent: intent as ActionIntent } : {}),
			});
		}
	};
	try {
		const parsed = JSON.parse(cleanJsonString(text)) as unknown;
		if (Array.isArray(parsed)) parsed.forEach(push);
		else if (parsed && typeof parsed === 'object') {
			const record = parsed as Record<string, unknown>;
			if (Array.isArray(record.options)) record.options.forEach(push);
		}
	} catch {
		// Um JSON quebrado não derruba o turno: cai no fallback abaixo.
	}
	return candidates.slice(0, expected);
}

function assessmentFor(story: GameState, rung: number): DifficultyAssessment {
	return assessDifficulty({ rung }, story);
}

/**
 * Gera as opções com prosa local e devolve-as já com dificuldade do motor.
 * Nunca lança por falha do modelo: devolve o fallback do idioma.
 */
export async function generateOfflineOptions(args: {
	story: GameState;
	language: Language;
	decision: DecisionProvider;
	text: TextProvider;
	previousOptions?: string[];
	plan?: NarrativePlan;
	context?: SceneContext;
}): Promise<ActionOption[]> {
	const { story, language } = args;
	const state = story.offlineNarrative
		? narrativeStateFromUnknown(story.offlineNarrative)
		: createNarrativeState({ turn: Math.max(1, story.turnCount || 1) });
	const plan = args.plan ?? planTurn({ state, lastOutcome: state.degreeHistory[state.degreeHistory.length - 1] }).plan;
	const context = args.context ?? buildSceneContext({ story, language, plan });
	const lastNpc = context.onStage.find((npc) => (npc.patience?.current ?? 99) <= 2);
	const promptId = selectOptionsPrompt({
		mode: plan.modeBias,
		sceneKind: context.scene.kind,
		socialPressure: Boolean(lastNpc),
		critical: plan.tension >= 5 || plan.beat === 'climax',
		combatDecision: context.scene.kind === 'combat' && plan.tension >= 5,
	});
	const expected = promptId === 'OPTIONS_COMBAT_DECISION_3' ? 3 : 5;
	const built = buildPrompt(promptId, {
		context,
		directive: plan.directive,
		payload: { previousOptions: args.previousOptions ?? [] },
	});

	let generated = parseOptions('', expected);
	try {
		const result = await args.text.generate({
			system: built.system,
			user: built.user,
			maxTokens: built.maxTokens,
			temperature: built.temperature,
			thinking: false,
			jsonMode: true,
		});
		generated = parseOptions(result.text, expected);
	} catch {
		generated = [];
	}
	if (generated.length < Math.min(3, expected)) return fallbackOptions(language);

	const batch = buildOptionScoreBatch({
		context,
		story,
		options: generated.map((option) => option.text),
	});
	const engineRung = assessDifficulty({}, story).finalRung;
	let scores: Array<{ rung: number; confidence: number }> = generated.map(() => ({ rung: 2, confidence: 0 }));
	try {
		const result = await args.decision.decide({ state: batch.state, questions: batch.questions });
		scores = generated.map((_, index) => {
			const answer = result.answers[`opt_${index}`];
			if (answer?.type !== 'score') return { rung: 2, confidence: 0 };
			return { rung: rungFromScore(answer.score), confidence: answer.confidence };
		});
	} catch {
		scores = generated.map(() => ({ rung: 2, confidence: 0 }));
	}

	return generated.map((option, index) => {
		const score = scores[index] ?? { rung: 2, confidence: 0 };
		const chances = computeTurnChances({
			rung: score.rung as 0 | 1 | 2 | 3 | 4 | 5 | 6,
			confidence: score.confidence,
			engineRung,
		});
		const difficulty = assessmentFor(story, chances.rung);
		return {
			text: option.text,
			goodChance: difficulty.goodChance,
			badChance: difficulty.badChance,
			goodHint: '',
			badHint: '',
			...(option.intent ? { intent: option.intent } : {}),
			difficulty,
		} satisfies ActionOption;
	});
}
