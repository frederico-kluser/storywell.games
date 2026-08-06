# Tipos novos — pronto para colar no commit PREP da Onda 2

> ## ✅ JÁ COLADO — arquivo histórico
>
> **Conferido em 2026-08-06.** Os tipos deste documento **já estão em `types.ts`**, aplicados
> pelo commit `baeed24` (`PREP-onda-2`). Nada aqui é pendência.
>
> **`types.ts` na raiz é a fonte única.** Se este arquivo divergir dele, é este que está
> desatualizado — não copie daqui para o código. Ele fica como registro de _por que_ cada
> tipo tem a forma que tem.
>
> A citação `types.ts:586-689` abaixo também envelheceu: os tipos de cena estão hoje em
> **762-921**.

> **O que é este arquivo:** todas as interfaces TypeScript de `docs/game-mechanics-spec.md`, num só
> lugar, na ordem em que devem entrar em `types.ts`. Cada bloco está marcado como **ADITIVO** (não
> quebra nada) ou **QUEBRA CHAMADORES** (com a lista dos chamadores).
>
> **Convenção do arquivo destino:** `types.ts` usa tabulação, JSDoc em português, e as seções são
> separadas por faixas `// ====`. Os blocos abaixo já seguem isso.
>
> **Reutilização obrigatória:** nada aqui redefine `SceneState`, `SceneKind`, `SceneStatus`,
> `SceneBudget`, `SceneExitReason`, `StoryClock`, `OutcomeDegree` ou `ActionOutcome`
> (`types.ts:586-689`). Onde um tipo precisa deles, ele os referencia.

---

## Sumário do impacto

| # | Bloco | Sistema | Classificação |
|---|---|---|---|
| A1 | `NpcSocialState` e satélites | S1 | **ADITIVO** |
| A2 | `CombatState`, `CombatStake` | S2 | **ADITIVO** (mas acrescenta campo opcional a `SceneState`, que está congelado — ver N1) |
| A3 | `DifficultyRung`, `DifficultyAssessment`, `DifficultyModifier` | S3 | **ADITIVO** |
| A4 | `ActionRuling`, `RefusalReason`, `RefusalLedger` | S4 | **ADITIVO** (campo opcional em `SceneState` — ver N1) |
| A5 | `MemoryItem` e satélites | S5 | **ADITIVO** |
| A6 | `Bond`, `BondEvent` e faixas | S6 | **ADITIVO** |
| A7 | `LocationSnapshot` e satélites | S7 | **ADITIVO** |
| A8 | Campos novos em `GameState` | todos | **ADITIVO** |
| A9 | `ephemeral?` em `ChatMessage` | S4 | **ADITIVO** |
| A10 | Campos novos em `GMResponse` | todos | **ADITIVO** |
| **B1** | **`rollFate` passa a devolver `ActionOutcome`** | S3 | **QUEBRA CHAMADORES** |
| **B2** | **`FateResult` / `FateEventType` ficam obsoletos** | S3 | **QUEBRA CHAMADORES** (transitivo de B1) |
| **B3** | **`DEFAULT_RECENT_MESSAGES` 100 → 12** | S5 | **não é tipo, é comportamento** — muda toda saída de prompt |
| **B4** | **`DB_VERSION` 3 → 4 + 2 stores novos + `saveGame` E `saveGameMeta`** | S5, S7 | **quebra em tempo de execução** se `onupgradeneeded` não for atualizado; **duplica memória** se `saveGameMeta` (`db.ts:142`) for esquecida |
| **N1** | **`SceneState` ainda não tem casa em `GameState`** | pré-requisito | ver a nota no fim |
| **N2** | **`position`/`effect` de `[GUIDELINES §11.12.1]` são obrigatórios** | ordem de aplicação | aplicar §11.12.1 **antes** de B1 — ver a nota no fim |

---

## A1 — S1, orçamento de conversa por personagem · ADITIVO

