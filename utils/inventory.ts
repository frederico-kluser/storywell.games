/**
 * @fileoverview Inventory Utilities - Item Management and Validation
 *
 * This module provides comprehensive utilities for managing inventory:
 * - Type guards for Item vs legacy string inventories
 * - Inventory operations (add, remove, stack, find)
 * - Category detection with bilingual keywords
 * - Purchase/sale validation with gold checks
 * - Prompt formatting for AI context
 * - Migration from legacy string[] to Item[]
 *
 * @module utils/inventory
 */

import type { Item, ItemCategory, ItemEffect, CharacterStats, Character } from '../types';
import { ECONOMY, calculateSellPrice, calculateBuyPrice, getPriceRange } from '../constants/economy';

// ============================================================================
// TYPE GUARDS
// ============================================================================

/** Categorias válidas do `Item` canônico (`types.ts` L16-24). */
const ITEM_CATEGORIES: readonly ItemCategory[] = [
  'weapon',
  'armor',
  'consumable',
  'material',
  'quest',
  'valuable',
  'currency',
  'misc',
];

/**
 * Estreita um valor arbitrário de save/resposta de IA para `ItemCategory`.
 * @param value - Valor a validar
 * @returns True se value é uma categoria canônica
 */
const isItemCategory = (value: unknown): value is ItemCategory =>
  typeof value === 'string' && (ITEM_CATEGORIES as readonly string[]).includes(value);

/**
 * Type guard to check if a value is an Item object.
 *
 * O contrato de `Item` (`types.ts` L42-72) exige `name` e `category`, e NÃO tem
 * `id`. Exigir `id` aqui era o BUG-004: o inventário inicial, no shape que o
 * próprio prompt da ficha pede, virava `'Unknown Item'` em `normalizeInventory`.
 *
 * @param item - Value to check
 * @returns True if item is a valid Item object
 */
export function isItem(item: unknown): item is Item {
  if (typeof item !== 'object' || item === null) return false;
  const obj = item as Record<string, unknown>;
  return typeof obj.name === 'string' && obj.name.trim() !== '' && isItemCategory(obj.category);
}

/**
 * Type guard to check if inventory is legacy string[] format.
 * @param inventory - Inventory to check
 * @returns True if inventory is string[]
 */
export function isLegacyInventory(inventory: unknown): inventory is string[] {
  if (!Array.isArray(inventory)) return false;
  if (inventory.length === 0) return false;
  return typeof inventory[0] === 'string';
}

/**
 * Type guard to check if inventory is modern Item[] format.
 * @param inventory - Inventory to check
 * @returns True if inventory is Item[]
 */
export function isItemInventory(inventory: unknown): inventory is Item[] {
  if (!Array.isArray(inventory)) return false;
  if (inventory.length === 0) return true; // Empty array is valid Item[]
  return isItem(inventory[0]);
}

// ============================================================================
// BILINGUAL CATEGORY DETECTION
// ============================================================================

/**
 * Keywords for detecting item categories in multiple languages.
 * Supports: English, Portuguese, Spanish
 */
