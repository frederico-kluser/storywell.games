/**
 * S3 — o degrau vira número, e os tetos do turno são cobrados.
 *
 * Dois buracos que este arquivo tranca, e a razão de cada um:
 *
 * 1. A onda de prompts tirou `goodChance`/`badChance` da saída do modelo. Sem a
 *    derivação a partir de `rung`, TODA opção de ação sai 0% / 0% — o jogador
 *    recebe cinco botões sem risco e sem prêmio. O teste `zera nada` abaixo é
 *    exatamente esse cenário.
 *
 * 2. Nenhum teto é imposto pelo provedor: `utils/ai.ts` manda só `json_object`
 *    e o schema nunca vira `response_format`. Os `Máximo 3` / `Máximo 2 por
 *    turno` de `types.ts` são texto até alguém cortar — e quem corta é
 *    `transformRawResponse`.
 */

jest.mock('../../utils/ai', () => ({
	queryLLM: jest.fn(),
	validateOpenAIKey: jest.fn().mockResolvedValue(true),
	transcribeAudioWithWhisper: jest.fn().mockResolvedValue(''),
	generateImage: jest.fn().mockResolvedValue(undefined),
	generateSpeechWithTTS: jest.fn().mockResolvedValue(undefined),
	getImageGenerationPreset: jest.fn().mockReturnValue({ imageSize: '1024x1024', quality: 'medium' }),
	applyImagePresetToBase64: jest.fn().mockImplementation((image: string) => Promise.resolve(image)),
	LLMMessage: jest.fn(),
}));

import { queryLLM } from '../../utils/ai';
import { assessDifficulty, chancesForRung, clampChances, findStat } from '../../services/ai/difficulty';
import { TURN_CAPS, transformRawResponse } from '../../services/ai/responseTransform';
import { analyzeCustomAction, generateActionOptions, generateGameTurn } from '../../services/ai/openaiClient';
import { MessageType } from '../../types';
import type { ActionOutcome, DifficultyRung, GameState } from '../../types';

const gameState = (overrides: Record<string, unknown> = {}): GameState =>
	({
		id: 'game-1',
		title: 'Aethoria',
		turnCount: 3,
		lastPlayed: Date.now(),
		config: { universeName: 'Aethoria', universeType: 'original', language: 'pt', combatStyle: 'descriptive' },
		characters: {
			'player-1': {
				id: 'player-1',
				name: 'Rhea',
				description: 'uma batedora',
				isPlayer: true,
				locationId: 'loc-1',
				stats: { hp: 100, maxHp: 100, gold: 10 },
				inventory: [],
				relationships: {},
				state: 'idle',
			},
		},
		locations: { 'loc-1': { id: 'loc-1', name: 'Vilarejo', description: 'um vilarejo', connectedLocationIds: [] } },
		messages: [],
		events: [],
		playerCharacterId: 'player-1',
		currentLocationId: 'loc-1',
		...overrides,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	}) as any;

