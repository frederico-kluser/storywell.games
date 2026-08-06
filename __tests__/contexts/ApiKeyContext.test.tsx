import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { ApiKeyProvider, readStoredApiKey, useApiKey, useApiKeySync } from '../../contexts';
import { CREDENTIAL_STORAGE_KEYS } from '../../constants/models';

/**
 * O usuário que JÁ existe é o assunto deste arquivo.
 *
 * Ele tem a chave gravada em `infinitum_api_key` — nome herdado de quando o app
 * falava com a OpenAI — porque é lá que `hooks/useGameEngine.ts` grava até hoje.
 * Se o contexto lesse só o nome novo (`storywell_openrouter_key`, que NADA no app
 * escreve), esse usuário abriria a página e cairia na tela de "insira sua chave"
 * com a chave certa salva no disco. Os testes abaixo travam esse caminho.
 */

const LEGACY_KEY = CREDENTIAL_STORAGE_KEYS.legacyOpenAi;
const CURRENT_KEY = CREDENTIAL_STORAGE_KEYS.openrouter;

const ShowKey: React.FC = () => {
	const apiKey = useApiKey();
	return <span data-testid="key">{apiKey || '(vazio)'}</span>;
};

/** Espelha no contexto a chave que o motor mantém, como `App` faz. */
const EngineBridge: React.FC<{ apiKey: string }> = ({ apiKey }) => {
	useApiKeySync(apiKey);
	return <ShowKey />;
};

const shownKey = () => screen.getByTestId('key').textContent;

beforeEach(() => {
	window.localStorage.clear();
});

describe('readStoredApiKey', () => {
	it('lê a chave legada `infinitum_api_key` — a única que o app de fato grava', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');
		expect(readStoredApiKey()).toBe('sk-or-v1-legado');
	});

	it('prefere `storywell_openrouter_key` quando as duas existem', () => {
		window.localStorage.setItem(CURRENT_KEY, 'sk-or-v1-nova');
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');
		expect(readStoredApiKey()).toBe('sk-or-v1-nova');
	});

	it('ignora valor em branco e cai na chave seguinte', () => {
		window.localStorage.setItem(CURRENT_KEY, '   ');
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');
		expect(readStoredApiKey()).toBe('sk-or-v1-legado');
	});

	it('devolve string vazia quando não há nada salvo', () => {
		expect(readStoredApiKey()).toBe('');
	});
});

describe('ApiKeyProvider', () => {
	it('entrega ao consumidor a chave legada do usuário antigo, sem migração manual', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');

		render(
			<ApiKeyProvider>
				<ShowKey />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('sk-or-v1-legado');
	});

	it('não apaga nem reescreve o `localStorage` do usuário', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');

		render(
			<ApiKeyProvider>
				<ShowKey />
			</ApiKeyProvider>
		);

		expect(window.localStorage.getItem(LEGACY_KEY)).toBe('sk-or-v1-legado');
		expect(window.localStorage.getItem(CURRENT_KEY)).toBeNull();
	});

	it('aceita um valor inicial explícito, inclusive vazio', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');

		render(
			<ApiKeyProvider initialApiKey="">
				<ShowKey />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('(vazio)');
	});
});

describe('useApiKey sem provider', () => {
	it('cai na leitura do armazenamento em vez de estourar', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');
		render(<ShowKey />);
		expect(shownKey()).toBe('sk-or-v1-legado');
	});
});

describe('useApiKeySync', () => {
	it('espelha a chave que o motor validou', () => {
		const { rerender } = render(
			<ApiKeyProvider initialApiKey="">
				<EngineBridge apiKey="" />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('(vazio)');

		act(() => {
			window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-recem-validada');
		});
		rerender(
			<ApiKeyProvider initialApiKey="">
				<EngineBridge apiKey="sk-or-v1-recem-validada" />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('sk-or-v1-recem-validada');
	});

	it('o `""` do primeiro render do motor NÃO derruba a chave salva', () => {
		// `useGameEngine` nasce com `apiKey === ''` e só lê o `localStorage` dentro
		// de um efeito assíncrono. Se o espelho copiasse esse `''` cru, o usuário
		// antigo veria a chave sumir por um ciclo inteiro de render.
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');

		render(
			<ApiKeyProvider>
				<EngineBridge apiKey="" />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('sk-or-v1-legado');
	});

	it('o logout de verdade zera a chave, porque o armazenamento também foi limpo', () => {
		window.localStorage.setItem(LEGACY_KEY, 'sk-or-v1-legado');

		const { rerender } = render(
			<ApiKeyProvider>
				<EngineBridge apiKey="sk-or-v1-legado" />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('sk-or-v1-legado');

		// É exatamente o que `handleLogout` faz: limpa o armazenamento e zera o estado.
		act(() => {
			window.localStorage.removeItem(LEGACY_KEY);
		});
		rerender(
			<ApiKeyProvider>
				<EngineBridge apiKey="" />
			</ApiKeyProvider>
		);

		expect(shownKey()).toBe('(vazio)');
	});
});
