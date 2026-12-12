# Validação da memória CoALA — instalação e teste de recuperação (2026-12-12)

Relatório da instalação da memória + catálogo CoALA/SQLite **local deste projeto**
(`.agents/storywell-games-coala-agent-skill/`), do alargamento do `ingest.json` a **todo o
conhecimento versionado** e da bateria que prova que a memória **recupera o que é preciso** antes de
abrir ficheiros.

## 1. O que foi instalado

| Item | Valor |
|---|---|
| Skill local | `storywell-games-coala-agent-skill`. Motor vendorizado `scripts/coala.py` v3.0.0, idêntico ao global (sha256 `0377e1e18553…`). |
| Base | `memory/coala.sqlite`: esquema v4, SQLite 3.49.1, FTS5/BM25F, WAL, 5,85 MB. É ignorada pelo git (`memory/.gitignore`). |
| Política git | `ignore`: `memory/` fica fora do git. Podem ser versionados `SKILL.md`, `scripts/`, `references/`, `ingest.json` e `coala.json`. |
| Registo para agentes | symlinks `.agents/skills/storywell-games-coala-agent-skill` e `.claude/skills/storywell-games-coala-agent-skill`. O Claude Code descobriu a skill. |
| Bloco gerido | Nenhum: o projeto não tem `AGENTS.md` nem `CLAUDE.md`, e o modo `--agents-md auto` não cria ficheiros. |
| Comando | `python3 ~/Agent-Skills/coala-agent-skill/scripts/coala-install.py install --project .`, depois de um `--dry-run` sem conflitos. |
| Pré-requisitos | Python 3.12.10, SQLite 3.49.1 com FTS5, `pdftotext` e git presentes. |

## 2. Material ingerido (`ingest.json`, 21 regras)

O mapa completo, com regra, ficheiros, registos, proveniência e tags, está em
[`acervo.md`](./acervo.md). Em resumo:

- **Documentos com estatuto:**
  - canónicos (6 ficheiros);
  - contrato de design (2);
  - decisões (2);
  - diagnóstico (a análise técnica);
  - históricos (8, incluindo `EXPLAINER.html`);
  - terceiros e pesquisa como `untrusted` (5).
- **Procedimentos:** os workflows de CI/CD, os hooks Husky e os scripts npm (`package.json`).
- **Configuração:** `tsconfig*`, `metadata.json`, Prettier, `.gitignore`, `CNAME`, `LICENSE`,
  `index.html`, CSS e `.d.ts`.
- **Código:** o catálogo automático tem 262 ficheiros, 1545 símbolos e 1399 referências entre ficheiros.

**Totais:** 1536 registos ativos (262 de código, 1269 de documentos, 5 notas), 0 suplantados e 0
expirados, em 1740 chunks indexados.

**Cobertura:** 306 dos 364 ficheiros rastreados (84,1%), mais `docs/analise-tecnica-completa.md`,
que ainda não está rastreado. Os 58 de fora são todos **exclusões deliberadas**:

- 15 snapshots Jest (gerados);
- 40 placeholders `assets/audio/base64/**` (todos `{"audio": ""}`);
- `package-lock.json`;
- o `.wav` do clique;
- `public/favicon.svg`.

Ou seja, todo o ficheiro que carrega conhecimento está coberto. Antes do alargamento, a cobertura era
de 285 de 364.

## 3. Teste de recuperação — 49/50 PASS

Executado com o motor local, em processos novos e sem estado de sessão, pela bateria
[`bateria-recuperacao.py`](./bateria-recuperacao.py). Houve duas rodadas:

| Rodada | Quando | Resultado |
|---|---|---|
| **base** | depois do alargamento do `ingest.json`, antes das notas e da análise | 42/43 PASS (falha: K1) |
| **final** | com as 5 notas e a análise técnica ingerida | **49/50 PASS** (falha: K1, mitigada pelo K1b) |

Resultado da rodada final por grupo:

