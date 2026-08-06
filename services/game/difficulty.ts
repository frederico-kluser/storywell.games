/**
 * @fileoverview S3 — dificuldade de ação. MOTOR PURO.
 *
 * Divisão de poderes (spec S3.2): **o MODELO nomeia o degrau** (`rung`, `reason`,
 * `statKey`); **o MOTOR deriva tudo o mais** — `modifiers`, `finalRung`,
 * `goodChance` e `badChance`. Depois da etapa 1 o modelo nunca mais toca em número.
 *
 * Três regras que não podem ser afrouxadas:
 *
 * 1. **A tabela de passos de S3.2 é a lista COMPLETA.** Nenhum outro sistema
 *    concede um passo por fora dela. Os portões de S6 que falam em "aliado ajuda
 *    de graça" e "obediência sob ameaça" são **permissão** para o gerador propor a
 *    opção — o `−1` é a linha correspondente desta tabela, aplicada UMA vez.
 * 2. **`escalation` NÃO é passo de dificuldade.** S2 já paga a pressão de combate
 *    nas chances (`goodChance +10 / badChance +5` no mesmo `escalation 3`), e
 *    somar um degrau em cima contaria duas vezes: daria good 30 / bad 15 onde S2
 *    sozinha dá 25/25, invertendo a assimetria que S2 existe para criar. Por isso
 *    `DifficultyModifierSource` não tem `'escalation'`.
 * 3. **Tetos do Cypher**: facilitações ≤ 2, dificultações ≤ 2, líquido em [−2, +2].
 *
 * Acima do degrau 6 não existe "muito difícil": existe impossível, e isso é veto
 * (S4). Um `rung 7` devolvido pelo modelo vira `verdict: 'refuse'`.
 */

import type {
	Bond,
	CharacterStats,
	DifficultyAssessment,
	DifficultyModifier,
	DifficultyRung,
	Item,
	ItemCategory,
	LegacyInventory,
	OutcomeDegree,
	StoryClock,
} from '../../types';
import { bondKey, fearRank, fearBand, trustBand, trustRank } from './bonds';
import { clamp, limitWords, normalizeKey } from './math';

// ============================================================================
// A escada
// ============================================================================

export interface RungChances {
	badChance: number;
	goodChance: number;
	/** `100 − bad − good`. O miolo grande é proposital. */
	neutral: number;
}

/**
 * Os 7 degraus, condensados da escala 1-10 do Cypher System.
 * `rung 0` (Rotineiro) **não sorteia**: a ação acontece, com grau `success`.
 */
export const RUNG_TABLE: Readonly<Record<DifficultyRung, RungChances>> = {
	0: { badChance: 0, goodChance: 0, neutral: 100 },
	1: { badChance: 5, goodChance: 25, neutral: 70 },
	2: { badChance: 10, goodChance: 20, neutral: 70 },
	3: { badChance: 20, goodChance: 15, neutral: 65 },
	4: { badChance: 30, goodChance: 12, neutral: 58 },
	5: { badChance: 40, goodChance: 10, neutral: 50 },
	6: { badChance: 50, goodChance: 8, neutral: 42 },
};

/** Nome de cada degrau, para a UI e para o prompt. */
export const RUNG_NAMES: Readonly<Record<DifficultyRung, { pt: string; en: string }>> = {
	0: { pt: 'Rotineiro', en: 'Routine' },
	1: { pt: 'Simples', en: 'Simple' },
	2: { pt: 'Padrão', en: 'Standard' },
	3: { pt: 'Exigente', en: 'Demanding' },
	4: { pt: 'Difícil', en: 'Difficult' },
	5: { pt: 'Formidável', en: 'Formidable' },
	6: { pt: 'Heroico', en: 'Heroic' },
};

export const MAX_RUNG: DifficultyRung = 6;

/** Teto do Cypher: nem facilitação nem dificultação passam de 2 passos. */
export const MAX_EASING_STEPS = 2;
export const MAX_HINDERING_STEPS = 2;

/** `statKey` a partir daqui facilita; até aqui, dificulta. */
export const STAT_EASE_AT = 60;
export const STAT_HINDER_AT = 25;

/** Distância Manhattan a partir da qual o alvo está longe demais. */
export const FAR_DISTANCE = 4;

/** `hp` neste percentual (ou abaixo) dificulta. */
export const WOUNDED_RATIO = 0.25;

/** Relógio visível neste percentual (ou acima) dificulta. */
export const CLOCK_PRESSURE_RATIO = 0.75;

// ============================================================================
// Degrau cru do modelo
// ============================================================================

export interface NormalizedRung {
	rung: DifficultyRung;
	/**
	 * O modelo devolveu 7 ou mais. **Não existe degrau 7**: isso é veto (S4).
	 * O degrau fica em 6 para o caso de o veto ser rebaixado pelo orçamento de
	 * recusas — "temeridade é uma cena legítima; parede não é".
	 */
	overflow: boolean;
}

