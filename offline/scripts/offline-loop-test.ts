/**
 * Gate de integração da jogabilidade offline: opções → análise de ação →
 * turno completo, com os dois modelos REAIS e sem rede externa.
 *
 * Uso: `npx tsx offline/scripts/offline-loop-test.ts`
 *
 * @module offline/scripts/offline-loop-test
 */

import type { Character, GameState, Location, SceneState } from '../../types';
import { MessageType } from '../../types';
import { generateOfflineOptions } from '../../services/offline/actions/options';
import { analyzeOfflineAction } from '../../services/offline/actions/customAction';
import { runOfflineTurn } from '../../services/offline/turn/orchestrator';
import { createDecisionProvider } from '../runtime/decision';
import { startDecisionEngine, startTextEngine } from '../runtime/engine';
import { resolveModel } from '../runtime/models';
import { createTextProvider } from '../runtime/text';

function assert(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(`ASSERT: ${message}`);
}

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

function scenario(): GameState {
	const location: Location = {
		id: 'loc_bridge',
		name: 'Ponte de Cinzas',
		description: 'Arcos de pedra partidos, névoa no rio, sino sem badalo.',
		connectedLocationIds: [],
	};
	const scene: SceneState = {
		id: 'scene_1',
		kind: 'dialogue',
		status: 'active',
		objective: 'Descobrir quem cortou a corda da ponte.',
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
				payoff: 'Ele fecha o barco e some.',
			},
		],
	};
	return {
		id: 'offline_loop',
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
				name: 'Íris',
				description: 'Cartógrafa de estradas afogadas.',
				isPlayer: true,
				stats: { hp: 62, maxHp: 100, gold: 37 },
			}),
			npc_vahl: character({
				id: 'npc_vahl',
				name: 'Mestre Vahl',
				description: 'Barqueiro aposentado, lanterna sempre acesa.',
				state: 'idle',
				stats: { hp: 40, maxHp: 40, gold: 120 },
			}),
		},
		locations: { loc_bridge: location },
		messages: [
			{
				id: 'm1',
				senderId: 'GM',
				text: 'A névoa sobe e cobre a ponte. Vahl espera no barco.',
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
				want: 'Que a ponte continue caída.',
				wantProgress: 0,
				interests: ['o barco'],
				topicsCovered: [],
				refusedDemands: [],
				lastInteractionTurn: 1,
			},
		},
		bonds: {
			'npc_vahl->player_1': {
				fromId: 'npc_vahl',
				toId: 'player_1',
				affection: -10,
				trust: 5,
				fear: 10,
				lastEventTurn: 1,
			},
		},
	};
}

async function main(): Promise<void> {
	const textModel = resolveModel('lfm3-1.7b');
	const decisionModel = resolveModel('d1-2b');
	if (!textModel || !decisionModel) throw new Error('modelos ausentes: rode `npm run offline:models`');

	const textEngine = await startTextEngine(textModel, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	const decisionEngine = await startDecisionEngine(decisionModel, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	try {
		const text = createTextProvider(textEngine);
		const decision = createDecisionProvider(decisionEngine);
		const story = scenario();

		// 1. Opções: prosa local + pontuação do d1 + chances do motor.
		const started = Date.now();
		const options = await generateOfflineOptions({ story, language: 'pt', decision, text });
		assert(options.length >= 3 && options.length <= 5, `opções fora da faixa: ${options.length}`);
		for (const option of options) {
			assert(option.text.trim().length > 0, 'opção vazia');
			assert(Number.isFinite(option.goodChance) && option.goodChance >= 0, 'goodChance inválida');
			assert(Number.isFinite(option.badChance) && option.badChance >= 0, 'badChance inválida');
			assert(Boolean(option.difficulty), 'opção sem DifficultyAssessment do motor');
		}
		console.log(`[options] ${options.length} opções em ${Date.now() - started} ms`);
		console.log(options.map((option) => `  - ${option.text} (rung ${option.difficulty?.finalRung})`).join('\n'));

		// 2. Ação digitada: dificuldade + veto do d1, chances do motor.
		const custom = await analyzeOfflineAction({
			story,
			action: 'Eu examino o corte na corda e pergunto a Vahl o que ele viu.',
			language: 'pt',
			decision,
		});
		assert(
			Number.isFinite(custom.goodChance) && Number.isFinite(custom.badChance),
			'chances inválidas na ação digitada'
		);
		assert(
			custom.ruling?.verdict === 'allow' ||
				custom.ruling?.verdict === 'translate' ||
				custom.ruling?.verdict === 'refuse',
			'ruling ausente'
		);
		console.log(
			`[custom] veredito=${custom.ruling?.verdict} rung=${custom.rung} good=${custom.goodChance} bad=${custom.badChance}`
		);

		// 3. Turno completo usando a primeira opção.
		const chosen = options[0]!;
		const result = await runOfflineTurn(
			{ story, language: 'pt', action: { text: chosen.text, kind: 'option', option: chosen } },
			{ decision, text }
		);
		assert(result.narration.length > 40, 'narração curta');
		assert(result.promptId.startsWith('GM_'), 'prompt não é do Mestre');
		assert(
			result.chances.bands.reduce((sum, band) => sum + band.probability, 0).toFixed(6) === '1.000000',
			'bandas não somam 1'
		);
		const next = story.turnCount + 1;
		assert(
			result.narrativeState.turn === next,
			`estado narrativo não avançou (${result.narrativeState.turn} != ${next})`
		);
		assert(result.narrativeState.degreeHistory.length === 1, 'histórico de graus deveria começar com 1');
		console.log(
			`[turn] prompt=${result.promptId} grau=${result.outcome.degree} rung=${result.chances.rung} auditoria=${result.audit.repairs.length === 0 ? 'ok' : result.audit.repairs.join(',')}`
		);
		console.log(`[turn] prosa: ${result.narration.replace(/\s+/g, ' ').slice(0, 240)}…`);
		console.log('[offline-loop] OK — opções, ação digitada e turno com modelos reais.');
	} finally {
		await Promise.allSettled([textEngine.stop(), decisionEngine.stop()]);
	}
}

main().catch((error) => {
	console.error(`[offline-loop] FALHOU: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
