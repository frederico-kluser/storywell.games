# Remoção de código morto — Onda 1

Data: 2026-08-05
Branch: `do/storywell.games/20260805-075414-65861/onda1-dead-code-purge`

Regra aplicada: **nada foi removido sem prova por `grep`**. Todo candidato passou pelo
comando abaixo (variando o símbolo/caminho), com `node_modules`, `dist` e
`package-lock.json` filtrados:

```
grep -rn "NomeDoSimbolo\|caminho/do/arquivo" --include='*.ts' --include='*.tsx' \
  --include='*.html' --include='*.json' --include='*.js' . \
  | grep -v node_modules | grep -v '^./dist' | grep -v package-lock
```

Verificações complementares em todos os casos:

- **Imports por barril**: `grep -rn "from ['\"].*components['\"]"` → **zero ocorrências**
  (o projeto não tem barril `components/index.ts`).
- **Imports dinâmicos**: `grep -rn "import("` → só ocorrências em
  `__tests__/services/openaiClient.test.ts`, todas apontando para
  `services/ai/openaiClient` e `utils/ai`. Nenhum alvo desta remoção.
- **`index.html`** e **`metadata.json`**: nenhuma referência aos alvos.
- **`jest.config.js`**: `collectCoverageFrom` usa apenas globs de diretório
  (`components/**/*.tsx`, `services/**/*.ts`, …), sem nomes de arquivo. Nenhuma
  entrada quebra com as remoções.

---

## Arquivos removidos

| Arquivo removido | LOC | Comando de prova | Saída resumida | Justificativa |
|---|---:|---|---|---|
| `components/ChatBubble.tsx` | 1 | `grep -rn "ChatBubble" …` | Únicas ocorrências: os 3 arquivos do próprio módulo + `__tests__/components/ChatBubble.test.tsx`. **Nenhum consumidor de produção.** | Shim de 1 linha (`export * from './ChatBubble/index'`) para um componente já substituído por `StoryCard.view.tsx`. |
| `components/ChatBubble/index.ts` | 2 | idem | idem | Barril do módulo morto. |
| `components/ChatBubble/ChatBubble.view.tsx` | 279 | idem | idem | Substituído por `components/StoryCard/StoryCard.view.tsx`, que reimplementou TTS, reveal de texto e resolução de avatar e divergiu desta versão. Continha ainda um `alert()` e 1 erro de tipo. |
| `components/Roulette/index.tsx` | 30 | `grep -rn "Roulette\|roulette" …` | **Zero ocorrências fora do próprio diretório `components/Roulette/`.** | Módulo inteiro sem nenhum consumidor no repositório. |
| `components/Roulette/RouletteView.tsx` | 91 | idem | idem | idem |
| `components/Roulette/useRouletteLogic.ts` | 165 | idem | idem | idem |
| `components/Roulette/types.ts` | 58 | idem | idem | idem. Violava também a convenção de fonte única de tipos (`types.ts` na raiz). |
| `components/Roulette/utils.ts` | 57 | idem | idem | idem |
| `components/ProgressLoader/ProgressLoader.tsx` | 325 | `grep -rn "ProgressLoader\|LoadingStep" …` + `grep -rn "STORY_CREATION_STEPS\|MESSAGE_PROCESSING_STEPS\|createLoadingStep" …` | O componente `ProgressLoader` só aparecia em `__tests__/components/ProgressLoader.test.tsx`. O tipo `LoadingStep` só era importado por `contexts/LoadingContext.tsx` — que também estava morto. `STORY_CREATION_STEPS`, `MESSAGE_PROCESSING_STEPS` e `createLoadingStep`: **zero ocorrências fora do próprio arquivo e do seu teste.** | Nenhum consumidor de produção. Caiu junto com seu único importador (`LoadingContext`). |
| `contexts/LoadingContext.tsx` | 188 | `grep -rn "LoadingContext\|useLoading\|LoadingProvider" …` | **Todas as 10 ocorrências estão dentro do próprio arquivo.** `index.tsx` monta apenas `ThemeColorsProvider` e `ClickSoundProvider`. | Provider nunca montado e hook `useLoading` nunca consumido. O diretório `contexts/` ficou vazio e foi removido. |
| `services/geminiService.ts` | 1 | `grep -rn "geminiService\|validateApiKey" …` | Consumidores: `components/VoiceInput.tsx:4`, `__tests__/components/VoiceInput.test.tsx:13,188` e `tests/unit.test.ts:2` (arquivo também removido). Todos **reapontados** para `services/ai/openaiClient`. | Reexport legado de 1 linha (`export * from './ai/openaiClient'`) com nomenclatura mentirosa — não há Gemini no projeto. Pendência já registrada em `docs/coding-standards.md:81-83`. |
| `tests/core.test.ts` | 94 | `grep -rn "tests/core\|tests/unit\|'\./tests" …` | **Zero referências.** `jest.config.js` usa `testMatch: ['**/__tests__/**/*.test.ts(x)']` — este diretório nunca foi executado. | Nunca rodado pelo Jest, mas varrido pelo `tsc`, onde produzia erros. |
| `tests/unit.test.ts` | 49 | idem | idem | idem. Importava `validateApiKey` de `services/geminiService` (removido). |
| `__tests__/components/ChatBubble.test.tsx` | 362 | — | — | Teste do componente removido. |
| `__tests__/components/__snapshots__/ChatBubble.test.tsx.snap` | 294 | — | — | Snapshot do componente removido. |
| `__tests__/components/ProgressLoader.test.tsx` | 309 | — | — | Teste do componente removido. |
| `__tests__/components/__snapshots__/ProgressLoader.test.tsx.snap` | 514 | — | — | Snapshot do componente removido. |

