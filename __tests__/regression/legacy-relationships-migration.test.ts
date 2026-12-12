/**
 * BUG-005 (huu, base 9369785) — a migração legada documentada
 * `Character.relationships` (0..100) → `GameState.bonds` NÃO existe em
 * `utils/migration.ts`.
 *
 * Contrato, declarado duas vezes no código:
 *  - types.ts L103-111 (`Character.relationships`, `@deprecated` desde S6):
 *        affection = clamp((v - 50) * 2, -100, 100)
 *        trust     = clamp( v - 50,      -100, 100)
 *        fear      = 0
 *  - services/game/bonds.ts L192-203: "A escrita em `GameState.bonds` é de
 *    `utils/migration.ts`; a aritmética é daqui" — e `bondFromLegacyRelationship`
 *    existe, sem nenhum call site de produção.
 *
 * Observado: `needsMigration()` devolve false para um save pré-S6 cujo NPC ainda
 * carrega relationship scores e que não tem `bonds`; `migrateGameState()` deixa
 * `bonds` undefined. Todo o standing legado dos NPCs se perde no upgrade para o
 * motor S6, que só lê `GameState.bonds`.
 *
 * Repro original (asserções preservadas):
 * `.huu/audits/.tmp/bug-hunt/repros/persistence/legacy-relationships-not-migrated.test.ts`
 */

import { describe, it, expect } from '@jest/globals';
import { migrateGameState, needsMigration } from '../../utils/migration';
import { bondFromLegacyRelationship, bondKey } from '../../services/game/bonds';
import type { GameState } from '../../types';

const PLAYER_ID = 'player-1';
const NPC_ID = 'bram';

/**
 * A pre-S6 save: modern inventory and gold (so the inventory/gold migration is
 * NOT what is being triggered), but relationship scores only — no `bonds`.
 */
const makeLegacyGame = (): GameState => ({
	id: 'legacy-game',
	title: 'Legacy Campaign',
	turnCount: 25,
	lastPlayed: 1700000000000,
	config: {
		universeType: 'original',
		universeName: 'Fantasy World',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'en',
	},
	characters: {
		[PLAYER_ID]: {
			id: PLAYER_ID,
			name: 'Hero',
			description: 'Brave',
			isPlayer: true,
			locationId: 'tavern',
			stats: { hp: 100, maxHp: 100, gold: 10 },
			inventory: [],
			relationships: { [NPC_ID]: 75 },
			state: 'idle',
		},
		[NPC_ID]: {
			id: NPC_ID,
			name: 'Bram',
			description: 'Tavernkeeper',
			isPlayer: false,
			locationId: 'tavern',
			stats: { hp: 40, maxHp: 40, gold: 0 },
			inventory: [],
			// 80/100 affinity toward the player in the legacy 0..100 scale.
			relationships: { [PLAYER_ID]: 80 },
			state: 'idle',
		},
	},
	locations: {
		tavern: { id: 'tavern', name: 'Tavern', description: 'A tavern', connectedLocationIds: [] },
	},
	messages: [],
	events: [],
	playerCharacterId: PLAYER_ID,
	currentLocationId: 'tavern',
});

describe('legacy -> S6 migration (Character.relationships -> GameState.bonds)', () => {
	it('writes the NPC→player bond with the documented arithmetic', () => {
		const legacy = makeLegacyGame();

		const result = migrateGameState(legacy);
		const expected = bondFromLegacyRelationship(80); // { affection: 60, trust: 30, fear: 0 }

		const edge = result.gameState.bonds?.[bondKey(NPC_ID, PLAYER_ID)];
		expect(edge).toBeDefined();
		expect(edge).toMatchObject({ ...expected });
		expect(edge?.fromId).toBe(NPC_ID);
		expect(edge?.toId).toBe(PLAYER_ID);
	});

	it('detects that a pre-S6 save needs migration', () => {
		expect(needsMigration(makeLegacyGame())).toBe(true);
	});

	it('migrar duas vezes é idempotente (a segunda passada não muda nada)', () => {
		// AC2: a migração é ÚNICA por jogo. Depois da primeira passada o grafo S6
		// existe, então `needsMigration` tem de virar false e a segunda chamada
		// devolve o estado intacto — sem reescrever os vínculos.
		const legacy = makeLegacyGame();
		const first = migrateGameState(legacy);
		const second = migrateGameState(first.gameState);

		expect(first.migrated).toBe(true);
		expect(second.migrated).toBe(false);
		expect(second.changes).toEqual([]);
		expect(second.gameState.bonds).toEqual(first.gameState.bonds);
		expect(second.gameState).toEqual(first.gameState);
	});

	it('não sobrescreve um grafo S6 já existente', () => {
		// AC2: save que YA tem `GameState.bonds` (inclusive grafo montado pelo
		// motor) nunca é reescrito a partir do campo legado, mesmo que ainda haja
		// relationship scores velhos nos personagens.
		const game = makeLegacyGame();
		const existingBond = {
			fromId: NPC_ID,
			toId: PLAYER_ID,
			affection: -65,
			trust: 5,
			fear: 70,
			lastEventTurn: 3,
			note: 'rancor de S6',
		};
		game.bonds = { [bondKey(NPC_ID, PLAYER_ID)]: existingBond };

		expect(needsMigration(game)).toBe(false);
		const result = migrateGameState(game);
		expect(result.migrated).toBe(false);
		expect(result.gameState.bonds).toEqual({ [bondKey(NPC_ID, PLAYER_ID)]: existingBond });
		expect(result.gameState.bonds?.[bondKey(NPC_ID, PLAYER_ID)].affection).toBe(-65);
	});
});
