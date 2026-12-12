/**
 * S2 — cadência de batalha.
 *
 * O que os testes protegem: a escalada é aritmética do motor, a escolha de
 * respondente é determinística (mesma entrada ⇒ mesmo id, sempre), o combate
 * nasce com apostas e condições preenchidas mesmo sem uma linha do modelo, e o
 * `hardLimit` de 8 é rede de verdade.
 */

import type { CombatantSnapshot } from '../../../services/game/combat';
import type { CombatStake } from '../../../types';
import {
	COMBAT_HARD_LIMIT,
	DECISION_BEAT_OPTIONS,
	DEFAULT_COMBAT_LABELS,
	DEFAULT_OPTIONS,
	DEFAULT_STAKES,
	ESCALATION_MODIFIERS,
	advanceCombatRound,
	applyEscalationChances,
	chooseRespondents,
	computeBroken,
	createCombatBudget,
	createCombatClock,
	createCombatState,
	escalationDirective,
	escalationForRound,
	escalationModifier,
	isDecisionBeat,
	isStanding,
	optionCountForCombat,
	releaseCombatants,
	shouldEnterCombat,
	shouldExitCombat,
} from '../../../services/game/combat';

function hostile(id: string, over: Partial<CombatantSnapshot> = {}): CombatantSnapshot {
	return { id, hp: 100, maxHp: 100, distance: 3, ...over };
}

describe('escalada', () => {
	it('é min(6, round − 1)', () => {
		expect(escalationForRound(1)).toBe(0);
		expect(escalationForRound(2)).toBe(1);
		expect(escalationForRound(7)).toBe(6);
		expect(escalationForRound(20)).toBe(6);
		expect(escalationForRound(0)).toBe(0);
	});

	it('sobe o bônus BOM cedo e o RUIM tarde — a assimetria é o desenho', () => {
		expect(ESCALATION_MODIFIERS[1]).toEqual({ good: 5, bad: 0 });
		expect(ESCALATION_MODIFIERS[3]).toEqual({ good: 10, bad: 5 });
		expect(ESCALATION_MODIFIERS[6]).toEqual({ good: 10, bad: 15 });
		expect(escalationModifier(99)).toEqual(ESCALATION_MODIFIERS[6]);
		expect(escalationModifier(-3)).toEqual(ESCALATION_MODIFIERS[0]);
	});

	it('aplica os modificadores com os tetos de combate', () => {
		expect(applyEscalationChances({ goodChance: 15, badChance: 20 }, 0)).toEqual({ goodChance: 15, badChance: 20 });
		expect(applyEscalationChances({ goodChance: 15, badChance: 20 }, 1)).toEqual({ goodChance: 20, badChance: 20 });
		expect(applyEscalationChances({ goodChance: 8, badChance: 50 }, 6)).toEqual({ goodChance: 18, badChance: 60 });
	});

	it('nunca deixa a soma passar de 85, cortando primeiro do lado ruim', () => {
		const result = applyEscalationChances({ goodChance: 58, badChance: 50 }, 6);
		expect(result.goodChance + result.badChance).toBeLessThanOrEqual(85);
		expect(result.goodChance).toBe(60);
		expect(result.badChance).toBe(25);
	});

	it('reduz também o lado bom quando o ruim já zerou', () => {
		const result = applyEscalationChances({ goodChance: 90, badChance: 0 }, 0);
		expect(result).toEqual({ goodChance: 60, badChance: 0 });
	});

	it('vira batida de decisão em 6, com 3 opções em vez de 5', () => {
		expect(isDecisionBeat(5)).toBe(false);
		expect(isDecisionBeat(6)).toBe(true);
		expect(optionCountForCombat(5)).toBe(DEFAULT_OPTIONS);
		expect(optionCountForCombat(6)).toBe(DECISION_BEAT_OPTIONS);
	});

	it('tem uma diretiva por degrau', () => {
		expect(escalationDirective(0)).toContain('Opening round');
		expect(escalationDirective(3)).toContain('Two enemies act');
		expect(escalationDirective(6)).toContain('DECISION BEAT');
	});
});

