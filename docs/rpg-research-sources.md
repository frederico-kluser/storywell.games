# Bibliografia — pesquisa de design de RPG

Fontes que sustentam `docs/rpg-design-guidelines.md`. Cada entrada traz a URL real, o que a fonte
sustenta (com o trecho canônico quando foi verificado literalmente) e a seção das diretrizes que
ela embasa.

**Convenção de verificação:**
- **[VERIFICADO]** — a página foi buscada e o conteúdo citado foi lido diretamente dela.
- **[LOCALIZADO]** — a URL apareceu em resultados de busca com trecho relevante, mas a página
  completa não foi lida.
- **[SEM FONTE PRIMÁRIA]** — usado como convenção de design; nenhuma fonte primária foi
  localizada para o número ou a formulação exata. Registrado como decisão de projeto, não como
  citação.

---

## 1. Powered by the Apocalypse / Dungeon World

### Dungeon World SRD — Gamemastering
**URL:** https://www.dungeonworldsrd.com/gamemastering/ — **[VERIFICADO]**

Sustenta a estrutura inteira de "agenda e princípios" e a lista de movimentos do Mestre.
Conteúdo canônico lido:

- **Agenda:** *"Portray a fantastic world"*, *"Fill the characters' lives with adventure"*,
  *"Play to find out what happens."*
- **Princípios** (lista completa): *Draw maps, leave blanks; Address the characters, not the
  players; Embrace the fantastic; Make a move that follows; Never speak the name of your move;
  Give every monster life; Name every person; Ask questions and use the answers; Be a fan of the
  characters; Think dangerous; Begin and end with the fiction; Think offscreen, too.*
- **Movimentos do Mestre** (lista completa): *Use a monster, danger, or location move; Reveal an
  unwelcome truth; Show signs of an approaching threat; Deal damage; Use up their resources; Turn
  their move back on them; Separate them; Give an opportunity that fits a class' abilities; Show
  a downside to their class, race, or equipment; Offer an opportunity, with or without cost; Put
  someone in a spot; Tell them the requirements or consequences and ask.*
- **Quando fazer um movimento:** *"When everyone looks to you to find out what happens; When the
  players give you a golden opportunity; When they roll a 6-."*
- **Duro vs. suave:** movimentos suaves têm *"no immediate, irrevocable consequences"*; duros têm
  *"immediate consequences"*; um movimento suave ignorado vira *"a golden opportunity for a hard
  move."*

**Embasa:** §1 (Princípios do Mestre — P10 é literal, P1/P3/P12 são adaptações), §3.4 (os seis
movimentos duros são uma redução da lista canônica ao que este motor sabe representar no estado),
§11.1.

### Dungeon World SRD — Fronts
**URL:** https://www.dungeonworldsrd.com/gamemastering/fronts/ — **[VERIFICADO]**

Sustenta a estrutura de ameaça de campanha com prazo. Conteúdo lido: um front contém *"2-3
dangers"*, *"an impending doom for each danger"* e stakes questions; cada perigo tem um
**impulse** — *"Every danger has a crucial motivation that drives it called its impulse"*;
**grim portents** são *"dark designs for what could happen if a danger goes unchecked"* e são
marcados quando acontecem; o **impending doom** é *"the final toll of the bell that signals the
danger's triumphant resolution"*. Dois modos de avanço, literais: **descriptive** — *"you've seen
the change happen during play, so you mark it off"* — e **prescriptive** — *"due to a failed
player move or a golden opportunity, you advance the grim portent as your hard move."*
Tipos de doom lidos: Tyranny, Pestilence, Destruction, Usurpation, Impoverishment, Rampant Chaos.

**Embasa:** §8.3 (molde `antagonist/impulse/portents/doom`), §4.1 (relógio de arco), §2.6
(`escalated`).

### Dungeon World SRD — Moves (resultado 7-9)
**URL:** https://www.dungeonworldsrd.com/moves/ — **[LOCALIZADO]**
**Corroboração:** https://www.dungeonworldsrd.com/gamemastering/ — **[VERIFICADO]**
(*"A 10+ is a complete success, while a 7–9 is a partial success"*)

