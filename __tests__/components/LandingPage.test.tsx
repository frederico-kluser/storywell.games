import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { LandingPage } from '../../components/LandingPage';
import { ThemeColorsProvider } from '../../hooks/useThemeColors';
import { translations } from '../../i18n/locales';

/**
 * A tela onde o jogador digita a chave é a única superfície do app que pede uma
 * credencial. Enquanto ela dizia "OpenAI", mandava o jogador criar a chave em
 * `platform.openai.com` — e essa chave devolve `401` no `openrouter.ai`, que é
 * para onde TODAS as 22 tarefas do jogo, mais imagem, voz e transcrição, saem
 * desde o pivô. Estes testes travam o que a tela diz.
 */

const renderLanding = (props: Partial<React.ComponentProps<typeof LandingPage>> = {}) =>
	render(
		<ThemeColorsProvider>
			<LandingPage
				language="en"
				setLanguage={jest.fn()}
				apiKey=""
				setApiKey={jest.fn()}
				onValidateKey={jest.fn()}
				validating={false}
				keyError=""
				t={translations.en}
				{...props}
			/>
		</ThemeColorsProvider>
	);

/** Abre o diálogo da chave pelo botão do cabeçalho. */
const openKeyModal = () => {
	fireEvent.click(screen.getAllByText(translations.en.landingStartPlaying)[0]);
};

describe('LandingPage — a tela da chave', () => {
	it('pede a chave do OpenRouter, e não a da OpenAI', () => {
		renderLanding();
		openKeyModal();

		expect(screen.getByPlaceholderText(translations.en.apiKeyPlaceholder)).toBeInTheDocument();
		expect(translations.en.apiKeyPlaceholder.toUpperCase()).toContain('OPENROUTER');
		expect(document.body.textContent).not.toMatch(/openai/i);
	});

	it('avisa que UMA chave cobre texto, imagem e voz', () => {
		renderLanding();
		openKeyModal();

		expect(screen.getByText(translations.en.landingKeyCoverage)).toBeInTheDocument();
	});

	it('manda buscar a chave em openrouter.ai/keys', () => {
		renderLanding();
		openKeyModal();

		const getKeyLink = screen.getByText(translations.en.getKey).closest('a');
		expect(getKeyLink).toHaveAttribute('href', 'https://openrouter.ai/keys');
	});

	it('nenhum link do rodapé ou da ajuda aponta para platform.openai.com', () => {
		const { container } = renderLanding();
		openKeyModal();

		const hrefs = Array.from(container.querySelectorAll('a')).map((anchor) => anchor.getAttribute('href') ?? '');
		expect(hrefs.filter((href) => href.includes('openai.com'))).toEqual([]);
	});

	it('o botão de validar só liga quando há algo digitado', () => {
		const onValidateKey = jest.fn();
		const { rerender } = renderLanding({ onValidateKey });
		openKeyModal();

		expect(screen.getByText(translations.en.startEngine).closest('button')).toBeDisabled();

		rerender(
			<ThemeColorsProvider>
				<LandingPage
					language="en"
					setLanguage={jest.fn()}
					apiKey="sk-or-v1-alguma-coisa"
					setApiKey={jest.fn()}
					onValidateKey={onValidateKey}
					validating={false}
					keyError=""
					t={translations.en}
				/>
			</ThemeColorsProvider>
		);

		const startButton = screen.getByText(translations.en.startEngine).closest('button') as HTMLButtonElement;
		expect(startButton).not.toBeDisabled();
		fireEvent.click(startButton);
		expect(onValidateKey).toHaveBeenCalledTimes(1);
	});

	it('mantém a chave mascarada e nunca a escreve como texto na tela', () => {
		const { container } = renderLanding({ apiKey: 'sk-or-v1-segredo' });
		openKeyModal();

		const input = screen.getByPlaceholderText(translations.en.apiKeyPlaceholder) as HTMLInputElement;
		expect(input).toHaveAttribute('type', 'password');
		expect(input.value).toBe('sk-or-v1-segredo');
		// O valor vive no campo mascarado; em lugar nenhum ele vira texto visível.
		expect(container.textContent).not.toContain('sk-or-v1-segredo');
	});
});
