/**
 * @fileoverview Prompt de Opções de Ação - Gerador de Sugestões Contextuais
 *
 * Este módulo contém o prompt responsável por gerar 5 opções de ação contextuais
 * para o jogador, cada uma com probabilidades de eventos bons e ruins associadas.
 * Implementa o sistema de "destino" que adiciona aleatoriedade narrativa ao jogo.
 *
 * @module prompts/actionOptions
 *
 * @description
 * O Action Options Prompt é usado para:
 *
 * - **Sugerir ações** - Gerar 5 opções relevantes ao contexto atual
 * - **Definir riscos** - Atribuir probabilidades de eventos positivos e negativos
 * - **Variar tipos** - Misturar diálogos, exploração, combate e interações
 * - **Prover dicas** - Indicar o que pode acontecer de bom ou ruim
 *
 * Este prompt alimenta o sistema de "rolagem de destino" onde cada ação
 * tem uma chance de desencadear consequências inesperadas.
 *
 * @example
 * ```typescript
 * import { buildActionOptionsPrompt } from './prompts/actionOptions.prompt';
 *
 * const prompt = buildActionOptionsPrompt({
 *   gameState,
 *   language: 'pt'
 * });
 * ```
 *
 * @see {@link ActionOptionsPromptParams} - Parâmetros aceitos pela função
 * @see {@link ActionOptionsResponse} - Formato da resposta esperada
 */

import { GameState, Language, ChatMessage, Character, Location, GridCharacterPosition, GridElement } from '../../../types';
import { getLanguageName } from '../../../i18n/locales';
import { formatInventorySimple, normalizeInventory, getNarrativeWindow, SIDE_TASK_RECENT_MESSAGES } from './helpers';
import { getItemAwarenessRulesForPrompt } from '../../../constants/economy';

/**
 * Parâmetros necessários para construir o prompt de opções de ação.
 *
 * @interface ActionOptionsPromptParams
 * @property {GameState} gameState - Estado completo do jogo para contexto
 * @property {Language} language - Idioma para geração das opções ('en', 'pt', 'es')
 */
export interface ActionOptionsPromptParams {
  /** Estado completo do jogo incluindo localização, personagem e histórico recente */
  gameState: GameState;
  /** Idioma no qual as opções de ação devem ser geradas */
  language: Language;
}

/**
 * Representa uma opção de ação gerada pelo MODELO.
 *
 * Onda 2: `goodChance`/`badChance` **saíram da saída do modelo**. Quem os escreve
 * é o MOTOR, derivando-os do degrau (`rung`) pela tabela de S3.2, antes de
 * qualquer consumidor (UI, `rollFate`, persistência) ler o objeto. Eles seguem
 * declarados aqui, opcionais, porque é o mesmo objeto que o motor completa.
 *
 * @interface GeneratedActionOption
 */
export interface GeneratedActionOption {
  /** Texto curto descrevendo a ação (3-8 palavras) */
  text: string;
  /** [GUIDELINES §7.1] Que tipo de aposta esta opção é. Emitido pelo MODELO. */
  intent?: 'PRESS' | 'LEVERAGE' | 'PROBE' | 'SIDESTEP' | 'ESCALATE';
  /** [GUIDELINES §7.2] O que pode piorar. ≤ 6 palavras. Emitido pelo MODELO. */
  risks?: string;
  /** [GUIDELINES §7.2] Gasto dê no que der. ≤ 6 palavras, ou "nada". Emitido pelo MODELO. */
  costs?: string;
  /** [SPEC S3] Degrau cru da escada, 0..6. Emitido pelo MODELO. */
  rung?: number;
  /** [SPEC S3] Justificativa nomeando o obstáculo real. ≤ 12 palavras. Emitido pelo MODELO. */
  reason?: string;
  /** [SPEC S3] Atributo da ficha em que a ação se apoia. Busca tolerante no motor. */
  statKey?: string;
  /** Probabilidade de evento positivo (0-50%). Derivada pelo MOTOR a partir de `rung`. */
  goodChance?: number;
  /** Probabilidade de evento negativo (0-50%). Derivada pelo MOTOR a partir de `rung`. */
  badChance?: number;
  /** Descrição breve do potencial benefício (extremo `critical_success`) */
  goodHint: string;
  /** Descrição breve do potencial prejuízo (extremo `critical_failure`) */
  badHint: string;
}

