/**
 * B3/S5 — a janela narrativa caiu de 100 para 12, e S4 trouxe mensagens efêmeras.
 *
 * O risco que este arquivo cobre: com 12 slots, cada linha `SYSTEM` que S5 e S6
 * emitem ("Promessa cumprida", "Bram passou a confiar em você") roubaria um slot
 * de ficção se a janela continuasse sendo um `slice(-limit)` cego.
 */

import { ChatMessage, MessageType } from '../../types';
import {
	DEFAULT_RECENT_MESSAGES,
	DEFAULT_SYSTEM_NOTICES,
	SIDE_TASK_RECENT_MESSAGES,
	createSenderNameResolver,
	formatMessagesForPrompt,
	formatRecentMessagesForPrompt,
	getNarrativeWindow,
	sanitizeMessages,
} from '../../utils/messages';

let clock = 0;
const message = (overrides: Partial<ChatMessage> & { id: string }): ChatMessage => ({
	gameId: 'g1',
	senderId: 'GM',
	text: 'texto',
	type: MessageType.NARRATION,
	timestamp: ++clock,
	pageNumber: clock,
	...overrides,
});

beforeEach(() => {
	clock = 0;
});

describe('B3 — os números da janela', () => {
	it('a janela do Mestre é 12, não 100', () => {
		expect(DEFAULT_RECENT_MESSAGES).toBe(12);
	});

	it('as tarefas laterais usam 6', () => {
		expect(SIDE_TASK_RECENT_MESSAGES).toBe(6);
	});
});

describe('S4 — mensagens efêmeras nunca são persistidas', () => {
	it('sanitizeMessages descarta ephemeral', () => {
		const result = sanitizeMessages([
			message({ id: 'a' }),
			message({ id: 'b', ephemeral: true, type: MessageType.SYSTEM }),
			message({ id: 'c' }),
		]);

		expect(result.map((m) => m.id)).toEqual(['a', 'c']);
	});

	it('e a numeração de páginas não fica com buraco', () => {
		const result = sanitizeMessages([
			message({ id: 'a' }),
			message({ id: 'b', ephemeral: true }),
			message({ id: 'c' }),
		]);

		expect(result.map((m) => m.pageNumber)).toEqual([1, 2]);
	});

	it('o caminho de EXIBIÇÃO pode mantê-las, o de persistência nunca', () => {
		const history = [message({ id: 'a' }), message({ id: 'b', ephemeral: true }), message({ id: 'c' })];

		expect(sanitizeMessages(history, { keepEphemeral: true }).map((m) => m.id)).toEqual(['a', 'b', 'c']);
		expect(sanitizeMessages(history).map((m) => m.id)).toEqual(['a', 'c']);
	});

	it('as duplicatas continuam sendo removidas', () => {
		const result = sanitizeMessages([message({ id: 'a' }), message({ id: 'a' }), message({ id: 'b' })]);
		expect(result.map((m) => m.id)).toEqual(['a', 'b']);
	});

	it('a janela também ignora efêmeras', () => {
		const window = getNarrativeWindow([
			message({ id: 'a' }),
			message({ id: 'b', ephemeral: true }),
			message({ id: 'c' }),
		]);
		expect(window.ordered.map((m) => m.id)).toEqual(['a', 'c']);
	});
});

