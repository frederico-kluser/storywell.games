/**
 * @fileoverview O turno: o que o jogador pode fazer e o que o mundo responde.
 *
 * Três etapas na ordem em que acontecem: `generateActionOptions` oferece as cinco
 * jogadas, `analyzeCustomAction` precifica a jogada que o jogador escreveu à mão,
 * e `generateGameTurn` narra o desfecho. A resolução do sorteio em si não mora
 * aqui — é do MOTOR, em `./actionResolution`.
 *
 * @module services/ai/turn
 */

import {
	ActionOption,
	ActionOutcome,
	ActionRuling,
	DifficultyRung,
	FateResult,
	GameState,
	GMResponse,
	Language,
	NarrativeStyleMode,
} from '../../types';
import {
	buildActionOptionsPrompt,
	buildCustomActionAnalysisPrompt,
	buildGameMasterPrompt,
	customActionAnalysisSchema,
	gmResponseSchema,
} from './prompts';
import type { CustomActionAnalysisResponse } from './prompts';
import { formatRecentMessagesForPrompt } from '../../utils/messages';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';
import { transformRawResponse } from './responseTransform';
import { applyDifficultyToOption, assessDifficultyWithVeto, clampChances } from './difficulty';
import { allowRuling, analyzeActionWithDecision, scoreActionOptionsWithDecision } from './decision';
import { createDesktopDecisionProvider, createDesktopTextProvider, isOfflineDesktop } from '../offline/desktop';

/**
 * Cinco opções por turno. Nenhum teto é imposto pelo provedor — `utils/ai.ts`
 * manda só `json_object` e o schema nunca vira `response_format`. Truncar é
 * responsabilidade de quem lê.
 */
const OPTION_COUNT = 5;

const resolveNarrativeSettings = (gameState: GameState) => {
	const runtime = gameState.narrativeConfig || {};
	const mode: NarrativeStyleMode = runtime.narrativeStyleMode ?? gameState.config?.narrativeStyleMode ?? 'auto';
	return {
		mode,
		customStyle: runtime.customNarrativeStyle ?? gameState.config?.customNarrativeStyle,
		genre: runtime.genre ?? gameState.config?.genre,
	};
};

/**
 * Main game loop function. Sends state + input to LLM and returns updates.
 * @param apiKey - API Key.
 * @param input - Player text input.
 * @param gameState - Current game state object.
 * @param language - Target language.
 * @param fateResult - Optional fate result from probability roll (good/bad/neutral event).
 * @param useTone - Whether to request voice tone in the response (default true).
 * @param outcome - Desfecho JÁ resolvido por `resolveAction`, com os seis graus,
 *   a posição e o efeito. Quando chega, o bloco `<resolution>` narra o grau como
 *   FATO e ganha a tabela de gravidade de custo; quando não chega, o prompt cai na
 *   banda do meio, que é o caso normal e não um buraco. Opcional porque a ponte
 *   que traz o `ActionOutcome` da UI até aqui ainda passa por `FateResult`
 *   (`toFateResult` em `./actionResolution`) — trocar essa ponte é de `onda3`.
 * @returns Parsed and transformed GMResponse.
 */
