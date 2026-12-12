/**
 * @fileoverview S6 — grafo de afinidade e emoção. MOTOR PURO.
 *
 * Divisão de poderes (spec S6.2): **o modelo devolve um `BondEvent` (rótulo); o
 * motor devolve o número.** Este arquivo é o dono da tabela de deltas, dos tetos
 * por turno, do resíduo, das testemunhas, das faixas, da decadência e dos portões.
 *
 * Três invariantes duramente conquistados moram aqui:
 *
 * 1. **Um único livro-caixa por vínculo por turno, para TODA origem.** O teto de
 *    magnitude (25/25/30) vale para o que o modelo emitiu, para o que o motor
 *    aplicou por conta própria (`broke_promise` por `dueTurn`, o `+5 fear / −8
 *    affection` de obediência sob ameaça) e para a fatia de testemunha. Por isso
 *    o `BondTurnLedger` é um parâmetro: quem chama pode aplicar deltas do motor no
 *    passo 3 do turno e os eventos do modelo no passo 6 **contra o mesmo teto**.
 * 2. **O excedente é ADIADO, não perdido.** Sem `pendingAffection`/`pendingTrust`/
 *    `pendingFear`, `killed_ally` (−45) aplicaria −25 e viraria um `attacked`
 *    (−25) na prática, achatando o topo da escala justamente onde ela precisa doer.
 *    O resíduo é drenado no INÍCIO do passo de vínculos, antes dos eventos novos.
 * 3. **A decadência vai para a borda da faixa MAIS PRÓXIMA DE 0** — e em `neutral`
 *    (−7..+7) essa borda é o próprio 0, que é a única leitura definida da regra.
 *
 * O que NÃO é responsabilidade deste arquivo: decidir quando um evento aconteceu
 * (isso é do modelo) e persistir (isso é de `services/db.ts`).
 */

import type { AffectionBand, Bond, BondEvent, BondEventKind, FearBand, StoryClock, TrustBand } from '../../types';
import { clamp, roundTowardZero, stepToward } from './math';

// ============================================================================
// Tabelas e constantes
// ============================================================================

/** Delta nominal de cada rótulo. Spec S6.2. */
export interface BondDelta {
	affection: number;
	trust: number;
	fear: number;
}

/** A tabela de deltas. O modelo nunca a vê; ele só emite o rótulo. */
export const BOND_DELTAS: Readonly<Record<BondEventKind, BondDelta>> = {
	saved_life: { affection: 20, trust: 15, fear: 0 },
	defended_them: { affection: 15, trust: 10, fear: 0 },
	showed_mercy: { affection: 12, trust: 8, fear: -10 },
	kept_promise: { affection: 10, trust: 15, fear: 0 },
	gave_gift: { affection: 8, trust: 2, fear: 0 },
	helped: { affection: 5, trust: 3, fear: 0 },
	paid_debt: { affection: 5, trust: 12, fear: 0 },
	shared_secret: { affection: 3, trust: 10, fear: 0 },
	refused_request: { affection: -5, trust: 0, fear: 0 },
	threatened: { affection: -8, trust: -10, fear: 20 },
	lied_caught: { affection: -8, trust: -25, fear: 0 },
	insulted: { affection: -10, trust: -3, fear: 0 },
	broke_promise: { affection: -12, trust: -25, fear: 5 },
	stole_from: { affection: -15, trust: -30, fear: 5 },
	sided_against: { affection: -18, trust: -15, fear: 5 },
	attacked: { affection: -25, trust: -20, fear: 30 },
	killed_ally: { affection: -45, trust: -35, fear: 25 },
};

/** Teto de MAGNITUDE por vínculo, por turno, somando TODAS as origens. */
export const BOND_TURN_CAPS: Readonly<BondDelta> = { affection: 25, trust: 25, fear: 30 };

/** Teto de CONTAGEM: 4 eventos por turno, 2 por vínculo. Excedente é descartado. */
export const MAX_EVENTS_PER_TURN = 4;
export const MAX_EVENTS_PER_BOND = 2;

/** Testemunhas: até 3 contabilizadas, cada uma com 40% do Δaffection NOMINAL. */
export const MAX_WITNESSES = 3;
export const WITNESS_SHARE = 0.4;

/** Decadência: a cada 10 turnos sem evento naquele vínculo. */
export const DECAY_INTERVAL_TURNS = 10;
export const DECAY_STEP_AFFECTION = 2;
export const DECAY_STEP_TRUST = 2;
export const DECAY_STEP_FEAR = 5;

