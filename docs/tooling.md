# Ferramentas e gates de qualidade

Este arquivo é o registro do que a automação do projeto **mede** e — mais importante —
do que ela **não mede**. Todo número aqui foi medido, não estimado. Onde houver
dívida, ela aparece com nome, arquivo e contagem.

**Data das medições: 2026-08-06.** Todas as contagens de erro de tipo usam
`... 2>&1 | grep -c "error TS"`. Não use `wc -l`: o `tsc` quebra mensagens longas em
várias linhas, e contar linhas infla o número (foi assim que uma revisão anterior
reportou "33" onde havia 26 e "78" onde havia 61).

---

## 1. Mapa rápido

| Comando                         | O que roda                    | Bloqueia?        | Estado hoje         |
| ------------------------------- | ----------------------------- | ---------------- | ------------------- |
| `npm run build`                 | `vite build`                  | sim              | verde               |
| `npm test`                      | jest                          | sim              | 24 suites/639/56 ✓  |
| `npm run test:coverage`         | jest + limiar de cobertura    | sim              | verde               |
| `npm run lint`                  | eslint                        | sim              | 0 erros/107 avisos  |
| `npm run format:check`          | prettier                      | sim              | verde (28 arquivos) |
| `npm run validate:translations` | script próprio                | sim              | verde               |
| `npm run typecheck:node`        | `tsc -p tsconfig.node.json`   | sim              | 0 erros             |
| `npm run typecheck`             | `tsc -p tsconfig.json`        | **não**          | **32 erros**        |
| `npm run typecheck:test`        | `tsc -p tsconfig.test.json`   | **não**          | **121 erros**       |
| `npm run typecheck:strict`      | `tsc -p tsconfig.strict.json` | não (só medição) | **77 erros**        |

Os dois `typecheck` não-bloqueantes rodam no CI com `continue-on-error: true`. Eles
existem para o número ficar **visível**. Um gate pode ser tolerante; não pode ser cego.

---

## 2. Os quatro tsconfig e quem consome cada um

O repositório tinha um `tsconfig.json` só, que misturava aplicação, teste e script —
e por isso `describe`, `it` e as globais do Node autocompletavam dentro de componentes
de produção. Hoje são quatro arquivos com fronteiras explícitas:

| Arquivo                | Cobre                                                               | `types`                   | `strict` | Consumido por                            |
| ---------------------- | ------------------------------------------------------------------- | ------------------------- | -------- | ---------------------------------------- |
| `tsconfig.json`        | app: `App.tsx`, `components/`, `hooks/`, `services/`, `utils/`, ... | `[]` (vazio de propósito) | não      | `npm run typecheck`, editor              |
| `tsconfig.test.json`   | `__tests__/`, `tests/`, `jest.setup.ts`                             | `node`, `jest`            | não      | `npm run typecheck:test` **e o ts-jest** |
| `tsconfig.node.json`   | `vite.config.ts`, `jest.config.js`, `eslint.config.js`, `scripts/`  | `node`                    | **sim**  | `npm run typecheck:node`                 |
| `tsconfig.strict.json` | mesmo alcance do app, com `strict`                                  | `[]`                      | **sim**  | só `npm run typecheck:strict` (medição)  |

**Nenhum arquivo rastreado fica fora dos três primeiros.** Isso é verificável:

```bash
git ls-files | grep -E '\.(ts|tsx|js|jsx)$' | sort > /tmp/rastreados
for c in tsconfig.json tsconfig.test.json tsconfig.node.json; do
  npx tsc -p $c --noEmit --listFilesOnly | grep -v node_modules | sed "s|^$PWD/||"
done | sort -u > /tmp/cobertos
comm -23 /tmp/rastreados /tmp/cobertos   # tem de sair VAZIO
```

Antes desta onda esse comando devolvia `tests/core.test.ts` e `tests/unit.test.ts`:
dois arquivos rastreados que **nenhum** tsconfig enxergava. E o `testMatch` do Jest é
`**/__tests__/**/*.test.ts(x)`, que também não casa com `tests/` — ou seja, os dois não
eram executados por ninguém **nem** verificados por ninguém. `tsconfig.test.json` passou
a incluí-los. (A branch `onda1-dead-code-purge` apaga os dois; quando ela entrar, o glob
simplesmente para de casar, e isso não quebra nada.)