/** Sanitiza o inteiro que o modelo mandou. Lixo vira `rung 2` (Padrão). */
export function normalizeRung(raw: unknown): NormalizedRung {
	const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 2;
	if (value >= 7) return { rung: MAX_RUNG, overflow: true };
	return { rung: clamp(value, 0, MAX_RUNG) as DifficultyRung, overflow: false };
}

// ============================================================================
// Os passos — a tabela COMPLETA de S3.2
// ============================================================================

export interface DifficultyLabels {
	item: (itemName: string) => string;
	statHigh: (statKey: string) => string;
	statLow: (statKey: string) => string;
	fiction: string;
	ally: string;
	fear: string;
	range: string;
	wounded: string;
	clock: string;
	distrust: string;
}

export const DEFAULT_DIFFICULTY_LABELS: DifficultyLabels = {
	item: (itemName) => limitWords(itemName, 3),
	statHigh: (statKey) => limitWords(statKey, 3),
	statLow: (statKey) => limitWords(statKey, 3),
	fiction: 'fato estabelecido',
	ally: 'aliado no palco',
	fear: 'alvo com medo',
	range: 'longe demais',
	wounded: 'ferido',
	clock: 'tempo curto',
	distrust: 'ele desconfia',
};

export interface DifficultyContext {
	/** Atributo que o MODELO nomeou. Busca tolerante; ausência não é erro. */
	statKey?: string;
	playerStats?: CharacterStats;
	inventory?: Item[] | LegacyInventory;
	/** Categorias de item que servem A ESTA ação. Vazio ⇒ nenhum passo de item. */
	usefulItemCategories?: readonly ItemCategory[];
	/** A ação se apoia em fato já estabelecido na ficção. [GUIDELINES P7] */
	restsOnEstablishedFact?: boolean;
	/** Aliados no palco que poderiam plausivelmente ajudar nesta ação. */
	allyIdsOnStage?: readonly string[];
	/** Grafo de S6, para ler as faixas do aliado e do alvo. */
	bonds?: Record<string, Bond>;
	/** Por quem os NPCs sentem: o personagem do jogador. */
	subjectId?: string;
	/** A ação é uma ameaça contra `targetId`. */
	isThreat?: boolean;
	targetId?: string;
	/** Distância Manhattan até o alvo. */
	targetDistance?: number;
	/** Existe meio de alcançar o alvo (arma de alcance, montaria, corda…). */
	canReachTarget?: boolean;
	playerHp?: number;
	playerMaxHp?: number;
	/** Relógios da cena. Só os VISÍVEIS pressionam. */
	clocks?: readonly StoryClock[];
	/** A ação depende de o alvo acreditar no jogador. */
	dependsOnTargetBelief?: boolean;
	labels?: Partial<DifficultyLabels>;
}

function inventoryItems(inventory?: Item[] | LegacyInventory): Item[] {
	if (!Array.isArray(inventory)) return [];
	return inventory.filter((entry): entry is Item => typeof entry === 'object' && entry !== null);
}

/** Busca tolerante na ficha: sem diferenciar maiúsculas nem acentos. */
export function findStatValue(stats: CharacterStats | undefined, statKey: string | undefined): number | undefined {
	if (!stats || !statKey) return undefined;
	const wanted = normalizeKey(statKey);
	if (!wanted) return undefined;
	for (const key of Object.keys(stats)) {
		if (normalizeKey(key) === wanted) {
			const value = stats[key];
			return typeof value === 'number' ? value : undefined;
		}
	}
	return undefined;
}

function bondOf(context: DifficultyContext, npcId: string | undefined): Bond | undefined {
	if (!npcId || !context.bonds || !context.subjectId) return undefined;
	return context.bonds[bondKey(npcId, context.subjectId)];
}

/**
 * Coleta os passos a partir do estado. **Esta é a lista completa**: dez linhas,
 * nem uma a mais. `escalation` não está aqui de propósito (ver o cabeçalho).
 *
 * A ordem de detecção é a ordem da tabela de S3.2 e importa: quando há mais
 * facilitações do que o teto permite, as primeiras são as que valem.
 */
