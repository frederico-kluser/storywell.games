/**
 * @fileoverview A CENA — orçamento por tipo (§2.3) e a derivação de posição e
 * efeito (§3.5). MOTOR PURO.
 *
 * **Por que um módulo novo, e não `social.ts` ou `combat.ts`.** As duas tabelas
 * daqui atravessam os cinco `SceneKind`, e nenhum dos módulos existentes é dono
 * dos cinco:
 *
 * - `social.ts` é S1, o orçamento de conversa POR PERSONAGEM. Pendurar nele o
 *   orçamento de `combat`, `exploration` e `travel` faria o módulo da paciência
 *   decidir quantas rodadas uma briga dura — exatamente a mistura que §0.4 R3
 *   proíbe ("cardinalidades diferentes, não unifique"): paciência é N por cena,
 *   orçamento é 1 por cena.
 * - `combat.ts` é S2 e já publicava `createCombatBudget()` com 5/8 escritos à
 *   mão. Ele continua publicando a função, mas os dois números passaram a ser
 *   lidos DAQUI (`SCENE_BUDGET_TABLE.combat`): a tabela de §2.3 é uma só, e a
 *   linha de combate é uma linha dela, não uma segunda verdade.
 *
 * E §3.5 não é de sistema nenhum: posição e efeito são propriedades da AÇÃO
 * dentro da cena, lidas por `services/ai/actionResolution.ts`. Colocá-las em
 * `ruling.ts` (S4) confundiria o rebaixamento do veto — que é um `desperate`
 * FORÇADO, não derivado — com a checklist determinística.
 *
 * Regras deste diretório valem aqui sem exceção: funções puras, nada de
 * `Date.now()`, nada de `Math.random()`, números só em constantes nomeadas.
 */

import type { ActionIntent, OutcomeEffect, OutcomePosition, SceneBudget, SceneKind, StoryClock } from '../../types';
import { clamp } from './math';

// ============================================================================
// §2.3 — orçamento de interações por SceneKind
// ============================================================================

/** Uma linha da tabela de §2.3, sem o `spent` (que é da cena, não do tipo). */
export interface SceneBudgetLimits {
	softLimit: number;
	hardLimit: number;
}

/**
 * A tabela de [GUIDELINES §2.3], congelada. `spent` é incrementado pelo MOTOR,
 * um por turno do jogador; o modelo nunca conta.
 *
 * | kind | soft | hard | por quê (§2.3) |
 * |---|---|---|---|
 * | `dialogue` | 4 | 6 | 4 batidas dramáticas; a 5ª é a segunda queda de ritmo |
 * | `exploration` | 6 | 9 | 3 pistas × ~2 turnos; 9 cobre quem varre o cenário |
 * | `combat` | 5 | 8 | ~5 rodadas resolvem a pergunta; além de 8 vira aritmética |
 * | `downtime` | 3 | 4 | gastar, curar, planejar — 4 é teto contra loja infinita |
 * | `travel` | 2 | 3 | viagem é montagem: uma complicação, no máximo |
 *
 * O `softLimit` é o que decide em que turno o Mestre recebe
 * `SCENE PRESSURE: converging` (`spent === softLimit − 1`) e `closing`
 * (`spent >= softLimit`) — quem monta esses blocos é
 * `services/ai/prompts/gameMaster.prompt.ts`, lendo estes dois números. Uma
 * cena de diálogo com 5/8 (o que acontecia quando TODA cena nascia com o
 * orçamento de combate) atrasa o `closing` do turno 4 para o 5 e o corte
 * forçado do 6 para o 8: é o diálogo eterno de volta, com dois turnos de atraso.
 */
export const SCENE_BUDGET_TABLE: Readonly<Record<SceneKind, Readonly<SceneBudgetLimits>>> = {
	dialogue: { softLimit: 4, hardLimit: 6 },
	exploration: { softLimit: 6, hardLimit: 9 },
	combat: { softLimit: 5, hardLimit: 8 },
	downtime: { softLimit: 3, hardLimit: 4 },
	travel: { softLimit: 2, hardLimit: 3 },
};

/**
 * O tipo assumido quando não há um. É o mais LARGO da tabela (6/9): a falha
 * segura de um orçamento é dar turnos demais, nunca cortar uma cena que o
 * jogador ainda estava jogando.
 */
export const DEFAULT_SCENE_KIND: SceneKind = 'exploration';

/** Os limites de um tipo de cena, com queda para `exploration` em tipo desconhecido. */
export function sceneBudgetLimits(kind: SceneKind): SceneBudgetLimits {
	const limits = SCENE_BUDGET_TABLE[kind] ?? SCENE_BUDGET_TABLE[DEFAULT_SCENE_KIND];
	return { softLimit: limits.softLimit, hardLimit: limits.hardLimit };
}

