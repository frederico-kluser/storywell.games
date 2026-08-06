/**
 * @fileoverview Resolução de ação: o MOTOR decide o desfecho, não o modelo.
 *
 * `rollFate` devolvia três rótulos — bom, ruim, neutro — e "neutro" era a maior
 * parte dos turnos: nada acontecia, e a ficção não andava. `resolveAction`
 * devolve um `ActionOutcome` com os seis graus de [GUIDELINES §3.2], mais a
 * posição e o efeito obrigatórios de [GUIDELINES §11.12.1].
 *
 * A conversão é a de [GUIDELINES §3.2], normativa e copiada literalmente:
 *
 *   critFail = round(b × 0.25)      partial = round(n × 0.45)
 *   failFwd  = b − critFail         atCost  = n − partial
 *   critSucc = round(g × 0.25)      success = g − critSucc
 *
 * O que MUDOU na ordem das faixas: `rollFate` testava ruim → bom → resto, então
 * o bom ficava colado no ruim e o resto sobrava no topo. Aqui a ordem é
 * **ruim → meio → bom**, crescente em qualidade. A distribuição marginal é
 * IDÊNTICA — `b`, `g` e `n` continuam valendo o mesmo, nenhuma calibração
 * precisa ser refeita — mas o mapeamento de um sorteio específico para um grau
 * é outro, e é por isso que três testes de `rollFate` foram reescritos no mesmo
 * commit.
 *
 * O que NÃO mora aqui: relógios. `advancedClockIds` fica indefinido de
 * propósito — quem avança relógio é o motor de sistemas (`services/game/**`),
 * que conhece o `ClockLedger` da cena. Este módulo não o conhece.
 *
 * E o que DEIXOU de morar aqui: `position` e `effect`. Eram duas constantes —
 * `risky`/`standard` em todo turno —, então `<position>` e `<effect>` chegavam
 * decorativos ao prompt do Mestre. A checklist de [GUIDELINES §3.5] agora está em
 * `services/game/scene.ts` (`deriveOutcomeStance`), com as 5 condições que o
 * estado permite verificar e as 9 que ficaram documentadas com o sinal que falta
 * para cada uma. Este arquivo virou o que já era para difficulty: adaptador.
 *
 * @module services/ai/actionResolution
 */

import { ActionOption, ActionOutcome, DifficultyRung, FateResult, OutcomeDegree, OutcomePosition } from '../../types';
import { deriveOutcomeStance, type StanceSignals } from '../game/scene';

/**
 * O que o motor sabe da ação ANTES de resolvê-la. Os campos são derivados em
 * [GUIDELINES §3.5] e chegam prontos; nenhum vem do modelo.
 */
export interface ActionResolutionContext {
	/**
	 * `DifficultyAssessment.finalRung`. O degrau 0 é Rotineiro: **não sorteia**,
	 * o resultado é `success` direto (ver `DifficultyRung` em `types.ts`).
	 */
	finalRung?: DifficultyRung;
	/**
	 * Posição IMPOSTA, que atropela a checklist. Existe para um caso só: o
	 * rebaixamento do veto de S4 (`DOWNGRADE_POSITION`, `services/game/ruling.ts`),
	 * onde `desperate` é castigo declarado e não derivação. Fora dele, deixe vazio
	 * e mande `signals`.
	 */
	position?: OutcomePosition;
	/**
	 * Os sinais de estado que a checklist de §3.5 consegue verificar. Preenchidos
	 * pela costura do turno (`capturePositionSignals`, `hooks/turnPipeline.ts`),
	 * que é quem tem o `GameState`.
	 *
	 * O que não chega não concede ajuste: `signals` vazio devolve exatamente o
	 * padrão `risky`/`standard`.
	 */
	signals?: StanceSignals;
}

/** Graus que saem limpos: nada é cobrado do jogador. */
const CLEAN_DEGREES: ReadonlySet<OutcomeDegree> = new Set<OutcomeDegree>(['critical_success', 'success']);

/**
 * O preço, quando há. Prefere o gasto que o modelo já nomeou (`costs`) e cai
 * para a dica de risco (`badHint`) quando ele não nomeou nada.
 */
const costFor = (option: ActionOption): string | undefined => {
	const declared = option.costs?.trim();
	if (declared) return declared;
	const hinted = option.badHint?.trim();
	return hinted || undefined;
};

/** As seis faixas, em ordem crescente de qualidade sobre o mesmo sorteio. */
export interface OutcomeBands {
	criticalFailure: number;
	failureForward: number;
	partial: number;
	successAtCost: number;
	success: number;
	criticalSuccess: number;
}

