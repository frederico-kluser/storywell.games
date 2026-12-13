/**
 * @fileoverview Normalização do JSON cru do modelo para `GMResponse`.
 *
 * Nenhum JSON Schema é imposto na requisição — `utils/ai.ts` manda apenas
 * `json_object` e `contracts.ts` nunca é preenchido. Portanto TUDO que chega
 * aqui é suspeito: forma antiga (`senderName`/`text`) convive com a nova
 * (`characterName`/`dialogue`), arrays chegam onde deveria haver objeto, e
 * personagens novos aparecem embutidos na fala em vez de em `stateUpdates`.
 *
 * E é por isso que TRUNCAR É AQUI. Os tetos de `types.ts` (`Máximo 3`,
 * `Máximo 2 por turno`, `delta em [-1, 3]`) estão escritos no tipo e no prompt,
 * mas ninguém os IMPÕE na resposta: o provedor recebe só `json_object`. Um
 * modelo que devolva 9 memórias num turno enche a store de memória episódica
 * para sempre. Ver `TURN_CAPS`.
 *
 * @module services/ai/responseTransform
 */

import { Character, GMResponse, GMResponseMessage, NewCharacterData } from '../../types';
import { DEFAULT_PLAYER_STATS } from '../../constants/economy';
import { normalizeInventory } from '../../utils/inventory';

/**
 * Helper to transform stats array to object.
 */
const transformStats = (statsArr: any): Character['stats'] => {
	let stats: Record<string, number> = {};
	if (Array.isArray(statsArr)) {
		statsArr.forEach((s: any) => {
			if (s.key && s.value !== undefined) {
				stats[s.key] = s.value;
			}
		});
	} else if (typeof statsArr === 'object' && statsArr !== null) {
		// Se ja e um objeto, passa direto.
		stats = statsArr;
	}

	// `CharacterStats` exige hp/maxHp/gold. Antes o tipo mentia: o retorno era
	// `Record<string, number>` e um personagem criado por dialogo podia nascer
	// sem hp, estourando em qualquer consumidor que lesse `stats.hp`.
	return {
		...stats,
		hp: typeof stats.hp === 'number' ? stats.hp : DEFAULT_PLAYER_STATS.hp,
		maxHp: typeof stats.maxHp === 'number' ? stats.maxHp : DEFAULT_PLAYER_STATS.maxHp,
		gold: typeof stats.gold === 'number' ? stats.gold : 0,
	};
};

/**
 * Helper to transform relationships array to object.
 */
const transformRelationships = (relArr: any): Record<string, number> => {
	if (Array.isArray(relArr)) {
		const relMap: Record<string, number> = {};
		relArr.forEach((r: any) => {
			if (r.targetId && r.score !== undefined) {
				relMap[r.targetId] = r.score;
			}
		});
		return relMap;
	}
	return relArr || {};
};

/**
 * Transforms NewCharacterData from a message into a proper Character object.
 * Handles inventory transformation from AI response format to Item[].
 */
const transformNewCharacterData = (data: NewCharacterData): Partial<Character> => {
	// Transform inventory: AI might return string[], Item[], or mixed format
	const inventory = data.inventory ? normalizeInventory(data.inventory) : [];

	return {
		id: data.id,
		name: data.name,
		description: data.description,
		locationId: data.locationId,
		state: data.state,
		inventory,
		stats: transformStats(data.stats),
		isPlayer: false,
		relationships: {},
	};
};

/**
 * Os tetos de um turno, copiados de `types.ts` um a um. Nenhum deles é imposto
 * pelo provedor; todos são aplicados aqui, depois do parse.
 */
export const TURN_CAPS = {
	/** `GMResponse.messages` */
	messages: 3,
	/** `GMResponse.socialUpdates` — um por NPC endereçado */
	socialUpdates: 3,
	/** `GMResponse.bondEvents` — e no máximo 2 por vínculo */
	bondEvents: 4,
	bondEventsPerTarget: 2,
	/** `BondEvent.witnessIds` */
	witnessIds: 3,
	/** `GMResponse.memories` — a maioria dos turnos não emite nenhuma */
	memories: 2,
	/** `MemoryEmission.keywords` */
	keywords: 6,
	/** `locationUpdate.playerChanges` — marcas do jogador, ≤ 12 palavras cada */
	playerChanges: 2,
	/** `ClockUpdate.delta` — negativo só quando a ficção desfaz pressão */
	clockDelta: { min: -1, max: 3 },
} as const;

const takeFirst = <T>(value: unknown, limit: number): T[] | undefined => {
	if (!Array.isArray(value)) return undefined;
	return value.slice(0, limit) as T[];
};

/**
 * Aplica os tetos de `TURN_CAPS` no lugar, sem tocar em nada que esteja dentro
 * do limite. Truncar é sempre "fica o começo": o modelo escreve em ordem de
 * importância, e cortar o fim é o único corte que não reordena a cena.
 */