/**
 * O orçamento de uma cena que ABRE agora: `spent` zerado e os limites do tipo.
 *
 * É o ponto único da tabela de §2.3. Quem cria cena chama isto — nunca escreve
 * um par de números.
 */
export function sceneBudgetFor(kind: SceneKind): SceneBudget {
	return { spent: 0, ...sceneBudgetLimits(kind) };
}

/**
 * A cena MUDOU de tipo sem fechar (uma conversa que virou briga, §2.5): os
 * limites passam a ser os do tipo novo e o `spent` **é preservado**.
 *
 * Zerar `spent` aqui daria ao jogador um orçamento novo de graça toda vez que a
 * cena escalasse — o mesmo buraco que T1.5 fecha do lado da paciência. Preservar
 * é o que mantém o custo dos turnos já gastos.
 */
export function retargetSceneBudget(budget: SceneBudget | undefined, kind: SceneKind): SceneBudget {
	return { spent: budget?.spent ?? 0, ...sceneBudgetLimits(kind) };
}

// ============================================================================
// §3.5 — posição e efeito, derivados sem pedir rolagem
// ============================================================================

/**
 * A ordem das três posições, do pior para o melhor. `−1` anda para a esquerda.
 * [GUIDELINES §3.5]
 */
export const POSITION_ORDER: readonly OutcomePosition[] = ['desperate', 'risky', 'controlled'];

/** A ordem dos três efeitos, do menor para o maior. `+1` anda para a direita. */
export const EFFECT_ORDER: readonly OutcomeEffect[] = ['limited', 'standard', 'great'];

/** O ponto de partida de §3.5, que é o padrão de *Blades in the Dark*. */
export const BASE_POSITION: OutcomePosition = 'risky';
export const BASE_EFFECT: OutcomeEffect = 'standard';

/** `hp <= 25% maxHp` ⇒ −1 de posição. */
export const LOW_HP_RATIO = 0.25;

/** Relógio VISÍVEL a ≥ 75% cheio ⇒ −1 de posição (e é o que define "ameaça ativa"). */
export const THREAT_CLOCK_RATIO = 0.75;

/** Inimigo a esta distância Manhattan ou menos, em cena `combat` ⇒ −1 de posição. */
export const ADJACENT_DISTANCE = 1;

/** Cenas que ganham +1 de posição quando NÃO há ameaça ativa. */
export const CALM_SCENE_KINDS: readonly SceneKind[] = ['downtime', 'travel'];

/**
 * Os sinais que o motor consegue VERIFICAR hoje. Todos opcionais: o que não
 * chega não concede nem tira ajuste, e a falta de todos devolve exatamente o
 * padrão `risky`/`standard`.
 *
 * Quem preenche isto lê o `GameState` — a costura (`hooks/turnPipeline.ts`), não
 * o motor. Aqui não há acesso a estado nenhum.
 */
export interface StanceSignals {
	/** `hp` corrente do personagem que age. */
	hp?: number;
	/** `maxHp` do mesmo personagem. Sem ele não há razão e a condição não conta. */
	maxHp?: number;
	/** Maior `filled / segments` entre os relógios **visíveis** da cena. 0..1. */
	threatClockRatio?: number;
	/** Menor distância Manhattan até um hostil no grid. */
	nearestHostileDistance?: number;
	/** `SceneState.kind`. */
	sceneKind?: SceneKind;
	/** `ActionOption.intent`, emitido pelo MODELO. */
	intent?: ActionIntent;
}

/** Um ajuste concedido, com a razão. Existe para o teste falsificar UM ajuste por vez. */
export interface StanceAdjustment {
	/** Qual eixo o ajuste move. */
	axis: 'position' | 'effect';
	/** −1 (pior/menor) ou +1 (melhor/maior). */
	step: -1 | 1;
	/** A condição de §3.5 que disparou. */
	reason: 'low_hp' | 'adjacent_hostile' | 'threat_clock' | 'calm_scene' | 'escalate';
}

export interface OutcomeStance {
	position: OutcomePosition;
	effect: OutcomeEffect;
	/** Todos os ajustes concedidos, na ordem da checklist. Vazio ⇒ padrão puro. */
	adjustments: StanceAdjustment[];
}

/**
 * O maior `filled / segments` entre os relógios **visíveis**. Relógio oculto não
 * conta: §3.5 pede "algum `StoryClock` VISÍVEL está a ≥ 75% cheio", e a pressão
 * que o jogador não vê não pode piorar a posição dele sem aviso.
 *
 * Aritmética, não regra: fica aqui só para a costura não precisar dividir nada.
 */
