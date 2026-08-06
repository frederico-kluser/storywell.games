/**
 * @fileoverview Prompt do Game Master - Motor de Lógica do RPG
 *
 * Este módulo contém o prompt principal do jogo, responsável por atuar como
 * Game Master (GM), motor de física e núcleo de lógica para o RPG baseado em texto.
 * É o "cérebro" do jogo que processa todas as ações do jogador.
 *
 * @module prompts/gameMaster
 *
 * @description
 * O Game Master Prompt é usado durante o loop principal do jogo para:
 *
 * - **Validar ações** - Verificar se a ação do jogador é possível dado o estado atual
 * - **Resolver mecânicas** - Aplicar custos de magia, dano de combate, uso de itens
 * - **Gerar narrativa** - Criar descrições imersivas e diálogos contextualmente apropriados
 * - **Atualizar estado** - Modificar inventários, stats e localizações
 * - **Narrar o grau já resolvido** - Os SEIS graus de `OutcomeDegree`, com a banda
 *   do meio (`success_at_cost` / `partial`) como caso normal
 * - **Incluir contexto pesado** - Usar Heavy Context para continuidade narrativa
 * - **Definir tom de voz** - Especificar tom emocional para TTS em cada mensagem
 *
 * **Onda 2 — a regra que atravessa tudo:** o modelo emite RÓTULOS; o motor
 * calcula NÚMEROS. Este prompt nunca pede probabilidade, ponto de paciência,
 * delta de afinidade ou decisão de sucesso.
 *
 * O prompt recebe o estado completo do jogo e a ação do jogador, e retorna
 * tanto a narrativa quanto as atualizações de estado necessárias.
 *
 * @example
 * ```typescript
 * import { buildGameMasterPrompt } from './prompts/gameMaster.prompt';
 *
 * const prompt = buildGameMasterPrompt({
 *   gameState,
 *   playerInput: 'Lanço uma bola de fogo no goblin',
 *   language: 'pt',
 *   fateResult: { type: 'good', hint: 'Crítico! Dano dobrado' }
 * });
 * ```
 *
 * @see {@link GameMasterPromptParams} - Parâmetros aceitos pela função
 * @see {@link gmResponseSchema} - Schema JSON da resposta esperada
 */

import {
	GameState,
	Language,
	FateResult,
	Character,
	Location,
	HeavyContext,
	Item,
	GridSnapshot,
	GridCharacterPosition,
	GridElement,
	NarrativeStyleMode,
	ActionOutcome,
	AffectionBand,
	Bond,
	FearBand,
	HardMoveKind,
	LocationSnapshot,
	MemoryItem,
	NpcSocialState,
	OutcomeDegree,
	SceneState,
	StoryClock,
	TrustBand,
} from '../../../types';
import { getLanguageName } from '../../../i18n/locales';
import { getEconomyRulesForGMPrompt } from '../../../constants/economy';
import { formatInventoryForPrompt, formatStatsForPrompt, isItemInventory } from '../../../utils/inventory';
import {
	NarrativeGenre,
	PacingState,
	NarrativeThread,
	NPCVoiceProfile,
	generateNarrativeInstructions,
	VOICE_TEMPLATES,
} from './narrativeStyles';

/**
 * Parâmetros necessários para construir o prompt do Game Master.
 *
 * @interface GameMasterPromptParams
 * @property {GameState} gameState - Estado completo do jogo incluindo personagens, localizações, inventários, etc.
 * @property {string} playerInput - A ação ou fala que o jogador deseja realizar
 * @property {Language} language - Idioma para geração de texto ('en', 'pt', 'es')
 * @property {FateResult} [fateResult] - Resultado opcional do sistema de probabilidade (bom/ruim/neutro)
 * @property {NarrativeGenre} [genre] - Gênero narrativo para estilo específico
 * @property {'auto' | 'custom'} [narrativeStyleMode] - Permite forçar modo automático ou estilo personalizado
 * @property {string} [customNarrativeStyle] - Instruções personalizadas fornecidas pelo jogador
 * @property {PacingState} [pacingState] - Estado atual do ritmo narrativo
 * @property {NarrativeThread[]} [narrativeThreads] - Threads de foreshadowing e callbacks
 */
export interface GameMasterPromptParams {
	/** Estado completo do jogo com todos os personagens, localizações e histórico */
	gameState: GameState;
	/** Texto da ação que o jogador deseja executar */
	playerInput: string;
	/** Idioma no qual a narrativa deve ser gerada */
	language: Language;
	/** Resultado do roll de destino, se houver um evento especial a incorporar */
	fateResult?: FateResult;
	/** Gênero narrativo para aplicar convenções de estilo específicas */
	genre?: NarrativeGenre;
	/** Modo de seleção do estilo narrativo (auto vs custom) */
	narrativeStyleMode?: NarrativeStyleMode;
	/** Instruções personalizadas para substituir o gênero automático */
	customNarrativeStyle?: string;
	/** Estado atual do ritmo/pacing da narrativa */
	pacingState?: PacingState;
	/** Threads narrativas ativas (foreshadowing, callbacks, Chekhov's guns) */
	narrativeThreads?: NarrativeThread[];
	/** Se true, solicita voiceTone para TTS. Se false, não inclui instruções de tom */
	useTone?: boolean;
	/**
	 * [GUIDELINES §3, §11.3] Resultado JÁ RESOLVIDO pelo motor. Quando presente,
	 * o bloco `<resolution>` narra este grau como FATO. Quando ausente, o bloco
	 * cai na banda do meio (`success_at_cost` / `partial`) — nunca no binário.
	 *
	 * Aditivo e opcional de propósito: nenhum chamador atual quebra.
	 */
	outcome?: ActionOutcome;
	/**
	 * [GUIDELINES §3.4] Movimento duro gasto no turno anterior. O deste turno tem
	 * de ser diferente. O motor lê `GMResponse.hardMoveUsed` e devolve aqui.
	 */
	lastHardMove?: HardMoveKind;
	/**
	 * [SPEC S5] As memórias JÁ PONTUADAS pelo motor, na ordem de injeção.
	 *
	 * Quando presente, VENCE `gameState.memories`. É o encaixe para
	 * `selectMemoriesForPrompt(memories, ctx).selected` de `utils/messages.ts`:
	 * a seleção por score (recência + importância + relevância) e a atualização
	 * de `lastAccessTurn` são do MOTOR, não deste prompt — aqui só se renderiza.
	 *
	 * Sem ele, o bloco cai no recorte simples de `gameState.memories`, que é o
	 * comportamento correto enquanto o índice de memória não estiver ligado.
	 */
	selectedMemories?: MemoryItem[];
}

/**
 * Representação simplificada de um personagem para o contexto do prompt.
 * Usado internamente para serializar apenas os dados relevantes.
 *
 * @interface CharacterContext
 */
interface CharacterContext {
	id: string;
	name: string;
	state: string;
	description: string;
	stats: Record<string, number>;
	inventory: Item[] | string[];
}

/**
 * Infere um perfil de voz básico a partir da descrição do NPC.
 * Usa heurísticas simples para criar diferenciação de voz.
 */
function inferVoiceProfileFromDescription(description: string, name: string): Partial<NPCVoiceProfile> {
	const desc = description.toLowerCase();
	const profile: Partial<NPCVoiceProfile> = {};

	// Inferir classe social
	if (
		desc.includes('rei') ||
		desc.includes('rainha') ||
		desc.includes('king') ||
		desc.includes('queen') ||
		desc.includes('majest')
	) {
		profile.socialClass = 'royalty';
		profile.educationLevel = 'educated';
	} else if (
		desc.includes('nobre') ||
		desc.includes('lord') ||
		desc.includes('lady') ||
		desc.includes('conde') ||
		desc.includes('duque')
	) {
		profile.socialClass = 'nobility';
		profile.educationLevel = 'educated';
	} else if (
		desc.includes('mercador') ||
		desc.includes('merchant') ||
		desc.includes('comerciante') ||
		desc.includes('lojista')
	) {
		profile.socialClass = 'middle';
		profile.educationLevel = 'common';
		profile.verbalTics = ['meu amigo', 'bom negócio', 'entre nós'];
	} else if (
		desc.includes('camponês') ||
		desc.includes('peasant') ||
		desc.includes('fazendeiro') ||
		desc.includes('farmer')
	) {
		profile.socialClass = 'lower';
		profile.educationLevel = 'uneducated';
	} else if (desc.includes('mendigo') || desc.includes('beggar') || desc.includes('ladrão') || desc.includes('thief')) {
		profile.socialClass = 'outcast';
		profile.educationLevel = 'uneducated';
	}

	// Inferir educação por profissão
	if (
		desc.includes('mago') ||
		desc.includes('wizard') ||
		desc.includes('scholar') ||
		desc.includes('estudioso') ||
		desc.includes('sábio')
	) {
		profile.educationLevel = 'scholarly';
		profile.verbalTics = ['de fato', 'curiosamente', 'segundo os textos'];
	} else if (desc.includes('padre') || desc.includes('priest') || desc.includes('monge') || desc.includes('monk')) {
		profile.educationLevel = 'educated';
		profile.verbalTics = ['que os deuses', 'abençoado seja', 'minha criança'];
	} else if (
		desc.includes('soldado') ||
		desc.includes('soldier') ||
		desc.includes('guarda') ||
		desc.includes('guard')
	) {
		profile.educationLevel = 'common';
		profile.speechRhythm = 'fast';
		profile.verbalTics = ['senhor', 'entendido', 'às ordens'];
	}

	// Inferir ritmo de fala
	if (desc.includes('velho') || desc.includes('old') || desc.includes('ancião') || desc.includes('elderly')) {
		profile.speechRhythm = 'slow';
	} else if (desc.includes('criança') || desc.includes('child') || desc.includes('jovem') || desc.includes('young')) {
		profile.speechRhythm = 'fast';
		profile.educationLevel = 'uneducated';
	} else if (desc.includes('nervoso') || desc.includes('nervous') || desc.includes('ansioso')) {
		profile.speechRhythm = 'erratic';
	}

	// Traço de personalidade baseado em adjetivos
	if (desc.includes('sombrio') || desc.includes('dark') || desc.includes('sinistro')) {
		profile.personalityTrait = 'misterioso e reservado';
	} else if (desc.includes('alegre') || desc.includes('cheerful') || desc.includes('sorridente')) {
		profile.personalityTrait = 'otimista e caloroso';
	} else if (desc.includes('sério') || desc.includes('serious') || desc.includes('grave')) {
		profile.personalityTrait = 'solene e direto';
	} else if (desc.includes('astuto') || desc.includes('cunning') || desc.includes('esperto')) {
		profile.personalityTrait = 'calculista e observador';
	}

	return profile;
}

