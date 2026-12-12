/**
 * BUG-008 (huu-20261212) — o grid é POR LOCAL, então o merge delta não pode
 * começar de um snapshot de outro local.
 *
 * Contrato que estas asserções travam (o porquê):
 *  - `types.ts` L693-715: `GridSnapshot.locationId` é o "Location ID this grid
 *    represents" e `elements` são os objetos/furniture daquela sala.
 *  - `hooks/turnPipeline.ts` L136-138 só lê grid por
 *    `latestGridForLocation(story, story.currentLocationId)`, e
 *    `hooks/useGameEngine.ts` L1639-1642 força um snapshot novo assim que
 *    `lastSnapshot.locationId !== currentLocationId`.
 *  - `services/scenes/locationSnapshot.ts` guarda `elements` por
 *    `LocationSnapshot` e os reemite em `buildGridSnapshotFromLocation`.
 *
 * Até a correção, `updateGridPositions` copiava
 * `gridSnapshots[gridSnapshots.length - 1]` SEM checar o `locationId` desse
 * snapshot e carimbava o resultado com o `currentLocationId` atual: ao entrar
 * num local nunca visitado, o primeiro grid da sala nova nascia com os móveis
 * da sala anterior — e o prompt de `gridUpdate` os reafirmava como presentes
 * "aqui".
 *
 * Repro de origem (huu, BUG-008),
 * `.huu/audits/.tmp/bug-hunt/repros/ai-orchestration/grid-elements-leak-across-locations.test.ts`:
 * a asserção principal (o snapshot novo contém SÓ o elemento do local novo) é
 * mantida; os outros dois casos travam o lado oposto do contrato — no MESMO
 * local o merge delta continua preservando elementos/posições, e o snapshot
 * escolhido é o mais recente do local atual mesmo quando há outro local mais
 * novo no histórico.
 */

jest.mock('../../utils/ai', () => ({
	queryLLM: jest.fn(),
}));

import { queryLLM } from '../../utils/ai';
import { updateGridPositions } from '../../services/ai/grid';
import type { GameState, GMResponse, GridElement, GridSnapshot } from '../../types';

/** Snapshot de grid com valores plausíveis; cada caso sobrescreve o que importa. */
const gridSnapshot = (overrides: Pick<GridSnapshot, 'id' | 'locationId'> & Partial<GridSnapshot>): GridSnapshot => ({
	gameId: 'game-1',
	atMessageNumber: 4,
	timestamp: 1000,
	locationName: 'Walled Garden',
	characterPositions: [],
	...overrides,
});

/** O mapa que estava na tela enquanto o jogador ainda estava no Audience Hall. */
const previousRoomSnapshot = (): GridSnapshot =>
	gridSnapshot({
		id: 'grid-old',
		locationId: 'loc-old',
		locationName: 'Audience Hall',
		characterPositions: [{ characterId: 'player-1', characterName: 'Rhea', position: { x: 5, y: 5 }, isPlayer: true }],
		elements: [
			{
				id: 'elem_throne',
				symbol: 'T',
				name: 'Gilded Throne',
				description: 'The royal seat, still warm.',
				position: { x: 2, y: 2 },
			},
		],
	});

const element = (symbol: string, name: string): GridElement => ({
	id: `elem_${symbol}`,
	symbol,
	name,
	description: '',
	position: { x: 2, y: 2 },
});

/** Estado mínimo lido por `updateGridPositions`, com os dois personagens no local atual. */
const storyAt = (currentLocationId: string, gridSnapshots: GridSnapshot[]): GameState =>
	({
		id: 'game-1',
		title: 'Aethoria',
		turnCount: 5,
		lastPlayed: 0,
		config: { universeName: 'Aethoria', universeType: 'original', language: 'en', combatStyle: 'tactical' },
		characters: {
			'player-1': {
				id: 'player-1',
				name: 'Rhea',
				description: 'a scout',
				isPlayer: true,
				locationId: currentLocationId,
				stats: { hp: 100, maxHp: 100, gold: 10 },
				inventory: [],
				relationships: {},
				state: 'idle',
			},
			'npc-2': {
				id: 'npc-2',
				name: 'Bram',
				description: 'the gardener',
				isPlayer: false,
				locationId: currentLocationId,
				stats: { hp: 20, maxHp: 20, gold: 0 },
				inventory: [],
				relationships: {},
				state: 'idle',
			},
		},
		locations: {
			'loc-old': { id: 'loc-old', name: 'Audience Hall', description: 'A hall.', connectedLocationIds: ['loc-new'] },
			'loc-new': { id: 'loc-new', name: 'Walled Garden', description: 'A garden.', connectedLocationIds: ['loc-old'] },
		},
		messages: [],
		events: [],
		playerCharacterId: 'player-1',
		currentLocationId,
		gridSnapshots,
	}) as unknown as GameState;

