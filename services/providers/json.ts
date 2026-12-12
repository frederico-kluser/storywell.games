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
 * | abertura `{`/`[` solta na prosa           | recomeça na abertura seguinte        |
 * | trecho aninhado após aspa ímpar na prosa  | candidato externo antes do fragmento |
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
	/**
	 * Todos os trechos balanceados encontrados, na ordem em que aparecem — com os
	 * trechos externos antes dos fragmentos aninhados que aparecem dentro deles.
	 */
	candidates: string[];
	/** Algo abriu e nunca fechou — sinal de resposta cortada por limite de tokens. */
	truncated: boolean;
}

const OPENERS: Record<string, string> = { '{': '}', '[': ']' };

/** Resultado de UMA tentativa de varredura a partir de uma posição do texto. */
type ScanAttempt =
	| { kind: 'balanced'; candidate: string; end: number }
	| { kind: 'rejected'; resumeAt: number }
	| { kind: 'unclosed'; start: number }
	| { kind: 'none' };

/**
 * Varre a partir de `from` até o primeiro trecho balanceado.
 *
 * - `balanced`: o trecho fechou (está em `candidate`) e a varredura continua em `end`.
 * - `rejected`: fechou com o par trocado — o trecho é descartado e a varredura
 *   continua em `resumeAt` (um `{"a":1]` fechado com o par errado cai aqui).
 * - `unclosed`: o texto acabou com a abertura aberta; `start` diz onde ela
 *   começou, para `scanCandidates` recomeçar na abertura seguinte.
 * - `none`: não há mais abertura nenhuma daqui para frente.
 *
 * @param respectStrings - `true` conta chaves ignorando o que está dentro de
 *   strings (o modo correto para JSON bem-formado); `false` conta cru, o que
 *   recupera respostas com aspas ímpares — o modelo abre uma aspa de prosa e
 *   nunca fecha, e a partir dali o scanner "correto" enxerga tudo como string.
 */
const scanFrom = (input: string, from: number, respectStrings: boolean): ScanAttempt => {
	let start = -1;
	let closer = '';
	let depth = 0;
	let inString = false;
	let escaped = false;

	for (let i = from; i < input.length; i += 1) {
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
					return { kind: 'balanced', candidate: input.slice(start, i + 1), end: i + 1 };
				}
				return { kind: 'rejected', resumeAt: i + 1 };
			}
		}
	}

	return start === -1 ? { kind: 'none' } : { kind: 'unclosed', start };
};

/**
 * Varre o texto colecionando TODOS os trechos balanceados.
 *
 * Uma tentativa que termina com a abertura aberta NÃO condena o resto do texto:
 * recomeça na abertura seguinte. Sem isso, uma abertura solta na prosa (coisa
 * que modelos fazem ao explicar o formato — "Use the opening { marker ...") fazia
 * a contagem morrer no fim do texto e `parseJsonResponse` falhava com "JSON
 * truncado" mesmo com o objeto íntegro logo depois. `docs/providers.md` §Parsing
 * de JSON promete cortar a prosa, não exigir que ela seja balanceada.
 */
const scanCandidates = (input: string, respectStrings: boolean): JsonCandidates => {
	const candidates: string[] = [];
	let truncated = false;
	let cursor = 0;

	while (cursor < input.length) {
		const attempt = scanFrom(input, cursor, respectStrings);

		if (attempt.kind === 'none') {
			break;
		}

		if (attempt.kind === 'balanced') {
			candidates.push(attempt.candidate);
			cursor = attempt.end;
			continue;
		}

		if (attempt.kind === 'rejected') {
			cursor = attempt.resumeAt;
			continue;
		}

		// Tentativa abandonada: algum trecho abriu e o texto acabou antes de fechar.
		// Guarda o sinal de truncamento, mas recomeça na abertura seguinte — pode ser
		// o JSON de verdade.
		truncated = true;
		cursor = attempt.start + 1;
	}

	return { candidates, truncated };
};

/**
 * Ordena por camadas de contenção: candidatos que contêm outros vêm antes dos
 * contidos, preservando a ordem original dentro de cada camada.
 *
 * Com uma aspa ímpar na prosa, a varredura que respeita strings começa com o
 * estado invertido e às vezes fecha um trecho ANINHADO dentro do objeto real
 * (que a varredura crua enxerga inteiro). O fragmento também é JSON válido;
 * tentá-lo antes do objeto externo devolvia o pedaço em silêncio — corrupção de
 * dados, não recuperação.
 */
const outermostFirst = (candidates: string[]): string[] => {
	const pending = [...candidates];
	const ordered: string[] = [];

	while (pending.length > 0) {
		const layer = pending.filter(
			(candidate) => !pending.some((other) => other !== candidate && other.includes(candidate))
		);
		// Strings distintas não podem se conter mutuamente; se algo inesperado
		// acontecer, o resto entra na ordem original em vez de se perder.
		const current = layer.length > 0 ? layer : pending;

		ordered.push(...current);
		for (const candidate of current) {
			pending.splice(pending.indexOf(candidate), 1);
		}
	}

	return ordered;
};

/**
 * Junta os candidatos do scanner que respeita strings com os do scanner cru,
 * sem repetir. A ordem importa: primeiro os trechos que contêm outros (o objeto
 * externo nunca perde para um fragmento interno) e, dentro de cada camada, os
 * do modo correto antes dos da varredura crua — então um JSON legítimo como
 * `{"a":"}"}` continua ganhando.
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

	const ordered = outermostFirst(candidates);

	// Só é truncamento quando NENHUM dos dois scanners fechou coisa alguma.
	return { candidates: ordered, truncated: ordered.length === 0 && (strict.truncated || loose.truncated) };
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
export const parseJsonResponse = <T = unknown>(raw: string | null | undefined, options: JsonParseOptions = {}): T => {
	if (raw === null || raw === undefined || raw.trim() === '') {
		return fail('resposta vazia do modelo', options);
	}

	const unfenced = stripCodeFences(raw);
	const { candidates, truncated } = collectJsonCandidates(unfenced);

	if (truncated) {
		return fail(
			'JSON truncado: o objeto abriu mas nunca fechou (provável corte por limite de tokens)',
			options,
			unfenced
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
	options: JsonParseOptions = {}
): T | null => {
	try {
		return parseJsonResponse<T>(raw, options);
	} catch {
		return null;
	}
};
