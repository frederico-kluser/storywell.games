/**
 * S7 — cache de cenário visitado. Os casos T7.1 a T7.7 da spec.
 *
 * T7.6 é o teste que justifica o passo 0 existir: sem ele, matar um NPC na floresta
 * e voltar à taverna em 3 turnos põe o morto de pé na sala.
 */

import { Character, LocationSnapshot, NpcSocialState } from '../../types';
import {
	ALLOWED_DRIFT_TYPES,
	advanceTimeOfDay,
	applyDrift,
	buildGridSnapshotFromLocation,
	buildRevisitBlock,
	captureLocationSnapshot,
	presentPlacements,
	reconcilePlacements,
} from '../../services/scenes';

const character = (overrides: Partial<Character> & { id: string; name: string }): Character => ({
	description: '',
	isPlayer: false,
	locationId: 'taverna',
	stats: { hp: 10 },
	inventory: [],
	relationships: {},
	state: 'idle',
	...overrides,
});

const social = (overrides: Partial<NpcSocialState> & { characterId: string }): NpcSocialState => ({
	role: 'commoner',
	patience: 4,
	patienceMax: 6,
	status: 'engaged',
	want: 'ser deixado em paz',
	wantProgress: 0,
	interests: [],
	topicsCovered: [],
	refusedDemands: [],
	lastInteractionTurn: 0,
	...overrides,
});

const taverna = (overrides: Partial<LocationSnapshot> = {}): LocationSnapshot => ({
	locationId: 'taverna',
	gameId: 'g1',
	canonicalDescription: 'A taverna baixa, cheia de fumaça de lenha.',
	elements: [
		{ id: 'el-b', symbol: 'B', name: 'Baú', description: 'Um baú de carvalho', position: { x: 2, y: 3 } },
		{ id: 'el-d', symbol: 'D', name: 'Porta dos fundos', description: 'Uma porta', position: { x: 9, y: 5 } },
	],
	elementStates: { 'el-b': 'opened', 'el-d': 'broken' },
	npcPlacements: [{ characterId: 'bram', position: { x: 1, y: 1 }, state: 'idle' }],
	playerChanges: ['você arrombou a porta do fundo'],
	exits: [{ toLocationId: 'floresta', label: 'saída norte' }],
	danger: 'watched',
	timeOfDay: 'dusk',
	lastVisitTurn: 10,
	visitCount: 1,
	...overrides,
});

const characters = {
	'player-1': character({ id: 'player-1', name: 'Herói', isPlayer: true }),
	bram: character({ id: 'bram', name: 'Bram' }),
};

describe('T7.1 — o baú aberto continua aberto', () => {
	it('o estado do elemento sobrevive à saída e à volta 3 turnos depois', () => {
		const snapshot = taverna();
		const drift = applyDrift(snapshot, { turnCount: 13, characters });

		expect(drift.elapsed).toBe(3);
		expect(drift.snapshot.elementStates['el-b']).toBe('opened');
		expect(drift.snapshot.elementStates['el-d']).toBe('broken');
		expect(drift.snapshot.elements).toHaveLength(2);
	});

	it('o grid vem do snapshot — nenhuma chamada de LLM participa disso', () => {
		const drift = applyDrift(taverna(), { turnCount: 13, characters });

		const grid = buildGridSnapshotFromLocation(drift.snapshot, {
			gameId: 'g1',
			atMessageNumber: 42,
			locationName: 'Taverna',
			characters,
			playerCharacterId: 'player-1',
			playerPosition: { x: 5, y: 5 },
			timestamp: 1700000000000,
			generateId: () => 'grid-fixed',
		});

		expect(grid.id).toBe('grid-fixed');
		expect(grid.locationId).toBe('taverna');
		expect(grid.elements).toHaveLength(2);
		expect(grid.characterPositions.map((p) => p.characterId).sort()).toEqual(['bram', 'player-1']);
		expect(grid.characterPositions.find((p) => p.characterId === 'bram')!.position).toEqual({ x: 1, y: 1 });
		// A sala NÃO recomeça vazia, que é o que `createInitialGridSnapshot` faz hoje.
		expect(grid.characterPositions.length).toBeGreaterThan(1);
	});
});