---

## 3. Dívida de tipos medida

### 3.1 Aplicação — `npm run typecheck` — **32 erros**

| Arquivo                                                  | Erros |
| -------------------------------------------------------- | ----- |
| `utils/inventory.ts`                                     | 15    |
| `services/ai/storyInitialization.ts`                     | 3     |
| `hooks/useThemeColors.tsx`                               | 3     |
| `components/TutorialModal.tsx`                           | 3     |
| `components/GridMap/GridMap.tsx`                         | 3     |
| `services/ai/openaiClient.ts`                            | 2     |
| `utils/migration.ts`                                     | 1     |
| `components/StoryCreationLoader/StoryCreationLoader.tsx` | 1     |
| `components/StoryCard/StoryCard.view.tsx`                | 1     |

Por código: `TS2339` (propriedade inexistente) 13, `TS2322` (tipo incompatível) 8,
`TS2353` 4, `TS2739` 3, `TS2551` 3, `TS2561` 1.

### 3.2 Testes — `npm run typecheck:test` — **121 erros**

Os 32 acima aparecem de novo (os testes importam a aplicação). Os 89 restantes são dos
próprios testes:

| Arquivo                                             | Erros |
| --------------------------------------------------- | ----- |
| `__tests__/components/NarrativeStyleModal.test.tsx` | 32    |
| `__tests__/components/SettingsModal.test.tsx`       | 26    |
| `__tests__/types.test.ts`                           | 7     |
| `__tests__/services/systemPrompts.test.ts`          | 7     |
| `__tests__/services/db.test.ts`                     | 7     |
| `__tests__/services/openaiClient.test.ts`           | 4     |
| `tests/core.test.ts`                                | 3     |
| `__tests__/hooks/useGameEngine.test.ts`             | 3     |
| `__tests__/components/ActionInput.test.tsx`         | 3     |

### 3.3 `strict` — `npm run typecheck:strict` — **77 erros**

Migrar para `strict` é trabalho de onda própria. O número existe para não se decidir
isso no escuro.

### 3.4 Plano de zeragem

Ordem sugerida, do mais barato ao mais caro:

1. **`components/TutorialModal.tsx` (3)** — o componente interno não declara `children`
   no tipo de props. Correção de uma linha.
2. **`components/GridMap/GridMap.tsx` (3)** — usa `avatarBase64` em
   `GridCharacterPosition`, campo que não existe no tipo. Ou o tipo está desatualizado
   ou o código lê um campo morto; decidir olhando `types.ts`.
3. **`components/StoryCreationLoader` (1), `StoryCard.view` (1), `useThemeColors` (3),
   `storyInitialization` (3), `openaiClient` (2), `migration` (1)** — avulsos.
4. **`utils/inventory.ts` (15)** — quase metade da dívida num arquivo só. Vale uma PR
   dedicada.
5. **Testes**: `NarrativeStyleModal` e `SettingsModal` somam 58 dos 89. São props de JSX
   em massa — provavelmente o mesmo erro repetido.

A cada arquivo zerado, atualize a tabela acima. Quando `npm run typecheck` sair 0,
remova o `continue-on-error` do step "Typecheck (aplicação)" em `.github/workflows/ci.yml`
e em `.github/workflows/deploy-pages.yml`, e acrescente `npm run typecheck` ao
`.husky/pre-commit`.

---

## 4. `@types/react`: o que mudou nesta onda

Até esta onda o projeto **não tinha `@types/react` nem `@types/react-dom` instalados**.
O efeito não era cosmético: sem eles, `React.FC<{a: number}>` resolvia para `any`, e
portanto **não havia checagem nenhuma de props em JSX no repositório inteiro**. As três
sondas abaixo compilavam com zero diagnósticos:

```tsx
<IconButton icon={Bell} />      {/* falta prop obrigatória */}
<Spinner size="gigante" />      {/* valor fora do union */}
<Text tone="roxo">…</Text>      {/* prop inexistente */}
```

