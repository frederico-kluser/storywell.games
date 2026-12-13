/**
 * @fileoverview Contrato do modo OFFLINE do storywell.games.
 *
 * O modo offline troca o "Mestre" de nuvem por uma dupla local:
 *
 *  1. **modelo de decisão** (`d1-2B`, `/v1/systemone`) — responde perguntas
 *     tipadas (`noul`, `choice`, `score`) em um único forward pass;
 *  2. **modelo de prosa** (`LFM3-1.7B`, `/v1/chat/completions`) — escreve a
 *     narração a partir de um micro-prompt escolhido pelo motor.
 *
 * A regra de ouro continua a do repositório: **o modelo emite rótulos; o motor
 * calcula números**. Nada aqui importa React, DOM, rede ou `Date.now()` — é o
 * contrato que os módulos puros (prompts, narrativa, decisão) e o runtime
 * (Electron/Node) compartilham.
 *
 * @module services/offline/contracts
 */

import type {
	ActionOption,
	ActionOutcome,
	ActionVerdict,
	BondEventKind,
	DifficultyRung,
	GameState,
	Language,
	MemoryKind,
	OutcomeDegree,
	OutcomeEffect,
	OutcomePosition,
	RefusalReason,
	SceneKind,
	SocialMove,
} from '../../types';

// ============================================================================
// PROMPTS
// ============================================================================

/** 8 modos de mestragem. O d1-2B escolhe UM por turno. */
export type GmPromptId =
	| 'GM_EXPLORATION_ATMOSPHERE'
	| 'GM_SOCIAL_NEGOTIATION'
	| 'GM_COMBAT_TACTICAL_EXCHANGE'
	| 'GM_COMBAT_CLIMAX_DECISION_BEAT'
	| 'GM_CRITICAL_MOMENT_PIVOT'
	| 'GM_STEALTH_INFILTRATION'
	| 'GM_DOWNTIME_REFLECTION'
	| 'GM_VETO_RECOVERY_OR_TRANSLATE';

/** 4 modos de opções de ação. */
export type OptionsPromptId =
	'OPTIONS_STANDARD_5' | 'OPTIONS_COMBAT_DECISION_3' | 'OPTIONS_SOCIAL_PRESSURE_5' | 'OPTIONS_CRITICAL_DILEMMA';

/** 3 módulos enxutos de criação de mundo. */
export type WorldPromptId = 'WORLD_BLUEPRINT_AND_SCENE' | 'WORLD_PLAYER_AND_NPCS' | 'WORLD_OPENING_HOOKS_AND_GRID';

/** 4 rotinas de manutenção/estado. */
export type MaintenancePromptId =
	'STATE_ENTITY_DIFF' | 'MEMORY_COMPACT_SUMMARIZER' | 'SCENE_ARC_COMPRESSOR' | 'GRID_DELTA_UPDATE';

/** 5 prompts de mídia e reparo. */
export type MediaPromptId =
	| 'IMAGE_SCENE_COMPOSER'
	| 'IMAGE_NPC_PORTRAIT_SHEET'
	| 'REPAIR_AGENCY_VIOLATION'
	| 'REPAIR_DEGREE_MISMATCH'
	| 'REPAIR_LANGUAGE_DRIFT';

/** 6 micro-blocos injetáveis, um por grau sorteado pelo motor. */
export type OutcomeBlockId =
	| 'OUTCOME_CRITICAL_FAILURE'
	| 'OUTCOME_FAILURE_FORWARD'
	| 'OUTCOME_PARTIAL'
	| 'OUTCOME_SUCCESS_AT_COST'
	| 'OUTCOME_SUCCESS'
	| 'OUTCOME_CRITICAL_SUCCESS';

export type PromptId =
	GmPromptId | OptionsPromptId | WorldPromptId | MaintenancePromptId | MediaPromptId | OutcomeBlockId;

export type PromptFamily = 'gm' | 'options' | 'world' | 'maintenance' | 'media' | 'outcome';