**Total removido: 2.819 LOC** — sendo **1.197 LOC de código de produção** e 1.622 LOC de
testes/snapshots órfãos.

---

## Arquivos alterados (reconexão do que ficou órfão)

### `components/VoiceInput.tsx`

1. **Import reapontado** (linha 4) — `services/geminiService` → `services/ai/openaiClient`,
   destino real do reexport removido.
2. **`alert()` eliminado (2 ocorrências)**. O componente **não possuía nenhum mecanismo de
   erro** (sem prop de erro, sem toast, sem contexto de erro), então foi aplicada a
   alternativa prevista: `console.error` + estado local.
   - `alert("KEY_MISSING")` → `console.error("VoiceInput: KEY_MISSING")` + `setError("KEY_MISSING")`.
   - `alert("AUDIO HARDWARE NOT DETECTED")` → `setError("AUDIO HARDWARE NOT DETECTED")`
     (o `console.error("AUDIO_IO_ERROR:", err)` que já existia foi mantido).
   - O erro é exposto no botão via `data-error` e `aria-invalid`, **omitidos quando não há
     erro** (`{error ?? undefined}`) — por isso os 3 snapshots de `VoiceInput` continuam
     idênticos e passando sem regravação.

> **Não reformatado de propósito.** O arquivo usa espaços e aspas duplas, contrariando
> `docs/coding-standards.md`. A padronização é responsabilidade de outra onda; aqui só se
> mexeu nas linhas estritamente necessárias.

### `__tests__/components/VoiceInput.test.tsx`

Alteração **obrigatória** para manter a suíte verde:

- `jest.mock('../../services/geminiService', …)` apontava para um módulo agora inexistente
  — o Jest falharia com *Cannot find module* antes de rodar qualquer teste. Reapontado
  para `../../services/ai/openaiClient` (linhas 13 e 188).
- As duas asserções sobre `window.alert` foram convertidas para asserções sobre
  `console.error` e sobre os atributos `data-error` / `aria-invalid`, acompanhando a
  mudança de mecanismo de erro.

---

## Mantido por precaução

| Arquivo | Motivo de NÃO remover | Recomendação e para quem |
|---|---|---|
| `components/CharacterZoomModal.tsx` (99 LOC) + `__tests__/components/CharacterZoomModal.test.tsx` + snapshot | **É UI morta, não código morto.** `App.tsx:10` importa e `App.tsx:1087` monta o componente, mas `setZoomModalData` só é chamado com `null` (`App.tsx:1089`) e nunca com um valor — o estado nasce `null` em `App.tsx:182` e nunca recebe dados, logo `isOpen` é sempre `false` e o modal **nunca abre**. | **Onda 3 (`onda3-app-shell`, dona de `App.tsx`).** Decidir entre (a) ligar `setZoomModalData({ imageSrc, name })` ao clique no avatar do personagem — o que dá propósito ao componente — ou (b) remover o componente **junto com** as linhas 10, 182 e 1087-1092 de `App.tsx`. Remover o componente sem tocar em `App.tsx` quebraria o build, e `App.tsx` está fora do escopo desta onda. |
| `components/StoryCreationLoader/StoryCreationLoader.tsx` | **VIVO.** Importado por `App.tsx:11` via caminho profundo (a pasta não tem `index.ts`). Não confundir com o `ProgressLoader`, removido acima. | Nenhuma ação. Registrado apenas para evitar confusão futura entre os dois "loaders". |
| `docs/coding-standards.md` §11 | Fora do escopo desta onda (`docs/**` é somente leitura, exceto este arquivo). | ✅ **Feito em 2026-08-06.** `docs/coding-standards.md` §11 foi dividido em "11.1 Resolvidas" e "11.2 Abertas": `geminiService` removido, `VoiceInput` com import e `alert()` corrigidos, `tests/unit.test.ts` inexistente. A única pendência que sobrou daquele bloco é a formatação de `VoiceInput.tsx`, que continua na quarentena nominal de `.prettierignore`. |

---

## Verificação

| Gate | Baseline | Depois |
|---|---|---|
| `npm run build` | ✅ | ✅ `built in 2.29s`, 1846 módulos |
| `npx jest` | 24 suítes / 639 testes / 56 snapshots | **22 suítes / 585 testes / 45 snapshots — todos passando**, nenhum snapshot obsoleto |
| `npx tsc --noEmit \| wc -l` | 78 | **74** |
| `git status --porcelain` | — | limpo após o commit |

> ⚠️ **Correção de método (2026-08-06):** a linha do `tsc` acima usa `wc -l`, que **infla o
> número** — o `tsc` quebra mensagens longas em várias linhas. A forma correta é
> `... 2>&1 | grep -c "error TS"`. Os valores 78 → 74 não são contagens de erro; são
> contagens de linha. Ver o cabeçalho de `docs/tooling.md`. Números atuais, medidos
> corretamente: **25** na aplicação e **118** nos testes.
>
> Os demais números desta tabela são de 2026-08-05 e continuam corretos **para aquele
> commit**. Neste worktree (`d46732a`) o repositório está em 73 suítes / 1740 testes / 53 snapshots (em `c66fd26`, 2 commits à frente, seriam 76/1815/53).

A redução de 2 suítes / 54 testes / 11 snapshots corresponde exatamente aos testes de
`ChatBubble` e `ProgressLoader`, removidos junto com seus componentes.