| Grupo | Verificações | Resultado |
|---|---|---|
| recall (todas as espécies, R1–R16) | 16 | 16 PASS |
| recall `--kind code` (K1–K5) | 5 | 4 PASS · **K1 FAIL** |
| search com filtros de tag, tipo e espécie (S1–S8) | 8 | 8 PASS |
| symbols → `ficheiro:linha` (Y1–Y5) | 5 | 5 PASS |
| refs: quem usa (F1–F2) | 2 | 2 PASS |
| get, `--neighbors` e delimitação de `untrusted` (G1–G3) | 3 | 3 PASS |
| map (M1–M2) | 2 | 2 PASS |
| notas (N1–N4, K1b) | 5 | 5 PASS |
| análise técnica (A1–A2) | 2 | 2 PASS |
| saúde: sync NO-OP e doctor (I1–I2) | 2 | 2 PASS |

Tabela completa da rodada final:

| # | Grupo | Verificação | Resultado | Evidência |
|---|---|---|---|---|
| R1 | recall | recall «como é feito o deploy no GitHub Pages» → .github/workflows/deploy-pages.yml | PASS | docs=4 código=1 · encontrou ['.github/workflows/deploy-pages.yml'] · topo=['.github/workflows/deploy-pages.yml', 'docs/tooling.md', 'docs/analise-tecnica-completa.md'] |
| R2 | recall | recall «que verificações o hook pre-push corre antes do push» → .husky/pre-push | PASS | docs=8 código=1 · encontrou ['.husky/pre-push'] · topo=['.husky/pre-push', '.husky/pre-commit', 'docs/analise-tecnica-completa.md'] |
| R3 | recall | recall «scripts npm de typecheck lint e testes» → package.json | PASS | docs=8 código=1 · encontrou ['package.json'] · topo=['package.json', 'docs/tooling.md', '.github/workflows/ci.yml'] |
| R4 | recall | recall «segredos .env e OPENROUTER_API_KEY fora do git gitignore» → .gitignore | PASS | docs=3 código=1 · encontrou ['.gitignore'] · topo=['.gitignore', 'docs/tooling.md', 'README.md'] |
| R5 | recall | recall «object stores do IndexedDB e DB_VERSION» → docs/database_structure.md | PASS | docs=8 código=1 · encontrou ['docs/database_structure.md'] · topo=['docs/database_structure.md', 'docs/database_structure.md', 'docs/architecture.md'] |
| R6 | recall | recall «modelo de imagem primário e cadeia de fallback» → docs/image-model-selection.md | PASS | docs=6 código=1 · encontrou ['docs/image-model-selection.md'] · topo=['docs/image-model-selection.md', 'docs/image-model-selection.md', 'docs/architecture.md'] |
| R7 | recall | recall «Onda 6 correções de console Tailwind CDN AudioContext favicon» → EXPLAINER.html | PASS | docs=2 código=1 · encontrou ['EXPLAINER.html'] · topo=['EXPLAINER.html', 'EXPLAINER.html', 'jest.setup.ts'] |
| R8 | recall | recall «remoção de código morto com prova por grep» → docs/dead-code-removal.md | PASS | docs=3 código=1 · encontrou ['docs/dead-code-removal.md'] · topo=['docs/dead-code-removal.md', 'docs/dead-code-removal.md', 'docs/tooling.md'] |
| R9 | recall | recall «escada de dificuldade de 7 degraus e número-alvo» → docs/game-mechanics-spec.md | PASS | docs=4 código=1 · encontrou ['docs/game-mechanics-spec.md'] · topo=['docs/game-mechanics-spec.md', 'docs/game-mechanics-spec.md', 'docs/game-mechanics-sources.md'] |
| R10 | recall | recall «camadas da arquitetura e o que acontece num turno» → docs/architecture.md | PASS | docs=6 código=1 · encontrou ['docs/architecture.md'] · topo=['docs/architecture.md', 'docs/architecture.md', 'docs/analise-tecnica-completa.md'] |
| R11 | recall | recall «prompts de trilha sonora ambiente stable-audio» → docs/ambient-soundtrack-library.md | PASS | docs=3 código=1 · encontrou ['docs/ambient-soundtrack-library.md'] · topo=['docs/ambient-soundtrack-library.md', 'docs/ambient-soundtrack-library.md', 'docs/game-mechanics-spec.md'] |
| R12 | recall | recall «tsconfig strict para medir a dívida de tipagem» → tsconfig.strict.json | PASS | docs=3 código=1 · encontrou ['tsconfig.strict.json'] · topo=['tsconfig.strict.json', '.github/workflows/deploy-pages.yml', 'tsconfig.json'] |
| R13 | recall | recall «wake lock da tela» → hooks/useWakeLock.ts / types/wake-lock.d.ts | PASS | docs=2 código=2 · encontrou ['hooks/useWakeLock.ts', 'types/wake-lock.d.ts'] · topo=['types/wake-lock.d.ts', '.prettierignore', 'hooks/useWakeLock.ts'] |
| R14 | recall | recall «estilos globais tailwindcss index.css» → src/index.css | PASS | docs=3 código=1 · encontrou ['src/index.css'] · topo=['src/index.css', 'EXPLAINER.html', 'docs/analise-tecnica-completa.md'] |
| R15 | recall | recall «domínio personalizado CNAME www.storywell.games» → CNAME / public/CNAME | PASS | docs=4 código=1 · encontrou ['CNAME', 'public/CNAME'] · topo=['CNAME', 'public/CNAME', 'docs/analise-tecnica-completa.md'] |
| R16 | recall | recall «metadata do app permissão de microfone» → metadata.json | PASS | docs=8 código=1 · encontrou ['metadata.json'] · topo=['docs/review-logica-memoria.md', 'docs/review-logica-memoria.md', 'metadata.json'] |
| K1 | recall --kind code | recall --kind code «probabilidade de sucesso e dificuldade da ação» → services/game/difficulty.ts | **FAIL** | código=['__tests__/services/game/difficulty.test.ts'] |
| K2 | recall --kind code | recall --kind code «veredito de veto antes da resolução de ação digitada» → services/game/ruling.ts | PASS | código=['services/ai/prompts/customActionAnalysis.prompt.ts', 'services/game/ruling.ts'] |
| K3 | recall --kind code | recall --kind code «combate rodadas softLimit hardLimit» → services/game/combat.ts | PASS | código=['services/game/combat.ts'] |
| K4 | recall --kind code | recall --kind code «paciência social do personagem entre cenas» → services/game/social.ts | PASS | código=['services/game/social.ts'] |
| K5 | recall --kind code | recall --kind code «resolução da ação do jogador pelo modelo» → services/ai/actionResolution.ts | PASS | código=['constants/models.ts', 'services/ai/prompts/actionOptions.prompt.ts', 'services/providers/index.ts', 'services/ai/actionResolution.ts', 'services/ai/prompts/customActionAnalysis.prompt.ts'] |
| S1 | search | search --any-tags terceiros → só untrusted, inclui openai_models_2025.md | PASS | 6 resultados · origens=['untrusted'] |
| S2 | search | search --tags canonico → todos com a tag canonico | PASS | 7 resultados · fontes=['README.md', 'docs/architecture.md', 'docs/coding-standards.md', 'docs/providers.md'] |
| S3 | search | search --type procedural «deploy» → deploy-pages.yml em 1.º | PASS | topo=['.github/workflows/deploy-pages.yml', '.github/workflows/ci.yml'] |
| S4 | search | search --type episodic «Onda» → só registos episódicos | PASS | 6 resultados · fontes=['EXPLAINER.html', 'docs/dead-code-removal.md', 'docs/openrouter-migration.md'] |
| S5 | search | search --any-tags pesquisa → rpg-research-sources.md (untrusted) | PASS | fontes=['docs/rpg-research-sources.md'] |
| S6 | search | search --kind code «CombatState» → types.ts / combat.ts | PASS | topo=['services/game/combat.ts', '__tests__/services/game/social.test.ts', 'services/ai/prompts/playerMessageProcessing.prompt.ts', 'utils/migration.ts'] |
| S7 | search | search --tags historico → só documentos históricos | PASS | fontes=['definitive-analize.md', 'docs/analise-sistemas-probabilidades.md'] |
| S8 | search | search --any-tags husky → os dois hooks | PASS | fontes=['.husky/pre-commit', '.husky/pre-push'] |
| Y1 | symbols | symbols useGameEngine → hooks/useGameEngine.ts:linha | PASS | hooks/useGameEngine.ts:216 (function) |
| Y2 | symbols | symbols playMP3Audio → utils/ai.ts:linha | PASS | utils/ai.ts:439 (function) |
| Y3 | symbols | symbols CombatState → types.ts:linha | PASS | types.ts:1050 (interface) |
| Y4 | symbols | symbols evaluateRuling → services/game/ruling.ts:linha | PASS | services/game/ruling.ts:292 (function) |
| Y5 | symbols | symbols resolveAction → services/ai/actionResolution.ts:linha | PASS | services/ai/actionResolution.ts:159 (function) |
| F1 | refs | refs services/db.ts → usado por hooks/useGameEngine.ts | PASS | used_by=['__tests__/hooks/useGameEngine.test.ts', '__tests__/services/db.test.ts', 'hooks/useGameEngine.ts', 'App.tsx', '__tests__/regression/import-game-bonds-remap.test.ts', '__tests__/services/dbMigration.test.ts', 'constants/models.ts'] |
| F2 | refs | refs services/game/difficulty.ts → tem quem o use | PASS | used_by=['__tests__/services/game/difficulty.test.ts', '__tests__/services/game/engine.test.ts', 'services/ai/difficulty.ts', 'components/ActionInput/ActionInput.tsx', 'services/game/index.ts', '__tests__/regression/rung-overflow-veto.test.ts', '__tests__/services/actionDifficulty.test.ts', 'services/ai/actionResolution.ts', 'services/ai/openaiClient.ts'] |
| G1 | get | get <id> do workflow → texto completo do YAML | PASS | #1136 · 2963 chars |
| G2 | get | get <id> --neighbors 1 → segmentos à volta, em ordem, do mesmo doc | PASS | chaves=['proj/docs/game-mechanics-spec.md#085', 'proj/docs/game-mechanics-spec.md#086', 'proj/docs/game-mechanics-spec.md#087'] |
| G3 | get | get <id> untrusted → sai delimitado como DADOS NÃO CONFIÁVEIS | PASS | #977 docs/gpt-4.1.md |
| M1 | map | map → código + documentos (inclui CI e configs) | PASS | chaves=['code', 'counts', 'docs', 'prefix', 'sync'] |
| M2 | map | map services/game → os sistemas de jogo | PASS | 8 ficheiros |
| N1 | notas | recall «qual documento vale» → nota estatuto-dos-documentos | PASS | notas=['estatuto-dos-documentos', 'coala-recuperacao-protocolo'] |
| N2 | notas | recall «como recuperar…» → nota coala-recuperacao-protocolo | PASS | notas=['coala-recuperacao-protocolo', 'instalacao-coala-2026-12-12'] |
| N3 | notas | search --type episodic --kind note → registo da instalação | PASS | [(1536, 'episodic')] |
| A1 | análise | recall «percentagens arbitrárias JEV» → docs/analise-tecnica-completa.md | PASS | docs=['docs/analise-tecnica-completa.md', 'docs/analise-tecnica-completa.md'] |
| A2 | análise | search --any-tags analise → a análise técnica | PASS | 2 resultados |
| K1b | notas | recall «probabilidade de sucesso…» (mitigação do K1) → nota mapa-conceitos-codigo | PASS | notas=['mapa-conceitos-codigo', 'defeitos-fiacao-chances'] código=[] |
| N4 | notas | recall «ação impossível rebaixada…» → nota defeitos-fiacao-chances | PASS | notas=['defeitos-fiacao-chances'] |
| I1 | saúde | sync repetido → NO-OP (0 novos/atualizados/expirados) | PASS | TOTAL novos=0 iguais=1269 atualizados=0 expirados=0  → NO-OP (nada mudou) |
| I2 | saúde | doctor do motor → 0 falhas | PASS | fails=0 warns=0 |

