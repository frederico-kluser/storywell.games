import { resolveAction, toFateResult } from '../../services/ai/openaiClient';
import { ActionOption, GameState, OutcomeDegree } from '../../types';

// Mock OpenAI module
jest.mock('openai', () => {
	return {
		default: jest.fn().mockImplementation(() => ({
			chat: {
				completions: {
					create: jest.fn().mockResolvedValue({
						choices: [{ message: { content: '{"test": "response"}' } }],
					}),
				},
			},
			audio: {
				transcriptions: {
					create: jest.fn().mockResolvedValue({ text: 'transcribed text' }),
				},
				speech: {
					create: jest.fn().mockResolvedValue({
						arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
					}),
				},
			},
			images: {
				generate: jest.fn().mockResolvedValue({
					data: [{ url: 'https://example.com/image.png' }],
				}),
			},
		})),
	};
});

// Mock utils/ai
jest.mock('../../utils/ai', () => ({
	queryLLM: jest.fn().mockResolvedValue({ text: '{"messages": [], "stateUpdates": {"eventLog": "test"}}' }),
	validateOpenAIKey: jest.fn().mockResolvedValue(true),
	transcribeAudioWithWhisper: jest.fn().mockResolvedValue('transcribed text'),
	generateImage: jest.fn().mockResolvedValue('data:image/png;base64,test'),
	generateSpeechWithTTS: jest.fn().mockResolvedValue('base64audio'),
	getImageGenerationPreset: jest.fn().mockImplementation((preset: string) => {
		if (preset === 'locationBackground') {
			return {
				imageSize: '1024x1024',
				quality: 'medium',
				targetDimensions: { width: 768, height: 768 },
				description: 'test-background',
			};
		}
		return {
			imageSize: '1024x1024',
			quality: 'medium',
			targetDimensions: { width: 124, height: 124 },
			description: 'test-avatar',
		};
	}),
	applyImagePresetToBase64: jest.fn().mockImplementation((image: string) => Promise.resolve(image)),
	LLMMessage: jest.fn(),
}));

// Helper to create mock game state
const createMockGameState = (): GameState => ({
	id: 'test-game-id',
	title: 'Test Adventure',
	turnCount: 5,
	lastPlayed: Date.now(),
	config: {
		universeType: 'original',
		universeName: 'Fantasy World',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'en',
	},
	characters: {
		'player-1': {
			id: 'player-1',
			name: 'Hero',
			description: 'A brave warrior',
			isPlayer: true,
			locationId: 'loc-1',
			stats: { hp: 100 },
			inventory: ['sword'],
			relationships: {},
			state: 'idle',
		},
	},
	locations: {
		'loc-1': {
			id: 'loc-1',
			name: 'Town',
			description: 'A town',
			connectedLocationIds: [],
		},
	},
	messages: [],
	events: [],
	playerCharacterId: 'player-1',
	currentLocationId: 'loc-1',
});

