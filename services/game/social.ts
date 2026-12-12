/**
 * @fileoverview S1 — orçamento de conversa POR PERSONAGEM. MOTOR PURO.
 *
 * A paciência é do personagem, não da cena: ela persiste entre cenas, e o
 * `StoryClock` de 4 segmentos é apenas a **projeção** dela na cena corrente.
 *
 * Os invariantes que este arquivo existe para proteger (cada um fechou uma porta
 * do diálogo eterno; nenhum pode ser "simplificado" de volta):
 *
 * 1. **Paciência NUNCA é restaurada.** Nem ao reabrir a cena, nem ao reengajar,
 *    nem quando a faixa de afinidade sobe. Mudança de faixa aplica a **diferença**
 *    (`patience += ΔpatienceMax`, com clamp). Restaurar seria um segundo caminho
 *    de reset: bastaria dar um presente para zerar o custo de tudo que veio antes.
 * 2. **O piso do aviso.** `repeat_refused` custa 3, mas o custo efetivo é
 *    `patience >= 3 ? min(custo, patience − 1) : custo`. Sem isso um `gatekeeper`
 *    (`patienceMax` 3) pularia `impatient` inteiro e sumiria sem o sinal físico.
 * 3. **`silent` não é `withdrawn`.** Quem tem posto — `gatekeeper`, `merchant`, o
 *    ocupante do local — encerra a conversa e **fica**: segue em `participantIds`
 *    e no grid, e `whereNext` não é exigido. Calar-se não é sair do lugar.
 * 4. **A fórmula de `filled` tem pontas fixas.** Interpolação linear falha nas
 *    duas: com `patienceMax` 5 o primeiro gasto não revelaria o relógio, e com 10
 *    o relógio encheria antes de a paciência zerar.
 */

import type {
	AffectionBand,
	Character,
	NpcSocialState,
	SceneState,
	SocialMove,
	SocialRole,
	SocialStanceStatus,
	SocialUpdate,
	StoryClock,
	TrustBand,
} from '../../types';
import { affectionBand, affectionRank, trustBand, trustRank } from './bonds';
import { clamp } from './math';

// ============================================================================
// Tabelas e constantes
// ============================================================================

/** Paciência base pelo PAPEL NA CENA (não pela profissão). Spec S1.2. */
export const BASE_PATIENCE_BY_ROLE: Readonly<Record<SocialRole, number>> = {
	confidant: 8,
	patron: 6,
	merchant: 5,
	bystander: 4,
	gatekeeper: 3,
	rival: 3,
	hostile: 2,
};

/** Custo de cada movimento social. O modelo rotula; o motor cobra. */
export const SOCIAL_MOVE_COST: Readonly<Record<SocialMove, number>> = {
	repeat_refused: 3,
	repeat_topic: 2,
	hostile_move: 2,
	new_question: 1,
	stall: 1,
	address_other: 0,
	concede: 0,
};

/** Movimento assumido quando o modelo não classifica. Falha segura: sempre desce. */
export const DEFAULT_SOCIAL_MOVE: SocialMove = 'new_question';

export const PATIENCE_MIN = 2;
export const PATIENCE_CEILING = 10;

/** `patience <= 2` ⇒ `impatient`; `patience <= 0` ⇒ `leaving`. */
export const IMPATIENT_AT = 2;

/** Um ponto de paciência a cada 3 turnos fora de cena. */
export const REGEN_TURNS_PER_POINT = 3;

/** Recuperações. Todas limitadas por `patienceMax`. */
export const CONCEDE_RECOVERY = 1;
export const INTEREST_RECOVERY = 1;
export const GIFT_RECOVERY = 2;

/** Para sair de `silent`/`withdrawn`: regen de pelo menos 2 pontos. */
export const REENGAGE_MIN_REGEN = 2;

/** Abaixo disto o NPC nem abre conversa (faixa `nemesis`). */
export const REFUSING_AFFECTION = -60;

/** DESISTIU quando o afeto está neste patamar ou pior. */
export const GAVE_UP_AFFECTION = -15;

/** O relógio de paciência tem 4 segmentos. [GUIDELINES §4.1/§4.2] */
export const PATIENCE_CLOCK_SEGMENTS = 4;

/** Teto de `socialUpdates` por turno — garantia do motor, não do schema. */
export const MAX_SOCIAL_UPDATES = 3;

/** Papéis que têm POSTO: encerram a conversa sem sair do lugar. */
export const POSTED_ROLES: readonly SocialRole[] = ['gatekeeper', 'merchant'];

// ============================================================================
// Paciência máxima
// ============================================================================