Isso importava agora porque a Onda 2 migra ~440 usos de Tailwind hardcoded para os
átomos novos: sem tipo de prop, cada migração errada passa silenciosa.

**Efeito medido na contagem de erros** (`grep -c "error TS"`):

| Programa                    | Antes | Depois  |
| --------------------------- | ----- | ------- |
| `tsc -p tsconfig.json`      | 26    | **32**  |
| `tsc -p tsconfig.test.json` | 58    | **121** |

O delta não é uniforme: **8 erros novos apareceram** e **2 sumiram** (dois `TS2345` de
`Language` em `ChatBubble.view.tsx` e `StoryCard.view.tsx`, que eram consequência da
inferência degradada). Os 8 novos:

| Arquivo:linha                                                | Erro                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------- |
| `components/GridMap/GridMap.tsx:99,100,206`                  | `TS2339` `avatarBase64` não existe em `GridCharacterPosition` |
| `components/TutorialModal.tsx:11,85,93`                      | `TS2339`/`TS2322` componente interno não declara `children`   |
| `components/StoryCreationLoader/StoryCreationLoader.tsx:273` | `TS2353` `ringColor` não existe em `CSSProperties`            |
| `hooks/useThemeColors.tsx:239`                               | `TS2322` `string \| number` não atribuível a `string`         |

Todos os 8 são **defeitos reais em código legado que já estavam lá** — o compilador só
não conseguia vê-los. Nenhum deles está em arquivo novo da Onda 1: os arquivos de
`components/atoms/`, `components/molecules/`, `constants/tokens.ts` e
`services/providers/` das branches irmãs foram verificados e **não acusam erro** com os
tipos novos.

Nada foi silenciado com `exclude`. O gate mede o número inteiro.

---

## 5. Quarentenas

Quarentena aqui significa: **conhecido, listado, com caminho de saída escrito**. O que
não pode acontecer é dívida sair do radar — que era o estado anterior em dois lugares.

### 5.1 Prettier — a inversão

A `.prettierignore` original ignorava **pastas inteiras** (`components/`, `services/`,
`utils/`, `__tests__/`, ...). Efeito medido: dos 196 arquivos rastreados, o
`npm run format:check` verificava **12** — e os 12 eram exatamente os arquivos de
configuração escritos junto com o próprio gate. **O gate se examinava.** Pior: um
arquivo NOVO criado dentro de `components/` nascia isento, então a quarentena crescia
sozinha e a formatação nunca convergiria.

Hoje a fronteira é **por arquivo existente**, não por pasta. Cada linha da quarentena é
um arquivo que já existia e já falhava. A consequência é o ponto todo:

> **Arquivo novo nasce verificado. Não há pasta onde se esconder.**

Números: **28 de 196** arquivos verificados hoje (era 12), **91** arquivos de código na
quarentena nominal, mais a quarentena de Markdown.

Prova de que a fronteira funciona — criar um arquivo mal formatado dentro de uma pasta
legada e rodar o gate:

```bash
printf 'export const  x   =    {a:1,\n   b:  2}\n' > components/__Prova.tsx
npm run format:check   # -> [warn] components/__Prova.tsx   (antes: passava)
rm components/__Prova.tsx
```

**Markdown fica de fora**, e isso foi medido, não suposto: 11 dos 12 markdowns
rastreados falham `prettier --check`, e 7 de 7 markdowns novos das branches irmãs também
falham. O Prettier reescreve tabela, lista e escape de Markdown num diff enorme sem
relação com o que mudou — e `README.md` está entre os afetados, num projeto que acabou
de tirar a reescrita automática de README do hook de pre-commit. Para reavaliar:

```bash
npx prettier --check --ignore-path /dev/null '**/*.md'
```

**Como sair da quarentena** (um arquivo ou pasta por vez):

1. `npx prettier --write <arquivo>`
2. Remova a linha correspondente de `.prettierignore`.
3. Commit isolado, mensagem `style:`, **sem** nenhuma mudança de lógica junto.
4. Registre o hash em `.git-blame-ignore-revs`.

Faça isso quando não houver branch longa em voo tocando aquele arquivo. O motivo de não
rodar `prettier --write .` de uma vez continua valendo: seriam 91 arquivos num diff
único, conflitando com toda branch aberta e apagando o `git blame` do projeto.

