# Estrutura do Banco de Dados (IndexedDB)

**Banco:** `InfinitumRPG_Core` · **`DB_VERSION`: 4** · **`EXPORT_VERSION`: 3** ·
**Última revisão:** 2026-08-06 (conferido contra `services/db.ts`)

O storywell.games segue o padrão **Data Mapper**: o `GameState` usado pelo React é desidratado em
múltiplas object stores do IndexedDB e remontado quando um save é carregado. Isso mantém o app
responsivo mesmo com milhares de mensagens e snapshots de grid.

---

## 1. Object Stores — **8**

| Store                   | KeyPath                     | Índices      | Conteúdo principal |
| ----------------------- | --------------------------- | ------------ | ------------------ |
| `games`                 | `id`                        | —            | Metadados: `title`, `turnCount`, `lastPlayed`, `config`, ponteiros (`playerCharacterId`, `currentLocationId`). |
| `characters`            | `id`                        | `by_game_id` | Jogador + NPCs com `stats`, `inventory: Item[]`, `avatarBase64`, `state`, `locationId`. |
| `locations`             | `id`                        | `by_game_id` | Grafo de locais, `connectedLocationIds`, descrições, `backgroundImage`. |
| `messages`              | `id`                        | `by_game_id` | Chat completo (`ChatMessage`), ordenado por timestamp e sanitizado contra duplicatas. |
| `events`                | `id`                        | `by_game_id` | `GameEvent` com `description`, `importance`, `turn`. |
| `grids`                 | `id`                        | `by_game_id` | `GridSnapshot`: localização, `atMessageNumber`, timestamp e posições (x,y) de player/NPCs. |
| **`memories`**          | `id`                        | `by_game_id` | **S5** — memória episódica (`MemoryItem`): tipo, importância, prazo, status. |
| **`locationSnapshots`** | **`['gameId','locationId']`** | `by_game_id` | **S7** — cache de cenário (`LocationSnapshot`): descrição canônica, mobília, estados, colocação de NPC, marcas do jogador. |

Os dois últimos entraram na **migração 3 → 4**. `onupgradeneeded` é escrito inteiro com
`if (!contains(...))`, é idempotente e **não move dado**: os stores novos nascem vazios e as linhas
de v3 continuam exatamente onde estavam. Um save v3 abre em v4 sem tocar em nada.

### Por que `locationSnapshots` tem chave composta

**Ids de local não são globais.** `services/ai/storyInitialization.ts` cria `loc_start` com esse
literal em **todo** jogo novo. Com `keyPath: 'locationId'`, dois jogos colidiriam na mesma linha e o
snapshot do primeiro seria sobrescrito pelo do segundo — perda de dados silenciosa. `LocationSnapshot`
já carrega `gameId` e `locationId`, então a chave composta não exigiu campo novo, e como o store
nasceu vazio não houve migração de chave a fazer.

> **Inventário estruturado:** cada registro em `characters.inventory` contém `category`, `quantity`,
> `effects`, `stackable`, etc. Os prompts e a UI usam `utils/inventory.ts` para formatar e validar.

> **`Character.relationships` está `@deprecated` desde S6** e foi substituído por `GameState.bonds`
> (`Bond`, com afeto/confiança/medo separados). O campo continua no tipo e no banco **apenas para
> migração** (`utils/migration.ts`); nenhum código novo deve ler nem escrever nele. Ele ainda não foi
> removido porque `services/ai/storyInitialization.ts`, `hooks/useGameEngine.ts` e testes o tocam.

---

## 2. Fluxo de escrita

Há **dois** pontos de escrita, e a diferença entre eles é de perda de dados.

### 2.1 `saveGame(gameState)` — o save completo

1. `useGameEngine` chama `dbService.saveGame(gameState)` ao fim do turno.
2. O serviço abre **uma** transação `readwrite` sobre as 8 stores.
3. O `GameState` é desestruturado. **Toda coleção pesada sai do `metaData`** antes de ele ir para
   `games`: `characters`, `locations`, `messages`, `events`, `gridSnapshots`, `memories` e
   `locationSnapshots`.
4. Cada personagem, local, mensagem, evento, grid, memória e snapshot recebe `gameId` e é gravado na
   sua própria store.
