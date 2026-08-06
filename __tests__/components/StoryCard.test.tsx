import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { StoryCardView, StoryCardProps } from '../../components/StoryCard/StoryCard.view';
import { ApiKeyProvider } from '../../contexts';
import { MessageType, ChatMessage, ThemeColors, DEFAULT_THEME_COLORS } from '../../types';
import { clearAudioPlaybackCache, stopAllAudioPlayback } from '../../hooks/useAudioPlayback';
import { FakeAudio, installFakeAudio, type FakeAudioHarness } from '../helpers/fakeAudio';

// Mock the AI services
jest.mock('../../services/ai/openaiClient', () => ({
  generateSpeech: jest.fn(),
}));

const { generateSpeech } = require('../../services/ai/openaiClient') as { generateSpeech: jest.Mock };

// Mock GridMap component
jest.mock('../../components/GridMap', () => ({
  GridMap: ({ isFlipped, onToggleFlip }: { isFlipped: boolean; onToggleFlip: () => void }) => (
    <div data-testid="grid-map" data-visible={isFlipped}>
      <button onClick={onToggleFlip}>Toggle Map</button>
    </div>
  ),
}));

// Mock lucide-react icons
jest.mock('lucide-react', () => ({
  Terminal: () => <span data-testid="terminal-icon">Terminal</span>,
  Info: () => <span data-testid="info-icon">Info</span>,
  Play: () => <span data-testid="play-icon">Play</span>,
  Pause: () => <span data-testid="pause-icon">Pause</span>,
  Square: () => <span data-testid="square-icon">Square</span>,
  AlertCircle: () => <span data-testid="alert-icon">Alert</span>,
  Loader2: () => <span data-testid="loader-icon">Loading</span>,
  ChevronLeft: () => <span data-testid="chevron-left">←</span>,
  ChevronRight: () => <span data-testid="chevron-right">→</span>,
  ChevronUp: () => <span data-testid="chevron-up">↑</span>,
  ChevronDown: () => <span data-testid="chevron-down">↓</span>,
  Map: () => <span data-testid="map-icon">Map</span>,
  Backpack: () => <span data-testid="backpack-icon">Backpack</span>,
  Swords: () => <span data-testid="swords-icon">Swords</span>,
}));

const createMockMessage = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'msg-1',
  senderId: 'npc-1',
  text: 'Welcome to the adventure, brave hero!',
  type: MessageType.DIALOGUE,
  timestamp: Date.now(),
  pageNumber: 1,
  ...overrides,
});

const mockTranslations = {
  back: 'Previous',
  next: 'Next',
  map: 'Map',
  viewMap: 'View Map',
  noMapData: 'No map data available',
  audioPlay: 'Read this page aloud',
  audioLoading: 'Generating the audio...',
  audioPause: 'Pause the narration',
  audioResume: 'Resume the narration',
  audioRetry: 'Try the audio again',
  audioStop: 'Stop the narration',
  audioNoKey: 'Audio needs an API key. Add one in Settings.',
  audioNoText: 'There is no text to read on this page.',
  audioSynthesisFailed: 'Voice synthesis failed. Check the API key and the connection, then try again.',
  audioPlaybackFailed: 'The browser refused to play this audio.',
  audioWaitText: 'Wait for the text to finish appearing.',
};

// A chave saiu das props e passou a vir do ApiKeyContext. Quem precisa de chave
// renderiza com este helper; quem testa a ausência de chave usa `render` puro,
// que sem provider cai na leitura do localStorage — vazio nestes testes.
const renderWithKey = (ui: React.ReactElement, apiKey = 'test-key') =>
  render(<ApiKeyProvider initialApiKey={apiKey}>{ui}</ApiKeyProvider>);

const createDefaultProps = (overrides: Partial<StoryCardProps> = {}): StoryCardProps => ({
  message: createMockMessage(),
  isPlayer: false,
  senderName: 'Gandalf',
  colors: DEFAULT_THEME_COLORS,
  currentIndex: 0,
  totalCards: 5,
  onPrevious: jest.fn(),
  onNext: jest.fn(),
  canGoPrevious: true,
  canGoNext: true,
  isActive: true,
  t: mockTranslations,
  language: 'en',
  ...overrides,
});

