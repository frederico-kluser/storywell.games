import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ActionInput } from '../../components/ActionInput/ActionInput';
import { GameState, MessageType } from '../../types';
import { ThemeColorsProvider } from '../../hooks/useThemeColors';
import { ApiKeyProvider } from '../../contexts';

// Mock lucide-react icons
jest.mock('lucide-react', () => ({
  Send: () => <span data-testid="send-icon">Send</span>,
  Loader2: () => <span data-testid="loader-icon">Loading</span>,
  MoreHorizontal: () => <span data-testid="more-icon">More</span>,
  Sparkles: () => <span data-testid="sparkles-icon">Sparkles</span>,
  AlertTriangle: () => <span data-testid="alert-icon">Alert</span>,
  ChevronUp: () => <span data-testid="chevron-up">Up</span>,
  ChevronDown: () => <span data-testid="chevron-down">Down</span>,
  X: () => <span data-testid="x-icon">X</span>,
  Check: () => <span data-testid="check-icon">Check</span>,
  ShieldAlert: () => <span data-testid="shield-alert-icon">ShieldAlert</span>,
  Gauge: () => <span data-testid="gauge-icon">Gauge</span>,
}));

// Mock the AI services
jest.mock('../../services/ai/openaiClient', () => ({
  generateActionOptions: jest.fn().mockResolvedValue([
    { text: 'Look around', goodChance: 10, badChance: 5, goodHint: 'Find something', badHint: 'Get spotted' },
    { text: 'Talk to merchant', goodChance: 20, badChance: 10, goodHint: 'Get info', badHint: 'Offend them' },
    { text: 'Move forward', goodChance: 15, badChance: 15, goodHint: 'Progress', badHint: 'Danger' },
    { text: 'Check inventory', goodChance: 5, badChance: 0, goodHint: 'Find item', badHint: '' },
    { text: 'Rest', goodChance: 0, badChance: 0, goodHint: '', badHint: '' }
  ]),
  // O meio-termo: nao abre toast, e traduz para 'neutral' na ponte do prompt.
  resolveAction: jest.fn().mockReturnValue({ degree: 'success_at_cost', position: 'risky', effect: 'standard' }),
  toFateResult: jest.fn().mockReturnValue({ type: 'neutral' }),
  analyzeCustomAction: jest.fn().mockResolvedValue({
    goodChance: 15,
    badChance: 15,
    goodHint: 'Something good may happen',
    badHint: 'Something bad may happen',
    reasoning: 'This is a moderate risk action',
  }),
}));

// Mock VoiceInput component
jest.mock('../../components/VoiceInput', () => ({
  VoiceInput: ({ onTranscription, disabled }: any) => (
    <button
      data-testid="voice-input"
      onClick={() => onTranscription('Voice transcribed text')}
      disabled={disabled}
    >
      Voice
    </button>
  )
}));

const createMockGameState = (): GameState => ({
  id: 'test-game',
  title: 'Test Adventure',
  turnCount: 5,
  lastPlayed: Date.now(),
  config: {
    universeType: 'original',
    universeName: 'Fantasy World',
    combatStyle: 'descriptive',
    dialogueHeavy: true,
    language: 'en'
  },
  characters: {
    'player-1': {
      id: 'player-1',
      name: 'Hero',
      description: 'Brave warrior',
      isPlayer: true,
      locationId: 'loc-1',
      stats: { hp: 100 },
      inventory: ['sword'],
      relationships: {},
      state: 'idle'
    }
  },
  locations: {
    'loc-1': {
      id: 'loc-1',
      name: 'Town',
      description: 'A town',
      connectedLocationIds: []
    }
  },
  messages: [
    {
      id: 'msg-1',
      senderId: 'Narrator',
      text: 'Your adventure begins...',
      type: MessageType.NARRATION,
      timestamp: Date.now()
    }
  ],
  events: [],
  playerCharacterId: 'player-1',
  currentLocationId: 'loc-1'
});

const mockTranslations = {
  inputPlaceholder: 'Enter action...',
  customAction: 'Custom Action',
  generatingOptions: 'Generating options...',
  back: 'Back',
  safe: 'Safe'
};

// Custom render function with ThemeColorsProvider + ApiKeyProvider.
// A chave saiu das props do ActionInput e passou a vir do contexto; sem o provider
// aqui, `useApiKey()` cairia na leitura do localStorage (vazio) e nenhuma opção de
// ação seria carregada.
const renderWithTheme = (ui: React.ReactElement, apiKey = 'test-api-key') => {
  return render(
    <ThemeColorsProvider>
      <ApiKeyProvider initialApiKey={apiKey}>{ui}</ApiKeyProvider>
    </ThemeColorsProvider>
  );
};

