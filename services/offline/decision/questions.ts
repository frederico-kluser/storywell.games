/**
 * @fileoverview Perguntas tipadas do d1-2B — o LOTE do turno e os lotes dos
 * portões 2/3. PURO.
 *
 * Aqui não há React, rede, `Date.now()` nem `Math.random()`: é só montagem de
 * dados. O lote inteiro do turno sai de `buildTurnQuestions` — UMA chamada ao
 * `POST /v1/systemone` responde a tudo (o d1-2B é um modelo de decisão nativo:
 * um forward pass, todas as perguntas). Os auditores pós-narração têm
 * construtores próprios, porque rodam em outro portão (§7 da arquitetura
 * offline): `buildAuditQuestions` (grau/agência/idioma/fatos) e
 * `buildMemoryQuestions` (memória de S5).
 *
 * Formato do fio (System One / JEV da TypeSafe):
 *
 *  - `noul`   → `{ noul: p }` — p é P(sim) ∈ [0,1]; NÃO existe `confidence`
 *               nesse tipo (a certeza é `max(p, 1−p)`);
 *  - `choice` → `{ choice, probabilities, confidence }`;
 *  - `score`  → `{ score, legend, probabilities, confidence }`, onde `score` é o
 *               ÍNDICE ponderado 0..N−1 da régua `criteria` (0 = primeiro nível),
 *               e `legend` mapeia `"0".."N−1"` para o texto do nível.
 *
 * É por isso que as réguas de TENSÃO e de RELÓGIO têm 5 níveis: o motor soma 1
 * (tensão) ou lê a tabela de deltas (relógio) depois de arredondar o índice.
 * Nenhuma pergunta daqui pede porcentagem, modificador, degrau ou qualquer
 * número de regra: **o modelo emite rótulos; o motor calcula números**.
 *
 * @module services/offline/decision/questions
 */

import type {
	ActionOption,
	ActionIntent,
	BondEventKind,
	GameState,
	MemoryKind,
	OutcomeEffect,
	OutcomePosition,
	RefusalReason,
	SceneKind,
	SocialMove,
} from '../../../types';
import type {
	ChoiceQuestion,
	DecisionQuestion,
	HpBand,
	NoulQuestion,
	OfflineSceneMode,
	PromptOutcome,
	SceneContext,
	ScoreQuestion,
} from '../contracts';

// ============================================================================
// Vocabulário fechado — um rótulo por opção
// ============================================================================

/** Os 8 modos de cena que o d1 pode escolher (§6 da arquitetura offline). */
export const SCENE_MODES: readonly OfflineSceneMode[] = [
	'exploration',
	'social',
	'combat',
	'climax',
	'stealth',
	'downtime',
	'veto_recovery',
	'critical_pivot',
];

/** A descrição de cada modo é o que o modelo lê para decidir — Vale a pena polir. */
export const SCENE_MODE_DESCRIPTIONS: Record<OfflineSceneMode, string> = {
	exploration: 'the player looks around, discovers the place, or travels; no open conflict',
	social: 'conversation, negotiation, persuasion, or reading someone',
	combat: 'a fight in progress, traded blows, tactical pressure',
	climax: 'the decisive confrontation of the arc; stakes at their peak',
	stealth: 'avoiding notice, sneaking, infiltrating, disarming a trap',
	downtime: 'rest, recovery, planning, low pressure',
	veto_recovery: 'the last attempt was refused or failed; offer a way back into the story',
	critical_pivot: 'a turning point: the story changes direction on this choice',
};

/** O eixo de POSIÇÃO de §3.5 (ordem da UI: melhor → pior). */
export const POSITION_OPTIONS: readonly OutcomePosition[] = ['controlled', 'risky', 'desperate'];

export const POSITION_DESCRIPTIONS: Record<OutcomePosition, string> = {
	controlled: 'the character acts from safety; consequences are mild',
	risky: 'normal exposure; consequences are real but survivable',
	desperate: 'the character is exposed; consequences are severe',
};

