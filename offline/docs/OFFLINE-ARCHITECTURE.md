# storywell.games — Edição offline (Electron + LFM3 + d1-2B)

> Documento de arquitetura da edição offline. O site (React + Vite + OpenRouter BYOK)
> continua existindo; esta edição roda **100% na máquina do jogador**, sem chave de
> API e sem rede depois do download dos modelos.
>
> Base analítica: `C:\Users\kluse\Documents\Storywell Offline_ LFM3 e Roadmap.md`
> (análise de web, 2026-12-12). Regra do repositório que vale aqui também: **o modelo
> emite rótulos; o motor calcula números**.

## 1. Hardware medido nesta máquina

| Item | Valor |
| --- | --- |
| GPU | NVIDIA GeForce RTX 4070 Laptop (8 GB VRAM) + Intel UHD |
| RAM | 32 GB |
| CPU | 24 threads lógicos |
| Disco livre | ~175 GB |
| Runtime medido | llama.cpp **b11960** (Vulkan), modelo já baixado em `.lmstudio` / `.cache` |

Modelos baixados e verificados por sha256 nesta máquina (`offline/models/`,
gitignored):

- `LFM3-1.7B-Q4_K_M.gguf` — 1.099.627.808 bytes (prosa, 256K de contexto nativo).
- `d1-2B-Q4_K_M.gguf` — 1.099.629.888 bytes (decisão, 128K de contexto nativo).

O motor oficial `llama-server.exe` do build **b11960** foi copiado para
`offline/engine/b11960-win32-x64-vulkan/` (100 MB, gitignored) e fala:

- `POST /v1/chat/completions` — prosa, gramática JSON (`response_format`), streaming.
- `POST /v1/systemone` — decisão tipada (`noul`, `choice`, `score`) em um forward pass.
- `GET /health` — prontidão do processo.

## 2. Por que dois modelos

| Papel | Modelo | Por quê |
| --- | --- | --- |
| Decisão | **d1-2B** | responde sim/não, escolha e escala com probabilidade e confiança; não gera texto; ~0,2–0,5 s em CPU |
| Prosa | **LFM3-1.7B** | obedece formato/instrução curta; 1,8 GB em Q8; ~90 tok/s medidos nesta GPU |
| Imagem | fora do escopo desta entrega | a família LFM3 não gera imagem; entra depois com sd-server |
| Voz | fora do escopo desta entrega | Kokoro/Chatterbox entram na fase de áudio |

O d1-2B roda em CPU (`-ngl 0`) quando a VRAM está apertada; o LFM3 fica na GPU.
Com 8 GB, os dois cabem (1,1 GB + 1,8 GB + KV).

## 3. Estrutura

```text
services/offline/                 CÓDIGO PURO (vai para o bundle, testável no Jest)
  contracts.ts                    tipos do contrato (prompts, contexto, decisão, turno)
  prompts/                        24 micro-prompts + 6 blocos de grau, por família
    gm.ts options.ts world.ts maintenance.ts media.ts outcome.ts
    registry.ts context.ts        registro + compositor + construtor de contexto
  narrative/                      estrutura narrativa (arcos, recompensa × exploração)
  decision/                       perguntas do d1, política de confiança, heurística
    optionsBatch.ts               score de N opções em UMA chamada
  turn/                           orquestrador do turno + auditoria pós-narração
    language.ts audit.ts          detector de idioma e veredito de reparo
  actions/                        opções e ação digitada (chances do motor)
  world/                          criação de campanha em 3 chamadas
  theme/                          presets de cor; o d1 só escolhe o preset
  index.ts

offline/                          RUNTIME (Node/Electron; fora do bundle web)
  runtime/
    engine.ts                     ciclo de vida do llama-server (sidecar isolado)
    models.ts                     catálogo + download resumível + sha256
    text.ts                       cliente /v1/chat/completions (thinking/grammar)
    decision.ts                   cliente /v1/systemone
    paths.ts                      diretórios de modelos/engine
  electron/
    main.ts preload.ts            janela + IPC seguro (contextIsolation)
  scripts/
    download-models.ts            baixa/verifica os GGUF (sha256)
    probe-hardware.ts             detecta GPU/RAM e recomenda tier
    smoke-runtime.ts              sobe o engine e conversa com d1 + LFM3
    offline-demo.ts               3 turnos REAIS com o diretor narrativo
    offline-loop-test.ts          gate: opções → ação → turno
    offline-create-test.ts        gate: criação de mundo em 3 chamadas
    e2e-electron.mjs              Playwright: turno completo na janela
    e2e-create-electron.mjs       Playwright: onboarding + criação + jogo
  models/                         GGUF baixados (gitignored)
  docs/OFFLINE-ARCHITECTURE.md    este arquivo
```

