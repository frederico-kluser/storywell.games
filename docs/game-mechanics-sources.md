# Fontes de `docs/game-mechanics-spec.md`

> **Regra deste arquivo:** só entra aqui o que foi **aberto e lido**. Toda citação entre aspas foi
> copiada da página indicada. Onde a busca falhou, está escrito que falhou — **§F8 é um "não
> encontrado" e continua sendo um "não encontrado"**; a decisão de projeto que ele apoiaria está
> marcada na spec como decisão sem citação.
>
> **Consulta:** 2026-08-06, via `deep-orchestrator/scripts/brave-search.sh` + leitura das páginas.
>
> **Como ler as divergências:** nenhuma fonte abaixo é copiada literalmente para o jogo. Cada uma tem
> uma seção **"o que foi mudado e por quê"**. Um agente da Onda 2 que precise decidir um caso não
> previsto deve seguir a **spec**, não a fonte — a fonte explica a origem do número, não o contrata.

---

## §F1 — Paciência de NPC como estatística (S1)

**The Angry GM, "Resolving Social Actions"** (27/10/2023)
<https://theangrygm.com/resolving-social-actions/>

Citações verificadas:

> "Narratively, Patience determines when a non-player character is done with the players' characters'
> bullshit."

> "Mechanically, Patience sets a failure stat on the whole encounter."

> "For moderate difficulty, assume an NPC is patient enough to put up with a half-dozen social actions
> before they shut down."

Apoio, mesma doutrina, outros artigos do mesmo autor:

- **"The Whatever Stat"** (18/03/2020) — <https://theangrygm.com/the-whatever-stat/>
  > "It's called Impatience and it measures how tired an NPC is of listening to the heroes' bulls$&%.
  > Once it hits a given threshold – depending on the difficulty of the encounter – the NPC won't
  > listen to anything the players say, and all social interaction attempts against the NPC fail."
- **"Mental Models in Roleplaying Games"** — <https://theangrygm.com/mental-models/>
  > "Every NPC also has a Patience score that determines how long they'll tolerate the characters'
  > bullshit."
- **"Ask Angry: The Quest for the Holy Social Encounter System Grail"** (19/03/2020) —
  <https://theangrygm.com/ask-angry-social-encounter-grail/> — descreve o NPC com objeções, incentivos
  e "dwindling level of patience".

**Ressalva importante, registrada porque muda como o número deve ser lido:** no mesmo artigo o autor
diz que normalmente **não** escreve Patience como número ("I just wing it"). Portanto **≈6 não é um
valor publicado de stat block — é orientação de mesa.** É por isso que S1 não usa 6 como valor único:
6 é o meio da faixa `BASE_BY_ROLE` (2 a 8), com `bystander` em 4 e `patron` em 6.

**O que foi mudado e por quê**

| Fonte | S1 | Motivo |
|---|---|---|
| um número, "meia dúzia", por encontro | `BASE_BY_ROLE` de 2 a 8 por **papel na cena** | um motor precisa de valor determinístico; o papel é o que o jogo já sabe do NPC |
| Patience é do **encontro** | `NpcSocialState.patience` é do **personagem** e persiste entre cenas | fecha o buraco de resetar o NPC reabrindo a conversa (teste T1.5) |
| "failure stat" do encontro | zerar produz **saída diegética** com `whereNext`, não falha | um NPC que some sem endereço é fio narrativo perdido |
| GM improvisa o decremento | tabela `SocialMove` → custo, aplicada **pelo motor** | o modelo rotula, o motor conta (separação de poderes) |

---

## §F2 — Trilha de escalada de combate (S2)

**13th Age SRD, "Combat Rules"** — <https://www.13thagesrd.com/combat-rules/>

> "At the start of the second round, the GM sets the escalation die at 1. Each PC gains a bonus to
> attack rolls equal to the current value on the escalation die. Each round, the escalation die
> advances by +1, to a maximum of +6."

Confirmação independente do mesmo texto: **Toolkit13 SRD, "Combat Sequence"** —
<https://www.toolkit13.com/srd/combat-rules/combat-sequence>

**Pelgrane Press, "13th Age FAQ"** (24/11/2025) — <https://pelgranepress.com/2025/11/24/13th-age-faq-2/>
> "starting on the second round, the GM places a big 6-sided die on the table with the 1 facing up"

