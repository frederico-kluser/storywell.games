/**
 * @fileoverview Data Mapper sobre IndexedDB.
 *
 * Desmonta a árvore de `GameState` em linhas relacionais na escrita e remonta na
 * leitura. Duas regras deste arquivo são de PERDA DE DADOS e estão comentadas no
 * ponto exato onde valem:
 *
 *   1. Toda coleção PESADA sai do `metaData` nos DOIS pontos de escrita
 *      (`saveGame` e `saveGameMeta`), senão ela é gravada inteira dentro da linha
 *      do store `games` a cada clique de UI. É a classe de bug do commit `ac5ae2d`.
 *   2. Toda coleção PESADA é sobrescrita EXPLICITAMENTE depois do spread de
 *      `metaData` em `loadGame`. Coleção não sobrescrita é servida pela cópia
 *      velha que ficou dentro da linha de `games` — inclusive as gravadas por
 *      versões anteriores do app.
 *
 * @module services/db
 */

import { GameState, Character, Location, ChatMessage, GridSnapshot, MemoryItem, LocationSnapshot, Bond } from '../types';
import { sanitizeMessages } from '../utils/messages';
import { bondKey } from './game/bonds';

const DB_NAME = 'InfinitumRPG_Core';

/**
 * B4 — 3 → 4: acrescenta os stores `memories` (S5) e `locationSnapshots` (S7).
 *
 * `onupgradeneeded` é escrito inteiro com `if (!contains(...))`, é idempotente e
 * não move dado: os dois stores novos nascem vazios e as linhas de v3 continuam
 * exatamente onde estavam. Um save v3 abre em v4 sem tocar em nada.
 */
const DB_VERSION = 4;

/** 2 → 3: o pacote exportado passa a carregar `memories` e `locationSnapshots`. */
const EXPORT_VERSION = 3;

/**
 * Interface for exported game data with version info.
 */
export interface ExportedGameData {
	version: number;
	exportedAt: number;
	game: GameState;
}

const STORES = {
	GAMES: 'games',
	CHARACTERS: 'characters',
	LOCATIONS: 'locations',
	MESSAGES: 'messages',
	EVENTS: 'events',
	GRIDS: 'grids',
	/** S5 — memória episódica. `keyPath: 'id'` (uuid, global). */
	MEMORIES: 'memories',
	/** S7 — cache de cenário. Ver a nota de `keyPath` em `onupgradeneeded`. */
	LOCATION_SNAPSHOTS: 'locationSnapshots',
};

/** Todos os stores, na ordem em que as transações amplas os abrem. */
const ALL_STORES = [
	STORES.GAMES,
	STORES.CHARACTERS,
	STORES.LOCATIONS,
	STORES.MESSAGES,
	STORES.EVENTS,
	STORES.GRIDS,
	STORES.MEMORIES,
	STORES.LOCATION_SNAPSHOTS,
];

/** Stores filhos: têm índice `by_game_id` e são apagados junto com o jogo. */
const CHILD_STORES = [
	STORES.CHARACTERS,
	STORES.LOCATIONS,
	STORES.MESSAGES,
	STORES.EVENTS,
	STORES.GRIDS,
	STORES.MEMORIES,
	STORES.LOCATION_SNAPSHOTS,
];

/**
 * Service for handling IndexedDB operations using the Data Mapper pattern.
 * Deconstructs the GameState tree into relational tables on save,
 * and reconstructs the tree on load.
 */
