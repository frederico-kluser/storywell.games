/**
 * BUG-004 — o inventário inicial da ficha do jogador era DESTRUÍDO na criação da
 * história: `normalizeInventory` exigia `id` e o `Item` canônico do projeto não
 * tem esse campo, então cada item vindo da IA era substituído por
 * `createItem('Unknown Item')` — nome, categoria, descrição, valor e quantidade
 * desapareciam do `GameState` salvo.
 *
 * Contratos que este arquivo protege:
 *  - `services/ai/prompts/initialization/index.ts:216` — o prompt da fase de ficha
 *    pede `name, description, quantity, category, stackable, consumable, baseValue`.
 *  - `types.ts:42-72` — o `Item` canônico é exatamente esse shape; não existe `id`.
 *  - `utils/inventory.ts` — `normalizeInventory` promete `Item[]` e deve normalizar
 *    formatos legados/ambíguos sem descartar os campos canônicos.
 *
 * O primeiro caso é o repro do bug hunt (`ai-orchestration/initial-inventory-destroyed.test.ts`)
 * preservando as asserções originais (nome e categoria do item da ficha) e
 * acrescentando os campos canônicos restantes. Os demais casos travam o que não
 * pode regredir: formatos legados (string, objeto parcial, formato antigo com
 * `id`/`isStackable`) continuam sendo normalizados, e o placeholder permanece
 * apenas para entradas que não são item.
 */

import * as aiModule from '../../utils/ai';
import { runStoryInitializationPipeline } from '../../services/ai/storyInitialization';
import { normalizeInventory, processAIInventoryResponse } from '../../utils/inventory';
import type { StoryConfig } from '../../services/ai/prompts/storyInitialization.prompt';

const config: StoryConfig = {
	universeName: 'Aethoria',
	universeType: 'original',
	playerName: 'Rhea',
	playerDesc: 'A wiry scout with a patched cloak.',
	startSituation: 'On the cold verge outside a walled town.',
	background: 'Raised by the road wardens.',
	memories: 'The smell of woodsmoke.',
	narrativeStyleMode: 'auto',
};

/**
 * One JSON answer per phase, keyed by the AI task the pipeline declares at the call
 * site. The player-sheet answer uses exactly the inventory shape its own prompt asks
 * for (name/description/quantity/category/stackable/consumable/baseValue, no id).
 */
const phaseAnswers: Record<string, unknown> = {
	storyBlueprint: {
		locationSeeds: [
			{
				id: 'loc_1',
				name: 'The Cold Verge',
				environment: 'open moor',
				hook: 'A road sign points nowhere.',
				tone: 'bleak',
			},
		],
		playerSeed: {
			id: 'player_seed',
			name: 'Rhea',
			archetype: 'scout',
			motivation: 'Find the road wardens.',
			visualTraits: 'Patched cloak, cropped hair.',
			gearFocus: 'travel kit',
		},
		npcSeeds: [],
		toneDirectives: ['Cinematic'],
		economyPreset: 'standard',
		questDifficultyTier: 'balanced',
	},
	startingLocation: {
		id: 'loc_1',
		name: 'The Cold Verge',
		description: 'Wind combs the moor grass.',
		connectedExits: [],
	},
	playerSheet: {
		id: 'player_seed',
		seedId: 'player_seed',
		name: 'Rhea',
		description: 'A wiry scout with a patched cloak.',
		stats: { hp: 12, maxHp: 12, gold: 25 },
		inventory: [
			{
				name: 'Worn travel cloak',
				description: 'A reliable layer against unpredictable weather.',
				quantity: 1,
				category: 'armor',
				stackable: false,
				consumable: false,
				baseValue: 10,
			},
		],
	},
	supportingNPCs: { npcs: [] },
	openingNarration: { messages: [{ type: 'narration', text: 'The wind bites at your cheeks.' }] },
	questHooks: { eventLog: 'Rhea arrives at the cold verge.' },
};

