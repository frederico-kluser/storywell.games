# Arquitetura Técnica · storywell.games 2.0.73

> Última revisão: **2026-08-06**, medida no commit **`d46732a`**. Todo número deste documento foi
> **medido** na revisão, com o comando ao lado. Onde não houve medição, está escrito que não houve.

Este documento é para quem chega hoje. Ele responde três perguntas, nesta ordem: **quais são as
camadas**, **o que acontece em um turno** e **onde mora cada decisão**.

O jogo é um RPG narrativo single-player que roda **inteiro no navegador**: sem backend próprio, sem
servidor de sessão, sem banco remoto. O estado vive no IndexedDB do usuário e a inteligência vem de
um provedor externo — hoje, **OpenRouter**.

---

## 1. As camadas, de baixo para cima

```
constants/models.ts          DECISÃO   qual modelo, quanto raciocínio, que temperatura
        │                              (ponto ÚNICO — nenhum id de modelo fora daqui)
        ▼
services/providers/**        TRANSPORTE  fetch nativo, retry, timeout, concorrência,
        │                                parsing de JSON, classificação de erro
        ▼
services/ai/**               TRADUÇÃO   prompt ← estado do jogo; resposta → tipo do domínio
        │
        ▼
services/game/**             MOTOR      regra pura: paciência, combate, dificuldade,
services/memory/**                      veto, memória, vínculos, cenário
services/scenes/**                      (sem React, sem rede, sem Date.now, sem Math.random)
        │
        ▼
hooks/turnPipeline.ts        COSTURA    em que ORDEM chamar o motor e ONDE guardar o resultado
        │
        ▼
hooks/useGameEngine.ts       ESTADO     React + IndexedDB + orquestração das chamadas de IA
        │
        ▼
contexts/**                  LEITURA    o que a árvore inteira lê sem passar por prop
hooks/useThemeColors.tsx                (chave do OpenRouter, tema, som de clique)
hooks/useClickSound.tsx
        │
        ▼
components/atoms            ┐
components/molecules        ├ UI        atomic design + tokens estáticos + tema dinâmico
components/<organismos>     ┘
```

A regra que atravessa tudo, e que é a mais importante do projeto:

> **O modelo emite rótulos. O motor calcula números.**

O LLM diz "isto é um degrau 4", "isto foi uma traição", "este NPC foi insultado". Quem converte isso
em porcentagem, em delta de vínculo, em custo de paciência é código puro e testável em
`services/game/**`. Nenhuma regra de jogo mora num prompt, e nenhum número de regra mora em
`hooks/`.

### Contagem por camada (medida em 2026-08-06, commit `d46732a`)

| Camada                | Arquivos                                                   | Como contei                            |
| --------------------- | ---------------------------------------------------------- | -------------------------------------- |
| `services/providers/` | 7 (`contracts`, `http`, `json`, `openRouter`, `opencodeZen`, `webSpeech`, `index`) | `ls services/providers` |
| `services/ai/`        | 16 `.ts` + 15 builders de prompt em `prompts/`             | `ls services/ai/*.ts`, `ls services/ai/prompts/*.prompt.ts` |
| `services/game/`      | 6 módulos + barril (`bonds`, `combat`, `difficulty`, `math`, `ruling`, `social`) | `ls services/game` |
| `services/memory/`    | 3 + barril (`episodicMemory`, `format`, `relevance`)       | `ls services/memory`                   |
| `services/scenes/`    | 2 + barril (`format`, `locationSnapshot`)                  | `ls services/scenes`                   |
| `hooks/`              | 8                                                           | `ls hooks`                             |
| `contexts/`           | 0 (adicionado no commit `c66fd26` do main)  | `ls contexts`                          |
| `components/atoms/`   | **14**                                                      | `find components/atoms -name '*.tsx' \| wc -l` |
| `components/molecules/` | **12**                                                    | `find components/molecules -name '*.tsx' \| wc -l` |
| organismos            | **16**                                                      | `find components -maxdepth 2 -name '*.tsx' -not -path 'components/atoms/*' -not -path 'components/molecules/*' \| wc -l` |

