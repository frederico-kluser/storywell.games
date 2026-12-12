/**
 * PROVA (candidato): `handleNavigate` em App.tsx decrementa `newCardsCount` em
 * QUALQUER navegação — mas o próprio comentário do código diz "Decrement new
 * cards count when navigating forward" (App.tsx:237-238). `useCardNavigation`
 * chama `onNavigate` tanto em `goToNext` quanto em `goToPrevious`
 * (hooks/useCardNavigation.ts:143,154), então voltar uma carta também "gasta"
 * um card novo: o selo `(N new)` encolhe e o pulso do botão Next apaga, mesmo
 * com os cards novos ainda à frente.
 *
 * Esperado: andar para trás (card 2 -> card 1) mantém os 2 cards novos que estão
 * à frente; o contador não diminui e o pulso continua.
 * Real: 1 e pulso apagado.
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
	characters: Record<string, unknown>;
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

const messageList = (count: number): MockMessage[] =>
	Array.from({ length: count }, (_, index) => ({
		id: `m${index + 1}`,
		senderId: 'GM',
		text: `mensagem ${index + 1}`,
		type: 'NARRATION',
		timestamp: 1000 + index,
		pageNumber: index + 1,
	}));

const buildStory = (messageCount: number): MockStory => ({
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
	locations: { loc1: { id: 'loc1', name: 'Local 1', description: '', connectedLocationIds: [] } },
	messages: messageList(messageCount),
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
			const [stories, setStories] = ReactImpl.useState<MockStory[]>([buildStory(3)]);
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
				player: activeStory ? (activeStory.characters as Record<string, unknown>).player : null,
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
	StoryCard: (props: Record<string, any>) =>
		React.createElement(
			'div',
			{
				'data-testid': 'story-card',
				'data-index': String(props.currentIndex),
				'data-total': String(props.totalCards),
				'data-new-cards': String(props.newCardsCount ?? 0),
				'data-pulse': String(Boolean(props.showNextPulse)),
			},
			React.createElement('button', { 'data-testid': 'prev', onClick: props.onPrevious }, 'prev'),
			React.createElement('button', { 'data-testid': 'next', onClick: props.onNext }, 'next')
		),
}));
jest.mock('@/components/ActionInput', () => ({ ActionInput: () => null }));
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

const card = (): Element => {
	const element = container.querySelector('[data-testid="story-card"]');
	expect(element).toBeTruthy();
	return element!;
};

const attr = (name: string): string => card().getAttribute(name) ?? '';

const appendAiMessages = (count: number): void => {
	engineModule().__control.setStories!((previous) =>
		previous.map((story) => ({
			...story,
			messages: [...story.messages, ...messageList(story.messages.length + count).slice(story.messages.length)],
		}))
	);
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

describe('App.tsx — contador de cards novos ao navegar', () => {
	it('voltar uma carta não pode consumir um card novo', async () => {
		await act(async () => {
			root.render(React.createElement(App));
		});

		// Duas respostas do Mestre chegam enquanto o jogador está na última carta.
		await act(async () => {
			appendAiMessages(2);
		});

		expect(attr('data-total')).toBe('5');
		expect(attr('data-index')).toBe('2');
		expect(attr('data-new-cards')).toBe('2');
		expect(attr('data-pulse')).toBe('true');

		// O jogador VOLTA uma carta (2 -> 1). Os dois cards novos continuam à frente.
		await act(async () => {
			(container.querySelector('[data-testid="prev"]') as HTMLButtonElement).click();
		});

		expect(attr('data-index')).toBe('1');
		// Esperado: 2 cards novos à frente e pulso ativo. Real: 1 e pulso apagado.
		expect(attr('data-new-cards')).toBe('2');
		expect(attr('data-pulse')).toBe('true');
	});
});