describe('quem responde', () => {
	it('prioriza quem o jogador acabou de atingir, se ainda está em pé', () => {
		const choice = chooseRespondents({
			hostiles: [hostile('a', { distance: 1 }), hostile('b', { distance: 8 })],
			escalation: 0,
			lastHitId: 'b',
		});
		expect(choice.respondentId).toBe('b');
	});

	it('ignora o atingido que caiu e vai para o mais próximo', () => {
		const choice = chooseRespondents({
			hostiles: [hostile('a', { distance: 5 }), hostile('b', { hp: 0 })],
			escalation: 0,
			lastHitId: 'b',
		});
		expect(choice.respondentId).toBe('a');
	});

	it('desempata por menor hp e depois por id — determinismo total', () => {
		const porHp = chooseRespondents({
			hostiles: [hostile('a', { distance: 2, hp: 90 }), hostile('b', { distance: 2, hp: 40 })],
			escalation: 0,
		});
		expect(porHp.respondentId).toBe('b');

		const porId = chooseRespondents({
			hostiles: [hostile('z', { distance: 2 }), hostile('a', { distance: 2 })],
			escalation: 0,
		});
		expect(porId.respondentId).toBe('a');
	});

	it('só nomeia o segundo respondente a partir de escalation 3', () => {
		const hostiles = [hostile('a', { distance: 1 }), hostile('b', { distance: 2 })];
		expect(chooseRespondents({ hostiles, escalation: 2 }).secondRespondentId).toBeUndefined();
		expect(chooseRespondents({ hostiles, escalation: 3 })).toEqual({ respondentId: 'a', secondRespondentId: 'b' });
	});

	it('não inventa respondente quando ninguém está em pé', () => {
		expect(chooseRespondents({ hostiles: [hostile('a', { hp: 0 })], escalation: 4 })).toEqual({});
		expect(chooseRespondents({ hostiles: [], escalation: 0 })).toEqual({});
	});

	it('trata dead/unconscious como fora da luta', () => {
		expect(isStanding(hostile('a', { state: 'dead' }))).toBe(false);
		expect(isStanding(hostile('a', { state: 'unconscious' }))).toBe(false);
		expect(isStanding(hostile('a', { state: 'fighting' }))).toBe(true);
	});
});

describe('moral', () => {
	it('quebra hostis abaixo de 30% de hp, mas só a partir de escalation 3', () => {
		const hostiles = [hostile('a', { hp: 25 }), hostile('b', { hp: 80 })];
		expect(computeBroken({ hostiles, escalation: 2 })).toEqual([]);
		expect(computeBroken({ hostiles, escalation: 3 })).toEqual(['a']);
	});

	it('não quebra quem já caiu', () => {
		expect(computeBroken({ hostiles: [hostile('a', { hp: 0 })], escalation: 5 })).toEqual([]);
	});
});

describe('entrar em combate', () => {
	it('aceita a declaração do modelo', () => {
		expect(shouldEnterCombat({ sceneKind: 'combat' })).toEqual({ enter: true, trigger: 'model_scene_kind' });
	});

	it('entra quando algum personagem virou fighting', () => {
		expect(shouldEnterCombat({ updatedCharacters: [{ id: 'x', state: 'fighting' }] })).toEqual({
			enter: true,
			trigger: 'character_fighting',
		});
	});

	it('entra quando o hp de um NPC caiu — sem uma linha do modelo', () => {
		expect(shouldEnterCombat({ hpBefore: { npc_x: 100 }, hpAfter: { npc_x: 80 }, playerId: 'player' })).toEqual({
			enter: true,
			trigger: 'npc_hp_dropped',
		});
	});

	it('entra quando o hp do jogador caiu com NPC a distância <= 2', () => {
		expect(
			shouldEnterCombat({
				hpBefore: { player: 100 },
				hpAfter: { player: 90 },
				playerId: 'player',
				distances: { npc_x: 2 },
			})
		).toEqual({ enter: true, trigger: 'player_hp_dropped_nearby' });
	});

	it('NÃO entra quando o jogador se feriu longe de todo mundo', () => {
		expect(
			shouldEnterCombat({
				hpBefore: { player: 100 },
				hpAfter: { player: 90 },
				playerId: 'player',
				distances: { npc_x: 7 },
			})
		).toEqual({ enter: false });
	});

	it('NÃO entra por hp que subiu (cura)', () => {
		expect(shouldEnterCombat({ hpBefore: { npc_x: 50 }, hpAfter: { npc_x: 90 } })).toEqual({ enter: false });
	});
});

