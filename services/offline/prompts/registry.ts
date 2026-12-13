/**
 * @fileoverview Registro e compositor dos micro-prompts locais.
 *
 * - `PROMPT_LIBRARY`: os 24 prompts chamáveis (8 GM + 4 opções + 3 mundo + 4
 *   manutenção + 5 mídia/reparo) indexados pelo id do contrato.
 * - `OUTCOME_BLOCKS`: os 6 blocos de grau, injetados um por narração.
 * - `buildPrompt`: devolve o prompt pronto + orçamento estimado, na ordem que o
 *   KV prefix cache aproveita.
 * - `selectGmPrompt`/`selectOptionsPrompt`: o MESMO mapeamento que o motor usa
 *   para escolher o micro-prompt do turno (o d1 propõe o modo; o motor decide o
 *   prompt).
 *
 * @module services/offline/prompts/registry
 */

import type {
	BuiltPrompt,
	GmPromptId,
	OfflineSceneMode,
	OptionsPromptId,
	OutcomeBlockId,
	PromptBuildInput,
	PromptDefinition,
	PromptFamily,
	PromptId,
} from '../contracts';
import type { SceneKind } from '../../../types';
import { GM_PROMPTS } from './gm';
import { OPTIONS_PROMPTS } from './options';
import { WORLD_PROMPTS } from './world';
import { MAINTENANCE_PROMPTS } from './maintenance';
import { MEDIA_PROMPTS } from './media';
import { OUTCOME_BLOCK_BY_DEGREE, OUTCOME_BLOCKS } from './outcome';
import { estimatePromptTokens } from './context';

export type CallablePromptId = Exclude<PromptId, OutcomeBlockId>;

export const PROMPT_LIBRARY = {
	...GM_PROMPTS,
	...OPTIONS_PROMPTS,
	...WORLD_PROMPTS,
	...MAINTENANCE_PROMPTS,
	...MEDIA_PROMPTS,
} satisfies Record<CallablePromptId, PromptDefinition>;

export { OUTCOME_BLOCKS, OUTCOME_BLOCK_BY_DEGREE };

/** Rótulos curtos para UI/documentação. */
export const PROMPT_LABELS: Record<PromptId, string> = {
	GM_EXPLORATION_ATMOSPHERE: 'Mestre · Exploração',
	GM_SOCIAL_NEGOTIATION: 'Mestre · Social',
	GM_COMBAT_TACTICAL_EXCHANGE: 'Mestre · Combate tático',
	GM_COMBAT_CLIMAX_DECISION_BEAT: 'Mestre · Clímax de combate',
	GM_CRITICAL_MOMENT_PIVOT: 'Mestre · Virada crítica',
	GM_STEALTH_INFILTRATION: 'Mestre · Furtividade',
	GM_DOWNTIME_REFLECTION: 'Mestre · Respiro',
	GM_VETO_RECOVERY_OR_TRANSLATE: 'Mestre · Recuperação de veto',
	OPTIONS_STANDARD_5: 'Opções · Padrão (5)',
	OPTIONS_COMBAT_DECISION_3: 'Opções · Combate (3)',
	OPTIONS_SOCIAL_PRESSURE_5: 'Opções · Pressão social (5)',
	OPTIONS_CRITICAL_DILEMMA: 'Opções · Dilema crítico',
	WORLD_BLUEPRINT_AND_SCENE: 'Mundo · Blueprint + cena',
	WORLD_PLAYER_AND_NPCS: 'Mundo · Jogador + NPCs',
	WORLD_OPENING_HOOKS_AND_GRID: 'Mundo · Abertura + grid',
	STATE_ENTITY_DIFF: 'Estado · Diff de entidades',
	MEMORY_COMPACT_SUMMARIZER: 'Estado · Memória compacta',
	SCENE_ARC_COMPRESSOR: 'Estado · Resumo de arco',
	GRID_DELTA_UPDATE: 'Estado · Delta do grid',
	IMAGE_SCENE_COMPOSER: 'Mídia · Cena visual',
	IMAGE_NPC_PORTRAIT_SHEET: 'Mídia · Retrato de NPC',
	REPAIR_AGENCY_VIOLATION: 'Reparo · Agência',
	REPAIR_DEGREE_MISMATCH: 'Reparo · Grau',
	REPAIR_LANGUAGE_DRIFT: 'Reparo · Idioma',
	OUTCOME_CRITICAL_FAILURE: 'Grau · Falha crítica',
	OUTCOME_FAILURE_FORWARD: 'Grau · Falha com avanço',
	OUTCOME_PARTIAL: 'Grau · Parcial',
	OUTCOME_SUCCESS_AT_COST: 'Grau · Sucesso com custo',
	OUTCOME_SUCCESS: 'Grau · Sucesso',
	OUTCOME_CRITICAL_SUCCESS: 'Grau · Sucesso crítico',
};