/**
 * Formato da resposta esperada do prompt de opções de ação.
 *
 * @interface ActionOptionsResponse
 * @property {GeneratedActionOption[]} options - Array de exatamente 5 opções de ação
 */
export interface ActionOptionsResponse {
  options: GeneratedActionOption[];
}

/**
 * Constrói o prompt para gerar opções de ação contextuais.
 *
 * Este prompt instrui a IA a criar 5 ações (3 na batida de decisão de combate)
 * que:
 *
 * **1. Sejam Contextuais:**
 * - Relevantes à localização atual
 * - Apropriadas à situação recente
 * - Considerem NPCs presentes
 *
 * **2. Sejam Concisas:**
 * - 3-8 palavras cada
 * - Claras e diretas
 * - Sem ambiguidade
 *
 * **3. Tenham Variedade por INTENÇÃO DRAMÁTICA** [GUIDELINES §7.1]:
 * - `PRESS`, `LEVERAGE`, `PROBE`, `SIDESTEP`, `ESCALATE` — uma de cada
 * - Duas opções que arriscam a mesma coisa são uma opção desperdiçada
 * - A exigência antiga de "pelo menos 1 opção de diálogo TODO turno" está
 *   **revogada**: era ela que garantia que a conversa nunca acabava
 *
 * **4. Nomeiem o DEGRAU, nunca a porcentagem** [SPEC S3]:
 * - `rung` 0..6 (0 = Rotineiro, sem sorteio; 6 = Heroico)
 * - `reason` nomeia o obstáculo real; `statKey` é o atributo consultado
 * - O MOTOR converte o degrau em `goodChance`/`badChance`
 *
 * **5. Declarem o que arriscam e o que custam** [GUIDELINES §7.2]:
 * - `risks`: o que pode piorar
 * - `costs`: o que é gasto dê no que der
 *
 * **6. Forneçam Dicas dos dois extremos:**
 * - goodHint: "encontrar tesouro", "ganhar aliado"
 * - badHint: "alertar inimigos", "acionar armadilha"
 *
 * @param {ActionOptionsPromptParams} params - Parâmetros de entrada
 * @param {GameState} params.gameState - Estado atual do jogo
 * @param {Language} params.language - Idioma alvo
 *
 * @returns {string} O prompt formatado para envio à API da OpenAI
 *
 * @example
 * ```typescript
 * // Em uma taverna medieval
 * const tavernPrompt = buildActionOptionsPrompt({
 *   gameState: tavernGameState,
 *   language: 'pt'
 * });
 * // Pode gerar:
 * // 1. PRESS    "Exigir o nome do fiador"   rung 3
 * // 2. LEVERAGE "Pagar a rodada da mesa"    rung 1  custa: 12 moedas
 * // 3. PROBE    "Ler a cara do taverneiro"  rung 2
 * // 4. SIDESTEP "Encostar na parede do fundo" rung 1
 * // 5. ESCALATE "Virar a mesa e gritar"     rung 4
 * ```
 *
 * @remarks
 * Complexidade muda EFEITO, nunca a chance de falhar. Um plano engenhoso feito
 * de coisas que existem na cena não é um degrau mais alto do que um plano
 * simples — punir elaboração é o defeito que este prompt existe para não ter.
 */