describe('S3 — a escada de dificuldade', () => {
	/**
	 * A tabela de `docs/game-mechanics-spec.md` §S3.2, escrita à mão. Comparar
	 * contra a constante que se quer afirmar seria tautologia.
	 */
	it('converte cada degrau exatamente como a tabela de S3.2 manda', () => {
		const table: Array<[DifficultyRung, number, number]> = [
			[1, 5, 25],
			[2, 10, 20],
			[3, 20, 15],
			[4, 30, 12],
			[5, 40, 10],
			[6, 50, 8],
		];

		for (const [rung, badChance, goodChance] of table) {
			expect({ rung, ...chancesForRung(rung) }).toEqual({ rung, badChance, goodChance });
		}
	});

	it('degrau 0 não tem chance nenhuma porque não sorteia', () => {
		expect(chancesForRung(0)).toEqual({ badChance: 0, goodChance: 0 });
	});

	/**
	 * O teto duro. `b + g <= 80` é identicamente `n >= 20`, e a banda neutra é o
	 * miolo do jogo: uma opção com 5% de miolo não tem meio-termo a narrar.
	 */
	it('nunca deixa a banda neutra cair abaixo de 20%', () => {
		for (let rung = 1; rung <= 6; rung++) {
			const { badChance, goodChance } = chancesForRung(rung as DifficultyRung);
			expect(badChance + goodChance).toBeLessThanOrEqual(80);
			expect(badChance).toBeLessThanOrEqual(50);
			expect(goodChance).toBeLessThanOrEqual(50);
		}
	});

	/** O excesso sai do `badChance` primeiro. Punir sem compensar é o erro. */
	it('tira o excesso do badChance, nunca do goodChance', () => {
		expect(clampChances(50, 45)).toEqual({ badChance: 35, goodChance: 45 });
		expect(clampChances(40, 50)).toEqual({ badChance: 30, goodChance: 50 });
		expect(clampChances(20, 30)).toEqual({ badChance: 20, goodChance: 30 });
	});

	it('clampa cada valor em [0, 50] antes de olhar a soma', () => {
		expect(clampChances(90, 90)).toEqual({ badChance: 30, goodChance: 50 });
		expect(clampChances(-10, -10)).toEqual({ badChance: 0, goodChance: 0 });
	});

	/**
	 * `CharacterStats` é um saco de chaves que o próprio modelo inventou. Exigir
	 * `strength` não funciona; a busca ignora caixa e acento, e não achar não é
	 * erro.
	 */
	describe('busca tolerante de atributo', () => {
		const stats = { hp: 10, maxHp: 10, gold: 0, Força: 70, furtividade: 20 };

		it('acha ignorando caixa e acento', () => {
			expect(findStat(stats, 'forca')).toBe(70);
			expect(findStat(stats, 'FORÇA')).toBe(70);
			expect(findStat(stats, 'furtividade')).toBe(20);
		});

		it('não achar devolve undefined, e não erro', () => {
			expect(findStat(stats, 'carisma')).toBeUndefined();
			expect(findStat(undefined, 'forca')).toBeUndefined();
			expect(findStat(stats, undefined)).toBeUndefined();
		});
	});

	describe('passos de ajuste', () => {
		it('atributo alto facilita um degrau', () => {
			const state = gameState();
			state.characters['player-1'].stats = { hp: 100, maxHp: 100, gold: 0, força: 80 };

			const assessment = assessDifficulty({ rung: 3, statKey: 'forca' }, state);

			expect(assessment.finalRung).toBe(2);
			expect(assessment.modifiers).toHaveLength(1);
			expect(assessment.modifiers[0].steps).toBe(-1);
			expect({ bad: assessment.badChance, good: assessment.goodChance }).toEqual({ bad: 10, good: 20 });
		});

		it('atributo baixo dificulta um degrau', () => {
			const state = gameState();
			state.characters['player-1'].stats = { hp: 100, maxHp: 100, gold: 0, força: 10 };

			const assessment = assessDifficulty({ rung: 3, statKey: 'forca' }, state);

			expect(assessment.finalRung).toBe(4);
			expect(assessment.modifiers[0].steps).toBe(1);
		});

		it('ferido a 25% ou menos dificulta um degrau', () => {
			const state = gameState();
			state.characters['player-1'].stats = { hp: 20, maxHp: 100, gold: 0 };

			const assessment = assessDifficulty({ rung: 2 }, state);

			expect(assessment.finalRung).toBe(3);
			expect(assessment.modifiers.map((m) => m.source)).toEqual(['health']);
		});

		it('trava o líquido em [-2, +2] e o degrau em [0, 6]', () => {
			const state = gameState();
			state.characters['player-1'].stats = { hp: 10, maxHp: 100, gold: 0, força: 10 };

			// Dois passos de dificultação partindo do degrau 6: não passa de 6.
			expect(assessDifficulty({ rung: 6, statKey: 'forca' }, state).finalRung).toBe(6);
			// E partindo do 1, chega no 3 — dois passos, não mais.
			expect(assessDifficulty({ rung: 1, statKey: 'forca' }, state).finalRung).toBe(3);
		});

		it('não achar o atributo não gera passo nenhum e não quebra', () => {
			const assessment = assessDifficulty({ rung: 3, statKey: 'inexistente' }, gameState());

			expect(assessment.modifiers).toEqual([]);
			expect(assessment.finalRung).toBe(3);
		});

		/**
		 * A prova de que a regra NÃO está mais duplicada aqui. Este passo — relógio
		 * visível a 75% ou mais — nunca existiu na cópia provisória de
		 * `services/ai/difficulty.ts`: ele é uma das dez linhas de S3.2 e mora no
		 * motor canônico. Ele só passa a valer porque o adaptador entrega
		 * `gameState.scene.clocks` para `deriveDifficulty`.
		 */
		it('relógio visível sob pressão dificulta um degrau, pela tabela do motor', () => {
			const state = gameState({
				scene: { clocks: [{ id: 'c-1', name: 'a patrulha volta', segments: 4, filled: 3, hidden: false }] },
			});

			const assessment = assessDifficulty({ rung: 2 }, state);

			expect(assessment.modifiers.map((m) => m.source)).toEqual(['clock']);
			expect(assessment.finalRung).toBe(3);
		});

		/** Relógio OCULTO não é pressão: o jogador não sabe que ele existe. */
		it('relógio oculto não dificulta nada', () => {
			const state = gameState({
				scene: { clocks: [{ id: 'c-1', name: 'o veneno age', segments: 4, filled: 4, hidden: true }] },
			});

			expect(assessDifficulty({ rung: 2 }, state).modifiers).toEqual([]);
		});
	});
});

