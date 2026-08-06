/**
 * @fileoverview Saneamento e recorte do histórico de mensagens.
 *
 * Duas responsabilidades, deliberadamente juntas porque compartilham a mesma
 * definição de "mensagem que conta":
 *
 *   1. `sanitizeMessages` — o filtro que `services/db.ts` roda ANTES de gravar.
 *      Descarta duplicatas por id, descarta mensagens efêmeras (S4) e renumera
 *      `pageNumber`.
 *   2. `getNarrativeWindow` / `formatNarrativeWindow` — a Camada A de S5: a janela
 *      curta que entra no prompt, formatada como `Nome: texto` em vez de JSON.
 *
 * @module utils/messages
 */

import { ChatMessage, MessageType } from '../types';

/**
 * S5/B3 — janela narrativa do Mestre. Era 100.
 *
 * A janela de 100 mensagens ao mesmo tempo esquecia (uma promessa do turno 5 sumia
 * no turno 40) e desperdiçava (cada mensagem carregava `id`, `gameId`, `timestamp`
 * e `pageNumber` em volta do único campo que importa). Quem passa a cobrir o longo
 * prazo é o índice de memória episódica (`services/memory`); esta janela cobre só
 * "o que acabou de acontecer", que é o que ela sempre fez bem.
 */
export const DEFAULT_RECENT_MESSAGES = 12;

/**
 * Janela das tarefas laterais — opções de ação, análise de ação livre e
 * classificação de texto. Elas só precisam saber o que está na mesa AGORA.
 */
export const SIDE_TASK_RECENT_MESSAGES = 6;

/**
 * Quantas linhas `SYSTEM` acompanham a janela, FORA do orçamento narrativo.
 *
 * Este número existe por um motivo específico: com a janela em 12, cada linha
 * `SYSTEM` que S5/S6 emitem ("Promessa cumprida", "Bram passou a confiar em você")
 * roubaria um dos 12 slots de ficção — os sistemas novos apagariam a narrativa que
 * eles existem para enriquecer. Aqui as duas coisas têm orçamentos separados.
 */
export const DEFAULT_SYSTEM_NOTICES = 2;

/** Mensagens que nunca são persistidas nem entram em contexto (S4). */
const isEphemeral = (msg: ChatMessage): boolean => msg.ephemeral === true;

/** Mensagem de ficção: narração ou diálogo. `SYSTEM` é aviso de mecânica, não ficção. */
const isNarrative = (msg: ChatMessage): boolean => msg.type !== MessageType.SYSTEM;

export interface SanitizeOptions {
	/**
	 * Mantém as mensagens `ephemeral` no resultado. Use APENAS no caminho de
	 * exibição: a fala do mundo numa recusa (S4) precisa aparecer na tela antes de
	 * ser jogada fora. O caminho de persistência (`services/db.ts`) nunca passa
	 * esta opção — é ela que garante que a recusa não entra no banco.
	 */
	keepEphemeral?: boolean;
}

/**
 * Sanitizes a message array by removing duplicate IDs while preserving order.
 *
 * Também descarta as mensagens `ephemeral` (S4): a fala do mundo numa recusa é
 * mostrada e jogada fora, para que tentativas recusadas não poluam a história nem
 * a numeração de páginas. O descarte acontece ANTES da renumeração, senão a
 * mensagem efêmera deixaria um buraco em `pageNumber`.
 */
export function sanitizeMessages(messages: ChatMessage[], options: SanitizeOptions = {}): ChatMessage[] {
	if (!Array.isArray(messages) || messages.length === 0) {
		return [];
	}

	const seenIds = new Set<string>();
	const sanitized: ChatMessage[] = [];

	for (const msg of messages) {
		if (!msg) continue;
		if (isEphemeral(msg) && !options.keepEphemeral) continue;

		const { id } = msg;
		if (id && seenIds.has(id)) {
			continue;
		}

		if (id) {
			seenIds.add(id);
		}
		sanitized.push(msg);
	}

	const ordered = sanitized.sort((a, b) => {
		if (typeof a.pageNumber === 'number' && typeof b.pageNumber === 'number') {
			if (a.pageNumber !== b.pageNumber) {
				return a.pageNumber - b.pageNumber;
			}
		}

		if (a.timestamp !== b.timestamp) {
			return a.timestamp - b.timestamp;
		}

		return a.id.localeCompare(b.id);
	});

	return ordered.map((msg, index) => {
		const targetPage = index + 1;
		if (msg.pageNumber === targetPage) {
			return msg;
		}
		return {
			...msg,
			pageNumber: targetPage,
		};
	});
}

/**
 * A janela de contexto recortada, com os dois orçamentos separados.
 */
export interface NarrativeWindow {
	/** Até `limit` mensagens de ficção (NARRATION/DIALOGUE), da mais velha à mais nova. */
	narrative: ChatMessage[];
	/** Até `noticeLimit` avisos `SYSTEM` recentes. NÃO consomem slot de `narrative`. */
	notices: ChatMessage[];
	/** `narrative` + `notices` remesclados em ordem cronológica. É o que vai no prompt. */
	ordered: ChatMessage[];
}