**Dois contextos React** neste commit, montados em `index.tsx` nesta ordem:
`ThemeColorsProvider` → `ClickSoundProvider` → `<App />`.

- `ThemeColorsContext` (`hooks/useThemeColors.tsx`) — paleta e tipografia da história.
- `ClickSoundContext` (`hooks/useClickSound.tsx`) — som de interface.

> **`ApiKeyContext`** (`contexts/ApiKeyContext.tsx` — a chave do OpenRouter para a árvore
> inteira) foi adicionado no commit `c66fd26` do branch main, posterior a este worktree.
> Com ele, `index.tsx` passa a montar `ApiKeyProvider` entre `ClickSoundProvider` e `<App />`,
> e a chave que antes descia por prop até a folha em **sete** assinaturas
> (`StoryCard`, `ActionInput`, `VoiceInput`, `StoryCreator`, `ThemeColorsModal`,
> `NarrativeStyleModal`, `VoiceSettings`) passa a ser lida do contexto. **Ele é leitor,
> nunca fonte da verdade**: quem valida, persiste e apaga continua sendo `hooks/useGameEngine.ts`;
> `App` só espelha o valor via `useApiKeySync`.

> O diretório `contexts/` já existiu antes, com um `LoadingContext` que nunca era montado, e foi
> removido inteiro na purga de código morto (`docs/dead-code-removal.md`). O `contexts/` de hoje
> (a partir de `c66fd26`) é outro, criado para o `ApiKeyContext`.

---

## 2. Design system (atomic design)

O projeto segue **atomic design** de forma explícita e com a regra de camada escrita nos barris.

| Camada        | Pode importar                                        | **Não** pode importar                       |
| ------------- | ---------------------------------------------------- | ------------------------------------------- |
| **Átomo**     | `constants/tokens`, ícones `lucide-react`, `useThemeColors` | molécula, organismo, serviço, hook de domínio |
| **Molécula**  | átomos, tokens, ícones, `useThemeColors`             | organismo, serviço, hook de domínio         |
| **Organismo** | tudo o que precisar                                  | —                                           |

Uma molécula recebe tudo por props e reporta por callback. `AudioPlayButton` é o exemplo canônico:
desenha estado de reprodução e emite intenções, e não sabe **nada** sobre TTS.

**Átomos (14):** `Avatar`, `Badge`, `Button`, `CloseButton`, `Divider`, `Heading`, `IconButton`,
`Input`, `ProgressBar`, `Spinner`, `Surface`, `Text`, `TextArea`, `VisuallyHidden`.

**Moléculas (12):** `AudioPlayButton`, `ConfirmDialog`, `EmptyState`, `FormField`, `Modal`,
`ModalBody`, `ModalFooter`, `ModalHeader`, `OptionCard`, `StatBar`, `Toast`, `ToggleRow`.

**Organismos (16):** `ActionInput`, `CharacterZoomModal`, `ErrorModal`, `FateToast`, `GridMap`,
`LandingPage`, `NarrativeStyleModal`, `ProcessingIndicator`, `SettingsModal`, `StoryCard`,
`StoryCreationLoader`, `StoryCreator`, `ThemeColorsModal`, `TutorialModal`, `VoiceInput`,
`VoiceSettings`.

### Tokens estáticos × tema dinâmico

`constants/tokens.ts` guarda o que **nunca** muda em runtime: escala de espaçamento, raio, sombra
retrô (`4px 4px 0px`), tamanho de ícone e de avatar, `z-index`, duração de animação, e os nomes das
custom properties `--theme-*`.

Tudo o que **muda** por história — toda cor, a família e o tamanho da fonte — é gerado pela IA e lido
de `useThemeColors()` / das custom properties. `THEME_CSS_VARS` é o único lugar autorizado a escrever
esses nomes como literal.

**Medição da migração:** classes utilitárias de cor hardcoded (`bg-stone-900`, `text-green-400`, …)
em `components/`, `hooks/` e `App.tsx`:

```bash
PAT='(bg|text|border|ring|from|to)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}'
git grep -E "$PAT" 2a32b92 -- components hooks App.tsx | grep -oE "$PAT" | wc -l   # 455 (base da onda)
git grep -E "$PAT"          -- components hooks App.tsx | grep -oE "$PAT" | wc -l   #  13 (hoje)
```