```ts
// ============================================================================
// S1 — ORÇAMENTO DE CONVERSA POR PERSONAGEM
// ============================================================================

/** Papel do NPC NA CENA (não a profissão). Define a paciência base. */
export type SocialRole =
	| 'confidant'  // família, amante, aliado jurado — base 8
	| 'patron'     // quem dá missão, empregador — base 6
	| 'merchant'   // base 5
	| 'bystander'  // transeunte, curioso — base 4
	| 'gatekeeper' // guarda, porteiro — base 3
	| 'rival'      // base 3
	| 'hostile';   // base 2

/** Ciclo de vida da disposição de conversar de um NPC. */
export type SocialStanceStatus =
	| 'engaged'    // conversa normal
	| 'impatient'  // patience <= 2: o Mestre DEVE mostrar o sinal físico
	| 'leaving'    // patience <= 0: o Mestre DEVE encerrar a conversa NESTE turno
	| 'silent'     // encerrou a conversa e FICOU no posto (gatekeeper/merchant/ocupante):
	               // state = 'idle', continua em participantIds e no grid, whereNext dispensado
	| 'withdrawn'  // saiu do LOCAL; state = 'idle'; fora de participantIds; whereNext obrigatório
	| 'refusing';  // affection <= -60: não abre cena de diálogo

/** Classificação do movimento social do jogador. O modelo rotula; o motor cobra. */
export type SocialMove =
	| 'repeat_refused' // custo 3
	| 'repeat_topic'   // custo 2
	| 'hostile_move'   // custo 2
	| 'new_question'   // custo 1 — padrão em caso de omissão
	| 'stall'          // custo 1
	| 'address_other'  // custo 0
	| 'concede';       // custo 0 e +1 de recuperação

/**
 * Disposição de conversa de UM NPC. Persiste entre cenas — é do personagem,
 * não da cena. Quem zera `patience` sai de cena de forma diegética.
 * `patience` é decrementado SOMENTE pelo motor; o modelo nunca conta.
 */
export interface NpcSocialState {
	characterId: string;
	role: SocialRole;
	/**
	 * 0..patienceMax. Cheio SOMENTE na primeira vez que este NPC entra em cena.
	 * Reabrir a cena NÃO restaura: quem já gastou volta com o que a regeneração
	 * por ausência devolveu — min(patienceMax, patience + floor(Δturnos / 3)).
	 */
	patience: number;
	/** clamp(BASE_BY_ROLE[role] + bônus de affection + bônus de trust, 2, 10). */
	patienceMax: number;
	status: SocialStanceStatus;
	/** O que ESTE NPC quer da conversa. Concreto. Sem isso ele não fala. */
	want: string;
	/** 0 = nada, 1 = parcial, 2 = satisfeito. Decide qual das três saídas ele usa. */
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
	 * OBRIGATÓRIO em 'withdrawn'; DISPENSADO em 'silent' — ele não saiu do lugar.
	 */
	whereNext?: string;
	/**
	 * Id do StoryClock de 4 segmentos que projeta esta bateria na cena corrente.
	 * Criado ao abrir a cena, descartado ao fechá-la. [GUIDELINES §4.1]
	 * Escrito pelo motor em S1.2 (`npcSocial[id].patienceClockId = clock.id`).
	 */
	patienceClockId?: string;
}

/** O que o modelo devolve por NPC endereçado. Nunca contém números. */
export interface SocialUpdate {
	characterId: string;
	socialMove: SocialMove;
	/** 2-3 palavras minúsculas nomeando o ASSUNTO, não a frase. */
	topicKey?: string;
	wantProgress?: 0 | 1 | 2;
	/**
	 * Obrigatório quando este NPC SAI DO LOCAL (status 'withdrawn'). ≤ 8 palavras.
	 * Omitido quando ele fica no posto (status 'silent') — não foi a lugar nenhum.
	 */
	whereNext?: string;
}
```

---

## A2 — S2, cadência de batalha · ADITIVO (ver N1)

```ts
// ============================================================================
// S2 — CADÊNCIA DE BATALHA
// ============================================================================

/** Os cinco eixos de aposta de um combate. Duas são declaradas na abertura. */
export type CombatStake = 'position' | 'resource' | 'time' | 'bond' | 'objective';

/**
 * Estado de um combate em curso. Vive em `SceneState.combat`.
 * Toda a aritmética é do motor: `escalation`, respondentes e `broken` nunca
 * vêm do modelo.
 */
export interface CombatState {
	/** SceneState.id ao qual pertence. */
	sceneId: string;
	/** 1-based. Invariante: round === scene.budget.spent + 1. */
	round: number;
	/**
	 * 0..6. Trilha de escalada, adaptada do escalation die de 13th Age.
	 * escalation = min(6, round - 1).
	 */
	escalation: number;
	hostileIds: string[];
	allyIds: string[];
	/** Quem reage nesta rodada. Escolhido por regra determinística do motor. */
	respondentId?: string;
	/** Segundo a reagir. Só existe a partir de escalation >= 3. */
	secondRespondentId?: string;
	/** Hostis com hp <= 30% e escalation >= 3: fogem, rendem-se ou pedem trégua. */
	broken: string[];
	/** Exatamente 2, declaradas na abertura da cena. */
	stakes: [CombatStake, CombatStake];
	/** Exatamente 2 condições de vitória. */
	victoryConditions: [string, string];
	/** Exatamente 1 condição de derrota. Derrota padrão é captura/perda, não morte. */
	defeatCondition: string;
}
```

---

## A3 — S3, dificuldade de ação · ADITIVO

```ts
// ============================================================================
// S3 — DIFICULDADE DE AÇÃO
// ============================================================================

/**
 * Escada de dificuldade, 7 degraus. Condensada da escala 1-10 do Cypher System.
 * 0 = Rotineiro (SEM sorteio, resultado 'success').
 * Acima de 6 não existe: é veto (S4), não dificuldade.
 */
export type DifficultyRung = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * SEM 'escalation' de propósito. A pressão de combate é paga uma única vez, nos
 * modificadores de goodChance/badChance de S2.2(b). Somá-la também como passo de
 * degrau contaria duas vezes e inverteria a assimetria calibrada de S2. Ver §8.
 */
export type DifficultyModifierSource =
	| 'item' | 'stat' | 'ally' | 'range' | 'health' | 'fiction' | 'clock' | 'trust';

/** Um passo de ajuste. Mostrado ao jogador como etiqueta na opção. */
export interface DifficultyModifier {
	/** Etiqueta para a UI. ≤ 4 palavras, no idioma da história. */
	label: string;
	/** −1 facilita um degrau, +1 dificulta um degrau. */
	steps: -1 | 1;
	source: DifficultyModifierSource;
}

/**
 * A avaliação completa de uma ação. O modelo produz `rung`, `reason` e `statKey`.
 * TODO o resto é do motor. `goodChance`/`badChance` alimentam a conversão em
 * OutcomeDegree definida nas diretrizes de RPG.
 */
export interface DifficultyAssessment {
	/** Degrau cru, dado pelo modelo. */
	rung: DifficultyRung;
	/** clamp(rung + net, 0, 6), com net travado em [-2, +2]. */
	finalRung: DifficultyRung;
	/** Justificativa do modelo, nomeando o obstáculo real. ≤ 12 palavras. */
	reason: string;
	/** Chave de `CharacterStats` consultada. Busca tolerante; ausência não é erro. */
	statKey?: string;
	modifiers: DifficultyModifier[];
	/** Derivados pelo motor da tabela de degraus. */
	goodChance: number;
	badChance: number;
}
```