5. Mensagens passam por `sanitizeMessages` para remover duplicidades.
6. Em caso de erro, a transação é revertida inteira.

### 2.2 `saveGameMeta(...)` — o caminho quente

É o que roda a cada clique de UI que muda só metadado. Ele grava **apenas** a linha de `games`, e
**precisa** descartar as mesmas 7 coleções pesadas.

> **Regra de perda de dados nº 1.** Se uma coleção pesada não for descartada nos **dois** pontos, ela
> é regravada inteira dentro da linha de `games` a cada clique — inclusive as imagens em base64. É a
> classe de bug do commit `ac5ae2d`.

---

## 3. Fluxo de leitura (`loadGame`)

1. `dbService.loadGame(id)` abre transação `readonly`.
2. Os **8** requests são emitidos **de forma síncrona**, sem `await` entre eles, e só depois
   aguardados com `Promise.all`. Isso é obrigatório: uma transação IndexedDB auto-fecha quando a fila
   de requests esvazia num turno de microtask, e um `await` no meio produzia
   `TransactionInactiveError` intermitente sob carga.
3. Viram **mapa** (`Record<id, …>`): `characters`, `locations` e `locationSnapshots`.
   Continuam **array**: `messages`, `events`, `gridSnapshots` e `memories`.
4. Mensagens são ordenadas por `timestamp` e passam por `sanitizeMessages`; grids são ordenados por
   `atMessageNumber`; memórias por `turn`, com desempate por `id`.
5. **Toda coleção pesada é sobrescrita explicitamente** depois do spread de `metaData`.

> **Regra de perda de dados nº 2.** Coleção não sobrescrita depois do spread é servida pela cópia
> velha que ficou dentro da linha de `games` — inclusive a gravada por versões anteriores do app.

6. Se `sanitizeMessages` tiver removido duplicatas, o estado limpo é regravado em background.

---

## 4. Diagrama lógico

```mermaid
erDiagram
    GAMES ||--|{ CHARACTERS : contains
    GAMES ||--|{ LOCATIONS : contains
    GAMES ||--|{ MESSAGES : contains
    GAMES ||--|{ EVENTS : contains
    GAMES ||--|{ GRIDS : contains
    GAMES ||--|{ MEMORIES : contains
    GAMES ||--|{ LOCATIONSNAPSHOTS : contains

    CHARACTERS {
        string id PK
        string gameId FK
        json stats
        json inventory
    }

    GRIDS {
        string id PK
        string gameId FK
        number atMessageNumber
    }

    MEMORIES {
        string id PK
        string gameId FK
        number turn
        number importance
    }

    LOCATIONSNAPSHOTS {
        string gameId PK
        string locationId PK
        number lastVisitTurn
        number visitCount
    }
```

---

## 5. Exportação / Importação

- `dbService.exportGame(id)` produz `{ version: EXPORT_VERSION, exportedAt, game }`.
  **`EXPORT_VERSION` é 3**: a versão 2 → 3 passou a carregar `memories` e `locationSnapshots`.
- **`validateImport(exported)`** é quem checa a versão (`exported.version > EXPORT_VERSION` reprova).
- **`importGame(data)`** recebe um `ExportedGameData` **já parseado** — não um arquivo — e **não faz
  checagem de versão**. Chame `validateImport` antes.

---

## 6. Boas práticas

- **Atualize `DB_VERSION`** ao adicionar store ou mudar o shape. Escreva o `onupgradeneeded` inteiro
  com `if (!contains(...))`, para ele ser idempotente.
- **Store novo nasce vazio** sempre que possível: assim não há migração de dado a escrever.
- **Chave composta quando o id não for global.** `locationSnapshots` é o precedente.
- **Toda coleção pesada** precisa ser descartada nos dois pontos de escrita **e** sobrescrita
  explicitamente na leitura. As duas regras estão comentadas no ponto exato de `services/db.ts`.
- **Evite dados derivados** nas stores; cálculos como `healthPercent` são feitos em runtime.
- **Limpeza periódica:** campanhas longas acumulam centenas de `GridSnapshot`. Vale considerar
  política de retenção. `LocationSnapshot` **não** tem esse problema — é um por local, sobrescrito na
  saída, e não guarda imagem (`backgroundImage` continua em `Location`, ~5 KB por snapshot).