export const dbService = {
	/**
	 * Opens the IndexedDB connection and handles schema migrations.
	 * @returns A promise resolving to the IDBDatabase instance.
	 */
	open: (): Promise<IDBDatabase> => {
		return new Promise((resolve, reject) => {
			const request = indexedDB.open(DB_NAME, DB_VERSION);

			request.onupgradeneeded = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;

				if (!db.objectStoreNames.contains(STORES.GAMES)) {
					db.createObjectStore(STORES.GAMES, { keyPath: 'id' });
				}
				if (!db.objectStoreNames.contains(STORES.CHARACTERS)) {
					const charStore = db.createObjectStore(STORES.CHARACTERS, { keyPath: 'id' });
					charStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				if (!db.objectStoreNames.contains(STORES.LOCATIONS)) {
					const locStore = db.createObjectStore(STORES.LOCATIONS, { keyPath: 'id' });
					locStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				if (!db.objectStoreNames.contains(STORES.MESSAGES)) {
					const msgStore = db.createObjectStore(STORES.MESSAGES, { keyPath: 'id' });
					msgStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				if (!db.objectStoreNames.contains(STORES.EVENTS)) {
					const evtStore = db.createObjectStore(STORES.EVENTS, { keyPath: 'id' });
					evtStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				if (!db.objectStoreNames.contains(STORES.GRIDS)) {
					const gridStore = db.createObjectStore(STORES.GRIDS, { keyPath: 'id' });
					gridStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				// --- B4, store novo: S5 ---------------------------------------------
				if (!db.objectStoreNames.contains(STORES.MEMORIES)) {
					const memStore = db.createObjectStore(STORES.MEMORIES, { keyPath: 'id' });
					memStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
				// --- B4, store novo: S7 ---------------------------------------------
				//
				// `keyPath` COMPOSTO, e não o `locationId` simples que a spec sugere.
				// Motivo medido: os ids de local NÃO são globais. `storyInitialization.ts`
				// cria `loc_start` com esse literal em TODO jogo novo, então dois jogos
				// colidiriam na mesma linha e o snapshot do primeiro seria sobrescrito
				// pelo do segundo — perda de dados silenciosa. `LocationSnapshot` já
				// carrega `gameId` e `locationId` (types.ts, congelado), então a chave
				// composta não exige campo novo. Como o store nasce vazio, não há
				// migração de chave a fazer. O índice `by_game_id` continua idêntico.
				if (!db.objectStoreNames.contains(STORES.LOCATION_SNAPSHOTS)) {
					const snapStore = db.createObjectStore(STORES.LOCATION_SNAPSHOTS, {
						keyPath: ['gameId', 'locationId'],
					});
					snapStore.createIndex('by_game_id', 'gameId', { unique: false });
				}
			};

			// Sem este ramo, um upgrade travado por outra aba deixa a Promise pendurada
			// para sempre: nem resolve, nem rejeita, e o app fica em branco sem erro.
			request.onblocked = () => {
				reject(new Error('[DB] Upgrade blocked: close other tabs running this app and reload.'));
			};

			request.onsuccess = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;
				// Toda conexão aberta aqui vive até a aba morrer. Sem este handler, as
				// conexões desta aba bloqueiam o PRÓXIMO bump de versão.
				db.onversionchange = () => db.close();
				resolve(db);
			};

			request.onerror = (event) => {
				reject((event.target as IDBOpenDBRequest).error);
			};
		});
	},

	/**
	 * Persists the GameState to IndexedDB.
	 * Splits the object into normalized rows across multiple object stores in a single transaction.
	 * @param gameState - The complete game state to save.
	 */
	saveGame: async (gameState: GameState): Promise<void> => {
		const db = await dbService.open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction(ALL_STORES, 'readwrite');

			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);

			const gameId = gameState.id;
			// Destructure all heavy collections so metaData only contains lightweight fields.
			// `memories` (S5) e `locationSnapshots` (S7) entram nesta lista: são as duas
			// coleções pesadas da Onda 2 e têm store própria.
			const { characters, locations, events, gridSnapshots, messages, memories, locationSnapshots, ...metaData } =
				gameState;
			const sanitizedMessages = sanitizeMessages(messages || []);
			tx.objectStore(STORES.GAMES).put(metaData);

			const charStore = tx.objectStore(STORES.CHARACTERS);
			Object.values(characters).forEach((char) => {
				charStore.put({ ...char, gameId });
			});

			const locStore = tx.objectStore(STORES.LOCATIONS);
			Object.values(locations).forEach((loc) => {
				locStore.put({ ...loc, gameId });
			});

			const msgStore = tx.objectStore(STORES.MESSAGES);
			sanitizedMessages.forEach((msg) => {
				msgStore.put({ ...msg, gameId });
			});

			const evtStore = tx.objectStore(STORES.EVENTS);
			(events || []).forEach((evt) => {
				evtStore.put({ ...evt, gameId });
			});

			const gridStore = tx.objectStore(STORES.GRIDS);
			(gridSnapshots || []).forEach((grid) => {
				gridStore.put({ ...grid, gameId });
			});

			const memStore = tx.objectStore(STORES.MEMORIES);
			(memories || []).forEach((mem) => {
				memStore.put({ ...mem, gameId });
			});

			const snapStore = tx.objectStore(STORES.LOCATION_SNAPSHOTS);
			Object.values(locationSnapshots || {}).forEach((snap) => {
				snapStore.put({ ...snap, gameId });
			});
		});
	},

	/**
	 * Persists only the lightweight metadata of a game (GAMES store only).
	 * Use for UI-only updates like viewedCards and gridLastViewedMessageNumber
	 * to avoid re-writing all heavy stores on minor interactions.
	 *
	 * ESTE é o caminho quente: `lightUpdateStory` (`hooks/useGameEngine.ts`) chama
	 * a cada clique. Toda coleção pesada TEM de sair da desestruturação abaixo —
	 * senão as 120 memórias e todos os snapshots de local são regravados dentro da
	 * linha de `games` dezenas de vezes por sessão, além de já estarem normalizados.
	 *
	 * @param gameState - The current game state (heavy collections are stripped).
	 */
	saveGameMeta: async (gameState: GameState): Promise<void> => {
		const db = await dbService.open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction([STORES.GAMES], 'readwrite');
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);

			// Strip all heavy collections before writing.
			const {
				characters: _c,
				locations: _l,
				events: _e,
				gridSnapshots: _g,
				messages: _m,
				memories: _mem,
				locationSnapshots: _snap,
				...metaData
			} = gameState;
			tx.objectStore(STORES.GAMES).put(metaData);
		});
	},

	/**
	 * Loads a game by ID.
	 * Reconstructs (hydrates) the GameState object by querying all related tables.
	 * @param id - The ID of the game to load.
	 * @returns The fully hydrated GameState or undefined if not found.
	 */
	loadGame: (id: string): Promise<GameState | undefined> => {
		return dbService.open().then(
			(db) =>
				new Promise<GameState | undefined>((resolve, reject) => {
					let tx: IDBTransaction;
					try {
						tx = db.transaction(ALL_STORES, 'readonly');
					} catch (e) {
						reject(e);
						return;
					}

					// TODOS os requests são emitidos AGORA, de forma síncrona, dentro do
					// mesmo turno em que a transação foi criada.
					//
					// A versão anterior fazia `await getOne(GAMES, id)` e SÓ DEPOIS emitia
					// os `getAll`. Uma transação de IndexedDB tem uma flag `active` que o
					// agente desliga quando a tarefa que a criou termina; um request emitido
					// com a flag desligada estoura `TransactionInactiveError`. Entre o
					// `await` e o request seguinte cabe um tick, e se a transação já tiver
					// auto-commitado (nenhum request pendente) o erro aparece — de forma
					// INTERMITENTE, porque depende de a fila de microtasks vazar para a fila
					// de tarefas. Emitir tudo junto e só então esperar elimina a janela.
					const request = <T>(req: IDBRequest<T>): Promise<T> =>
						new Promise<T>((res, rej) => {
							req.onsuccess = () => res(req.result);
							req.onerror = () => rej(req.error);
						});

					const byGameId = <T>(store: string): Promise<T[]> =>
						request<T[]>(tx.objectStore(store).index('by_game_id').getAll(id) as IDBRequest<T[]>);

					const metaPromise = request<GameState | undefined>(
						tx.objectStore(STORES.GAMES).get(id) as IDBRequest<GameState | undefined>
					);
					const charsPromise = byGameId<Character>(STORES.CHARACTERS);
					const locsPromise = byGameId<Location>(STORES.LOCATIONS);
					const msgsPromise = byGameId<ChatMessage>(STORES.MESSAGES);
					const evtsPromise = byGameId<GameState['events'][number]>(STORES.EVENTS);
					const gridsPromise = byGameId<GridSnapshot>(STORES.GRIDS);
					const memsPromise = byGameId<MemoryItem>(STORES.MEMORIES);
					const snapsPromise = byGameId<LocationSnapshot>(STORES.LOCATION_SNAPSHOTS);

					Promise.all([
						metaPromise,
						charsPromise,
						locsPromise,
						msgsPromise,
						evtsPromise,
						gridsPromise,
						memsPromise,
						snapsPromise,
					])
						.then(([metaData, charsArr, locsArr, msgsArr, evtsArr, gridsArr, memsArr, snapsArr]) => {
							if (!metaData) {
								resolve(undefined);
								return;
							}

							const characters: Record<string, Character> = {};
							charsArr.forEach((c) => (characters[c.id] = c));

							const locations: Record<string, Location> = {};
							locsArr.forEach((l) => (locations[l.id] = l));

							const sortedMessages = [...msgsArr].sort((a, b) => a.timestamp - b.timestamp);
							const sanitizedMessages = sanitizeMessages(sortedMessages);
							const needsResave = sanitizedMessages.length !== sortedMessages.length;

							// Sort grid snapshots by message number
							const sortedGrids = [...gridsArr].sort((a, b) => a.atMessageNumber - b.atMessageNumber);

							const memories = [...memsArr].sort((a, b) => a.turn - b.turn || a.id.localeCompare(b.id));

							const locationSnapshots: Record<string, LocationSnapshot> = {};
							snapsArr.forEach((s) => (locationSnapshots[s.locationId] = s));

							const fullState: GameState = {
								...metaData,
								characters,
								locations,
								messages: sanitizedMessages,
								events: evtsArr,
								gridSnapshots: sortedGrids,
								// A ORDEM IMPORTA. As duas linhas abaixo precisam vir DEPOIS do
								// spread: a linha de `games` gravada por versões anteriores do app
								// (ou por qualquer escrita que esqueça a desestruturação) carrega
								// uma cópia velha destas coleções, e sem a sobrescrita explícita é
								// a cópia velha que vence. Sobrescrever sempre torna a leitura
								// idempotente e mata a cópia velha no primeiro `saveGame` seguinte.
								memories,
								locationSnapshots,
							};

							resolve(fullState);

							if (needsResave) {
								// Clean the persisted snapshot asynchronously so the DB stays normalized
								dbService
									.saveGame(fullState)
									.catch((err) => console.warn('[DB] Failed to resave sanitized messages', err));
							}
						})
						.catch(reject);
				})
		);
	},

	/**
	 * Retrieves metadata for all saved games.
	 * Optimized to not load heavy character/message data.
	 * @returns Array of GameState (with empty collections).
	 */
	loadGames: async (): Promise<GameState[]> => {
		const db = await dbService.open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction([STORES.GAMES], 'readonly');
			const store = tx.objectStore(STORES.GAMES);
			const request = store.getAll();

			request.onsuccess = () => {
				const games = request.result.map((g) => ({
					...g,
					// Mesma regra do `loadGame`: zerar EXPLICITAMENTE toda coleção pesada,
					// senão a lista de saves carrega a cópia velha presa em `metaData`.
					characters: {},
					locations: {},
					messages: [],
					events: [],
					memories: [],
					locationSnapshots: {},
				}));
				resolve(games);
			};
			request.onerror = () => reject(request.error);
		});
	},

	/**
	 * Deletes a game and all its related records in other tables.
	 * @param id - The Game ID.
	 */
	deleteGame: async (id: string): Promise<void> => {
		const db = await dbService.open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction(ALL_STORES, 'readwrite');

			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);

			tx.objectStore(STORES.GAMES).delete(id);

			const deleteByIndex = (storeName: string) => {
				const store = tx.objectStore(storeName);
				const index = store.index('by_game_id');
				const request = index.openKeyCursor(IDBKeyRange.only(id));

				request.onsuccess = () => {
					const cursor = request.result;
					if (cursor) {
						store.delete(cursor.primaryKey);
						cursor.continue();
					}
				};
			};

			CHILD_STORES.forEach(deleteByIndex);
		});
	},

	/**
	 * @deprecated Migration logic not required for fresh installs v2.
	 */
	migrateFromLocalStorage: async (): Promise<void> => {
		return Promise.resolve();
	},

	/**
	 * Deletes all games and their related records from the database.
	 * Use with caution - this operation cannot be undone.
	 */
	deleteAllGames: async (): Promise<void> => {
		const db = await dbService.open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction(ALL_STORES, 'readwrite');

			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);

			// Clear all object stores
			ALL_STORES.forEach((storeName) => tx.objectStore(storeName).clear());
		});
	},

	/**
	 * Exports a game to a JSON object for download.
	 * @param id - The Game ID to export.
	 * @returns The exported game data with version info.
	 */
	exportGame: async (id: string): Promise<ExportedGameData | undefined> => {
		const gameState = await dbService.loadGame(id);
		if (!gameState) return undefined;

		return {
			version: EXPORT_VERSION,
			exportedAt: Date.now(),
			game: gameState,
		};
	},

	/**
	 * Validates imported data structure.
	 * @param data - The parsed JSON data to validate.
	 * @returns Validation result with error message if invalid.
	 */
	validateImport: (data: unknown): { valid: boolean; error?: string } => {
		if (!data || typeof data !== 'object') {
			return { valid: false, error: 'Invalid data format' };
		}

		const exported = data as ExportedGameData;

		// Check version
		if (!exported.version || exported.version > EXPORT_VERSION) {
			return { valid: false, error: 'version' };
		}

		// Check required game fields
		const game = exported.game;
		if (!game) {
			return { valid: false, error: 'Missing game data' };
		}

		const requiredFields = ['id', 'title', 'config', 'playerCharacterId', 'currentLocationId'];
		for (const field of requiredFields) {
			if (!(field in game)) {
				return { valid: false, error: `Missing required field: ${field}` };
			}
		}

		// Check required collections
		if (!game.characters || typeof game.characters !== 'object') {
			return { valid: false, error: 'Invalid characters data' };
		}
		if (!game.locations || typeof game.locations !== 'object') {
			return { valid: false, error: 'Invalid locations data' };
		}
		if (!Array.isArray(game.messages)) {
			return { valid: false, error: 'Invalid messages data' };
		}

		return { valid: true };
	},

	/**
	 * Imports a game from exported JSON data.
	 * Creates a new game with a new ID to avoid conflicts.
	 * @param data - The validated exported game data.
	 * @returns The ID of the newly imported game.
	 */
	importGame: async (data: ExportedGameData): Promise<string> => {
		const game = data.game;

		// Generate new ID to avoid conflicts with existing games
		const newId = crypto.randomUUID();

		// Create updated game state
		const newPlayerCharacterId = `player_${newId}`;
		const remapCharacterId = (characterId: string): string =>
			characterId === game.playerCharacterId ? newPlayerCharacterId : characterId;

		// Update all gameId references
		const updatedCharacters: Record<string, Character> = {};
		Object.entries(game.characters).forEach(([key, char]) => {
			// Only the player character gets a new ID format
			const newCharId = remapCharacterId(key);
			updatedCharacters[newCharId] = { ...char, id: newCharId, gameId: newId };
		});

		const updatedLocations: Record<string, Location> = {};
		Object.entries(game.locations).forEach(([key, loc]) => {
			updatedLocations[key] = { ...loc, gameId: newId };
		});

		// Create a mapping from old message IDs to new IDs for viewedCards remapping
		const messageIdMap: Record<string, string> = {};
		const updatedMessages = game.messages.map((msg, idx) => {
			const newMsgId = `msg_${newId}_${idx}`;
			messageIdMap[msg.id] = newMsgId;
			return {
				...msg,
				id: newMsgId,
				gameId: newId,
			};
		});

		const updatedEvents = (game.events || []).map((evt, idx) => ({
			...evt,
			id: `evt_${newId}_${idx}`,
			gameId: newId,
		}));

		// Update grid snapshots with new game ID
		const updatedGridSnapshots = (game.gridSnapshots || []).map((grid, idx) => ({
			...grid,
			id: `grid_${newId}_${idx}`,
			gameId: newId,
			// Update player character ID in character positions
			characterPositions: grid.characterPositions.map((pos) => ({
				...pos,
				characterId: remapCharacterId(pos.characterId),
			})),
		}));

		// S5 — memórias: id novo (a chave é global), gameId novo, participantes remapeados.
		const updatedMemories = (game.memories || []).map((mem, idx) => ({
			...mem,
			id: `mem_${newId}_${idx}`,
			gameId: newId,
			participantIds: (mem.participantIds || []).map(remapCharacterId),
		}));

		// S7 — snapshots de cenário: gameId novo e placements remapeados.
		const updatedLocationSnapshots: Record<string, LocationSnapshot> = {};
		Object.entries(game.locationSnapshots || {}).forEach(([key, snap]) => {
			updatedLocationSnapshots[key] = {
				...snap,
				gameId: newId,
				npcPlacements: (snap.npcPlacements || []).map((placement) => ({
					...placement,
					characterId: remapCharacterId(placement.characterId),
				})),
			};
		});

		// S6 — grafo de vínculos. A chave É `bondKey(fromId, toId)` e `Bond.toId` é o
		// id do jogador (types.ts L1315-1321), então sem este remapeamento toda
		// aresta NPC→jogador continua apontando para o id ANTIGO do jogador. O motor
		// consulta o vínculo pelo id ATUAL (`hooks/turnPipeline.ts` L100-102;
		// `services/game/difficulty.ts` L198 via `bondKey`), então a aresta fica
		// inalcançável e o jogo reimportado age como se todos os NPCs fossem
		// neutros. Arestas NPC→NPC não citam o jogador: `remapCharacterId` as deixa
		// intactas e a chave é reconstruída canonicamente.
		const updatedBonds: Record<string, Bond> | undefined = game.bonds
			? Object.fromEntries(
					Object.values(game.bonds).map((bond) => {
						const remappedBond: Bond = { ...bond, toId: remapCharacterId(bond.toId) };
						return [bondKey(remappedBond.fromId, remappedBond.toId), remappedBond] as const;
					})
				)
			: undefined;

		// Update message senderIds if they reference old player ID
		const finalMessages = updatedMessages.map((msg) => ({
			...msg,
			senderId: remapCharacterId(msg.senderId),
		}));

		// Remap viewedCards to new message IDs
		const updatedViewedCards = (game.viewedCards || [])
			.map((oldCardId) => messageIdMap[oldCardId])
			.filter((mappedId): mappedId is string => mappedId !== undefined);

		const importedGame: GameState = {
			...game,
			id: newId,
			playerCharacterId: newPlayerCharacterId,
			characters: updatedCharacters,
			locations: updatedLocations,
			messages: finalMessages,
			events: updatedEvents,
			viewedCards: updatedViewedCards,
			gridSnapshots: updatedGridSnapshots,
			memories: updatedMemories,
			locationSnapshots: updatedLocationSnapshots,
			bonds: updatedBonds,
			lastPlayed: Date.now(),
		};

		await dbService.saveGame(importedGame);
		return newId;
	},
};
