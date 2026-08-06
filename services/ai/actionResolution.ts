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
 * @module services/ai/actionResolution
 */

import {
	ActionOption,
	ActionOutcome,
	DifficultyRung,
	FateResult,
	OutcomeDegree,
	OutcomeEffect,
	OutcomePosition,
} from '../../types';

/**
 * O que o motor sabe da ação ANTES de resolvê-la. Os dois campos são derivados
 * em [GUIDELINES §3.5] e chegam prontos; nenhum vem do modelo.
 */
export interface ActionResolutionContext {
	/**
	 * `DifficultyAssessment.finalRung`. O degrau 0 é Rotineiro: **não sorteia**,
	 * o resultado é `success` direto (ver `DifficultyRung` em `types.ts`).
	 */
	finalRung?: DifficultyRung;
	/** Quão exposto o personagem está. Decide a gravidade do meio-termo. */
	position?: OutcomePosition;
}

/**
 * O ponto de partida de [GUIDELINES §3.5], que é o padrão de *Blades in the
 * Dark*. Quem chama sem `position` fica nele.
 *
 * >>> PENDÊNCIA REGISTRADA: a checklist de §3.5 não foi implementada. <<<
 *
 * Ela NÃO cabe aqui. `services/game/**` — o motor puro e canônico — não tem
 * `derivePosition` nem `deriveEffect`: `ruling.ts` só expõe `DOWNGRADE_POSITION`,
 * o rebaixamento do veto de S4. Escrever a checklist neste arquivo recriaria
 * exatamente a duplicação de regra que `services/ai/difficulty.ts` acabou de
 * perder ao virar adaptador do motor.
 *
 * E ela ainda não é derivável por inteiro. Das oito condições de posição e seis
 * de efeito, faltam sinais que ninguém emite hoje:
 *
 * - **grau do turno anterior** (−1 depois de `failure_forward`/`critical_failure`):
 *   nada persiste o `ActionOutcome` do turno passado.
 * - **item adequado À ESTA ação** (+1) e **ação improvisada** (−1): dependem do
 *   mesmo `usefulItemCategories` que o modelo não devolve — é por isso que o
 *   passo de item de S3.2 também está desligado no adaptador.
 * - **explora fato estabelecido** (+1): é o `restsOnEstablishedFact` de P7, que o
 *   schema de opções não pede.
 * - **oposição maior, fortificada ou de escala superior** (−1): não existe no save.
 *
 * O que JÁ dá para derivar hoje — hp ≤ 25%, relógio visível ≥ 75%, distância
 * Manhattan em cena de combate, `kind` de cena, e `intent === 'ESCALATE'` — é
 * material para um `derivePosition` em `services/game/`, com a mesma disciplina
 * de "só concede o ajuste que consegue verificar". Enquanto ele não existe, a
 * posição fixa é honesta: `risky`/`standard` é o padrão declarado da regra, não
 * um chute.
 */
const DEFAULT_POSITION: OutcomePosition = 'risky';

/**
 * Posição → efeito, um para um: quanto mais exposto o personagem, mais o mundo
 * se move quando ele acerta. Conversão direta, sem sorteio ([GUIDELINES §3.5]).
 */
const EFFECT_BY_POSITION: Record<OutcomePosition, OutcomeEffect> = {
	controlled: 'limited',
	risky: 'standard',
	desperate: 'great',
};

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
 * @param option - A opção escolhida, com as duas chances já derivadas pelo motor.
 * @param context - Degrau final e posição, de [GUIDELINES §3.5].
 * @returns O desfecho, com `position` e `effect` sempre preenchidos.
 */
export const resolveAction = (option: ActionOption, context: ActionResolutionContext = {}): ActionOutcome => {
	const position = context.position ?? DEFAULT_POSITION;
	const effect = EFFECT_BY_POSITION[position];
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