describe('criação do estado de combate', () => {
	it('nasce com apostas e condições PREENCHIDAS pelo motor', () => {
		const combat = createCombatState({ sceneId: 's1', hostileIds: ['a'] });
		expect(combat.stakes).toEqual([...DEFAULT_STAKES]);
		expect(combat.victoryConditions).toHaveLength(2);
		expect(combat.victoryConditions.every((entry) => entry.length > 0)).toBe(true);
		expect(combat.defeatCondition).toBe(DEFAULT_COMBAT_LABELS.defeatCondition);
		expect(combat.escalation).toBe(0);
		expect(combat.round).toBe(1);
	});

	it('a derrota padrão NÃO é morte', () => {
		expect(DEFAULT_COMBAT_LABELS.defeatCondition).not.toMatch(/morre|morte|matar/i);
	});

	it('aceita a sobrescrita do modelo na rodada 1', () => {
		const combat = createCombatState({
			sceneId: 's1',
			hostileIds: ['a'],
			stakes: ['bond', 'objective'],
			victoryConditions: ['ele confessa', 'você foge com a carta'],
			defeatCondition: 'a carta queima',
		});
		expect(combat.stakes).toEqual(['bond', 'objective']);
		expect(combat.defeatCondition).toBe('a carta queima');
	});

	it('preserva as duas declarações válidas exatamente como vieram', () => {
		const combat = createCombatState({
			sceneId: 's1',
			hostileIds: ['a'],
			stakes: ['bond', 'objective'],
			victoryConditions: ['ele confessa', 'você foge com a carta'],
		});
		expect(combat.stakes).toEqual(['bond', 'objective']);
		expect(combat.victoryConditions).toEqual(['ele confessa', 'você foge com a carta']);
	});

	it('repara declaração curta, vazia e de tipo inválido sem perder o valor do modelo', () => {
		// O Mestre responde `json_object` sem JSON Schema imposto (§0.4), então o runtime
		// não obedece ao tipo das tuplas — cada forma corrompida cai no padrão do motor.
		const vazio = createCombatState({
			sceneId: 's1',
			hostileIds: ['a'],
			stakes: [] as unknown as [CombatStake, CombatStake],
			victoryConditions: [] as unknown as [string, string],
			defeatCondition: '   ',
		});
		expect(vazio.stakes).toEqual([...DEFAULT_STAKES]);
		expect(vazio.victoryConditions).toEqual([...DEFAULT_COMBAT_LABELS.victoryConditions]);
		expect(vazio.defeatCondition).toBe(DEFAULT_COMBAT_LABELS.defeatCondition);

		const invalida = createCombatState({
			sceneId: 's1',
			hostileIds: ['a'],
			stakes: ['bond', 'dignidade'] as unknown as [CombatStake, CombatStake],
			victoryConditions: ['  ', 'ele confessa'] as unknown as [string, string],
		});
		expect(invalida.stakes).toEqual(['bond', DEFAULT_STAKES[1]]);
		expect(invalida.victoryConditions).toEqual([DEFAULT_COMBAT_LABELS.victoryConditions[0], 'ele confessa']);

		const naoString = createCombatState({
			sceneId: 's1',
			hostileIds: ['a'],
			stakes: [42, 'objective'] as unknown as [CombatStake, CombatStake],
			victoryConditions: [null, 'ele foge'] as unknown as [string, string],
		});
		expect(naoString.stakes).toEqual([DEFAULT_STAKES[0], 'objective']);
		expect(naoString.victoryConditions).toEqual([DEFAULT_COMBAT_LABELS.victoryConditions[0], 'ele foge']);
	});

	it('cria o orçamento 5/8 e o relógio obrigatório de 4 segmentos', () => {
		expect(createCombatBudget()).toEqual({ spent: 0, softLimit: 5, hardLimit: 8 });
		const clock = createCombatClock({ id: 'c1', turnCount: 3 });
		expect(clock).toMatchObject({ segments: 4, filled: 0, createdTurn: 3 });
	});
});

describe('rodada a rodada', () => {
	it('avança round e escalada e reescolhe respondentes', () => {
		const combat = createCombatState({ sceneId: 's1', hostileIds: ['a', 'b'] });
		const hostiles = [hostile('a', { distance: 4 }), hostile('b', { distance: 1, hp: 20 })];
		const next = advanceCombatRound({ combat, hostiles, spent: 3 });
		expect(next.combat.round).toBe(2);
		expect(next.combat.escalation).toBe(1);
		expect(next.combat.respondentId).toBe('b');
		expect(next.closed).toBe(false);
	});

	it('recalcula broken a cada rodada', () => {
		const combat = { ...createCombatState({ sceneId: 's1', hostileIds: ['a'] }), round: 4 };
		const next = advanceCombatRound({ combat, hostiles: [hostile('a', { hp: 10 })], spent: 4 });
		expect(next.combat.escalation).toBe(4);
		expect(next.combat.broken).toEqual(['a']);
	});
});