/** Rancor não decai: a partir daqui o vínculo congela. */
export const GRUDGE_THRESHOLD = -60;

/** Teto de arestas NPC→NPC por jogo. Ao estourar, cai a de menor |affection|. */
export const NPC_EDGE_CAP = 12;

/** Deltas do MOTOR ao usar obediência sob ameaça (portão de S6.2). */
export const THREAT_OBEDIENCE_DELTA: Readonly<Partial<BondDelta>> = { affection: -8, fear: 5 };

/** Δtrust neste patamar (ou pior) num turno vira memória `betrayal` (S5). */
export const BETRAYAL_TRUST_DROP = -20;

/** Relógio oculto de traição: medo alto e afeto baixo. */
export const BETRAYAL_CLOCK_SEGMENTS = 6;

// ============================================================================
// Faixas
// ============================================================================

const AFFECTION_ORDER: readonly AffectionBand[] = ['nemesis', 'hostile', 'wary', 'neutral', 'warm', 'loyal', 'devoted'];
const TRUST_ORDER: readonly TrustBand[] = [
	'betrayed',
	'suspicious',
	'guarded',
	'neutral',
	'open',
	'confiding',
	'unconditional',
];
const FEAR_ORDER: readonly FearBand[] = ['none', 'wary', 'afraid', 'terrified'];

/** −100..+100 ⇒ faixa de afeto. */
export function affectionBand(value: number): AffectionBand {
	if (value <= -60) return 'nemesis';
	if (value <= -25) return 'hostile';
	if (value <= -8) return 'wary';
	if (value <= 7) return 'neutral';
	if (value <= 24) return 'warm';
	if (value <= 59) return 'loyal';
	return 'devoted';
}

/** −100..+100 ⇒ faixa de confiança. Mesmos intervalos de `affectionBand`. */
export function trustBand(value: number): TrustBand {
	if (value <= -60) return 'betrayed';
	if (value <= -25) return 'suspicious';
	if (value <= -8) return 'guarded';
	if (value <= 7) return 'neutral';
	if (value <= 24) return 'open';
	if (value <= 59) return 'confiding';
	return 'unconditional';
}

/** 0..100 ⇒ faixa de medo. Sem sinal: medo não é o oposto de afeto. */
export function fearBand(value: number): FearBand {
	if (value < 15) return 'none';
	if (value < 40) return 'wary';
	if (value < 70) return 'afraid';
	return 'terrified';
}

/** Posição ordinal da faixa, para comparações do tipo `trust >= open`. */
export function affectionRank(band: AffectionBand): number {
	return AFFECTION_ORDER.indexOf(band);
}

export function trustRank(band: TrustBand): number {
	return TRUST_ORDER.indexOf(band);
}

export function fearRank(band: FearBand): number {
	return FEAR_ORDER.indexOf(band);
}

/**
 * A borda da faixa MAIS PRÓXIMA DE 0 — o alvo da decadência.
 *
 * Em `neutral` (−7..+7), a única faixa com bordas dos dois lados do zero, o alvo
 * é o próprio **0**: dizer "em direção ao limite da faixa" seria indefinido ali.
 * Vale igual para `affection` e para `trust`, que têm os mesmos intervalos.
 */
export function bandEdgeTowardZero(value: number): number {
	if (value <= -60) return -60;
	if (value <= -25) return -25;
	if (value <= -8) return -8;
	if (value <= 7) return 0;
	if (value <= 24) return 8;
	if (value <= 59) return 25;
	return 60;
}

// ============================================================================
// Chave, criação e migração
// ============================================================================

/** Chave de `GameState.bonds`. */
export function bondKey(fromId: string, toId: string): string {
	return `${fromId}->${toId}`;
}

/** Aresta nova, zerada. `pending*` nascem AUSENTES (não em 0). */
export function createBond(fromId: string, toId: string, turnCount: number, init: Partial<Bond> = {}): Bond {
	return {
		fromId,
		toId,
		affection: 0,
		trust: 0,
		fear: 0,
		lastEventTurn: turnCount,
		...init,
	};
}

/**
 * Conversão do campo legado `Character.relationships` (0..100, 50 = neutro) nos
 * três eixos. A escrita em `GameState.bonds` é de `utils/migration.ts`; a
 * aritmética é daqui, para poder ser testada sem tocar em persistência.
 */