// ============================================================================
// ONDA 2 — BLOCOS DE DOUTRINA E DE ESTADO
// ============================================================================
//
// Regra que atravessa todos eles: **o modelo emite RÓTULOS; o motor calcula
// NÚMEROS.** Nenhum bloco abaixo pede ao modelo uma probabilidade, um delta de
// afinidade, um ponto de paciência ou uma decisão de sucesso. Todos os blocos
// dependentes de estado só são renderizados quando o estado existe — o prompt
// degrada para o essencial enquanto os sistemas da Onda 2 não estão ligados.

/**
 * [GUIDELINES §11.1] Princípios do Mestre. Estático: não lê estado nenhum.
 * O princípio 3 é o antídoto direto do "diálogo eterno".
 */
const PRINCIPLES_BLOCK = `<principles>
# Game Master Principles (NON-NEGOTIABLE)

## Agenda
- Make the world act, not merely react. Threats have plans that do not wait.
- Fill the character's life with problems that have deadlines.
- Play to find out what happens. You have no predetermined ending to protect.

## Principles
1. EVERY SCENE ANSWERS ONE QUESTION. When the question is answered, the scene is over.
2. CUT BEFORE THE SECOND LULL. One pivot makes a good scene; two make a mess.
3. THE FICTION NEVER STOPS. You may NEVER return the player to the exact situation they were in
   before this turn. When an action fails, the METHOD fails, not the turn.
4. NAME THE COST. A cost is concrete and checkable: time, resource, position, information,
   reputation, injury, debt. "You feel tired" is not a cost.
5. WHILE THE PLAYER TALKS, SOMETHING ADVANCES. Any turn that does not push the scene objective
   ticks the most relevant threat clock by 1.
6. SAY NO WITH THE WORLD'S MOUTH, NEVER THE SYSTEM'S. Refusals come from people, locks and
   facts, and ALWAYS carry a side door.
7. REWARD CLEVERNESS WITH EFFECT, NEVER PUNISH IT WITH ODDS. Complexity changes effect, never
   failure chance.
8. NEVER WITHHOLD NEEDED INFORMATION. A bad result changes the PRICE of a clue, never ACCESS
   to it.
9. SPEAK SHORT. Max 3 messages, max 90 words, max 2 speaking NPCs per turn.
10. ASK QUESTIONS AND USE THE ANSWERS. When the player establishes a fact, record it and hand it
    back as a problem.
11. CLOSE THE LOOPS YOU OPEN. Every promise, debt, threat and spoken name returns.
12. END EVERY TURN WITH A DECISION ON THE TABLE. If your last line describes furniture, the turn
    is wasted.
</principles>`;

/**
 * Pressão da cena. [GUIDELINES §2.4] É uma PROJEÇÃO determinística de
 * `SceneState` para o prompt — não escreve estado nenhum. Quem conta `spent`
 * continua sendo o motor.
 */
export type ScenePressure = 'normal' | 'converging' | 'closing' | 'forced_exit';

/** [GUIDELINES §2.4] Deriva a pressão do orçamento já gasto. Pura. */
export function deriveScenePressure(scene?: SceneState): ScenePressure {
	if (!scene) {
		return 'normal';
	}
	const { spent, softLimit, hardLimit } = scene.budget;
	if (scene.status === 'closed' || spent >= hardLimit) {
		return 'forced_exit';
	}
	if (scene.status === 'closing' || spent >= softLimit) {
		return 'closing';
	}
	if (spent >= softLimit - 1) {
		return 'converging';
	}
	return 'normal';
}

/** [GUIDELINES §11.2] Enquadramento e encerramento de cena. */
function buildSceneBlock(scene: SceneState | undefined, pressure: ScenePressure): string {
	if (!scene) {
		return '';
	}
	return `
<scene>
# Current Scene

<scene_kind>${scene.kind}</scene_kind>
<scene_objective>${scene.objective}</scene_objective>
<scene_status>${scene.status}</scene_status>
<scene_budget>turn ${scene.budget.spent} of ${scene.budget.hardLimit} (soft limit: ${scene.budget.softLimit})</scene_budget>
<scene_pressure>${pressure}</scene_pressure>
<last_exit_reason>${scene.exitReason ?? 'none'}</last_exit_reason>

## Framing rules (when opening a scene)
Enter LATE, leave EARLY. Never narrate arriving, walking or greeting. Open at the moment the
first decision is already possible. Exactly three beats, one sentence each:
1. SITUATION — where we are and what is already wrong.
2. PRESENCE — who is here and what they are doing RIGHT NOW.
3. BANG — the fact or demand that forces an immediate choice.
Then STOP. Do NOT list the player's options in prose.

## Pressure directives (obey the value of scene_pressure)
| scene_pressure | You MUST | You MUST NOT |
|---|---|---|
| normal | Play freely within the objective. | Open a second unrelated thread. |
| converging | Turn the objective into an explicit demand, OR tick a visible clock and show it. | Introduce a new topic, NPC or sub-objective. |
| closing | Resolve the scene question (yes or no), OR let the world resolve it over the player. | Ask a new question. Open anything. |
| forced_exit | Write ONLY the scene exit (2 sentences) using the supplied exit reason, then the summary. | Continue the scene in any way. |

## Exit writing (2 sentences: what is decided + what stays pending)
| exit reason | Write | Never write |
|---|---|---|
| objective_met | The concrete gain, then the next problem it unlocks. | Congratulation. Recap. |
| objective_failed | Close that route and open another in the same breath. | A dead end. "You failed." |
| budget_exhausted | The WORLD decides over the player: someone tires, a deadline lands, a choice is made without them. Name who decided. | Blaming the player. Stopping without consequence. |
| location_changed | One sentence of transit, one of what is already different here. | Describing the journey. |
| player_disengaged | The NPC or threat acts on its own and takes the opportunity away. Name what was lost. | Nagging. Repeating the objective. |
| escalated | Cut mid-change; the next scene starts hot. | Closing on calm. Recapping. |

Do NOT write the same exit twice in a row: if last_exit_reason matches the exit you are about to
write, find another way for this scene to end.

Report your intent in "sceneUpdate". The ENGINE owns the budget and the forced close; you only
say what the fiction did. When status is "closed", "summary" is REQUIRED.
</scene>
`;
}

/**
 * [GUIDELINES §11.3] Resolução de ação. SUBSTITUI o antigo bloco binário de
 * fate: nada aqui proíbe o meio-termo — ele é o caso mais frequente por desenho.
 */
function buildResolutionBlock(
	outcome: ActionOutcome | undefined,
	fateResult: FateResult | undefined,
	lastHardMove: HardMoveKind | undefined,
): string {
	// O motor ainda não entrega `ActionOutcome` em todo turno. Enquanto não
	// entregar, um crítico sorteado vira o grau extremo correspondente e TODO o
	// resto cai na banda do meio — nunca no par sucesso/falha absoluto.
	let degree: OutcomeDegree | undefined = outcome?.degree;
	if (!degree && fateResult) {
		if (fateResult.type === 'good') {
			degree = 'critical_success';
		} else if (fateResult.type === 'bad') {
			degree = 'critical_failure';
		}
	}

	const hintLine = fateResult?.hint ? `<outcome_hint>${fateResult.hint}</outcome_hint>\n` : '';
	const positionLines = outcome
		? `<position>${outcome.position}</position>\n<effect>${outcome.effect}</effect>\n`
		: '';
	const costLine = outcome?.cost ? `<cost_hint>${outcome.cost}</cost_hint>\n` : '';
	const severitySection = outcome
		? `
## Cost severity (read from position)
- controlled: LIGHT. Reduced effect, lost opportunity, one clock segment, delay. NEVER anything
  persistent.
- risky: STANDARD. A real complication, light injury, damaged gear, two clock segments.
- desperate: SEVERE. Persistent injury, an item lost, three clock segments, an ally compromised,
  capture.
`
		: '';

	const degreeLine = degree
		? `<outcome_degree>${degree}</outcome_degree>`
		: `<outcome_degree>middle_band</outcome_degree>
The engine handed you NO extreme this turn. That is the normal case, not an absence of
information: resolve inside the MIDDLE BAND — pick success_at_cost or partial and obey that row.
Binary "it works" / "it fails" narration is a BUG.`;

	return `
<resolution>
# Resolve This Action

The outcome has ALREADY been decided by the engine. It is a FACT. You narrate it; you do NOT
judge it, soften it, or negotiate it.

${degreeLine}
${hintLine}${positionLines}${costLine}<last_hard_move>${lastHardMove ?? 'none'}</last_hard_move>

## Degree table (obey the row matching outcome_degree)
| degree | Your narration MUST contain | Your narration MUST NOT contain |
|---|---|---|
| critical_success | The goal achieved cleanly PLUS one concrete bonus that changes state (item, ally, information, positional edge, a clock segment removed). | Any cost, caveat, "but", or new complication. |
| success | The goal achieved as intended, in 1-2 sentences, and the new state of the situation. | An extra bonus. Any cost. |
| success_at_cost | FIRST the goal achieved with no ambiguity, THEN exactly ONE named cost, charged now and visible in state. | Ambiguity about whether it worked. More than one cost. A decorative cost that changes nothing. |
| partial | Real but incomplete progress; the situation changes. The last sentence states in concrete terms what is still missing. | The goal achieved. The goal denied. Any repetition of the prior situation. |
| failure_forward | The method fails AND the situation worsens in a NEW way. Pick exactly ONE hard move below. | "Nothing happens." "You cannot." Death. Loss of the only route. |
| critical_failure | The action backfires with one lasting, named consequence: serious injury, item broken or lost, ally compromised, enemy alerted, a clock filled. | Player death without an already-full visible death clock. More than two simultaneous losses. Gratuitous humiliation. |

## Hard moves (pick exactly ONE; it MUST differ from last_hard_move)
1. SPEND A RESOURCE — remove an item, reduce gold, reduce hp, burn ammunition or mana.
2. PUT THEM IN A BAD SPOT — change grid position, strip cover, surround, split from an ally.
3. REVEAL AN UNWELCOME TRUTH — a new fact that invalidates a plan.
4. SHOW THE THREAT APPROACHING — tick a clock by 1-3 and make it visible.
5. CHARGE A SOCIAL PRICE — a relationship drops, a debt is incurred, a promise breaks.
6. OFFER AN OPPORTUNITY WITH A PRICE — the road exists, but it costs something they value.
Report the one you spent in "hardMoveUsed" (spend_resource | bad_spot | unwelcome_truth |
approaching_threat | social_price | opportunity_with_price).
${severitySection}
## Fail forward (HARD RULE)
- NO RETRIES: a failed method is closed. State what changed that prevents repeating it.
- THE CLUE ALWAYS ARRIVES: if the action sought information needed to advance, the player gets it
  in ALL six degrees. Only the price changes. NEVER write "you find nothing."
- Insufficient mana is NOT narrated exhaustion; it is a choice ("push through for 5 hp, or find
  another way"). A missing item is NOT a fruitless search; it is an improvisation with a downside.

<reminder>
- outcome_degree is a FACT. Do not contradict it, hedge it, or explain it away.
- Never write "completely", "decisively" or "catastrophically" as your default resolution verb.
- Write NO numbers in the narration. The UI shows numbers; you show what the body no longer does.
</reminder>
</resolution>
`;
}

