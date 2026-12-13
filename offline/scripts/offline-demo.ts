/**
 * Integração REAL da edição offline: sobe o llama-server, carrega d1-2B e
 * LFM3-1.7B e roda turnos completos com o diretor narrativo, o lote de decisão,
 * o micro-prompt escolhido, o sorteio do motor, a prosa e a auditoria.
 *
 * Uso: `npx tsx offline/scripts/offline-demo.ts`
 *
 * O script FALHA (exit 1) se qualquer invariante do turno quebrar — é o gate de
 * integração da edição offline, não uma demo decorativa.
 *
 * @module offline/scripts/offline-demo
 */

import type { ActionOutcome, Character, GameState, Location, SceneState } from '../../types';
import { MessageType } from '../../types';
import { createDecisionProvider } from '../runtime/decision';
import { startDecisionEngine, startTextEngine } from '../runtime/engine';
import { resolveModel } from '../runtime/models';
import { createTextProvider } from '../runtime/text';
import { runOfflineTurn } from '../../services/offline/turn/orchestrator';
import type { OfflineTurnResult } from '../../services/offline/contracts';
import { narrativeStateFromUnknown } from '../../services/offline/narrative';

const DEGREES: ActionOutcome['degree'][] = [
	'critical_success',
	'success',
	'success_at_cost',
	'partial',
	'failure_forward',
	'critical_failure',
];

function character(overrides: Partial<Character> & Pick<Character, 'id' | 'name'>): Character {
	return {
		description: 'A person with a stake in this place.',
		isPlayer: false,
		locationId: 'loc_bridge',
		stats: { hp: 30, maxHp: 30, gold: 5 },
		inventory: [],
		relationships: {},
		state: 'idle',
		avatarColor: '#44403c',
		...overrides,
	};
}

function fixture(): GameState {
	const location: Location = {
		id: 'loc_bridge',
		name: 'Ponte de Cinzas',
		description: 'Três arcos de pedra partidos, névoa subindo do rio e um sino sem badalo.',
		connectedLocationIds: [],
	};
	const scene: SceneState = {
		id: 'scene_1',
		kind: 'dialogue',
		status: 'active',
		objective: 'Descobrir quem cortou a corda da ponte antes do amanhecer.',
		participantIds: ['player_1', 'npc_vahl'],
		locationId: location.id,
		budget: { spent: 0, softLimit: 4, hardLimit: 6 },
		startedTurn: 1,
		clocks: [
			{
				id: 'clock_patience',
				name: 'Paciência de Mestre Vahl',
				filled: 1,
				segments: 4,
				hidden: false,
				createdTurn: 1,
				payoff: 'Ele fecha o barco e some na névoa.',
			},
		],
	};
	return {
		id: 'offline_demo',
		title: 'A Ponte de Cinzas',
		turnCount: 1,
		lastPlayed: Date.now(),
		config: {
			universeType: 'original',
			universeName: 'Vale de Meridian',
			combatStyle: 'descriptive',
			dialogueHeavy: true,
			language: 'pt',
			genre: 'dark_fantasy',
		},
		characters: {
			player_1: character({
				id: 'player_1',
				name: 'Íris, a Andarilha',
				description: 'Cartógrafa de estradas afogadas, casaco encharcado, mapa de sal nas mãos.',
				isPlayer: true,
				stats: { hp: 62, maxHp: 100, gold: 37 },
			}),
			npc_vahl: character({
				id: 'npc_vahl',
				name: 'Mestre Vahl',
				description: 'Barqueiro aposentado, mãos de corda, lanterna sempre acesa.',
				state: 'talking',
				stats: { hp: 40, maxHp: 40, gold: 120 },
			}),
		},
		locations: { loc_bridge: location },
		messages: [
			{
				id: 'm1',
				senderId: 'GM',
				text: 'A névoa sobe do rio e cobre a ponte partida. Vahl espera encostado no barco, a lanterna apontada para você.',
				type: MessageType.NARRATION,
				timestamp: Date.now(),
				pageNumber: 1,
			},
		],
		events: [],
		playerCharacterId: 'player_1',
		currentLocationId: location.id,
		scene,
		npcSocial: {
			npc_vahl: {
				characterId: 'npc_vahl',
				role: 'gatekeeper',
				patience: 3,
				patienceMax: 4,
				status: 'engaged',
				want: 'Que a ponte continue caída: ela esconde o que ele afundou.',
				wantProgress: 0,
				interests: ['o barco', 'a maré'],
				topicsCovered: [],
				refusedDemands: [],
				lastInteractionTurn: 1,
			},
		},
		bonds: {
			'npc_vahl->player_1': {
				fromId: 'npc_vahl',
				toId: 'player_1',
				affection: -15,
				trust: 5,
				fear: 10,
				lastEventTurn: 1,
				note: 'Desconfia que Íris saiba do barco afundado.',
			},
		},
		memories: [
			{
				id: 'mem1',
				gameId: 'offline_demo',
				kind: 'discovery',
				text: 'A corda da ponte foi cortada com lâmina, não arrebentou com a cheia.',
				participantIds: ['player_1'],
				locationId: 'loc_bridge',
				keywords: ['corda', 'ponte'],
				importance: 5,
				turn: 1,
				lastAccessTurn: 1,
				status: 'open',
				pinned: false,
			},
		],
	};
}