export function bondFromLegacyRelationship(value: number): BondDelta {
	return {
		affection: clamp((value - 50) * 2, -100, 100),
		trust: clamp(value - 50, -100, 100),
		fear: 0,
	};
}

// ============================================================================
// O livro-caixa por turno
// ============================================================================

/** Quanto de cada eixo um vínculo já consumiu do teto NESTE turno. */
export interface BondLedgerEntry {
	affection: number;
	trust: number;
	fear: number;
}

/** Livro-caixa do turno, por vínculo. Chave = `bondKey`. */
export type BondTurnLedger = Record<string, BondLedgerEntry>;

/** Livro-caixa vazio. Um por turno, compartilhado por todas as origens. */
export function createBondLedger(): BondTurnLedger {
	return {};
}

type BondAxis = keyof BondDelta;

const AXIS_BOUNDS: Readonly<Record<BondAxis, { min: number; max: number }>> = {
	affection: { min: -100, max: 100 },
	trust: { min: -100, max: 100 },
	fear: { min: 0, max: 100 },
};

interface AxisApplication {
	/** Valor final do eixo, já clampado em [-100,100] / [0,100]. */
	value: number;
	/** Quanto o teto por turno deixou passar (soma no livro-caixa). */
	allowed: number;
	/** Quanto o teto por turno barrou. Vira resíduo — ou é descartado. */
	blocked: number;
}

/**
 * Aplica `delta` a um eixo, respeitando (a) o teto POR TURNO daquele vínculo,
 * lido e escrito no livro-caixa, e (b) o clamp absoluto do eixo.
 *
 * O que o TETO barra vira `blocked` (candidato a resíduo). O que o CLAMP absoluto
 * come não vira resíduo: um afeto em −100 não guarda rancor para o turno seguinte.
 */
function applyToAxis(current: number, delta: number, used: number, axis: BondAxis): AxisApplication {
	const cap = BOND_TURN_CAPS[axis];
	const bounds = AXIS_BOUNDS[axis];
	const nextUsed = clamp(used + delta, -cap, cap);
	const allowed = nextUsed - used;
	return {
		value: clamp(current + allowed, bounds.min, bounds.max),
		allowed,
		blocked: delta - allowed,
	};
}

function ledgerEntry(ledger: BondTurnLedger, key: string): BondLedgerEntry {
	const found = ledger[key];
	if (found) return found;
	const created = { affection: 0, trust: 0, fear: 0 };
	ledger[key] = created;
	return created;
}

/**
 * Escreve o resíduo. Um campo que nunca teve excedente continua **ausente**; um
 * que já existiu e foi drenado até o fim fica em **0** — é a diferença que T6.1
 * e T6.2 medem.
 */
function writePending(bond: Bond, axis: BondAxis, value: number): void {
	const field = axis === 'affection' ? 'pendingAffection' : axis === 'trust' ? 'pendingTrust' : 'pendingFear';
	if (value === 0 && bond[field] === undefined) return;
	bond[field] = value;
}

function readPending(bond: Bond, axis: BondAxis): number {
	const field = axis === 'affection' ? 'pendingAffection' : axis === 'trust' ? 'pendingTrust' : 'pendingFear';
	return bond[field] ?? 0;
}

function clearPending(bond: Bond): void {
	delete bond.pendingAffection;
	delete bond.pendingTrust;
	delete bond.pendingFear;
}

// ============================================================================
// Faixas: fotografia antes/depois
// ============================================================================

export interface BondBands {
	affection: AffectionBand;
	trust: TrustBand;
	fear: FearBand;
}

export function bondBands(bond: Pick<Bond, 'affection' | 'trust' | 'fear'>): BondBands {
	return {
		affection: affectionBand(bond.affection),
		trust: trustBand(bond.trust),
		fear: fearBand(bond.fear),
	};
}

/** Uma faixa que mudou neste passo. Dispara os portões de S6.2 e S1. */
export interface BondBandChange {
	bondKey: string;
	fromId: string;
	toId: string;
	axis: BondAxis;
	from: string;
	to: string;
	/** Valor final do eixo depois da mudança. */
	value: number;
}

function diffBands(key: string, bond: Bond, before: BondBands, after: BondBands): BondBandChange[] {
	const changes: BondBandChange[] = [];
	const axes: BondAxis[] = ['affection', 'trust', 'fear'];
	for (const axis of axes) {
		if (before[axis] !== after[axis]) {
			changes.push({
				bondKey: key,
				fromId: bond.fromId,
				toId: bond.toId,
				axis,
				from: before[axis],
				to: after[axis],
				value: bond[axis],
			});
		}
	}
	return changes;
}

