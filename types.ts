export type Language = 'en' | 'pt' | 'es' | 'fr' | 'ru' | 'zh';

export enum MessageType {
	NARRATION = 'NARRATION',
	DIALOGUE = 'DIALOGUE',
	SYSTEM = 'SYSTEM',
}

// ============================================================================
// ITEM & CURRENCY SYSTEM
// ============================================================================

/**
 * Category of an item - affects pricing, AI behavior, and mechanics.
 */
export type ItemCategory =
	| 'weapon' // Weapons - swords, bows, staffs, etc.
	| 'armor' // Armor and protection gear
	| 'consumable' // Potions, food, scrolls - removed on use
	| 'material' // Crafting materials
	| 'quest' // Quest items - cannot be sold
	| 'valuable' // Jewelry, gems, treasures - high value
	| 'currency' // Money items (gold coins, gems used as currency)
	| 'misc'; // Miscellaneous items

/**
 * Effect that an item has when used (for consumables).
 */
export interface ItemEffect {
	/** Stat to affect (e.g., 'hp', 'mana', 'strength') */
	stat: string;
	/** Value change (+50 HP, -10 mana, etc.) */
	value: number;
	/** Optional duration in turns for buffs/debuffs */
	duration?: number;
}

/**
 * Represents an item in inventory with full metadata.
 * Replaces the old string[] inventory system.
 */
export interface Item {
	/** Unique name for identification */
	name: string;

	/** Short description for display (AI-generated) */
	description?: string;

	/** Quantity of this item (default: 1) */
	quantity: number;

	/** Category affects pricing and mechanics */
	category: ItemCategory;

	/** Base value in gold for buy/sell */
	baseValue?: number;

	/** Whether identical items can stack */
	stackable: boolean;

	/** Whether item is consumed on use */
	consumable: boolean;

	/** Effects when used (for consumables) */
	effects?: ItemEffect[];

	/** Whether item can be sold (quest items = false) */
	canSell?: boolean;

	/** Whether item can be dropped */
	canDrop?: boolean;
}

/**
 * Legacy inventory format for backwards compatibility.
 * New code should use Item[], but string[] is still supported for migration.
 */
export type LegacyInventory = string[];

/**
 * Character stats with required gold field.
 * Gold is the primary currency in all universes.
 */
export interface CharacterStats {
	hp: number;
	maxHp: number;
	gold: number;
	[key: string]: number;
}

export interface Character {
	id: string;
	gameId?: string; // Foreign Key for IndexedDB
	name: string;
	description: string;
	isPlayer: boolean;
	locationId: string;
	stats: CharacterStats; // Now typed with required gold, hp, maxHp
	inventory: Item[]; // Structured item list with metadata (legacy string[] auto-migrated)
	/**
	 * CharacterID -> 0-100 (Affinity).
	 *
	 * @deprecated desde S6. Substituído por `GameState.bonds` (`Bond`), que separa
	 * afeto, confiança e medo em três eixos. Mantido APENAS para migração; nenhum
	 * código novo deve ler ou escrever aqui.
	 *
	 * Migração (uma vez, em `utils/migration.ts`):
	 *   affection = clamp((v - 50) * 2, -100, 100)
	 *   trust     = clamp( v - 50,      -100, 100)
	 *   fear      = 0
	 *
	 * NÃO REMOVA nesta onda: o campo ainda é lido/escrito por
	 * `services/ai/storyInitialization.ts`, `services/ai/openaiClient.ts`,
	 * `hooks/useGameEngine.ts` e testes.
	 */
	relationships: Record<string, number>;
	state: 'idle' | 'talking' | 'fighting' | 'unconscious' | 'dead';
	avatarColor?: string; // Fallback Hex code
	avatarBase64?: string; // Generated Image Data (stored in IndexedDB)
	avatarUrl?: string; // Generated Image URL from DALL-E (legacy, for backwards compatibility)
}

export interface Location {
	id: string;
	gameId?: string; // Foreign Key for IndexedDB
	name: string;
	description: string;
	connectedLocationIds: string[];
	/** Base64 background image for immersive chat experience */
	backgroundImage?: string;
}

export interface GameEvent {
	id: string;
	gameId?: string; // Foreign Key for IndexedDB
	turn: number;
	description: string;
	importance: 'low' | 'medium' | 'high';
}

export interface ChatMessage {
	id: string;
	gameId?: string; // Foreign Key for IndexedDB
	senderId: string; // 'GM', 'SYSTEM', or CharacterID
	text: string;
	type: MessageType;
	timestamp: number;
	pageNumber: number;
	voiceTone?: string; // Emotional tone for TTS (e.g., 'excited', 'mysterious', 'angry', 'sad', 'neutral')
	/**
	 * S4 — mensagem que NÃO é persistida nem entra no contexto. Escrito pelo MOTOR.
	 * Usada pela fala do mundo numa recusa: é mostrada e descartada, para que
	 * tentativas recusadas não poluam a história nem o `pageNumber`.
	 * O filtro fica em `sanitizeMessages` (`utils/messages.ts`), que é o que `db.ts`
	 * usa antes de gravar — implementação NÃO é deste commit.
	 */
	ephemeral?: boolean;
}

/**
 * Gêneros narrativos suportados com convenções específicas.
 */
export type NarrativeGenre =
	| 'epic_fantasy' // Tolkien-style: dicção arcaica, estrutura paratática
	| 'dark_fantasy' // Grimdark: violência gráfica, moralidade cinza
	| 'sword_sorcery' // Howard-style: prosa dinâmica, ação poética
	| 'cosmic_horror' // Lovecraft-style: narrador não confiável, pavor crescente
	| 'noir' // Hardboiled: cinismo, símiles inesperados
	| 'sci_fi_space' // Space opera: terminologia técnica, escala épica
	| 'cyberpunk' // Dystopia tecnológica: jargão de rua, alta tecnologia
	| 'steampunk' // Era vitoriana com tecnologia: formalidade, gadgets
	| 'post_apocalyptic' // Sobrevivência: escassez, desconfiança
	| 'mystery' // Detetive: pistas, red herrings, revelação gradual
	| 'romance' // Foco em relacionamentos: tensão emocional
	| 'comedy' // Humor: timing, subversão de expectativas
	| 'historical' // Época específica: precisão cultural
	| 'superhero' // Ação heróica: dilemas morais, poderes
	| 'slice_of_life'; // Cotidiano: momentos pequenos, realismo

export type NarrativeStyleMode = 'auto' | 'custom';

export interface GameConfig {
	universeType: 'original' | 'existing';
	universeName: string;
	combatStyle: 'descriptive' | 'tactical';
	dialogueHeavy: boolean;
	language: Language; // The language the story is generated in
	/** Gênero narrativo para aplicar convenções de estilo específicas */
	genre?: NarrativeGenre;
	/**
	 * Visual style reference for avatar generation.
	 * Contains a reference to an existing artwork, movie, game, or artist style
	 * that will be used as the visual foundation for all character avatars.
	 * Example: "Studio Ghibli", "Dark Souls concept art", "Akira Toriyama style"
	 */
	visualStyle?: string;
	/** Strategy used to define the narrative tone (auto vs custom) */
	narrativeStyleMode?: NarrativeStyleMode;
	/** Player-provided narrative style instructions when using custom mode */
	customNarrativeStyle?: string; // formatted brief
	/** Raw text entered by the player before normalization */
	customNarrativeStyleRaw?: string;
}