/** Bônus de `patienceMax` pela faixa de afeto. `nemesis` não recebe bônus. */
export function affectionPatienceBonus(band: AffectionBand): number {
	switch (band) {
		case 'devoted':
			return 3;
		case 'loyal':
			return 2;
		case 'warm':
			return 1;
		case 'wary':
			return -1;
		case 'hostile':
			return -2;
		default:
			return 0;
	}
}

/** Bônus de `patienceMax` pela faixa de confiança. */
export function trustPatienceBonus(band: TrustBand): number {
	switch (band) {
		case 'unconditional':
		case 'confiding':
			return 1;
		case 'suspicious':
		case 'betrayed':
			return -1;
		default:
			return 0;
	}
}

/** `clamp(base[role] + bônus de afeto + bônus de confiança, 2, 10)`. */
export function computePatienceMax(role: SocialRole, bond?: { affection?: number; trust?: number }): number {
	const base = BASE_PATIENCE_BY_ROLE[role];
	const affection = affectionPatienceBonus(affectionBand(bond?.affection ?? 0));
	const trust = trustPatienceBonus(trustBand(bond?.trust ?? 0));
	return clamp(base + affection + trust, PATIENCE_MIN, PATIENCE_CEILING);
}

// ============================================================================
// Classificação: de onde vêm `role` e `want` quando ninguém os declara
// ============================================================================

/**
 * Sinais que o motor consegue LER para classificar um NPC. Todos vêm de campos
 * que já existem e já são escritos hoje.
 */
export interface InferSocialRoleParams {
	/** `Bond` do NPC EM RELAÇÃO AO JOGADOR (a aresta `${npcId}->${playerId}`). */
	bond?: { affection?: number; trust?: number };
	/** `SceneState.combat.hostileIds` — quem o motor de S2 marcou como hostil. */
	hostileIds?: readonly string[];
}

/** `affection >= 25` (faixa `loyal`) + `trust >= 8` (faixa `open`) ⇒ `confidant`. */
export const CONFIDANT_MIN_AFFECTION_BAND: AffectionBand = 'loyal';
export const CONFIDANT_MIN_TRUST_BAND: TrustBand = 'open';

/** `affection <= -8` (faixa `wary`) sem briga ⇒ `rival`; `nemesis` ⇒ `hostile`. */
export const RIVAL_MAX_AFFECTION_BAND: AffectionBand = 'wary';

/** `state` em que o personagem não conversa — nem para virar hostil. */
const INERT_STATES: readonly Character['state'][] = ['dead', 'unconscious'];

/** O degrau neutro dos sete papéis: quem não dá sinal nenhum entra aqui. */
export const DEFAULT_SOCIAL_ROLE: SocialRole = 'bystander';

/**
 * O papel do NPC **na cena**, derivado dos sinais que existem hoje.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * O QUE DÁ PARA DERIVAR (e de qual campo)
 * ────────────────────────────────────────────────────────────────────────────
 * | papel | base | condição | campo lido |
 * |---|---|---|---|
 * | `hostile` | 2 | está lutando, ou está em `SceneState.combat.hostileIds` | `Character.state`, `CombatState.hostileIds` |
 * | `hostile` | 2 | `affection <= -60` (faixa `nemesis`) | `Bond.affection` |
 * | `rival` | 3 | `affection <= -8` (faixas `wary`/`hostile`), sem briga | `Bond.affection` |
 * | `confidant` | 8 | `affection >= 25` **e** `trust >= 8` | `Bond.affection`, `Bond.trust` |
 * | `bystander` | 4 | nenhum sinal | — |
 *
 * A ordem é deliberada: **a briga vence o vínculo.** Um `confidant` que sacou a
 * espada é `hostile` nesta cena, porque `SocialRole` é o papel NA CENA e não a
 * profissão nem o histórico (S1.2). Quem está `dead`/`unconscious` não entra por
 * este caminho: não conversa e não briga.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * OS TRÊS PAPÉIS QUE **NÃO** DÁ PARA DERIVAR — E A PROVA
 * ────────────────────────────────────────────────────────────────────────────
 * `patron` (6), `merchant` (5) e `gatekeeper` (3) são papéis de **função no
 * mundo**, e nenhuma estrutura do save guarda função:
 *
 * - `Character` (`types.ts:91`) tem `name`, `description`, `isPlayer`,
 *   `locationId`, `stats`, `inventory`, `relationships` (legado, `@deprecated`) e
 *   `state`. **Não há `occupation`, `role`, `faction` nem `post`.**
 * - `Location` (`types.ts:123`) tem `name`, `description`, `connectedLocationIds`
 *   e `backgroundImage`. **Não há `occupantId`** — que é o mesmo buraco pelo qual
 *   `resolveDeparture` recebe `isLocationOccupant` de fora e ninguém o preenche.
 * - Não existe estrutura de missão ligando um NPC ao jogador (`HeavyContext`
 *   guarda `currentMission` como texto livre, sem `giverId`), então `patron` não
 *   tem de onde sair.
 * - Sobra `Character.description`, que é **prosa gerada pelo modelo no idioma da
 *   história** (seis idiomas suportados). Casar palavra-chave ali põe no motor
 *   uma regra que só funciona num idioma e que erra em qualquer sinônimo — a
 *   falha seria silenciosa e a favor do papel errado.
 *
 * Por isso os três continuam saindo como `bystander` (4). O sinal que falta é um
 * só, e é barato: **`role` em `SocialUpdate`**, para o modelo — que sabe se
 * aquele NPC é o guarda da porta — rotular, do mesmo jeito que já rotula
 * `socialMove`. `types.ts` e `services/ai/prompts/**` estavam congelados nesta
 * onda; o pedido está no handoff.
 */
