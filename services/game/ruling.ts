/**
 * @fileoverview S4 — veto do Mestre a ação livre. MOTOR PURO.
 *
 * Um veredito ANTES da resolução, e só para ação DIGITADA: opções geradas nunca
 * são vetadas, porque já foram validadas na geração.
 *
 * **A regra dura: recusa NÃO consome turno nem orçamento.** Falha é tentar e não
 * conseguir (tem custo, gasta o turno); veto é nem chegar a tentar (não tem custo,
 * não gasta nada). É por isso que `refusalTurnEffect()` existe como objeto: quem
 * conduz o turno obedece a ele em vez de reimplementar a regra em cada ramo.
 *
 * A economia é medida e nomeada: **−4 chamadas** — `classifyAndProcessPlayerInput`,
 * o Mestre, `heavyContext` e o grid. São 4 e não 3 porque o veredito nasce em
 * `analyzeCustomAction`, que roda ANTES de `onSendMessage` e portanto antes da
 * classificação.
 *
 * E o veto tem teto: um Mestre que veta demais mata a agência tanto quanto um que
 * nunca veta. `translate` vem antes de `refuse`; 2 recusas por cena; nunca duas
 * seguidas; a mesma categoria 1 a cada 5 turnos; `breaks_tone` 1 a cada 20.
 */

import type {
	ActionRuling,
	ActionVerdict,
	DifficultyRung,
	OutcomePosition,
	RefusalLedger,
	RefusalReason,
} from '../../types';

// ============================================================================
// Constantes
// ============================================================================

/** Teto de recusas por cena. */
export const MAX_SCENE_REFUSALS = 2;

/** A mesma categoria não volta antes disto. */
export const SAME_REASON_COOLDOWN_TURNS = 5;

/** `breaks_tone` é a mais restrita: é a que mais arrisca virar "não gostei da ideia". */
export const BREAKS_TONE_COOLDOWN_TURNS = 20;

/** Rebaixamento sem `translatedAs`: temeridade é uma cena legítima; parede não é. */
export const DOWNGRADE_RUNG: DifficultyRung = 6;
export const DOWNGRADE_POSITION: OutcomePosition = 'desperate';

/** As 5 categorias legítimas. Exaustivas. */
export const REFUSAL_REASONS: readonly RefusalReason[] = [
	'not_in_world',
	'character_cannot',
	'contradicts_fact',
	'off_stage',
	'breaks_tone',
];

/**
 * As 4 chamadas que uma recusa poupa, nomeadas. `generateActionOptions` NÃO entra:
 * as opções na tela foram geradas no início do turno e continuam válidas, porque
 * o turno não avançou.
 */
export const REFUSAL_SKIPPED_CALLS: readonly string[] = [
	'classifyAndProcessPlayerInput',
	'generateGameTurn',
	'updateHeavyContext',
	'updateGridPositions',
];

// ============================================================================
// O efeito de cada veredito sobre o turno
// ============================================================================

/**
 * O que um veredito autoriza o motor de turno a consumir. Um objeto em vez de
 * uma regra espalhada: a linha "recusa não consome nada" precisa ser verificável
 * num lugar só (T4.1).
 */
export interface VerdictTurnEffect {
	advancesTurn: boolean;
	spendsSceneBudget: boolean;
	advancesClocks: boolean;
	spendsPatience: boolean;
	rollsFate: boolean;
	persistsMessage: boolean;
	/** Chamadas de LLM puladas por causa deste veredito. */
	skippedCalls: readonly string[];
}

const CONSUMING_EFFECT: VerdictTurnEffect = {
	advancesTurn: true,
	spendsSceneBudget: true,
	advancesClocks: true,
	spendsPatience: true,
	rollsFate: true,
	persistsMessage: true,
	skippedCalls: [],
};

const REFUSAL_EFFECT: VerdictTurnEffect = {
	advancesTurn: false,
	spendsSceneBudget: false,
	advancesClocks: false,
	spendsPatience: false,
	rollsFate: false,
	// A fala do mundo é `MessageType.SYSTEM` com `ephemeral: true` e NÃO é gravada:
	// tentativa recusada não aconteceu, e não pode poluir contexto nem `pageNumber`.
	persistsMessage: false,
	skippedCalls: REFUSAL_SKIPPED_CALLS,
};

/** O efeito de uma recusa: nada é consumido, 4 chamadas são poupadas. */
export function refusalTurnEffect(): VerdictTurnEffect {
	return { ...REFUSAL_EFFECT, skippedCalls: [...REFUSAL_SKIPPED_CALLS] };
}

/** `allow` e `translate` consomem o turno normalmente; `refuse` não consome nada. */
export function verdictTurnEffect(verdict: ActionVerdict): VerdictTurnEffect {
	return verdict === 'refuse' ? refusalTurnEffect() : { ...CONSUMING_EFFECT, skippedCalls: [] };
}