## 4. Biblioteca de prompts (24 + 6)

Cada prompt tem **bloco estável** (persona + regras do modo) e **bloco dinâmico**
(contexto da cena + grau + diretriz + saída). O compositor garante:

- o prefixo estável vem primeiro, para o **KV prefix cache** do llama-server;
- o prompt medido fica em **775–800 tokens** para prosa (contexto obrigatório
  ~275 + grau + salvaguardas); o alvo original de 300–650 foi revisto para
  **300–800**, o teto que o LFM3 ainda lê sem perder foco;
- a saída é **prosa** (streaming) ou **JSON mínimo** sob gramática — nunca um JSON
  gigante com prosa e contabilidade juntas;
- o grau do motor entra como **um** dos 6 micro-blocos de 3 linhas.
- **`thinking: false` em todo JSON** (mundo/opções/manutenção): medido que o LFM3
  com raciocínio ligado gasta o `max_tokens` inteiro e devolve `content` vazio
  (1.890 chars de reasoning e 0 de JSON). Só `GM_CRITICAL_MOMENT_PIVOT` pensa, e
  o orquestrador tem retry sem raciocínio se a prosa vier vazia.

| Família | IDs |
| --- | --- |
| Mestre (8) | `GM_EXPLORATION_ATMOSPHERE`, `GM_SOCIAL_NEGOTIATION`, `GM_COMBAT_TACTICAL_EXCHANGE`, `GM_COMBAT_CLIMAX_DECISION_BEAT`, `GM_CRITICAL_MOMENT_PIVOT`, `GM_STEALTH_INFILTRATION`, `GM_DOWNTIME_REFLECTION`, `GM_VETO_RECOVERY_OR_TRANSLATE` |
| Opções (4) | `OPTIONS_STANDARD_5`, `OPTIONS_COMBAT_DECISION_3`, `OPTIONS_SOCIAL_PRESSURE_5`, `OPTIONS_CRITICAL_DILEMMA` |
| Mundo (3) | `WORLD_BLUEPRINT_AND_SCENE`, `WORLD_PLAYER_AND_NPCS`, `WORLD_OPENING_HOOKS_AND_GRID` |
| Manutenção (4) | `STATE_ENTITY_DIFF`, `MEMORY_COMPACT_SUMMARIZER`, `SCENE_ARC_COMPRESSOR`, `GRID_DELTA_UPDATE` |
| Mídia/reparo (5) | `IMAGE_SCENE_COMPOSER`, `IMAGE_NPC_PORTRAIT_SHEET`, `REPAIR_AGENCY_VIOLATION`, `REPAIR_DEGREE_MISMATCH`, `REPAIR_LANGUAGE_DRIFT` |
| Grau (6) | `OUTCOME_CRITICAL_FAILURE` … `OUTCOME_CRITICAL_SUCCESS` |

### 4.1 Cores: presets, não geração

Decisão de produto (2026-12-12): o sistema de cores tem **presets fechados** e o
d1-2B **só escolhe** qual combina com o universo. `services/offline/theme/presets.ts`
define 9 paletas completas (`pedra`, `pergaminho`, `grimdark`, `neon`, `terminal`,
`espacial`, `noir`, `pastoral`, `contraste`), cada uma com fonte e tamanho; o d1
responde `preset` (choice) e `font_size` (score de 3 degraus) e o motor aplica
`colorsFromPreset`. Nenhum hexadecimal, família de fonte ou multiplicador vem do
modelo; sem resposta ou confiança baixa, cai na heurística de gênero.

