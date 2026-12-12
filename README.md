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
9. [Limitações conhecidas](#limitações-conhecidas)
10. [Contribuindo](#contribuindo)
11. [Documentação](#documentação)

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
npm run typecheck:all          # aplicação + testes + configs de build
```

Os hooks do Husky rodam sozinhos (`prepare`). Para pular num commit pontual: `HUSKY=0 git commit`.
Ao instalar dependências em worktree ou CI, use `HUSKY=0 npm ci` — o script `prepare` grava
`core.hooksPath` no diretório `.git`, que numa worktree é **compartilhado** com o repositório
principal.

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
| Texto (padrão) | `deepseek/deepseek-v4-pro` — tudo que o jogador **lê** ou entre o que **escolhe** |
| Texto (exceção) | `deepseek/deepseek-v4-flash` — só as 5 tarefas inertes ao jogador (paleta, fonte, classificação interna, ping de chave) |
| Imagem       | `qwen/qwen-image-3` → `bytedance-seed/seedream-4.5` → `qwen/qwen-image-3-pro` → `google/gemini-3.1-flash-image` |
| Voz          | `openai/gpt-audio-mini` → `openai/gpt-audio`                                     |
| Transcrição  | `openai/gpt-audio-mini`, reserva `google/gemini-3.5-flash-lite`                  |

A cadeia de imagem é **chinesa por custo-benefício** ($0,030–0,040 por imagem), com um disjuntor
não-chinês no fim para sobreviver a uma queda que atinja Alibaba e ByteDance ao mesmo tempo. A conta
completa, com benchmark e preço, está em [`docs/image-model-selection.md`](docs/image-model-selection.md).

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
| `npm run build`                            | ✅ 1859 módulos transformados                  |
| `npm test`                                 | ✅ 91 suítes · 1877 testes · 53 snapshots      |
| `npm run test:coverage`                    | ✅ 77,82% statements · 64,83% branches         |
| `npm run lint`                             | ✅ 0 erros · 101 avisos                        |
| `npm run format:check`                     | ✅                                             |
| `npm run validate:translations`            | ✅                                             |
| `npx tsc -p tsconfig.node.json --noEmit`   | ✅ 0 erros                                     |
| `npx tsc -p tsconfig.json --noEmit`        | ⚠️ 10 erros (não bloqueante, medidos)          |
| `npx tsc -p tsconfig.test.json --noEmit`   | ⚠️ 107 erros (não bloqueante, medidos)         |

O que cada gate **não** mede — e a dívida por arquivo — está em [`docs/tooling.md`](docs/tooling.md).
Um gate verde não quer dizer "está tudo certo": quer dizer "aquilo que ele olha está certo".

---

## Limitações conhecidas

Registradas aqui porque escondê-las é pior do que tê-las.

1. **Nada foi comprovado contra o OpenRouter real.** Não há chave válida no ambiente de
   desenvolvimento; `npx tsx scripts/verify-providers.ts` devolve hoje **0 PASS · 4 FAIL · 2 SKIP**
   (as falhas são `401 invalid_key`). O que **está** provado é o que o app **manda** — rota, id de
   modelo, corpo e cabeçalho — por sondagem de rota e por testes com `fetch` mockado que inspecionam
   a requisição real. A ida e a volta com um modelo respondendo, não.
2. **A direção de tom emocional do TTS não é aplicada.** `POST /audio/speech` do OpenRouter aceita
   `model`, `input`, `voice`, `response_format` e `speed` — e nada mais. O jogo monta uma direção de
   tom por NPC e ela **não chega ao modelo**; o adapter a descarta em voz alta (`console.warn` +
   `SpeechResponse.unsupportedDirectives`) para o silêncio não passar por sucesso.
3. **A cadeia de voz não foi otimizada.** Existem **19 modelos de TTS dedicados** em
   `?output_modalities=speech` — incluindo chineses (`qwen/qwen-audio-3.0-tts-flash`,
   `minimax/speech-2.8-*`) — que **não foram avaliados**, porque a base de cobrança é outra (token de
   texto de entrada contra token de áudio de saída) e faltou o dado para fechar a comparação. Fica em
   aberto.
4. **Os modelos de imagem chineses são ~5% piores em benchmark.** Qwen-Image-Bench:
   `seedream-4.5` = **56,78** contra **59,82** do Nano Banana 2. A troca foi feita pelo custo
   2,2–3,4× menor, e é declarada, não escondida.
5. **A chave é gravada sob o nome legado `infinitum_api_key`**, embora a leitura prefira
   `storywell_openrouter_key` — nada no app escreve na chave nova. Ver a nota na seção da chave.
6. **10 erros de tipo na aplicação e 107 nos testes**, medidos e visíveis no CI em modo não
   bloqueante. A medição por arquivo, com o comando que a produziu, está em
   [`docs/tooling.md`](docs/tooling.md) §3. `utils/inventory.ts` — que concentrava 15 dos
   25 — foi zerado no lote de correções (BUG-004).
7. **Nenhum gate mede** acessibilidade, tamanho de bundle, licença de dependência, `npm audit` nem
   performance.

---

## Contribuindo

1. Abra uma issue descrevendo a mudança.
2. Crie o branch a partir de `main`.
3. Antes do PR, rode: `npm run build`, `npm test`, `npm run lint`, `npm run format:check`,
   `npm run validate:translations`.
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