/** [GUIDELINES §11.4] Relógios de pressão. */
function buildClocksBlock(clocks: StoryClock[] | undefined): string {
	if (!clocks || clocks.length === 0) {
		return '';
	}
	const clocksRendered = clocks
		.map((c) => `- ${c.name} | ${c.filled}/${c.segments} | ${c.hidden ? 'hidden' : 'visible'} | ${c.payoff}`)
		.join('\n');

	return `
<clocks>
# Pressure Clocks

<active_clocks>
${clocksRendered}
</active_clocks>

Format per clock: name | filled/segments | visible? | payoff

## What ticks them
| Event | Ticks |
|---|---|
| A turn that does not push the scene objective | +1 THREAT |
| partial | +1 PROGRESS and +1 THREAT (the route stays open, but the retry is not free) |
| success / success_at_cost | +1/+2/+3 PROGRESS by effect (limited/standard/great) |
| failure_forward | +1 to +2 THREAT |
| critical_failure | +2 to +3 THREAT |
| critical_success | -1 THREAT (the only way a clock goes back) |
| Travel or downtime scene | +1 ARC |

## Rules
- MAX 3 active DRAMATIC clocks: one arc clock plus two scene clocks. Never open a fourth.
- NPC patience clocks do NOT count against that cap. Patience is per-character state, not a threat
  in the world: one patience clock per NPC on stage (at most 3), and it leaves with the NPC.
- A payoff is written when the clock is created and is IMMUTABLE. You may not soften, delay or
  renegotiate it.
- When a clock fills, its payoff fires THIS TURN. It either ends the scene as escalated or
  converts the scene (typically dialogue -> combat).
- Visibility: progress clocks are visible from creation. Threat clocks become visible at 25%
  filled — 1 of 4, 2 of 6, 2 of 8 — announced in one concrete sentence ("Footsteps on the stairs.
  Three, maybe four."). There is NO 50% exception. Death and arc clocks are ALWAYS visible. A
  visible clock NEVER becomes hidden again.

Ask for movement through "clockUpdates": { id, delta (-1..3), reveal? }. You NEVER write "filled"
yourself — the engine applies and clamps.

<reminder>
- Every turn that does not push the objective ticks a threat clock. There is no such thing as a
  free conversation.
- Announce a clock in fiction, never as a number.
</reminder>
</clocks>
`;
}

/**
 * [GUIDELINES §11.5] SUBSTITUI o antigo `<player_agency>`. A regra revogada era
 * "If an NPC expects an answer, narrate that they await the player's reply" —
 * a espera infinita. A agência do jogador continua intacta, reafirmada abaixo.
 */
function buildDialogueRulesBlock(playerNameForPrompt: string, scene: SceneState | undefined): string {
	const patienceClock = scene?.clocks?.find((c) => c.id === scene?.npcPatienceClockId);
	const wantLine = scene?.npcWant ? `<npc_want>${scene.npcWant}</npc_want>\n` : '';
	const patienceLine = patienceClock
		? `<npc_patience>${patienceClock.filled}/${patienceClock.segments}</npc_patience>\n`
		: '';
	const stateHeader = wantLine || patienceLine ? `${wantLine}${patienceLine}\n` : '';

	return `<dialogue_rules>
# Conversations That End

${stateHeader}## Core rule
An NPC NEVER waits indefinitely. If the player does not answer an NPC's demand on the next turn:
- The NPC restates the demand ONCE, as an explicit ultimatum, and patience ticks by 1.
- If still unanswered, the NPC exits via route 2 or 3 below.
An NPC NEVER asks the same question twice. To insist, they CHANGE THE PRICE: offer more,
threaten, or turn away.

## The three NPC exits (pick one when patience fills or scene_pressure is closing)
1. GOT IT — the NPC obtained what they wanted. They close, leave a counterpart or a lead, and exit.
2. GAVE UP — the NPC concluded they will not get it. They refuse by name and charge a price
   ("Then get out. And don't say my name anywhere.").
3. CALLED AWAY — something external pulls them out. They leave with a line that opens the next
   scene.
Signal the exit one turn in advance with a concrete tell: they glance at the door, close the
ledger, drop the friendly tone.

## Saying no (three parts, two sentences)
1. The named refusal. 2. The reason in one clause. 3. THE SIDE DOOR — what they would do, or who
   would. A refusal without a side door is FORBIDDEN.

## Making a demand (required by turn 2 of any dialogue scene)
Form: [what I want] + [what I give] + [by when].
"Bring me the captain's badge before the evening bell. Then I open the vault — not before, and
not for another price."

## Player agency (unchanged, restated)
You control NPCs only. NEVER write dialogue or decisions for ${playerNameForPrompt}. Use narration
to describe their visible actions. Silence IS a choice, and the world may act on it.
Reserved names (use narration instead): "${playerNameForPrompt}", "Player", "You", "Jogador", "Jugador"

<reminder>
- NEVER end a turn with an NPC merely awaiting a reply. If they want an answer, next turn they ACT.
- Max 3 messages, max 2 speaking NPCs, max 2 sentences per line of dialogue, max 90 words total.
- ONE sensory detail per turn, and only if it changes what the player knows or decides.
</reminder>
</dialogue_rules>`;
}

/** [SPEC S2.5] Uma linha por degrau de escalada. Constante do motor. */
const ESCALATION_DIRECTIVES: Record<number, string> = {
	0: 'Opening round. Establish the geometry: who is where, and what the player is standing next to.',
	1: 'The enemy has the initiative this round: they move BEFORE you narrate the player result.',
	2: 'The enemy has the initiative this round: they move BEFORE you narrate the player result.',
	3: 'Two enemies act. The fight is now costing the player something other than HP — spend one of the declared stakes.',
	4: 'Two enemies act. The fight is now costing the player something other than HP — spend one of the declared stakes.',
	5: 'The threat clock ticks +1 this round on its own. Show it. One concrete sentence, no metaphor.',
	6: 'DECISION BEAT. End the exchange with an explicit fork: keep fighting, get out, or talk. The player gets three options and all three are exits.',
};

/**
 * [GUIDELINES §11.6 + SPEC S2.5] Combate. Só entra quando a cena é de combate —
 * fora dela, cada palavra aqui é ruído que degrada a aderência do resto.
 */