export const generateGameTurn = async (
	apiKey: string,
	input: string,
	gameState: GameState,
	language: Language,
	fateResult?: FateResult,
	useTone: boolean = true,
	outcome?: ActionOutcome
): Promise<GMResponse> => {
	/*
	 * Desktop offline: um turno local completo (diretor + d1 + micro-prompt +
	 * LFM3 + auditoria). O `outcome` que a UI calculou é ignorado de propósito —
	 * o motor local resolve de novo com o d1 e o resultado auditável viaja no
	 * save (`offlineNarrative`).
	 */
	if (isOfflineDesktop()) {
		const decision = createDesktopDecisionProvider();
		const text = createDesktopTextProvider();
		if (!decision || !text) throw new Error('OFFLINE_BRIDGE_MISSING: preload do Electron incompleto');
		const { runOfflineTurn } = await import('../offline/turn/orchestrator');
		const result = await runOfflineTurn(
			{ story: gameState, language, action: { text: input, kind: 'custom' } },
			{ decision, text }
		);
		return {
			messages: [{ type: 'narration', text: result.narration }],
			stateUpdates: { eventLog: result.narration.replace(/\s+/g, ' ').slice(0, 240) },
			offlineNarrative: result.narrativeState,
		};
	}

	const runtimeNarrative = resolveNarrativeSettings(gameState);
	const configNarrativeMode: NarrativeStyleMode = runtimeNarrative.mode;
	const customStyle = configNarrativeMode === 'custom' ? runtimeNarrative.customStyle?.trim() : undefined;
	const genreForPrompt = configNarrativeMode === 'custom' ? undefined : runtimeNarrative.genre;

	const systemInstruction = buildGameMasterPrompt({
		gameState,
		playerInput: input,
		language,
		fateResult,
		outcome,
		useTone,
		genre: genreForPrompt,
		narrativeStyleMode: configNarrativeMode,
		customNarrativeStyle: customStyle,
	});
	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		gmResponseSchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content: systemInstruction + schemaInstruction,
		},
		{
			// `Nome: fala`, uma linha por mensagem. O `JSON.stringify` que estava aqui
			// mandava `id`, `gameId`, `timestamp`, `pageNumber`, `senderId`, `type` e
			// `voiceTone` em volta de cada texto — 40-60% deste bloco era estrutura
			// que o modelo não usa para narrar. A janela (12 de ficção + 2 de sistema)
			// é a mesma; só o invólucro sumiu.
			role: 'user',
			content: `History (Context):\n${formatRecentMessagesForPrompt(gameState.messages, gameState.characters)}`,
		},
		{
			role: 'user',
			content: `Player Action: "${input}"`,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'gameMaster', // loop principal do jogo
			responseFormat: 'json',
		});

		if (!response.text) throw new Error('No response from AI');

		const raw = JSON.parse(cleanJsonString(response.text));
		const result = transformRawResponse(raw);

		return result;
	} catch (error) {
		console.error('OpenAI Error:', error);
		throw error;
	}
};

/**
 * Generates 5 contextual action options with probability data based on the current game state.
 * Each option has a chance of triggering a good or bad event.
 * @param apiKey - API Key.
 * @param gameState - Current game state with messages and characters.
 * @param language - Target language.
 * @returns Array of 5 ActionOption objects with probabilities.
 */
export const generateActionOptions = async (
	apiKey: string,
	gameState: GameState,
	language: Language
): Promise<ActionOption[]> => {
	if (isOfflineDesktop()) {
		const decision = createDesktopDecisionProvider();
		const text = createDesktopTextProvider();
		if (!decision || !text) throw new Error('OFFLINE_BRIDGE_MISSING: preload do Electron incompleto');
		const { generateOfflineOptions } = await import('../offline/actions/options');
		return generateOfflineOptions({ story: gameState, language, decision, text });
	}

	const contextPrompt = buildActionOptionsPrompt({ gameState, language });

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You generate RPG action options with risk/reward probabilities. Always respond with valid JSON containing exactly 5 options with probability data.',
		},
		{
			role: 'user',
			content: contextPrompt,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'actionOptions', // sugestões de ação do turno
			responseFormat: 'json',
		});

		const parsed = JSON.parse(cleanJsonString(response.text!));

		if (Array.isArray(parsed.options) && parsed.options.length >= OPTION_COUNT) {
			const mapped = parsed.options.slice(0, OPTION_COUNT).map((opt: any) => {
				const option: ActionOption = {
					text: opt.text || opt,
					goodChance: 0,
					badChance: 0,
					goodHint: opt.goodHint || '',
					badHint: opt.badHint || '',
					...(opt.intent && { intent: opt.intent }),
					...(opt.risks && { risks: opt.risks }),
					...(opt.costs && { costs: opt.costs }),
				};

				// O MOTOR escreve as duas chances. O modelo só rotulou o degrau.
				return applyDifficultyToOption(
					option,
					{ rung: opt.rung, reason: opt.reason, statKey: opt.statKey },
					gameState,
					{ goodChance: opt.goodChance, badChance: opt.badChance }
				);
			});
			// O d1.3-ultra decide a dificuldade final em UMA chamada para as N
			// opções; se a Decisions API não estiver disponível, os rótulos do
			// texto permanecem (o d1 é enriquecimento, não ponto único de falha).
			return scoreActionOptionsWithDecision(apiKey, gameState, mapped, language);
		}

		// Fallback generic options
		return getDefaultOptions(language);
	} catch (error) {
		console.error('Action Options Generation Failed:', error);
		return getDefaultOptions(language);
	}
};

/**
 * Result of analyzing a custom action's success/failure chances.
 */
