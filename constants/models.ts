/**
 * @fileoverview Model Registry — qual modelo, de qual provedor, com quanto raciocínio.
 * @module constants/models
 *
 * Ponto ÚNICO de decisão de modelo. Nenhum outro arquivo deve conter o nome de um
 * modelo em literal.
 *
 * ESTADO (2026-12-12):
 * - texto: `deepseek/deepseek-v4.1-flash-1017` em TODAS as tarefas;
 * - decisão: `liquid/d1.3-ultra` na Decisions API (não é chat, não gera texto);
 * - imagem: `google/gemini-nano-banana-3` em 1K, sem 4K.
 *
 * Raciocínio: o modelo declara `[max, high, low, none]`. O vocabulário interno
 * continua `xhigh` (traduzido para `max` no adapter) e `minimal` (raciocínio
 * desligado). `low`/`medium` não fazem parte de `ReasoningEffort` para manter o
 * tipo fechado e evitar valores inválidos vindos de JavaScript/`as`.
 *
 * O que NÃO está provado: nenhuma chamada real com chave válida neste ambiente.
 * `scripts/verify-providers.ts` existe para isso; os testes cobrem o corpo real
 * da requisição com `fetch` mockado.
 */

import type { ImageAspect, ProviderId, ReasoningEffort } from '../services/providers/contracts';

/**
 * O provedor obrigatório. Toda capacidade (texto, imagem, voz, transcrição) sai daqui.
 * Nenhum código deve tratar isto como configurável em runtime.
 */
export const PRIMARY_PROVIDER: ProviderId = 'openrouter';

/**
 * OpenCode Zen é alternativa OPCIONAL e desativada por padrão. Mantida apenas para
 * não perder a implementação; não deve estar em nenhum caminho de execução.
 */
export const OPENCODE_ZEN_ENABLED = false;

/**
 * Modelo de texto do site, decidido pelo dono em 2026-12-12:
 * `deepseek/deepseek-v4.1-flash-1017`.
 *
 * Contexto 1.048.576, saída máxima 393.216, entrada text+image. O modelo
 * declara `reasoning.supported_efforts = [max, high, low, none]` — o adapter
 * traduz o nosso vocabulário (`xhigh`→`max`, `minimal`→desligado).
 *
 * As três chaves continuam existindo porque o registry e os testes falam
 * `pro`/`flash`/`geminiFlash`; todas apontam para o MESMO id. Não são tiers.
 */
export const TEXT_MODELS = {
	default: 'deepseek/deepseek-v4.1-flash-1017',
	pro: 'deepseek/deepseek-v4.1-flash-1017',
	flash: 'deepseek/deepseek-v4.1-flash-1017',
	geminiFlash: 'deepseek/deepseek-v4.1-flash-1017',
} as const;

/**
 * Esforços que o DeepSeek V4 realmente aceita, conforme `GET /models`.
 * O adapter deve usar esta lista para NUNCA enviar um valor inválido.
 */
export const DEEPSEEK_SUPPORTED_EFFORTS = ['max', 'high', 'low'] as const;

/** O que o modelo usa quando o campo é omitido. */
export const DEEPSEEK_DEFAULT_EFFORT = 'high';

/**
 * Tradução do nosso vocabulário para a API NATIVA da DeepSeek, onde o topo se
 * chama `max`. No OpenRouter o valor normalizado é o próprio `xhigh`.
 */
export const DEEPSEEK_NATIVE_EFFORT_ALIAS: Partial<Record<ReasoningEffort, string>> = {
	xhigh: 'max',
	high: 'high',
};

/**
 * Esforcos que o Gemini Flash realmente aceita, conforme GET /models.
 * Raciocinio e OBRIGATORIO (mandatory: true) — 'minimal' e o nivel mais
 * baixo, nao o desligamento.
 */
export const GEMINI_SUPPORTED_EFFORTS = ['high', 'medium', 'low', 'minimal'] as const;

/** O que o Gemini Flash usa quando o campo e omitido. */
export const GEMINI_DEFAULT_EFFORT = 'medium';

/**
 * Modelo de DECISÃO do site (Liquid AI). Não gera texto: roda na Decisions API
 * (`POST /api/alpha/decisions`) e devolve `noul`/`choice`/`score` com
 * probabilidade. O motor do jogo continua dono das porcentagens.
 */
export const DECISION_MODEL = 'liquid/d1.3-ultra';

/**
 * Modelos de imagem no OpenRouter, em ordem de preferência.
 * O provedor tenta o primeiro e desce a lista quando há falha recuperável.
 *
 * ORDEM: O primeiro é o MAIS RÁPIDO — o pedido do usuário é "modelo mais
 * rápido". O Gemini Flash Image tem "flash" no nome, ~10s medidos
 * (PicFlex, 03/06/2026) e foi desenhado pelo Google para baixa latência.
 * Os três seguintes são os chineses de custo-benefício, na mesma ordem de
 * antes (ver `docs/image-model-selection.md`).
 */
