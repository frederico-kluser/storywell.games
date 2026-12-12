# Ferramentas e gates de qualidade

Este arquivo é o registro do que a automação do projeto **mede** e — mais importante —
do que ela **não mede**. Todo número aqui foi medido, não estimado. Onde houver
dívida, ela aparece com nome, arquivo e contagem.

**Data das medições: 2026-12-12, no commit `7aa70eca`** (remedidas do zero nesta data,
nenhuma copiada de revisão anterior). Todas as contagens de erro de tipo saem de
`npx tsc -p <tsconfig> --noEmit 2>&1` e contam só as linhas com `error TS` — no
Linux/macOS com `grep -c "error TS"`, no Windows desta medição com
`Select-String 'error TS' | Measure-Object`. Não use `wc -l`: o `tsc` quebra mensagens
longas em várias linhas, e contar linhas infla o número (foi assim que uma revisão
anterior reportou "33" onde havia 26 e "78" onde havia 61).

Onde o texto diz "na Onda 1", é registro histórico e está marcado como tal. O número que
vale é sempre o da tabela de §1.

---

## 1. Mapa rápido

| Comando                         | O que roda                    | Bloqueia?        | Estado hoje              |
| ------------------------------- | ----------------------------- | ---------------- | ------------------------ |
| `npm run build`                 | `vite build`                  | sim              | verde (1859 módulos)     |
| `npm test`                      | jest                          | sim              | 91 suites/1877/53 ✓      |
| `npm run test:coverage`         | jest + limiar de cobertura    | sim              | verde                    |
| `npm run lint`                  | eslint                        | sim              | 0 erros/**101** avisos   |
| `npm run format:check`          | prettier                      | sim              | verde (**193** arquivos) |
| `npm run validate:translations` | script próprio                | sim              | verde                    |
| `npm run typecheck:node`        | `tsc -p tsconfig.node.json`   | sim              | 0 erros                  |
| `npm run typecheck`             | `tsc -p tsconfig.json`        | **não**          | **10 erros**             |
| `npm run typecheck:test`        | `tsc -p tsconfig.test.json`   | **não**          | **107 erros**            |
| `npm run typecheck:strict`      | `tsc -p tsconfig.strict.json` | não (só medição) | **42 erros**             |

> **Os comentários dentro de `.github/workflows/ci.yml`, `.husky/pre-commit` e
> `jest.config.js` ainda citam os números da Onda 1** (24 suites/639/56, 32 e 121
> erros de tipo, 107 avisos, 28 de 196 arquivos formatados). Eles não alteram o
> comportamento de gate nenhum — são comentários — mas estão errados. Corrigi-los
> exige tocar em arquivo de configuração, o que estava fora do escopo desta
> revisão de documentação. **A tabela acima é a medida.**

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

Na Onda 1 esse comando devolvia `tests/core.test.ts` e `tests/unit.test.ts`: dois
arquivos rastreados que **nenhum** tsconfig enxergava. E o `testMatch` do Jest é
`**/__tests__/**/*.test.ts(x)`, que também não casava com `tests/` — ou seja, os dois não
eram executados por ninguém **nem** verificados por ninguém. **Os dois foram removidos**
(ver `docs/dead-code-removal.md`); o diretório `tests/` não existe mais e o glob de
`tsconfig.test.json` simplesmente não casa com nada, o que é inofensivo.

---

## 3. Dívida de tipos medida

### 3.1 Aplicação — `npm run typecheck` — **10 erros**

```bash
# contagem total (Linux/macOS)
npx tsc -p tsconfig.json --noEmit 2>&1 | grep -c "error TS"
# contagem total (Windows/PowerShell, usada nesta medição)
((npx tsc -p tsconfig.json --noEmit 2>&1) | Select-String 'error TS' | Measure-Object).Count
# quebra por arquivo (Windows/PowerShell, usada nesta medição)
(npx tsc -p tsconfig.json --noEmit 2>&1) | Select-String 'error TS' |
  ForEach-Object { ($_.Line -split '\(')[0].Trim() } | Group-Object | Sort-Object Count -Descending