E as **13 restantes estão todas dentro de comentários JSDoc** que documentam o que foi substituído —
`git grep -n -E "$PAT" -- components hooks App.tsx` mostra as 8 linhas, todas em bloco de comentário.
Em JSX vivo o número é **zero**.

---

## 3. Provedor: OpenRouter para tudo

**Uma chave cobre o jogo inteiro** — texto, decisão, imagem, voz e transcrição — em
`https://openrouter.ai/api/v1`.

| Capacidade   | Rota                          | Modelo (de `constants/models.ts`)                   |
| ------------ | ----------------------------- | ---------------------------------------------------- |
| Texto        | `POST /chat/completions`      | `deepseek/deepseek-v4.1-flash-1017` (todas as tarefas) |
| Decisão      | `POST /api/alpha/decisions`   | `liquid/d1.3-ultra` — `noul`/`choice`/`score`, sem prosa |
| Imagem       | `POST /images/generations`    | `google/gemini-nano-banana-3`, somente 1K |
| Voz          | `POST /audio/speech`          | cadeia: `hexgrad/kokoro-82m` → `microsoft/mai-voice-2-flash` → `qwen/qwen-audio-3.0-tts-flash` |
| Transcrição  | `POST /audio/transcriptions`  | `openai/gpt-audio-mini`, reserva `google/gemini-3.5-flash-lite` |

**OpenCode Zen** continua no código como alternativa de texto, mas está **desligado**:
`OPENCODE_ZEN_ENABLED = false` em `constants/models.ts`, e `services/providers/index.ts` **obedece** à
flag — uma chave do Zen no `localStorage` não desvia nada.

**Sem chave nenhuma:** texto e imagem falham com erro legível (`invalid_key` / `unsupported`); voz e
transcrição caem para a **Web Speech API** do navegador, que fala mas não devolve bytes.

O detalhe completo de contratos, retry, `Retry-After`, degradação de `reasoning`/`json_schema` e
classificação de erro está em [`docs/providers.md`](./providers.md) — não é repetido aqui.

### O registry de tarefas

`constants/models.ts` define **23 tarefas** (`AiTask`) e, para cada uma, modelo, esforço de
raciocínio, temperatura e formato de resposta. Nenhum chamador escreve nome de modelo:

```ts
const response = await generateTextForTask('gameMaster', messages);
```

A divisão é uma regra, não uma preferência:

- **Pro** para toda tarefa cuja saída o jogador **lê** ou entre cujas alternativas ele **escolhe**.
- **Flash** apenas para o que é **inerte ao jogador** — e a lista é fechada em **cinco** itens
  (`themeColors`, `colorsOnly`, `fontOnly`, `textClassification`, `keyValidation`).
  `__tests__/constants/modelRegistry.test.ts` compara o conjunto inteiro: rebaixar uma sexta tarefa
  quebra o teste.

---

## 4. Prompts: quem constrói o quê, com qual tarefa

Os 15 builders vivem em `services/ai/prompts/` e retornam string pronta, com o schema JSON embutido
quando aplicável. O **modelo não é escolhido no prompt** — é escolhido pela `AiTask` no módulo que
chama.

