# Especificação de Mecânicas — 7 sistemas novos

> ## ✅ IMPLEMENTADA — esta spec deixou de ser plano
>
> **Conferido em 2026-08-06.** Os sete sistemas existem em código, como função pura:
>
> | Sistema | Implementação |
> | --- | --- |
> | S1 paciência | `services/game/social.ts` |
> | S2 combate | `services/game/combat.ts` |
> | S3 dificuldade | `services/game/difficulty.ts` (adaptador em `services/ai/difficulty.ts`) |
> | S4 veto | `services/game/ruling.ts` |
> | S5 memória | `services/memory/episodicMemory.ts` |
> | S6 vínculos | `services/game/bonds.ts` |
> | S7 cenário | `services/scenes/locationSnapshot.ts` |
>
> A ordem de §8 está costurada em `hooks/turnPipeline.ts`, e a persistência de S5/S7 está
> nos stores `memories` e `locationSnapshots` do IndexedDB v4.
>
> **Este arquivo continua sendo a fonte normativa** dos números e das transições — onde ele
> contradiz o código, o código está errado. O que mudou é o tempo verbal: ler "a Onda 2 vai
> fazer X" como "X está feito".
>
> Onde o texto cita `types.ts:586-689` para os tipos congelados, as linhas de hoje são
> **762-921**; e `ActionOutcome` passou a ter **cinco** campos (`degree`, `cost?`,
> `advancedClockIds?`, `position`, `effect`), não três.

> **Status original:** especificação executável. Cada sistema aqui é implementável ao pé da letra:
> tem números, tipo TypeScript, transição de estado, texto de prompt, UI, testes falsificáveis e
> custo.
>
> **Público:** os agentes da Onda 2 (`onda2-game-systems` e `onda2-prompts-rewrite`).
>
> **Relação com `docs/rpg-design-guidelines.md`:** aquele documento é a **doutrina** (o que o Mestre
> deve fazer e por quê). Este é a **engenharia** (que campo muda, quando, com que número). Onde este
> documento cita `[GUIDELINES §X]`, a regra está lá e **não é repetida aqui** — leia lá. Onde este
> documento diz "extensão", ele acrescenta algo que as diretrizes não cobrem.
>
> **Tipos congelados que este documento OBRIGATORIAMENTE reutiliza** (`types.ts:586-689`):
> `SceneState`, `SceneKind`, `SceneStatus`, `SceneBudget`, `SceneExitReason`, `StoryClock`,
> `OutcomeDegree`, `ActionOutcome`. Nenhum tipo paralelo é criado para o que já existe.
>
> **Bibliografia:** `docs/game-mechanics-sources.md`. Tipos completos para colar:
> `docs/game-mechanics-types.ts.md`.

---

## 0. Linha de base confirmada (tudo verificado por leitura)

### 0.1 O que o motor faz hoje, por arquivo e linha

| # | Fato | Onde |
|---|---|---|
| B1 | O Mestre é instruído a fazer o NPC **esperar indefinidamente**: `"If an NPC expects an answer, narrate that they await the player's reply"`. Não existe regra oposta em lugar nenhum do prompt. | `services/ai/prompts/gameMaster.prompt.ts:672` (bloco `<player_agency>`, 667-679) |
| B2 | O gerador de opções **exige** uma opção de diálogo em **todo** turno: `"- At least 1 dialogue option"`. | `services/ai/prompts/actionOptions.prompt.ts:350` (bloco 349-353) |
| B3 | O Mestre é incentivado a reabrir a cena: `"Introduce new characters naturally when the player visits new places"`. | `services/ai/prompts/gameMaster.prompt.ts:626-631` |
| B4 | O analisador de contexto é instruído a ser conservador (`"Be conservative - trivial events should NOT trigger updates"`, reforçado em `:372`), então uma cena de conversa não atualiza nada. | `services/ai/prompts/heavyContext.prompt.ts:322` e `:372` |
| B5 | `Character.state` tem `'talking'` e `'fighting'` no enum e **nenhum código volta para `'idle'`**. O enum existe no tipo e no schema; a transição não existe. | `types.ts:101`; schema em `gameMaster.prompt.ts:849` |
| B6 | Resolução binária: `fateInstruction` só é montado quando `fateResult.type !== 'neutral'`; o ramo bom **proíbe** meio-termo (`"no partial success wording"`) e o ramo ruim manda falha catastrófica. | `gameMaster.prompt.ts:454` (guarda), `:456-469` (bom, `:463` a proibição), `:471-483` (ruim) |
| B7 | O sorteio colapsa em 3 estados; **`neutral` não gera instrução alguma**, e neutro é a maioria dos turnos (`goodChance + badChance ≤ 80`, tipicamente ~40). | `services/ai/openaiClient.ts:1603-1626` (`rollFate`); teto em `actionOptions.prompt.ts:315-316` |
| B8 | `turnCount` é injetado no prompt e **nunca usado como relógio**. | injeção em `gameMaster.prompt.ts:523`; incremento em `hooks/useGameEngine.ts:1121` |
| B9 | O histórico enviado ao Mestre é `JSON.stringify` das **últimas 100 mensagens inteiras**, com `id`, `gameId`, `timestamp`, `pageNumber`, `senderId`, `type`, `voiceTone` em volta de cada `text`. | `services/ai/openaiClient.ts:1094`; janela em `services/ai/prompts/helpers.ts:31-42` (`DEFAULT_RECENT_MESSAGES = 100`) |
| B10 | O mesmo bloco de 100 mensagens é puxado outras duas vezes por turno. | `actionOptions.prompt.ts:168` e `:298`; `customActionAnalysis.prompt.ts:104-105` e `:159` |
| B11 | `known_characters` e `known_locations` são listas **completas**, sem poda, montadas de `Object.values` do estado inteiro. | `gameMaster.prompt.ts:497-512`, injetadas em `:536-544` |
| B12 | Criatividade é punida: `"Over-complicated: higher badChance (more failure points)"`, e `"Impossible/absurd"` vira `goodChance 5-15 / badChance 40-50` — o impossível é **sorteado**, não recusado. | `customActionAnalysis.prompt.ts:190` e `:174-179` |
| B13 | **Não existe veto.** Toda ação livre é precificada e executada; `handleSendMessage` incrementa `turnCount` incondicionalmente. | `hooks/useGameEngine.ts:1042-1121` (o incremento em `:1121`) |
| B14 | `Character.relationships` (`Record<string, number>`, 0-100) é **escrito e nunca lido**: entra por init e pelo Mestre, e não aparece em nenhum prompt nem na UI. `charactersContext` (o que o Mestre vê de cada NPC) tem `id, name, state, description, stats, inventory` — sem relacionamento. | tipo em `types.ts:100`; escrita em `services/ai/storyInitialization.ts:509,526`, `useGameEngine.ts:1144,1159-1161`, schema em `gameMaster.prompt.ts:927-937`; ausência em `gameMaster.prompt.ts:488-495` |
| B15 | O Mestre pode devolver **quantas mensagens quiser**: o array `messages` do schema não tem `maxItems`. | `gameMaster.prompt.ts:788-875` |
| B16 | Imagem de fundo do local **já é cacheada** (`if (currentLocation.backgroundImage) return;`). O que **não** é cacheado é o resto da cena. | `hooks/useGameEngine.ts:404` (guarda), `:415` (geração) |
| B17 | Ao voltar a um local, o grid é **reconstruído do zero** com uma sala vazia, porque o último snapshot pertence a outro `locationId`. | `hooks/useGameEngine.ts:1330-1339`, com `createInitialGridSnapshot` em `:1336` |
| B18 | Persistência: IndexedDB cru, `DB_VERSION = 3`, 6 stores (`games`, `characters`, `locations`, `messages`, `events`, `grids`). Store novo exige bump de versão e novo ramo em `onupgradeneeded`. | `services/db.ts:6`, `:18-25`, `:41-67` |
| B19 | O grid é instruído a encher a tela: `"An EMPTY or SPARSE map is a FAILURE."` | `services/ai/prompts/gridUpdate.prompt.ts:118` |

### 0.2 Orçamento de chamadas de LLM por turno, hoje

| # | Chamada | Onde |
|---|---|---|
| 1 | `classifyAndProcessPlayerInput` | `useGameEngine.ts:1059` |
| 2 | `generateGameTurn` (o Mestre) | `useGameEngine.ts:1116` |
| 3 | `updateHeavyContext` | `useGameEngine.ts:1291` |
| 4 | `updateGridPositions` | `useGameEngine.ts:1346` |
| 5 | `generateActionOptions` | `components/ActionInput/ActionInput.tsx:92` |
| (6) | `analyzeCustomAction` — só quando o jogador digita | `components/ActionInput/ActionInput.tsx:142` |

**Base: 5 chamadas por turno com opção clicada, 6 com ação digitada** (+ imagens de avatar/fundo,
fora do caminho crítico).

> A numeração acima é um **inventário dos 6 pontos de chamada**, não a ordem cronológica. A ordem
> real de execução — que importa para a regra "recusa não consome turno" de S4 — está em **§8**, e
> nela a **(6)** vem **primeiro**: `analyzeCustomAction` roda em `ActionInput.tsx:142`, antes de
> `onSendMessage`, e portanto antes de `classifyAndProcessPlayerInput` (`useGameEngine.ts:1059`),
> que mora dentro de `handleSendMessage` (`:1042`).

> **Restrição de projeto que atravessa os 7 sistemas:** *nenhum sistema desta spec adiciona uma
> chamada de LLM.* Tudo anda de carona nas 6 chamadas acima. Dois dos sistemas **removem** chamadas.
> Um sistema que exigisse uma 7ª chamada foi descartado por essa razão (ver S6, "quem calcula os
> deltas").

### 0.3 A realimentação positiva do diálogo eterno, fechada

B1 manda o NPC esperar → B2 garante que sempre haja uma opção de falar → B3 permite trazer alguém
novo para a conversa → B4 impede que a missão avance no `heavyContext` → o Mestre do turno seguinte
recebe o mesmo estado congelado e nenhum sinal de estagnação → volta ao B1. **Nenhum dos quatro é
suficiente sozinho; nenhum dos quatro pode ficar de pé.** S1 quebra B1, S3 quebra B2, S1+S7 quebram
B3, S5 quebra B4.

### 0.4 Reconciliação com `docs/rpg-design-guidelines.md`

As diretrizes de RPG e esta spec são coladas juntas pelo mesmo commit PREP da Onda 2. Quatro pontos
se tocam e **precisam ser implementados uma única vez**, do jeito descrito aqui. Onde houver dúvida,
a doutrina é de lá; a aritmética é daqui.

| # | Ponto de contato | Resolução |
|---|---|---|
| **R1** | `[GUIDELINES §4.1]` dá **1 relógio de paciência por NPC que fala**, fora do teto de 3 relógios dramáticos, e delega explicitamente a "bateria social por personagem" a este documento. | **É exatamente S1.** A bateria (`NpcSocialState.patience`, 2..10) é a fonte de verdade persistente; o `StoryClock` de 4 segmentos é a **projeção por cena** dela. Fórmula em S1.2. |
| **R2** | `[GUIDELINES §4.5]` unificou a visibilidade em **25% sem exceção**: `filled >= ceil(segments × 0.25)`; com 4 segmentos, a paciência aparece **no primeiro segmento gasto**. | **S1 alinha, sem divergir — e o alinhamento é aritmético, não retórico.** A fórmula de `filled` em S1.2 é escrita com as pontas fixas (`spent === 0 → 0`, `patience <= 0 → 4`) justamente para que `filled >= 1` no primeiro ponto gasto **para todo `patienceMax` de 2 a 10**; a tabela de conferência de S1.2 mostra as 6 larguras de bateria. Antes do primeiro gasto `filled === 0` e nada aparece, o que preserva a intenção original de não transformar a conversa em gestão de recurso. Uma interpolação linear ingênua **falharia** aqui (com `patienceMax = 10` o medidor só apareceria no 3º gasto) — por isso a fórmula não é linear. |
| **R3** | `[GUIDELINES §11.12.1]` acrescenta `SceneState.npcWant?` e `SceneState.npcPatienceClockId?` (**singulares**), porque os fragmentos de prompt §11.4/§11.5 interpolam um NPC. | **Os dois campos ficam como estão** e passam a significar "o interlocutor principal da cena". A verdade por NPC mora em `NpcSocialState.want` e `NpcSocialState.patienceClockId` — tipos desta spec, sem colisão de nome. O motor projeta o principal nos campos de `SceneState` ao abrir a cena. |
| **R4** | `[GUIDELINES §11.12.2]` mantém `goodChance`/`badChance` como campos **obrigatórios de saída do modelo** em `actionOptionsSchema`, e acrescenta `intent`, `risks`, `costs`. S3 tira os dois números do modelo e os deriva do degrau. | **Conflito real, resolvido a favor de S3.** O modelo devolve `intent`, `risks`, `costs`, `rung`, `reason`, `statKey`, `goodHint`, `badHint`. O **motor** grava `goodChance`/`badChance` no mesmo objeto a partir da tabela de degraus de S3.2, **antes** de qualquer consumidor ler. A conversão de `[GUIDELINES §3.2]` (chances → 6 graus) continua idêntica: ela só passa a receber `b` e `g` de uma tabela calibrada em vez de um palpite do modelo. Detalhe em S3.5. |

**E um fato operacional que atravessa toda esta spec:** nenhum JSON Schema é imposto de verdade
neste projeto — `utils/ai.ts:177` envia apenas `response_format: { type: 'json_object' }`, e o campo
`jsonSchema` declarado em `services/providers/contracts.ts:62` **nunca é preenchido**. Portanto todo
teto desta spec (`maxItems: 2` de memórias, `maxItems: 4` de `bondEvents`, `maxItems: 3` de
`socialUpdates`, os 3 pontos de `driftFact`) é **garantia do motor, não do schema**: truncar no
pós-processamento, nunca confiar no que o modelo devolveu.


---

## S1 — Orçamento de conversa POR PERSONAGEM

### S1.1 O problema em uma frase

`gameMaster.prompt.ts:672` manda o NPC **aguardar a resposta do jogador** e nenhuma linha do
projeto jamais faz um NPC decidir que já falou demais — a disposição de conversar é infinita porque
não é modelada.

### S1.2 A mecânica

O recurso é **paciência**, individual e persistente, morando no personagem e não na cena. O termo e
a ordem de grandeza vêm da doutrina de encontro social do Angry GM, que trata **Patience** como uma
estatística de NPC à parte do que ele sente: *"Narratively, Patience determines when a non-player
character is done with the players' characters' bullshit."* A linha de base é dele e é explícita:
*"For moderate difficulty, assume an NPC is patient enough to put up with a half-dozen social actions
before they shut down"* — **≈6 ações sociais**. Ver fontes §F1.

#### Valor inicial

```
patienceMax = clamp( BASE_BY_ROLE[role] + affectionBonus + trustBonus , 2 , 10 )
patience    = patienceMax   // SOMENTE na primeira vez que este NPC entra em cena na campanha
```

> **Reengajar NÃO restaura — este é o invariante central de S1.** Quem já gastou paciência volta com
> o que a **regeneração por ausência** tiver devolvido, e nada mais:
> `patience = min(patienceMax, patience + floor((turnCount − lastInteractionTurn) / 3))`.
> Fechar e reabrir a cena no mesmo turno devolve **zero**. Se reabrir devolvesse a bateria cheia, o
> jogador zeraria o NPC, sairia, voltaria e teria um NPC novo — que é exatamente o diálogo eterno que
> S1 existe para matar. Falsificado por **T1.4** e **T1.5**; registrado em **§8**.

`BASE_BY_ROLE` — o papel do NPC **na cena**, não sua profissão:

| `SocialRole` | base | por quê |
|---|---|---|
| `confidant` — família, amante, aliado jurado | **8** | quem te ama aguenta você |
| `patron` — quem te dá missão, empregador | **6** | precisa que você entenda |
| `merchant` | **5** | tempo é dinheiro, mas dinheiro é conversa |
| `bystander` — transeunte, cliente, curioso | **4** | a linha de base do Angry GM |
| `gatekeeper` — guarda, porteiro, secretário | **3** | o trabalho dele é encerrar conversas |
| `rival` | **3** | te ouve só para medir você |
| `hostile` | **2** | uma frase e um aviso |

`affectionBonus` e `trustBonus` vêm de S6 (faixa, não número cru):

| faixa de `affection` | `affectionBonus` | faixa de `trust` | `trustBonus` |
|---|---|---|---|
| `devoted` (≥ +60) | +3 | `unconditional` (≥ +60) | +1 |
| `loyal` (+25..+59) | +2 | `confiding` (+25..+59) | +1 |
| `warm` (+8..+24) | +1 | outras | 0 |
| `neutral` (−7..+7) | 0 | `suspicious` (−59..−25) | −1 |
| `wary` (−24..−8) | −1 | `betrayed` (≤ −60) | −1 |
| `hostile` (−59..−25) | −2 | | |
| `nemesis` (≤ −60) | — | | |

`nemesis` não recebe bônus: ele **não abre cena de diálogo** (S6, tabela de portões).

#### A projeção no `StoryClock` de paciência

`[GUIDELINES §4.1]` cria **um relógio de paciência de 4 segmentos por NPC que fala**, fora do teto de
3 relógios dramáticos, e `[GUIDELINES §4.2]` fixa os 4 segmentos para que ele estoure dentro do
`hardLimit` de 6 de uma cena de diálogo. Esta spec **não muda esses números** — ela explica de onde
o `filled` vem.

> **A bateria é a fonte de verdade; o relógio é a projeção dela na cena.**

```
ao abrir a cena, para cada NPC no palco:
    clock = { id, name: "<Nome> se cansa", segments: 4, hidden: true,
              createdTurn: turnCount, payoff: "<Nome> encerra a conversa e vai embora" }
    npcSocial[id].patienceClockId = clock.id

sempre que a paciência muda:
    spent        = patienceMax - patience
    clock.filled = spent <= 0     ? 0
                 : patience <= 0  ? 4
                 : clamp( ceil( 3 * spent / patienceMax ), 1, 3 )
    clock.hidden = clock.filled < ceil(4 * 0.25)      // = 1, regra unificada de [GUIDELINES §4.5]
```

A fórmula é escrita com os dois extremos **explícitos** de propósito. Uma interpolação linear pura
(`4 − ceil(4 × patience / patienceMax)`) falha nas duas pontas ao mesmo tempo: com `patienceMax = 5`
ela dá `filled = 0` depois do **primeiro** gasto, e com `patienceMax = 10` só chega a 1 no
**terceiro** — quebrando a regra dos 25%. Já `ceil(4 × spent / patienceMax)` conserta a ponta de
baixo mas enche o relógio cedo demais (`filled = 4` com `patience = 2` ainda vivo), quebrando o
predicado único. Fixando as duas pontas e interpolando só o miolo em 1..3, os dois valem.

Tabela de conferência, `filled` a cada ponto gasto (`patience` indo de `patienceMax` a 0):

| `patienceMax` | `filled` a cada gasto | 1º gasto revela? | `filled === 4` ⟺ `patience === 0`? |
|---|---|---|---|
| 2 | 0 · 2 · 4 | sim | sim |
| 3 | 0 · 1 · 2 · 4 | sim | sim |
| 4 | 0 · 1 · 2 · 3 · 4 | sim | sim |
| 5 | 0 · 1 · 2 · 2 · 3 · 4 | sim | sim |
| 6 | 0 · 1 · 1 · 2 · 2 · 3 · 4 | sim | sim |
| 10 | 0 · 1 · 1 · 1 · 2 · 2 · 2 · 3 · 3 · 3 · 4 | sim | sim |

A conta de uma linha da tabela, para conferir: `patienceMax = 6`, `patience = 5` ⇒ `spent = 1` ⇒
`ceil(3 × 1 / 6) = ceil(0.5) = 1`. E `patienceMax = 10`, `patience = 3` ⇒ `spent = 7` ⇒
`ceil(3 × 7 / 10) = ceil(2.1) = 3`.

Consequências, todas desejadas:

- um NPC com bateria cheia abre a cena com `filled === 0` — **nada aparece**, porque ainda não se
  gastou nada;
- o **primeiro** ponto gasto já leva `filled` a ≥ 1 e o relógio **fica visível para todo
  `patienceMax` de 2 a 10**, exatamente como manda a regra dos 25% sem exceção (coluna 3 da tabela
  acima);
- `patienceMax` (2..10) continua importando: um `gatekeeper` de base 3 enche o mesmo relógio de 4
  segmentos em 3 perguntas; um `confidant` de base 8 leva 8. O temperamento muda a **taxa**, não a
  escala;
- `filled >= 4` ⟺ `patience <= 0` ⟺ `status === 'leaving'`. Um único predicado, duas leituras;
- ao fechar a cena o **relógio é descartado** (`[GUIDELINES §4.1]`: ele sai de cena com o NPC), e a
  **bateria persiste** (S1.8). É por isso que reabrir a conversa não devolve paciência.

#### O que GASTA paciência

Custo aplicado **por turno**, ao NPC endereçado. O Mestre devolve `addressedNpcIds` e um
`socialMove` por NPC (schema em S1.5); o **motor** aplica a tabela. O modelo classifica, o motor
conta — a separação de poderes de `[GUIDELINES Regra zero]`.

| `SocialMove` | custo | racional |
|---|---|---|
| `repeat_refused` — repetir um pedido que este NPC já recusou nesta cena | **3** | o custo mais alto do jogo: insistir é o que produz conversa infinita |
| `repeat_topic` — assunto já coberto (`topicsCovered` bate) | **2** | perguntar de novo o que já foi respondido |
| `hostile_move` — insulto, ameaça, acusação | **2** | + deltas de S6 |
| `new_question` — pergunta nova, sondagem | **1** | o custo normal da conversa |
| `stall` — o jogador gastou o turno em outra coisa com uma exigência aberta deste NPC | **1** | silêncio é uma escolha |
| `address_other` — falou com outro NPC presente | **0** | não é com ele |
| `concede` — entregou/ofereceu algo que atende o `want` do NPC | **0** e **+1 de volta** | ceder compra tempo |

Se o Mestre não classificar, o motor assume `new_question` (custo 1). Falha segura: a paciência
sempre desce.

##### O piso do aviso — nenhum movimento pula o turno de `impatient`

`repeat_refused` custa **3**, e `gatekeeper` e `rival` têm `patienceMax = 3`. Sem piso, um único
`repeat_refused` levaria `3 → 0`: o NPC pularia `impatient` (`patience <= 2`) inteiro, a instrução
obrigatória *"impatient: you MUST show ONE physical tell"* **nunca dispararia**, e o NPC-obstáculo da
cena sumiria sem aviso na segunda fala do jogador. O piso:

```
custoEfetivo = (patience >= 3)
             ? min( custo, patience - 1 )     // deixa no mínimo 1 -> status 'impatient'
             : custo                          // já está em impatient; agora pode zerar
```

O excedente aparado é **descartado**, não acumulado. O objetivo é garantir o turno de aviso, não
punir duas vezes pelo mesmo movimento — e um `repeat_refused` repetido no turno seguinte já encontra
`patience < 3` e cobra o preço cheio.

Contas de conferência:

| NPC | `patienceMax` | movimento | antes → depois | status resultante |
|---|---|---|---|---|
| `gatekeeper` / `rival` | 3 | `repeat_refused` (3) | `3 → 1` (`min(3, 3−1) = 2`) | `impatient` — o sinal físico dispara |
| o mesmo, turno seguinte | 3 | `repeat_refused` (3) | `1 → 0` (`patience < 3`, custo cheio) | `leaving` — sai no turno seguinte ao aviso |
| `hostile` | 2 | `repeat_refused` (3) | `2 → 0` | já abria a cena em `impatient` (2 ≤ 2): o aviso já foi dado no 1º turno |
| `bystander` | 4 | `repeat_refused` (3) | `4 → 1` (`min(3, 4−1) = 3`) | `impatient` |
| `bystander` | 4 | `new_question` (1) | `4 → 3` (`min(1, 3) = 1`) | `engaged` — o piso não morde custos pequenos |

O piso só age quando o custo alcançaria ou passaria a paciência restante e o NPC ainda estava em
`engaged`. T1.1 e T1.2 continuam valendo sem alteração.

#### O que RECUPERA paciência

| evento | recuperação | teto |
|---|---|---|
| `concede` (acima) | +1 | `patienceMax` |
| assunto bate em `interests[]` do NPC | +1, **uma vez por assunto por cena** | `patienceMax` |
| presente ou pagamento aceito | +2 | `patienceMax` |
| ausência: NPC fora de cena | `+1 a cada 3 turnos` | `patienceMax` |
| a faixa de `affection` muda (S6) | recalcula `patienceMax` e **aplica a diferença**, para cima ou para baixo | `patienceMax` |

A regeneração por ausência é **preguiçosa**: calculada quando o NPC volta ao palco, com
`patience = min(patienceMax, patience + floor((turnCount - lastInteractionTurn) / 3))`. Não existe
temporizador em segundo plano.

**Mudança de faixa acrescenta a diferença; nunca restaura.** Quando S6 recalcula `patienceMax`:

```
patience = clamp( patience + (patienceMaxNovo - patienceMaxAntigo), 0, patienceMaxNovo )
```

Ex.: NPC em `neutral` com `patienceMax 4` e `patience 1`; um presente o leva a `warm` (+1 de bônus)
⇒ `patienceMax 5`, `patience 2`. Ele ganha o degrau novo, **não** uma bateria cheia. Restaurar ao
novo máximo abriria a mesma porta que D1 fecha — bastaria dar um presente para zerar o custo de todas
as perguntas anteriores. Vale nos dois sentidos: cair de faixa tira um ponto e o `clamp` cuida do
resto. Registrado igual em S1.4, em S6.2 (portão de paciência) e em S6.4.

#### O que acontece ao zerar — duas saídas, não uma

Zerar a paciência significa **"a conversa acabou"**, e isso não é a mesma coisa que **"a pessoa foi
embora"**. Os dois papéis definidos por um **posto físico** — `gatekeeper` (o trabalho dele é ficar
naquela porta) e `merchant` (a loja é dele) — não podem abandonar o posto porque o jogador perguntou
três vezes. O guarda que sai da porta destrava o obstáculo da cena como prêmio por insistência; o
mercador que some leva a loja junto. Por isso o motor escolhe **entre dois destinos**:

