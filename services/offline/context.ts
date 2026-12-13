/**
 * @fileoverview Constrói o `SceneContext` a partir do `GameState`.
 *
 * Este é o módulo que "facilita a vida da LLM": traduz o save (que tem números,
 * ids e grafos) para o vocabulário de faixas que um modelo de 1,7B entende.
 * Nenhuma regra nova nasce aqui — só leitura e formatação.
 *
 * @module services/offline/context
 */

import type { Bond, Character, GameState, Language, MemoryItem, NpcSocialState, StoryClock } from '../../types';
import type {
	BondBand,
	BuildSceneContextInput,
	HpBand,
	PatienceBand,
	SceneCharacterContext,
	SceneClockContext,
	SceneContext,
} from './contracts';

const PATIENCE_CALM_RATIO = 0.75;
const PATIENCE_GUARDED_RATIO = 0.5;
const PATIENCE_TENSE_RATIO = 0.25;

export function patienceBand(social: NpcSocialState | undefined): PatienceBand | undefined {
	if (!social) return undefined;
	const ratio = social.patienceMax > 0 ? social.patience / social.patienceMax : 0;
	if (ratio >= PATIENCE_CALM_RATIO) return 'calm';
	if (ratio >= PATIENCE_GUARDED_RATIO) return 'guarded';
	if (ratio >= PATIENCE_TENSE_RATIO) return 'tense';
	return 'exhausted';
}

export function bondBand(bond: Bond | undefined): BondBand | undefined {
	if (!bond) return undefined;
	if (bond.affection <= -40 || bond.fear >= 60) return 'hostile';
	if (bond.affection <= -10) return 'cold';
	if (bond.affection >= 60 && bond.trust >= 40) return 'bonded';
	if (bond.affection >= 20 || bond.trust >= 20) return 'warm';
	return 'neutral';
}

export function hpBand(character: Character | undefined): HpBand | undefined {
	const hp = character?.stats?.hp;
	const maxHp = character?.stats?.maxHp;
	if (typeof hp !== 'number' || typeof maxHp !== 'number' || maxHp <= 0) return undefined;
	const ratio = hp / maxHp;
	if (ratio <= 0.15) return 'bloodied';
	if (ratio < 0.5) return 'wounded';
	if (ratio < 1) return 'stable';
	return 'full';
}

/** Converte um personagem do save no que a prosa precisa saber. */
export function characterContext(
	story: GameState,
	character: Character,
	options: { descriptionLimit?: number; voiceHint?: string } = {}
): SceneCharacterContext {
	const playerId = story.playerCharacterId;
	const social = story.npcSocial?.[character.id];
	const bond = character.id === playerId ? undefined : story.bonds?.[`${character.id}->${playerId}`];
	const limit = options.descriptionLimit ?? 220;
	return {
		id: character.id,
		name: character.name,
		role: character.id === playerId ? 'player' : 'npc',
		description: (character.description || '').slice(0, limit),
		...(social?.want ? { want: social.want } : {}),
		...(social
			? {
					patience: {
						band: patienceBand(social) ?? 'guarded',
						current: social.patience,
						max: social.patienceMax,
					},
				}
			: {}),
		...(bond
			? {
					bond: {
						band: bondBand(bond) ?? 'neutral',
						affection: bond.affection,
						trust: bond.trust,
						fear: bond.fear,
					},
				}
			: {}),
		...(character.state && character.state !== 'idle' ? { status: character.state } : {}),
		...(hpBand(character) ? { hpBand: hpBand(character) } : {}),
		...(options.voiceHint ? { voiceHint: options.voiceHint } : {}),
	};
}

function clockContext(clock: StoryClock): SceneClockContext {
	return {
		id: clock.id,
		name: clock.name,
		filled: clock.filled,
		segments: clock.segments,
		hidden: clock.hidden,
		payoff: clock.payoff,
	};
}

