/**
 * @fileoverview Criação de campanha no modo offline — 3 chamadas, não 7.
 *
 * A nuvem fazia sete chamadas sequenciais (blueprint, local, ficha, NPCs,
 * abertura, ganchos, grid). Aqui três micro-prompts de saída JSON fazem o mesmo
 * trabalho: mundo+cena, jogador+NPCs, abertura+ganchos+grid. O `d1` não participa
 * da criação (não há turno para decidir ainda).
 *
 * @module services/offline/world/createWorld
 */

import type { Character, GMResponse, GridPosition, Language, Location, NarrativeGenre } from '../../../types';
import { DEFAULT_PLAYER_STATS, getStartingGold } from '../../../constants/economy';
import { cleanJsonString } from '../../../utils/helpers';
import { jsonrepair } from 'jsonrepair';
import type { NarrativePlan, SceneContext, TextProvider } from '../contracts';
import { buildPrompt } from '../prompts/registry';

export interface OfflineWorldConfig {
	universeName: string;
	universeType: 'original' | 'existing';
	playerName: string;
	playerDesc: string;
	startSituation: string;
	background?: string;
	memories?: string;
	genre?: NarrativeGenre;
	visualStyle?: string;
	combatStyle?: 'descriptive' | 'tactical';
}

export interface OfflineGridSeed {
	locationId: string;
	locationName: string;
	playerPosition: GridPosition;
	characters: { id: string; name: string; x: number; y: number; isPlayer?: boolean }[];
	elements: { symbol: string; name: string; description: string; x: number; y: number }[];
}

export interface OfflineWorldTelemetry {
	phase: 'blueprint' | 'playerSheet' | 'openingNarration';
	model: string;
	durationMs: number;
	success: boolean;
	error?: string;
}

export interface OfflineWorldResult {
	gmResponse: GMResponse;
	universeContext: string;
	gridSeed?: OfflineGridSeed;
	telemetry: OfflineWorldTelemetry[];
}

const PHASE_MAX_TOKENS: Record<'blueprint' | 'playerSheet' | 'openingNarration', number> = {
	blueprint: 700,
	playerSheet: 700,
	openingNarration: 700,
};

function emptyPlan(): NarrativePlan {
	return {
		act: 1,
		beat: 'hook',
		turn: 0,
		sceneIndex: 0,
		tension: 2,
		reward: { pacing: 'none', kind: 'discovery', reason: 'campaign has not started' },
		exploration: { allowed: true, kind: 'investigate', reason: 'first scene' },
		modeBias: 'exploration',
		directive: 'Open the campaign: one place, one problem, one reason to move.',
		balance: { reward: 0.3, exploration: 0.6, pressure: 0.1 },
	};
}

/** Contexto mínimo para os prompts de mundo (não há cena ainda). */
export function seedContext(config: OfflineWorldConfig, language: Language): SceneContext {
	return {
		language,
		storyTitle: config.universeName || 'Untitled campaign',
		...(config.genre ? { genre: String(config.genre) } : {}),
		universe: config.universeName,
		location: {
			id: 'seed',
			name: config.universeName || 'A place not yet named',
			description: config.startSituation || 'A world waiting to be defined.',
			exits: [],
		},
		scene: {
			id: 'seed',
			kind: 'exploration',
			status: 'active',
			objective: config.startSituation || 'Begin the journey.',
			spent: 0,
			softLimit: 4,
			hardLimit: 6,
			clocks: [],
		},
		player: {
			id: 'player',
			name: config.playerName || 'Traveler',
			role: 'player',
			description: config.playerDesc || config.background || 'A traveler with a past.',
		},
		onStage: [],
		memories: [config.background, config.memories].filter((value): value is string => Boolean(value?.trim())),
		recentBeats: [],
		arc: emptyPlan(),
		facts: [],
	};
}

