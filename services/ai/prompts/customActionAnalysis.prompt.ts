/**
 * @fileoverview Prompt de Análise de Ação Customizada
 *
 * Este módulo contém o prompt responsável por analisar ações customizadas digitadas
 * pelo jogador e calcular as probabilidades de sucesso/falha com base no contexto
 * narrativo, dificuldade e elaboração da ação.
 *
 * @module prompts/customActionAnalysis
 *
 * @description
 * O Custom Action Analysis Prompt é usado para:
 *
 * - **Julgar a ação** - `allow` / `translate` / `refuse`, nesta ordem [SPEC S4]
 * - **Nomear o degrau** - `rung` 0..6, sem porcentagem [SPEC S3]
 * - **Considerar contexto** - Usar o heavyContext para avaliar viabilidade
 * - **Prover dicas** - Os dois extremos críticos
 *
 * Este prompt usa temperatura 0 para evitar que o jogador possa "burlar"
 * o sistema tentando várias vezes até conseguir uma taxa favorável.
 *
 * **Onda 2 — o que foi revogado:** a tabela que mapeava "Impossible/absurd" em
 * `goodChance 5-15 / badChance 40-50` (o impossível era SORTEADO e punido) e a
 * linha "Over-complicated: higher badChance", que punia elaboração. No lugar:
 * o impossível é recusado com porta lateral, e complexidade muda EFEITO, nunca
 * a chance de falhar.
 */

import { GameState, Language, Character, Location, HeavyContext, GridCharacterPosition } from '../../../types';
import { getLanguageName } from '../../../i18n/locales';
import { getNarrativeWindow, SIDE_TASK_RECENT_MESSAGES } from './helpers';

/**
 * Parâmetros necessários para construir o prompt de análise de ação customizada.
 */
export interface CustomActionAnalysisParams {
  /** Estado completo do jogo incluindo heavyContext */
  gameState: GameState;
  /** A ação customizada digitada pelo jogador */
  customAction: string;
  /** Idioma para geração das dicas */
  language: Language;
}

/**
 * Veredito sobre a ação digitada. [SPEC S4] O MODELO emite; o MOTOR aplica a
 * regra dura — `refuse` NÃO consome turno, orçamento, relógio, paciência nem
 * sorteio.
 */
export interface CustomActionRuling {
  verdict: 'allow' | 'translate' | 'refuse';
  /** Categoria da recusa. Só em `refuse`. */
  reason?: 'not_in_world' | 'character_cannot' | 'contradicts_fact' | 'off_stage' | 'breaks_tone';
  /** A fala do mundo. ≤ 2 frases. OBRIGATÓRIA em `refuse`. */
  inFiction?: string;
  /** Quem fala. Personagem no palco, ou omitido para narração do mundo. */
  speakerId?: string;
  /** O que FUNCIONARIA. ≤ 10 palavras. OBRIGATÓRIO em `refuse`. */
  sideDoor?: string;
  /** A ação de fato executada. OBRIGATÓRIO em `translate`. */
  translatedAs?: string;
}

/**
 * Resposta da análise de ação customizada.
 *
 * Onda 2: `goodChance`/`badChance` **saíram da saída do modelo** (S3.5). O modelo
 * devolve o degrau (`rung`), o atributo (`statKey`) e o veredito (`ruling`); o
 * MOTOR deriva as duas probabilidades da tabela de degraus.
 */
export interface CustomActionAnalysisResponse {
  /** [SPEC S4] Veredito antes da resolução. Emitido pelo MODELO. */
  ruling?: CustomActionRuling;
  /** [SPEC S3] Degrau cru da escada, 0..6. Não existe degrau 7 — acima disso é veto. */
  rung?: number;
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
  /**
   * O obstáculo real, ≤ 12 palavras. É este campo que o motor copia para
   * `DifficultyAssessment.reason` — não confundir com `ruling.reason`, que é a
   * categoria da recusa.
   */
  reasoning: string;
}

/**
 * Constrói o prompt para analisar uma ação customizada e calcular suas probabilidades.
 *
 * Este prompt instrui a IA a avaliar:
 *
 * **1. Complexidade da Ação:**
 * - Ações simples (olhar, esperar) = baixo risco
 * - Ações elaboradas (plano complexo) = alto risco/recompensa
 * - Ações impossíveis/absurdas = muito alto risco
 *
 * **2. Contexto Narrativo:**
 * - Considerar localização atual e perigos
 * - Considerar estado do personagem e recursos
 * - Considerar problemas ativos e preocupações
 *
 * **3. Viabilidade:**
 * - O personagem tem os recursos necessários?
 * - A ação faz sentido no contexto?
 * - É fisicamente/magicamente possível?
 *
 * **4. Dificuldade vs Recompensa:**
 * - Ações arriscadas podem ter alta recompensa
 * - Ações seguras têm baixo potencial de ambos
 * - Equilibrar risco/recompensa baseado na elaboração
 */