# quebra por arquivo (Linux/macOS)
npx tsc -p tsconfig.json --noEmit 2>&1 | grep "error TS" | sed 's/(.*//' | sort | uniq -c | sort -rn
```

| Arquivo                                                  | Erros |
| -------------------------------------------------------- | ----- |
| `services/ai/storyInitialization.ts`                     | 3     |
| `components/GridMap/GridMap.tsx`                         | 3     |
| `utils/migration.ts`                                     | 1     |
| `services/ai/responseTransform.ts`                       | 1     |
| `components/StoryCreationLoader/StoryCreationLoader.tsx` | 1     |
| `components/StoryCard/StoryCard.view.tsx`                | 1     |

Por código: `TS2339` (propriedade inexistente) 5, `TS2322` (tipo incompatível) 2,
`TS2739` 2, `TS2353` 1.

**Saiu da lista neste lote:** `utils/inventory.ts` (15 → **0**), refatorado no lote de
correções (BUG-004). É a maior queda isolada da dívida de tipos da aplicação; a maior
dívida remanescente agora é `components/GridMap/GridMap.tsx` (3).

**Saíram da lista desde a Onda 1:** `components/TutorialModal.tsx` (3 → 0) e
`hooks/useThemeColors.tsx` (3 → 0), ambos zerados. `services/ai/openaiClient.ts` (2 → 0)
zerou porque o arquivo virou fachada de 63 linhas; o erro remanescente daquele conjunto
migrou para `services/ai/responseTransform.ts` (1).

### 3.2 Testes — `npm run typecheck:test` — **107 erros**

Os 10 acima aparecem de novo (os testes importam a aplicação). Os 97 restantes são dos
próprios testes:

```bash
# contagem total (Linux/macOS)
npx tsc -p tsconfig.test.json --noEmit 2>&1 | grep -c "error TS"
# contagem total (Windows/PowerShell, usada nesta medição)
((npx tsc -p tsconfig.test.json --noEmit 2>&1) | Select-String 'error TS' | Measure-Object).Count
```

| Arquivo                                             | Erros |
| --------------------------------------------------- | ----- |
| `__tests__/components/NarrativeStyleModal.test.tsx` | 32    |
| `__tests__/components/SettingsModal.test.tsx`       | 26    |
| `__tests__/services/systemPrompts.test.ts`          | 8     |
| `__tests__/types.test.ts`                           | 7     |
| `__tests__/services/db.test.ts`                     | 7     |
| `__tests__/services/openaiClient.test.ts`           | 4     |
| `__tests__/hooks/turnPipeline.test.ts`              | 4     |
| `__tests__/components/ActionInput.test.tsx`         | 3     |
| `__tests__/hooks/useGameEngine.test.ts`             | 3     |
| `__tests__/services/scenes.test.ts`                 | 2     |
| `__tests__/services/game/social.test.ts`            | 1     |

### 3.3 `strict` — `npm run typecheck:strict` — **42 erros**

Eram 77 na Onda 1. Migrar para `strict` continua sendo trabalho de onda própria; o número
existe para não se decidir isso no escuro.

### 3.4 Plano de zeragem

Ordem sugerida, do mais barato ao mais caro:

1. **`components/GridMap/GridMap.tsx` (3)** — usa `avatarBase64` em
   `GridCharacterPosition`, campo que não existe no tipo. Ou o tipo está desatualizado
   ou o código lê um campo morto; decidir olhando `types.ts`.
2. **`components/StoryCreationLoader` (1), `StoryCard.view` (1), `responseTransform` (1),
   `storyInitialization` (3), `migration` (1)** — avulsos, 7 no total.
3. **Testes**: `NarrativeStyleModal` e `SettingsModal` somam 58 dos 97. São props de JSX
   em massa — provavelmente o mesmo erro repetido.

A cada arquivo zerado, atualize a tabela acima **com o comando na mão**. Quando
`npm run typecheck` sair 0, remova o `continue-on-error` do step "Typecheck (aplicação)"
em `.github/workflows/ci.yml` e em `.github/workflows/deploy-pages.yml`, e acrescente
`npm run typecheck` ao `.husky/pre-commit`.

---

## 4. `@types/react`: o que mudou na Onda 1

> **Seção histórica.** Os números "Antes/Depois" abaixo foram medidos na Onda 1 e são
> registro do efeito daquela mudança. Os números de **hoje** estão em §3.

Até a Onda 1 o projeto **não tinha `@types/react` nem `@types/react-dom` instalados**.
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

Todos os 8 eram **defeitos reais em código legado que já estavam lá** — o compilador só
não conseguia vê-los. Nenhum estava em arquivo novo da Onda 1: os arquivos de
`components/atoms/`, `components/molecules/`, `constants/tokens.ts` e
`services/providers/` foram verificados e **não acusam erro** com os tipos novos.

**Situação hoje:** dos 8, **4 já foram corrigidos** — os 3 de `TutorialModal.tsx` e o de
`useThemeColors.tsx:239`. Sobram os 3 de `GridMap.tsx` (`avatarBase64`) e o `ringColor`
de `StoryCreationLoader.tsx`. Ver §3.1.

Nada foi silenciado com `exclude`. O gate mede o número inteiro.

---

## 5. Quarentenas

Quarentena aqui significa: **conhecido, listado, com caminho de saída escrito**. O que
não pode acontecer é dívida sair do radar — que era o estado anterior em dois lugares.

### 5.1 Prettier — a inversão

A `.prettierignore` original ignorava **pastas inteiras** (`components/`, `services/`,
`utils/`, `__tests__/`, ...). Efeito medido na Onda 1: dos 196 arquivos rastreados de
então, o `npm run format:check` verificava **12** — e os 12 eram exatamente os arquivos de
configuração escritos junto com o próprio gate. **O gate se examinava.** Pior: um
arquivo NOVO criado dentro de `components/` nascia isento, então a quarentena crescia
sozinha e a formatação nunca convergiria.

Hoje a fronteira é **por arquivo existente**, não por pasta. Cada linha da quarentena é
um arquivo que já existia e já falhava. A consequência é o ponto todo:

> **Arquivo novo nasce verificado. Não há pasta onde se esconder.**

**Números medidos em 2026-12-12, no commit `7aa70eca`** (via `prettier.getFileInfo` sobre
`git ls-files`, que é a resolução que o próprio Prettier usa):

| Métrica                                        | Valor   |
| ---------------------------------------------- | ------- |
| Arquivos rastreados                            | **364** |
| Verificados por `npm run format:check`         | **193** |
| Ignorados por `.prettierignore`                | **164** |
| Sem parser (binário, `.wav`, `.png`, …)        | 7       |
| Dos ignorados: código (`.ts/.tsx/.js/.jsx`)    | **80**  |
| Dos ignorados: Markdown                        | **23**  |

Verificável com:

```bash
node -e "
const prettier=require('prettier');const {execSync}=require('child_process');
const files=execSync('git ls-files',{encoding:'utf8'}).trim().split('\n');
(async()=>{let c=0,i=0,u=0;
for(const f of files){const n=await prettier.getFileInfo(f,{ignorePath:'.prettierignore'});
  n.ignored?i++:(n.inferredParser?c++:u++);}
console.log({verificados:c,ignorados:i,semParser:u});})();"
```

A proporção subiu de 12/196 para **193/364** — e a razão principal é a regra de fronteira:
todo arquivo escrito da Onda 1 em diante (átomos, moléculas, motor de jogo, provedores,
testes novos) nasceu verificado.

O cabeçalho de `.prettierignore` ainda fala em "128 arquivos de código rastreados" e
"91 arquivos" na quarentena. **A lista tem 91 linhas, mas 9 apontam para arquivos que não
existem mais** (`ChatBubble`, `ProgressLoader`, `Roulette/useRouletteLogic`,
`contexts/LoadingContext`, `tests/core.test.ts`, `tests/unit.test.ts` e os dois testes
correspondentes) — resíduo inofensivo da remoção de código morto. As linhas vivas são
**82**: 80 de código, mais `index.html` e `metadata.json`. Limpar as 9 é mecânico e
exigiria tocar em `.prettierignore`, que é config.

Prova de que a fronteira funciona — criar um arquivo mal formatado dentro de uma pasta
legada e rodar o gate:

```bash
printf 'export const  x   =    {a:1,\n   b:  2}\n' > components/__Prova.tsx
npm run format:check   # -> [warn] components/__Prova.tsx   (antes: passava)
rm components/__Prova.tsx
```

**Markdown fica de fora**, e isso foi medido, não suposto. Medição de 2026-12-12:
**23 dos 23** markdowns rastreados falham `prettier --check` (no Windows, o
`--ignore-path /dev/null` do comando abaixo vira `--ignore-path NUL`). (Na Onda 1 eram
11 de 12 — a proporção não melhorou porque a documentação escrita desde então também
não passa.)
O Prettier reescreve tabela, lista e escape de Markdown num diff enorme sem relação com o
que mudou — e `README.md` está entre os afetados, num projeto que acabou de tirar a
reescrita automática de README do hook de pre-commit. Para reavaliar:

```bash
npx prettier --check --ignore-path /dev/null $(git ls-files '*.md' | tr '\n' ' ') 2>&1 \
  | grep -c '^\[warn\]'