**O que foi mudado e por quê**

| Fonte | S2 | Motivo |
|---|---|---|
| bônus de **acerto** (d20) | modifica `goodChance` / `badChance` | não existe rolagem de ataque neste jogo |
| simétrico: só ajuda os PCs | **assimétrico**: bônus bom sobe cedo (rodada 2), ruim sobe tarde (rodada 5+) | a luta precisa poder **acabar**; arrastar é que deve doer |
| só o dado | também governa **quantos inimigos reagem** (2 a partir de `escalation >= 3`) e a batida de decisão em 6 | um LLM precisa de instrução de cadência, não só de um número |
| sem teto de rodadas | `hardLimit: 8` fecha a cena de qualquer jeito | o motor não pode depender do modelo para terminar |

Nota: em 13th Age o d6 vai a 1 na **segunda** rodada; em S2 `escalation = min(6, round − 1)` produz
exatamente isso (rodada 1 → 0, rodada 2 → 1, rodada 7 → 6).

---

## §F3 — Escada de dificuldade e passos (S3)

**Cypher System Reference Document.** Três espelhos consultados, texto idêntico:
<https://cyphersrd.quest/01-how-to-play/> · <https://app.lostcompanypress.com/cypher_srd_rules/how-to-play>
· <https://screwtapello.gitlab.io/cypher-system-reference/how-to-play.html>

> "Thus, the difficulty of a task can be rated on a scale of 1 to 10. Each difficulty has a target
> number associated with it. The target number is always three times the task's difficulty, so a
> difficulty 1 task has a target number of 3, but a difficulty 4 task has a target number of 12."

**CSRD, "Rules of the Game"** — <https://cyphersrd.quest/03-rules/01-rules-of-the-game/>

> "By using skills and assets, working together, and—perhaps most important—applying Effort, a
> character can ease a task by multiple steps to make it easier. Rather than adding bonuses to the
> player's roll, reducing the difficulty lowers the target number."

> "Assets can never ease a task by more than two steps—any more than two steps from assets don't
> count."

> "If they can reduce the difficulty of a task to 0, no roll is needed; success is automatic."

**Old Gus' Cypher System Reference Document** — <https://callmepartario.github.io/og-csrd/>
> "If you can ease a task so its difficulty is reduced to 0, you automatically succeed and don't need
> to make a roll."

**O que foi mudado e por quê**

| Fonte | S3 | Motivo |
|---|---|---|
| escala **1-10** (+ o piso 0) | **7 degraus, 0-6** | um LLM não separa "Heroic" de "Immortal" de forma estável; separa "difícil" de "formidável" |
| alvo = 3 × dificuldade num d20 | tabela degrau → (`goodChance`, `badChance`) | o jogo não rola d20; rola contra duas faixas percentuais já existentes |
| "ease by steps" com Esforço/perícia/ativos | mesma ideia, condições **verificáveis no estado** (inventário, `stats`, grid, hp, relógios, vínculos) | o motor precisa aplicar sozinho, sem perguntar ao jogador |
| teto de **2 passos** só para *assets* | teto de **±2** para o líquido de **todos** os ajustes | mais simples e mais seguro; impede o motor de anular a avaliação do modelo |
| dificuldade acima de 10 | **não existe rung 7** — vira veto (S4) | "impossível" é categoria diferente de "muito difícil" |

---

## §F4 — "Say yes or roll the dice" (S3, degrau 0)

**D. Vincent Baker, *Dogs in the Vineyard* (2004).**

- Wikipedia — <https://en.wikipedia.org/wiki/Dogs_in_the_Vineyard>
- Chris Chinn, "Theory Context: 'Say Yes or Roll the Dice'", *Deeper in the Game* (12/04/2016) —
  <https://bankuei.wordpress.com/2016/04/12/theory-contextsay-yes-or-roll-the-dice/>
  > "Back in 2004, Vincent Baker released Dogs in the Vineyard. It had quite a few good design things
  > in it, but an idea which found it's way into the general tabletop scene is 'Say Yes or Roll the
  > Dice'."
- Mythcreants — <https://mythcreants.com/blog/dogs-in-the-vineyard-holds-up-fairly-well/>
  > "One of Baker's guiding philosophies for DitV is 'roll dice or say yes.' This means that the GM
  > shouldn't waste time by making the players roll for pointless tasks without an interesting
  > outcome."

