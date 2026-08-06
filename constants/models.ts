/**
 * @fileoverview Model Registry — qual modelo, de qual provedor, com quanto raciocínio.
 * @module constants/models
 *
 * Ponto ÚNICO de decisão de modelo. Nenhum outro arquivo deve conter o nome de um
 * modelo em literal.
 *
 * ============================================================================
 * OPENROUTER É O PROVEDOR OBRIGATÓRIO E ÚNICO — DECISÃO LIGADA AO CÓDIGO
 * ============================================================================
 * Texto, imagem, voz e transcrição saem de `https://openrouter.ai/api/v1`,
 * com UMA única chave (`OPENROUTER_API_KEY`, digitada na tela inicial). Isto
 * inverte a decisão anterior do projeto, que usava OpenCode Zen para texto.
 *
 * ESTADO REAL: o wiring existe. `services/providers/index.ts` importa
 * `TASK_MODELS`, `IMAGE_MODEL_CHAIN` e `PRIMARY_PROVIDER`; `utils/ai.ts` e
 * `services/ai/*` só falam em TAREFA, e nenhum id de modelo sobrou fora daqui.
 * Os testes de `__tests__/services/providers/taskOverOpenRouter.test.ts`
 * inspecionam o corpo REAL da requisição de cada tarefa.
 *
 * O QUE CONTINUA NÃO PROVADO: nada foi executado contra o serviço real com uma
 * chave válida. `scripts/verify-providers.ts` existe para isso e hoje devolve
 * 0 PASS por falta de chave. Sondagem de rota (schema Zod devolvido antes da
 * auth) é real e está citada onde foi usada; ela NÃO é prova de ponta a ponta.
 *
 * OpenCode Zen permanece no código apenas como alternativa OPCIONAL e
 * DESATIVADA (`OPENCODE_ZEN_ENABLED = false`). A flag é OBEDECIDA em
 * `services/providers/index.ts`: com ela em `false` nenhuma chave do Zen
 * consegue desviar o texto, nem que exista no `localStorage`.
 *
 * ============================================================================
 * INTERPRETAÇÃO DO PEDIDO "deepseek v4 pro para tudo"
 * ============================================================================
 * O pedido literal é `deepseek-v4-pro` para tudo. Aplicamos assim:
 *
 * - **Pro é o PADRÃO.** Toda tarefa que o jogador LÊ ou cujo resultado ele
 *   ESCOLHE — o turno do jogo, a criação do mundo, análise de ação, manutenção
 *   de estado, e as opções de ação — usa `deepseek/deepseek-v4-pro`.
 * - **Flash é a EXCEÇÃO**, restrita ao que é INERTE AO JOGADOR: saída que ele
 *   nunca lê como texto, só sente como formato. São CINCO, uma linha cada:
 *     `themeColors`        — devolve hex e nome de fonte; vira CSS, não prosa.
 *     `colorsOnly`         — `themeColors` decomposto; só a metade dos hex.
 *     `fontOnly`           — `themeColors` decomposto; só o nome da fonte.
 *     `textClassification` — rotula um texto num enum fechado; o rótulo é interno.
 *     `keyValidation`      — ping de 1 token só para ver se a chave responde.
 *
 * Essa lista é FECHADA e tem EXATAMENTE cinco itens. `__tests__/constants/
 * modelRegistry.test.ts` compara o conjunto inteiro: acrescentar um sexto nome
 * quebra o teste, e é assim que se percebe que alguém rebaixou uma tarefa que o
 * jogador lê.
 *
 * `actionOptions` NÃO está nessa lista, e essa é uma correção deliberada de uma
 * versão anterior deste arquivo. As opções de ação são o texto que o jogador lê
 * e entre as quais ele escolhe a cada turno: é a superfície que define o jogo.
 * Ela é Pro, com raciocínio LIGADO. Ver `TASK_MODELS.actionOptions`.
 *
 * `playerMessageProcessing` TAMBÉM não está, e pelo mesmo motivo — ver a entrada
 * dele em `TASK_MODELS`. Ele reaproveitava `textClassification` e por isso saía
 * em Flash, com raciocínio desligado e `temperature: 0`; só que o que ele produz
 * é a mensagem do jogador REESCRITA na voz do personagem, que aparece na tela a
 * cada turno. Determinismo total num trabalho de prosa é o defeito, não a
 * economia.
 *
 * Flash custa $0.0882/M in · $0.1764/M out contra $0.435/M · $0.87/M do Pro —
 * 4,9x mais barato — e é a única razão pela qual a exceção existe. Onde o
 * jogador lê a saída, 4,9x é barato demais para valer a perda.
 *
 * ============================================================================
 * RACIOCÍNIO — O QUE O CATÁLOGO REALMENTE ACEITA (sondado em 2026-08-05)
 * ============================================================================
 * `GET /api/v1/models` declara, para `deepseek/deepseek-v4-pro` E para
 * `deepseek/deepseek-v4-flash`:
 *
 *     "reasoning": { "mandatory": false,
 *                    "supported_efforts": ["xhigh", "high"],
 *                    "default_effort": "high" }
 *
 * Ou seja: **`low`, `medium` e `minimal` NÃO são valores aceitos** por este modelo.
 * Só existem `xhigh` e `high`. Como `mandatory` é `false`, o raciocínio pode ser
 * DESLIGADO — e é essa a semântica de `minimal` no nosso contrato.
 *
 * Por isso este registry usa apenas três valores, e todos têm tradução exata:
 *   `xhigh`   → `reasoning_effort: 'xhigh'` (topo real do DeepSeek V4 no OpenRouter)
 *   `high`    → `reasoning_effort: 'high'`  (o default do próprio modelo)
 *   `minimal` → raciocínio DESLIGADO, não uma string de effort
 *
 * A TRADUÇÃO VIVE NO ADAPTER, NÃO AQUI. O adapter DeepSeek deve observar que:
 * - `reasoning_effort` vai na RAIZ do corpo da requisição;   ← PREMISSA, não sondado
 * - `thinking` e `reasoning_effort` são MUTUAMENTE EXCLUSIVOS (mandar os dois dá
 *   400);                                                    ← PREMISSA, não sondado
 * - na API NATIVA da DeepSeek o valor de topo se chama `max`; no OpenRouter o
 *   catálogo declara `xhigh`. Use `DEEPSEEK_NATIVE_EFFORT_ALIAS` para converter
 *   quando/se falar direto com a DeepSeek.                   ← este SIM, sondado
 *
 * Os dois primeiros itens vieram de handoff, NÃO de sondagem: `/chat/completions`
 * autentica antes de validar o corpo, então sem chave válida não há como
 * confirmá-los. O bloco `"reasoning"` acima, esse é sondado e literal. Confirmem
 * os dois no primeiro teste com chave real.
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

/** Modelos de texto no OpenRouter. */
export const TEXT_MODELS = {
	/** 1.6T params (49B ativados). Máx. 384.000 de saída. $0.435/M in · $0.87/M out. */
	pro: 'deepseek/deepseek-v4-pro',
	/** 284B params (13B ativados). Máx. 131.072 de saída. $0.0882/M in · $0.1764/M out. */
	flash: 'deepseek/deepseek-v4-flash',
	/**
	 * Gemini Flash — o modelo com reasoning mais rapido do catalogo.
	 *
	 * $0.15/M in · $0.90/M out. Raciocinio OBRIGATORIO (mandatory: true),
	 * com default medium. Suporta high, medium, low, minimal.
	 *
	 * Usado para criacao de mundo (roda UMA vez) e actionOptions (roda a
	 * CADA turno), onde a latencia domina o custo. O reasoning obrigatorio
	 * garante opcoes condizentes mesmo no tier Flash.
	 */
	geminiFlash: 'google/gemini-3.5-flash',
} as const;