export function buildActionOptionsPrompt({
  gameState,
  language,
}: ActionOptionsPromptParams): string {
  const langName = getLanguageName(language);
  const player: Character | undefined =
    gameState.characters[gameState.playerCharacterId];
  const currentLocation: Location | undefined =
    gameState.locations[gameState.currentLocationId];
  const recentMessages: ChatMessage[] = getNarrativeWindow(
    gameState.messages,
    SIDE_TASK_RECENT_MESSAGES
  ).ordered;

  // Get player inventory and gold
  const normalizedInventory = normalizeInventory(player?.inventory);
  const playerInventory = formatInventorySimple(normalizedInventory);
  const playerGold = player?.stats?.gold ?? 0;
  const playerHp = player?.stats?.hp ?? 100;
  const playerMaxHp = player?.stats?.maxHp ?? 100;
  const healthPercent = Math.round((playerHp / playerMaxHp) * 100);

  // Obter NPCs presentes na localização atual (excluindo o jogador)
  const npcsInLocation: Character[] = Object.values(gameState.characters).filter(
    (char) =>
      char.locationId === gameState.currentLocationId &&
      char.id !== gameState.playerCharacterId &&
      char.state !== 'dead'
  );

  // Get NPC info with inventory/gold hints
  const npcList = npcsInLocation.map(npc => {
    const npcInventory = normalizeInventory(npc.inventory);
    const hasItems = npcInventory.length > 0;
    const npcGold = npc.stats?.gold;
    return `- ${npc.name} (${npc.state}): ${npc.description}${hasItems ? ' [has items]' : ''}${npcGold ? ` [${npcGold}g]` : ''}`;
  }).join('\n') || 'No one else is here';

  // Obter localizações conectadas
  const connectedLocations: Location[] = (currentLocation?.connectedLocationIds || [])
    .map((id) => gameState.locations[id])
    .filter(Boolean);

  // Construir contexto narrativo do heavyContext
  const heavyContext = gameState.heavyContext;
  const narrativeContext: string[] = [];

  if (heavyContext?.mainMission) {
    narrativeContext.push(`Main Mission: ${heavyContext.mainMission}`);
  }
  if (heavyContext?.currentMission) {
    narrativeContext.push(`Current Objective: ${heavyContext.currentMission}`);
  }
  if (heavyContext?.activeProblems?.length) {
    narrativeContext.push(`Active Problems: ${heavyContext.activeProblems.join('; ')}`);
  }
  if (heavyContext?.currentConcerns?.length) {
    narrativeContext.push(`Current Concerns: ${heavyContext.currentConcerns.join('; ')}`);
  }
  if (heavyContext?.importantNotes?.length) {
    narrativeContext.push(`Important Notes: ${heavyContext.importantNotes.join('; ')}`);
  }

  // Check for consumables
  const consumables = normalizedInventory.filter(item => item.consumable);
  const hasHealingItems = consumables.some(item =>
    item.name.toLowerCase().includes('potion') ||
    item.name.toLowerCase().includes('heal') ||
    item.name.toLowerCase().includes('cura') ||
    item.name.toLowerCase().includes('poção')
  );

  // Build grid context section if available
  let gridContextSection = '';
  if (gameState.gridSnapshots && gameState.gridSnapshots.length > 0) {
    const latestGrid = gameState.gridSnapshots[gameState.gridSnapshots.length - 1];
    const playerPos = latestGrid.characterPositions.find((p: GridCharacterPosition) => p.isPlayer);
    const playerX = playerPos?.position.x ?? 5;
    const playerY = playerPos?.position.y ?? 5;

    // Format character positions
    const gridPositions = latestGrid.characterPositions
      .map((pos: GridCharacterPosition) => {
        const distance = pos.isPlayer
          ? ''
          : ` (${Math.abs(pos.position.x - playerX) + Math.abs(pos.position.y - playerY)} cells away)`;
        return `- @ ${pos.characterName}${pos.isPlayer ? ' [PLAYER]' : ''}: (${pos.position.x}, ${pos.position.y})${distance}`;
      })
      .join('\n');

    // Format scene elements
    let elementsText = '';
    if (latestGrid.elements && latestGrid.elements.length > 0) {
      const elementsList = latestGrid.elements
        .map((elem: GridElement) => {
          const distFromPlayer = Math.abs(elem.position.x - playerX) + Math.abs(elem.position.y - playerY);
          return `- [${elem.symbol}] ${elem.name}: (${elem.position.x}, ${elem.position.y}) - ${distFromPlayer} cells away\n    → ${elem.description}`;
        })
        .join('\n');
      elementsText = `\n\n**Scene Elements:**\n${elementsList}`;
    }

    gridContextSection = `
=== SPATIAL MAP (10x10 GRID) ===
**Characters:**
${gridPositions}
${elementsText}

**Legend:** @ = Character, [A-Z] = Interactable elements
**Proximity:** 0-1 cells = adjacent, 2-3 = nearby, 4+ = far (needs movement)
`;
  }

  // [SPEC S2.2/S2.6] Batida de decisão: na escalada 6 a luta acaba, de um jeito
  // ou de outro. São 3 opções, e as três são saídas.
  const escalation = gameState.scene?.combat?.escalation ?? 0;
  const isDecisionBeat = gameState.scene?.kind === 'combat' && escalation >= 6;
  const optionCount = isDecisionBeat ? 3 : 5;

  // [GUIDELINES §2.4] Em cena que está fechando, TODA opção aponta para uma saída.
  const scene = gameState.scene;
  const sceneIsClosing =
    !!scene && (scene.status === 'closing' || scene.status === 'closed' || scene.budget.spent >= scene.budget.softLimit);

  return `
<role>
You are a game master assistant generating ${optionCount} contextual action options for the player.
Your mission: Create meaningful choices that advance the narrative. Each option bets something
DIFFERENT. The engine turns your difficulty rungs into odds — you never write a percentage.
</role>

<context>
<universe>${gameState.config.universeName}</universe>
<location>
${currentLocation?.name || 'Unknown'}: ${currentLocation?.description || ''}
${connectedLocations.length > 0 ? `Connected to: ${connectedLocations.map((loc) => loc.name).join(', ')}` : ''}
</location>

<player>
Name: ${player?.name || 'Unknown'}
Description: ${player?.description || ''}
Status: HP ${playerHp}/${playerMaxHp} (${healthPercent}%) | Gold: ${playerGold}
Inventory: ${playerInventory || 'empty'}
</player>

<npcs_present>
${npcList}
</npcs_present>
${gridContextSection}
<narrative_context>
${narrativeContext.length > 0 ? narrativeContext.join('\n') : 'No active quests or objectives'}
</narrative_context>

<recent_events>
${recentMessages.map((m) => m.text).join(' | ')}
</recent_events>
</context>

${getItemAwarenessRulesForPrompt()}

<difficulty>
# Name the Rung. Do NOT invent percentages.

For every option you propose, give a difficulty RUNG from this ladder. The engine converts
rungs into odds; you never write odds again.

| rung | name       | who can do this                                          |
|------|------------|----------------------------------------------------------|
| 0    | Routine    | anyone, every time. There is no interesting way to fail.  |
| 1    | Simple     | almost anyone, almost always                             |
| 2    | Standard   | needs attention, but a normal person manages             |
| 3    | Demanding  | a coin flip for a normal person                          |
| 4    | Difficult  | a coin flip even for someone trained                     |
| 5    | Formidable | out of reach without real skill or real effort           |
| 6    | Heroic     | the kind of thing people tell stories about              |

## Rules
- Judge the TASK against the world, not against the player's sheet. The engine applies the
  sheet, the inventory, the wounds and the terrain afterwards, as steps.
- If failing would be boring — if nothing changes when they fail — the rung is 0. Say yes.
- There is NO rung 7. If the action cannot happen in this world at all, do not propose it as an
  option: an option the world would refuse must never reach the player.
- COMPLEXITY IS NOT DIFFICULTY. An elaborate plan built out of things that exist here is not
  harder than a simple one. NEVER raise the rung because the sentence was long.
- Also return statKey: the ONE sheet attribute this leans on, in the story's language, or omit
  it. Do not invent an attribute the character does not have.
- reason: at most 12 words, naming the actual obstacle. Not "it is hard".
</difficulty>

<option_intents>
# ${optionCount} Options, ${optionCount} Different Bets

Variety is by DRAMATIC INTENT, not by category. Two options that risk the same thing are one
wasted option.

| intent | What it does | What it risks |
|---|---|---|
| PRESS | Attacks the scene objective head-on. | Exposure: position worsens on a bad turn. |
| LEVERAGE | Spends a concrete resource to buy position or effect. | The resource is spent EVEN ON FAILURE. |
| PROBE | Gets information, reads the room, tests a reaction. | Time: ticks the threat clock by 1. |
| SIDESTEP | Changes position: fall back, take cover, change angle, stall. | Progress: does not advance the objective. |
| ESCALATE | Forces the issue: violence, threat, revelation, breaking a rule. | Everything: position becomes desperate. |

${
    isDecisionBeat
      ? `## DECISION BEAT (combat escalation ${escalation}/6)
Generate EXACTLY 3 options and ALL THREE ARE EXITS: keep fighting to finish it, get out, or talk.
Nothing else is on the table. This exchange ends this turn, one way or the other.
Use intents: PRESS (finish it), SIDESTEP (get out), PROBE or LEVERAGE (talk terms).`
      : `Generate EXACTLY 5 options, one per intent, in this order: PRESS, LEVERAGE, PROBE,
SIDESTEP, ESCALATE.`
  }
${sceneIsClosing ? '\nThe scene is CLOSING: every option must point at a way OUT of it. No option opens a new thread.\n' : ''}
## Required fields per option
- text: the action, 3-8 words.
- intent: one of PRESS | LEVERAGE | PROBE | SIDESTEP | ESCALATE.
- risks: what can get worse, <= 6 words.
- costs: what is spent REGARDLESS of outcome, <= 6 words, or the word for "nothing".
- rung / reason / statKey: see <difficulty>.
- goodHint / badHint: describe ONLY the critical_success and critical_failure extremes.

## Hard constraints
- At least TWO of the options MUST have costs other than "nothing". LEVERAGE always costs.
- MIDDLE TEST: for each option you must be able to state its middle outcome — what happens when
  it neither triumphs nor collapses. If the middle is indistinguishable from the success or from
  the failure, the option is bad: replace it.
- NEVER generate an option the world would refuse: check that the resource exists in inventory,
  the target is reachable on the grid, and the presupposed fact is in state.

<reminder>
- ${optionCount} options, ${optionCount} different things at risk.
- Complexity changes EFFECT, never the rung.
- Options that cost nothing are a menu, not a decision.
</reminder>
</option_intents>

<critical_outcomes>
# What the Hints Are For

goodHint and badHint describe the two EXTREMES only, and the GM is bound by them:
- badHint: the EXACT punishment the GM will enforce on a critical failure.
- goodHint: the EXACT boon the GM will deliver on a critical success.

Everything between those extremes is the middle band — and the middle band is most of the game.
Write hints as concrete outcomes, never as adjectives.
</critical_outcomes>

<instructions>
# Reasoning Steps

Before generating each option, think through:

## Step 1: Assess the Situation
- What is the player's current state? (HP, resources, position)
- What NPCs or elements are nearby?
- What are the active objectives?

## Step 2: Design Each Option
For each option, in order:
1. Pick its INTENT — a bet nothing else on the list is making.
2. Name what it RISKS and what it COSTS regardless of outcome.
3. Name the RUNG of the task and the obstacle behind it.
4. Write concrete hints for the two critical extremes.

## Step 3: Check the Spread
- Every option risks something DIFFERENT. Repeat the same risk and you wasted a slot.
- Talking is one bet among five, not a mandatory slot: offer it when there is someone to talk to
  AND something to gain by talking. A conversation with nothing at stake is not an option.
- If scene elements exist, one option should use them.
${hasHealingItems && healthPercent < 70 ? '- PRIORITY: Player has low HP and healing items - include an option to use them!\n' : ''}

# Quality Rules
- Actions: 3-8 words, specific to current situation
- Write in ${langName}
- Prefix goodHint with "Critical Success:"
- Prefix badHint with "Critical Error:"
- Higher rungs must have a meaningful payoff in goodHint
- Avoid repeating phrasing from recent events
- NEVER output goodChance or badChance. The engine writes them from the rung.
</instructions>

<output_format>
Respond with JSON only:
{
  "options": [
    {
      "text": "action text in ${langName}",
      "intent": "PRESS",
      "risks": "short phrase in ${langName}",
      "costs": "short phrase in ${langName}",
      "rung": 3,
      "reason": "the real obstacle, in ${langName}, max 12 words",
      "statKey": "sheet attribute name, or omit",
      "goodHint": "Critical Success: [concrete benefit]",
      "badHint": "Critical Error: [concrete harm]"
    }
  ]
}
</output_format>

<reminder>
Generate exactly ${optionCount} distinct options. Each must have text, intent, risks, costs, rung,
goodHint and badHint. NO percentages anywhere in your answer.
</reminder>
`;
}

