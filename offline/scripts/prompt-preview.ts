/**
 * Pré-visualiza os micro-prompts offline sem subir modelo: monta um contexto de
 * cena realista, roda o diretor narrativo e imprime tokens estimados/família.
 *
 * Uso: `npx tsx offline/scripts/prompt-preview.ts [--full]`
 *
 * @module offline/scripts/prompt-preview
 */

import type { OfflineSceneMode, SceneContext } from '../../services/offline/contracts';
import {
	buildPrompt,
	PROMPT_MANIFEST,
	promptCountsByFamily,
	selectGmPrompt,
} from '../../services/offline/prompts/registry';
import { createNarrativeState, planTurn } from '../../services/offline/narrative';

const plan = planTurn({ state: createNarrativeState({ turn: 6 }) }).plan;

const context: SceneContext = {
	language: 'pt',
	storyTitle: 'A Ponte de Cinzas',
	genre: 'dark_fantasy',
	universe: 'Vale de Meridian',
	location: {
		id: 'loc-bridge',
		name: 'Ponte de Cinzas',
		description: 'Três arcos de pedra partidos, névoa subindo do rio e um sino sem badalo.',
		exits: ['Atracadouro do Barqueiro'],
	},
	scene: {
		id: 'scene-1',
		kind: 'dialogue',
		status: 'active',
		objective: 'Descobrir quem cortou a corda da ponte antes do amanhecer.',
		spent: 2,
		softLimit: 4,
		hardLimit: 6,
		clocks: [
			{
				id: 'clock-patience',
				name: 'Paciência de Mestre Vahl',
				filled: 2,
				segments: 4,
				hidden: false,
				payoff: 'Ele fecha o barco e some na névoa.',
			},
		],
	},
	player: {
		id: 'player-1',
		name: 'Íris, a Andarilha',
		role: 'player',
		description: 'Cartógrafa de estradas afogadas, casaco encharcado, mapa de sal nas mãos.',
		hpBand: 'wounded',
	},
	onStage: [
		{
			id: 'npc-1',
			name: 'Mestre Vahl',
			role: 'npc',
			description: 'Barqueiro aposentado, mãos de corda, lanterna sempre acesa.',
			want: 'Que a ponte continue caída: ela esconde o que ele afundou.',
			patience: { band: 'guarded', current: 3, max: 4 },
			bond: { band: 'cold', affection: -15, trust: 5, fear: 10 },
			hpBand: 'stable',
			voiceHint: 'Frases curtas, nunca olha nos olhos.',
		},
	],
	memories: [
		'A ponte norte desabou na cheia, antes de qualquer sabotagem visível.',
		'Vahl mentiu sobre a hora em que fechou o barco.',
	],
	recentBeats: [
		'Íris atravessou o atracadouro e encontrou a corda cortada.',
		'O sino sem badalo tocou uma vez, sem vento.',
	],
	facts: ['A corda foi cortada com lâmina, não arrebentou.', 'A ponte sul continua de pé.'],
	arc: plan,
};

const modes: OfflineSceneMode[] = [
	'exploration',
	'social',
	'combat',
	'climax',
	'stealth',
	'downtime',
	'veto_recovery',
	'critical_pivot',
];
const outcomes = [
	'critical_failure',
	'failure_forward',
	'partial',
	'success_at_cost',
	'success',
	'critical_success',
] as const;

const full = process.argv.includes('--full');
console.log(`Diretor: ${plan.act}/${plan.beat} tensão ${plan.tension} · ${plan.directive}`);
console.log(`Famílias: ${JSON.stringify(promptCountsByFamily())}`);
const rows: Array<{ id: string; tokens: number; maxTokens: number; thinking: boolean }> = [];

for (const [index, mode] of modes.entries()) {
	const id = selectGmPrompt({ mode, tension: plan.tension, critical: mode === 'critical_pivot' });
	const built = buildPrompt(id, {
		context,
		outcome: {
			degree: outcomes[index % outcomes.length],
			position: 'risky',
			effect: 'standard',
			cost: 'Alguém viu você mexer na corda.',
		},
		directive: plan.directive,
		payload: { action: 'Eu examino o corte na corda.' },
	});
	rows.push({ id, tokens: built.estimatedTokens, maxTokens: built.maxTokens, thinking: built.thinking });
	if (full) {
		console.log(`\n===== ${id} =====\n${built.system}\n\n---\n\n${built.user}`);
	}
}

console.table(rows);

const options = buildPrompt('OPTIONS_STANDARD_5', {
	context,
	directive: plan.directive,
	payload: { action: 'Eu examino o corte na corda.' },
});
console.log(`OPTIONS_STANDARD_5 tokens=${options.estimatedTokens}`);
if (full) console.log(`\n===== OPTIONS =====\n${options.system}\n\n---\n\n${options.user}`);

const manifest = PROMPT_MANIFEST;
console.log(`Prompts chamáveis: ${manifest.length} (esperado 24) + 6 blocos de grau`);
