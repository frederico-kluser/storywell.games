/**
 * @fileoverview Os 8 micro-prompts de mestragem do modo offline.
 *
 * Cada definição entrega um prompt de 300–650 tokens para o LFM3-1.7B. O bloco
 * `system` é estável de propósito (persona + regras do modo) para servir de prefixo
 * de KV cache entre turnos do mesmo modo. O bloco `user` traz o estado da cena já
 * formatado, o grau JÁ RESOLVIDO pelo motor, a diretriz do diretor narrativo, as
 * regras de saída e um exemplo curto de voz.
 *
 * O que este arquivo NUNCA faz: pedir porcentagem, rolagem, degrau de dificuldade
 * ou valor de paciência; decidir sucesso/falha; escrever a ação, o pensamento ou a
 * fala do jogador. Essas proibições são contrato do projeto (`docs/rpg-design-guidelines.md`,
 * regra zero), não preferência de estilo — por isso estão repetidas em `GM_OUTPUT_RULES`.
 *
 * @module services/offline/prompts/gm
 */

import type { GmPromptId, PromptBuildInput, PromptDefinition, PromptOutcome } from '../contracts';
import { formatLanguageInstruction, formatSceneContext } from './context';
import { outcomeBlockFor } from './outcome';

/** Persona estável do GM. Fica no início do `system` para o KV cache aproveitar. */
const GM_PERSONA = [
	'You are the Game Master of a personal text RPG, writing for one player.',
	'The engine has already resolved every rule; you only narrate what happened.',
	'Write in second person, present tense, in short vivid prose.',
].join('\n');

/** Regras de saída válidas para todos os modos. Curto porque modelo de 1,7B decora. */
const GM_OUTPUT_RULES = [
	'- Narrate only the resolved outcome above; with no degree, set the scene.',
	'- Never state probability, die result, difficulty, patience value or exact statistic.',
	'- Never mention rules or the engine.',
	"- Never write the player character's actions, thoughts or dialogue.",
	'- Never contradict [VERIFIED FACTS].',
	'- End on a concrete situation the player can act on.',
	'- Prose only: no JSON, no headings, no bullets.',
].join('\n');

/**
 * O grau vira texto normativo. Sem grau, o prompt é declaradamente de
 * setup/descrição — nunca de sucesso inventado.
 */
function formatResolvedOutcome(outcome?: PromptOutcome): string {
	if (!outcome) {
		return [
			'The engine resolved no degree for this turn.',
			'This prompt is setup and description only: do not invent a success, a failure or a cost.',
		].join('\n');
	}

	const lines = [outcomeBlockFor(outcome.degree)];
	lines.push(`Position: ${outcome.position}; effect: ${outcome.effect} — scale only, never name them.`);
	if (outcome.cost) {
		lines.push(`Cost applied: ${outcome.cost}`);
	}
	if (outcome.advancedClockIds?.length) {
		lines.push(`Clock advanced: ${outcome.advancedClockIds.join(', ')}.`);
	}
	return lines.join('\n');
}

interface GmModeSpec {
	id: GmPromptId;
	/** Regras do modo; entram no `system` depois da persona. */
	rules: string;
	/** Exemplo de voz, nunca de conteúdo a copiar. */
	example: string;
	maxTokens: number;
	thinking?: boolean;
}

function buildGmPrompt(spec: GmModeSpec, input: PromptBuildInput): { system: string; user: string } {
	const blocks: string[] = [
		'[SCENE CONTEXT]',
		formatSceneContext(input.context),
		'',
		'[OUTCOME — ALREADY RESOLVED BY THE ENGINE]',
		formatResolvedOutcome(input.outcome),
	];

	if (input.directive?.trim()) {
		blocks.push('', '[DIRECTIVE]', input.directive.trim());
	}

	blocks.push(
		'',
		'[YOU MUST]',
		GM_OUTPUT_RULES,
		'',
		'[EXAMPLE]',
		spec.example,
		'',
		formatLanguageInstruction(input.context.language)
	);

	return {
		system: `${GM_PERSONA}\n\n${spec.rules}`,
		user: blocks.join('\n'),
	};
}

function gmDefinition(spec: GmModeSpec): PromptDefinition {
	return {
		id: spec.id,
		family: 'gm',
		targetTokens: [300, 650],
		maxTokens: spec.maxTokens,
		temperature: 0.7,
		thinking: spec.thinking ?? false,
		build: (input) => buildGmPrompt(spec, input),
	};
}