const CATEGORY_KEYWORDS: Record<ItemCategory, string[]> = {
  consumable: [
    // English
    'potion', 'elixir', 'food', 'drink', 'herb', 'medicine', 'bandage',
    'ration', 'water', 'ale', 'wine', 'bread', 'meat', 'fruit', 'scroll',
    'antidote', 'tonic', 'salve', 'pill', 'injection', 'stim', 'medkit',
    // Portuguese
    'poção', 'pocao', 'elixir', 'comida', 'bebida', 'erva', 'remédio', 'remedio',
    'bandagem', 'ração', 'racao', 'água', 'agua', 'cerveja', 'vinho', 'pão', 'pao',
    'carne', 'fruta', 'pergaminho', 'antídoto', 'antidoto', 'tônico', 'tonico',
    'pomada', 'pílula', 'pilula', 'injeção', 'injecao', 'kit médico',
    // Spanish
    'poción', 'comida', 'bebida', 'hierba', 'medicina', 'vendaje',
    'ración', 'pan', 'pergamino', 'antídoto', 'ungüento', 'pastilla',
  ],
  weapon: [
    // English
    'sword', 'axe', 'bow', 'arrow', 'dagger', 'knife', 'spear', 'staff',
    'wand', 'mace', 'hammer', 'gun', 'pistol', 'rifle', 'laser', 'blade',
    'crossbow', 'bolt', 'club', 'whip', 'flail', 'halberd', 'scythe',
    'grenade', 'bomb', 'explosive', 'blaster', 'lightsaber', 'phaser',
    // Portuguese
    'espada', 'machado', 'arco', 'flecha', 'adaga', 'faca', 'lança', 'lanca',
    'cajado', 'varinha', 'maça', 'maca', 'martelo', 'arma', 'pistola',
    'fuzil', 'sabre', 'besta', 'virote', 'clava', 'chicote', 'foice',
    'granada', 'bomba', 'explosivo', 'sabre de luz',
    // Spanish
    'espada', 'hacha', 'arco', 'flecha', 'daga', 'cuchillo', 'lanza',
    'báculo', 'varita', 'maza', 'martillo', 'arma', 'ballesta', 'látigo',
  ],
  armor: [
    // English
    'armor', 'armour', 'shield', 'helmet', 'helm', 'boots', 'gloves',
    'gauntlets', 'breastplate', 'chainmail', 'leather', 'plate', 'robe',
    'cloak', 'cape', 'vest', 'jacket', 'suit', 'greaves', 'pauldron',
    'bracer', 'visor', 'mask', 'bodysuit',
    // Portuguese
    'armadura', 'escudo', 'elmo', 'capacete', 'botas', 'luvas',
    'manoplas', 'peitoral', 'cota de malha', 'couro', 'placa', 'manto',
    'capa', 'colete', 'jaqueta', 'traje', 'grevas', 'ombreiras',
    'braçadeiras', 'bracadeiras', 'visor', 'máscara', 'mascara',
    // Spanish
    'armadura', 'escudo', 'casco', 'yelmo', 'botas', 'guantes',
    'coraza', 'cota de malla', 'cuero', 'túnica', 'capa', 'chaleco',
  ],
  valuable: [
    // English
    'gold', 'silver', 'gem', 'jewel', 'diamond', 'ruby', 'emerald',
    'sapphire', 'pearl', 'coin', 'treasure', 'ring', 'amulet', 'necklace',
    'bracelet', 'crown', 'scepter', 'goblet', 'statue', 'artifact',
    'relic', 'crystal', 'orb', 'idol', 'tiara',
    // Portuguese
    'ouro', 'prata', 'gema', 'joia', 'jóia', 'diamante', 'rubi',
    'esmeralda', 'safira', 'pérola', 'perola', 'moeda', 'tesouro',
    'anel', 'amuleto', 'colar', 'pulseira', 'coroa', 'cetro',
    'cálice', 'calice', 'estátua', 'estatua', 'artefato', 'relíquia',
    'reliquia', 'cristal', 'orbe', 'ídolo', 'idolo', 'tiara',
    // Spanish
    'oro', 'plata', 'gema', 'joya', 'diamante', 'rubí', 'esmeralda',
    'zafiro', 'perla', 'moneda', 'tesoro', 'anillo', 'amuleto',
    'collar', 'pulsera', 'corona', 'cetro', 'cáliz', 'estatua',
  ],
  material: [
    // English
    'wood', 'stone', 'iron', 'steel', 'ore', 'ingot', 'cloth', 'leather',
    'bone', 'scale', 'feather', 'fur', 'hide', 'thread', 'rope', 'chain',
    'glass', 'oil', 'powder', 'dust', 'essence', 'component', 'reagent',
    // Portuguese
    'madeira', 'pedra', 'ferro', 'aço', 'aco', 'minério', 'minerio',
    'lingote', 'tecido', 'couro', 'osso', 'escama', 'pena', 'pele',
    'pelo', 'fio', 'corda', 'corrente', 'vidro', 'óleo', 'oleo',
    'pó', 'po', 'poeira', 'essência', 'essencia', 'componente', 'reagente',
    // Spanish
    'madera', 'piedra', 'hierro', 'acero', 'mineral', 'lingote',
    'tela', 'cuero', 'hueso', 'escama', 'pluma', 'piel', 'hilo',
    'cuerda', 'cadena', 'vidrio', 'aceite', 'polvo', 'esencia',
  ],
  quest: [
    // English
    'quest', 'key', 'letter', 'note', 'map', 'document', 'evidence',
    'token', 'emblem', 'seal', 'pass', 'ticket', 'invitation', 'contract',
    'deed', 'warrant', 'message', 'journal', 'diary', 'book', 'tome',
    // Portuguese
    'missão', 'missao', 'chave', 'carta', 'nota', 'mapa', 'documento',
    'evidência', 'evidencia', 'ficha', 'emblema', 'selo', 'passe',
    'ingresso', 'convite', 'contrato', 'escritura', 'mandado',
    'mensagem', 'diário', 'diario', 'livro', 'tomo', 'pergaminho antigo',
    // Spanish
    'misión', 'llave', 'carta', 'nota', 'mapa', 'documento',
    'evidencia', 'ficha', 'emblema', 'sello', 'pase', 'boleto',
    'invitación', 'contrato', 'escritura', 'mensaje', 'diario', 'libro',
  ],
  currency: [
    // English
    'coin', 'gold piece', 'silver piece', 'copper piece', 'credit',
    'dollar', 'euro', 'yen', 'peso', 'pound', 'crown', 'ducat',
    'sovereign', 'florin', 'penny', 'cent', 'bitcoin', 'crypto',
    // Portuguese
    'moeda', 'peça de ouro', 'peca de ouro', 'peça de prata', 'crédito',
    'credito', 'dólar', 'dolar', 'real', 'coroa', 'ducado', 'florim',
    // Spanish
    'moneda', 'pieza de oro', 'pieza de plata', 'crédito', 'dólar',
    'corona', 'ducado', 'florín',
  ],
  misc: [
    // English
    'torch', 'lantern', 'candle', 'rope', 'tool', 'kit', 'bag', 'sack',
    'backpack', 'container', 'box', 'chest', 'bottle', 'flask', 'vial',
    'mirror', 'compass', 'spyglass', 'telescope', 'trinket', 'toy',
    // Portuguese
    'tocha', 'lanterna', 'vela', 'corda', 'ferramenta', 'kit', 'bolsa',
    'saco', 'mochila', 'recipiente', 'caixa', 'baú', 'bau', 'garrafa',
    'frasco', 'espelho', 'bússola', 'bussola', 'luneta', 'telescópio',
    'bugiganga', 'brinquedo',
    // Spanish
    'antorcha', 'linterna', 'vela', 'cuerda', 'herramienta', 'bolsa',
    'saco', 'mochila', 'recipiente', 'caja', 'cofre', 'botella',
    'frasco', 'espejo', 'brújula', 'catalejo', 'baratija', 'juguete',
  ],
};

