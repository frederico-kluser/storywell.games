import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ApiKeyProvider } from '../../contexts';
import { VoiceInput } from '../../components/VoiceInput';
import { DEFAULT_THEME_COLORS } from '../../types';

// Mock lucide-react icons
jest.mock('lucide-react', () => ({
  Mic: () => <span data-testid="mic-icon">Mic</span>,
  Square: () => <span data-testid="square-icon">Stop</span>,
  Loader2: () => <span data-testid="loader-icon">Loading</span>,
}));

// Mock the OpenAI client
jest.mock('../../services/ai/openaiClient', () => ({
  transcribeAudio: jest.fn().mockResolvedValue('Transcribed text from audio'),
}));

// Mock the useWakeLock hook
jest.mock('../../hooks/useWakeLock', () => ({
  useWakeLock: () => ({
    requestWakeLock: jest.fn(),
    releaseWakeLock: jest.fn(),
  }),
}));

// Mock MediaRecorder
const mockMediaRecorder = {
  start: jest.fn(),
  stop: jest.fn(),
  ondataavailable: null as ((e: any) => void) | null,
  onstop: null as (() => void) | null,
};

const mockStream = {
  getTracks: () => [{ stop: jest.fn() }],
};

// Mock navigator.mediaDevices
const mockGetUserMedia = jest.fn().mockResolvedValue(mockStream);
Object.defineProperty(navigator, 'mediaDevices', {
  value: {
    getUserMedia: mockGetUserMedia,
  },
  writable: true,
});

// Mock MediaRecorder constructor
global.MediaRecorder = jest.fn().mockImplementation(() => mockMediaRecorder) as any;

const createDefaultProps = () => ({
  onTranscription: jest.fn(),
  language: 'en' as const,
});

// A chave saiu das props: agora vem do ApiKeyContext. `render` puro (sem provider)
// cai na leitura do localStorage, vazio nestes testes — que é justamente o cenário
// "sem chave" exercitado abaixo.
const render = (ui: React.ReactElement, apiKey = 'test-api-key') =>
  rtlRender(<ApiKeyProvider initialApiKey={apiKey}>{ui}</ApiKeyProvider>);