function assert(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(`ASSERT: ${message}`);
}

function validate(result: OfflineTurnResult): void {
	assert(result.narration.trim().length >= 40, `narração curta (${result.narration.length})`);
	assert(DEGREES.includes(result.outcome.degree), `grau inválido ${result.outcome.degree}`);
	assert(result.promptId.startsWith('GM_'), `prompt inválido ${result.promptId}`);
	const sum = result.chances.bands.reduce((total, band) => total + band.probability, 0);
	assert(Math.abs(sum - 1) < 1e-9, `bandas não somam 1 (${sum})`);
	assert(result.chances.rung >= 0 && result.chances.rung <= 6, `degrau inválido ${result.chances.rung}`);
	assert(result.usage.textLatencyMs > 0, 'latência de texto não medida');
	assert(result.plan.act >= 1 && result.plan.act <= 5, `ato inválido ${result.plan.act}`);
}

async function main(): Promise<void> {
	const textModel = resolveModel('lfm3-1.7b');
	const decisionModel = resolveModel('d1-2b');
	if (!textModel || !decisionModel) throw new Error('modelos ausentes: rode `npm run offline:models`');

	console.log('[offline] subindo motores...');
	const textEngine = await startTextEngine(textModel, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	const decisionEngine = await startDecisionEngine(decisionModel, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	console.log(`[offline] prosa ${textEngine.endpoint.baseUrl} · decisão ${decisionEngine.endpoint.baseUrl}`);

	try {
		const text = createTextProvider(textEngine);
		const decision = createDecisionProvider(decisionEngine);
		const story = fixture();
		const actions = [
			'Eu examino o corte na corda e pergunto a Vahl o que ele viu.',
			'Eu ofereço o mapa de sal em troca da verdade sobre o barco.',
			'Eu pressiono: digo que sei o que ele afundou e espero a reação.',
		];

		for (const [index, action] of actions.entries()) {
			const startedAt = Date.now();
			const result = await runOfflineTurn(
				{ story, language: 'pt', action: { text: action, kind: 'custom' } },
				{ decision, text }
			);
			validate(result);
			console.log(
				`\n[turno ${index + 1}] ${result.plan.act}/${result.plan.beat} · modo ${result.decision.mode} · ` +
					`degrau ${result.chances.rung} (${result.chances.source}) · grau ${result.outcome.degree} · ` +
					`prompt ${result.promptId} · ${Date.now() - startedAt} ms`
			);
			console.log(
				`  chances: good ${result.chances.goodChance}% / bad ${result.chances.badChance}% · roll ${result.roll.toFixed(3)}`
			);
			console.log(
				`  auditoria: grau=${result.audit.degreeRespected} agência=${result.audit.agencyPreserved} idioma=${result.audit.languageKept} fatos=${result.audit.factsRespected}`
			);
			console.log(`  diretriz: ${result.plan.directive}`);
			console.log(`  prosa: ${result.narration.replace(/\s+/g, ' ').slice(0, 360)}…`);

			// Próximo turno lê o estado do diretor e a narração recém-gerada.
			story.turnCount += 1;
			story.offlineNarrative = result.narrativeState;
			story.messages.push({
				id: `m${index + 2}`,
				senderId: 'GM',
				text: result.narration,
				type: MessageType.NARRATION,
				timestamp: Date.now(),
				pageNumber: index + 2,
			});
			if (story.scene) story.scene.budget.spent += 1;
		}

		const saved = narrativeStateFromUnknown(story.offlineNarrative);
		console.log(
			`\n[offline] estado narrativo final: ato ${saved.act}, beat ${saved.beat}, ` +
				`rewardDebt ${saved.rewardDebt}, explorationDebt ${saved.explorationDebt}, graus ${saved.degreeHistory.join(' > ')}`
		);
		console.log('[offline] OK — turnos reais com d1-2B + LFM3-1.7B, sem rede.');
	} finally {
		await Promise.allSettled([textEngine.stop(), decisionEngine.stop()]);
	}
}

main().catch((error) => {
	console.error(`[offline] FALHOU: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
