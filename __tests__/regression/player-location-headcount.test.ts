/**
 * PROVA (candidato): quando o Mestre muda o jogador de lugar, só
 * `currentLocationId` é atualizado — o `Character.locationId` do PRÓPRIO jogador
 * continua no local antigo (hooks/useGameEngine.ts:1412-1414).
 *
 * O estado fica inconsistente: `player.locationId !== currentLocationId`. O App
 * usa `currentLocationId` para montar o cabeçalho e SUBTRAI 1 do número de
 * personagens no local, assumindo que o jogador está entre eles (App.tsx:605-607).
 * Com o campo velho, o jogador não está na lista: o contador do cabeçalho mostra
 * o número de NPCs do local menos 1 — e um local vazio renderiza "-1".
 *
 * Esperado: o locus do jogador acompanha `currentLocationId` (é o mesmo fato;
 * a criação da história nasce com os dois iguais, e `services/ai/grid.ts:68-72`
 * precisa empurrar o jogador na mão na lista para compensar a divergência).
 * Real: contador = "-1" para um local sem NPCs.
 */

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface MockMessage {
	id: string;
	senderId: string;
	text: string;
	type: string;
	timestamp: number;
	pageNumber: number;
}

interface MockCharacter {
	id: string;
	name: string;
	isPlayer: boolean;
	locationId: string;
	stats: Record<string, number>;
	inventory: unknown[];
	relationships: Record<string, number>;
	state: string;
}

interface MockStory {
	id: string;
	title: string;
	turnCount: number;
	lastPlayed: number;
	config: {
		universeType: 'original' | 'existing';
		universeName: string;
		combatStyle: 'descriptive' | 'tactical';
		dialogueHeavy: boolean;
		language: 'en';
	};
	characters: Record<string, MockCharacter>;
	locations: Record<string, unknown>;
	messages: MockMessage[];
	events: unknown[];
	playerCharacterId: string;
	currentLocationId: string;
	viewedCards: string[];
	gridSnapshots: unknown[];
}

interface EngineControl {
	setStories: ((updater: (previous: MockStory[]) => MockStory[]) => void) | null;
}

const initialStory = (): MockStory => ({
	id: 'a',
	title: 'Historia a',
	turnCount: 1,
	lastPlayed: 1,
	config: {
		universeType: 'original',
		universeName: 'Universo',
		combatStyle: 'descriptive',
		dialogueHeavy: false,
		language: 'en',
	},
	characters: {
		player: {
			id: 'player',
			name: 'Heroi',
			isPlayer: true,
			locationId: 'loc1',
			stats: {},
			inventory: [],
			relationships: {},
			state: 'idle',
		},
	},
	locations: {
		loc1: { id: 'loc1', name: 'Local 1', description: '', connectedLocationIds: ['loc2'] },
		loc2: { id: 'loc2', name: 'Local 2', description: '', connectedLocationIds: ['loc1'] },
	},
	messages: [
		{ id: 'm1', senderId: 'GM', text: 'um', type: 'NARRATION', timestamp: 1, pageNumber: 1 },
		{ id: 'm2', senderId: 'GM', text: 'dois', type: 'NARRATION', timestamp: 2, pageNumber: 2 },
		{ id: 'm3', senderId: 'GM', text: 'tres', type: 'NARRATION', timestamp: 3, pageNumber: 3 },
	],
	events: [],
	playerCharacterId: 'player',
	currentLocationId: 'loc1',
	viewedCards: [],
	gridSnapshots: [],
});

jest.mock('@/hooks/useGameEngine', () => {
	const ReactImpl: typeof import('react') = require('react');
	const { translations } = require('@/i18n/locales');

	const control: EngineControl = { setStories: null };

	return {
		__control: control,
		useGameEngine: () => {
			const [stories, setStories] = ReactImpl.useState<MockStory[]>([initialStory()]);
			const [currentStoryId] = ReactImpl.useState<string | null>('a');
			control.setStories = setStories;

			const activeStory = stories.find((story) => story.id === currentStoryId);

			return {
				apiKey: 'sk-or-v1-test',
				setApiKey: () => undefined,
				stories,
				currentStoryId,
				setCurrentStoryId: () => undefined,
				language: 'en',
				setLanguage: () => undefined,
				inputValue: '',
				setInputValue: () => undefined,
				isProcessing: false,
				isGenerating: false,
				isUpdatingContext: false,
				showApiKeyModal: false,
				setShowApiKeyModal: () => undefined,
				keyError: '',
				validating: false,
				t: translations.en,
				showErrorModal: false,
				errorType: 'generic',
				errorMessage: '',
				closeErrorModal: () => undefined,
				handleSendMessage: async () => ({ status: 'skipped' }),
				handleCreateStory: async () => undefined,
				handleDeleteStory: async () => undefined,
				handleSaveApiKey: async () => undefined,
				handleLogout: () => undefined,
				handleVoiceTranscription: () => undefined,
				handleExportJourney: async () => undefined,
				handleImportJourney: async () => ({ success: true }),
				activeStory,
				player: activeStory ? activeStory.characters.player : null,
				selectedVoice: 'coral',
				setSelectedVoice: () => undefined,
				useTone: true,
				setUseTone: () => undefined,
				regenerateThemeColors: async () => undefined,
				regenerateColorsOnly: async () => undefined,
				regenerateFontOnly: async () => undefined,
				updateFontSize: () => undefined,
				isGeneratingColors: false,
				isGeneratingFont: false,
				isGeneratingBackground: false,
				backgroundLocationName: '',
				creationPhase: null,
				lastCreatedStoryId: null,
				processingPhase: null,
				markCardAsViewed: () => undefined,
				updateNarrativeStyle: async () => undefined,
				markGridAsViewed: () => undefined,
			};
		},
	};
});