export function buildCustomActionAnalysisPrompt({
  gameState,
  customAction,
  language,
}: CustomActionAnalysisParams): string {
  const langName = getLanguageName(language);
  const player: Character | undefined =
    gameState.characters[gameState.playerCharacterId];
  const currentLocation: Location | undefined =
    gameState.locations[gameState.currentLocationId];

  // Format heavy context for analysis
  const heavyContext: HeavyContext = gameState.heavyContext || {};
  const heavyContextSection = heavyContext.mainMission || heavyContext.currentMission
    ? `
=== NARRATIVE CONTEXT (HEAVY CONTEXT) ===
Main Mission: ${heavyContext.mainMission || 'None'}
Current Mission: ${heavyContext.currentMission || 'None'}
Active Problems: ${(heavyContext.activeProblems || []).join(' | ') || 'None'}
Current Concerns: ${(heavyContext.currentConcerns || []).join(' | ') || 'None'}
Important Notes: ${(heavyContext.importantNotes || []).join(' | ') || 'None'}
`
    : '';

  // Get recent messages for context (side-task budget: 6 fiction + 2 system)
  const recentMessages = getNarrativeWindow(gameState.messages, SIDE_TASK_RECENT_MESSAGES).ordered;
  const recentMessagesText = recentMessages
    .map((m) => `[${m.senderId}]: ${m.text}`)
    .join('\n');

  // Get player stats and inventory
  const playerStats = player?.stats
    ? Object.entries(player.stats)
        .map(([key, value]) => `${key}: ${value}`)
        .join(', ')
    : 'Unknown';
  const playerInventory = player?.inventory?.length
    ? player.inventory.join(', ')
    : 'Empty';

  // Build grid context section if available
  let gridContextSection = '';
  if (gameState.gridSnapshots && gameState.gridSnapshots.length > 0) {
    const latestGrid = gameState.gridSnapshots[gameState.gridSnapshots.length - 1];
    const playerPosition = latestGrid.characterPositions.find((p: GridCharacterPosition) => p.isPlayer);
    const gridPositions = latestGrid.characterPositions
      .map((pos: GridCharacterPosition) => {
        if (pos.isPlayer) return `- ${pos.characterName} [PLAYER]: (${pos.position.x}, ${pos.position.y})`;
        const distance = playerPosition
          ? Math.abs(pos.position.x - playerPosition.position.x) + Math.abs(pos.position.y - playerPosition.position.y)
          : 0;
        return `- ${pos.characterName}: (${pos.position.x}, ${pos.position.y}) - ${distance} cells from player`;
      })
      .join('\n');

    gridContextSection = `
=== SPATIAL POSITIONS (10x10 GRID) ===
${gridPositions}
(Consider distances: 0-1 cells = close range, 2-3 cells = medium range, 4+ cells = far)
`;
  }

  return `
<role>
You are a game master analyzing a custom player action to determine success/failure probabilities.
Your mission: Evaluate the action consistently and return calibrated probabilities.
</role>

<context>
<universe>${gameState.config.universeName} (${gameState.config.universeType})</universe>
<location>${currentLocation?.name || 'Unknown'} - ${currentLocation?.description || 'No description'}</location>
<player>
Name: ${player?.name || 'Unknown'}
Description: ${player?.description || 'No description'}
Stats: ${playerStats}
Inventory: ${playerInventory}
State: ${player?.state || 'Unknown'}
</player>
${heavyContextSection}${gridContextSection}
<recent_events>
${recentMessagesText}
</recent_events>
</context>

<action_to_analyze>
"${customAction}"
</action_to_analyze>

<free_action_ruling>
# Judging What the Player Typed

Three verdicts. Try them IN THIS ORDER. Stop at the first that fits.

## 1. allow
The character can attempt this. It may be reckless. Reckless is ALLOWED — that is a rung,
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

<difficulty>
# Name the Rung. Do NOT invent percentages.

If the verdict is "allow" or "translate", give the action a difficulty RUNG. The engine
converts rungs into odds; you never write odds.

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
  sheet, the inventory, the wounds and the terrain afterwards, as steps. Do NOT pre-apply them.
- If failing would be boring — if nothing changes when they fail — the rung is 0. Say yes.
- There is NO rung 7. If it cannot happen in this world at all, that is a refusal, not a 7.
- Also return statKey: the ONE sheet attribute this leans on, in the story's language, or omit
  it. Do not invent an attribute the character does not have.
</difficulty>

<free_action_rules>
# How Creativity Is Priced

| Trait of the typed action | Correct adjustment | FORBIDDEN |
|---|---|---|
| Uses a fact already established in the fiction | greater EFFECT | raising the rung |
| Exploits a stated weakness of an NPC or element | better POSITION | raising the rung |
| Combines two elements of the scene | greater EFFECT | raising the rung |
| Many steps, each individually plausible | none | raising the rung |
| Needs a resource the player lacks | TRANSLATE | raising the rung |
| Contradicts an established fact | REFUSE IN FICTION | raising the rung |
| Genuinely reckless (risk knowingly taken) | position becomes desperate; the ENGINE pays it in BOTH directions | punishing without compensating |

RULE: COMPLEXITY CHANGES EFFECT, NEVER ODDS. Only assumed risk changes odds, and always in BOTH
directions — and that is the engine's arithmetic, not yours. A long, clever, unexpected plan
built from things that exist in this scene is NOT a higher rung than a short one.

Position and effect are derived by the ENGINE from the state. You never name them.
</free_action_rules>

<output_format>
Respond with JSON only:
{
  "ruling": {
    "verdict": "allow",
    "reason": "[only when verdict is refuse]",
    "inFiction": "[the world's line in ${langName}, required when verdict is refuse]",
    "speakerId": "[character id, optional]",
    "sideDoor": "[what WOULD work, in ${langName}, max 10 words, required when verdict is refuse]",
    "translatedAs": "[the action actually performed, in ${langName}, required when verdict is translate]"
  },
  "rung": [0-6],
  "statKey": "[sheet attribute name, or omit]",
  "goodHint": "[critical success, concrete, in ${langName}]",
  "badHint": "[critical failure, concrete, in ${langName}]",
  "reasoning": "[the real obstacle, in ${langName}, max 12 words]"
}
</output_format>

<reminder>
- Be DETERMINISTIC: same action + same context = same rung and same verdict.
- Write every player-facing string in ${langName}.
- NEVER output goodChance or badChance. The engine derives them from the rung.
- An impossible action is REFUSED with a side door, never rolled and punished.
- reasoning names the obstacle in at most 12 words. Not "it is hard".
</reminder>
`;
}