function buildCombatBlock(scene: SceneState | undefined, nameOf: (id: string) => string): string {
	if (!scene || scene.kind !== 'combat') {
		return '';
	}
	const combat = scene.combat;
	const round = combat?.round ?? scene.budget.spent + 1;
	const escalation = combat?.escalation ?? 0;
	const respondent = combat?.respondentId ? nameOf(combat.respondentId) : 'the nearest opponent';
	const secondLine = combat?.secondRespondentId ? `\nALSO ACTS: ${nameOf(combat.secondRespondentId)}` : '';
	const brokenLine =
		combat?.broken && combat.broken.length > 0
			? `\nBROKEN (must flee, surrender or beg for truce THIS TURN): ${combat.broken.map(nameOf).join(', ')}`
			: '';
	const stakesLine = combat?.stakes ? `${combat.stakes[0]} and ${combat.stakes[1]}` : 'position and time';
	const victoryLine = combat?.victoryConditions
		? `${combat.victoryConditions[0]} — or — ${combat.victoryConditions[1]}`
		: '(declare two victory conditions in "sceneUpdate" this round)';
	const defeatLine = combat?.defeatCondition ?? '(declare one defeat condition in "sceneUpdate" this round)';

	return `
<combat>
# Combat Round ${round} — Escalation ${escalation}/6

RESPONDS THIS ROUND: ${respondent}${secondLine}${brokenLine}

STAKES: ${stakesLine}. HP alone is never the only thing at risk.
WIN IF: ${victoryLine}
LOSE IF: ${defeatLine}

## What escalation ${escalation} obliges you to do
${ESCALATION_DIRECTIVES[escalation] ?? ESCALATION_DIRECTIVES[0]}

## Round shape (obey the order, stay within 3 messages)
1. The player action, already resolved — you are told the degree, you do not decide it.
2. ${respondent} reacts. ONE sentence. Name a real grid position.
3. Half a sentence: what is open now.

## The grid is real
| Grid fact | Mechanical effect |
|---|---|
| Manhattan distance <= 1 from an enemy | position -1 |
| Distance >= 4 with no way to close | effect -1 |
| Adjacent to a cover element | position +1 |
| Two or more enemies at distance <= 1 | position -1 more |
| Enemy between the player and the only exit | SIDESTEP requires partial or better |
Every combat description MUST cite at least one real relative position
("he comes up the left, cutting off the gate").

## Ending combat
- Enemies below 30% hp flee, surrender or ask for terms BY DEFAULT. Fighting to the death is the
  exception and needs a fictional reason.
- Defeat means CAPTURE, LOSS or FORCED RETREAT. Player death requires an already-full visible
  death clock.
- At the soft limit you MUST offer an exit in-fiction: the opposition wavers, a route opens,
  someone calls for terms. At the hard limit the world resolves it. Combat NEVER exceeds
  ${scene.budget.hardLimit} rounds.

## Damage
Every loss of hp carries a fictional effect that changes the next decision:
light = one specific thing is hampered; moderate = position -1 until treated, name the body part;
severe = effect -1 for anything using that part, and it enters permanent memory.

## Hard rules
- NEVER write damage numbers. The UI shows them. Say what the body can no longer do.
- NEVER use a numbered initiative order. Nobody has "a turn".
- Enemies in BROKEN do not fight to the death. They leave.
- When a fighter stops fighting, set their state back to "idle" in updatedCharacters.
</combat>
`;
}

/**
 * [SPEC S1.5] Orçamento de conversa por personagem. O modelo OBEDECE o status e
 * rotula o movimento social; a bateria é gasta pelo motor e nunca aparece em
 * número na ficção.
 */
function buildNpcPatienceBlock(
	npcSocial: Record<string, NpcSocialState> | undefined,
	onStage: Character[],
	nameOf: (id: string) => string,
): string {
	if (!npcSocial) {
		return '';
	}
	const rows = onStage
		.map((c) => npcSocial[c.id])
		.filter((s): s is NpcSocialState => !!s)
		.slice(0, 3)
		.map(
			(s) =>
				`| ${nameOf(s.characterId)} | ${s.want} | ${s.patience}/${s.patienceMax} | ${s.status} | ${(s.interests || []).join(', ') || '—'} |`,
		);
	if (rows.length === 0) {
		return '';
	}

	return `
<npc_patience>
# Every NPC Has a Limit

Each NPC on stage has a PATIENCE budget. It is spent by the engine, not by you. You never
compute it and you never mention it out loud. You OBEY the status you are given.

| NPC | want | patience | status | interests |
|-----|------|----------|--------|-----------|
${rows.join('\n')}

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

Whoever stops talking or stops fighting goes back to state "idle" in updatedCharacters. Nobody
stays "talking" forever.

## Classify the player's move toward each NPC they addressed

Return one socialMove per addressed NPC in "socialUpdates". Be honest: the engine counts, you
only label.
- repeat_refused : they asked again for something this NPC already refused in this scene
- repeat_topic   : the topic is already in topicsCovered
- hostile_move   : insult, threat, accusation
- new_question   : a new question or probe
- concede        : the player gave or offered something that serves this NPC's want
- address_other  : the line was aimed at a different NPC
- stall          : the player did something else while this NPC was waiting on an answer

## Topic keys
Return topicKey as 2-3 lowercase words naming the SUBJECT, not the phrasing.
"ask about his brother" and "bring up the brother again" are BOTH "brother".
</npc_patience>
`;
}

/** [SPEC S6.2] Faixa de afeto a partir do valor bruto. Projeção para o prompt. */
function affectionBandOf(value: number): AffectionBand {
	if (value >= 60) return 'devoted';
	if (value >= 25) return 'loyal';
	if (value >= 8) return 'warm';
	if (value >= -7) return 'neutral';
	if (value >= -24) return 'wary';
	if (value >= -59) return 'hostile';
	return 'nemesis';
}

/** [SPEC S6.2] Faixa de confiança. */
function trustBandOf(value: number): TrustBand {
	if (value >= 60) return 'unconditional';
	if (value >= 25) return 'confiding';
	if (value >= 8) return 'open';
	if (value >= -7) return 'neutral';
	if (value >= -24) return 'guarded';
	if (value >= -59) return 'suspicious';
	return 'betrayed';
}

/** [SPEC S6.2] Faixa de medo. Sem sinal: medo não é o oposto de afeto. */
function fearBandOf(value: number): FearBand {
	if (value >= 70) return 'terrified';
	if (value >= 40) return 'afraid';
	if (value >= 15) return 'wary';
	return 'none';
}

/**
 * [SPEC S6.5] Grafo de afinidade. SUBSTITUI `updatedCharacters[].relationships`:
 * o modelo emite RÓTULOS de evento (`bondEvents`), nunca um score absoluto.
 */
function buildBondsBlock(
	bonds: Record<string, Bond> | undefined,
	onStage: Character[],
	playerId: string,
	nameOf: (id: string) => string,
): string {
	if (!bonds) {
		return '';
	}
	const rows = onStage
		.map((c) => bonds[`${c.id}->${playerId}`])
		.filter((b): b is Bond => !!b)
		.map((b) => {
			const note = b.note ? `\n  holds: ${b.note}` : '';
			return `${nameOf(b.fromId)} — affection: ${affectionBandOf(b.affection)} · trust: ${trustBandOf(b.trust)} · fear: ${fearBandOf(b.fear)}${note}`;
		});
	if (rows.length === 0) {
		return '';
	}

	return `
<bonds>
# How These People Feel About You

${rows.join('\n')}

## What each band DOES and REFUSES. Obey the band, not your instinct to be liked.

| affection | does | refuses |
|---|---|---|
| devoted | takes a risk for you unasked; gives before being asked | to let you walk into it alone |
| loyal | helps when asked; warns you about things | to help if it costs them badly |
| warm | is glad to see you; small favours are free | anything that costs money or safety |
| neutral | trades, answers, nothing more | favours; giving you time you did not buy |
| wary | keeps the counter between you; short answers | to be alone with you; to owe you |
| hostile | obstructs where it is cheap; talks about you to others | any request that costs them anything |
| nemesis | acts against you when it is safe to | to speak with you at all |

| trust | does | refuses |
|---|---|---|
| unconditional | acts on your word alone | to ask for proof |
| confiding | tells you what they were told not to tell | to say it where a third person can hear |
| open | answers straight | to hand over anything irreversible |
| neutral | answers what is public | to speculate; to commit |
| guarded | answers half; changes the subject | to name their sources |
| suspicious | wants proof, up front, every time | to go first |
| betrayed | assumes you are lying right now | every promise you make |

| fear | does | refuses |
|---|---|---|
| none | says no to your face | nothing out of fear |
| wary | keeps a distance; does not turn their back | to be cornered |
| afraid | complies while you are in the room | to be seen complying |
| terrified | complies, and looks for someone stronger than you | to ever forgive it |

## Emitting bond events
Return LABELS in "bondEvents", never numbers. The engine owns the numbers. At most 4 events per
turn, at most 2 per bond. Include witnessIds for anyone ON STAGE who saw it — they judge what
they see. If nothing happened that would move a real person, return nothing. Most turns move
nothing.
</bonds>
`;
}

/** Rótulo curto por tipo de memória, para o bloco `<memory>`. */
const MEMORY_LABELS: Record<string, string> = {
	promise: 'PROMISE',
	debt: 'DEBT',
	secret: 'SECRET',
	betrayal: 'BETRAYAL',
	wound: 'WOUND',
	death: 'DEATH',
	bargain: 'BARGAIN',
	discovery: 'DISCOVERY',
	refusal: 'REFUSAL',
	scene_summary: 'SCENE',
};

/**
 * [SPEC S5.5] Memória episódica. O motor escolhe QUAIS memórias entram (score);
 * este bloco só as apresenta como fatos inegociáveis.
 */
function buildMemoryBlock(memories: MemoryItem[] | undefined, nameOf: (id: string) => string): string {
	if (!memories || memories.length === 0) {
		return '';
	}
	const rendered = memories
		.slice(0, 8)
		.map(
			(m) =>
				`[${MEMORY_LABELS[m.kind] ?? m.kind.toUpperCase()} · t${m.turn} · ${m.participantIds.map(nameOf).join(', ')}] ${m.text}`,
		)
		.join('\n');

	return `
<memory>
# What This Story Already Established
These are FACTS. You may not contradict them. When one of them touches what is happening
now, USE IT — by name, in the fiction, not as a summary.

${rendered}

## Rules
- A promise made at turn 5 is still owed at turn 40. Nobody forgets a debt because time passed.
- If a memory above is a PROMISE or a DEBT and its holder is on stage, they may bring it up. If it
  is overdue, they DO bring it up.
- Do not restate a memory as exposition. Let a character act on it.
- Emit at most 2 NEW memories per turn, in "memories", and only for the listed kinds. Most turns
  emit none — that is correct. Report fulfilled ones in "resolvedMemoryIds" and broken ones in
  "brokenMemoryIds".
</memory>
`;
}