function parseJson(text: string, phase: string): Record<string, unknown> {
	const cleaned = cleanJsonString(text.trim());
	try {
		const parsed = JSON.parse(cleaned) as unknown;
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
		throw new Error('not an object');
	} catch {
		// Alguns modelos embrulham em cerca markdown ou repetem texto: recorta o
		// primeiro objeto balanceado e tenta de novo uma vez.
		const start = cleaned.indexOf('{');
		const end = cleaned.lastIndexOf('}');
		if (start >= 0 && end > start) {
			const sliced = cleaned.slice(start, end + 1);
			try {
				return JSON.parse(sliced) as Record<string, unknown>;
			} catch {
				// LFM3 às vezes esquece uma vírgula/fecha um array no meio: o
				// jsonrepair conserta a sintaxe, não o conteúdo.
				return JSON.parse(jsonrepair(sliced)) as Record<string, unknown>;
			}
		}
		throw new Error(`WORLD_JSON_INVALID:${phase}`);
	}
}

const asString = (value: unknown, fallback: string): string =>
	typeof value === 'string' && value.trim() ? value.trim() : fallback;
const asStringArray = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : [];

function locationFrom(blueprint: Record<string, unknown>): Location {
	const raw = (blueprint.location as Record<string, unknown> | undefined) ?? {};
	return {
		id: 'loc_start',
		name: asString(raw.name, 'Starting Point'),
		description: [
			asString(raw.description, 'A place waiting to be described.'),
			asString(raw.environment, ''),
			asString(raw.hook, ''),
		]
			.filter(Boolean)
			.join(' '),
		connectedLocationIds: [],
	};
}

function playerFrom(
	cast: Record<string, unknown>,
	config: OfflineWorldConfig,
	locationId: string,
	gold: number
): Character {
	const raw = (cast.player as Record<string, unknown> | undefined) ?? {};
	return {
		id: 'player_1',
		name: asString(raw.name, config.playerName || 'Traveler'),
		description: asString(raw.description, config.playerDesc || 'A traveler with a past.'),
		isPlayer: true,
		locationId,
		stats: { ...DEFAULT_PLAYER_STATS, gold },
		inventory: [],
		relationships: {},
		state: 'idle',
		avatarColor: '#57534e',
	};
}

function npcsFrom(cast: Record<string, unknown>, locationId: string): Character[] {
	const list = Array.isArray(cast.npcs) ? cast.npcs : [];
	return list.slice(0, 3).map((item, index) => {
		const raw = (item ?? {}) as Record<string, unknown>;
		return {
			id: `npc_${index + 1}`,
			name: asString(raw.name, `NPC ${index + 1}`),
			description: [asString(raw.description, 'Someone with a stake in this place.'), asString(raw.want, '')]
				.filter(Boolean)
				.join(' '),
			isPlayer: false,
			locationId,
			stats: { hp: 30, maxHp: 30, gold: 5 },
			inventory: [],
			relationships: {},
			state: 'idle',
			avatarColor: '#44403c',
		} satisfies Character;
	});
}

function gridSeedFrom(
	opening: Record<string, unknown>,
	location: Location,
	characters: Character[]
): OfflineGridSeed | undefined {
	const raw = Array.isArray(opening.gridSeed) ? opening.gridSeed : [];
	const elements = raw.slice(0, 8).map((item, index) => {
		const entry = (item ?? {}) as Record<string, unknown>;
		const x = typeof entry.x === 'number' ? entry.x : index % 10;
		const y = typeof entry.y === 'number' ? entry.y : Math.floor(index / 10) % 10;
		return {
			symbol: asString(entry.symbol, String.fromCharCode(65 + index))
				.slice(0, 1)
				.toUpperCase(),
			name: asString(entry.name, asString(entry.kind, 'Element')),
			description: asString(entry.note, asString(entry.description, 'A feature of the scene.')),
			x,
			y,
		};
	});
	const npcs = characters.filter((character) => !character.isPlayer);
	return {
		locationId: location.id,
		locationName: location.name,
		playerPosition: { x: 5, y: 5 },
		characters: [
			{ id: 'player_1', name: characters[0]?.name ?? 'Player', x: 5, y: 5, isPlayer: true },
			...npcs.map((npc, index) => ({
				id: npc.id,
				name: npc.name,
				x: Math.max(0, Math.min(9, 4 + index)),
				y: 4,
			})),
		],
		elements,
	};
}

