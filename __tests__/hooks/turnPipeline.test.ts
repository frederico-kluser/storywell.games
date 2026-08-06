/**
 * @fileoverview A COSTURA de §8, provada onde ela pode quebrar.
 *
 * Estes testes não reprovam o motor — `services/game/**` já tem os 29 testes da
 * spec. Eles reprovam a ORDEM e o roteamento: o veto que precisa parar o fluxo,
 * a deriva que precisa vir antes da regeneração de paciência, o livro-caixa de
 * vínculos que precisa ser um só, e o `state` que precisa voltar para `'idle'`.
 */

import { applyTurnSystems, createScene, evaluateTurnGate } from '../../hooks/turnPipeline';
import { Bond, Character, GameState, GMResponse, MemoryItem, MessageType, NpcSocialState } from '../../types';

const character = (overrides: Partial<Character> & { id: string }): Character => ({
	name: overrides.id,
	description: '',
	isPlayer: false,
	locationId: 'loc-1',
	stats: { hp: 100, maxHp: 100 },
	inventory: [],
	relationships: {},
	state: 'idle',
	...overrides,
});

const npcSocial = (overrides: Partial<NpcSocialState> & { characterId: string }): NpcSocialState => ({
	role: 'bystander',
	patience: 4,
	patienceMax: 4,
	status: 'engaged',
	want: 'ser deixado em paz',
	wantProgress: 0,
	interests: [],
	topicsCovered: [],
	refusedDemands: [],
	lastInteractionTurn: 0,
	...overrides,
});

const bond = (fromId: string, toId: string, overrides: Partial<Bond> = {}): Bond => ({
	fromId,
	toId,
	affection: 0,
	trust: 0,
	fear: 0,
	lastEventTurn: 0,
	...overrides,
});

const gameState = (overrides: Partial<GameState> = {}): GameState => ({
	id: 'game-1',
	title: 'Test',
	turnCount: 10,
	lastPlayed: 0,
	config: {
		universeType: 'original',
		universeName: 'Fantasy',
		combatStyle: 'descriptive',
		dialogueHeavy: true,
		language: 'pt',
	},
	characters: {
		'player-1': character({ id: 'player-1', name: 'Hero', isPlayer: true }),
	},
	locations: {
		'loc-1': { id: 'loc-1', name: 'Taverna', description: 'Cheira a fumaça.', connectedLocationIds: ['loc-2'] },
		'loc-2': { id: 'loc-2', name: 'Praça', description: 'Ampla.', connectedLocationIds: ['loc-1'] },
	},
	messages: [{ id: 'm1', senderId: 'GM', text: 'Bem-vindo', type: MessageType.NARRATION, timestamp: 1, pageNumber: 1 }],
	events: [],
	playerCharacterId: 'player-1',
	currentLocationId: 'loc-1',
	...overrides,
});

const emptyResponse = (overrides: Partial<GMResponse> = {}): GMResponse => ({
	messages: [],
	stateUpdates: {},
	...overrides,
});

const scene = (overrides = {}) =>
	createScene({
		id: 'scene-1',
		kind: 'dialogue',
		objective: 'Ele entrega a chave?',
		locationId: 'loc-1',
		participantIds: [],
		turnCount: 0,
		...overrides,
	});