// The "Hydrated" Game State used by the React App (Runtime View Model)
export interface GameState {
	id: string;
	title: string;
	turnCount: number;
	lastPlayed: number;
	config: GameConfig;
	/** Runtime narrative overrides editable mid-campaign */
	narrativeConfig?: NarrativeConfig;

	// Runtime collections (Constructed from Relational DB tables on load)
	characters: Record<string, Character>;
	locations: Record<string, Location>;
	messages: ChatMessage[];
	events: GameEvent[];

	// Current Context Pointers
	playerCharacterId: string;
	currentLocationId: string;

	// Heavy Context - Persistent narrative context updated after each action
	heavyContext?: HeavyContext;

	// Universe Context - Deep narrative context generated at universe creation
	// Contains: communication style, slang, currency, cultural elements, etc.
	universeContext?: string;

	// Theme Colors - AI-generated color palette based on universe context
	// Falls back to DEFAULT_THEME_COLORS when not set
	themeColors?: ThemeColors;

	// Viewed Cards - Track message IDs that have been displayed with typewriter effect
	// Cards in this list will show text instantly without animation on subsequent views
	viewedCards?: string[];

	// Grid Map Snapshots - Historical grid positions associated with message numbers
	// Each snapshot captures character positions at a specific point in the story
	gridSnapshots?: GridSnapshot[];

	// Grid Last Viewed - Tracks the message number of the last viewed grid snapshot
	// Used to highlight the map button when there are unviewed grid updates
	gridLastViewedMessageNumber?: number;

	// ========================================================================
	// ONDA 2 — todos opcionais, todos escritos pelo MOTOR
	// ========================================================================

	// --- Sistema de cena (tipos no fim deste arquivo) ---
	/**
	 * Cena corrente. Esta é a CASA de `SceneState`, que foi congelado sem uma
	 * (nota N1 de `docs/game-mechanics-types.ts.md`). Sem este campo, S1, S2 e S4
	 * não têm onde escrever.
	 */
	scene?: SceneState;

	// --- S1 ---
	/**
	 * Disposição de conversa por NPC. Chave = `characterId`.
	 * Leve: continua dentro do `metaData` da store `games`, sem store própria.
	 */
	npcSocial?: Record<string, NpcSocialState>;

	// --- S6 ---
	/**
	 * Grafo social. Chave = `${fromId}->${toId}`.
	 * Leve: continua dentro do `metaData` da store `games`, sem store própria.
	 */
	bonds?: Record<string, Bond>;

	// --- S5 ---
	/**
	 * Memória episódica. Coleção PESADA: exige store própria (`memories`).
	 * Precisa ser destruturada para fora do `metaData` nos DOIS pontos de escrita —
	 * `saveGame` e `saveGameMeta` — e re-hidratada DEPOIS do spread em `loadGame`.
	 * Ver bloco B4 de `docs/game-mechanics-types.ts.md` (não é deste commit).
	 */
	memories?: MemoryItem[];

	// --- S7 ---
	/**
	 * Cache de cenário visitado. Chave = `locationId`. Coleção PESADA: store própria
	 * (`locationSnapshots`). Mesma regra dos dois pontos de desestruturação de S5.
	 */
	locationSnapshots?: Record<string, LocationSnapshot>;

	// ========================================================================
	// S9 — EDIÇÃO OFFLINE (aditivo; o site não usa)
	// ========================================================================
	/**
	 * Estado do diretor narrativo local (atos/beats/dívidas de recompensa e
	 * exploração). Opaco aqui de propósito: o tipo mora em
	 * `services/offline/narrative` e `services/offline` valida o que lê.
	 */
	offlineNarrative?: unknown;
}

/**
 * Dados de um novo personagem a ser criado durante a resposta.
 * Usado quando um NPC fala pela primeira vez e ainda não existe no jogo.
 * Supports both legacy string[] inventory and new Item[] format.
 */
export interface NewCharacterData {
	id: string;
	name: string;
	description: string;
	locationId: string;
	state: 'idle' | 'talking' | 'fighting' | 'unconscious' | 'dead';
	/** Inventory - accepts Item[] (new) or string[] (legacy, auto-migrated) */
	inventory?: Item[] | string[];
	/** Stats as key-value pairs from AI response */
	stats?: { key: string; value: number }[];
}

/**
 * Mensagem de resposta do Game Master.
 * Pode ser uma narração, diálogo de personagem ou mensagem de sistema.
 *
 * Para diálogos de personagens:
 * - Se o personagem já existe: apenas characterName e dialogue
 * - Se é um personagem NOVO: inclui newCharacterData com os dados para criação
 */
export interface GMResponseMessage {
	/** Tipo de mensagem: narração do GM, diálogo de personagem, ou sistema */
	type: 'narration' | 'dialogue' | 'system';

	/** Tom emocional para TTS (e.g., 'excited', 'mysterious', 'angry') */
	voiceTone?: string;

	// --- Para narrações e mensagens de sistema ---
	/** Texto da narração ou mensagem de sistema (usado quando type !== 'dialogue') */
	text?: string;

	// --- Para diálogos de personagens ---
	/** Nome do personagem que está falando (usado quando type === 'dialogue') */
	characterName?: string;

	/** Texto do diálogo do personagem (usado quando type === 'dialogue') */
	dialogue?: string;

	/** Dados do personagem se for um NPC NOVO que ainda não existe no jogo */
	newCharacterData?: NewCharacterData;
}

export interface GMResponse {
	/** Array de balões/mensagens para exibir na UI */
	messages: GMResponseMessage[];
	stateUpdates: {
		newLocations?: Location[];
		newCharacters?: Character[];
		updatedCharacters?: Partial<Character>[]; // Must include ID
		locationChange?: string; // New Location ID for player
		eventLog?: string; // Short summary of what happened this turn
	};

	// ========================================================================
	// ONDA 2 — todos opcionais, todos escritos pelo MODELO (o motor só valida,
	// trunca e converte rótulo em número). O modelo NUNCA devolve números de
	// paciência, de vínculo ou de escalada.
	// ========================================================================

	// --- S1 ---
	/** Um por NPC endereçado neste turno. Máximo 3. Emitido pelo MODELO. */
	socialUpdates?: SocialUpdate[];