describe('openaiClient', () => {
	/**
	 * `rollFate` devolvia bom/ruim/neutro; `resolveAction` devolve os seis graus
	 * de `OutcomeDegree` mais `position` e `effect`, que são OBRIGATÓRIOS.
	 *
	 * A ordem das faixas mudou de ruim → bom → resto para **ruim → meio → bom**.
	 * A distribuição marginal é a MESMA (`badChance`% de fracasso crítico,
	 * `goodChance`% de sucesso crítico — há um teste abaixo que mede isso), mas o
	 * grau que um sorteio específico produz é outro. Três testes morreram por
	 * causa disso e estão marcados um a um com o que afirmavam antes.
	 */
	describe('resolveAction', () => {
		// Use fixed seed for deterministic tests
		let mockRandom: jest.SpyInstance;

		beforeEach(() => {
			mockRandom = jest.spyOn(Math, 'random');
		});

		afterEach(() => {
			mockRandom.mockRestore();
		});

		/**
		 * A tabela de calibração de [GUIDELINES §3.2], copiada do documento com as
		 * faixas que ele publica. Se alguma conta mudar, é aqui que se vê primeiro,
		 * com o número do documento do lado.
		 *
		 * b = 15, g = 25, n = 60:
		 *   critical_failure  0-3    4%
		 *   failure_forward   4-14  11%
		 *   partial          15-41  27%
		 *   success_at_cost  42-74  33%
		 *   success          75-93  19%
		 *   critical_success 94-99   6%
		 */
		it('reproduces the calibration table published in the guidelines', () => {
			const option: ActionOption = { text: 'Calibration', goodChance: 25, badChance: 15 };

			const table: Array<[number, OutcomeDegree]> = [
				[0, 'critical_failure'],
				[3, 'critical_failure'],
				[4, 'failure_forward'],
				[14, 'failure_forward'],
				[15, 'partial'],
				[41, 'partial'],
				[42, 'success_at_cost'],
				[74, 'success_at_cost'],
				[75, 'success'],
				[93, 'success'],
				[94, 'critical_success'],
				[99, 'critical_success'],
			];

			for (const [roll, degree] of table) {
				mockRandom.mockReturnValue(roll / 100);
				expect({ roll, degree: resolveAction(option).degree }).toEqual({ roll, degree });
			}
		});

		it('should return critical_failure at the very bottom of the bad band', () => {
			mockRandom.mockReturnValue(0.01); // 1% — dentro de [0, 3)

			const option: ActionOption = {
				text: 'Open the chest',
				goodChance: 20,
				badChance: 10,
				goodHint: 'Find gold',
				badHint: 'Trigger trap',
			};

			const result = resolveAction(option);

			expect(result.degree).toBe('critical_failure');
			expect(result.cost).toBe('Trigger trap');
		});

		/**
		 * O resto da banda ruim — três quartos dela — é `failure_forward`: falha,
		 * mas a ficção anda. Antes isso era o mesmo `'bad'` do crítico.
		 */
		it('should return failure_forward on the rest of the bad band', () => {
			mockRandom.mockReturnValue(0.05); // 5% — dentro de [3, 10)

			const option: ActionOption = {
				text: 'Open the chest',
				goodChance: 20,
				badChance: 10,
				goodHint: 'Find gold',
				badHint: 'Trigger trap',
			};

			const result = resolveAction(option);

			expect(result.degree).toBe('failure_forward');
			expect(result.cost).toBe('Trigger trap');
		});

		/**
		 * REESCRITO 1/3 — era `should return good fate when roll is within good
		 * chance range`, que afirmava `type === 'good'` para o mesmo sorteio de 15%.
		 * Com bad 10 / good 20, a banda boa deixou de ser [10, 30) e passou a ser
		 * o topo: 15% agora é miolo, não sucesso crítico. O documento prevê
		 * exatamente esta quebra ([GUIDELINES §3.2], nota de migração).
		 */
		it('should return the middle band just above the bad band (was: good)', () => {
			mockRandom.mockReturnValue(0.15); // 15% roll

			const option: ActionOption = {
				text: 'Search the room',
				goodChance: 20,
				badChance: 10,
				goodHint: 'Find treasure',
				badHint: 'Alert guards',
			};

			const result = resolveAction(option);

			expect(result.degree).toBe('partial');
			expect(result.cost).toBe('Alert guards');
		});

		it('should return critical_success only at the very top of the range', () => {
			mockRandom.mockReturnValue(0.97); // 97% roll, dentro de [95, 100)

			const option: ActionOption = {
				text: 'Search the room',
				goodChance: 20,
				badChance: 10,
				goodHint: 'Find treasure',
				badHint: 'Alert guards',
			};

			const result = resolveAction(option);

			expect(result.degree).toBe('critical_success');
			expect(result.cost).toBeUndefined();
		});

		it('should return a middle degree when roll is beyond both critical ranges', () => {
			mockRandom.mockReturnValue(0.5); // 50% roll

			const option: ActionOption = {
				text: 'Walk carefully',
				goodChance: 20,
				badChance: 10,
				goodHint: 'Shortcut',
				badHint: 'Get lost',
			};

			const result = resolveAction(option);

			expect(result.degree).toBe('success_at_cost');
		});

		it('should handle zero chance options', () => {
			mockRandom.mockReturnValue(0.1);

			const option: ActionOption = {
				text: 'Safe action',
				goodChance: 0,
				badChance: 0,
				goodHint: '',
				badHint: '',
			};

			const result = resolveAction(option);

			// Sem banda ruim nem boa, o turno inteiro é miolo.
			expect(result.degree).toBe('partial');
			expect(result.cost).toBeUndefined();
		});

		it('should handle maximum chances', () => {
			mockRandom.mockReturnValue(0.55); // 55% roll

			const option: ActionOption = {
				text: 'Risky action',
				goodChance: 50,
				badChance: 50, // Total 100%
				goodHint: 'Big reward',
				badHint: 'Big penalty',
			};

			const result = resolveAction(option);

			// Com 100% distribuídos não sobra miolo: [0,50) é ruim, [50,100) é bom.
			// 55% cai no lado bom, como caía antes — agora com o grau nomeado.
			expect(result.degree).toBe('success');
		});

		/**
		 * REESCRITO 2/3 — era `should correctly calculate boundary between bad and
		 * good`. Afirmava, com good 30 / bad 20: 19.9% ruim, 20% BOM, 49.9% BOM,
		 * 50% NEUTRO. A banda boa saiu de [20, 50) para o topo, e tudo entre 20 e
		 * 70 virou miolo — as três fronteiras de cima mudaram de resposta.
		 */
		it('should correctly calculate the six band boundaries (was: bad/good only)', () => {
			const option: ActionOption = {
				text: 'Boundary test',
				goodChance: 30,
				badChance: 20,
				goodHint: 'Good',
				badHint: 'Bad',
			};

			// 19.9% — última fração da banda ruim (era 'bad', segue no lado ruim)
			mockRandom.mockReturnValue(0.199);
			expect(resolveAction(option).degree).toBe('failure_forward');

			// 20% — antes era onde o BOM começava; agora começa o miolo
			mockRandom.mockReturnValue(0.2);
			expect(resolveAction(option).degree).toBe('partial');

			// 49.9% — antes ainda era BOM; agora é a metade cara do miolo
			mockRandom.mockReturnValue(0.499);
			expect(resolveAction(option).degree).toBe('success_at_cost');

			// 50% — antes era onde o NEUTRO começava; agora ainda é miolo
			mockRandom.mockReturnValue(0.5);
			expect(resolveAction(option).degree).toBe('success_at_cost');

			// 70% — a banda boa começa aqui, colada no teto
			mockRandom.mockReturnValue(0.7);
			expect(resolveAction(option).degree).toBe('success');

			// 92% — o último quarto da banda boa é o crítico
			mockRandom.mockReturnValue(0.92);
			expect(resolveAction(option).degree).toBe('critical_success');
		});

		it('should handle edge case with very low roll', () => {
			mockRandom.mockReturnValue(0.001);

			const option: ActionOption = {
				text: 'Test',
				goodChance: 10,
				badChance: 5,
				goodHint: 'g',
				badHint: 'b',
			};

			const result = resolveAction(option);
			expect(result.degree).toBe('critical_failure');
		});

		/**
		 * REESCRITO 3/3 — era `should handle edge case with very high roll`, que
		 * afirmava `neutral` para 99.9%. O topo do intervalo passou a ser onde mora
		 * a banda boa: com good 10, o crítico é [97, 100).
		 */
		it('should handle edge case with very high roll (was: neutral)', () => {
			mockRandom.mockReturnValue(0.999);

			const option: ActionOption = {
				text: 'Test',
				goodChance: 10,
				badChance: 5,
				goodHint: 'g',
				badHint: 'b',
			};

			const result = resolveAction(option);
			expect(result.degree).toBe('critical_success');
		});

		/**
		 * A reordenação não pode ter mexido em QUANTO cada família sai — só em qual
		 * sorteio produz qual grau. `b`, `g` e `n` continuam valendo o mesmo, e por
		 * isso nenhuma calibração precisou ser refeita. Varredura de 0.1%.
		 */
		it('keeps b, g and n exactly as they were before the reordering', () => {
			const option: ActionOption = {
				text: 'Distribution',
				goodChance: 30,
				badChance: 20,
				goodHint: 'g',
				badHint: 'b',
			};

			const STEPS = 1000;
			const count: Record<string, number> = {};

			for (let i = 0; i < STEPS; i++) {
				mockRandom.mockReturnValue(i / STEPS);
				const degree = resolveAction(option).degree;
				count[degree] = (count[degree] ?? 0) + 1;
			}

			const bad = (count.critical_failure ?? 0) + (count.failure_forward ?? 0);
			const middle = (count.partial ?? 0) + (count.success_at_cost ?? 0);
			const good = (count.success ?? 0) + (count.critical_success ?? 0);

			expect({ bad: bad / STEPS, middle: middle / STEPS, good: good / STEPS }).toEqual({
				bad: 0.2,
				middle: 0.5,
				good: 0.3,
			});
		});

		/** O miolo é o jogo: com a calibração típica ele é mais da metade do turno. */
		it('makes partial and success_at_cost the most frequent degrees, by design', () => {
			const option: ActionOption = { text: 'Typical', goodChance: 25, badChance: 15 };

			const STEPS = 1000;
			const count: Record<string, number> = {};
			for (let i = 0; i < STEPS; i++) {
				mockRandom.mockReturnValue(i / STEPS);
				const degree = resolveAction(option).degree;
				count[degree] = (count[degree] ?? 0) + 1;
			}

			const middle = (count.partial ?? 0) + (count.success_at_cost ?? 0);
			expect(middle / STEPS).toBeCloseTo(0.6, 5);
			expect(count.success_at_cost).toBeGreaterThan(count.critical_success ?? 0);
			expect(count.partial).toBeGreaterThan(count.critical_failure ?? 0);
		});

		/**
		 * `position` e `effect` são OBRIGATÓRIOS em `ActionOutcome` — não são
		 * opcionais no tipo, e não podem faltar em nenhum caminho de retorno.
		 */
		it('always fills position and effect, on every degree', () => {
			const option: ActionOption = {
				text: 'Any',
				goodChance: 30,
				badChance: 20,
				goodHint: 'g',
				badHint: 'b',
			};

			for (const roll of [0.0, 0.1, 0.199, 0.2, 0.5, 0.699, 0.7, 0.99]) {
				mockRandom.mockReturnValue(roll);
				const outcome = resolveAction(option);
				expect(outcome.position).toBe('risky');
				expect(outcome.effect).toBe('standard');
			}
		});

		/**
		 * O EFEITO NÃO É FUNÇÃO DA POSIÇÃO — e esta asserção mudou de sinal.
		 *
		 * Havia aqui um mapa 1-para-1 (`controlled→limited`, `risky→standard`,
		 * `desperate→great`) que dizia: quanto mais exposto o personagem, mais o
		 * mundo se move. §3.6 diz o oposto — `desperate` é o preço mais GRAVE, não
		 * o resultado maior — e §3.5 dá a cada eixo a sua própria checklist. A
		 * `position` imposta (o rebaixamento do veto de S4) não pode arrastar o
		 * efeito junto: quem impõe posição está punindo, não concedendo efeito.
		 */
		it('does not let an imposed position drag the effect with it', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = { text: 'Any', goodChance: 20, badChance: 20, goodHint: 'g', badHint: 'b' };

			for (const position of ['controlled', 'risky', 'desperate'] as const) {
				const outcome = resolveAction(option, { position });
				expect(outcome.position).toBe(position);
				expect(outcome.effect).toBe('standard');
			}
		});

		/**
		 * O único ponto em que os dois eixos se movem juntos, e em sentidos
		 * OPOSTOS: `ESCALATE` (§3.5, última linha da tabela de efeito). Ele chega
		 * na própria opção — o modelo já emite `intent` —, então a variação de
		 * posição existe em produção sem que o chamador precise passar nada.
		 */
		it('trades position for effect on an ESCALATE option', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = {
				text: 'Forço a porta com o ombro',
				goodChance: 20,
				badChance: 20,
				intent: 'ESCALATE',
			};

			const outcome = resolveAction(option);
			expect(outcome.position).toBe('desperate');
			expect(outcome.effect).toBe('great');
		});

		/**
		 * Os sinais de estado de §3.5 atravessam o adaptador até o motor. Com
		 * `hp <= 25%` a posição desce um degrau — o que antes era impossível: a
		 * posição era a constante `risky` em todo turno da campanha.
		 */
		it('lets the engine checklist move the position from state signals', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = { text: 'Any', goodChance: 20, badChance: 20 };

			expect(resolveAction(option, { signals: { hp: 20, maxHp: 100 } }).position).toBe('desperate');
			expect(resolveAction(option, { signals: { hp: 90, maxHp: 100, sceneKind: 'downtime' } }).position).toBe(
				'controlled'
			);
		});

		/** A posição não muda o GRAU — muda o preço. O grau sai só do sorteio. */
		it('does not let position change the degree', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = { text: 'Any', goodChance: 20, badChance: 20, goodHint: 'g', badHint: 'b' };

			const degrees = (['controlled', 'risky', 'desperate'] as const).map(
				(position) => resolveAction(option, { position }).degree
			);

			expect(new Set(degrees).size).toBe(1);
		});

		/**
		 * Degrau 0 é Rotineiro — `types.ts` diz, com todas as letras, "SEM sorteio,
		 * resultado 'success'". Se `Math.random` for chamado, a regra sumiu.
		 */
		it('does not roll at all on rung 0 (routine)', () => {
			const option: ActionOption = { text: 'Open an unlocked door', goodChance: 20, badChance: 20, badHint: 'b' };

			const outcome = resolveAction(option, { finalRung: 0 });

			expect(outcome.degree).toBe('success');
			expect(outcome.cost).toBeUndefined();
			expect(mockRandom).not.toHaveBeenCalled();
		});

		it('reads finalRung from the option when the caller did not pass one', () => {
			const option: ActionOption = {
				text: 'Routine',
				goodChance: 20,
				badChance: 20,
				difficulty: {
					rung: 0,
					finalRung: 0,
					reason: 'porta destrancada',
					modifiers: [],
					goodChance: 20,
					badChance: 20,
				},
			};

			expect(resolveAction(option).degree).toBe('success');
			expect(mockRandom).not.toHaveBeenCalled();
		});

		it('prefers the declared cost over the risk hint', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = {
				text: 'Bribe the guard',
				goodChance: 20,
				badChance: 20,
				badHint: 'the guard remembers your face',
				costs: '20 moedas',
			};

			expect(resolveAction(option).cost).toBe('20 moedas');
		});

		it('rolls exactly once per resolution', () => {
			mockRandom.mockReturnValue(0.5);
			const option: ActionOption = { text: 'Any', goodChance: 20, badChance: 20, goodHint: 'g', badHint: 'b' };

			resolveAction(option);

			expect(mockRandom).toHaveBeenCalledTimes(1);
		});
	});

	/**
	 * A ponte com o prompt do Mestre, que ainda fala `FateResult` e não pode ser
	 * tocado nesta onda. A tradução tem de ser exata: `gameMaster.prompt.ts` lê
	 * `'good'` como CRITICAL SUCCESS e `'bad'` como CRITICAL FAILURE.
	 */
	describe('toFateResult', () => {
		const option: ActionOption = {
			text: 'Any',
			goodChance: 20,
			badChance: 20,
			goodHint: 'a porta cede',
			badHint: 'a tranca range alto',
		};

		it('maps critical_success to a good fate carrying the good hint', () => {
			const fate = toFateResult(option, { degree: 'critical_success', position: 'risky', effect: 'standard' });

			expect(fate).toEqual({ type: 'good', hint: 'a porta cede' });
		});

		it('maps critical_failure to a bad fate carrying the bad hint', () => {
			const fate = toFateResult(option, { degree: 'critical_failure', position: 'risky', effect: 'standard' });

			expect(fate).toEqual({ type: 'bad', hint: 'a tranca range alto' });
		});

		it('maps the other four degrees to neutral, with no hint', () => {
			const middle: OutcomeDegree[] = ['success', 'success_at_cost', 'partial', 'failure_forward'];

			for (const degree of middle) {
				expect(toFateResult(option, { degree, position: 'risky', effect: 'standard' })).toEqual({ type: 'neutral' });
			}
		});
	});

	describe('transformRawResponse (via internal testing)', () => {
		// We can test the transformation by observing generateGameTurn behavior
		// Since transformRawResponse is internal, we test its effects

		it('should be tested through integration tests', () => {
			// This is a placeholder - the transformation logic is tested
			// through the AI service integration tests
			expect(true).toBe(true);
		});
	});
});