describe('turnPipeline — §8.1, o veto (S4)', () => {
	it('para o turno numa recusa e não consome nada, poupando 4 chamadas', () => {
		const gate = evaluateTurnGate({
			story: gameState({ scene: scene() }),
			input: 'saco um rifle de plasma',
			isTypedAction: true,
			ruling: {
				verdict: 'refuse',
				reason: 'not_in_world',
				inFiction: 'Nada neste mundo responde a isso.',
				sideDoor: 'tente com o que existe aqui',
			},
		});

		expect(gate.verdict).toBe('refuse');
		expect(gate.effect.advancesTurn).toBe(false);
		expect(gate.effect.spendsSceneBudget).toBe(false);
		expect(gate.effect.spendsPatience).toBe(false);
		expect(gate.effect.rollsFate).toBe(false);
		expect(gate.effect.persistsMessage).toBe(false);
		expect(gate.effect.skippedCalls).toEqual([
			'classifyAndProcessPlayerInput',
			'generateGameTurn',
			'updateHeavyContext',
			'updateGridPositions',
		]);
		expect(gate.refusalLedger.sceneRefusals).toBe(1);
	});

	it('nunca veta uma opção GERADA, mesmo que o modelo mande um `refuse`', () => {
		const gate = evaluateTurnGate({
			story: gameState({ scene: scene() }),
			input: 'olhar ao redor',
			isTypedAction: false,
			ruling: { verdict: 'refuse', reason: 'not_in_world', inFiction: 'não', sideDoor: 'outra coisa' },
		});

		expect(gate.verdict).toBe('allow');
		expect(gate.effect.advancesTurn).toBe(true);
	});

	it('executa a ação TRADUZIDA quando o veredito é `translate`', () => {
		const gate = evaluateTurnGate({
			story: gameState({ scene: scene() }),
			input: 'hackeio o portão',
			isTypedAction: true,
			ruling: { verdict: 'translate', translatedAs: 'forço a tranca com o pé-de-cabra' },
		});

		expect(gate.verdict).toBe('translate');
		expect(gate.effectiveInput).toBe('forço a tranca com o pé-de-cabra');
		expect(gate.effect.advancesTurn).toBe(true);
	});

	it('rebaixa a recusa sem porta lateral: beco sem saída é bug, não design', () => {
		const gate = evaluateTurnGate({
			story: gameState({ scene: scene() }),
			input: 'voo até a torre',
			isTypedAction: true,
			ruling: { verdict: 'refuse', reason: 'character_cannot', inFiction: 'você não voa' },
		});

		expect(gate.verdict).toBe('allow');
		expect(gate.downgradedFrom).toBe('refuse');
		expect(gate.forcedRung).toBe(6);
		expect(gate.forcedPosition).toBe('desperate');
	});

	it('`rung >= 7` vira veto, não dificuldade', () => {
		const gate = evaluateTurnGate({
			story: gameState({ scene: scene() }),
			input: 'desfaço o universo',
			isTypedAction: true,
			rungOverflow: true,
		});

		expect(gate.verdict).toBe('refuse');
		expect(gate.effect.advancesTurn).toBe(false);
	});
});

describe('turnPipeline — a cena', () => {
	it('nasce com o livro-caixa de recusas montado', () => {
		const created = scene();
		expect(created.refusals).toEqual({ sceneRefusals: 0, lastRefusalTurn: -1, reasonLastUsedTurn: {} });
		expect(created.budget.spent).toBe(0);
		expect(created.status).toBe('active');
	});

	it('reabrir cena zera as recusas da cena mas preserva o intervalo por categoria', () => {
		const created = createScene({
			id: 'scene-2',
			kind: 'dialogue',
			objective: '',
			locationId: 'loc-1',
			participantIds: [],
			turnCount: 12,
			previousRefusals: { sceneRefusals: 2, lastRefusalTurn: 9, reasonLastUsedTurn: { off_stage: 9 } },
		});

		expect(created.refusals?.sceneRefusals).toBe(0);
		expect(created.refusals?.reasonLastUsedTurn).toEqual({ off_stage: 9 });
	});
});