const gmResponse = (): GMResponse =>
	({
		messages: [{ type: 'narration', text: 'Rhea steps through the arch into the walled garden.' }],
		stateUpdates: { eventLog: 'Rhea moves from the audience hall into the walled garden.' },
	}) as unknown as GMResponse;

/** O que o modelo responde no turno: apenas o delta do local atual. */
const llmReturnsGridDelta = (payload: Record<string, unknown>) => {
	(queryLLM as jest.Mock).mockResolvedValue({ text: JSON.stringify(payload) });
};

const elementNames = (snapshot?: GridSnapshot): string[] | undefined =>
	snapshot?.elements?.map((gridElement) => gridElement.name);

describe('S7/grid — um snapshot só carrega os elementos do próprio local', () => {
	afterEach(() => {
		jest.resetAllMocks();
	});

	it('não vaza os elementos do local anterior para o snapshot do local novo', async () => {
		llmReturnsGridDelta({
			shouldUpdate: true,
			characterPositions: [{ characterId: 'npc-2', characterName: 'Bram', x: 3, y: 3, isPlayer: false }],
			elements: [{ symbol: 'F', name: 'Stone Fountain', description: 'Water murmurs.', x: 4, y: 4 }],
			removedElements: [],
			reasoning: 'Player entered the garden; the gardener is by the fountain.',
		});

		const result = await updateGridPositions(
			'sk-test',
			storyAt('loc-new', [previousRoomSnapshot()]),
			gmResponse(),
			'en',
			6
		);

		expect(result.updated).toBe(true);
		expect(result.snapshot?.locationId).toBe('loc-new');
		// O Throne é de `loc-old`; o grid do local novo só pode ter o que existe nele
		// (é a própria regra "scan the CURRENT location" do prompt de gridUpdate).
		expect(elementNames(result.snapshot)).toEqual(['Stone Fountain']);
	});

	it('no MESMO local, o merge delta continua preservando elementos e posições anteriores', async () => {
		llmReturnsGridDelta({
			shouldUpdate: true,
			elements: [{ symbol: 'F', name: 'Stone Fountain', description: 'Water murmurs.', x: 4, y: 4 }],
			removedElements: [],
		});

		const result = await updateGridPositions(
			'sk-test',
			storyAt('loc-old', [previousRoomSnapshot()]),
			gmResponse(),
			'en',
			6
		);

		expect(result.updated).toBe(true);
		expect(result.snapshot?.locationId).toBe('loc-old');
		// O Throne já existia NESTE local e não foi removido: o delta o preserva.
		expect(elementNames(result.snapshot)).toEqual(['Gilded Throne', 'Stone Fountain']);
		// O jogador não apareceu no delta: a posição anterior (do mesmo local) fica.
		expect(
			result.snapshot?.characterPositions.find((position) => position.characterId === 'player-1')?.position
		).toEqual({ x: 5, y: 5 });
	});

	it('escolhe o snapshot mais recente DO MESMO local, mesmo com outro local mais novo no histórico', async () => {
		llmReturnsGridDelta({
			shouldUpdate: true,
			elements: [{ symbol: 'F', name: 'Stone Fountain', description: 'Water murmurs.', x: 4, y: 4 }],
			removedElements: [],
		});

		const result = await updateGridPositions(
			'sk-test',
			storyAt('loc-new', [
				gridSnapshot({ id: 'grid-new-1', locationId: 'loc-new', elements: [element('W', 'Old Well')] }),
				gridSnapshot({ id: 'grid-new-2', locationId: 'loc-new', elements: [element('D', 'Oak Door')] }),
				// Snapshot mais NOVO do histórico, porém de outro local — não serve de base.
				previousRoomSnapshot(),
			]),
			gmResponse(),
			'en',
			6
		);

		expect(result.snapshot?.locationId).toBe('loc-new');
		// Base = grid-new-2 (o mais recente do local), não grid-new-1 nem o do outro local.
		expect(elementNames(result.snapshot)).toEqual(['Oak Door', 'Stone Fountain']);
	});
});