/**
 * Recorta a Camada A de S5.
 *
 * O defeito que esta função resolve: `messages.slice(-limit)` não filtra por tipo.
 * Com 100 slots isso era invisível; com 12, três linhas `SYSTEM` seguidas apagam
 * um quarto da ficção que o Mestre usa para não repetir a si mesmo. Aqui a ficção
 * tem `limit` slots garantidos e os avisos têm `noticeLimit` próprios.
 *
 * Um aviso só entra se for pelo menos tão recente quanto a mensagem mais velha da
 * janela narrativa — um "Promessa cumprida" de 60 turnos atrás não é notícia.
 *
 * @param messages - Histórico completo, em ordem cronológica.
 * @param limit - Orçamento de mensagens de ficção. Padrão `DEFAULT_RECENT_MESSAGES`.
 * @param noticeLimit - Orçamento de avisos `SYSTEM`. Padrão `DEFAULT_SYSTEM_NOTICES`.
 */
export function getNarrativeWindow(
	messages: ChatMessage[],
	limit: number = DEFAULT_RECENT_MESSAGES,
	noticeLimit: number = DEFAULT_SYSTEM_NOTICES
): NarrativeWindow {
	const empty: NarrativeWindow = { narrative: [], notices: [], ordered: [] };
	if (!Array.isArray(messages) || messages.length === 0) {
		return empty;
	}

	const usable = messages.filter((msg) => msg && !isEphemeral(msg));
	if (usable.length === 0) {
		return empty;
	}

	const narrativeBudget = Math.max(0, Math.floor(limit));
	const noticeBudget = Math.max(0, Math.floor(noticeLimit));

	const allNarrative = usable.filter(isNarrative);
	const narrative = narrativeBudget > 0 ? allNarrative.slice(-narrativeBudget) : [];

	// Índice a partir do qual um aviso ainda é "recente". Sem janela narrativa,
	// todo o histórico é elegível e só o teto de avisos limita.
	const floorIndex = narrative.length > 0 ? usable.indexOf(narrative[0]) : 0;

	const notices =
		noticeBudget > 0
			? usable.filter((msg, index) => index >= floorIndex && !isNarrative(msg)).slice(-noticeBudget)
			: [];

	const selected = new Set<ChatMessage>([...narrative, ...notices]);
	const ordered = usable.filter((msg) => selected.has(msg));

	return { narrative, notices, ordered };
}

/** Resolve o nome exibido de um remetente. `senderId` é 'GM', 'SYSTEM' ou um characterId. */
export type SenderNameResolver = (message: ChatMessage) => string;

/**
 * Constrói um resolvedor de nomes a partir do mapa de personagens do jogo.
 *
 * @param characters - `GameState.characters` (ou qualquer mapa id → { name }).
 * @param narratorLabel - Rótulo do Mestre. Padrão `'Narrator'`.
 * @param systemLabel - Rótulo dos avisos de mecânica. Padrão `'System'`.
 */
export function createSenderNameResolver(
	characters: Record<string, { name?: string }> | undefined,
	narratorLabel = 'Narrator',
	systemLabel = 'System'
): SenderNameResolver {
	return (message: ChatMessage): string => {
		if (message.type === MessageType.SYSTEM) return systemLabel;
		const named = characters?.[message.senderId]?.name;
		if (named) return named;
		if (message.senderId === 'GM' || message.senderId === 'SYSTEM') return narratorLabel;
		return message.senderId || narratorLabel;
	};
}

/** Achata quebras de linha para garantir UMA linha por mensagem no prompt. */
const flatten = (text: string): string => (text || '').replace(/\s*\n+\s*/g, ' ').trim();

/**
 * Formata mensagens como `Nome: texto`, uma por linha.
 *
 * Substitui o `JSON.stringify` do histórico. Uma mensagem de ~20 palavras sai de
 * ~150 tokens de JSON (com `id`, `gameId`, `timestamp`, `pageNumber`, `senderId`,
 * `type`, `voiceTone` em volta) para ~30 tokens de linha — 40-60% do custo do
 * bloco de histórico era lixo estrutural.
 *
 * @param messages - Mensagens já recortadas, em ordem cronológica.
 * @param resolveName - Resolvedor de nomes; use `createSenderNameResolver`.
 */
export function formatMessagesForPrompt(messages: ChatMessage[], resolveName: SenderNameResolver): string {
	if (!Array.isArray(messages) || messages.length === 0) {
		return '';
	}

	return messages
		.map((msg) => `${resolveName(msg)}: ${flatten(msg.text)}`)
		.filter((line) => !line.endsWith(': '))
		.join('\n');
}

/**
 * Atalho: recorta e formata numa chamada só. É o que o call site do prompt do
 * Mestre precisa no lugar do `JSON.stringify(getRecentMessagesForPrompt(...))`.
 *
 * @param messages - Histórico completo.
 * @param characters - `GameState.characters`.
 * @param limit - Orçamento narrativo. Padrão `DEFAULT_RECENT_MESSAGES`.
 */
export function formatRecentMessagesForPrompt(
	messages: ChatMessage[],
	characters: Record<string, { name?: string }> | undefined,
	limit: number = DEFAULT_RECENT_MESSAGES
): string {
	const window = getNarrativeWindow(messages, limit);
	return formatMessagesForPrompt(window.ordered, createSenderNameResolver(characters));
}
