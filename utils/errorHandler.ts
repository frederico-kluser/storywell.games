/**
 * @fileoverview Classificação de erros de IA para a UI.
 * @module utils/errorHandler
 *
 * Traduz qualquer falha vinda da camada de provedores (ou de um `fetch` cru) para
 * o `ErrorType` que o `ErrorModal` sabe renderizar.
 *
 * O nome `parseOpenAIError` foi mantido porque `hooks/useGameEngine` já o importa,
 * mas a função deixou de ser específica da OpenAI. Ela reconhece os TRÊS formatos
 * de erro que o app encontra em produção:
 *
 * 1. `ProviderError` — a falha já classificada pela camada de provedores.
 * 2. OpenCode Zen — `{"type":"error","error":{"type":"AuthError","message":"..."}}`
 * 3. OpenAI / OpenRouter — `{"error":{"message":"...","code":401}}`, onde `code`
 *    pode ser TEXTO (`insufficient_quota`) ou NÚMERO (`401`).
 */

import { ErrorType } from '../components/ErrorModal';
import { ProviderError } from '../services/providers/contracts';
import type { ProviderErrorKind } from '../services/providers/contracts';

export interface ParsedError {
	errorType: ErrorType;
	message?: string;
}

/** `ProviderErrorKind` → `ErrorType`. Tudo que não tem tela própria vira `generic`. */
const KIND_TO_ERROR_TYPE: Record<ProviderErrorKind, ErrorType> = {
	invalid_key: 'invalid_key',
	insufficient_quota: 'insufficient_quota',
	rate_limit: 'rate_limit',
	timeout: 'network',
	network: 'network',
	aborted: 'generic',
	content_policy: 'generic',
	bad_response: 'generic',
	unsupported: 'generic',
	unknown: 'generic',
};

/** Códigos textuais dos provedores → `ErrorType`. */
const CODE_TO_ERROR_TYPE: Record<string, ErrorType> = {
	insufficient_quota: 'insufficient_quota',
	invalid_api_key: 'invalid_key',
	rate_limit_exceeded: 'rate_limit',
	// OpenCode Zen usa nomes de classe de erro em vez de códigos snake_case.
	autherror: 'invalid_key',
	ratelimiterror: 'rate_limit',
};

const firstString = (...candidates: unknown[]): string | undefined =>
	candidates.find((candidate): candidate is string => typeof candidate === 'string');

const classifyStatus = (status: number, message?: string): ParsedError => {
	switch (status) {
		case 401:
		case 403:
			return { errorType: 'invalid_key', message: message ?? 'Invalid API key' };
		case 402:
			return { errorType: 'insufficient_quota', message };
		case 429:
			if (message?.includes('quota')) {
				return { errorType: 'insufficient_quota', message };
			}
			return { errorType: 'rate_limit', message };
		case 500:
		case 502:
		case 503:
			return { errorType: 'network', message: message ?? 'OpenAI service temporarily unavailable' };
		default:
			return { errorType: 'generic', message };
	}
};

/**
 * Classifica um erro de qualquer origem.
 * @param error - O objeto capturado no `catch`.
 */
export const parseOpenAIError = (error: any): ParsedError => {
	// --- 1. Já classificado pela camada de provedores -------------------------
	if (error instanceof ProviderError) {
		return { errorType: KIND_TO_ERROR_TYPE[error.kind] ?? 'generic', message: error.message };
	}

	const inner = error?.error;
	const innerMessage = firstString(inner?.message, error?.message);

	// --- 2. Código textual no corpo ------------------------------------------
	const rawCode = inner?.code ?? inner?.type;
	if (typeof rawCode === 'string') {
		const mapped = CODE_TO_ERROR_TYPE[rawCode.toLowerCase()];
		return { errorType: mapped ?? 'generic', message: innerMessage };
	}

	// --- 3. Status HTTP, venha ele do corpo (OpenRouter) ou do envelope -------
	const status = typeof rawCode === 'number' ? rawCode : error?.status;
	if (typeof status === 'number') {
		return classifyStatus(status, innerMessage);
	}

	// --- 4. Último recurso: heurística sobre o texto --------------------------
	const errorMessage = innerMessage ?? String(error);

	if (errorMessage.includes('insufficient_quota') || errorMessage.includes('exceeded your current quota')) {
		return { errorType: 'insufficient_quota', message: errorMessage };
	}

	if (errorMessage.includes('invalid') && errorMessage.includes('key')) {
		return { errorType: 'invalid_key', message: errorMessage };
	}

	if (errorMessage.includes('rate') && errorMessage.includes('limit')) {
		return { errorType: 'rate_limit', message: errorMessage };
	}

	if (errorMessage.includes('network') || errorMessage.includes('fetch') || errorMessage.includes('ECONNREFUSED')) {
		return { errorType: 'network', message: errorMessage };
	}

	return { errorType: 'generic', message: errorMessage };
};

/** Alias com nome honesto. Prefira este em código novo. */
export const parseProviderFailure = parseOpenAIError;

/** O erro é de cobrança/quota? */
export const isQuotaError = (error: any): boolean => parseOpenAIError(error).errorType === 'insufficient_quota';

/**
 * O erro vale uma nova tentativa?
 *
 * Quando a falha já é um `ProviderError`, a resposta vem do próprio transporte
 * (`retryable`), que é quem sabe se o retry automático já se esgotou. Para erros
 * crus, cai na classificação textual.
 */
export const isRecoverableError = (error: any): boolean => {
	if (error instanceof ProviderError) {
		return error.retryable;
	}
	const { errorType } = parseOpenAIError(error);
	return errorType === 'rate_limit' || errorType === 'network';
};