describe('story initialization — the player starting inventory must survive normalization', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('keeps the AI-provided item instead of replacing it with “Unknown Item”', async () => {
		jest.spyOn(aiModule, 'queryLLM').mockImplementation(async (_apiKey, _messages, requestConfig) => {
			const answer = phaseAnswers[requestConfig.task ?? ''];
			if (!answer) throw new Error(`unexpected phase task: ${String(requestConfig.task)}`);
			return { text: JSON.stringify(answer) };
		});

		const result = await runStoryInitializationPipeline({ apiKey: 'sk-test', config, language: 'en' });

		const player = result.gmResponse.stateUpdates.newCharacters?.find((character) => character.isPlayer);
		expect(player).toBeDefined();

		// The prompt asked for name/description/quantity/category/stackable/consumable/
		// baseValue; the item the player sees at the start of the campaign must be that
		// cloak, with its category and value — not a placeholder.
		expect(player?.inventory.map((item) => item.name)).toEqual(['Worn travel cloak']);
		expect(player?.inventory[0]?.category).toBe('armor');

		// AC1: todos os campos canônicos do Item atravessam a normalização intactos.
		expect(player?.inventory[0]).toMatchObject({
			name: 'Worn travel cloak',
			description: 'A reliable layer against unpredictable weather.',
			quantity: 1,
			category: 'armor',
			baseValue: 10,
			stackable: false,
			consumable: false,
		});
	});
});

describe('normalizeInventory — o Item canônico (sem `id`) é o formato de saída', () => {
	it('preserva name/description/quantity/category/stackable/consumable/baseValue', () => {
		const items = normalizeInventory([
			{
				name: 'Worn travel cloak',
				description: 'A reliable layer against unpredictable weather.',
				quantity: 1,
				category: 'armor',
				baseValue: 10,
				stackable: false,
				consumable: false,
			},
		]);

		expect(items).toHaveLength(1);
		expect(items[0]).toEqual({
			name: 'Worn travel cloak',
			description: 'A reliable layer against unpredictable weather.',
			quantity: 1,
			category: 'armor',
			baseValue: 10,
			stackable: false,
			consumable: false,
		});
	});

	it('continua migrando o formato legado string[] para Item', () => {
		const items = normalizeInventory(['Health Potion']);

		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			name: 'Health Potion',
			category: 'consumable',
			quantity: 1,
			stackable: true,
			consumable: true,
		});
	});

	it('normaliza o formato antigo (com `id`/`isStackable`) sem descartar o item', () => {
		const items = normalizeInventory([
			{ id: 'item_1', name: 'Rusty Sword', category: 'weapon', quantity: 2, isStackable: false, isEquipped: false },
		]);

		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			name: 'Rusty Sword',
			category: 'weapon',
			quantity: 2,
			stackable: false,
		});
		// `id`/`isStackable`/`isEquipped` são formato legado de ENTRADA, não do Item canônico.
		expect(items[0]).not.toHaveProperty('id');
	});

	it('normaliza objeto parcial (só `name`) em vez de virar placeholder', () => {
		const items = normalizeInventory([{ name: 'Old Rope' }]);

		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ name: 'Old Rope', category: 'material', quantity: 1 });
	});

	it('preserva o placeholder apenas para entradas que não são item', () => {
		const items = normalizeInventory([null, 42, { quantity: 3 }]);

		expect(items.map((item) => item.name)).toEqual(['Unknown Item', 'Unknown Item', 'Unknown Item']);
		expect(normalizeInventory(undefined)).toEqual([]);
		expect(normalizeInventory('not an inventory')).toEqual([]);
	});

	it('normaliza array misto (string legada + objeto canônico) item a item', () => {
		const items = normalizeInventory(['Health Potion', { name: 'Cloak', category: 'armor' }]);

		expect(items.map((item) => item.name)).toEqual(['Health Potion', 'Cloak']);
	});
});

describe('processAIInventoryResponse — formatos legados que ele já tratava', () => {
	it('aceita o alias legado `itemName` e deriva a categoria', () => {
		const items = processAIInventoryResponse([{ itemName: 'Old Rope', quantity: 2 }]);

		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ name: 'Old Rope', quantity: 2, category: 'material' });
	});
});