**Alteração em tipo existente, ADITIVA** — `ActionOption` (`types.ts:287-293`) ganha um campo
opcional:

```ts
export interface ActionOption {
	text: string;
	goodChance: number;   // AGORA derivado pelo motor, não mais pelo modelo
	badChance: number;    // AGORA derivado pelo motor, não mais pelo modelo
	goodHint?: string;
	badHint?: string;
	/** NOVO — a avaliação de dificuldade que gerou os dois números acima. */
	difficulty?: DifficultyAssessment;
}
```

> A forma do tipo não muda (os dois campos continuam obrigatórios e numéricos), então **nenhum
> chamador quebra**. O que muda é **quem os escreve**: o schema de `actionOptions.prompt.ts:393-433`
> deixa de pedi-los ao modelo e o motor passa a preenchê-los.

---

## A4 — S4, veto do Mestre · ADITIVO (ver N1)

```ts
// ============================================================================
// S4 — VETO DO MESTRE A AÇÃO LIVRE
// ============================================================================

export type ActionVerdict = 'allow' | 'translate' | 'refuse';

/** As cinco categorias legítimas de recusa. Exaustivas. */
export type RefusalReason =
	| 'not_in_world'      // o universo não tem isso
	| 'character_cannot'  // falta membro, perícia, item ou conhecimento, AGORA
	| 'contradicts_fact'  // o estado já nega isso
	| 'off_stage'         // o alvo não está aqui
	| 'breaks_tone';      // importa elemento que o universo exclui

/**
 * Veredito sobre uma ação DIGITADA. Opções geradas nunca são vetadas.
 * Regra dura: verdict 'refuse' NÃO consome turno, orçamento de cena, relógio,
 * paciência nem sorteio — e a fala do mundo não é persistida.
 */
export interface ActionRuling {
	verdict: ActionVerdict;
	reason?: RefusalReason;
	/** A fala do mundo. ≤ 2 frases. OBRIGATÓRIA em 'refuse'. */
	inFiction?: string;
	/** Quem fala. Personagem no palco, ou omitido para narração do mundo. */
	speakerId?: string;
	/** O que FUNCIONARIA. ≤ 10 palavras. OBRIGATÓRIO em 'refuse'. */
	sideDoor?: string;
	/** A ação de fato executada. OBRIGATÓRIO em 'translate'. */
	translatedAs?: string;
}

/** Freio contra o Mestre que veta demais. Vive em `SceneState.refusals`. */
export interface RefusalLedger {
	/** Recusas nesta cena. Teto: 2. */
	sceneRefusals: number;
	/** Turno da última recusa. Duas seguidas são proibidas. */
	lastRefusalTurn: number;
	/** Turno do último uso de cada categoria. Mesma categoria: 1 a cada 5 turnos. */
	reasonLastUsedTurn: Partial<Record<RefusalReason, number>>;
}
```

---

## A5 — S5, memória episódica · ADITIVO

```ts
// ============================================================================
// S5 — MEMÓRIA EPISÓDICA E RECUPERAÇÃO POR RELEVÂNCIA
// ============================================================================

/** Lista fechada. Nada fora daqui vira memória. */
export type MemoryKind =
	| 'promise'   // importância base 8
	| 'debt'      // 8
	| 'secret'    // 7
	| 'betrayal'  // 9
	| 'wound'     // 6
	| 'death'     // 9
	| 'bargain'   // 6
	| 'discovery' // 5
	| 'refusal'   // 4
	| 'scene_summary'; // 3

export type MemoryStatus = 'open' | 'resolved' | 'broken' | 'archived';

/**
 * Um fato que a história não pode esquecer. Recuperado por
 * score = recency + importance + relevance (α = 1 nos três), modelado em
 * Generative Agents (Park et al., arXiv:2304.03442).
 * recency = 0.98 ^ (turnoAtual − lastAccessTurn).
 */
export interface MemoryItem {
	id: string;
	gameId: string;
	kind: MemoryKind;
	/** Uma frase, ≤ 25 palavras, consequência primeiro. Nomes próprios por extenso. */
	text: string;
	/** QUEM participou. Eixo principal de recuperação (peso 0.5 na relevância). */
	participantIds: string[];
	locationId?: string;
	/** ≤ 6, minúsculas, sem acento (peso 0.3 na relevância). */
	keywords: string[];
	/** 1..10. Base pela tabela; o modelo ajusta ±2. */
	importance: number;
	turn: number;
	/** É ISTO que decai, não `turn`. Atualizado a cada recuperação. */
	lastAccessTurn: number;
	status: MemoryStatus;
	/** Injetada sempre, ignorando o score. Teto de 4 simultâneas. */
	pinned: boolean;
	/** Prazo de promessa. Ao vencer sem resolução, o motor marca 'broken' sozinho. */
	dueTurn?: number;
}

/** O que o modelo emite. Máximo 2 por turno. A maioria dos turnos emite zero. */
export interface MemoryEmission {
	kind: Exclude<MemoryKind, 'scene_summary'>;
	text: string;
	participantIds: string[];
	keywords: string[];
	/** −2..+2 sobre a importância base do kind. */
	importanceAdjust?: number;
	dueTurn?: number;
}
```