describe('VoiceInput', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMediaRecorder.ondataavailable = null;
    mockMediaRecorder.onstop = null;
  });

  describe('rendering', () => {
    it('should render without crashing', () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);
      expect(document.body).toBeInTheDocument();
    });

    it('should render microphone icon when not recording', () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);
      expect(screen.getByTestId('mic-icon')).toBeInTheDocument();
    });

    it('should match snapshot in idle state', () => {
      const props = createDefaultProps();
      const { container } = render(<VoiceInput {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot when disabled', () => {
      const props = { ...createDefaultProps(), disabled: true };
      const { container } = render(<VoiceInput {...props} />);
      expect(container).toMatchSnapshot();
    });

    it('should match snapshot with custom className', () => {
      const props = { ...createDefaultProps(), className: 'custom-voice-class' };
      const { container } = render(<VoiceInput {...props} />);
      expect(container).toMatchSnapshot();
    });
  });

  describe('button state', () => {
    it('should be disabled when disabled prop is true', () => {
      const props = { ...createDefaultProps(), disabled: true };
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      expect(button).toBeDisabled();
    });

    it('should not be disabled when disabled prop is false', () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      expect(button).not.toBeDisabled();
    });
  });

  describe('recording flow', () => {
    it('should start recording when clicked', async () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(mockGetUserMedia).toHaveBeenCalledWith({ audio: true });
    });

    it('should show stop icon when recording', async () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(screen.getByTestId('square-icon')).toBeInTheDocument();
    });

    it('should show recording indicator dot', async () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      // O ponto de gravacao era `.bg-red-500`, cor fixa. Agora vem de
      // `colors.danger` via style inline, entao o teste procura o elemento.
      const indicator = screen.getByTestId('voice-recording-indicator');
      expect(indicator).toBeInTheDocument();
      expect(indicator).toHaveStyle({ backgroundColor: DEFAULT_THEME_COLORS.danger });
    });

    it('should stop recording when clicked again', async () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');

      // Start recording
      await act(async () => {
        fireEvent.click(button);
      });

      // Stop recording
      await act(async () => {
        fireEvent.click(button);
      });

      expect(mockMediaRecorder.stop).toHaveBeenCalled();
    });
  });

  describe('API key validation', () => {
    it('should report an error when API key is missing', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const props = createDefaultProps();
      render(<VoiceInput {...props} />, '');

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(consoleSpy).toHaveBeenCalledWith('VoiceInput: KEY_MISSING');
      expect(button).toHaveAttribute('data-error', 'KEY_MISSING');
      expect(mockGetUserMedia).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
    });

    it('should render a visible alert message when API key is missing', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const props = createDefaultProps();
      render(<VoiceInput {...props} />, '');

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      const alert = screen.getByRole('alert');
      expect(alert).toBeInTheDocument();
      expect(alert).toHaveTextContent('KEY_MISSING');
      expect(button).toHaveAttribute('aria-errormessage', alert.id);

      consoleSpy.mockRestore();
    });
  });

  describe('transcription', () => {
    it('should call onTranscription after processing audio', async () => {
      const { transcribeAudio } = require('../../services/ai/openaiClient');
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');

      // Start recording
      await act(async () => {
        fireEvent.click(button);
      });

      // Simulate data available
      if (mockMediaRecorder.ondataavailable) {
        await act(async () => {
          mockMediaRecorder.ondataavailable({ data: new Blob(['test'], { type: 'audio/webm' }) });
        });
      }

      // Stop recording
      await act(async () => {
        fireEvent.click(button);
      });

      // Simulate onstop callback
      if (mockMediaRecorder.onstop) {
        await act(async () => {
          await mockMediaRecorder.onstop();
        });
      }

      await waitFor(() => {
        expect(transcribeAudio).toHaveBeenCalled();
      });
    });
  });

  describe('error handling', () => {
    it('should handle getUserMedia error gracefully', async () => {
      mockGetUserMedia.mockRejectedValueOnce(new Error('Permission denied'));
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(button).toHaveAttribute('data-error', 'AUDIO HARDWARE NOT DETECTED');
      expect(button).toHaveAttribute('aria-invalid', 'true');

      consoleSpy.mockRestore();
    });

    it('should render a visible alert message when microphone access fails', async () => {
      mockGetUserMedia.mockRejectedValueOnce(new Error('Permission denied'));
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      const alert = screen.getByRole('alert');
      expect(alert).toBeInTheDocument();
      expect(alert).toHaveTextContent('AUDIO HARDWARE NOT DETECTED');
      // A borda de erro era `.border-red-500` / `.border-transparent`: duas
      // classes fixas fora do alcance do tema. Agora e `colors.danger`.
      expect(button).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.danger });
      expect(button).toHaveAttribute('aria-invalid', 'true');

      consoleSpy.mockRestore();
    });

    it('should keep the button label stable while an error is visible', async () => {
      mockGetUserMedia.mockRejectedValueOnce(new Error('Permission denied'));
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(screen.getByRole('button', { name: 'VOICE_INPUT_MODULE' })).toBe(button);

      consoleSpy.mockRestore();
    });

    it('should dismiss the error message automatically after a few seconds', () => {
      jest.useFakeTimers();
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const props = createDefaultProps();
      render(<VoiceInput {...props} />, '');

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      act(() => {
        fireEvent.click(button);
      });

      expect(screen.getByRole('alert')).toHaveTextContent('KEY_MISSING');

      act(() => {
        jest.advanceTimersByTime(4000);
      });

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(button).not.toHaveAttribute('data-error');
      expect(button).not.toHaveAttribute('aria-invalid');

      consoleSpy.mockRestore();
      jest.useRealTimers();
    });

    it('should clear the error message when a later recording starts successfully', async () => {
      mockGetUserMedia.mockRejectedValueOnce(new Error('Permission denied'));
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      expect(screen.getByRole('alert')).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(button);
      });

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(button).not.toHaveAttribute('data-error');

      consoleSpy.mockRestore();
    });
  });

  describe('button styling', () => {
    it('should have recording style when recording', async () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      await act(async () => {
        fireEvent.click(button);
      });

      // `bg-red-900/50` era cor fixa; o fundo de gravacao agora deriva de
      // `colors.danger`. A pulsacao continua sendo classe e continua sendo checada.
      expect(button).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.danger });
      expect(button).toHaveClass('animate-pulse');
    });

    it('should have idle style when not recording', () => {
      const props = createDefaultProps();
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      // `text-green-700` era cor fixa; o estado ocioso agora usa `colors.success`.
      expect(button).toHaveStyle({ color: DEFAULT_THEME_COLORS.success });
      expect(button).not.toHaveClass('animate-pulse');
    });
  });

  describe('custom className', () => {
    it('should apply custom className', () => {
      const props = { ...createDefaultProps(), className: 'my-custom-class' };
      render(<VoiceInput {...props} />);

      const button = screen.getByTitle('VOICE_INPUT_MODULE');
      expect(button).toHaveClass('my-custom-class');
    });
  });
});