describe('generateActionOptions — o MOTOR escreve as duas chances', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockReset();
	});

	const optionsWithRungs = (rungs: number[]) =>
		JSON.stringify({
			options: rungs.map((rung, index) => ({
				text: `opção ${index}`,
				intent: 'PRESS',
				risks: 'o guarda percebe',
				costs: 'nada',
				rung,
				goodHint: 'bom',
				badHint: 'ruim',
			})),
		});

	/**
	 * O cenário exato que a onda de prompts abriu: o modelo devolve `rung` e
	 * NENHUMA porcentagem. Sem a derivação, `opt.goodChance || 0` zerava tudo.
	 */
	it('zera nada quando o modelo devolve rung e nenhuma porcentagem', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({ text: optionsWithRungs([1, 2, 3, 4, 5]) });

		const options = await generateActionOptions('sk', gameState(), 'pt');

		expect(options).toHaveLength(5);
		expect(options.map((o) => ({ bad: o.badChance, good: o.goodChance }))).toEqual([
			{ bad: 5, good: 25 },
			{ bad: 10, good: 20 },
			{ bad: 20, good: 15 },
			{ bad: 30, good: 12 },
			{ bad: 40, good: 10 },
		]);
		for (const option of options) {
			expect(option.goodChance + option.badChance).toBeGreaterThan(0);
		}
	});

	it('grava a avaliação inteira na opção, para a UI mostrar o degrau', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({ text: optionsWithRungs([3, 3, 3, 3, 3]) });

		const [option] = await generateActionOptions('sk', gameState(), 'pt');

		expect(option.difficulty).toEqual({
			rung: 3,
			finalRung: 3,
			reason: '',
			statKey: undefined,
			modifiers: [],
			goodChance: 15,
			badChance: 20,
		});
		expect(option.intent).toBe('PRESS');
		expect(option.risks).toBe('o guarda percebe');
	});

	/**
	 * Enquanto a onda de prompts não estiver mesclada, o modelo ainda devolve os
	 * dois números e nenhum `rung`. Nada pode quebrar nesse meio-tempo.
	 */
	it('preserva os números do modelo enquanto ele ainda os mandar', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({
			text: JSON.stringify({
				options: Array.from({ length: 5 }, (_, index) => ({
					text: `antigo ${index}`,
					goodChance: 22,
					badChance: 11,
					goodHint: 'bom',
					badHint: 'ruim',
				})),
			}),
		});

		const options = await generateActionOptions('sk', gameState(), 'pt');

		expect(options[0].goodChance).toBe(22);
		expect(options[0].badChance).toBe(11);
		expect(options[0].difficulty).toBeUndefined();
	});

	it('trunca em 5 opções mesmo se o modelo mandar mais', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({ text: optionsWithRungs([1, 2, 3, 4, 5, 6, 1, 2]) });

		expect(await generateActionOptions('sk', gameState(), 'pt')).toHaveLength(5);
	});
});