export function inferSocialRole(
	character: Character,
	scene?: SceneState,
	params: InferSocialRoleParams = {}
): SocialRole {
	if (INERT_STATES.includes(character.state)) return DEFAULT_SOCIAL_ROLE;

	const hostileIds = params.hostileIds ?? scene?.combat?.hostileIds;
	if (character.state === 'fighting' || hostileIds?.includes(character.id)) return 'hostile';

	const affection = affectionBand(params.bond?.affection ?? 0);
	if (affection === 'nemesis') return 'hostile';
	if (affectionRank(affection) <= affectionRank(RIVAL_MAX_AFFECTION_BAND)) return 'rival';

	const trust = trustBand(params.bond?.trust ?? 0);
	if (
		affectionRank(affection) >= affectionRank(CONFIDANT_MIN_AFFECTION_BAND) &&
		trustRank(trust) >= trustRank(CONFIDANT_MIN_TRUST_BAND)
	) {
		return 'confidant';
	}

	return DEFAULT_SOCIAL_ROLE;
}

/**
 * O `want` padrão por papel. [GUIDELINES §5.1] é dura: **sem `want` o NPC não
 * fala** — e `want: ''` era o que todo NPC não classificado recebia.
 *
 * Estas frases são o mesmo tipo de padrão que `DEFAULT_COMBAT_LABELS` (S2):
 * texto do motor, no idioma da história, **substituível pelo chamador**. O
 * modelo continua sendo a fonte melhor; enquanto ele não emite `want`, um desejo
 * genérico e coerente com o papel é melhor que nenhum.
 */
export const DEFAULT_WANT_BY_ROLE: Readonly<Record<SocialRole, string>> = {
	confidant: 'saber que você está bem',
	patron: 'que você aceite o trabalho',
	merchant: 'fechar negócio e voltar ao trabalho',
	bystander: 'tocar o dia dele sem se meter',
	gatekeeper: 'que você saia da porta',
	rival: 'medir o quanto você mudou',
	hostile: 'que você recue',
};

/**
 * O `want` de um NPC recém-classificado.
 *
 * **Por que NÃO lemos `SceneState.npcWant` aqui.** Aquele campo é a *projeção* do
 * `want` do interlocutor principal (`types.ts`: "Escrito pelo MOTOR, que projeta
 * aqui o `want` do NPC principal"), e quem o escreve é a costura do turno, lendo
 * `npcSocial[participantIds[0]].want`. Semear um NPC novo a partir dele fecharia
 * o ciclo pelo lado errado: o segundo NPC a entrar na cena herdaria o desejo do
 * primeiro, e uma troca de local carregaria o desejo do interlocutor anterior
 * para quem nunca o teve. A cardinalidade é 1 por cena contra N por personagem
 * (§0.4 R3) — não unifique.
 */
export function wantForRole(role: SocialRole, wants?: Partial<Record<SocialRole, string>>): string {
	return wants?.[role] ?? DEFAULT_WANT_BY_ROLE[role];
}

// ============================================================================
// Estado inicial
// ============================================================================

export interface CreateNpcSocialParams {
	characterId: string;
	role: SocialRole;
	want: string;
	turnCount: number;
	interests?: string[];
	bond?: { affection?: number; trust?: number };
}

/**
 * A bateria nasce cheia — e **só nasce cheia uma vez na campanha**. Quem já
 * gastou volta com o que a regeneração por ausência devolver, e nada mais.
 */
