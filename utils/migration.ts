/**
 * @fileoverview Game State Migration Utilities
 *
 * This module handles migration of legacy game saves to the new format:
 * - Converts string[] inventory to Item[]
 * - Ensures CharacterStats has required 'gold' field
 * - Converts legacy Character.relationships into the S6 GameState.bonds graph
 * - Validates and normalizes game state structure
 *
 * @module utils/migration
 */

import type { GameState, Character, CharacterStats, Item, Bond } from '../types';
import { DEFAULT_PLAYER_STATS, getStartingGold } from '../constants/economy';
import { bondFromLegacyRelationship, bondKey } from '../services/game/bonds';
import {
  migrateInventory,
  needsInventoryMigration,
  isLegacyInventory,
} from './inventory';

/**
 * Migration result with details about what was migrated.
 */
export interface MigrationResult {
  /** Whether any migration was performed */
  migrated: boolean;
  /** Details about what was changed */
  changes: string[];
  /** The migrated game state */
  gameState: GameState;
}

/**
 * Detecta o standing legado que ainda não virou grafo S6: um NPC carrega
 * `Character.relationships[playerCharacterId]` e `GameState.bonds` não existe.
 *
 * `bonds` presente — mesmo `{}` — marca a migração como já feita. A conversão é
 * ÚNICA por jogo (types.ts L103-111), então nunca pode reescrever o grafo que o
 * motor passou a manter. O `relationships` DO JOGADOR não entra: jogador→NPC não
 * é modelado no S6 (types.ts L1315-1321).
 */
function needsBondMigration(gameState: GameState): boolean {
  if (gameState.bonds) return false;
  return Object.entries(gameState.characters).some(([id, character]) => {
    if (id === gameState.playerCharacterId) return false;
    const score = character.relationships?.[gameState.playerCharacterId];
    return typeof score === 'number' && Number.isFinite(score);
  });
}

/**
 * Check if a game state needs migration.
 * @param gameState - Game state to check
 * @returns True if migration is needed
 */
export function needsMigration(gameState: GameState): boolean {
  // Check if any character has legacy inventory
  for (const character of Object.values(gameState.characters)) {
    if (needsInventoryMigration(character)) {
      return true;
    }
  }

  // Check if player character is missing gold in stats
  const player = gameState.characters[gameState.playerCharacterId];
  if (player && typeof player.stats.gold !== 'number') {
    return true;
  }

  // S6 — save pré-S6 sem `GameState.bonds`: o standing dos NPCs está só no campo
  // legado `Character.relationships` e se perderia no primeiro turno do motor S6.
  if (needsBondMigration(gameState)) {
    return true;
  }

  return false;
}

/**
 * Migrate character stats to ensure required fields.
 * @param stats - Current stats
 * @param isPlayer - Whether this is the player character
 * @param universeName - Universe name for starting gold calculation
 * @returns Migrated stats
 */
export function migrateCharacterStats(
  stats: Record<string, number>,
  isPlayer: boolean,
  universeName?: string
): CharacterStats {
  const migrated: CharacterStats = {
    hp: stats.hp ?? DEFAULT_PLAYER_STATS.hp,
    maxHp: stats.maxHp ?? DEFAULT_PLAYER_STATS.maxHp,
    gold: stats.gold ?? (isPlayer
      ? (universeName ? getStartingGold(universeName) : DEFAULT_PLAYER_STATS.gold)
      : 0),
    ...stats,
  };

  return migrated;
}

/**
 * Migrate a single character to new format.
 * @param character - Character to migrate
 * @param isPlayer - Whether this is the player character
 * @param universeName - Universe name for starting gold
 * @returns Migrated character and list of changes
 */
export function migrateCharacter(
  character: Character,
  isPlayer: boolean,
  universeName?: string
): { character: Character; changes: string[] } {
  const changes: string[] = [];
  let migrated = { ...character };

  // Migrate inventory from string[] to Item[]
  if (needsInventoryMigration(character)) {
    const legacyCount = character.inventory.length;
    migrated.inventory = migrateInventory(character.inventory as unknown as string[]) as unknown as string[];
    changes.push(`${character.name}: Migrated ${legacyCount} inventory items to Item format`);
  }

  // Migrate stats to ensure gold exists
  if (typeof character.stats.gold !== 'number') {
    migrated.stats = migrateCharacterStats(character.stats, isPlayer, universeName);
    changes.push(`${character.name}: Added gold (${migrated.stats.gold}) to stats`);
  }

  return { character: migrated, changes };
}

/**
 * Converte o legado `Character.relationships` (0..100, 50 = neutro) no grafo S6
 * `GameState.bonds`.
 *
 * Aresta NPC→jogador, exatamente como documentado em types.ts L103-111: chave
 * `bondKey(npcId, playerCharacterId)`, `fromId = npcId`, `toId = playerCharacterId`
 * e a aritmética de `bondFromLegacyRelationship` (bondFromLegacyRelationship é do
 * motor puro; aqui só se GRAVA o resultado). `lastEventTurn` nasce no turno atual:
 * com 0, a primeira decadência (`decayBonds`, a cada 10 turnos sem evento) comeria
 * o vínculo recém-migrado em um save antigo de 25 turnos.
 *
 * Grafo S6 já existente não é tocado: a migração é única e o que o motor escreveu
 * vence (types.ts L103-111).
 */
