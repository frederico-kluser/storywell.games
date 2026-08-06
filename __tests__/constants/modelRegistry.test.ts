/**
 * @fileoverview O contrato com o usuário, em literais.
 *
 * O pedido foi "tudo absolutamente tudo funcionar com OPENROUTER … com o modelo
 * base sendo o deepseek v4 pro para tudo". Este arquivo é o único lugar do
 * repositório onde a string `deepseek/deepseek-v4-pro` aparece como valor
 * ESPERADO — e é de propósito.
 *
 * Antes dele, cinco mutações que quebram exatamente esse pedido passavam com a
 * suíte inteira verde:
 *
 *   TEXT_MODELS.pro → 'deepseek/deepseek-v4-flash'   ("Pro para tudo" vira Flash)
 *   MODEL_CONFIG.gameMaster → 'textClassification'   (o turno do jogo em Flash)
 *   MODEL_CONFIG.universeContext → 'fontOnly'        (maxTokens errado)
 *   MODEL_CONFIG.heavyContext → 'colorsOnly'         (memória no tier cosmético)
 *   PHASE_TASKS.blueprint → 'keyValidation'          (mundo com maxTokens: 1)
 *
 * Passavam porque os testes existentes ou verificavam só PERTINÊNCIA
 * (`REGISTRY_TASKS).toContain(task)` — o que o `satisfies` já garante em
 * compilação) ou comparavam a requisição com a própria constante que afirmavam
 * (`expect(body.model).toBe(TASK_MODELS.gameMaster.model)`, tautologia: mude a
 * constante e os dois lados mudam juntos).
 *
 * A regra deste arquivo é simples: onde o valor é o contrato com o usuário, o
 * literal fica escrito aqui, à mão.
 */

import {
	DEEPSEEK_DEFAULT_EFFORT,
	DEEPSEEK_NATIVE_EFFORT_ALIAS,
	DEEPSEEK_SUPPORTED_EFFORTS,
	IMAGE_ASPECT_RATIO,
	IMAGE_MODEL_CHAIN,
	IMAGE_RESOLUTION,
	IMAGE_RESOLUTION_AVATAR,
	OPENCODE_ZEN_ENABLED,
	PRIMARY_PROVIDER,
	SPEECH_MODEL_CHAIN,
	TASK_MODELS,
	TEXT_MODELS,
	TRANSCRIPTION_FALLBACK_MODEL,
	TRANSCRIPTION_MODEL,
} from '../../constants/models';
import type { AiTask } from '../../constants/models';

/** O modelo que o usuário pediu, escrito à mão. Não importado de lugar nenhum. */
const PRO = 'deepseek/deepseek-v4-pro';
const FLASH = 'deepseek/deepseek-v4-flash';
const GEMINI_FLASH = 'google/gemini-3.5-flash';

/**
 * As ÚNICAS tarefas que podem sair em DeepSeek Flash. Cada uma tem uma
 * justificativa de uma linha em `constants/models.ts`: a saída nunca é lida
 * como prosa pelo jogador — vira CSS, vira um rótulo interno de enum, ou é um
 * ping de 1 token.
 */
const FLASH_ALLOWLIST: readonly AiTask[] = [
	'themeColors',
	'colorsOnly',
	'fontOnly',
	'textClassification',
	'keyValidation',
];

/**
 * Tarefas que rodam em Gemini Flash — o modelo com reasoning mais rápido.
 *
 * Criação de mundo (roda UMA vez por campanha) e actionOptions (roda a CADA
 * turno, onde a latência é crítica). Gemini Flash tem reasoning OBRIGATÓRIO
 * (mandatory: true), então as opções são sempre condizentes.
 */
const GEMINI_TASKS: readonly AiTask[] = [
	'storyBlueprint',
	'startingLocation',
	'playerSheet',
	'supportingNPCs',
	'openingNarration',
	'questHooks',
	'gridSeed',
	'actionOptions',
];

/** As tarefas cuja saída o jogador LÊ ou entre as quais ele ESCOLHE. */
const PLAYER_FACING: readonly AiTask[] = [
	'gameMaster',
	'customActionAnalysis',
	'playerMessageProcessing',
	'universeContext',
	'heavyContext',
];