export interface InitializeOfflineWorldOptions {
	config: OfflineWorldConfig;
	language: Language;
	text: TextProvider;
	onPhase?: (phase: OfflineWorldTelemetry['phase']) => void;
	/** Diagnóstico: recebe o JSON cru de cada fase (não use em produção). */
	onRaw?: (phase: OfflineWorldTelemetry['phase'], json: Record<string, unknown>) => void;
}

/** Roda os 3 prompts de mundo e monta um `GMResponse` compatível com o app. */
export async function initializeOfflineWorld(options: InitializeOfflineWorldOptions): Promise<OfflineWorldResult> {
	const { config, language, text } = options;
	const context = seedContext(config, language);
	const telemetry: OfflineWorldTelemetry[] = [];

	const call = async (
		phase: OfflineWorldTelemetry['phase'],
		promptId: 'WORLD_BLUEPRINT_AND_SCENE' | 'WORLD_PLAYER_AND_NPCS' | 'WORLD_OPENING_HOOKS_AND_GRID',
		payload: Record<string, unknown>
	): Promise<Record<string, unknown>> => {
		options.onPhase?.(phase);
		const startedAt = Date.now();
		const built = buildPrompt(promptId, { context, payload });
		try {
			const result = await text.generate({
				system: built.system,
				user: built.user,
				maxTokens: PHASE_MAX_TOKENS[phase],
				temperature: built.temperature,
				thinking: built.thinking,
				jsonMode: true,
			});
			const parsed = parseJson(result.text, phase);
			options.onRaw?.(phase, parsed);
			telemetry.push({
				phase,
				model: 'local/lfm3-1.7b',
				durationMs: Date.now() - startedAt,
				success: true,
			});
			return parsed;
		} catch (error) {
			telemetry.push({
				phase,
				model: 'local/lfm3-1.7b',
				durationMs: Date.now() - startedAt,
				success: false,
				error: error instanceof Error ? error.message : String(error),
			});
			throw error;
		}
	};

	const blueprint = await call('blueprint', 'WORLD_BLUEPRINT_AND_SCENE', {
		universeName: config.universeName,
		universeType: config.universeType,
		genre: config.genre,
		startSituation: config.startSituation,
		background: config.background,
		visualStyle: config.visualStyle,
		language,
	});
	const cast = await call('playerSheet', 'WORLD_PLAYER_AND_NPCS', {
		universeName: config.universeName,
		premise: blueprint.premise,
		tone: blueprint.tone,
		playerName: config.playerName,
		playerDesc: config.playerDesc,
		language,
	});
	const opening = await call('openingNarration', 'WORLD_OPENING_HOOKS_AND_GRID', {
		universeName: config.universeName,
		premise: blueprint.premise,
		tone: blueprint.tone,
		location: blueprint.location,
		campaignLanguage: language,
	});

	const location = locationFrom(blueprint);
	const characters = [
		playerFrom(cast, config, location.id, getStartingGold(config.universeName)),
		...npcsFrom(cast, location.id),
	];
	const openingNarration = asString(
		opening.openingNarration,
		`${location.description} ${asString(blueprint.premise, 'Something here is about to change.')}`
	);

	const gmResponse: GMResponse = {
		messages: [{ type: 'narration', text: openingNarration }],
		stateUpdates: {
			newLocations: [location],
			newCharacters: characters,
			locationChange: location.id,
			eventLog: asString(blueprint.premise, openingNarration).slice(0, 240),
		},
	};

	const universeContext = [
		`Universe: ${config.universeName}`,
		`Premise: ${asString(blueprint.premise, 'A place at a turning point.')}`,
		`Tone: ${asString(blueprint.tone, 'grounded, tense')}`,
		`Visual style: ${asString(blueprint.visualStyle, 'painterly, natural light')}`,
		`Opening image: ${asString(blueprint.openingImage, '')}`,
		`Hooks: ${asStringArray(opening.hooks).join(' | ')}`,
	]
		.filter((line) => !line.endsWith(': '))
		.join('\n');

	return {
		gmResponse,
		universeContext,
		gridSeed: gridSeedFrom(opening, location, characters),
		telemetry,
	};
}
