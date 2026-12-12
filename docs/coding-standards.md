# Guia de Padrões de Código · storywell.games

_Atualizado em 12 de dezembro de 2026_

Este documento consolida os padrões do código atual (React 19 + TypeScript) e serve como referência para novas contribuições. A análise considerou os organismos (`components/ActionInput`, `StoryCard`, `GridMap`, `VoiceInput`), o design system (`components/atoms/**`, `components/molecules/**`, `constants/tokens.ts`), os hooks (`useGameEngine`, `turnPipeline`, `useCardNavigation`), os serviços (`services/providers/**`, `services/ai/**`, `services/game/**`, `services/db.ts`) e os utilitários (`utils/*.ts`).

## 0. As quatro regras de camada

Antes de qualquer detalhe de estilo, estas quatro decidem **onde** o código vai. Violá-las é o único tipo de comentário de review que não é negociável.

1. **Nenhum id de modelo fora de `constants/models.ts`.** Chamadores pedem uma _tarefa_ (`generateTextForTask('gameMaster', …)`), nunca um modelo.
2. **Nenhuma URL, cabeçalho ou corpo de requisição fora de `services/providers/`.**
3. **Nenhum número de regra de jogo fora de `services/game/**`, `services/memory/**` e `services/scenes/**`.** O modelo emite rótulos; o motor calcula números. `hooks/turnPipeline.ts` decide a _ordem_, e só a ordem.
4. **Átomo não importa molécula; molécula não importa organismo, serviço nem hook de domínio.** A regra está escrita nos barris `components/atoms/index.ts` e `components/molecules/index.ts`.

## 1. Linguagem, formatação e tooling

- **Linguagem padrão:** TypeScript (`tsconfig` alvo ES2022, JSX `react-jsx`). `allowJs` existe apenas para arquivos de configuração (ex.: `jest.config.js`).
- **Indentação:** predominância de _tabs_ (ver `components/ActionInput/ActionInput.tsx`, `hooks/useGameEngine.ts`, `services/ai/openaiClient.ts`). Ao criar arquivos novos, utilize tabs; se editar arquivos legados em espaços (ex.: `components/VoiceInput.tsx`), converta para tabs para manter consistência.
- **Aspas:** simples (`'...'`) para strings; backticks para templates e prompts multi-linha. Evite `"` quando puder interpolar com `${}`.
- **Imports:** bloco único por categoria – bibliotecas externas primeiro, depois módulos internos com paths relativos curtos. Exemplo: `ActionInput.tsx` importa React/lucide antes dos hooks e serviços.
- **Comentários de arquivo:** prompts e serviços longos usam cabeçalho JSDoc `@fileoverview` descrevendo propósito e exemplos. Replique esse padrão em novos módulos complexos.

## 2. Estrutura e nomenclatura de arquivos

| Item | Padrão | Exemplos |
| --- | --- | --- |
| Átomos | `components/atoms/<Nome>/<Nome>.tsx` + `index.ts`, reexportados pelo barril | `components/atoms/Button/Button.tsx` |
| Moléculas | `components/molecules/<Nome>/<Nome>.tsx` + `index.ts`, reexportadas pelo barril | `components/molecules/Modal/Modal.tsx` |
| Organismos | pasta PascalCase com `index.ts`, ou arquivo PascalCase solto na raiz de `components/` | `components/StoryCard/StoryCard.view.tsx`, `components/FateToast/FateToast.tsx`, `components/TutorialModal.tsx` |
| Hooks | `useCamelCase` | `hooks/useGameEngine.ts`, `hooks/useThemeColors.tsx` |
| Serviços | descritivo em camelCase, agrupado por assunto | `services/db.ts`, `services/game/social.ts`, `services/providers/http.ts` |
| Builders de prompt | `<nome>.prompt.ts` com função `build<Name>Prompt` | `services/ai/prompts/actionOptions.prompt.ts` |
| Utilitários | camelCase curto | `utils/inventory.ts`, `utils/messages.ts` |
| Constantes | arquivos em `constants/`, nomes UPPER_SNAKE | `constants/models.ts`, `constants/tokens.ts` |
| Testes | `__tests__/` espelhando a pasta alvo | `__tests__/components/atoms/Button.test.tsx`, `__tests__/services/providers/…` |

Um organismo com view separada usa o sufixo `.view.tsx` (`StoryCard.view.tsx`): a view é o
render puro, e o `index.ts` é a porta pública do módulo.

## 3. Funções e serviços