// ============================================================================
// Passo 1 do turno — drenar o resíduo
// ============================================================================

export interface BondDrainRecord {
	bondKey: string;
	applied: BondDelta;
	remaining: BondDelta;
}

export interface BondDrainResult {
	bonds: Record<string, Bond>;
	ledger: BondTurnLedger;
	drained: BondDrainRecord[];
	bandChanges: BondBandChange[];
}

/**
 * Drena `pendingAffection`/`pendingTrust`/`pendingFear` contra o teto DESTE turno,
 * **antes** de qualquer evento novo. O que não couber continua em resíduo.
 *
 * Não mexe em `lastEventTurn`: drenar não é interagir, e o relógio de decadência
 * continua correndo a partir do último evento de verdade.
 */
export function drainPendingBonds(
	bonds: Record<string, Bond>,
	turnCount: number,
	ledger: BondTurnLedger = createBondLedger()
): BondDrainResult {
	const next: Record<string, Bond> = { ...bonds };
	const drained: BondDrainRecord[] = [];
	const bandChanges: BondBandChange[] = [];
	const axes: BondAxis[] = ['affection', 'trust', 'fear'];

	for (const key of Object.keys(next)) {
		const source = next[key];
		const pending: BondDelta = {
			affection: readPending(source, 'affection'),
			trust: readPending(source, 'trust'),
			fear: readPending(source, 'fear'),
		};
		if (pending.affection === 0 && pending.trust === 0 && pending.fear === 0) continue;

		const bond: Bond = { ...source };
		const before = bondBands(bond);
		const entry = ledgerEntry(ledger, key);
		const applied: BondDelta = { affection: 0, trust: 0, fear: 0 };
		const remaining: BondDelta = { affection: 0, trust: 0, fear: 0 };

		for (const axis of axes) {
			const delta = pending[axis];
			if (delta === 0) {
				remaining[axis] = readPending(bond, axis);
				continue;
			}
			const result = applyToAxis(bond[axis], delta, entry[axis], axis);
			bond[axis] = result.value;
			entry[axis] += result.allowed;
			applied[axis] = result.allowed;
			remaining[axis] = result.blocked;
			writePending(bond, axis, result.blocked);
		}

		next[key] = bond;
		drained.push({ bondKey: key, applied, remaining });
		bandChanges.push(...diffBands(key, bond, before, bondBands(bond)));
	}

	// `turnCount` está na assinatura porque drenar é um passo DO TURNO e a ordem
	// importa (dreno antes dos eventos); nenhum campo do vínculo depende dele aqui,
	// e é de propósito: drenar não conta como interação para a decadência.
	return { bonds: next, ledger, drained, bandChanges };
}

// ============================================================================
// Passo 2 do turno — aplicar eventos
// ============================================================================

/** Um evento com origem declarada. O motor também emite rótulos (S5, portões). */
export interface BondEventInput extends BondEvent {
	/** `'model'` (padrão) ou `'engine'`. Os dois passam pelos MESMOS tetos. */
	origin?: 'model' | 'engine';
}

/** Delta numérico do próprio motor (obediência sob ameaça). Entra no mesmo teto. */
export interface BondDirectDelta {
	targetId: string;
	affection?: number;
	trust?: number;
	fear?: number;
	note?: string;
	/** Rótulo para depuração/telemetria. */
	label?: string;
}

export interface BondStepInput {
	bonds: Record<string, Bond>;
	/** Por quem os NPCs sentem: normalmente o personagem do jogador. */
	subjectId: string;
	turnCount: number;
	events?: BondEventInput[];
	directDeltas?: BondDirectDelta[];
	/** Livro-caixa do turno. Passe o MESMO objeto usado nos deltas do motor. */
	ledger?: BondTurnLedger;
	/** `false` pula o dreno (quem chama já drenou no início do turno). */
	drainPending?: boolean;
}

export interface BondApplication {
	bondKey: string;
	targetId: string;
	/** Soma nominal dos eventos aceitos, antes do teto. */
	nominal: BondDelta;
	/** O que de fato entrou no vínculo neste turno. */
	applied: BondDelta;
	/** O que ficou guardado para o turno seguinte. */
	pending: BondDelta;
}