## 4. O limite encontrado: K1 (prosa portuguesa → código)

- **Sintoma.** `recall --kind code "probabilidade de sucesso e dificuldade da ação"` devolve só
  `__tests__/services/game/difficulty.test.ts`. O ficheiro da implementação,
  `services/game/difficulty.ts`, nem aparece entre os 8 primeiros de `search --kind code`.
- **Causa.** O cartão de código é indexado pelo vocabulário do código (`rung`, `goodChance`, `roll`,
  `deriveDifficulty`), e a consulta está em prosa portuguesa. O teste vence porque descreve
  comportamento em frases. Não há vetores na base (`fts5-bm25f` sem embeddings), então não existe
  ponte semântica automática.
- **Prova de que o conteúdo está lá.** `recall --kind code "difficulty rung goodChance"` devolve
  `services/ai/difficulty.ts` e `services/game/difficulty.ts`.
- **Mitigação no projeto, sem tocar no motor partilhado:**
  1. A nota `mapa-conceitos-codigo` traduz conceito → ficheiro. O `recall` normal com a mesma frase
     já a devolve (K1b PASS), e ela aponta os ficheiros certos.
  2. O protocolo (`acervo.md` e a nota `coala-recuperacao-protocolo`) manda pesquisar código com
     identificadores em inglês, `symbols` e `refs`.
  3. A análise técnica, ingerida, liga conceitos a `ficheiro:linha` em português.