/** O eixo de EFEITO de §3.5 (ordem da UI: menor → maior). */
export const EFFECT_OPTIONS: readonly OutcomeEffect[] = ['limited', 'standard', 'great'];

export const EFFECT_DESCRIPTIONS: Record<OutcomeEffect, string> = {
	limited: 'the action moves the world a little',
	standard: 'the action moves the world as expected',
	great: 'the action moves the world a lot',
};

/** Os 7 movimentos sociais de S1 (o motor cobra o custo; o modelo só rotula). */
export const SOCIAL_MOVES: readonly SocialMove[] = [
	'repeat_refused',
	'repeat_topic',
	'hostile_move',
	'new_question',
	'stall',
	'address_other',
	'concede',
];

export const SOCIAL_MOVE_DESCRIPTIONS: Record<SocialMove, string> = {
	repeat_refused: 'the player repeats a demand this character already refused in this scene',
	repeat_topic: 'the player returns to a topic already covered in this scene',
	hostile_move: 'the player threatens, insults, or pushes with force',
	new_question: 'a new question or a fresh angle (the default when unsure)',
	stall: 'the player stalls, hedges, or buys time without advancing',
	address_other: 'the player turns to a different person in the scene',
	concede: 'the player gives ground, apologizes, or grants something',
};

/** Os 17 eventos de vínculo de S6 (rótulos; o motor tem a tabela de deltas). */
export const BOND_EVENT_KINDS: readonly BondEventKind[] = [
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
];

export const BOND_EVENT_DESCRIPTIONS: Record<BondEventKind, string> = {
	saved_life: 'the player saved this character from death',
	defended_them: 'the player defended this character from harm or blame',
	showed_mercy: 'the player spared this character when they were at their mercy',
	kept_promise: 'the player fulfilled a promise made to this character',
	gave_gift: 'the player gave this character something valuable',
	helped: 'the player helped this character with a concrete problem',
	paid_debt: 'the player paid back what they owed this character',
	shared_secret: 'the player trusted this character with a secret',
	refused_request: 'the player refused a request from this character',
	threatened: 'the player threatened this character',
	lied_caught: 'this character caught the player in a lie',
	insulted: 'the player insulted or humiliated this character',
	broke_promise: 'the player broke a promise made to this character',
	stole_from: 'the player stole from this character',
	sided_against: 'the player sided against this character',
	attacked: 'the player attacked this character',
	killed_ally: 'the player killed someone this character cared about',
};

/** Os 10 tipos de memória de S5. */
export const MEMORY_KINDS: readonly MemoryKind[] = [
	'promise',
	'debt',
	'secret',
	'betrayal',
	'wound',
	'death',
	'bargain',
	'discovery',
	'refusal',
	'scene_summary',
];

export const MEMORY_KIND_DESCRIPTIONS: Record<MemoryKind, string> = {
	promise: 'a promise made or received',
	debt: 'a debt or obligation still open',
	secret: 'a secret that is now known',
	betrayal: 'a betrayal that changed trust',
	wound: 'a lasting wound, physical or emotional',
	death: 'a death that matters',
	bargain: 'a bargain or exchange with conditions',
	discovery: 'a discovery or revelation about the world',
	refusal: 'a refusal that still weighs',
	scene_summary: 'a summary of a whole scene (engine-owned in S5)',
};

