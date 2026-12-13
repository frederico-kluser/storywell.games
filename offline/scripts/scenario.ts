/**
 * Cenário compartilhado dos testes/integração offline (não é código de produto).
 *
 * @module offline/scripts/scenario
 */

import type { Character, GameState, Location, SceneState } from '../../types';
import { MessageType } from '../../types';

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

export function buildScenario(): GameState {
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
				payoff: 'Ele fecha o barco e some na névoa.',
			},
		],
	};
	return {
		id: 'offline_e2e',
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
				state: 'idle',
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
				gameId: 'offline_e2e',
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
