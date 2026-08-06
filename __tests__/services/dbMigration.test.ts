/**
 * B4 — `DB_VERSION` 3 → 4 e os dois stores novos.
 *
 * Este arquivo existe por um motivo específico: a migração é IRREVERSÍVEL na
 * máquina do usuário. Um banco v3 vazio migrando é prova de nada — todo banco
 * vazio migra. O que precisa de prova é um banco v3 **com dados**, incluindo uma
 * linha de `games` que carrega cópias velhas de `memories`/`locationSnapshots`
 * dentro do `metaData` (foi assim que o app se comportou antes da desestruturação
 * de `saveGame`/`saveGameMeta`).
 */

import { dbService } from '../../services/db';
import { GameState, LocationSnapshot, MemoryItem, MessageType } from '../../types';

const DB_NAME = 'InfinitumRPG_Core';
const V3_STORES = ['games', 'characters', 'locations', 'messages', 'events', 'grids'];

const deleteDatabase = (): Promise<void> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.deleteDatabase(DB_NAME);
		request.onsuccess = () => resolve();
		request.onerror = () => reject(request.error);
		request.onblocked = () => resolve();
	});

/** Abre (criando, se preciso) o banco na VERSÃO 3, com o schema antigo exato. */
const openV3 = (): Promise<IDBDatabase> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 3);
		request.onupgradeneeded = () => {
			const db = request.result;
			db.createObjectStore('games', { keyPath: 'id' });
			for (const name of ['characters', 'locations', 'messages', 'events', 'grids']) {
				const store = db.createObjectStore(name, { keyPath: 'id' });
				store.createIndex('by_game_id', 'gameId', { unique: false });
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

const openRaw = (): Promise<IDBDatabase> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

const readRow = async <T>(store: string, key: IDBValidKey): Promise<T | undefined> => {
	const db = await openRaw();
	try {
		return await new Promise<T | undefined>((resolve, reject) => {
			const request = db.transaction([store], 'readonly').objectStore(store).get(key);
			request.onsuccess = () => resolve(request.result as T | undefined);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
};

const countRows = async (store: string): Promise<number> => {
	const db = await openRaw();
	try {
		return await new Promise<number>((resolve, reject) => {
			const request = db.transaction([store], 'readonly').objectStore(store).count();
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
};

const makeMemory = (overrides: Partial<MemoryItem> = {}): MemoryItem => ({
	id: 'mem-1',
	gameId: 'game-v3',
	kind: 'promise',
	text: 'Você jurou trazer a insígnia antes do sino da noite.',
	participantIds: ['npc-bram'],
	locationId: 'loc_start',
	keywords: ['insignia', 'sino'],
	importance: 8,
	turn: 5,
	lastAccessTurn: 5,
	status: 'open',
	pinned: true,
	...overrides,
});

const makeSnapshot = (overrides: Partial<LocationSnapshot> = {}): LocationSnapshot => ({
	locationId: 'loc_start',
	gameId: 'game-v3',
	canonicalDescription: 'A taverna baixa, cheia de fumaça.',
	elements: [{ id: 'el-b', symbol: 'B', name: 'Baú', description: 'Um baú de carvalho', position: { x: 2, y: 3 } }],
	elementStates: { 'el-b': 'opened' },
	npcPlacements: [{ characterId: 'npc-bram', position: { x: 1, y: 1 }, state: 'idle' }],
	playerChanges: ['você arrombou a porta do fundo'],
	exits: [{ toLocationId: 'loc-2', label: 'porta dos fundos' }],
	danger: 'watched',
	timeOfDay: 'night',
	lastVisitTurn: 10,
	visitCount: 1,
	...overrides,
});

/**
 * Um save v3 REAL: linhas nos 6 stores antigos e — o detalhe que importa — uma
 * linha de `games` que carrega cópias velhas das duas coleções novas dentro do
 * `metaData`.
 */
const seedV3Database = async (gameId = 'game-v3'): Promise<void> => {
	const db = await openV3();
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(V3_STORES, 'readwrite');
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);

		tx.objectStore('games').put({
			id: gameId,
			title: 'Aventura Antiga',
			turnCount: 12,
			lastPlayed: 1700000000000,
			config: {
				universeType: 'original',
				universeName: 'Fantasy World',
				combatStyle: 'descriptive',
				dialogueHeavy: true,
				language: 'pt',
			},
			playerCharacterId: 'player-1',
			currentLocationId: 'loc_start',
			viewedCards: ['msg-1'],
			gridLastViewedMessageNumber: 2,
			// A cópia VELHA, presa dentro da linha de `games`. Se `loadGame` não
			// sobrescrever as duas coleções DEPOIS do spread, é isto que o app recebe.
			memories: [makeMemory({ id: 'stale-mem', text: 'LIXO ANTIGO' })],
			locationSnapshots: { loc_start: makeSnapshot({ canonicalDescription: 'LIXO ANTIGO' }) },
		});

		tx.objectStore('characters').put({
			id: 'player-1',
			gameId,
			name: 'Herói',
			description: 'Corajoso',
			isPlayer: true,
			locationId: 'loc_start',
			stats: { hp: 100, maxHp: 100, gold: 10 },
			inventory: [],
			relationships: {},
			state: 'idle',
		});
		tx.objectStore('characters').put({
			id: 'npc-bram',
			gameId,
			name: 'Bram',
			description: 'Taverneiro',
			isPlayer: false,
			locationId: 'loc_start',
			stats: { hp: 40 },
			inventory: [],
			relationships: {},
			state: 'idle',
		});

		tx.objectStore('locations').put({
			id: 'loc_start',
			gameId,
			name: 'Taverna',
			description: 'Uma taverna',
			connectedLocationIds: [],
		});

		tx.objectStore('messages').put({
			id: 'msg-1',
			gameId,
			senderId: 'GM',
			text: 'A aventura começa.',
			type: MessageType.NARRATION,
			timestamp: 1000,
			pageNumber: 1,
		});
		tx.objectStore('messages').put({
			id: 'msg-2',
			gameId,
			senderId: 'npc-bram',
			text: 'Traga a insígnia.',
			type: MessageType.DIALOGUE,
			timestamp: 2000,
			pageNumber: 2,
		});

		tx.objectStore('events').put({ id: 'evt-1', gameId, turn: 3, description: 'Algo aconteceu', importance: 'high' });

		tx.objectStore('grids').put({
			id: 'grid-1',
			gameId,
			atMessageNumber: 2,
			timestamp: 2000,
			locationId: 'loc_start',
			locationName: 'Taverna',
			characterPositions: [],
		});
	});
	db.close();
};

const baseState = (id: string): GameState => ({
	id,
	title: 'Novo',
	turnCount: 1,
	lastPlayed: Date.now(),
	config: {
		universeType: 'original',
		universeName: 'Fantasy World',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'pt',
	},
	characters: {
		'player-1': {
			id: 'player-1',
			name: 'Herói',
			description: 'Corajoso',
			isPlayer: true,
			locationId: 'loc_start',
			stats: { hp: 100, maxHp: 100, gold: 10 },
			inventory: [],
			relationships: {},
			state: 'idle',
		},
	},
	locations: {
		loc_start: { id: 'loc_start', name: 'Taverna', description: 'Uma taverna', connectedLocationIds: [] },
	},
	messages: [],
	events: [],
	playerCharacterId: 'player-1',
	currentLocationId: 'loc_start',
});

describe('B4 — upgrade de um banco v3 COM DADOS', () => {
	beforeEach(async () => {
		await deleteDatabase();
	});

	afterAll(async () => {
		await deleteDatabase();
	});

	it('abre um save v3 com dados, lê tudo e cria os dois stores novos vazios', async () => {
		await seedV3Database();

		// Primeira abertura em v4: dispara `onupgradeneeded`.
		const loaded = await dbService.loadGame('game-v3');

		expect(loaded).toBeDefined();
		expect(loaded!.title).toBe('Aventura Antiga');
		expect(loaded!.turnCount).toBe(12);
		expect(Object.keys(loaded!.characters).sort()).toEqual(['npc-bram', 'player-1']);
		expect(Object.keys(loaded!.locations)).toEqual(['loc_start']);
		expect(loaded!.messages).toHaveLength(2);
		expect(loaded!.events).toHaveLength(1);
		expect(loaded!.gridSnapshots).toHaveLength(1);
		expect(loaded!.viewedCards).toEqual(['msg-1']);

		// Os stores novos existem e nasceram VAZIOS.
		await expect(countRows('memories')).resolves.toBe(0);
		await expect(countRows('locationSnapshots')).resolves.toBe(0);
	});

	it('a cópia velha presa em metaData NÃO vence a hidratação (a ordem do spread)', async () => {
		await seedV3Database();

		const loaded = await dbService.loadGame('game-v3');

		// A linha de `games` continha `memories` e `locationSnapshots` com "LIXO
		// ANTIGO". Se as duas linhas de re-hidratação estivessem ANTES do spread de
		// `metaData` (ou ausentes), estes dois expects reprovariam.
		expect(loaded!.memories).toEqual([]);
		expect(loaded!.locationSnapshots).toEqual({});
	});

	it('o save v3 migrado continua GRAVÁVEL e a cópia velha morre no primeiro saveGame', async () => {
		await seedV3Database();

		const loaded = await dbService.loadGame('game-v3');
		const memory = makeMemory();
		const snapshot = makeSnapshot();

		await dbService.saveGame({ ...loaded!, memories: [memory], locationSnapshots: { loc_start: snapshot } });

		const reloaded = await dbService.loadGame('game-v3');
		expect(reloaded!.memories).toHaveLength(1);
		expect(reloaded!.memories![0].text).toContain('insígnia');
		expect(reloaded!.locationSnapshots!.loc_start.canonicalDescription).toBe('A taverna baixa, cheia de fumaça.');
		expect(reloaded!.locationSnapshots!.loc_start.elementStates['el-b']).toBe('opened');

		// E a linha de `games` não carrega mais as coleções pesadas.
		const row = await readRow<Record<string, unknown>>('games', 'game-v3');
		expect(row).toBeDefined();
		expect(row).not.toHaveProperty('memories');
		expect(row).not.toHaveProperty('locationSnapshots');
		// Enquanto os campos leves continuam lá, como sempre estiveram.
		expect(row!.viewedCards).toEqual(['msg-1']);
	});

	it('um segundo upgrade (reabrir em v4) é idempotente e não mexe em dado', async () => {
		await seedV3Database();
		await dbService.loadGame('game-v3');
		const before = await dbService.loadGame('game-v3');
		const after = await dbService.loadGame('game-v3');
		expect(after).toEqual(before);
	});
});

describe('B4 — saveGameMeta é o caminho quente', () => {
	beforeEach(async () => {
		await deleteDatabase();
	});

	afterAll(async () => {
		await deleteDatabase();
	});

	it('NUNCA grava memories nem locationSnapshots dentro da linha de games', async () => {
		const state: GameState = {
			...baseState('game-meta'),
			memories: Array.from({ length: 30 }, (_, i) => makeMemory({ id: `m-${i}`, gameId: 'game-meta' })),
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'game-meta' }) },
			viewedCards: ['a'],
		};

		await dbService.saveGame(state);
		await dbService.saveGameMeta({ ...state, viewedCards: ['a', 'b'] });

		const row = await readRow<Record<string, unknown>>('games', 'game-meta');
		expect(row!.viewedCards).toEqual(['a', 'b']);
		expect(row).not.toHaveProperty('memories');
		expect(row).not.toHaveProperty('locationSnapshots');
		expect(row).not.toHaveProperty('characters');
		expect(row).not.toHaveProperty('messages');
	});

	it('saveGameMeta não apaga as coleções pesadas já normalizadas', async () => {
		const state: GameState = {
			...baseState('game-meta-2'),
			memories: [makeMemory({ gameId: 'game-meta-2' })],
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'game-meta-2' }) },
		};

		await dbService.saveGame(state);
		await dbService.saveGameMeta({ ...state, gridLastViewedMessageNumber: 9 });

		const reloaded = await dbService.loadGame('game-meta-2');
		expect(reloaded!.memories).toHaveLength(1);
		expect(Object.keys(reloaded!.locationSnapshots!)).toEqual(['loc_start']);
		expect(reloaded!.gridLastViewedMessageNumber).toBe(9);
	});
});