export function createNpcSocialState(params: CreateNpcSocialParams): NpcSocialState {
	const patienceMax = computePatienceMax(params.role, params.bond);
	const affection = params.bond?.affection ?? 0;
	return {
		characterId: params.characterId,
		role: params.role,
		patience: patienceMax,
		patienceMax,
		status: affection <= REFUSING_AFFECTION ? 'refusing' : deriveStanceStatus(patienceMax),
		want: params.want,
		wantProgress: 0,
		interests: (params.interests ?? []).slice(0, 3),
		topicsCovered: [],
		refusedDemands: [],
		lastInteractionTurn: params.turnCount,
	};
}

/** Os três status derivados do saldo. Os outros três têm causa, não limiar. */
export function deriveStanceStatus(patience: number): Extract<SocialStanceStatus, 'engaged' | 'impatient' | 'leaving'> {
	if (patience <= 0) return 'leaving';
	if (patience <= IMPATIENT_AT) return 'impatient';
	return 'engaged';
}

/** `silent`, `withdrawn` e `refusing` não voltam a `engaged` por saldo. */
const TERMINAL_STATUSES: readonly SocialStanceStatus[] = ['silent', 'withdrawn', 'refusing'];

export function isTerminalStatus(status: SocialStanceStatus): boolean {
	return TERMINAL_STATUSES.includes(status);
}

// ============================================================================
// O relógio de paciência — projeção da bateria na cena
// ============================================================================

/**
 * `filled` do relógio de 4 segmentos.
 *
 * ```
 * spent = patienceMax - patience
 * filled = spent <= 0 ? 0 : patience <= 0 ? 4 : clamp(ceil(3 * spent / patienceMax), 1, 3)
 * ```
 *
 * As duas pontas são fixas de propósito: o **primeiro** ponto gasto revela o
 * relógio para todo `patienceMax` de 2 a 10 (a regra dos 25% de [GUIDELINES §4.5])
 * e `filled === 4` ⟺ `patience === 0` ⟺ `status === 'leaving'`. Interpolação
 * linear quebra as duas ao mesmo tempo. Ver a tabela de conferência de S1.2.
 */
export function patienceClockFilled(patience: number, patienceMax: number): number {
	const spent = patienceMax - patience;
	if (spent <= 0) return 0;
	if (patience <= 0) return PATIENCE_CLOCK_SEGMENTS;
	return clamp(Math.ceil((3 * spent) / patienceMax), 1, 3);
}

/** Regra unificada de visibilidade: `filled >= ceil(4 × 0.25)` = 1. */
export function isPatienceClockHidden(filled: number): boolean {
	return filled < Math.ceil(PATIENCE_CLOCK_SEGMENTS * 0.25);
}

export interface PatienceClockLabels {
	name: (npcName: string) => string;
	payoff: (npcName: string) => string;
}

const DEFAULT_PATIENCE_CLOCK_LABELS: PatienceClockLabels = {
	name: (npcName) => `${npcName} se cansa`,
	payoff: (npcName) => `${npcName} encerra a conversa e vai embora`,
};

/**
 * Cria o relógio da cena para um NPC. O `id` vem de fora — o motor não sorteia.
 * Ao fechar a cena o relógio é DESCARTADO e a bateria persiste: é por isso que
 * reabrir a conversa não devolve paciência.
 */
export function createPatienceClock(params: {
	id: string;
	npcName: string;
	turnCount: number;
	patience: number;
	patienceMax: number;
	labels?: Partial<PatienceClockLabels>;
}): StoryClock {
	const labels = { ...DEFAULT_PATIENCE_CLOCK_LABELS, ...params.labels };
	const filled = patienceClockFilled(params.patience, params.patienceMax);
	return {
		id: params.id,
		name: labels.name(params.npcName),
		filled,
		segments: PATIENCE_CLOCK_SEGMENTS,
		hidden: isPatienceClockHidden(filled),
		createdTurn: params.turnCount,
		payoff: labels.payoff(params.npcName),
	};
}

/** Reprojeta a bateria no relógio. Chamado sempre que a paciência muda. */
export function syncPatienceClock(clock: StoryClock, patience: number, patienceMax: number): StoryClock {
	const filled = patienceClockFilled(patience, patienceMax);
	return { ...clock, filled, hidden: isPatienceClockHidden(filled) };
}

// ============================================================================
// O custo de um turno
// ============================================================================