export interface CustomActionAnalysisResult {
	/** Probabilidade de evento positivo (0-50%). Derivada pelo MOTOR de `rung`. */
	goodChance: number;
	/** Probabilidade de evento negativo (0-50%). Derivada pelo MOTOR de `rung`. */
	badChance: number;
	/** Descrição breve do potencial benefício */
	goodHint: string;
	/** Descrição breve do potencial prejuízo */
	badHint: string;
	/**
	 * Breve explicação do porquê das taxas atribuídas. É TAMBÉM a fonte de
	 * `DifficultyAssessment.reason` (≤ 12 palavras) — `ruling.reason` é outra
	 * coisa: o enum `RefusalReason` de S4. Os dois nomes colidem e não são a
	 * mesma informação.
	 */
	reasoning: string;

	// --- Onda 2, todos opcionais enquanto o prompt novo não estiver mesclado ---
	/**
	 * S4 — o veredito do Mestre sobre a ação DIGITADA. `'refuse'` NÃO consome
	 * turno, orçamento de cena, relógio, paciência nem sorteio: quem aplica essa
	 * regra dura é o motor de turno, não este módulo.
	 */
	ruling?: ActionRuling;
	/**
	 * S4 — o modelo devolveu `rung >= 7`: **impossível, não difícil** (T3.5).
	 * Não existe degrau 7; `evaluateRuling` transforma este sinal em
	 * `verdict: 'refuse'`. É o que a UI precisa repassar em
	 * `PlayerActionSubmission.rungOverflow` — quem aplica a regra dura é o portão
	 * do turno, não esta camada.
	 */
	rungOverflow?: boolean;
	/** Degrau cru devolvido pelo modelo, antes dos passos do motor. */
	rung?: DifficultyRung;
	/** `finalRung` depois dos passos, para `resolveAction` e para a UI. */
	finalRung?: DifficultyRung;
}

/**
 * Analyzes a custom action typed by the player and calculates success/failure probabilities.
 * Modelo e temperatura vem da tarefa `customActionAnalysis` no registry, que a
 * registra com `temperature: 0` justamente para o resultado ser deterministico.
 * `gpt-4.1-mini`, que esta linha citava, nao existe mais em lugar nenhum do app.
 * This prevents players from gaming the system by retrying until they get favorable odds.
 *
 * The analysis considers:
 * - Action complexity and difficulty
 * - Current game context (location, character state, inventory)
 * - Heavy context (missions, problems, concerns)
 * - Recent events and narrative flow
 *
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param customAction - The custom action text typed by the player.
 * @param gameState - Current game state for context.
 * @param language - Target language for hints.
 * @returns Analysis result with probabilities and hints.
 */