---

## A6 — S6, grafo de afinidade / emoções · ADITIVO

```ts
// ============================================================================
// S6 — GRAFO DE AFINIDADE E EMOÇÃO
// ============================================================================

export type AffectionBand =
	| 'nemesis'   // <= -60
	| 'hostile'   // -59..-25
	| 'wary'      // -24..-8
	| 'neutral'   // -7..+7
	| 'warm'      // +8..+24
	| 'loyal'     // +25..+59
	| 'devoted';  // >= +60

export type TrustBand =
	| 'betrayed' | 'suspicious' | 'guarded' | 'neutral' | 'open' | 'confiding' | 'unconditional';

export type FearBand =
	| 'none'      // 0-14
	| 'wary'      // 15-39
	| 'afraid'    // 40-69
	| 'terrified';// >= 70

/** Rótulos que o modelo emite. Ele NUNCA emite números; o motor tem a tabela. */
export type BondEventKind =
	| 'saved_life' | 'defended_them' | 'showed_mercy' | 'kept_promise' | 'gave_gift'
	| 'helped' | 'paid_debt' | 'shared_secret' | 'refused_request' | 'threatened'
	| 'lied_caught' | 'insulted' | 'broke_promise' | 'stole_from' | 'sided_against'
	| 'attacked' | 'killed_ally';

/**
 * Uma aresta do grafo social. Chave em `GameState.bonds`: `${fromId}->${toId}`.
 * NPC→jogador usa os três eixos. NPC→NPC usa só `affection` (teto de 12 arestas).
 * Jogador→NPC não é modelado, por decisão de projeto.
 */
export interface Bond {
	/** Quem SENTE. Sempre um NPC. */
	fromId: string;
	/** Por quem. */
	toId: string;
	/** −100..+100. Gostar e odiar são o mesmo eixo, com sinal. */
	affection: number;
	/** −100..+100. Acreditar na sua palavra. */
	trust: number;
	/** 0..100. Sem sinal: medo não é o oposto de afeto. */
	fear: number;
	/**
	 * Resíduo do teto POR TURNO (25 / 25 / 30). Quando a soma dos eventos de um
	 * turno passa do teto, o excedente fica aqui e é drenado no turno seguinte,
	 * ANTES dos eventos novos, contra o mesmo teto. Descartado junto com a
	 * decadência (10 turnos sem evento). Sem isto, `killed_ally` (−45) aplicaria
	 * −25 e perderia −20 para sempre, virando um `attacked` (−25). Ver S6.2/T6.1.
	 */
	pendingAffection?: number;
	pendingTrust?: number;
	pendingFear?: number;
	lastEventTurn: number;
	/** A UMA coisa que este NPC guarda a seu respeito. ≤ 12 palavras. Vai para a UI. */
	note?: string;
}

/** O que o modelo devolve por evento. Máximo 4 por turno, 2 por vínculo. */
export interface BondEvent {
	/** Quem sente (um NPC). */
	targetId: string;
	kind: BondEventKind;
	/** Até 3 contabilizadas; cada uma recebe 40% do Δaffection. */
	witnessIds?: string[];
	/** Atualiza Bond.note. ≤ 12 palavras. */
	note?: string;
}
```

**Alteração em tipo existente, ADITIVA (só JSDoc)** — `Character.relationships` (`types.ts:100`):

```ts
	/**
	 * @deprecated desde S6. Substituído por `GameState.bonds` (Bond).
	 * Mantido apenas para migração; nenhum código novo deve ler ou escrever aqui.
	 * Migração em `utils/migration.ts`:
	 *   affection = clamp((v - 50) * 2, -100, 100)
	 *   trust     = clamp( v - 50,      -100, 100)
	 *   fear      = 0
	 */
	relationships: Record<string, number>;
```

> Não remova o campo nesta onda. Removê-lo quebraria `services/ai/storyInitialization.ts:509,526`,
> `services/ai/openaiClient.ts:317-349,421,433`, `hooks/useGameEngine.ts:688,1144,1159-1161` e
> `tests/core.test.ts:16-17`. A migração torna a remoção segura numa onda futura.

---

## A7 — S7, cache de cenário · ADITIVO