/**
 * O **piso do aviso**: nenhum movimento pula o turno de `impatient`.
 *
 * ```
 * custoEfetivo = patience >= 3 ? min(custo, patience - 1) : custo
 * ```
 *
 * O excedente aparado é DESCARTADO, não acumulado — o objetivo é garantir o turno
 * de aviso, não punir duas vezes pelo mesmo movimento. No turno seguinte o mesmo
 * movimento já encontra `patience < 3` e cobra o preço cheio.
 */
export function effectivePatienceCost(patience: number, cost: number): number {
	if (cost <= 0) return 0;
	if (patience >= 3) return Math.min(cost, patience - 1);
	return cost;
}

function normalizeTopicKey(topicKey: string): string {
	return topicKey.trim().toLowerCase();
}

/**
 * O motor confere o rótulo antes de cobrar: um `new_question` sobre assunto que
 * já está em `topicsCovered` é, por definição da tabela, um `repeat_topic`.
 * O modelo classifica, mas quem conta é o motor — e a falha é sempre segura
 * (para cima, nunca para baixo).
 */
export function resolveSocialMove(state: NpcSocialState, update: SocialUpdate): SocialMove {
	const declared = update.socialMove;
	const move: SocialMove = declared && SOCIAL_MOVE_COST[declared] !== undefined ? declared : DEFAULT_SOCIAL_MOVE;
	if (move !== 'new_question' || !update.topicKey) return move;
	const topic = normalizeTopicKey(update.topicKey);
	const covered = state.topicsCovered.some((entry) => normalizeTopicKey(entry) === topic);
	return covered ? 'repeat_topic' : move;
}

export interface SocialTurnInput {
	states: Record<string, NpcSocialState>;
	/** O que o modelo devolveu. Truncado em 3 pelo motor. */
	updates?: SocialUpdate[];
	turnCount: number;
	/** NPCs no palco: têm `lastInteractionTurn` tocado (não acumulam regen). */
	onStageIds?: string[];
	/** Quem recebeu presente ou pagamento aceito neste turno: +2. */
	giftIds?: string[];
	/** `affection` de cada NPC com o jogador — decide `refusing` e a saída. */
	affection?: Record<string, number>;
}

export interface SocialTurnCharge {
	characterId: string;
	move: SocialMove;
	/** Custo de tabela, antes do piso do aviso. */
	rawCost: number;
	/** Custo de fato cobrado. */
	cost: number;
	recovered: number;
	patienceBefore: number;
	patienceAfter: number;
	statusBefore: SocialStanceStatus;
	statusAfter: SocialStanceStatus;
}

export interface SocialTurnResult {
	states: Record<string, NpcSocialState>;
	charges: SocialTurnCharge[];
	/** NPCs que zeraram neste turno: falam a última linha AGORA. */
	leavingIds: string[];
	/** NPCs que entraram em `impatient`: o Mestre DEVE mostrar o sinal físico. */
	impatientIds: string[];
	/** NPCs contra quem o jogador repetiu um pedido já recusado (decide DESISTIU). */
	repeatRefusedIds: string[];
	/** Atualizações ignoradas: NPC desconhecido ou além do teto de 3. */
	ignoredUpdates: SocialUpdate[];
}

/**
 * Aplica a tabela de custo, as recuperações e os limiares de status para o turno.
 * NÃO decide `silent`/`withdrawn`: isso é o turno SEGUINTE, em `resolveDeparture`.
 */