| Etapa do jogo                       | Builder                                | Arquivo                                 | `AiTask`                  |
| ----------------------------------- | -------------------------------------- | --------------------------------------- | ------------------------- |
| Loop principal (o Mestre)           | `buildGameMasterPrompt`                | `gameMaster.prompt.ts`                  | `gameMaster` (Pro, xhigh) |
| Cinco opções do turno               | `buildActionOptionsPrompt`             | `actionOptions.prompt.ts`               | `actionOptions` (Pro, high) |
| Ação escrita à mão                  | `buildCustomActionAnalysisPrompt`      | `customActionAnalysis.prompt.ts`        | `customActionAnalysis` (Pro, high) |
| Fala do jogador reescrita na voz dele | `buildPlayerMessageProcessingPrompt` | `playerMessageProcessing.prompt.ts`     | `playerMessageProcessing` (Pro, high) |
| Ação × fala (rótulo interno)        | `buildTextClassificationPrompt`        | `textClassification.prompt.ts`          | `textClassification` (Flash, minimal) |
| Memória pesada (missões, threads)   | `buildHeavyContextPrompt`              | `heavyContext.prompt.ts`                | `heavyContext` (Pro, high) |
| Grid tático 10×10                   | `buildGridUpdatePrompt`                | `gridUpdate.prompt.ts`                  | `gridUpdate` (Pro, high)  |
| Bíblia do universo                  | `buildUniverseContextPrompt`           | `universeContext.prompt.ts`             | `universeContext` (Pro, xhigh) |
| Criação da história                 | `buildStoryInitializationPrompt`       | `storyInitialization.prompt.ts`         | `storyBlueprint`, `startingLocation`, `playerSheet`, `supportingNPCs`, `openingNarration`, `questHooks`, `gridSeed` |
| Entrevista de onboarding            | `buildOnboardingPrompt`                | `onboarding.prompt.ts`                  | `onboarding` (Pro, high)  |
| Refino do estilo narrativo          | `buildNarrativeStyleRefinementPrompt`  | `narrativeStyleRefinement.prompt.ts`    | `narrativeStyleStep`, `narrativeStyleNormalize` |
| Auditoria "mostre, não conte"       | `buildNarrativeQualityAnalysisPrompt`  | `narrativeQualityAnalysis.prompt.ts`    | —                         |
| Paleta e tipografia                 | `buildThemeColorsPrompt`               | `themeColors.prompt.ts`                 | `themeColors`, `colorsOnly`, `fontOnly` (Flash, minimal) |
| Retrato de personagem               | `buildCharacterAvatarPrompt`           | `characterAvatar.prompt.ts`             | imagem + `imagePromptRewrite` |
| Fundo de cenário                    | `buildLocationBackgroundPrompt`        | `locationBackground.prompt.ts`          | imagem + `imagePromptRewrite` |

Verificável com `grep -rn "task: '" services/ai/`.

---

## 5. Os sete sistemas de jogo

Especificados em [`docs/game-mechanics-spec.md`](./game-mechanics-spec.md) (engenharia) sobre a
doutrina de [`docs/rpg-design-guidelines.md`](./rpg-design-guidelines.md). Implementados como
**função pura**.

| #      | Sistema                          | Onde mora a regra                     | O problema que fecha                                                        |
| ------ | -------------------------------- | ------------------------------------- | --------------------------------------------------------------------------- |
| **S1** | Paciência **por personagem**     | `services/game/social.ts`             | O diálogo eterno. Todo NPC tem um limite; ele **nunca** é restaurado, nem ao reabrir a cena, nem ao ganhar afinidade — mudança de faixa aplica a **diferença**. |
| **S2** | Cadência de batalha              | `services/game/combat.ts`             | Combate sem fim. Cena `kind: 'combat'` com limite mole 5 / duro 8; `escalation = min(6, round − 1)`; o bônus BOM sobe cedo, o RUIM sobe tarde — arrastar é que é punido. |
| **S3** | Dificuldade em 7 degraus         | `services/game/difficulty.ts`         | Porcentagem inventada pelo modelo. O modelo **nomeia o degrau**; o motor deriva modificadores, degrau final e chances. Tetos do Cypher: ≤ 2 facilitações, ≤ 2 dificultações, líquido em [−2, +2]. |
| **S4** | Veto do Mestre                   | `services/game/ruling.ts`             | "Eu saco meu revólver" na Idade Média. Veredito `allow` / `translate` / `refuse` **antes** da resolução, só para ação digitada. Recusa **não consome turno nem orçamento** — economiza 4 chamadas de LLM. E o veto tem teto: 2 por cena, nunca duas seguidas. |
| **S5** | Memória episódica                | `services/memory/episodicMemory.ts`   | O NPC que esquece a promessa. O modelo emite no máximo 2 fatos por turno; o motor atribui importância, pontua relevância, vence prazos, resolve, quebra e consolida. |
| **S6** | Grafo de afinidade               | `services/game/bonds.ts`              | Relacionamento decorativo. Arestas `${de}->${para}` com afeto, confiança e medo; **um livro-caixa por vínculo por turno** para toda origem, e o excedente é **adiado**, não perdido. |
| **S7** | Cache de cenário                 | `services/scenes/locationSnapshot.ts` | O baú que você abriu volta fechado. Um `LocationSnapshot` por local, sobrescrito na saída, com deriva orçada em turnos — economiza 1 chamada de LLM por reentrada. |