/** Grau já resolvido pelo motor: a LLM não decide nada disto. */
export interface PromptOutcome {
	degree: OutcomeDegree;
	position: OutcomePosition;
	effect: OutcomeEffect;
	/** Consequência concreta do `success_at_cost`/`partial`, escrita pelo motor. */
	cost?: string;
	advancedClockIds?: string[];
}

/** O que o compositor entrega ao provedor de texto. */
export interface PromptBuildInput {
	context: SceneContext;
	outcome?: PromptOutcome;
	/**
	 * Diretriz curta da estrutura narrativa (recompensa/exploração/tensão).
	 * É injetada como DADO, nunca como regra nova.
	 */
	directive?: string;
	/** Entrada específica da família (opções anteriores, trecho a reparar…). */
	payload?: Record<string, unknown>;
}

export interface BuiltPrompt {
	id: PromptId;
	family: PromptFamily;
	/** Bloco estável (persona + regras do modo), primeiro na ordem do prompt. */
	system: string;
	/** Bloco semi-estático + dinâmico + saída, na ordem que o KV cache aproveita. */
	user: string;
	maxTokens: number;
	temperature: number;
	thinking: boolean;
	/** Estimativa em tokens (~4 caracteres por token, conservador para inglês). */
	estimatedTokens: number;
}

export type PromptBuilder = (input: PromptBuildInput) => { system: string; user: string };

export interface PromptDefinition {
	id: PromptId;
	family: PromptFamily;
	/** Faixa alvo de tokens do prompt inteiro (projeto: 300–650). */
	targetTokens: [number, number];
	maxTokens: number;
	temperature: number;
	thinking: boolean;
	build: PromptBuilder;
}

// ============================================================================
// CONTEXTO DE CENA (o "facilitador" da LLM pequena)
// ============================================================================

export type PatienceBand = 'calm' | 'guarded' | 'tense' | 'exhausted';
export type BondBand = 'hostile' | 'cold' | 'neutral' | 'warm' | 'bonded';
export type HpBand = 'wounded' | 'bloodied' | 'stable' | 'full';

/** O que a LLM precisa saber de um personagem EM CENA — nada de números crus. */
export interface SceneCharacterContext {
	id: string;
	name: string;
	role: 'player' | 'npc';
	description: string;
	/** O que este NPC quer desta conversa/cena (S1 `want`). */
	want?: string;
	patience?: { band: PatienceBand; current: number; max: number };
	bond?: { band: BondBand; affection: number; trust: number; fear: number };
	status?: string;
	hpBand?: HpBand;
	/** Fala característica curta para a LLM imitar (voz do NPC). */
	voiceHint?: string;
}

export interface SceneClockContext {
	id: string;
	name: string;
	filled: number;
	segments: number;
	hidden: boolean;
	payoff: string;
}

export interface SceneContext {
	language: Language;
	storyTitle: string;
	genre?: string;
	universe?: string;
	location: {
		id: string;
		name: string;
		description: string;
		exits: string[];
	};
	scene: {
		id: string;
		kind: SceneKind;
		status: 'active' | 'closing' | 'closed';
		objective: string;
		spent: number;
		softLimit: number;
		hardLimit: number;
		clocks: SceneClockContext[];
	};
	player: SceneCharacterContext;
	onStage: SceneCharacterContext[];
	/** 4–6 memórias já filtradas (S5). */
	memories: string[];
	/** Últimos 2–3 acontecimentos resumidos (não o histórico inteiro). */
	recentBeats: string[];
	/** Plano da estrutura narrativa para este turno. */
	arc: NarrativePlan;
	/** Fatos verificáveis para o auditor (NPC morto, item ausente…). */
	facts?: string[];
}

/** Entrada do construtor de contexto (`services/offline/context.ts`). */
export interface BuildSceneContextInput {
	story: GameState;
	language: Language;
	plan: NarrativePlan;
	/** Memórias já filtradas (quando o reranker do d1 rodou). */
	memories?: string[];
	/** Beats já resumidos (quando o save tem histórico melhor). */
	recentBeats?: string[];
	/** Fatos adicionais verificáveis (testes/integração). */
	extraFacts?: string[];
}