describe('T7.2 — elapsed 2: nada muda', () => {
	it('timeOfDay inalterado, ninguém removido, nenhuma vaga de deriva', () => {
		const snapshot = taverna();
		const drift = applyDrift(snapshot, {
			turnCount: 12,
			characters,
			npcSocial: { bram: social({ characterId: 'bram', status: 'withdrawn', whereNext: 'no mercado' }) },
		});

		expect(drift.elapsed).toBe(2);
		expect(drift.snapshot.timeOfDay).toBe('dusk');
		expect(drift.driftSlots).toBe(0);
		expect(drift.allowedDriftTypes).toEqual([]);
		expect(drift.departed).toEqual([]);
		expect(presentPlacements(drift.snapshot).map((p) => p.characterId)).toEqual(['bram']);
	});

	it('a descrição canônica é a MESMA — o local não é reinventado', () => {
		const snapshot = taverna();
		const drift = applyDrift(snapshot, { turnCount: 12, characters });
		expect(drift.snapshot.canonicalDescription).toBe(snapshot.canonicalDescription);
		expect(buildRevisitBlock(drift, characters)).toContain(snapshot.canonicalDescription);
	});
});

describe('T7.3 — elapsed 50: um passo de tempo e exatamente uma vaga', () => {
	it('timeOfDay avança 1 e driftSlots é 1', () => {
		const drift = applyDrift(taverna(), { turnCount: 60, characters });

		expect(drift.elapsed).toBe(50);
		expect(drift.snapshot.timeOfDay).toBe('night');
		expect(drift.driftSlots).toBe(1);
		expect(drift.allowedDriftTypes).toEqual(ALLOWED_DRIFT_TYPES);
	});

	it('o ciclo do dia dá a volta', () => {
		expect(advanceTimeOfDay('dawn')).toBe('day');
		expect(advanceTimeOfDay('day')).toBe('dusk');
		expect(advanceTimeOfDay('dusk')).toBe('night');
		expect(advanceTimeOfDay('night')).toBe('dawn');
	});

	it('o bloco <revisit> diz UMA vaga, nunca duas', () => {
		const drift = applyDrift(taverna(), { turnCount: 60, characters });
		expect(buildRevisitBlock(drift, characters)).toContain('DRIFT ALLOWANCE: 1 new fact(s)');
	});

	it('entre 15 e 39 o tempo avança mas não há vaga', () => {
		const drift = applyDrift(taverna(), { turnCount: 30, characters });
		expect(drift.elapsed).toBe(20);
		expect(drift.snapshot.timeOfDay).toBe('night');
		expect(drift.driftSlots).toBe(0);
	});
});

describe('T7.4 — withdrawn sai; a regen de S1 não pode desfazer isso', () => {
	// A spec: o NPC saiu no turno 12 e o jogador volta no turno 25 ⇒ elapsed 13.
	it('o NPC não está lá, gone === true e o whereNext aparece no <revisit>', () => {
		const drift = applyDrift(taverna({ lastVisitTurn: 12 }), {
			turnCount: 25,
			characters,
			npcSocial: { bram: social({ characterId: 'bram', status: 'withdrawn', whereNext: 'no mercado' }) },
		});

		expect(drift.elapsed).toBe(13);
		expect(presentPlacements(drift.snapshot)).toEqual([]);
		expect(drift.snapshot.npcPlacements[0].gone).toBe(true);
		expect(drift.snapshot.npcPlacements[0].whereNext).toBe('no mercado');
		expect(drift.departed.map((p) => p.characterId)).toEqual(['bram']);
		expect(buildRevisitBlock(drift, characters)).toContain('Bram (gone — no mercado)');
	});

	it('e ele NÃO é reconstruído no grid', () => {
		const drift = applyDrift(taverna({ lastVisitTurn: 12 }), {
			turnCount: 25,
			characters,
			npcSocial: { bram: social({ characterId: 'bram', status: 'withdrawn', whereNext: 'no mercado' }) },
		});

		const grid = buildGridSnapshotFromLocation(drift.snapshot, {
			gameId: 'g1',
			atMessageNumber: 1,
			locationName: 'Taverna',
			characters,
			playerCharacterId: 'player-1',
			playerPosition: { x: 5, y: 5 },
			generateId: () => 'grid-1',
		});

		expect(grid.characterPositions.map((p) => p.characterId)).toEqual(['player-1']);
	});
});