describe('sair do combate', () => {
	it('fecha por hardLimit antes de qualquer outra coisa', () => {
		expect(shouldExitCombat({ spent: COMBAT_HARD_LIMIT })).toMatchObject({
			exit: true,
			exitReason: 'budget_exhausted',
		});
	});

	it('aceita a saída declarada pelo modelo (trégua, rendição, fuga)', () => {
		expect(shouldExitCombat({ spent: 2, modelExitReason: 'player_disengaged' })).toMatchObject({
			exit: true,
			trigger: 'model_exit',
			exitReason: 'player_disengaged',
		});
	});

	it('fecha ao mudar de local', () => {
		expect(shouldExitCombat({ locationBefore: 'a', locationAfter: 'b' })).toMatchObject({
			exit: true,
			exitReason: 'location_changed',
		});
	});

	it('fecha quando todos os hostis caíram', () => {
		expect(shouldExitCombat({ hostiles: [hostile('a', { hp: 0 }), hostile('b', { state: 'dead' })] })).toMatchObject({
			exit: true,
			trigger: 'all_hostiles_down',
		});
	});

	it('fecha quando ninguém no palco está fighting', () => {
		expect(
			shouldExitCombat({
				hostiles: [hostile('a')],
				onStage: [
					{ id: 'a', state: 'idle' },
					{ id: 'p', state: 'idle' },
				],
			})
		).toMatchObject({ exit: true, trigger: 'nobody_fighting' });
	});

	it('não fecha enquanto alguém luta', () => {
		expect(
			shouldExitCombat({
				spent: 2,
				hostiles: [hostile('a')],
				onStage: [{ id: 'a', state: 'fighting' }],
			})
		).toEqual({ exit: false });
	});
});

// ============================================================================
// Os testes falsificáveis da spec (S2.7)
// ============================================================================

describe('spec S2.7 — testes falsificáveis', () => {
	it('T2.1 — hp caindo sem sceneUpdate abre combate com os padrões do motor', () => {
		const entry = shouldEnterCombat({
			updatedCharacters: [{ id: 'npc_x', stats: { hp: 80, maxHp: 100, gold: 0 } }],
			hpBefore: { npc_x: 100 },
			hpAfter: { npc_x: 80 },
			playerId: 'player',
		});
		expect(entry).toEqual({ enter: true, trigger: 'npc_hp_dropped' });

		const combat = createCombatState({ sceneId: 'scene-1', hostileIds: ['npc_x'] });
		expect(combat.escalation).toBe(0);
		expect(combat.stakes).toEqual(['position', 'time']);
		expect(combat.victoryConditions).toHaveLength(2);
		expect(combat.victoryConditions[0]).toBeTruthy();
		expect(combat.victoryConditions[1]).toBeTruthy();
		expect(combat.defeatCondition).toBeTruthy();
		expect(combat.defeatCondition).not.toBeUndefined();

		const clock = createCombatClock({ id: 'clock-1', turnCount: 1 });
		expect(clock.segments).toBe(4);
	});

	it('T2.2 — rodada 7 tem escalation 6 e gera 3 opções, todas saídas', () => {
		expect(escalationForRound(7)).toBe(6);
		expect(optionCountForCombat(escalationForRound(7))).toBe(3);
		expect(escalationDirective(6)).toContain('all three are exits');
	});

	it('T2.3 — hp 25/100 com escalation 4 entra em broken e sai do palco como idle', () => {
		const broken = computeBroken({ hostiles: [hostile('npc_x', { hp: 25 })], escalation: 4 });
		expect(broken).toEqual(['npc_x']);

		const released = releaseCombatants([{ id: 'npc_x', state: 'fighting' }]);
		expect(released[0].state).toBe('idle');
	});

	it('T2.4 — ao terminar, TODO sobrevivente volta a idle (conserta B5)', () => {
		const released = releaseCombatants([
			{ id: 'player', state: 'fighting' },
			{ id: 'aliado', state: 'talking' },
			{ id: 'morto', state: 'dead' },
			{ id: 'caido', state: 'unconscious' },
		]);
		expect(released.map((character) => character.state)).toEqual(['idle', 'idle', 'dead', 'unconscious']);
		expect(released.some((character) => character.state === 'fighting')).toBe(false);
	});

	it('T2.5 — não existe 9ª rodada: o motor fecha na 8ª com budget_exhausted', () => {
		let combat = createCombatState({ sceneId: 's1', hostileIds: ['a'] });
		const hostiles = [hostile('a')];
		let spent = 0;
		let closed = false;

		for (let index = 0; index < 12 && !closed; index += 1) {
			spent += 1;
			const result = advanceCombatRound({ combat, hostiles, spent });
			closed = result.closed;
			if (!closed) combat = result.combat;
			else expect(result.exitReason).toBe('budget_exhausted');
		}

		expect(closed).toBe(true);
		expect(combat.round).toBeLessThanOrEqual(COMBAT_HARD_LIMIT);
		expect(combat.round).toBe(8);
	});
});