`services/game/index.ts` é o barril único, e o cabeçalho dele carrega a mesma tabela, sincronizada
com a spec.

> **Oitavo módulo (`services/game/scene.ts`):** adicionado no commit `261e9a7` do main,
> posterior a este worktree. Ele é dono de duas tabelas que **atravessam** os cinco `SceneKind`:
> o **orçamento de cena por tipo** (inclusive a linha de combate, que `combat.ts` passa a ler
> dali em vez de ter 5/8 escritos à mão) e a **derivação de posição e efeito** da ação (antes lida
> por `services/ai/actionResolution.ts`). Pendurá-las em `social.ts` faria o módulo da
> paciência decidir quantas rodadas uma briga dura — paciência é N por cena, orçamento é 1 por
> cena, e a spec proíbe unificar cardinalidades diferentes.

---

## 6. O que acontece em um turno

A ordem é a de §8 da spec. A costura está em `hooks/turnPipeline.ts` — e **nenhum número de regra
mora lá**: se alguém escrever um limiar nesse arquivo, está no lugar errado.

```
 jogador escolhe uma das 5 opções  ─ou─  escreve a ação livre
        │
        │  (só ação livre) analyzeCustomAction → veredito S4
        ▼
 0  releaseCombatants ................ quem lutou uma vez volta a 'idle'
 1  evaluateRuling (S4) .............. 'refuse' PARA AQUI
        │                              nada é consumido, −4 chamadas de LLM
        ▼
 2  deriveDifficulty (S3) ............ o degrau vira número
    applyEscalationChances (S2) ...... a pressão do combate entra nas chances
    resolveAction .................... o MOTOR sorteia e classifica em 6 graus
        │                              (crítico/falha adiante/parcial/a custo/sucesso/crítico)
        ▼
 3  generateGameTurn ................. buildGameMasterPrompt recebe o estado
        │                              completo + o `outcome` JÁ decidido
        ▼
 4  deriva de cenário (S7)  ANTES DE  regeneração de paciência (S1)
    applySocialTurn (S1) / advanceCombatRound (S2)
        ▼
 5  runMemoryMaintenance (S5) ........ ingestão, pontuação, prazos, quebra
        ▼
 6  drainPendingBonds → applyBondStep (S6) → applyBandChangeToPatience (S1)
        │                              UM ledger de vínculos por turno
        ▼
 7  turnCount++  e  scene.budget.spent++  no MESMO ponto
        ▼
 dbService.saveGame (IndexedDB) · updateHeavyContext · updateGridPositions
 · generateActionOptions (pré-carrega o próximo turno)
```

Duas inversões são **proibidas** e estão marcadas no código: cenário antes de paciência (passo 4) e
`spent++` colado em `turnCount++` (passo 7).

### O desfecho não é mais binário