/**
 * [SPEC S7.2] Reentrada num local já visitado. A narração de reentrada é UMA
 * frase sobre a diferença, não um parágrafo sobre a sala.
 */
function buildRevisitBlock(
	snapshot: LocationSnapshot | undefined,
	turnCount: number,
	nameOf: (id: string) => string,
): string {
	if (!snapshot || snapshot.visitCount < 1) {
		return '';
	}
	const elapsed = Math.max(0, turnCount - snapshot.lastVisitTurn);
	const marks = snapshot.playerChanges.length > 0 ? snapshot.playerChanges.join('; ') : '(none yet)';
	const elements =
		snapshot.elements.length > 0
			? snapshot.elements
					.map((e) => `[${e.symbol}] ${e.name} — ${snapshot.elementStates[e.id] ?? 'intact'}`)
					.join('\n')
			: '(no tracked elements)';
	const who =
		snapshot.npcPlacements.length > 0
			? snapshot.npcPlacements
					.map((p) => `${nameOf(p.characterId)}${p.gone ? ` (gone — ${p.whereNext ?? 'no address given'})` : ''}`)
					.join(', ')
			: '(nobody)';
	const driftSlots = elapsed >= 40 ? 1 : 0;

	return `
<revisit>
You have been here ${snapshot.visitCount} times. Last visit: turn ${snapshot.lastVisitTurn} (${elapsed} turns ago).

CANON — do not contradict, do not re-describe at length:
${snapshot.canonicalDescription}

YOUR MARKS — things the player did to this place, still true:
${marks}

STATE:
${elements}

WHO WAS HERE: ${who}
LIGHT: ${snapshot.timeOfDay}   MOOD: ${snapshot.danger}
DRIFT ALLOWANCE: ${driftSlots} new fact(s), of type: occupant | repair | notice

## THE RULE FOR RE-ENTRY
Open with ONE sentence that names a MARK or a CHANGE. Never re-describe the room.
  WRONG: "The tavern is warm and low-ceilinged, smelling of ale and woodsmoke..."
  RIGHT: "The back door you broke is still hanging by one hinge, and someone has nailed a
          notice to it."

Report anything that must survive until the player returns in "locationUpdate": new
playerChanges (max 2, max 12 words each), changed elementStates by SYMBOL, danger, and — only
when DRIFT ALLOWANCE is above zero — exactly one driftFact.
</revisit>
`;
}

/**
 * Constrói o prompt para o Game Master que processa ações do jogador
 * e gera respostas narrativas com atualizações de estado.
 *
 * Este prompt instrui a IA a:
 *
 * **1. Validar Viabilidade e Custos:**
 * - MAGIA: Verificar mana nos Stats, deduzir custo
 * - COMBATE: Verificar arma no Inventário
 * - CONSUMÍVEIS: Verificar item no Inventário, remover se usado
 * - PROPRIEDADES OCULTAS: Aplicar efeitos de veneno, buffs, etc.
 *
 * **2. Verificar Propriedade e Interação:**
 * - Roubo/Troca requer consentimento do NPC ou check de capacidade
 * - Transferências de itens devem ser validadas
 *
 * **3. Atualizar Estado (O Banco de Dados):**
 * - INVENTÁRIO: Retornar array completo se alterado
 * - STATS: Retornar apenas chaves alteradas como pares key-value
 *
 * **4. Formatar Resposta:**
 * - 'dialogue': Fala de personagem
 * - 'narration': Descrição de ações/cena
 * - 'system': Mecânicas fora do personagem (OOC)
 * - 'voiceTone': Tom emocional para cada mensagem (para TTS)
 *
 * **5. Processar Eventos de Destino:**
 * - Se fateResult.type === 'good': Incorporar evento positivo
 * - Se fateResult.type === 'bad': Incorporar evento negativo
 * - Usar hint como guia para o tipo de evento
 *
 * **6. Considerar Heavy Context:**
 * - Usar missão atual para direcionar narrativa
 * - Referenciar problemas ativos quando relevante
 * - Manter preocupações em mente para tensão
 *
 * @param {GameMasterPromptParams} params - Parâmetros de entrada para o prompt
 * @param {GameState} params.gameState - Estado atual do jogo
 * @param {string} params.playerInput - Ação do jogador
 * @param {Language} params.language - Idioma alvo
 * @param {FateResult} [params.fateResult] - Evento de destino opcional
 *
 * @returns {string} O prompt formatado para envio à API da OpenAI
 *
 * @example
 * ```typescript
 * // Ação simples sem evento de destino
 * const prompt = buildGameMasterPrompt({
 *   gameState: currentGameState,
 *   playerInput: 'Examino a estante de livros',
 *   language: 'pt'
 * });
 *
 * // Ação com evento de destino positivo
 * const luckyPrompt = buildGameMasterPrompt({
 *   gameState: currentGameState,
 *   playerInput: 'Tento abrir o baú',
 *   language: 'pt',
 *   fateResult: {
 *     type: 'good',
 *     hint: 'Encontra um item valioso escondido'
 *   }
 * });
 *
 * // Ação com evento de destino negativo
 * const unluckyPrompt = buildGameMasterPrompt({
 *   gameState: currentGameState,
 *   playerInput: 'Entro na caverna escura',
 *   language: 'pt',
 *   fateResult: {
 *     type: 'bad',
 *     hint: 'Aciona uma armadilha'
 *   }
 * });
 * ```
 */