export function isCallablePrompt(id: PromptId): id is CallablePromptId {
	return id in PROMPT_LIBRARY;
}

export function getPromptDefinition(id: CallablePromptId): PromptDefinition {
	return PROMPT_LIBRARY[id];
}

/** Constrói o prompt e valida o orçamento de tokens. */
export function buildPrompt(id: CallablePromptId, input: PromptBuildInput): BuiltPrompt {
	const definition = PROMPT_LIBRARY[id];
	const { system, user } = definition.build(input);
	const estimatedTokens = estimatePromptTokens(system, user);
	return {
		id,
		family: definition.family,
		system,
		user,
		maxTokens: definition.maxTokens,
		temperature: definition.temperature,
		thinking: definition.thinking,
		estimatedTokens,
	};
}

export interface GmPromptSelection {
	mode: OfflineSceneMode;
	critical?: boolean;
	veto?: boolean;
	tension?: number;
}

/** Mapeia modo de cena → micro-prompt do Mestre. */
export function selectGmPrompt(selection: GmPromptSelection): GmPromptId {
	if (selection.veto) return 'GM_VETO_RECOVERY_OR_TRANSLATE';
	if (selection.critical) return 'GM_CRITICAL_MOMENT_PIVOT';
	switch (selection.mode) {
		case 'social':
			return 'GM_SOCIAL_NEGOTIATION';
		case 'combat':
			return (selection.tension ?? 0) >= 5 ? 'GM_COMBAT_CLIMAX_DECISION_BEAT' : 'GM_COMBAT_TACTICAL_EXCHANGE';
		case 'climax':
		case 'critical_pivot':
			return 'GM_CRITICAL_MOMENT_PIVOT';
		case 'stealth':
			return 'GM_STEALTH_INFILTRATION';
		case 'downtime':
			return 'GM_DOWNTIME_REFLECTION';
		case 'veto_recovery':
			return 'GM_VETO_RECOVERY_OR_TRANSLATE';
		case 'exploration':
		default:
			return 'GM_EXPLORATION_ATMOSPHERE';
	}
}

export interface OptionsPromptSelection {
	mode: OfflineSceneMode;
	sceneKind?: SceneKind;
	socialPressure?: boolean;
	critical?: boolean;
	combatDecision?: boolean;
}

/** Mapeia o estado do turno → micro-prompt de opções. */
export function selectOptionsPrompt(selection: OptionsPromptSelection): OptionsPromptId {
	if (selection.critical) return 'OPTIONS_CRITICAL_DILEMMA';
	if (selection.combatDecision || selection.mode === 'climax') return 'OPTIONS_COMBAT_DECISION_3';
	if (selection.socialPressure || selection.mode === 'social') return 'OPTIONS_SOCIAL_PRESSURE_5';
	return 'OPTIONS_STANDARD_5';
}

/** Manifesto para documentação/UI: família, rótulo e orçamento de cada prompt chamável. */
export interface PromptManifestEntry {
	id: CallablePromptId;
	family: PromptFamily;
	label: string;
	targetTokens: [number, number];
	maxTokens: number;
	thinking: boolean;
}

export const PROMPT_MANIFEST: PromptManifestEntry[] = (Object.keys(PROMPT_LIBRARY) as CallablePromptId[]).map((id) => {
	const definition = PROMPT_LIBRARY[id];
	return {
		id,
		family: definition.family,
		label: PROMPT_LABELS[id],
		targetTokens: definition.targetTokens,
		maxTokens: definition.maxTokens,
		thinking: definition.thinking,
	};
});

/** Total por família (para teste/documentação). */
export function promptCountsByFamily(): Record<PromptFamily, number> {
	const counts: Record<PromptFamily, number> = {
		gm: 0,
		options: 0,
		world: 0,
		maintenance: 0,
		media: 0,
		outcome: 0,
	};
	for (const definition of Object.values(PROMPT_LIBRARY)) counts[definition.family]++;
	counts.outcome = Object.keys(OUTCOME_BLOCKS).length;
	return counts;
}