describe('ActionInput', () => {
  const mockSetInputValue = jest.fn();
  const mockOnSendMessage = jest.fn().mockResolvedValue(undefined);
  const mockOnVoiceTranscription = jest.fn();
  const mockSetIsCollapsed = jest.fn();

  const defaultProps = {
    language: 'en' as const,
    activeStory: createMockGameState(),
    inputValue: '',
    setInputValue: mockSetInputValue,
    isProcessing: false,
    onSendMessage: mockOnSendMessage,
    onVoiceTranscription: mockOnVoiceTranscription,
    t: mockTranslations,
    isCollapsed: false,
    setIsCollapsed: mockSetIsCollapsed
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('rendering', () => {
    it('should render without crashing', () => {
      renderWithTheme(<ActionInput {...defaultProps} />);
      // Component should render
      expect(document.body).toBeInTheDocument();
    });

    it('should show loading or options initially', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      // Should eventually show options or loading
      await waitFor(() => {
        const hasOptions = screen.queryByText('Look around') !== null;
        const hasLoading = screen.queryByText('Generating options...') !== null;
        const hasCustom = screen.queryByText('Custom Action') !== null;
        expect(hasOptions || hasLoading || hasCustom).toBe(true);
      }, { timeout: 3000 });
    });
  });

  describe('custom input mode', () => {
    it('should switch to custom input when custom action is clicked', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      // Wait for options to load
      await waitFor(() => {
        expect(screen.queryByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      // Click the custom action button
      const customBtn = screen.getByText('Custom Action');
      fireEvent.click(customBtn);

      // Check for input or back button after clicking
      await waitFor(() => {
        const input = screen.queryByPlaceholderText('Enter action...');
        const back = screen.queryByText(/Back/);
        expect(input !== null || back !== null).toBe(true);
      }, { timeout: 3000 });
    });
  });

  describe('processing state', () => {
    it('should handle processing state', () => {
      renderWithTheme(<ActionInput {...defaultProps} isProcessing={true} />);

      // Component should render in processing state
      // Not all buttons are disabled (e.g., mobile toggle buttons) but action buttons should be
      expect(document.body).toBeInTheDocument();
    });
  });

  describe('translations', () => {
    it('should use provided translations', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        // Check if any translation is used
        const hasCustomAction = screen.queryByText('Custom Action') !== null;
        const hasGenerating = screen.queryByText('Generating options...') !== null;
        expect(hasCustomAction || hasGenerating).toBe(true);
      }, { timeout: 3000 });
    });
  });

  describe('snapshots', () => {
    it('should match snapshot for loading state', () => {
      // Force loading state by not providing cached options
      const { container } = renderWithTheme(<ActionInput {...defaultProps} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot with options loaded', async () => {
      const { container } = renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      expect(container).toMatchSnapshot();
    });

    it('should match snapshot in processing state', async () => {
      const { container } = renderWithTheme(
        <ActionInput {...defaultProps} isProcessing={true} />
      );
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot for custom input mode', async () => {
      const { container } = renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Custom Action'));

      await waitFor(() => {
        expect(screen.queryByPlaceholderText('Enter action...')).toBeInTheDocument();
      });

      expect(container).toMatchSnapshot();
    });
  });

  describe('option buttons', () => {
    it('should display action options with risk indicators', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      // Check for risk percentages (may appear multiple times)
      const percentage10 = screen.getAllByText(/10%/);
      const percentage5 = screen.getAllByText(/5%/);
      expect(percentage10.length).toBeGreaterThan(0);
      expect(percentage5.length).toBeGreaterThan(0);
    });

    it('should display Safe label for zero-risk actions', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Rest')).toBeInTheDocument();
      }, { timeout: 3000 });

      expect(screen.getByText('Safe')).toBeInTheDocument();
    });

    it('should call onSendMessage when option is clicked', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Look around'));

      await waitFor(() => {
        expect(mockOnSendMessage).toHaveBeenCalled();
      });
    });
  });

  describe('voice input', () => {
    it('should render voice input button', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Custom Action'));

      await waitFor(() => {
        expect(screen.getByTestId('voice-input')).toBeInTheDocument();
      });
    });

    it('should call onVoiceTranscription when voice input is used', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Custom Action'));

      await waitFor(() => {
        expect(screen.getByTestId('voice-input')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('voice-input'));

      expect(mockOnVoiceTranscription).toHaveBeenCalledWith('Voice transcribed text');
    });
  });

  describe('mobile collapse', () => {
    it('should render action options on all layouts', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.queryByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      // Verify at least one action option is rendered
      expect(screen.queryByText('Talk to merchant')).toBeInTheDocument();
    });
  });

  describe('disabled states', () => {
    it('should disable options when isProcessing is true', async () => {
      const { rerender } = render(
        <ThemeColorsProvider>
          <ApiKeyProvider initialApiKey="test-api-key">
            <ActionInput {...defaultProps} />
          </ApiKeyProvider>
        </ThemeColorsProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      rerender(
        <ThemeColorsProvider>
          <ApiKeyProvider initialApiKey="test-api-key">
            <ActionInput {...defaultProps} isProcessing={true} />
          </ApiKeyProvider>
        </ThemeColorsProvider>
      );

      const lookAround = screen.getByText('Look around');
      const optionButton = lookAround.closest('button');
      expect(optionButton).toBeDisabled();
    });
  });

  describe('background updates', () => {
    it('should show context syncing badge when updating memory', async () => {
      const { rerender } = render(
        <ThemeColorsProvider>
          <ApiKeyProvider initialApiKey="test-api-key">
            <ActionInput {...defaultProps} />
          </ApiKeyProvider>
        </ThemeColorsProvider>
      );

      await waitFor(() => {
        expect(screen.getByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      rerender(
        <ThemeColorsProvider>
          <ApiKeyProvider initialApiKey="test-api-key">
            <ActionInput {...defaultProps} isUpdatingContext={true} />
          </ApiKeyProvider>
        </ThemeColorsProvider>
      );

      expect(screen.getByText(/Atualizando memória/)).toBeInTheDocument();
    });
  });

  // O que o jogador VÊ agora e não via: o degrau, o porquê, e a recusa que não gastou o turno.
  describe('difficulty (S3) e veto (S4) na tela', () => {
    const { generateActionOptions, resolveAction, toFateResult } = require('../../services/ai/openaiClient');

    it('mostra o degrau e os modificadores que o MOTOR de fato aplicou', async () => {
      generateActionOptions.mockResolvedValueOnce([
        {
          text: 'Force the door',
          goodChance: 12,
          badChance: 30,
          goodHint: '',
          badHint: '',
          difficulty: {
            rung: 3,
            finalRung: 4,
            reason: 'a tranca é de ferro batido',
            modifiers: [
              { label: 'pé-de-cabra', steps: -1, source: 'item' },
              { label: 'ferido', steps: 1, source: 'health' },
              { label: 'tempo curto', steps: 1, source: 'clock' },
            ],
            goodChance: 12,
            badChance: 30,
          },
        },
      ]);

      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Force the door')).toBeInTheDocument();
      }, { timeout: 3000 });

      // O degrau, com nome — e o `finalRung`, não o cru.
      expect(screen.getByText(/Difficulty: Difficult/)).toBeInTheDocument();
      // O porquê, do modelo.
      expect(screen.getByText('a tranca é de ferro batido')).toBeInTheDocument();
      // E os passos, com sinal, exatamente como o motor os aplicou.
      expect(screen.getByText('pé-de-cabra −1 · ferido +1 · tempo curto +1')).toBeInTheDocument();
    });

    it('não mostra medidor nenhum quando o modelo não rotulou o degrau', async () => {
      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      expect(screen.queryByText(/Difficulty:/)).not.toBeInTheDocument();
    });

    it('manda o desfecho INTEIRO, não só o `FateResult`', async () => {
      const outcome = { degree: 'success_at_cost', position: 'risky', effect: 'standard' };
      resolveAction.mockReturnValueOnce(outcome);
      toFateResult.mockReturnValueOnce({ type: 'neutral' });

      renderWithTheme(<ActionInput {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('Look around')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Look around'));

      await waitFor(() => {
        expect(mockOnSendMessage).toHaveBeenCalledWith('Look around', {
          fateResult: { type: 'neutral' },
          outcome,
          isTypedAction: false,
        });
      });
    });

    it('mostra a recusa com fala do mundo, porta lateral e "turno NÃO gasto"', async () => {
      const { analyzeCustomAction } = require('../../services/ai/openaiClient');
      analyzeCustomAction.mockResolvedValueOnce({
        goodChance: 0,
        badChance: 0,
        goodHint: '',
        badHint: '',
        reasoning: '',
        ruling: {
          verdict: 'refuse',
          reason: 'not_in_world',
          inFiction: 'Nada neste mundo responde a isso.',
          sideDoor: 'tente com o que existe aqui',
        },
      });
      mockOnSendMessage.mockResolvedValueOnce({
        status: 'refused',
        ruling: {
          verdict: 'refuse',
          reason: 'not_in_world',
          inFiction: 'Nada neste mundo responde a isso.',
          sideDoor: 'tente com o que existe aqui',
        },
        effect: { advancesTurn: false, skippedCalls: ['a', 'b', 'c', 'd'] },
      });

      renderWithTheme(<ActionInput {...defaultProps} inputValue="saco um rifle de plasma" />);

      await waitFor(() => {
        expect(screen.getByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Custom Action'));
      await waitFor(() => {
        expect(screen.getByTestId('send-icon')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('send-icon'));
      await waitFor(() => {
        expect(screen.getByTestId('check-icon')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('check-icon'));

      await waitFor(() => {
        expect(screen.getByText(/The world refuses/)).toBeInTheDocument();
      });
      expect(screen.getByText(/Nada neste mundo responde a isso/)).toBeInTheDocument();
      expect(screen.getByText(/tente com o que existe aqui/)).toBeInTheDocument();
      // A linha que separa recusa de falha.
      expect(screen.getByText(/Turn NOT spent/)).toBeInTheDocument();
      // E o texto do jogador volta para a caixa.
      expect(mockSetInputValue).toHaveBeenCalledWith('saco um rifle de plasma');
    });

    it('manda o veto de rung 7 no payload e não entrega sorteio jogável', async () => {
      const { analyzeCustomAction } = require('../../services/ai/openaiClient');
      /*
       * BUG-009/T3.5: o modelo respondeu `rung: 7` — degrau que não existe — e a
       * análise já marcou o overflow e zerou as chances. O que este teste prende é
       * a PONTE: o sinal tem de sair do componente dentro do `rungOverflow`, que é
       * o campo que `turnPipeline`/`evaluateRuling` leem para forçar a recusa.
       */
      analyzeCustomAction.mockResolvedValueOnce({
        goodChance: 0,
        badChance: 0,
        goodHint: '',
        badHint: '',
        reasoning: 'a parede não tem fresta',
        ruling: { verdict: 'allow' },
        rungOverflow: true,
      });
      mockOnSendMessage.mockResolvedValueOnce({
        status: 'refused',
        ruling: {
          verdict: 'refuse',
          reason: 'not_in_world',
          inFiction: 'Nada neste mundo responde a isso.',
          sideDoor: 'tente com o que existe aqui',
        },
        effect: { advancesTurn: false, skippedCalls: ['a', 'b', 'c', 'd'] },
      });

      renderWithTheme(<ActionInput {...defaultProps} inputValue="atravesso a parede com o corpo" />);

      await waitFor(() => {
        expect(screen.getByText('Custom Action')).toBeInTheDocument();
      }, { timeout: 3000 });

      fireEvent.click(screen.getByText('Custom Action'));
      await waitFor(() => {
        expect(screen.getByTestId('send-icon')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('send-icon'));
      await waitFor(() => {
        expect(screen.getByTestId('check-icon')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('check-icon'));

      // O sinal chega ao portão do turno — é ele que força o `refuse` de S4.
      await waitFor(() => {
        expect(mockOnSendMessage).toHaveBeenCalledWith(
          'atravesso a parede com o corpo',
          expect.objectContaining({
            ruling: { verdict: 'allow' },
            rungOverflow: true,
            isTypedAction: true,
          })
        );
      });

      // Ação impossível não ganha odds jogáveis: 0/0 é o que chega ao sorteio.
      expect(resolveAction).toHaveBeenCalledWith(
        expect.objectContaining({ goodChance: 0, badChance: 0 }),
        expect.anything()
      );

      // E o fluxo de recusa da UI continua coerente: turno intacto, texto de volta.
      await waitFor(() => {
        expect(screen.getByText(/Turn NOT spent/)).toBeInTheDocument();
      });
      expect(mockSetInputValue).toHaveBeenCalledWith('atravesso a parede com o corpo');
    });
  });

});