/**
 * Detect item category from name using bilingual keywords.
 * @param name - Item name to analyze
 * @returns Detected category or 'misc' as fallback
 */
export function detectItemCategory(name: string): ItemCategory {
  const lower = name.toLowerCase();

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const keyword of keywords) {
      if (lower.includes(keyword)) {
        return category as ItemCategory;
      }
    }
  }

  return 'misc';
}

// ============================================================================
// INVENTORY OPERATIONS
// ============================================================================

/**
 * Generate a unique ID for a new item.
 * @returns Unique item ID
 */
export function generateItemId(): string {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Create a new Item from basic parameters.
 *
 * Devolve o `Item` CANÔNICO de `types.ts` — sem `id`/`isStackable`/`isEquipped`,
 * que não existem no contrato. `stackable`/`consumable` derivam da categoria
 * (consumível empilha por padrão), a mesma heurística que a migração legada usava.
 *
 * @param name - Item name
 * @param options - Optional item properties
 * @returns New Item object
 */
export function createItem(
  name: string,
  options: Partial<Omit<Item, 'name'>> = {}
): Item {
  const category = options.category || detectItemCategory(name);
  const priceRange = getPriceRange(category);

  const item: Item = {
    name,
    category,
    description: options.description ?? '',
    baseValue: options.baseValue ?? Math.round((priceRange.min + priceRange.max) / 2),
    quantity: options.quantity ?? 1,
    stackable: options.stackable ?? (category === 'consumable' || category === 'material'),
    consumable: options.consumable ?? category === 'consumable',
  };
  if (options.effects !== undefined) item.effects = options.effects;
  if (options.canSell !== undefined) item.canSell = options.canSell;
  if (options.canDrop !== undefined) item.canDrop = options.canDrop;

  return item;
}

/**
 * O `Item` canônico não tem `id` (`types.ts` L42-72), mas saves antigos e itens
 * emitidos pelo schema legado do Mestre ainda carregam o campo. Esta leitura NÃO
 * o promove a contrato: só evita quebrar quem já opera sobre ids existentes.
 * @param item - Item a inspecionar
 * @returns Id legado, quando presente
 */
const readLegacyItemId = (item: Item): string | undefined => (item as Item & { id?: string }).id;

/** `isEquipped` também é campo legado (fora do `Item`); lido só para exibição de saves antigos. */
const isLegacyEquipped = (item: Item): boolean =>
  (item as Item & { isEquipped?: boolean }).isEquipped === true;

/**
 * Find an item in inventory by ID.
 * @param inventory - Item array to search
 * @param itemId - ID to find
 * @returns Found item or undefined
 */
export function findItemById(inventory: Item[], itemId: string): Item | undefined {
  return inventory.find((item) => readLegacyItemId(item) === itemId);
}

/**
 * Find an item in inventory by name (case-insensitive).
 * @param inventory - Item array to search
 * @param name - Name to find
 * @returns Found item or undefined
 */
export function findItemByName(inventory: Item[], name: string): Item | undefined {
  const lower = name.toLowerCase();
  return inventory.find((item) => item.name.toLowerCase() === lower);
}

/**
 * Find all items in inventory by category.
 * @param inventory - Item array to search
 * @param category - Category to filter by
 * @returns Array of matching items
 */
export function findItemsByCategory(inventory: Item[], category: ItemCategory): Item[] {
  return inventory.filter((item) => item.category === category);
}

/**
 * Add an item to inventory, stacking if possible.
 * @param inventory - Current inventory
 * @param item - Item to add
 * @returns New inventory array
 */
export function addItemToInventory(inventory: Item[], item: Item): Item[] {
  // Try to stack with existing item
  if (item.stackable) {
    const existingIndex = inventory.findIndex(
      (inv) => inv.name === item.name && inv.category === item.category && inv.stackable
    );

    if (existingIndex !== -1) {
      const existing = inventory[existingIndex];
      const newQuantity = Math.min(
        (existing.quantity || 1) + (item.quantity || 1),
        ECONOMY.MAX_STACK_SIZE
      );

      const updated = [...inventory];
      updated[existingIndex] = { ...existing, quantity: newQuantity };
      return updated;
    }
  }

  // Add as new item — o Item canônico não carrega id sintético.
  return [...inventory, item];
}

/**
 * Remove an item from inventory (or reduce quantity).
 * @param inventory - Current inventory
 * @param itemId - ID of item to remove
 * @param quantity - Amount to remove (default: all)
 * @returns New inventory array
 */
export function removeItemFromInventory(
  inventory: Item[],
  itemId: string,
  quantity: number = Infinity
): Item[] {
  const index = inventory.findIndex((item) => readLegacyItemId(item) === itemId);
  if (index === -1) return inventory;

  const item = inventory[index];
  const currentQty = item.quantity || 1;

  if (quantity >= currentQty) {
    // Remove entirely
    return inventory.filter((_, i) => i !== index);
  }

  // Reduce quantity
  const updated = [...inventory];
  updated[index] = { ...item, quantity: currentQty - quantity };
  return updated;
}

/**
 * Calculate total inventory value.
 * @param inventory - Item array to value
 * @returns Total base value of all items
 */
export function calculateInventoryValue(inventory: Item[]): number {
  return inventory.reduce((total, item) => {
    const qty = item.quantity || 1;
    const value = item.baseValue || 0;
    return total + qty * value;
  }, 0);
}

/**
 * Calculate total sell value of inventory.
 * @param inventory - Item array to value
 * @returns Total sell value (excluding quest items)
 */
export function calculateInventorySellValue(inventory: Item[]): number {
  return inventory.reduce((total, item) => {
    if (item.category === 'quest') return total;
    const qty = item.quantity || 1;
    const value = item.baseValue || 0;
    return total + qty * calculateSellPrice(value);
  }, 0);
}

// ============================================================================
// VALIDATION FUNCTIONS
// ============================================================================

/**
 * Validation result with reason for failure.
 */
export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validate if player can afford a purchase.
 * @param stats - Player stats with gold
 * @param item - Item to purchase
 * @param quantity - Amount to purchase
 * @returns Validation result
 */
export function validatePurchase(
  stats: CharacterStats,
  item: Item,
  quantity: number = 1
): ValidationResult {
  const totalCost = calculateBuyPrice(item.baseValue || 0) * quantity;

  if (stats.gold < totalCost) {
    return {
      valid: false,
      reason: `Not enough gold. Need ${totalCost}, have ${stats.gold}`,
    };
  }

  return { valid: true };
}

/**
 * Validate if player can sell an item.
 * @param inventory - Player inventory
 * @param itemId - ID of item to sell
 * @param quantity - Amount to sell
 * @returns Validation result
 */
export function validateSale(
  inventory: Item[],
  itemId: string,
  quantity: number = 1
): ValidationResult {
  const item = findItemById(inventory, itemId);

  if (!item) {
    return { valid: false, reason: 'Item not found in inventory' };
  }

  if (item.category === 'quest') {
    return { valid: false, reason: 'Quest items cannot be sold' };
  }

  const currentQty = item.quantity || 1;
  if (quantity > currentQty) {
    return {
      valid: false,
      reason: `Not enough items. Have ${currentQty}, trying to sell ${quantity}`,
    };
  }

  return { valid: true };
}

/**
 * Validate if player can use a consumable item.
 * @param inventory - Player inventory
 * @param itemId - ID of item to use
 * @returns Validation result with item if valid
 */
export function validateItemUse(
  inventory: Item[],
  itemId: string
): ValidationResult & { item?: Item } {
  const item = findItemById(inventory, itemId);

  if (!item) {
    return { valid: false, reason: 'Item not found in inventory' };
  }

  if (item.category !== 'consumable') {
    return { valid: false, reason: 'Only consumable items can be used this way' };
  }

  return { valid: true, item };
}

// ============================================================================
// PROMPT FORMATTING
// ============================================================================

/**
 * Format a single item for display.
 * @param item - Item to format
 * @returns Formatted string (e.g., "Health Potion x3")
 */
export function formatItem(item: Item): string {
  const qty = item.quantity && item.quantity > 1 ? ` x${item.quantity}` : '';
  return `${item.name}${qty}`;
}

/**
 * Format inventory as a simple comma-separated list.
 * @param inventory - Item array to format
 * @returns Formatted string (e.g., "Sword, Health Potion x3, Gold Ring")
 */
export function formatInventorySimple(inventory: Item[]): string {
  if (!inventory || inventory.length === 0) {
    return 'empty';
  }
  return inventory.map(formatItem).join(', ');
}

/**
 * Format inventory for AI prompt context.
 * @param inventory - Item array to format
 * @returns Formatted string for prompt
 */
export function formatInventoryForPrompt(inventory: Item[]): string {
  if (!inventory || inventory.length === 0) {
    return 'Inventory: empty';
  }

  const lines = inventory.map((item) => {
    const qty = item.quantity && item.quantity > 1 ? ` x${item.quantity}` : '';
    const value = item.baseValue ? ` (${item.baseValue}g)` : '';
    const equipped = isLegacyEquipped(item) ? ' [EQUIPPED]' : '';
    return `  - ${item.name}${qty}${value} [${item.category}]${equipped}`;
  });

  return `Inventory:\n${lines.join('\n')}`;
}

/**
 * Format stats for AI prompt context.
 * @param stats - Character stats
 * @returns Formatted string for prompt
 */
export function formatStatsForPrompt(stats: CharacterStats | Record<string, number>): string {
  const entries = Object.entries(stats);
  if (entries.length === 0) return 'Stats: none';

  const formatted = entries.map(([key, value]) => `${key}: ${value}`).join(', ');
  return `Stats: ${formatted}`;
}

/**
 * Format NPCs with inventories for AI prompt context.
 * @param npcs - Array of NPC characters
 * @returns Formatted string for prompt
 */
export function formatNPCsForPrompt(npcs: Character[]): string {
  if (!npcs || npcs.length === 0) {
    return 'No NPCs present';
  }

  const lines = npcs.map((npc) => {
    let text = `- ${npc.name} (${npc.state}): ${npc.description}`;

    // O tipo de `npc.inventory` já é `Item[]`, mas saves antigos podem guardar
    // `string[]`. A cópia para `unknown` é o que deixa os dois guards estreitarem
    // de verdade (sem ela o ramo dos legados fica `never`).
    const inventory: unknown = npc.inventory;
    if (Array.isArray(inventory) && inventory.length > 0) {
      if (isItemInventory(inventory)) {
        const items = inventory
          .map((item) => {
            const qty = item.quantity && item.quantity > 1 ? ` x${item.quantity}` : '';
            return `${item.name}${qty}`;
          })
          .join(', ');
        text += `\n    Inventory: ${items}`;
      } else if (isLegacyInventory(inventory)) {
        text += `\n    Inventory: ${inventory.join(', ')}`;
      }
    }

    return text;
  });

  return lines.join('\n');
}

// ============================================================================
// MIGRATION UTILITIES
// ============================================================================

/**
 * Migrate a single legacy string item to Item object.
 * @param itemString - Legacy item string
 * @returns New Item object
 */
export function migrateInventoryItem(itemString: string): Item {
  return createItem(itemString);
}

/**
 * Migrate legacy string[] inventory to Item[].
 * @param inventory - Legacy or modern inventory
 * @returns Item array
 */
export function migrateInventory(inventory: string[] | Item[] | undefined): Item[] {
  if (!inventory || inventory.length === 0) {
    return [];
  }

  if (isItemInventory(inventory)) {
    return inventory;
  }

  if (isLegacyInventory(inventory)) {
    return inventory.map(migrateInventoryItem);
  }

  return [];
}

// ============================================================================
// ITEM NORMALIZATION (fronteira de dados: IA, saves antigos e arrays mistos)
// ============================================================================

/** Alias legado de nome, aceito por `processAIInventoryResponse` (resposta antiga do Mestre). */
const readItemName = (record: Record<string, unknown>): string | undefined => {
  const raw = typeof record.name === 'string' ? record.name : record.itemName;
  if (typeof raw !== 'string') return undefined;
  const name = raw.trim();
  return name === '' ? undefined : name;
};

/** Lê um número finito; qualquer outra coisa é ausência de campo. */
const readFiniteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Lê um booleano; qualquer outra coisa é ausência de campo. */
const readBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

/** Mantém só efeitos bem formados (`ItemEffect`): efeito inválido não entra no save. */
const readEffects = (value: unknown): ItemEffect[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const effects = value.filter((entry): entry is ItemEffect => {
    if (typeof entry !== 'object' || entry === null) return false;
    const effect = entry as Record<string, unknown>;
    const duration = effect.duration;
    return (
      typeof effect.stat === 'string' &&
      readFiniteNumber(effect.value) !== undefined &&
      (duration === undefined || readFiniteNumber(duration) !== undefined)
    );
  });
  return effects.length > 0 ? effects : undefined;
};

/**
 * Converte um registro bruto de item para o `Item` CANÔNICO de `types.ts`.
 *
 * A entrada pode ser o shape canônico (sem `id`), um parcial vindo da IA ou o
 * formato antigo com `id`/`isStackable`/`isEquipped`. Os campos canônicos são
 * PRESERVADOS; aliases legados são traduzidos (`isStackable` → `stackable`) e o
 * que falta recebe o default de `createItem`. Campos fora do contrato não são
 * copiados — `normalizeInventory` promete `Item[]` de verdade.
 *
 * @param record - Objeto bruto (save antigo ou resposta de IA)
 * @param name - Nome já validado por `readItemName`
 * @returns Item canônico
 */
const itemFromRecord = (record: Record<string, unknown>, name: string): Item => {
  const legacyStackable = readBoolean(record.isStackable);
  return createItem(name, {
    category: isItemCategory(record.category) ? record.category : undefined,
    description: typeof record.description === 'string' ? record.description : undefined,
    baseValue: readFiniteNumber(record.baseValue),
    quantity: readFiniteNumber(record.quantity),
    stackable: readBoolean(record.stackable) ?? legacyStackable,
    consumable: readBoolean(record.consumable),
    effects: readEffects(record.effects),
    canSell: readBoolean(record.canSell),
    canDrop: readBoolean(record.canDrop),
  });
};

/**
 * Normaliza UMA entrada de inventário.
 *
 * - string → formato legado `string[]`, migrado com detecção de categoria;
 * - objeto com nome → `Item` canônico (completo ou parcial, campos preservados);
 * - qualquer outra coisa → placeholder, como antes: não é para aceitar qualquer objeto.
 *
 * @param entry - Entrada bruta de inventário
 * @returns Item canônico
 */
const normalizeInventoryEntry = (entry: unknown): Item => {
  if (typeof entry === 'string') {
    return migrateInventoryItem(entry);
  }
  if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
    const record = entry as Record<string, unknown>;
    const name = readItemName(record);
    if (name) return itemFromRecord(record, name);
  }
  return createItem('Unknown Item');
};