describe('turnPipeline — §8.4, S7 antes de S1', () => {
	it('escreve o snapshot na SAÍDA do local — uma escrita por saída', () => {
		const story = gameState({
			currentLocationId: 'loc-2',
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true, locationId: 'loc-2' }),
				bram: character({ id: 'bram', locationId: 'loc-1' }),
			},
			gridSnapshots: [
				{
					id: 'g1',
					gameId: 'game-1',
					atMessageNumber: 1,
					timestamp: 1,
					locationId: 'loc-1',
					locationName: 'Taverna',
					characterPositions: [
						{ characterId: 'player-1', characterName: 'Hero', position: { x: 5, y: 5 }, isPlayer: true },
						{ characterId: 'bram', characterName: 'bram', position: { x: 3, y: 4 }, isPlayer: false },
					],
					elements: [],
				},
			],
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse(),
			previousLocationId: 'loc-1',
			generateId: () => 'fixed-id',
		});

		expect(result.capturedSnapshot?.locationId).toBe('loc-1');
		expect(result.capturedSnapshot?.visitCount).toBe(1);
		expect(result.capturedSnapshot?.npcPlacements).toEqual([
			{ characterId: 'bram', position: { x: 3, y: 4 }, state: 'idle', whereNext: undefined },
		]);
		expect(result.story.locationSnapshots?.['loc-1']).toBeDefined();
	});

	it('reconstrói o grid do snapshot e DISPENSA a chamada de LLM de grid', () => {
		const story = gameState({
			turnCount: 20,
			currentLocationId: 'loc-1',
			locationSnapshots: {
				'loc-1': {
					locationId: 'loc-1',
					gameId: 'game-1',
					canonicalDescription: 'Cheira a fumaça.',
					elements: [],
					elementStates: {},
					npcPlacements: [{ characterId: 'bram', position: { x: 2, y: 2 }, state: 'idle' }],
					playerChanges: [],
					exits: [],
					danger: 'safe',
					timeOfDay: 'day',
					lastVisitTurn: 3,
					visitCount: 1,
				},
			},
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true, locationId: 'loc-1' }),
				bram: character({ id: 'bram', locationId: 'loc-1' }),
			},
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse(),
			previousLocationId: 'loc-2',
			generateId: () => 'grid-1',
			now: 42,
		});

		expect(result.skipsGridLlmCall).toBe(true);
		expect(result.skippedCalls).toContain('updateGridPositions');
		expect(result.rebuiltGrid?.locationId).toBe('loc-1');
		expect(result.rebuiltGrid?.characterPositions.map((p) => p.characterId).sort()).toEqual(['bram', 'player-1']);
	});

	/**
	 * T7.4 em forma de teste de costura: a deriva roda ANTES da regeneração de
	 * paciência. Invertida, o `withdrawn` voltaria a `engaged` e a deriva não
	 * teria mais ninguém para remover.
	 */
	it('a deriva remove o NPC `withdrawn` ANTES de a regeneração poder ressuscitá-lo', () => {
		const story = gameState({
			turnCount: 30,
			currentLocationId: 'loc-1',
			locationSnapshots: {
				'loc-1': {
					locationId: 'loc-1',
					gameId: 'game-1',
					canonicalDescription: 'Cheira a fumaça.',
					elements: [],
					elementStates: {},
					npcPlacements: [{ characterId: 'bram', position: { x: 2, y: 2 }, state: 'idle' }],
					playerChanges: [],
					exits: [],
					danger: 'safe',
					timeOfDay: 'day',
					lastVisitTurn: 10,
					visitCount: 1,
				},
			},
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true, locationId: 'loc-1' }),
				bram: character({ id: 'bram', locationId: 'loc-1' }),
			},
			npcSocial: {
				bram: npcSocial({
					characterId: 'bram',
					status: 'withdrawn',
					patience: 0,
					lastInteractionTurn: 10,
					whereNext: 'na forja',
				}),
			},
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse(),
			previousLocationId: 'loc-2',
			generateId: () => 'grid-1',
		});

		expect(result.drift?.departed.map((p) => p.characterId)).toEqual(['bram']);
		// Ele não volta ao tabuleiro...
		expect(result.rebuiltGrid?.characterPositions.map((p) => p.characterId)).toEqual(['player-1']);
		// ...e a regeneração não o trouxe de volta para `engaged`.
		expect(result.story.npcSocial?.bram.status).toBe('withdrawn');
	});
});

describe('turnPipeline — o `state` que nunca voltava para `idle`', () => {
	it('libera o combatente quando não há combate em curso', () => {
		const story = gameState({
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true }),
				bram: character({ id: 'bram', state: 'fighting' }),
				morto: character({ id: 'morto', state: 'dead' }),
			},
		});

		const result = applyTurnSystems({ story, response: emptyResponse(), previousLocationId: 'loc-1' });

		expect(result.story.characters.bram.state).toBe('idle');
		// Mortos e inconscientes não se levantam.
		expect(result.story.characters.morto.state).toBe('dead');
	});
});