**Nunca acrescente uma pasta.** Se um arquivo novo falha, formate o arquivo.

#### Bloco "PENDENTE DA ONDA 1"

`.prettierignore` tem um bloco final com 23 arquivos que **não existem neste branch**.
Eles chegam com as branches irmãs, que foram escritas antes deste `.prettierrc` existir.
Estão listados por **ordem de merge**, não por mérito: este branch entra por último,
então as irmãs já estarão em `main` quando o `format:check` invertido passar a valer —
e sem essas linhas o gate nasceria vermelho em `main`, reprovando o pre-commit, o CI e o
deploy por causa de código que este branch não pode tocar.

A correção é mecânica (`npx prettier --write <arquivos>`, zero mudança de comportamento)
e **o bloco inteiro deve sumir antes da Onda 2**. Medido com a config deste branch:
`onda1-atomic-foundation` 10 arquivos, `onda1-provider-core` 13,
`onda1-openrouter-pivot` 0, `onda1-dead-code-purge` 0 novos.

### 5.2 ESLint — severidade

`npm run lint` sai **0 erros / 107 avisos**. O princípio está escrito no topo de
`eslint.config.js`: uma regra que o código legado viola em massa entra como `warn`,
nunca como `error` — senão a dívida de 2024 trava o trabalho de 2026. `error` fica para
o que é bug de verdade **e** já está zerado na base.

Avisos por regra:

| Regra                               | Avisos |
| ----------------------------------- | ------ |
| `@typescript-eslint/no-unused-vars` | 51     |
| `no-console`                        | 31     |
| `no-useless-assignment`             | 8      |
| `no-alert`                          | 6      |
| `prefer-const`                      | 4      |
| `react-hooks/exhaustive-deps`       | 3      |
| `eqeqeq`                            | 2      |
| `preserve-caught-error`             | 1      |
| `no-async-promise-executor`         | 1      |

Duas decisões que merecem registro:

- **`react-hooks/rules-of-hooks` é `error` no código, `warn` em teste.** O padrão do
  componente-sonda (`const c = safe ? useColorsSafe() : useColors();`) é legítimo em
  teste e ilegal em produção. Com a regra em `error` para tudo,
  `__tests__/hooks/useThemeColors.test.tsx:206` reprovava o lint — o que travaria ao
  mesmo tempo o `.husky/pre-commit` de **todo commit**, o CI de **todo PR** e o deploy
  de **produção**.
- **`no-async-promise-executor` em `services/db.ts:155` não é bug ativo.** O corpo
  inteiro do executor está num `try` cujo `catch` chama `reject(e)` (linhas 219-221),
  então toda exceção vira rejeição da Promise externa — que é o que a regra quer
  garantir. Fica em `warn` porque o padrão é frágil, não porque há defeito.
  (Há um bug real nesse mesmo método que esta regra **não** pega — ver §7.)

### 5.3 Cobertura — a catraca

Medido neste branch (`npm run test:coverage`, 24 suites / 639 testes):

| Métrica    | Real  | Piso |
| ---------- | ----- | ---- |
| statements | 49.28 | 46   |
| branches   | 37.49 | 34   |
| functions  | 41.18 | 38   |
| lines      | 49.74 | 46   |

O piso antigo era 70% e nunca reprovou nada, porque o CI rodava `npm test` sem
`--coverage`. Agora o CI roda `npm run test:coverage`, então o número tem consequência.

**Por que a folga é de ~3 pontos e não de ~1:** o piso é uma porcentagem _global_, e
porcentagem global cai quando se **apaga** código bem testado, mesmo sem escrever uma
linha pior. Com folga de 1 ponto, o gate reprovava refatoração honesta — e não é
hipótese: simulando o merge de `onda1-dead-code-purge` sozinho, `branches` cai para
**36.43** contra um piso de 36. Bastava a segunda branch da onda para reprovar CI e
deploy por aritmética, não por regressão. Um piso que reprova por motivo errado é
desativado na primeira urgência, e aí não protege mais nada.

**Política:**