/**
 * A conversão normativa de [GUIDELINES §3.2]. Determinística, monotônica, e
 * preserva as probabilidades já calibradas: `b`, `g` e `n` continuam valendo
 * exatamente o mesmo, só deixam de colapsar em três rótulos.
 *
 * Cada extremo é um QUARTO da sua banda; os outros três quartos são o fracasso
 * que anda (`failure_forward`) e o sucesso limpo (`success`). O miolo inteiro —
 * 42% a 70% dos turnos, por desenho da escada de S3.2 — vira `partial` +
 * `success_at_cost`, que antes era o vazio chamado de "neutral".
 */
export const deriveBands = (badChance: number, goodChance: number): OutcomeBands => {
	const b = Math.max(0, badChance);
	const g = Math.max(0, goodChance);
	const n = Math.max(0, 100 - b - g);

	const criticalFailure = Math.round(b * 0.25);
	const partial = Math.round(n * 0.45);
	const criticalSuccess = Math.round(g * 0.25);

	return {
		criticalFailure,
		failureForward: b - criticalFailure,
		partial,
		successAtCost: n - partial,
		success: g - criticalSuccess,
		criticalSuccess,
	};
};

/** O grau em que um sorteio cai, pelas faixas de [GUIDELINES §3.2]. */
export const degreeForRoll = (roll: number, badChance: number, goodChance: number): OutcomeDegree => {
	const bands = deriveBands(badChance, goodChance);

	let edge = bands.criticalFailure;
	if (roll < edge) return 'critical_failure';

	edge += bands.failureForward;
	if (roll < edge) return 'failure_forward';

	edge += bands.partial;
	if (roll < edge) return 'partial';

	edge += bands.successAtCost;
	if (roll < edge) return 'success_at_cost';

	edge += bands.success;
	if (roll < edge) return 'success';

	return 'critical_success';
};

/**
 * Resolve uma ação em `ActionOutcome`.
 *
 * Sorteia **no máximo uma vez**: no degrau 0 (Rotineiro) não há sorteio nenhum.
 *
 * `position` e `effect` deixaram de ser constantes. Quem os decide é
 * `deriveOutcomeStance` (`services/game/scene.ts`), com a checklist de
 * [GUIDELINES §3.5] — este módulo só junta os sinais e repassa. O `intent` da
 * opção é lido daqui porque ele já vem do modelo em toda opção gerada
 * (`services/ai/turn.ts`), então a condição `ESCALATE` funciona sem que o
 * chamador precise saber de nada.
 *
 * @param option - A opção escolhida, com as duas chances já derivadas pelo motor.
 * @param context - Degrau final, sinais de §3.5 e a posição imposta de S4.
 * @returns O desfecho, com `position` e `effect` sempre preenchidos.
 */
export const resolveAction = (option: ActionOption, context: ActionResolutionContext = {}): ActionOutcome => {
	const stance = deriveOutcomeStance({ ...context.signals, intent: context.signals?.intent ?? option.intent });
	const position = context.position ?? stance.position;
	const effect = stance.effect;
	const finalRung = context.finalRung ?? option.difficulty?.finalRung;

	// Degrau 0 é Rotineiro: o personagem simplesmente consegue. Sem sorteio.
	if (finalRung === 0) {
		return { degree: 'success', position, effect };
	}

	const roll = Math.random() * 100;
	const degree = degreeForRoll(roll, option.badChance, option.goodChance);

	return {
		degree,
		...(CLEAN_DEGREES.has(degree) ? {} : { cost: costFor(option) }),
		position,
		effect,
	};
};

/**
 * Adaptador para a fronteira que esta onda NÃO pode tocar.
 *
 * `GameMasterPromptParams.fateResult` (`services/ai/prompts/gameMaster.prompt.ts`)
 * e `useGameEngine.handleSendMessage` ainda falam `FateResult`, e os dois estão
 * fora do escopo desta onda. A tradução é exata, não aproximada: o prompt já
 * lia `'good'` como CRITICAL SUCCESS e `'bad'` como CRITICAL FAILURE (ver as
 * regras de resolução no fim de `gameMaster.prompt.ts`), então os dois graus
 * críticos são os únicos que viram evento e todo o resto é `'neutral'` — que no
 * prompt significa "resolva normalmente".
 *
 * Apagar isto é trabalho de `onda3-turn-engine`, junto com o campo do prompt.
 *
 * @param option - A opção que gerou o desfecho (fonte das duas dicas).
 * @param outcome - O desfecho resolvido.
 * @returns O `FateResult` equivalente para o prompt do Mestre.
 */
export const toFateResult = (option: ActionOption, outcome: ActionOutcome): FateResult => {
	if (outcome.degree === 'critical_success') {
		return { type: 'good', hint: option.goodHint };
	}
	if (outcome.degree === 'critical_failure') {
		return { type: 'bad', hint: option.badHint };
	}
	return { type: 'neutral' };
};