export interface BondStepResult {
	bonds: Record<string, Bond>;
	ledger: BondTurnLedger;
	acceptedEvents: BondEventInput[];
	/**
	 * Eventos descartados na sanitização do input do modelo: `targetId` inválido,
	 * rótulo desconhecido e excedente dos tetos de CONTAGEM. Não viram resíduo.
	 */
	discardedEvents: BondEventInput[];
	applications: BondApplication[];
	bandChanges: BondBandChange[];
	/** Vínculos cujo `trust` caiu 20 ou mais neste turno ⇒ memória `betrayal` (S5). */
	betrayals: string[];
	/** NPCs que passaram a satisfazer `fear >= 70 && affection <= -25` ⇒ relógio oculto. */
	betrayalClockTargets: string[];
	/** Fatias de testemunha efetivamente aplicadas. */
	witnessApplications: { characterId: string; affection: number }[];
}

function eventMagnitude(kind: BondEventKind): number {
	const delta = BOND_DELTAS[kind];
	return Math.abs(delta.affection) + Math.abs(delta.trust) + Math.abs(delta.fear);
}

/**
 * Aplica os tetos de CONTAGEM (4 por turno, 2 por vínculo). O que sobra é
 * **descartado, não adiado**: aqui é o modelo emitindo demais, não a ficção
 * pesando mais. Ficam os de maior magnitude; empate resolve pela ordem de emissão.
 */
export function selectEventsWithinCountCaps(events: readonly BondEventInput[]): {
	accepted: BondEventInput[];
	discarded: BondEventInput[];
} {
	const known = events.filter((event) => BOND_DELTAS[event.kind] !== undefined);
	const unknown = events.filter((event) => BOND_DELTAS[event.kind] === undefined);
	const ordered = known
		.map((event, index) => ({ event, index }))
		.sort((a, b) => {
			const diff = eventMagnitude(b.event.kind) - eventMagnitude(a.event.kind);
			return diff !== 0 ? diff : a.index - b.index;
		});

	const perBond: Record<string, number> = {};
	const accepted: { event: BondEventInput; index: number }[] = [];
	const discarded: BondEventInput[] = [...unknown];

	for (const item of ordered) {
		const usedByBond = perBond[item.event.targetId] ?? 0;
		if (accepted.length >= MAX_EVENTS_PER_TURN || usedByBond >= MAX_EVENTS_PER_BOND) {
			discarded.push(item.event);
			continue;
		}
		perBond[item.event.targetId] = usedByBond + 1;
		accepted.push(item);
	}

	accepted.sort((a, b) => a.index - b.index);
	return { accepted: accepted.map((item) => item.event), discarded };
}

/**
 * A ponta que SENTE de uma aresta é sempre um NPC (`Bond.fromId`, types.ts) e o
 * jogador é o `subjectId`, o `toId`. `targetId` vazio ou igual ao jogador não
 * nomeia NPC nenhum: materializaria uma aresta `player->player` — fora do grafo
 * de §S6.2 (jogador→NPC não é modelado, e self edge muito menos) e invisível
 * para `pruneNpcEdges`, que trata toda chave cujo `toId === subjectId` como
 * aresta do jogador. §0.4: o schema do modelo não é imposto, então o motor
 * sanitiza `targetId` como já sanitiza o rótulo e as testemunhas.
 */
function isBondSourceValid(targetId: string, subjectId: string): boolean {
	return targetId !== '' && targetId !== subjectId;
}

/**
 * O passo de vínculos de um turno, inteiro: dreno do resíduo, tetos de contagem,
 * soma por eixo, teto de magnitude com resíduo, testemunhas, clamp e faixas.
 *
 * `ledger` é o que garante o **livro-caixa único**: passe o mesmo objeto que
 * recebeu os deltas do motor mais cedo no turno e o teto vale sobre a soma.
 */