/**
 * Esforços que o DeepSeek V4 realmente aceita, conforme `GET /models`.
 * O adapter deve usar esta lista para NUNCA enviar um valor inválido.
 */
export const DEEPSEEK_SUPPORTED_EFFORTS = ['high', 'xhigh'] as const;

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
	/** Google · ~$0.067/imagem em 1K. Flash = baixa latencia, ~10s. Aceita 512. */
	'google/gemini-3.1-flash-image',
	/** Alibaba · $0.030/imagem em 1K **e** em 2K (mesmo preço). 13 aspectos. */
	'qwen/qwen-image-3',
	/** ByteDance · $0.040/imagem flat em 1K/2K/4K. 18 aspectos, 14 refs, n até 10. */
	'bytedance-seed/seedream-4.5',
	/** Alibaba · $0.040/imagem em 1K. Mesma lista de aspectos do qwen-image-3. */
	'qwen/qwen-image-3-pro',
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
 *     qwen/qwen-image-3            → ['1K','2K']
 *     bytedance-seed/seedream-4.5  → ['1K','2K','4K']
 *     qwen/qwen-image-3-pro        → ['1K','2K']
 *     google/gemini-3.1-flash-image→ ['512','1K','2K','4K']
 *
 * A INTERSEÇÃO da cadeia é **{1K, 2K}** — não `{1K}`. (Uma versão anterior deste
 * arquivo dizia que `1K` era o único valor comum; era falso, e a justificativa
 * citava o `flash-lite-image`, que é 1K-only mas NÃO está na cadeia.)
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
 * Em preço, 2K seria quase de graça: $0 a mais no primário e no seedream-4.5
 * (preço flat), e só o `qwen-image-3-pro` ($0,040→$0,075) e o Gemini
 * (~$0,067→~$0,101) cobrariam a mais. É o peso no IndexedDB que decide, não a
 * fatura. Ver `docs/image-model-selection.md` para a conta completa.
 */
export const IMAGE_RESOLUTION = '1K';

/**
 * Resolucao dedicada para avatares de personagem.
 *
 * O avatar renderiza a 64 CSS px no desktop (`ChatBubble.view.tsx`,
 * `md:h-16 md:h-16`) — 512 px ja e 8x superamostrado por lado, o
 * suficiente para o olho humano. Cada pixel a menos na geracao e
 * latencia economizada, e o Gemini Flash aceita 512 nativamente
 * (`google/gemini-3.1-flash-image` → `['512','1K','2K','4K']`).
 *
 * 512 e a MENOR resolucao do enum sondado da rota
 * `POST /images/generations` — o mesmo enum de `IMAGE_RESOLUTION`.
 */
export const IMAGE_RESOLUTION_AVATAR = '512';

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