export function applySocialTurn(input: SocialTurnInput): SocialTurnResult {
	const { turnCount, onStageIds = [], giftIds = [], affection = {} } = input;
	const states: Record<string, NpcSocialState> = { ...input.states };
	const updates = input.updates ?? [];
	const accepted = updates.slice(0, MAX_SOCIAL_UPDATES);
	const ignoredUpdates: SocialUpdate[] = updates.slice(MAX_SOCIAL_UPDATES);

	const charges: SocialTurnCharge[] = [];
	const leavingIds: string[] = [];
	const impatientIds: string[] = [];
	const repeatRefusedIds: string[] = [];

	for (const id of onStageIds) {
		const state = states[id];
		if (!state) continue;
		states[id] = { ...state, lastInteractionTurn: turnCount };
	}

	for (const update of accepted) {
		const current = states[update.characterId];
		if (!current) {
			ignoredUpdates.push(update);
			continue;
		}

		const state: NpcSocialState = {
			...current,
			interests: [...current.interests],
			topicsCovered: [...current.topicsCovered],
			refusedDemands: [...current.refusedDemands],
		};
		const move = resolveSocialMove(state, update);
		const rawCost = SOCIAL_MOVE_COST[move];
		const patienceBefore = state.patience;
		const statusBefore = state.status;
		const cost = effectivePatienceCost(state.patience, rawCost);

		state.patience = clamp(state.patience - cost, 0, state.patienceMax);

		let recovered = 0;
		const topic = update.topicKey ? normalizeTopicKey(update.topicKey) : undefined;
		const matchesInterest =
			topic !== undefined && state.interests.some((interest) => normalizeTopicKey(interest) === topic);
		const alreadyCovered =
			topic !== undefined && state.topicsCovered.some((entry) => normalizeTopicKey(entry) === topic);
		if (matchesInterest && !alreadyCovered) recovered += INTEREST_RECOVERY;
		if (move === 'concede') recovered += CONCEDE_RECOVERY;
		if (giftIds.includes(state.characterId)) recovered += GIFT_RECOVERY;
		if (recovered > 0) state.patience = clamp(state.patience + recovered, 0, state.patienceMax);

		if (topic !== undefined && !alreadyCovered) state.topicsCovered.push(topic);
		if (move === 'repeat_refused') {
			repeatRefusedIds.push(state.characterId);
			if (topic !== undefined && !state.refusedDemands.includes(topic)) state.refusedDemands.push(topic);
		}
		if (update.wantProgress !== undefined) {
			state.wantProgress = update.wantProgress;
		} else if (move === 'concede' && state.wantProgress < 1) {
			state.wantProgress = 1;
		}
		if (update.whereNext) state.whereNext = update.whereNext;
		state.lastInteractionTurn = turnCount;

		if (!isTerminalStatus(state.status)) state.status = deriveStanceStatus(state.patience);
		// `refusing` é a projeção da faixa ATUAL de afeto (`types.ts` L951-957), não
		// bandeira de mão única: o portão de S6.2 roda o tempo todo e também LIBERA
		// quem saiu de `nemesis` (vínculo reparado por saved_life/defended_them/
		// kept_promise…). Antes só havia o caminho de entrada, então um único beat
		// hostil parqueava o NPC fora de toda cena de diálogo para sempre.
		const npcAffection = affection[state.characterId];
		if (npcAffection !== undefined) state.status = applyAffectionGate(state, npcAffection).status;

		states[state.characterId] = state;
		charges.push({
			characterId: state.characterId,
			move,
			rawCost,
			cost,
			recovered,
			patienceBefore,
			patienceAfter: state.patience,
			statusBefore,
			statusAfter: state.status,
		});
		if (state.status === 'leaving' && statusBefore !== 'leaving') leavingIds.push(state.characterId);
		if (state.status === 'impatient' && statusBefore !== 'impatient') impatientIds.push(state.characterId);
	}

	return { states, charges, leavingIds, impatientIds, repeatRefusedIds, ignoredUpdates };
}

// ============================================================================
// Zerar a paciência — duas saídas, não uma
// ============================================================================

export interface DepartureInput {
	state: NpcSocialState;
	/** Este NPC é o ocupante declarado do local? (dono da loja, guarda da porta) */
	isLocationOccupant?: boolean;
	/** Afeto com o jogador — decide entre CONSEGUIU / DESISTIU / FOI CHAMADO. */
	affection?: number;
	/** Houve `repeat_refused` nesta cena contra ele? */
	hadRepeatRefused?: boolean;
}

export interface DepartureResult {
	state: NpcSocialState;
	/** `'silent'` (ficou no posto) ou `'withdrawn'` (saiu do local). */
	status: Extract<SocialStanceStatus, 'silent' | 'withdrawn'>;
	/** `true` em `silent`: segue em `participantIds` e no grid. */
	staysOnStage: boolean;
	/** `true` em `withdrawn`: sem isto o motor rejeita a saída (S1.2). */
	requiresWhereNext: boolean;
	/** Falta o `whereNext` obrigatório: reemitir com `SCENE PRESSURE: forced_exit`. */
	missingWhereNext: boolean;
	/** Qual das três saídas de [GUIDELINES §5.2] o MOTOR escolheu. */
	exitReason: 'objective_met' | 'objective_failed' | 'escalated';
	/** `Character.state` resultante: sempre `'idle'`. */
	characterState: 'idle';
}

/** Papéis com POSTO ficam; o resto vai embora. Calar-se não é sair do lugar. */
export function keepsPost(role: SocialRole, isLocationOccupant = false): boolean {
	return POSTED_ROLES.includes(role) || isLocationOccupant;
}

/**
 * O turno seguinte ao `leaving`: o motor escolhe entre `silent` (ficou no posto)
 * e `withdrawn` (saiu do local), e escolhe QUAL das três saídas de
 * [GUIDELINES §5.2] foi — o modelo só narra.
 */