// ============================================================================
// O livro-caixa do veto
// ============================================================================

/** Ledger zerado. `lastRefusalTurn: -1` nunca casa com um turno real. */
export function createRefusalLedger(): RefusalLedger {
	return { sceneRefusals: 0, lastRefusalTurn: -1, reasonLastUsedTurn: {} };
}

/**
 * Ao abrir cena nova: zera `sceneRefusals`, mas **não** `reasonLastUsedTurn` — o
 * intervalo por categoria é da campanha, não da cena, senão bastaria trocar de
 * sala para repetir a mesma recusa.
 */
export function resetSceneRefusals(ledger: RefusalLedger): RefusalLedger {
	return { ...ledger, sceneRefusals: 0, reasonLastUsedTurn: { ...ledger.reasonLastUsedTurn } };
}

export type RefusalBlockReason =
	'scene_cap' | 'consecutive' | 'reason_cooldown' | 'breaks_tone_cooldown' | 'missing_side_door' | 'missing_in_fiction';

export interface RefusalBudgetCheck {
	allowed: boolean;
	blockedBy?: RefusalBlockReason;
}

/**
 * Os três freios de S4.2, na ordem em que reprovam. Não olha `sideDoor` — isso é
 * validade da recusa, não orçamento (`checkRefusalShape`).
 */
export function checkRefusalBudget(params: {
	ledger: RefusalLedger;
	turnCount: number;
	reason?: RefusalReason;
	/** A entrada anterior foi recusada? Padrão: derivado de `lastRefusalTurn`. */
	previousInputRefused?: boolean;
}): RefusalBudgetCheck {
	const { ledger, turnCount, reason } = params;

	if (ledger.sceneRefusals >= MAX_SCENE_REFUSALS) return { allowed: false, blockedBy: 'scene_cap' };

	// Recusa NÃO incrementa `turnCount` — logo, se a última recusa foi no turno
	// corrente, a entrada anterior foi ela. Duas seguidas são proibidas.
	const consecutive = params.previousInputRefused ?? ledger.lastRefusalTurn === turnCount;
	if (consecutive) return { allowed: false, blockedBy: 'consecutive' };

	if (reason) {
		const lastUsed = ledger.reasonLastUsedTurn[reason];
		const cooldown = reason === 'breaks_tone' ? BREAKS_TONE_COOLDOWN_TURNS : SAME_REASON_COOLDOWN_TURNS;
		if (lastUsed !== undefined && turnCount - lastUsed < cooldown) {
			return {
				allowed: false,
				blockedBy: reason === 'breaks_tone' ? 'breaks_tone_cooldown' : 'reason_cooldown',
			};
		}
	}

	return { allowed: true };
}

/**
 * Uma recusa precisa de porta lateral e de fala do mundo. **Beco sem saída é bug,
 * não decisão de design** — sem `sideDoor` o motor rebaixa a recusa.
 */
export function checkRefusalShape(ruling: ActionRuling): RefusalBudgetCheck {
	if (!ruling.sideDoor || !ruling.sideDoor.trim()) return { allowed: false, blockedBy: 'missing_side_door' };
	if (!ruling.inFiction || !ruling.inFiction.trim()) return { allowed: false, blockedBy: 'missing_in_fiction' };
	return { allowed: true };
}

// ============================================================================
// O veredito aplicado
// ============================================================================

export interface OverflowLabels {
	inFiction: string;
	sideDoor: string;
}

/**
 * Texto do motor para o `rung 7` — o degrau que não existe. Só é usado quando o
 * modelo devolveu um degrau impossível **sem** ter escrito a recusa.
 */
export const DEFAULT_OVERFLOW_LABELS: OverflowLabels = {
	inFiction: 'Nada neste mundo responde a isso.',
	sideDoor: 'tente com o que existe aqui',
};

export interface EvaluateRulingInput {
	ruling?: ActionRuling;
	ledger?: RefusalLedger;
	turnCount: number;
	/** Texto digitado pelo jogador. */
	input?: string;
	/** O modelo devolveu `rung >= 7`: não é dificuldade, é veto (S3.2, T3.5). */
	rungOverflow?: boolean;
	previousInputRefused?: boolean;
	labels?: Partial<OverflowLabels>;
}

export interface EvaluateRulingResult {
	/** O veredito FINAL, depois dos freios. */
	ruling: ActionRuling;
	verdict: ActionVerdict;
	/** O que o turno pode consumir. Em `refuse`, nada. */
	effect: VerdictTurnEffect;
	ledger: RefusalLedger;
	/** A ação que de fato executa: `translatedAs` em `translate`, o texto original nos demais. */
	effectiveInput?: string;
	/** Houve rebaixamento? Que veredito foi pedido e por quê. */
	downgradedFrom?: ActionVerdict;
	downgradeReason?: RefusalBlockReason;
	/** Rebaixamento sem `translatedAs`: `allow` @ Heroico, posição `desperate`. */
	forcedRung?: DifficultyRung;
	forcedPosition?: OutcomePosition;
}

