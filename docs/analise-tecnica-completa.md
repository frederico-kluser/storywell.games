# storywell.games — análise técnica completa

> **Data:** 2026-12-12 · **Commit analisado:** `f6a3510` (HEAD de `main`) · **Versão do app:** 2.0.73
>
> **O que é este documento.** Um diagnóstico técnico do projeto inteiro. Ele cobre o que o projeto é e ao que se propõe, como
> funciona, com que tecnologias, onde a estrutura falha e onde falta acabamento. Em detalhe, mostra **como as porcentagens de
> decisão do jogo são produzidas** e o que uma camada de decisão tipada (JEV) mudaria — e o que não mudaria. Não é plano de
> trabalho nem documento normativo. A fonte normativa das mecânicas continua sendo
> [`game-mechanics-spec.md`](./game-mechanics-spec.md); onde os dois divergem, quem decide é o código.
>
> **Método.**
>
> - Leitura direta do código, mais `grep`/`git grep` e varreduras de AST para as contagens.
> - Os gates do projeto rodados no HEAD.
> - Uma simulação de 100 000 sorteios por linha com o próprio `resolveAction` do projeto (script no Apêndice C).
>
> Toda afirmação traz `arquivo:linha` ou o comando que a produziu. Números que dependem do ambiente vêm marcados. Nenhum
> arquivo de código foi alterado para produzir esta análise.

---

## Sumário

