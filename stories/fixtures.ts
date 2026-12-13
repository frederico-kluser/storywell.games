import type { ChatMessage, GameState, GridSnapshot, ThemeColors } from '../types';
import { DEFAULT_THEME_COLORS, MessageType } from '../types';
import { translations } from '../i18n/locales';

/**
 * Dados de exemplo compartilhados pelas stories.
 *
 * Regra: fixture aqui e TIPADA. Se um campo do `GameState`/`ChatMessage` mudar, o
 * `npm run typecheck:storybook` acusa nesta pasta antes de a story quebrar no
 * navegador. Nada aqui chama servico, rede ou IndexedDB.
 */

/** Textos do app em ingles — a maioria das stories usa esta tabela. */
export const t = translations.en;

/** Textos em portugues, para conferir o layout com strings mais longas. */
export const tPt = translations.pt;

/** Paleta padrao: a mesma que o app usa antes de a IA gerar uma historia. */
export const colors: ThemeColors = DEFAULT_THEME_COLORS;

/**
 * Retrato de exemplo como SVG inline (data URL). Evita rede no Storybook e
 * exercita o mesmo caminho de `resolveAvatarSrc` usado com avatares gerados.
 *
 * O desenho e uma silhueta de busto, nao as iniciais: `StoryCard` usa o avatar
 * como FUNDO do card (`getCardStyle`), e uma letra gigante escalada para "cover"
 * viraria uma marca d'agua ilegivel. As iniciais continuam cobertas pelo atomo
 * `Avatar` com `showInitial`.
 */