export const IMAGE_MODEL_CHAIN = [
	/**
	 * Google Nano Banana 3 — geração BARATA em 1K ($0,0336/imagem no padrão;
	 * ~$0,038–$0,068 com tokens de raciocínio). O dono pediu Nano Banana 3,
	 * sem 4K: `IMAGE_RESOLUTION` fica em 1K e não há fallback 4K na cadeia.
	 */
	'google/gemini-nano-banana-3',
] as const;

/**
 * Aspecto do contrato → valor aceito pelo campo `aspect_ratio` de
 * `POST /images/generations`. Os três valores são suportados por TODOS os
 * modelos de `IMAGE_MODEL_CHAIN` (verificado por sondagem).
 */
export const IMAGE_ASPECT_RATIO: Record<ImageAspect, string> = {
	/** Retrato de personagem. */
	square: '1:1',
	/** Fundo de cenário. */
	landscape: '16:9',
	/** Item ou carta vertical. */
	portrait: '9:16',
};

/**
 * Resolução pedida a `POST /images/generations`, no campo `resolution` do corpo.
 *
 * O NOME DO CAMPO E O ENUM foram sondados em 2026-08-06, e a sondagem é citável:
 * a rota valida o corpo ANTES de autenticar, então
 * `{"model":"qwen/qwen-image-3","prompt":"x","resolution":"9K"}` devolve
 * `400 ZodError` com `"values": ["512","1K","2K","4K"]` no `path: ["resolution"]`,
 * enquanto o mesmo corpo com `"1K"` passa da validação e para no `401`. Cada
 * modelo aceita um subconjunto desse enum — via `GET /images/models/{id}/endpoints`:
 *
 *     google/gemini-nano-banana-3 → ['1K','2K','4K','8K'] (o modelo é novo;
 *     a cadeia usa SÓ 1K por decisão de custo do dono)
 *
 * Escolhemos `1K` mesmo assim, e o motivo NÃO é preço — é bytes persistidos:
 *
 * - 2K tem EXATAMENTE 4x os pixels de 1K (2048²/1024² = 4).
 * - As imagens viram data URI base64 (`avatarBase64`, `Location.backgroundImage`)
 *   e vão para o IndexedDB. Base64 custa mais 4/3 (~1,333x) sobre o binário.
 * - `dbService.saveGame` (services/db.ts) reescreve TODA linha de personagem e
 *   TODA linha de local a cada save. Cada imagem é re-serializada em cada save,
 *   então o custo de 2K é 4x por save, não 4x uma vez.
 * - E não há ganho visível: o avatar renderiza a 64 CSS px no desktop
 *   (`ChatBubble.view.tsx`, `md:h-16 md:w-16`) — 1K já é 8x superamostrado por
 *   lado; e o fundo de local fica sob um overlay de 85% de opacidade
 *   (`App.tsx`), ou seja, só 15% do sinal chega ao olho.
 *
 * Em preço, 2K custa $0,0504 e 4K custa $0,113 por imagem no Nano Banana 3 —
 * o dono pediu explicitamente "gerações baratas, não 4K". 1K é o teto.
 */
export const IMAGE_RESOLUTION = '1K';

/**
 * Resolucao dedicada para avatares de personagem.
 *
 * O Nano Banana 3 começa em 1K; 512 não é uma resolução válida para ele.
 * Usar 1K no avatar mantém UMA cadeia e uma única resolução paga.
 */
export const IMAGE_RESOLUTION_AVATAR = '1K';

