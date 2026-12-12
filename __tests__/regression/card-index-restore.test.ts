/**
 * PROVA (candidato): App.tsx restaura o índice de carta por história
 * (`infinityStories.cardIndex`) e o SOBRESCREVE logo em seguida.
 *
 * O repro monta o <App /> real com o `useGameEngine` controlado (mock), para
 * reproduzir a ordem real dos fatos: a história é selecionada primeiro com
 * metadados (messages: []), e as mensagens chegam depois, como faz
 * `loadFullStory` em `hooks/useGameEngine.ts`.
 *
 * Esperado: ao abrir a história, o índice persistido (2) é honrado — é para isso
 * que existem `getStoredCardIndex`, `pendingCardIndexRef` e o efeito que aplica
 * `targetIndex`. Real: o efeito de "primeira carga" (App.tsx:335-338) roda com
 * `pendingCardIndexRef.current === null` e `previousLengthRef.current === 0`,
 * cai em `setCurrentCardIndex(totalCards - 1)` e a carta exibida é a última (4).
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
	/** Quantidade de mensagens "no banco" por história — chega após o load. */
	fullCounts: Record<string, number>;
	reset: () => void;
}

jest.mock('@/hooks/useGameEngine', () => {
	const ReactImpl: typeof import('react') = require('react');
	const { translations } = require('@/i18n/locales');

	const control = {
		fullCounts: { a: 5, b: 8 } as Record<string, number>,
		reset() {
			this.fullCounts = { a: 5, b: 8 };
		},
	};

	const buildStory = (id: string, count: number): MockStory => ({
		id,
		title: `Historia ${id}`,
		turnCount: 0,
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
		locations: { loc1: { id: 'loc1', name: 'Local', description: '', connectedLocationIds: [] } },
		messages: Array.from({ length: count }, (_, index) => ({
			id: `m${index + 1}`,
			senderId: 'GM',
			text: `mensagem ${index + 1}`,
			type: 'NARRATION',
			timestamp: 1000 + index,
			pageNumber: index + 1,
		})),
		events: [],
		playerCharacterId: 'player',
		currentLocationId: 'loc1',
		viewedCards: [],
		gridSnapshots: [],
	});

	return {
		__control: control,
		useGameEngine: () => {
			const [stories, setStories] = ReactImpl.useState<MockStory[]>([buildStory('a', 0), buildStory('b', 0)]);
			const [currentStoryId, setCurrentStoryId] = ReactImpl.useState<string | null>(null);

			// Simula `loadFullStory`: chega como metadado e depois o banco responde.
			ReactImpl.useEffect(() => {
				if (!currentStoryId) return undefined;
				const timer = setTimeout(() => {
					setStories((previous: MockStory[]) =>
						previous.map((story) =>
							story.id === currentStoryId ? buildStory(story.id, control.fullCounts[story.id]) : story
						)
					);
				}, 0);
				return () => clearTimeout(timer);
			}, [currentStoryId]);

			const activeStory = stories.find((story) => story.id === currentStoryId);

			return {
				apiKey: 'sk-or-v1-test',
				setApiKey: () => undefined,
				stories,
				currentStoryId,
				setCurrentStoryId,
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

const passthrough =
	(tag: string) =>
	({ children }: { children?: React.ReactNode }) =>
		React.createElement(tag, null, children);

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

jest.mock('@/contexts', () => ({
	useApiKeySync: () => undefined,
}));

jest.mock('@/components/StoryCard', () => ({
	StoryCard: (props: Record<string, unknown>) =>
		React.createElement('div', {
			'data-testid': 'story-card',
			'data-index': String(props.currentIndex),
			'data-total': String(props.totalCards),
			'data-new-cards': String(props.newCardsCount ?? 0),
			'data-pulse': String(Boolean(props.showNextPulse)),
		}),
}));

jest.mock('@/components/ActionInput', () => ({
	ActionInput: () => React.createElement('div', { 'data-testid': 'action-input' }),
}));

jest.mock('@/components/StoryCreator', () => ({
	StoryCreator: () => React.createElement('div', { 'data-testid': 'story-creator' }),
}));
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

// O App é importado depois dos mocks (jest hoists os `jest.mock`, mas o import
// precisa ser estático — por isso fica aqui no topo do arquivo).
import App from '@/App';

const engineModule = (): { __control: EngineControl } =>
	jest.requireMock('@/hooks/useGameEngine') as { __control: EngineControl };

let container: HTMLDivElement;
let root: Root;

const renderApp = async (): Promise<void> => {
	await act(async () => {
		root.render(React.createElement(App));
	});
};

const flushLoad = async (): Promise<void> => {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 5));
	});
};

const clickStory = (storyId: string): void => {
	// O card da história é o <div> que embrulha o <h3> com o título.
	const heading = Array.from(container.querySelectorAll('h3')).find(
		(node) => node.textContent === `Historia ${storyId}`
	);
	expect(heading).toBeTruthy();
	const card = heading!.parentElement as HTMLElement;
	card.click();
};

const cardIndex = (): number => {
	const card = container.querySelector('[data-testid="story-card"]');
	expect(card).toBeTruthy();
	return Number(card!.getAttribute('data-index'));
};

beforeEach(() => {
	jest.useRealTimers();
	window.localStorage.clear();
	engineModule().__control.reset();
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

describe('App.tsx — restauração do índice de carta por história', () => {
	it('abre a história na carta persistida, não na última', async () => {
		// O usuário parou na carta de índice 2 da história "a" (terceira de cinco).
		window.localStorage.setItem('infinityStories.cardIndex', JSON.stringify({ a: 2 }));

		await renderApp();

		await act(async () => {
			clickStory('a');
		});
		await flushLoad();

		// O load terminou: 5 cartas.
		const card = container.querySelector('[data-testid="story-card"]');
		expect(card?.getAttribute('data-total')).toBe('5');

		// Esperado: a posição salva (2). Real: 4 (última) — ver App.tsx:312-341.
		expect(cardIndex()).toBe(2);
	});
});