	// --- S2 + [GUIDELINES §11.12.2] ---
	/**
	 * Intenção do modelo sobre a cena corrente. O motor decide se acata: o
	 * orçamento (`SceneBudget`) e o encerramento forçado continuam sendo dele.
	 */
	sceneUpdate?: {
		kind?: SceneKind;
		/** Pergunta fechada de sim/não. Serve de critério de saída. */
		objective?: string;
		/** [GUIDELINES §11.12.2] */
		status?: SceneStatus;
		exitReason?: SceneExitReason;
		/** [GUIDELINES §11.12.2] 1-3 linhas, formato [SCENE]/[COST]/[PENDING]. Exigido em 'closed'. */
		summary?: string;
		/** S2 — exatamente 2, declaradas na abertura do combate. */
		stakes?: [CombatStake, CombatStake];
		/** S2 — exatamente 2 condições de vitória. */
		victoryConditions?: [string, string];
		/** S2 — exatamente 1 condição de derrota. Padrão é captura/perda, não morte. */
		defeatCondition?: string;
	};

	/**
	 * [GUIDELINES §11.12.2] Avanço de relógios pedido pelo modelo. `delta` em
	 * [-1, 3]; `reveal` torna visível um relógio oculto. O MOTOR aplica e clampa.
	 */
	clockUpdates?: ClockUpdate[];

	/** [GUIDELINES §11.12.2, §3.4] Qual movimento duro o Mestre gastou neste turno. */
	hardMoveUsed?: HardMoveKind;

	// --- S5 ---
	/** Máximo 2 por turno. A maioria dos turnos não emite nenhuma. */
	memories?: MemoryEmission[];
	/** Ids de `MemoryItem` que este turno fechou. */
	resolvedMemoryIds?: string[];
	/** Ids de `MemoryItem` que este turno quebrou (promessa não cumprida). */
	brokenMemoryIds?: string[];

	// --- S6 ---
	/** Máximo 4 por turno, 2 por vínculo. Substitui `stateUpdates.updatedCharacters[].relationships`. */
	bondEvents?: BondEvent[];

	// --- S7 ---
	locationUpdate?: {
		/** Máximo 2 por turno, ≤ 12 palavras cada. Marcas do jogador; NUNCA derivam. */
		playerChanges?: string[];
		/** Chave é o `GridElement.symbol`, não o id — o modelo só conhece o símbolo. */
		elementStates?: { symbol: string; state: ElementState }[];
		danger?: LocationDanger;
		/** Só quando o motor concedeu DRIFT ALLOWANCE > 0. Exatamente um. ≤ 15 palavras. */
		driftFact?: string;
	};

	// --- S9 — edição offline (aditivo) ---
	/** Estado do diretor narrativo local para o save (o site ignora). */
	offlineNarrative?: unknown;
}

// Probability system for action options
export type FateEventType = 'good' | 'bad' | 'neutral';

/**
 * Que tipo de jogada uma opção oferecida é. As cinco intenções cobrem o leque de
 * respostas a uma cena e cada uma tem sua faixa própria de chances.
 * [GUIDELINES §7.1, §11.12.2] Emitida pelo MODELO.
 *
 * - `PRESS` ataca o objetivo de frente
 * - `LEVERAGE` gasta um recurso concreto para comprar posição ou efeito
 * - `PROBE` colhe informação
 * - `SIDESTEP` muda a posição sem avançar o objetivo
 * - `ESCALATE` força a questão: posição vai para `desperate`, efeito +1
 */
export type ActionIntent = 'PRESS' | 'LEVERAGE' | 'PROBE' | 'SIDESTEP' | 'ESCALATE';

/**
 * Uma das opções oferecidas ao jogador.
 *
 * A FORMA do tipo não mudou — `goodChance`/`badChance` continuam obrigatórios e
 * numéricos, então nenhum chamador quebra. O que muda na Onda 2 é QUEM os escreve:
 * o schema de `actionOptions.prompt.ts` deixa de pedi-los ao modelo e o MOTOR passa
 * a derivá-los do degrau de dificuldade (S3).
 */
export interface ActionOption {
	text: string; // The action text
	goodChance: number; // Probability (0-100) of something good happening
	badChance: number; // Probability (0-100) of something bad happening
	goodHint?: string; // Brief hint about what good thing could happen
	badHint?: string; // Brief hint about what bad thing could happen

	// --- Onda 2, todos opcionais ---
	/** S3 — a avaliação de dificuldade que gerou os dois números acima. Escrita pelo MOTOR. */
	difficulty?: DifficultyAssessment;
	/** [GUIDELINES §7.1, §11.12.2] Que tipo de jogada esta opção é. Emitido pelo MODELO. */
	intent?: ActionIntent;
	/** [GUIDELINES §7.2, §11.12.2] O que pode piorar. ≤ 6 palavras. Emitido pelo MODELO. */
	risks?: string;
	/** [GUIDELINES §7.2, §11.12.2] Gasto dê no que der. ≤ 6 palavras, ou "nada". Emitido pelo MODELO. */
	costs?: string;
}

export interface FateResult {
	type: FateEventType; // What happened: good, bad, or neutral
	hint?: string; // The hint for the AI to use in story generation
}

/**
 * Heavy Context - Persistent narrative context that tracks:
 * - Current mission/objective
 * - Active problems/conflicts
 * - Current concerns/worries
 * - Important ongoing story elements
 *
 * This context is included in every decision-making prompt and updated after each action.
 */
export interface HeavyContext {
	mainMission?: string; // Broad, long-term mission that can span arcs
	currentMission?: string; // The player's current objective/quest
	activeProblems?: string[]; // Current problems, conflicts, or dangers
	currentConcerns?: string[]; // Worries, fears, or things to watch out for
	importantNotes?: string[]; // Other important ongoing story elements
	lastUpdated?: number; // Timestamp of last update
}

// ============================================================================
// NARRATIVE QUALITY TYPES
// ============================================================================

/**
 * Níveis de intensidade narrativa que controlam o ritmo da história.
 */
export type PacingLevel = 'high_tension' | 'building' | 'moderate' | 'calm' | 'release';

/**
 * Estado de pacing/ritmo da cena atual.
 */
export interface PacingState {
	/** Nível atual de tensão */
	currentLevel: PacingLevel;
	/** Número de turnos neste nível */
	turnsAtLevel: number;
	/** Tendência: rising, falling, stable */
	trend: 'rising' | 'falling' | 'stable';
	/** Último clímax (turno) */
	lastClimax?: number;
	/** Último momento de respiro (turno) */
	lastBreather?: number;
}

/**
 * Sistema de foreshadowing e callbacks.
 */
export interface NarrativeThread {
	/** ID único da thread */
	id: string;
	/** Tipo: foreshadowing (plantado), callback (referência), chekhov (objeto) */
	type: 'foreshadowing' | 'callback' | 'chekhov_gun';
	/** Descrição do elemento plantado */
	description: string;
	/** Turno em que foi plantado */
	plantedTurn: number;
	/** Status: planted, referenced, resolved */
	status: 'planted' | 'referenced' | 'resolved';
	/** Turno em que foi resolvido (se aplicável) */
	resolvedTurn?: number;
	/** Importância: minor, moderate, major */
	importance: 'minor' | 'moderate' | 'major';
}

/**
 * Extended GameConfig with narrative settings.
 */