```ts
// ============================================================================
// S7 — CACHE DE CENÁRIO VISITADO
// ============================================================================

export type ElementState = 'intact' | 'opened' | 'broken' | 'burned' | 'taken' | 'locked';
export type LocationDanger = 'safe' | 'watched' | 'hostile';
export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
/** Os únicos tipos de fato novo que a deriva pode acrescentar (elapsed >= 40). */
export type DriftType = 'occupant' | 'repair' | 'notice';

export interface NpcPlacement {
	characterId: string;
	position: GridPosition;
	state: Character['state'];
	/** true quando a deriva o removeu do local. */
	gone?: boolean;
	/** Onde ele foi parar. Copiado de NpcSocialState.whereNext (S1). */
	whereNext?: string;
}

/**
 * UM por local, sobrescrito quando o jogador sai. NÃO é histórico —
 * histórico é `GridSnapshot`, que é por mensagem.
 * Permite re-hidratar um local sem regerar imagem, grid nem descrição.
 */
export interface LocationSnapshot {
	locationId: string;
	gameId: string;
	/** A descrição usada em TODA revisita. Só muda por consequência. */
	canonicalDescription: string;
	elements: GridElement[];
	/** Chave = GridElement.id. O baú aberto continua aberto. */
	elementStates: Record<string, ElementState>;
	npcPlacements: NpcPlacement[];
	/** ≤ 6 itens, ≤ 12 palavras cada. NUNCA derivam. */
	playerChanges: string[];
	exits: { toLocationId: string; label: string }[];
	danger: LocationDanger;
	timeOfDay: TimeOfDay;
	lastVisitTurn: number;
	visitCount: number;
}
```

---

## A8 — Campos novos em `GameState` · ADITIVO

Todos opcionais. `GameState` está em `types.ts:182-223`.

```ts
	// --- Sistema de cena (tipos congelados em types.ts:586-689) ---
	/** Cena corrente. NOTA: `SceneState` foi congelado sem casa; esta é a casa. */
	scene?: SceneState;

	// --- S1 ---
	/** Disposição de conversa por NPC. Chave = characterId. Leve; cabe no metaData. */
	npcSocial?: Record<string, NpcSocialState>;

	// --- S6 ---
	/** Grafo social. Chave = `${fromId}->${toId}`. Leve; cabe no metaData. */
	bonds?: Record<string, Bond>;

	// --- S5 ---
	/**
	 * Memória episódica. Coleção PESADA: store própria.
	 * Destruturar para fora do metaData nos DOIS pontos: db.ts:97 (saveGame) E
	 * db.ts:142 (saveGameMeta, o caminho de clique). Ver B4.
	 */
	memories?: MemoryItem[];

	// --- S7 ---
	/**
	 * Cache de cenário. Chave = locationId. Coleção PESADA: store própria.
	 * Mesma regra dos dois pontos de desestruturação (db.ts:97 e :142). Ver B4.
	 */
	locationSnapshots?: Record<string, LocationSnapshot>;
```

**Alterações aditivas em `SceneState`** (congelado em `types.ts:652-666`) — dois campos opcionais:

```ts
	/** S2 — presente somente quando kind === 'combat'. */
	combat?: CombatState;
	/** S4 — freio contra excesso de veto. */
	refusals?: RefusalLedger;
```

> Acrescentar campo **opcional** a uma interface não quebra nenhum chamador: todo objeto
> `SceneState` já existente continua atribuível. Está listado à parte só porque `SceneState` é um
> contrato congelado e a Onda 2 precisa saber que o tocou de propósito.

---

## A9 — `ephemeral` em `ChatMessage` · ADITIVO

`ChatMessage` está em `types.ts:125-134`.

```ts
	/**
	 * S4 — mensagem que NÃO é persistida nem entra no contexto.
	 * Usada pela linha do mundo numa recusa: ela é mostrada e descartada,
	 * para que tentativas recusadas não poluam a história nem o `pageNumber`.
	 */
	ephemeral?: boolean;
```

Exige uma linha em `utils/messages.ts` (`sanitizeMessages`, linha 6), que é o filtro usado por
`db.ts:98` antes de gravar: descartar `msg.ephemeral === true`.

---

## A10 — Campos novos em `GMResponse` · ADITIVO

`GMResponse` está em `types.ts:272-282`. Todos opcionais.

```ts
export interface GMResponse {
	messages: GMResponseMessage[];
	stateUpdates: {
		newLocations?: Location[];
		newCharacters?: Character[];
		updatedCharacters?: Partial<Character>[];
		locationChange?: string;
		eventLog?: string;
	};

	// --- S1 ---
	/** Um por NPC endereçado. Máximo 3. */
	socialUpdates?: SocialUpdate[];

	// --- S2 ---
	sceneUpdate?: {
		kind?: SceneKind;
		/** Pergunta fechada de sim/não. */
		objective?: string;
		exitReason?: SceneExitReason;
		stakes?: [CombatStake, CombatStake];
		victoryConditions?: [string, string];
		defeatCondition?: string;
	};

	// --- S5 ---
	/** Máximo 2 por turno. A maioria dos turnos: nenhuma. */
	memories?: MemoryEmission[];
	resolvedMemoryIds?: string[];
	brokenMemoryIds?: string[];

	// --- S6 ---
	/** Máximo 4 por turno. Substitui `updatedCharacters[].relationships`. */
	bondEvents?: BondEvent[];

	// --- S7 ---
	locationUpdate?: {
		/** Máximo 2 por turno. ≤ 12 palavras cada. */
		playerChanges?: string[];
		elementStates?: { symbol: string; state: ElementState }[];
		danger?: LocationDanger;
		/** Só quando DRIFT ALLOWANCE > 0. Exatamente um. ≤ 15 palavras. */
		driftFact?: string;
	};
}
```