- **Assinaturas previsíveis:** nas funções de `services/ai/**`, o primeiro parâmetro é quase sempre `apiKey` (hoje, a chave do **OpenRouter**), seguido do estado (`gameState`, `config`, …) e de `language` — ver `generateGameTurn` (`services/ai/turn.ts:70`), `generateActionOptions`, `analyzeCustomAction`. Mantenha essa ordem em novas integrações.
- **Tarefa, nunca modelo:** toda chamada de LLM passa por `queryLLM({ task })` / `generateTextForTask(task, …)`. Se você precisou escrever `'deepseek/…'` num módulo, o lugar dele é `constants/models.ts`.
- **Async/await obrigatório:** evite `Promise.then`; envolva blocos em `try/catch` e logue erros com contexto e prefixo (`console.error('[Theme] Generation failed:', error)`).
- **Erro tipado:** falha de provedor chega como `ProviderError` com `kind` estável (`invalid_key`, `insufficient_quota`, `rate_limit`, `timeout`, `content_policy`, `bad_response`, `network`, `unsupported`, …). Trate pelo `kind`, não por `String(error).includes(...)`.
- **JSON de modelo:** use **sempre** `parseJsonResponse` (`services/providers/json.ts`). Ele cobre cerca markdown, preâmbulo em prosa, vírgula final e resposta truncada. Nunca `JSON.parse` cru numa resposta de LLM.
- **Schema enforcement:** qualquer prompt que espera JSON adiciona `schemaInstruction` (vide `buildGameMasterPrompt`, `buildCustomActionAnalysisPrompt`). Replique essa prática em novos prompts.
- **Motor puro:** funções em `services/game/**`, `services/memory/**` e `services/scenes/**` não podem chamar rede, tocar IndexedDB, usar React, `Date.now()` nem `Math.random()`. O turno chega como `turnCount` e o sorteio chega como parâmetro (`roll: () => number`) — é isso que torna o teste determinístico.
- **Helpers reutilizáveis:** utilize `utils/inventory` (`formatInventoryForPrompt`, `isItemInventory`) e `constants/economy` para evitar repetir lógica em prompts/serviços.

## 4. Componentes React

- **Declaração:** `export const ComponentName: React.FC<Props> = ({ ... }) => { ... }`. Desestruture props logo na assinatura.
- **Hooks locais agrupados:** chame `useState`, `useEffect`, `useMemo` no topo, agrupando estados por domínio (ex.: `ActionInput` separa estados de UI, custom action e Fate).
- **Funções internas nomeadas:** declare handlers (`handleSend`, `handleOptionClick`) com `const` e arrow functions, mantenha a ordem em que são usados.
- **Estilos — a regra em uma linha:** _escala estática vem de `constants/tokens.ts`; cor, fonte e tamanho de fonte vêm de `useThemeColors()`._ Não escreva utilitário de cor do Tailwind (`bg-stone-900`, `text-green-400`) em componente novo: a paleta é gerada por história e muda em runtime. Espaçamento, raio, sombra retrô, tamanho de ícone e `z-index` saem dos tokens (`SPACING`, `RADIUS`, `retroShadow`, `ICON_SIZE_CLASS`, `Z_INDEX_CLASS`) — não repita `4px 4px 0px` nem `z-50` à mão.
- **Componha antes de escrever:** se a sua tela precisa de um botão, um modal ou uma barra de status, use o átomo ou a molécula que já existe (14 átomos, 12 moléculas). Se precisou de dois átomos juntos com uma responsabilidade só, é uma molécula nova — não um organismo maior.
- **Feedback ao usuário:** componentes que disparam efeitos assíncronos devem setar indicadores de loading (`isLoadingOptions`, `isProcessing`), e exibir fallback visuais/textuais.

## 5. Hooks personalizados

- Nome iniciando com `use`, retorno explícito. `useGameEngine` exemplifica: expõe funções (`handleSendMessage`, `handleCreateStory`) e estado composto.
- **Responsabilidade única:** `useCardNavigation` lida apenas com navegação; `useThemeColors` encapsula contexto visual. Ao criar novos hooks, evite misturar IO e UI.

## 6. Padrões específicos de prompts

- **Estrutura textual:** seções separadas por `=== TITLE ===` (por exemplo, `actionOptions.prompt.ts`, `gameMaster.prompt.ts`).
- **Contexto rico:** inclua universo, localização, inventário, heavy context, últimos diálogos e dados espaciais quando fizer sentido.
- **Regras enumeradas:** descreva passo a passo o raciocínio exigido antes de pedir JSON. `customActionAnalysis.prompt.ts` e `actionOptions.prompt.ts` são modelos ideais.
- **Schema JSON embutido:** sempre adicione `schemaInstruction` com `JSON.stringify(schema, null, 2)` antes de enviar ao modelo.

## 7. Persistência e tipos

- **Fonte única de tipos:** `types.ts` define `GameState`, `GMResponse`, `ActionOption`, etc. Não declare duplicatas em componentes.
- **Data Mapper:** use `dbService.saveGame`/`loadGame` para qualquer interação com IndexedDB; nunca interaja direto com IndexedDB fora desse serviço.
- **Inventário tipado:** preferir `Item[]`; use `isItemInventory` quando houver compatibilidade com formatos legados.

## 8. Erros, logs e UX