jest.mock('@/hooks/useThemeColors', () => ({
	useThemeColors: () => ({
		colors: {
			background: '#111111',
			backgroundSecondary: '#181818',
			backgroundAccent: '#202020',
			text: '#eeeeee',
			textSecondary: '#999999',
			textAccent: '#cccccc',
			border: '#333333',
			borderStrong: '#444444',
			buttonPrimary: '#555555',
			buttonPrimaryText: '#ffffff',
			buttonSecondary: '#666666',
			buttonSecondaryText: '#ffffff',
			success: '#00ff00',
			warning: '#ffaa00',
			danger: '#ff0000',
			shadow: '#000000',
			fontFamily: 'mono',
			fontSize: 1,
		},
		setColors: () => undefined,
		resetColors: () => undefined,
		isGenerating: false,
		setIsGenerating: () => undefined,
		cssVariables: {},
		getColor: () => '#ffffff',
		fontFamily: 'mono',
		fontFamilyCSS: 'monospace',
		fontSize: 1,
	}),
}));

jest.mock('@/contexts', () => ({ useApiKeySync: () => undefined }));

jest.mock('@/components/StoryCard', () => ({
	StoryCard: () => React.createElement('div', { 'data-testid': 'story-card' }),
}));
jest.mock('@/components/ActionInput', () => ({
	ActionInput: () => React.createElement('div', { 'data-testid': 'action-input' }),
}));
jest.mock('@/components/StoryCreator', () => ({ StoryCreator: () => null }));
jest.mock('@/components/ErrorModal', () => ({ ErrorModal: () => null }));
jest.mock('@/components/VoiceSettings', () => ({ VoiceSettings: () => null }));
jest.mock('@/components/ThemeColorsModal', () => ({ ThemeColorsModal: () => null }));
jest.mock('@/components/LandingPage', () => ({ LandingPage: () => null }));
jest.mock('@/components/CharacterZoomModal', () => ({ CharacterZoomModal: () => null }));
jest.mock('@/components/StoryCreationLoader/StoryCreationLoader', () => ({
	StoryCreationLoader: () => null,
}));
jest.mock('@/components/ProcessingIndicator/ProcessingIndicator', () => ({
	ProcessingIndicator: () => null,
}));
jest.mock('@/components/SettingsModal', () => ({ SettingsModal: () => null }));
jest.mock('@/components/NarrativeStyleModal', () => ({ NarrativeStyleModal: () => null }));
jest.mock('@/components/TutorialModal', () => ({ TutorialModal: () => null }));

const passthrough =
	(tag: string) =>
	({ children }: { children?: React.ReactNode }) =>
		React.createElement(tag, null, children);

jest.mock('@/components/atoms', () => ({
	Avatar: () => null,
	CloseButton: () => null,
	Heading: passthrough('h2'),
	Text: passthrough('span'),
	resolveAvatarSrc: () => undefined,
}));
jest.mock('@/components/molecules', () => ({
	EmptyState: () => null,
	Modal: passthrough('div'),
	ModalBody: passthrough('div'),
}));

import App from '@/App';

const engineModule = (): { __control: EngineControl } =>
	jest.requireMock('@/hooks/useGameEngine') as { __control: EngineControl };

let container: HTMLDivElement;
let root: Root;

/** Contador do cabeçalho: o número ao lado do ícone de pessoas. */
const usersCount = (): string => {
	const icon = container.querySelector('svg.lucide-users');
	expect(icon).toBeTruthy();
	return (icon!.parentElement?.textContent ?? '').trim();
};

beforeEach(() => {
	jest.useRealTimers();
	window.localStorage.clear();
	container = document.createElement('div');
	document.body.appendChild(container);
	root = createRoot(container);
});

afterEach(() => {
	act(() => {
		root.unmount();
	});
	container.remove();
});

describe('App.tsx — cabeçalho após mudança de local', () => {
	it('não mostra -1: o jogador está no local e o contador exclui só ele', async () => {
		await act(async () => {
			root.render(React.createElement(App));
		});

		// Estado inicial coerente: jogador em loc1, nenhum NPC -> 1 - 1 = 0.
		expect(usersCount()).toBe('0');

		// O Mestre mudou o jogador para loc2 — como o motor faz de verdade:
		// só `currentLocationId` muda. `player.locationId` continua 'loc1'.
		await act(async () => {
			engineModule().__control.setStories!((previous) =>
				previous.map((story) => ({
					...story,
					currentLocationId: 'loc2',
					characters: {
						...story.characters,
						player: { ...story.characters.player, locationId: 'loc1' },
					},
				}))
			);
		});

		// loc2 não tem ninguém além do próprio jogador: esperado 0.
		// Real: filter(...).length - 1 = 0 - 1 = -1.
		expect(usersCount()).toBe('0');
	});
});