1. [Resumo executivo](#1-resumo-executivo)
2. [O que é e ao que se propõe](#2-o-que-é-e-ao-que-se-propõe)
3. [Tecnologias](#3-tecnologias)
4. [Arquitetura](#4-arquitetura)
5. [Como funciona: do boot ao fim do turno](#5-como-funciona-do-boot-ao-fim-do-turno)
6. [Camada de provedores](#6-camada-de-provedores)
7. [Camada de IA: tarefas, modelos e prompts](#7-camada-de-ia-tarefas-modelos-e-prompts)
8. [Motor de jogo (S1–S7) e o que está de fato ligado](#8-motor-de-jogo-s1s7-e-o-que-está-de-fato-ligado)
9. [Persistência](#9-persistência)
10. [Interface, voz, áudio e idiomas](#10-interface-voz-áudio-e-idiomas)
11. [Build, testes, CI e entrega — medidos](#11-build-testes-ci-e-entrega--medidos)
12. [Problemas estruturais](#12-problemas-estruturais)
13. [Falta de polimento](#13-falta-de-polimento)
14. [Como as porcentagens de decisão são geradas — e por que são arbitrárias](#14-como-as-porcentagens-de-decisão-são-geradas--e-por-que-são-arbitrárias)
15. [Decisão tipada com JEV: o que mudaria e o que não mudaria](#15-decisão-tipada-com-jev-o-que-mudaria-e-o-que-não-mudaria)
16. [Recomendações priorizadas](#16-recomendações-priorizadas)
17. [Apêndices](#apêndices)

---

## 1. Resumo executivo

**O que é.** Um RPG narrativo single-player que roda inteiro no navegador (React 19 + Vite 6 + TypeScript 5.8). Um LLM faz o
papel de Mestre. O estado vive no IndexedDB do jogador. A única saída de rede é o OpenRouter, com a chave do próprio jogador.
Não existe backend.

**O que está sólido.**

- **Rótulo separado de número.** A regra declarada é "O modelo emite rótulos. O motor calcula números." (`README.md:166`). O
  motor de regras (`services/game`, `services/memory`, `services/scenes`) é puro e tem testes unitários.
- **Um registro único de modelos por tarefa** (`constants/models.ts:373-459`).
- **Uma camada de transporte madura** (`services/providers/http.ts`): timeout de 90 s, 2 retries com backoff e jitter, respeito
  a `Retry-After`, limitador de 4 requisições simultâneas e mapeamento de erros.
- **Disciplina de documentação acima da média.** Documentos históricos vêm marcados como tal. Cada número de qualidade traz o
  comando que o produziu. Nenhum segredo entra no bundle (`envPrefix: []` em `vite.config.ts:51`).
- **Gates reais e bloqueantes no CI:** 91 suítes e 1877 testes, 77,82% de cobertura de statements, ESLint sem erros, Prettier e
  validação de i18n.

**O que está quebrado** (achados verificados, em ordem de impacto):

1. **Uma ação impossível que o veto não consegue recusar é sorteada com 0% de chance de falha.**
   - O motor manda aplicar o degrau 6 (`forcedRung`), mas nenhum código lê esse campo.
   - O dado já foi rolado na UI com chances 0/0.
   - Basta repetir a ação impossível logo depois da recusa para ela acontecer (§14.7.1).
2. **A escalada de combate nunca altera as chances.** `applyEscalationChances` não tem chamador em produção, embora o README a
   ponha no passo 2 do turno (§14.7.2).
3. **No clímax do combate, o jogo descarta as opções do modelo.** O prompt pede 3 opções na batida de decisão; o parser exige 5
   e troca a resposta por 5 opções genéricas (§14.7.3).
4. **O Mestre recebe as 8 memórias mais antigas, inclusive as arquivadas.** O ranqueamento de relevância de S5
   (`selectMemoriesForPrompt`) não tem chamador (§8).
5. **As mensagens de sistema ainda pedem porcentagens** que o prompt do usuário proíbe. O JSON não é validado por schema, então
   um `rung` em string vira 0/0 ou 15/15 (§14.2).
6. **O sorteio usa `Math.random()` na camada de UI**, sem semente e sem registro. Nenhum desfecho pode ser reproduzido ou
   auditado (§14.5).
7. **Não há telemetria de desfecho nem conjunto de referência.** Por isso nenhuma das porcentagens pode ser calibrada (§14.8).
8. **Dívida estrutural medida:**
   - 10 erros de tipo na aplicação e 107 nos testes, nenhum bloqueante;
   - a função `useGameEngine` com 1 762 linhas;
   - um chunk principal de 593 kB sem code-splitting;
   - 25 divergências entre documentação e código (Apêndice D).

**Sobre as porcentagens.** Cada chance exibida ao jogador passa por quatro camadas, e nenhuma delas foi medida contra dados:

1. um rótulo pontual de LLM;
2. tabelas escritas à mão;
3. 66 constantes numéricas;
4. um `Math.random()`.

Uma camada de decisão tipada como o JEV ataca exatamente a primeira: dá uma distribuição em vez de um rótulo, mais confiança,
abstenção e métricas de calibração, a ~US$ 0,00002 por requisição. Ela não corrige as tabelas, o dado nem os defeitos de
fiação, que são problemas de código e de dados (§15).

---

## 2. O que é e ao que se propõe

### 2.1 Produto

- **Como se joga.** O jogador escolhe um universo, descreve o personagem e joga por turnos. A cada turno o Mestre (um LLM)
  narra o resultado e oferece **cinco ações**, ou o jogador escreve a própria (`README.md:29-30`).
- **Recursos prometidos** (`README.md:32-46`):
  - risco visível antes do clique;
  - seis graus de desfecho;
  - paciência por NPC;
  - combate com limite de rodadas;
  - veto do Mestre;
  - memória episódica;
  - grafo de vínculos;
  - cenário que persiste entre visitas;
  - mapa tático 10×10;
  - arte gerada;
  - voz nos dois sentidos;
  - tema visual por história;
  - seis idiomas (`en`, `pt`, `es`, `fr`, `ru`, `zh`).
- **Custo e chave.** O modelo é *bring your own key*. O jogador cola uma chave do OpenRouter, que é pré-pago; a chave fica no
  `localStorage` e vai direto ao OpenRouter (`README.md:91-104`).
- **Publicação.** GitHub Pages no domínio `www.storywell.games` (`CNAME`), pelo workflow `deploy-pages.yml` em todo push para
  `main`.

### 2.2 Tese de design

A tese é dividir o trabalho entre **linguagem** e **regra**. O LLM narra e rotula: escolhe um degrau de dificuldade, um
veredito, um movimento social, um evento de vínculo. Funções puras convertem cada rótulo em números e transições de estado. Os
sete sistemas (S1–S7) estão especificados em [`game-mechanics-spec.md`](./game-mechanics-spec.md), e a doutrina de mestragem
fica em [`rpg-design-guidelines.md`](./rpg-design-guidelines.md). A tese é boa e está bem documentada. Os problemas deste
relatório estão quase todos na **fiação** entre as duas metades e na **origem dos números**, não na ideia.

### 2.3 Linhagem (o que explica parte da dívida)

- **O projeto se chamava Infinitum RPG.** Restam:
  - o nome do pacote, `infinitum-rpg` (`package.json:2`);
  - o banco IndexedDB, `InfinitumRPG_Core` (`services/db.ts:23`);
  - as chaves de `localStorage` e o cookie `infinitum_*`.
- **O histórico começa num código que já existia.** O primeiro commit, de 2025-12-12, já está na versão 1.4.x. São 216 commits
  ao todo: 154 em 2025-12, 2 em 2026-03, 34 em 2026-08 e 26 em 2026-12.
- **Houve um pivô de OpenAI para OpenRouter** ([`openrouter-migration.md`](./openrouter-migration.md)). Ficaram para trás:
  - a dependência `openai`, sem nenhum import;
  - nomes como `openaiClient.ts` e `validateOpenAIKey`;
  - comentários que ainda citam GPT-4.1.
- **O trabalho foi feito em "ondas" por agentes.** Os sinais são:
  - branches `claude/*`;
  - 13 dos últimos 150 commits seguem o formato `chore: integrar tarefa <hash>`;
  - comentários do tipo "Onda 2", "T3.5", "BUG-009" espalhados pelo código.

  Os IDs `BUG-001`…`BUG-015` aparecem em comentários e testes, mas o registro original deles não está no repositório, e as
  Issues do GitHub estão vazias.

---

## 3. Tecnologias

| Camada | Tecnologia | Versão (`package.json`) | Observação |
| --- | --- | --- | --- |
| UI | React + ReactDOM | `^19.2.1` | StrictMode. Sem roteador e sem biblioteca de estado: tudo vive em hooks. |
| Ícones | lucide-react | `^0.560.0` | Chunk próprio, `vendor-icons`. |
| Estilo | Tailwind CSS v4 (`@tailwindcss/vite`) | `^4.3.3` | `src/index.css` só tem `@import 'tailwindcss'`. Há ~360 linhas de CSS inline em `index.html:16-376`. |
| Build | Vite + `@vitejs/plugin-react` | `^6.2.0` / `^5.0.0` | Divide os chunks `vendor-react`, `vendor-icons` e `vendor` com `manualChunks` (`vite.config.ts:16-27`); `sourcemap: true` (`:69`); `envPrefix: []` (`:51`). |
| Linguagem | TypeScript | `~5.8.2` | O build **não** checa tipos: Vite (esbuild) e ts-jest só transpilam. |
| Testes | Jest 29 + ts-jest + jsdom + Testing Library + fake-indexeddb | `^29.7.0` | 91 suítes. Pisos de cobertura: 46/34/38/46 (`jest.config.js:66-69`). |
| Qualidade | ESLint 10 (flat config) + typescript-eslint 8 + react-hooks 7; Prettier 3 | — | Prettier com quarentena nominal por arquivo (`.prettierignore`). |
| Git hooks | Husky 9 | `^9.1.7` | pre-commit: `format:check`, `lint`, `test`. pre-push: `test`. |
| Scripts | tsx | `^4.21.0` | `validate-translations`, `probe-openrouter`, `verify-providers`. |
| Persistência | IndexedDB nativo, sem wrapper; `localStorage`; cookie | — | Banco v4 com 8 stores; formato de exportação v3. |
| IA: texto | OpenRouter `POST /chat/completions` | — | `deepseek/deepseek-v4-pro`, `deepseek/deepseek-v4-flash` e `google/gemini-3.5-flash`. |
| IA: imagem | OpenRouter `POST /images/generations` | — | Cadeia de 4 modelos (§6). |
| IA: voz | OpenRouter `POST /audio/speech` | — | `hexgrad/kokoro-82m` → `microsoft/mai-voice-2-flash` → `qwen/qwen-audio-3.0-tts-flash`. |
| IA: transcrição | OpenRouter `POST /audio/transcriptions` | — | `openai/gpt-audio-mini` → `google/gemini-3.5-flash-lite`. |
| Sem chave | Web Speech API | — | Cobre só a voz (TTS). A transcrição sem chave não funciona na prática (§10). |
| Som de UI | Web Audio API | — | Um único som, `UI_CLICK` (`services/sound.ts:341-343`). |
| CI/CD | GitHub Actions + GitHub Pages | Node 22 | `ci.yml` e `deploy-pages.yml`. |
| Dependência morta | `openai` | `^4.77.0` | Zero imports. 8,8 MB em disco. |

---

## 4. Arquitetura

### 4.1 Camadas e pastas

Não existe pasta `src/` de código: `git ls-files src` devolve só `src/index.css`. O código fica em 11 entradas na raiz, e cada
ferramenta as lista à mão (`tsconfig.json:40-55`, `jest.config.js:22-32`). O `types.ts` da raiz convive com uma pasta `types/`.

```
index.html / index.tsx / App.tsx   shell, árvore de providers, telas e modais
contexts/ApiKeyContext.tsx          LÊ a chave (não grava)
hooks/useGameEngine.ts              estado React + persistência + orquestração do turno (1 977 linhas)
hooks/turnPipeline.ts               ordem do turno e portão S4 (778 linhas)
components/                         14 átomos, 12 moléculas e 16 componentes de topo (não há pasta organisms/)
services/providers/                 transporte HTTP, OpenRouter, OpenCode Zen (desligado), Web Speech
services/ai/                        prompts (15 builders) + tradução entre estado e modelo
services/game/                      motor puro: S1, S2, S3, S4, S6 e orçamento de cena
services/memory/                    motor puro: S5
services/scenes/                    motor puro: S7
services/db.ts                      Data Mapper sobre IndexedDB
constants/models.ts                 23 tarefas de IA → modelo, esforço de raciocínio, temperatura e formato
utils/ai.ts                         queryLLM e geração de imagem (fora da camada de provedores; ver E6)
i18n/locales.ts                     6 idiomas, 226 chaves cada
```

### 4.2 As regras de fronteira e o quanto são cumpridas

O README declara três fronteiras (`README.md:281-285`). A tabela mostra como cada uma está:

| Regra declarada | Situação medida |
| --- | --- |
| Nenhum id de modelo fora de `constants/models.ts` | Quase cumprida. A exceção é o mapa de vozes por modelo dentro do provedor (`services/providers/openRouter.ts:101-128`). |
| Nenhuma URL, cabeçalho ou corpo de requisição fora de `services/providers/` | Cumprida para as chamadas de API: as URLs restantes são links de ajuda na UI. Mas o ponto de entrada `queryLLM` e um segundo `generateImage` moram em `utils/ai.ts`, e a chave é lida em três lugares (E6). |
| Nenhum número de regra de jogo fora de `services/game`, `services/memory` e `services/scenes` | **Violada** em pontos que mexem nas chances: a batida de decisão reimplementada com literais no prompt (`actionOptions.prompt.ts:276-277`); as chances de fallback 15/15 e 10/5 (`services/ai/turn.ts:305-306,384-385,402-418`) e 15/15 dentro de um componente (`ActionInput.tsx:283-289`); os tetos 50/80 (`services/ai/difficulty.ts:35,41`); a fórmula das bandas duplicada fora do motor (`services/ai/actionResolution.ts:107-109`). |
| Motor puro: sem `Date.now()` nem `Math.random()` | Quase cumprida. Restam fallbacks de id e timestamp: `episodicMemory.ts:62` e `locationSnapshot.ts:290,296`. O sorteio de produção está fora do motor (§14.5). |

---

## 5. Como funciona: do boot ao fim do turno

### 5.1 Boot

1. **`index.html`.**
   - Trava o zoom: `maximum-scale=1.0, user-scalable=no` (`:6`).
   - Carrega uma folha do Google Fonts com cerca de 50 famílias (`:15`).
   - Define as variáveis `--theme-*` em CSS inline.
2. **`index.tsx`.** Monta a árvore StrictMode → `ThemeColorsProvider` → `ClickSoundProvider` → `ApiKeyProvider` → `App`
   (`:19-34`).
3. **`App.tsx`** (1 145 linhas) é uma casca de visualização.
   - Recebe cerca de 50 valores de `useGameEngine()` (`:116-166`).
   - Sem chave, mostra a `LandingPage` (`:446-459`).
   - Com chave, mostra a barra lateral, o `StoryCard`, o indicador de processamento e o `ActionInput`, este só no último card
     (`:858-872`).
4. **Chave.**
   - É gravada só por `useGameEngine.ts`, em `localStorage['infinitum_api_key']` (`:1773`, e `:1785` no caminho de quota).
   - `ApiKeyContext.tsx` lê primeiro `storywell_openrouter_key` (`:51`) e depois a chave legada (`:56`). Nada grava a chave nova.
   - A validação é `GET /key` com `retries: 0` (`openRouter.ts:473-491`). Só `invalid_key` devolve `false`; qualquer outro erro
     devolve `true` (`utils/ai.ts:315-325`).
5. **Idioma.**
   - Fica no cookie `infinitum_lang`, válido por um ano (`i18n/locales.ts:16-21`).
   - A ordem é: o cookie, depois `navigator.language`, depois `en` (`:41-49`).
   - O `config.language` de cada história sobrepõe o idioma global.

### 5.2 Criação de uma história

1. `handleCreateStory` normaliza o estilo narrativo (`useGameEngine.ts:669`).
2. Em seguida, dispara em paralelo a geração do tema (`:712`) e `initializeStory` (`:722`).
3. O pipeline executa o *blueprint* sozinho (`storyInitialization.ts:341-361`).
4. Depois, um único `Promise.all` (`:527-536`) gera local inicial, ficha do jogador, NPCs de apoio, narração de abertura,
   ganchos de missão, a semente do grid (só em jogo tático) e o avatar.
5. Cada fase tem um *builder* de fallback em caso de erro (`:304-338`).

As 7 fases de criação rodam em `google/gemini-3.5-flash`. O contexto do universo (`universeContext`) roda em
`deepseek/deepseek-v4-pro` com raciocínio `xhigh` e 8 000 tokens.

### 5.3 O turno

**Antes do envio** (`components/ActionInput/ActionInput.tsx`):

1. Quando o número de mensagens muda e nada está em processamento, um efeito chama
   `generateActionOptions(apiKey, activeStory, storyLang)` (`:184`, `:201-210`). Uma resposta velha é descartada por
   `optionsRequestRef` (`:186`).
2. **Clique numa opção.**
   - `resolveAction(option, { finalRung, signals })` **sorteia o desfecho na UI** (`:235-238`).
   - Depois, `onSendMessage(texto, { fateResult, outcome, isTypedAction: false })` envia a ação (`:249-253`).
3. **Ação digitada.**
   - `analyzeCustomAction` devolve o veredito de S4 e o degrau (`:278`). Se der erro, o componente usa 15/15 (`:283-289`).
   - O jogador confirma e `resolveAction` sorteia (`:310-313`).
   - O envio leva `{ ruling, rungOverflow, isTypedAction: true }` (`:338-344`).

**`handleSendMessage`** (`hooks/useGameEngine.ts:1180-1748`, uma função de 569 linhas):

1. Uma trava contra reentrada (`:1185`).
2. O **portão S4**, `evaluateTurnGate` (`:1196-1202`). Uma recusa só grava o ledger de recusas e devolve `refused`: não consome
   turno e não chama modelo nenhum (`:1204-1218`).
3. A posição imposta pelo veto rebaixado (`:1238-1241`). Só a posição; o degrau é ignorado (§14.7.1).
4. **Chamada 1 de LLM, aguardada:** `classifyAndProcessPlayerInput`, tarefa `textClassification`, separa ação de fala (`:1263`).
5. **Chamada 2 de LLM, aguardada:** `generateGameTurn`, o Mestre, recebe o desfecho **já sorteado** (`:1329-1337`).
6. `safeUpdateStory` (`:1340-1538`):
   - incrementa `turnCount` e `scene.budget.spent`;
   - mescla locais e personagens (um NPC novo nasce com hp 100/100 e 0 de ouro);
   - aplica o filtro de agência do jogador;
   - converte as mensagens do Mestre.
7. `applyTurnSystems`, o motor puro sem LLM, roda nesta ordem (`hooks/turnPipeline.ts:390-778`):
   1. combate;
   2. snapshot e deriva de cenário (S7);
   3. paciência (S1);
   4. memória (S5);
   5. vínculos (S6, `:685`);
   6. relógios.
8. A UI é liberada (`:1579-1581`). Em segundo plano, com `Promise.allSettled` (`:1706`), rodam `updateHeavyContext` e a
   atualização do grid, serializada por história (`:1702-1704`). As duas têm guarda contra turno velho.
9. **Erros** (`:1711-1742`):
   - o texto digitado volta para a caixa;
   - erro de quota ou de chave abre um modal;
   - qualquer outro erro vira uma mensagem de sistema;
   - não há retry no nível do app.

**Chamadas de LLM por turno** (`constants/models.ts:373-459`):

| Momento | Tarefa | Modelo / raciocínio / temperatura |
| --- | --- | --- |
| Depois do turno anterior, em segundo plano | `actionOptions` | `google/gemini-3.5-flash` / high / 0,7 |
| Antes do envio, só para ação digitada | `customActionAnalysis` | `deepseek/deepseek-v4-pro` / high / 0 |
| 1ª chamada do turno, aguardada | `textClassification` | `deepseek/deepseek-v4-flash` / minimal (raciocínio desligado) / 0 |
| 2ª chamada do turno, aguardada | `gameMaster` | `deepseek/deepseek-v4-pro` / **xhigh** / 0,6 |
| Em segundo plano | `heavyContext` e `gridUpdate` | `deepseek/deepseek-v4-pro` / high / 0 |
| Sob demanda | imagens (+ `imagePromptRewrite` nas novas tentativas) e voz | §6 |

O caminho crítico do turno é sequencial: a classificação termina antes de o Mestre começar. **Não há streaming**:
`buildOpenRouterChatBody` nunca define `stream` (`openRouter.ts:306-333`). Por isso o jogador espera a resposta inteira do
modelo com raciocínio `xhigh`.

---

## 6. Camada de provedores

- **Roteador** (`services/providers/index.ts`):
  - a credencial vem nesta ordem: override do chamador, `storywell_openrouter_key`, `infinitum_api_key` (`:105-114`);
  - OpenCode Zen só entra com `OPENCODE_ZEN_ENABLED`, que é `false` (`constants/models.ts:113`);
  - sem chave, imagem falha com `unsupported`, e voz e transcrição caem para Web Speech (`:147-163`);
  - um id de modelo sem prefixo `autor/` é rejeitado (`:176-187`).
- **Rotas do OpenRouter** (`services/providers/openRouter.ts`):

  | Rota | Corpo e comportamento |
  | --- | --- |
  | `POST /chat/completions` | `:416-424`. |
  | `POST /images/generations` | `{model, prompt, n:1, aspect_ratio, resolution}` (`:530-547`), com fallback pela rota de chat (`:499-523`). |
  | `POST /audio/speech` | `{model, input, voice, response_format:'mp3'}` (`:596-608`). `instructions` e `language` são descartados com aviso (`:379-388`, `:581-594`). |
  | `POST /audio/transcriptions` | Multipart (`:651-665`). |

  Se um 400 reclama de `reasoning` ou de `json_schema`, o corpo é reenviado degradado, em até 3 passadas (`:436-471`).
- **Transporte** (`services/providers/http.ts`):
  - timeout de 90 s, que continua armado durante a leitura do corpo (`:27`, `:394-501`);
  - 2 retries, com backoff de 500 ms a 8 s e jitter de 50–100% (`:29-31`, `:129-138`);
  - `Retry-After` respeitado até 30 s (`:37`, `:478-488`);
  - uma fila FIFO única com limite de 4 requisições simultâneas (`:39`, `:47-98`);
  - mapeamento de erros: 401/403 → `invalid_key`, 402 → quota, 404/405 → `unsupported`, 408 → timeout, 429 → `rate_limit` ou
    quota, 5xx → rede (`:297-342`).
- **Cadeias de fallback.**
  - Imagem: `google/gemini-3.1-flash-image` → `qwen/qwen-image-3` → `bytedance-seed/seedream-4.5` → `qwen/qwen-image-3-pro`
    (`constants/models.ts:172-181`).
  - Voz: `hexgrad/kokoro-82m` → `microsoft/mai-voice-2-flash` → `qwen/qwen-audio-3.0-tts-flash` (`:282-286`).
  - Texto: **não tem fallback de modelo**; cada tarefa tem exatamente um modelo.
- **Custo.** `mapUsage` lê o uso de tokens e o custo da resposta (`openRouter.ts:218-232`), mas `queryLLM` devolve só
  `{ text }` (`utils/ai.ts:263,287`). **O custo real por turno é descartado e nunca medido.**

---

## 7. Camada de IA: tarefas, modelos e prompts

### 7.1 As 23 tarefas

| Modelo | Tarefas | Quantas |
| --- | --- | --- |
| `deepseek/deepseek-v4-pro` | gameMaster (xhigh), universeContext (xhigh), customActionAnalysis, heavyContext, gridUpdate, onboarding, narrativeStyleStep, narrativeStyleNormalize, imagePromptRewrite, playerMessageProcessing | 10 |
| `google/gemini-3.5-flash` | **actionOptions**, storyBlueprint, startingLocation, playerSheet, supportingNPCs, openingNarration, questHooks, gridSeed | 8 |
| `deepseek/deepseek-v4-flash` | textClassification, themeColors, colorsOnly, fontOnly, keyValidation (`maxTokens: 1`) | 5 |

**Deriva entre o registro e o que ele diz de si mesmo:**

- O cabeçalho da seção, "xhigh + Pro: o turno do jogo e a criação do mundo" (`constants/models.ts:374`), cobre sete tarefas de
  criação que rodam em Gemini Flash.
- O comentário de `actionOptions` diz "Pro com raciocínio LIGADO… o usuário pediu Pro" (`:414-421`), mas a linha logo abaixo
  configura `TEXT_MODELS.geminiFlash` (`:422`).
- O README (`:135-136`) e `architecture.md` (`:149`, `:175-179`, `:192`) dizem que tudo o que o jogador lê ou escolhe roda em
  Pro.

### 7.2 Prompts e formato de resposta

- **Os prompts.** São 15 builders em `services/ai/prompts/`. O do Mestre, `gameMaster.prompt.ts`, tem 1 938 linhas, e a função
  `buildGameMasterPrompt` tem 436. Três builders não têm chamador em runtime: `playerMessageProcessing`,
  `narrativeQualityAnalysis` e `storyInitialization` (deste só o tipo é importado).
- **Nenhum JSON Schema é imposto.** O próprio código admite: "Nenhum JSON Schema é imposto de verdade neste projeto"
  (`gameMaster.prompt.ts:1545-1546`). Toda requisição usa `response_format: { type: 'json_object' }`. O provedor **suporta**
  `json_schema` estrito (`openRouter.ts:321-327`), mas nenhum chamador preenche `jsonSchema`. Os schemas vão colados no prompt
  como texto.
- **O parse é frágil.** Em 13 pontos, o parse é `JSON.parse(cleanJsonString(...))`, e `cleanJsonString` só remove cercas de
  markdown (`utils/helpers.ts:72-77`). O parser tolerante `parseJsonResponse` (`services/providers/json.ts:365-416`), com as
  correções de BUG-003 e BUG-012, só é chamado por `scripts/verify-providers.ts:182`.
- **A validação é só estrutural.** `transformRawResponse` e `enforceTurnCaps` (`services/ai/responseTransform.ts:81-247`)
  truncam listas: no máximo 3 mensagens, 3 `socialUpdates`, 4 `bondEvents` e 2 memórias por turno, e `clockDelta` em [−1, 3].
  Há 14 `any` só nesse arquivo, que é a fronteira por onde a saída do modelo vira estado de jogo.

---

## 8. Motor de jogo (S1–S7) e o que está de fato ligado

Cada sistema tem uma divisão de trabalho: o modelo rotula, o motor calcula. A última coluna diz o que **não** chega à produção.
Os números saem de `git grep` por chamadores fora de `__tests__/`, descontando os barris `index.ts`.

| Sistema | O modelo rotula | O motor calcula | Não ligado em produção |
| --- | --- | --- | --- |
| **S1** paciência (`services/game/social.ts`, 837 linhas) | Um `socialMove` por NPC endereçado (`gameMaster.prompt.ts:720`). | Paciência base por papel (`BASE_PATIENCE_BY_ROLE`: confidant 8 … hostile 2, `:45-53`), custo por movimento (`SOCIAL_MOVE_COST`: repetir pedido recusado 3 … conceder 0, `:56-64`), regeneração de 1 ponto a cada 3 turnos, teto 10 e mínimo 2. | `canOpenDialogue`, `resolveSceneConflict`. |
| **S2** combate (`services/game/combat.ts`, 523 linhas) | — | Entrada e saída, rodadas, escalada de 0 a 6, diretivas por degrau injetadas no prompt do Mestre. | **`applyEscalationChances`** (as chances nunca mudam com a escalada), **`optionCountForCombat`**, `createCombatClock`, `escalationDirective`. Os tetos de combate 60/60/85 nunca se aplicam. |
| **S3** dificuldade (`services/game/difficulty.ts` + adaptador `services/ai/difficulty.ts`) | `rung` de 0 a 6, `reason` e `statKey`. | Até 10 passos de ajuste com teto de ±2, `RUNG_TABLE` → `goodChance`/`badChance`, e as bandas dos 6 graus. | **`resolveDegree`**, o resolvedor com sorteio injetável. Produção usa `Math.random()` em `services/ai/actionResolution.ts:170`. |
| **S4** veto (`services/game/ruling.ts`, 352 linhas) | `verdict` (`allow`, `translate` ou `refuse`), motivo, `inFiction`, `sideDoor`, `translatedAs`. | Checagem de forma; orçamento de recusas (2 por cena, nunca duas seguidas, cooldown de 5 turnos por motivo, 20 para `breaks_tone`); rebaixamento. | **`forcedRung`** é calculado e ignorado (§14.7.1). `isRefusalLegitimate` não tem chamador. |
| **S5** memória (`services/memory/episodicMemory.ts` + `relevance.ts`) | Memórias com tipo e palavras-chave (até 2 por turno). | Importância base por tipo (`BASE_IMPORTANCE`: traição e morte 9 … resumo de cena 3), fixação, expiração, consolidação por concatenação de texto (sem LLM) e teto de 120 memórias vivas. | **`selectMemoriesForPrompt`** (`:238-278`), o único usuário do `score` de relevância (`:260`). O Mestre recebe `gameState.memories` cru, cortado em `.slice(0, 8)` (`gameMaster.prompt.ts:857-858`, `:1202`). O array é carregado em ordem crescente de turno (`db.ts:336`), então são as **8 mais antigas**, sem filtrar as arquivadas. Os pesos de relevância (0,5/0,3/0,2) e o decaimento (0,98) não têm efeito. |
| **S6** vínculos (`services/game/bonds.ts`, 869 linhas) | `bondEvents`: até 4 rótulos de 17 tipos (`gameMaster.prompt.ts:827`). | `BOND_DELTAS` (`:42-60`), tetos por turno de 25/25/30 (`:63`), parcela de testemunhas, decaimento, rancor. | `bondGates`, `createBetrayalClock`. |
| **S7** cenário (`services/scenes/locationSnapshot.ts`) | — | Snapshot ao sair do local; deriva na volta; ciclo do dia; reconstrução do grid sem LLM. | — (ligado em `turnPipeline.ts:506-574`). |

Mais um defeito de S5: o teto de 120 memórias só conta as não arquivadas (`episodicMemory.ts:382`), e arquivar apenas muda o
status. Como `saveGame` nunca apaga nada (§9), o array de memórias de cada save **cresce para sempre**.

---

## 9. Persistência

- **O banco.** IndexedDB `InfinitumRPG_Core`, `DB_VERSION = 4` e `EXPORT_VERSION = 3` (`services/db.ts:23,32,35`).
- **As 8 stores:**
  - `games`;
  - `characters`, `locations`, `messages`, `events`, `grids` e `memories`, todas com índice `by_game_id`;
  - `locationSnapshots`, com chave composta `['gameId','locationId']` (`:46-57`, `:137-142`).
- **`saveGame` regrava o jogo inteiro numa transação, só com `put()`** (`:170-222`).
  - Só `deleteGame` e `deleteAllGames` apagam (`:414-454`). O que sai do estado em memória continua no banco.
  - `useGameEngine` chama `saveGame` a cada `safeUpdateStory` (`:573-593`), então o jogo inteiro é regravado várias vezes por
    turno. Isso contradiz `database_structure.md:53`, que diz "ao fim do turno".
- **O carregamento** (`loadGame`, `:264-370`) dispara todas as leituras de uma vez, ordena as memórias por turno e id e regrava
  em segundo plano quando encontra mensagens duplicadas.
- **Exportação e importação.**
  - Exportar gera `{version: 3, exportedAt, game}` num arquivo `infinitum_<título>_<ts>.json`.
  - Importar valida a versão e regera os ids, remapeando os vínculos (`:479-645`).
  - A migração de saves antigos fica em `utils/migration.ts`.

---

## 10. Interface, voz, áudio e idiomas

- **Componentes.** São 14 átomos, 12 moléculas e 16 componentes de topo. Os maiores:

  | Componente | Linhas |
  | --- | --- |
  | `StoryCreator.tsx` | 1 391 |
  | `ActionInput.tsx` | 927 |
  | `LandingPage.tsx` | 833 |
  | `StoryCard.view.tsx` | 776 |
  | `GridMap.tsx` | 768 |

- **Voz (TTS).**
  - Só toca com um clique; há cache de 24 entradas e 8 MiB (`hooks/useAudioPlayback.ts`).
  - A direção de tom por NPC (`buildTTSInstructions`, `voice.ts:84-215`) é montada e depois descartada pelo provedor
    (`README.md:248-251` declara isso).
  - A voz padrão é `'onyx'` em `voice.ts:39` e `'coral'` em `useGameEngine.ts:235`.
- **Transcrição.**
  - `VoiceInput.tsx` grava webm com `MediaRecorder` (`:98`) e envia o blob (`:139`).
  - A Web Speech API não transcreve um blob, e `transcribeFromMicrophone` (`webSpeech.ts:144`) não tem chamador. **Sem chave,
    não há transcrição**, embora o README a liste como degradada.
- **Imagens.**
  - Cada imagem tem 3 tentativas; a 2ª e a 3ª reescrevem o prompt antes (`imageGeneration.ts:33,44-101`).
  - O avatar é reduzido a 124 px e o fundo a 768 px. Os dois presets pedem `1024x1024` (`utils/ai.ts:92-105`).
- **Áudio ambiente.** Em `assets/audio/base64/**`, há 40 arquivos JSON, todos exatamente `{"audio": ""}`. Ficam fora de
  `public/`, e nenhum código os referencia. Só `docs/ambient-soundtrack-library.md` os descreve: é uma feature documentada sem
  implementação.
- **i18n.** 226 chaves em cada um dos 6 idiomas, validadas por `npm run validate:translations`. Mas:
  - três diálogos nativos (`alert`/`confirm`) estão em inglês fixo (`StoryCreator.tsx:727,733`, `useGameEngine.ts:1752`);
  - `<html lang="en">` nunca é atualizado.

---

## 11. Build, testes, CI e entrega — medidos

Medido no HEAD `f6a3510` em 2026-12-12. Os comandos estão no Apêndice C.

| Gate | Resultado | Bloqueia? |
| --- | --- | --- |
| `npm run build` | ✅ 1 859 módulos em 2,8 s. Chunk principal de **593 076 B** (gzip 188,68 kB), acima do aviso de 500 kB do Vite. JS total de 814 298 B. Source map público de 2 095 234 B. **0** `import()` dinâmico ou `React.lazy`. | sim |
| `npx jest` | ✅ 91 suítes · 1 877 testes · 53 snapshots, ~8 s (ver E1 sobre o ambiente). | sim |
| `npm run test:coverage` | ✅ 77,82% statements · 64,83% branches · 68,67% functions · 78,41% lines. Os pisos estão ~31 pontos abaixo (46/34/38/46). | sim (só no `ci.yml`) |
| `npx eslint .` | ✅ 0 erros · 101 avisos. | sim |
| `npx prettier --check .` | ✅ nos arquivos rastreados (193 verificados, 164 ignorados). | sim |
| `npm run validate:translations` | ✅ 226/226 chaves × 6 idiomas. | sim |
| `tsc -p tsconfig.node.json` | ✅ 0 erros. | sim |
| `tsc -p tsconfig.json` | ⚠️ **10 erros** em 6 arquivos. | **não** (`continue-on-error`) |
| `tsc -p tsconfig.test.json` | ⚠️ **107 erros** (187 nesta máquina, ver E1). | **não** |
| `tsc -p tsconfig.strict.json` | ⚠️ 42 erros (24× TS6133). | não roda no CI |

**Onde cada verificação roda:**

- `ci.yml` roda em push para branches que não são `main` e em PR para `main` (`:24-29`).
- Um push direto na `main` passa só pelo `deploy-pages.yml`. Ele roda `npm test` **sem** a checagem de cobertura (`:51-52`),
  além de lint, formatação, `typecheck:node` e os dois typechecks não bloqueantes, e então publica.
- Nenhum gate mede tamanho de bundle, acessibilidade, `npm audit`, licenças ou performance. O próprio README declara isso
  (`README.md:266-267`).

---

## 12. Problemas estruturais

**E1. Uma dependência de teste obrigatória não está declarada.**

- `@testing-library/react@^16` exige o *peer* `@testing-library/dom`, que não está em `package.json:36-37`; o lockfile o marca
  como `"peer": true` (`package-lock.json:2213-2219`).
- Nesta máquina, `npm config get legacy-peer-deps` devolve `true`, então o pacote não foi instalado. Resultado:
  - **44 das 91 suítes nem carregam**;
  - o typecheck dos testes sobe de 107 para 187 erros;
  - o hook de pre-commit bloqueia todo commit.
- O resultado da suíte passa a depender de uma configuração pessoal do npm.

**E2. Erros de tipo nunca bloqueiam nada.**

- Os dois typechecks são `continue-on-error` (`ci.yml:101-113`, `deploy-pages.yml:61-67`), e nem Vite nem ts-jest checam tipos.
- Entre os 10 erros da aplicação há **defeitos reais**:
  - `storyInitialization.ts:301` lê `combatStyle`, que `StoryConfig` não tem;
  - `GridMap.tsx:105,106,212` lê `avatarBase64`, que `GridCharacterPosition` não tem;
  - `StoryCard.view.tsx:177` chama `addEventListener` num valor de tipo `never`;
  - `utils/migration.ts:122` atribui `string[]` onde se espera `Item[]`.

**E3. A lógica está concentrada em poucos arquivos gigantes.**

- São 170 arquivos de produção com 45 833 linhas.
- Uma varredura de AST encontrou 52 funções com mais de 100 linhas e 15 com mais de 300. As maiores:

  | Função | Linhas |
  | --- | --- |
  | `useGameEngine` | **1 762** |
  | `App` | 1 029 |
  | `StoryCreator` | 956 |
  | `ActionInput` | 825 |
  | `handleSendMessage` | 569 |
  | `buildGameMasterPrompt` | 436 |

- `useGameEngine` expõe 51 membros. `types.ts` tem 79 exports e é importado por 65 arquivos de produção.
- Todo recurso novo toca os mesmos três arquivos.

**E4. Os testes cobrem cópias de código que o app não roda.**

- `buildMemoryBlock` e `buildRevisitBlock` existem como cópias locais no prompt do Mestre (`gameMaster.prompt.ts:853,889`). As
  versões exportadas em `services/memory/format.ts:47` e `services/scenes/format.ts:19` só são chamadas por testes.
- `getNarrativeWindow` existe duas vezes, com formatos de retorno incompatíveis (`services/ai/prompts/helpers.ts:72,92` e
  `utils/messages.ts:121,145`).
- `clamp` está definido duas vezes. `mapUsage` é idêntico em dois provedores. Há seis geradores de id diferentes.
- A cobertura fica verde sobre código morto.

**E5. Funções exportadas do motor não têm chamador em produção.**

Estas funções só aparecem na própria definição e em testes:

| Arquivo | Funções sem chamador |
| --- | --- |
| `combat.ts` | `applyEscalationChances`, `optionCountForCombat`, `escalationDirective`, `createCombatClock` |
| `difficulty.ts` | `resolveDegree` e a cadeia `degreeFromRoll` → `outcomeBands` |
| `ruling.ts` | `isRefusalLegitimate` |
| `scene.ts` | `derivePosition`, `deriveEffect` |
| `social.ts` | `canOpenDialogue`, `resolveSceneConflict` |
| `bonds.ts` | `bondGates`, `createBetrayalClock` |
| `episodicMemory.ts` | `selectMemoriesForPrompt` |

Algumas delas carregam regras anunciadas no README (§14.7).

**E6. As chamadas de LLM e a chave escapam da camada de provedores.**

- `queryLLM` mora em `utils/ai.ts` (471 linhas), ao lado de um segundo `generateImage` que descarta o argumento `quality`.
- A chave é lida em três lugares: `useGameEngine.ts:323`, com a string fixa; `ApiKeyContext.tsx:51-56`; e
  `services/providers/index.ts:82-110`.
- A chave é gravada só sob o nome legado.

**E7. Há tipos duplicados, e `any` justamente na entrada de dados do modelo.**

- Oito nomes de tipo exportados são declarados duas vezes. Cinco deles sombreiam `types.ts`: `NarrativeGenre`, `PacingLevel`,
  `PacingState`, `NarrativeThread` e `GridUpdateResponse`.
- Há 55 `any` (51 em código de app), dos quais 14 em `responseTransform.ts`.

**E8. O sorteio não é injetável, e o desfecho não fica registrado.** Ver §14.5.

**E9. Muitos erros são engolidos.**

- Dos 91 `try/catch`, 8 estão vazios e 15 só fazem log. Desses 15, 9 estão em `useGameEngine`: por exemplo, a regeneração de
  cores, o contexto pesado e o grid (`:1017,1616,1695`).
- Das promessas, 2 têm `.catch` vazio e 4 só fazem log.
- Quando um estado de fundo fica velho, o jogador não recebe nenhum sinal.

**E10. Os gates não pegam os problemas acima.**

- Os pisos de cobertura estão ~31 pontos abaixo do real.
- Um push na `main` não roda a checagem de cobertura.
- Não há orçamento de bundle.
- E2, E4, E5 e os defeitos da §14.7 passam por todos os gates.

**E11. Não há observabilidade.**

- O custo é descartado (§6).
- Não existe registro de desfecho, rótulo, degrau ou sorteio.
- A única telemetria é o tempo das fases de criação de mundo (`utils/etaTracking.ts`).

**E12. Nada foi exercitado contra o provedor real.**

- `scripts/verify-providers.ts` devolve 0 PASS, 4 FAIL e 2 SKIP por falta de chave válida (`README.md:243-247`).
- O que está provado é o formato das requisições, por mocks; a ida e volta com um modelo real não está.

---

## 13. Falta de polimento

**P1. O produto tem três nomes.**

- `infinitum-rpg` está em `package.json:2` e `metadata.json`.
- `InfinitumRPG_Core` é o nome do banco.
- `infinitum_*` aparece em 16 pontos de código de produção: chaves de `localStorage`, o cookie e o nome do arquivo exportado.
- O produto se chama storywell.games. Renomear o banco ou as chaves vai exigir uma migração de dados.

**P2. Sobras da OpenAI.**

- A dependência `openai` não tem nenhum import (`package.json:29`).
- `services/ai/openaiClient.ts` é uma fachada que admite o nome errado (`:9-11`). Restam também `parseOpenAIError` e
  `validateOpenAIKey`.
- Há uma exceção de ESLint para um import que já não existe (`eslint.config.js:203-222`).
- `constants/models.ts:481` diz que a chave legada é "lida uma vez para migração, depois removida", mas ela é a única que o app
  grava.

**P3. Há 40 placeholders de áudio vazios**, uma feature documentada sem implementação (§10).

**P4. Acessibilidade.**

- O zoom está bloqueado (`index.html:6`, WCAG 1.4.4).
- `lang` está fixo em `en`.
- `prefers-reduced-motion` não é usado nenhuma vez.
- Faltam rótulos acessíveis:
  - o botão de enviar só tem ícone (`ActionInput.tsx:797-807`);
  - a caixa da chave depende do placeholder (`LandingPage.tsx:458`);
  - o `<select>` de idioma no mobile e a textarea de ação não têm rótulo.
- Há 5 `<div>` clicáveis sem papel nem teclado (`App.tsx:566`, `GridMap.tsx:141,621,662,677`), então o mapa tático não é
  operável por teclado.
- O átomo `IconButton` já exige rótulo; o problema está nos componentes antigos.

**P5. Segurança.**

- A chave fica em texto puro no `localStorage`.
- Não há Content-Security-Policy. O GitHub Pages não define cabeçalhos, então só uma `<meta>` resolveria.
- As fontes vêm de terceiros.
- O source map é público.
- A boa notícia: não há `dangerouslySetInnerHTML`, `innerHTML` nem `eval`. O escape do React é a única barreira entre um script
  injetado e a chave.

**P6. Arestas de UX.**

- Três diálogos nativos estão em inglês fixo, embora já exista um componente `ConfirmDialog`.
- Uma falha de análise mostra `'Analysis unavailable'` ou `'Analysis failed, using default values'` em inglês em qualquer
  idioma.
- Há 129 chamadas a `console.*` em código de produção.

**P7. Comentários e documentos derivaram.** A lista completa está no Apêndice D. Exemplos:

- `useGameEngine.ts:1262` ainda fala em "GPT-4.1-nano".
- `services/ai/prompts/index.ts:16` atribui o Mestre ao "GPT-4.1".
- A "PENDÊNCIA" de `turnPipeline.ts:173-180` já foi resolvida.
- `services/game/index.ts:24` descreve um pipeline com `resolveDegree` que a produção não usa.
- Contagens de erro velhas ("32 erros") aparecem em `ci.yml`, `.husky/pre-commit`, `tsconfig.json` e `deploy-pages.yml`.

**P8. Resíduos.**

- 11 `eslint-disable` sem efeito e 36 variáveis não usadas.
- Na raiz:
  - `definitive-analize.md`, com o nome errado, 984 linhas, intocado desde 2025-12-13;
  - um `CNAME` duplicado de `public/CNAME`;
  - um `metadata.json` com `requestFramePermissions: ["microphone"]` que nada lê.
- 80 arquivos de código seguem na quarentena do Prettier, com indentação mista.

**P9. O histórico não gera changelog.**

- Dos últimos 150 commits, 35 não seguem Conventional Commits, 42 são merges e 13 são `chore: integrar tarefa <hash>`.
- A versão `2.0.73`, que o próprio hook de pre-commit chama de sem significado (`.husky/pre-commit:7`), aparece na UI.

---

## 14. Como as porcentagens de decisão são geradas — e por que são arbitrárias

> **Tese.** Toda chance que o jogador vê ("x% de dar muito certo, y% de dar muito errado") e todo desfecho sorteado saem de
> **quatro camadas empilhadas**, e nenhuma delas foi medida contra dados:
>
> 1. um LLM escolhe **um** inteiro de 0 a 6, sem distribuição, confiança ou abstenção;
> 2. tabelas escritas à mão convertem esse inteiro em porcentagens;
> 3. dezenas de limiares e tetos ajustam o resultado;
> 4. `Math.random()` sorteia na camada de UI, sem semente e sem registro.
>
> Quando uma etapa falha, um número fixo (15/15, 10/5 ou 0/0) entra no lugar **sem aviso ao jogador**. E como o projeto não
> guarda os desfechos, hoje nada disso pode ser calibrado.

"Arbitrário" tem aqui um sentido técnico preciso:

- o número **não é derivado** de um modelo explícito;
- o número **não é medido** contra observação;
- o número **não tem incerteza declarada**.

Isso não quer dizer que os números foram mal escolhidos: tabela autoral é o normal em design de RPG. O problema é que o projeto
os chama de **calibrados** sem que exista calibração:

- "preserva as probabilidades já calibradas" (`actionResolution.ts:94` e `rpg-design-guidelines.md:279`);
- "b e g calibrados pela escada" (`difficulty.ts:397`);
- "Exemplo de calibração típica" (`rpg-design-guidelines.md:303`).

### 14.1 O caminho de um número, do prompt ao dado

```
 LLM das opções: google/gemini-3.5-flash, T=0,7        LLM da ação digitada: deepseek/deepseek-v4-pro, T=0
 → um rung ∈ {0..6} por opção                          → ruling {allow | translate | refuse} + rung
            │                                                      │
            ▼                                                      ▼
 applyDifficultyToOption (services/ai/difficulty.ts:161)   assessDifficultyWithVeto (:131)
   rung não numérico → porcentagem do modelo ou 0/0        refuse → 0/0; sem rung numérico → modelo ou 15/15
            │                                                      │
            └────────────────────────┬─────────────────────────────┘
                                     ▼
 deriveDifficulty (services/game/difficulty.ts:357)
   normalizeRung → collectDifficultyModifiers (10 passos) → capModifiers (±2) → RUNG_TABLE[finalRung]
                                     │  goodChance / badChance  ← o que a UI exibe
                                     ▼
 resolveAction (services/ai/actionResolution.ts:159), chamado por components/ActionInput/ActionInput.tsx
   finalRung 0 → 'success' sem sorteio
   roll = Math.random() * 100 (:170) → deriveBands (0,25 / 0,45) → 1 de 6 graus
                                     ▼
 evaluateTurnGate (hooks/turnPipeline.ts:268): S4 pode impor a POSIÇÃO; o degrau imposto é ignorado
                                     ▼
 generateGameTurn → <resolution> no prompt do Mestre (gameMaster.prompt.ts:383-428) → o LLM narra o grau
```

### 14.2 Camada 1 — o rótulo

1. **Dois juízes diferentes para a mesma escada.**
   - O degrau de uma **opção** sai do `google/gemini-3.5-flash` com temperatura **0,7** (`constants/models.ts:422`).
   - O de uma **ação digitada** sai do `deepseek/deepseek-v4-pro` com temperatura **0** (`:402`).

   O mesmo texto de ação pode receber degraus diferentes conforme chegou como opção ou foi digitado. Nunca se mediu a
   concordância entre os dois.
2. **O rótulo é pontual.** O modelo devolve um inteiro. O motor não distingue um "3" convicto de um empate entre 2 e 5. Não há
   distribuição, nem confiança, nem como dizer "não sei".
3. **O determinismo é pedido por texto, não medido.** "Your analysis must be DETERMINISTIC" (`services/ai/turn.ts:287`) e "Be
   DETERMINISTIC" (`customActionAnalysis.prompt.ts:314`), junto com a temperatura 0, reduzem a variação mas não a eliminam em
   inferência hospedada. O OpenRouter ainda pode rotear a requisição para provedores diferentes. Não existe teste nem medição de
   repetibilidade.
4. **As instruções se contradizem na mesma chamada.**

   | Chamada | A mensagem de sistema diz | O prompt diz |
   | --- | --- | --- |
   | Opções | "You generate RPG action options with risk/reward probabilities… with probability data" (`turn.ts:157-158`) | "Name the Rung. Do NOT invent percentages." (`actionOptions.prompt.ts:321`) |
   | Ação digitada | "identical probabilities… consider action complexity" (`turn.ts:287`) | "return calibrated probabilities" (`customActionAnalysis.prompt.ts:183`), mas também "COMPLEXITY CHANGES EFFECT, NEVER ODDS" (`:287`) e "NEVER output goodChance or badChance" (`:316`) |

   O redesenho de S3 existia justamente para tirar a complexidade do cálculo das chances (`game-mechanics-spec.md` §S3.1). A
   mensagem de sistema legada continua pedindo o contrário.
5. **Nenhum schema garante o tipo do rótulo.** A única validação é `typeof rung === 'number'` (`services/ai/difficulty.ts:167`;
   `turn.ts:333`). O que acontece com outros valores:

   | O modelo devolve | Opção gerada | Ação digitada |
   | --- | --- | --- |
   | `"rung": "3"` (string) | Cai no caminho de compatibilidade e usa as porcentagens do modelo, que o prompt proíbe. Sem elas, **0/0** (`services/ai/difficulty.ts:177`). | Vira `clampChances(parsed.badChance ?? 15, parsed.goodChance ?? 15)`, ou seja, **15/15** (`turn.ts:371`). |
   | `NaN` ou `Infinity` | Caem em "lixo vira `rung 2`" (`normalizeRung`, `difficulty.ts:109-114`). | Idem. |

   A mesma falha produz três políticas diferentes, e a política documentada ("lixo vira 2") é a menos alcançável. O provedor já
   suporta `json_schema` estrito (`openRouter.ts:321-327`). Ninguém o usa.

### 14.3 Camada 2 — as tabelas

**A escada.** `RUNG_TABLE` (`services/game/difficulty.ts:55-63`) é comentada como "condensados da escala 1-10 do Cypher System"
(`:51`). A spec diz "Adaptada do Cypher System" e justifica a condensação dizendo que "um LLM não distingue de forma estável
'Heroic' de 'Immortal'" (`game-mechanics-spec.md:909`). Nenhuma medição acompanha essa afirmação. No Cypher, a dificuldade k
tem número-alvo 3k num d20, ou seja, P(sucesso) = (21 − 3k)/20. A comparação:

| k | Cypher: P(sucesso) | storywell: P(não falhar) = 100 − b | storywell: P(sucesso limpo ou crítico) = g |
| --- | --- | --- | --- |
| 1 | 90% | 95% | 25% |
| 2 | 75% | 90% | 20% |
| 3 | 60% | 80% | 15% |
| 4 | 45% | 70% | 12% |
| 5 | 30% | 60% | 10% |
| 6 | 15% | 50% | 8% |

A curva do Cypher cai 15 pontos por nível. A daqui cai 5–10 pontos ("não falhar") ou 2–5 pontos ("sucesso limpo"). **Sob
nenhuma leitura de "sucesso" a tabela sai da matemática do Cypher.** Ela é inspirada no Cypher, não derivada dele. Do Cypher se
preservou a mecânica de reduzir a dificuldade em passos (perícia, recursos), aqui limitada a ±2 (`difficulty.ts:79-80`).

**As âncoras verbais contradizem a tabela.** O modelo vê descrições, não números. Abaixo, as seis descrições (as mesmas nos dois
prompts) contra o que a tabela de fato entrega (Apêndice A):

| Degrau | Âncora dada ao modelo (`actionOptions.prompt.ts:329-334`) | P(não falhar) | P(sucesso a custo ou melhor) | P(sucesso limpo ou crítico) |
| --- | --- | --- | --- | --- |
| 1 | "almost anyone, almost always" | 95% | 63% | 25% |
| 2 | "needs attention, but a normal person manages" | 90% | 58% | 20% |
| 3 | "a coin flip for a normal person" | 80% | **51%** | 15% |
| 4 | "a coin flip even for someone trained" | 70% | 44% | 12% |
| 5 | "out of reach without real skill or real effort" | 60% | 37% | 10% |
| 6 | "the kind of thing people tell stories about" | 50% | 31% | 8% |

- "Quase sempre" (degrau 1) só se sustenta na coluna "não falhar": 95%.
- "Cara ou coroa" (degrau 3) só se sustenta na coluna "sucesso a custo ou melhor": 51%.
- "Fora de alcance" (degrau 5) não se sustenta em nenhuma coluna: 37–60%.

**Não existe uma definição única de "sucesso" que torne as âncoras coerentes com a tabela.** Até um rotulador perfeito, que
leia as âncoras ao pé da letra, produziria chances que contradizem o que as âncoras prometem.

**As bandas dos seis graus** (`actionResolution.ts:102-119`):

- falha crítica = round(0,25·b);
- sucesso crítico = round(0,25·g);
- parcial = round(0,45·n), com n = 100 − b − g.

A fórmula vem de `rpg-design-guidelines.md` §3.2, apresentada com um "Exemplo de calibração típica" (b = 15, g = 25) e sem
derivação. Os efeitos: o miolo (parcial + sucesso a custo) responde por 42–70% de todos os sorteios em qualquer degrau, e o
miolo se divide sempre 45/55, seja qual for a dificuldade ou a posição. É o LLM narrador que decide o que esses dois graus
significam na ficção.

**As outras tabelas autorais.** Nenhuma tem medição associada, porque não existe telemetria de jogo (§14.8):

- `ESCALATION_MODIFIERS` (`combat.ts:99-107`);
- `BOND_DELTAS`, de "salvou a vida" +20/+15/0 a "matou um aliado" −45/−35/+25 (`bonds.ts:42-60`);
- `BOND_TURN_CAPS` (`:63`);
- `BASE_PATIENCE_BY_ROLE` e `SOCIAL_MOVE_COST` (`social.ts:45-64`);
- `BASE_IMPORTANCE` (`episodicMemory.ts:19-30`);
- os pesos de relevância 0,5/0,3/0,2 com decaimento de 0,98 por turno (`relevance.ts:26-33`);
- `SCENE_BUDGET_TABLE` (`scene.ts:61`).

### 14.4 Camada 3 — passos, limiares e tetos

- **Os passos.** `collectDifficultyModifiers` (`difficulty.ts:208`) aplica até 10 passos: item, atributo alto, atributo baixo,
  ficção, aliado, medo, alcance, ferimento, relógio e desconfiança. Os limiares são escritos à mão: `STAT_EASE_AT = 60`,
  `STAT_HINDER_AT = 25`, `FAR_DISTANCE = 4`, `WOUNDED_RATIO = 0.25`, `CLOCK_PRESSURE_RATIO = 0.75`. A soma é cortada em ±2
  (`capModifiers`, `:299`).
- **Quatro passos nunca disparam em produção.** `contextFromGameState` (`services/ai/difficulty.ts:92-102`) não preenche
  `allyIdsOnStage`, `isThreat`, `targetDistance` nem `dependsOnTargetBelief`. São esses os campos de que dependem os passos de
  aliado, medo, alcance e desconfiança (`difficulty.ts:237,246,251,273`). O próprio comentário admite: "continuam fora até
  alguém saber QUAL é o alvo".
- **Os tetos não batem entre si.**
  - Fora de combate: 50 por valor e 80 na soma (`services/ai/difficulty.ts:35,41`), mas só no caminho de compatibilidade.
  - Em combate: 60/60/85 (`combat.ts`). Esses nunca se aplicam, porque `applyEscalationChances` não é chamada.
- **O volume.** São **66 constantes numéricas escalares** exportadas (47 em `services/game`, 15 em `services/memory`, 4 em
  `services/scenes`) e mais 9 tabelas numéricas (comando no Apêndice C).

### 14.5 Camada 4 — o dado

- **O sorteio.** `const roll = Math.random() * 100;` (`services/ai/actionResolution.ts:170`). Ele é disparado por um componente
  de UI (`ActionInput.tsx:235,310`) **antes** do portão S4.
- **Não há semente nem registro.** O `ActionOutcome` guarda grau, custo, posição e efeito, mas não o `roll` nem as chances
  usadas. Nenhum desfecho contestado pode ser reproduzido ou auditado. Um save não reproduz a própria sequência. Testar o
  caminho de produção exige mockar uma global.
- **O motor puro tem a versão certa e ninguém a usa.** `resolveDegree({ assessment, roll })` (`difficulty.ts:447`) recebe o
  gerador por parâmetro. `services/game/index.ts:24` documenta o pipeline com ela, e `coding-standards.md:49` exige
  `roll: () => number`. O README afirma "sem `Math.random()` … o sorteio é injetado" (`README.md:162-164`), o que é verdade
  para o motor e falso para o jogo.
- **A fórmula das bandas existe duas vezes:** `deriveBands(badChance, goodChance)` (`actionResolution.ts:102`) e
  `outcomeBands(goodChance, badChance)` (`difficulty.ts:399`). A ordem dos argumentos é **invertida** entre as duas, e só a
  segunda limita b + g ≤ 100.

### 14.6 Os fallbacks viram chances jogáveis

As chances de um fallback aparecem na UI como qualquer outra (`ActionInput.tsx:595,611,862-865`). O jogador não tem como saber
que está apostando num valor padrão.

| Situação | Onde | b / g | Distribuição real (crítica / falha / parcial / a custo / sucesso / crítico) |
| --- | --- | --- | --- |
| A geração de opções falha, devolve menos de 5 opções ou JSON inválido | `turn.ts:198-201` → `getDefaultOptions` (`:402-418`) | 5 / 10 | 1 / 4 / 38 / 47 / 7 / 3 |
| A análise da ação digitada vem vazia | `turn.ts:304-309` | 15 / 15 | 4 / 11 / 32 / 38 / 11 / 4 |
| A análise lança exceção (rede ou parse) | `turn.ts:380-389` e, de novo, `ActionInput.tsx:283-289` | 15 / 15 | idem |
| A análise vem sem `rung` numérico | `turn.ts:371` | as do modelo, senão 15/15 | — |
| A opção vem sem `rung` numérico | `services/ai/difficulty.ts:176-177` | as do modelo, senão 0/0 | 0 / 0 / 45 / 55 / 0 / 0 |
| Recusa ou degrau ≥ 7 rebaixados pelos freios de S4 | `turn.ts:319-327,346-355` + `ruling.ts:248-277` | 0 / 0 | **0 / 0 / 45 / 55 / 0 / 0** |

O fallback de opções genéricas (10/5) tem a **mesma** chance de falha do degrau 1, "Simples": 5%. Ele vale para qualquer
situação, inclusive no meio de um combate.

### 14.7 Defeitos de fiação que mudam as chances

**14.7.1 Uma ação impossível rebaixada nunca falha.**

1. Para uma recusa, `analyzeCustomAction` devolve 0/0 (`turn.ts:319-327`); para um degrau ≥ 7, também 0/0 (`:346-355`).
2. A UI sorteia com 0/0 na confirmação (`ActionInput.tsx:310-313`).
3. No envio, `evaluateRuling` passa pelos freios (`ruling.ts:292-344`):
   - forma (precisa de `sideDoor` e `inFiction`);
   - 2 recusas por cena;
   - **nunca duas recusas seguidas** (`:164-165`);
   - cooldown por motivo.
4. Se um freio barra a recusa, `downgrade` (`:248-277`) a transforma em `translate` ou em `allow` com `forcedRung: 6` e
   `forcedPosition: 'desperate'`.
5. `useGameEngine.ts:1238-1241` aplica **só a posição**. O comentário explica: "o grau já foi sorteado na UI e re-sortear aqui
   daria dois sorteios para a mesma ação".
6. `forcedRung` é declarado e repassado (`turnPipeline.ts:259,296`) e nunca lido. Os testes conferem que ele vale 6
   (`ruling.test.ts:201`, `turnPipeline.test.ts:156`), mas nenhum confere que alguém o consome.

**Efeito:** a ação sai com 45% de parcial, 55% de sucesso a custo e **0% de falha**. A spec manda o degrau 6, com 50% de
falha. Na prática, qualquer recusa rebaixada pelos freios vira uma ação que não pode falhar. Isso inclui recusas malformadas, a
terceira da cena e a que vem logo depois de outra. **Basta repetir a ação impossível logo depois de ela ser recusada.**

**14.7.2 A escalada de combate não toca nas chances.**

- `applyEscalationChances` (`combat.ts:121`) soma de +5 a +10 nas chances boas e até +15 nas ruins, com tetos 60/60/85. Seu
  único "chamador" é um comentário (`services/game/index.ts:24`).
- `README.md:179` e `architecture.md:255` a colocam no passo 2 do turno. No jogo, a rodada 6 de uma luta tem as mesmas chances
  da rodada 1.

**14.7.3 A batida de decisão do combate vira opções genéricas.**

- Na escalada 6, o prompt pede **exatamente 3** opções, todas saídas (`actionOptions.prompt.ts:276-277,461`).
- `generateActionOptions` exige `parsed.options.length >= 5` (`turn.ts:42,174`). Se o modelo obedece ao prompt, a resposta é
  descartada e trocada pelas 5 opções genéricas de `getDefaultOptions`, com 10/5 e sem degrau, justamente no clímax da luta.
- O motor tem a regra certa (`DECISION_BEAT_OPTIONS = 3`, `optionCountForCombat`, `combat.ts:48,142-144`), mas nenhum dos dois
  lados a usa. São três fontes de verdade para o mesmo número.

**14.7.4 Um `rung` em string vira 0/0 ou 15/15** (§14.2, item 5).

**14.7.5 Quatro dos dez passos de dificuldade estão desligados** (§14.4).

### 14.8 Por que nada disso pode ser calibrado hoje

Calibrar exige comparar o que o sistema **diz** com o que **acontece**. O projeto não tem nenhum dos dois lados:

- **Não há registro de desfecho.** `ActionOption` carrega `difficulty?: DifficultyAssessment` (`types.ts:447`), mas nenhum
  ponto grava rótulo, chances, sorteio e grau juntos. A distribuição realizada só pode ser recalculada, como fez o Apêndice A,
  e nunca observada.
- **Não há conjunto de referência.** Não existe um conjunto de ações com o degrau "correto" rotulado por gente. Os testes mockam
  o LLM, então medem o motor e não o rotulador.
- **Não há medição de repetibilidade.** Ninguém sabe quantas vezes o mesmo texto recebe o mesmo degrau, nem a concordância
  entre Gemini Flash e DeepSeek Pro.
- **Não há medição de custo** (§6): nem a troca entre qualidade e custo pode ser medida.

### 14.9 O que o projeto já acertou

Este capítulo é crítico, mas a direção do projeto é a certa, e o estado atual é melhor do que o anterior:

- **A troca de porcentagens inventadas por um rótulo.** O sistema antigo pedia porcentagens ao modelo, com uma tabela de
  "complexidade" que punia a elaboração (`customActionAnalysis.prompt.ts:22-23`; `game-mechanics-spec.md` §S3.1). Com rótulo e
  tabela, as chances ficaram limitadas, monotônicas e explicáveis.
- **Regras certas de design:** "say yes or roll the dice" (o degrau 0 não sorteia), "degrau 7 é veto", "complexidade não é
  dificuldade" e o orçamento de recusas, que impede um Mestre que só diz não.
- **A separação certa.** "O modelo emite rótulos. O motor calcula números." é exatamente o encaixe que uma camada de decisão
  tipada precisa: ela entra no lado do rótulo sem tocar no motor.

---

## 15. Decisão tipada com JEV: o que mudaria e o que não mudaria

> **Fonte.** Documentação do prompt-builder (repositório externo): `agent-docs/jev.md` e a descrição do protocolo do fio
> (`engine/jev/wire.js`: `buildDecisionsRequest`, `validateDecisionsResponse`). Os números de custo e latência abaixo são os
> dessa documentação. **Nada aqui mede o desempenho do JEV neste jogo.** Acurácia e calibração só podem vir de uma rodada
> contra um conjunto de referência do próprio storywell (§15.4).

### 15.1 O que é

O JEV (`typesafe/jev-1.13`) é um modelo de **decisão tipada** servido pelo OpenRouter em
`POST https://openrouter.ai/api/alpha/decisions`. Ele não gera texto. Recebe um **estado** (texto ou JSON) e **perguntas
tipadas**, e devolve **distribuições** (`jev.md:1-10`). Os três tipos:

- `noul`: sim/não → `P(sim)`;
- `choice`: 1 de N opções (N ≤ 255) → probabilidades por opção + `confidence`;
- `score`: uma régua ordenada de 2 a 10 níveis → `E[nível]` + probabilidades por nível + `confidence`. A recomendação é
  "Descreva situações, não números" (`:100`).

Características documentadas:

- **Custo e latência:** ~US$ 0,00002 por requisição e ~0,3 s (`:13`).
- **Não é determinístico** (`:88`). Com 2 a 5 repetições por caso se mede o `flipRate`.
- **Bandas de decisão:** com `auto ≥ 0,90` decide sozinho; com `hitl ≥ 0,50` (0,60 para `noul`) pede revisão; abaixo disso se
  abstém (`:89`).
- **Calibração pós-hoc (`fit`):** a temperatura e os limiares são ajustados num split de calibração, mirando 95% de precisão.
  `choice` e `score` costumam sair superconfiantes; `noul`, subconfiante (`:209-212`).
- **Métricas:**
  - acurácia (`score`: |E − y| ≤ 0,5);
  - Brier, ou RPS para `score`;
  - log-loss;
  - ECE sobre a probabilidade da classe prevista;
  - AURC/AUROC;
  - a curva da cascata: acurácia × % escalado × custo (`:190-206`).

Formato no fio. **Os valores são ilustrativos, não medidos:**

```json
{
  "model": "typesafe/jev-1.13",
  "state": { "mundo": "…", "cena": "…", "acao": "Escalar a muralha norte durante a tempestade" },
  "questions": {
    "rung": {
      "type": "score",
      "instructions": "Quão difícil é esta tarefa NESTE mundo para uma pessoa comum, ignorando a ficha do personagem?",
      "criteria": ["Rotineiro: …", "Simples: …", "Padrão: …", "Exigente: …", "Difícil: …", "Formidável: …", "Heroico: …"]
    },
    "impossivel": {
      "type": "noul",
      "instructions": "A ação é impossível neste mundo (não apenas difícil)?",
      "criteria": { "true": "…", "false": "…" }
    }
  }
}
```

```json
{
  "answers": {
    "rung": { "type": "score", "score": 3.25, "probabilities": { "2": 0.1, "3": 0.55, "4": 0.35 }, "confidence": 0.62 },
    "impossivel": { "type": "noul", "noul": 0.03 }
  }
}
```

### 15.2 As decisões do jogo como perguntas tipadas

| Decisão hoje | Quem decide hoje | Pergunta JEV | Critérios já existentes | O que o motor consome |
| --- | --- | --- | --- | --- |
| Degrau de cada opção (5 por turno) | Gemini Flash, T 0,7, rótulo único | `score` de 7 níveis, uma pergunta por opção na mesma requisição | As 7 descrições "who can do this", depois de reconciliadas com a tabela (§14.3) | Nível + banda, ou a mistura da §15.3 |
| Degrau da ação digitada | DeepSeek Pro, T 0 | **A mesma** pergunta `score` | Idem | Idem. Resolve o problema dos dois juízes. |
| "Impossível neste mundo" (degrau ≥ 7) | Sinal implícito de *overflow* | `noul` | `customActionAnalysis.prompt.ts:212-238` ("se pode tentar e ser visto tentando, não é recusa") | O veto, sem precisar inventar um degrau 7 |
| Veredito de S4 | DeepSeek Pro (campo `ruling`) | `choice` {allow, translate, refuse} | Idem | O veredito, com recusa só na banda `auto` |
| Motivo da recusa | Idem | `choice` sobre os 5 `REFUSAL_REASONS` (`ruling.ts:49`) | — | Ledger e cooldown |
| Movimento social por NPC | Mestre, dentro do JSON da narração | `choice` sobre os 7 `SocialMove` | `social.ts:56-64` | `SOCIAL_MOVE_COST` |
| Eventos de vínculo | Mestre (`bondEvents`) | `noul` "houve evento?" + `choice` sobre os 17 `BondEventKind` | `bonds.ts:42-60` | `BOND_DELTAS` |
| Ação ou fala | DeepSeek Flash (`textClassification`) | `choice` por segmento | `textClassification.prompt.ts` | A segmentação do turno |

Os rótulos que o Mestre emite hoje dentro da narração (movimentos sociais, vínculos, memórias) exigiriam uma requisição de
decisão **depois** da narração, com o texto narrado no estado. Pelo custo e pela latência documentados, ela cabe em paralelo com
`heavyContext` e `gridUpdate`, que já rodam em segundo plano.

### 15.3 Como usar a distribuição

**Opção A — cascata, a mudança mínima.**

- Na banda `auto`, usa-se o nível do JEV.
- Na banda `hitl`, escala-se para o rotulador LLM atual, como hoje.
- Na abstenção, o fallback fica **explícito**: marcado na UI e registrado, nunca um 15/15 silencioso.

O degrau exibido continua inteiro e legível.

**Opção B — chances honestas sobre a incerteza.** Mistura-se a tabela pela distribuição:

```
b = Σ_k P(rung = k) · b_k        g = Σ_k P(rung = k) · g_k
```

Com o exemplo ilustrativo P(2) = 0,10, P(3) = 0,55 e P(4) = 0,35:

- b = 0,10·10 + 0,55·20 + 0,35·30 = **22,5**;
- g = 0,10·20 + 0,55·15 + 0,35·12 ≈ **14,5**;
- E[nível] = 3,25.

A chance passa a refletir a dúvida do rotulador. O custo: o medidor de degrau deixa de ser inteiro, e a distribuição só pode
virar chance **depois** do `fit`, porque saídas `score` tendem a ser superconfiantes.

**Nas duas opções:** um sorteio com semente (`hash(storyId, turnCount, índiceDaOpção)`) via `resolveDegree`, e o registro de
`{rótulo, distribuição, banda, b, g, roll, grau}` na mensagem. Isso fecha o ciclo da §14.8.

### 15.4 Como medir: o que falta para "calibrado" virar verdade

1. **Um conjunto de referência rotulado por pessoas.** Ações reais, extraídas de saves exportados (formato v3), com o degrau,
   o veredito e o movimento social que o designer considera corretos, nos 6 idiomas, separadas em `calib` e `test`. **Nada de
   rótulo gerado por IA:** isso cria circularidade (`jev.md:269`).
2. **Uma rodada `jev compare`** do JEV contra os dois rotuladores atuais (Gemini Flash T 0,7 e DeepSeek Pro T 0), medindo:
   - acurácia;
   - RPS/Brier;
   - ECE;
   - AURC;
   - `flipRate`, com 2 a 5 repetições;
   - a curva da cascata.
3. **O `fit`** no split `calib`, com os números finais reportados fora dele.
4. **Telemetria local de desfecho** (IndexedDB), para conferir se a distribuição realizada bate com a tabela e com as âncoras.
   Isso depende da §14.5, não do JEV.

### 15.5 Limites e riscos

1. **Acurácia.** "Espere acurácia igual ou menor que LLMs médios" (`jev.md:15-16`). O ganho está em custo, latência e
   **abstenção calibrada** na cascata, não em acertar mais.
2. **Não é determinístico** (`:88`). Isso já vale para o rotulador de hoje; a diferença é que passa a ser **medido**. A semente
   do sorteio não resolve a variação do rótulo.
3. **Idiomas.** O JEV "não tem avaliação oficial fora do inglês" (`:270`). O jogo roda em pt, es, fr, ru e zh além de en, e o
   conjunto de referência do próprio jogo **é** a avaliação.
4. **`confidence` não é probabilidade** (`:272`). Ela decide a banda e nunca entra no ECE. Usar a distribuição como chance
   exige `fit`.
5. **Contas e contagens são falhas documentadas** (`:271`). Os passos de ajuste (atributos, ferimentos, itens) ficam no código,
   como já estão.
6. **O endpoint é alfa** (`/api/alpha/decisions`). Convém fixar `typesafe/jev-1.13`, nunca `~typesafe/jev-latest` (`:268`).
7. **Não é ZDR.** Nenhum modelo de decisão está na allowlist de retenção zero (`:263`). O texto da história iria a mais um
   endpoint sem ZDR. Para um jogo que já manda tudo ao OpenRouter, é uma nota de política, não um bloqueio.
8. **O que o JEV não corrige:**
   - os valores da `RUNG_TABLE` e das demais tabelas;
   - a incoerência entre âncoras e tabela (§14.3);
   - os defeitos de fiação (§14.7);
   - o `Math.random()` (§14.5);
   - a falta de telemetria (§14.8).

### 15.6 Viabilidade técnica no storywell

- **Navegador.** O endpoint tem CORS aberto (`jev.md:309`): a aba chama direto, com a mesma chave do OpenRouter. A
  implementação cabe nas fronteiras atuais:
  - a rota em `services/providers/`;
  - uma tarefa nova em `constants/models.ts`;
  - o consumo em `services/ai/difficulty.ts`;
  - o motor (`services/game/**`) intocado.
- **Custo.** Uma requisição com 5 perguntas `score` por turno, mais uma por ação digitada: ~US$ 0,00004 por turno, pela tarifa
  documentada. É duas ordens de grandeza abaixo dos "~$0,0022 a mais por turno" que o próprio registro aceitou para as opções
  (`constants/models.ts:419-420`).
- **Latência.** ~0,3 s. As opções já são geradas em segundo plano (`ActionInput.tsx:201-210`), então o tempo fica escondido.
  Na ação digitada, a requisição roda em paralelo com a análise do LLM.

### 15.7 O que não depende de JEV

Metade do problema das porcentagens se resolve com técnicas já disponíveis no próprio projeto:

- `json_schema` estrito, que o provedor já suporta;
- `resolveDegree` com semente, que o motor já tem;
- `optionCountForCombat` e `applyEscalationChances`, que já estão escritas;
- e consumir `forcedRung`.

O JEV entra depois, para responder a pergunta que hoje ninguém consegue responder: **com que confiança este rótulo está
certo?**

---

## 16. Recomendações priorizadas

| Prioridade | Ação | Onde | Corrige |
| --- | --- | --- | --- |
| **P0** | Sortear **depois** do portão S4, ou re-resolver quando houver `forcedRung`, aplicando degrau 6 + `desperate` | `ActionInput.tsx:310`, `useGameEngine.ts:1238-1241` | §14.7.1 |
| **P0** | Ligar `applyEscalationChances` onde as chances são derivadas, ou removê-la e corrigir o README | `combat.ts:121`, `services/ai/difficulty.ts` | §14.7.2 |
| **P0** | Uma só fonte para a contagem de opções, no prompt e no parser | `actionOptions.prompt.ts:276-277`, `turn.ts:42,174` | §14.7.3 |
| **P0** | Passar `selectMemoriesForPrompt(...)` ao Mestre e filtrar as memórias arquivadas | `episodicMemory.ts:238`, `turn.ts`, `gameMaster.prompt.ts:1202` | §8 (S5) |
| **P1** | `json_schema` estrito para `actionOptions` e `customActionAnalysis`, e coerção de `rung` numérico em string | `openRouter.ts:321-327`, `turn.ts` | §14.2 |
| **P1** | Remover as mensagens de sistema legadas que pedem probabilidades e complexidade | `turn.ts:157-158,287`, `customActionAnalysis.prompt.ts:183` | §14.2 |
| **P1** | Sorteio com semente via `resolveDegree`, gravando `roll`, b, g, degrau e grau na mensagem | `actionResolution.ts:170`, `difficulty.ts:447` | §14.5, §14.8 |
| **P1** | Fallbacks explícitos: origem `fallback` visível e traduzida, com uma única política no lugar de 15/15, 10/5 e 0/0 | `turn.ts`, `ActionInput.tsx` | §14.6 |
| **P1** | Uma só implementação das bandas | `actionResolution.ts:102`, `difficulty.ts:399` | §14.5 |
| **P1** | Declarar `@testing-library/dom` em `devDependencies` | `package.json` | E1 |
| **P2** | Reconciliar as âncoras verbais com a `RUNG_TABLE`, escolhendo uma definição de "sucesso" | os dois prompts e `difficulty.ts:55-63` | §14.3 |
| **P2** | Um único rotulador para opções e ações digitadas, ou medir a concordância entre os dois | `constants/models.ts:402,422` | §14.2 |
| **P2** | Conjunto de referência humano + `jev compare` contra os rotuladores atuais, decidindo a adoção por dados | — | §15.4 |
| **P2** | Zerar os 10 erros de tipo da aplicação (4 são defeitos reais) e tornar o typecheck bloqueante | CI | E2 |
| **P2** | Registrar o custo devolvido pelo OpenRouter | `utils/ai.ts:263,287` | §6, E11 |
| **P2** | Code-splitting (`React.lazy`) e orçamento de bundle | `vite.config.ts` | §11 |
| **P2** | Quebrar `useGameEngine` e `handleSendMessage` em unidades testáveis | `hooks/` | E3 |
| **P3** | Acessibilidade: zoom, `lang`, rótulos e teclado no grid | `index.html:6` e componentes | P4 |
| **P3** | CSP via `<meta>`; avaliar `sessionStorage` opcional para a chave | `index.html` | P5 |
| **P3** | Remover `openai`, renomear `openaiClient.ts` e planejar a migração dos nomes `infinitum_*` | `package.json:29` etc. | P1, P2 |
| **P3** | Corrigir README, `architecture.md`, `providers.md` e `database_structure.md` | `docs/` | Apêndice D |

---

## Apêndices

### Apêndice A — distribuição exata por degrau

São as bandas de `deriveBands` (`actionResolution.ts:102-119`) com o arredondamento do JavaScript. Os valores são exatos; a
simulação de 100 000 sorteios por linha (Apêndice C) reproduz cada um com erro de ±0,3 ponto.

| Entrada | b | g | n | Falha crítica | Falha que avança | Parcial | Sucesso a custo | Sucesso | Sucesso crítico |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Degrau 0 | — | — | — | — | — | — | — | **100** (sem sorteio) | — |
| Degrau 1 | 5 | 25 | 70 | 1 | 4 | 32 | 38 | 19 | 6 |
| Degrau 2 | 10 | 20 | 70 | 3 | 7 | 32 | 38 | 15 | 5 |
| Degrau 3 | 20 | 15 | 65 | 5 | 15 | 29 | 36 | 11 | 4 |
| Degrau 4 | 30 | 12 | 58 | 8 | 22 | 26 | 32 | 9 | 3 |
| Degrau 5 | 40 | 10 | 50 | 10 | 30 | 23 | 27 | 7 | 3 |
| Degrau 6 | 50 | 8 | 42 | 13 | 37 | 19 | 23 | 6 | 2 |
| Fallback 15/15 | 15 | 15 | 70 | 4 | 11 | 32 | 38 | 11 | 4 |
| Opções genéricas 10/5 | 5 | 10 | 85 | 1 | 4 | 38 | 47 | 7 | 3 |
| 0/0 (recusa rebaixada, opção sem `rung`) | 0 | 0 | 100 | 0 | 0 | 45 | 55 | 0 | 0 |

### Apêndice B — inventário de números autorais do motor

| Arquivo | Constantes escalares exportadas | Tabelas numéricas |
| --- | --- | --- |
| `services/game/social.ts` | 12 | `BASE_PATIENCE_BY_ROLE`, `SOCIAL_MOVE_COST` |
| `services/game/bonds.ts` | 12 | `BOND_DELTAS`, `BOND_TURN_CAPS`, `THREAT_OBEDIENCE_DELTA` |
| `services/memory/episodicMemory.ts` | 11 | `BASE_IMPORTANCE` |
| `services/game/combat.ts` | 10 | `ESCALATION_MODIFIERS` |
| `services/game/difficulty.ts` | 7 | `RUNG_TABLE` |
| `services/memory/relevance.ts` | 4 | — |
| `services/scenes/locationSnapshot.ts` | 4 | — |
| `services/game/scene.ts` | 3 | `SCENE_BUDGET_TABLE` |
| `services/game/ruling.ts` | 3 | — |
| **Total** | **66** | **9** |

Fora do motor, e portanto contra a regra do README, ficam:

- os tetos 50/80 (`services/ai/difficulty.ts:35,41`);
- os fallbacks 15/15 e 10/5 (`services/ai/turn.ts`, `ActionInput.tsx`);
- `OPTION_COUNT = 5` (`turn.ts:42`);
- a batida de decisão com literais (`actionOptions.prompt.ts:276-277`);
- `TURN_CAPS` (`services/ai/responseTransform.ts:81`).

### Apêndice C — comandos e script de medição

```bash
# Erros de tipo, por configuração
npx tsc -p tsconfig.json --noEmit 2>&1 | grep -c "error TS"          # 10
npx tsc -p tsconfig.test.json --noEmit 2>&1 | grep -c "error TS"     # 107 com @testing-library/dom instalado
npx tsc -p tsconfig.strict.json --noEmit 2>&1 | grep -c "error TS"   # 42

# Gates
npx eslint . && npx prettier --check . && npx jest --silent && npm run test:coverage && npm run build

# Constantes numéricas escalares exportadas pelo motor (66)
cat services/game/*.ts services/memory/*.ts services/scenes/*.ts \
  | grep -cE "^export const [A-Z][A-Z0-9_]+ = -?[0-9][0-9_.]*;"

# Chamadores de produção de uma função do motor (exemplo: nenhum)
git grep -n "applyEscalationChances" -- '*.ts' '*.tsx' ':(exclude)__tests__/**'
```

Simulação das distribuições com o código real do projeto (`npx tsx sim.ts`, a partir da raiz do repositório):

```ts
import { resolveAction } from './services/ai/actionResolution';
import { RUNG_TABLE } from './services/game/difficulty';

const N = 100_000;
const DEGREES = ['critical_failure', 'failure_forward', 'partial', 'success_at_cost', 'success', 'critical_success'];
const run = (label: string, goodChance: number, badChance: number, finalRung?: number) => {
	const counts: Record<string, number> = Object.fromEntries(DEGREES.map((d) => [d, 0]));
	const option = { text: 'x', goodChance, badChance, goodHint: '', badHint: '' };
	for (let i = 0; i < N; i++) counts[resolveAction(option, { finalRung: finalRung as never }).degree]++;
	console.log(label, DEGREES.map((d) => `${d}=${((100 * counts[d]) / N).toFixed(1)}%`).join(' '));
};
for (const r of [1, 2, 3, 4, 5, 6] as const) run(`rung ${r}`, RUNG_TABLE[r].goodChance, RUNG_TABLE[r].badChance, r);
run('0/0', 0, 0);
run('15/15', 15, 15);
run('10/5', 10, 5);
```

### Apêndice D — divergências entre documentação e código

| Documento | Diz | O código faz |
| --- | --- | --- |
| `README.md:135-136` | Pro em tudo o que o jogador lê ou escolhe; Flash em 5 tarefas | 8 tarefas em `google/gemini-3.5-flash`, incluindo `actionOptions` |
| `README.md:137,141-142` | Gemini é o último elo, "disjuntor não-chinês no fim" | Gemini é o **primeiro** (`constants/models.ts:172-181`) |
| `README.md:138` | Voz: `gpt-audio-mini` → `gpt-audio` | kokoro → mai-voice-2-flash → qwen-audio-3.0-tts-flash (`:282-286`) |
| `README.md:120` | Sem chave, transcrição por Web Speech "só microfone ao vivo, não arquivo" | A UI só envia blob gravado (`VoiceInput.tsx:139`); `transcribeFromMicrophone` não tem chamador, então não há transcrição sem chave |
| `README.md:162-164` | "sem `Math.random()` … o sorteio é injetado" | `actionResolution.ts:170` |
| `README.md:179` | `applyEscalationChances` no passo 2 | Sem chamador |
| `README.md:107` | `useGameEngine.ts:1717` | A gravação está em `:1773` e `:1785` |
| `architecture.md:63-73` | 6 módulos em `services/game`, `contexts/` vazio | Existe `scene.ts`; `ApiKeyProvider` está montado |
| `architecture.md:149-150` | Só DeepSeek no texto; Gemini por último na imagem | Gemini Flash em 8 tarefas; Gemini primeiro na imagem |
| `architecture.md:175-179,192` | `actionOptions` em "(Pro, high)" | Gemini Flash (`constants/models.ts:422`) |
| `architecture.md:194-202` | `playerMessageProcessing`, `buildStoryInitializationPrompt` e `narrativeQualityAnalysis` como vivos | Sem chamador em runtime |
| `architecture.md:22,337` | Parse de JSON em `providers/json.ts` | `JSON.parse(cleanJsonString())` em 13 pontos |
| `architecture.md:255` | `applyEscalationChances` no turno | Sem chamador |
| `architecture.md:445-454` | 73 suítes; cobertura de 73,65% | 91 suítes; 77,82% |
| `providers.md:357,475` | "Use sempre `parseJsonResponse`"; parse de JSON corrigido | Só `scripts/verify-providers.ts` o usa |
| `providers.md:474` | `validateOpenAIKey` relança erros de quota e rede | Devolve `true` (`utils/ai.ts:319-324`) |
| `providers.md:80-81` | "O app manda 1K" | O avatar pede 512 |
| `providers.md:194-199` | Degradação de `json_schema` | O código existe, mas nunca roda: nenhuma tarefa manda schema |
| `providers.md:423` | Recomenda `transcribeFromMicrophone` | A UI não usa |
| `database_structure.md:53` | `saveGame` "ao fim do turno" | A cada `safeUpdateStory`, várias vezes por turno, e nunca apaga |
| `constants/models.ts:374,414-421` | "xhigh + Pro"; "o usuário pediu Pro" | `geminiFlash` (`:376-392,422`) |
| `constants/models.ts:481` | Chave legada "lida uma vez… depois removida" | É a única chave gravada |
| `useGameEngine.ts:1262`, `prompts/index.ts:16` | GPT-4.1, GPT-4.1-nano | DeepSeek |
| `turnPipeline.ts:173-180` | "PENDÊNCIA: falta UM salto" | Já resolvido (`ActionInput.tsx:235-238`) |
| `services/game/index.ts:24` | `deriveDifficulty → applyEscalationChances → resolveDegree` | `deriveDifficulty → resolveAction` (`Math.random`) |

*Documento gerado em 2026-12-12 sobre o commit `f6a3510`. Ao corrigir qualquer item, atualize a linha correspondente aqui ou
marque o documento como histórico, como o projeto já faz com
[`analise-sistemas-probabilidades.md`](./analise-sistemas-probabilidades.md).*