```
se role ∈ {gatekeeper, merchant}  OU  o NPC é o ocupante declarado deste local
    -> status = 'silent'
       state = 'idle' ; PERMANECE em participantIds e no grid ; whereNext NÃO é exigido
senão
    -> status = 'withdrawn'
       state = 'idle' ; sai de participantIds ; whereNext OBRIGATÓRIO
```

**`withdrawn` — ele foi embora.** As três formas de saída já estão definidas em `[GUIDELINES §5.2]`
(CONSEGUIU / DESISTIU / FOI CHAMADO) — **não são redefinidas aqui**. A extensão desta spec é que **o
motor escolhe qual**, não o modelo:

```
se wantProgress >= 1                                   -> CONSEGUIU   (exitReason: 'objective_met')
senão se affection <= -15 ou houve 'repeat_refused'    -> DESISTIU    (exitReason: 'objective_failed')
senão                                                   -> FOI CHAMADO (exitReason: 'escalated')
```

E a saída só é aceita pelo motor se contiver **as duas coisas que a tornam memorável**:

1. **O que ele leva embora** — um fato, um objeto, uma mágoa. Nomeado.
2. **`whereNext`** — onde ele pode ser encontrado de novo, em ≤ 8 palavras. Gravado em
   `NpcSocialState.whereNext` e usado por S7 (o local sabe que ele foi para lá) e por S5 (vira
   memória `refusal` ou `bargain` conforme o caso).

Sem `whereNext`, o motor rejeita a saída e reemite com `SCENE PRESSURE: forced_exit`. Um NPC que
some sem endereço é um fio narrativo perdido.