describe('openaiClient API functions', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	describe('validateApiKey', () => {
		it('should be callable', async () => {
			const { validateApiKey } = await import('../../services/ai/openaiClient');
			const result = await validateApiKey('test-key');
			expect(typeof result).toBe('boolean');
		});
	});

	describe('transcribeAudio', () => {
		it('should be callable with valid parameters', async () => {
			const { transcribeAudio } = await import('../../services/ai/openaiClient');
			const blob = new Blob(['test'], { type: 'audio/webm' });

			const result = await transcribeAudio('test-key', blob, 'en');
			expect(typeof result).toBe('string');
		});
	});

	describe('generateCharacterAvatar', () => {
		it('should be callable', async () => {
			const { generateCharacterAvatar } = await import('../../services/ai/openaiClient');

			const result = await generateCharacterAvatar('test-key', 'Hero', 'A brave warrior', 'Fantasy World');

			expect(result).toBeDefined();
		});
	});

	describe('generateSpeech', () => {
		it('should be callable', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');

			const result = await generateSpeech('test-key', 'Hello world', 'narrator');

			expect(result).toBeDefined();
		});

		it('should accept different voice types', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');

			await expect(generateSpeech('test-key', 'Hello', 'narrator')).resolves.toBeDefined();
			await expect(generateSpeech('test-key', 'Hello', 'player')).resolves.toBeDefined();
			await expect(generateSpeech('test-key', 'Hello', 'npc')).resolves.toBeDefined();
		});

		it('should accept voiceTone parameter and use instructions-based TTS', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');
			const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

			await generateSpeech('test-key', 'Hello', 'npc', 'excited');

			// A direção de tom é montada e REPORTADA, nunca aplicada: a rota
			// /audio/speech do OpenRouter não tem campo `instructions`. O log diz
			// isso em voz alta — `gpt-4o-mini-tts` e `tts-1` não existem mais aqui.
			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: excited (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: en',
			);
			consoleSpy.mockRestore();
		});

		it('should use default voice for all tones (instructions handle emotion)', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');
			const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

			await generateSpeech('test-key', 'Hello', 'narrator', 'unknown_tone');

			// Uses default voice 'onyx' - instructions handle the tone
			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: narrator, tone requested: unknown_tone (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: en',
			);
			consoleSpy.mockRestore();
		});

		it('should log correct voice type and tone for different emotions', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');
			const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

			// Test sad tone - uses same voice, instructions change the delivery
			await generateSpeech('test-key', 'Hello', 'npc', 'sad');
			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: sad (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: en',
			);

			// Test angry tone
			await generateSpeech('test-key', 'Hello', 'npc', 'angry');
			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: angry (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: en',
			);

			// Test mysterious tone
			await generateSpeech('test-key', 'Hello', 'npc', 'mysterious');
			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: mysterious (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: en',
			);

			consoleSpy.mockRestore();
		});

		it('should allow custom voice override', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');
			const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

			await generateSpeech('test-key', 'Hello', 'npc', 'excited', 'sage');

			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: excited (não aplicado — a rota /audio/speech não tem campo de tom), voice: sage, language: en',
			);
			consoleSpy.mockRestore();
		});

		it('should log the selected language when provided', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');
			const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

			await generateSpeech('test-key', 'Olá', 'npc', 'excited', undefined, true, 'pt');

			expect(consoleSpy).toHaveBeenCalledWith(
				'[TTS] Generating speech - type: npc, tone requested: excited (não aplicado — a rota /audio/speech não tem campo de tom), voice: onyx, language: pt',
			);
			consoleSpy.mockRestore();
		});

		it('should work without voiceTone parameter', async () => {
			const { generateSpeech } = await import('../../services/ai/openaiClient');

			const result = await generateSpeech('test-key', 'Hello', 'npc');

			expect(result).toBeDefined();
		});
	});

	describe('generateActionOptions', () => {
		it('should return 5 action options', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					options: [
						{ text: 'Action 1', goodChance: 10, badChance: 5 },
						{ text: 'Action 2', goodChance: 15, badChance: 10 },
						{ text: 'Action 3', goodChance: 20, badChance: 15 },
						{ text: 'Action 4', goodChance: 25, badChance: 20 },
						{ text: 'Action 5', goodChance: 5, badChance: 5 },
					],
				}),
			});

			const { generateActionOptions } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const options = await generateActionOptions('test-key', gameState, 'en');

			expect(options).toHaveLength(5);
			options.forEach((opt) => {
				expect(opt.text).toBeDefined();
				expect(typeof opt.goodChance).toBe('number');
				expect(typeof opt.badChance).toBe('number');
			});
		});

		it('should return default options on error', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockRejectedValueOnce(new Error('API Error'));

			const { generateActionOptions } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const options = await generateActionOptions('test-key', gameState, 'en');

			expect(options).toHaveLength(5);
			expect(options[0].text).toBe('Look around');
		});

		it('should clamp probability values to valid range', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					options: [
						{ text: 'High chance', goodChance: 100, badChance: 100 },
						{ text: 'Negative', goodChance: -10, badChance: -5 },
						{ text: 'Normal', goodChance: 20, badChance: 10 },
						{ text: 'Test 4', goodChance: 30, badChance: 20 },
						{ text: 'Test 5', goodChance: 10, badChance: 5 },
					],
				}),
			});

			const { generateActionOptions } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const options = await generateActionOptions('test-key', gameState, 'en');

			// Values should be clamped to 0-50
			expect(options[0].goodChance).toBeLessThanOrEqual(50);
			expect(options[0].badChance).toBeLessThanOrEqual(50);
			expect(options[1].goodChance).toBeGreaterThanOrEqual(0);
			expect(options[1].badChance).toBeGreaterThanOrEqual(0);
		});
	});

	describe('generateGameTurn', () => {
		it('should be callable and return GMResponse structure', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					messages: [{ type: 'narration', text: 'You look around.', voiceTone: 'neutral' }],
					stateUpdates: {
						eventLog: 'Player looked around',
					},
				}),
			});

			const { generateGameTurn } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const result = await generateGameTurn('test-key', 'look around', gameState, 'en');

			expect(result.messages).toBeDefined();
			expect(result.stateUpdates).toBeDefined();
		});
	});

	describe('initializeStory', () => {
		it('should return initial game state structure', async () => {
			const { queryLLM } = await import('../../utils/ai');
			const blueprintResponse = {
				locationSeeds: [
					{ id: 'loc_start', name: 'Start Atrium', environment: 'atrium', hook: 'A liminal hall flickers online.', tone: 'hopeful' },
				],
				playerSeed: { id: 'player-1', name: 'Hero', archetype: 'Rogue', motivation: 'Explore', visualTraits: 'Tall silhouette', gearFocus: 'Daggers' },
				npcSeeds: [],
				toneDirectives: ['Moody'],
				economyPreset: 'standard',
				questDifficultyTier: 'balanced',
			};
			const locationResponse = { id: 'loc_start', name: 'Start Atrium', description: 'The world assembles.', connectedExits: [], hazards: [], sensoryNotes: [] };
			const playerSheetResponse = {
				id: 'player-1',
				seedId: 'player-1',
				name: 'Hero',
				description: 'Brave',
				stats: { hp: 100, maxHp: 100, gold: 25 },
				inventory: [
					{ name: 'Cloak', description: 'Warm layer', quantity: 1, category: 'armor', stackable: false, consumable: false },
				],
				relationships: [],
			};
			const narrationResponse = { messages: [{ type: 'narration', text: 'You awaken in the atrium.', voiceTone: 'neutral' }] };
			const questResponse = {
				eventLog: 'Adventure begins.',
				mainMission: 'Find answers',
				currentMission: 'Look around',
				activeProblems: [],
				currentConcerns: [],
				importantNotes: [],
			};
			(queryLLM as jest.Mock)
				.mockResolvedValueOnce({ text: JSON.stringify(blueprintResponse) })
				.mockResolvedValueOnce({ text: 'A vast universe context.' })
				.mockResolvedValueOnce({ text: JSON.stringify(locationResponse) })
				.mockResolvedValueOnce({ text: JSON.stringify(playerSheetResponse) })
				.mockResolvedValueOnce({ text: JSON.stringify({ npcs: [] }) })
				.mockResolvedValueOnce({ text: JSON.stringify(narrationResponse) })
				.mockResolvedValueOnce({ text: JSON.stringify(questResponse) });

			const { initializeStory } = await import('../../services/ai/openaiClient');

			const config = {
				universeName: 'Test World',
				universeType: 'original',
				playerName: 'Hero',
				playerDesc: 'A brave adventurer',
				background: 'Unknown origins',
				memories: 'Vague memories',
				startSituation: 'In a mysterious land',
			};

			const result = await initializeStory('test-key', config, 'en');

			expect(result.gmResponse.messages).toBeDefined();
			expect(result.gmResponse.stateUpdates?.newLocations?.[0].id).toBe('loc_start');
			expect(result.heavyContextSeed?.mainMission).toBe('Find answers');
			expect(Array.isArray(result.telemetry)).toBe(true);
			expect(typeof result.universeContext).toBe('string');
		});
	});

	describe('processPlayerMessage', () => {
		it('should transform player input and return ProcessedPlayerMessage', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					text: 'Greetings, noble traveler!',
					voiceTone: 'friendly',
				}),
			});

			const { processPlayerMessage } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const result = await processPlayerMessage('test-key', 'hi there', gameState, 'en');

			expect(result).toHaveProperty('text');
			expect(result).toHaveProperty('voiceTone');
			expect(result.text).toBe('Greetings, noble traveler!');
			expect(result.voiceTone).toBe('friendly');
		});

		it('should return original input with neutral tone on error', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockRejectedValueOnce(new Error('API Error'));

			const { processPlayerMessage } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const result = await processPlayerMessage('test-key', 'hello', gameState, 'en');

			expect(result.text).toBe('hello');
			expect(result.voiceTone).toBe('neutral');
		});

		it('should strip quotes from processed text', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					text: '"Hello there!"',
					voiceTone: 'excited',
				}),
			});

			const { processPlayerMessage } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const result = await processPlayerMessage('test-key', 'hi', gameState, 'en');

			expect(result.text).toBe('Hello there!');
		});

		it('should default to neutral voiceTone if not provided', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					text: 'Hello',
				}),
			});

			const { processPlayerMessage } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();

			const result = await processPlayerMessage('test-key', 'hi', gameState, 'en');

			expect(result.voiceTone).toBe('neutral');
		});
	});

	describe('processOnboardingStep', () => {
		it('should return onboarding step configuration', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					question: 'What is your character name?',
					controlType: 'select',
					options: ['Aldric', 'Seraphina', 'Thorne', 'Elena', 'Marcus'],
					isComplete: false,
				}),
			});

			const { processOnboardingStep } = await import('../../services/ai/openaiClient');

			const result = await processOnboardingStep('test-key', [], 'original', 'en');

			expect(result.question).toBeDefined();
			expect(result.controlType).toBe('select');
			expect(result.options).toBeDefined();
			expect(result.isComplete).toBeDefined();
		});
	});

	describe('updateHeavyContext', () => {
		it('should return shouldUpdate: false when no update needed', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					shouldUpdate: false,
				}),
			});

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			const recentResponse = {
				messages: [{ type: 'narration', text: 'Nothing happened.', voiceTone: 'neutral' }],
				stateUpdates: { eventLog: 'Nothing happened' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.shouldUpdate).toBe(false);
			expect(result.newContext).toBeUndefined();
		});

		it('should return merged context when diff is provided', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					shouldUpdate: true,
					changes: {
						mainMission: { action: 'set', value: 'Stop the invasion before the eclipse.' },
						currentMission: { action: 'clear' },
						activeProblems: [
							{ action: 'remove', value: 'The cave is guarded' },
							{ action: 'add', value: 'Bridge is collapsing' },
						],
						currentConcerns: [{ action: 'add', value: 'Allies are missing' }],
						importantNotes: [{ action: 'add', value: 'Statue eyes glow when lied to' }],
					},
				}),
			});

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			gameState.heavyContext = {
				mainMission: 'Restore peace to the realm',
				currentMission: 'Find the lost artifact',
				activeProblems: ['The cave is guarded'],
				currentConcerns: [],
				importantNotes: [],
			};
			const recentResponse = {
				messages: [{ type: 'narration', text: 'You discovered something!', voiceTone: 'neutral' }],
				stateUpdates: { eventLog: 'Major discovery' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.shouldUpdate).toBe(true);
			expect(result.newContext).toBeDefined();
			expect(result.newContext?.mainMission).toBe('Stop the invasion before the eclipse.');
			expect(result.newContext?.currentMission).toBeUndefined();
			expect(result.newContext?.activeProblems).toEqual(['Bridge is collapsing']);
			expect(result.newContext?.currentConcerns).toEqual(['Allies are missing']);
			expect(result.newContext?.importantNotes).toEqual(['Statue eyes glow when lied to']);
			expect(result.newContext?.lastUpdated).toBeDefined();
		});

		it('should handle errors gracefully and return shouldUpdate: false', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockRejectedValueOnce(new Error('API Error'));

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			const recentResponse = {
				messages: [],
				stateUpdates: { eventLog: 'Test' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.shouldUpdate).toBe(false);
		});

		it('should handle empty response text gracefully', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: null,
			});

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			const recentResponse = {
				messages: [],
				stateUpdates: { eventLog: 'Test' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.shouldUpdate).toBe(false);
		});

		it('should limit arrays to 5 items', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					shouldUpdate: true,
					changes: {
						activeProblems: [
							{ action: 'add', value: '1' },
							{ action: 'add', value: '2' },
							{ action: 'add', value: '3' },
							{ action: 'add', value: '4' },
							{ action: 'add', value: '5' },
							{ action: 'add', value: '6' },
							{ action: 'add', value: '7' },
						],
						currentConcerns: [
							{ action: 'add', value: 'a' },
							{ action: 'add', value: 'b' },
							{ action: 'add', value: 'c' },
							{ action: 'add', value: 'd' },
							{ action: 'add', value: 'e' },
							{ action: 'add', value: 'f' },
						],
						importantNotes: [
							{ action: 'add', value: 'x' },
							{ action: 'add', value: 'y' },
							{ action: 'add', value: 'z' },
							{ action: 'add', value: 'w' },
							{ action: 'add', value: 'v' },
							{ action: 'add', value: 'u' },
						],
					},
				}),
			});

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			const recentResponse = {
				messages: [],
				stateUpdates: { eventLog: 'Test' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.newContext?.activeProblems).toHaveLength(5);
			expect(result.newContext?.currentConcerns).toHaveLength(5);
			expect(result.newContext?.importantNotes).toHaveLength(5);
		});

		it('should clear missions when instructed', async () => {
			const { queryLLM } = await import('../../utils/ai');
			(queryLLM as jest.Mock).mockResolvedValueOnce({
				text: JSON.stringify({
					shouldUpdate: true,
					changes: {
						currentMission: { action: 'clear' },
					},
				}),
			});

			const { updateHeavyContext } = await import('../../services/ai/openaiClient');
			const gameState = createMockGameState();
			gameState.heavyContext = {
				currentMission: 'Investigate the ruins',
			};
			const recentResponse = {
				messages: [],
				stateUpdates: { eventLog: 'Test' },
			};

			const result = await updateHeavyContext('test-key', gameState, recentResponse, 'en');

			expect(result.newContext?.currentMission).toBeUndefined();
		});
	});
});
