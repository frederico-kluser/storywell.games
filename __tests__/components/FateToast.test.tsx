import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { FateToast } from '../../components/FateToast/FateToast';
import { OutcomeDegree, DEFAULT_THEME_COLORS } from '../../types';
import { Z_INDEX_CLASS } from '../../constants/tokens';

// Mock lucide-react icons
jest.mock('lucide-react', () => ({
  Sparkles: ({ className }: any) => <span data-testid="sparkles-icon" className={className}>Sparkles</span>,
  AlertTriangle: ({ className }: any) => <span data-testid="alert-icon" className={className}>AlertTriangle</span>,
  X: ({ className }: any) => <span data-testid="x-icon" className={className}>X</span>
}));

describe('FateToast', () => {
  const mockOnClose = jest.fn();
  const defaultLabels = {
    fateGood: 'GOOD FORTUNE',
    fateBad: 'MISFORTUNE'
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('rendering', () => {
    it('should render a critical success with the sparkles icon', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByTestId('sparkles-icon')).toBeInTheDocument();
      expect(screen.getByText('GOOD FORTUNE')).toBeInTheDocument();
    });

    it('should render a critical failure with the alert icon', () => {
      render(
        <FateToast
          degree="critical_failure"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByTestId('alert-icon')).toBeInTheDocument();
      expect(screen.getByText('MISFORTUNE')).toBeInTheDocument();
    });

    /**
     * Os outros quatro graus sao o andamento normal da cena e nao param a tela.
     * O tipo da prop ja os proibe; a guarda de runtime existe porque o grau
     * chega de `resolveAction`, que devolve os seis.
     */
    it('should not render the four non-critical degrees', () => {
      const nonCritical: OutcomeDegree[] = ['success', 'success_at_cost', 'partial', 'failure_forward'];

      for (const degree of nonCritical) {
        const { container } = render(
          <FateToast
            degree={degree as any}
            onClose={mockOnClose}
            labels={defaultLabels}
          />
        );

        expect(container.firstChild).toBeNull();
      }
    });

    /** No sucesso critico a dica e o `goodHint` da opcao; no fracasso, o `badHint`. */
    it('should display the good hint on a critical success', () => {
      render(
        <FateToast
          degree="critical_success"
          hint="You found a treasure!"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByText('You found a treasure!')).toBeInTheDocument();
    });

    it('should display the bad hint on a critical failure', () => {
      render(
        <FateToast
          degree="critical_failure"
          hint="The trap springs shut"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByText('The trap springs shut')).toBeInTheDocument();
    });

    it('should not display hint section when not provided', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByText('GOOD FORTUNE')).toBeInTheDocument();
      // No hint text should be present
      const spans = screen.getAllByText(/./);
      expect(spans.some(s => s.textContent === 'You found')).toBe(false);
    });
  });

  describe('styling', () => {
    it('should have the theme success colour on a critical success', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      // A cor vinha de `.bg-emerald-50`, uma classe fixa que a paleta gerada pela
      // IA nunca alcancava. Agora vem de `colors.success` via style inline.
      const panel = screen.getByTestId('sparkles-icon').parentElement;
      expect(panel).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.success });
    });

    it('should have the theme danger colour on a critical failure', () => {
      render(
        <FateToast
          degree="critical_failure"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      const panel = screen.getByTestId('alert-icon').parentElement;
      expect(panel).toHaveStyle({ borderColor: DEFAULT_THEME_COLORS.danger });
    });

    /**
     * O toast ficava em `z-50`, a mesma camada dos dialogos — um critico levantado
     * com um modal aberto renderizava por baixo dele. Agora vem do token.
     */
    it('should sit on the toast stacking layer, not the modal one', () => {
      const { container } = render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.className).toContain(Z_INDEX_CLASS.toast);
      expect(wrapper.className).not.toContain('z-50');
    });
  });

  describe('auto-close behavior', () => {
    it('should auto-close after 4 seconds', async () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      // Fast forward past the 4 second timer
      act(() => {
        jest.advanceTimersByTime(4000);
      });

      // Fast forward past the 300ms exit animation
      act(() => {
        jest.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('should not call onClose before 4 seconds', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      // Fast forward only 3 seconds
      act(() => {
        jest.advanceTimersByTime(3000);
      });

      expect(mockOnClose).not.toHaveBeenCalled();
    });
  });

  describe('manual close', () => {
    it('should close when close button is clicked', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      const closeButton = screen.getByRole('button');
      fireEvent.click(closeButton);

      // Wait for exit animation (300ms)
      act(() => {
        jest.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('should trigger exit animation before calling onClose', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      const closeButton = screen.getByRole('button');
      fireEvent.click(closeButton);

      // onClose should not be called immediately
      expect(mockOnClose).not.toHaveBeenCalled();

      // After exit animation duration
      act(() => {
        jest.advanceTimersByTime(300);
      });

      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('different degrees', () => {
    const degrees: OutcomeDegree[] = [
      'critical_success',
      'critical_failure',
      'success',
      'success_at_cost',
      'partial',
      'failure_forward',
    ];
    const CRITICAL = ['critical_success', 'critical_failure'];

    degrees.forEach(degree => {
      it(`should handle degree "${degree}" correctly`, () => {
        const { container } = render(
          <FateToast
            degree={degree as any}
            onClose={mockOnClose}
            labels={defaultLabels}
          />
        );

        if (CRITICAL.includes(degree)) {
          expect(container.firstChild).not.toBeNull();
        } else {
          expect(container.firstChild).toBeNull();
        }
      });
    });
  });

  describe('accessibility', () => {
    it('should have a clickable close button', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      const button = screen.getByRole('button');
      expect(button).toBeInTheDocument();
    });

    /** O `<button>` cru virou o atomo `CloseButton`, que sempre nomeia a si mesmo. */
    it('should name the close button, which comes from the CloseButton atom', () => {
      render(
        <FateToast
          degree="critical_failure"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByRole('button', { name: 'MISFORTUNE' })).toBeInTheDocument();
    });

    it('should announce itself as a polite live region', () => {
      render(
        <FateToast
          degree="critical_success"
          onClose={mockOnClose}
          labels={defaultLabels}
        />
      );

      expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    });
  });
});