export function maxVisibleClockRatio(clocks: readonly StoryClock[] | undefined): number {
	if (!clocks || clocks.length === 0) return 0;
	let max = 0;
	for (const clock of clocks) {
		if (clock.hidden) continue;
		if (clock.segments <= 0) continue;
		const ratio = clock.filled / clock.segments;
		if (ratio > max) max = ratio;
	}
	return max;
}

/** `true` quando algum relógio visível já passou do limiar de ameaça. */
export function hasActiveThreat(signals: StanceSignals): boolean {
	if ((signals.threatClockRatio ?? 0) >= THREAT_CLOCK_RATIO) return true;
	return signals.sceneKind === 'combat';
}

/**
 * A checklist determinística de [GUIDELINES §3.5], aplicada SÓ onde o motor
 * consegue verificar a condição.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * AS 5 CONDIÇÕES QUE ESTÃO AQUI (uma por sinal verificável)
 * ────────────────────────────────────────────────────────────────────────────
 * | # | condição de §3.5 | ajuste | sinal |
 * |---|---|---|---|
 * | P1 | `hp <= 25% maxHp` | −1 posição | `hp`/`maxHp` |
 * | P2 | cena `combat` com inimigo a distância Manhattan ≤ 1 | −1 posição | `nearestHostileDistance` + `sceneKind` |
 * | P3 | algum `StoryClock` visível ≥ 75% cheio | −1 posição | `threatClockRatio` |
 * | P8 | cena `downtime`/`travel` sem ameaça ativa | +1 posição | `sceneKind` + `threatClockRatio` |
 * | E6 | `intent === 'ESCALATE'` | +1 efeito, −1 posição | `intent` |
 *
 * E6 é a única condição de EFEITO derivável, e é por isso que ela move os dois
 * eixos: §3.5 a escreve como "+1 e −1 de posição", e `types.ts:426` descreve o
 * mesmo resultado por fora ("posição vai para `desperate`, efeito +1") — no caso
 * puro, `risky − 1 = desperate`, então as duas leituras coincidem. Com outro
 * ajuste na mesa, a soma de §3.5 é a que vale, porque é ela que é aritmética.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * AS 9 CONDIÇÕES QUE FICARAM DE FORA, E O SINAL QUE FALTA PARA CADA UMA
 * ────────────────────────────────────────────────────────────────────────────
 * Nenhuma delas foi esquecida. Cada uma exige um dado que **ninguém emite hoje**;
 * concedê-la por aproximação seria inventar o sinal, e um ajuste inventado é pior
 * que ajuste nenhum — ele move a gravidade do custo do jogador (§3.6) por um
 * motivo falso.
 *
 * | # | condição de §3.5 | ajuste | o que falta |
 * |---|---|---|---|
 * | P4 | grau anterior foi `failure_forward`/`critical_failure` | −1 pos | **Nada persiste o `ActionOutcome` do turno passado.** `GameState` não tem `lastOutcome`; o desfecho nasce em `resolveAction`, viaja no `submission` e é descartado. Falta um campo de save. |
 * | P5 | jogador tem cobertura, altura ou distância ≥ 4 do perigo | +1 pos | Duas das três pernas não existem: `GridElement` (`types.ts:680`) tem `symbol`, `name`, `description` e `position` — **sem `cover` e sem `elevation`**. Conceder o +1 só pela terceira perna transformaria uma condição de três pernas na mais fraca delas: "estar longe" viraria "estar protegido", que é justamente o que cobertura e altura existem para qualificar. |
 * | P6 | a ação usa um item adequado presente no inventário | +1 pos | `usefulItemCategories` por ação — o mesmo sinal que desliga o passo de item de S3.2 no adaptador de dificuldade. O schema de opções não o pede, e `Item` não tem categoria de uso. |
 * | P7 | a ação explora uma fraqueza ou fato já estabelecido | +1 pos | `restsOnEstablishedFact` (P7 da spec). O schema de `actionOptions` não pede o campo, e o motor não tem como decidir por conta própria o que é "fato estabelecido". |
 * | E1 | ferramenta/arma/habilidade certa para o trabalho | +1 efe | Mesmo sinal de P6 (adequação do item à ação). |
 * | E2 | ação criativa apoiada em fato estabelecido | +1 efe | Mesmo sinal de P7. |
 * | E3 | oposição em número maior, fortificada ou de escala superior | −1 efe | Escala da oposição. **Não existe no save**: `CombatantSnapshot` tem `hp`, `maxHp`, `distance` e `state`; não há `tier`, `count` nem `fortified`. |
 * | E4 | ação improvisada sem ferramenta adequada | −1 efe | Mesmo sinal de P6, na direção negativa. |
 * | E5 | alvo fora de alcance (Manhattan ≥ 4 **sem meio de alcançar**) | −1 efe | A distância é verificável; "sem meio de alcançar" não — não há modelo de alcance de arma nem de movimento. Diferente de P5, aqui a condição é uma CONJUNÇÃO: aplicar só a perna da distância produziria falso positivo em toda ação à distância legítima (um arco, um feitiço). |
 *
 * Resumo dos quatro sinais que destravariam as nove: **grau do turno anterior**
 * (P4), **adequação do item à ação** (P6, E1, E4), **fato estabelecido** (P7, E2)
 * e **escala da oposição** (E3) — mais `cover`/`elevation` no grid (P5) e um
 * modelo de alcance (E5).
 */