/** Fatos verificáveis que a reparação pós-narração cobra. */
export function verifiedFacts(story: GameState): string[] {
	const facts: string[] = [];
	const player = story.characters?.[story.playerCharacterId];
	if (player) {
		const band = hpBand(player);
		if (band === 'bloodied') facts.push('The player is badly hurt and close to collapsing.');
		if (band === 'wounded') facts.push('The player is wounded; wounds do not disappear on their own.');
	}
	Object.values(story.characters || {}).forEach((character) => {
		if (character.state === 'dead') facts.push(`${character.name} is dead and cannot speak or act.`);
		if (character.state === 'unconscious') facts.push(`${character.name} is unconscious.`);
	});
	Object.values(story.characters || {}).forEach((character) => {
		if (character.id !== story.playerCharacterId && character.locationId !== story.currentLocationId) {
			facts.push(`${character.name} is not in this location right now.`);
		}
	});
	return facts.slice(0, 8);
}

/** Memórias relevantes: mesmo local/personagens + importância. Determinístico. */
export function selectContextMemories(story: GameState, limit = 5): string[] {
	const memories = (story.memories || []).filter(
		(memory: MemoryItem) => memory.status === 'open' || memory.status === 'resolved' || memory.pinned
	);
	const onStage = new Set(
		Object.values(story.characters || {})
			.filter((character) => character.locationId === story.currentLocationId)
			.map((character) => character.id)
	);
	const scored = memories.map((memory) => {
		let score = memory.importance * 0.5;
		if (memory.pinned) score += 6;
		if (memory.locationId && memory.locationId === story.currentLocationId) score += 3;
		score += memory.participantIds.filter((id) => onStage.has(id)).length * 2;
		// Memória recente vale um pouco mais que uma antiga de mesma importância.
		score += Math.max(0, 3 - (story.turnCount - memory.turn) / 10);
		return { memory, score };
	});
	scored.sort((a, b) => b.score - a.score || a.memory.turn - b.memory.turn);
	return scored.slice(0, limit).map(({ memory }) => memory.text);
}

/** Últimos acontecimentos, curtos; nunca o histórico inteiro. */
export function recentBeats(story: GameState, limit = 3): string[] {
	return (story.messages || [])
		.slice(-limit)
		.map((message) => message.text.replace(/\s+/g, ' ').trim())
		.filter(Boolean)
		.map((text) => (text.length > 180 ? `${text.slice(0, 177)}…` : text));
}

/**
 * Monta o contexto do turno. `plan` vem do diretor narrativo; memórias/beats
 * podem ser passados prontos (o reranker do d1 refina a seleção no futuro).
 */
export function buildSceneContext(input: BuildSceneContextInput): SceneContext {
	const { story, language, plan } = input;
	const location = story.locations?.[story.currentLocationId];
	const scene = story.scene;
	const player = story.characters?.[story.playerCharacterId];
	if (!player) throw new Error('CONTEXT_WITHOUT_PLAYER');

	const onStage = Object.values(story.characters || {})
		.filter((character) => character.id !== story.playerCharacterId && character.locationId === story.currentLocationId)
		.map((character) => characterContext(story, character));

	const clocks = (scene?.clocks ?? []).map(clockContext);
	const objective = scene?.objective || 'The scene has no explicit objective yet.';

	return {
		language,
		storyTitle: story.title,
		...(story.config?.genre ? { genre: String(story.config.genre) } : {}),
		...(story.config?.universeName ? { universe: story.config.universeName } : {}),
		location: {
			id: story.currentLocationId,
			name: location?.name || 'Unknown place',
			description: (location?.description || '').slice(0, 240),
			exits: (location?.connectedLocationIds ?? []).slice(0, 6),
		},
		scene: {
			id: scene?.id || `scene_${story.turnCount}`,
			kind: scene?.kind || 'exploration',
			status: scene?.status || 'active',
			objective,
			spent: scene?.budget?.spent ?? 0,
			softLimit: scene?.budget?.softLimit ?? 4,
			hardLimit: scene?.budget?.hardLimit ?? 6,
			clocks,
		},
		player: characterContext(story, player, { descriptionLimit: 260 }),
		onStage,
		memories: input.memories ?? selectContextMemories(story),
		recentBeats: input.recentBeats ?? recentBeats(story),
		arc: plan,
		facts: input.extraFacts ?? verifiedFacts(story),
	};
}