/**
	/**
	 * Modelos de voz no OpenRouter, em ordem de preferência.
	 *
	 * `openai/gpt-audio-mini` e `openai/gpt-audio` estavam aqui e NÃO funcionam com
	 * `POST /audio/speech` (400 "Model does not exist"). Eles são modelos de CHAT
	 * com saída de áudio (`?output_modalities=audio`, 4 modelos), não modelos de TTS
	 * dedicados (`?output_modalities=speech`, 19 modelos). A rota `/audio/speech` só
	 * aceita os segundos.
	 *
	 * Escolha dos três, sondada em 2026-08-06 contra `GET /models?output_modalities=speech`:
	 *
	 * - PRIMÁRIO: `hexgrad/kokoro-82m` — 82M params, o menor e mais rápido do catálogo
	 *   inteiro. $0,62/M de texto de entrada (completion: 0). 8 idiomas incluindo PT-BR,
	 *   55 vozes. O mais barato dos 19.
	 *
	 * - FALLBACK 1: `microsoft/mai-voice-2-flash` — "low-latency" explícito na descrição.
	 *   Microsoft, $15/M, 4 vozes. Fornecedor diferente do primário (hexgrad é community;
	 *   Microsoft é big-tech americana).
	 *
	 * - FALLBACK 2: `qwen/qwen-audio-3.0-tts-flash` — "fast, cost-efficient", Alibaba
	 *   (chinês). $15/M, 2 vozes. Disjuntor chinês: cobre uma pane que derrube hexgrad
	 *   E Microsoft ao mesmo tempo, e é o que o usuário pediu ("modelo chinês de
	 *   custo-benefício"). Ver `docs/openrouter-capabilities.md`.
	 *
	 * A base de cobrança destes três é token de TEXTO de entrada (completion: $0),
	 * não token de áudio de saída como era com `gpt-audio-mini`. Para fala curta de
	 * NPC (~100-500 chars), a diferença de custo é desprezível: ~$0,00003–$0,0003
	 * por turno com kokoro, contra ~$0,0002–$0,001 com gpt-audio-mini a $2,40/M de
	 * áudio. O que decide é a latência, e 82M params contra modelos de chat
	 * multimodais de bilhões de params é a diferença que o jogador sente.
	 */
export const SPEECH_MODEL_CHAIN = [
	'hexgrad/kokoro-82m',
	'microsoft/mai-voice-2-flash',
	'qwen/qwen-audio-3.0-tts-flash',
] as const;

/** Modelo de transcrição no OpenRouter (rota `POST /audio/transcriptions`). */
export const TRANSCRIPTION_MODEL = 'openai/gpt-audio-mini';

/**
 * Alternativa de transcrição, escolhida por MODALIDADE E PREÇO — não por
 * palavra-chave na descrição.
 *
 * A lista real: `GET /models?input_modalities=audio` devolve 26 modelos. Os que
 * declaram preço próprio de áudio no campo `pricing.audio` (sondado 2026-08-06):
 *
 *     google/gemini-3.5-flash-lite         $0,30/M   ← escolhido
 *     google/gemini-3.1-flash-lite         $0,50/M
 *     openai/gpt-audio-mini                $0,60/M   ← já é o principal
 *     openai/gpt-audio                    $32,00/M
 *     mistralai/voxtral-small-24b-2507   $100,00/M
 *
 * `gemini-3.5-flash-lite` é **333x mais barato** que o `voxtral-small-24b-2507`
 * que ocupava esta linha antes, e ainda por cima é METADE do preço do principal.
 * O voxtral tinha sido escolhido por ser "o único que se declara ASR na
 * descrição" — critério de palavra-chave, que selecionou o modelo MAIS CARO do
 * catálogo inteiro. Corrigido.
 *
 * É de outro fornecedor que o principal (Google vs OpenAI), que é o ponto de um
 * fallback: uma pane na OpenAI não o derruba junto.
 *
 * Descartados apesar de mais baratos no `prompt`: `xiaomi/mimo-v2.5` ($0,14/M),
 * `thinkingmachines/inkling-small` ($0,50/M) e
 * `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` ($0) aceitam áudio na
 * entrada mas **não declaram `pricing.audio`** — a tarifa do token de áudio é
 * desconhecida, então a conta não fecha. Não se escolhe fallback no escuro.
 *
 * ⚠️ NÃO PROVADO: `POST /audio/transcriptions` autentica ANTES de validar o
 * corpo (401 sem chave, sondado), então não dá para confirmar sem chave que a
 * rota aceita um modelo Google. Se recusar, este fallback tem de entrar por
 * `/chat/completions` com o áudio como content part. O adapter precisa prever
 * as duas formas.
 */
export const TRANSCRIPTION_FALLBACK_MODEL = 'google/gemini-3.5-flash-lite';

/** Toda tarefa de LLM do jogo. Adicionar aqui obriga a decidir o modelo. */
export type AiTask =
	// --- Loop de jogo (o que o jogador sente a cada turno) ---
	| 'gameMaster'
	| 'customActionAnalysis'
	| 'actionOptions'
	| 'playerMessageProcessing'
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
 * "reasoning no máximo sempre pra pensar, e para coisas simples no mínimo possível" —
 * limitada aos valores que o DeepSeek V4 de fato aceita (`xhigh`, `high`) mais o
 * desligamento explícito (`minimal`).
 */