let audioHarness: FakeAudioHarness;

describe('StoryCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    clearAudioPlaybackCache();
    stopAllAudioPlayback();
    generateSpeech.mockResolvedValue(btoa('story-card-audio'));
    audioHarness = installFakeAudio();
  });

  afterEach(() => {
    // Desmonta ANTES de restaurar os globais: a limpeza do card revoga o object
    // URL, e revogar depois de `restore()` chamaria uma função que o jsdom não tem.
    cleanup();
    audioHarness.restore();
    jest.useRealTimers();
  });

  describe('rendering', () => {
    it('should render without crashing', () => {
      const props = createDefaultProps();
      render(<StoryCardView {...props} />);
      expect(document.body).toBeInTheDocument();
    });

    it('should match snapshot for NPC dialogue', () => {
      const props = createDefaultProps({
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot for player message', () => {
      const props = createDefaultProps({
        isPlayer: true,
        senderName: 'Player',
        message: createMockMessage({
          senderId: 'player-1',
          text: 'I draw my sword and prepare for battle!',
        }),
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot for narrator message', () => {
      const props = createDefaultProps({
        message: createMockMessage({
          senderId: 'GM',
          text: 'The wind howls through the ancient forest...',
          type: MessageType.NARRATION,
        }),
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot for system message', () => {
      const props = createDefaultProps({
        message: createMockMessage({
          senderId: 'SYSTEM',
          text: 'Your progress has been saved.',
          type: MessageType.SYSTEM,
        }),
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot with avatar', () => {
      const props = createDefaultProps({
        avatarBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot with location background', () => {
      const props = createDefaultProps({
        locationBackgroundImage: 'https://example.com/forest.jpg',
        skipAnimation: true,
      });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });
  });

  describe('text reveal effect', () => {
    it('should display text content during reveal animation', () => {
      const props = createDefaultProps({
        message: createMockMessage({ text: 'Hello' }),
      });
      render(<StoryCardView {...props} />);

      // Text should be present in the DOM during reveal animation
      expect(screen.getByText(/Hello/)).toBeInTheDocument();
    });

    it('should call onTypingComplete when skipAnimation is true', () => {
      const onTypingComplete = jest.fn();
      const props = createDefaultProps({
        message: createMockMessage({ text: 'Hi' }),
        onTypingComplete,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      // With skipAnimation=true, callback should be called immediately
      expect(onTypingComplete).toHaveBeenCalled();
    });

    it('should skip animation when skipAnimation is true', () => {
      const onTypingComplete = jest.fn();
      const props = createDefaultProps({
        message: createMockMessage({ text: 'This is a long message' }),
        skipAnimation: true,
        onTypingComplete,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText(/This is a long message/)).toBeInTheDocument();
      expect(onTypingComplete).toHaveBeenCalled();
    });
  });

  describe('navigation', () => {
    it('should call onPrevious when previous button is clicked', () => {
      const onPrevious = jest.fn();
      const props = createDefaultProps({
        onPrevious,
        canGoPrevious: true,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      const prevButton = screen.getByRole('button', { name: /previous/i });
      fireEvent.click(prevButton);

      expect(onPrevious).toHaveBeenCalled();
    });

    it('should call onNext when next button is clicked', () => {
      const onNext = jest.fn();
      const props = createDefaultProps({
        onNext,
        canGoNext: true,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      const nextButton = screen.getByRole('button', { name: /next/i });
      fireEvent.click(nextButton);

      expect(onNext).toHaveBeenCalled();
    });

    it('should disable previous button when canGoPrevious is false', () => {
      const props = createDefaultProps({
        canGoPrevious: false,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      const prevButton = screen.getByRole('button', { name: /previous/i });
      expect(prevButton).toBeDisabled();
    });

    it('should disable next button when canGoNext is false', () => {
      const props = createDefaultProps({
        canGoNext: false,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      const nextButton = screen.getByRole('button', { name: /next/i });
      expect(nextButton).toBeDisabled();
    });
  });

  describe('page counter', () => {
    it('should display correct page number', () => {
      const props = createDefaultProps({
        currentIndex: 2,
        totalCards: 10,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('3/10')).toBeInTheDocument();
    });

    it('should show textual page indicator when page number is provided', () => {
      const props = createDefaultProps({
        totalCards: 5,
        message: createMockMessage({ pageNumber: 1 }),
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('Page 1 of 5')).toBeInTheDocument();
    });
  });

  describe('speaker labels', () => {
    it('should show YOU label for player messages', () => {
      const props = createDefaultProps({
        isPlayer: true,
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('YOU')).toBeInTheDocument();
    });

    it('should show NARRATOR label for narrator messages', () => {
      const props = createDefaultProps({
        message: createMockMessage({
          senderId: 'GM',
          type: MessageType.NARRATION,
        }),
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('NARRATOR')).toBeInTheDocument();
    });

    it('should show SYSTEM label for system messages', () => {
      const props = createDefaultProps({
        message: createMockMessage({
          senderId: 'SYSTEM',
          type: MessageType.SYSTEM,
        }),
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('SYSTEM')).toBeInTheDocument();
    });

    it('should show character name for NPC messages', () => {
      const props = createDefaultProps({
        senderName: 'Aragorn',
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByText('ARAGORN')).toBeInTheDocument();
    });
  });

  describe('grid map', () => {
    it('should show map button when grid data is available', () => {
      const props = createDefaultProps({
        gridSnapshots: [
          {
            id: 'grid-1',
            gameId: 'game-1',
            atMessageNumber: 1,
            timestamp: Date.now(),
            locationId: 'loc-1',
            locationName: 'Forest',
            characterPositions: [],
          },
        ],
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.getByTitle('View Map')).toBeInTheDocument();
    });

    it('should not show map button when no grid data', () => {
      const props = createDefaultProps({
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(screen.queryByTitle('View Map')).not.toBeInTheDocument();
    });

    it('should toggle map view when the map button is clicked', () => {
      const props = createDefaultProps({
        gridSnapshots: [
          {
            id: 'grid-1',
            gameId: 'game-1',
            atMessageNumber: 1,
            timestamp: Date.now(),
            locationId: 'loc-1',
            locationName: 'Forest',
            characterPositions: [],
          },
        ],
        skipAnimation: true,
      });

      render(<StoryCardView {...props} />);

      const mapButton = screen.getByTitle('View Map');
      fireEvent.click(mapButton);

      expect(screen.getByTestId('grid-map')).toHaveAttribute('data-visible', 'true');

      fireEvent.click(screen.getByText('Toggle Map'));
      expect(screen.getByTestId('grid-map')).toHaveAttribute('data-visible', 'false');
    });
  });

  describe('play button', () => {
    const audioButton = () => screen.getByTestId('story-card-audio');

    it('should render the play button with the translated accessible name', () => {
      const props = createDefaultProps({
        skipAnimation: true,
      });
      renderWithKey(<StoryCardView {...props} />);

      expect(audioButton()).toHaveAttribute('aria-label', 'Read this page aloud');
      expect(audioButton()).toHaveAttribute('data-state', 'idle');
    });

    it('should disable the play button and say why when there is no API key', () => {
      const props = createDefaultProps({
        skipAnimation: true,
      });
      render(<StoryCardView {...props} />);

      expect(audioButton()).toBeDisabled();
      expect(audioButton()).toHaveAttribute('title', 'Audio needs an API key. Add one in Settings.');
    });

    it('should keep play button disabled while text is typing, and say so', () => {
      const props = createDefaultProps({
        skipAnimation: false,
      });
      renderWithKey(<StoryCardView {...props} />);

      expect(audioButton()).toBeDisabled();
      expect(audioButton()).toHaveAttribute('title', 'Wait for the text to finish appearing.');
    });

    it('should never play on its own (no autoplay)', () => {
      const props = createDefaultProps({ skipAnimation: true });
      renderWithKey(<StoryCardView {...props} />);

      expect(generateSpeech).not.toHaveBeenCalled();
      expect(FakeAudio.instances).toHaveLength(0);
    });

    it('should synthesise once and replay from cache on the second click', async () => {
      const props = createDefaultProps({ skipAnimation: true });
      renderWithKey(<StoryCardView {...props} />);

      await act(async () => {
        fireEvent.click(audioButton());
      });
      expect(generateSpeech).toHaveBeenCalledTimes(1);
      expect(audioButton()).toHaveAttribute('data-state', 'playing');

      act(() => {
        audioHarness.last().end();
      });
      expect(audioButton()).toHaveAttribute('data-state', 'idle');

      await act(async () => {
        fireEvent.click(audioButton());
      });

      expect(generateSpeech).toHaveBeenCalledTimes(1);
      expect(audioButton()).toHaveAttribute('data-state', 'playing');
    });

    it('should pause the real audio element when clicked while playing', async () => {
      const props = createDefaultProps({ skipAnimation: true });
      renderWithKey(<StoryCardView {...props} />);

      await act(async () => {
        fireEvent.click(audioButton());
      });
      const audio = audioHarness.last();

      await act(async () => {
        fireEvent.click(audioButton());
      });

      expect(audio.paused).toBe(true);
      expect(audioButton()).toHaveAttribute('data-state', 'paused');
      expect(audioButton()).toHaveAttribute('aria-label', 'Resume the narration');
    });

    it('should stop for real through the stop control and release the object URL', async () => {
      const props = createDefaultProps({ skipAnimation: true });
      renderWithKey(<StoryCardView {...props} />);

      await act(async () => {
        fireEvent.click(audioButton());
      });
      const audio = audioHarness.last();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Stop the narration' }));
      });

      expect(audio.paused).toBe(true);
      expect(audio.src).toBe('');
      expect(audioHarness.leaked()).toEqual([]);
      expect(audioButton()).toHaveAttribute('data-state', 'idle');
    });

    it('should show the synthesis failure on screen instead of failing silently', async () => {
      generateSpeech.mockResolvedValue(undefined);
      const props = createDefaultProps({ skipAnimation: true });
      renderWithKey(<StoryCardView {...props} />);

      await act(async () => {
        fireEvent.click(audioButton());
      });

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Voice synthesis failed. Check the API key and the connection, then try again.'
      );
      expect(audioButton()).toHaveAttribute('data-state', 'error');
    });

    it('should stop and release the audio when the card unmounts', async () => {
      const props = createDefaultProps({ skipAnimation: true });
      const { unmount } = renderWithKey(<StoryCardView {...props} />);

      await act(async () => {
        fireEvent.click(audioButton());
      });
      const audio = audioHarness.last();

      unmount();

      expect(audio.paused).toBe(true);
      expect(audioHarness.leaked()).toEqual([]);
    });
  });

  describe('scroll controls', () => {
    it('should match snapshot when content overflows', () => {
      const longText = 'A'.repeat(2000);
      const props = createDefaultProps({
        message: createMockMessage({ text: longText }),
        skipAnimation: true,
      });

      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });
  });

  describe('theming', () => {
    it('should apply custom theme colors', () => {
      const customColors: ThemeColors = {
        ...DEFAULT_THEME_COLORS,
        background: '#1a1a2e',
        text: '#eeeeee',
        buttonPrimary: '#e94560',
      };

      const { container } = render(
        <StoryCardView {...createDefaultProps({ colors: customColors })} />
      );
      expect(container).toMatchSnapshot();
    });
  });

  describe('responsive design', () => {
    it('should render mobile-friendly layout', () => {
      const props = createDefaultProps({ isMobile: true });
      const { container } = render(<StoryCardView {...props} />);
      expect(container).toMatchSnapshot();
    });
  });
});