---

## B1 — `rollFate` passa a devolver `ActionOutcome` · **QUEBRA CHAMADORES**

Hoje (`services/ai/openaiClient.ts:1603-1626`):

```ts
export const rollFate = (option: ActionOption): FateResult => { … } // 'good' | 'bad' | 'neutral'
```

Depois:

```ts
/**
 * Resolve uma ação em UM dos seis graus, usando as chances já derivadas do
 * degrau de dificuldade (S3). Substitui o colapso ternário anterior, que
 * deixava 60-80% dos turnos sem instrução nenhuma.
 * `finalRung === 0` retorna { degree: 'success' } sem sortear.
 */
export const resolveAction = (
	option: ActionOption,
	context: { finalRung: DifficultyRung; position: 'controlled' | 'risky' | 'desperate' },
): ActionOutcome => { … }
```

**Chamadores que quebram e precisam ser atualizados no mesmo commit — são 12 ARQUIVOS.**
A lista foi fechada por `grep -rn "FateEventType\|FateResult\|rollFate" --include="*.ts"
--include="*.tsx"` em 2026-08-06 e é exaustiva. Nenhum deles pode ficar de fora: `FateResult`
sai do tipo e tudo o que o nomeia deixa de compilar.

| # | Arquivo:linha | O que muda |
|---|---|---|
| 1 | `components/ActionInput/ActionInput.tsx:5` | import de `FateResult` → `ActionOutcome` |
| 1 | `components/ActionInput/ActionInput.tsx:8` | import de `rollFate` → `resolveAction` |
| 1 | `components/ActionInput/ActionInput.tsx:108-114` | `const fateResult = rollFate(option)` → `resolveAction(...)`; a guarda `if (fateResult.type !== 'neutral')` vira a guarda de grau (ver abaixo) |
| 1 | `components/ActionInput/ActionInput.tsx:173-179` | idem, para a ação digitada |
| 1 | `components/ActionInput/ActionInput.tsx:52-53` | `useState<FateResult\|null>` → `useState<ActionOutcome\|null>` e `useState<ToastPayload\|null>` |
| 1 | `components/ActionInput/ActionInput.tsx:22` | assinatura de `onSendMessage` |
| 1 | **`components/ActionInput/ActionInput.tsx:563-573`** | **`<FateToast type={showFateToast.type} hint={showFateToast.hint} />` — `ActionOutcome` NÃO tem `.type` nem `.hint` (`types.ts:683-689`). Sem a mudança abaixo, isto NÃO COMPILA.** |
| 2 | **`components/FateToast/FateToast.tsx:4,7`** | `import { FateEventType }` e a prop `type: FateEventType` → `degree: OutcomeDegree`. Ver a especificação do toast abaixo. |
| 3 | `hooks/useGameEngine.ts:8` | import de `FateResult` |
| 3 | `hooks/useGameEngine.ts:80` e `:1042` | assinatura de `handleSendMessage(directMessage?, fateResult?)` |
| 3 | `hooks/useGameEngine.ts:1116` | passagem para `generateGameTurn` |
| 4 | `services/ai/openaiClient.ts:8` | import de `FateResult` |
| 4 | `services/ai/openaiClient.ts:1063` (assinatura de `generateGameTurn`) | parâmetro `fateResult?: FateResult` → `outcome: ActionOutcome` (**obrigatório**: todo turno tem um grau) |
| 4 | `services/ai/openaiClient.ts:1601-1626` | o JSDoc e o corpo de `rollFate` |
| 5 | `services/ai/prompts/gameMaster.prompt.ts:43` (import), **`:87`** (o campo `fateResult?: FateResult` da interface; `:70-75` é só o JSDoc que o descreve), `:254` (JSDoc de `buildGameMasterPrompt`) e `:452-485` (o bloco `fateInstruction`) | o bloco de fate binário é **removido** e substituído pelo bloco de resolução por grau |
| 6 | `services/ai/systemPrompts.ts:84` | só JSDoc (`@param {FateResult}`), mas o nome some do projeto: atualize junto |
| 7 | `types.ts:285,295-298` | as duas declarações; ver B2 |
| 8 | `__tests__/components/ActionInput.test.tsx:29` | `rollFate: jest.fn().mockReturnValue({ type: 'neutral' })` → `resolveAction: jest.fn().mockReturnValue({ degree: 'partial', position: 'risky', effect: 'standard' })` |
| 9 | **`__tests__/components/FateToast.test.tsx:4,214`** | `import { FateEventType }` e `const types: FateEventType[] = ['good','bad','neutral']` → os graus que o toast realmente aceita |
| 10 | `__tests__/services/openaiClient.test.ts:1,102-252` | todo o bloco `describe('rollFate')` |
| 11 | **`__tests__/services/systemPrompts.test.ts:9,210-259`** | 5 literais `const fateResult: FateResult = { type: … }` |
| 12 | **`__tests__/types.test.ts:12-13,437-471`** | os `describe` de `FateResult` e de `FateEventType` |

#### O que o `FateToast` passa a mostrar — especificado, não deixado em aberto

Hoje o toast é disparado por `fateResult.type !== 'neutral'` e recebe `type` + `hint`.
Depois de B1 não existe `.type`, e os seis `OutcomeDegree` não podem virar seis toasts — `partial` e
`success_at_cost` são os graus **mais frequentes por desenho** (`types.ts:670-672`), então um toast
por grau viraria um pop-up a cada turno. Contrato novo:

