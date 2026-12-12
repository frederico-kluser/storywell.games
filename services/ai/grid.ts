/**
 * @fileoverview Grid tático 10x10: fusão delta de posições e elementos.
 *
 * O modelo devolve APENAS o que mudou. Este módulo parte do último snapshot do
 * local corrente, aplica as mudanças, garante que todo personagem presente tem casa, resolve
 * colisão de símbolo e trava toda coordenada em [0, 9] — nada do que vem do
 * modelo entra sem passar por `clampCoordinate`.
 *
 * @module services/ai/grid
 */

import {
	Character,
	GameState,
	GMResponse,
	GMResponseMessage,
	GridCharacterPosition,
	GridElement,
	GridPosition,
	GridSnapshot,
	GridUpdateResponse,
	Language,
} from '../../types';
import { buildGridUpdatePrompt, gridUpdateSchema } from './prompts';
import { queryLLM, type LLMMessage } from '../../utils/ai';
import { cleanJsonString } from '../../utils/helpers';
import type { InitializationGridSeed } from './storyInitialization';

/**
 * Result of updating the grid map positions.
 */
export interface GridUpdateResult {
	/** Whether the grid was updated */
	updated: boolean;
	/** The new grid snapshot if updated */
	snapshot?: GridSnapshot;
}

/**
 * Updates character positions on the 10x10 grid map based on recent game events.
 * This should be called after each action to track character movement.
 *
 * @param apiKey - Chave do OpenRouter (o provedor unico).
 * @param gameState - Current game state.
 * @param recentResponse - The GM response from the action that just happened.
 * @param language - Target language.
 * @param currentMessageNumber - The current message/page number for the snapshot.
 * @returns Result indicating if update occurred and the new snapshot.
 */