export function resolveDeparture(input: DepartureInput): DepartureResult {
	const { state, isLocationOccupant = false, affection = 0, hadRepeatRefused = false } = input;
	const stays = keepsPost(state.role, isLocationOccupant);
	const status: 'silent' | 'withdrawn' = stays ? 'silent' : 'withdrawn';

	const exitReason: DepartureResult['exitReason'] =
		state.wantProgress >= 1
			? 'objective_met'
			: affection <= GAVE_UP_AFFECTION || hadRepeatRefused
				? 'objective_failed'
				: 'escalated';

	const next: NpcSocialState = { ...state, status, lastInteractionTurn: state.lastInteractionTurn };
	if (stays) {
		// `whereNext` é DISPENSADO: ele não foi a lugar nenhum. Exigi-lo era o defeito.
		delete next.whereNext;
	}
	// O relógio da cena morre com a cena; a bateria persiste.
	delete next.patienceClockId;

	return {
		state: next,
		status,
		staysOnStage: stays,
		requiresWhereNext: !stays,
		missingWhereNext: !stays && !state.whereNext,
		exitReason,
		characterState: 'idle',
	};
}

// ============================================================================
// Regeneração por ausência e reengajamento
// ============================================================================

export interface RegenResult {
	state: NpcSocialState;
	/** Quantos pontos a ausência devolveu. Reabrir a cena no mesmo turno devolve 0. */
	regen: number;
}

/**
 * `patience = min(patienceMax, patience + floor((turnCount − lastInteractionTurn) / 3))`.
 *
 * Preguiçosa: só roda quando o NPC volta ao palco. **Não** restaura — devolve
 * exatamente o que a ausência valeu, e `lastInteractionTurn` passa a ser agora.
 */
export function regeneratePatience(state: NpcSocialState, turnCount: number): RegenResult {
	const elapsed = Math.max(0, turnCount - state.lastInteractionTurn);
	const regen = Math.floor(elapsed / REGEN_TURNS_PER_POINT);
	if (regen <= 0) return { state: { ...state, lastInteractionTurn: turnCount }, regen: 0 };
	const patience = Math.min(state.patienceMax, state.patience + regen);
	return {
		state: { ...state, patience, lastInteractionTurn: turnCount },
		regen: patience - state.patience,
	};
}

/** Quanto a ausência devolveria AGORA, sem aplicar nada. */
export function pendingRegen(state: NpcSocialState, turnCount: number): number {
	const elapsed = Math.max(0, turnCount - state.lastInteractionTurn);
	return Math.floor(elapsed / REGEN_TURNS_PER_POINT);
}

/**
 * Sair de `silent` ou de `withdrawn` usa a MESMA regra: regen ≥ 2 e
 * `affection > −60`. Insistir não reabre; voltar depois, sim.
 */
export function canReengage(state: NpcSocialState, turnCount: number, affection = 0): boolean {
	if (!isTerminalStatus(state.status)) return true;
	// `refusing` não é reaberto por regeneração de paciência: quem o libera é o
	// portão de afeto (S6.2), aplicado ANTES desta checagem pelos donos do status
	// — por isso aqui ele aparece como `stillOut` só quando a faixa ainda é
	// `nemesis`.
	if (state.status === 'refusing') return false;
	if (affection <= REFUSING_AFFECTION) return false;
	return pendingRegen(state, turnCount) >= REENGAGE_MIN_REGEN;
}

export interface OpenSceneInput {
	states: Record<string, NpcSocialState>;
	/** Quem entrou no palco DEPOIS da deriva de cenário (S7). Ordem obrigatória. */
	participantIds: string[];
	turnCount: number;
	affection?: Record<string, number>;
}

export interface OpenSceneResult {
	states: Record<string, NpcSocialState>;
	/** Quem voltou de `silent`/`withdrawn` para `engaged`. */
	reengagedIds: string[];
	/** Quem continua fora da conversa (segue `silent`/`withdrawn`/`refusing`). */
	stillOutIds: string[];
	regen: Record<string, number>;
}

/**
 * Abre a cena: zera `topicsCovered` e `refusedDemands` e aplica a regeneração por
 * ausência.
 *
 * **Roda DEPOIS da deriva de cenário de S7** (§8, passos 4c → 4e). Invertido, a
 * regen levaria um `withdrawn` a `engaged` e a deriva não teria mais ninguém para
 * remover — é exatamente o que T7.4 falsifica.
 *
 * E, principalmente: **abrir a cena não restaura paciência.** O que entra aqui é
 * só o que a ausência devolveu.
 */