export const portrait = (label: string, background = '#d6d3d1', foreground = '#1c1917'): string =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">` +
			`<title>Retrato de ${label}</title>` +
			`<rect width="128" height="128" fill="${background}"/>` +
			`<circle cx="64" cy="46" r="34" fill="${foreground}" opacity="0.08"/>` +
			`<circle cx="64" cy="48" r="21" fill="${foreground}" opacity="0.85"/>` +
			`<path d="M26 116 C26 90 43 76 64 76 C85 76 102 90 102 116 Z" fill="${foreground}" opacity="0.85"/>` +
			`<circle cx="64" cy="48" r="21" fill="none" stroke="${foreground}" stroke-opacity="0.35" stroke-width="2"/>` +
			`</svg>`
	)}`;

/** Fundo de cena (floresta ao entardecer) para os cards sem retrato. */
export const sceneBackdrop = (): string =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">` +
			`<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">` +
			`<stop offset="0" stop-color="#f59e0b"/><stop offset="1" stop-color="#1c1917"/>` +
			`</linearGradient></defs>` +
			`<rect width="640" height="360" fill="url(#sky)"/>` +
			`<path d="M0 300 L120 190 L220 280 L330 170 L450 290 L560 210 L640 300 L640 360 L0 360 Z" fill="#0f172a" opacity="0.85"/>` +
			`</svg>`
	)}`;

/** Narracao longa em tres paragrafos — testa o typewriter e a rolagem. */
export const longNarration = [
	'A estrada se estreita entre os pinheiros e o cheiro de resina fica mais forte.',
	'Você ouve o rio antes de vê-lo: primeiro um sussurro, depois um rugido baixo que atravessa a névoa.',
	'No barranco do outro lado, uma figura encapuzada espera com uma lanterna — e a lanterna aponta para você.',
].join('\n\n');

/** Mensagem do Mestre (narração). */
export const narration = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
	id: 'msg-narration-1',
	senderId: 'GM',
	text: longNarration,
	type: MessageType.NARRATION,
	timestamp: Date.parse('2026-12-12T18:00:00Z'),
	pageNumber: 3,
	voiceTone: 'mysterious',
	...overrides,
});

/** Fala de NPC. */
export const dialogue = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
	id: 'msg-dialogue-1',
	senderId: 'npc-1',
	text: '— Você chegou tarde, viajante. A ponte caiu ao amanhecer e o barqueiro desapareceu com a maré.',
	type: MessageType.DIALOGUE,
	timestamp: Date.parse('2026-12-12T18:01:00Z'),
	pageNumber: 4,
	voiceTone: 'wary',
	...overrides,
});

/** Fala do jogador. */
export const playerLine = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
	id: 'msg-player-1',
	senderId: 'player-1',
	text: 'Então eu atravesso a nado. O que a maré leva, a maré devolve.',
	type: MessageType.DIALOGUE,
	timestamp: Date.parse('2026-12-12T18:02:00Z'),
	pageNumber: 5,
	...overrides,
});

/**
 * O mesmo formato de `GameState` do save real, reduzido ao que os componentes de
 * UI leem. `ActionInput` depende de `messages`/`config`; `StoryCard` nao le o
 * estado inteiro, mas a story usa o mesmo dado para contar uma historia coerente.
 */
export const gameState = (overrides: Partial<GameState> = {}): GameState => ({
	id: 'game-storybook',
	title: 'A Ponte de Cinzas',
	turnCount: 7,
	lastPlayed: Date.parse('2026-12-12T18:05:00Z'),
	config: {
		universeType: 'original',
		universeName: 'Vale de Meridian',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'en',
		genre: 'dark_fantasy',
	},
	characters: {
		'player-1': {
			id: 'player-1',
			name: 'Íris, a Andarilha',
			description: 'Cartógrafa de estradas afogadas. Carrega um mapa que não devia existir.',
			isPlayer: true,
			locationId: 'loc-bridge',
			stats: { hp: 82, maxHp: 100, gold: 37, resolve: 61 },
			inventory: [
				{
					name: 'Mapa de sal',
					description: 'Um mapa que muda quando a maré sobe.',
					quantity: 1,
					category: 'quest',
					stackable: false,
					consumable: false,
				},
				{
					name: 'Faca de mergulho',
					description: 'Lâmina curta, cabo de osso.',
					quantity: 1,
					category: 'weapon',
					baseValue: 18,
					stackable: false,
					consumable: false,
				},
			],
			relationships: {},
			state: 'idle',
		},
		'npc-1': {
			id: 'npc-1',
			name: 'Mestre Vahl',
			description: 'Barqueiro aposentado que conhece o rio melhor do que a própria memória.',
			isPlayer: false,
			locationId: 'loc-bridge',
			stats: { hp: 40, maxHp: 40, gold: 120 },
			inventory: [],
			relationships: { 'player-1': 20 },
			state: 'talking',
		},
	},
	locations: {
		'loc-bridge': {
			id: 'loc-bridge',
			name: 'Ponte de Cinzas',
			description: 'O que restou da travessia norte: três arcos de pedra e muita névoa.',
			connectedLocationIds: ['loc-ferry'],
			backgroundImage: sceneBackdrop(),
		},
		'loc-ferry': {
			id: 'loc-ferry',
			name: 'Atracadouro do Barqueiro',
			description: 'Tábuas podres, um sino sem badalo e uma lanterna sempre acesa.',
			connectedLocationIds: ['loc-bridge'],
		},
	},
	messages: [narration(), dialogue(), playerLine()],
	events: [
		{
			id: 'evt-1',
			turn: 6,
			description: 'A ponte norte desabou durante a cheia.',
			importance: 'high',
		},
	],
	playerCharacterId: 'player-1',
	currentLocationId: 'loc-bridge',
	...overrides,
});

/** Snapshot do mapa 10x10 (ver `GridMap`). */
export const gridSnapshot = (overrides: Partial<GridSnapshot> = {}): GridSnapshot => ({
	id: 'grid-1',
	gameId: 'game-storybook',
	atMessageNumber: 3,
	timestamp: Date.parse('2026-12-12T18:00:00Z'),
	locationId: 'loc-bridge',
	locationName: 'Ponte de Cinzas',
	characterPositions: [
		{ characterId: 'player-1', characterName: 'Íris', position: { x: 5, y: 6 }, isPlayer: true },
		{ characterId: 'npc-1', characterName: 'Mestre Vahl', position: { x: 3, y: 4 }, isPlayer: false },
	],
	elements: [
		{
			id: 'el-1',
			symbol: 'D',
			name: 'Porta de pedra',
			description: 'Uma porta baixa, meio submersa, com runas gastas pela água.',
			position: { x: 7, y: 2 },
		},
		{
			id: 'el-2',
			symbol: 'C',
			name: 'Baú de sal',
			description: 'Um baú de madeira branca, coberto de cristais de sal.',
			position: { x: 2, y: 8 },
		},
	],
	...overrides,
});

/** Dois snapshots: um antes e um depois da cheia — para exercitar o historico. */
export const gridHistory = (): GridSnapshot[] => [
	gridSnapshot(),
	gridSnapshot({
		id: 'grid-2',
		atMessageNumber: 5,
		timestamp: Date.parse('2026-12-12T18:03:00Z'),
		characterPositions: [
			{ characterId: 'player-1', characterName: 'Íris', position: { x: 7, y: 3 }, isPlayer: true },
			{ characterId: 'npc-1', characterName: 'Mestre Vahl', position: { x: 4, y: 1 }, isPlayer: false },
		],
	}),
];