- **Melhoria possível no motor global**, só como sugestão (o motor vendorizado é partilhado por
  dezenas de projetos e o doctor exige que seja idêntico ao global):
  - normalizar a relevância **por espécie**, para que o melhor cartão de código não seja esmagado
    pelos documentos;
  - ou acrescentar ao cartão de código um léxico curto extraído dos comentários (aqui em português).

## 5. Estado após o teste

- **`doctor` do instalador:** SAUDÁVEL, 0 falhas e 0 avisos.
  - O motor local é idêntico ao global.
  - Frescura: 306 atuais, 0 alterados, 0 por ingerir, 0 removidos.
  - Âncoras das notas: 5 notas com ficheiros citados, 0 com ficheiro alterado.
- **`sync` repetido:** NO-OP (`novos=0 iguais=1269 atualizados=0 expirados=0`).
- **Selftests:** motor 98/98 PASS (`coala.py --selftest`); instalador 33/33 PASS
  (`coala-install.py --selftest`).
- **Gates do projeto:** `npx prettier --check .` volta a passar depois de formatar `coala.json` e
  `ingest.json`; ver a ressalva no §7.

## 6. Como usar, manter e repetir

```bash
COALA="python3 .agents/storywell-games-coala-agent-skill/scripts/coala.py"
$COALA map                                    # o que existe (código mais referenciado primeiro)
$COALA recall "<tarefa>" --budget 1500        # pacote: notas + ponteiros (auto-sincroniza)
$COALA search "<termos>" · symbols <nome> · refs <ficheiro> · get <id> [--neighbors 1]
$COALA sync                                   # depois de mudar documentos ou regras (idempotente)
python3 ~/Agent-Skills/coala-agent-skill/scripts/coala-install.py install --project .   # re-render da skill
npx prettier --write .agents/storywell-games-coala-agent-skill/coala.json             # SEMPRE depois do install
$COALA doctor                                 # 0 falhas

# repetir a bateria (base = sem notas; final = com notas e análise)
python3 .agents/storywell-games-coala-agent-skill/references/bateria-recuperacao.py . --phase final --md /tmp/bateria.md
```