describe('T7.6 — o NPC morto NÃO volta de pé na sala (passo 0)', () => {
	const dead = {
		...characters,
		bram: character({ id: 'bram', name: 'Bram', locationId: 'floresta', state: 'dead' }),
	};

	it('com elapsed 3 (deriva zerada), Bram é descartado mesmo assim', () => {
		const drift = applyDrift(taverna(), { turnCount: 13, characters: dead });

		expect(drift.elapsed).toBe(3);
		expect(drift.driftSlots).toBe(0);
		expect(drift.snapshot.npcPlacements).toEqual([]);
		expect(presentPlacements(drift.snapshot)).toEqual([]);
		expect(drift.dropped.map((d) => d.reason)).toEqual(['downed']);
	});

	it('e o grid reconstruído não o contém', () => {
		const drift = applyDrift(taverna(), { turnCount: 13, characters: dead });
		const grid = buildGridSnapshotFromLocation(drift.snapshot, {
			gameId: 'g1',
			atMessageNumber: 1,
			locationName: 'Taverna',
			characters: dead,
			playerCharacterId: 'player-1',
			playerPosition: { x: 5, y: 5 },
			generateId: () => 'grid-1',
		});
		expect(grid.characterPositions.map((p) => p.characterId)).toEqual(['player-1']);
	});

	it('o passo 0 descarta as três causas: inexistente, mudou de lugar, caído', () => {
		const snapshot = taverna({
			npcPlacements: [
				{ characterId: 'fantasma', position: { x: 0, y: 0 }, state: 'idle' },
				{ characterId: 'viajante', position: { x: 1, y: 0 }, state: 'idle' },
				{ characterId: 'caido', position: { x: 2, y: 0 }, state: 'idle' },
				{ characterId: 'bram', position: { x: 3, y: 0 }, state: 'idle' },
			],
		});

		const result = reconcilePlacements(snapshot, {
			viajante: character({ id: 'viajante', name: 'Viajante', locationId: 'floresta' }),
			caido: character({ id: 'caido', name: 'Caído', state: 'unconscious' }),
			bram: character({ id: 'bram', name: 'Bram' }),
		});

		expect(result.placements.map((p) => p.characterId)).toEqual(['bram']);
		expect(result.dropped.map((d) => [d.placement.characterId, d.reason])).toEqual([
			['fantasma', 'missing'],
			['viajante', 'moved'],
			['caido', 'downed'],
		]);
	});

	it('morte NESTE local vira marca em playerChanges — o corpo não some calado', () => {
		const drift = applyDrift(taverna(), {
			turnCount: 13,
			characters: {
				...characters,
				bram: character({ id: 'bram', name: 'Bram', locationId: 'taverna', state: 'dead' }),
			},
		});

		expect(drift.snapshot.playerChanges).toContain('Bram morreu aqui.');
		expect(presentPlacements(drift.snapshot)).toEqual([]);
	});

	it('a linha do corpo é traduzível pelo chamador', () => {
		const drift = applyDrift(taverna(), {
			turnCount: 13,
			characters: {
				...characters,
				bram: character({ id: 'bram', name: 'Bram', locationId: 'taverna', state: 'dead' }),
			},
			formatCorpseChange: (name) => `${name} died here.`,
		});

		expect(drift.snapshot.playerChanges).toContain('Bram died here.');
	});
});

describe('T7.7 — silent NUNCA é removido', () => {
	it('o guarda que zerou a paciência continua na porta com elapsed 10', () => {
		const drift = applyDrift(
			taverna({ npcPlacements: [{ characterId: 'guarda', position: { x: 4, y: 0 }, state: 'idle' }] }),
			{
				turnCount: 20,
				characters: { guarda: character({ id: 'guarda', name: 'Guarda' }) },
				npcSocial: { guarda: social({ characterId: 'guarda', role: 'gatekeeper', status: 'silent', patience: 0 }) },
			}
		);

		expect(drift.elapsed).toBe(10);
		expect(presentPlacements(drift.snapshot).map((p) => p.characterId)).toEqual(['guarda']);
		expect(drift.departed).toEqual([]);
	});
});