Sustenta a existência de um grau intermediário canônico: 10+ sucesso pleno, 7-9 sucesso parcial
com complicação ou escolha dura, 6- o Mestre faz um movimento.

**Embasa:** §3.2 e §3.3 (`partial` e `success_at_cost` como o miolo da distribuição), §10 item 4.

### Ideias de resultado 7-9 (arquivo da comunidade Dungeon World)
**URL:** https://dungeonworld.gplusarchive.online/2014/05/16/7-9-partial-success-ideas/ — **[LOCALIZADO]**

Compilação comunitária de formas concretas de redigir um sucesso parcial.
**Embasa:** §3.3 (o que a narração de `partial` deve conter).

---

## 2. Blades in the Dark

### SRD — Action Roll
**URL:** https://bladesinthedark.com/action-roll — **[VERIFICADO]**

Definições literais de posição: **Controlled** — *"You act on your terms. You exploit a dominant
advantage."*; **Risky** — *"You go head to head. You act under fire. You take a chance."*;
**Desperate** — *"You overreach your capabilities. You're in serious trouble."*
Também a **Devil's Bargain**: o GM oferece um dado extra em troca de uma desvantagem aceita, e
*"The Devil's Bargain occurs regardless of the outcome of the roll."*

**Embasa:** §3.1 e §3.5 (eixo de posição), §7.2 (o campo `costs`, que é gasto independentemente do
resultado — é a Devil's Bargain convertida em propriedade fixa da opção `LEVERAGE`).

### SRD — Effect
**URL:** https://bladesinthedark.com/effect — **[VERIFICADO]**

Níveis de efeito com a contagem de segmentos literal: **Great** — *"You achieve more than usual"*
(3 ticks); **Standard** — *"You achieve what we'd expect as 'normal' with this action"* (2 ticks);
**Limited** — *"You achieve a partial or weak effect"* (1 tick). Fatores de efeito: **potency**,
**quality/tier**, **scale**. E a troca explícita: o jogador pode *"trade position for effect, or
vice versa"*.

**Embasa:** §3.1 e §3.5 (eixo de efeito e a regra 1/2/3 segmentos), §7.1 (a opção `ESCALATE`
é a troca de posição por efeito formalizada).

### SRD — Setting Position & Effect
**URL:** https://bladesinthedark.com/setting-position-effect — **[VERIFICADO]**

Sustenta o padrão de partida da derivação: *"Usually, Risky / Standard is the default combination,
modified by the action being used, the strength of the opposition, and the effect factors."*

**Embasa:** §3.5 (ambas as checklists começam em `risky`/`standard` e são ajustadas).

### SRD — Consequences & Harm
**URL:** https://bladesinthedark.com/consequences-harm — **[VERIFICADO]**

Os cinco tipos de consequência, literais: **Reduced Effect** — *"This consequence represents
impaired performance"*; **Complication** — *"trouble, mounting danger, or a new threat"*, com
1/2/3 ticks conforme a gravidade; **Lost Opportunity** — *"You had an opportunity to achieve your
goal with this action, but it slips away"*; **Worse Position** — *"losing control of the
situation—the action carries you into a more dangerous position"*; **Harm** — *"a long-lasting
debility (or death)"*, em três níveis (lesser/moderate/severe) mais fatal.

**Embasa:** §3.6 (severidade do custo por posição), §6.5 (escala de dano leve/moderado/grave),
§3.3 (o que cada grau pode cobrar).

### SRD — Progress Clocks
**URL:** https://bladesinthedark.com/progress-clocks — **[VERIFICADO]**

Definição literal: *"A progress clock is a circle divided into segments. Draw a progress clock
when you need to track ongoing effort against an obstacle or the approach of impending trouble."*
Escala de dificuldade: 4 segmentos = obstáculo complexo, 6 = complicado, 8 = assustador.
Princípio de desenho: *"Make it about the obstacle, not the method."* Tipos: danger clocks
(*"when a complication occurs, the GM ticks one, two, or three segments... depending on the
consequence level"*), racing clocks, linked clocks, tug-of-war clocks.

**Embasa:** §4 inteira — quantidade de segmentos (§4.2), o que faz avançar (§4.3), tipos de
relógio (§4.1).

---

## 3. Fate Core

### Fate SRD — The Four Outcomes
**URL:** https://fate-srd.com/fate-core/four-outcomes — **[VERIFICADO]**

Os quatro graus com limiares literais: **Fail** — *"If you roll lower than your opposition, you
fail"*, que pode significar não obter, obter a um custo sério, ou sofrer consequência mecânica;
**Tie** — *"If you roll the same as your opposition, you tie"*, com custo menor ou versão
reduzida do objetivo; **Succeed** — *"If you roll higher than your opposition by 1 or 2 shifts"*;
**Succeed with Style** — *"by 3 or more shifts"*, com benefício adicional. A página apresenta
explicitamente *success at a serious cost* como alternativa à falha simples.

**Embasa:** §3.3 (a distinção entre `success_at_cost` — custo sério — e `partial` — versão
reduzida — vem daqui), §3.2 (a existência de quatro graus assimétricos justifica subdividir a
banda neutra em duas).

### Fate SRD — The Four Actions
**URL:** https://fate-srd.com/fate-core/four-actions — **[LOCALIZADO]**

Sustenta o par ação × resultado (overcome / create advantage / attack / defend) — a noção de que
a *intenção* da ação, não sua categoria narrativa, define como o resultado é lido.

**Embasa:** §7.1 (variedade por intenção dramática em vez de categoria).

---

## 4. Ironsworn / Starforged (RPG solo)

### Ironsworn SRD (edição comunitária em HTML)
**URL:** https://tedtschopp.github.io/Ironsworn-SRD/Ironsworn%20SRD.html — **[VERIFICADO]**

Três resultados, literais: **Strong Hit** — *"Your action score is greater than both the challenge
dice. You succeed at what you are trying to do."*; **Weak Hit** — *"Your action score is greater
than only one of the challenge dice. You probably succeeded, but with a lesser effect or cost."*;
**Miss** — *"Your action score isn't greater than either of the challenge dice. You failed, or
need to make some serious concessions."*
Sobre a falha: *"When you roll a miss on a move, you'll usually see a prompt to Pay the Price.
This move helps you resolve the outcome of failure."* — e a orientação de *"make the most obvious
or interesting bad outcome happen based on the current circumstances"*.
Progress tracks por rank: Troublesome 3 caixas, Dangerous 2, Formidable 1, Extreme 2 ticks,
Epic 1 tick.
Momentum: *"Momentum is a special mechanic which is central to playing Ironsworn"*, ganho por
avanço e queimável para converter uma rolagem em acerto automático.

**Embasa:** §3.3 (`failure_forward` é "Pay the Price": a falha sempre produz um resultado ruim
*concreto e escolhido*, nunca a ausência de resultado), §4.2 (a ideia de que o custo do progresso
escala com a dificuldade do alvo), Regra zero (num jogo solo, o mecanismo — não o jogador —
decide o desfecho).

> **Nota de verificação:** a tabela d100 completa do move *Pay the Price* e a tabela de odds do
> *Ask the Oracle* (almost certain / likely / 50-50 / unlikely / small chance) **não** puderam ser
> lidas: o SRD em HTML não as reproduz e `https://ironsworn-rpg.fandom.com/wiki/Pay_the_Price`
> e `https://ironsworn-rpg.fandom.com/wiki/Ask_the_Oracle` bloqueiam leitura automatizada
> (HTTP 402 via fetch, HTTP 403 via curl em 2026-08-05).
> As diretrizes **não** citam números dessas tabelas.

### Ironsworn: Starforged — página oficial
**URL:** https://tomkinpress.com/pages/ironsworn-starforged — **[LOCALIZADO]**
**URL alternativa (autor):** https://shawn-tomkin.itch.io/ironsworn-starforged — **[LOCALIZADO]**

Confirma a existência e a autoria (Shawn Tomkin) do sistema solo mais amplamente usado.
**Embasa:** contexto de §1 (jogo solo) e da Regra zero.

### Mythic Game Master Emulator
**URL:** https://www.pbegames.com/mythic/ — **[LOCALIZADO]**
**Descrição de uso:** https://www.rpgpub.com/threads/using-the-mythic-game-master-emulator-my-way.9240/ — **[LOCALIZADO]**

Sustenta que o RPG solo canônico estrutura **todo** o jogo em cenas discretas com abertura e
fechamento explícitos: declara-se a cena esperada, rola-se contra o Chaos Factor, e a cena pode
ser *altered* ou *interrupted*; ao fim da cena o Chaos Factor é ajustado conforme o jogador esteve
ou não no controle. Trecho localizado: *"If you roll equal or under the CF, then something
happens, either the new Scene is altered or something Interrupts the Scene."*

**Embasa:** §2 inteira — a decisão de tornar a cena uma entidade de primeira classe com estado,
orçamento e razão de saída não é uma invenção deste projeto; é como o RPG solo funciona.
Também §2.5 (fatos que interrompem a cena antes do orçamento).

---

## 5. GUMSHOE e desenho de investigação

### The Alexandrian — The Three Clue Rule
**URL:** https://thealexandrian.net/wordpress/1118/roleplaying-games/three-clue-rule — **[VERIFICADO]**

Enunciado literal: *"For any conclusion you want the PCs to make, include at least three clues."*
Justificativa literal: *"Because the PCs will probably miss the first; ignore the second; and
misinterpret the third before making some incredible leap of logic that gets them where you wanted
them to go all along."* E o diagnóstico do gargalo: *"If correctly understanding this clue is, in
fact, essential to the adventure proceeding... then the clue serves as chokepoint: Either the PCs
understand the clue or the PCs slam into a wall."* — com a solução *"Remove the chokepoints."*
Também a **permissive clue-finding**: *"if the players come up with a clever approach to their
investigation, you should be open to giving them useful information as a result."*

**Embasa:** §1/P8 e §3.7.2 (a pista sempre chega), §2.3 (o orçamento de `exploration` = 6/9 é
dimensionado em cima de 3 pistas × ~2 turnos), §7.5 (permissive clue-finding é a base de
"criatividade ganha efeito").

### The Alexandrian — GUMSHOE approach to clues
**URL:** https://thealexandrian.net/wordpress/29334/roleplaying-games/thought-of-the-day-gumshoe-approach-to-clues — **[LOCALIZADO]**

Sustenta a formulação GUMSHOE canônica, corroborada em discussão pública
(https://www.reddit.com/r/rpg/comments/432z14/ — **[LOCALIZADO]**): *"if it's a clue that's
critical to advancing the plot, the players always find it."* Em GUMSHOE, gastar pontos compra
**informação extra**, não **acesso**.

**Embasa:** §3.7.2 — o resultado ruim muda o preço da pista, nunca o acesso a ela.

### The Alexandrian — Node-Based Scenario Design
**URL:** https://thealexandrian.net/wordpress/7985/roleplaying-games/node-based-scenario-design-part-3-inverting-the-three-clue-rule — **[LOCALIZADO]**

Sustenta a estrutura de aventura como grafo de nós conectados por pistas, em vez de sequência
linear — cada nó aponta para pelo menos três outros.

**Embasa:** §8.3 (a sequência de `portents` é uma cadeia de nós, não um roteiro).

---

## 6. Enquadramento de cena e ritmo

### The Alexandrian — The Art of Pacing, Part 2: Scene Framing
**URL:** https://thealexandrian.net/wordpress/31520/roleplaying-games/the-art-of-pacing-part-2-scene-framing — **[VERIFICADO]**

Sustenta os elementos do enquadramento: ao abrir uma cena o Mestre estabelece **quem, o quê, onde
e quando**, rapidamente, cortando perto da decisão significativa. E a formulação central da
**agenda** da cena: *"I find it useful to think of the agenda in terms of the question which is
being answered by the scene."* O **bang** é *"the thing which forces the PCs to make one or more
meaningful choices."*

**Embasa:** §2.1 (o `objective` como pergunta fechada — é a agenda do Alexandrian), §2.2 (os
quatro movimentos de enquadramento; o bang é obrigatório).

### The Alexandrian — The Art of Pacing, Part 4: Closing the Frame
**URL:** https://thealexandrian.net/wordpress/31533/roleplaying-games/the-art-of-pacing-part-4-closing-the-frame — **[VERIFICADO]**

Sustenta **quando** cortar. Técnicas nomeadas lidas: *finishing the agenda*, *the second lull*,
*on the exit*, *flee*, *a new bang*. Formulações literais:
*"The trick is to cut before the scene hits that second lull. One pivot makes for a good scene;
two pivots makes for a muddy mess."* e *"Staying mired in a scene which has reached an impasse is
a quick exercise in boredom."*

**Embasa:** §1/P1 e P2 (citados quase literalmente), §2.3 (o `softLimit` de `dialogue` = 4 é a
tradução operacional de "corte antes da segunda queda de ritmo"), §2.4, §2.6.

### The Alexandrian — The Art of Pacing: Prepping Bangs
**URL:** https://thealexandrian.net/wordpress/36768/roleplaying-games/the-art-of-pacing-prepping-bangs — **[LOCALIZADO]**

Atribui o conceito de *bang* a Ron Edwards (*Sorcerer*) e sustenta que bangs podem ser preparados
em lote: *"Bangs are the explosive moments that define the agenda of a scene and force the PCs to
start making meaningful choices."*

**Embasa:** §2.2 (o bang), §8.1 (o `openingHook` do blueprint é um bang preparado).

### Run a Game — Scene Framing
**URL:** https://www.runagame.net/2014/10/scene-framing.html — **[LOCALIZADO]**

Sustenta a modulação do enquadramento ao longo do arco (frames mais frouxos no início, mais
apertados no clímax).
**Embasa:** §2.3 (orçamentos diferentes por `SceneKind`).

### "Enter late, leave early"
**URL:** https://cyberfilmschool.com/enter-late-leave-early/ — **[LOCALIZADO]**
**Corroboração:** https://www.reddit.com/r/Screenwriting/comments/b3ki3d/how_do_i_tell_when_a_scene_should_start_and_stop/ — **[LOCALIZADO]**

Doutrina de roteiro, não de RPG: entre na cena o mais tarde possível e saia o mais cedo possível.
É convenção estabelecida da área, sem um autor único identificável.

**Embasa:** §2.2 (nunca narrar chegada, caminhada, saudação).

---

## 7. Falha, fail forward e taxonomia de custo

### Gnome Stew — Failing Forward: How to Make Failure Interesting in RPGs
**URL:** https://gnomestew.com/failing-forward-how-to-make-failure-interesting-in-rpgs/ — **[VERIFICADO]**

Taxonomia concreta de consequências lida: **remover recursos** (*"Hit points are the easiest
resource to remove"*), **criar complicações com escolha** (lista de 10, entre elas *"The character
succeeds, but triggers a combat encounter"*, *"The character succeeds, but a subsequent encounter
or challenge becomes more difficult"*, *"The characters are cut off from part of the map"*),
**adicionar condições**, **avançar rumo ao DOOM** (relógio de falha), e a ressalva *"Sometimes
Failure is Just Failure"* para rolagens sem impacto no enredo.

**Embasa:** §3.4 (os seis movimentos duros), §3.3 (conteúdo obrigatório de `success_at_cost` e
`failure_forward`), §4.3.

### The Alexandrian — Failure for the Beginning GM
**URL:** https://thealexandrian.net/wordpress/46186/roleplaying-games/failure-for-the-beginning-gm — **[VERIFICADO]**

Princípio literal: *"Failure is meaningful (and interesting) when it creates an obstacle or
consequences, and therefore requires the creation of a new path."* Três técnicas: **no retries**
(uma rota falhada fecha, forçando solução alternativa), **failing forward** (a falha mecânica vira
*"a success-with-complications in the game world"*), e **basic progress clock** (cada falha enche
um segmento até disparar uma consequência predeterminada). Cinco categorias padrão de custo
lidas: financeiro, dano a equipamento, dano à saúde, tempo, e consequência social.
Ressalva importante: *"the players will become increasingly frustrated if they can never actually
accomplish anything."*

**Embasa:** §3.7.1 (a regra "sem repetição" é *no retries*), §3.4 (as categorias de custo),
§4.3 (relógio que enche com falhas), §3.2 (a ressalva justifica manter `success` e
`critical_success` com 25% combinados numa ação típica, em vez de "fail forward" virar "sempre
sucede").

### Run a Game — Fail Forward
**URL:** https://www.runagame.net/2015/12/fail-forward.html — **[LOCALIZADO]**

Lista o modo de falha a evitar: *"You fail to disarm the trap; you fail to persuade the Baron;
you fail to intimidate the crooked cop; you fail to get the contact to reveal his information."*

**Embasa:** §10, item 6 (o anti-padrão de "tenta e não consegue") — é literalmente a lista que os
prompts atuais reproduzem em `gameMaster.prompt.ts:556-558`.

### Roleplaying Tips — When Not to Fail Forward
**URL:** https://www.roleplayingtips.com/running-games/when-not-to-fail-forward/ — **[LOCALIZADO]**

Contraponto: em sistemas que já embutem sucesso parcial, deve-se seguir o desenho do sistema em
vez de improvisar; e há gêneros com taxa de sucesso quase total em que travar o jogo numa porta
contraria a expectativa.

**Embasa:** §3.6 (a regra de escape: em posição `controlled` nunca há consequência persistente).

---

## 8. Estrutura de aventura

### Roleplaying Tips — The Ultimate Guide to 5 Room Dungeons (Johnn Four)
**URL:** https://www.roleplayingtips.com/5-room-dungeons/ — **[VERIFICADO]**

Os cinco quartos, com os rótulos canônicos lidos: **Room One: Entrance and Guardian** — *"There
needs to be a reason why your dungeon hasn't been plundered before"*; **Room Two: Puzzle or
Roleplaying Challenge** — *"a trial that cannot be solved with steel"*; **Room Three: Trick or
Setback** — *"The purpose of this room is to build tension"*; **Room Four: Climax, Big Battle or
Conflict** — *"This room is The Big Show"*; **Room Five: Reward, Revelation, Plot Twist**.

**Embasa:** §2.3 (a sequência de 5 batidas é o que justifica `softLimit` 5 em `combat` e a
progressão de tipos de cena), §8.3 (os `portents` são a mesma escada dramática em escala de arco).

---

## 9. Combate em RPG narrativo

### Combat as War vs. Combat as Sport
**URL:** https://wanderinggamist.blogspot.com/2012/02/combat-as-war-vs-combat-as-sport.html — **[LOCALIZADO]**
**Discussão corroborante:** https://www.rpgpub.com/threads/combat-as-war-vs-combat-as-sport.11422/ — **[LOCALIZADO]**

Distinção clássica: *combat as sport* pressupõe encontros balanceados e resolvidos pelas regras da
ficha; *combat as war* pressupõe que o jogador deve criar vantagem fora da ficha — posição,
preparação, informação, jogo sujo.

**Embasa:** §6.2 (o grid dá vantagem via posição, não via novas estatísticas), §6.3 (stakes além
de HP), §7.1 (a opção `LEVERAGE` é *combat as war* codificada).

### Objectives in Combat — Running Off The Rails
**URL:** https://www.runningofftherails.com/en-us/articles/objectives-in-combat — **[LOCALIZADO]**

Sustenta o desenho de encontro por objetivo: *"Objective based design is a holistic method of
creating encounters with a set of goals for the party planned out"*.

**Embasa:** §6.4 (duas condições de vitória e uma de derrota, declaradas na abertura).

### Discussão pública sobre objetivos de combate
**URL:** https://www.reddit.com/r/rpg/comments/6a538u/combat_objectives/ — **[LOCALIZADO]**

Corrobora que objetivos alternativos produzem combates mais interessantes que "matar todos".
**Embasa:** §6.4.

> **[SEM FONTE PRIMÁRIA]** — o teto de 8 rodadas, o limiar de 30% de HP para fuga/rendição dos
> inimigos, e a proibição de ordem de iniciativa fixa são **decisões de projeto**. Elas são
> coerentes com a literatura acima (combate é uma cena com pergunta dramática, não uma subtração),
> mas nenhuma fonte primária estabelece esses números.

---

## 10. IA como Mestre — falhas documentadas

### Sharma et al. — *Towards Understanding Sycophancy in Language Models*
**URL:** https://arxiv.org/abs/2310.13548 — **[VERIFICADO]**
Autores: Mrinank Sharma, Meg Tong, Tomasz Korbak, David Duvenaud, Amanda Askell, Samuel R.
Bowman, Newton Cheng, Esin Durmus, Zac Hatfield-Dodds, Scott R. Johnston, Shauna Kravec, Timothy
Maxwell, Sam McCandlish, Kamal Ndousse, Oliver Rausch, Nicholas Schiefer, Da Yan, Miranda Zhang,
Ethan Perez. Ano: 2023 (submetido em 20/10/2023).

Trechos verificados: *"Human feedback may also encourage model responses that match user beliefs
over truthful ones, a behaviour known as sycophancy."* E o achado central: *"We find that when a
response matches a user's views, it is more likely to be preferred"*, com humanos e modelos de
preferência preferindo respostas bajuladoras bem escritas a respostas corretas numa fração não
desprezível dos casos.

**Embasa:** a **Regra zero** inteira. É a justificativa técnica para tirar do modelo a decisão de
sucesso/falha: um LLM treinado por feedback humano tende a concordar com o usuário, e um Mestre
que concorda com o jogador não é um Mestre. Também §10 item 23 e §4.4 (o `payoff` imutável).

### Linward, T. — *AI dungeon master for DnD railroads players* (Wargamer), 20/01/2025
**URL:** https://www.wargamer.com/dnd/ai-railroads-players — **[VERIFICADO]**

Reporta estudo de Pavlos Sakellaridis com três problemas observados num Mestre de IA:
(1) **railroading** — *"sometimes struggled to accommodate the diverse and unpredictable choices
that players made"*; (2) **relato deficiente de informação** — *"did not relay this information
clearly or timely to the players, resulting in confusion and incomplete story arcs"*;
(3) **desafio insuficiente** — *"Participants noted that the gameplay did not present sufficient
threats or challenges."*

**Embasa:** §1/P6 e §7.4 (railroading é resolvido dando ao mundo o direito de recusar **com porta
lateral**, em vez de forçar o jogador para um trilho), §9 (o relato deficiente de informação é o
problema de continuidade que o sumarizador ataca), §4 (o desafio insuficiente é exatamente o
defeito 4 — sem relógios, um Mestre de IA não gera ameaça).

### Zhu, A.; Martin, L. J.; Head, A.; Callison-Burch, C. — *CALYPSO: LLMs as Dungeon Masters' Assistants*
**URL:** https://arxiv.org/abs/2308.07540 — **[VERIFICADO]**, 2023

Verificação importante e **negativa**: apesar do título sugestivo, o trabalho é sobre **assistir**
um Mestre humano — *"AI-augmented tools that provide synchronous creative assistance within
established game worlds"* —, não sobre um Mestre autônomo, e o resumo **não** documenta modos de
falha específicos. Registrado aqui para que ninguém o cite indevidamente como evidência de que
LLMs falham como Mestres.

**Embasa:** nada diretamente. Serve de nota de cautela bibliográfica.

### *Towards LLM-Agents That Play Dungeons & Dragons Using Iterative Prompting*
**URL:** https://ceur-ws.org/Vol-4097/paper7.pdf — **[LOCALIZADO]**

Trecho localizado que sustenta o risco de loop conversacional em agentes LLM: *"A moderate amount
of independent actions may help break interaction loops hindering agent progression, potentially
due to sycophantic propagation of hallucinations."*

**Embasa:** §4.6 e §5.3 — a formulação "loops de interação" nomeia exatamente o defeito 1, e a
mitigação sugerida (ação independente do agente) é o que §5.3 codifica: o NPC **age** em vez de
esperar.

> **[SEM FONTE PRIMÁRIA]** — os tetos de verbosidade (3 mensagens, 90 palavras, 2 NPCs falantes,
> 1 detalhe sensorial) são **decisões de projeto** calibradas para leitura em navegador. Não há
> fonte primária que estabeleça esses números para RPG conduzido por LLM.

---

## 11. Diálogo com NPC em jogos

### RPG PUB — Por que mecânicas sociais são difíceis
**URL:** https://www.rpgpub.com/threads/theory-why-game-mechanics-for-social-situations-conversations-are-difficult.10837/ — **[LOCALIZADO]**

Sustenta o problema de fundo: a conversa é a única parte do RPG em que o jogador executa a ação
diretamente em vez de declará-la, o que torna difícil aplicar resolução mecânica — e é por isso
que ela tende a escapar de qualquer orçamento.

**Embasa:** §5.1 (a conversa precisa de um objetivo e um relógio explícitos justamente porque não
se auto-resolve).

### Discussão — sistemas que "gamificam" encontros sociais
**URL:** https://www.reddit.com/r/rpg/comments/cd07bb/rpg_systems_that_gameify_social_conversation/ — **[LOCALIZADO]**

Trecho localizado com a prática recomendada: *"Assign to your NPCs an attitude and some traits
like: goals, needs, likes, hates, fears."*

**Embasa:** §5.1 (o campo obrigatório `npcWant`).

> **[SEM FONTE PRIMÁRIA]** — as **três saídas do NPC** (CONSEGUIU / DESISTIU / FOI CHAMADO) e a
> **regra da espera** (o NPC repete o ultimato uma vez e depois age) são **decisões de projeto**.
> São derivadas por construção do princípio de Dungeon World de que o Mestre faz um movimento
> quando todos olham para ele, mas nenhuma fonte as enuncia nesta forma.

---

## Decisões de projeto sem fonte primária — índice

Reunidas aqui para auditoria. Nenhum destes números é citação; todos são escolhas deste projeto,
justificadas na seção indicada das diretrizes.

| Decisão | Seção | Base do raciocínio |
|---|---|---|
| `softLimit`/`hardLimit` por `SceneKind` (4/6, 6/9, 5/8, 3/4, 2/3) | §2.3 | "corte antes da segunda queda de ritmo" (Alexandrian) + Three Clue Rule + cinco batidas do Five Room Dungeon |
| Fórmula de conversão `goodChance`/`badChance` → 6 graus (25%/45%) | §3.2 | preserva as probabilidades já calibradas e cumpre o contrato congelado (`types.ts:670-672`) |
| Segmentos por tipo de relógio (4/6/8) | §4.2 | escala de Blades in the Dark, ajustada para morder dentro dos orçamentos de cena |
| Teto de 3 relógios **dramáticos** simultâneos (paciência de NPC fora do teto) | §4.1 | legibilidade; nenhuma fonte |
| Revelação de relógio de ameaça a 25% (`ceil(segments × 0.25)`), sem exceção para paciência | §4.5 | derivado do movimento "show signs of an approaching threat" |
| Tetos de verbosidade (3 msg / 90 palavras / 2 NPCs / 1 detalhe) | §5.4 | leitura em navegador |
| Combate: teto 8 rodadas, fuga/rendição abaixo de 30% de HP | §6.4 | nenhuma fonte |
| As cinco intenções de opção (PRESS/LEVERAGE/PROBE/SIDESTEP/ESCALATE) | §7.1 | síntese de Blades (posição×efeito) + Fate (quatro ações) |
| Regra "≥ 2 de 5 opções têm custo" | §7.2 | nenhuma fonte |
| Tabela de ajuste de criatividade (efeito, não chance) | §7.5 | permissive clue-finding (Alexandrian) |
| DAG de 4 estágios do pipeline de criação | §8.2 | restrição de engenharia deste projeto |
| Formato de resumo `[CENA]/[CUSTO]/[PENDÊNCIA]` | §9.3 | nenhuma fonte |