const enforceTurnCaps = (raw: any): void => {
	const messages = takeFirst(raw.messages, TURN_CAPS.messages);
	if (messages) raw.messages = messages;

	const socialUpdates = takeFirst(raw.socialUpdates, TURN_CAPS.socialUpdates);
	if (socialUpdates) raw.socialUpdates = socialUpdates;

	const playerChanges = takeFirst<string>(raw.locationUpdate?.playerChanges, TURN_CAPS.playerChanges);
	if (playerChanges) raw.locationUpdate.playerChanges = playerChanges;

	const memories = takeFirst<any>(raw.memories, TURN_CAPS.memories);
	if (memories) {
		raw.memories = memories.map((memory: any) => {
			const keywords = takeFirst<string>(memory?.keywords, TURN_CAPS.keywords);
			return keywords ? { ...memory, keywords } : memory;
		});
	}

	if (Array.isArray(raw.bondEvents)) {
		// Dois tetos ao mesmo tempo: 4 no turno E 2 por vínculo. O de vínculo vem
		// primeiro, senão quatro eventos do mesmo alvo passariam pelo teto global.
		const perTarget = new Map<string, number>();
		const kept: any[] = [];
		for (const event of raw.bondEvents) {
			const targetId = String(event?.targetId ?? '');
			const seen = perTarget.get(targetId) ?? 0;
			if (seen >= TURN_CAPS.bondEventsPerTarget) continue;
			perTarget.set(targetId, seen + 1);
			const witnessIds = takeFirst<string>(event?.witnessIds, TURN_CAPS.witnessIds);
			kept.push(witnessIds ? { ...event, witnessIds } : event);
			if (kept.length === TURN_CAPS.bondEvents) break;
		}
		raw.bondEvents = kept;
	}

	if (Array.isArray(raw.clockUpdates)) {
		raw.clockUpdates = raw.clockUpdates.map((update: any) => ({
			...update,
			delta: Math.max(TURN_CAPS.clockDelta.min, Math.min(TURN_CAPS.clockDelta.max, Math.round(update?.delta ?? 0))),
		}));
	}
};

/**
 * Transforms the raw JSON from OpenAI into the typed GMResponse structure.
 * Handles:
 * - Normalization of Relationship arrays into Maps and Stats arrays into Objects
 * - Extraction of new characters from dialogue messages (newCharacterData)
 * - Support for both old format (senderName/text) and new format (characterName/dialogue)
 * @param raw - The parsed JSON object from the model.
 * @returns Normalized GMResponse with extracted new characters.
 */
export const transformRawResponse = (raw: any): GMResponse => {
	enforceTurnCaps(raw);

	// Initialize stateUpdates if not present
	if (!raw.stateUpdates) {
		raw.stateUpdates = {};
	}
	if (!raw.stateUpdates.newCharacters) {
		raw.stateUpdates.newCharacters = [];
	}

	// Track character IDs to avoid duplicates
	const existingNewCharacterIds = new Set(raw.stateUpdates.newCharacters.map((c: any) => c.id));

	// Process messages and extract new characters from dialogue messages
	if (raw.messages && Array.isArray(raw.messages)) {
		raw.messages = raw.messages.map((msg: any): GMResponseMessage => {
			// Handle old format (senderName/text) - convert to new format
			if (msg.senderName !== undefined && msg.text !== undefined && msg.characterName === undefined) {
				// Old format detected, convert to new format
				if (msg.type === 'dialogue' && msg.senderName !== 'Narrator' && msg.senderName !== 'SYSTEM') {
					return {
						type: 'dialogue',
						characterName: msg.senderName,
						dialogue: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				} else if (msg.type === 'system' || msg.senderName === 'SYSTEM') {
					return {
						type: 'system',
						text: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				} else {
					return {
						type: 'narration',
						text: msg.text,
						voiceTone: msg.voiceTone || 'neutral',
					};
				}
			}

			// New format - check for newCharacterData in dialogue messages
			if (msg.type === 'dialogue' && msg.newCharacterData) {
				const charData = msg.newCharacterData;
				// Only add if not already in newCharacters
				if (charData.id && !existingNewCharacterIds.has(charData.id)) {
					const newChar = transformNewCharacterData(charData);
					raw.stateUpdates.newCharacters.push(newChar);
					existingNewCharacterIds.add(charData.id);
				}
			}

			return msg as GMResponseMessage;
		});
	}

	// Transform existing newCharacters from stateUpdates
	if (raw.stateUpdates.newCharacters) {
		raw.stateUpdates.newCharacters = raw.stateUpdates.newCharacters.map((char: any) => {
			char.stats = transformStats(char.stats);
			char.relationships = transformRelationships(char.relationships);
			// Normalize inventory to Item[] format
			if (char.inventory) {
				char.inventory = normalizeInventory(char.inventory);
			}
			return char;
		});
	}

	// Transform updatedCharacters
	if (raw.stateUpdates?.updatedCharacters) {
		raw.stateUpdates.updatedCharacters = raw.stateUpdates.updatedCharacters.map((char: any) => {
			if (char.relationships) char.relationships = transformRelationships(char.relationships);
			if (char.stats) char.stats = transformStats(char.stats);
			// Normalize inventory to Item[] format
			if (char.inventory) {
				char.inventory = normalizeInventory(char.inventory);
			}
			return char;
		});
	}

	return raw as GMResponse;
};