export interface NarrativeConfig {
	/** Gênero narrativo do universo */
	genre?: NarrativeGenre;
	/** Instruções personalizadas fornecidas pelo jogador */
	customNarrativeStyle?: string;
	/** Texto bruto fornecido pelo jogador */
	customNarrativeStyleRaw?: string;
	/** Estratégia usada para definir o estilo narrativo */
	narrativeStyleMode?: NarrativeStyleMode;
	/** Estado atual do pacing */
	pacingState?: PacingState;
	/** Threads narrativas ativas */
	narrativeThreads?: NarrativeThread[];
}

// ============================================================================
// THEME COLORS SYSTEM
// ============================================================================

/**
 * Theme colors for the application UI.
 * Generated by AI based on the universe context or manually customized.
 * All colors should be valid CSS color values (hex, rgb, etc.)
 */
export interface ThemeColors {
	/** Primary background color (e.g., main page background) */
	background: string;
	/** Secondary background color (e.g., cards, modals) */
	backgroundSecondary: string;
	/** Accent background (e.g., highlighted sections) */
	backgroundAccent: string;

	/** Primary text color */
	text: string;
	/** Secondary/muted text color */
	textSecondary: string;
	/** Accent text color (e.g., links, highlights) */
	textAccent: string;

	/** Primary border color */
	border: string;
	/** Strong/emphasis border color */
	borderStrong: string;

	/** Primary button background */
	buttonPrimary: string;
	/** Primary button text */
	buttonPrimaryText: string;
	/** Secondary button background */
	buttonSecondary: string;
	/** Secondary button text */
	buttonSecondaryText: string;

	/** Success color (e.g., positive actions, luck) */
	success: string;
	/** Warning color (e.g., caution, medium risk) */
	warning: string;
	/** Danger/error color (e.g., errors, high risk) */
	danger: string;

	/** Shadow color for retro effects */
	shadow: string;

	/**
	 * Theme font family name (Google Fonts family name).
	 * Must match a font from the THEMED_FONTS registry in constants/fonts.ts.
	 * Example: "VT323", "Press Start 2P", "Orbitron"
	 */
	fontFamily?: string;

	/**
	 * Font size multiplier for the theme.
	 * 1.0 is the default size. Range: 0.5 - 2.0
	 * Stored per-game, not globally.
	 */
	fontSize?: number;
}

/**
 * Default theme colors matching the current site design.
 * Stone-based retro monochrome palette.
 */
export const DEFAULT_THEME_COLORS: ThemeColors = {
	background: '#f5f5f4', // stone-100
	backgroundSecondary: '#ffffff',
	backgroundAccent: '#e7e5e4', // stone-200

	text: '#1c1917', // stone-900
	textSecondary: '#78716c', // stone-500
	textAccent: '#44403c', // stone-700

	border: '#d6d3d1', // stone-300
	borderStrong: '#1c1917', // stone-900

	buttonPrimary: '#1c1917', // stone-900
	buttonPrimaryText: '#ffffff',
	buttonSecondary: '#e7e5e4', // stone-200
	buttonSecondaryText: '#1c1917',

	success: '#166534', // green-800
	warning: '#d97706', // amber-600
	danger: '#dc2626', // red-600

	shadow: '#1c1917', // stone-900

	fontFamily: 'VT323', // Default retro terminal font
	fontSize: 1.0, // Default font size multiplier
};

/**
 * Default font family (VT323 - retro terminal style)
 */
export const DEFAULT_FONT_FAMILY = 'VT323';

/**
 * Default font size multiplier (1.0 = 100%)
 */
export const DEFAULT_FONT_SIZE = 1.0;

// ============================================================================
// GRID MAP SYSTEM
// ============================================================================

/**
 * Represents a position on the 10x10 grid map.
 * Coordinates range from 0-9 for both x and y.
 */
export interface GridPosition {
	/** X coordinate (0-9, left to right) */
	x: number;
	/** Y coordinate (0-9, top to bottom) */
	y: number;
}

/**
 * Represents a character's position on the grid.
 * Note: avatar images are resolved at render time from the active story's characters
 * to avoid duplicating base64 blobs across every snapshot in the history.
 */
export interface GridCharacterPosition {
	/** Character ID */
	characterId: string;
	/** Character name for display */
	characterName: string;
	/** Grid position */
	position: GridPosition;
	/** Whether this is the player character */
	isPlayer: boolean;
}

/**
 * An element/object on the grid (door, chest, tree, etc.)
 */
export interface GridElement {
	/** Unique ID for this element */
	id: string;
	/** Single letter symbol to display on grid (A-Z) */
	symbol: string;
	/** Name of the element (e.g., "Oak Door", "Treasure Chest") */
	name: string;
	/** Description shown in popup when clicked */
	description: string;
	/** Grid position */
	position: GridPosition;
}

/**
 * A snapshot of the grid state at a specific point in the story.
 * Each snapshot is associated with a message/card number.
 * Note: background images are resolved at render time via locationId to avoid
 * duplicating large base64 blobs across every snapshot in the history.
 */
export interface GridSnapshot {
	/** Unique ID for this snapshot */
	id: string;
	/** Game ID this snapshot belongs to */
	gameId: string;
	/** The message pageNumber when this grid state was captured */
	atMessageNumber: number;
	/** Timestamp when this snapshot was created */
	timestamp: number;
	/** Location ID this grid represents */
	locationId: string;
	/** Location name for display */
	locationName: string;
	/** Array of character positions on the grid */
	characterPositions: GridCharacterPosition[];
	/** Scene elements on the grid (doors, chests, trees, etc.) */
	elements?: GridElement[];
}

/**
 * Response from the grid update prompt.
 * Note: This is a DELTA response - only contains items that CHANGED.
 */
export interface GridUpdateResponse {
	/** Whether the grid should be updated */
	shouldUpdate: boolean;
	/** Characters whose positions CHANGED (delta only - not all characters) */
	characterPositions?: {
		characterId: string;
		characterName: string;
		x: number;
		y: number;
		isPlayer: boolean;
	}[];
	/** NEW or MOVED elements only (delta only - not all elements) */
	elements?: {
		symbol: string;
		name: string;
		description: string;
		x: number;
		y: number;
	}[];
	/** Symbols of elements that were REMOVED from the scene */
	removedElements?: string[];
	/** Brief explanation of what changed */
	reasoning?: string;
}

// ============================================================================
// SISTEMA DE CENA — orçamento de interações, relógios e graus de resultado
// ============================================================================
//
// Contrato congelado antes da paralelização. Existe para resolver dois defeitos
// estruturais do motor anterior:
//
// 1. **Diálogo eterno.** Não havia contador de cena, condição de saída nem estado
//    "cena encerrada". O prompt do GM instruía o NPC a sempre aguardar a resposta
//    do jogador, sem nenhuma regra oposta. Uma conversa podia durar para sempre.
// 2. **Resolução binária.** O sistema de destino proibia explicitamente redação de
//    sucesso parcial e mandava falha catastrófica — eliminando o meio-termo, que é
//    onde mora o RPG interessante.