function applyRefusal(ledger: RefusalLedger, turnCount: number, reason?: RefusalReason): RefusalLedger {
	const reasonLastUsedTurn = { ...ledger.reasonLastUsedTurn };
	if (reason) reasonLastUsedTurn[reason] = turnCount;
	return {
		sceneRefusals: ledger.sceneRefusals + 1,
		lastRefusalTurn: turnCount,
		reasonLastUsedTurn,
	};
}

function downgrade(
	input: EvaluateRulingInput,
	ruling: ActionRuling,
	ledger: RefusalLedger,
	blockedBy: RefusalBlockReason
): EvaluateRulingResult {
	if (ruling.translatedAs && ruling.translatedAs.trim()) {
		const translated: ActionRuling = { ...ruling, verdict: 'translate' };
		return {
			ruling: translated,
			verdict: 'translate',
			effect: verdictTurnEffect('translate'),
			ledger,
			effectiveInput: ruling.translatedAs,
			downgradedFrom: 'refuse',
			downgradeReason: blockedBy,
		};
	}
	const allowed: ActionRuling = { ...ruling, verdict: 'allow' };
	return {
		ruling: allowed,
		verdict: 'allow',
		effect: verdictTurnEffect('allow'),
		ledger,
		effectiveInput: input.input,
		downgradedFrom: 'refuse',
		downgradeReason: blockedBy,
		forcedRung: DOWNGRADE_RUNG,
		forcedPosition: DOWNGRADE_POSITION,
	};
}

/**
 * Aplica o veredito do modelo contra a regra dura e os três freios.
 *
 * Ordem, igual à de S4.4:
 * 1. `translate` sem `translatedAs` vira `allow` (a preferência obrigatória não
 *    pode virar uma tradução vazia);
 * 2. `rung >= 7` força `refuse` — não é difícil, é impossível;
 * 3. recusa sem `sideDoor`/`inFiction` é rebaixada — beco sem saída é bug;
 * 4. o orçamento decide: 2 por cena, nunca duas seguidas, 1 por categoria a cada
 *    5 turnos (20 para `breaks_tone`);
 * 5. sobrevivendo a tudo, a recusa é aplicada e **nada é consumido**.
 */
export function evaluateRuling(input: EvaluateRulingInput): EvaluateRulingResult {
	const ledger = input.ledger ?? createRefusalLedger();
	const labels = { ...DEFAULT_OVERFLOW_LABELS, ...input.labels };
	const source: ActionRuling = input.ruling ?? { verdict: 'allow' };

	let ruling: ActionRuling = { ...source };

	if (ruling.verdict === 'translate' && !(ruling.translatedAs && ruling.translatedAs.trim())) {
		ruling = { ...ruling, verdict: 'allow' };
	}

	if (input.rungOverflow && ruling.verdict !== 'refuse') {
		// O degrau 7 não existe: o motor escreve a recusa que o modelo não escreveu.
		ruling = {
			...ruling,
			verdict: 'refuse',
			reason: ruling.reason ?? 'not_in_world',
			inFiction: ruling.inFiction ?? labels.inFiction,
			sideDoor: ruling.sideDoor ?? labels.sideDoor,
		};
	}

	if (ruling.verdict !== 'refuse') {
		const verdict = ruling.verdict;
		return {
			ruling,
			verdict,
			effect: verdictTurnEffect(verdict),
			ledger,
			effectiveInput: verdict === 'translate' ? ruling.translatedAs : input.input,
		};
	}

	const shape = checkRefusalShape(ruling);
	if (!shape.allowed) return downgrade(input, ruling, ledger, shape.blockedBy ?? 'missing_side_door');

	const budget = checkRefusalBudget({
		ledger,
		turnCount: input.turnCount,
		reason: ruling.reason,
		previousInputRefused: input.previousInputRefused,
	});
	if (!budget.allowed) return downgrade(input, ruling, ledger, budget.blockedBy ?? 'scene_cap');

	return {
		ruling,
		verdict: 'refuse',
		effect: refusalTurnEffect(),
		ledger: applyRefusal(ledger, input.turnCount, ruling.reason),
		// O texto do jogador PERMANECE na caixa de entrada: é a prova visual de que
		// nada foi consumido. Por isso não há `effectiveInput` numa recusa.
	};
}

/**
 * O teste de uma linha que separa recusa de falha, em forma de função:
 * **se o personagem pode tentar e ser visto tentando, não é recusa — é degrau.**
 */
export function isRefusalLegitimate(params: { canBeSeenTrying: boolean }): boolean {
	return !params.canBeSeenTrying;
}