// ============================================================================
// ESTRUTURA NARRATIVA (recompensa × exploração)
// ============================================================================

export type ArcAct = 1 | 2 | 3 | 4 | 5;

export type NarrativeBeat = 'hook' | 'inciting' | 'rising' | 'midpoint' | 'crisis' | 'climax' | 'resolution';

export type RewardKind = 'discovery' | 'loot' | 'ally' | 'knowledge' | 'power' | 'safety';

export type ExplorationKind = 'travel' | 'investigate' | 'social' | 'rest';

/** Modo de cena que o diretor propõe; o d1-2B pode escolher outro (o motor arbitra). */
export type OfflineSceneMode =
	'exploration' | 'social' | 'combat' | 'climax' | 'stealth' | 'downtime' | 'veto_recovery' | 'critical_pivot';

/**
 * Plano do turno: é isto que impede a história de virar "só combate" ou
 * "só passeio". O motor mantém dívidas de recompensa/exploração e o prompt
 * recebe uma diretriz curta.
 */
export interface NarrativePlan {
	act: ArcAct;
	beat: NarrativeBeat;
	turn: number;
	sceneIndex: number;
	/** Tensão alvo 1–5 (1 calmo, 5 clímax). */
	tension: 1 | 2 | 3 | 4 | 5;
	reward: {
		pacing: 'none' | 'small' | 'meaningful' | 'major';
		kind: RewardKind;
		reason: string;
	};
	exploration: {
		allowed: boolean;
		kind: ExplorationKind;
		reason: string;
	};
	modeBias: OfflineSceneMode;
	/** Diretriz de 1–2 frases para injetar no micro-prompt. */
	directive: string;
	balance: {
		/** Pesos desejados 0–1; a soma não precisa ser 1 (pressão é à parte). */
		reward: number;
		exploration: number;
		pressure: number;
	};
}

/** Estado persistido do diretor (vai no save; pequeno e auditável). */
export interface NarrativeState {
	act: ArcAct;
	beat: NarrativeBeat;
	turn: number;
	sceneIndex: number;
	/** Turnos desde a última recompensa entregue. */
	turnsSinceReward: number;
	/** Turnos desde a última exploração livre. */
	turnsSinceExploration: number;
	/** Modos recentes (máx. 6) para evitar repetição. */
	recentModes: OfflineSceneMode[];
	recentRewards: RewardKind[];
	/** Dívida acumulada: > 0 significa que o próximo turno DEVE pagar. */
	rewardDebt: number;
	explorationDebt: number;
	/** Histórico curto de graus (para a curva de tensão). */
	degreeHistory: OutcomeDegree[];
}

export interface NarrativeStepInput {
	state: NarrativeState;
	/** Grau do turno anterior (undefined no primeiro turno). */
	lastOutcome?: OutcomeDegree;
	/** A cena anterior fechou (mudança de local/objetivo). */
	sceneEnded?: boolean;
	/** O modelo/d1 escolheu um modo? O diretor pode vetar/rebaixar. */
	requestedMode?: OfflineSceneMode;
}

// ============================================================================
// DECISÃO (d1-2B / System One)
// ============================================================================

export interface NoulQuestion {
	type: 'noul';
	instructions: string;
}

export interface ChoiceQuestion {
	type: 'choice';
	instructions: string;
	/** chave da opção → descrição (a descrição melhora a decisão). */
	criteria: Record<string, string | null>;
}

export interface ScoreQuestion {
	type: 'score';
	instructions: string;
	/** 2 a 10 níveis, do mais baixo para o mais alto. */
	criteria: string[];
}

export type DecisionQuestion = NoulQuestion | ChoiceQuestion | ScoreQuestion;

export interface NoulAnswer {
	type: 'noul';
	noul: number;
}

export interface ChoiceAnswer {
	type: 'choice';
	choice: string;
	probabilities: Record<string, number>;
	confidence: number;
}

