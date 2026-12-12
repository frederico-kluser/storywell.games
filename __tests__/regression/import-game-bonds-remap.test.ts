/**
 * BUG-001 (huu, base 9369785) — `dbService.importGame` remapeia o id do jogador
 * em `characters`, `messages.senderId`, `memories.participantIds`,
 * `gridSnapshots.characterPositions` e `locationSnapshots.npcPlacements`, mas
 * esquece `GameState.bonds`.
 *
 * As chaves do grafo S6 são `${npcId}->${playerId}` e `Bond.toId` é o id do
 * jogador (types.ts L1315-1321). O motor procura o vínculo pelo id ATUAL
 * (`hooks/turnPipeline.ts` L100-102; `services/game/difficulty.ts` L198 via
 * `bondKey`). Depois do import o jogador tem id novo (`player_${newId}`), então
 * toda aresta NPC→jogador fica inalcançável: o jogo age como se todos os NPCs
 * fossem neutros.
 *
 * Repro original (asserções preservadas):
 * `.huu/audits/.tmp/bug-hunt/repros/persistence/import-game-drops-bonds.test.ts`
 */

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { dbService } from '../../services/db';
import { bondKey } from '../../services/game/bonds';
import { GameState, MessageType } from '../../types';

const DB_NAME = 'InfinitumRPG_Core';

const deleteDatabase = (): Promise<void> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.deleteDatabase(DB_NAME);
		request.onsuccess = () => resolve();
		request.onerror = () => reject(request.error);
	});

const makeGame = (id: string = 'game-bonds'): GameState => ({
	id,
	title: 'Bond Import',
	turnCount: 12,
	lastPlayed: 1700000000000,
	config: {
		universeType: 'original',
		universeName: 'Fantasy World',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'en',
	},
	characters: {
		'player-1': {
			id: 'player-1',
			gameId: id,
			name: 'Hero',
			description: 'Brave',
			isPlayer: true,
			locationId: 'tavern',
			stats: { hp: 100, maxHp: 100, gold: 10 },
			inventory: [],
			relationships: {},
			state: 'idle',
		},
		bram: {
			id: 'bram',
			gameId: id,
			name: 'Bram',
			description: 'Tavernkeeper',
			isPlayer: false,
			locationId: 'tavern',
			stats: { hp: 40, maxHp: 40, gold: 0 },
			inventory: [],
			relationships: {},
			state: 'idle',
		},
	},
	locations: {
		tavern: {
			id: 'tavern',
			name: 'Tavern',
			description: 'A tavern',
			connectedLocationIds: [],
		},
	},
	messages: [
		{
			id: 'msg-1',
			senderId: 'GM',
			text: 'The story begins.',
			type: MessageType.NARRATION,
			timestamp: 1000,
			pageNumber: 1,
		},
	],
	events: [],
	playerCharacterId: 'player-1',
	currentLocationId: 'tavern',
	bonds: {
		'bram->player-1': {
			fromId: 'bram',
			toId: 'player-1',
			affection: 42,
			trust: 30,
			fear: 5,
			lastEventTurn: 7,
			note: 'you saved my brother',
		},
	},
});

describe('importGame — player-id remap (S6 bond graph)', () => {
	beforeAll(async () => {
		await deleteDatabase();
	});

	afterAll(async () => {
		await deleteDatabase();
	});

	it('remaps the NPC→player bond so the bond graph survives the import', async () => {
		await dbService.saveGame(makeGame());

		const exported = await dbService.exportGame('game-bonds');
		expect(exported).toBeDefined();

		const newId = await dbService.importGame(exported!);
		const imported = await dbService.loadGame(newId);
		expect(imported).toBeDefined();

		const newPlayerId = `player_${newId}`;
		expect(imported!.playerCharacterId).toBe(newPlayerId);
		expect(imported!.characters[newPlayerId]).toBeDefined();

		// What the engine actually does on every turn (turnPipeline.ts L102 /
		// difficulty.ts L198): look the edge up by the CURRENT player id.
		const engineLookup = imported!.bonds?.[`bram->${newPlayerId}`];

		// Stored with the OLD player id, unreachable forever = S6 state lost.
		expect(Object.keys(imported!.bonds || {})).toContain(`bram->${imported!.playerCharacterId}`);
		expect(engineLookup).toBeDefined();
		expect(engineLookup?.toId).toBe(newPlayerId);
		expect(engineLookup?.affection).toBe(42);
		expect(engineLookup?.trust).toBe(30);
	});

	it('preserva arestas NPC→NPC, o resto da aresta e não deixa a chave antiga', async () => {
		// AC1 do T01: o remapeamento vale para as arestas NPC→jogador; os valores
		// (afeto/confiança/medo/nota/resíduo) sobrevivem e as arestas NPC→NPC não
		// são tocadas. Sem esta cobertura o teste do repro não distingue "remapeou"
		// de "reescreveu o grafo".
		const game = makeGame('game-bonds-2');
		game.characters.sera = {
			id: 'sera',
			gameId: 'game-bonds-2',
			name: 'Sera',
			description: 'Ranger',
			isPlayer: false,
			locationId: 'tavern',
			stats: { hp: 45, maxHp: 45, gold: 0 },
			inventory: [],
			relationships: {},
			state: 'idle',
		};
		game.bonds = {
			'bram->player-1': {
				fromId: 'bram',
				toId: 'player-1',
				affection: 42,
				trust: 30,
				fear: 5,
				lastEventTurn: 7,
				note: 'you saved my brother',
				pendingAffection: -3,
			},
			'sera->bram': {
				fromId: 'sera',
				toId: 'bram',
				affection: -30,
				trust: 0,
				fear: 0,
				lastEventTurn: 4,
				note: 'rival',
			},
		};

		await dbService.saveGame(game);
		const exported = await dbService.exportGame('game-bonds-2');
		const newId = await dbService.importGame(exported!);
		const imported = await dbService.loadGame(newId);
		const newPlayerId = `player_${newId}`;

		expect(imported!.bonds?.[bondKey('bram', newPlayerId)]).toMatchObject({
			fromId: 'bram',
			toId: newPlayerId,
			affection: 42,
			trust: 30,
			fear: 5,
			lastEventTurn: 7,
			note: 'you saved my brother',
			pendingAffection: -3,
		});
		// A chave com o id antigo do jogador não pode sobreviver: o motor nunca
		// mais a encontra (turnPipeline.ts lê pelo id atual).
		expect(imported!.bonds?.[bondKey('bram', 'player-1')]).toBeUndefined();
		// Aresta NPC→NPC: intacta, mesma chave e mesmos valores.
		expect(imported!.bonds?.[bondKey('sera', 'bram')]).toEqual({
			fromId: 'sera',
			toId: 'bram',
			affection: -30,
			trust: 0,
			fear: 0,
			lastEventTurn: 4,
			note: 'rival',
		});
	});
});