describe('B4 — os dois stores novos no resto do ciclo de vida', () => {
	beforeEach(async () => {
		await deleteDatabase();
	});

	afterAll(async () => {
		await deleteDatabase();
	});

	it('deleteGame apaga as linhas dos dois stores novos', async () => {
		await dbService.saveGame({
			...baseState('g1'),
			memories: [makeMemory({ id: 'g1-m', gameId: 'g1' })],
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g1' }) },
		});

		await expect(countRows('memories')).resolves.toBe(1);
		await expect(countRows('locationSnapshots')).resolves.toBe(1);

		await dbService.deleteGame('g1');

		await expect(countRows('memories')).resolves.toBe(0);
		await expect(countRows('locationSnapshots')).resolves.toBe(0);
	});

	it('deleteAllGames limpa os dois stores novos', async () => {
		await dbService.saveGame({
			...baseState('g1'),
			memories: [makeMemory({ id: 'g1-m', gameId: 'g1' })],
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g1' }) },
		});

		await dbService.deleteAllGames();

		await expect(countRows('memories')).resolves.toBe(0);
		await expect(countRows('locationSnapshots')).resolves.toBe(0);
	});

	it('dois jogos com o MESMO locationId não se sobrescrevem (chave composta)', async () => {
		// `storyInitialization.ts` cria `loc_start` com esse literal em todo jogo
		// novo. Com `keyPath: 'locationId'` simples, o snapshot do primeiro jogo
		// seria apagado pelo do segundo — perda de dados silenciosa.
		await dbService.saveGame({
			...baseState('g-a'),
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g-a', canonicalDescription: 'Taverna de A' }) },
		});
		await dbService.saveGame({
			...baseState('g-b'),
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g-b', canonicalDescription: 'Taverna de B' }) },
		});

		const a = await dbService.loadGame('g-a');
		const b = await dbService.loadGame('g-b');

		expect(a!.locationSnapshots!.loc_start.canonicalDescription).toBe('Taverna de A');
		expect(b!.locationSnapshots!.loc_start.canonicalDescription).toBe('Taverna de B');
		await expect(countRows('locationSnapshots')).resolves.toBe(2);
	});

	it('loadGames zera as duas coleções na lista de saves', async () => {
		await dbService.saveGame({
			...baseState('g1'),
			memories: [makeMemory({ id: 'g1-m', gameId: 'g1' })],
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g1' }) },
		});

		const games = await dbService.loadGames();
		expect(games).toHaveLength(1);
		expect(games[0].memories).toEqual([]);
		expect(games[0].locationSnapshots).toEqual({});
	});

	it('export/import leva as duas coleções e remapeia o id do jogador', async () => {
		await dbService.saveGame({
			...baseState('g-src'),
			memories: [makeMemory({ id: 'src-m', gameId: 'g-src', participantIds: ['player-1', 'npc-bram'] })],
			locationSnapshots: {
				loc_start: makeSnapshot({
					gameId: 'g-src',
					npcPlacements: [{ characterId: 'player-1', position: { x: 0, y: 0 }, state: 'idle' }],
				}),
			},
		});

		const exported = await dbService.exportGame('g-src');
		expect(exported!.version).toBe(3);
		expect(exported!.game.memories).toHaveLength(1);
		expect(dbService.validateImport(exported)).toEqual({ valid: true });

		const newId = await dbService.importGame(exported!);
		const imported = await dbService.loadGame(newId);

		expect(imported!.memories).toHaveLength(1);
		expect(imported!.memories![0].gameId).toBe(newId);
		expect(imported!.memories![0].participantIds).toEqual([`player_${newId}`, 'npc-bram']);
		expect(imported!.locationSnapshots!.loc_start.gameId).toBe(newId);
		expect(imported!.locationSnapshots!.loc_start.npcPlacements[0].characterId).toBe(`player_${newId}`);
	});

	it('um export v2 (sem as coleções novas) ainda importa', async () => {
		const legacy = {
			version: 2,
			exportedAt: Date.now(),
			game: baseState('g-legacy'),
		};

		expect(dbService.validateImport(legacy)).toEqual({ valid: true });
		const newId = await dbService.importGame(legacy);
		const imported = await dbService.loadGame(newId);
		expect(imported!.memories).toEqual([]);
		expect(imported!.locationSnapshots).toEqual({});
	});
});