describe('analyzeCustomAction — veredito de S4 e degrau de S3', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockReset();
	});

	it('deriva as chances do rung, e usa reasoning como a razão do degrau', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({
			text: JSON.stringify({
				ruling: { verdict: 'allow' },
				rung: 4,
				reasoning: 'a parede é lisa e alta',
				goodHint: 'chega ao telhado',
				badHint: 'cai e faz barulho',
			}),
		});

		const result = await analyzeCustomAction('sk', 'escalo o muro', gameState(), 'pt');

		expect({ bad: result.badChance, good: result.goodChance }).toEqual({ bad: 30, good: 12 });
		expect(result.reasoning).toBe('a parede é lisa e alta');
		expect(result.rung).toBe(4);
		expect(result.finalRung).toBe(4);
		expect(result.ruling?.verdict).toBe('allow');
	});

	/** Recusa não sorteia — logo não tem chance nenhuma a mostrar. */
	it('recusa não devolve chance nenhuma, e carrega a porta lateral', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({
			text: JSON.stringify({
				ruling: {
					verdict: 'refuse',
					reason: 'not_in_world',
					inFiction: 'Não existe magia aqui.',
					sideDoor: 'subornar o guarda',
				},
				rung: 5,
				reasoning: 'magia não existe neste universo',
			}),
		});

		const result = await analyzeCustomAction('sk', 'lanço uma bola de fogo', gameState(), 'pt');

		expect({ bad: result.badChance, good: result.goodChance }).toEqual({ bad: 0, good: 0 });
		expect(result.ruling).toEqual({
			verdict: 'refuse',
			reason: 'not_in_world',
			inFiction: 'Não existe magia aqui.',
			sideDoor: 'subornar o guarda',
		});
	});

	it('sem rung, os números do modelo valem, só re-clampados', async () => {
		(queryLLM as jest.Mock).mockResolvedValue({
			text: JSON.stringify({ goodChance: 60, badChance: 60, goodHint: 'g', badHint: 'b', reasoning: 'r' }),
		});

		const result = await analyzeCustomAction('sk', 'ação antiga', gameState(), 'pt');

		expect({ bad: result.badChance, good: result.goodChance }).toEqual({ bad: 30, good: 50 });
	});
});

