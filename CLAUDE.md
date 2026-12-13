# CLAUDE.md — storywell.games

Contexto para o Claude Code trabalhar neste repositório. Leia também
[`AGENTS.md`](AGENTS.md) e a memória CoALA local antes de mudanças não triviais.

**Estado:** 2026-12-12 · branch `main` · app web (OpenRouter BYOK) + edição
desktop offline (Electron + LFM3-1.7B + d1-2B).
**Modelos do site:** texto `deepseek/deepseek-v4.1-flash-1017`; decisão
`liquid/d1.3-ultra` (Decisions API); imagem `google/gemini-nano-banana-3` em 1K.

---

## Comandos que importam

```bash
npm run dev
npm test
npm run typecheck && npm run typecheck:node && npm run typecheck:storybook
npm run lint && npm run format:check
npm run build && npm run build-storybook
npm run test:coverage
npm run validate:translations

npm run offline:models -- --verify
npm run offline:typecheck
npm run offline:test
npm run offline:create
npm run offline:demo
npm run offline:desktop:build
npm --prefix offline start
npm run offline:desktop:smoke:engines
npm run offline:e2e
npm run offline:e2e:create
```

Mapa dos diretórios e regras de arquitetura estão em `AGENTS.md`. A regra central
do produto: **o modelo emite rótulos; o motor calcula números** — nunca deixe uma
porcentagem, degrau ou número de regra vir da LLM.

---

## Mudanças desta rodada (2026-12-12)

### Storybook

- `.storybook/` + `stories/`: **199 stories e 49 docs**, tema, a11y e toolbar de
  paletas; `build-storybook` e `typecheck:storybook` são gates do CI.
- Suíte Jest verde com `@testing-library/dom`; CSS global em `src/styles/app.css`;
  snapshots do `StoryCreationLoader` atualizados.

### Offline

- `services/offline/`: 24 micro-prompts + 6 blocos, contexto de cena, diretor
  narrativo (5 atos/7 beats), decisão d1 em lote (17–23 perguntas/turno),
  orquestrador com auditoria e reparo, opções, ação digitada, criação de mundo e
  9 presets de cor (o d1 só escolhe preset/tamanho; o motor aplica).
- `offline/`: runtime do `llama-server` b11960 Vulkan, catálogo/download de
  modelos com sha256, clientes `/v1/chat/completions` e `/v1/systemone`, Electron
  seguro, scripts de gate e E2E Playwright.
- Modelos LFM3-1.7B Q4_K_M e d1-2B Q4_K_M (1,10 GB cada) baixados nesta máquina;
  engine local copiado. `offline/models/` e `offline/engine/` são gitignored.
- App integrado por `isOfflineDesktop()` em `utils/ai.ts`, `services/ai/init.ts`,
  `services/ai/turn.ts`, `services/ai/theme.ts`, `services/ai/playerInput.ts`,
  `services/ai/imageGeneration.ts`, `hooks/useGameEngine.ts` e `types.ts`.
- Import dinâmico do offline mantém o bundle web em 611,97 kB; onboarding
  determinístico de 6 perguntas; `jsonrepair` para JSON do LFM3.
- Evidências: 99 suítes/2005 testes/53 snapshots, 0 erros de tipo, 0 erros de
  ESLint, cobertura 78,44%/64,22%, E2E de turno (`CICLO: 2`) e de criação.

### Site (modelos, decisão e imagem)

- **Texto**: todas as tarefas do registry usam
  `deepseek/deepseek-v4.1-flash-1017`; `xhigh` vira `max` no adapter e
  `minimal` desliga o raciocínio.
- **Decisão**: cliente em `services/providers/decisions.ts` e mapeamento em
  `services/ai/decision.ts`; `liquid/d1.3-ultra` responde `choice`/`score` para
  veredito e dificuldade. Opções usam um lote `score`; ação digitada usa
  veredito+dificuldade; falha da alpha cai no chat existente.
- **Imagem**: Nano Banana 3 em 1K (`IMAGE_MODEL_CHAIN` e resoluções em
  `constants/models.ts`), sem 4K. O fallback de prompt é **política, não
  evasão**: remove IP/pessoa real e propõe personagem original; se não couber,
  `REFUSE`. Não alegar que a arte é o personagem bloqueado.
- **Deploy**: push na `main` atualiza GitHub Pages e Vercel
  (`storywell-games.vercel.app`); `vercel.json` fixa Vite/build/dist.

### Documentação/estado

- `README.md` tem as seções **Entregue nesta rodada** e **O que falta ser feito**.
- `offline/docs/OFFLINE-ARCHITECTURE.md` e `PROMPT-LIBRARY.md` são as referências
  técnicas; `offline/README.md` é o quick start.
- `CLAUDE.md` e `AGENTS.md` foram criados nesta rodada para registrar o estado e
  as regras para agentes.

---

## O que falta ser feito

Lista priorizada no `README.md#o-que-falta-ser-feito`; resumo:

1. Empacotar desktop com electron-builder (assinatura, auto-update, modelos/engine
   no instalador ou download no primeiro uso).
2. Baixar modelos pela UI (hoje CLI).
3. Imagem local (sd-server) e voz local (Kokoro/Chatterbox).
4. Onboarding es/fr/ru/zh.
5. Calibrar d1/reparos e latência/streaming (6–10 s por turno).
6. Migração/versionamento de `offlineNarrative` em saves antigos.
7. CI offline e E2E noturno; revisar segurança do preload/IPC e licenças.
8. Dívida web: 98 erros de `typecheck:test`, cobertura e gates ausentes.
9. Validar o d1.3-ultra alpha com chave real; decidir o domínio canônico entre
   GitHub Pages e Vercel.

---

## Memória CoALA

```bash
COALA="python .agents/storywell-games-coala-agent-skill/scripts/coala.py"
$COALA recall "<tarefa>" --budget 1500
$COALA search "<termos>"
$COALA get <id>
$COALA add --type semantic --key "<assunto>" --content "…"
$COALA ingest   # re-ingere docs + catálogo de código
$COALA review   # âncoras desatualizadas
$COALA doctor
```

A memória é ponto de entrada; código e documentos são a verdade. Não grave
segredos nem estado volátil.