export function collectDifficultyModifiers(context: DifficultyContext): DifficultyModifier[] {
	const labels = { ...DEFAULT_DIFFICULTY_LABELS, ...context.labels };
	const modifiers: DifficultyModifier[] = [];

	// −1 — item do inventário cuja categoria serve à ação
	const categories = context.usefulItemCategories ?? [];
	if (categories.length > 0) {
		const useful = inventoryItems(context.inventory).find(
			(item) => item.category !== undefined && categories.includes(item.category)
		);
		if (useful) modifiers.push({ label: labels.item(useful.name), steps: -1, source: 'item' });
	}

	// −1 / +1 — atributo da ficha
	const statValue = findStatValue(context.playerStats, context.statKey);
	if (statValue !== undefined && context.statKey) {
		if (statValue >= STAT_EASE_AT) {
			modifiers.push({ label: labels.statHigh(context.statKey), steps: -1, source: 'stat' });
		} else if (statValue <= STAT_HINDER_AT) {
			modifiers.push({ label: labels.statLow(context.statKey), steps: 1, source: 'stat' });
		}
	}

	// −1 — a ação se apoia em fato já estabelecido
	if (context.restsOnEstablishedFact) {
		modifiers.push({ label: labels.fiction, steps: -1, source: 'fiction' });
	}

	// −1 — aliado no palco com affection >= warm que pode ajudar
	const hasWarmAlly = (context.allyIdsOnStage ?? []).some((allyId) => {
		const bond = bondOf(context, allyId);
		return bond !== undefined && bond.affection >= 8;
	});
	if (hasWarmAlly) modifiers.push({ label: labels.ally, steps: -1, source: 'ally' });

	// −1 — alvo com fear >= afraid e a ação é uma ameaça.
	// Cada uso cobra `+5 fear / −8 affection` (S6): use `threatObedienceDelta`.
	const targetBond = bondOf(context, context.targetId);
	if (context.isThreat && targetBond && fearRank(fearBand(targetBond.fear)) >= fearRank('afraid')) {
		modifiers.push({ label: labels.fear, steps: -1, source: 'trust' });
	}

	// +1 — alvo a distância >= 4 sem meio de alcançar
	if ((context.targetDistance ?? 0) >= FAR_DISTANCE && !context.canReachTarget) {
		modifiers.push({ label: labels.range, steps: 1, source: 'range' });
	}

	// +1 — ferido
	if (
		context.playerHp !== undefined &&
		context.playerMaxHp !== undefined &&
		context.playerMaxHp > 0 &&
		context.playerHp <= context.playerMaxHp * WOUNDED_RATIO
	) {
		modifiers.push({ label: labels.wounded, steps: 1, source: 'health' });
	}

	// +1 — relógio VISÍVEL a 75% ou mais
	const pressured = (context.clocks ?? []).some(
		(clock) => !clock.hidden && clock.segments > 0 && clock.filled / clock.segments >= CLOCK_PRESSURE_RATIO
	);
	if (pressured) modifiers.push({ label: labels.clock, steps: 1, source: 'clock' });

	// +1 — alvo com trust <= suspicious e a ação depende de ele acreditar
	if (
		context.dependsOnTargetBelief &&
		targetBond &&
		trustRank(trustBand(targetBond.trust)) <= trustRank('suspicious')
	) {
		modifiers.push({ label: labels.distrust, steps: 1, source: 'trust' });
	}

	return modifiers;
}

export interface CappedModifiers {
	/** Só os que de fato contaram. `sum(steps) === net`, sempre. */
	modifiers: DifficultyModifier[];
	/** Descartados pelo teto do Cypher. Nunca chegam à UI: não foram aplicados. */
	dropped: DifficultyModifier[];
	net: number;
}

/**
 * Aplica os tetos do Cypher: *"Assets can never ease a task by more than two
 * steps — any more than two steps from assets don't count"*.
 *
 * O que passa do teto é **removido da lista**, não só do somatório: a UI promete
 * mostrar "os ajustes que o motor de fato aplicou", e uma etiqueta que não mexeu
 * em nada seria mentira. O invariante `soma(modifiers) === net` é testado.
 */
export function capModifiers(modifiers: readonly DifficultyModifier[]): CappedModifiers {
	const kept: DifficultyModifier[] = [];
	const dropped: DifficultyModifier[] = [];
	let eases = 0;
	let hindrances = 0;

	for (const modifier of modifiers) {
		if (modifier.steps < 0) {
			if (eases >= MAX_EASING_STEPS) {
				dropped.push(modifier);
				continue;
			}
			eases += 1;
			kept.push(modifier);
		} else {
			if (hindrances >= MAX_HINDERING_STEPS) {
				dropped.push(modifier);
				continue;
			}
			hindrances += 1;
			kept.push(modifier);
		}
	}

	return { modifiers: kept, dropped, net: clamp(hindrances - eases, -2, 2) };
}

// ============================================================================
// A avaliação completa
// ============================================================================

export interface DeriveDifficultyInput {
	/** Do MODELO. */
	rung: unknown;
	/** Do MODELO. ≤ 12 palavras, nomeando o obstáculo real. */
	reason?: string;
	/** Do MODELO. */
	statKey?: string;
	context?: DifficultyContext;
}