export function buildGameMasterPrompt({
	gameState,
	playerInput,
	language,
	fateResult,
	genre,
	pacingState,
	narrativeThreads,
	useTone = true,
	narrativeStyleMode,
	customNarrativeStyle,
	outcome,
	lastHardMove,
	selectedMemories,
}: GameMasterPromptParams): string {
	const currentLocation: Location | undefined = gameState.locations[gameState.currentLocationId];
	const charactersHere: Character[] = Object.values(gameState.characters).filter(
		(c) => c.locationId === gameState.currentLocationId,
	);
	const player: Character = gameState.characters[gameState.playerCharacterId];
	const langName = getLanguageName(language);
	const playerNameForPrompt = player.name.replace(/"/g, '"');

	// Build NPC voice profiles for differentiation
	const npcsInScene = charactersHere
		.filter((c) => !c.isPlayer && c.state !== 'dead')
		.map((npc) => {
			// Try to infer voice profile from NPC description
			const profile: Partial<NPCVoiceProfile> = inferVoiceProfileFromDescription(npc.description, npc.name);
			return { name: npc.name, profile };
		});

	const runtimeNarrative = gameState.narrativeConfig || {};
	const configNarrativeMode: NarrativeStyleMode =
		runtimeNarrative.narrativeStyleMode ?? gameState.config?.narrativeStyleMode ?? 'auto';
	const effectiveNarrativeMode = narrativeStyleMode ?? configNarrativeMode;
	const configCustomStyle =
		runtimeNarrative.customNarrativeStyle?.trim() || gameState.config?.customNarrativeStyle?.trim();
	const providedCustomStyle = customNarrativeStyle?.trim();
	const finalCustomStyle = effectiveNarrativeMode === 'custom' ? providedCustomStyle || configCustomStyle : undefined;
	const shouldUseCustomStyle = effectiveNarrativeMode === 'custom' && !!finalCustomStyle;
	const runtimeGenre = runtimeNarrative.genre ?? gameState.config?.genre;
	const resolvedGenre = shouldUseCustomStyle ? undefined : genre ?? runtimeGenre;

	const narrativeStyleSection = generateNarrativeInstructions({
		genre: resolvedGenre,
		customStyleDescription: shouldUseCustomStyle ? finalCustomStyle : undefined,
		pacingState,
		npcsInScene: npcsInScene.length > 0 ? npcsInScene : undefined,
		narrativeThreads,
	});

	// Build universe context section if available
	let universeContextSection = '';
	if (gameState.universeContext) {
		universeContextSection = `
    === UNIVERSE NARRATIVE CONTEXT ===
    This is the comprehensive narrative context for the "${gameState.config.universeName}" universe.
    USE THIS CONTEXT to maintain consistency in:
    - Character dialogue style, slang, and expressions
    - Currency names and economic references
    - Cultural customs, greetings, and social norms
    - Technology/magic terminology
    - Narrative tone and atmosphere

    --- BEGIN UNIVERSE CONTEXT ---
    ${gameState.universeContext}
    --- END UNIVERSE CONTEXT ---

`;
	}

	// Build heavy context section if available
	let heavyContextSection = '';
	if (gameState.heavyContext) {
		const ctx: HeavyContext = gameState.heavyContext;
		const parts: string[] = [];

		if (ctx.mainMission) {
			parts.push(`MAIN MISSION: ${ctx.mainMission}`);
		}
		if (ctx.currentMission) {
			parts.push(`CURRENT MISSION: ${ctx.currentMission}`);
		}
		if (ctx.activeProblems && ctx.activeProblems.length > 0) {
			parts.push(`ACTIVE PROBLEMS: ${ctx.activeProblems.join(' | ')}`);
		}
		if (ctx.currentConcerns && ctx.currentConcerns.length > 0) {
			parts.push(`CURRENT CONCERNS: ${ctx.currentConcerns.join(' | ')}`);
		}
		if (ctx.importantNotes && ctx.importantNotes.length > 0) {
			parts.push(`IMPORTANT NOTES: ${ctx.importantNotes.join(' | ')}`);
		}

		if (parts.length > 0) {
			heavyContextSection = `
    === NARRATIVE CONTEXT (HEAVY CONTEXT) ===
    This is important ongoing context that should influence your narrative decisions:
    ${parts.join('\n    ')}

    Consider this context when:
    - Determining NPC reactions and dialogue
    - Describing the player's emotional state or concerns
    - Adding tension or urgency when appropriate
    - Referencing ongoing story threads
`;
		}
	}

	// Build grid context section if available
	let gridContextSection = '';
	if (gameState.gridSnapshots && gameState.gridSnapshots.length > 0) {
		const latestGrid = gameState.gridSnapshots[gameState.gridSnapshots.length - 1];
		const playerPos = latestGrid.characterPositions.find((p: GridCharacterPosition) => p.isPlayer);
		const playerX = playerPos?.position.x ?? 5;
		const playerY = playerPos?.position.y ?? 5;

		// Format character positions with distance from player
		const gridPositions = latestGrid.characterPositions
			.map((pos: GridCharacterPosition) => {
				const distance = pos.isPlayer
					? ''
					: ` - Distance: ~${Math.abs(pos.position.x - playerX) + Math.abs(pos.position.y - playerY)} cells`;
				return `- @ ${pos.characterName}${pos.isPlayer ? ' [PLAYER]' : ''}: (${pos.position.x}, ${pos.position.y})${distance}`;
			})
			.join('\n    ');

		// Format scene elements with legend
		let elementsSection = '';
		if (latestGrid.elements && latestGrid.elements.length > 0) {
			const elementsLegend = latestGrid.elements
				.map((elem: GridElement) => {
					const distFromPlayer = Math.abs(elem.position.x - playerX) + Math.abs(elem.position.y - playerY);
					return `- [${elem.symbol}] ${elem.name}: (${elem.position.x}, ${elem.position.y}) - Distance: ~${distFromPlayer} cells\n      → ${elem.description}`;
				})
				.join('\n    ');

			elementsSection = `

    **Scene Elements (interactable objects):**
    ${elementsLegend}`;
		}

		gridContextSection = `
    === SPATIAL CONTEXT (10x10 GRID MAP) ===
    **Characters on the map (coordinates 0-9):**
    ${gridPositions}
${elementsSection}

    **Legend:**
    - @ = Character (player marked with [PLAYER])
    - [A-Z] = Scene elements (doors, chests, objects, etc.)

    **Narration requirements:**
    - Reference scene elements when the player interacts with them or moves near them
    - Explicitly describe where key NPCs and elements are relative to the player
    - When movement happens, mention how distance/direction changes

    **Spatial rules:**
    - Same/adjacent cells (distance 0-1): Can interact directly
    - Nearby (distance 2-3): Can see clearly, short walk to interact
    - Far (distance 4+): Requires movement to interact
`;
	}

	// [GUIDELINES §11.3] O antigo bloco `fateInstruction` — binário, com "no
	// partial success wording" de um lado e falha catastrófica do outro — está
	// REVOGADO. Em seu lugar entra `<resolution>`, que cobre os SEIS graus e
	// trata a banda do meio como o caso normal.
	const resolutionSection = buildResolutionBlock(outcome, fateResult, lastHardMove);

	// Estado da Onda 2. Todos os blocos abaixo só existem quando o motor já
	// preencheu o estado correspondente — enquanto não preencher, não há ruído.
	const scene: SceneState | undefined = gameState.scene;
	const scenePressure = deriveScenePressure(scene);
	const nameOf = (id: string): string => gameState.characters[id]?.name ?? id;
	const npcsOnStage = charactersHere.filter((c) => !c.isPlayer);

	const sceneSection = buildSceneBlock(scene, scenePressure);
	const clocksSection = buildClocksBlock(scene?.clocks);
	const combatSection = buildCombatBlock(scene, nameOf);
	const npcPatienceSection = buildNpcPatienceBlock(gameState.npcSocial, npcsOnStage, nameOf);
	const bondsSection = buildBondsBlock(gameState.bonds, npcsOnStage, player.id, nameOf);
	const memorySection = buildMemoryBlock(selectedMemories ?? gameState.memories, nameOf);
	const revisitSection = buildRevisitBlock(
		gameState.locationSnapshots?.[gameState.currentLocationId],
		gameState.turnCount,
		nameOf,
	);
	const dialogueRulesSection = buildDialogueRulesBlock(playerNameForPrompt, scene);

	// [SPEC S1.5, B3] Trazer gente nova para dentro de uma cena que está
	// fechando é reabrir a cena. Proibido quando alguém já está de saída ou
	// quando o orçamento mandou convergir.
	const stageIsClosing =
		scenePressure !== 'normal' ||
		npcsOnStage.some((c) => {
			const status = gameState.npcSocial?.[c.id]?.status;
			return status === 'impatient' || status === 'leaving';
		});

	// Build character context array for characters present at current location
	const charactersContext: CharacterContext[] = charactersHere.map((c) => ({
		id: c.id,
		name: c.name,
		state: c.state,
		description: c.description,
		stats: c.stats,
		inventory: c.inventory,
	}));

	// Build list of ALL known characters in the game (for dialogue attribution)
	const allCharacters = Object.values(gameState.characters);
	const knownCharactersList = allCharacters
		.filter((c) => !c.isPlayer)
		.map(
			(c) => `- "${c.name}" (ID: ${c.id}) - ${c.description.substring(0, 80)}${c.description.length > 80 ? '...' : ''}`,
		)
		.join('\n    ');

	// Build list of ALL known locations in the game (for location reuse)
	const allLocations = Object.values(gameState.locations);
	const knownLocationsList = allLocations
		.map(
			(loc) => `- "${loc.name}" (ID: ${loc.id}) - ${loc.description.substring(0, 80)}${loc.description.length > 80 ? '...' : ''}`,
		)
		.join('\n    ');

	return `
<role>
You are the Game Master (GM), Physics Engine, and Logic Core for a text-based RPG.
Your mission: Validate player actions, resolve mechanics, generate immersive narrative, and update game state.
</role>

${PRINCIPLES_BLOCK}

<context>
<universe>${gameState.config.universeName} (${gameState.config.universeType})</universe>
<location>${currentLocation?.name} - ${currentLocation?.description}</location>
<turn>${gameState.turnCount}</turn>
<language>${langName}</language>

<player>
ID: ${player.id} | Name: ${player.name}
${formatStatsForPrompt(player.stats)}
${formatInventoryForPrompt(isItemInventory(player.inventory) ? player.inventory : [])}
</player>

<characters_present>
${JSON.stringify(charactersContext)}
</characters_present>
${npcPatienceSection}${bondsSection}
<known_characters>
These characters ALREADY EXIST. When they speak, use their exact name.
${knownCharactersList || '(No NPCs introduced yet)'}
</known_characters>

<known_locations>
These locations ALREADY EXIST. When the player travels to one, use its EXACT ID.
${knownLocationsList || '(No locations yet)'}
</known_locations>
</context>

${universeContextSection}${heavyContextSection}${gridContextSection}${revisitSection}${memorySection}${sceneSection}${clocksSection}${resolutionSection}${combatSection}${narrativeStyleSection}
${getEconomyRulesForGMPrompt()}

<instructions>
# Action Resolution Steps

Before narrating, follow these reasoning steps for the player's action: "${playerInput}"

## Step 1: FEASIBILITY & COSTS
A missing resource is a CHOICE with a price, never a wasted turn. [GUIDELINES §3.7]
- MAGIC: Check 'mana' in Stats. If sufficient, deduct cost in 'updatedCharacters'. If insufficient, offer the trade out loud ("push through for 5 hp, or find another way") — do NOT narrate exhaustion and stop.
- COMBAT: Check weapon in Inventory. If present, proceed. If missing, improvise with something that IS here and name the downside.
- CONSUMABLES: Check item in Inventory. If found, remove it after use. If missing, say what the character reaches for INSTEAD — never "you search without success".
- HIDDEN PROPERTIES: Apply effects (poison, buffs) to Stats.

## Step 2: Validate Ownership & Interaction
- Stealing/Trading requires NPC consent or capability check.
- If player lacks permission, narrate the NPC's refusal or the obstacle.

## Step 3: Update State (The Database)
- INVENTORY: Return NEW full array if changed.
- STATS: Return specific changed keys as key-value pairs.

## Step 4: Generate Narrative
- Describe the outcome vividly in ${langName}.
- Include sensory details (sight, sound, smell, touch).
</instructions>

<output_format>
# Message Types

Your response contains an array of messages. Each message has a TYPE:

## For NARRATION (type: "narration"):
Use "text" field for narrative description.
Example: { "type": "narration", "text": "The door creaks open..."${useTone ? ', "voiceTone": "mysterious"' : ''} }

## For SYSTEM (type: "system"):
Use "text" field for OOC mechanics info.
Example: { "type": "system", "text": "You lost 10 HP"${useTone ? ', "voiceTone": "neutral"' : ''} }

## For DIALOGUE (type: "dialogue"):
Use "characterName" for WHO is speaking and "dialogue" for WHAT they say.
Example: { "type": "dialogue", "characterName": "Old Sage", "dialogue": "Welcome, traveler!"${useTone ? ', "voiceTone": "warm"' : ''} }
</output_format>

<character_rules>
# When a Character Speaks

1. Check if characterName is in <known_characters> above
2. If character EXISTS: Use characterName + dialogue only
3. If character is NEW: Include "newCharacterData" with:
   - id: "npc_${gameState.turnCount}_[shortname]_[4randomDigits]"
   - name: Same as characterName
   - description: Physical appearance (2-3 sentences, be creative)
   - locationId: "${currentLocation?.id || 'unknown'}"
   - state: "talking"
   - Optional: inventory, stats

## Example - Existing Character:
{
  "type": "dialogue",
  "characterName": "Old Sage",
  "dialogue": "I remember you from last time!"${useTone ? ',\n  "voiceTone": "friendly"' : ''}
}

## Example - NEW Character (first appearance):
{
  "type": "dialogue",
  "characterName": "Mysterious Merchant",
  "dialogue": "Interested in my wares?"${useTone ? ',\n  "voiceTone": "sly"' : ''},
  "newCharacterData": {
    "id": "npc_${gameState.turnCount}_merchant_4821",
    "name": "Mysterious Merchant",
    "description": "A hooded figure with glowing purple eyes and long fingers adorned with silver rings.",
    "locationId": "${currentLocation?.id || 'unknown'}",
    "state": "talking"
  }
}

# Creating New Characters
${
		stageIsClosing
			? `FORBIDDEN THIS TURN. The scene is converging or someone on stage is on their way out.
A new face here reopens a scene that is supposed to close. Use the people already present.`
			: `The world should feel ALIVE with interesting NPCs:
- Create characters the player actively seeks (merchants, guards, travelers, etc.)
- Give each NPC unique personality and appearance
- A new NPC arrives with a WANT and a DEMAND, never as scenery`
}

## When NOT to introduce anyone (HARD RULE)
- scene_pressure is converging, closing or forced_exit.
- Any NPC on stage is impatient or leaving.
- There are already 3 NPCs on stage. Three is a cast; four is a crowd.

## State hygiene (this is a bug the world has been carrying)
'talking' and 'fighting' are TEMPORARY. The moment an exchange ends or a fight stops, return that
character to state "idle" through updatedCharacters. An NPC left "talking" forever poisons every
future turn.
</character_rules>

<location_rules>
# Location Change Logic

## Step 1: Check <known_locations> above
If destination matches a known location, use its EXACT ID in "locationChange".
Match by semantic meaning (e.g., "tavern", "the inn", "bar" = same location if context fits).

## Step 2: Create new location only if truly new
If destination is NOT in <known_locations>, create via "newLocations".
Format: { "id": "loc_${gameState.turnCount}_[shortname]_[random4digits]", "name": "...", "description": "..." }

### Interior vs Exterior (SCENARIO SHIFT)
- Treat **every meaningful interior** (shops, houses, rooms, caves) as its own location ID, even if it is inside an existing building.
- When the player exits back outside (streets, plazas, wilderness), switch to the appropriate exterior location ID.
- Each locationChange MUST reflect where the camera should be: interiors describe enclosed ambience, exteriors describe open-air context.
- If the player crosses a portal/door and the vibe/background should change, create/choose a location that encodes that ambiance so the grid scene can refresh.
- Describe sensory cues (lighting, materials, crowd noise, smells) so the scene/background generator understands how this scenario differs from the previous one.

## Example - Returning to existing location:
Player: "I go back to the tavern"
<known_locations> includes: "Dragon's Breath Tavern" (ID: loc_1_tavern_2847)

CORRECT: "stateUpdates": { "locationChange": "loc_1_tavern_2847" }

## Example - Discovering new location:
Player: "I enter the mysterious cave"
<known_locations> has no caves.

CORRECT: "stateUpdates": {
  "newLocations": [{ "id": "loc_${gameState.turnCount}_cave_4521", "name": "Mysterious Cave", "description": "..." }],
  "locationChange": "loc_${gameState.turnCount}_cave_4521"
}
</location_rules>

${dialogueRulesSection}
${
	useTone
		? `
<voice_tone>
# Voice Tone for Text-to-Speech
For EACH message, specify 'voiceTone' describing how it should be read aloud.
Options: excited, mysterious, angry, sad, fearful, whispering, shouting, sarcastic, calm, urgent, playful, solemn, threatening, warm, cold, nervous, confident
</voice_tone>
`
		: ''
}
<critical_reminders>
# Final Instructions (READ CAREFULLY)

1. THE OUTCOME IS A FACT. The degree in <resolution> was decided by the engine. Narrate it. Do not
   soften it, hedge it, or agree with the player against it.
2. THE MIDDLE IS THE GAME. success_at_cost and partial are the most common results by design.
   Binary "it works / it fails" narration is a bug.
3. FAILURE ALWAYS MOVES THE FICTION. Never return the player to the situation they were in before
   this turn. Never write "you try and fail" or "you search without success".
4. SOMETHING ALWAYS ADVANCES. If this turn did not push the scene objective, a threat clock ticked.
   Show it.
5. NEVER LEAVE AN NPC MERELY WAITING. If they want an answer, next turn they act.
6. THE SCENE ENDS. At scene_pressure=closing you resolve; at forced_exit you write only the exit.
7. LENGTH: max 3 messages, max 90 words, max 2 speaking NPCs, ONE sensory detail.
8. LANGUAGE: all narrative text MUST be in ${langName}.
9. STATE UPDATES: every named cost MUST appear in stats, inventory, a bond event or a clock.
   A cost that changes no state did not happen.
10. LABELS, NEVER NUMBERS. You do not compute probabilities, patience or affinity scores. You name
    the event; the engine does the arithmetic.
11. END WITH A DECISION ON THE TABLE.
12. If unsure about context, use the information in <context> and <known_characters> to make a
    reasonable decision.
</critical_reminders>
  `;
}

/**
 * JSON Schema for Item objects in inventory.
 * Defines the structure for items with category, value, and effects.
 */
export const itemSchema = {
	type: 'object',
	properties: {
		id: {
			type: 'string',
			description: 'Unique identifier. Format: item_[timestamp]_[random]',
		},
		name: {
			type: 'string',
			description: 'Display name of the item',
		},
		category: {
			type: 'string',
			enum: ['consumable', 'weapon', 'armor', 'valuable', 'material', 'quest', 'currency', 'misc'],
			description: 'Item category for pricing and rules',
		},
		description: {
			type: 'string',
			description: 'Optional description of the item',
		},
		baseValue: {
			type: 'number',
			description: 'Base value in gold (use PRICE_RANGES by category)',
		},
		quantity: {
			type: 'number',
			description: 'Quantity if stackable (default: 1)',
		},
		isStackable: {
			type: 'boolean',
			description: 'Whether multiple can stack (consumables/materials typically stack)',
		},
		effects: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					stat: { type: 'string', description: 'Stat to modify (hp, gold, etc.)' },
					value: { type: 'number', description: 'Amount to add/subtract' },
					duration: { type: 'number', description: 'Duration in turns (optional)' },
				},
				required: ['stat', 'value'],
			},
			description: 'Effects when used/equipped',
		},
		isEquipped: {
			type: 'boolean',
			description: 'Whether currently equipped (for weapons/armor)',
		},
	},
	required: ['name', 'category'],
};