- **Subir o piso** no fim de cada onda: remeça e realinhe ~3 pontos abaixo do medido. É
  o único passo que impede esta folga de virar teto permanente.
- **Descer o piso** só com a medição nova **e** a razão no commit. "Apaguei código
  testado" é razão legítima. "Adicionei código sem teste" não é — escreva o teste.

---

## 6. O que cada gate mede — e o que NÃO mede

Esta seção é o ponto do arquivo. Um gate verde não significa "está tudo certo";
significa "aquilo que ele olha está certo".

| Gate                            | Mede                                                                      | **Não** mede                                                                                                                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                 | Que o bundle compila e as importações resolvem.                           | Tipo. O Vite/esbuild transpila sem checar tipo — o build passa com os 32 erros de `typecheck` intactos.                                                                                                                                                                                               |
| `npm test`                      | Comportamento: 639 asserções e 56 snapshots.                              | **Tipo, também.** O ts-jest roda em modo transpile-only (por causa de `isolatedModules: true`). Prova: `__tests__/components/NarrativeStyleModal.test.tsx` tem 32 erros de tipo e seus 27 testes passam verdes. Antes de `typecheck:test` entrar no CI, tipo de teste não era verificado por ninguém. |
| `npm run test:coverage`         | Que a cobertura global não caiu abaixo do piso.                           | Se os testes _valem alguma coisa_. Cobertura conta linha executada, não asserção feita. Também não mede cobertura por arquivo — um módulo novo sem teste nenhum passa se os outros compensarem.                                                                                                       |
| `npm run lint`                  | Erros (0 hoje) das regras marcadas `error`.                               | As 107 violações em `warn`. Elas **não** reprovam nada — são dívida visível, não gate.                                                                                                                                                                                                                |
| `npm run format:check`          | Formatação de 28 dos 196 arquivos rastreados, **mais todo arquivo novo**. | Os 91 legados + Markdown. A garantia real aqui é de fronteira ("não piora"), não de estado ("está formatado").                                                                                                                                                                                        |
| `npm run typecheck`             | 32 erros na aplicação.                                                    | Nada disso reprova: roda com `continue-on-error`. E é sem `strict` — com `strict` são 77.                                                                                                                                                                                                             |
| `npm run typecheck:test`        | 121 erros na suite.                                                       | Idem, `continue-on-error`.                                                                                                                                                                                                                                                                            |
| `npm run typecheck:node`        | Config de build e scripts, **com `strict`**, 0 erros.                     | Só 6 arquivos.                                                                                                                                                                                                                                                                                        |
| `npm run validate:translations` | Chaves de i18n faltando/sobrando.                                         | Se a tradução está _correta_.                                                                                                                                                                                                                                                                         |
| `.husky/pre-commit`             | format + lint + testes (~7s).                                             | Typecheck (travaria 100% dos commits hoje) e build.                                                                                                                                                                                                                                                   |
| `.husky/pre-push`               | Testes e snapshots.                                                       | Nada além disso. Antes ele rodava `--updateSnapshot`, o que **regravava** regressão visual como "novo esperado" — o oposto de um gate.                                                                                                                                                                |

Nenhum gate mede: acessibilidade, tamanho de bundle, licenças de dependência,
vulnerabilidade (`npm audit`), ou performance. São candidatos honestos para ondas
futuras — mas hoje não existem, e este arquivo não vai fingir que existem.

---

## 7. Pendências registradas

- **Bug real em `services/db.ts` (`loadGame`), não pego por lint nenhum.** Há `await`
  entre requests da mesma transação IndexedDB. Uma transação IndexedDB auto-fecha quando
  a fila de requests esvazia num turno de microtask; o request seguinte ao `await`
  estoura `TransactionInactiveError` de forma intermitente, sob carga. É correção de
  runtime, para a onda que tocar em persistência. Registrado aqui porque
  `no-async-promise-executor` aponta para essa linha **por outro motivo** (§5.2) e é
  fácil marcar como resolvido sem resolver.
- **Bloco "PENDENTE DA ONDA 1" em `.prettierignore`** — expira no fim da Onda 1 (§5.1).
- **Override temporário de `utils/ai.ts` em `eslint.config.js`** — some quando
  `onda1-provider-core` entrar. Conferir com
  `grep -rn "from 'openai'" utils/ services/`; se voltar vazio, apague o bloco.