describe('S5 — as linhas SYSTEM não roubam slots dos 12', () => {
	/** 12 de ficção seguidas de 6 avisos de mecânica — o caso que quebra o slice cego. */
	const noisyHistory = (): ChatMessage[] => [
		...Array.from({ length: 12 }, (_, i) => message({ id: `n-${i}`, text: `narração ${i}` })),
		...Array.from({ length: 6 }, (_, i) =>
			message({ id: `s-${i}`, type: MessageType.SYSTEM, senderId: 'SYSTEM', text: `Promessa cumprida ${i}` })
		),
	];

	it('o slice cego perderia metade da ficção; a janela não perde nenhuma', () => {
		const history = noisyHistory();

		// O comportamento ANTIGO, para contraste — é isto que estava errado.
		const blindSlice = history.slice(-DEFAULT_RECENT_MESSAGES);
		expect(blindSlice.filter((m) => m.type !== MessageType.SYSTEM)).toHaveLength(6);

		const window = getNarrativeWindow(history);
		expect(window.narrative).toHaveLength(12);
		expect(window.narrative.every((m) => m.type !== MessageType.SYSTEM)).toBe(true);
	});

	it('os avisos têm orçamento próprio, e é pequeno', () => {
		const window = getNarrativeWindow(noisyHistory());
		expect(window.notices).toHaveLength(DEFAULT_SYSTEM_NOTICES);
		expect(window.notices.map((m) => m.id)).toEqual(['s-4', 's-5']);
	});

	it('o resultado sai em ordem cronológica, não agrupado por tipo', () => {
		const history = [message({ id: 'n-0' }), message({ id: 's-0', type: MessageType.SYSTEM }), message({ id: 'n-1' })];
		expect(getNarrativeWindow(history, 12).ordered.map((m) => m.id)).toEqual(['n-0', 's-0', 'n-1']);
	});

	it('um aviso antigo demais não entra: notícia velha não é notícia', () => {
		const history = [
			message({ id: 's-antigo', type: MessageType.SYSTEM }),
			...Array.from({ length: 12 }, (_, i) => message({ id: `n-${i}` })),
		];

		const window = getNarrativeWindow(history, 12);
		expect(window.narrative).toHaveLength(12);
		expect(window.notices).toEqual([]);
	});

	it('respeita um limite menor sem quebrar', () => {
		const history = Array.from({ length: 20 }, (_, i) => message({ id: `n-${i}` }));
		expect(getNarrativeWindow(history, SIDE_TASK_RECENT_MESSAGES).narrative).toHaveLength(6);
		expect(getNarrativeWindow([], 6).ordered).toEqual([]);
		expect(getNarrativeWindow(history, 0).ordered).toHaveLength(0);
	});
});

describe('S5 — formato `Nome: texto` no lugar do JSON.stringify', () => {
	const characters = {
		bram: { name: 'Bram' },
		'player-1': { name: 'Herói' },
	};

	it('uma linha por mensagem, com o nome resolvido', () => {
		const history = [
			message({ id: 'a', senderId: 'GM', text: 'A porta range.' }),
			message({ id: 'b', senderId: 'bram', type: MessageType.DIALOGUE, text: 'Traga a insígnia.' }),
			message({ id: 'c', senderId: 'SYSTEM', type: MessageType.SYSTEM, text: 'Promessa cumprida.' }),
		];

		expect(formatMessagesForPrompt(history, createSenderNameResolver(characters))).toBe(
			['Narrator: A porta range.', 'Bram: Traga a insígnia.', 'System: Promessa cumprida.'].join('\n')
		);
	});

	it('quebras de linha viram espaço — UMA linha por mensagem, sempre', () => {
		const history = [message({ id: 'a', text: 'Primeira frase.\n\n  Segunda frase.' })];
		expect(formatMessagesForPrompt(history, createSenderNameResolver({}))).toBe(
			'Narrator: Primeira frase. Segunda frase.'
		);
	});

	it('mensagens sem texto não viram linhas vazias', () => {
		const history = [message({ id: 'a', text: '' }), message({ id: 'b', text: 'ok' })];
		expect(formatMessagesForPrompt(history, createSenderNameResolver({}))).toBe('Narrator: ok');
	});

	it('o remetente desconhecido cai no id, não em undefined', () => {
		const history = [message({ id: 'a', senderId: 'npc-novo', type: MessageType.DIALOGUE })];
		expect(formatMessagesForPrompt(history, createSenderNameResolver({}))).toBe('npc-novo: texto');
	});

	it('formatRecentMessagesForPrompt recorta e formata de uma vez', () => {
		const history = Array.from({ length: 30 }, (_, i) =>
			message({ id: `n-${i}`, senderId: 'bram', type: MessageType.DIALOGUE, text: `fala ${i}` })
		);

		const rendered = formatRecentMessagesForPrompt(history, characters);
		const lines = rendered.split('\n');

		expect(lines).toHaveLength(DEFAULT_RECENT_MESSAGES);
		expect(lines[0]).toBe('Bram: fala 18');
		expect(lines[lines.length - 1]).toBe('Bram: fala 29');
	});

	it('T5.5 — medido: o bloco encolhe mais de 10x contra o JSON de 100 mensagens', () => {
		const history = Array.from({ length: 100 }, (_, i) =>
			message({
				id: `n-${i}`,
				senderId: 'bram',
				type: MessageType.DIALOGUE,
				text: 'Bram cruza a sala e encosta a mão no balcão, medindo você antes de falar.',
				voiceTone: 'neutral',
			})
		);

		const before = JSON.stringify(history).length;
		const after = formatRecentMessagesForPrompt(history, characters).length;

		expect(after).toBeLessThan(before / 10);
	});
});