- Use `console.error/warn/info` com prefixos descritivos (alguns módulos utilizam emojis – mantenha apenas se a saída permanecer legível).
- Para feedback ao usuário, prefira componentes visuais (`FateToast`, banners) em vez de `alert`; `VoiceInput.tsx` ainda usa `alert(...)` e deve ser atualizado.
- Sempre trate exceções com mensagens amigáveis e, quando possível, fallback (ex.: `analyzeCustomAction` devolve 15/15 em caso de erro).

## 9. Testes e ferramentas

- **Frameworks:** Jest + Testing Library; `fake-indexeddb` para testar persistência.
- **Estrutura:** use mocks regionais para serviços (`jest.mock('../../services/ai/openaiClient')`). Para provedor, mocke `fetch` e **inspecione o corpo da requisição** — é assim que se prova que a tarefa certa mandou o modelo certo (`__tests__/services/aiTaskWiring.test.ts`).
- **Motor puro se testa sem mock nenhum:** injete o `roll` e compare o objeto devolvido. Se um teste de `services/game/**` precisou de mock, a função deixou de ser pura.
- **Snapshots:** ao alterar UI de propósito, rode `npm run test:update-snapshots` **à mão** e revise o diff antes de commitar. O `pre-push` **valida** snapshots; ele não os regrava mais.
- **Nunca escreva número medido sem o comando.** Isto vale para teste, para comentário e para documentação. Contagem de erro de tipo é `... 2>&1 | grep -c "error TS"`, nunca `wc -l`.
- **Scripts úteis:** `npm run test:watch`, `npm run test:coverage`, `npm run validate:translations`.

## 10. Documentação

- README e documentos em `docs/` devem ser atualizados **no mesmo PR** sempre que mudar fluxo, prompt, tarefa de modelo ou estrutura de dados. Use o mesmo tom descritivo/métrico (seções claras, tabelas).
- **Todo número em documentação vem com o comando que o produziu.** Este repositório já carregou uma versão errada no `docs/architecture.md` por duas versões inteiras; a regra existe por causa disso.
- **O que não funciona é obrigatório de escrever.** Se uma capacidade não foi provada contra o serviço real, diga isso onde ela é descrita. Um SKIP não é um PASS.
- `README.md` e `docs/**` estão na quarentena de Markdown do `.prettierignore`, então um documento tocado **não** precisa passar por `prettier --write`. Confira antes de assumir o contrário (`docs/tooling.md` §5.1 tem o comando).

## 11. Itens fora do padrão (pendências)

### 11.1 Resolvidas — não reabra

| Item | O que aconteceu |
| --- | --- |
| `services/geminiService.ts` | **Removido.** Era um reexport de 1 linha de `openaiClient` com nome mentiroso — nunca houve Gemini no projeto. Os três consumidores (`components/VoiceInput.tsx`, o teste dele e `tests/unit.test.ts`) foram reapontados para `services/ai/openaiClient`. Prova em `docs/dead-code-removal.md`. |
| `tests/unit.test.ts` | **Removido**, junto com `tests/core.test.ts` e o diretório `tests/`. Nenhum dos dois era executado (`testMatch` do Jest só casa `__tests__/**`) nem verificado por tsconfig algum. |
| `components/VoiceInput.tsx` | **Parcialmente alinhado.** Importa de `services/ai/openaiClient` (`VoiceInput.tsx:4`) e não usa mais `alert()` para erro — o erro é visível na UI. Continua na quarentena nominal de `.prettierignore`, então a formatação ainda não convergiu; sair de lá é `npx prettier --write` + remover a linha, em commit `style:` isolado. |
| `utils/inventory.ts` | **Dívida de tipos zerada.** Na medição de 2026-08-06 concentrava **15 dos 25** erros de tipo da aplicação; foi refatorado no lote de correções (BUG-004) e hoje não responde por nenhum erro. Medição por arquivo, com o comando, em [`docs/tooling.md`](tooling.md) §3.1. |

### 11.2 Abertas

| Item | Observação |
| --- | --- |
| `services/ai/openaiClient.ts` | O nome está errado desde o pivô: o provedor é o **OpenRouter**, não a OpenAI. O arquivo hoje é uma fachada de 63 linhas que reexporta 13 módulos. Renomear exige tocar os chamadores e `__tests__/services/openaiClient.test.ts` — está registrado no cabeçalho do próprio arquivo. |
| Chave no `localStorage` | `CREDENTIAL_STORAGE_KEYS.openrouter` (`storywell_openrouter_key`) é a primeira opção **na leitura** (`services/providers/index.ts`, `contexts/ApiKeyContext.tsx`), mas **nada escreve nela**: `hooks/useGameEngine.ts:1717,1729` grava em `infinitum_api_key`. Migrar exige escrever na nova e continuar lendo a velha. |
| `eslint.config.js:203-222` | Override temporário que desliga `no-restricted-imports` para `utils/ai.ts`. O motivo dele acabou (`grep -rn "from 'openai'" utils/ services/` sai vazio); o próprio comentário manda apagá-lo. |

Manter este documento versionado junto com o código garante que colaboradores novos tenham clareza sobre estilo e arquitetura antes de abrir PRs.