export interface DeriveDifficultyResult {
	assessment: DifficultyAssessment;
	/** `true` quando o modelo devolveu `rung >= 7` ⇒ vira `verdict: 'refuse'` (S4). */
	rungOverflow: boolean;
	/** Passos detectados mas barrados pelo teto do Cypher. */
	droppedModifiers: DifficultyModifier[];
	/** `finalRung === 0`: a ação simplesmente acontece, sem sorteio. */
	automatic: boolean;
}

/**
 * A etapa 2 inteira: coleta os passos, clampa em [−2, +2], deriva `finalRung` e
 * grava `goodChance`/`badChance` a partir da tabela.
 *
 * O `statKey` do contexto é o do modelo; se ele nomear um atributo que a ficha não
 * tem, **não há ajuste e não há erro** — a ficha é um saco de chaves ad-hoc.
 */
export function deriveDifficulty(input: DeriveDifficultyInput): DeriveDifficultyResult {
	const normalized = normalizeRung(input.rung);
	const context: DifficultyContext = { ...input.context, statKey: input.statKey ?? input.context?.statKey };
	const detected = collectDifficultyModifiers(context);
	const capped = capModifiers(detected);
	const finalRung = clamp(normalized.rung + capped.net, 0, MAX_RUNG) as DifficultyRung;
	const chances = RUNG_TABLE[finalRung];

	return {
		assessment: {
			rung: normalized.rung,
			finalRung,
			reason: input.reason ?? '',
			statKey: context.statKey,
			modifiers: capped.modifiers,
			goodChance: chances.goodChance,
			badChance: chances.badChance,
		},
		rungOverflow: normalized.overflow,
		droppedModifiers: capped.dropped,
		automatic: finalRung === 0,
	};
}

// ============================================================================
// Do degrau ao grau de resultado
// ============================================================================

export interface OutcomeBands {
	criticalFailure: number;
	failureForward: number;
	partial: number;
	successAtCost: number;
	success: number;
	criticalSuccess: number;
}

/**
 * As seis bandas de [GUIDELINES §3.2], em ordem crescente de qualidade sobre o
 * mesmo `roll`. A fórmula NÃO é redefinida aqui — ela só passa a receber `b` e `g`
 * calibrados pela escada em vez de estimados pelo modelo.
 */
export function outcomeBands(goodChance: number, badChance: number): OutcomeBands {
	const b = clamp(badChance, 0, 100);
	const g = clamp(goodChance, 0, 100 - b);
	const n = 100 - b - g;
	const criticalFailure = Math.round(b * 0.25);
	const criticalSuccess = Math.round(g * 0.25);
	const partial = Math.round(n * 0.45);
	return {
		criticalFailure,
		failureForward: b - criticalFailure,
		partial,
		successAtCost: n - partial,
		success: g - criticalSuccess,
		criticalSuccess,
	};
}

/** `roll ∈ [0, 100)` ⇒ grau. Determinística e monotônica. */
export function degreeFromRoll(roll: number, goodChance: number, badChance: number): OutcomeDegree {
	const bands = outcomeBands(goodChance, badChance);
	const b = bands.criticalFailure + bands.failureForward;
	const n = bands.partial + bands.successAtCost;
	if (roll < bands.criticalFailure) return 'critical_failure';
	if (roll < b) return 'failure_forward';
	if (roll < b + bands.partial) return 'partial';
	if (roll < b + n) return 'success_at_cost';
	if (roll < b + n + bands.success) return 'success';
	return 'critical_success';
}

export interface ResolveDegreeInput {
	assessment: Pick<DifficultyAssessment, 'finalRung' | 'goodChance' | 'badChance'>;
	/** Gerador de `[0, 100)`. **Não é chamado** quando `finalRung === 0`. */
	roll: () => number;
}

export interface ResolveDegreeResult {
	degree: OutcomeDegree;
	/** `false` no degrau 0: nenhum sorteio aconteceu. */
	rolled: boolean;
	roll?: number;
}

/**
 * Resolve o grau. **No degrau 0 o sorteio não é chamado** — a ação acontece, com
 * `success` limpo. É a regra "say yes or roll the dice": se não há falha
 * interessante, diga sim. T3.3 falsifica isto contando as chamadas de `roll`.
 */
export function resolveDegree(input: ResolveDegreeInput): ResolveDegreeResult {
	if (input.assessment.finalRung === 0) return { degree: 'success', rolled: false };
	const roll = input.roll();
	return {
		degree: degreeFromRoll(roll, input.assessment.goodChance, input.assessment.badChance),
		rolled: true,
		roll,
	};
}

/** O medidor de 6 pontinhos da UI: quantos acesos para este degrau. */
export function rungMeter(rung: DifficultyRung): { filled: number; total: number } {
	return { filled: rung, total: 6 };
}