**Ressalva de citação:** a frase aparece em várias formulações ("Say yes, or roll dice", "Roll the
dice or say yes"). Uma resenha em RPGGeek observa que ela "appears seven times with slightly
different wordings throughout the book". **Não atribua uma sentença canônica ao livro** — cite a
ideia, não uma redação exata.

**Uso em S3:** justifica `rung: 0` **não sortear**. Instrução correspondente no prompt: *"If failing
would be boring — if nothing changes when they fail — the rung is 0. Say yes."*

---

## §F5 — Recuperação de memória por relevância (S5)

**Park, J. S.; O'Brien, J. C.; Cai, C. J.; Morris, M. R.; Liang, P.; Bernstein, M. S.
"Generative Agents: Interactive Simulacra of Human Behavior" (2023).**
arXiv:2304.03442 — <https://arxiv.org/abs/2304.03442>
Publicado em UIST '23 — ACM DOI [10.1145/3586183.3606763](https://dl.acm.org/doi/10.1145/3586183.3606763)
Texto lido em <https://ar5iv.labs.arxiv.org/html/2304.03442>

> "Recency assigns a higher score to memory objects that were recently accessed, so that events from
> a moment ago or this morning are likely to remain in the agent's attentional sphere. In our
> implementation, we treat recency as an exponential decay function over the number of sandbox game
> hours since the memory was last retrieved. Our decay factor is 0.995."

> "To calculate the final retrieval score, we normalize the recency, relevance, and importance scores
> to the range of [0,1] using min-max scaling. The retrieval function scores all memories as a
> weighted combination of the three elements: score = α_recency · recency + α_importance · importance
> + α_relevance · relevance. In our implementation, all αs are set to 1."

**Ressalva para quem for conferir no repositório do paper:** o código publicado usa pesos diferentes
dos do artigo (relatos de `recency × 0.5 + relevance × 3 + importance × 2`). **A spec segue o artigo
(α = 1 nos três).** Se a Onda 2 quiser reponderar, é uma constante, não um redesenho.

**O que foi mudado e por quê**

| Fonte | S5 | Motivo |
|---|---|---|
| decaimento **0.995 por hora** de jogo | **0.98 por turno** | não existe relógio de parede neste jogo; `turnCount` é o único tempo (`gameMaster.prompt.ts:523`). 0.98^35 ≈ 0.49: meia-vida de ~35 turnos |
| relevância por **embedding** | sobreposição de `participantIds` (0.5) + `keywords` (0.3) + local (0.2) | o projeto não tem chamada de embedding e adicioná-la seria a 7ª chamada por turno (restrição §0.2). Trocar depois altera **só** `relevance()` |
| memória de tudo que é observado | **lista fechada** de 10 `MemoryKind`, ≤2 por turno | sem isso o índice vira um segundo log de mensagens |
| sem fixação | `pinned` entra ignorando o score (teto 4) | promessa e dívida em aberto não podem depender de sorte de pontuação |
| reflexão periódica → memórias novas | consolidação em `scene_summary` a cada 20 turnos, dentro do `updateHeavyContext` que já existe | zero chamada nova |

O `lastAccessTurn` (e não `turn`) ser o que decai é **do artigo** — "since the memory was last
retrieved" — e foi mantido de propósito.

---

## §F6 — Duas trilhas independentes de reputação (S6, eixo `fear`)

**Fallout: New Vegas — sistema de reputação.** Fallout Wiki —
<https://fallout.fandom.com/wiki/Fallout:_New_Vegas_reputations> (espelhos:
<https://fallout.wiki/wiki/Fallout:_New_Vegas_Reputation>,
<https://fallout-archive.fandom.com/wiki/Fallout:_New_Vegas_reputations>)

> "Fame is positive and Infamy is negative. Both types of reputation are tracked separately, the
> combination of which determines one's reputation with any given faction. The benefits and drawbacks
> of any given reputation depend on the group itself."

> "The reputation system in New Vegas is composed of two scales, measuring the amount of points
> accumulated as positive reputation (Fame) and negative reputation (Infamy)."

**Cuidado com números:** os limiares **variam por facção** (na página de discussão do wiki: NCR vira
*Idolized* com 80 de Fame; Caesar's Legion exige 100). Por isso a spec foi corrigida para **não**
afirmar "0-100 cada" — o que a fonte sustenta é a **arquitetura de duas trilhas separadas**, não um
intervalo universal.

**Uso em S6:** precedente para `fear` ser um eixo **próprio e sem sinal**, em vez de o polo negativo
de `affection`. A analogia é estrutural (duas trilhas que se combinam), não numérica.

---

## §F7 — Vínculo como inteiro com sinal (S6, eixo `affection`)

**Skyrim / Creation Kit — Relationship Rank.**

`GetRelationshipRank` — <https://wiki.bethesda.net/wiki/creationkit/Skyrim/GetRelationshipRank/>

> "4 Lover · 3 Ally · 2 Confidant · 1 Friend · 0 Acquaintance · −1 Rival · −2 Foe · −3 Enemy ·
> −4 Archnemesis"

`Relationship` — <https://ck.uesp.net/wiki/Relationship>
> "Relationship Level represents how close the two Actors are, from a scale of Archnemesis (the two
> hate each other to no end) to Lover (the two are in love); they may assist or attack one another in
> combat depending on their Assistance and Aggression settings"

**O que foi mudado e por quê**

| Fonte | S6 | Motivo |
|---|---|---|
| 9 postos, −4..+4, inteiros | **−100..+100** com **7 faixas nomeadas** | o motor precisa de granularidade para somar deltas pequenos; o **prompt** recebe só a faixa |
| relação entre **quaisquer** dois atores | NPC→jogador com 3 eixos; NPC→NPC **só** `affection`, teto de 12 arestas | custo de tokens; a aresta NPC→NPC existe para "você insultou Bram na frente da Sera" e isso só precisa de afeto |
| posto definido por script/quest | derivado de `BondEvent` rotulado pelo modelo + tabela de deltas do motor | o modelo devolvendo número produz ioiô — é o defeito atual (`gameMaster.prompt.ts:927-937`) |

O ponto que a fonte confirma e que importa: **gostar e odiar são um eixo só, com sinal** — é o pedido
do usuário ("me gosta X, me odeia X") resolvido com um campo, não dois.

---

## §F8 — NÃO ENCONTRADO

**O que se procurou:** uma fonte que sustentasse a afirmação de que NPCs de jogos comerciais
tipicamente usam um esquema simples de *like/dislike*, em contraste com modelos acadêmicos completos
(OCC, PAD). A redação original da spec trazia isso entre aspas.

**Resultado: não encontrado.** As buscas por essa formulação retornaram apenas tutoriais de botão
"like/dislike" em PHP/Laravel — nada de literatura de jogos.

**O que existe de verdade e foi localizado**, mas **cujo texto não pôde ser lido** (os PDFs baixados
não puderam ser extraídos; nenhuma citação foi tirada deles):

- Hudlicka, E. & Broekens, J., "Foundations for modelling emotions in game characters: Modelling
  emotion effects on cognition", ACII 2009 — <https://ieeexplore.ieee.org/document/5349473/>
  (PDF: <https://ii.tudelft.nl/~joostb/files/ACII_Tutorial_Paper_Final.pdf>)
- Popescu, A., Broekens, J. & van Someren, M., **GAMYGDALA**, IEEE Transactions on Affective
  Computing — <https://ii.tudelft.nl/~joostb/files/Popescu_Broekens_Someren_2013.pdf>
- Broekens, J., Hudlicka, E. & Bidarra, R., "Emotional Appraisal Engines for Games" (2016) —
  <https://ii.tudelft.nl/~joostb/files/Broekens%20Hudlicka%20Bidarra%202016.pdf>

**Consequência aplicada à spec:** a citação foi **removida** de S6.2. A escolha de três eixos
(`affection`, `trust`, `fear`) está registrada como **decisão de projeto sem apoio de fonte**, com o
argumento que a sustenta (cada eixo a mais multiplica a chance de o modelo emitir deltas incoerentes)
e a nota de que é reversível — acrescentar `respect` depois é campo novo, não quebra.

> Se a Onda 2 quiser fundamentar isso, o caminho é ler os três PDFs acima. Até lá, **não invente uma
> citação para essa frase.**

---

## §F9 — Deriva de local entre visitas (S7)

**UESP, "Skyrim:Respawning"** — <https://en.uesp.net/wiki/Skyrim:Respawning>

> "10 days (240 hours) of in-game time. This is the default time period used before a dungeon or any
> other game location respawns."
> "30 days (720 hours) of in-game time." *(usado quando a masmorra foi limpa)*

Os dois valores correspondem às configurações `iHoursToRespawnCell` (240) e
`iHoursToRespawnCellCleared` (720).

**Creation Kit wiki, "Cell Reset"** — <https://skyrimck.uesp.net/wiki/Cell_Reset> ·
<https://wiki.bethesda.net/wiki/creationkit/Skyrim/Cell_Reset/>

> "Any object flagged to NOT 'Respawn' does not reset."

> "The player leaves a location after clearing it, iHoursToRespawnCellCleared pass (default: 30d),
> and then the player reenters it."

**Ressalva registrada** (UESP, mesma página de Respawning): respawns *forçados* por quest ou console
"wipes any player-dropped items (and other references created during playtime) from the cell". Ou
seja: mesmo na fonte, o que apaga a marca do jogador é o caminho **excepcional**, não o normal. S7
não tem esse caminho excepcional — por desenho.

**O que foi mudado e por quê**

| Fonte | S7 | Motivo |
|---|---|---|
| 10 / 30 **dias** de tempo de jogo | faixas de `elapsed` em **turnos**: `<5`, `5-14`, `15-39`, `>=40` | não existe relógio de parede; `turnCount` é o único tempo |
| reset = repovoar inimigos e recarregar contêineres | deriva **muito** mais restrita: NPCs que saíram, 1 passo de `timeOfDay`, e **um** fato novo em `elapsed >= 40` | o problema aqui é o oposto do da Bethesda: o jogo hoje **reinventa** o local a cada visita (`useGameEngine.ts:1330-1339`) |
| flag `Respawn` por objeto | `playerChanges` e `elementStates` **nunca** derivam | é a tradução direta de "flagged to NOT 'Respawn'" |

---

## Fontes internas (não-web) usadas na spec

Não são bibliografia; são o **objeto** da spec. Listadas para que a Onda 2 saiba o que foi lido antes
de cada afirmação de `arquivo:linha`.

| Fonte | Papel |
|---|---|
| `services/ai/prompts/gameMaster.prompt.ts` | prompt do Mestre e `gmResponseSchema` — origem dos diagnósticos B1, B3, B5, B6, B8, B11, B14, B15 |
| `services/ai/prompts/actionOptions.prompt.ts` | geração de opções — B2, B7, B10 |
| `services/ai/prompts/customActionAnalysis.prompt.ts` | ação digitada — B12, B13 |
| `services/ai/prompts/heavyContext.prompt.ts` | atualização de contexto — B4 |
| `services/ai/prompts/helpers.ts` | `DEFAULT_RECENT_MESSAGES = 100` — B9 |
| `services/ai/openaiClient.ts` | `rollFate`, montagem do histórico — B7, B9 |
| `hooks/useGameEngine.ts` | laço do turno, `turnCount`, cache de fundo, grid — B8, B13, B16, B17 |
| `services/db.ts` | `DB_VERSION = 3`, stores, `onupgradeneeded` — B18 |
| `types.ts` | contratos congelados (`SceneState`, `SceneBudget`, `StoryClock`, `OutcomeDegree`, `ActionOutcome`, `types.ts:586-689`) |
| `utils/ai.ts`, `services/providers/contracts.ts` | prova de que **nenhum JSON Schema é imposto** (`response_format: json_object`; `jsonSchema` nunca preenchido) |
| `docs/rpg-design-guidelines.md` (filha `onda1-rpg-research`) | **doutrina**; §4.1, §4.5 e §11.12.1/§11.12.2 reconciliados em §0.4 da spec |
| `docs/analise-sistemas-probabilidades.md:708` | pedido prévio, textual: *"Adicionar cache de elementos por localização para evitar recálculo quando jogador volta a um local já visitado"* — é exatamente S7 |
| `docs/analise-sistemas-probabilidades.md:780` | seção "Sistema de Reutilização de Locais (KNOWN_LOCATIONS)" — confirma que a **identidade** do local já foi resolvida; o que faltava era o **estado** (S7.2) |