describe('turnPipeline — §8.5 e §8.6, memória e vínculos', () => {
	it('a promessa que venceu sozinha vira `broke_promise` no MESMO livro-caixa', () => {
		const overdue: MemoryItem = {
			id: 'mem-1',
			gameId: 'game-1',
			kind: 'promise',
			text: 'Prometi trazer a chave a Bram.',
			participantIds: ['player-1', 'bram'],
			keywords: ['chave'],
			importance: 8,
			turn: 2,
			lastAccessTurn: 2,
			status: 'open',
			pinned: true,
			dueTurn: 5,
		};

		const story = gameState({
			turnCount: 9,
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true }),
				bram: character({ id: 'bram' }),
			},
			memories: [overdue],
			bonds: { 'bram->player-1': bond('bram', 'player-1', { trust: 40, affection: 30 }) },
		});

		const result = applyTurnSystems({ story, response: emptyResponse(), previousLocationId: 'loc-1' });

		expect(result.autoBrokenIds).toEqual(['mem-1']);
		expect(result.story.memories?.find((m) => m.id === 'mem-1')?.status).toBe('broken');
		// O motor emitiu o evento e o vínculo sentiu.
		expect(result.story.bonds?.['bram->player-1'].trust).toBeLessThan(40);
	});

	it('um `ledger` por turno: os rótulos do modelo e os deltas do motor dividem o mesmo teto', () => {
		const story = gameState({
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true }),
				bram: character({ id: 'bram' }),
			},
			bonds: { 'bram->player-1': bond('bram', 'player-1') },
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse({
				// Dois eventos pesados no MESMO vínculo, no mesmo turno.
				bondEvents: [
					{ targetId: 'bram', kind: 'killed_ally' },
					{ targetId: 'bram', kind: 'attacked' },
				],
			}),
			previousLocationId: 'loc-1',
		});

		const updated = result.story.bonds?.['bram->player-1'];
		// Teto de magnitude por turno: 25 de afeto, nem um ponto a mais.
		expect(Math.abs(updated!.affection)).toBeLessThanOrEqual(25);
		// E o excedente vira resíduo, não evapora.
		expect(updated!.pendingAffection ?? 0).toBeLessThan(0);
	});
});

describe('turnPipeline — §8.4, o custo social do turno', () => {
	it('cobra a paciência pela tabela do motor e avisa quando o NPC vai embora', () => {
		const story = gameState({
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true }),
				bram: character({ id: 'bram' }),
			},
			npcSocial: { bram: npcSocial({ characterId: 'bram', patience: 1, patienceMax: 4 }) },
			scene: scene(),
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse({
				socialUpdates: [{ characterId: 'bram', socialMove: 'repeat_refused', topicKey: 'a chave' }],
			}),
			previousLocationId: 'loc-1',
		});

		expect(result.story.npcSocial?.bram.patience).toBe(0);
		expect(result.story.npcSocial?.bram.status).toBe('leaving');
		expect(result.leavingIds).toEqual(['bram']);
	});

	it('o relógio de paciência da cena reprojeta a bateria depois de tudo que a move', () => {
		const story = gameState({
			characters: {
				'player-1': character({ id: 'player-1', isPlayer: true }),
				bram: character({ id: 'bram' }),
			},
			npcSocial: { bram: npcSocial({ characterId: 'bram', patience: 4, patienceMax: 4 }) },
			scene: scene(),
		});

		const result = applyTurnSystems({
			story,
			response: emptyResponse({ socialUpdates: [{ characterId: 'bram', socialMove: 'new_question' }] }),
			previousLocationId: 'loc-1',
			generateId: () => 'clock-1',
		});

		const clock = result.story.scene?.clocks.find((c) => c.id === 'clock-1');
		expect(clock).toBeDefined();
		expect(clock?.segments).toBe(4);
		expect(clock?.filled).toBeGreaterThan(0);
		expect(result.story.scene?.npcPatienceClockId).toBe('clock-1');
	});
});