export function applyBondStep(input: BondStepInput): BondStepResult {
	const {
		subjectId,
		turnCount,
		events = [],
		directDeltas = [],
		ledger = createBondLedger(),
		drainPending = true,
	} = input;

	const drain = drainPending
		? drainPendingBonds(input.bonds, turnCount, ledger)
		: { bonds: { ...input.bonds }, ledger, drained: [], bandChanges: [] as BondBandChange[] };

	const bonds = drain.bonds;
	const bandChanges: BondBandChange[] = [...drain.bandChanges];
	// O eixo "quem sente" é sanitizado ANTES dos tetos de contagem, do mesmo jeito
	// que os rótulos desconhecidos: evento com alvo inválido não é evento de
	// vínculo, então não gasta a cota de 4/2 eventos válidos do turno.
	const invalidTargetEvents = events.filter((event) => !isBondSourceValid(event.targetId, subjectId));
	const { accepted, discarded } = selectEventsWithinCountCaps(
		events.filter((event) => isBondSourceValid(event.targetId, subjectId))
	);

	/** Soma nominal por vínculo, vinda de eventos e de deltas diretos. */
	const nominalByTarget = new Map<string, BondDelta>();
	const notesByTarget = new Map<string, string>();

	const addNominal = (targetId: string, delta: Partial<BondDelta>): void => {
		const current = nominalByTarget.get(targetId) ?? { affection: 0, trust: 0, fear: 0 };
		nominalByTarget.set(targetId, {
			affection: current.affection + (delta.affection ?? 0),
			trust: current.trust + (delta.trust ?? 0),
			fear: current.fear + (delta.fear ?? 0),
		});
	};

	for (const event of accepted) {
		addNominal(event.targetId, BOND_DELTAS[event.kind]);
		if (event.note) notesByTarget.set(event.targetId, event.note);
	}
	for (const direct of directDeltas) {
		addNominal(direct.targetId, direct);
		if (direct.note) notesByTarget.set(direct.targetId, direct.note);
	}

	/** Fatia de testemunha: 40% do Δaffection NOMINAL do evento, sem resíduo. */
	const witnessShares = new Map<string, number>();
	for (const event of accepted) {
		const nominalAffection = BOND_DELTAS[event.kind].affection;
		if (nominalAffection === 0) continue;
		const share = roundTowardZero(nominalAffection * WITNESS_SHARE);
		if (share === 0) continue;
		const seen = new Set<string>();
		for (const witnessId of event.witnessIds ?? []) {
			if (seen.size >= MAX_WITNESSES) break;
			if (witnessId === event.targetId || witnessId === subjectId) continue;
			if (seen.has(witnessId)) continue;
			seen.add(witnessId);
			witnessShares.set(witnessId, (witnessShares.get(witnessId) ?? 0) + share);
		}
	}

	const applications: BondApplication[] = [];
	const betrayals: string[] = [];
	const betrayalClockTargets: string[] = [];
	const witnessApplications: { characterId: string; affection: number }[] = [];
	const axes: BondAxis[] = ['affection', 'trust', 'fear'];

	const touch = (targetId: string): { key: string; bond: Bond; before: BondBands } => {
		const key = bondKey(targetId, subjectId);
		const existing = bonds[key];
		const bond: Bond = existing ? { ...existing } : createBond(targetId, subjectId, turnCount);
		bonds[key] = bond;
		return { key, bond, before: bondBands(bond) };
	};

	for (const [targetId, nominal] of nominalByTarget) {
		const { key, bond, before } = touch(targetId);
		const entry = ledgerEntry(ledger, key);
		const applied: BondDelta = { affection: 0, trust: 0, fear: 0 };
		const pending: BondDelta = { affection: 0, trust: 0, fear: 0 };

		for (const axis of axes) {
			const delta = nominal[axis];
			const carried = readPending(bond, axis);
			if (delta === 0) {
				pending[axis] = carried;
				continue;
			}
			const result = applyToAxis(bond[axis], delta, entry[axis], axis);
			bond[axis] = result.value;
			entry[axis] += result.allowed;
			applied[axis] = result.allowed;
			pending[axis] = carried + result.blocked;
			writePending(bond, axis, pending[axis]);
		}

		bond.lastEventTurn = turnCount;
		const note = notesByTarget.get(targetId);
		if (note) bond.note = note;

		const after = bondBands(bond);
		bandChanges.push(...diffBands(key, bond, before, after));
		applications.push({ bondKey: key, targetId, nominal, applied, pending });

		if (applied.trust <= BETRAYAL_TRUST_DROP) betrayals.push(targetId);
		const wasBetrayalRisk =
			fearRank(before.fear) >= fearRank('terrified') && affectionRank(before.affection) <= affectionRank('hostile');
		const isBetrayalRisk = bond.fear >= 70 && bond.affection <= -25;
		if (isBetrayalRisk && !wasBetrayalRisk) betrayalClockTargets.push(targetId);
	}

	for (const [witnessId, share] of witnessShares) {
		const { key, bond, before } = touch(witnessId);
		const entry = ledgerEntry(ledger, key);
		const result = applyToAxis(bond.affection, share, entry.affection, 'affection');
		bond.affection = result.value;
		entry.affection += result.allowed;
		bond.lastEventTurn = turnCount;
		// O excedente da testemunha é DESCARTADO: ela viu uma vez, não vê de novo
		// no turno seguinte. Nada de segundo livro-caixa de resíduo por testemunha.
		bandChanges.push(...diffBands(key, bond, before, bondBands(bond)));
		if (result.allowed !== 0) witnessApplications.push({ characterId: witnessId, affection: result.allowed });
	}

	return {
		bonds,
		ledger,
		acceptedEvents: accepted,
		discardedEvents: [...invalidTargetEvents, ...discarded],
		applications,
		bandChanges,
		betrayals,
		betrayalClockTargets,
		witnessApplications,
	};
}