/**
 * JSON Schema para validação da resposta de análise de ação customizada.
 *
 * Onda 2: `goodChance`/`badChance` saíram — o modelo devolve `ruling` (S4),
 * `rung` e `statKey` (S3); o MOTOR deriva as probabilidades do degrau.
 *
 * @remarks
 * Nenhum schema é imposto pelo provedor (`utils/ai.ts` manda só `json_object`).
 * O que está aqui guia o modelo; validar `ruling` (recusa sem `sideDoor` vira
 * `translate`, `translate` sem `translatedAs` vira `allow`) é do motor.
 */
export const customActionAnalysisSchema = {
  type: 'object',
  properties: {
    ruling: {
      type: 'object',
      description: 'The verdict, decided BEFORE any resolution. Try allow, then translate, then refuse.',
      properties: {
        verdict: { type: 'string', enum: ['allow', 'translate', 'refuse'] },
        reason: {
          type: 'string',
          enum: ['not_in_world', 'character_cannot', 'contradicts_fact', 'off_stage', 'breaks_tone'],
          description: 'The refusal category. Only when verdict is refuse.',
        },
        inFiction: {
          type: 'string',
          description: "The world's line. Max 2 sentences. Required when verdict is refuse. Never about the system.",
        },
        speakerId: {
          type: 'string',
          description: 'Who says it. A character on stage, or omit for world narration.',
        },
        sideDoor: {
          type: 'string',
          description: 'What WOULD work. Max 10 words. REQUIRED when verdict is refuse.',
        },
        translatedAs: {
          type: 'string',
          description: 'The action actually performed. REQUIRED when verdict is translate.',
        },
      },
      required: ['verdict'],
    },
    rung: {
      type: 'integer',
      minimum: 0,
      maximum: 6,
      description:
        'Difficulty rung: 0 Routine (no roll) .. 6 Heroic. There is no rung 7 — that is a refusal. The engine converts this into odds.',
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
    reasoning: {
      type: 'string',
      description: 'The real obstacle behind the rung. Max 12 words. Not "it is hard".',
    },
  },
  required: ['ruling', 'rung', 'goodHint', 'badHint', 'reasoning'],
};
