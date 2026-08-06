/**
 * @fileoverview Parser de JSON tolerante à criatividade dos LLMs.
 * @module services/providers/json
 *
 * `utils/helpers.cleanJsonString` só removia cercas markdown, o que deixava o app
 * quebrar em todos os outros modos de falha reais de um modelo de linguagem:
 *
 * | Sintoma                                   | Tratamento aqui                      |
 * | ----------------------------------------- | ------------------------------------ |
 * | ```` ```json … ``` ````                    | `stripCodeFences`                    |
 * | "Claro! Aqui está o JSON: { … }"          | `extractBalancedJson` (corta prosa)  |
 * | `{ "a": 1, }`                             | `removeTrailingCommas`               |
 * | quebra de linha crua dentro de string     | `escapeControlCharsInStrings`        |
 * | resposta cortada por limite de tokens     | erro `bad_response` explícito        |
 *
 * A ordem importa: só reparamos DEPOIS de tentar o parse limpo, para nunca
 * corromper um JSON que já era válido.
 */

import { ProviderError } from './contracts';
import type { ProviderId } from './contracts';

export interface JsonParseOptions {
	/** Provedor culpado, para a mensagem de erro. */
	provider?: ProviderId;
	/** Rótulo da tarefa (`gameMaster`, `actionOptions`, ...). */
	label?: string;
}

/** Remove cercas markdown, inclusive as que o modelo esqueceu de fechar. */
export const stripCodeFences = (input: string): string => {
	let text = input.trim();

	// ```json ... ```  |  ``` ... ```  |  ```json ... (sem fechamento)
	const fenced = /^```(?:[a-zA-Z0-9_-]+)?\s*\n?([\s\S]*?)(?:\n?```)?\s*$/;
	const match = text.match(fenced);
	if (match && text.startsWith('```')) {
		text = match[1] ?? '';
	}

	return text.trim();
};

interface BalancedResult {
	json: string | null;
	/** Abriu um objeto/array mas a resposta acabou antes de fechar. */
	truncated: boolean;
}

export interface JsonCandidates {
	/** Todos os trechos balanceados encontrados, na ordem em que aparecem. */
	candidates: string[];
	/** Algo abriu e nunca fechou — sinal de resposta cortada por limite de tokens. */
	truncated: boolean;
}

const OPENERS: Record<string, string> = { '{': '}', '[': ']' };

/**
 * Varre o texto colecionando TODOS os trechos balanceados.
 *
 * @param respectStrings - `true` conta chaves ignorando o que está dentro de
 *   strings (o modo correto para JSON bem-formado); `false` conta cru, o que
 *   recupera respostas com aspas ímpares — o modelo abre uma aspa de prosa e
 *   nunca fecha, e a partir dali o scanner "correto" enxerga tudo como string.
 */
const scanCandidates = (input: string, respectStrings: boolean): JsonCandidates => {
	const candidates: string[] = [];
	let start = -1;
	let closer = '';
	let depth = 0;
	let inString = false;
	let escaped = false;

	for (let i = 0; i < input.length; i += 1) {
		const char = input[i];

		if (respectStrings) {
			if (inString) {
				if (escaped) {
					escaped = false;
				} else if (char === '\\') {
					escaped = true;
				} else if (char === '"') {
					inString = false;
				}
				continue;
			}

			if (char === '"') {
				inString = true;
				continue;
			}
		}

		if (start === -1) {
			if (OPENERS[char]) {
				start = i;
				closer = OPENERS[char];
				depth = 1;
			}
			continue;
		}

		if (char === '{' || char === '[') {
			depth += 1;
		} else if (char === '}' || char === ']') {
			depth -= 1;
			if (depth === 0) {
				// Só coleta se fechou com o par correto do que abriu; um fechamento
				// trocado descarta o trecho e o scanner segue procurando o próximo.
				if (char === closer) {
					candidates.push(input.slice(start, i + 1));
				}
				start = -1;
				closer = '';
			}
		}
	}

	return { candidates, truncated: start !== -1 };
};

/**
 * Junta os candidatos do scanner que respeita strings com os do scanner cru,
 * sem repetir. A ordem importa: o modo correto vem primeiro, então um JSON
 * legítimo com `"}"` dentro de uma string continua ganhando.
 */
export const collectJsonCandidates = (input: string): JsonCandidates => {
	const strict = scanCandidates(input, true);
	const loose = scanCandidates(input, false);

	const candidates = [...strict.candidates];
	for (const candidate of loose.candidates) {
		if (!candidates.includes(candidate)) {
			candidates.push(candidate);
		}
	}

	// Só é truncamento quando NENHUM dos dois scanners fechou coisa alguma.
	return { candidates, truncated: candidates.length === 0 && (strict.truncated || loose.truncated) };
};

/**
 * Devolve o PRIMEIRO objeto ou array balanceado.
 *
 * Mantido para quem só quer o trecho inicial; `parseJsonResponse` usa
 * `collectJsonCandidates`, que tenta os seguintes quando o primeiro não parseia.
 */