export const analyzeCustomAction = async (
	apiKey: string,
	customAction: string,
	gameState: GameState,
	language: Language
): Promise<CustomActionAnalysisResult> => {
	if (isOfflineDesktop()) {
		const decision = createDesktopDecisionProvider();
		if (!decision) throw new Error('OFFLINE_BRIDGE_MISSING: preload do Electron incompleto');
		const { analyzeOfflineAction } = await import('../offline/actions/customAction');
		const result = await analyzeOfflineAction({ story: gameState, action: customAction, language, decision });
		return result;
	}

	/*
	 * Decisão tipada primeiro: o d1.3-ultra responde veredito + dificuldade em uma
	 * chamada. Para `allow` com confiança, o MOTOR escreve as chances e nenhum
	 * texto do modelo entra no caminho. `translate`/`refuse` precisam de fala do
	 * mundo, então caem no caminho de chat abaixo.
	 */
	const decision = await analyzeActionWithDecision(apiKey, gameState, customAction, language);
	if (decision?.verdict === 'allow' && decision.rung !== undefined) {
		const { assessment: difficulty, rungOverflow } = assessDifficultyWithVeto(
			{ rung: decision.rung, reason: decision.reason, statKey: decision.statKey },
			gameState
		);
		if (!rungOverflow) {
			return {
				goodChance: difficulty.goodChance,
				badChance: difficulty.badChance,
				goodHint: '',
				badHint: '',
				reasoning: difficulty.reason,
				ruling: allowRuling(),
				rung: difficulty.rung,
				finalRung: difficulty.finalRung,
				rungOverflow: false,
			};
		}
	}

	const prompt = buildCustomActionAnalysisPrompt({
		gameState,
		customAction,
		language,
	});

	const schemaInstruction = `\n\nYou MUST respond with a valid JSON object following this exact schema:\n${JSON.stringify(
		customActionAnalysisSchema,
		null,
		2
	)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a game master analyzing custom player actions. Your analysis must be DETERMINISTIC - the same action in the same context should ALWAYS yield identical probabilities. Be fair but consider action complexity, feasibility, and context. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		// Temperatura vem do registry (customActionAnalysis = 0) para resultado determinístico
		const response = await queryLLM(apiKey, messages, {
			task: 'customActionAnalysis',
			responseFormat: 'json',
		});

		if (!response.text) {
			// Fallback to moderate default values
			return {
				goodChance: 15,
				badChance: 15,
				goodHint: '',
				badHint: '',
				reasoning: 'Unable to analyze action',
			};
		}

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const parsed: CustomActionAnalysisResponse & Record<string, any> = JSON.parse(cleanJsonString(response.text));

		const ruling: ActionRuling | undefined = parsed.ruling ? { ...parsed.ruling } : undefined;

		// Veto de S4: recusa não sorteia, e portanto não tem chance nenhuma.
		if (ruling?.verdict === 'refuse') {
			return {
				goodChance: 0,
				badChance: 0,
				goodHint: '',
				badHint: parsed.badHint || '',
				reasoning: parsed.reasoning || '',
				ruling,
			};
		}

		// Com `rung`, o MOTOR escreve as chances pela tabela de S3.2. Sem ele —
		// enquanto o prompt novo não estiver mesclado —, os números do modelo
		// valem, só re-clampados.
		if (typeof parsed.rung === 'number') {
			const { assessment: difficulty, rungOverflow } = assessDifficultyWithVeto(
				{ rung: parsed.rung, reason: parsed.reasoning, statKey: parsed.statKey },
				gameState
			);

			/*
			 * T3.5 — `rung >= 7` não é dificuldade, é impossível: o sinal vira
			 * `verdict: 'refuse'` em S4. A ação impossível **não recebe odds
			 * jogáveis** (good/bad 0) porque nada aqui vai ser sorteado; entregar
			 * as odds do degrau normalizado 6 punha o jogador a apostar 8/50 numa
			 * parede. `finalRung` também não vai: não há degrau a exibir.
			 */
			if (rungOverflow) {
				return {
					goodChance: 0,
					badChance: 0,
					goodHint: parsed.goodHint || '',
					badHint: parsed.badHint || '',
					reasoning: difficulty.reason,
					...(ruling && { ruling }),
					rungOverflow: true,
				};
			}

			return {
				goodChance: difficulty.goodChance,
				badChance: difficulty.badChance,
				goodHint: parsed.goodHint || '',
				badHint: parsed.badHint || '',
				reasoning: difficulty.reason,
				...(ruling && { ruling }),
				rung: difficulty.rung,
				finalRung: difficulty.finalRung,
				rungOverflow: false,
			};
		}

		const chances = clampChances(parsed.badChance ?? 15, parsed.goodChance ?? 15);
		return {
			goodChance: chances.goodChance,
			badChance: chances.badChance,
			goodHint: parsed.goodHint || '',
			badHint: parsed.badHint || '',
			reasoning: parsed.reasoning || '',
			...(ruling && { ruling }),
		};
	} catch (error) {
		console.error('Custom Action Analysis Failed:', error);
		// Return moderate default values on error
		return {
			goodChance: 15,
			badChance: 15,
			goodHint: '',
			badHint: '',
			reasoning: 'Analysis failed, using default values',
		};
	}
};

/**
 * Returns default action options as fallback with neutral probabilities.
 *
 * O app suporta seis idiomas (`Language` em `types.ts`) e este mapa tinha três.
 * O jogador que escolhesse francês, russo ou chinês e caísse no fallback — que é
 * o que acontece toda vez que a geração de opções falha — recebia cinco botões
 * em inglês no meio da história dele. O `Record<Language, string[]>` já
 * denunciava a falta em compilação; era um dos 29 erros de `tsc` do repositório.
 */
const getDefaultOptions = (language: Language): ActionOption[] => {
	const defaults: Record<Language, string[]> = {
		en: ['Look around', 'Talk to someone', 'Move forward', 'Check inventory', 'Wait and observe'],
		pt: ['Olhar ao redor', 'Falar com alguém', 'Seguir em frente', 'Verificar inventário', 'Esperar e observar'],
		es: ['Mirar alrededor', 'Hablar con alguien', 'Avanzar', 'Revisar inventario', 'Esperar y observar'],
		fr: ['Regarder autour de soi', 'Parler à quelqu’un', 'Avancer', 'Vérifier l’inventaire', 'Attendre et observer'],
		ru: ['Осмотреться', 'Заговорить с кем-нибудь', 'Идти вперёд', 'Проверить инвентарь', 'Подождать и понаблюдать'],
		zh: ['环顾四周', '与人交谈', '继续前进', '查看物品栏', '等待并观察'],
	};
	const texts = defaults[language] || defaults.en;
	return texts.map((text) => ({
		text,
		goodChance: 10,
		badChance: 5,
		goodHint: '',
		badHint: '',
	}));
};