export const updateGridPositions = async (
	apiKey: string,
	gameState: GameState,
	recentResponse: GMResponse,
	language: Language,
	currentMessageNumber: number
): Promise<GridUpdateResult> => {
	/*
	 * O grid é POR LOCAL: `types.ts` documenta `GridSnapshot.locationId` como "Location ID
	 * this grid represents", e o resto do app só lê o snapshot do local corrente
	 * (`latestGridForLocation` em `hooks/turnPipeline.ts`; `useGameEngine` força snapshot novo
	 * quando `lastSnapshot.locationId !== currentLocationId`). Logo o merge delta — e o
	 * `currentElements` que vai no prompt — só podem partir do snapshot mais recente do MESMO
	 * local; sem ele o grid nasce vazio. Antes de BUG-008 a base era
	 * `gridSnapshots[length - 1]` sem filtro: ao entrar num local nunca visitado, o primeiro
	 * grid da sala nova herdava os móveis da anterior e os carimbava como se fossem daqui.
	 */
	const latestSnapshot = [...(gameState.gridSnapshots || [])]
		.reverse()
		.find((snapshot) => snapshot.locationId === gameState.currentLocationId);
	const currentGridPositions = latestSnapshot?.characterPositions;
	const currentElements = latestSnapshot?.elements;

	const charactersAtLocation: Character[] = Object.values(gameState.characters).filter(
		(c) => c.locationId === gameState.currentLocationId
	);
	const playerCharacter = gameState.characters[gameState.playerCharacterId];
	if (playerCharacter && !charactersAtLocation.some((c) => c.id === playerCharacter.id)) {
		charactersAtLocation.push(playerCharacter);
	}
	const charactersAtLocationSet = new Set(charactersAtLocation.map((c) => c.id));

	const clampCoordinate = (value?: number): number => {
		if (typeof value !== 'number' || Number.isNaN(value)) return 0;
		return Math.max(0, Math.min(9, Math.round(value)));
	};

	const getPositionKey = (position: GridPosition): string => `${position.x},${position.y}`;

	const findNearestAvailablePosition = (origin: GridPosition, occupied: Set<string>): GridPosition => {
		let fallback: GridPosition = origin;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (let y = 0; y < 10; y++) {
			for (let x = 0; x < 10; x++) {
				const key = `${x},${y}`;
				if (occupied.has(key)) {
					continue;
				}
				const distance = Math.abs(x - origin.x) + Math.abs(y - origin.y);
				if (distance < bestDistance) {
					bestDistance = distance;
					fallback = { x, y };
					if (distance === 0) {
						return fallback;
					}
				}
			}
		}
		return fallback;
	};

	// Format messages for the prompt
	const messagesForContext = (recentResponse.messages || []).map((msg: GMResponseMessage) => {
		if (msg.type === 'dialogue') {
			return {
				type: 'dialogue' as const,
				characterName: msg.characterName || 'Unknown NPC',
				dialogue: msg.dialogue || msg.text || '',
			};
		}
		if (msg.type === 'system') {
			return {
				type: 'system' as const,
				text: msg.text || '',
			};
		}
		return {
			type: 'narration' as const,
			text: msg.text || '',
		};
	});

	const prompt = buildGridUpdatePrompt({
		gameState,
		recentMessages: messagesForContext as GMResponseMessage[],
		eventLog: recentResponse.stateUpdates.eventLog,
		currentGridPositions,
		currentElements,
		language,
	});

	const schemaInstruction = `

You MUST respond with a valid JSON object following this exact schema:
${JSON.stringify(gridUpdateSchema, null, 2)}`;

	const messages: LLMMessage[] = [
		{
			role: 'system',
			content:
				'You are a spatial positioning analyzer for an RPG game. Analyze character movements and determine grid positions. Always respond with valid JSON.',
		},
		{
			role: 'user',
			content: prompt + schemaInstruction,
		},
	];

	try {
		const response = await queryLLM(apiKey, messages, {
			task: 'gridUpdate', // análise espacial do grid
			responseFormat: 'json',
		});

		if (!response.text) {
			return { updated: false };
		}

		const parsed: GridUpdateResponse = JSON.parse(cleanJsonString(response.text));

		// If no update needed
		if (!parsed.shouldUpdate) {
			return { updated: false };
		}

		// Check if there's actually any change data
		const hasPositionChanges = parsed.characterPositions && parsed.characterPositions.length > 0;
		const hasElementChanges = parsed.elements && parsed.elements.length > 0;
		const hasRemovals = parsed.removedElements && parsed.removedElements.length > 0;

		if (!hasPositionChanges && !hasElementChanges && !hasRemovals) {
			return { updated: false };
		}

		const currentLocation = gameState.locations[gameState.currentLocationId];

		// ============================================================
		// DELTA MERGE: Character Positions
		// Start with ALL previous positions, then apply changes
		// ============================================================
		const mergedPositions = new Map<string, GridCharacterPosition>();

		// Step 1: Copy all previous positions
		(currentGridPositions || []).forEach((pos) => {
			mergedPositions.set(pos.characterId, { ...pos });
		});

		// Step 2: Apply ONLY the changes from the LLM response
		if (parsed.characterPositions && parsed.characterPositions.length > 0) {
			parsed.characterPositions.forEach((pos) => {
				if (!charactersAtLocationSet.has(pos.characterId)) {
					return;
				}
				const character = gameState.characters[pos.characterId];
				const previousPos = mergedPositions.get(pos.characterId);
				const normalizedPosition: GridPosition = {
					x: clampCoordinate(pos.x),
					y: clampCoordinate(pos.y),
				};
				mergedPositions.set(pos.characterId, {
					characterId: pos.characterId,
					characterName: pos.characterName,
					position: normalizedPosition,
					isPlayer: !!pos.isPlayer,
				});
			});
		}

		// Step 3: Ensure all characters at location have positions
		const occupiedCells = new Set<string>();
		mergedPositions.forEach((value) => {
			occupiedCells.add(getPositionKey(value.position));
		});

		let playerPosition: GridPosition | null = null;
		if (playerCharacter) {
			const existingPlayer = mergedPositions.get(playerCharacter.id);
			if (existingPlayer) {
				playerPosition = existingPlayer.position;
				// Ensure isPlayer flag is set
				mergedPositions.set(playerCharacter.id, {
					...existingPlayer,
					isPlayer: true,
				});
			}
		}

		if (!playerPosition) {
			playerPosition = { x: 5, y: 5 };
			if (playerCharacter) {
				mergedPositions.set(playerCharacter.id, {
					characterId: playerCharacter.id,
					characterName: playerCharacter.name,
					position: playerPosition,
					isPlayer: true,
				});
			}
			occupiedCells.add(getPositionKey(playerPosition));
		}

		// Ensure new characters at location get positions
		charactersAtLocation.forEach((char) => {
			if (mergedPositions.has(char.id)) {
				return;
			}

			// New character needs a position
			const spawnPosition = findNearestAvailablePosition(playerPosition as GridPosition, occupiedCells);
			occupiedCells.add(getPositionKey(spawnPosition));
			mergedPositions.set(char.id, {
				characterId: char.id,
				characterName: char.name,
				position: spawnPosition,
				isPlayer: char.isPlayer,
			});
		});

		const characterPositions: GridCharacterPosition[] = charactersAtLocation
			.map((char) => mergedPositions.get(char.id))
			.filter((pos): pos is GridCharacterPosition => Boolean(pos));

		// ============================================================
		// DELTA MERGE: Elements
		// Start with previous elements, apply additions/updates, then removals
		// ============================================================
		const mergedElements = new Map<string, GridElement>();

		// Step 1: Copy all previous elements
		(currentElements || []).forEach((elem) => {
			mergedElements.set(elem.symbol, { ...elem });
		});

		// Step 2: Remove elements that were destroyed/removed
		if (parsed.removedElements && parsed.removedElements.length > 0) {
			parsed.removedElements.forEach((symbol) => {
				const normalizedSymbol = symbol.toUpperCase().charAt(0);
				mergedElements.delete(normalizedSymbol);
			});
		}

		// Step 3: Add or update elements from LLM response
		if (parsed.elements && parsed.elements.length > 0) {
			const usedSymbols = new Set<string>(mergedElements.keys());

			parsed.elements.forEach((elem) => {
				// Ensure symbol is a single capital letter
				let symbol = (elem.symbol || 'X').toUpperCase().charAt(0);
				if (!/^[A-Z]$/.test(symbol)) {
					symbol = 'X';
				}

				// Check if this is an update to existing element or new element
				const existingElement = mergedElements.get(symbol);

				if (existingElement) {
					// Update existing element (position or description changed)
					mergedElements.set(symbol, {
						...existingElement,
						name: elem.name || existingElement.name,
						description: elem.description || existingElement.description,
						position: {
							x: clampCoordinate(elem.x),
							y: clampCoordinate(elem.y),
						},
					});
				} else {
					// New element - avoid duplicate symbols
					if (usedSymbols.has(symbol)) {
						for (let c = 65; c <= 90; c++) {
							const letter = String.fromCharCode(c);
							if (!usedSymbols.has(letter)) {
								symbol = letter;
								break;
							}
						}
					}
					usedSymbols.add(symbol);

					mergedElements.set(symbol, {
						id: `elem_${symbol}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
						symbol,
						name: elem.name || 'Unknown',
						description: elem.description || '',
						position: {
							x: clampCoordinate(elem.x),
							y: clampCoordinate(elem.y),
						},
					});
				}
			});
		}

		const processedElements: GridElement[] = Array.from(mergedElements.values());

		// If no characters and no elements, don't update
		if (characterPositions.length === 0 && processedElements.length === 0) {
			return { updated: false };
		}

		const snapshot: GridSnapshot = {
			id: `grid_${gameState.id}_${Date.now()}`,
			gameId: gameState.id,
			atMessageNumber: currentMessageNumber,
			timestamp: Date.now(),
			locationId: gameState.currentLocationId,
			locationName: currentLocation?.name || 'Unknown',
			characterPositions,
			elements: processedElements.length > 0 ? processedElements : undefined,
		};

		console.log(
			`[Grid Update] Updated positions at message #${currentMessageNumber}: ${parsed.reasoning || 'No reason provided'}`
		);

		return {
			updated: true,
			snapshot,
		};
	} catch (error) {
		console.error('Grid Update Failed:', error);
		return { updated: false };
	}
};

export const createInitialGridSnapshot = (
	gameState: GameState,
	messageNumber: number,
	seed?: InitializationGridSeed
): GridSnapshot => {
	const clamp = (value: number) => Math.max(0, Math.min(9, Math.round(value)));
	const currentLocation = gameState.locations[gameState.currentLocationId];
	const charactersAtLocation = Object.values(gameState.characters).filter(
		(c) => c.locationId === gameState.currentLocationId
	);

	const seededPositions = new Map<string, GridPosition>();
	seed?.characters?.forEach((entry) => {
		seededPositions.set(entry.id, { x: clamp(entry.x), y: clamp(entry.y) });
	});
	const playerOverride = seed?.playerPosition
		? { x: clamp(seed.playerPosition.x), y: clamp(seed.playerPosition.y) }
		: undefined;

	const circlePlacement = (index: number): GridPosition => {
		const angle = (index * 2 * Math.PI) / Math.max(charactersAtLocation.length - 1, 1);
		const radius = 2;
		return {
			x: clamp(5 + radius * Math.cos(angle)),
			y: clamp(5 + radius * Math.sin(angle)),
		};
	};

	const characterPositions: GridCharacterPosition[] = charactersAtLocation.map((char, index) => {
		let position = seededPositions.get(char.id);
		if (!position && char.isPlayer && playerOverride) {
			position = playerOverride;
		}
		if (!position && !char.isPlayer && seed?.characters) {
			const fallback = seed.characters.find((entry) => entry.name === char.name);
			if (fallback) {
				position = { x: clamp(fallback.x), y: clamp(fallback.y) };
			}
		}
		if (!position) {
			position = char.isPlayer ? { x: 5, y: 5 } : circlePlacement(index);
		}

		return {
			characterId: char.id,
			characterName: char.name,
			position,
			isPlayer: char.isPlayer,
		};
	});

	const seededElements = seed?.elements?.map((element, index) => ({
		id: `seed_element_${gameState.id}_${index}_${Date.now()}`,
		symbol: element.symbol,
		name: element.name,
		description: element.description,
		position: { x: clamp(element.x), y: clamp(element.y) },
	}));

	return {
		id: `grid_${gameState.id}_${Date.now()}`,
		gameId: gameState.id,
		atMessageNumber: messageNumber,
		timestamp: Date.now(),
		locationId: seed?.locationId || gameState.currentLocationId,
		locationName: seed?.locationName || currentLocation?.name || 'Unknown',
		characterPositions,
		elements: seededElements && seededElements.length > 0 ? seededElements : undefined,
	};
};