O **contexto de cena** (`SceneContext`) é o que "facilita a vida da LLM": nomes,
papéis, `want` do NPC, faixa de paciência, vínculo em faixas (não números), HP em
faixas, local, relógios, 4–6 memórias filtradas, 2–3 beats recentes, fatos
verificáveis e o plano narrativo. Nenhum número de regra vai para o modelo.

## 5. Decisão (d1-2B) e porcentagens (motor)

O d1 responde, em um lote, perguntas tipadas:

```json
{
  "state": "contexto narrativo compacto",
  "questions": {
    "difficulty": { "type": "score", "instructions": "...", "criteria": ["trivial", "...", "nearly impossible"] },
    "impossible": { "type": "noul", "instructions": "..." },
    "mode": { "type": "choice", "instructions": "...", "criteria": { "exploration": "...", "social": "..." } }
  }
}
```

Resposta: `score` com distribuição + confiança, `noul` com probabilidade, `choice`
com probabilidade por opção. **O motor não copia o número do modelo**:

Uma chamada por turno responde **17 perguntas fixas** (dificuldade, veto, veredito,
motivo, modo, posição, efeito, crítico, tensão, heavy context, grid, imagem, áudio,
memória) mais **1–2 por NPC em cena** (movimento social, evento de vínculo) e
**1 se houver relógio**. Fixture com 2 NPCs e 1 relógio = 23 perguntas; sem NPCs
nem relógio = 17. O estado enviado fica abaixo de 2,5 KB.

```
score (0..5) → degrau base (0..6)
engine: RUNG_TABLE[degrau] + modificadores (S2/S3) → goodChance/badChance
confiança do d1:
  ≥ 0.60  → degrau do modelo (fonte 'model')
  0.35–0.60 → média ponderada modelo × motor (fonte 'blend')
  < 0.35  → degrau do motor (fonte 'engine')
sorteio determinístico (seed = hash(storyId, turn, actionIndex)) → OutcomeDegree
outcomeBands(good, bad) → probabilidade de cada um dos 6 graus
```

O bilhete auditável guarda `{rung, goodChance, badChance, bandas, roll, degree,
confiança, fonte}`. É isso que permite responder "por que esta ação falhou?".

## 6. Estrutura narrativa (recompensa × exploração)

`NarrativeDirector` mantém um estado pequeno e persistido:

- 5 atos, 7 beats (`hook → inciting → rising → midpoint → crisis → climax → resolution`);
- tensão alvo 1–5 por beat;
- **dívida de recompensa**: se o jogador passa N turnos sem recompensa concreta
  (descoberta, item, aliado, conhecimento, poder, segurança), o próximo turno
  recebe `reward.pacing = meaningful|major`;
- **dívida de exploração**: se a proporção de turnos de exploração cai abaixo da
  meta do ato, o diretor puxa uma cena de viagem/investigação/social;
- **anti-repetição**: o mesmo modo não se repete 3× seguidas;
- a curva de tensão sobe nos beats `midpoint/crisis/climax`.

O plano gera uma **diretriz de 1–2 frases** injetada no prompt, por exemplo:
`"Este é um turno de respiro (tensão 2/5). Pague uma recompensa pequena e abra um
gancho de exploração concreto; não escale conflito."`

O d1 pode escolher outro modo; o motor arbitra: se a escolha do modelo contrariar
uma dívida vencida (ex.: combate quando a recompensa está atrasada), o diretor
rebaixa para o modo devido e registra o motivo — mas nunca inventa conteúdo.

A meta de balanceamento é medida por testes: em 30 turnos, a proporção de
recompensa/exploração fica dentro da banda do ato e nenhuma dívida passa de 3.

## 7. Portões do turno (offline)

```text
Portão 1 (pré-turno, d1 em lote)
  dificuldade · veto S4 · veredito/motivo · modo de cena · posição/efeito ·
  alvo · momento crítico · gates de background
        ↓
motor (puro)  → degrau, chances, sorteio, OutcomeDegree, ActionOutcome
        ↓
prompt = PERSONA + CONTEXTO + GRAU + DIRETRIZ (+ 1 exemplo curto)
        ↓
LFM3 (streaming, gramática quando JSON)
        ↓
Portão 2 (pós-narração, d1)
  grau respeitado? agência preservada? idioma mantido? fatos vitais?
  → se falhar: REPAIR_* correspondente
  → rótulos: SocialMove por NPC, BondEvent, relógio, memória (S5)
        ↓
Portão 3 (background, d1)
  heavyContext? gridUpdate? imagem? áudio?
```