/**
 * JSON Schema para validação da resposta de opções de ação.
 *
 * Onda 2 (§0.4 R4 da spec): `goodChance`/`badChance` **saíram da saída do
 * modelo**. O modelo devolve `intent`, `risks`, `costs`, `rung`, `reason`,
 * `statKey`, `goodHint` e `badHint`; o MOTOR grava as duas probabilidades no
 * mesmo objeto a partir da tabela de degraus, antes de qualquer consumidor ler.
 *
 * @remarks
 * Nenhum schema é imposto pelo provedor (`utils/ai.ts` manda só `json_object`).
 * `minItems`/`maxItems` guiam o modelo; a contagem real é responsabilidade do
 * motor — 5 opções normalmente, 3 na batida de decisão de combate (S2.6).
 *
 * @constant
 * @type {object}
 */
export const actionOptionsSchema = {
  type: 'object',
  properties: {
    options: {
      type: 'array',
      description:
        'Action options. Exactly 5 normally; exactly 3 on a combat decision beat (escalation 6), and then all three are exits.',
      items: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'Short action text (3-8 words)',
          },
          intent: {
            type: 'string',
            enum: ['PRESS', 'LEVERAGE', 'PROBE', 'SIDESTEP', 'ESCALATE'],
            description: 'The dramatic bet this option makes. No two options share one.',
          },
          risks: {
            type: 'string',
            description: 'What can get worse. Max 6 words.',
          },
          costs: {
            type: 'string',
            description: 'Spent regardless of outcome. Max 6 words, or the word for "nothing".',
          },
          rung: {
            type: 'integer',
            minimum: 0,
            maximum: 6,
            description:
              'Difficulty rung: 0 Routine (no roll) .. 6 Heroic. There is no rung 7. The engine converts this into odds.',
          },
          reason: {
            type: 'string',
            description: 'The real obstacle behind the rung. Max 12 words. Not "it is hard".',
          },
          statKey: {
            type: 'string',
            description: 'The ONE sheet attribute this leans on, in the story language. Omit if none applies.',
          },
          goodHint: {
            type: 'string',
            description: 'The critical_success extreme, as a concrete outcome',
          },
          badHint: {
            type: 'string',
            description: 'The critical_failure extreme, as a concrete outcome',
          },
        },
        required: ['text', 'intent', 'risks', 'costs', 'rung', 'goodHint', 'badHint'],
      },
      minItems: 3,
      maxItems: 5,
    },
  },
  required: ['options'],
};