describe('constants/models — "deepseek v4 pro para tudo", em literais', () => {
	describe('os nomes dos modelos', () => {
		it('o modelo base é exatamente o que o usuário pediu', () => {
			expect(TEXT_MODELS.pro).toBe(PRO);
		});

		it('o Flash é o Flash, e não é o mesmo id do Pro', () => {
			expect(TEXT_MODELS.flash).toBe(FLASH);
			expect(TEXT_MODELS.flash).not.toBe(TEXT_MODELS.pro);
		});

		it('os ids sao qualificados como o OpenRouter exige', () => {
			expect(TEXT_MODELS.pro).toMatch(/^deepseek\//);
			expect(TEXT_MODELS.flash).toMatch(/^deepseek\//);
			expect(TEXT_MODELS.geminiFlash).toMatch(/^google\//);
		});
	});

	describe('Pro é o padrão — o que o jogador lê nunca sai em Flash', () => {
		it.each(PLAYER_FACING)('%s roda no Pro', (task) => {
			expect(TASK_MODELS[task].model).toBe(PRO);
		});

		it.each(PLAYER_FACING)('%s pensa — raciocínio nunca desligado em %s', (task) => {
			expect(TASK_MODELS[task].reasoningEffort).not.toBe('minimal');
		});

		it('o turno do jogo usa o topo do raciocínio', () => {
			expect(TASK_MODELS.gameMaster.reasoningEffort).toBe('xhigh');
		});

		it('a criação do mundo usa raciocínio ligado — em Gemini Flash com high', () => {
			expect(TASK_MODELS.storyBlueprint.reasoningEffort).toBe('high');
			expect(TASK_MODELS.storyBlueprint.model).toBe(GEMINI_FLASH);
		});
	});

	describe('Flash é a exceção, e a lista é fechada', () => {
		it('exatamente estas tarefas rodam em Flash — nem uma a mais', () => {
			const inFlash = (Object.keys(TASK_MODELS) as AiTask[]).filter((task) => TASK_MODELS[task].model === FLASH).sort();

			expect(inFlash).toEqual([...FLASH_ALLOWLIST].sort());
		});

		it('toda tarefa está em DeepSeek Flash, Gemini Flash ou Pro', () => {
			for (const task of Object.keys(TASK_MODELS) as AiTask[]) {
				let expected: string;
				if (FLASH_ALLOWLIST.includes(task)) {
					expected = FLASH;
				} else if (GEMINI_TASKS.includes(task)) {
					expected = GEMINI_FLASH;
				} else {
					expected = PRO;
				}
				expect({ task, model: TASK_MODELS[task].model }).toEqual({ task, model: expected });
			}
		});

		it('as tarefas em Flash são as únicas com raciocínio desligado', () => {
			const noReasoning = (Object.keys(TASK_MODELS) as AiTask[])
				.filter((task) => TASK_MODELS[task].reasoningEffort === 'minimal')
				.sort();

			expect(noReasoning).toEqual([...FLASH_ALLOWLIST].sort());
		});

		it('actionOptions NÃO está entre as excecoes — é o texto que o jogador escolhe, mas usa Gemini Flash', () => {
			expect(FLASH_ALLOWLIST).not.toContain('actionOptions');
			expect(TASK_MODELS.actionOptions.model).toBe(GEMINI_FLASH);
		});

		/**
		 * D2 — `playerMessageProcessing` reaproveitava `textClassification`, então
		 * a mensagem do jogador voltava para a tela reescrita por um Flash com
		 * `temperature: 0` e sem raciocínio. É prosa, não classificação.
		 */
		it('playerMessageProcessing tem entrada PRÓPRIA, no Pro, com prosa possível', () => {
			expect(TASK_MODELS.playerMessageProcessing.model).toBe(PRO);
			expect(TASK_MODELS.playerMessageProcessing.reasoningEffort).toBe('high');
			expect(TASK_MODELS.playerMessageProcessing.temperature).toBeGreaterThan(0);
			expect(TASK_MODELS.playerMessageProcessing.responseFormat).toBe('json');
		});

		it('playerMessageProcessing não é um apelido de textClassification', () => {
			expect(TASK_MODELS.playerMessageProcessing).not.toEqual(TASK_MODELS.textClassification);
		});

		describe('Gemini Flash — o modelo com reasoning mais rapido', () => {
			it.each(GEMINI_TASKS)('%s roda no Gemini Flash', (task) => {
				expect(TASK_MODELS[task].model).toBe(GEMINI_FLASH);
			});

			it.each(GEMINI_TASKS)('%s tem raciocinio ligado (high, nao minimal)', (task) => {
				expect(TASK_MODELS[task].reasoningEffort).toBe('high');
			});

			it('as 8 tarefas Gemini sao exatamente as esperadas — nem uma a mais', () => {
				const inGemini = (Object.keys(TASK_MODELS) as AiTask[])
					.filter((task) => TASK_MODELS[task].model === GEMINI_FLASH)
					.sort();
				expect(inGemini).toEqual([...GEMINI_TASKS].sort());
			});

			it('gameMaster CONTINUA em Pro com xhigh — o loop principal é qualidade > velocidade', () => {
				expect(TASK_MODELS.gameMaster.model).toBe(PRO);
				expect(TASK_MODELS.gameMaster.reasoningEffort).toBe('xhigh');
			});
		});
	});

	describe('parâmetros que o mutante mexe sem quebrar nada', () => {
		it('universeContext tem o teto de saída que o contexto do universo exige', () => {
			expect(TASK_MODELS.universeContext.maxTokens).toBe(8000);
			expect(TASK_MODELS.universeContext.responseFormat).toBe('text');
		});

		it('keyValidation é o único ping de 1 token', () => {
			const oneToken = (Object.keys(TASK_MODELS) as AiTask[]).filter((task) => TASK_MODELS[task].maxTokens === 1);
			expect(oneToken).toEqual(['keyValidation']);
		});

		it('nenhuma tarefa do jogo herda um maxTokens minúsculo por engano', () => {
			for (const task of Object.keys(TASK_MODELS) as AiTask[]) {
				const { maxTokens } = TASK_MODELS[task];
				if (task === 'keyValidation' || maxTokens === undefined) {
					continue;
				}
				expect({ task, maxTokens }).toEqual({ task, maxTokens: expect.any(Number) });
				expect(maxTokens).toBeGreaterThan(100);
			}
		});

		it('toda tarefa declara um esforço que o catálogo do DeepSeek V4 aceita', () => {
			const allowed = new Set<string>([...DEEPSEEK_SUPPORTED_EFFORTS, 'minimal']);
			for (const task of Object.keys(TASK_MODELS) as AiTask[]) {
				expect({ task, allowed: true }).toEqual({
					task,
					allowed: allowed.has(TASK_MODELS[task].reasoningEffort),
				});
			}
		});

		it('toda temperatura é um número entre 0 e 2', () => {
			for (const task of Object.keys(TASK_MODELS) as AiTask[]) {
				const { temperature } = TASK_MODELS[task];
				expect({ task, ok: temperature >= 0 && temperature <= 2 }).toEqual({ task, ok: true });
			}
		});
	});

	describe('o resto do registry, também em literais', () => {
		it('OpenRouter é o provedor primário', () => {
			expect(PRIMARY_PROVIDER).toBe('openrouter');
		});

		it('o OpenCode Zen está desligado', () => {
			expect(OPENCODE_ZEN_ENABLED).toBe(false);
		});

		it('a cadeia de imagem está na ordem declarada', () => {
			expect([...IMAGE_MODEL_CHAIN]).toEqual([
				'google/gemini-3.1-flash-image',
				'qwen/qwen-image-3',
				'bytedance-seed/seedream-4.5',
				'qwen/qwen-image-3-pro',
			]);
		});

		it('a cadeia de imagem não repete modelo', () => {
			expect(new Set(IMAGE_MODEL_CHAIN).size).toBe(IMAGE_MODEL_CHAIN.length);
		});

		it('a cadeia de voz está na ordem declarada', () => {
			expect([...SPEECH_MODEL_CHAIN]).toEqual([
				'hexgrad/kokoro-82m',
				'microsoft/mai-voice-2-flash',
				'qwen/qwen-audio-3.0-tts-flash',
			]);
		});

		it('a transcrição tem principal e reserva, de fornecedores diferentes', () => {
			expect(TRANSCRIPTION_MODEL).toBe('openai/gpt-audio-mini');
			expect(TRANSCRIPTION_FALLBACK_MODEL).toBe('google/gemini-3.5-flash-lite');
			expect(TRANSCRIPTION_FALLBACK_MODEL.split('/')[0]).not.toBe(TRANSCRIPTION_MODEL.split('/')[0]);
		});

		it('a resolução de imagem é um valor do enum sondado da rota', () => {
			expect(['512', '1K', '2K', '4K']).toContain(IMAGE_RESOLUTION);
			expect(IMAGE_RESOLUTION).toBe('1K');
		});

		it('a resolução de avatar é 512 — a menor do enum e 8x o tamanho de renderização', () => {
			expect(['512', '1K', '2K', '4K']).toContain(IMAGE_RESOLUTION_AVATAR);
			expect(IMAGE_RESOLUTION_AVATAR).toBe('512');
		});

		it('o mapa de aspecto é o que a rota aceita', () => {
			expect(IMAGE_ASPECT_RATIO).toEqual({ square: '1:1', landscape: '16:9', portrait: '9:16' });
		});

		it('o catálogo do DeepSeek V4 só declara xhigh e high', () => {
			expect([...DEEPSEEK_SUPPORTED_EFFORTS]).toEqual(['high', 'xhigh']);
			expect(DEEPSEEK_DEFAULT_EFFORT).toBe('high');
		});

		it('o nível de topo se chama "max" só na API nativa da DeepSeek', () => {
			expect(DEEPSEEK_NATIVE_EFFORT_ALIAS.xhigh).toBe('max');
			expect(DEEPSEEK_NATIVE_EFFORT_ALIAS.high).toBe('high');
		});

		it('todo modelo do registry é qualificado como "autor/modelo"', () => {
			const all = [
				TEXT_MODELS.pro,
				TEXT_MODELS.flash,
				TEXT_MODELS.geminiFlash,
				...IMAGE_MODEL_CHAIN,
				...SPEECH_MODEL_CHAIN,
				TRANSCRIPTION_MODEL,
				TRANSCRIPTION_FALLBACK_MODEL,
			];
			for (const model of all) {
				expect({ model, qualified: model.includes('/') }).toEqual({ model, qualified: true });
			}
		});

		it('nenhum id da era OpenAI sobreviveu no registry', () => {
			const all = [
				TEXT_MODELS.pro,
				TEXT_MODELS.flash,
				TEXT_MODELS.geminiFlash,
				...IMAGE_MODEL_CHAIN,
				...Object.values(TASK_MODELS).map((config) => config.model),
			];
			for (const model of all) {
				expect(model).not.toMatch(/^gpt-|dall|whisper|tts-1/i);
			}
		});
	});
});