describe('loadGame — TransactionInactiveError', () => {
	const originalTransaction = IDBDatabase.prototype.transaction;

	/**
	 * Simula uma implementação estrita: a transação desativa assim que a TAREFA que
	 * a criou termina. É exatamente a regra do spec de IndexedDB, e é por isso que o
	 * erro antigo era intermitente — dependia de a fila de microtasks vazar para a
	 * fila de tarefas antes do request seguinte.
	 */
	const installStrictTransactions = () => {
		jest.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
			this: IDBDatabase,
			...args: unknown[]
		) {
			const tx = (originalTransaction as (...a: unknown[]) => IDBTransaction).apply(this, args);
			let active = true;
			queueMicrotask(() => {
				active = false;
			});
			const realObjectStore = tx.objectStore.bind(tx);
			Object.defineProperty(tx, 'objectStore', {
				configurable: true,
				value: (name: string) => {
					if (!active) {
						const error = new Error('Failed to execute objectStore: the transaction is not active.');
						error.name = 'TransactionInactiveError';
						throw error;
					}
					return realObjectStore(name);
				},
			});
			return tx;
		} as typeof IDBDatabase.prototype.transaction);
	};

	beforeEach(async () => {
		await deleteDatabase();
		await dbService.saveGame({
			...baseState('g-tx'),
			memories: [makeMemory({ id: 'tx-m', gameId: 'g-tx' })],
			locationSnapshots: { loc_start: makeSnapshot({ gameId: 'g-tx' }) },
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	afterAll(async () => {
		await deleteDatabase();
	});

	it('a armadilha TEM dentes: o padrão antigo (await entre requests) estoura', async () => {
		installStrictTransactions();

		const db = await dbService.open();
		const oldStyleLoad = async () => {
			const tx = db.transaction(['games', 'characters'], 'readonly');
			const meta = await new Promise((resolve, reject) => {
				const request = tx.objectStore('games').get('g-tx');
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
			// O segundo request só é EMITIDO depois do await acima.
			await new Promise((resolve, reject) => {
				const request = tx.objectStore('characters').index('by_game_id').getAll('g-tx');
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			});
			return meta;
		};

		await expect(oldStyleLoad()).rejects.toThrow(/transaction is not active/i);
	});

	it('loadGame sobrevive: todos os requests saem no mesmo turno síncrono', async () => {
		installStrictTransactions();

		const loaded = await dbService.loadGame('g-tx');

		expect(loaded).toBeDefined();
		expect(loaded!.memories).toHaveLength(1);
		expect(loaded!.locationSnapshots!.loc_start).toBeDefined();
		expect(Object.keys(loaded!.characters)).toEqual(['player-1']);
	});
});