function migrateLegacyBonds(gameState: GameState): { bonds?: Record<string, Bond>; changes: string[] } {
  if (gameState.bonds) {
    return { changes: [] };
  }

  const playerId = gameState.playerCharacterId;
  const bonds: Record<string, Bond> = {};

  for (const [npcId, character] of Object.entries(gameState.characters)) {
    if (npcId === playerId) continue;
    const score = character.relationships?.[playerId];
    if (typeof score !== 'number' || !Number.isFinite(score)) continue;
    bonds[bondKey(npcId, playerId)] = {
      fromId: npcId,
      toId: playerId,
      ...bondFromLegacyRelationship(score),
      lastEventTurn: gameState.turnCount,
    };
  }

  if (Object.keys(bonds).length === 0) {
    return { changes: [] };
  }

  return {
    bonds,
    changes: [`Migrated ${Object.keys(bonds).length} legacy relationships to the S6 bond graph`],
  };
}

/**
 * Migrate entire game state to new format.
 * This is the main migration function that should be called when loading games.
 *
 * @param gameState - Game state to migrate
 * @returns Migration result with migrated state
 *
 * @example
 * ```typescript
 * const loaded = await loadGameFromDB(gameId);
 * const { migrated, changes, gameState } = migrateGameState(loaded);
 *
 * if (migrated) {
 *   console.log('Game was migrated:', changes);
 *   await saveGameToDB(gameState); // Save migrated state
 * }
 * ```
 */
export function migrateGameState(gameState: GameState): MigrationResult {
  if (!needsMigration(gameState)) {
    return {
      migrated: false,
      changes: [],
      gameState,
    };
  }

  const changes: string[] = [];
  const migratedCharacters: Record<string, Character> = {};
  const universeName = gameState.config?.universeName;

  // Migrate all characters
  for (const [id, character] of Object.entries(gameState.characters)) {
    const isPlayer = id === gameState.playerCharacterId;
    const result = migrateCharacter(character, isPlayer, universeName);
    migratedCharacters[id] = result.character;
    changes.push(...result.changes);
  }

  // S6 — standing legado não pode se perder no upgrade para o motor de vínculos.
  const bondMigration = migrateLegacyBonds(gameState);
  changes.push(...bondMigration.changes);

  const migratedState: GameState = {
    ...gameState,
    characters: migratedCharacters,
  };
  if (bondMigration.bonds) {
    migratedState.bonds = bondMigration.bonds;
  }

  return {
    migrated: true,
    changes,
    gameState: migratedState,
  };
}

/**
 * Process raw inventory data from AI response.
 * Handles various formats that AI might return.
 *
 * @param rawInventory - Raw inventory from AI
 * @returns Properly formatted inventory
 */
export function processRawInventory(rawInventory: unknown): Item[] | string[] {
  // Null/undefined - return empty
  if (!rawInventory) {
    return [];
  }

  // Already an array
  if (Array.isArray(rawInventory)) {
    // Check if it's already Item[]
    if (rawInventory.length > 0 && typeof rawInventory[0] === 'object' && rawInventory[0] !== null) {
      return rawInventory as Item[];
    }
    // Legacy string[]
    if (rawInventory.length > 0 && typeof rawInventory[0] === 'string') {
      return migrateInventory(rawInventory as string[]);
    }
    return [];
  }

  // Single string (AI might return just one item name)
  if (typeof rawInventory === 'string') {
    return migrateInventory([rawInventory]);
  }

  return [];
}

/**
 * Ensure player has valid starting stats.
 * Used when creating new games.
 *
 * @param universeName - Name of the universe
 * @returns Default player stats for the universe
 */
export function getDefaultPlayerStats(universeName: string): CharacterStats {
  return {
    hp: DEFAULT_PLAYER_STATS.hp,
    maxHp: DEFAULT_PLAYER_STATS.maxHp,
    gold: getStartingGold(universeName),
  };
}

/**
 * Validate game state structure integrity.
 * @param gameState - Game state to validate
 * @returns Validation errors (empty if valid)
 */
export function validateGameState(gameState: unknown): string[] {
  const errors: string[] = [];

  if (!gameState || typeof gameState !== 'object') {
    errors.push('Game state is not an object');
    return errors;
  }

  const state = gameState as Record<string, unknown>;

  if (!state.id) errors.push('Missing game ID');
  if (!state.playerCharacterId) errors.push('Missing player character ID');
  if (!state.currentLocationId) errors.push('Missing current location ID');
  if (!state.characters || typeof state.characters !== 'object') {
    errors.push('Missing or invalid characters');
  }
  if (!state.locations || typeof state.locations !== 'object') {
    errors.push('Missing or invalid locations');
  }
  if (!state.config || typeof state.config !== 'object') {
    errors.push('Missing or invalid config');
  }

  // Validate player character exists
  if (state.characters && state.playerCharacterId) {
    const chars = state.characters as Record<string, unknown>;
    if (!chars[state.playerCharacterId as string]) {
      errors.push('Player character not found in characters');
    }
  }

  // Validate current location exists
  if (state.locations && state.currentLocationId) {
    const locs = state.locations as Record<string, unknown>;
    if (!locs[state.currentLocationId as string]) {
      errors.push('Current location not found in locations');
    }
  }

  return errors;
}

/**
 * Safe game state loader with automatic migration.
 * Use this when loading games from storage.
 *
 * @param rawState - Raw state from storage
 * @returns Validated and migrated game state, or null if invalid
 */
export function loadAndMigrateGameState(rawState: unknown): GameState | null {
  const errors = validateGameState(rawState);

  if (errors.length > 0) {
    console.error('Invalid game state:', errors);
    return null;
  }

  const gameState = rawState as GameState;
  const { gameState: migrated } = migrateGameState(gameState);

  return migrated;
}