### Como remover a dependência `openai`

O projeto não usa o SDK: `utils/ai.ts` fala com a API por `fetch` nativo, e o ESLint
proíbe `import ... from 'openai'` com **erro**. Mesmo assim a dependência de ~200 kB
continuava obrigatória, por dois fios independentes. Um já foi cortado nesta onda:

1. **Teste** — `__tests__/services/openaiClient.test.ts` faz `jest.mock('openai', ...)`,
   e o Jest **resolve** o caminho do módulo ao registrar o mock, antes de rodar a
   fábrica. Sem o pacote, a suite quebrava com `Cannot find module 'openai'`.
   **Cortado:** `jest.config.js` mapeia `^openai$` para `__mocks__/openai.ts`.
   Verificado removendo `node_modules/openai` e rodando `npm test`: 24/639/56 verdes.
2. **Build** — `utils/ai.ts` **ainda** faz `import OpenAI from 'openai'` neste branch.
   Verificado da mesma forma: sem o pacote, `npm run build` falha em resolver. Este fio é
   cortado por `onda1-provider-core`, que reescreve `utils/ai.ts`.

Depois que `onda1-provider-core` entrar, e **só depois**:

```bash
grep -rn "from 'openai'" utils/ services/   # tem de sair vazio
npm uninstall openai
npm run build && npm test                   # ambos têm de continuar verdes
```

---

## 8. Segredos

Não há segredo no build. Duas defesas, ambas nesta onda:

- **`.github/workflows/deploy-pages.yml` não injeta mais `OPENAI_API_KEY`**, e
  `vite.config.ts` não tem mais o `define:` que embutia a chave. Antes bastava alguém
  escrever `process.env.OPENAI_API_KEY` em qualquer componente para o segredo da
  organização sair escrito no bundle público do GitHub Pages. Credenciais agora vêm do
  `localStorage` do usuário.
- **`envPrefix: []` em `vite.config.ts`.** O default do Vite é `['VITE_']`: qualquer
  `VITE_ALGO` no ambiente do build vira literal no JavaScript público. Como não há **um**
  uso de `import.meta.env` no código de aplicação (`git grep 'import.meta.env' -- '*.ts' '*.tsx'`
  devolve zero), a lista vazia não custa nada e fecha a porta. Para adicionar uma
  variável pública de build, acrescente o prefixo lá — e que a revisão dessa linha
  pergunte "isso pode mesmo ser público?".
- **`.gitignore` cobre `.env`.** O `*.local` anterior **não** pegava o nome canônico
  `.env`. Com o pivô para OpenRouter, um `.env` de desenvolvimento com
  `OPENROUTER_API_KEY` é o caso normal, e o repositório é público.

---

## 9. Husky

Hooks em sintaxe **v9** (sem shebang, sem `. "$(dirname -- "$0")/_/husky.sh"` — aquilo
era v8, emitia deprecation no 9.1 e para de funcionar no v10).

Saíram de dentro dos hooks, de propósito:

- **`npm version patch` no pre-commit.** Reescrevia `package.json`, `package-lock.json` e
  `README.md` em **todo** commit: foi assim que a versão chegou a 2.0.73 sem significado,
  garantindo conflito de merge em qualquer par de branches paralelas. Versão se sobe no
  release.
- **`npm test -- --updateSnapshot` no pre-push.** Regravava os 56 snapshots logo antes do
  push, transformando regressão visual em "novo esperado". O push agora **valida**.

Para pular num commit pontual: `HUSKY=0 git commit`. Ao instalar dependências em
worktree ou CI, use `HUSKY=0 npm ci` — o script `prepare` grava `core.hooksPath` no
diretório `.git`, que numa worktree é **compartilhado** com o repositório principal.

> Nunca rode `npx husky --version`. O CLI do husky v9 trata qualquer argumento como
> diretório de instalação: cria uma pasta `--version/` e reescreve
> `core.hooksPath=--version/_`. Para saber a versão:
> `node -p "require('./node_modules/husky/package.json').version"`.