`services/ai/actionResolution.ts` substituiu o antigo `rollFate`, que devolvia bom/ruim/**neutro** —
e "neutro" era a maioria dos turnos: nada acontecia e a ficção não andava. Hoje o motor devolve um
`ActionOutcome` com **seis graus**, mais posição e efeito obrigatórios. A conversão é literal:

```
critFail = round(b × 0.25)      partial = round(n × 0.45)
failFwd  = b − critFail         atCost  = n − partial
critSucc = round(g × 0.25)      success = g − critSucc
```

A ordem das faixas passou a ser **ruim → meio → bom**, crescente em qualidade. A distribuição
marginal é idêntica; o mapeamento de um sorteio específico para um grau é que mudou.

---

## 7. Persistência

`services/db.ts` é um **Data Mapper** sobre IndexedDB. Banco `InfinitumRPG_Core`,
**`DB_VERSION = 4`**, **`EXPORT_VERSION = 3`**, **8 object stores**:

| Store               | Conteúdo                                       | Chave                        | Índice        |
| ------------------- | ---------------------------------------------- | ---------------------------- | ------------- |
| `games`             | metadados da campanha, ponteiros, config        | `id`                         | —             |
| `characters`        | jogador + NPCs, stats, `inventory`, `avatarBase64` | `id`                     | `by_game_id`  |
| `locations`         | grafo de locais, `backgroundImage`              | `id`                         | `by_game_id`  |
| `messages`          | histórico de chat                               | `id`                         | `by_game_id`  |
| `events`            | log semântico (`GameEvent`)                     | `id`                         | `by_game_id`  |
| `grids`             | `GridSnapshot` por mensagem                     | `id`                         | `by_game_id`  |
| **`memories`**      | **S5** — memória episódica                      | `id`                         | `by_game_id`  |
| **`locationSnapshots`** | **S7** — cache de cenário                   | **`['gameId','locationId']`** | `by_game_id` |

Os dois últimos entraram na migração 3 → 4. `onupgradeneeded` é idempotente (`if (!contains(...))`)
e **não move dado**: os stores novos nascem vazios e um save v3 abre em v4 sem tocar em nada.

A chave de `locationSnapshots` é **composta de propósito**: ids de local não são globais —
`storyInitialization.ts` cria `loc_start` com esse literal em todo jogo novo, então `locationId`
simples faria dois jogos colidirem na mesma linha, com perda silenciosa de dados.

Duas regras deste arquivo são de **perda de dados** e estão comentadas no ponto exato onde valem:

1. Toda coleção pesada sai do `metaData` nos **dois** pontos de escrita (`saveGame` e
   `saveGameMeta`) — senão ela é regravada inteira dentro da linha de `games` a cada clique de UI.
2. Toda coleção pesada é sobrescrita **explicitamente** depois do spread de `metaData` em
   `loadGame` — coleção não sobrescrita é servida pela cópia velha que ficou na linha de `games`.

---

## 8. Onde mora cada decisão

Esta é a tabela para consultar antes de escrever qualquer linha nova.

| Decisão                                            | Arquivo                                    |
| -------------------------------------------------- | ------------------------------------------ |
| Qual modelo, qual raciocínio, qual temperatura      | `constants/models.ts` — **e só ele**       |
| URL, cabeçalho, corpo de requisição                 | `services/providers/**` — e só ele          |
| Retry, timeout, concorrência, `Retry-After`         | `services/providers/http.ts`                |
| Parsing de JSON degenerado vindo de modelo          | `services/providers/json.ts`                |
| Texto de prompt                                     | `services/ai/prompts/*.prompt.ts`           |
| Tradução `GameState` → contexto do motor            | `services/ai/*.ts` (adaptadores)            |
| **Todo número de regra de jogo**                    | `services/game/**`, `services/memory/**`, `services/scenes/**` |
| Ordem das etapas do turno                           | `hooks/turnPipeline.ts`                     |
| Estado React, IndexedDB, orquestração de chamadas   | `hooks/useGameEngine.ts`                    |
| Escala visual estática (espaço, raio, sombra, z)    | `constants/tokens.ts`                       |
| Cor, fonte e tamanho (dinâmicos, por história)      | `useThemeColors()` / `--theme-*`            |
| Tipos do domínio                                    | `types.ts` na raiz — fonte única            |
| Chaves de credencial no `localStorage`              | `CREDENTIAL_STORAGE_KEYS` em `constants/models.ts` |

---

## 9. O que NÃO está provado

Esta seção existe porque a documentação deste projeto já mentiu sobre a versão por duas versões
inteiras. O que segue foi verificado nesta revisão.

### 9.1 Nada foi executado contra o OpenRouter real

Não há chave válida nesta máquina. O harness existe e foi rodado:

```bash
npx tsx scripts/verify-providers.ts
#   texto-pro     FAIL  invalid_key (HTTP 401)
#   texto-flash   FAIL  invalid_key (HTTP 401)
#   texto-zen     SKIP  OPENCODE_API_KEY não definida
#   imagem        FAIL  credencial recusada em toda a cadeia (401)
#   voz           FAIL  credencial recusada em toda a cadeia (401)
#   transcrição   SKIP  nenhum MP3 foi gerado no passo de voz
#   0 PASS · 4 FAIL · 2 SKIP
```

**O que está provado** é o que o app **manda**: rota, id de modelo, corpo e cabeçalho de cada tarefa,
verificado por (a) sondagem de rota — várias rotas do OpenRouter validam o corpo com Zod **antes** de
autenticar, e o `ZodError` devolve o schema aceito — e (b) testes com `fetch` mockado que inspecionam
o corpo real da requisição (`__tests__/services/providers/taskOverOpenRouter.test.ts`,
`__tests__/services/aiTaskWiring.test.ts`).

**O que não está provado** é a ida e a volta: que o modelo responde, que o formato da resposta é o
esperado, que a cadeia de fallback se comporta sob falha real. Um SKIP não é um PASS, e o script
escreve isso no relatório de propósito.

### 9.2 A direção de tom emocional do TTS não é aplicada

`POST /audio/speech` do OpenRouter aceita **`model`, `input`, `voice`, `response_format` e `speed`**
— e mais nada. Não existe campo `instructions`.

O jogo monta uma direção de tom por NPC (`buildTTSInstructions`) e ela **não chega ao modelo**. Pior:
o Zod do OpenRouter **descarta** o que não conhece em vez de recusar, então mandar o campo devolveria
sucesso e a direção evaporaria em silêncio. Por isso quem descarta é o nosso adapter, **em voz
alta**: `console.warn` com o nome exato do campo, e `SpeechResponse.unsupportedDirectives` para a UI
poder contar. É observável na saída do harness acima.

`response_format` aceita **`mp3` e `pcm`, e só** — `wav` era falso e foi corrigido.

### 9.3 A cadeia de voz

`SPEECH_MODEL_CHAIN` é `['hexgrad/kokoro-82m', 'microsoft/mai-voice-2-flash', 'qwen/qwen-audio-3.0-tts-flash']`, e os três vieram de
`?output_modalities=audio` (4 resultados).

O mapeamento de vozes para cada modelo é feito por `MODEL_VOICE_MAP` em
`services/providers/openRouter.ts`, que traduz os nomes OpenAI (`TTSVoice`) para a voz
mais próxima disponível no modelo corrente. Para `microsoft/mai-voice-2-flash`, as 4 vozes
nativas usam nomes qualificados completos conforme declarado pelo OpenRouter:
`en-US-Harper:MAI-Voice-2`, `es-MX-Valeria:MAI-Voice-2`, `fr-FR-Soleil:MAI-Voice-2` e
`de-DE-Klaus:MAI-Voice-2`. Vozes OpenAI sem correspondente mapeiam para a primeira voz
do modelo como fallback.

### 9.4 Os modelos de imagem chineses são medidamente piores — e a troca é declarada

No Qwen-Image-Bench, `bytedance-seed/seedream-4.5` marca **56,78** contra **59,82** do Nano Banana 2
— cerca de **5% pior**. A escolha foi feita assim mesmo, porque o custo é **2,2 a 3,4× menor**
($0,030–0,040/imagem contra ~$0,090). A conta completa está em
[`docs/image-model-selection.md`](./image-model-selection.md). A perda é declarada, não escondida.

### 9.5 Duas premissas de `reasoning` seguem não sondadas

Que `reasoning_effort` vai na **raiz** do corpo no OpenCode Zen, e que `reasoning_effort` e
`thinking` são mutuamente exclusivos. `/chat/completions` autentica **antes** de validar o corpo, então
sem chave válida toda sondagem devolve 401 sem chegar ao validador. Estão marcadas como PREMISSA no
código (`services/providers/opencodeZen.ts`, `constants/models.ts`), não como fato.

### 9.6 A chave é gravada sob o nome legado — e isso é deliberado

A tela inicial **já pede a chave certa**: `ENTER OPENROUTER KEY...` nos seis idiomas, com um guia de
"como obter sua chave do OpenRouter". Os rótulos que diziam "OPENAI KEY" foram corrigidos.

O que continua assimétrico é o armazenamento, e vale entender antes de "arrumar":

- **Quem escreve** é `hooks/useGameEngine.ts:1717,1729`, e escreve em
  `localStorage['infinitum_api_key']` — o nome legado.
- **Quem lê** (`resolveCredentials` em `services/providers/index.ts` e `readStoredApiKey` em
  `contexts/ApiKeyContext.tsx`) tenta `storywell_openrouter_key` **primeiro** e cai para
  `infinitum_api_key`.

Ou seja: `CREDENTIAL_STORAGE_KEYS.openrouter` é a chave canônica na leitura, mas **nada no app
escreve nela**, então na prática toda credencial existente mora na chave legada. A leitura da chave
legada **não é resíduo**: apagá-la deslogaria todo usuário atual, que abriria a página e cairia na
tela de "insira sua chave" com a chave certa no disco. Migrar exige escrever na chave nova **e**
manter a leitura da velha por um período.

---

## 10. Estado dos gates (medido em 2026-08-06, commit `d46732a`)

| Comando                                          | Resultado                        |
| ------------------------------------------------ | -------------------------------- |
| `npm run build`                                  | ✅ 1854 módulos transformados     |
| `npm test`                                       | ✅ 73 suítes / 1740 testes / 53 snapshots |
| `npm run test:coverage`                          | ✅ statements 73,65% · branches 60,37% · functions 64,51% · lines 73,87% |
| `npm run lint`                                   | ✅ 0 erros / 99 avisos            |
| `npm run format:check`                           | ✅                                |
| `npm run validate:translations`                  | ✅                                |
| `npx tsc -p tsconfig.node.json --noEmit`         | ✅ 0 erros                        |
| `npx tsc -p tsconfig.json --noEmit`              | ⚠️ **25** erros (não bloqueante)  |
| `npx tsc -p tsconfig.test.json --noEmit`         | ⚠️ **118** erros (não bloqueante) |
| `npx tsc -p tsconfig.strict.json --noEmit`       | ⚠️ **54** erros (só medição)      |

Contagens de erro de tipo com `... 2>&1 | grep -c "error TS"` — nunca `wc -l`, que infla o número
porque o `tsc` quebra mensagens longas em várias linhas.

O detalhe de cada gate, o que ele **não** mede e a dívida por arquivo estão em
[`docs/tooling.md`](./tooling.md).

---

## 11. Documentos relacionados

| Documento                                                                | Assunto                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| [`docs/providers.md`](./providers.md)                                    | Camada de provedores: contratos, retry, erros, verificação   |
| [`docs/tooling.md`](./tooling.md)                                        | Gates de qualidade, dívida de tipos medida, quarentenas      |
| [`docs/coding-standards.md`](./coding-standards.md)                      | Estilo, nomenclatura, padrões de prompt e de componente      |
| [`docs/game-mechanics-spec.md`](./game-mechanics-spec.md)                | Engenharia dos 7 sistemas: número, tipo, transição, teste    |
| [`docs/rpg-design-guidelines.md`](./rpg-design-guidelines.md)            | Doutrina: o que o Mestre deve fazer e por quê                |
| [`docs/game-mechanics-sources.md`](./game-mechanics-sources.md)          | Bibliografia verificada das mecânicas                        |
| [`docs/rpg-research-sources.md`](./rpg-research-sources.md)              | Bibliografia verificada de design de RPG                     |
| [`docs/database_structure.md`](./database_structure.md)                  | Modelo de dados do IndexedDB                                 |
| [`docs/image-model-selection.md`](./image-model-selection.md)            | Escolha dos modelos de imagem, com preço e benchmark         |
| [`docs/openrouter-capabilities.md`](./openrouter-capabilities.md)        | Catálogo sondado do OpenRouter                               |
| [`docs/openrouter-migration.md`](./openrouter-migration.md)              | O pivô OpenAI → OpenRouter                                   |
| [`docs/analise-sistemas-probabilidades.md`](./analise-sistemas-probabilidades.md) | Pipeline de probabilidades                          |
| [`docs/dead-code-removal.md`](./dead-code-removal.md)                    | O que foi removido, com a prova por `grep`                   |