/** Por que uma cena terminou. Registrado para o GM não repetir a mesma saída. */
export type SceneExitReason =
	| 'objective_met'
	| 'objective_failed'
	| 'budget_exhausted'
	| 'location_changed'
	| 'player_disengaged'
	| 'escalated';

/** Ciclo de vida de uma cena. */
export type SceneStatus = 'active' | 'closing' | 'closed';

/** Natureza da cena — define quantas interações ela merece. */
export type SceneKind = 'dialogue' | 'exploration' | 'combat' | 'downtime' | 'travel';

/**
 * Orçamento de interações de uma cena.
 *
 * `spent` é incrementado pelo motor a cada turno, NUNCA pelo modelo — o modelo
 * relata intenção, o motor conta. Quando `spent >= softLimit` o GM recebe pressão
 * para convergir; em `spent >= hardLimit` o motor força o encerramento,
 * independentemente do que o modelo devolver.
 */
export interface SceneBudget {
	/** Turnos já gastos nesta cena. */
	spent: number;
	/** A partir daqui o GM é instruído a convergir para uma saída. */
	softLimit: number;
	/** Teto absoluto: o motor encerra a cena, com ou sem cooperação do modelo. */
	hardLimit: number;
}

/**
 * Relógio de pressão (clock). Avança com o tempo ficcional ou com a falha do
 * jogador, e dispara uma consequência ao encher. É o antídoto para a estagnação:
 * enquanto o jogador conversa, algo se move contra ele.
 */
export interface StoryClock {
	id: string;
	/** O que acontece quando encher. Escrito para o jogador poder inferir. */
	name: string;
	filled: number;
	segments: number;
	/** Visível na UI, ou pressão silenciosa que o jogador só sente. */
	hidden: boolean;
	/** Turno em que foi criado. */
	createdTurn: number;
	/** Consequência aplicada ao encher. */
	payoff: string;
}

/**
 * Pedido do MODELO para mover um relógio. O motor aplica, clampa e decide se
 * acata — o modelo nunca escreve `filled` direto. [GUIDELINES §4.3, §11.12.2]
 */
export interface ClockUpdate {
	/** `StoryClock.id`. */
	id: string;
	/** −1 a +3. Negativo só quando a ficção desfaz pressão. */
	delta: number;
	/** Torna visível um relógio que estava oculto. */
	reveal?: boolean;
}

/**
 * Os seis movimentos duros do Mestre. No máximo um por turno, e só quando o grau
 * do resultado o autoriza. O MODELO declara qual gastou; o motor audita.
 * [GUIDELINES §3.4, §11.12.2]
 */
export type HardMoveKind =
	| 'spend_resource'
	| 'bad_spot'
	| 'unwelcome_truth'
	| 'approaching_threat'
	| 'social_price'
	| 'opportunity_with_price';

/** Estado da cena corrente. Persistido junto com a história. */
export interface SceneState {
	id: string;
	kind: SceneKind;
	status: SceneStatus;
	/** O que está em jogo aqui, em uma frase. Serve de critério de saída. */
	objective: string;
	/** IDs dos personagens no palco. */
	participantIds: string[];
	locationId: string;
	budget: SceneBudget;
	startedTurn: number;
	exitReason?: SceneExitReason;
	/** Relógios ativos nesta cena. */
	clocks: StoryClock[];

	// --- [GUIDELINES §11.12.1] — só preenchidos quando kind === 'dialogue' ---
	/**
	 * O que o INTERLOCUTOR PRINCIPAL da cena quer desta conversa. [GUIDELINES §5.1]:
	 * sem isto, o NPC não fala. Escrito pelo MOTOR, que projeta aqui o `want` do NPC
	 * principal ao abrir a cena.
	 *
	 * NÃO CONFUNDIR com `NpcSocialState.want` (S1): este é 1 por cena (a projeção que
	 * os fragmentos de prompt §11.4/§11.5 interpolam); aquele é N, um por NPC, e é a
	 * fonte de verdade. Ver §0.4 R3 da spec — cardinalidades diferentes, não unifique.
	 */
	npcWant?: string;
	/**
	 * Id, dentro de `clocks`, do relógio de paciência de 4 segmentos do interlocutor
	 * principal. [GUIDELINES §5.1] Escrito pelo MOTOR.
	 *
	 * NÃO CONFUNDIR com `NpcSocialState.patienceClockId` (S1), que é por NPC.
	 */
	npcPatienceClockId?: string;

	// --- Sistemas da Onda 2 (aditivos; ver as seções S2 e S4 no fim do arquivo) ---
	/** S2 — presente somente quando `kind === 'combat'`. Escrito pelo MOTOR. */
	combat?: CombatState;
	/** S4 — freio contra o Mestre que veta demais. Escrito pelo MOTOR. */
	refusals?: RefusalLedger;
}

/**
 * Grau de resultado de uma ação. Substitui o par sucesso/falha absoluto.
 *
 * `success_at_cost` e `partial` são os graus mais frequentes por desenho: é neles
 * que a ficção avança sem que o jogador ganhe de graça nem perca o turno à toa.
 */
export type OutcomeDegree =
	| 'critical_success'
	| 'success'
	| 'success_at_cost'
	| 'partial'
	| 'failure_forward'
	| 'critical_failure';

/**
 * Quão exposto o personagem está quando age — logo, **quão grave é o preço** do
 * meio-termo. Derivada por regra determinística pelo MOTOR ([GUIDELINES §3.5]),
 * nunca pelo modelo. `controlled` proíbe consequência persistente. [GUIDELINES §11.12.1]
 */
export type OutcomePosition = 'controlled' | 'risky' | 'desperate';

/**
 * Quanto a ação move o mundo: 1 / 2 / 3 segmentos de relógio.
 * Derivado pelo MOTOR na mesma etapa da posição ([GUIDELINES §3.5]). [GUIDELINES §11.12.1]
 */
export type OutcomeEffect = 'limited' | 'standard' | 'great';

/** Resultado resolvido de uma ação, produzido pelo motor antes de narrar. */
export interface ActionOutcome {
	degree: OutcomeDegree;
	/** Custo/complicação aplicado — vazio só em sucesso limpo. */
	cost?: string;
	/** Relógios que avançaram por causa deste resultado. */
	advancedClockIds?: string[];
	/**
	 * OBRIGATÓRIO por [GUIDELINES §11.12.1]. Entra como parâmetro de resolução e é
	 * repassado ao resultado; quem o deriva é o motor em §3.5. Escrito pelo MOTOR.
	 */
	position: OutcomePosition;
	/** OBRIGATÓRIO por [GUIDELINES §11.12.1]. Derivado pelo MOTOR em §3.5. */
	effect: OutcomeEffect;
}