export interface ScoreAnswer {
	type: 'score';
	score: number;
	legend: Record<string, string>;
	probabilities: Record<string, number>;
	confidence: number;
}

export type DecisionAnswer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export interface DecisionResult {
	answers: Record<string, DecisionAnswer>;
	model: string;
	latencyMs: number;
	inputTokens?: number;
}

export interface DecisionRequest {
	state: unknown;
	questions: Record<string, DecisionQuestion>;
	signal?: AbortSignal;
}

/** Provedor de decisão: d1 local no app; heurística determinística nos testes. */
export interface DecisionProvider {
	decide(request: DecisionRequest): Promise<DecisionResult>;
}

// ============================================================================
// TEXTO (LFM3 / llama-server)
// ============================================================================

export interface TextRequest {
	system: string;
	user: string;
	maxTokens: number;
	temperature: number;
	thinking: boolean;
	/** Pede ao servidor `response_format: { type: 'json_object' }`. */
	jsonMode?: boolean;
	jsonSchema?: Record<string, unknown>;
	signal?: AbortSignal;
}

export interface TextResult {
	text: string;
	reasoning?: string;
	promptTokens?: number;
	predictedTokens?: number;
}

export interface TextProvider {
	generate(request: TextRequest): Promise<TextResult>;
}

// ============================================================================
// RESULTADO DO TURNO
// ============================================================================

export interface ChanceBand {
	degree: OutcomeDegree;
	/** 0–1; a soma das bandas é 1. */
	probability: number;
}

export interface TurnChances {
	rung: DifficultyRung;
	goodChance: number;
	badChance: number;
	bands: ChanceBand[];
	source: 'model' | 'blend' | 'engine';
	confidence: number;
	notes: string[];
}

export interface TurnVeto {
	impossible: boolean;
	probability: number;
	verdict: ActionVerdict;
	reason?: RefusalReason;
	confidence: number;
}

export interface TurnDecision {
	rung: DifficultyRung;
	rungConfidence: number;
	rungSource: TurnChances['source'];
	veto: TurnVeto;
	mode: OfflineSceneMode;
	modeConfidence: number;
	position: OutcomePosition;
	effect: OutcomeEffect;
	targetId?: string;
	critical: { active: boolean; tension: 1 | 2 | 3 | 4 | 5 };
	background: {
		heavyContext: boolean;
		gridUpdate: boolean;
		image: 'none' | 'scene' | 'portrait';
		audio: boolean;
	};
	labels: {
		socialMoves: { npcId: string; move: SocialMove; confidence: number }[];
		bondEvent?: { npcId: string; kind: BondEventKind; confidence: number };
		clock?: { id: string; delta: number; confidence: number };
		memory: { shouldWrite: boolean; kind?: MemoryKind; confidence: number };
	};
	/** Perguntas enviadas (telemetria auditável). */
	questions: Record<string, DecisionQuestion>;
}

export interface TurnAudit {
	degreeRespected: boolean;
	agencyPreserved: boolean;
	languageKept: boolean;
	factsRespected: boolean;
	repairs: Array<'agency' | 'degree' | 'language'>;
}

export interface OfflineTurnResult {
	narration: string;
	outcome: ActionOutcome;
	decision: TurnDecision;
	chances: TurnChances;
	/** Sorteio determinístico que caiu na faixa (auditoria). */
	roll: number;
	audit: TurnAudit;
	promptId: GmPromptId;
	plan: NarrativePlan;
	/** Estado do diretor para persistir no save (o turno seguinte lê daqui). */
	narrativeState: NarrativeState;
	usage: {
		decisionLatencyMs: number;
		textLatencyMs: number;
		promptTokens?: number;
		predictedTokens?: number;
	};
}

// ============================================================================
// ENTRADA DO TURNO
// ============================================================================

export interface OfflineTurnInput {
	story: GameState;
	language: Language;
	/** Ação do jogador: opção escolhida, ação digitada ou fala. */
	action: {
		text: string;
		kind: 'option' | 'custom';
		option?: ActionOption;
	};
	seed?: string;
	signal?: AbortSignal;
}