```ts
// components/FateToast/FateToast.tsx
interface FateToastProps {
	/** SOMENTE 'critical_success' ou 'critical_failure'. Os outros 4 graus não abrem toast. */
	degree: Extract<OutcomeDegree, 'critical_success' | 'critical_failure'>;
	/** goodHint da opção em crítico bom, badHint em crítico ruim. Segue opcional. */
	hint?: string;
	onClose: () => void;
	labels: { fateGood: string; fateBad: string };
}
```

E em `ActionInput.tsx`, no lugar da guarda de `!== 'neutral'`:

```ts
const outcome = resolveAction(option, { finalRung, position });
setLastOutcome(outcome);

if (outcome.degree === 'critical_success' || outcome.degree === 'critical_failure') {
	setShowFateToast({
		degree: outcome.degree,
		hint: outcome.degree === 'critical_success' ? option.goodHint : option.badHint,
	});
}
```

Mapeamento de rótulo, um para um com o que existe hoje: `critical_success` → `labels.fateGood` e o
ícone `Sparkles`; `critical_failure` → `labels.fateBad` e o ícone `AlertTriangle`. Os outros quatro
graus **não** são silenciados no jogo — eles aparecem onde já apareciam, na narração do Mestre, que
agora recebe o grau resolvido em vez de nada (é o defeito B7 que S3 conserta). O toast continua sendo
só para o extraordinário.

---

## B2 — `FateResult` e `FateEventType` ficam obsoletos · **QUEBRA CHAMADORES** (transitivo)

`types.ts:285-298`. Não os apague na mesma onda que B1; marque e remova depois que todos os
chamadores de B1 estiverem migrados.

```ts
/** @deprecated desde S3. Substituído por `OutcomeDegree` (types.ts:674-680). */
export type FateEventType = 'good' | 'bad' | 'neutral';

/** @deprecated desde S3. Substituído por `ActionOutcome` (types.ts:683-689). */
export interface FateResult { type: FateEventType; hint?: string; }
```

---

## B3 — `DEFAULT_RECENT_MESSAGES` 100 → 12 · comportamento, não tipo

`services/ai/prompts/helpers.ts:31`. Não muda assinatura, muda **tudo** que sai nos prompts.
Consumidores a revisar no mesmo commit:

| Arquivo:linha | Nova janela |
|---|---|
| `services/ai/openaiClient.ts:1094` | **12**, e **deixa de usar `JSON.stringify`** — vira `Nome: texto` por linha |
| `services/ai/prompts/actionOptions.prompt.ts:168` | **6** |
| `services/ai/prompts/customActionAnalysis.prompt.ts:104` | **6** |
| `services/ai/prompts/textClassification.prompt.ts:135` | **6** |

---

## B4 — `DB_VERSION` 3 → 4 e dois stores novos · **quebra em tempo de execução**

`services/db.ts`. Três pontos, todos obrigatórios juntos:

| Onde | Mudança |
|---|---|
| `db.ts:6` | `const DB_VERSION = 4;` |
| `db.ts:18-25` | acrescentar `MEMORIES: 'memories'` e `LOCATION_SNAPSHOTS: 'locationSnapshots'` |
| `db.ts:41-67` | dois ramos novos em `onupgradeneeded`, com `keyPath: 'id'` / `keyPath: 'locationId'` e índice `by_game_id`, no mesmo formato dos existentes |
| `db.ts:84-126` (`saveGame`) | incluir as duas stores na transação; destruturar `memories` e `locationSnapshots` para fora do `metaData` na linha `:97` |
| **`db.ts:134-145` (`saveGameMeta`)** | **acrescentar `memories` e `locationSnapshots` à desestruturação de descarte da linha `:142`** — ver o bloco abaixo. **Esquecer esta linha reintroduz exatamente a duplicação de memória corrigida no commit `ac5ae2d`.** |
| `db.ts:149-215` (`loadGame`) | hidratar as duas coleções — e **sobrescrevê-las explicitamente** no objeto `fullState` de `:202-209`, nunca deixá-las virem do spread de `metaData` |
| `db.ts:251+` (`deleteGame`) | apagar as linhas das duas stores |
| `db.ts:326+` / `:382+` (export/import) | `EXPORT_VERSION` 2 → 3 e as duas coleções no pacote |

Sem o ramo em `onupgradeneeded`, qualquer jogo salvo abre e falha ao gravar. É o único item desta
spec que causa perda de dados se implementado pela metade.

#### `saveGameMeta` — o caminho quente que a spec quase esqueceu

`saveGameMeta` (`db.ts:134-145`) grava **só a store `games`** e é chamada por `lightUpdateStory`
(`hooks/useGameEngine.ts:532`) a **cada atualização leve de UI** — `viewedCards`,
`gridLastViewedMessageNumber`, coisas de clique. Ela tem a **própria** desestruturação de descarte, e
ela lista apenas as 5 coleções que existiam antes desta spec:

```ts
// db.ts:142-143, HOJE — repare no que NÃO está na lista
const { characters: _c, locations: _l, events: _e, gridSnapshots: _g, messages: _m, ...metaData } = gameState;
tx.objectStore(STORES.GAMES).put(metaData);
```