// ============================================================================
// S1 — ORÇAMENTO DE CONVERSA POR PERSONAGEM
// ============================================================================
//
// O problema: não havia custo em falar. Um NPC respondia para sempre.
// A bateria de paciência é POR PERSONAGEM e persiste entre cenas — é do
// personagem, não da cena. Quem zera a paciência sai de forma diegética.
//
// Divisão de trabalho: o MODELO rotula o movimento social do jogador
// (`SocialUpdate`); o MOTOR cobra o custo, decrementa `patience` e decide o
// `status`. O modelo NUNCA vê nem escreve números de paciência.

/** Papel do NPC NA CENA (não a profissão). Define a paciência base. Escrito pelo MOTOR. */
export type SocialRole =
	| 'confidant' // família, amante, aliado jurado — base 8
	| 'patron' // quem dá missão, empregador — base 6
	| 'merchant' // base 5
	| 'bystander' // transeunte, curioso — base 4
	| 'gatekeeper' // guarda, porteiro — base 3
	| 'rival' // base 3
	| 'hostile'; // base 2

/**
 * Ciclo de vida da disposição de conversar de um NPC. Escrito pelo MOTOR.
 *
 * `silent` e `withdrawn` são estados DIFERENTES de propósito: calar-se não é
 * sair do lugar. O gatekeeper que encerra a conversa continua no portão.
 */
export type SocialStanceStatus =
	| 'engaged' // conversa normal
	| 'impatient' // patience <= 2: o Mestre DEVE mostrar o sinal físico
	| 'leaving' // patience <= 0: o Mestre DEVE encerrar a conversa NESTE turno
	| 'silent' // FICOU no posto: state = 'idle', segue em participantIds e no grid, whereNext dispensado
	| 'withdrawn' // saiu do LOCAL: state = 'idle', fora de participantIds, whereNext obrigatório
	| 'refusing'; // affection <= -60: não abre cena de diálogo

/** Classificação do movimento social do jogador. O MODELO rotula; o MOTOR cobra. */
export type SocialMove =
	| 'repeat_refused' // custo 3
	| 'repeat_topic' // custo 2
	| 'hostile_move' // custo 2
	| 'new_question' // custo 1 — padrão em caso de omissão
	| 'stall' // custo 1
	| 'address_other' // custo 0
	| 'concede'; // custo 0 e +1 de recuperação

/**
 * Disposição de conversa de UM NPC. Persiste entre cenas — é do personagem,
 * não da cena. Vive em `GameState.npcSocial`, chave = `characterId`.
 * Escrito INTEIRAMENTE pelo MOTOR.
 */
export interface NpcSocialState {
	characterId: string;
	role: SocialRole;
	/**
	 * 0..patienceMax. Cheio SOMENTE na primeira vez que este NPC entra em cena.
	 * Reabrir a cena NÃO restaura: quem já gastou volta com o que a regeneração
	 * por ausência devolveu — min(patienceMax, patience + floor(Δturnos / 3)).
	 */
	patience: number;
	/** clamp(BASE_BY_ROLE[role] + bônus de affection + bônus de trust, 2, 10). */
	patienceMax: number;
	status: SocialStanceStatus;
	/** O que ESTE NPC quer da conversa. Concreto. Sem isso ele não fala. [GUIDELINES §5.1] */
	want: string;
	/** 0 = nada, 1 = parcial, 2 = satisfeito. Decide qual das três saídas ele usa. */
	wantProgress: 0 | 1 | 2;
	/** 1 a 3 assuntos que RECUPERAM paciência. */
	interests: string[];
	/** Chaves de assunto já gastas nesta cena. Zerado ao abrir cena nova. */
	topicsCovered: string[];
	/** Pedidos que ele já recusou nesta cena. Repetir custa 3. */
	refusedDemands: string[];
	lastInteractionTurn: number;
	/**
	 * Onde encontrá-lo depois que sair. ≤ 8 palavras.
	 * OBRIGATÓRIO em 'withdrawn'; DISPENSADO em 'silent' — ele não saiu do lugar.
	 */
	whereNext?: string;
	/**
	 * Id do `StoryClock` de 4 segmentos que projeta esta bateria na cena corrente.
	 * Criado ao abrir a cena, descartado ao fechá-la. [GUIDELINES §4.1]
	 * Escrito pelo MOTOR em S1.2 (`npcSocial[id].patienceClockId = clock.id`).
	 *
	 * É a verdade POR NPC (N). A projeção do interlocutor principal (1 por cena)
	 * mora em `SceneState.npcPatienceClockId` — cardinalidades diferentes.
	 */
	patienceClockId?: string;
}

/**
 * O que o MODELO devolve por NPC endereçado, dentro de `GMResponse.socialUpdates`.
 * Nunca contém números.
 */
export interface SocialUpdate {
	characterId: string;
	socialMove: SocialMove;
	/** 2-3 palavras minúsculas nomeando o ASSUNTO, não a frase. */
	topicKey?: string;
	wantProgress?: 0 | 1 | 2;
	/**
	 * Obrigatório quando este NPC SAI DO LOCAL (status 'withdrawn'). ≤ 8 palavras.
	 * Omitido quando ele fica no posto (status 'silent') — não foi a lugar nenhum.
	 */
	whereNext?: string;
}

// ============================================================================
// S2 — CADÊNCIA DE BATALHA
// ============================================================================
//
// O problema: combate era uma troca de golpes sem forma, sem rodada, sem
// escalada e sem condição de fim. Divisão de trabalho: toda a aritmética é do
// MOTOR — `escalation`, quem responde e `broken` nunca vêm do modelo. O modelo
// só pode propor apostas e condições, e só na rodada 1.

/** Os cinco eixos de aposta de um combate. Duas são declaradas na abertura. [GUIDELINES §6.3] */
export type CombatStake = 'position' | 'resource' | 'time' | 'bond' | 'objective';

/**
 * Estado de um combate em curso. Vive em `SceneState.combat`, presente somente
 * quando `SceneState.kind === 'combat'`. Escrito pelo MOTOR.
 *
 * Os três últimos campos são obrigatórios e nunca `undefined`: o motor os
 * preenche com os padrões no mesmo instante em que cria o objeto, inclusive
 * quando o combate abriu por gatilho do motor, sem uma linha do modelo.
 */
export interface CombatState {
	/** `SceneState.id` ao qual pertence. */
	sceneId: string;
	/** 1-based. Invariante: `round === scene.budget.spent + 1`. */
	round: number;
	/**
	 * 0..6. Trilha de escalada, adaptada do escalation die de 13th Age.
	 * `escalation = min(6, round - 1)`. Só o MOTOR escreve.
	 */
	escalation: number;
	hostileIds: string[];
	allyIds: string[];
	/** Quem reage nesta rodada. Escolhido por regra determinística do MOTOR. */
	respondentId?: string;
	/** Segundo a reagir. Só existe a partir de `escalation >= 3`. */
	secondRespondentId?: string;
	/** Hostis com hp <= 30% e `escalation >= 3`: fogem, rendem-se ou pedem trégua. */
	broken: string[];
	/** Exatamente 2. O motor põe o padrão na criação; o modelo pode sobrescrever na rodada 1. */
	stakes: [CombatStake, CombatStake];
	/** Exatamente 2 condições de vitória. [GUIDELINES §6.4] */
	victoryConditions: [string, string];
	/** Exatamente 1 condição de derrota. Derrota padrão é captura/perda, não morte. */
	defeatCondition: string;
}

