/**
 * @fileoverview Smoke tests for the three organisms the atomic migration rewrote
 * that had no test at all: `LandingPage`, `StoryCreator` and `TutorialModal`.
 *
 * They are deliberately shallow — mount, assert the component reached the DOM,
 * assert the dialogs it owns open. The point is not to specify behaviour but to
 * make sure a future edit to the design system cannot silently break three
 * screens that nothing was watching. Before this file, `npm test` would stay
 * green with `LandingPage` throwing on mount.
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { LandingPage } from '../../components/LandingPage';
import { StoryCreator } from '../../components/StoryCreator';
import { TutorialModal } from '../../components/TutorialModal';
import { ThemeColorsProvider } from '../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../types';
import { translations } from '../../i18n/locales';

jest.mock('../../services/ai/openaiClient', () => ({
	processOnboardingStep: jest.fn(),
	processNarrativeStyleStep: jest.fn(),
	transcribeAudio: jest.fn(),
}));

const renderWithTheme = (ui: React.ReactElement) => render(<ThemeColorsProvider>{ui}</ThemeColorsProvider>);

describe('atomic migration smoke', () => {
	describe('LandingPage', () => {
		const createProps = () => ({
			onValidateKey: jest.fn(),
			apiKey: '',
			setApiKey: jest.fn(),
			validating: false,
			keyError: '',
			language: 'en' as const,
			setLanguage: jest.fn(),
			t: translations.en as unknown as Record<string, string>,
		});

		it('mounts without throwing', () => {
			const { container } = renderWithTheme(<LandingPage {...(createProps() as any)} />);
			expect(container.firstChild).not.toBeNull();
		});

		it('opens a dialog that names itself, with aria-modal set', () => {
			renderWithTheme(<LandingPage {...(createProps() as any)} />);

			// There is no dialog until one is asked for.
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

			fireEvent.click(screen.getByText(translations.en.landingAboutDev));

			const dialog = screen.getByRole('dialog');
			expect(dialog).toHaveAttribute('aria-modal', 'true');
			expect(dialog).toHaveAttribute('aria-labelledby');
			// The dialog names itself through its own header title.
			expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)).toBeInTheDocument();
		});
	});

	describe('StoryCreator', () => {
		const createProps = () => ({
			onCreate: jest.fn().mockResolvedValue(undefined),
			isCreating: false,
			onCancel: jest.fn(),
			language: 'en' as const,
		});

		it('mounts as a labelled dialog', () => {
			renderWithTheme(<StoryCreator {...createProps()} />);

			const dialog = screen.getByRole('dialog');
			expect(dialog).toHaveAttribute('aria-modal', 'true');
			expect(dialog).toHaveAttribute('aria-labelledby');
		});

		it('offers both world sources and closes through the dismiss control', () => {
			const props = createProps();
			renderWithTheme(<StoryCreator {...props} />);

			// Both "where does this world come from?" cards are present.
			expect(screen.getAllByRole('button').length).toBeGreaterThan(2);

			fireEvent.click(screen.getByTitle(translations.en.cancel));
			expect(props.onCancel).toHaveBeenCalled();
		});
	});

	describe('TutorialModal', () => {
		it('renders nothing while closed', () => {
			const { container } = renderWithTheme(
				<TutorialModal isOpen={false} onClose={jest.fn()} colors={DEFAULT_THEME_COLORS} />
			);
			expect(container.firstChild).toBeNull();
		});

		it('renders a labelled dialog and dismisses through the close control', () => {
			const onClose = jest.fn();
			renderWithTheme(<TutorialModal isOpen onClose={onClose} colors={DEFAULT_THEME_COLORS} />);

			const dialog = screen.getByRole('dialog');
			expect(dialog).toHaveAttribute('aria-modal', 'true');
			expect(screen.getByText('Guia Rápido do Storywell')).toBeInTheDocument();

			fireEvent.click(screen.getByLabelText('Fechar tutorial'));
			expect(onClose).toHaveBeenCalled();
		});
	});
});