export function openSceneSocial(input: OpenSceneInput): OpenSceneResult {
	const { turnCount, affection = {} } = input;
	const states: Record<string, NpcSocialState> = { ...input.states };
	const reengagedIds: string[] = [];
	const stillOutIds: string[] = [];
	const regen: Record<string, number> = {};

	for (const id of input.participantIds) {
		const current = states[id];
		if (!current) continue;
		const npcAffection = affection[id] ?? 0;
		// S6.2: `refusing` É o portão de afeto, e o portão vale para a faixa ATUAL.
		// Aplicá-lo ANTES de `canReengage` libera quem saiu de `nemesis`; sem isso
		// `canReengage` devolve false para `refusing` para sempre, o NPC fica
		// parqueado em `stillOutIds` e o status nunca é recomputado. A liberação não
		// exige regeneração (isso é a regra de `silent`/`withdrawn`, S1.2): ela
		// re-deriva a postura da paciência corrente, como `applyAffectionGate` faz.
		const gated = applyAffectionGate(current, npcAffection);
		const wasTerminal = isTerminalStatus(current.status);
		const reengages = canReengage(gated, turnCount, npcAffection);

		if (wasTerminal && !reengages) {
			stillOutIds.push(id);
			regen[id] = 0;
			continue;
		}

		const regenerated = regeneratePatience(current, turnCount);
		const state: NpcSocialState = {
			...regenerated.state,
			topicsCovered: [],
			refusedDemands: [],
		};
		regen[id] = regenerated.regen;

		if (npcAffection <= REFUSING_AFFECTION) {
			state.status = 'refusing';
			stillOutIds.push(id);
		} else {
			state.status = deriveStanceStatus(state.patience);
			if (wasTerminal) reengagedIds.push(id);
		}

		states[id] = state;
	}

	return { states, reengagedIds, stillOutIds, regen };
}

// ============================================================================
// Mudança de faixa (S6 → S1)
// ============================================================================

export interface PatienceMaxChange {
	state: NpcSocialState;
	previousMax: number;
	nextMax: number;
	/** `patience += ΔpatienceMax`, com clamp. NUNCA restaura. */
	delta: number;
}

/**
 * A faixa de afeto mudou (S6) ⇒ `patienceMax` é recalculado e a **diferença** é
 * aplicada à paciência corrente:
 *
 * ```
 * patience = clamp(patience + (patienceMaxNovo − patienceMaxAntigo), 0, patienceMaxNovo)
 * ```
 *
 * Vale nos dois sentidos. Restaurar ao novo máximo abriria o mesmo buraco que
 * T1.5 falsifica: bastaria um presente para zerar o custo de todas as perguntas
 * anteriores.
 */
export function applyBandChangeToPatience(
	state: NpcSocialState,
	bond?: { affection?: number; trust?: number }
): PatienceMaxChange {
	const previousMax = state.patienceMax;
	const nextMax = computePatienceMax(state.role, bond);
	const delta = nextMax - previousMax;
	const patience = clamp(state.patience + delta, 0, nextMax);
	const next: NpcSocialState = { ...state, patience, patienceMax: nextMax };
	if (!isTerminalStatus(next.status)) next.status = deriveStanceStatus(patience);
	return { state: next, previousMax, nextMax, delta };
}

/** `nemesis` não abre cena de diálogo. Portão de S6.2 projetado em S1. */
export function applyAffectionGate(state: NpcSocialState, affection: number): NpcSocialState {
	if (affection <= REFUSING_AFFECTION) {
		if (state.status === 'refusing') return state;
		return { ...state, status: 'refusing' };
	}
	if (state.status !== 'refusing') return state;
	return { ...state, status: deriveStanceStatus(state.patience) };
}

/** Uma cena de diálogo só abre com quem não está em `refusing`. */
export function canOpenDialogue(state: NpcSocialState): boolean {
	return state.status !== 'refusing';
}

// ============================================================================
// Paciência × orçamento de cena (S1.8)
// ============================================================================

export type SceneWinner = 'patience' | 'budget' | 'none';

/**
 * Quem vence quando a paciência zera e o orçamento estoura no mesmo turno:
 * **a paciência**. O NPC fala a última linha; só então a cena fecha. Uma saída de
 * NPC é mais concreta e mais informativa que um corte do mundo.
 *
 * `'none'` quando nenhum dos dois disparou — a cena simplesmente continua.
 */
export function resolveSceneConflict(params: { anyLeaving: boolean; spent: number; hardLimit: number }): SceneWinner {
	if (params.anyLeaving) return 'patience';
	return params.spent >= params.hardLimit ? 'budget' : 'none';
}