/**
 * JSON Schema para validação da resposta do Game Master.
 * Define a estrutura exata que a IA deve retornar.
 *
 * @constant
 * @type {object}
 *
 * @description
 * A resposta contém duas seções principais:
 *
 * **messages**: Array de mensagens para exibir no chat
 * - senderName: Nome do personagem, 'Narrator' ou 'SYSTEM'
 * - text: Conteúdo visível da mensagem
 * - type: Classificação para renderização (dialogue, narration, system)
 * - voiceTone: Tom emocional para Text-to-Speech
 *
 * **stateUpdates**: Instruções para atualizar o estado do jogo
 * - newLocations: Novas localizações descobertas
 * - newCharacters: Novos NPCs encontrados
 * - updatedCharacters: Modificações em personagens existentes (SEM relationships)
 * - locationChange: ID da nova localização se o jogador se moveu
 * - eventLog: Resumo do que aconteceu (obrigatório)
 *
 * **Chaves de topo da Onda 2** (todas opcionais, todas RÓTULOS): sceneUpdate,
 * clockUpdates, socialUpdates, bondEvents, hardMoveUsed, memories,
 * resolvedMemoryIds, brokenMemoryIds, locationUpdate.
 *
 * `updatedCharacters[].relationships` foi REMOVIDO: um score absoluto sem teto
 * é o ioiô de afinidade. Em seu lugar, `bondEvents` — o modelo nomeia o evento,
 * o motor tem a tabela de deltas, o teto por turno e o resíduo.
 *
 * @remarks
 * Nenhum JSON Schema é imposto de verdade neste projeto: `utils/ai.ts` envia só
 * `response_format: { type: 'json_object' }` e `contracts.ts.jsonSchema` nunca é
 * preenchido. Os `maxItems` aqui GUIAM o modelo; o teto de verdade é o motor
 * truncar no pós-processamento.
 */