// ============================================================================
// Decadência
// ============================================================================

export interface BondDecayResult {
	bonds: Record<string, Bond>;
	/** Vínculos que decaíram, com quantos ciclos de 10 turnos foram aplicados. */
	decayed: { bondKey: string; ticks: number }[];
	bandChanges: BondBandChange[];
}

/**
 * Decadência preguiçosa: a cada 10 turnos sem evento, `affection` e `trust`
 * andam 2 rumo à borda da faixa mais próxima de 0 e `fear` anda 5 rumo a 0.
 * **Nunca cruza a faixa** — um `loyal` abandonado escorrega até +25 e para lá.
 *
 * **Rancor não decai**: `affection <= -60` ou `trust <= -60` congela o vínculo
 * inteiro. Só `showed_mercy`, `saved_life` ou `defended_them` tiram de lá.
 *
 * O resíduo pendente é **descartado** no mesmo passo: rancor guardado tem prazo.
 *
 * Idempotente por construção: `lastEventTurn` avança `ticks * 10`, de modo que
 * chamar de novo no mesmo turno não aplica nada duas vezes, e o resto do intervalo
 * continua contando para o próximo ciclo.
 */
export function decayBonds(bonds: Record<string, Bond>, turnCount: number): BondDecayResult {
	const next: Record<string, Bond> = { ...bonds };
	const decayed: { bondKey: string; ticks: number }[] = [];
	const bandChanges: BondBandChange[] = [];

	for (const key of Object.keys(next)) {
		const source = next[key];
		if (source.affection <= GRUDGE_THRESHOLD || source.trust <= GRUDGE_THRESHOLD) continue;
		const elapsed = turnCount - source.lastEventTurn;
		const ticks = Math.floor(elapsed / DECAY_INTERVAL_TURNS);
		if (ticks <= 0) continue;

		const bond: Bond = { ...source };
		const before = bondBands(bond);
		for (let tick = 0; tick < ticks; tick += 1) {
			bond.affection = stepToward(bond.affection, bandEdgeTowardZero(bond.affection), DECAY_STEP_AFFECTION);
			bond.trust = stepToward(bond.trust, bandEdgeTowardZero(bond.trust), DECAY_STEP_TRUST);
			bond.fear = stepToward(bond.fear, 0, DECAY_STEP_FEAR);
		}
		clearPending(bond);
		bond.lastEventTurn = source.lastEventTurn + ticks * DECAY_INTERVAL_TURNS;

		next[key] = bond;
		decayed.push({ bondKey: key, ticks });
		bandChanges.push(...diffBands(key, bond, before, bondBands(bond)));
	}

	return { bonds: next, decayed, bandChanges };
}

// ============================================================================
// Portões — determinísticos, o modelo não passa por cima
// ============================================================================

/** Multiplicador de preço de mercador por faixa de afeto. `null` = não negocia. */
export function priceMultiplier(band: AffectionBand): number | null {
	switch (band) {
		case 'devoted':
			return 0.75;
		case 'loyal':
			return 0.85;
		case 'warm':
			return 0.95;
		case 'neutral':
			return 1.0;
		case 'wary':
			return 1.1;
		case 'hostile':
			return 1.3;
		default:
			return null;
	}
}

export interface BondGates {
	bands: BondBands;
	/** `affection` em `nemesis`: nenhuma cena de diálogo abre com ele. */
	refusesConversation: boolean;
	/**
	 * `trust >= open` e `affection >= warm`: o gerador PODE propor "o aliado ajuda".
	 * É **permissão**, não um segundo `−1` — o degrau é a linha "aliado no palco"
	 * da tabela de S3.2, aplicada uma única vez.
	 */
	freeHelp: boolean;
	/** `trust >= confiding`: memórias `secret` ficam alcançáveis por ele. */
	secretsReachable: boolean;
	/**
	 * `fear >= afraid`: ameaça ganha `−1` degrau **pela tabela de S3.2** e cada uso
	 * cobra `+5 fear / −8 affection`, deltas do motor que contam nos tetos do turno.
	 */
	threatObedience: boolean;
	/** `fear >= terrified` e `affection <= hostile`: nasce o relógio oculto de traição. */
	betrayalClock: boolean;
	/** `affection <= hostile` ou `trust <= suspicious`: pode recusar o que lhe custe algo. */
	mayRefuseCostlyRequests: boolean;
	/** Multiplicador de preço; `null` quando ele nem negocia. */
	priceMultiplier: number | null;
}