describe('S7 — escrita do snapshot na saída', () => {
	it('a primeira saída cria visitCount 1', () => {
		const snapshot = captureLocationSnapshot({
			gameId: 'g1',
			locationId: 'taverna',
			turnCount: 10,
			canonicalDescription: 'A taverna baixa.',
			elements: [],
			npcPlacements: [{ characterId: 'bram', position: { x: 1, y: 1 }, state: 'idle' }],
			newPlayerChanges: ['você arrombou a porta do fundo'],
			danger: 'watched',
			timeOfDay: 'dusk',
		});

		expect(snapshot.visitCount).toBe(1);
		expect(snapshot.lastVisitTurn).toBe(10);
		expect(snapshot.playerChanges).toEqual(['você arrombou a porta do fundo']);
	});

	it('a segunda saída incrementa e acumula as marcas, com teto de 6', () => {
		const previous = taverna({ playerChanges: ['a', 'b', 'c', 'd', 'e'], visitCount: 2 });
		const snapshot = captureLocationSnapshot({
			gameId: 'g1',
			locationId: 'taverna',
			turnCount: 30,
			canonicalDescription: '',
			newPlayerChanges: ['f', 'g'],
			previous,
		});

		expect(snapshot.visitCount).toBe(3);
		expect(snapshot.playerChanges).toHaveLength(6);
		expect(snapshot.playerChanges).toEqual(['b', 'c', 'd', 'e', 'f', 'g']);
	});

	it('a descrição canônica não é reescrita por uma descrição vazia', () => {
		const previous = taverna();
		const snapshot = captureLocationSnapshot({
			gameId: 'g1',
			locationId: 'taverna',
			turnCount: 30,
			canonicalDescription: '   ',
			previous,
		});
		expect(snapshot.canonicalDescription).toBe(previous.canonicalDescription);
	});

	it('elementStates acumulam: o baú aberto não fecha porque o turno passou', () => {
		const previous = taverna();
		const snapshot = captureLocationSnapshot({
			gameId: 'g1',
			locationId: 'taverna',
			turnCount: 30,
			canonicalDescription: 'x',
			elementStates: { 'el-d': 'burned' },
			previous,
		});
		expect(snapshot.elementStates).toEqual({ 'el-b': 'opened', 'el-d': 'burned' });
	});

	it('o snapshot NÃO guarda imagem — o peso fica em Location.backgroundImage', () => {
		const snapshot = captureLocationSnapshot({
			gameId: 'g1',
			locationId: 'taverna',
			turnCount: 1,
			canonicalDescription: 'x',
		});
		expect(JSON.stringify(snapshot)).not.toContain('base64');
		expect(Object.keys(snapshot)).not.toContain('backgroundImage');
		// ~5 KB por local é o orçamento; um snapshot vazio fica muito abaixo disso.
		expect(JSON.stringify(snapshot).length).toBeLessThan(5120);
	});
});

describe('S7 — o bloco <revisit>', () => {
	it('não é injetado numa primeira visita', () => {
		const drift = applyDrift(taverna({ visitCount: 0 }), { turnCount: 11, characters });
		expect(buildRevisitBlock(drift, characters)).toBe('');
	});

	it('diz as três coisas: você já esteve aqui, foi assim, e você fez isto', () => {
		const drift = applyDrift(taverna({ visitCount: 3 }), { turnCount: 13, characters });
		const block = buildRevisitBlock(drift, characters);

		expect(block).toContain('You have been here 3 times');
		expect(block).toContain('Last visit: turn 10 (3 turns ago)');
		expect(block).toContain('A taverna baixa, cheia de fumaça de lenha.');
		expect(block).toContain('você arrombou a porta do fundo');
		expect(block).toContain('[B] Baú — opened');
		expect(block).toContain('[D] Porta dos fundos — broken');
		expect(block).toContain('LIGHT: dusk   MOOD: watched');
		expect(block).toContain('Never re-describe the room');
	});

	it('um payoff de relógio recalcula o perigo em qualquer elapsed', () => {
		const drift = applyDrift(taverna(), {
			turnCount: 11,
			characters,
			clockPayoff: { danger: 'hostile', playerChange: 'a guarda selou a porta' },
		});

		expect(drift.snapshot.danger).toBe('hostile');
		expect(drift.snapshot.playerChanges).toContain('a guarda selou a porta');
		expect(buildRevisitBlock(drift, characters)).toContain('MOOD: hostile');
	});
});