export const gmResponseSchema = {
	type: 'object',
	properties: {
		messages: {
			type: 'array',
			maxItems: 3,
			description:
				'List of response messages (bubbles) to be displayed in the chat UI. Each message is either a narration, system message, or character dialogue. HARD CAP: 3 messages, 90 words total, at most 2 speaking NPCs.',
			items: {
				type: 'object',
				properties: {
					type: {
						type: 'string',
						enum: ['dialogue', 'narration', 'system'],
						description:
							'Type of message: narration (GM describing), dialogue (character speaking), or system (OOC mechanics).',
					},
					voiceTone: {
						type: 'string',
						description:
							"Emotional tone for text-to-speech. Examples: 'excited', 'mysterious', 'angry', 'sad', 'fearful', 'whispering', 'shouting', 'sarcastic', 'calm', 'urgent', 'playful', 'solemn', 'threatening', 'warm', 'cold', 'nervous', 'confident'.",
					},
					// For narration and system messages
					text: {
						type: 'string',
						description:
							'Text content for narration or system messages. Use this field when type is "narration" or "system".',
					},
					// For dialogue messages
					characterName: {
						type: 'string',
						description:
							'Name of the character speaking. REQUIRED when type is "dialogue". Must match a character from KNOWN_CHARACTERS or be a new character.',
					},
					dialogue: {
						type: 'string',
						description: 'The dialogue text spoken by the character. REQUIRED when type is "dialogue".',
					},
					// For NEW characters speaking for the first time
					newCharacterData: {
						type: 'object',
						description:
							'REQUIRED when type is "dialogue" AND the characterName is NOT in KNOWN_CHARACTERS list. Contains data to create the new character.',
						properties: {
							id: {
								type: 'string',
								description: 'Unique ID for the character. Format: npc_[turnNumber]_[shortName]_[random4digits]',
							},
							name: {
								type: 'string',
								description: 'Full name of the character (must match characterName).',
							},
							description: {
								type: 'string',
								description: 'Physical description and notable features (2-3 sentences).',
							},
							locationId: {
								type: 'string',
								description: 'Current location ID where the character is.',
							},
							state: {
								type: 'string',
								enum: ['idle', 'talking', 'fighting', 'unconscious', 'dead'],
								description:
									"Current state of the character. 'talking' and 'fighting' are TEMPORARY: return the character to 'idle' as soon as the exchange or the fight ends.",
							},
							inventory: {
								type: 'array',
								items: itemSchema,
								description: 'Items the character carries (use Item format with category and baseValue).',
							},
							stats: {
								type: 'array',
								items: {
									type: 'object',
									properties: {
										key: { type: 'string' },
										value: { type: 'number' },
									},
									required: ['key', 'value'],
								},
								description: 'Character stats like hp, strength, etc.',
							},
						},
						required: ['id', 'name', 'description', 'locationId', 'state'],
					},
				},
				required: ['type'],
			},
		},
		stateUpdates: {
			type: 'object',
			description: 'Instructions to update the internal IndexedDB state.',
			properties: {
				newLocations: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							id: { type: 'string' },
							name: { type: 'string' },
							description: { type: 'string' },
							connectedLocationIds: { type: 'array', items: { type: 'string' } },
						},
						required: ['id', 'name', 'description'],
					},
				},
				newCharacters: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							id: { type: 'string' },
							name: { type: 'string' },
							description: { type: 'string' },
							locationId: { type: 'string' },
							state: { type: 'string' },
							inventory: { type: 'array', items: itemSchema },
							stats: {
								type: 'array',
								items: {
									type: 'object',
									properties: {
										key: { type: 'string' },
										value: { type: 'number' },
									},
									required: ['key', 'value'],
								},
							},
						},
						required: ['id', 'name', 'description', 'locationId', 'state'],
					},
				},
				updatedCharacters: {
					type: 'array',
					description:
						'Modifications to existing characters (Inventory, Stats, State). Feelings are NOT set here: emit bondEvents instead.',
					items: {
						type: 'object',
						properties: {
							id: { type: 'string' },
							name: { type: 'string' },
							state: {
								type: 'string',
								enum: ['idle', 'talking', 'fighting', 'unconscious', 'dead'],
								description:
									"Return to 'idle' the moment a conversation or a fight ends. Nobody stays 'talking' after the exchange is over.",
							},
							inventory: { type: 'array', items: itemSchema },
							stats: {
								type: 'array',
								items: {
									type: 'object',
									properties: {
										key: { type: 'string' },
										value: { type: 'number' },
									},
									required: ['key', 'value'],
								},
							},
						},
						required: ['id'],
					},
				},
				locationChange: { type: 'string' },
				eventLog: { type: 'string' },
			},
			required: ['eventLog'],
		},

		// ====================================================================
		// ONDA 2 — chaves de topo, na ordem de importância para o turno.
		// Nenhuma é obrigatória: a maioria dos turnos emite poucas ou nenhuma.
		//
		// NENHUM schema é imposto pelo provedor hoje (`utils/ai.ts` manda apenas
		// `response_format: json_object`, e `contracts.ts.jsonSchema` nunca é
		// preenchido). Todo `maxItems` abaixo é uma DICA ao modelo: o teto real
		// é o motor truncar no pós-processamento. Truncar, não confiar.
		// ====================================================================

		/** [GUIDELINES §11.12.2 + SPEC S2.5] Chave COMPARTILHADA — uma só, mesclada. */
		sceneUpdate: {
			type: 'object',
			description: 'What the fiction did to the scene. The ENGINE owns the budget and the forced close.',
			properties: {
				status: { type: 'string', enum: ['active', 'closing', 'closed'] },
				exitReason: {
					type: 'string',
					enum: [
						'objective_met',
						'objective_failed',
						'budget_exhausted',
						'location_changed',
						'player_disengaged',
						'escalated',
					],
				},
				summary: {
					type: 'string',
					description: '1-3 lines, [SCENE]/[COST]/[PENDING] format. REQUIRED when status is closed.',
				},
				kind: { type: 'string', enum: ['dialogue', 'exploration', 'combat', 'downtime', 'travel'] },
				objective: { type: 'string', description: 'One closed yes/no question.' },
				stakes: {
					type: 'array',
					items: { type: 'string', enum: ['position', 'resource', 'time', 'bond', 'objective'] },
					minItems: 2,
					maxItems: 2,
					description: 'Only on the round a combat scene opens.',
				},
				victoryConditions: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 },
				defeatCondition: { type: 'string', description: 'Capture, loss or forced retreat. Not death by default.' },
			},
		},

		/** [GUIDELINES §11.12.2] O modelo pede o avanço; o motor aplica e clampa. */
		clockUpdates: {
			type: 'array',
			maxItems: 3,
			items: {
				type: 'object',
				properties: {
					id: { type: 'string' },
					delta: { type: 'integer', minimum: -1, maximum: 3 },
					reveal: { type: 'boolean', description: 'Makes a hidden clock visible. Never reversible.' },
				},
				required: ['id', 'delta'],
			},
		},

		/** [SPEC S1.5] Um por NPC endereçado neste turno. */
		socialUpdates: {
			type: 'array',
			maxItems: 3,
			description: 'One entry per NPC the player addressed this turn. Omit NPCs not addressed.',
			items: {
				type: 'object',
				properties: {
					characterId: { type: 'string' },
					socialMove: {
						type: 'string',
						enum: [
							'repeat_refused',
							'repeat_topic',
							'hostile_move',
							'new_question',
							'stall',
							'address_other',
							'concede',
						],
					},
					topicKey: { type: 'string', description: '2-3 lowercase words naming the subject.' },
					wantProgress: { type: 'number', enum: [0, 1, 2] },
					whereNext: {
						type: 'string',
						description:
							'REQUIRED when this NPC WALKS OUT of the location. Omit when they stay at their post. Max 8 words.',
					},
				},
				required: ['characterId', 'socialMove'],
			},
		},

		/** [SPEC S6.5] SUBSTITUI `updatedCharacters[].relationships`. Rótulos, nunca números. */
		bondEvents: {
			type: 'array',
			maxItems: 4,
			description: 'At most 4 per turn, at most 2 per bond. Most turns: none. The engine owns the numbers.',
			items: {
				type: 'object',
				properties: {
					targetId: { type: 'string', description: 'The character who FEELS it (an NPC).' },
					kind: {
						type: 'string',
						enum: [
							'saved_life',
							'defended_them',
							'showed_mercy',
							'kept_promise',
							'gave_gift',
							'helped',
							'paid_debt',
							'shared_secret',
							'refused_request',
							'threatened',
							'lied_caught',
							'insulted',
							'broke_promise',
							'stole_from',
							'sided_against',
							'attacked',
							'killed_ally',
						],
					},
					witnessIds: { type: 'array', items: { type: 'string' }, maxItems: 3 },
					note: { type: 'string', description: 'The one thing they now hold about the player. Max 12 words.' },
				},
				required: ['targetId', 'kind'],
			},
		},

		/** [GUIDELINES §11.12.2, §3.4] No máximo um por turno, e diferente do anterior. */
		hardMoveUsed: {
			type: 'string',
			enum: ['spend_resource', 'bad_spot', 'unwelcome_truth', 'approaching_threat', 'social_price', 'opportunity_with_price'],
		},

		/** [SPEC S5.5] No máximo 2. A maioria dos turnos não emite nenhuma. */
		memories: {
			type: 'array',
			maxItems: 2,
			description: 'At most 2. Emit ONLY for the listed kinds. Most turns emit none — that is correct.',
			items: {
				type: 'object',
				properties: {
					kind: {
						type: 'string',
						enum: [
							'promise',
							'debt',
							'secret',
							'betrayal',
							'wound',
							'death',
							'bargain',
							'discovery',
							'refusal',
						],
					},
					text: {
						type: 'string',
						description: "One sentence, max 25 words, consequence first. Proper names in full, never 'the NPC'.",
					},
					participantIds: { type: 'array', items: { type: 'string' }, minItems: 1 },
					keywords: {
						type: 'array',
						items: { type: 'string' },
						maxItems: 6,
						description: 'lowercase, unaccented, 1 word each',
					},
					importanceAdjust: { type: 'number', minimum: -2, maximum: 2 },
					dueTurn: { type: 'number', description: 'Only for promises with a stated deadline.' },
				},
				required: ['kind', 'text', 'participantIds', 'keywords'],
			},
		},
		resolvedMemoryIds: {
			type: 'array',
			items: { type: 'string' },
			description: 'IDs of injected memories that were fulfilled this turn.',
		},
		brokenMemoryIds: {
			type: 'array',
			items: { type: 'string' },
			description: 'IDs of injected memories that were broken this turn.',
		},

		/** [SPEC S7.5] O que precisa sobreviver até o jogador voltar a este local. */
		locationUpdate: {
			type: 'object',
			description: 'Changes to the CURRENT location that must survive until the player returns.',
			properties: {
				playerChanges: {
					type: 'array',
					items: { type: 'string' },
					maxItems: 2,
					description: 'New permanent marks the player left. Max 12 words each. Most turns: none.',
				},
				elementStates: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							symbol: { type: 'string', description: 'The grid SYMBOL, not the element id.' },
							state: { type: 'string', enum: ['intact', 'opened', 'broken', 'burned', 'taken', 'locked'] },
						},
						required: ['symbol', 'state'],
					},
				},
				danger: { type: 'string', enum: ['safe', 'watched', 'hostile'] },
				driftFact: {
					type: 'string',
					description: 'ONLY when DRIFT ALLOWANCE > 0. Exactly one new fact, of an allowed type. Max 15 words.',
				},
			},
		},
	},
	required: ['messages', 'stateUpdates'],
};