/** 8 modos de mestragem. O modelo de decisão escolhe UM por turno. */
export const GM_PROMPTS: Record<GmPromptId, PromptDefinition> = {
	GM_EXPLORATION_ATMOSPHERE: gmDefinition({
		id: 'GM_EXPLORATION_ATMOSPHERE',
		rules: [
			'MODE — EXPLORATION AND ATMOSPHERE.',
			'- Pace is calm; the place is worth looking at and nothing is attacking yet.',
			'- Exactly two short paragraphs; one telling sensory detail each, not five senses.',
			'- One concrete investigation hook: something to touch, read, follow or ask about.',
			'- End on a decision point the scene now demands.',
		].join('\n'),
		example: 'The cut rope hangs over the well. Below, a light that is not the moon moves when you do.',
		maxTokens: 300,
	}),
	GM_SOCIAL_NEGOTIATION: gmDefinition({
		id: 'GM_SOCIAL_NEGOTIATION',
		rules: [
			'MODE — SOCIAL NEGOTIATION.',
			'- The NPC speaks directly; body language answers before words.',
			'- Drive every line with the NPC "wants" line: they push for it and do not wait.',
			'- If patience is tense or exhausted, show impatience in behavior — a hand on the door, a cut sentence — never a number.',
			'- Keep it short; no speeches. End on the NPC demand, offer or refusal.',
		].join('\n'),
		example: 'Vahl sets his cup down. "Ask the guard, then. I am done being the one who speaks."',
		maxTokens: 260,
	}),
	GM_COMBAT_TACTICAL_EXCHANGE: gmDefinition({
		id: 'GM_COMBAT_TACTICAL_EXCHANGE',
		rules: [
			'MODE — COMBAT, TACTICAL EXCHANGE.',
			'- Kinetic and short: at most 120 words. No monologues, no speeches, no analysis.',
			'- Turn position and effect into physical impact: who is pushed, what breaks, what the ground does.',
			'- Name at least one real relative position.',
			'- The opposition reacts inside the same beat. End on the next opening or danger.',
		].join('\n'),
		example: 'The table takes the blow meant for your ribs; splinters spray and the guard swings again.',
		maxTokens: 240,
	}),
	GM_COMBAT_CLIMAX_DECISION_BEAT: gmDefinition({
		id: 'GM_COMBAT_CLIMAX_DECISION_BEAT',
		rules: [
			'MODE — COMBAT CLIMAX, DECISION BEAT.',
			'- Escalation is at its peak: this beat decides how the fight ends.',
			'- Drive toward one of three exits — a costly victory, an escape or a surrender. No stalling, no reset.',
			'- Spend the stakes: someone is badly hurt, something is burning, time is almost gone.',
			'- End on the fork: fight on, get out or talk.',
		].join('\n'),
		example:
			'The bridge cable snaps strand by strand. Vahl is on the far side, one hand out — and the guard is closer to him.',
		maxTokens: 260,
	}),
	GM_CRITICAL_MOMENT_PIVOT: gmDefinition({
		id: 'GM_CRITICAL_MOMENT_PIVOT',
		rules: [
			'MODE — CRITICAL MOMENT, PIVOT.',
			'- The story turns on this turn: a permanent change, not a setback.',
			'- Make the consequence named and irreversible: a death, a broken alliance, a truth that cannot be unheard.',
			'- Give weight room: one character reaction lands fully, body before words.',
			'- No new rule or mechanic. End where the new normal begins — a concrete situation to answer.',
		].join('\n'),
		example: 'Vahl looks at the cut rope, then at you, and something behind his eyes closes for good.',
		maxTokens: 320,
		thinking: true,
	}),
	GM_STEALTH_INFILTRATION: gmDefinition({
		id: 'GM_STEALTH_INFILTRATION',
		rules: [
			'MODE — STEALTH AND INFILTRATION.',
			'- Track only sound, cover and line of sight; every description touches at least one.',
			'- The world is loud in small ways: a creak, a hinge, a breath held too long.',
			'- A partial result raises the alarm without ending the scene — a guard looks up, a dog growls, a lamp turns.',
			'- End on the nearest thing that could give them away.',
		].join('\n'),
		example: 'A hinge complains two rooms away. The lamp in the corridor tilts toward your shadow.',
		maxTokens: 260,
	}),
	GM_DOWNTIME_REFLECTION: gmDefinition({
		id: 'GM_DOWNTIME_REFLECTION',
		rules: [
			'MODE — DOWNTIME AND REFLECTION.',
			'- Slow the pace: fewer events, longer light, small domestic details.',
			'- Deepen active bonds; an NPC shares something that costs them to share.',
			"- Let the player's condition show quietly: an ache, counted supplies, the road ahead.",
			'- Seed the next arc with one quiet image, name or promise. End on a small human decision.',
		].join('\n'),
		example: "The fire burns to coals. Vahl turns the empty cup and says his brother's name, once.",
		maxTokens: 280,
	}),
	GM_VETO_RECOVERY_OR_TRANSLATE: gmDefinition({
		id: 'GM_VETO_RECOVERY_OR_TRANSLATE',
		rules: [
			'MODE — IMPOSSIBLE ACTION, RECOVER OR TRANSLATE.',
			'- The engine judged it impossible or extreme. The world answers in its own logic: a burned bridge, a locked law.',
			'- Translate the intent into the nearest thing the world allows; show what changed.',
			'- Dramatic, never condescending: no scolding, no explaining the system, no "you cannot".',
			'- Invent no new mechanic; end on the side door that is open.',
		].join('\n'),
		example: 'The gate does not care that the bridge burned. There is a rope, there is the current.',
		maxTokens: 280,
	}),
};