// ============================================================================
// S3 — DIFICULDADE DE AÇÃO
// ============================================================================
//
// O problema: `goodChance`/`badChance` vinham do modelo, sem escala nem
// justificativa, e o resultado colapsava em bom/ruim/neutro. Divisão de
// trabalho: o MODELO produz `rung`, `reason` e `statKey`; TODO o resto —
// modificadores, `finalRung` e as duas chances — é derivado pelo MOTOR.

/**
 * Escada de dificuldade, 7 degraus. Condensada da escala 1-10 do Cypher System.
 * 0 = Rotineiro (SEM sorteio, resultado 'success'); 6 = Heroico.
 * Acima de 6 não existe: é veto (S4), não dificuldade.
 */
export type DifficultyRung = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * De onde veio um passo de ajuste.
 *
 * SEM 'escalation' de propósito: a pressão de combate é paga uma única vez, nos
 * modificadores de `goodChance`/`badChance` de S2. Somá-la também como passo de
 * degrau contaria duas vezes e inverteria a assimetria calibrada de S2.
 */
export type DifficultyModifierSource =
	| 'item'
	| 'stat'
	| 'ally'
	| 'range'
	| 'health'
	| 'fiction'
	| 'clock'
	| 'trust';

/** Um passo de ajuste. Mostrado ao jogador como etiqueta na opção. Escrito pelo MOTOR. */
export interface DifficultyModifier {
	/** Etiqueta para a UI. ≤ 4 palavras, no idioma da história. */
	label: string;
	/** −1 facilita um degrau, +1 dificulta um degrau. */
	steps: -1 | 1;
	source: DifficultyModifierSource;
}

/**
 * A avaliação completa de uma ação. Vive em `ActionOption.difficulty`.
 * O MODELO produz `rung`, `reason` e `statKey`; TODO o resto é do MOTOR.
 * `goodChance`/`badChance` alimentam a conversão em `OutcomeDegree`
 * definida em [GUIDELINES §3.2].
 */
export interface DifficultyAssessment {
	/** Degrau cru, dado pelo MODELO. */
	rung: DifficultyRung;
	/** `clamp(rung + net, 0, 6)`, com `net` travado em [−2, +2]. Derivado pelo MOTOR. */
	finalRung: DifficultyRung;
	/** Justificativa do MODELO, nomeando o obstáculo real. ≤ 12 palavras. */
	reason: string;
	/** Chave de `CharacterStats` consultada. Busca tolerante; ausência não é erro. */
	statKey?: string;
	modifiers: DifficultyModifier[];
	/** Derivados pelo MOTOR da tabela de degraus. */
	goodChance: number;
	badChance: number;
}

// ============================================================================
// S4 — VETO DO MESTRE A AÇÃO LIVRE
// ============================================================================
//
// O problema: o Mestre aceitava qualquer coisa que o jogador digitasse, ou
// recusava sem ficção. Divisão de trabalho: o MODELO emite o veredito e a fala
// do mundo; o MOTOR aplica a regra dura — 'refuse' NÃO consome turno, orçamento
// de cena, relógio, paciência nem sorteio — e audita o `RefusalLedger`.

export type ActionVerdict = 'allow' | 'translate' | 'refuse';

/** As cinco categorias legítimas de recusa. Exaustivas. */
export type RefusalReason =
	| 'not_in_world' // o universo não tem isso
	| 'character_cannot' // falta membro, perícia, item ou conhecimento, AGORA
	| 'contradicts_fact' // o estado já nega isso
	| 'off_stage' // o alvo não está aqui
	| 'breaks_tone'; // importa elemento que o universo exclui

/**
 * Veredito sobre uma ação DIGITADA. Opções geradas nunca são vetadas.
 * Emitido pelo MODELO; a regra dura de não-consumo é executada pelo MOTOR.
 */
export interface ActionRuling {
	verdict: ActionVerdict;
	reason?: RefusalReason;
	/** A fala do mundo. ≤ 2 frases, no idioma da história. OBRIGATÓRIA em 'refuse'. */
	inFiction?: string;
	/** Quem fala. Personagem no palco, ou omitido para narração do mundo. */
	speakerId?: string;
	/** O que FUNCIONARIA. ≤ 10 palavras. OBRIGATÓRIO em 'refuse'. */
	sideDoor?: string;
	/** A ação de fato executada. OBRIGATÓRIO em 'translate'. */
	translatedAs?: string;
}

/** Freio contra o Mestre que veta demais. Vive em `SceneState.refusals`. Escrito pelo MOTOR. */
export interface RefusalLedger {
	/** Recusas nesta cena. Teto: 2. */
	sceneRefusals: number;
	/** Turno da última recusa, qualquer categoria. Duas seguidas são proibidas. */
	lastRefusalTurn: number;
	/** Turno do último uso de cada categoria. Mesma categoria: 1 a cada 5 turnos. */
	reasonLastUsedTurn: Partial<Record<RefusalReason, number>>;
}

// ============================================================================
// S5 — MEMÓRIA EPISÓDICA E RECUPERAÇÃO POR RELEVÂNCIA
// ============================================================================
//
// O problema: a janela de contexto era um recorte cru das últimas mensagens, e
// a história esquecia promessas, dívidas e mortes. Divisão de trabalho: o
// MODELO emite fatos (`MemoryEmission`, no máximo 2 por turno); o MOTOR atribui
// id, importância final, `lastAccessTurn`, faz o scoring e escolhe o que injetar.

/** Lista fechada. Nada fora daqui vira memória. */
export type MemoryKind =
	| 'promise' // importância base 8
	| 'debt' // 8
	| 'secret' // 7
	| 'betrayal' // 9
	| 'wound' // 6
	| 'death' // 9
	| 'bargain' // 6
	| 'discovery' // 5
	| 'refusal' // 4
	| 'scene_summary'; // 3 — só o motor cria; o modelo nunca emite este kind

export type MemoryStatus = 'open' | 'resolved' | 'broken' | 'archived';

/**
 * Um fato que a história não pode esquecer. Vive em `GameState.memories` e numa
 * store própria. Escrito pelo MOTOR a partir de uma `MemoryEmission` do modelo.
 *
 * Recuperado por `score = recency + importance + relevance` (α = 1 nos três),
 * modelado em Generative Agents (Park et al., arXiv:2304.03442).
 * `recency = 0.98 ^ (turnoAtual − lastAccessTurn)`.
 */
