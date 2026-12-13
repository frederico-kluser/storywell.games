/**
 * @fileoverview Formatadores do contexto de cena para os micro-prompts locais.
 *
 * A LLM de 1,7B não tem janela sobrando nem capacidade de "deduzir" estado: ela
 * recebe rótulos em faixas (paciência, vínculo, HP), o objetivo da cena, os
 * relógios, as memórias já filtradas e o plano narrativo. Números de regra
 * (paciência exata, chances, degrau) NÃO entram aqui — quem os conhece é o motor.
 *
 * @module services/offline/prompts/context
 */

import type { Language } from '../../../types';
import type { PatienceBand, SceneCharacterContext, SceneClockContext, SceneContext } from '../contracts';

/** Nome do idioma como a LLM entende melhor ("Brazilian Portuguese", não "pt"). */
export const LANGUAGE_NAME: Record<Language, string> = {
	en: 'English',
	pt: 'Brazilian Portuguese',
	es: 'Spanish',
	fr: 'French',
	ru: 'Russian',
	zh: 'Simplified Chinese',
};

const PATIENCE_TEXT: Record<PatienceBand, string> = {
	calm: 'calm and willing to talk',
	guarded: 'guarded, short with words',
	tense: 'tense; one wrong move ends the conversation',
	exhausted: 'at the end of their patience; about to disengage',
};

const HP_TEXT = {
	bloodied: 'badly hurt',
	wounded: 'wounded',
	stable: 'standing, tired',
	full: 'unhurt',
} as const;

const BOND_TEXT = {
	hostile: 'hostile toward the player',
	cold: 'cold toward the player',
	neutral: 'neutral toward the player',
	warm: 'warm toward the player',
	bonded: 'deeply bonded to the player',
} as const;

const CLOCK_PRESSURE = (filled: number, segments: number): string => {
	const ratio = segments > 0 ? filled / segments : 0;
	if (ratio >= 0.75) return 'about to fill';
	if (ratio >= 0.5) return 'half full';
	if (ratio > 0) return 'filling';
	return 'untouched';
};

/** Uma linha por personagem; nada de ficha inteira. */
export function formatCharacter(character: SceneCharacterContext): string {
	const bits: string[] = [`${character.name} (${character.role})`, character.description];
	if (character.want) bits.push(`wants: ${character.want}`);
	if (character.patience) bits.push(`patience: ${PATIENCE_TEXT[character.patience.band]}`);
	if (character.bond) bits.push(`bond: ${BOND_TEXT[character.bond.band]}`);
	if (character.hpBand) bits.push(`condition: ${HP_TEXT[character.hpBand]}`);
	if (character.status) bits.push(`state: ${character.status}`);
	if (character.voiceHint) bits.push(`voice: ${character.voiceHint}`);
	return `- ${bits.join(' | ')}`;
}

export function formatClock(clock: SceneClockContext): string {
	return `- ${clock.name} (${clock.filled}/${clock.segments}, ${CLOCK_PRESSURE(clock.filled, clock.segments)}${clock.hidden ? ', hidden from the player' : ''}; payoff when full: ${clock.payoff})`;
}

/**
 * O bloco de contexto, na ordem que interessa à prosa:
 * cenário → cena → jogador → quem está em cena → pressão → memória → agora.
 */
export function formatSceneContext(context: SceneContext): string {
	const { location, scene, player, arc } = context;
	const lines: string[] = [];

	lines.push('[SETTING]');
	lines.push(
		[
			`Story: ${context.storyTitle}`,
			context.genre ? `Genre: ${context.genre}` : '',
			context.universe ? `Universe: ${context.universe}` : '',
			`Place: ${location.name} — ${location.description}`,
			location.exits.length ? `Exits: ${location.exits.join(', ')}` : '',
		]
			.filter(Boolean)
			.join('\n')
	);

	lines.push('');
	lines.push('[SCENE]');
	lines.push(
		[
			`Kind: ${scene.kind} (${scene.status})`,
			`Objective: ${scene.objective || 'unclear — let the player define it'}`,
			`Interactions spent: ${scene.spent} of ${scene.hardLimit} max (soft limit ${scene.softLimit})`,
		].join('\n')
	);

	lines.push('');
	lines.push('[PLAYER]');
	lines.push(formatCharacter(player));

	lines.push('');
	lines.push('[ON STAGE]');
	lines.push(context.onStage.length ? context.onStage.map(formatCharacter).join('\n') : '- nobody else is present');

	if (scene.clocks.length) {
		lines.push('');
		lines.push('[PRESSURE]');
		lines.push(scene.clocks.map(formatClock).join('\n'));
	}

	if (context.memories.length) {
		lines.push('');
		lines.push('[MEMORY — relevant facts, already filtered]');
		lines.push(context.memories.map((memory) => `- ${memory}`).join('\n'));
	}

	if (context.recentBeats.length) {
		lines.push('');
		lines.push('[RECENTLY]');
		lines.push(context.recentBeats.map((beat) => `- ${beat}`).join('\n'));
	}

	if (context.facts?.length) {
		lines.push('');
		lines.push('[VERIFIED FACTS — never contradict these]');
		lines.push(context.facts.map((fact) => `- ${fact}`).join('\n'));
	}

	lines.push('');
	lines.push('[NARRATIVE ARC]');
	lines.push(
		[
			`Act ${arc.act} of 5, beat: ${arc.beat}`,
			`Target tension: ${arc.tension}/5`,
			`Reward pacing: ${arc.reward.pacing} (${arc.reward.kind}) — ${arc.reward.reason}`,
			`Exploration: ${arc.exploration.allowed ? 'allowed' : 'not now'} (${arc.exploration.kind}) — ${arc.exploration.reason}`,
			arc.directive ? `Directive: ${arc.directive}` : '',
		]
			.filter(Boolean)
			.join('\n')
	);

	return lines.join('\n');
}

/** Instrução de idioma — curta porque ocupa o fim do prompt e pesa em modelos pequenos. */
export function formatLanguageInstruction(language: Language): string {
	return `Write ALL narration and dialogue in ${LANGUAGE_NAME[language]}. Names and invented terms stay as written.`;
}

/** Estimativa conservadora de tokens (~4 caracteres/token). */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/** Estimativa do prompt inteiro (system + user + margem da resposta). */
export function estimatePromptTokens(system: string, user: string): number {
	return estimateTokens(system) + estimateTokens(user) + 24;
}