/** Todos os portões de S6.2 de uma vez, a partir dos três números. */
export function bondGates(bond: Pick<Bond, 'affection' | 'trust' | 'fear'>): BondGates {
	const bands = bondBands(bond);
	return {
		bands,
		refusesConversation: bands.affection === 'nemesis',
		freeHelp: trustRank(bands.trust) >= trustRank('open') && affectionRank(bands.affection) >= affectionRank('warm'),
		secretsReachable: trustRank(bands.trust) >= trustRank('confiding'),
		threatObedience: fearRank(bands.fear) >= fearRank('afraid'),
		betrayalClock:
			fearRank(bands.fear) >= fearRank('terrified') && affectionRank(bands.affection) <= affectionRank('hostile'),
		mayRefuseCostlyRequests:
			affectionRank(bands.affection) <= affectionRank('hostile') || trustRank(bands.trust) <= trustRank('suspicious'),
		priceMultiplier: priceMultiplier(bands.affection),
	};
}

/** O delta do motor cobrado por CADA uso de obediência sob ameaça. */
export function threatObedienceDelta(targetId: string): BondDirectDelta {
	return {
		targetId,
		affection: THREAT_OBEDIENCE_DELTA.affection ?? 0,
		fear: THREAT_OBEDIENCE_DELTA.fear ?? 0,
		label: 'threat_obedience',
	};
}

export interface BetrayalClockLabels {
	/** Recebe o nome do NPC. */
	name: (characterName: string) => string;
	payoff: (characterName: string) => string;
}

const DEFAULT_BETRAYAL_CLOCK_LABELS: BetrayalClockLabels = {
	name: (characterName) => `${characterName} te entrega`,
	payoff: (characterName) => `${characterName} procura alguém mais forte que você e conta onde você está`,
};

/**
 * O relógio OCULTO de 6 segmentos que nasce de governar pelo medo.
 * O `id` vem de fora: o motor é puro e não sorteia identificadores.
 */
export function createBetrayalClock(params: {
	id: string;
	characterName: string;
	turnCount: number;
	labels?: Partial<BetrayalClockLabels>;
}): StoryClock {
	const labels = { ...DEFAULT_BETRAYAL_CLOCK_LABELS, ...params.labels };
	return {
		id: params.id,
		name: labels.name(params.characterName),
		filled: 0,
		segments: BETRAYAL_CLOCK_SEGMENTS,
		hidden: true,
		createdTurn: params.turnCount,
		payoff: labels.payoff(params.characterName),
	};
}

// ============================================================================
// Arestas NPC→NPC
// ============================================================================

/**
 * Mantém no máximo 12 arestas NPC→NPC (as arestas para o jogador nunca são
 * podadas). Ao estourar, cai a de menor `|affection|`; empate resolve pelo
 * `lastEventTurn` mais antigo e, ainda empatado, pela chave — determinismo total.
 */
export function pruneNpcEdges(bonds: Record<string, Bond>, subjectId: string): Record<string, Bond> {
	const npcEdges = Object.keys(bonds).filter((key) => bonds[key].toId !== subjectId);
	if (npcEdges.length <= NPC_EDGE_CAP) return { ...bonds };

	const ordered = [...npcEdges].sort((a, b) => {
		const byMagnitude = Math.abs(bonds[a].affection) - Math.abs(bonds[b].affection);
		if (byMagnitude !== 0) return byMagnitude;
		const byTurn = bonds[a].lastEventTurn - bonds[b].lastEventTurn;
		if (byTurn !== 0) return byTurn;
		return a < b ? -1 : 1;
	});

	const doomed = new Set(ordered.slice(0, npcEdges.length - NPC_EDGE_CAP));
	const next: Record<string, Bond> = {};
	for (const key of Object.keys(bonds)) {
		if (doomed.has(key)) continue;
		next[key] = bonds[key];
	}
	return next;
}