/**
 * Normalize inventory - ensures it's always Item[].
 * Handles mixed arrays and edge cases.
 *
 * BUG-004: o fallback antigo era `createItem('Unknown Item')` para TODO objeto sem
 * `id`, então o inventário da ficha inicial (shape canônico, sem id) era destruído
 * e os campos do contrato (name/category/description/baseValue/quantity/stackable/
 * consumable) desapareciam do `GameState` salvo. Agora objeto com nome é
 * normalizado preservando esses campos; o placeholder fica só para entrada que
 * não é item.
 *
 * @param inventory - Any inventory format
 * @returns Normalized Item array
 */
export function normalizeInventory(inventory: unknown): Item[] {
  if (!inventory || !Array.isArray(inventory)) {
    return [];
  }

  return inventory.map(normalizeInventoryEntry);
}

/**
 * Check if a character needs inventory migration.
 * @param character - Character to check
 * @returns True if migration needed
 */
export function needsInventoryMigration(character: Character): boolean {
  if (!character.inventory || character.inventory.length === 0) {
    return false;
  }
  return isLegacyInventory(character.inventory);
}

/**
 * Process AI response inventory items.
 * Converts AI-generated item data to proper Item objects.
 * @param items - Raw item data from AI response
 * @returns Properly formatted Item array
 */
export function processAIInventoryResponse(items: unknown[]): Item[] {
  // Compartilha a normalização com `normalizeInventory`: os formatos que este
  // caminho já tratava (string legada, objeto parcial, alias `itemName`,
  // `isStackable` antigo) passam pelo mesmo conversor, então os dois caminhos não
  // divergem sobre o que é um `Item`.
  return normalizeInventory(items);
}