## 8. Offline de verdade

- O engine escuta só `127.0.0.1`, porta efêmera, chave aleatória por spawn no
  ambiente do filho (nunca em argv).
- O app não faz nenhuma requisição externa em modo offline; a única origem
  permitida no CSP é `http://127.0.0.1:*`.
- Nenhuma chave de API é necessária; se existir uma salva, ela não é lida.
- O download dos modelos é a **única** etapa de rede, explícita e verificada por
  sha256; depois dela, desligar a rede não quebra nada.

## 9. Testes

1. **Jest (puro, sem rede)**: prompts (orçamento, estabilidade do prefixo, idioma,
   grau presente), narrativa (curva/quotas/dívidas), decisão (cascata de confiança,
   bandas, determinismo), contexto (o que entra e o que não entra).
2. **Integração real (`npm run offline:test`)**: sobe o `llama-server`, carrega
   d1-2B e LFM3, gera opções, analisa uma ação digitada e roda um turno; valida
   soma das bandas, `DifficultyAssessment`, prompt escolhido e estado narrativo.
3. **Criação real (`npm run offline:create`)**: 3 prompts de mundo + validação de
   personagens/local/abertura/grid. Medido: **8,8 s** (blueprint 2,4 s, jogador
   3,1 s, abertura 3,4 s), 3 personagens.
4. **Demo real (`npm run offline:demo`)**: 3 turnos com diretor, d1, prosa e
   auditoria. Medido: 6–10 s por turno depois do primeiro carregamento.
5. **Electron smoke (`npm run offline:desktop:smoke:engines`)**: janela carregando
   o app, ponte `window.storywellDesktop`, IPC de status, `text()` e `decision()`.
6. **E2E Playwright (`npm run offline:e2e` / `offline:e2e:create`)**: importa um
   save v3, espera opções do LFM3+d1, digita ação, confirma e exige `CICLO: 2`;
   no outro, percorre o onboarding determinístico, executa a criação local e exige
   o jogo aberto. Ambos passam sem rede externa.

### Evidência medida (2026-12-12)

| Medida | Valor |
| --- | --- |
| Jest total (app + offline) | 97 suítes / 2040 testes (offline: 163) |
| Motor pronto (Vulkan) | LFM3 ~2,4 s · d1 ~1,8 s |
| Prosa “OK” (thinking off) | ~1,1 s |
| Primeiro turno completo | ~6–10 s (d1 batch + prosa + auditoria) |
| Opções (5) + score | ~2,3 s |
| Modelos | 1,10 GB + 1,10 GB, sha256 verificado |
| VRAM | os dois modelos cabem nos 8 GB (d1 em CPU) |

## 10. Peças aproveitadas do Ondokai

| Peça | Origem | Adaptação |
| --- | --- | --- |
| ciclo de vida do `llama-server` | `monorepo/poc/electron-huu/electron/main/services/localLlm/llamaServerProcess.ts` | sem dependência de Electron; engine vem do catálogo local |
| chat/grammar/thinking | `.../localLlm/llamaServerChat.ts` | mesmos campos, modelos do catálogo local |
| decisão `/v1/systemone` | `.../localDecision/LocalDecisionService.ts` | sem Electron; um lote por turno |
| catálogo/sha256/download | `src/shared/constants/lfm3Models.constants.ts`, `lfm3Store.ts` | só os dois modelos do produto |
| casca Electron | `electron/main/index.ts`, `electron/preload/index.ts` | mínima: janela, CSP, IPC, sem as features do Ondokai |

## 11. Licenças

- **LFM3** (LFM Open License v1.0): uso comercial só abaixo de US$ 10M de receita
  anual; preservar avisos. Os GGUF não são commitados.
- **llama.cpp**: MIT.
- **Fontes/ícones**: já licenciados no app web.
