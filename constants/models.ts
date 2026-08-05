/**
 * @fileoverview Model Registry — qual modelo, de qual provedor, com quanto raciocínio.
 * @module constants/models
 *
 * Ponto ÚNICO de decisão de modelo. Nenhum outro arquivo deve conter o nome de um
 * modelo em literal. Antes desta refatoração havia nomes espalhados por
 * `openaiClient.ts`, `storyInitialization.ts` e `utils/ai.ts`.
 *
 * Política de raciocínio (DeepSeek V4):
 * - **xhigh** — o turno do jogo e a criação do mundo. São as decisões que o jogador
 *   sente: coerência de estado, consequência, ritmo. Vale pagar o pensamento.
 * - **high / medium** — análises com resposta certa mas contexto largo.
 * - **low / minimal** — tarefas mecânicas de formato. Raciocinar aqui é desperdício
 *   de latência e de dinheiro num loop que roda a cada turno.
 */

import type { ReasoningEffort } from '../services/providers/contracts';

/** Modelos de texto no OpenCode Zen. Ambos com 1M de contexto. */
export const TEXT_MODELS = {
	/** 1.6T params (49B ativados). Raciocínio profundo, agentes de horizonte longo. */
	pro: 'deepseek-v4-pro',
	/** 284B params (13B ativados). Alta vazão, baixa latência. */
	flash: 'deepseek-v4-flash',
} as const;

/**
 * Modelos de imagem no OpenRouter, em ordem de preferência.
 * O provedor tenta o primeiro e desce a lista quando há falha recuperável.
 */
export const IMAGE_MODEL_CHAIN = [
	'google/gemini-3-pro-image',
	'openai/gpt-image-2',
	'black-forest-labs/flux.2-pro',
	'google/gemini-3.1-flash-image',
] as const;

/** Modelos de voz no OpenRouter, em ordem de preferência. */
export const SPEECH_MODEL_CHAIN = ['openai/gpt-audio-mini', 'openai/gpt-audio'] as const;

/** Modelo de transcrição no OpenRouter. */
export const TRANSCRIPTION_MODEL = 'openai/gpt-audio-mini';

/** Toda tarefa de LLM do jogo. Adicionar aqui obriga a decidir o modelo. */
export type AiTask =
	// --- Loop de jogo (o que o jogador sente a cada turno) ---
	| 'gameMaster'
	| 'customActionAnalysis'
	| 'actionOptions'
	| 'textClassification'
	| 'heavyContext'
	| 'gridUpdate'
	// --- Criação de mundo (uma vez por campanha) ---
	| 'storyBlueprint'
	| 'startingLocation'
	| 'playerSheet'
	| 'supportingNPCs'
	| 'openingNarration'
	| 'questHooks'
	| 'gridSeed'
	| 'universeContext'
	// --- Onboarding e estilo ---
	| 'onboarding'
	| 'narrativeStyleStep'
	| 'narrativeStyleNormalize'
	// --- Cosmético ---
	| 'themeColors'
	| 'colorsOnly'
	| 'fontOnly'
	// --- Auxiliares ---
	| 'imagePromptRewrite'
	| 'keyValidation';

export interface TaskModelConfig {
	model: string;
	reasoningEffort: ReasoningEffort;
	temperature: number;
	responseFormat: 'json' | 'text';
	/** Teto de saída. Ausente = deixa o provedor decidir. */
	maxTokens?: number;
}

/**
 * O registry. A coluna `reasoningEffort` é a resposta direta ao requisito
 * "reasoning no máximo sempre pra pensar, e para coisas simples no mínimo possível".
 */
export const TASK_MODELS: Record<AiTask, TaskModelConfig> = {
	// ---- xhigh: as decisões que definem a partida ----
	gameMaster: { model: TEXT_MODELS.pro, reasoningEffort: 'xhigh', temperature: 0.6, responseFormat: 'json' },
	storyBlueprint: { model: TEXT_MODELS.pro, reasoningEffort: 'xhigh', temperature: 0.8, responseFormat: 'json' },

	// ---- high: análise com resposta certa, contexto largo ----
	customActionAnalysis: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0, responseFormat: 'json' },
	openingNarration: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0.8, responseFormat: 'json' },
	questHooks: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0.7, responseFormat: 'json' },
	universeContext: {
		model: TEXT_MODELS.pro,
		reasoningEffort: 'high',
		temperature: 0.7,
		responseFormat: 'text',
		maxTokens: 8000,
	},

	// ---- medium: estrutura de mundo e manutenção de estado ----
	startingLocation: { model: TEXT_MODELS.pro, reasoningEffort: 'medium', temperature: 0.7, responseFormat: 'json' },
	playerSheet: { model: TEXT_MODELS.pro, reasoningEffort: 'medium', temperature: 0.6, responseFormat: 'json' },
	supportingNPCs: { model: TEXT_MODELS.pro, reasoningEffort: 'medium', temperature: 0.8, responseFormat: 'json' },
	heavyContext: { model: TEXT_MODELS.pro, reasoningEffort: 'medium', temperature: 0, responseFormat: 'json' },
	gridUpdate: { model: TEXT_MODELS.pro, reasoningEffort: 'medium', temperature: 0, responseFormat: 'json' },
	gridSeed: { model: TEXT_MODELS.flash, reasoningEffort: 'medium', temperature: 0, responseFormat: 'json' },

	// ---- low: roda a cada turno, precisa ser barato e rápido ----
	actionOptions: { model: TEXT_MODELS.flash, reasoningEffort: 'low', temperature: 0.7, responseFormat: 'json' },
	onboarding: { model: TEXT_MODELS.flash, reasoningEffort: 'low', temperature: 0.5, responseFormat: 'json' },
	narrativeStyleStep: { model: TEXT_MODELS.flash, reasoningEffort: 'low', temperature: 0.4, responseFormat: 'json' },
	narrativeStyleNormalize: {
		model: TEXT_MODELS.flash,
		reasoningEffort: 'low',
		temperature: 0.2,
		responseFormat: 'text',
	},
	imagePromptRewrite: { model: TEXT_MODELS.flash, reasoningEffort: 'low', temperature: 1, responseFormat: 'text' },

	// ---- minimal: formato puro, raciocinar aqui é desperdício ----
	textClassification: { model: TEXT_MODELS.flash, reasoningEffort: 'minimal', temperature: 0, responseFormat: 'json' },
	themeColors: { model: TEXT_MODELS.flash, reasoningEffort: 'minimal', temperature: 0.3, responseFormat: 'json' },
	colorsOnly: { model: TEXT_MODELS.flash, reasoningEffort: 'minimal', temperature: 0.3, responseFormat: 'json' },
	fontOnly: { model: TEXT_MODELS.flash, reasoningEffort: 'minimal', temperature: 0.3, responseFormat: 'json' },
	keyValidation: {
		model: TEXT_MODELS.flash,
		reasoningEffort: 'minimal',
		temperature: 0,
		responseFormat: 'text',
		maxTokens: 1,
	},
};

/** Base URLs. Não devem aparecer em nenhum outro arquivo. */
export const PROVIDER_BASE_URLS = {
	opencodeZen: 'https://opencode.ai/zen/v1',
	openRouter: 'https://openrouter.ai/api/v1',
} as const;

/** Chaves de `localStorage` das credenciais do usuário. */
export const CREDENTIAL_STORAGE_KEYS = {
	opencode: 'storywell_opencode_key',
	openrouter: 'storywell_openrouter_key',
	/** Chave OpenAI da versão anterior — lida uma vez para migração, depois removida. */
	legacyOpenAi: 'infinitum_api_key',
} as const;