```

**Consequência prática para quem edita documentação:** `README.md` e `docs/**` são
ignorados pelo Prettier, então um arquivo de documentação tocado **não** precisa passar
por `prettier --write`. Confira antes de assumir o contrário:

```bash
node -e "require('prettier').getFileInfo('docs/architecture.md',{ignorePath:'.prettierignore'}).then(i=>console.log(i.ignored))"
# -> true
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

> O bloco temporário "PENDENTE DA ONDA 1" — 23 arquivos das branches irmãs que ainda não
> existiam quando a quarentena foi escrita — **expirou e foi removido** de
> `.prettierignore`. Os 25 arquivos daquele bloco foram formatados no commit
> `1ea4925` (`onda1-fix-format-quarentena`). Não há mais nada pendente daquela onda.

### 5.2 ESLint — severidade

`npm run lint` sai **0 erros / 101 avisos** (medido em 2026-12-12, no commit `7aa70eca`;
eram 107 na Onda 1). O princípio está escrito no topo de `eslint.config.js`: uma regra que
o código legado viola em massa entra como `warn`, nunca como `error` — senão a dívida de
2024 trava o trabalho de 2026. `error` fica para o que é bug de verdade **e** já está
zerado na base.

Avisos por regra:

| Regra                                | Avisos |
| ------------------------------------ | ------ |
| `@typescript-eslint/no-unused-vars`  | 36     |
| `no-console`                         | 31     |
| diretiva `eslint-disable` sem efeito | 11     |
| `no-useless-assignment`              | 8      |
| `prefer-const`                       | 4      |
| `react-hooks/exhaustive-deps`        | 3      |
| `no-alert`                           | 3      |
| `react-hooks/rules-of-hooks`         | 2      |
| `eqeqeq`                             | 2      |
| `preserve-caught-error`              | 1      |

As 11 diretivas sem efeito são avisos do próprio ESLint, não de uma regra:
`eslint-disable-next-line @typescript-eslint/no-explicit-any` em arquivo onde o `any` já
não existe. A tabela anterior somava 88 dos 99 avisos justamente porque deixava essa
linha de fora; agora a conta fecha.

Contagem total e por regra (Windows/PowerShell, usada nesta medição):

```bash
(npm run lint 2>&1) | Select-String 'warning ' | Measure-Object          # 101
(npm run lint 2>&1) | Where-Object { $_ -match '^\s+\d+:\d+' } |
  ForEach-Object { ($_ -split '\s+')[-1] } | Group-Object | Sort-Object Count -Descending
```

`no-async-promise-executor` **saiu da lista**. A regra continua em `warn`
(`eslint.config.js:107`), mas o código que a disparava mudou: `saveGame` não usa mais
executor `async` (`grep -n "new Promise(async" services/db.ts` → vazio).

Duas decisões que merecem registro:

- **`react-hooks/rules-of-hooks` é `error` no código, `warn` em teste.** O padrão do
  componente-sonda (`const c = safe ? useColorsSafe() : useColors();`) é legítimo em
  teste e ilegal em produção. Com a regra em `error` para tudo,
  `__tests__/hooks/useThemeColors.test.tsx:206` reprovava o lint — o que travaria ao
  mesmo tempo o `.husky/pre-commit` de **todo commit**, o CI de **todo PR** e o deploy
  de **produção**.
- **`no-async-promise-executor` em `services/db.ts` era um aviso, não um bug** — e hoje
  nem aviso é. Na Onda 1 o corpo inteiro do executor estava num `try` cujo `catch`
  chamava `reject(e)`, então toda exceção virava rejeição da Promise externa, que é o que
  a regra quer garantir. Ficava em `warn` porque o padrão é frágil, não porque havia
  defeito. Depois da reescrita de `saveGame`/`loadGame` o padrão sumiu.

### 5.3 Cobertura — a catraca

Medido em 2026-12-12, no commit `7aa70eca`, com
`npx jest --coverage --coverageReporters=text-summary` (91 suites / 1877 testes):

| Métrica    | Real na Onda 1 | **Real hoje** | Piso em `jest.config.js` | Folga     |
| ---------- | -------------- | ------------- | ------------------------ | --------- |
| statements | 49.28          | **77.82**     | 46                       | +31,82 pt |
| branches   | 37.49          | **64.83**     | 34                       | +30,83 pt |
| functions  | 41.18          | **68.67**     | 38                       | +30,67 pt |
| lines      | 49.74          | **78.41**     | 46                       | +32,41 pt |

O piso antigo era 70% e nunca reprovou nada, porque o CI rodava `npm test` sem
`--coverage`. Agora o CI roda `npm run test:coverage`, então o número tem consequência.

> ⚠️ **A catraca precisa ser reapertada.** A folga era de ~3 pontos por desenho; hoje é de
> **~31**. Um piso 31 pontos abaixo do real não barra mais nada: um subsistema inteiro
> pode entrar sem um teste sequer e o gate continua verde. Realinhar `global` em
> `jest.config.js` para ~75/62/66/75 é a próxima ação desta seção — e é mudança de
> config, fora do escopo desta revisão de documentação.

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
| `npm run build`                 | Que o bundle compila e as importações resolvem. 1859 módulos.              | Tipo. O Vite/esbuild transpila sem checar tipo — o build passa com os 10 erros de `typecheck` intactos.                                                                                                                                                                                               |
| `npm test`                      | Comportamento: 1877 asserções e 53 snapshots, em 91 suites.               | **Tipo, também.** O ts-jest roda em modo transpile-only (por causa de `isolatedModules: true`). Prova: `__tests__/components/NarrativeStyleModal.test.tsx` tem 32 erros de tipo e seus testes passam verdes. Antes de `typecheck:test` entrar no CI, tipo de teste não era verificado por ninguém.     |
| `npm run test:coverage`         | Que a cobertura global não caiu abaixo do piso.                           | Se os testes _valem alguma coisa_. Cobertura conta linha executada, não asserção feita. Também não mede cobertura por arquivo — um módulo novo sem teste nenhum passa se os outros compensarem. **E hoje o piso está ~31 pontos abaixo do real** (§5.3), então na prática ele não barra nada.           |
| `npm run lint`                  | Erros (0 hoje) das regras marcadas `error`.                               | As 101 violações em `warn`. Elas **não** reprovam nada — são dívida visível, não gate.                                                                                                                                                                                                                |
| `npm run format:check`          | Formatação de 193 dos 364 arquivos rastreados, **mais todo arquivo novo**. | Os 80 arquivos de código em quarentena + os 23 Markdown. A garantia real aqui é de fronteira ("não piora"), não de estado ("está formatado").                                                                                                                                                        |
| `npm run typecheck`             | 10 erros na aplicação.                                                    | Nada disso reprova: roda com `continue-on-error`. E é sem `strict` — com `strict` são 42.                                                                                                                                                                                                             |
| `npm run typecheck:test`        | 107 erros na suite.                                                       | Idem, `continue-on-error`.                                                                                                                                                                                                                                                                            |
| `npm run typecheck:node`        | Config de build e scripts, **com `strict`**, 0 erros.                     | Só os arquivos de `vite.config.ts`, `jest.config.js`, `eslint.config.js` e `scripts/`.                                                                                                                                                                                                                |
| `npm run validate:translations` | Chaves de i18n faltando/sobrando nos 6 idiomas.                           | Se a tradução está _correta_. Precedente: `apiKeyPlaceholder` disse "ENTER OPENAI KEY" nos seis idiomas por duas ondas depois do pivô para o OpenRouter, com este gate verde o tempo inteiro. Só foi corrigido quando alguém leu a tela.                                                                |
| `.husky/pre-commit`             | format + lint + testes.                                                   | Typecheck (travaria 100% dos commits hoje) e build.                                                                                                                                                                                                                                                   |
| `.husky/pre-push`               | Testes e snapshots.                                                       | Nada além disso. Antes ele rodava `--updateSnapshot`, o que **regravava** regressão visual como "novo esperado" — o oposto de um gate.                                                                                                                                                                |

Nenhum gate mede: acessibilidade, tamanho de bundle, licenças de dependência,
vulnerabilidade (`npm audit`), ou performance. São candidatos honestos para ondas
futuras — mas hoje não existem, e este arquivo não vai fingir que existem.

**E nenhum gate prova que o app fala com o OpenRouter.** `scripts/verify-providers.ts` é
o único que tentaria, e sem chave válida ele devolve **0 PASS · 4 FAIL · 2 SKIP** — as
falhas são `401 invalid_key`. Os testes verdes provam o **formato** da requisição
(`fetch` mockado, inspecionando corpo e cabeçalho), não a resposta. Ver §9 de
`docs/architecture.md`.

---

## 7. Pendências registradas

Ordenadas por custo de correção, da mais barata para a mais cara. **Nenhuma delas é
documentação** — todas exigem tocar em código ou config, o que estava fora do escopo da
revisão de 2026-08-06.

1. **Override morto de `utils/ai.ts` em `eslint.config.js:203-222`.** O bloco desliga
   `no-restricted-imports` para aquele arquivo porque ele "ainda faz
   `import OpenAI from 'openai'`". Não faz mais:

   ```bash
   grep -rn "from 'openai'" utils/ services/ components/ hooks/   # vazio
   ```

   O próprio comentário manda apagar o bloco quando isso acontecer. **Apague-o.**

2. **Comentários de gate desatualizados** em `.github/workflows/ci.yml`,
   `.husky/pre-commit` e `jest.config.js` — citam 24 suites/639/56, 32 e 121 erros de
   tipo, 107 avisos, 28 de 196 arquivos formatados. Nenhum altera comportamento; todos
   estão errados. Os valores certos estão em §1.

3. **9 linhas mortas na quarentena de `.prettierignore`** (§5.1) — apontam para arquivos
   removidos pela purga de código morto.

4. **O piso de cobertura precisa ser reapertado** (§5.3): folga de ~31 pontos onde o
   desenho pedia ~3.

5. **A chave canônica é lida, mas nunca escrita.** `CREDENTIAL_STORAGE_KEYS.openrouter`
   (`storywell_openrouter_key`) é a primeira opção em `resolveCredentials`
   (`services/providers/index.ts`) e em `readStoredApiKey`
   (`contexts/ApiKeyContext.tsx`, adicionado no commit `c66fd26` do main) — mas **nada no app escreve nela**:
   `hooks/useGameEngine.ts:1717,1729` grava em `infinitum_api_key`, o nome legado. Na
   prática toda credencial existente mora na chave velha. Migrar exige escrever na nova
   **e** continuar lendo a velha por um período — remover a leitura da velha deslogaria
   todo usuário atual.

   > Note o que **não** é mais pendência: os rótulos da UI. `i18n/locales.ts` já diz
   > `ENTER OPENROUTER KEY...` nos seis idiomas, com guia de obtenção da chave.
   > `npm run validate:translations` continua não sendo capaz de pegar esse tipo de erro
   > — ele mede chaves presentes, não texto correto —, e foi por isso que o rótulo errado
   > sobreviveu duas ondas com o gate verde.

### Pendências que SAÍRAM desta lista (verificadas como resolvidas)

- **`TransactionInactiveError` intermitente em `dbService.loadGame`.** Havia `await`
  entre requests da mesma transação IndexedDB; uma transação auto-fecha quando a fila de
  requests esvazia num turno de microtask, e o request seguinte estourava sob carga.
  **Corrigido:** hoje `loadGame` emite os 8 requests de forma síncrona e só então espera
  por `Promise.all` (`services/db.ts:285-314`), que é exatamente o padrão que fecha a
  janela.
- **Bloco "PENDENTE DA ONDA 1" em `.prettierignore`** — expirado e removido (§5.1).
- **`tests/core.test.ts` e `tests/unit.test.ts` fora de todo tsconfig** — os dois arquivos
  foram removidos (§2).

### A dependência `openai` ainda está no `package.json`

O projeto **não usa o SDK**: `services/providers/**` fala com a API por `fetch` nativo, e
o ESLint proíbe `import ... from 'openai'` com **erro** (`eslint.config.js:47`).
`grep -rn "from 'openai'" utils/ services/ components/ hooks/` sai vazio.

O que segura os ~200 kB no `package.json` hoje é **um fio só**, e é de teste:
`__tests__/services/openaiClient.test.ts` faz `jest.mock('openai', ...)`, e o Jest
**resolve** o caminho do módulo ao registrar o mock, antes de rodar a fábrica. Sem o
pacote, a suite quebraria com `Cannot find module 'openai'`. Por isso `jest.config.js:18`
mapeia `^openai$` para `__mocks__/openai.ts`.

Com o mapeamento no lugar, o pacote deveria ser removível:

```bash
grep -rn "from 'openai'" utils/ services/ components/ hooks/   # vazio ✓
npm uninstall openai
npm run build && npm test                                       # ambos têm de ficar verdes
```

**Isto não foi executado nesta revisão** — remover dependência é mexer no `package.json`.
Fica registrado como a última linha do pivô que ainda não foi puxada.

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