export function deriveStanceAdjustments(signals: StanceSignals = {}): StanceAdjustment[] {
	const adjustments: StanceAdjustment[] = [];

	// P1 — machucado é estar exposto, em qualquer cena.
	if (typeof signals.hp === 'number' && typeof signals.maxHp === 'number' && signals.maxHp > 0) {
		if (signals.hp / signals.maxHp <= LOW_HP_RATIO) {
			adjustments.push({ axis: 'position', step: -1, reason: 'low_hp' });
		}
	}

	// P2 — corpo a corpo. Só em combate: fora dele, estar perto de alguém é conversa.
	if (
		signals.sceneKind === 'combat' &&
		typeof signals.nearestHostileDistance === 'number' &&
		signals.nearestHostileDistance <= ADJACENT_DISTANCE
	) {
		adjustments.push({ axis: 'position', step: -1, reason: 'adjacent_hostile' });
	}

	// P3 — o relógio que o jogador VÊ quase cheio.
	if ((signals.threatClockRatio ?? 0) >= THREAT_CLOCK_RATIO) {
		adjustments.push({ axis: 'position', step: -1, reason: 'threat_clock' });
	}

	// P8 — descanso e estrada só valem +1 enquanto não houver ameaça ativa.
	if (signals.sceneKind !== undefined && CALM_SCENE_KINDS.includes(signals.sceneKind) && !hasActiveThreat(signals)) {
		adjustments.push({ axis: 'position', step: 1, reason: 'calm_scene' });
	}

	// E6 — o jogador aceitou trocar posição por efeito.
	if (signals.intent === 'ESCALATE') {
		adjustments.push({ axis: 'position', step: -1, reason: 'escalate' });
		adjustments.push({ axis: 'effect', step: 1, reason: 'escalate' });
	}

	return adjustments;
}

const sumSteps = (adjustments: readonly StanceAdjustment[], axis: StanceAdjustment['axis']): number =>
	adjustments.reduce((total, adjustment) => (adjustment.axis === axis ? total + adjustment.step : total), 0);

/** Os dois eixos de uma vez, com o rastro dos ajustes. Uma passada só na checklist. */
export function deriveOutcomeStance(signals: StanceSignals = {}): OutcomeStance {
	const adjustments = deriveStanceAdjustments(signals);
	const positionIndex = POSITION_ORDER.indexOf(BASE_POSITION) + sumSteps(adjustments, 'position');
	const effectIndex = EFFECT_ORDER.indexOf(BASE_EFFECT) + sumSteps(adjustments, 'effect');
	return {
		position: POSITION_ORDER[clamp(positionIndex, 0, POSITION_ORDER.length - 1)],
		effect: EFFECT_ORDER[clamp(effectIndex, 0, EFFECT_ORDER.length - 1)],
		adjustments,
	};
}

/**
 * Posição de §3.5: começa em `risky`, soma os ajustes verificáveis e clampa em
 * `[desperate, controlled]`.
 */
export function derivePosition(signals: StanceSignals = {}): OutcomePosition {
	return deriveOutcomeStance(signals).position;
}

/**
 * Efeito de §3.5: começa em `standard` e clampa em `[limited, great]`.
 *
 * O efeito NÃO é uma função da posição. O mapa 1-para-1 que existia antes
 * (`controlled→limited`, `risky→standard`, `desperate→great`) dizia que quem está
 * mais exposto move mais o mundo — o oposto de §3.6, onde `desperate` é o preço
 * mais GRAVE, não o resultado maior. Os dois eixos são independentes em §3.5, e
 * a única condição que move os dois é `ESCALATE`, que os move em sentidos
 * contrários de propósito.
 */
export function deriveEffect(signals: StanceSignals = {}): OutcomeEffect {
	return deriveOutcomeStance(signals).effect;
}