export const TASK_MODELS: Record<AiTask, TaskModelConfig> = {
	// ---- xhigh + Pro: o turno do jogo e a criação do mundo ----
	gameMaster: { model: TEXT_MODELS.pro, reasoningEffort: 'xhigh', temperature: 0.6, responseFormat: 'json' },
	storyBlueprint: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0.8, responseFormat: 'json' },
	startingLocation: {
		model: TEXT_MODELS.geminiFlash,
		reasoningEffort: 'high',
		temperature: 0.7,
		responseFormat: 'json',
	},
	playerSheet: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0.6, responseFormat: 'json' },
	supportingNPCs: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0.8, responseFormat: 'json' },
	openingNarration: {
		model: TEXT_MODELS.geminiFlash,
		reasoningEffort: 'high',
		temperature: 0.8,
		responseFormat: 'json',
	},
	questHooks: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0.7, responseFormat: 'json' },
	gridSeed: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0, responseFormat: 'json' },
	universeContext: {
		model: TEXT_MODELS.pro,
		reasoningEffort: 'xhigh',
		temperature: 0.7,
		responseFormat: 'text',
		maxTokens: 8000,
	},

	// ---- high + Pro: exige julgamento, mas não define a partida ----
	customActionAnalysis: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0, responseFormat: 'json' },
	heavyContext: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0, responseFormat: 'json' },
	gridUpdate: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0, responseFormat: 'json' },
	onboarding: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0.5, responseFormat: 'json' },
	narrativeStyleStep: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 0.4, responseFormat: 'json' },
	narrativeStyleNormalize: {
		model: TEXT_MODELS.pro,
		reasoningEffort: 'high',
		temperature: 0.2,
		responseFormat: 'text',
	},
	imagePromptRewrite: { model: TEXT_MODELS.pro, reasoningEffort: 'high', temperature: 1, responseFormat: 'text' },
	/**
	 * As opções que o jogador LÊ E ESCOLHE a cada turno. Pro com raciocínio
	 * LIGADO: a qualidade das escolhas oferecidas é o que define o jogo, e o
	 * usuário pediu Pro. `high` (o default do próprio modelo) em vez de `xhigh`
	 * porque roda a cada turno e a diferença não paga a latência; o que não se
	 * podia era desligar. Custa ~6x um turno em Flash — ~$0,0022 a mais por
	 * turno, menos que 1/10 de uma imagem gerada.
	 */
	actionOptions: { model: TEXT_MODELS.geminiFlash, reasoningEffort: 'high', temperature: 0.7, responseFormat: 'json' },
	/**
	 * A mensagem do jogador REESCRITA na voz do personagem e do universo — mais o
	 * tom emocional que vai para o TTS. É o texto que ele LÊ de volta na tela a
	 * cada turno, não um rótulo interno.
	 *
	 * Antes reaproveitava `textClassification`, e o preço disso era exato: Flash,
	 * raciocínio DESLIGADO e `temperature: 0`. Determinismo total é o que se quer
	 * de um classificador e é o oposto do que se quer de prosa — o prompt
	 * (`prompts/playerMessageProcessing.prompt.ts`) manda adaptar registro
	 * ("fantasia medieval → fala arcaica"), respeitar a personalidade do
	 * personagem e escolher entre dez tons emocionais.
	 *
	 * Pro, portanto, como toda superfície que o jogador lê. `high` e não `xhigh`
	 * pelo mesmo motivo de `actionOptions`: roda a cada turno e a latência pesa;
	 * o que não se podia era desligar. `temperature: 0.7` acompanha
	 * `actionOptions` — é a temperatura das outras saídas em prosa curta daqui.
	 */
	playerMessageProcessing: {
		model: TEXT_MODELS.pro,
		reasoningEffort: 'high',
		temperature: 0.7,
		responseFormat: 'json',
	},

	// ---- minimal + Flash: inerte ao jogador. Raciocinar aqui é desperdício ----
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

/**
 * Base URLs. Não devem aparecer em nenhum outro arquivo.
 * `opencodeZen` só é alcançável se `OPENCODE_ZEN_ENABLED` virar `true`.
 */
export const PROVIDER_BASE_URLS = {
	openRouter: 'https://openrouter.ai/api/v1',
	opencodeZen: 'https://opencode.ai/zen/v1',
} as const;

/**
 * Chaves de `localStorage` das credenciais do usuário.
 *
 * Só `openrouter` importa: é a chave ÚNICA do app. As outras existem para
 * migração e para a alternativa desativada.
 */
export const CREDENTIAL_STORAGE_KEYS = {
	/** A única chave que o app pede ao jogador. */
	openrouter: 'storywell_openrouter_key',
	/** Alternativa opcional, desativada por padrão. */
	opencode: 'storywell_opencode_key',
	/** Chave OpenAI da versão anterior — lida uma vez para migração, depois removida. */
	legacyOpenAi: 'infinitum_api_key',
} as const;