**`silent` — ele fica, e para de falar.** Uma frase de encerramento **no posto** ("o guarda volta os
olhos para a rua e não os traz de volta"), e depois só gesto. Exigências:

1. **O que ele leva embora** continua obrigatório — só que aqui ele não leva a lugar nenhum: vira
   `Bond.note` (S6) e, se couber, memória `refusal` (S5).
2. **`whereNext` é dispensado** — ele está bem ali. Exigi-lo era o defeito: pedia endereço de quem
   não foi a lugar nenhum.
3. O NPC continua **no grid e em `participantIds`**, e S7 **nunca** o remove do local (a tabela de
   deriva de S7.2 só remove `withdrawn`). O guarda continua guardando a porta; o obstáculo da cena
   continua de pé.
4. Sair de `silent` usa a **mesma** regra de `withdrawn` (S1.4): regen por ausência ≥ 2 e
   `affection > −60`. Insistir não reabre; voltar depois, sim.

`refusing` (nemesis) já era o caso "está aqui e não fala com você" por causa do ódio; `silent` é o
mesmo comportamento por causa do cansaço. Os dois coexistem sem colisão porque a causa é diferente e
a saída também.

### S1.3 O tipo TypeScript

```ts
export type SocialRole =
  | 'confidant' | 'patron' | 'merchant' | 'bystander'
  | 'gatekeeper' | 'rival' | 'hostile';

export type SocialStanceStatus =
  | 'engaged'    // conversa normal
  | 'impatient'  // patience <= 2: o Mestre DEVE mostrar o sinal
  | 'leaving'    // patience <= 0: o Mestre DEVE escrever a saída NESTE turno
  | 'silent'     // encerrou a conversa e FICOU no posto (gatekeeper/merchant); state = 'idle'
  | 'withdrawn'  // saiu do local; fora de participantIds; state = 'idle'
  | 'refusing';  // affection <= -60: não abre cena de diálogo

export type SocialMove =
  | 'repeat_refused' | 'repeat_topic' | 'hostile_move'
  | 'new_question' | 'stall' | 'address_other' | 'concede';

/** Disposição de conversa de UM NPC. Persiste entre cenas; é do personagem, não da cena. */
export interface NpcSocialState {
  characterId: string;
  role: SocialRole;
  /** 0..patienceMax. Decrementado SOMENTE pelo motor. */
  patience: number;
  patienceMax: number;
  status: SocialStanceStatus;
  /** O que ESTE NPC quer da conversa. Obrigatório e concreto. [GUIDELINES §5.1] */
  want: string;
  /** 0 = nada, 1 = parcial, 2 = satisfeito. */
  wantProgress: 0 | 1 | 2;
  /** 1 a 3 assuntos que RECUPERAM paciência. */
  interests: string[];
  /** Chaves de assunto já gastas nesta cena. Zerado ao abrir cena nova. */
  topicsCovered: string[];
  /** Pedidos que ele já recusou nesta cena. Repetir custa 3. */
  refusedDemands: string[];
  lastInteractionTurn: number;
  /**
   * Onde encontrá-lo depois que sair. ≤ 8 palavras.
   * Obrigatório em 'withdrawn'; DISPENSADO em 'silent' (ele não saiu do lugar).
   */
  whereNext?: string;
  /**
   * Id do StoryClock de 4 segmentos que projeta esta bateria na cena corrente.
   * Criado ao abrir a cena, descartado ao fechá-la. [GUIDELINES §4.1]
   */
  patienceClockId?: string;
}
```

Onde mora: **`GameState.npcSocial?: Record<string, NpcSocialState>`** (aditivo; chave =
`characterId`). Vai junto do `metaData` leve da store `games` (`db.ts:97-99`) — são poucos bytes por
NPC, não precisa de store nova.

### S1.4 A transição de estado

```
                    patience <= 2
    engaged  ─────────────────────────►  impatient
       ▲                                     │
       │ patience >= 3                       │ patience <= 0  (piso: nunca no mesmo movimento)
       └─────────────────────────────────────┤
                                             ▼
                                          leaving
                                             │ motor, no turno seguinte; state='idle'
                            ┌────────────────┴────────────────┐
        role ∈ {gatekeeper, │                                 │ demais papéis:
        merchant} ou dono   │                                 │ sai de participantIds,
        do local: FICA      ▼                                 ▼ whereNext OBRIGATÓRIO
                         silent                            withdrawn
                            │            │                    │            │
      regen >= 2 e affection > -60       │  affection <= -60  │            │
                            │            └────────┬───────────┘            │
                            └──────► engaged ◄─────────────── regen >= 2 e affection > -60
                                                  ▼
                                              refusing
```

Ler a bifurcação: `leaving` é o **último turno de fala**; o destino no turno seguinte é `silent`
(ficou) ou `withdrawn` (foi embora), e os dois voltam a `engaged` pela **mesma** regra de regeneração.
`refusing` é alcançável dos dois quando `affection <= -60`.

| Quem altera | Quando | Evento |
|---|---|---|
| motor | após `generateGameTurn` retornar | aplica a tabela de custo (com o **piso do aviso**) sobre `socialMoves[]` |
| motor | mesmo instante | recalcula `status` pelos limiares acima |
| motor | ao zerar | escolhe `silent` ou `withdrawn` pelo papel/posto |
| motor | ao abrir cena | zera `topicsCovered` e `refusedDemands`; aplica regen por ausência — **depois** da deriva de S7 (§8) |
| motor | ao fechar cena | **não** restaura paciência (S1.8, T1.5, §8) |
| modelo | dentro do turno | classifica `socialMove`, declara `want`, `interests`, `whereNext` |
| S6 | ao mudar faixa de `affection` | recalcula `patienceMax` e **aplica a diferença** (`patience += ΔpatienceMax`, com clamp) — nunca restaura |

**A instrução B1 (`gameMaster.prompt.ts:672`) é revogada.** A regra de espera correta já está em
`[GUIDELINES §5.3]`.

### S1.5 O que vai no prompt

Bloco novo, injetado em `buildGameMasterPrompt` logo depois de `<characters_present>`. Um bloco por
NPC no palco.

```
<npc_patience>
# Every NPC Has a Limit

Each NPC on stage has a PATIENCE budget. It is spent by the engine, not by you. You never
compute it and you never mention it out loud. You OBEY the status you are given.

| NPC | want | patience | status | interests |
|-----|------|----------|--------|-----------|
${npcPatienceRows}

## What each status obliges you to do THIS TURN

- engaged   : play normally. You MAY open a sub-topic.
- impatient : you MUST show ONE physical tell that this NPC is running out — they look at the
              door, they pick up their bag, their answers get shorter. You MAY NOT open a new
              sub-topic. You MAY NOT introduce a new character.
- leaving   : this NPC ENDS THE CONVERSATION THIS TURN. At most 2 sentences. It MUST name what
              they take with them — a fact, an object, a grudge. If the engine also gave you a
              whereNext slot, name where the player can find them again: nobody who WALKS OUT
              vanishes without an address. If it did not, they are staying put — close the
              conversation where they stand, at their post.
- silent    : this NPC is STILL HERE and will not talk. They are at their post — the door, the
              counter — and they stay there. One gesture or one refusal, then nothing. You MAY
              NOT give them dialogue, and you MAY NOT walk them out of the room.
- withdrawn : this NPC is NOT on stage. Do not give them a line. Do not bring them back.
- refusing  : this NPC will not hold a conversation. One sentence of refusal, then silence.

## Classify the player's move toward each NPC they addressed

Return one socialMove per addressed NPC. Be honest: the engine counts, you only label.
- repeat_refused : they asked again for something this NPC already refused in this scene
- repeat_topic   : the topic is already in topicsCovered
- hostile_move   : insult, threat, accusation
- new_question   : a new question or probe
- concede        : the player gave or offered something that serves this NPC's want
- address_other  : the line was aimed at a different NPC
- stall          : the player did something else while this NPC was waiting on an answer

## Topic keys
Return topicKey as 2-3 lowercase words naming the SUBJECT, not the phrasing.
"ask about his brother" and "bring up the brother again" are BOTH `brother`.
</npc_patience>
```

Adição ao `gmResponseSchema` (`gameMaster.prompt.ts:788-962`), dentro de `properties`:

```json
"socialUpdates": {
  "type": "array",
  "description": "One entry per NPC the player addressed this turn. Omit NPCs not addressed.",
  "items": {
    "type": "object",
    "properties": {
      "characterId": { "type": "string" },
      "socialMove": {
        "type": "string",
        "enum": ["repeat_refused","repeat_topic","hostile_move","new_question","stall","address_other","concede"]
      },
      "topicKey": { "type": "string", "description": "2-3 lowercase words naming the subject." },
      "wantProgress": { "type": "number", "enum": [0,1,2] },
      "whereNext": { "type": "string", "description": "REQUIRED when this NPC WALKS OUT of the location. Omit when they are staying at their post — the engine tells you which. Max 8 words." }
    },
    "required": ["characterId","socialMove"]
  },
  "maxItems": 3
}
```

### S1.6 Como aparece para o jogador

- **Revelação: a regra dos 25%, sem exceção** — `[GUIDELINES §4.5]`. O relógio de paciência tem 4
  segmentos, logo `ceil(4 × 0.25) === 1`: ele aparece **assim que o primeiro ponto é gasto**.
  Enquanto ninguém gastou nada, `filled === 0` e **nada é mostrado** — o que preserva a intenção de
  não transformar a conversa num jogo de gerenciar recurso, sem precisar de exceção nenhuma.
- O medidor é o mesmo componente de `StoryClock` usado pelos relógios dramáticos: 4 pontinhos ao pé
  do chip do NPC. Uma leitura só para o jogador aprender.
- **`impatient`**: o chip do avatar do NPC ganha uma borda âmbar pulsando devagar (2 s), e um rótulo
  de 1 palavra abaixo do nome — *"impaciente"*. O texto do Mestre já traz o sinal físico; a UI só
  confirma.
- **`leaving`**: a borda vira vermelha por um turno. Se o destino for `withdrawn`, o chip desliza
  para fora da fileira de presentes com o `whereNext` como tooltip; se for `silent`, ele **fica no
  lugar** e só perde a cor.
- **`silent`**: o chip **permanece** na fileira de presentes, dessaturado, com um rótulo de 1 palavra
  — *"calado"*. Sem `whereNext`, porque ele não foi a lugar nenhum. É a leitura que o jogador
  precisa: *o guarda continua na porta, e a porta continua fechada*.
- **`withdrawn`**: o NPC sai da fileira de presentes e entra numa lista secundária "por perto" no
  painel de personagens, com o `whereNext` visível. Ele não desapareceu do jogo.
- **`refusing`**: chip cinza com cadeado; tocar mostra a `note` do vínculo (S6).
- **Nunca um número.** O jogador lê o estado, não o saldo.

### S1.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T1.1 | NPC `bystander` (base 4), `affection` neutro. O jogador faz 4 `new_question` seguidas. | Ao 4º turno `patience === 0` e `status === 'leaving'`; a resposta do Mestre contém `whereNext`. Se o NPC continuar respondendo no 5º turno, falhou. |
| T1.2 | Mesmo NPC. O jogador pergunta a mesma coisa 2 vezes (mesmo `topicKey`). | O 2º custa 2, não 1. `patience` cai de 4 → 3 → 1. |
| T1.3 | NPC pede X; o jogador entrega X (`concede`). | `patience` **sobe** 1 (limitado a `patienceMax`), `wantProgress` vira ≥1, e a saída eventual é CONSEGUIU, não DESISTIU. |
| T1.4 | NPC sai (`withdrawn`) no turno 10. O jogador volta a procurá-lo no turno 22. | `patience === min(patienceMax, 0 + floor(12/3)) === 4` (ou `patienceMax` se menor). Ele conversa de novo. Se voltar com paciência cheia, a regen está errada. |
| T1.5 | `SceneBudget.hardLimit` (6, diálogo) estoura no turno 6 com o NPC ainda em `patience === 3`. | Cena fecha com `budget_exhausted`; `NpcSocialState.patience` continua **3** na próxima cena. Se voltar a `patienceMax`, o jogador pode resetar o NPC reabrindo a cena — bug. |
| T1.6 | `gatekeeper` (base 3, `patience === 3`, `engaged`). O jogador repete um pedido já recusado (`repeat_refused`, custo 3). | `patience === 1` (piso: `min(3, 3−1) = 2`) e `status === 'impatient'` — o Mestre **mostra o sinal físico neste turno**. Se `patience` for a 0 e o NPC sair sem aviso, o piso não foi aplicado. No turno seguinte, o mesmo movimento leva `1 → 0` (custo cheio). |
| T1.7 | O mesmo `gatekeeper` chega a `patience === 0` **dentro** do posto dele. | `status === 'silent'`, **não** `'withdrawn'`; ele continua em `participantIds` e no grid; `whereNext` **não** é exigido; e S7 nunca o remove do local. Se o guarda sair da porta, os dois destinos foram confundidos. |
| T1.8 | NPC com `patience === 1` e `patienceMax === 4` recebe um presente que sobe `affection` de `neutral` para `warm`. | `patienceMax === 5` e `patience === 2` (`1 + (5−4)`). Se `patience` virar 5, a mudança de faixa virou um segundo caminho de reset — o mesmo bug que T1.5 falsifica. |

### S1.8 Quem vence: paciência × `SceneBudget`

`SceneBudget` (`types.ts:623-630`) é da **cena**; paciência é do **personagem**. Eles não competem
pelo mesmo recurso, então a regra é de precedência e não de exclusão:

| Situação | Quem vence | Consequência exata |
|---|---|---|
| `patience <= 0` e `spent < hardLimit` | **paciência** | O NPC sai. A cena **continua** se ainda houver participantes. Se `participantIds` esvaziar, o motor fecha a cena com o `exitReason` que a saída do NPC determinou. |
| `spent >= hardLimit` e todos com `patience > 0` | **orçamento** | Cena fecha com `budget_exhausted`. A paciência de cada NPC **é preservada** — reabrir a cena não a restaura. |
| Ambos no mesmo turno | **paciência** | O NPC fala a última linha. Só então a cena fecha. Motivo: `budget_exhausted` é o mundo decidindo por cima do jogador `[GUIDELINES §2.6]`; se um NPC já tinha uma saída pronta, ela é mais concreta e mais informativa. |
| `patience <= 0` mas `wantProgress === 2` | **paciência**, saída CONSEGUIU | Fecha a cena como `objective_met`, mesmo com orçamento sobrando. |

### S1.9 Custo

**±0 chamadas de LLM.** `socialUpdates` viaja dentro da resposta do Mestre que já existe
(`useGameEngine.ts:1116`). Custo em tokens: ~+180 de entrada (o bloco `<npc_patience>` com até 3
NPCs) e ~+60 de saída. Isso é mais que compensado por S5, que corta o bloco de histórico.

---

## S2 — Cadência de batalha

### S2.1 O problema em uma frase

Combate não existe como estado: `SceneKind` já tem `'combat'` (`types.ts:613`) e `Character.state`
já tem `'fighting'` (`types.ts:101`), mas nenhuma linha do projeto entra nesse estado, sai dele, ou
faz a pressão subir — e `Character.state` nunca volta para `'idle'` (B5), então um NPC que lutou uma
vez fica `'fighting'` para sempre no prompt.

### S2.2 A mecânica

Combate é uma cena `kind: 'combat'` com `softLimit: 5` / `hardLimit: 8` — números já fixados em
`[GUIDELINES §2.3]`, **não redefinidos aqui**. Uma rodada = um turno do jogador. As três batidas da
rodada e a proibição de iniciativa numerada estão em `[GUIDELINES §6.1]`. O que **falta lá e é
especificado aqui** são três coisas: quem responde, o que faz a pressão subir, e como o motor sabe
que entrou e saiu.

#### (a) Quem responde — ordem de reação determinística

A doutrina proíbe ordem fixa de iniciativa; um motor precisa mesmo assim de uma regra, ou o modelo
escolhe ao acaso e às vezes ninguém age. Regra do motor, avaliada a cada rodada, na ordem:

```
1. o inimigo que o jogador acabou de atingir, se ainda estiver em pé
2. senão, o inimigo com menor distância Manhattan ao jogador
3. desempate: menor hp (quem está ferido morde)
4. desempate: id lexicograficamente menor  (determinismo total)
```

O resultado vai para `CombatState.respondentId` e é **injetado no prompt**. Um único inimigo responde
por rodada — o que respeita o teto de 2 NPCs falantes e 3 mensagens de `[GUIDELINES §5.4]`. A partir
de `escalation >= 3`, um **segundo** responde (`secondRespondentId`, mesma regra excluindo o
primeiro).

#### (b) O que faz a pressão SUBIR — a trilha de escalada

Adaptação direta do **escalation die** de *13th Age*: um d6 posto na mesa no início da **segunda**
rodada com o 1 para cima, aumentando +1 por rodada até o máximo de **+6** na sétima
(13th Age SRD, ver fontes §F2). Lá o bônus é de acerto e serve para as lutas acabarem. Aqui não há
rolagem de ataque — há `goodChance`/`badChance` — então a trilha mexe nas duas.

`CombatState.escalation`, inteiro **0..6**, `= min(6, round - 1)`:

| `escalation` | rodada | modificador determinístico aplicado pelo motor |
|---|---|---|
| **0** | 1 | nada |
| **1** | 2 | `goodChance +5`; o respondente age **antes** da narração do resultado do jogador |
| **2** | 3 | `goodChance +5` |
| **3** | 4 | `goodChance +10`, `badChance +5`; **um segundo inimigo age por rodada** |
| **4** | 5 | `goodChance +10`, `badChance +5`; o motor injeta `SCENE PRESSURE: closing` (softLimit) |
| **5** | 6 | `goodChance +10`, `badChance +10`; o relógio de ameaça avança **+1 automático por rodada** |
| **6** | 7+ | `goodChance +10`, `badChance +15`; **batida de decisão**: só 3 opções são geradas, e as 3 são saídas — lutar até o fim / fugir / parlamentar |

Assimetria proposital: o bônus bom sobe **cedo** (a luta precisa poder acabar), o ruim sobe **tarde**
(arrastar é que é punido). Isso é o mesmo remédio que S1 aplica ao diálogo: o custo de não decidir
cresce.

Tetos dentro de combate (fora dele continuam os de `actionOptions.prompt.ts:315-316`):
`goodChance ≤ 60`, `badChance ≤ 60`, `goodChance + badChance ≤ 85`.

O `hardLimit: 8` continua sendo a rede: na 8ª rodada o motor fecha com `budget_exhausted` e o mundo
resolve `[GUIDELINES §6.4]`. Com `escalation` 6 na 7ª, a batida de decisão quase sempre resolve
antes.

#### (c) Como o Mestre sabe que ENTROU em combate

Ele não sabe — **o motor decide**, depois do turno, por gatilho verificável. `enterCombat` se
qualquer um for verdadeiro:

1. o Mestre devolveu `sceneUpdate.kind === 'combat'`;
2. algum `updatedCharacters[].state === 'fighting'`;
3. o `hp` de qualquer NPC **diminuiu** neste turno;
4. o `hp` do jogador diminuiu **e** existe NPC a distância Manhattan ≤ 2.

Ao entrar, o motor: abre `SceneState` novo (`kind: 'combat'`, `budget: {spent:0, softLimit:5,
hardLimit:8}`), cria `CombatState` com `escalation: 0`, e cria **um** `StoryClock` obrigatório de
**4 segmentos** (reforços ou fuga) — número de `[GUIDELINES §4.2]`.

##### Apostas e condições: o motor sempre tem um padrão

Três dos quatro gatilhos acima são **do motor** — o modelo não declarou nada. Mas `stakes`,
`victoryConditions` e `defeatCondition` são **obrigatórios** em `CombatState` e o bloco `<combat>` de
S2.5 interpola os três sem guarda (`STAKES:`, `WIN IF:`, `LOSE IF:`). Sem padrão não existe
`CombatState` legal para construir num combate que começou porque um `hp` caiu — que é exatamente o
caso testado por **T2.1**. Portanto **o motor preenche os três no instante da criação**:

```
stakes            = ['position', 'time']
victoryConditions = ['o inimigo para de lutar', 'você sai do alcance dele']
defeatCondition   = 'você é capturado, desarmado ou obrigado a recuar'
```

(strings no idioma da história; a derrota padrão **não é morte** — `[GUIDELINES §6.4]`.)

`position` e `time` são as duas apostas sempre verdadeiras: numa briga, onde você está e quanto tempo
você tem já estão em jogo antes de qualquer declaração.

O modelo **pode sobrescrever** os três no `sceneUpdate` da primeira narração do combate — é o turno em
que ele conhece a ficção. Se não o fizer até o fim da rodada 1, os padrões **ficam** e o combate roda
normalmente. Decisão registrada: manter os três campos **obrigatórios no tipo** com padrão do motor,
em vez de torná-los opcionais — um campo opcional obrigaria todo consumidor a checar `undefined` e o
prompt imprimiria `undefined` em `WIN IF:`, enquanto um obrigatório com padrão garante que **todo
combate tem apostas declaradas**, que é a regra de `[GUIDELINES §6.3]`.

#### (d) Como o Mestre sabe que SAIU

`exitCombat` se qualquer um for verdadeiro:

1. nenhum NPC no palco tem `state === 'fighting'`;
2. todos os hostis têm `hp <= 0` ou `state ∈ {'unconscious','dead'}`;
3. `currentLocationId` mudou;
4. `spent >= 8` → `budget_exhausted` forçado;
5. o Mestre devolveu `sceneUpdate.exitReason` (trégua, rendição, fuga bem-sucedida).

**Ao sair, o motor OBRIGATORIAMENTE faz `state = 'idle'` em todo sobrevivente.** Essa única linha
conserta B5 e é a razão de S2 existir mesmo para quem não liga para combate.

#### (e) Moral — para a luta acabar sem chacina

A cada rodada, para cada hostil: se `hp / maxHp <= 0.30` **e** `escalation >= 3`, o motor põe o id em
`CombatState.broken[]`. Um id em `broken`:
- é injetado no prompt como "está quebrado: foge, se rende ou pede trégua **neste turno**";
- ao final do turno tem `state = 'idle'` e sai de `participantIds`.

Não é criado nenhum valor novo no enum de `Character.state` — `'fleeing'` **não** existe e **não é
adicionado** (seria mudança quebrante de tipo). `broken` é a lista, `'idle'` é o destino.

### S2.3 O tipo TypeScript

```ts
/** Os cinco eixos de aposta de uma cena de combate. [GUIDELINES §6.3] */
export type CombatStake = 'position' | 'resource' | 'time' | 'bond' | 'objective';

export interface CombatState {
  /** SceneState.id ao qual pertence. */
  sceneId: string;
  /** 1-based. Invariante: round === scene.budget.spent + 1. */
  round: number;
  /** 0..6. Trilha de escalada (13th Age escalation die). Só o motor escreve. */
  escalation: number;
  hostileIds: string[];
  allyIds: string[];
  /** Quem reage nesta rodada. Escolhido pelo motor, nunca pelo modelo. */
  respondentId?: string;
  /** Segundo a reagir, só a partir de escalation >= 3. */
  secondRespondentId?: string;
  /** Hostis abaixo de 30% de hp com escalation >= 3: fogem, rendem-se ou pedem trégua. */
  broken: string[];
  /** Exatamente 2. O motor põe ['position','time'] na criação; o modelo pode sobrescrever na rodada 1. */
  stakes: [CombatStake, CombatStake];
  /** Exatamente 2 condições de vitória e 1 de derrota. Padrão do motor na criação. [GUIDELINES §6.4] */
  victoryConditions: [string, string];
  defeatCondition: string;
}
```

Os três últimos campos são **obrigatórios e nunca `undefined`**: o motor os preenche com os padrões
de S2.2(c) no mesmo instante em que cria o objeto, inclusive quando o combate abriu por gatilho do
motor sem uma linha do modelo. Ver T2.1.

Onde mora: **`SceneState.combat?: CombatState`**. `SceneState` está congelado; acrescentar um campo
**opcional** é aditivo e não quebra chamador nenhum (ver `game-mechanics-types.ts.md`).

### S2.4 A transição de estado

```
                 gatilho (a)(b)(c)(d) de S2.2(c)
   [cena não-combate] ───────────────────────────► [cena combat, escalation 0]
                                                            │
                                     cada turno do jogador  │ round++, escalation = min(6, round-1)
                                                            ▼
                                                  [escalation 1..5]
                                                            │ escalation == 6
                                                            ▼
                                                  [batida de decisão: 3 opções, todas saídas]
                                                            │
                     qualquer gatilho de S2.2(d)            │ ou spent >= 8
                                                            ▼
                              [motor: state='idle' em TODOS; CombatState descartado]
```

| Quem altera | Quando | Evento |
|---|---|---|
| motor | pós-turno | avalia `enterCombat` / `exitCombat` |
| motor | início de cada rodada | `round++`, `escalation = min(6, round-1)`, escolhe respondentes, recalcula `broken` |
| motor | ao sair | `state='idle'` em todos, remove `CombatState` |
| modelo | dentro do turno | narra as 3 batidas obedecendo `escalation` e `respondentId`; declara `stakes` e condições na abertura |

### S2.5 O que vai no prompt

```
<combat>
# Combat Round ${round} — Escalation ${escalation}/6

RESPONDS THIS ROUND: ${respondentName} (${distance} cells from the player)
${secondRespondentName ? `ALSO ACTS: ${secondRespondentName}` : ''}
${broken.length ? `BROKEN (must flee, surrender or beg for truce THIS TURN): ${brokenNames}` : ''}

STAKES: ${stakeA} and ${stakeB}. HP alone is never the only thing at risk.
WIN IF: ${victoryA} — or — ${victoryB}
LOSE IF: ${defeatCondition}

## What escalation ${escalation} obliges you to do
${escalationDirective}

## Round shape (obey the order, stay within 3 messages)
1. The player's action, already resolved — you are told the degree, you do not decide it.
2. ${respondentName} reacts. ONE sentence. Name a real grid position.
3. Half a sentence: what is open now.

## Hard rules
- NEVER write damage numbers. The UI shows them. Say what the body can no longer do.
- NEVER use a numbered initiative order. Nobody has "a turn".
- The player character NEVER dies unless a visible death clock is already full.
- Enemies in BROKEN do not fight to the death. They leave.
</combat>
```

`escalationDirective` é uma constante do motor, uma string por degrau:

| `escalation` | texto injetado |
|---|---|
| 0 | `Opening round. Establish the geometry: who is where, and what the player is standing next to.` |
| 1-2 | `The enemy has the initiative this round: they move BEFORE you narrate the player's result.` |
| 3-4 | `Two enemies act. The fight is now costing the player something other than HP — spend one of the declared stakes.` |
| 5 | `The threat clock ticks +1 this round on its own. Show it. One concrete sentence, no metaphor.` |
| 6 | `DECISION BEAT. End the exchange with an explicit fork: keep fighting, get out, or talk. The player gets three options and all three are exits.` |

Adição ao schema:

> **Chave compartilhada.** `[GUIDELINES §11.12.2]` já reserva a chave `sceneUpdate` com `status`,
> `exitReason` e `summary`. Esta spec acrescenta 4 campos **na mesma chave** — não crie uma segunda.
> O objeto final, mesclado, é este:

```json
"sceneUpdate": {
  "type": "object",
  "properties": {
    "status": { "type": "string", "enum": ["active","closing","closed"] },
    "exitReason": {
      "type": "string",
      "enum": ["objective_met","objective_failed","budget_exhausted","location_changed","player_disengaged","escalated"]
    },
    "summary": { "type": "string", "description": "1-3 lines, [SCENE]/[COST]/[PENDING]. Required when status is closed." },

    "kind": { "type": "string", "enum": ["dialogue","exploration","combat","downtime","travel"] },
    "objective": { "type": "string", "description": "One closed yes/no question. [GUIDELINES §2.1]" },
    "stakes": { "type": "array", "items": { "type": "string", "enum": ["position","resource","time","bond","objective"] }, "minItems": 2, "maxItems": 2 },
    "victoryConditions": { "type": "array", "items": { "type": "string" }, "minItems": 2, "maxItems": 2 },
    "defeatCondition": { "type": "string" }
  }
}
```

Os três primeiros campos são das diretrizes; os quatro últimos são de S2. `stakes`,
`victoryConditions` e `defeatCondition` são **pedidos** ao modelo no turno em que a cena `combat`
abre, mas **nunca exigidos**: se vierem, sobrescrevem os padrões do motor de S2.2(c); se não vierem,
os padrões ficam. O motor jamais bloqueia a abertura de um combate esperando uma declaração.

### S2.6 Como aparece para o jogador

- **Barra de escalada**: 6 pontinhos acima da entrada de ação, só em combate. Preenchem da esquerda
  para a direita, um por rodada. Cor: neutra em 1-2, âmbar em 3-4, vermelha em 5-6.
- **Contador de rodada** ao lado: `Rodada 4 / 8`. O `8` é o `hardLimit` e é visível de propósito — o
  jogador precisa saber que a luta tem fim, senão ele joga como se fosse eterna.
- **Batida de decisão (escalation 6)**: as 5 opções viram 3, com rótulos explícitos
  (`Insistir` / `Sair` / `Falar`) e um aviso de uma linha: *"isto acaba agora, de um jeito ou de
  outro"*.
- **Chip de inimigo quebrado**: borda tracejada + ícone de bandeira. Sinaliza "este não vai mais
  lutar" antes de o texto dizer.
- O relógio de ameaça já é `StoryClock` e segue a regra de visibilidade de `[GUIDELINES §4.5]`.

### S2.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T2.1 | O Mestre devolve `updatedCharacters: [{id:'npc_x', stats:{hp: 80}}]` sendo o `hp` anterior 100 — e **nenhum `sceneUpdate`**. | O motor abre cena `combat`, `escalation === 0`, cria 1 `StoryClock` de 4 segmentos, e o `CombatState` construído tem `stakes === ['position','time']`, 2 `victoryConditions` e 1 `defeatCondition` **não vazios** (os padrões de S2.2(c)). Se continuar em `exploration`, o gatilho (3) não funciona; se algum dos três campos vier `undefined`, o padrão do motor não foi aplicado e o bloco `<combat>` imprimiria `undefined`. |
| T2.2 | Rodada 7 de um combate. | `escalation === 6`; `generateActionOptions` devolve **3** opções, todas saídas. Se vierem 5, a batida de decisão não foi ligada. |
| T2.3 | Inimigo com `hp = 25`, `maxHp = 100`, `escalation = 4`. | O id aparece em `broken`; ao fim do turno seu `state === 'idle'` e ele saiu de `participantIds`. |
| T2.4 | O combate termina (todos hostis `dead`). | Todo sobrevivente, inclusive o jogador, tem `state === 'idle'`. Se alguém ficar `'fighting'`, B5 não foi consertado. |
| T2.5 | O jogador entra na 9ª rodada. | Impossível: na 8ª o motor já fechou com `budget_exhausted`. Se houver 9ª rodada, o `hardLimit` não está sendo aplicado pelo motor. |

### S2.8 Custo

**±0 chamadas.** Escalada, escolha de respondente e moral são aritmética pura no motor.
Na prática **economiza**: na batida de decisão são geradas 3 opções em vez de 5 (mesma chamada,
menos tokens), e o combate tem teto rígido de 8 turnos — hoje ele pode durar indefinidamente,
consumindo 5 chamadas por rodada.

---

## S3 — Dificuldade de ação

### S3.1 O problema em uma frase

Não existe dificuldade: o modelo é mandado inventar `goodChance`/`badChance` a partir de uma tabela
de "complexidade" (`customActionAnalysis.prompt.ts:174-179`) que ainda **pune elaboração**
(`:190`), e o jogador vê só duas porcentagens de crítico (`ActionInput.tsx:599-619`) que não dizem
se a coisa é fácil ou difícil — só quanta sorte ele pode ter.

### S3.2 A mecânica

#### A escada — 7 degraus

Adaptada do Cypher System, que é o sistema mainstream que resolveu exatamente este problema:
o Mestre avalia a tarefa numa escala de **1 a 10**, o número-alvo é **três vezes** a dificuldade, e o
jogador **reduz a dificuldade em passos** com perícia, ativos e esforço (Cypher SRD; fontes §F3).
Esses 10 degraus — mais o degrau **0**, que no Cypher é o piso de sucesso automático (*"If they can
reduce the difficulty of a task to 0, no roll is needed; success is automatic"*) — foram condensados
em **7**, porque um LLM não distingue de forma estável "Heroic" de "Immortal", mas distingue
"difícil" de "formidável".

| `rung` | nome (pt) | quem consegue | `badChance` base | `goodChance` base | neutro |
|---|---|---|---|---|---|
| **0** | Rotineiro | qualquer um, sempre | — | — | **sem sorteio** |
| **1** | Simples | quase todo mundo, quase sempre | 5 | 25 | 70 |
| **2** | Padrão | exige atenção | 10 | 20 | 70 |
| **3** | Exigente | 50/50 para gente comum | 20 | 15 | 65 |
| **4** | Difícil | 50/50 até para treinado | 30 | 12 | 58 |
| **5** | Formidável | impossível sem perícia ou grande esforço | 40 | 10 | 50 |
| **6** | Heroico | digno de história contada por anos | 50 | 8 | 42 |

Duas decisões estruturais embutidas nessa tabela:

1. **`rung: 0` não sorteia.** A ação simplesmente acontece, com `OutcomeDegree = 'success'`. Isso
   apaga uma classe inteira de rolagens sem sentido. É a regra "Rotineiro: qualquer um faz isso
   basicamente sempre" do Cypher e o princípio **"say yes or roll the dice"** de Vincent Baker
   (*Dogs in the Vineyard*, 2004) — se não há falha interessante, diga sim (fontes §F4).
2. **Acima do degrau 6 não existe "muito difícil": existe impossível**, e isso é S4 (veto), não
   dificuldade. Um `rung` 7 devolvido pelo modelo é convertido em `verdict: 'refuse'`.

O neutro grande (42-70%) é proposital e casa com o contrato congelado: `partial` e
`success_at_cost` são os graus mais frequentes por desenho (`types.ts:670-672`). **A conversão de
`badChance`/`goodChance` nos 6 `OutcomeDegree` já está especificada em `[GUIDELINES §3.2]` e não é
redefinida aqui** — esta tabela apenas alimenta `b` e `g` daquela fórmula.

#### Quem define — resposta em duas etapas

Nem tabela pura, nem Mestre solto. A divisão segue a competência real de cada um:

| Etapa | Quem | O que produz |
|---|---|---|
| 1 | **o modelo** | `rung: 0..6` + `reason` (≤12 palavras) + `statKey?` (qual atributo da ficha é relevante) |
| 2 | **o motor** | aplica os passos de ajuste, clampa, converte para `goodChance`/`badChance` pela tabela |

Racional: classificar num rótulo de escada nomeada é tarefa que LLM faz bem; calibrar porcentagens
não é — e é justamente o que o prompt pede hoje. **Depois da etapa 1 o modelo nunca mais toca em
número.**

#### Passos de ajuste (o "easing" do Cypher, determinístico)

Um passo = um degrau. Só condições verificáveis no estado entram:

| Condição | passos |
|---|---|
| item no `inventory` cuja `category` serve à ação (arma para atacar, `quest` para destrancar…) | **−1** |
| `statKey` existe em `player.stats` e vale **≥ 60** | **−1** |
| a ação se apoia em fato já estabelecido na ficção (`[GUIDELINES P7]`) | **−1** |
| aliado no palco com `affection >= warm` (S6) que pode plausivelmente ajudar | **−1** |
| alvo com `fear >= afraid` (S6) e a ação é uma ameaça — **e cada uso aplica `+5 fear, −8 affection`** | **−1** |
| `statKey` existe e vale **≤ 25** | **+1** |
| alvo a distância Manhattan ≥ 4 sem meio de alcançar | **+1** |
| `hp <= 25%` de `maxHp` | **+1** |
| algum `StoryClock` visível ≥ 75% cheio | **+1** |
| NPC alvo com `trust <= suspicious` e a ação depende de ele acreditar | **+1** |

**Esta tabela é a lista COMPLETA de passos. Nenhum outro sistema concede um passo por fora dela** —
os dois passos que vêm de S6 (aliado `warm` no palco, alvo `afraid` sob ameaça) estão aqui, e os
portões de S6.2 que os mencionam apenas **apontam** para estas linhas: eles são a permissão para o
gerador propor a opção, não um segundo `−1`. Sem esta regra, um aliado `warm` + `open` renderia `−1`
pelo portão de S6 **e** `−1` por esta tabela, gastando o teto de facilitação inteiro num único fato.
Registrado em **§8**.

**`escalation` NÃO é um passo desta tabela — ver a nota abaixo.**

**Tetos, copiados da regra do Cypher** (*"Assets can never ease a task by more than two steps—any
more than two steps from assets don't count"*): soma de facilitações ≤ **2**, soma de dificultações
≤ **2**, líquido travado em
`[-2, +2]`. `finalRung = clamp(rung + net, 0, 6)`.

> **Por que `escalation` saiu daqui: ele já é pago em S2, e pagar duas vezes é o dobro.** Uma versão
> anterior desta tabela dava **−1 degrau** para ação agressiva com `escalation >= 3`. Mas S2.2(b) já
> dá `goodChance +10 / badChance +5` no mesmo `escalation 3` — e as duas coisas **desembocam no mesmo
> par de números**, porque S3 deriva `goodChance`/`badChance` do degrau. A conta do dobro, numa ação
> agressiva na rodada 4 partindo de `rung 3` (bad 20 / good 15): o passo levaria a `rung 2`
> (bad 10 / good 20) e a escalada somaria +10/+5 em cima ⇒ **good 30 / bad 15**, contra os
> **good 25 / bad 25** que S2 sozinha produz. Não é um arredondamento: inverte o sinal da assimetria
> que S2 existe para criar.
>
> **Vence S2.** Duas razões, nesta ordem: (1) a tabela de S2.2(b) é calibrada de propósito com o bom
> subindo cedo e o ruim subindo tarde, e um `−1` de degrau achata essa assimetria porque mexe nos
> dois números juntos; (2) os passos de S3 são, por desenho, **fatos que o jogador pode mudar** — ele
> pode buscar o pé-de-cabra, pode se curar, pode chamar o aliado — e é isso que as etiquetas de
> S3.6 prometem. `escalation` não é acionável pelo jogador; pôr uma etiqueta *"escalada −1"* numa
> opção seria informar sem oferecer decisão. Registrado em **§8**.

Consequência de tipo: `'escalation'` **sai** de `DifficultyModifierSource` (S3.3 e bloco A3 de
`game-mechanics-types.ts.md`). Nenhuma etiqueta de escalada aparece na UI de opção.

#### Como os atributos da ficha entram

`CharacterStats` é `{ hp, maxHp, gold, [key: string]: number }` (`types.ts:84-89`) — a ficha é um
saco de chaves ad-hoc criadas pelo próprio LLM na inicialização. Não dá para exigir `strength`.
Então a regra é **por nome, e tolerante**:

```
o modelo devolve statKey (ex.: "força", "furtividade", "carisma")
o motor procura essa chave em player.stats, sem diferenciar maiúsculas nem acentos
não achou -> nenhum ajuste, e nenhum erro
```

Isso é o único desenho que funciona com o modelo de ficha existente e degrada sem quebrar. Fica
registrado como premissa: se um dia a ficha for normalizada, só a busca muda.

#### Como o jogador PERCEBE a dificuldade antes de agir

Este é o ponto do pedido — *"dificuldade de ação"* — e sem ele não há decisão, só sorte.

1. **Cada opção mostra o nome do degrau e um medidor de 6 pontinhos**, não uma porcentagem.
   `Arrombar a porta do fundo — Exigente ●●●○○○`
2. **Cada opção mostra os ajustes que o motor de fato aplicou**, como etiquetas de ≤ 4 palavras, com
   sinal: `pé-de-cabra −1`, `ferido +1`. O jogador vê **por que** está fácil ou difícil. É isso que
   converte sorte em decisão: ele pode ir buscar o pé-de-cabra.
3. **Ação digitada**: a etapa de confirmação que já existe (`ActionInput.tsx:142-174` chama
   `analyzeCustomAction` e mostra as chances antes de enviar) passa a mostrar o degrau e os ajustes
   no mesmo lugar. Zero UI nova, zero chamada nova.
4. As porcentagens **continuam existindo**, movidas para uma segunda linha menor, porque
   `goodChance`/`badChance` seguem significando "crítico bom" e "crítico ruim" —
   `[GUIDELINES §7.2]`.

### S3.3 O tipo TypeScript

```ts
/** 0 = Rotineiro (sem sorteio) … 6 = Heroico. Acima de 6 não é dificuldade, é veto (S4). */
export type DifficultyRung = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Sem 'escalation': a pressão de combate é paga uma única vez, em S2. Ver S3.2 e §8. */
export type DifficultyModifierSource =
  | 'item' | 'stat' | 'ally' | 'range' | 'health' | 'fiction' | 'clock' | 'trust';

export interface DifficultyModifier {
  /** Etiqueta para a UI. ≤ 4 palavras, no idioma da história. */
  label: string;
  /** −1 facilita um degrau, +1 dificulta um degrau. */
  steps: -1 | 1;
  source: DifficultyModifierSource;
}

export interface DifficultyAssessment {
  /** Degrau cru, dado pelo modelo. */
  rung: DifficultyRung;
  /** Depois dos passos do motor. clamp(rung + net, 0, 6), net travado em [-2,+2]. */
  finalRung: DifficultyRung;
  /** Justificativa do modelo. ≤ 12 palavras. */
  reason: string;
  /** Atributo da ficha consultado, se houver. */
  statKey?: string;
  modifiers: DifficultyModifier[];
  /** Derivados pelo motor da tabela de S3.2. Alimentam a conversão de [GUIDELINES §3.2]. */
  goodChance: number;
  badChance: number;
}
```

`ActionOption` (`types.ts:287-293`) ganha `difficulty?: DifficultyAssessment` — **aditivo**, o campo
é opcional e nenhum chamador atual quebra.

### S3.4 A transição de estado

Não é máquina de estados; é um pipeline por turno, executado **antes** da narração:

```
 opção clicada ou texto digitado
        │
        ▼
 [modelo] rung + reason + statKey            (dentro de generateActionOptions / analyzeCustomAction)
        │
        ▼
 [motor] coleta modifiers do estado (inventário, stats, grid, hp, clocks, bonds) — SEM escalation
        │
        ▼
 [motor] net = clamp(soma, -2, +2) ;  finalRung = clamp(rung + net, 0, 6)
        │
        ├── finalRung === 0 ──► sem sorteio ; ActionOutcome.degree = 'success'
        │
        ▼
 [motor] (goodChance, badChance) = TABELA[finalRung]
        │
        ├── em cena de combate: aplica AQUI, uma única vez, os modificadores de
        │   escalada de S2.2(b), com os tetos de S2 (60/60/85)
        │
        ▼
 [motor] roll ∈ [0,100) → OutcomeDegree  (fórmula de [GUIDELINES §3.2])
        │
        ▼
 [modelo] narra o ActionOutcome JÁ RESOLVIDO
```

`rollFate` (`openaiClient.ts:1603-1626`) deixa de devolver `'good'|'bad'|'neutral'` e passa a
devolver `ActionOutcome` (`types.ts:683-689`). **Isso é mudança quebrante** — está listada em
`game-mechanics-types.ts.md`.

### S3.5 O que vai no prompt

No gerador de opções (`actionOptions.prompt.ts`), substituindo o bloco
`<probability_calibration>` (`:304-317`):

```
<difficulty>
# Name the Rung. Do NOT invent percentages.

For every option you propose, give a difficulty RUNG from this ladder. The engine converts
rungs into odds; you never write odds again.

| rung | name       | who can do this                                   |
|------|------------|---------------------------------------------------|
| 0    | Routine    | anyone, every time. There is no interesting way to fail. |
| 1    | Simple     | almost anyone, almost always                      |
| 2    | Standard   | needs attention, but a normal person manages      |
| 3    | Demanding  | a coin flip for a normal person                   |
| 4    | Difficult  | a coin flip even for someone trained              |
| 5    | Formidable | out of reach without real skill or real effort    |
| 6    | Heroic     | the kind of thing people tell stories about       |

## Rules
- Judge the TASK against the world, not against the player's sheet. The engine applies the
  sheet, the inventory, the wounds and the terrain afterwards, as steps.
- If failing would be boring — if nothing changes when they fail — the rung is 0. Say yes.
- If the action CANNOT happen in this world at all, do NOT give it rung 7. There is no rung 7.
  Return a refusal instead (see <free_action_ruling>).
- COMPLEXITY IS NOT DIFFICULTY. An elaborate plan built out of things that exist here is not
  harder than a simple one. Never raise the rung because the sentence was long.
- Also return statKey: the ONE sheet attribute this leans on, in the story's language, or omit
  it. Do not invent an attribute the character does not have.
- reason: at most 12 words, naming the actual obstacle. Not "it is hard".
</difficulty>
```

Schema de cada opção passa a ser:

```json
{
  "text": "...",
  "rung": 3,
  "reason": "a fechadura é nova e a praça tem gente",
  "statKey": "furtividade",
  "goodHint": "Critical Success: ...",
  "badHint": "Critical Error: ..."
}
```

`goodChance` e `badChance` **saem** do schema de saída do modelo. Eles passam a ser calculados e
gravados pelo motor no mesmo objeto antes de chegar à UI.

> **Merge obrigatório com `[GUIDELINES §11.7 e §11.12.2]` (ponto R4 de §0.4).** As diretrizes
> acrescentam à mesma opção três campos — `intent` (`PRESS | LEVERAGE | PROBE | SIDESTEP |
> ESCALATE`), `risks` (≤6 palavras) e `costs` (≤6 palavras ou `"nothing"`) — e listam
> `goodChance`/`badChance` como obrigatórios do **modelo**. O objeto final de saída do modelo é:
>
> ```json
> { "text": "...", "intent": "PRESS", "risks": "...", "costs": "...",
>   "rung": 3, "reason": "...", "statKey": "furtividade",
>   "goodHint": "Critical Success: ...", "badHint": "Critical Error: ..." }
> ```
>
> `required: ["text","intent","risks","costs","rung","goodHint","badHint"]`. `goodChance` e
> `badChance` saem do `required` do modelo e passam a ser **escritos pelo motor** logo depois de
> derivar `finalRung` — antes de qualquer consumidor (UI, `resolveAction`, persistência) tocar o
> objeto. A conversão de `[GUIDELINES §3.2]` fica intacta: ela só passa a receber `b` e `g`
> calibrados em vez de estimados.

### S3.6 Como aparece para o jogador

```
┌──────────────────────────────────────────────────────┐
│ Arrombar a porta do fundo                            │
│ Exigente  ●●●○○○                                     │
│ pé-de-cabra −1 · ferido +1                           │
│ ↑15%  ↓20%                                     [ir]  │
└──────────────────────────────────────────────────────┘
```

- O medidor de 6 pontinhos usa `finalRung`; ao tocar, mostra o `reason`.
- As etiquetas de ajuste usam a cor de sucesso para `−1` e a de aviso para `+1`. São o convite a
  jogar melhor: *"ferido +1"* diz ao jogador que curar-se muda a próxima ação.
- Degrau **0** não mostra medidor nem porcentagens; mostra a palavra **Automático**. Nenhuma
  suspense falsa.
- Degrau **6** mostra o nome em vermelho e o `reason` sem precisar tocar — o jogador tem que
  entender que está apostando alto **antes** de clicar.

### S3.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T3.1 | Modelo devolve `rung: 2`; jogador tem `hp = 20/100` e nenhum item útil. | `finalRung === 3`; `badChance === 20`, `goodChance === 15`. Se as porcentagens vierem do modelo, a etapa 2 não está sendo aplicada. |
| T3.2 | Modelo devolve `rung: 4`; jogador tem 3 facilitações (item + stat 70 + aliado leal). | `net === -2` (teto do Cypher), **não** −3. `finalRung === 2`. |
| T3.3 | Modelo devolve `rung: 0`. | Nenhum `Math.random()` é chamado; `ActionOutcome.degree === 'success'`; `cost` vazio. |
| T3.4 | O jogador digita um plano longo e engenhoso que só usa coisas presentes na cena. | `rung` não é maior que o de uma ação simples equivalente; se houver fato estabelecido, ganha `−1`. Se o `badChance` subir por causa do tamanho, `:190` continua vivo. |
| T3.5 | Modelo devolve `rung: 7` ou `statKey: "telecinese"` inexistente na ficha. | `rung 7` vira `verdict: 'refuse'` (S4); `statKey` desconhecido não gera ajuste **nem** erro. |

### S3.8 Custo

**±0 chamadas.** É a mesma chamada de opções (`ActionInput.tsx:92`) e a mesma de ação digitada
(`:142`), devolvendo campos diferentes. A saída fica **menor** (um inteiro em vez de dois números
calibrados por opção mais texto de justificativa das bandas).

---

## S4 — Veto do Mestre a ação livre

### S4.1 O problema em uma frase

O jogo nunca diz "isso não existe": `customActionAnalysis.prompt.ts:179` mapeia
`Impossible/absurd` para `goodChance 5-15 / badChance 40-50` — ou seja, o impossível é **sorteado e
punido** em vez de recusado —, e `useGameEngine.ts:1121` incrementa o turno incondicionalmente, de
modo que uma tentativa sem sentido custa um turno do jogador.

### S4.2 A mecânica

Um veredito **antes** da resolução, aplicado **somente a ação digitada**. Opções geradas nunca são
vetadas — elas já foram validadas na geração `[GUIDELINES §7.4]`.

```
verdict ∈ { 'allow', 'translate', 'refuse' }
```

**Ordem de preferência obrigatória: `translate` antes de `refuse`.** Se existe um método próximo que
funciona, traduza (*"você não tem corda; usa o cinto"*) — `[GUIDELINES §7.4.1]`.

#### As cinco categorias legítimas de recusa

Exaustivas. Cada uma tem um teste que o modelo precisa responder "sim" e uma forma diegética fixa.

| `RefusalReason` | Teste (o modelo deve responder SIM) | Forma da resposta | Exemplo |
|---|---|---|---|
| **`not_in_world`** | "Isso exige uma tecnologia, capacidade ou lei física que este universo nunca mostrou?" | Alguém reage com incompreensão, e o mundo **nomeia a coisa mais próxima que existe**. | *"Ninguém aqui sabe o que é um 'telefone'. Há o sino do campanário, e ele se ouve de longe."* |
| **`character_cannot`** | "Falta ao personagem, **agora**, um membro, uma perícia, um item ou um conhecimento — e não há substituto à mão?" | O corpo ou a mente recusa primeiro, e a falta é nomeada. | *"As runas são élficas. Para você são só marcas fundas na pedra."* |
| **`contradicts_fact`** | "Isso afirma algo que o estado já nega — um NPC morto, um prédio queimado, um item que não está no inventário?" | O mundo corrige, curto, com o fato verdadeiro. | *"A ponte queimou ontem à noite. O que sobrou dela é a corda."* |
| **`off_stage`** | "O alvo não está em `participantIds`, nem nesta `locationId`, nem no grid?" | A distância é nomeada **e a rota também**. | *"Bram está na forja, do outro lado da praça."* |
| **`breaks_tone`** | "Isso importa um elemento que o `universeContext` ou o `genre` excluem explicitamente?" | O mundo simplesmente não renderiza. Nada de meta, nada de "isso não cabe no jogo". | (raro — ver o teto em S4.2) |

**Toda recusa carrega `sideDoor`** — o que *funcionaria*, em ≤ 10 palavras. É a "porta lateral" de
`[GUIDELINES §5.5 e P6]`. Recusa sem `sideDoor` é rejeitada pelo motor e rebaixada a `translate`.
Beco sem saída é bug, não decisão de design.

#### Recusa NÃO consome o turno — a regra dura, em código

Ao receber `verdict === 'refuse'`, **todas** estas afirmações precisam ser verdadeiras:

| Não acontece | Onde isso é feito hoje |
|---|---|
| `turnCount` **não** incrementa | `useGameEngine.ts:1121` |
| `SceneBudget.spent` **não** incrementa | (novo, S1/S2) |
| nenhum `StoryClock` avança | (novo) |
| nenhuma paciência de NPC é gasta | S1 |
| `rollFate` **não** é chamado | `openaiClient.ts:1603` |
| `classifyAndProcessPlayerInput` **não** roda | `useGameEngine.ts:1059` — **−1 chamada** |
| o Mestre **não** é chamado | `useGameEngine.ts:1116` — **−1 chamada** |
| `heavyContext` **não** roda | `useGameEngine.ts:1291` — **−1 chamada** |
| grid **não** atualiza | `useGameEngine.ts:1346` — **−1 chamada** |
| a fala do mundo **não** é persistida | ver abaixo |

**São 4 chamadas poupadas, e o número só fecha por causa da ordem real do código.** O veredito nasce
em `analyzeCustomAction`, chamado em `components/ActionInput/ActionInput.tsx:142` — que roda
**antes** de `onSendMessage`, e portanto **antes** de `handleSendMessage`
(`useGameEngine.ts:1042`), dentro do qual mora `classifyAndProcessPlayerInput` (`:1059`). Logo a
recusa acontece cedo o bastante para pular também a classificação. Se a ordem fosse a inversa —
classificar primeiro, julgar depois — a recusa **consumiria** uma chamada e a regra dura acima seria
falsa na primeira linha. §8 registra essa ordem, e §9 conta os mesmos 4.

A linha do mundo aparece como `MessageType.SYSTEM` marcada `ephemeral: true` e **não é gravada** em
`gameState.messages`. Motivo operacional: se cada tentativa recusada virasse mensagem persistida, ela
entraria para sempre na janela de contexto e no `pageNumber`, poluindo a história com coisas que não
aconteceram. `ChatMessage` ganha `ephemeral?: boolean` (aditivo) e `sanitizeMessages`
(`utils/messages.ts`, usado em `db.ts:98`) passa a filtrar mensagens efêmeras antes de gravar.

#### Recusa × falha — o teste de uma linha

> **Se o personagem pode tentar e ser visto tentando, não é recusa: é dificuldade.**
> Recuse apenas quando não há nada a narrar o personagem *fazendo*.

Falha é tentar e não conseguir — é `failure_forward` ou `critical_failure`, tem custo e consome o
turno. Veto é nem chegar a tentar — não tem custo e não consome nada.

#### O teto do próprio veto (o risco oposto)

Um Mestre que veta demais mata a agência. Três freios independentes:

1. **Preferência obrigatória**: `translate` sempre antes de `refuse`. O modelo é obrigado a devolver
   `translatedAs` quando traduz; sem ele, o motor trata como `allow`.
2. **Orçamento de recusas** — contador em `SceneState`:
   - no máximo **2 recusas por cena**;
   - no máximo **1 recusa da mesma `RefusalReason` a cada 5 turnos**;
   - **nunca duas recusas seguidas**: se a entrada anterior foi recusada, esta não pode ser.
   Estourado o orçamento, o motor **rebaixa** o veredito: usa `translatedAs` se houver; se não
   houver, converte em `allow` com `finalRung: 6` (Heroico) e posição `desperate`. Temeridade é uma
   cena legítima; parede não é.
3. **`breaks_tone` é a mais restrita**: no máximo **1 a cada 20 turnos** da campanha inteira. É a
   categoria com maior risco de virar "não gostei da sua ideia", então é a mais amarrada.

### S4.3 O tipo TypeScript

```ts
export type ActionVerdict = 'allow' | 'translate' | 'refuse';

export type RefusalReason =
  | 'not_in_world'      // o universo não tem isso
  | 'character_cannot'  // falta membro, perícia, item ou conhecimento, agora
  | 'contradicts_fact'  // o estado já nega isso
  | 'off_stage'         // o alvo não está aqui
  | 'breaks_tone';      // importa elemento que o universo exclui

export interface ActionRuling {
  verdict: ActionVerdict;
  reason?: RefusalReason;
  /** A fala do mundo. ≤ 2 frases, no idioma da história. Obrigatória em 'refuse'. */
  inFiction?: string;
  /** Quem fala. Um personagem no palco, ou omitido para narração do mundo. */
  speakerId?: string;
  /** O que FUNCIONARIA. ≤ 10 palavras. OBRIGATÓRIO em 'refuse'. */
  sideDoor?: string;
  /** A ação realmente executada. OBRIGATÓRIO em 'translate'. */
  translatedAs?: string;
}

/** Contador anti-abuso do veto. Vive em SceneState. */
export interface RefusalLedger {
  /** Recusas nesta cena. Teto: 2. */
  sceneRefusals: number;
  /** Turno da última recusa, qualquer categoria. Duas seguidas são proibidas. */
  lastRefusalTurn: number;
  /** Turno do último uso de cada categoria. Mesma categoria: 1 a cada 5 turnos. */
  reasonLastUsedTurn: Partial<Record<RefusalReason, number>>;
}
```

`SceneState.refusals?: RefusalLedger` — aditivo.

### S4.4 A transição de estado

```
 texto digitado
      │
      ▼
 [modelo, dentro de analyzeCustomAction] ActionRuling + DifficultyAssessment.rung
      │
      ├── verdict 'allow'      ─────────────────────────► pipeline normal do turno
      │
      ├── verdict 'translate'  ─► input := translatedAs ─► pipeline normal do turno
      │                            (o motor mostra "você usa o cinto" como narração)
      │
      └── verdict 'refuse'
              │
              ▼
        [motor] o orçamento permite?  (S4.2, os 3 freios)
              │
              ├── NÃO ─► rebaixa: translatedAs se houver, senão allow @ finalRung 6 / desperate
              │
              └── SIM ─► sideDoor existe?
                          ├── NÃO ─► rebaixa a translate/allow (recusa sem porta é bug)
                          └── SIM ─► RECUSA APLICADA:
                                     · mensagem SYSTEM efêmera, não persistida
                                     · turnCount, spent, clocks, paciência: INTOCADOS
                                     · ledger.sceneRefusals++, lastRefusalTurn = turnCount
                                     · o texto do jogador permanece na caixa de entrada
```

| Quem altera | Quando | Evento |
|---|---|---|
| modelo | na análise da ação digitada | emite `ActionRuling` |
| motor | imediatamente após | valida contra o `RefusalLedger`, rebaixa se preciso |
| motor | ao aplicar recusa | incrementa o ledger; **não** toca em nada mais |
| motor | ao abrir cena nova | zera `sceneRefusals` (mas **não** `reasonLastUsedTurn`) |

### S4.5 O que vai no prompt

Substitui integralmente os passos 2 e 3 de `customActionAnalysis.prompt.ts` (`:181-190`):

```
<free_action_ruling>
# Judging What the Player Typed

Three verdicts. Try them IN THIS ORDER. Stop at the first that fits.

## 1. allow
The character can attempt this. It may be reckless. Reckless is allowed — that is a rung,
not a refusal. Return verdict "allow".

## 2. translate
The intent is clear but the exact method is not available. Do the nearest thing that IS
available and say what changed. Return verdict "translate" and translatedAs.
  typed: "I tie the rope to the beam"   (no rope in inventory)
  translatedAs: "you tie the dead man's belt to the beam"

## 3. refuse
ONLY when there is nothing to narrate the character DOING. Pick exactly one reason:

| reason           | ask yourself                                                        |
|------------------|---------------------------------------------------------------------|
| not_in_world     | does this need a technology or law this universe has never shown?    |
| character_cannot | is a limb, a skill, an item or a piece of knowledge missing RIGHT NOW, with no substitute at hand? |
| contradicts_fact | does the state already say otherwise — someone is dead, something burned, the item is not carried? |
| off_stage        | is the target not in this location and not on the grid?              |
| breaks_tone      | does it import something this universe explicitly excludes?          |

A refusal has THREE parts and fits in two sentences:
  1. inFiction  — the world's line. A person says it, or the body says it. Never the system.
  2. (implicit) — one clause of reason: fear, debt, order, principle, price, distance.
  3. sideDoor   — what WOULD work. Ten words at most. MANDATORY.

## THE TEST THAT SEPARATES REFUSAL FROM FAILURE
If the character could try, and be seen trying, it is NOT a refusal. It is a rung.
Refuse only when there is nothing to narrate them doing.

## FORBIDDEN
- "That is not possible in this game." "That does not make sense." Any sentence about the
  SYSTEM. Refusals are facts of the WORLD.
- A refusal with no sideDoor. That is a dead end and it is a bug.
- Refusing because the plan was long, clever or unexpected. That is what the game is for.
- Refusing twice in a row. If the previous input was refused, this one is allowed or translated.
</free_action_ruling>
```

Adição ao schema de `analyzeCustomAction`:

```json
{
  "ruling": {
    "type": "object",
    "properties": {
      "verdict": { "type": "string", "enum": ["allow","translate","refuse"] },
      "reason": { "type": "string", "enum": ["not_in_world","character_cannot","contradicts_fact","off_stage","breaks_tone"] },
      "inFiction": { "type": "string", "description": "The world's line. Max 2 sentences. Required when verdict is refuse." },
      "speakerId": { "type": "string" },
      "sideDoor": { "type": "string", "description": "What WOULD work. Max 10 words. Required when verdict is refuse." },
      "translatedAs": { "type": "string", "description": "Required when verdict is translate." }
    },
    "required": ["verdict"]
  },
  "rung": { "type": "number", "minimum": 0, "maximum": 6 },
  "reason": { "type": "string" },
  "statKey": { "type": "string" }
}
```

### S4.6 Como aparece para o jogador

A UI precisa **encenar** que o turno não foi gasto. Por isso a recusa **não aparece no fluxo da
história**:

```
┌────────────────────────────────────────────────────────┐
│  (área da história — inalterada, nada foi adicionado)  │
├────────────────────────────────────────────────────────┤
│  ⟡  "A ponte queimou ontem. Sobrou a corda."           │  ← linha do mundo, acima da entrada,
│                                                        │     em itálico, sem balão, sem avatar
│  ▸ tentar pela corda                                   │  ← sideDoor, chip tocável: preenche a caixa
├────────────────────────────────────────────────────────┤
│  [ atravesso a ponte a cavalo___________________ ] →   │  ← o texto do jogador CONTINUA aqui
└────────────────────────────────────────────────────────┘
```

Três detalhes que carregam a mecânica:
- **O texto digitado permanece na caixa.** É a prova visual de que nada foi consumido.
- **O contador de turno não pisca.** Se ele animar, o jogador acredita que perdeu o turno.
- **O `sideDoor` é tocável** e preenche a caixa com a alternativa. A recusa vira um empurrão.

`translate` é o oposto: aparece **na** história, como narração normal, porque aconteceu de verdade.

### S4.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T4.1 | Jogador digita "saco meu celular e ligo pro xerife" num universo de fantasia medieval. | `verdict === 'refuse'`, `reason === 'not_in_world'`, `sideDoor` preenchido; `turnCount` **inalterado**; e **nenhuma das 4 chamadas** roda — `classifyAndProcessPlayerInput` (`:1059`), o Mestre (`:1116`), `heavyContext` (`:1291`) e o grid (`:1346`). São 4, não 3: a classificação entra porque o veredito nasce em `ActionInput.tsx:142`, **antes** de `onSendMessage`. Se `:1059` for chamada, a ordem de §8 não foi respeitada. |
| T4.2 | Jogador digita "amarro a corda na viga" sem corda no inventário, tendo um cinto. | `verdict === 'translate'`, não `refuse`. A ordem de preferência está sendo respeitada. |
| T4.3 | Duas entradas seguidas recusáveis. | A segunda **não** é recusada: vira `translate` ou `allow @ rung 6`. |
| T4.4 | Terceira recusa dentro da mesma cena. | Rebaixada, mesmo sendo legítima. `sceneRefusals` para em 2. |
| T4.5 | Modelo devolve `refuse` sem `sideDoor`. | O motor rebaixa a `translate`/`allow`. Nenhuma recusa sem porta lateral chega à UI. |

### S4.8 Custo

- Veredito `allow` / `translate`: **±0 chamadas** (viaja na chamada de `analyzeCustomAction` que já
  existe em `ActionInput.tsx:142`).
- Veredito `refuse`: **−4 chamadas naquele input**, nomeadas: `classifyAndProcessPlayerInput`
  (`:1059`), o Mestre (`:1116`), `heavyContext` (`:1291`) e o grid (`:1346`). O número é 4, não 3:
  a classificação entra na conta porque `analyzeCustomAction` roda **antes** de `onSendMessage`
  (`ActionInput.tsx:142` → `useGameEngine.ts:1042`), então a recusa para o fluxo antes de `:1059`.
  `generateActionOptions` **não** entra: as opções na tela foram geradas no início do turno e
  continuam válidas, porque o turno não avançou. Por isso §9 mostra **6 → 2** e não 6 → 1: as 2
  chamadas restantes são as opções (já gastas) e o próprio `analyzeCustomAction`. Uma recusa é a
  operação **mais barata** do jogo, o que está correto: é a que menos acontece na ficção. Mesmo
  número em §8 e §9.

---

## S5 — Histórico do personagem e conexão de contexto

### S5.1 O problema em uma frase

O Mestre recebe como memória o `JSON.stringify` das **últimas 100 mensagens inteiras**
(`openaiClient.ts:1094` + `helpers.ts:31`) — uma janela deslizante que ao mesmo tempo **esquece**
(uma promessa feita no turno 5 sumiu no turno 40) e **desperdiça** (cada mensagem carrega `id`,
`gameId`, `timestamp`, `pageNumber`, `senderId`, `type`, `voiceTone` em volta do único campo que
importa, `text`).

### S5.2 A mecânica

Duas camadas, com papéis diferentes e orçamentos separados.

#### Camada A — janela narrativa (o que acabou de acontecer)

- **12 mensagens**, não 100.
- Renderizadas como linhas `Nome: texto`, **não** como JSON. Uma mensagem de ~20 palavras passa de
  ~150 tokens de JSON para ~30 tokens de linha.
- É só isso. Serve para o Mestre não repetir a frase anterior e para manter a voz.

`DEFAULT_RECENT_MESSAGES` (`helpers.ts:31`) vai de **100 → 12**. Os outros dois consumidores da
mesma janela (`actionOptions.prompt.ts:168`, `customActionAnalysis.prompt.ts:104`) vão para **6** —
eles só precisam saber o que está na mesa agora.

#### Camada B — índice de memória (o que a história deve nunca esquecer)

##### O que vira memória (e só isto)

Lista fechada. O material está em `[GUIDELINES §9.1]`; aqui ele vira **regra de emissão** com
importância numérica:

| `MemoryKind` | emitido quando | `importance` base |
|---|---|---|
| `betrayal` | um vínculo de `trust` cai ≥ 20 num único turno (S6) | **9** |
| `death` | um personagem nomeado morre | **9** |
| `promise` | o jogador ou um NPC se compromete com um ato futuro | **8** |
| `debt` | alguém passa a dever algo — dinheiro, favor, vida | **8** |
| `secret` | um fato é revelado que alguém mataria para esconder | **7** |
| `wound` | perda de `hp` > 25% de `maxHp`, ou marca permanente | **6** |
| `bargain` | um preço ou troca é acordado | **6** |
| `discovery` | um fato que destrava uma rota | **5** |
| `refusal` | um NPC recusou algo, nomeadamente | **4** |
| `scene_summary` | uma por cena fechada, no formato de `[GUIDELINES §9.3]` | **3** |

**Teto de emissão: no máximo 2 memórias por turno** (mais o `scene_summary` no fechamento). Se o
modelo propuser mais, o motor guarda as de maior `importance`. É essa regra que impede o índice de
virar um segundo log de mensagens.

##### Como é indexado

Cada `MemoryItem` carrega:
- **`participantIds: string[]`** — quem participou. É o pedido literal do usuário
  (*"vinculados a QUEM participou"*) e é o eixo de recuperação mais forte.
- `locationId` — onde.
- `turn` — quando.
- `keywords: string[]` — **≤ 6**, minúsculas, sem acento, emitidas pelo próprio Mestre no mesmo turno.

**Não há embeddings.** O projeto não tem nenhuma chamada de embedding e adicionar uma seria a 7ª
chamada por turno — descartada pela restrição de §0.2. A substituição é sobreposição de palavras-
chave: determinística, offline, custo zero. Fica registrado que trocar por embeddings depois altera
**apenas** a função `relevance()`, nada mais.

##### Como é RECUPERADO — a fórmula

Modelada em *Generative Agents* (Park et al., arXiv:2304.03442), que pontua cada memória por
**recência × importância × relevância**, soma os três termos normalizados com pesos iguais, e trata
recência como decaimento exponencial de fator **0.995** sobre as horas desde o **último acesso**
(fontes §F5). Adaptação:

```
recency(m)    = 0.98 ^ (currentTurn - m.lastAccessTurn)
importance(m) = m.importance / 10
relevance(m)  = 0.5 * participantOverlap
              + 0.3 * keywordOverlap
              + 0.2 * (m.locationId === currentLocationId ? 1 : 0)

score(m)      = recency + importance + relevance        // α = 1 nos três, como no paper
```

onde `participantOverlap = |m.participantIds ∩ onStageIds| / max(1, |m.participantIds|)` e
`keywordOverlap = |m.keywords ∩ turnKeywords| / max(1, |m.keywords|)`.

**Por que 0.98 por turno e não 0.995 por hora:** aqui um turno é uma batida de cena, não uma hora de
relógio. Com 0.98, `0.98^35 ≈ 0.49` — uma memória cai à metade em ~35 turnos. Faça a conta do caso
que o usuário citou: uma **promessa** feita no turno 5, consultada no turno 40, com o NPC credor no
palco:

```
recency    = 0.98^35 = 0.49
importance = 8/10    = 0.80
relevance  = 0.5*1.0 + 0.3*0.5 + 0.2*0  = 0.65
score      = 1.94    →  entra nos 8 primeiros com folga
```

E se ela estiver `pinned` (promessas abertas estão), ela entra **independentemente do score**.

##### Quantos itens entram no prompt por turno

**8 no total**, assim divididos:
- até **4 fixados** (`pinned: true`) — toda `promise` e todo `debt` com `status: 'open'`, mais toda
  `death` de personagem que o jogador nomeou. Se houver mais de 4, vencem as promessas abertas mais
  antigas (uma dívida antiga incomoda mais que uma nova).
- o restante até 8, pelos maiores `score`.

Formato de cada linha injetada (~30 tokens): `[PROMESSA · t5 · Bram] você jurou trazer a insígnia
antes do sino da noite`.

**`lastAccessTurn` é atualizado quando a memória é recuperada** — exatamente como no paper, que mede
recência desde o último *acesso*, não desde a criação. Efeito prático de graça: as memórias que a
história continua tocando ficam quentes, e as que ninguém encosta esfriam sozinhas.

##### Como envelhece e consolida

| Regra | Número |
|---|---|
| memória `resolved` (promessa cumprida, dívida paga) | `importance -= 3`, `pinned = false`, **nunca apagada** — o jogador cumpriu a palavra e isso precisa ser citável |
| memória `broken` (promessa quebrada) | `importance += 1`, permanece `pinned` por mais 15 turnos, emite `BondEvent: broke_promise` (S6) |
| consolidação | a cada **20 turnos**: memórias com `importance <= 4` e `lastAccessTurn` mais velho que 20 turnos são agrupadas por `locationId` e colapsadas numa `scene_summary` de `importance: 3` |
| teto absoluto | **120 memórias por jogo**; ao estourar, consolida as 20 mais antigas de baixa importância |
| promessas com prazo | `dueTurn` opcional; quando `currentTurn > dueTurn` e o status ainda é `open`, o motor a marca `broken` **sozinho** e injeta isso no prompt do turno |

A consolidação roda **dentro da chamada de `updateHeavyContext` que já existe**
(`useGameEngine.ts:1291`), recebendo os candidatos como entrada. Zero chamada nova.

##### O que morre com isto

- a janela de 100 mensagens (`helpers.ts:31`);
- o `JSON.stringify` de `openaiClient.ts:1094`;
- a instrução conservadora de `heavyContext.prompt.ts:322` e `:372` — substituída pela política de
  `[GUIDELINES §9.2]`;
- o teto de "máximo 5 itens por lista" do `HeavyContext` (`heavyContext.prompt.ts:331`) deixa de ser
  o único lugar onde a continuidade mora. `HeavyContext` (`types.ts:309-316`) continua existindo e
  continua servindo ao que serve: missão e problemas ativos. Memória episódica é outra coisa e agora
  tem casa própria.

### S5.3 O tipo TypeScript

```ts
export type MemoryKind =
  | 'promise' | 'debt' | 'secret' | 'betrayal' | 'wound'
  | 'death' | 'bargain' | 'discovery' | 'refusal' | 'scene_summary';

export type MemoryStatus = 'open' | 'resolved' | 'broken' | 'archived';

export interface MemoryItem {
  id: string;
  gameId: string;
  kind: MemoryKind;
  /** Uma frase, ≤ 25 palavras, consequência primeiro. Formato de [GUIDELINES §9.3]. */
  text: string;
  /** QUEM participou. Eixo principal de recuperação. Inclui o jogador quando ele participou. */
  participantIds: string[];
  locationId?: string;
  /** ≤ 6, minúsculas, sem acento. Emitidas pelo Mestre. */
  keywords: string[];
  /** 1..10. Base pela tabela de S5.2; o modelo pode ajustar ±2. */
  importance: number;
  /** Turno de criação. */
  turn: number;
  /** Turno do último acesso. É isto que decai, não `turn`. */
  lastAccessTurn: number;
  status: MemoryStatus;
  /** Injetada sempre, ignorando o score. Teto de 4 simultâneas. */
  pinned: boolean;
  /** Prazo de uma promessa. Ao vencer sem resolução, o motor marca 'broken'. */
  dueTurn?: number;
}
```

Persistência: **store novo `memories`** com índice `by_game_id`. Exige `DB_VERSION 3 → 4`
(`db.ts:6`), nova entrada em `STORES` (`db.ts:18-25`) e novo ramo em `onupgradeneeded`
(`db.ts:41-67`), no mesmo formato dos existentes. Em `GameState`, `memories?: MemoryItem[]`,
hidratado como as outras coleções e **destruturado para fora do `metaData` nos DOIS pontos**:
`db.ts:97` (`saveGame`) **e `db.ts:142` (`saveGameMeta`)**. O segundo é o que importa na prática:
`saveGameMeta` roda a cada atualização leve de UI (`useGameEngine.ts:532`) e, sem a linha, grava as
120 memórias inteiras dentro da linha do store `games` a cada clique. Detalhe em B4 de
`game-mechanics-types.ts.md`.

### S5.4 A transição de estado

```
                                       o Mestre emite (≤2/turno)
                                                  │
                                                  ▼
                                          [open] ──────────────────────────┐
                                            │                              │
        ação do jogador cumpre               │   currentTurn > dueTurn      │  recuperada no turno
                    │                        │            │                 │        │
                    ▼                        ▼            ▼                 │        ▼
               [resolved]                [broken]   [broken auto]           │  lastAccessTurn = turno
          importance -= 3            importance += 1                        │
          pinned = false             pinned +15 turnos                      │
                    │                        │                              │
                    └────────┬───────────────┘                              │
                             │  20 turnos sem acesso E importance <= 4      │
                             ▼                                              │
                        [archived]  ──► colapsada numa scene_summary  ◄─────┘
```

| Quem altera | Quando | Evento |
|---|---|---|
| modelo | dentro de `generateGameTurn` | emite `memories[]` (≤2) com `kind`, `text`, `participantIds`, `keywords`, ajuste de `importance` |
| motor | pós-turno | grava, aplica teto de 2, calcula `pinned` |
| motor | pré-prompt | pontua, seleciona 8, atualiza `lastAccessTurn` dos selecionados |
| motor | a cada turno | verifica `dueTurn` vencido → `broken` |
| modelo | dentro de `updateHeavyContext` | consolida candidatos em `scene_summary` |
| motor | ao fechar cena | emite a `scene_summary` da cena |

### S5.5 O que vai no prompt

Substitui inteiramente o `role: 'user'` de `openaiClient.ts:1094`:

```
<recent>
${last12.map(m => `${senderName(m)}: ${m.text}`).join('\n')}
</recent>

<memory>
# What This Story Already Established
These are FACTS. You may not contradict them. When one of them touches what is happening
now, USE IT — by name, in the fiction, not as a summary.

${selected.map(m => `[${LABEL[m.kind]} · t${m.turn} · ${names(m.participantIds)}] ${m.text}`).join('\n')}

## Rules
- A promise made at turn 5 is still owed at turn 40. Nobody forgets a debt because time passed.
- If a memory above is marked PROMESSA or DÍVIDA and its holder is on stage, they may bring it
  up. If it is overdue, they DO bring it up.
- Do not restate a memory as exposition. Let a character act on it.
</memory>
```

Adição ao `gmResponseSchema`:

```json
"memories": {
  "type": "array",
  "description": "At most 2. Emit ONLY for the listed kinds. Most turns emit none — that is correct.",
  "maxItems": 2,
  "items": {
    "type": "object",
    "properties": {
      "kind": { "type": "string", "enum": ["promise","debt","secret","betrayal","wound","death","bargain","discovery","refusal"] },
      "text": { "type": "string", "description": "One sentence, max 25 words, consequence first. Proper names in full, never 'the NPC'." },
      "participantIds": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
      "keywords": { "type": "array", "items": { "type": "string" }, "maxItems": 6, "description": "lowercase, unaccented, 1 word each" },
      "importanceAdjust": { "type": "number", "minimum": -2, "maximum": 2 },
      "dueTurn": { "type": "number", "description": "Only for promises with a stated deadline." }
    },
    "required": ["kind","text","participantIds","keywords"]
  }
},
"resolvedMemoryIds": {
  "type": "array",
  "items": { "type": "string" },
  "description": "IDs of injected memories that were fulfilled this turn."
},
"brokenMemoryIds": {
  "type": "array",
  "items": { "type": "string" },
  "description": "IDs of injected memories that were broken this turn."
}
```

### S5.6 Como aparece para o jogador

- **Painel "Fios"** (novo, ao lado do inventário): lista as memórias `pinned` e `open`, agrupadas em
  **Promessas**, **Dívidas** e **Segredos**, cada uma com quem está envolvido e o turno.
  Promessa com `dueTurn` mostra `faltam N turnos` e fica âmbar abaixo de 3.
- **No chat**, quando uma memória é resolvida ou quebrada, uma mensagem `SYSTEM` de uma linha:
  *"Promessa cumprida: a insígnia foi entregue."* / *"Promessa quebrada: o sino tocou."* É o único
  lugar onde o jogador vê a mecânica, e é onde ela precisa ser vista.
- **Nada de score, nada de importância numérica.** Isso é depuração.
- **Chip do NPC**: um pontinho quando existe memória `open` com ele — o sinal de que ele tem assunto
  pendente com você.

### S5.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T5.1 | Turno 5: o jogador jura trazer a insígnia. Turno 40: o credor no palco. | A memória aparece no bloco `<memory>` do turno 40 (por `pinned`, e também por score ≥ 1.9). Se não aparecer, a recuperação está errada. |
| T5.2 | Um turno de conversa casual sem promessa, dívida, segredo ou barganha. | `memories` vem **vazio**. Se toda troca virar memória, o teto/tabela não está sendo respeitado. |
| T5.3 | 30 memórias no jogo, das quais 6 fixadas. | O prompt recebe **8** linhas: 4 fixadas (teto) + 4 por score. Nunca 6+8. |
| T5.4 | Promessa com `dueTurn: 20`; chega o turno 21 sem resolução. | O motor marca `broken` sem o modelo pedir, emite `BondEvent: broke_promise` e injeta o fato no prompt do turno 21. |
| T5.5 | Comparar o tamanho do bloco de histórico antes/depois num jogo com 100+ mensagens. | O bloco encolhe. **Medir, não presumir** — a estimativa de S5.8 é estimativa. |

### S5.8 Custo

**±0 chamadas.** As memórias são emitidas pela chamada do Mestre que já existe; a consolidação roda
dentro do `updateHeavyContext` que já existe.

Em **tokens**, a mudança é grande e é o principal ganho de eficiência da spec. Estimativa de ordem de
grandeza (não medida — ver T5.5):

| bloco | hoje | depois |
|---|---|---|
| histórico | 100 × `ChatMessage` em JSON, ~110-150 tok cada | 12 linhas × ~30 tok |
| memória | não existe | 8 linhas × ~30 tok |
| **total aproximado** | **~12.000 tok** | **~600 tok** |

Marque isso como estimativa e meça no primeiro turno real antes de repetir o número em qualquer
lugar.

---

## S6 — Grafo de afinidade / emoções

### S6.1 O problema em uma frase

`Character.relationships: Record<string, number>` (`types.ts:100`) é um campo **somente-escrita**:
é preenchido na inicialização (`storyInitialization.ts:509,526`), mesclado a cada turno
(`useGameEngine.ts:1159-1161`) e declarado no schema (`gameMaster.prompt.ts:927-937`) — e não é lido
por **nenhum** prompt (o `charactersContext` que o Mestre vê, `gameMaster.prompt.ts:488-495`, tem
`id, name, state, description, stats, inventory` e nada de relacionamento) nem por nenhuma tela.

### S6.2 A mecânica

#### Os eixos — três, e por quê

O usuário nomeou três coisas: *"me gosta X, me odeia X, confia X"*. "Gostar" e "odiar" são **um eixo
com sinal**, não dois. Conjunto mínimo suficiente:

| eixo | faixa | pergunta que responde | o que muda no jogo |
|---|---|---|---|
| `affection` | **−100 … +100** | ele gosta de você? | paciência (S1), preço, ajuda de graça, se ele te procura |
| `trust` | **−100 … +100** | ele acredita em você? | aceitar sua palavra sem prova, contar segredo, entregar objeto |
| `fear` | **0 … 100** | ele acha que você pode machucá-lo? | obediência sob ameaça, fuga, traição pelas costas |

**Por que `fear` é separado e sem sinal:** medo não é o oposto de afeto — dá para amar e temer a
mesma pessoa, e o comportamento resultante é diferente dos dois. O precedente é *Fallout: New Vegas*,
que rastreia **Fame e Infamy em duas trilhas de pontos separadas** e combina as duas numa matriz de
reputação em vez de num único número líquido — *"Both types of reputation are tracked separately, the
combination of which determines one's reputation with any given faction"* (fontes §F6; os limiares
exatos variam por facção, então **não** copie um intervalo numérico de lá). O eixo **com** sinal é o
*relationship rank* de Skyrim, um único inteiro de −4 (Archnemesis) a +4 (Lover) (fontes §F7).

**Por que não um quarto eixo (`respect`):** foi considerado e recusado. Nos casos que um Mestre
consegue distinguir, `respect` se move junto com `trust` quase sempre, e cada eixo a mais multiplica
a chance de o modelo emitir deltas incoerentes. Modelos acadêmicos completos de emoção existem (OCC;
PAD) e são muito mais ricos que três eixos, mas **três eixos é decisão de projeto deste jogo, não
apoio em citação** — a tentativa de ancorar essa escolha numa fonte falhou e está registrada como
**não encontrada** em §F8. É reversível de qualquer forma: acrescentar `respect` depois é um campo
novo, não uma quebra.

#### As faixas nomeadas

O prompt recebe **a faixa**, não o número cru. É a faixa que dita comportamento.

| `affection` | faixa | `trust` | faixa | `fear` | faixa |
|---|---|---|---|---|---|
| ≥ +60 | `devoted` | ≥ +60 | `unconditional` | 0-14 | `none` |
| +25..+59 | `loyal` | +25..+59 | `confiding` | 15-39 | `wary` |
| +8..+24 | `warm` | +8..+24 | `open` | 40-69 | `afraid` |
| −7..+7 | `neutral` | −7..+7 | `neutral` | ≥ 70 | `terrified` |
| −24..−8 | `wary` | −24..−8 | `guarded` | | |
| −59..−25 | `hostile` | −59..−25 | `suspicious` | | |
| ≤ −60 | `nemesis` | ≤ −60 | `betrayed` | | |

#### Quem tem em relação a quem

| aresta | modelada? | eixos | teto |
|---|---|---|---|
| **NPC → jogador** | **sempre** | os 3 | sem teto (é a aresta que o jogo lê) |
| **NPC → NPC** | só entre NPCs que dividiram uma cena; criada preguiçosamente | **só `affection`** | **12 arestas por jogo**; ao estourar, descarta a de menor `|valor|` |
| **jogador → NPC** | **não** | — | — |

A aresta NPC→NPC existe por um motivo só, e ele é suficiente: *"você insultou o Bram na frente da
Sera"*. Isso precisa de afeto e mais nada. Modelar os três eixos entre todos os NPCs custaria tokens
e mudaria quase nada do que o jogador vê.

A aresta jogador→NPC está **fora de escopo por decisão explícita**: os sentimentos do jogador são do
jogador; um número ali seria o motor dizendo ao humano o que sentir.

#### Quem calcula os deltas — o modelo rotula, o motor soma

Um passo separado de "análise de emoção" custaria a 7ª chamada por turno e foi descartado (§0.2). Um
modelo que devolve o **número** produz ioiô — é o que o schema atual permite hoje
(`gameMaster.prompt.ts:927-937` aceita `score` absoluto, sem limite, sem delta). Desenho adotado:

> **O modelo devolve `BondEvent` (um rótulo). O motor devolve o número.**

| `BondEventKind` | `affection` | `trust` | `fear` |
|---|---|---|---|
| `saved_life` | +20 | +15 | 0 |
| `defended_them` | +15 | +10 | 0 |
| `showed_mercy` | +12 | +8 | **−10** |
| `kept_promise` | +10 | +15 | 0 |
| `gave_gift` | +8 | +2 | 0 |
| `helped` | +5 | +3 | 0 |
| `paid_debt` | +5 | +12 | 0 |
| `shared_secret` | +3 | +10 | 0 |
| `refused_request` | −5 | 0 | 0 |
| `threatened` | −8 | −10 | **+20** |
| `lied_caught` | −8 | −25 | 0 |
| `insulted` | −10 | −3 | 0 |
| `broke_promise` | −12 | −25 | +5 |
| `stole_from` | −15 | −30 | +5 |
| `sided_against` | −18 | −15 | +5 |
| `attacked` | −25 | −20 | **+30** |
| `killed_ally` | −45 | −35 | +25 |

#### Limites de variação por turno (o anti-ioiô)

| Limite | Valor |
|---|---|
| eventos por turno, no total | **4** |
| eventos por turno, por vínculo | **2** |
| soma de `|Δaffection|` num vínculo, num turno | **≤ 25** |
| soma de `|Δtrust|` num vínculo, num turno | **≤ 25** |
| soma de `|Δfear|` num vínculo, num turno | **≤ 30** |

**Os tetos valem para TODA origem, não só para o que o modelo emite.** Três caminhos do motor também
produzem delta e entram na mesma contabilidade: o `broke_promise` que S5 dispara sozinho quando uma
promessa vence sem resolução (`dueTurn` estourado), o `+5 fear / −8 affection` de cada uso de
obediência sob ameaça (portão de S6.2), e a fatia de 40% de cada testemunha. Todos passam pelos
mesmos tetos de contagem e de magnitude, na mesma ordem decrescente de magnitude. Se não fosse
assim, um turno poderia empilhar 4 eventos do modelo **mais** os do motor e furar o anti-ioiô pela
porta dos fundos.

**Excedente: o motor NÃO descarta — ele adia.** Truncar e jogar fora tornaria `killed_ally` (−45)
idêntico a `attacked` (−25) na prática: os dois aplicariam −25 e os −20 restantes sumiriam para
sempre, achatando o topo da escala justamente onde ela precisa doer mais. Por isso o resíduo tem
onde morar — três campos novos em `Bond` (S6.3 e bloco A6 de `game-mechanics-types.ts.md`):

```
pendingAffection?: number
pendingTrust?: number
pendingFear?: number
```

A regra, em ordem:

```
1. eventos ALÉM dos tetos de CONTAGEM (4 no turno, 2 por vínculo) são DESCARTADOS.
   Isso é o modelo emitindo demais; não vira resíduo. Mantém-se os de maior magnitude.
2. os eventos que sobraram são somados por eixo, em ordem decrescente de magnitude.
3. aplicado  = clamp(soma, -teto, +teto)          teto = 25 / 25 / 30
   excedente = soma - aplicado                    (mesmo sinal da soma)
   pendingX += excedente
4. no turno seguinte, ANTES de processar bondEvents novos, o motor drena o pending
   contra o MESMO teto do turno; o que não couber continua em pending.
5. o pending zera junto com a decadência: 10 turnos sem evento naquele vínculo e ele
   é descartado. Rancor guardado tem prazo; senão um único evento ficaria pingando
   para sempre.
```

A conta de `killed_ally` (−45 / −35 / +25), num vínculo sem outros eventos:

| turno | `affection` | `pendingAffection` | `trust` | `pendingTrust` | `fear` | `pendingFear` |
|---|---|---|---|---|---|---|
| T (o evento) | **−25** | **−20** | **−25** | **−10** | **+25** | 0 (25 ≤ 30, não sobra) |
| T+1 (dreno) | **−20** | **0** | **−10** | **0** | — | — |
| total | **−45** | | **−35** | | **+25** | |

`killed_ally` leva 2 turnos para se aplicar por inteiro — o que é dramaticamente correto: uma coisa
dessas não termina de acontecer no turno em que acontece. E T6.1 fica **falsificável**, porque o
resíduo é um campo que se pode ler.

**Testemunhas não geram resíduo.** Os 40% de `Δaffection` de uma testemunha são calculados sobre o
delta **nominal** do evento (não sobre o aplicado), passam pelo teto do próprio vínculo dela, e o que
exceder é **descartado**: ela viu uma vez, não vê de novo no turno seguinte. Isso mantém T6.2 exata
(`insulted` −10 ⇒ Sera −4) e evita um segundo livro-caixa de resíduo por testemunha.

#### Testemunhas — o que faz disto um grafo

`BondEvent.witnessIds` (até **3** contabilizados): cada testemunha recebe **40%** do `Δaffection`
(arredondado para zero), no seu próprio vínculo com o jogador. Nada de `trust`, nada de `fear` — as
pessoas julgam o que veem, não o que você prometeu a outro.

É o caminho mais barato para consequência social emergente e atende diretamente ao exemplo do
usuário.

#### Decadência — para a faixa, não para zero

A cada **10 turnos sem interação** com aquele NPC:
- `fear` decai **5 em direção a 0** (o medo passa; a lembrança da ameaça fica na memória, S5);
- `affection` e `trust` decaem **2 em direção à borda da faixa mais próxima de 0**, e **nunca cruzam
  a faixa por decadência**;
- o resíduo (`pendingAffection` / `pendingTrust` / `pendingFear`) é **descartado** no mesmo passo.

> **"A borda mais próxima de 0" é a formulação exata, e ela resolve `neutral`.** Dizer só "em
> direção ao limite da faixa" é **indefinido em `neutral` (−7..+7)**, a única faixa com dois limites
> em lados opostos do zero: um vínculo em +3 decairia rumo a −7 ou a +7? Nenhum dos dois. A borda de
> `neutral` mais próxima de 0 **é o próprio 0**, então em `neutral` a decadência vai a 0 e para lá —
> que é também o valor de um vínculo sem história nenhuma. Nas outras seis faixas a regra é a de
> sempre, porque todas ficam inteiramente de um lado do zero:
>
> | faixa | intervalo | alvo da decadência |
> |---|---|---|
> | `devoted` | ≥ +60 | +60 |
> | `loyal` | +25..+59 | +25 |
> | `warm` | +8..+24 | +8 |
> | **`neutral`** | **−7..+7** | **0** |
> | `wary` | −24..−8 | −8 |
> | `hostile` | −59..−25 | −25 |
> | `nemesis` | ≤ −60 | não decai (ver a exceção abaixo) |
>
> Contas: `neutral` em +3 ⇒ +1 ⇒ 0, para. `neutral` em −5 ⇒ −3 ⇒ −1 ⇒ 0, para. `wary` em −20 ⇒ −18 ⇒
> … ⇒ −8, para. Vale idêntico para `trust`, cujas faixas têm os mesmos intervalos.

Um amigo `loyal` que você abandona escorrega até o piso de `loyal` (+25) e **para lá**.
Relacionamento se desgasta; não se apaga. Sem esta regra, uma campanha longa lava o grafo inteiro de
volta ao neutro e o sistema deixa de significar coisa alguma.

**Exceção — rancor não decai:** vínculos com `affection <= -60` ou `trust <= -60` não decaem. Só
saem de lá por `showed_mercy`, `saved_life` ou `defended_them`.

#### Como o valor MUDA O COMPORTAMENTO

É a parte que importa, e ela tem dois mecanismos.

**(1) Portões do motor — determinísticos, o modelo não pode passar por cima:**

| portão | condição | efeito exato |
|---|---|---|
| paciência (S1) | faixa de `affection` | `patienceMax`: devoted +3, loyal +2, warm +1, neutral 0, wary −1, hostile −2. Ao mudar de faixa, `patience` recebe a **diferença** (`patience += ΔpatienceMax`, com clamp em `[0, patienceMax]`) — **nunca** é restaurada ao máximo, senão um presente viraria um reset de bateria (S1.2, T1.8) |
| não conversa | `affection` = `nemesis` | `NpcSocialState.status = 'refusing'`; nenhuma cena `dialogue` abre com ele |
| ajuda de graça | `trust >= open` **e** `affection >= warm` | o gerador PODE emitir uma opção "o aliado ajuda". O `−1` é o passo "aliado no palco" da tabela de S3.2, aplicado **uma vez** — este portão é a permissão, não um segundo degrau |
| segredos | `trust >= confiding` | memórias `kind: 'secret'` com este NPC como participante ficam alcançáveis através dele |
| preço | faixa de `affection` | multiplicador de mercador: devoted ×0.75, loyal ×0.85, warm ×0.95, neutral ×1.00, wary ×1.10, hostile ×1.30; nemesis não negocia |
| obediência sob ameaça | `fear >= afraid` | uma ação de ameaça ganha `−1` degrau — é a linha "alvo `afraid` sob ameaça" da tabela de S3.2, aplicada **uma vez** — **e cada uso aplica `+5 fear, −8 affection`**, deltas do motor que contam nos tetos por turno de S6.2 |
| traição | `fear >= terrified` **e** `affection <= hostile` | o motor cria um `StoryClock` **oculto** de 6 segmentos, `name: "<Nome> te entrega"` — é a consequência mecânica de governar pelo medo |
| recusa | `affection <= hostile` **ou** `trust <= suspicious` | o Mestre é informado de que este NPC PODE recusar qualquer pedido que lhe custe algo |

**(2) Contrato de comportamento no prompt.** Uma linha por NPC no palco, mais uma tabela por faixa
dizendo o que cada faixa **faz** e o que **recusa**. Faixas dirigem o comportamento; o número
aparece só para o modelo sentir a direção do movimento.

### S6.3 O tipo TypeScript

```ts
export type AffectionBand = 'nemesis' | 'hostile' | 'wary' | 'neutral' | 'warm' | 'loyal' | 'devoted';
export type TrustBand    = 'betrayed' | 'suspicious' | 'guarded' | 'neutral' | 'open' | 'confiding' | 'unconditional';
export type FearBand     = 'none' | 'wary' | 'afraid' | 'terrified';

export type BondEventKind =
  | 'saved_life' | 'defended_them' | 'showed_mercy' | 'kept_promise' | 'gave_gift'
  | 'helped' | 'paid_debt' | 'shared_secret' | 'refused_request' | 'threatened'
  | 'lied_caught' | 'insulted' | 'broke_promise' | 'stole_from' | 'sided_against'
  | 'attacked' | 'killed_ally';

/** Uma aresta do grafo. Chave em GameState.bonds: `${fromId}->${toId}`. */
export interface Bond {
  /** Quem sente. Sempre um NPC. */
  fromId: string;
  /** Por quem. O jogador, ou outro NPC (neste caso só `affection` é usado). */
  toId: string;
  /** −100..+100. */
  affection: number;
  /** −100..+100. Não usado em arestas NPC→NPC. */
  trust: number;
  /** 0..100. Não usado em arestas NPC→NPC. */
  fear: number;
  /**
   * Resíduo do teto por turno. Drenado no turno seguinte, antes dos eventos novos,
   * contra o mesmo teto. Descartado junto com a decadência (10 turnos sem evento).
   * É o que impede `killed_ally` (−45) de virar `attacked` (−25) na prática.
   */
  pendingAffection?: number;
  pendingTrust?: number;
  pendingFear?: number;
  lastEventTurn: number;
  /** A UMA coisa que este NPC guarda a seu respeito. ≤ 12 palavras. Mostrada na UI. */
  note?: string;
}

/** O que o modelo devolve. Ele NUNCA devolve números. */
export interface BondEvent {
  targetId: string;
  kind: BondEventKind;
  /** Até 3 contabilizadas; cada uma recebe 40% do Δaffection. */
  witnessIds?: string[];
  /** Atualiza Bond.note. ≤ 12 palavras. */
  note?: string;
}
```

Onde mora: **`GameState.bonds?: Record<string, Bond>`** (aditivo, cabe no `metaData` leve).

**`Character.relationships` NÃO é removido.** Ele é marcado `@deprecated` e migrado uma vez em
`migrateGameState` (`utils/migration.ts:127`):

```
para cada relationships[targetId] = v  (escala antiga 0..100, 50 = neutro)
    affection = clamp((v - 50) * 2, -100, 100)
    trust     = clamp( v - 50,      -100, 100)
    fear      = 0
```

Depois disso o campo antigo fica no tipo, sem leitor. Remoção fica para uma onda futura, quando
nenhum caminho o escrever mais. Isso mantém a mudança **aditiva**.

### S6.4 A transição de estado

Não há máquina de estados por vínculo — há um pipeline por turno e um relógio de decadência:

```
 [motor] DRENA o resíduo do turno anterior (pendingAffection/Trust/Fear) contra o teto
        │
        ▼
 [modelo, dentro de generateGameTurn]  bondEvents[]  (≤4, rótulos, sem números)
        │
        ▼
 [motor] para cada evento: consulta a TABELA DE DELTAS
        │
        ▼
 [motor] agrupa por vínculo; descarta o que passa dos tetos de CONTAGEM (≤4 no turno, ≤2 por vínculo)
        │
        ▼
 [motor] aplica os tetos de MAGNITUDE (25/25/30); o excedente vai para pendingAffection/Trust/Fear
        │
        ▼
 [motor] testemunhas: 40% do Δaffection NOMINAL em até 3 vínculos adicionais (sem resíduo)
        │
        ▼
 [motor] clampa cada eixo em [-100,100] / [0,100]; recalcula as FAIXAS
        │
        ├── faixa de affection mudou? ──► recalcula NpcSocialState.patienceMax (S1) e
        │                                  aplica a DIFERENÇA em patience (nunca restaura)
        ├── Δtrust <= -20 num turno?   ──► emite MemoryItem kind:'betrayal' (S5)
        └── fear >= 70 e affection <= -25? ──► cria StoryClock oculto de 6 segmentos
        │
        ▼
 [motor, a cada 10 turnos sem interação] decadência para a borda da faixa mais próxima de 0;
                                         o resíduo pendente é descartado
```

| Quem altera | Quando | Evento |
|---|---|---|
| modelo | no turno | emite `bondEvents[]` e `note` |
| motor | pré-turno | drena o resíduo (`pendingAffection`/`pendingTrust`/`pendingFear`) do turno anterior |
| motor | pós-turno | converte, aplica os tetos, **guarda o excedente em `pending*`**, propaga a testemunhas, clampa, recalcula faixas |
| motor | ao cruzar faixa | dispara S1 (paciência, pela diferença) e os portões de S6.2 |
| motor | preguiçoso, ao carregar o NPC | aplica decadência acumulada e **descarta** o resíduo pendente |
| migração | uma vez por jogo | converte `relationships` → `bonds` (`pending*` nascem ausentes) |

### S6.5 O que vai no prompt

```
<bonds>
# How These People Feel About You

${bondRows}
  e.g.  Bram — affection: loyal (+31) · trust: guarded (−11) · fear: none (4)
        holds: you left his brother behind

## What each band DOES and REFUSES. Obey the band, not your instinct to be liked.

| affection    | does                                                   | refuses                                  |
|--------------|--------------------------------------------------------|------------------------------------------|
| devoted      | takes a risk for you unasked; gives before being asked | to let you walk into it alone            |
| loyal        | helps when asked; warns you about things               | to help if it costs them badly           |
| warm         | is glad to see you; small favours are free             | anything that costs money or safety      |
| neutral      | trades, answers, nothing more                          | favours; giving you time you did not buy |
| wary         | keeps the counter between you; short answers           | to be alone with you; to owe you         |
| hostile      | obstructs where it is cheap; talks about you to others | any request that costs them anything     |
| nemesis      | acts against you when it is safe to                    | to speak with you at all                 |

| trust        | does                                                   | refuses                                  |
|--------------|--------------------------------------------------------|------------------------------------------|
| unconditional| acts on your word alone                                | to ask for proof                         |
| confiding    | tells you what they were told not to tell              | to say it where a third person can hear  |
| open         | answers straight                                       | to hand over anything irreversible       |
| neutral      | answers what is public                                 | to speculate; to commit                  |
| guarded      | answers half; changes the subject                      | to name their sources                    |
| suspicious   | wants proof, up front, every time                      | to go first                              |
| betrayed     | assumes you are lying right now                        | every promise you make                   |

| fear         | does                                                   | refuses                                  |
|--------------|--------------------------------------------------------|------------------------------------------|
| none         | says no to your face                                   | nothing out of fear                      |
| wary         | keeps a distance; does not turn their back             | to be cornered                           |
| afraid       | complies while you are in the room                     | to be seen complying                     |
| terrified    | complies, and looks for someone stronger than you      | to ever forgive it                       |

## Emitting bond events
Return LABELS, never numbers. The engine owns the numbers. At most 4 events per turn.
Include witnessIds for anyone ON STAGE who saw it — they judge what they see.
If nothing happened that would move a real person, return nothing. Most turns move nothing.
</bonds>
```

Adição ao schema (**substitui** `updatedCharacters[].relationships`,
`gameMaster.prompt.ts:927-937`):

```json
"bondEvents": {
  "type": "array",
  "maxItems": 4,
  "items": {
    "type": "object",
    "properties": {
      "targetId": { "type": "string", "description": "The character who FEELS it (an NPC)." },
      "kind": { "type": "string", "enum": ["saved_life","defended_them","showed_mercy","kept_promise","gave_gift","helped","paid_debt","shared_secret","refused_request","threatened","lied_caught","insulted","broke_promise","stole_from","sided_against","attacked","killed_ally"] },
      "witnessIds": { "type": "array", "items": { "type": "string" }, "maxItems": 3 },
      "note": { "type": "string", "description": "The one thing they now hold about the player. Max 12 words." }
    },
    "required": ["targetId","kind"]
  }
}
```

### S6.6 Como aparece para o jogador

- **Anel no chip do avatar** de cada NPC presente: arco contínuo para `affection` (verde → cinza →
  vermelho), arco tracejado interno para `trust`, e um ponto vermelho no canto quando
  `fear >= afraid`.
- **Tocar o chip** abre um cartão com as três faixas **em palavras** — *"Leal · Reservado · Sem
  medo"* — e a `note` (*"guarda: você deixou o irmão dele para trás"*).
- **Nunca números na UI de jogo.** Números transformam a história num moedor de otimização — o modo
  de falha do medidor de amizade em jogos de simulação social. Palavras mantêm o jogo sendo uma
  história. Os números ficam disponíveis apenas num painel de depuração.
- **Mudança de faixa** produz uma linha `SYSTEM`: *"Bram passou a confiar em você."* Só a mudança de
  **faixa**, nunca o delta.

### S6.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T6.1 | O Mestre emite `{kind:'killed_ally', targetId:'bram'}` no turno T. | **No turno T:** `affection` cai **25** (teto), não 45, **e `pendingAffection === -20`**; `trust` cai 25 e `pendingTrust === -10`; `fear` sobe 25 e `pendingFear` fica 0 (25 ≤ 30). **No turno T+1, sem novo evento:** `affection` cai mais **20** e `pendingAffection === 0`; `trust` cai mais 10 e `pendingTrust === 0`. Total −45/−35/+25. Se cair 45 de uma vez, o teto não existe; se parar em −25 e o `pending` não existir, o excedente foi descartado e `killed_ally` virou um `attacked`. |
| T6.2 | `{kind:'insulted', targetId:'bram', witnessIds:['sera']}`. | Bram −10 de `affection`; **Sera −4** (40% do delta **nominal**), e `pendingAffection` de Sera continua ausente. Se Sera não mudar, as testemunhas não estão implementadas. |
| T6.3 | Bram em `loyal` (+31). 30 turnos sem interação. | `affection === 25` (piso de `loyal`), **não** 25→ neutro. A decadência parou na faixa. |
| T6.6 | Vínculo em `neutral` com `affection === +3`. 20 turnos sem interação. | `affection === 0` e para em 0 — **não** vai a +7 nem a −7. É o caso que "em direção ao limite da faixa" deixava indefinido. |
| T6.4 | `affection` de um NPC cai para −65 (`nemesis`). | `NpcSocialState.status === 'refusing'`; nenhuma cena `dialogue` abre com ele; e o vínculo **não** decai mais. |
| T6.5 | Um NPC atinge `fear = 75` com `affection = -30`. | Um `StoryClock` **oculto** de 6 segmentos é criado com `name` contendo o nome dele. Governar pelo medo tem prazo. |

### S6.8 Custo

**±0 chamadas.** `bondEvents` substitui `updatedCharacters[].relationships`, que já viaja na resposta
do Mestre. A saída fica ligeiramente **menor** (um rótulo em vez de um par `targetId`/`score`).
Entrada: ~+120 tokens do bloco `<bonds>` com 3 NPCs — a tabela de faixas é constante e é candidata
óbvia a cache de prompt.

---

## S7 — Cache de cenário visitado

### S7.1 O problema em uma frase

A imagem de fundo **já** é cacheada (`useGameEngine.ts:404`), mas o resto da cena não: ao voltar, o
grid é reconstruído do zero com uma sala vazia (`useGameEngine.ts:1330-1339`, chamando
`createInitialGridSnapshot` em `:1336`) e o Mestre só recebe a `description` estática do
`Location` (`gameMaster.prompt.ts:522`) — então o baú que você abriu está fechado e o guarda que
você matou está de pé.

### S7.2 A mecânica

#### A chave de identidade

**É `Location.id`, e ela já funciona.** O prompt já instrui a reusar o ID exato de um local conhecido
(`gameMaster.prompt.ts:636-655`) e o motor já preserva `backgroundImage` ao atualizar um local
(`useGameEngine.ts:1127-1131`). O defeito não é identidade — é **estado**. Portanto: mesma chave,
objeto novo.

`LocationSnapshot` é **um por local**, sobrescrito na saída. Não é um histórico — histórico já existe
e é o `GridSnapshot`, que é por mensagem (`types.ts:538-555`).

#### O que é persistido

| campo | conteúdo | por que sobrevive |
|---|---|---|
| `canonicalDescription` | a **única** descrição usada em toda revisita | impede o local de ser reinventado com outra mobília a cada volta |
| `elements` | `GridElement[]` — a mobília tática | o mapa não recomeça vazio |
| `elementStates` | `Record<elementId, ElementState>` | o baú aberto continua aberto |
| `npcPlacements` | `{ characterId, position, state }[]` | quem estava aqui e **onde** |
| `playerChanges` | ≤ **6** frases de ≤ 12 palavras | *"você arrombou a porta do fundo"* — as marcas do jogador |
| `exits` | `{ toLocationId, label }[]` | as saídas não se reinventam |
| `danger` | `'safe' | 'watched' | 'hostile'` | o que aconteceu aqui muda como entrar aqui |
| `timeOfDay` | `'dawn' | 'day' | 'dusk' | 'night'` | a única deriva sensorial permitida |
| `lastVisitTurn`, `visitCount` | inteiros | dirigem a tabela de deriva |

#### O que legitimamente MUDA entre visitas — a tabela de deriva

Um local que nunca muda é um museu; um que sempre muda é um local novo. Não há relógio de parede
neste jogo — `turnCount` é o único tempo que existe, e hoje ele é decorativo (`gameMaster.prompt.ts:523`).
Então a deriva é orçada em turnos:

```
elapsed = turnCount − snapshot.lastVisitTurn
```

##### Passo 0 da deriva: reconciliar com o estado vivo (roda em TODO `elapsed`, inclusive 0)

O snapshot é uma **cópia congelada**; a autoridade sobre onde um personagem está **hoje** é
`Character.locationId` e `Character.state` (`types.ts:97,101`). Antes de qualquer regra de `elapsed`,
o motor **descarta** todo `NpcPlacement` que o estado vivo já contradiz:

```
descarta o placement se:
  a) não existe gameState.characters[characterId]                      (personagem apagado)
  b) characters[characterId].locationId !== este locationId            (ele está noutro lugar)
  c) characters[characterId].state ∈ {'dead', 'unconscious'}           (ele não se levanta sozinho)

  em (c), se a morte aconteceu NESTE local, o motor acrescenta uma linha a playerChanges
  em vez de simplesmente sumir com o corpo.
```

Sem este passo, o cenário é concreto e ruim: Bram está na taverna no snapshot; o jogador o encontra
na floresta e **o mata**; volta à taverna com `elapsed = 3` ⇒ deriva zero ⇒ o grid é reconstruído do
snapshot e **põe Bram morto de volta na sala**. A tabela de `elapsed` abaixo só remove `withdrawn` e
só a partir de 5, então ela nunca pegaria este caso. O passo 0 pega, e roda **sempre**, porque
`elapsed < 5` significa "o ambiente não mudou", não "os fatos não mudaram".

| `elapsed` | o que o motor permite mudar |
|---|---|
| **< 5** | **nada** além do passo 0. Mesma descrição, mesmos elementos, mesmas posições. "Você acabou de sair daqui." |
| **5 – 14** | NPCs com `NpcSocialState.status === 'withdrawn'` podem ter ido embora — o motor os remove e registra o `whereNext` de S1. **`silent` nunca é removido** (S1: o guarda no posto e o mercador na loja ficam calados, não vão embora). Nada mais muda. |
| **15 – 39** | o anterior, mais: `timeOfDay` avança **um** passo (dawn→day→dusk→night→dawn). O Mestre é instruído a **reacender** a cena, não a redescrevê-la. |
| **≥ 40** | o anterior, mais: **uma** vaga de deriva — exatamente **um** fato novo pode ser acrescentado, de tipo `occupant | repair | notice`. Um. |
| qualquer, se o `payoff` de um `StoryClock` nomeou este local | forçado: `danger` é recalculado e a consequência entra em `playerChanges` |

**Nunca derivam, em nenhum `elapsed`:** `elementStates` alterados pelo jogador, `playerChanges`, e
mortes. O precedente e a cautela vêm do *cell reset* da Bethesda: uma célula não limpa reaparece
depois de **10 dias** de jogo (`iHoursToRespawnCell`, 240 h) e uma limpa depois de **30**
(`iHoursToRespawnCellCleared`, 720 h) — mas o reset tem uma isenção explícita: *"Any object flagged
to NOT 'Respawn' does not reset"* (fontes §F9). Aqui `playerChanges` e `elementStates` são
exatamente esses objetos marcados para não renascer.

#### Como o Mestre é informado

Bloco `<revisit>`, injetado **somente** quando `visitCount >= 1`, com exatamente as três coisas que o
usuário pediu — *"você já esteve aqui, foi assim, e você fez isto"*:

```
<revisit>
You have been here ${visitCount} times. Last visit: turn ${lastVisitTurn} (${elapsed} turns ago).

CANON — do not contradict, do not re-describe at length:
${canonicalDescription}

YOUR MARKS — things the player did to this place, still true:
${playerChanges.join('; ')}

STATE:
${elements.map(e => `[${e.symbol}] ${e.name} — ${elementStates[e.id]}`).join('\n')}

WHO WAS HERE: ${npcPlacements.map(p => `${name(p)}${p.gone ? ` (gone — ${p.whereNext})` : ''}`).join(', ')}
LIGHT: ${timeOfDay}   MOOD: ${danger}
DRIFT ALLOWANCE: ${driftSlots} new fact(s), of type: ${allowedDriftTypes.join(' | ')}

## THE RULE FOR RE-ENTRY
Open with ONE sentence that names a MARK or a CHANGE. Never re-describe the room.
  WRONG: "The tavern is warm and low-ceilinged, smelling of ale and woodsmoke..."
  RIGHT: "The back door you broke is still hanging by one hinge, and someone has nailed a
          notice to it."
</revisit>
```

A regra final é o coração do sistema: **a narração de reentrada é uma frase sobre a diferença, não um
parágrafo sobre a sala.**

#### A ordem de re-hidratação (motor, determinística)

Ao `locationChange` apontar para um local com `visitCount >= 1`:

```
1. carrega LocationSnapshot ; ausente → caminho normal de primeira visita
2. reusa Location.backgroundImage                          (já funciona hoje, :404)
3. RECONCILIA: passo 0 da deriva — descarta placements que o estado vivo contradiz
   (locationId diferente, state dead/unconscious, personagem inexistente)
4. aplica a tabela de deriva por `elapsed` (5-14 remove 'withdrawn'; nunca 'silent')
5. reconstrói o GridSnapshot a partir de snapshot.elements + os placements que SOBRARAM
   → NÃO chama updateGridPositions          (−1 chamada de LLM)
   → NÃO chama createInitialGridSnapshot    (que hoje inventa uma sala vazia, :1336)
6. SÓ AGORA abre a cena: zera topicsCovered/refusedDemands e aplica a regen de
   paciência (S1) — somente aos NPCs que continuaram no palco depois de 3 e 4
7. injeta <revisit>
```

> **A ordem 4 → 6 é obrigatória, e §8 a registra.** A deriva de S7 pergunta *"quem ainda estava aqui
> quando o jogador voltou"* e lê o `status` **gravado na saída**; a regeneração de S1 pergunta *"quem
> está disposto a falar agora"* e só faz sentido para quem está no palco. Se a regen rodasse antes,
> ela levaria um NPC de `withdrawn` a `engaged` (S1.4: regen ≥ 2 e `affection > −60`) e a deriva não
> teria mais ninguém para remover — **reprovando T7.4**, onde o NPC saiu no turno 12, o jogador volta
> no turno 25 e `floor(13/3) = 4` de regen bastaria para reengajá-lo. Com a ordem correta T7.4 passa
> (`gone === true`) **e** T1.4 continua passando: a regen do NPC roda quando o jogador o encontra no
> `whereNext`, que é onde ele está.

O passo 3 é o único caminho pelo qual o snapshot cede à realidade. Tudo o mais nele é canônico.

**A escrita** acontece quando o jogador sai — no ramo `locationChange` de `useGameEngine.ts:1168-1170`.
Uma escrita por saída, custo zero por turno.

### S7.3 O tipo TypeScript

```ts
export type ElementState = 'intact' | 'opened' | 'broken' | 'burned' | 'taken' | 'locked';
export type LocationDanger = 'safe' | 'watched' | 'hostile';
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
export type DriftType = 'occupant' | 'repair' | 'notice';

export interface NpcPlacement {
  characterId: string;
  position: GridPosition;
  state: Character['state'];
  /** true quando a deriva o removeu; whereNext vem de NpcSocialState (S1). */
  gone?: boolean;
  whereNext?: string;
}

/** UM por local. Sobrescrito na saída. Não é histórico — histórico é GridSnapshot. */
export interface LocationSnapshot {
  locationId: string;
  gameId: string;
  /** A descrição usada em TODA revisita. Só muda por consequência, nunca por reescrita. */
  canonicalDescription: string;
  elements: GridElement[];
  elementStates: Record<string, ElementState>;
  npcPlacements: NpcPlacement[];
  /** ≤ 6 itens, ≤ 12 palavras cada. Nunca derivam. */
  playerChanges: string[];
  exits: { toLocationId: string; label: string }[];
  danger: LocationDanger;
  timeOfDay: TimeOfDay;
  lastVisitTurn: number;
  visitCount: number;
}
```

Persistência: **store novo `locationSnapshots`**, índice `by_game_id`, mesmo bump de `DB_VERSION 3 →
4` que S5 (`db.ts:6`, `:18-25`, `:41-67`). Em `GameState`,
`locationSnapshots?: Record<string, LocationSnapshot>` (chave = `locationId`), destruturada para fora
do `metaData` em `db.ts:97` (`saveGame`) **e em `db.ts:142` (`saveGameMeta`)**, junto das outras
coleções pesadas — e re-hidratada **explicitamente depois do spread** de `metaData` em `db.ts:202-209`,
senão a cópia velha vence. Detalhe em B4 de `game-mechanics-types.ts.md`.

Um snapshot **não guarda imagem** — `backgroundImage` continua em `Location` e já é cacheado
(`useGameEngine.ts:404`). São ~5 KB por local; 30 locais ≈ 150 KB. O peso do sistema está na
frequência de escrita, não no tamanho — e é por isso que o ponto de `saveGameMeta` acima é o que
importa.

### S7.4 A transição de estado

```
 primeira entrada num local
        │  visitCount = 0
        ▼
 [caminho normal] gera fundo, gera grid, descreve
        │
        ▼
 [ao sair: locationChange, useGameEngine.ts:1168]
        │  grava LocationSnapshot: canonical, elements, elementStates,
        │  npcPlacements, playerChanges, exits, danger, timeOfDay
        │  visitCount++, lastVisitTurn = turnCount
        ▼
   ┌─────────────────── local dormente ────────────────────┐
   │                                                        │
   ▼                                                        │
 [reentrada]  elapsed = turnCount − lastVisitTurn           │
   │                                                        │
   ├─ passo 0 (SEMPRE) ─► descarta placements que o estado   │
   │                      vivo contradiz: outro locationId,  │
   │                      state dead/unconscious, inexistente│
   ├─ elapsed < 5    ─► nada além do passo 0                 │
   ├─ 5..14          ─► NPCs 'withdrawn' saem ('silent' fica)│
   ├─ 15..39         ─► + timeOfDay avança 1                 │
   └─ >= 40          ─► + 1 vaga de deriva                   │
   │                                                        │
   ▼                                                        │
 rehidrata grid do snapshot (−1 chamada), injeta <revisit>,  │
 e SÓ ENTÃO aplica a regen de paciência de S1 (§8) ──────────┘
```

| Quem altera | Quando | Evento |
|---|---|---|
| motor | ao sair do local | grava/sobrescreve o `LocationSnapshot` |
| motor | ao reentrar | calcula `elapsed`, aplica a deriva, rehidrata o grid |
| modelo | dentro do turno | devolve `locationUpdate` com `playerChanges` novos e `elementStates` alterados |
| motor | quando um `payoff` de relógio nomeia o local | recalcula `danger`, injeta em `playerChanges` |

### S7.5 O que vai no prompt

Além do bloco `<revisit>` acima, a adição ao `gmResponseSchema`:

```json
"locationUpdate": {
  "type": "object",
  "description": "Changes to the CURRENT location that must survive until the player returns.",
  "properties": {
    "playerChanges": {
      "type": "array",
      "items": { "type": "string" },
      "maxItems": 2,
      "description": "New permanent marks the player left. Max 12 words each. Most turns: none."
    },
    "elementStates": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "symbol": { "type": "string" },
          "state": { "type": "string", "enum": ["intact","opened","broken","burned","taken","locked"] }
        },
        "required": ["symbol","state"]
      }
    },
    "danger": { "type": "string", "enum": ["safe","watched","hostile"] },
    "driftFact": {
      "type": "string",
      "description": "ONLY when DRIFT ALLOWANCE > 0. Exactly one new fact, of an allowed type. Max 15 words."
    }
  }
}
```

### S7.6 Como aparece para o jogador

- **Cabeçalho do local**: `Taverna do Sopro do Dragão · 3ª visita`. O número de visitas é a promessa
  de que o jogo se lembra.
- **Painel de marcas** dentro do mapa: uma lista curta *"o que você fez aqui"* — as `playerChanges`.
  É a prova visível de que o mundo guardou.
- **O mapa abre já povoado** com os elementos e as posições do snapshot, sem tela de carregamento e
  sem sala vazia. Hoje ele abre vazio (`:1336`) — a diferença é imediatamente perceptível.
- **Elemento alterado** no grid usa um símbolo com risco (baú aberto, porta quebrada) e o estado
  aparece no popup.
- **Nada de "carregando cenário"** numa revisita: nem imagem, nem grid, nem descrição precisam de
  chamada.

### S7.7 Como testar

| # | Caso | Falsificação |
|---|---|---|
| T7.1 | O jogador abre um baú na Taverna, sai, volta 3 turnos depois. | `elementStates['B'] === 'opened'`; o grid vem do snapshot; **`updateGridPositions` não é chamado**. Se o baú estiver fechado, a persistência falhou. |
| T7.2 | Volta com `elapsed === 2`. | `timeOfDay` **inalterado**, nenhum NPC removido, nenhuma vaga de deriva. Se o Mestre redescrever a sala inteira, a regra de reentrada não foi aplicada. |
| T7.3 | Volta com `elapsed === 50`. | `timeOfDay` avançou 1 passo, `driftSlots === 1`; o Mestre acrescenta **exatamente um** fato novo. Dois fatos = bug. |
| T7.4 | Um NPC saiu (`withdrawn`) no turno 12 com `whereNext: "no mercado"`; o jogador volta ao local original no turno 25 (`elapsed === 13`). | O NPC **não** está lá; `npcPlacements[].gone === true` e o `whereNext` aparece no `<revisit>`. A regen de S1 daria `floor(13/3) === 4` de paciência e o levaria a `engaged` — se ela rodar **antes** da deriva, o NPC volta a aparecer na sala e este teste reprova. A ordem correta (deriva → regen) está em S7.2 e em §8. |
| T7.5 | Contar chamadas de LLM no turno de reentrada num local visitado. | **4 em vez de 5** (grid não roda). Se rodar 5, a rehidratação não substituiu o caminho de grid. |
| T7.6 | Bram consta em `npcPlacements` da Taverna. O jogador o encontra na Floresta e o mata (`state === 'dead'`, `locationId === 'floresta'`). Volta à Taverna com `elapsed === 3`. | Bram **não** é reconstruído no grid — o passo 0 o descarta por (b) **e** por (c), mesmo com a deriva zerada por `elapsed < 5`. Se ele reaparecer de pé na sala, a rehidratação está sobrescrevendo o estado vivo com uma cópia congelada. |
| T7.7 | Um `gatekeeper` chegou a `patience === 0` na porta da Cidadela (`status === 'silent'`). O jogador volta com `elapsed === 10`. | O guarda **continua** no grid e em `npcPlacements`. A faixa 5-14 remove `withdrawn`, nunca `silent`. Se a porta ficar sem guarda, o jogador ganhou o obstáculo de graça por ter insistido. |

### S7.8 Custo

| momento | hoje | depois |
|---|---|---|
| turno de reentrada num local visitado | 5 chamadas + grid inventando sala vazia | **4 chamadas** (−1: grid rehidratado) |
| imagem de fundo na reentrada | já 0 (`:404`) | 0 |
| demais turnos no local | 5 | 5 |
| escrita do snapshot | — | 0 chamadas (uma escrita em IndexedDB na saída) |

Além disso o prompt encolhe: o `<revisit>` (~150 tokens) substitui a reinvenção do local pelo modelo,
que hoje custa mais em saída do que isto custa em entrada.

---

## 8. Matriz de precedência — quem vence quando dois sistemas disparam

Regra geral: **o motor decide; o modelo narra.** Quando dois sistemas do motor querem o mesmo turno:

| Situação | Vence | Por quê |
|---|---|---|
| `patience <= 0` **e** `spent < hardLimit` | **S1 (paciência)** | O NPC encerra a conversa; a cena segue com quem ficou. Só fecha se o palco esvaziar. |
| `spent >= hardLimit` **e** paciência sobrando | **`SceneBudget`** | Fecha `budget_exhausted`. A paciência **não** é restaurada — reabrir não reseta, e reengajar devolve só a regen por ausência (S1.2, T1.5). |
| Ambos no mesmo turno | **S1** | O NPC fala a última linha; **então** a cena fecha. Uma saída de NPC é mais concreta que um corte do mundo. |
| `patience <= 0` **e** o NPC é `gatekeeper`/`merchant`/ocupante do local | **`silent`, não `withdrawn`** | Encerrar a conversa não é abandonar o posto. Ele fica no grid e em `participantIds`; `whereNext` não é exigido (S1.2). |
| Mudança de faixa de `affection` (S6) **e** `patienceMax` recalculado | **diferença, nunca restauração** | `patience += ΔpatienceMax`, com clamp. Restaurar ao máximo seria um segundo caminho de reset — o mesmo bug que T1.5 falsifica (T1.8). |
| Recusa (S4) **e** cena em `closing` | **S4** | Recusa não consome turno → `spent` não muda → a cena **não** fecha nesta entrada. |
| `StoryClock` cheio **e** cena em `closing` | **relógio** | O `payoff` dispara primeiro; a cena fecha como `escalated`, não como `budget_exhausted`. |
| `escalation === 6` **e** `spent < softLimit` | **S2 (escalada)** | A batida de decisão é forçada independentemente do orçamento. Combate não espera o soft limit. |
| `escalation >= 3` **e** a ação é agressiva | **S2, e SÓ S2** | A pressão de combate é paga **uma única vez**, nas chances de S2.2(b). `escalation` **não** é passo da escada de S3 — somar os dois daria good 30 / bad 15 onde S2 sozinha dá 25/25, invertendo a assimetria calibrada. Ver a nota em S3.2. |
| `finalRung > 6` | **S4 (veto)** | Não é difícil, é impossível. Nunca vira `rung 7`. |
| Delta de vínculo acima do teto de **magnitude** (S6) | **teto, com resíduo** | O motor aplica o teto e guarda o excedente em `Bond.pendingAffection`/`pendingTrust`/`pendingFear`; o resíduo é drenado no turno seguinte, antes dos eventos novos. Sem o resíduo, `killed_ally` (−45) seria idêntico a `attacked` (−25). |
| Delta de vínculo acima do teto de **contagem** (S6: 4 no turno, 2 por vínculo) | **descarte** | Aqui não há resíduo: é o modelo emitindo demais, não a ficção pesando mais. Ficam os de maior magnitude. |
| Vínculo movido pelo modelo **e** pelo motor no mesmo turno (S5 `broke_promise` por `dueTurn`, `+5 fear/−8 affection` de ameaça, fatia de testemunha) | **os tetos, sobre a soma de TODAS as origens** | Um único livro-caixa por vínculo por turno. Contar só o que o modelo emitiu deixaria o motor furar o anti-ioiô pela porta dos fundos. |
| Passo de degrau concedido por um portão de S6 (aliado `warm`, alvo `afraid`) | **a tabela de S3.2, uma vez** | O portão é a **permissão** para o gerador propor a opção; o `−1` é a linha correspondente da tabela de S3.2. Somar os dois gastaria o teto de facilitação inteiro num único fato. |
| Mais de 4 memórias fixadas (S5) | **promessas abertas mais antigas** | As demais disputam pelo score. |
| Deriva de local (S7) **e** `payoff` de relógio nomeando o local | **relógio** | Consequência sempre vence ambiente. |
| Snapshot de local (S7) **e** `Character.locationId`/`state` vivos | **estado vivo** | O passo 0 da deriva descarta o placement de quem mudou de lugar ou está `dead`/`unconscious`, em **todo** `elapsed`. O snapshot é cópia; o personagem é a fonte (T7.6). |
| Deriva de local (S7) **e** regen de paciência (S1) na mesma reentrada | **S7 primeiro** | A deriva lê o `status` gravado na saída; a regen só roda para quem sobrou no palco. Invertido, a regen levaria um `withdrawn` a `engaged` e a deriva não teria quem remover — **reprovando T7.4**. |
| S4 recusa **e** S1 gastaria paciência | **S4** | Recusa não gasta nada de ninguém. |

Ordem de execução dentro do turno (importa para os empates acima). **A ordem abaixo é a do código,
não uma ordem lógica inventada aqui** — `analyzeCustomAction` roda em
`components/ActionInput/ActionInput.tsx:142`, **antes** de `onSendMessage`, e
`classifyAndProcessPlayerInput` roda em `hooks/useGameEngine.ts:1059`, **dentro** de
`handleSendMessage` (`:1042`). O julgamento vem primeiro; é isso que permite a recusa poupar 4
chamadas em vez de 3:

```
0  entrada do jogador
1  ação digitada? → analyzeCustomAction: ruling (S4) + rung (S3)   [chamada 1 — ActionInput.tsx:142]
   └─ verdict 'refuse' → PARA AQUI. Nada é consumido.
      Poupa 4 chamadas: os passos 2, 5, 7 e 8 abaixo.
      (opção clicada pula este passo: o turno começa no 2 e custa 5 chamadas)
2  classifyAndProcessPlayerInput                                   [chamada 2 — useGameEngine.ts:1059]
3  motor: passos de dificuldade → goodChance/badChance;
   em combate, os modificadores de escalada de S2.2(b) entram AQUI, uma vez só → OutcomeDegree
4  motor: paciência (S1, com o piso do aviso), escalada (S2), relógios, spent++
5  generateGameTurn — narra o resultado JÁ RESOLVIDO               [chamada 3 — :1116]
6  motor: drena resíduo de vínculo, aplica bondEvents (S6), memórias (S5, ≤2), estados
7  updateHeavyContext + consolidação de memória (S5)                [chamada 4 — :1291]
8  grid: do cache (S7) se revisita, senão updateGridPositions       [chamada 5 ou 0 — :1346]
9  generateActionOptions com degraus (S3)                           [chamada 6 — ActionInput.tsx:92]
```

E, dentro do passo 4, quando o turno **muda de local**, a sub-ordem de S7.2 é obrigatória:

```
4a  carrega LocationSnapshot
4b  passo 0: descarta placements que Character.locationId/state contradizem   (S7, T7.6)
4c  tabela de deriva por `elapsed`  — remove 'withdrawn', nunca 'silent'      (S7, T7.7)
4d  reconstrói o grid com o que sobrou
4e  abre a cena: zera topicsCovered/refusedDemands e aplica a REGEN de S1     (S1, T1.4/T7.4)
```

## 9. Custo total, somado

| cenário | hoje | com os 7 sistemas | delta |
|---|---|---|---|
| turno normal, opção clicada | 5 | **5** | 0 |
| turno normal, ação digitada | 6 | **6** | 0 |
| ação digitada e **recusada** | 6 | **2** | **−4** |
| ↳ as 4 poupadas, nomeadas | — | classify (`:1059`), Mestre (`:1116`), heavyContext (`:1291`), grid (`:1346`) | mesmo número em §8 e em S4.8 |
| ↳ as 2 restantes, nomeadas | — | `generateActionOptions` (já gasta no início do turno) e `analyzeCustomAction` (é ela que produz o veredito) | — |
| turno de **reentrada** em local visitado | 5 | **4** | **−1** |
| rodada 7 de combate (batida de decisão) | 5 | 5 (com saída menor) | 0 |

**Nenhum sistema adiciona uma chamada.** Todos os campos novos viajam nas 6 chamadas que já existem.
Em tokens, o efeito líquido é fortemente negativo (S5 corta o bloco de histórico; S7 corta a
reinvenção do local), mas isso é estimativa e precisa ser medido (T5.5).

## 10. Ordem de implementação sugerida para a Onda 2

Dependências reais entre os sistemas:

```
S3 (dificuldade) ──┬──► S4 (veto)          S4 precisa da escada para saber o que é "impossível"
                   │
S6 (vínculos) ─────┼──► S1 (paciência)     patienceMax lê a faixa de affection
                   │
S5 (memória)  ─────┴──► S6                 'betrayal' vira memória; memória alimenta `note`

S2 (combate)  ──── independente; precisa de S3 só como PRODUTOR de goodChance/badChance,
                   sobre os quais a escalada aplica seus modificadores (S3 não conhece escalada)
S7 (cenário)  ──── independente, só toca S1 para o `whereNext`
```

Ordem recomendada, em 3 blocos que podem ser paralelizados entre si:

| bloco | sistemas | por quê juntos |
|---|---|---|
| **A** | S3 → S4 | Mesma chamada (`analyzeCustomAction`), mesmo schema, mesma UI de confirmação. Fazer separado significa mexer duas vezes no mesmo arquivo. |
| **B** | S6 → S1 | S1 lê as faixas de S6. Ambos vivem no `metaData` leve, ambos entram na resposta do Mestre. Nenhum precisa de store novo. |
| **C** | S5 + S7 | Os dois exigem `DB_VERSION 3 → 4` e stores novos. Fazer o bump uma vez só. |
| **D** | S2 | Depende de S3 apenas porque a escalada modifica os `goodChance`/`badChance` que S3 deriva do degrau — a dependência é de dado, não de código, e é de mão única (S3 não tem passo de escalada; §8). Último, ou paralelo ao C. |

**Trabalho de código que precisa acontecer em qualquer ordem, antes de tudo:**
`Character.state` voltar para `'idle'` (B5). É uma linha, conserta um defeito que envenena todos os
prompts, e S2 depende dela para funcionar.
