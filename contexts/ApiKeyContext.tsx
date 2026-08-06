/**
 * @fileoverview A chave do OpenRouter, uma vez só, para a árvore inteira.
 *
 * Antes deste arquivo a mesma `string` descia de `App.tsx` até a folha por
 * prop: `StoryCard`, `ActionInput`, `VoiceInput`, `StoryCreator`,
 * `ThemeColorsModal`, `NarrativeStyleModal` e `VoiceSettings` recebiam
 * `apiKey` só para repassar adiante ou entregar a um serviço. Sete assinaturas
 * carregavam um dado que nenhuma delas edita.
 *
 * O provider é montado em `index.tsx`, acima de `App`. Quem escreve a chave
 * continua sendo `hooks/useGameEngine.ts` (validação, `localStorage`, logout);
 * `App` apenas espelha esse valor aqui com {@link useApiKeySync}. Ou seja: este
 * módulo é o LEITOR único, nunca a fonte da verdade — não valida, não persiste
 * e não apaga nada.
 *
 * @module contexts/ApiKeyContext
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { CREDENTIAL_STORAGE_KEYS } from '../constants/models';

/** O que o contexto entrega: a chave e o espelho que `App` usa para atualizá-la. */
export interface ApiKeyContextValue {
	/** A chave do OpenRouter em uso, ou `''` quando o jogador ainda não entrou com uma. */
	apiKey: string;
	/**
	 * Espelha no contexto a chave que `useGameEngine` já validou e persistiu.
	 * NÃO grava em `localStorage` — quem grava é o motor.
	 */
	setApiKey: (key: string) => void;
}

const ApiKeyContext = createContext<ApiKeyContextValue | null>(null);
ApiKeyContext.displayName = 'ApiKeyContext';

/**
 * Lê a chave salva no navegador, na MESMA ordem que `services/providers`
 * (`resolveCredentials`): primeiro a chave nova, depois a legada.
 *
 * A leitura de `infinitum_api_key` não é histórico morto: é a chave que TODO
 * usuário existente tem hoje, porque é nela que `useGameEngine` grava. Remover
 * esta linha apagaria a credencial de quem já usa o app — ele abriria a página
 * e cairia de volta na tela de "insira sua chave" com a chave certa no disco.
 */
export const readStoredApiKey = (): string => {
	if (typeof window === 'undefined' || !window.localStorage) {
		return '';
	}

	try {
		const current = window.localStorage.getItem(CREDENTIAL_STORAGE_KEYS.openrouter);
		if (current?.trim()) {
			return current;
		}

		const legacy = window.localStorage.getItem(CREDENTIAL_STORAGE_KEYS.legacyOpenAi);
		return legacy?.trim() ? legacy : '';
	} catch {
		// `localStorage` bloqueado (modo privado, política de site): sem chave é
		// exatamente o estado que a tela já sabe tratar.
		return '';
	}
};

export interface ApiKeyProviderProps {
	/**
	 * Valor inicial explícito. Sem ele o provider começa com o que estiver salvo
	 * no navegador — o que faz a primeira pintura já sair com a chave certa, em
	 * vez de esperar o `useEffect` de inicialização do motor.
	 */
	initialApiKey?: string;
	children: ReactNode;
}

export const ApiKeyProvider: React.FC<ApiKeyProviderProps> = ({ initialApiKey, children }) => {
	const [apiKey, setApiKeyState] = useState<string>(() => initialApiKey ?? readStoredApiKey());

	/**
	 * Vazio não é sinônimo de "sem chave".
	 *
	 * O estado de `useGameEngine` nasce `''` e só recebe a chave salva dentro de
	 * um `useEffect` assíncrono; espelhar esse `''` cru derrubaria a chave que já
	 * temos por um ciclo de render inteiro. No logout de verdade o motor apaga o
	 * `localStorage` ANTES do efeito rodar (mesmo handler, síncrono), então a
	 * releitura devolve `''` e a chave some como deve.
	 */
	const setApiKey = useCallback((key: string) => {
		setApiKeyState(key || readStoredApiKey());
	}, []);

	const value = useMemo<ApiKeyContextValue>(() => ({ apiKey, setApiKey }), [apiKey, setApiKey]);

	return <ApiKeyContext.Provider value={value}>{children}</ApiKeyContext.Provider>;
};

/**
 * A chave, para quem só quer consumi-la.
 *
 * Fora do provider cai na leitura direta do `localStorage` — a mesma fonte que
 * os serviços usam — em vez de estourar. É o mesmo contrato de `useColorsSafe`:
 * um componente renderizado isoladamente (teste, story) continua funcionando.
 */
export const useApiKey = (): string => {
	const context = useContext(ApiKeyContext);
	return context ? context.apiKey : readStoredApiKey();
};

/** Acesso ao par completo. Só `App` precisa disto; consumidores usam {@link useApiKey}. */
export const useApiKeyContext = (): ApiKeyContextValue | null => useContext(ApiKeyContext);

/**
 * Liga a chave do motor ao contexto.
 *
 * Chamado uma única vez, em `App`. Sem provider acima não faz nada, o que
 * mantém `App` renderizável isolado em teste.
 */
export const useApiKeySync = (apiKey: string): void => {
	const context = useContext(ApiKeyContext);
	const setApiKey = context?.setApiKey;

	useEffect(() => {
		setApiKey?.(apiKey);
	}, [apiKey, setApiKey]);
};