## 7. Notas e ressalvas

- **Prettier e pre-commit.** O hook de pre-commit corre `prettier --check .`, que verifica também os
  ficheiros **não rastreados**.
  - O `coala.json` (que o instalador grava indentado com espaços) e o `ingest.json` reprovavam e
    bloqueavam qualquer commit. Os dois foram formatados.
  - A cada `install` ou `upgrade`, o instalador regrava o `coala.json`. É preciso correr
    `npx prettier --write` nele outra vez.
  - A solução durável seria pôr `.agents/` no `.prettierignore`. Mas o cabeçalho desse ficheiro
    proíbe acrescentar pastas, por isso é uma decisão do dono do projeto.
- **Ambiente desta máquina (não é da CoALA).** `npm config get legacy-peer-deps` = `true`, por isso
  `@testing-library/dom` (peer obrigatório de `@testing-library/react`) não está instalado.
  - 44 das 91 suítes Jest não carregam, e o pre-commit falha nesta máquina por esse motivo.
  - A correção é declarar `@testing-library/dom` em `devDependencies`; ver a análise técnica, E1.
- **Windows.** Os modos Unix 0700/0600 não se aplicam; a base fica protegida pela ACL do perfil do
  utilizador.
- **Sem `AGENTS.md`/`CLAUDE.md`.** A skill é descoberta pelos symlinks. Para ter o bloco gerido, usa
  `coala-install.py install --project . --agents-md create`.
- **Nada foi commitado.** A instalação, o `ingest.json`, as referências e
  `docs/analise-tecnica-completa.md` ficaram no working tree, como nas instalações anteriores.
- **Supersessão.** A primeira base (1380 registos, antes da reclassificação das tags) foi guardada
  em `memory/backups/coala-20261212T222013Z.sqlite` e reconstruída limpa. Reclassificar 1118
  segmentos por supersessão teria enchido o histórico de versões sem valor.