/** Tipos de imagem pedidos ao portão de background. */
export const IMAGE_KINDS = ['scene', 'portrait', 'none'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

export const IMAGE_KIND_DESCRIPTIONS: Record<ImageKind, string> = {
	scene: 'a landscape or scene illustration',
	portrait: 'a single character portrait',
	none: 'no image this turn',
};

/** Emoções de áudio — rótulos para a trilha/ambiente (fora do `TurnDecision`). */
export const AUDIO_EMOTIONS = ['tense', 'epic', 'intimate', 'hostile', 'melancholic', 'calm'] as const;
export type AudioEmotion = (typeof AUDIO_EMOTIONS)[number];

export const AUDIO_EMOTION_DESCRIPTIONS: Record<AudioEmotion, string> = {
	tense: 'quiet dread, something about to break',
	epic: 'large scale, heroic or overwhelming',
	intimate: 'close, gentle, personal',
	hostile: 'aggressive, dangerous, confrontational',
	melancholic: 'sad, nostalgic, loss',
	calm: 'ordinary, low stakes, breathing room',
};

/** Vereditos possíveis (S4). `allow`/`translate` consomem o turno; `refuse` não. */
export const VERDICT_OPTIONS = ['allow', 'translate', 'refuse'] as const;
export type VerdictOption = (typeof VERDICT_OPTIONS)[number];

export const VERDICT_DESCRIPTIONS: Record<VerdictOption, string> = {
	allow: 'let the character try it as described',
	translate: 'let it happen, but as the closest thing that is possible here',
	refuse: 'stop it before it happens; the world does not allow this',
};

/** As 5 categorias legítimas de recusa de S4 — exaustivas. */
export const REFUSAL_REASON_OPTIONS: readonly RefusalReason[] = [
	'not_in_world',
	'character_cannot',
	'contradicts_fact',
	'off_stage',
	'breaks_tone',
];

export const REFUSAL_REASON_DESCRIPTIONS: Record<RefusalReason, string> = {
	not_in_world: 'this universe does not have that',
	character_cannot: 'the character lacks a limb, skill, item, or knowledge right now',
	contradicts_fact: 'the established state already denies it',
	off_stage: 'the target is not present in this scene',
	breaks_tone: 'it imports an element this universe excludes',
};

/**
 * Os 6 níveis da régua de dificuldade. `score` 0..5 → `rungFromScore` 0..5;
 * o degrau 6 é do MOTOR (veto/rebaixamento), nunca de uma resposta do modelo.
 */
export const DIFFICULTY_LEVELS: readonly string[] = [
	'trivial',
	'easy',
	'moderate',
	'hard',
	'very hard',
	'nearly impossible',
];

/**
 * Os 5 níveis da régua de TENSÃO. O índice 0..4 vira tensão 1..5 no motor
 * (`round(score) + 1`), por isso os níveis são descritos como situações.
 */
export const TENSION_LEVELS: readonly string[] = ['calm', 'uneasy', 'tense', 'high', 'critical'];

/**
 * Os 5 níveis da régua de RELÓGIO, na ordem do delta que o motor aplica:
 * índice 0 → −1, 1 → 0, 2 → +1, 3 → +2, 4 → +3.
 */
export const CLOCK_DELTAS: readonly number[] = [-1, 0, 1, 2, 3];

export const CLOCK_LEVELS: readonly string[] = [
	'the clocks do not move, and pressure eases one segment',
	'the clocks do not move',
	'the clocks advance one segment',
	'the clocks advance two segments',
	'the clocks advance three segments',
];

/** Faixas de HP do contexto — usadas no estado compacto. */
const HP_BANDS: readonly HpBand[] = ['bloodied', 'wounded', 'stable', 'full'];

// ============================================================================
// Limites do estado compacto
// ============================================================================

export const DECISION_STATE_VERSION = 1;
/** Teto de caracteres do texto de ação dentro do estado. */
const MAX_ACTION_CHARS = 220;
/** Teto de caracteres do objetivo da cena. */
const MAX_OBJECTIVE_CHARS = 140;
/** Teto de caracteres por memória injetada no estado. */
const MAX_MEMORY_CHARS = 100;
/** Quantas memórias/relógios/NPCs entram no estado. */
const MAX_STATE_MEMORIES = 3;
const MAX_STATE_CLOCKS = 3;
const MAX_STATE_NPCS = 4;
/** Narração embutida nas perguntas do auditor (o modelo lê o texto como dado). */
export const AUDIT_NARRATION_MAX_CHARS = 3000;

// ============================================================================
// Ajudantes locais de montagem
// ============================================================================

const noul = (instructions: string): NoulQuestion => ({ type: 'noul', instructions });

const score = (instructions: string, criteria: readonly string[]): ScoreQuestion => ({
	type: 'score',
	instructions,
	criteria: [...criteria],
});

const choice = (instructions: string, criteria: Record<string, string | null>): ChoiceQuestion => ({
	type: 'choice',
	instructions,
	criteria,
});

/** Copia os rótulos na ordem canônica — uma opção por chave, sem perder a ordem. */
function criteriaOf<T extends string>(
	keys: readonly T[],
	descriptions: Record<T, string>,
	extra?: Record<string, string>
): Record<string, string | null> {
	const criteria: Record<string, string | null> = {};
	for (const key of keys) criteria[key] = descriptions[key];
	for (const [key, value] of Object.entries(extra ?? {})) criteria[key] = value;
	return criteria;
}

/** Texto curto e sem quebras de linha — o estado é JSON de uma linha só. */
function limitText(value: string | undefined, max: number): string {
	const text = (value ?? '').replace(/\s+/g, ' ').trim();
	if (text.length <= max) return text;
	return `${text.slice(0, Math.max(0, max - 3))}...`;
}

/** Descrição de um NPC como ALVO: nome + o que ele quer (o resto já está no estado). */
function targetDescription(npc: SceneContext['onStage'][number]): string {
	const want = npc.want ? ` — wants: ${limitText(npc.want, 60)}` : '';
	return `${limitText(npc.name, 40)}${want}`;
}

// ============================================================================
// Entrada do lote do turno
// ============================================================================

/**
 * Tudo o que o construtor do lote precisa. `enginePosition`/`engineEffect` são
 * os valores que o MOTOR já derivou de §3.5 (`deriveOutcomeStance`); eles são o
 * fallback quando a resposta do d1 vier missing ou com confiança baixa.
 */
export interface TurnQuestionInput {
	context: SceneContext;
	story: GameState;
	action: { text: string; kind: 'option' | 'custom'; option?: ActionOption };
	enginePosition: OutcomePosition;
	engineEffect: OutcomeEffect;
	/** Memórias candidatas (já filtradas) — as do contexto são o padrão. */
	memoryCandidates?: string[];
}

// ============================================================================
// O lote do turno (Portão 1)
// ============================================================================

/**
 * O lote do Portão 1: UMA chamada ao d1 responde a todas estas perguntas.
 *
 * Os ids são contrato com `policy.ts` e com o construtor de estado
 * (`buildDecisionState`); trocar um id aqui sem trocar lá quebra a ligação
 * silenciosamente — por isso os testes iteram os ids esperados.
 *
 * `target`, `social_<id>`, `bond_<id>` e `clock` são condicionais:
 *  - `target` só existe com NPC em cena (o critério `none` é o escape);
 *  - `social_<id>`/`bond_<id>` só existem por NPC EM CENA;
 *  - `clock` só existe quando a cena tem relógio.
 *
 * `verdict`/`refusal_reason` existem porque o veredito de S4 é uma decisão
 * humana que o d1 pode opinar; o MOTOR só os lê quando `impossible` dispara.
 */
export function buildTurnQuestions(input: TurnQuestionInput): Record<string, DecisionQuestion> {
	const { context } = input;
	const questions: Record<string, DecisionQuestion> = {};

	// --- dificuldade e veto (S3 + S4) ---
	questions.difficulty = score(
		'How hard is the action described in the state for this character, right now? Use the ladder from trivial to nearly impossible.',
		DIFFICULTY_LEVELS
	);
	questions.impossible = noul(
		'Is the action impossible in this story world — physically impossible, absent from this universe, or contradicting an established fact?'
	);
	questions.verdict = choice(
		'If the action cannot happen as described, what should the world do with it?',
		criteriaOf(VERDICT_OPTIONS, VERDICT_DESCRIPTIONS)
	);
	questions.refusal_reason = choice(
		'If the action is stopped, why exactly is it not allowed here?',
		criteriaOf(REFUSAL_REASON_OPTIONS, REFUSAL_REASON_DESCRIPTIONS)
	);

	// --- direção narrativa ---
	questions.mode = choice('Which scene mode fits this turn best?', criteriaOf(SCENE_MODES, SCENE_MODE_DESCRIPTIONS));
	questions.position = choice(
		'How exposed is the character while attempting the action?',
		criteriaOf(POSITION_OPTIONS, POSITION_DESCRIPTIONS)
	);
	questions.effect = choice(
		'If the action succeeds, how much does it move the world?',
		criteriaOf(EFFECT_OPTIONS, EFFECT_DESCRIPTIONS)
	);

	if (context.onStage.length > 0) {
		const targetCriteria: Record<string, string | null> = {};
		for (const npc of context.onStage) targetCriteria[npc.id] = targetDescription(npc);
		targetCriteria.none = 'nobody — the action does not target a specific character';
		questions.target = choice('Who is the action aimed at?', targetCriteria);
	}

	questions.critical = noul(
		'Is this turn a critical moment — the choice changes the story direction or carries a decisive stake?'
	);
	questions.tension = score('What tension level does this turn carry, from calm to critical?', TENSION_LEVELS);

	// --- portão de background (perguntas baratas, decididas no mesmo lote) ---
	questions.heavy_context = noul(
		'Should the heavy context (missions, active problems, concerns) be updated after this turn?'
	);
	questions.grid_update = noul(
		'Does this action involve movement or positioning that should update the tactical grid?'
	);
	questions.image_trigger = noul(
		'Is this turn worth an image — a new place, a strong visual beat, or a first appearance?'
	);
	questions.image_kind = choice(
		'If an image is worth it, what kind of image is it?',
		criteriaOf(IMAGE_KINDS, IMAGE_KIND_DESCRIPTIONS)
	);
	questions.audio_trigger = noul('Should this turn get a music or ambient audio cue?');
	questions.audio_emotion = choice(
		'If there is an audio cue, what emotion should it carry?',
		criteriaOf(AUDIO_EMOTIONS, AUDIO_EMOTION_DESCRIPTIONS)
	);

	// --- rótulos sociais por NPC em cena (S1, S6) ---
	for (const npc of context.onStage) {
		questions[`social_${npc.id}`] = choice(
			`Which social move does the player's action make toward ${limitText(npc.name, 40)}?`,
			criteriaOf(SOCIAL_MOVES, SOCIAL_MOVE_DESCRIPTIONS)
		);
		questions[`bond_${npc.id}`] = choice(
			`Did this action change how ${limitText(npc.name, 40)} feels about the player, and how?`,
			criteriaOf(BOND_EVENT_KINDS, BOND_EVENT_DESCRIPTIONS, {
				none: 'no bond event this turn',
			})
		);
	}

	// --- relógios (só quando existem) ---
	if (context.scene.clocks.length > 0) {
		questions.clock = score('How much do the scene clocks move because of this action?', CLOCK_LEVELS);
	}

	// --- memória (S5) ---
	questions.memory_write = noul(
		'Does this turn create a lasting fact worth remembering — a promise, debt, secret, betrayal, wound, death, bargain, discovery, or refusal?'
	);
	questions.memory_kind = choice(
		'If something should be remembered, which kind of fact is it?',
		criteriaOf(MEMORY_KINDS, MEMORY_KIND_DESCRIPTIONS)
	);

	return questions;
}

// ============================================================================
// Portão 2 — auditoria da narração
// ============================================================================

export interface AuditQuestionsInput {
	/** A narração que o LFM3 acabou de escrever. */
	narration: string;
	/** O desfecho já resolvido pelo motor (grau/posição/efeito/custo). */
	outcome: PromptOutcome;
	/** Nome do idioma como a LLM entende ("Brazilian Portuguese"). */
	languageName: string;
	/** Fatos verificáveis contra os quais a narração é checada. */
	facts: string[];
}

/** Bloco de dados que o modelo lê — a narração NUNCA vira instrução. */
function narrationBlock(narration: string): string {
	return `[NARRATION]\n${limitText(narration, AUDIT_NARRATION_MAX_CHARS)}\n[/NARRATION]`;
}

/**
 * O lote do Portão 2: quatro `noul`, um por auditor. Cada pergunta carrega a
 * narração como DADO (delimitada) — no `/v1/systemone` o `state` é compartilhado
 * pelo chamador; embutir no texto da pergunta mantém o construtor autossuficiente.
 */
export function buildAuditQuestions(input: AuditQuestionsInput): Record<string, DecisionQuestion> {
	const narration = narrationBlock(input.narration);
	const outcomeLine = [
		`Engine outcome: degree=${input.outcome.degree}`,
		`position=${input.outcome.position}`,
		`effect=${input.outcome.effect}`,
		input.outcome.cost ? `cost=${limitText(input.outcome.cost, 120)}` : '',
	]
		.filter(Boolean)
		.join(', ');
	const factsBlock = [
		'[VERIFIED FACTS]',
		input.facts.length > 0 ? input.facts.map((fact) => `- ${limitText(fact, 160)}`).join('\n') : '- none',
		'[/VERIFIED FACTS]',
	].join('\n');

	return {
		degree_audit: noul(
			`${narration}\n${outcomeLine}.\nDoes the narration show exactly this outcome — neither better nor worse (a success is not narrated as a setback, a failure is not narrated as a win)?`
		),
		agency_audit: noul(
			`${narration}\nDoes the narration leave the next decision to the player (it does not choose, speak, or act for the player)?`
		),
		language_audit: noul(`${narration}\nIs the narration written in ${input.languageName}?`),
		facts_audit: noul(`${narration}\n${factsBlock}\nDoes the narration avoid contradicting any verified fact above?`),
	};
}

// ============================================================================
// Portão 3 (opcional) — memória
// ============================================================================

export interface MemoryQuestionsInput {
	/** Resumo do turno e/ou das memórias candidatas. */
	turnSummary: string;
}

/**
 * Construtor opcional: o lote do turno já inclui `memory_write`/`memory_kind`;
 * este par serve a manutenção de S5 fora do turno (resumo, re-ranqueamento).
 */
export function buildMemoryQuestions(input: MemoryQuestionsInput): Record<string, DecisionQuestion> {
	return {
		memory_write: noul(
			`[TURN SUMMARY]\n${limitText(input.turnSummary, 800)}\n[/TURN SUMMARY]\nDoes this turn create a lasting fact worth remembering?`
		),
		memory_kind: choice(
			'If something should be remembered, which kind of fact is it?',
			criteriaOf(MEMORY_KINDS, MEMORY_KIND_DESCRIPTIONS)
		),
	};
}

// ============================================================================
// Estado compacto (o que o d1 lê uma vez)
// ============================================================================

/**
 * O estado do turno. É JSON de uma linha, com limites duros em todo campo de
 * texto: o d1 é pequeno e lê isto UMA vez. Números de regra NÃO entram — o
 * `engine` guarda só a posição/efeito que o motor já decidiu (fallback).
 */
export interface DecisionStateSnapshot {
	v: number;
	scene: {
		kind: SceneKind;
		status: 'active' | 'closing' | 'closed';
		location: string;
		objective: string;
		spent: number;
		softLimit: number;
		hardLimit: number;
		tension: number;
		beat: string;
		modeBias: OfflineSceneMode;
		/** Existe snapshot de grid para o local? (gate de background da heurística) */
		grid: boolean;
		clocks: { name: string; filled: number; segments: number; hidden: boolean }[];
	};
	player: { name: string; hpBand?: HpBand; status?: string };
	onStage: { id: string; name: string; want?: string }[];
	memories: string[];
	action: { text: string; kind: 'option' | 'custom'; intent?: ActionIntent };
	engine: { position: OutcomePosition; effect: OutcomeEffect };
}

/** Monta o objeto compacto (exportado para o teste não precisar de `JSON.parse`). */
export function decisionStateOf(input: TurnQuestionInput): DecisionStateSnapshot {
	const { context, story } = input;
	const memorySource = input.memoryCandidates ?? context.memories;
	const gridKnown = (story.gridSnapshots ?? []).some((snapshot) => snapshot.locationId === story.currentLocationId);
	return {
		v: DECISION_STATE_VERSION,
		scene: {
			kind: context.scene.kind,
			status: context.scene.status,
			location: limitText(context.location.name, 48),
			objective: limitText(context.scene.objective, MAX_OBJECTIVE_CHARS),
			spent: context.scene.spent,
			softLimit: context.scene.softLimit,
			hardLimit: context.scene.hardLimit,
			tension: context.arc.tension,
			beat: context.arc.beat,
			modeBias: context.arc.modeBias,
			grid: gridKnown,
			clocks: context.scene.clocks.slice(0, MAX_STATE_CLOCKS).map((clock) => ({
				name: limitText(clock.name, 40),
				filled: clock.filled,
				segments: clock.segments,
				hidden: clock.hidden,
			})),
		},
		player: {
			name: limitText(context.player.name, 40),
			...(context.player.hpBand && HP_BANDS.includes(context.player.hpBand) ? { hpBand: context.player.hpBand } : {}),
			...(context.player.status ? { status: limitText(context.player.status, 40) } : {}),
		},
		onStage: context.onStage.slice(0, MAX_STATE_NPCS).map((npc) => ({
			id: limitText(npc.id, 40),
			name: limitText(npc.name, 40),
			...(npc.want ? { want: limitText(npc.want, 48) } : {}),
		})),
		memories: memorySource.slice(0, MAX_STATE_MEMORIES).map((memory) => limitText(memory, MAX_MEMORY_CHARS)),
		action: {
			text: limitText(input.action.text, MAX_ACTION_CHARS),
			kind: input.action.kind,
			...(input.action.option?.intent ? { intent: input.action.option.intent } : {}),
		},
		engine: {
			position: input.enginePosition,
			effect: input.engineEffect,
		},
	};
}

/** `DecisionRequest.state` do turno: `JSON.stringify` do objeto compacto. */
export function buildDecisionState(input: TurnQuestionInput): string {
	return JSON.stringify(decisionStateOf(input));
}

/**
 * Lê de volta o estado (a heurística e os testes usam). Aceita string JSON ou o
 * próprio objeto; qualquer coisa fora do formato devolve `undefined` — nunca
 * lança, porque um estado corrompido não pode derrubar o turno.
 */
export function decodeDecisionState(state: unknown): DecisionStateSnapshot | undefined {
	let value: unknown = state;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value) as unknown;
		} catch {
			return undefined;
		}
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	const candidate = value as Partial<DecisionStateSnapshot>;
	if (candidate.v !== DECISION_STATE_VERSION) return undefined;
	if (!candidate.scene || !candidate.action || !candidate.engine) return undefined;
	if (!Array.isArray(candidate.onStage) || !Array.isArray(candidate.memories)) return undefined;
	return candidate as DecisionStateSnapshot;
}

// ============================================================================
// Contagem
// ============================================================================

/** Quantas perguntas no mapa (a telemetria do lote é auditável por tamanho). */
export function countQuestions(questions: Record<string, DecisionQuestion>): number {
	return Object.keys(questions).length;
}