describe('tetos do turno — o provedor não impõe nenhum', () => {
	const many = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));

	it('trunca messages em 3', () => {
		const result = transformRawResponse({
			messages: many(9, (i) => ({ type: 'narration', text: `linha ${i}` })),
		});

		expect(result.messages).toHaveLength(TURN_CAPS.messages);
		expect(result.messages[0].text).toBe('linha 0');
	});

	it('trunca socialUpdates em 3 e memories em 2', () => {
		const result = transformRawResponse({
			messages: [],
			socialUpdates: many(7, (i) => ({ characterId: `npc-${i}` })),
			memories: many(9, (i) => ({ summary: `memória ${i}`, keywords: many(20, (k) => `k${k}`) })),
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any);

		expect(result.socialUpdates).toHaveLength(TURN_CAPS.socialUpdates);
		expect(result.memories).toHaveLength(TURN_CAPS.memories);
		expect(result.memories![0].keywords).toHaveLength(TURN_CAPS.keywords);
	});

	/** Dois tetos ao mesmo tempo: 4 no turno E 2 por vínculo. */
	it('trunca bondEvents em 4 no turno e 2 por vínculo', () => {
		const result = transformRawResponse({
			messages: [],
			bondEvents: [
				...many(5, () => ({ targetId: 'npc-a', kind: 'kept_word' })),
				...many(5, () => ({ targetId: 'npc-b', kind: 'kept_word' })),
				...many(5, () => ({ targetId: 'npc-c', kind: 'kept_word' })),
			],
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any);

		expect(result.bondEvents).toHaveLength(TURN_CAPS.bondEvents);
		const perTarget = result.bondEvents!.reduce<Record<string, number>>((acc, event) => {
			acc[event.targetId] = (acc[event.targetId] ?? 0) + 1;
			return acc;
		}, {});
		expect(Object.values(perTarget).every((count) => count <= TURN_CAPS.bondEventsPerTarget)).toBe(true);
	});

	it('trunca witnessIds em 3 e playerChanges em 2', () => {
		const result = transformRawResponse({
			messages: [],
			bondEvents: [{ targetId: 'npc-a', kind: 'kept_word', witnessIds: many(8, (i) => `w${i}`) }],
			locationUpdate: { playerChanges: many(6, (i) => `marca ${i}`) },
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any);

		expect(result.bondEvents![0].witnessIds).toHaveLength(TURN_CAPS.witnessIds);
		expect(result.locationUpdate!.playerChanges).toHaveLength(TURN_CAPS.playerChanges);
	});

	it('clampa o delta de relógio em [-1, 3]', () => {
		const result = transformRawResponse({
			messages: [],
			clockUpdates: [
				{ id: 'c1', delta: 99 },
				{ id: 'c2', delta: -7 },
				{ id: 'c3', delta: 2 },
			],
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any);

		expect(result.clockUpdates!.map((c) => c.delta)).toEqual([3, -1, 2]);
	});

	it('não mexe no que já está dentro do teto', () => {
		const result = transformRawResponse({
			messages: [{ type: 'narration', text: 'só uma' }],
			memories: [{ summary: 'uma', keywords: ['a', 'b'] }],
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
		} as any);

		expect(result.messages).toHaveLength(1);
		expect(result.memories).toHaveLength(1);
		expect(result.memories![0].keywords).toEqual(['a', 'b']);
	});
});

/**
 * O que `generateGameTurn` de fato manda ao provedor. Duas coisas que a
 * integração com `onda2-memory-persistence` e `onda2-prompts-rewrite` destravou:
 * o histórico deixou de ir como JSON, e o desfecho já resolvido pelo motor tem
 * por onde chegar ao bloco `<resolution>`.
 */
describe('generateGameTurn — o que sai no prompt', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockReset();
		(queryLLM as jest.Mock).mockResolvedValue({ text: JSON.stringify({ messages: [] }) });
	});

	const stateWithHistory = () =>
		gameState({
			messages: [
				{
					id: 'm-1',
					gameId: 'game-1',
					senderId: 'GM',
					text: 'A neblina desce\nsobre o vilarejo.',
					type: MessageType.NARRATION,
					timestamp: 1,
					pageNumber: 1,
				},
				{
					id: 'm-2',
					gameId: 'game-1',
					senderId: 'player-1',
					text: 'Puxo o capuz.',
					type: MessageType.DIALOGUE,
					timestamp: 2,
					pageNumber: 1,
				},
			],
		});

	/** O bloco de histórico. Ver `formatRecentMessagesForPrompt` em `utils/messages.ts`. */
	const sentMessages = (): Array<{ role: string; content: string }> => (queryLLM as jest.Mock).mock.calls[0][1];

	const historyBlock = (): string => sentMessages().find((m) => m.content.startsWith('History (Context)'))!.content;

	const systemPrompt = (): string => sentMessages().find((m) => m.role === 'system')!.content;

	/**
	 * `JSON.stringify` mandava `id`, `gameId`, `timestamp`, `pageNumber`,
	 * `senderId`, `type` e `voiceTone` em volta de cada fala. 40-60% do bloco era
	 * estrutura que o modelo não usa para narrar.
	 */
	it('manda o histórico como `Nome: fala`, sem o invólucro do JSON', async () => {
		await generateGameTurn('sk', 'olho ao redor', stateWithHistory(), 'pt');

		const history = historyBlock();
		expect(history).toContain('Narrator: A neblina desce sobre o vilarejo.');
		expect(history).toContain('Rhea: Puxo o capuz.');
		expect(history).not.toContain('pageNumber');
		expect(history).not.toContain('"senderId"');
		expect(history).not.toContain('game-1');
	});

	/** Sem `outcome`, o prompt cai na banda do meio — o caso normal, não um buraco. */
	it('sem desfecho resolvido, o bloco de resolução fica em middle_band', async () => {
		await generateGameTurn('sk', 'olho ao redor', stateWithHistory(), 'pt');

		expect(systemPrompt()).toContain('<outcome_degree>middle_band</outcome_degree>');
	});

	/**
	 * A ponte para o motor: quando `resolveAction` já decidiu, o grau, a posição e
	 * o efeito viajam como FATO até `buildGameMasterPrompt`.
	 */
	it('encaminha o desfecho do motor para o bloco de resolução', async () => {
		const outcome: ActionOutcome = {
			degree: 'success_at_cost',
			position: 'desperate',
			effect: 'great',
			cost: 'a corda arrebenta',
		};

		await generateGameTurn('sk', 'salto o abismo', stateWithHistory(), 'pt', undefined, true, outcome);

		const prompt = systemPrompt();
		expect(prompt).toContain('<outcome_degree>success_at_cost</outcome_degree>');
		expect(prompt).toContain('<position>desperate</position>');
		expect(prompt).toContain('<effect>great</effect>');
		expect(prompt).toContain('<cost_hint>a corda arrebenta</cost_hint>');
		expect(prompt).not.toContain('middle_band');
	});
});