export interface MemoryItem {
	id: string;
	gameId: string;
	kind: MemoryKind;
	/** Uma frase, ≤ 25 palavras, consequência primeiro. Nomes próprios por extenso. */
	text: string;
	/** QUEM participou. Eixo principal de recuperação (peso 0.5 na relevância). */
	participantIds: string[];
	locationId?: string;
	/** ≤ 6, minúsculas, sem acento (peso 0.3 na relevância). */
	keywords: string[];
	/** 1..10. Base pela tabela do kind; o modelo ajusta ±2. */
	importance: number;
	/** Turno de criação. */
	turn: number;
	/** É ISTO que decai, não `turn`. Atualizado a cada recuperação. */
	lastAccessTurn: number;
	status: MemoryStatus;
	/** Injetada sempre, ignorando o score. Teto de 4 simultâneas. */
	pinned: boolean;
	/** Prazo de promessa. Ao vencer sem resolução, o motor marca 'broken' sozinho. */
	dueTurn?: number;
}

/**
 * O que o MODELO emite, dentro de `GMResponse.memories`. Máximo 2 por turno —
 * a maioria dos turnos emite zero.
 */
export interface MemoryEmission {
	kind: Exclude<MemoryKind, 'scene_summary'>;
	text: string;
	participantIds: string[];
	keywords: string[];
	/** −2..+2 sobre a importância base do kind. */
	importanceAdjust?: number;
	dueTurn?: number;
}

// ============================================================================
// S6 — GRAFO DE AFINIDADE E EMOÇÃO
// ============================================================================
//
// O problema: `Character.relationships` era um único número 0-100 que misturava
// gostar, confiar e temer. Divisão de trabalho: o MODELO emite RÓTULOS de evento
// (`BondEvent`) e nunca números; o MOTOR tem a tabela de deltas, aplica o teto
// por turno, guarda o resíduo e calcula as faixas.

export type AffectionBand =
	| 'nemesis' // <= -60
	| 'hostile' // -59..-25
	| 'wary' // -24..-8
	| 'neutral' // -7..+7
	| 'warm' // +8..+24
	| 'loyal' // +25..+59
	| 'devoted'; // >= +60

export type TrustBand =
	| 'betrayed'
	| 'suspicious'
	| 'guarded'
	| 'neutral'
	| 'open'
	| 'confiding'
	| 'unconditional';

export type FearBand =
	| 'none' // 0-14
	| 'wary' // 15-39
	| 'afraid' // 40-69
	| 'terrified'; // >= 70

/** Rótulos que o MODELO emite. Ele NUNCA emite números; o motor tem a tabela. */
export type BondEventKind =
	| 'saved_life'
	| 'defended_them'
	| 'showed_mercy'
	| 'kept_promise'
	| 'gave_gift'
	| 'helped'
	| 'paid_debt'
	| 'shared_secret'
	| 'refused_request'
	| 'threatened'
	| 'lied_caught'
	| 'insulted'
	| 'broke_promise'
	| 'stole_from'
	| 'sided_against'
	| 'attacked'
	| 'killed_ally';

/**
 * Uma aresta do grafo social. Vive em `GameState.bonds`, chave `${fromId}->${toId}`.
 * Escrito pelo MOTOR.
 *
 * NPC→jogador usa os três eixos. NPC→NPC usa só `affection` (teto de 12 arestas).
 * Jogador→NPC não é modelado, por decisão de projeto.
 */
export interface Bond {
	/** Quem SENTE. Sempre um NPC. */
	fromId: string;
	/** Por quem: o jogador, ou outro NPC. */
	toId: string;
	/** −100..+100. Gostar e odiar são o mesmo eixo, com sinal. */
	affection: number;
	/** −100..+100. Acreditar na sua palavra. Não usado em arestas NPC→NPC. */
	trust: number;
	/** 0..100. Sem sinal: medo não é o oposto de afeto. Não usado em arestas NPC→NPC. */
	fear: number;
	/**
	 * Resíduo do teto POR TURNO (25 / 25 / 30). Quando a soma dos eventos de um
	 * turno passa do teto, o excedente fica aqui e é drenado no turno seguinte,
	 * ANTES dos eventos novos, contra o mesmo teto. Descartado junto com a
	 * decadência (10 turnos sem evento).
	 *
	 * Sem isto, `killed_ally` (−45) aplicaria −25 e perderia −20 para sempre,
	 * virando um `attacked` (−25). Ver S6.2 / T6.1 da spec.
	 */
	pendingAffection?: number;
	pendingTrust?: number;
	pendingFear?: number;
	lastEventTurn: number;
	/** A UMA coisa que este NPC guarda a seu respeito. ≤ 12 palavras. Vai para a UI. */
	note?: string;
}

/**
 * O que o MODELO devolve por evento, dentro de `GMResponse.bondEvents`.
 * Máximo 4 por turno, 2 por vínculo.
 */
export interface BondEvent {
	/** Quem sente (um NPC). */
	targetId: string;
	kind: BondEventKind;
	/** Até 3 contabilizadas; cada uma recebe 40% do Δaffection. */
	witnessIds?: string[];
	/** Atualiza `Bond.note`. ≤ 12 palavras. */
	note?: string;
}

// ============================================================================
// S7 — CACHE DE CENÁRIO VISITADO
// ============================================================================
//
// O problema: revisitar um local regerava a descrição do zero, e a taverna de
// ontem virava outra taverna. Divisão de trabalho: o MOTOR guarda e re-hidrata o
// snapshot; o MODELO só pode acrescentar marcas do jogador, mudar estado de
// elemento e — quando o motor conceder — um único fato de deriva.

export type ElementState = 'intact' | 'opened' | 'broken' | 'burned' | 'taken' | 'locked';
export type LocationDanger = 'safe' | 'watched' | 'hostile';
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';

/** Os únicos tipos de fato novo que a deriva pode acrescentar (elapsed >= 40). */
export type DriftType = 'occupant' | 'repair' | 'notice';

/** Onde um NPC estava quando o jogador saiu do local. Escrito pelo MOTOR. */
export interface NpcPlacement {
	characterId: string;
	position: GridPosition;
	state: Character['state'];
	/** true quando a deriva o removeu do local. */
	gone?: boolean;
	/** Onde ele foi parar. Copiado de `NpcSocialState.whereNext` (S1). */
	whereNext?: string;
}

/**
 * UM por local, sobrescrito quando o jogador sai. Vive em
 * `GameState.locationSnapshots` e numa store própria. Escrito pelo MOTOR.
 *
 * NÃO é histórico — histórico é `GridSnapshot`, que é por mensagem. Existe para
 * re-hidratar um local sem regerar imagem, grid nem descrição.
 */
export interface LocationSnapshot {
	locationId: string;
	gameId: string;
	/** A descrição usada em TODA revisita. Só muda por consequência, nunca por reescrita. */
	canonicalDescription: string;
	elements: GridElement[];
	/** Chave = `GridElement.id`. O baú aberto continua aberto. */
	elementStates: Record<string, ElementState>;
	npcPlacements: NpcPlacement[];
	/** ≤ 6 itens, ≤ 12 palavras cada. NUNCA derivam. */
	playerChanges: string[];
	exits: { toLocationId: string; label: string }[];
	danger: LocationDanger;
	timeOfDay: TimeOfDay;
	lastVisitTurn: number;
	visitCount: number;
}