export const extractBalancedJson = (input: string): BalancedResult => {
	const { candidates, truncated } = collectJsonCandidates(input);
	return { json: candidates[0] ?? null, truncated };
};

/** Remove vírgulas penduradas antes de `}` ou `]`, sem tocar no conteúdo de strings. */
export const removeTrailingCommas = (input: string): string => {
	let output = '';
	let inString = false;
	let escaped = false;

	for (let i = 0; i < input.length; i += 1) {
		const char = input[i];

		if (inString) {
			output += char;
			if (escaped) {
				escaped = false;
			} else if (char === '\\') {
				escaped = true;
			} else if (char === '"') {
				inString = false;
			}
			continue;
		}

		if (char === '"') {
			inString = true;
			output += char;
			continue;
		}

		if (char === ',') {
			// Olha adiante ignorando espaços: se o próximo token fecha, a vírgula sobra.
			let j = i + 1;
			while (j < input.length && /\s/.test(input[j])) {
				j += 1;
			}
			if (input[j] === '}' || input[j] === ']') {
				continue;
			}
		}

		output += char;
	}

	return output;
};

/**
 * Escapa quebras de linha e tabs CRUS dentro de strings JSON.
 * Modelos narrativos fazem isso o tempo todo em campos de prosa longa.
 */
export const escapeControlCharsInStrings = (input: string): string => {
	let output = '';
	let inString = false;
	let escaped = false;

	for (let i = 0; i < input.length; i += 1) {
		const char = input[i];

		if (inString) {
			if (escaped) {
				output += char;
				escaped = false;
				continue;
			}
			if (char === '\\') {
				output += char;
				escaped = true;
				continue;
			}
			if (char === '"') {
				output += char;
				inString = false;
				continue;
			}
			if (char === '\n') {
				output += '\\n';
				continue;
			}
			if (char === '\r') {
				output += '\\r';
				continue;
			}
			if (char === '\t') {
				output += '\\t';
				continue;
			}
			output += char;
			continue;
		}

		if (char === '"') {
			inString = true;
		}
		output += char;
	}

	return output;
};

const fail = (message: string, options: JsonParseOptions, snippet?: string): never => {
	const provider: ProviderId = options.provider ?? 'opencode-zen';
	const where = options.label ? ` (${options.label})` : '';
	const tail = snippet ? ` — recebido: ${JSON.stringify(snippet.slice(0, 180))}` : '';
	throw new ProviderError({
		kind: 'bad_response',
		message: `[${provider}]${where} ${message}${tail}`,
		provider,
		retryable: false,
	});
};

/**
 * Converte a resposta bruta de um LLM em objeto tipado.
 *
 * @throws {ProviderError} `kind: 'bad_response'` com uma mensagem que diz o que
 *         chegou de fato — nunca um `SyntaxError` nu vazando para a UI.
 */
export const parseJsonResponse = <T = unknown>(
	raw: string | null | undefined,
	options: JsonParseOptions = {},
): T => {
	if (raw === null || raw === undefined || raw.trim() === '') {
		return fail('resposta vazia do modelo', options);
	}

	const unfenced = stripCodeFences(raw);
	const { candidates, truncated } = collectJsonCandidates(unfenced);

	if (truncated) {
		return fail(
			'JSON truncado: o objeto abriu mas nunca fechou (provável corte por limite de tokens)',
			options,
			unfenced,
		);
	}

	if (candidates.length === 0) {
		return fail('nenhum objeto ou array JSON encontrado na resposta', options, unfenced);
	}

	// Cada candidato leva as três tentativas. Um candidato inválido NÃO condena a
	// resposta: modelos gostam de mostrar um formato de exemplo (`{chave: valor}`)
	// antes do JSON de verdade, e desistir no primeiro perderia a resposta inteira.
	let lastDetail = '';

	for (const candidate of candidates) {
		// 1ª tentativa: o texto como veio. Não repara o que já está certo.
		try {
			return JSON.parse(candidate) as T;
		} catch {
			/* segue para os reparos */
		}

		// 2ª tentativa: vírgulas penduradas.
		const withoutTrailingCommas = removeTrailingCommas(candidate);
		try {
			return JSON.parse(withoutTrailingCommas) as T;
		} catch {
			/* segue para os reparos */
		}

		// 3ª tentativa: caracteres de controle crus dentro de strings.
		const escaped = escapeControlCharsInStrings(withoutTrailingCommas);
		try {
			return JSON.parse(escaped) as T;
		} catch (error) {
			lastDetail = error instanceof Error ? error.message : String(error);
		}
	}

	return fail(`JSON inválido mesmo após reparo (${lastDetail})`, options, candidates[0]);
};

/** Variante que devolve `null` em vez de lançar. Útil para caminhos com fallback. */
export const tryParseJsonResponse = <T = unknown>(
	raw: string | null | undefined,
	options: JsonParseOptions = {},
): T | null => {
	try {
		return parseJsonResponse<T>(raw, options);
	} catch {
		return null;
	}
};
