# storywell.games

> RPG narrativo single-player que roda **inteiro no navegador**. Um Mestre de jogo movido a LLM
> conduz a história; o mundo, os vínculos e a memória persistem no IndexedDB da sua máquina.

**Versão:** 2.0.73 · **Stack:** React 19 + Vite 6 + TypeScript · **Provedor de IA:** OpenRouter
(texto, imagem, voz e transcrição com **uma única chave**) · **Backend:** nenhum

---

## Sumário

1. [O que o jogo faz](#o-que-o-jogo-faz)
2. [Como rodar](#como-rodar)
3. [Como configurar a chave do OpenRouter](#como-configurar-a-chave-do-openrouter)
4. [Modelos usados](#modelos-usados)
5. [Os sete sistemas](#os-sete-sistemas)
6. [Um turno, do começo ao fim](#um-turno-do-começo-ao-fim)
7. [Estrutura do repositório](#estrutura-do-repositório)
8. [Qualidade: o que é medido](#qualidade-o-que-é-medido)
9. [Edição offline (Electron + LFM3 + d1-2B)](#edição-offline-electron--lfm3--d1-2b)
10. [Entregue nesta rodada](#entregue-nesta-rodada-2026-12-12)
11. [Limitações conhecidas](#limitações-conhecidas)
12. [O que falta ser feito](#o-que-falta-ser-feito)
13. [Contribuindo](#contribuindo)
14. [Documentação](#documentação)

---

## O que o jogo faz

Você escolhe um universo, descreve seu personagem e joga por turnos. A cada turno o Mestre narra o
que aconteceu e oferece **cinco ações** — ou você escreve a sua. O que o jogo faz de diferente:

| Recurso                        | O que significa na prática                                                                                     |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| **Risco visível**              | Cada ação mostra a chance de dar muito certo e de dar muito errado **antes** de você clicar.                     |
| **Seis graus de desfecho**     | Não existe só "deu certo/deu errado": há sucesso crítico, sucesso, sucesso a custo, sucesso parcial, falha que empurra a história e falha crítica. |
| **NPC com paciência**          | Todo personagem tem um limite de conversa. Ele **nunca** é restaurado — nem trocando de cena, nem dando presente. Insistir tem preço. |
| **Combate que termina**        | Batalha é uma cena com limite mole de 5 e duro de 8 rodadas, e a pressão sobe a cada rodada.                     |
| **O Mestre pode dizer "não"**  | Ação impossível para o universo é **vetada antes** de ser resolvida — e recusa não gasta o seu turno.            |
| **Memória episódica**          | Promessa, dívida, traição e segredo viram fatos com importância, prazo e consequência. O NPC lembra.             |
| **Vínculos que mudam**         | Afeto, confiança e medo formam um grafo por par de personagens, com decadência e testemunhas.                    |
| **Cenário que continua**       | O baú que você abriu continua aberto quando você volta. O guarda que você matou não está de pé.                  |
| **Mapa tático 10×10**          | O `StoryCard` gira e mostra a posição de todo mundo na cena.                                                     |
| **Arte gerada**                | Avatar de personagem e fundo de local são gerados sob demanda e cacheados.                                       |
| **Voz nos dois sentidos**      | TTS para ouvir a narração, transcrição para falar em vez de digitar (com fallback para a Web Speech API do navegador). |
| **Tema por história**          | Paleta e tipografia são geradas por história e aplicadas em runtime.                                             |
| **6 idiomas**                  | `en`, `pt`, `es`, `fr`, `ru`, `zh` — o idioma vale para a UI **e** para os prompts.                              |

Tudo isso roda no cliente. Não há servidor do jogo: o estado inteiro fica no IndexedDB do seu
navegador, e a única saída de rede é para o provedor de IA.

---

## Como rodar

**Pré-requisitos:** Node.js 22+ (é a versão usada no CI) e npm 10+.

```bash
npm ci            # instalação reprodutível a partir do package-lock.json
npm run dev       # servidor de desenvolvimento do Vite
```

Abra o endereço que o Vite imprimir; a UI vai pedir a chave de API e o idioma.

**Build e preview de produção:**

```bash
npm run build
npm run preview
```

**Testes e verificações:**

```bash
npm test                       # suíte Jest completa
npm run test:watch             # modo watch
npm run test:coverage          # com limiar de cobertura (é o que o CI roda)
npm run lint                   # eslint
npm run format:check           # prettier
npm run validate:translations  # chaves de i18n sincronizadas entre os 6 idiomas
npm run typecheck              # tsc da aplicação
npm run typecheck:all          # aplicação + testes + configs + Storybook
npm run storybook              # catálogo de componentes em http://localhost:6006
npm run build-storybook        # build estático do catálogo (storybook-static/)
npm run typecheck:storybook    # tsc das stories e da config do Storybook
```

Os hooks do Husky rodam sozinhos (`prepare`). Para pular num commit pontual: `HUSKY=0 git commit`.
Ao instalar dependências em worktree ou CI, use `HUSKY=0 npm ci` — o script `prepare` grava
`core.hooksPath` no diretório `.git`, que numa worktree é **compartilhado** com o repositório
principal.

---

## Deploy do site

- **GitHub Pages:** `www.storywell.games` é publicado pelo workflow
  `.github/workflows/deploy-pages.yml` a cada push na `main` (hoje responde com
  `Server: GitHub.com`).
- **Vercel:** o projeto `storywell-games.vercel.app` também acompanha a `main`
  pelo Git; `vercel.json` fixa framework Vite, build `npm run build` e saída
  `dist`. O domínio `storywell.games` ainda aponta para o Pages — unificar o
  domínio canônico é uma pendência registrada em “O que falta ser feito”.
- A CLI da Vercel nesta máquina está **deslogada**; o deploy validado é o
  automático por push, não um `vercel deploy` manual.

---

## Storybook: o catálogo da interface

O app tem um Storybook próprio, com **42 componentes**, **199 stories** e **49 páginas de
documentação** — inclui autodocs gerados das props TypeScript e uma visão do jogo montada de ponta a
ponta em `Fluxos/Gameplay`.

```bash
npm run storybook        # dev server, http://localhost:6006
npm run build-storybook  # artefato estático em storybook-static/ (ignorado pelo git)
```

O que ele acrescenta ao Jest:

- **Estados visuais** que teste unitário não vê: variantes, tamanhos, carregando, vazio, erro,
  desabilitado.
- **Aba Accessibility** (`@storybook/addon-a11y`), que roda axe no iframe de cada story.
- **Toolbar de tema** com 7 paletas de runtime (pedra, cyberpunk, fantasia, terror, sci-fi, alto
  contraste, pixel 8-bit) e um interruptor **Com chave / Sem chave** para os estados de
  `ApiKeyContext`.
- **Docs vivos** (`Fundamentos/Design tokens` e `Fundamentos/Temas` são gerados a partir de
  `constants/tokens.ts` e dos presets de tema — não de uma cópia que envelhece).

Convenções:

- Stories vivem em `stories/`, **fora de `components/`**: o Jest mede cobertura sobre
  `components/**` e o `tsconfig.json` do bundle não inclui `stories/`. A tipagem delas roda em
  `tsconfig.storybook.json`.
- Story **não chama rede**. Estados que dependem de IA (opções de ação, cores geradas, áudio
  sintetizado) aparecem no estado inicial ou desabilitado, e a story diz isso.
- O CSS é o **mesmo do app**: `src/styles/app.css` (extraído do `index.html` nesta mudança) é
  importado pelo `index.html` e pelo `.storybook/preview.tsx`; o Tailwind entra depois, na mesma
  ordem de produção.
- `npm run typecheck:storybook` e `npm run build-storybook` são gates bloqueantes no CI.

---

## Edição offline (Electron + LFM3 + d1-2B)

O repositório agora também constrói uma **edição desktop 100% offline**, sem
chave de API: Electron carregando o mesmo React + um `llama-server` sidecar com
dois modelos pequenos.

| Peça | Modelo | Papel |
| --- | --- | --- |
| Prosa | **LFM3-1.7B Q4_K_M** (1,10 GB) | narração a partir de micro-prompts |
| Decisão | **d1-2B Q4_K_M** (1,10 GB) | `noul`/`choice`/`score` em um forward pass |
| Motor | llama.cpp **b11960** Vulkan | `/v1/chat/completions` + `/v1/systemone` |

```bash
npm run offline:models          # baixa/verifica os GGUF (sha256)
npm run offline:test            # gate real: opções → ação → turno
npm run offline:create          # criação de campanha em 3 chamadas
npm run offline:demo            # 3 turnos com o diretor narrativo
npm run offline:e2e             # Playwright: turno completo na janela
npm run offline:e2e:create      # Playwright: onboarding + criação + jogo
npm run offline:desktop:build   # renderer + main/preload
npm --prefix offline start      # abre o app Electron
```

O que mudou em relação ao modo nuvem:

- **24 micro-prompts + 6 blocos de grau** por funcionalidade, cada um com o
  contexto narrativo da cena (personagens, `want`, faixas de paciência/vínculo/HP,
  relógios, memórias, fatos verificáveis). O prompt monolítico de ~1.900 linhas
  não é usado no offline.
- **O d1-2B escolhe; o motor calcula.** Dificuldade, posição, efeito, modo de
  cena, veredito, alvos, relógios, vínculos e memória viram perguntas tipadas; as
  porcentagens saem de `RUNG_TABLE`/`outcomeBands`, nunca do modelo.
- **Estrutura narrativa** com 5 atos, 7 beats, dívidas de recompensa e exploração
  e curva de tensão (`services/offline/narrative`).
- **Cores por presets**: 9 paletas fechadas; o d1 só escolhe preset e tamanho de
  fonte (`services/offline/theme`). Nenhum hexadecimal vem do modelo.
- **Onboarding determinístico**: 6 perguntas fixas; a criação usa 3 prompts de
  mundo em vez de 7 chamadas.

Arquitetura, medições e limites: [`offline/docs/OFFLINE-ARCHITECTURE.md`](offline/docs/OFFLINE-ARCHITECTURE.md)
e [`offline/docs/PROMPT-LIBRARY.md`](offline/docs/PROMPT-LIBRARY.md).

Limites desta entrega: imagem e voz locais (sd-server/Kokoro-Chatterbox) ficam
para a próxima fase; o onboarding determinístico está localizado em pt/en (as
outras línguas usam o roteiro em inglês).

---

## Entregue nesta rodada (2026-12-12)

- **Storybook completo** em `stories/` + `.storybook/`: **199 stories e 49 docs**
  no build (`storybook-static/index.json`), tema, a11y, toolbar de paletas e
  fluxo de gameplay; `typecheck:storybook` e `build-storybook` bloqueantes no CI.
- **Edição offline** integrada ao app sem quebrar o modo web: `isOfflineDesktop()`
  desvia chave, criação, turno, opções, ação digitada, tema e entrada do jogador.
- **24 micro-prompts + 6 blocos de grau** (`services/offline/prompts`), contexto de
  cena em faixas, diretor narrativo de 5 atos/7 beats, decisão d1 em lote e
  motor dono de todas as porcentagens.
- **Cores por presets** (`services/offline/theme`): 9 paletas; o d1 só escolhe
  preset e tamanho de fonte.
- **Criação offline**: onboarding determinístico de 6 perguntas + 3 chamadas ao
  LFM3; `jsonrepair` e teto de 700 tokens protegem o JSON do modelo.
- **Runtime Electron**: `llama-server` b11960 Vulkan em `127.0.0.1`, chave
  aleatória por spawn, CSP local, modelos verificados por sha256 e engine local.
- **E2E Playwright** do turno (`CICLO: 2`) e da criação completa, com fixture
  versionada em `offline/scripts/fixtures/`.
- **Medições desta rodada**: 99 suítes/2005 testes/53 snapshots, 0 erros de tipo
  (app, node, storybook e offline), 0 erros de ESLint, build web de 1890 módulos,
  cobertura 78,44% statements/64,22% branches.

---

## Como configurar a chave do OpenRouter

O jogo precisa de **uma** chave, a do [OpenRouter](https://openrouter.ai). Ela cobre texto, imagem,
voz e transcrição.

1. Crie uma conta gratuita em `https://openrouter.ai` e gere a chave em
   `https://openrouter.ai/keys` (formato `sk-or-...`).
2. Ponha crédito na conta — o OpenRouter é pré-pago e você paga só o que usar. O painel deles mostra
   o custo exato de cada requisição.
3. Rode o app e cole a chave no campo `ENTER OPENROUTER KEY...` da tela inicial. Há um guia passo a
   passo dentro do próprio app, na ajuda da tela inicial.
4. A chave é gravada no **`localStorage` do seu navegador** e enviada direto ao OpenRouter. Ela não
   passa por nenhum servidor deste projeto — não existe servidor deste projeto. Você pode revogá-la
   a qualquer momento no painel do OpenRouter.

> ℹ️ **Detalhe de implementação, para quem for mexer no código:** a chave é **gravada** sob o nome
> legado `localStorage['infinitum_api_key']` (`hooks/useGameEngine.ts:1717`), enquanto a leitura
> (`resolveCredentials`, `readStoredApiKey`) tenta `storywell_openrouter_key` **primeiro** e cai para
> a legada. Nada no app escreve na chave nova, então na prática toda credencial existente mora na
> velha — e a leitura dela **não pode** ser removida sem deslogar todo mundo. Uma chave da OpenAI
> não funciona em campo nenhum.

**Sem chave**, o comportamento é explícito e não silencioso:

| Capacidade  | Sem chave                                             |
| ----------- | ----------------------------------------------------- |
| Texto       | erro `invalid_key` legível — o jogo não anda           |
| Imagem      | erro `unsupported` legível — sem avatar e sem cenário  |
| Voz         | cai para a **Web Speech API** do navegador             |
| Transcrição | Web Speech, limitada (só microfone ao vivo, não arquivo) |

**Nenhum segredo entra no bundle.** `vite.config.ts` usa `envPrefix: []`, o workflow de deploy não
injeta chave nenhuma e `.gitignore` cobre `.env`. Credencial vem do `localStorage` do usuário, ponto.

---

## Modelos usados

Toda decisão de modelo mora em **`constants/models.ts`**, e em nenhum outro lugar. Nenhum chamador
escreve nome de modelo: ele pede uma **tarefa** (`generateTextForTask('gameMaster', …)`) e o registry
responde com modelo, esforço de raciocínio, temperatura e formato.

| Capacidade   | Modelo                                                                          |
| ------------ | ------------------------------------------------------------------------------- |
| Texto        | `deepseek/deepseek-v4.1-flash-1017` — **todas** as tarefas de LLM (não há mais tier Pro/Flash) |
| Decisão      | `liquid/d1.3-ultra` via **Decisions API** (`noul`/`choice`/`score`); escolhe dificuldade e veredito, o motor calcula as chances |
| Imagem       | `google/gemini-nano-banana-3` **somente em 1K** (Nano Banana 3 barato; sem 2K/4K) |
| Voz          | `openai/gpt-audio-mini` → `openai/gpt-audio`                                     |
| Transcrição  | `openai/gpt-audio-mini`, reserva `google/gemini-3.5-flash-lite`                  |

A decisão é enriquecimento: se a chave/conta não tiver a alpha Decisions, o app cai no caminho de
chat existente sem quebrar o turno. A imagem usa **uma** resolução paga (1K), a pedido do dono, e o
fallback de prompt reescreve para um personagem **original** quando o pedido colide com política/IP —
nunca alega que o resultado é o personagem bloqueado. A conta de imagem está em
[`docs/image-model-selection.md`](docs/image-model-selection.md).

**OpenCode Zen** continua no código como alternativa de texto, mas está **desligado**
(`OPENCODE_ZEN_ENABLED = false`), e o roteador obedece à flag.

---

## Os sete sistemas

| #      | Sistema                    | Motor                                 |
| ------ | -------------------------- | ------------------------------------- |
| **S1** | Paciência por personagem    | `services/game/social.ts`             |
| **S2** | Cadência de batalha         | `services/game/combat.ts`             |
| **S3** | Dificuldade em 7 degraus    | `services/game/difficulty.ts`         |
| **S4** | Veto do Mestre              | `services/game/ruling.ts`             |
| **S5** | Memória episódica           | `services/memory/episodicMemory.ts`   |
| **S6** | Grafo de afinidade          | `services/game/bonds.ts`              |
| **S7** | Cache de cenário            | `services/scenes/locationSnapshot.ts` |

Todos são **função pura**: sem React, sem IndexedDB, sem rede, sem `Date.now()` e sem
`Math.random()` — o turno chega como parâmetro e o sorteio é injetado, para o teste ser
determinístico. A regra que os atravessa:

> **O modelo emite rótulos. O motor calcula números.**

Especificação em [`docs/game-mechanics-spec.md`](docs/game-mechanics-spec.md); doutrina em
[`docs/rpg-design-guidelines.md`](docs/rpg-design-guidelines.md).

---

## Um turno, do começo ao fim

```
escolha (ou ação escrita à mão)
   │
   ├─ 1  evaluateRuling (S4) ......... 'refuse' PARA AQUI, sem gastar o turno
   ├─ 2  deriveDifficulty (S3) + applyEscalationChances (S2) + resolveAction
   ├─ 3  generateGameTurn ............ o Mestre narra o desfecho JÁ decidido
   ├─ 4  deriva de cenário (S7) ANTES da regeneração de paciência (S1)
   ├─ 5  runMemoryMaintenance (S5)
   ├─ 6  vínculos (S6), um ledger por turno
   └─ 7  turnCount++ e scene.budget.spent++ no mesmo ponto
   │
   └─ saveGame (IndexedDB) · heavyContext · grid · pré-carga das próximas opções
```

A ordem vive em `hooks/turnPipeline.ts`, e **nenhuma regra de jogo mora lá** — só a ordem.

---

## Estrutura do repositório

```
constants/models.ts      ponto ÚNICO de decisão de modelo (23 tarefas)
constants/tokens.ts      escalas visuais estáticas (espaço, raio, sombra, z-index)
services/providers/      camada de provedor: fetch nativo, retry, timeout, concorrência
services/ai/             prompts (15 builders) + tradução estado ↔ modelo
services/game/           MOTOR PURO — S1, S2, S3, S4, S6 + orçamento de cena
services/memory/         MOTOR PURO — S5
services/scenes/         MOTOR PURO — S7
services/db.ts           Data Mapper sobre IndexedDB (v4, 8 stores)
hooks/turnPipeline.ts    a ordem do turno (e só a ordem)
hooks/useGameEngine.ts   estado React + persistência + orquestração
contexts/                ApiKeyContext — a chave do OpenRouter para a árvore inteira
components/atoms/        14 átomos
components/molecules/    12 moléculas
components/             16 organismos
stories/                catálogo Storybook (átomos, moléculas, organismos, telas, fluxos)
.storybook/             config do Storybook (docs, a11y, tema, CSS compartilhado)
i18n/locales.ts          6 idiomas
__tests__/              suíte Jest espelhando a árvore
docs/                   arquitetura, provedores, mecânicas, tooling
scripts/                verificação de provedor, sondagem, validação de i18n
```

---

## Qualidade: o que é medido

Medido em **2026-12-12**, no commit `7aa70eca` (base do lote de correções):

| Comando                                    | Resultado                                     |
| ------------------------------------------ | --------------------------------------------- |
| `npm run build`                            | ✅ 1890 módulos transformados                  |
| `npm test`                                 | ✅ 99 suítes · 2005 testes · 53 snapshots      |
| `npm run test:coverage`                    | ✅ 78,44% statements · 64,22% branches         |
| `npm run lint`                             | ✅ 0 erros · 101 avisos                        |
| `npm run format:check`                     | ✅                                             |
| `npm run validate:translations`            | ✅                                             |
| `npx tsc -p tsconfig.node.json --noEmit`   | ✅ 0 erros                                     |
| `npx tsc -p tsconfig.json --noEmit`        | ✅ 0 erros (bloqueante desde 2026-12-12)       |
| `npx tsc -p tsconfig.test.json --noEmit`   | ⚠️ 98 erros (não bloqueante, medidos)          |
| `npm run typecheck:storybook`              | ✅ 0 erros                                     |
| `npm run build-storybook`                  | ✅ 199 stories · 49 docs                       |

O que cada gate **não** mede — e a dívida por arquivo — está em [`docs/tooling.md`](docs/tooling.md).
Um gate verde não quer dizer "está tudo certo": quer dizer "aquilo que ele olha está certo".

---

## Limitações conhecidas

Registradas aqui porque escondê-las é pior do que tê-las.

1. **Nada foi comprovado contra o OpenRouter real.** Não há chave válida no ambiente de
   desenvolvimento; `npx tsx scripts/verify-providers.ts` devolve hoje **0 PASS · 4 FAIL · 2 SKIP**
   (as falhas são `401 invalid_key`). O que **está** provado é o que o app **manda** — rota, id de
   modelo, corpo e cabeçalho — por sondagem de rota e por testes com `fetch` mockado que inspecionam
   a requisição real. A ida e a volta com um modelo respondendo, não. O mesmo vale para a Decisions
   API alpha do `liquid/d1.3-ultra`: há cliente, fallback e teste de corpo, mas nenhuma chamada real
   com chave nesta máquina.
2. **A direção de tom emocional do TTS não é aplicada.** `POST /audio/speech` do OpenRouter aceita
   `model`, `input`, `voice`, `response_format` e `speed` — e nada mais. O jogo monta uma direção de
   tom por NPC e ela **não chega ao modelo**; o adapter a descarta em voz alta (`console.warn` +
   `SpeechResponse.unsupportedDirectives`) para o silêncio não passar por sucesso.
3. **A cadeia de voz não foi otimizada.** Existem **19 modelos de TTS dedicados** em
   `?output_modalities=speech` — incluindo chineses (`qwen/qwen-audio-3.0-tts-flash`,
   `minimax/speech-2.8-*`) — que **não foram avaliados**, porque a base de cobrança é outra (token de
   texto de entrada contra token de áudio de saída) e faltou o dado para fechar a comparação. Fica em
   aberto.
4. **A imagem agora é Nano Banana 3 em 1K**, por decisão de custo do dono. O
   fallback de prompt remove IP/pessoa real e propõe um personagem **original**;
   não tenta enganar o filtro nem alegar que a arte é o personagem bloqueado.
5. **A chave é gravada sob o nome legado `infinitum_api_key`**, embora a leitura prefira
   `storywell_openrouter_key` — nada no app escreve na chave nova. Ver a nota na seção da chave.
6. **0 erros de tipo na aplicação e 97 nos testes**, medidos e visíveis no CI — o da aplicação é
   bloqueante desde 2026-12-12; o dos testes segue em modo não
   bloqueante. A medição por arquivo, com o comando que a produziu, está em
   [`docs/tooling.md`](docs/tooling.md) §3. `utils/inventory.ts` — que concentrava 15 dos
   25 — foi zerado no lote de correções (BUG-004).
7. **O Storybook não cobre estados que dependem da rede.** Opções de ação (`generateActionOptions`),
   cores geradas por IA e áudio sintetizado só aparecem no estado inicial/desabilitado; para vê-los
   de verdade é preciso a API e uma chave.
8. **Nenhum gate mede** acessibilidade, tamanho de bundle, licença de dependência, `npm audit` nem
   performance.

---

## O que falta ser feito

Estado em 2026-12-12. Nada aqui bloqueia rodar o jogo hoje; são as próximas
frentes, em ordem de impacto.

### Offline / desktop

- [ ] **Empacotar de verdade** (`offline/package.json` só tem o script `dist`;
  falta `electron-builder` configurado): `appId`, ícone, assinatura de código,
  auto-update e incluir `offline/models/` + `offline/engine/` no instalador
  (~2,3 GB) ou baixá-los no primeiro uso com retomada e verificação.
- [ ] **Downloader na UI**: `offline:models:ensure` e o progresso já existem no
  IPC, mas hoje o fluxo é por CLI (`npm run offline:models`); falta tela de
  primeira execução com tamanho, hash, progresso e pausa.
- [ ] **Imagem local** (sd-server) e **voz local** (Kokoro/Chatterbox): os prompts
  `IMAGE_*` existem e a UI já tem os pontos de integração, mas
  `services/ai/imageGeneration.ts` devolve `undefined` offline e não há TTS local.
- [ ] **Onboarding determinístico em es/fr/ru/zh**: hoje o roteiro de 6 perguntas
  está localizado em pt/en; as outras línguas usam o texto em inglês.
- [ ] **Calibrar o d1**: medir taxa de reparo de grau/agência/idioma por modo,
  comparar prompts A/B e reduzir os reparos de `degree` observados em turnos reais;
  o prompt de prosa está em 775–800 tokens (teto adotado: 800).
- [ ] **Latência e streaming**: turno de 6–10 s em 8 GB; falta streaming de prosa
  no renderer, cache de KV entre turnos e orçamento de contexto por modo.
- [ ] **Versionar `offlineNarrative`**: o campo novo de `GameState` é persistido,
  mas export/import v3 e `utils/migration.ts` ainda não têm um caso de migração
  explícito para saves antigos.
- [ ] **CI offline**: os testes puros rodam no `npm test`, mas typecheck/E2E do
  runtime exigem `offline/node_modules`, modelos e engine; falta um job de build
  + typecheck offline (sem GPU) e um E2E noturno com cache de modelos.
- [ ] **Segurança e distribuição**: revisar a superfície do preload/IPC, rodar
  `npm audit` nos dois `package.json`, avisos de licença do llama.cpp/LFM3 no
  instalador e política de atualização.

### Web / qualidade

- [ ] **Validar o d1.3-ultra em produção**: a Decisions API é alpha e exige
  acesso na conta; o caminho tem fallback para chat, mas falta medir latência,
  concordância com o motor e custo com uma chave real.
- [ ] **Domínio do site**: `www.storywell.games` hoje é servido pelo GitHub Pages
  (`Server: GitHub.com`) e o projeto Vercel responde em
  `storywell-games.vercel.app`; decidir qual deve receber o domínio canônico e
  configurar o DNS/redirect. O push na `main` alimenta os dois deploys.
- [ ] **Fallback de imagem sob política**: o prompt é reescrito para um
  personagem original quando há colisão de IP; falta um teste de aceitação com
  a API real e uma mensagem na UI explicando que a arte é uma reinterpretação,
  não o personagem bloqueado.
- [ ] **98 erros de `typecheck:test`** seguem não bloqueantes; zerar por arquivo
  (NarrativeStyleModal 32, SettingsModal 26, systemPrompts 8, db 7, types 7).
- [ ] **Storybook de estados de rede**: opções, cores e áudio reais ainda só
  aparecem no estado inicial/desabilitado (ver Limitações #7).
- [ ] **Gates ausentes**: acessibilidade, tamanho de bundle, licenças, `npm audit`
  e performance (ver Limitações #8).
- [ ] **Cobertura**: 78,44% statements/64,22% branches; definir metas por pasta e
  incluir `services/offline` no relatório de forma explícita.

---

## Contribuindo

1. Abra uma issue descrevendo a mudança.
2. Crie o branch a partir de `main`.
3. Antes do PR, rode: `npm run build`, `npm test`, `npm run lint`, `npm run format:check`,
   `npm run validate:translations`, `npm run typecheck`, `npm run typecheck:storybook`.
4. No PR, diga quais prompts, tarefas ou sistemas foram afetados e se há impacto em custo por turno.

Regras que valem para toda contribuição:

- **Nenhum id de modelo fora de `constants/models.ts`.**
- **Nenhuma URL, cabeçalho ou corpo de requisição fora de `services/providers/`.**
- **Nenhum número de regra de jogo fora de `services/game/**`, `services/memory/**` e
  `services/scenes/**`.** Se você precisou escrever um limiar em `hooks/` ou num prompt, o lugar dele
  é outro.
- **Arquivo novo nasce verificado pelo Prettier.** A quarentena de `.prettierignore` é nominal, por
  arquivo existente — nunca acrescente uma pasta.
- **Atualize a documentação junto.** Se você mudar fluxo, prompt ou estrutura de dados, atualize
  [`docs/architecture.md`](docs/architecture.md) no mesmo PR. Este repositório já teve documentação
  mentindo sobre a própria versão por duas versões inteiras.
- **Não escreva número que você não mediu.** Todo número em documentação vem com o comando que o
  produziu.

Estilo e nomenclatura: [`docs/coding-standards.md`](docs/coding-standards.md).

---

## Documentação

| Documento                                                                | Assunto                                                    |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| [`docs/architecture.md`](docs/architecture.md)                           | Camadas, atomic design, os 7 sistemas, o turno, persistência |
| [`docs/providers.md`](docs/providers.md)                                 | Contratos de API, retry, erros, harness de verificação      |
| [`docs/tooling.md`](docs/tooling.md)                                     | Gates, dívida de tipos medida, quarentenas, segredos        |
| [`docs/coding-standards.md`](docs/coding-standards.md)                   | Estilo, nomenclatura, padrões de prompt e componente        |
| [`docs/game-mechanics-spec.md`](docs/game-mechanics-spec.md)             | Engenharia dos 7 sistemas                                   |
| [`docs/rpg-design-guidelines.md`](docs/rpg-design-guidelines.md)         | Doutrina de mestragem                                       |
| [`docs/database_structure.md`](docs/database_structure.md)               | Modelo de dados do IndexedDB                                |
| [`docs/image-model-selection.md`](docs/image-model-selection.md)         | Escolha dos modelos de imagem, com preço e benchmark        |
| [`docs/openrouter-capabilities.md`](docs/openrouter-capabilities.md)     | Catálogo sondado do OpenRouter                              |
| [`docs/openrouter-migration.md`](docs/openrouter-migration.md)           | O pivô OpenAI → OpenRouter                                  |
| [`docs/dead-code-removal.md`](docs/dead-code-removal.md)                 | O que foi removido, com prova por `grep`                    |

---

*Licença: ver [`LICENSE`](LICENSE). Última revisão deste README: 2026-12-12.*