Com `memories` (até 120 itens) e `locationSnapshots` (um objeto por local visitado, ~5 KB cada)
morando em `GameState`, **as duas coleções inteiras seriam gravadas dentro da linha do store `games`
a cada clique**, além de já estarem normalizadas nas suas próprias stores. Duas cópias, uma delas
reescrita dezenas de vezes por sessão. É a mesma classe de bug de `ac5ae2d`. Depois:

```ts
// db.ts:142-143, DEPOIS
const {
	characters: _c, locations: _l, events: _e, gridSnapshots: _g, messages: _m,
	memories: _mem, locationSnapshots: _snap,          // NOVO — S5 e S7
	...metaData
} = gameState;
tx.objectStore(STORES.GAMES).put(metaData);
```

E a contrapartida obrigatória na leitura. `loadGame` monta o estado assim (`db.ts:202-209`):

```ts
const fullState: GameState = {
	...metaData,               // <- pode conter uma cópia VELHA de memories/locationSnapshots
	characters, locations, messages: sanitizedMessages, events: evtsArr, gridSnapshots: sortedGrids,
	memories: memsArr,                          // NOVO — precisa vir DEPOIS do spread
	locationSnapshots: snapsByLocationId,       // NOVO — idem
};
```

**A ordem importa e é a metade que costuma faltar:** qualquer coleção não sobrescrita explicitamente
depois do spread é servida pela cópia velha que ficou dentro de `metaData` — inclusive as linhas
gravadas por versões anteriores do app, antes do bump. Sobrescrever sempre torna a leitura idempotente
e faz a cópia velha morrer no primeiro `saveGame` seguinte.

`npcSocial` (S1) e `bonds` (S6) **continuam** dentro do `metaData` de propósito: são poucos bytes por
NPC e não têm store própria. Só as duas coleções pesadas saem.

---

## N1 — Nota de pré-requisito: `SceneState` não tem casa

O commit PREP congelou `SceneState`, `SceneBudget`, `StoryClock`, `OutcomeDegree` e `ActionOutcome`
em `types.ts:586-689`, mas **`GameState` (types.ts:182-223) não tem nenhum campo que os armazene** —
não há `scene`, não há `clocks`, não há `outcome`. Verificado por leitura: nenhum arquivo do projeto
importa `SceneState` fora de `types.ts`.

Portanto o primeiro commit da Onda 2 precisa, antes de qualquer sistema desta spec:

1. acrescentar `scene?: SceneState` a `GameState` (bloco A8);
2. inicializar a cena de abertura em `handleCreateStory` (`hooks/useGameEngine.ts:571`, onde
   `turnCount: 0` é definido em `:710`);
3. incrementar `scene.budget.spent` no mesmo lugar onde `turnCount` é incrementado
   (`hooks/useGameEngine.ts:1121`) — e **somente lá**, para que a regra "recusa não consome turno"
   (S4) tenha um único ponto de verdade.

Sem isso, S1, S2 e S4 não têm onde escrever.

Verificado por leitura em 2026-08-06: `grep -rn "SceneState" --include="*.ts" --include="*.tsx"`
devolve **uma única linha** — a própria declaração em `types.ts:652`. E `GameState`
(`types.ts:182-223`) não contém nenhum campo `scene`, `clock` ou `outcome`.

---

## N2 — Cuidado ao colar junto de `[GUIDELINES §11.12.1]`: `position` e `effect` são OBRIGATÓRIOS

O commit PREP da Onda 2 cola este documento e o das diretrizes. **§11.12.1 acrescenta a
`ActionOutcome` dois campos NÃO-opcionais:**

```ts
// ActionOutcome — adição de §11.12.1 (repare na ausência de `?`)
	position: OutcomePosition;   // 'controlled' | 'risky' | 'desperate'
	effect: OutcomeEffect;       // 'limited' | 'standard' | 'great'
```

Consequências que atravessam **este** documento:

1. **Isso é seguro hoje, e só hoje.** Como nada no projeto constrói um `ActionOutcome` (N1), tornar
   dois campos obrigatórios não quebra chamador nenhum **neste momento**. Se a Onda 2 implementar
   `resolveAction` (B1) **antes** de aplicar §11.12.1, ela passa a quebrar. **Aplique §11.12.1
   primeiro.**
2. **B1 fica com um contrato maior do que o descrito na spec.** `resolveAction` não pode devolver só
   `degree` — tem de preencher **`position` e `effect` também**, senão o objeto não compila. A
   assinatura final é:

```ts
export const resolveAction = (
	option: ActionOption,
	context: { finalRung: DifficultyRung; position: OutcomePosition },
): ActionOutcome => { … };   // devolve degree + cost? + advancedClockIds? + position + effect
```

   `position` entra como **entrada** (quem a deriva é §3.5 das diretrizes) e é repassada ao
   resultado; `effect` é derivado pelo motor na mesma etapa. Nenhum dos dois vem do modelo.
3. **`SceneState.npcWant?` e `SceneState.npcPatienceClockId?` são opcionais** e **não colidem** com
   `NpcSocialState.want` / `NpcSocialState.patienceClockId` (bloco A1): os de `SceneState` são a
   projeção do **interlocutor principal** da cena; os de `NpcSocialState` são a verdade por NPC.
   Ver §0.4 R3 da spec. Não unifique os dois pares — são cardinalidades diferentes (1 vs N).
