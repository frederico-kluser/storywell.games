/**
 * S1 — orçamento de conversa por personagem.
 *
 * O bloco final implementa T1.1 a T1.8, os testes falsificáveis da spec. Três
 * deles (T1.4, T1.5, T1.8) existem só para provar que **paciência nunca é
 * restaurada** — os três caminhos de reset que produziam o diálogo eterno.
 */

import type { Character, NpcSocialState, SceneState, SocialUpdate } from '../../../types';
import {
	BASE_PATIENCE_BY_ROLE,
	DEFAULT_SOCIAL_ROLE,
	DEFAULT_WANT_BY_ROLE,
	MAX_SOCIAL_UPDATES,
	SOCIAL_MOVE_COST,
	applyBandChangeToPatience,
	applyAffectionGate,
	applySocialTurn,
	canOpenDialogue,
	canReengage,
	computePatienceMax,
	createNpcSocialState,
	createPatienceClock,
	deriveStanceStatus,
	effectivePatienceCost,
	inferSocialRole,
	isPatienceClockHidden,
	keepsPost,
	openSceneSocial,
	patienceClockFilled,
	pendingRegen,
	regeneratePatience,
	resolveDeparture,
	resolveSceneConflict,
	resolveSocialMove,
	syncPatienceClock,
	wantForRole,
} from '../../../services/game/social';

function npc(over: Partial<NpcSocialState> = {}): NpcSocialState {
	const base = createNpcSocialState({
		characterId: 'bram',
		role: 'bystander',
		want: 'que você vá embora',
		turnCount: 0,
		interests: ['irmao'],
	});
	return { ...base, ...over };
}

function turn(state: NpcSocialState, updates: SocialUpdate[], turnCount = 1) {
	return applySocialTurn({ states: { [state.characterId]: state }, updates, turnCount });
}

describe('paciência inicial', () => {
	it('usa a base do PAPEL NA CENA', () => {
		expect(BASE_PATIENCE_BY_ROLE).toEqual({
			confidant: 8,
			patron: 6,
			merchant: 5,
			bystander: 4,
			gatekeeper: 3,
			rival: 3,
			hostile: 2,
		});
	});

	it('soma os bônus de faixa e clampa em [2,10]', () => {
		expect(computePatienceMax('bystander')).toBe(4);
		expect(computePatienceMax('bystander', { affection: 30 })).toBe(6);
		expect(computePatienceMax('confidant', { affection: 80, trust: 80 })).toBe(10);
		expect(computePatienceMax('hostile', { affection: -50, trust: -50 })).toBe(2);
		expect(computePatienceMax('bystander', { affection: -70 })).toBe(4);
	});

	it('nasce cheia e com o status derivado do saldo', () => {
		const state = createNpcSocialState({ characterId: 'x', role: 'hostile', want: 'sumir', turnCount: 3 });
		expect(state.patience).toBe(2);
		expect(state.patienceMax).toBe(2);
		expect(state.status).toBe('impatient');
		expect(state.lastInteractionTurn).toBe(3);
		expect(state.topicsCovered).toEqual([]);
	});

	it('nasce em refusing quando o afeto já é nemesis', () => {
		const state = createNpcSocialState({
			characterId: 'x',
			role: 'patron',
			want: 'nada',
			turnCount: 0,
			bond: { affection: -80 },
		});
		expect(state.status).toBe('refusing');
		expect(canOpenDialogue(state)).toBe(false);
	});

	it('guarda no máximo 3 interesses', () => {
		const state = createNpcSocialState({
			characterId: 'x',
			role: 'patron',
			want: 'nada',
			turnCount: 0,
			interests: ['a', 'b', 'c', 'd'],
		});
		expect(state.interests).toEqual(['a', 'b', 'c']);
	});
});

describe('o relógio de paciência', () => {
	it('reproduz a tabela de conferência de S1.2 para todo patienceMax de 2 a 10', () => {
		const expected: Record<number, number[]> = {
			2: [0, 2, 4],
			3: [0, 1, 2, 4],
			4: [0, 1, 2, 3, 4],
			5: [0, 1, 2, 2, 3, 4],
			6: [0, 1, 1, 2, 2, 3, 4],
			10: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4],
		};
		for (const [max, sequence] of Object.entries(expected)) {
			const patienceMax = Number(max);
			const actual = sequence.map((_, spent) => patienceClockFilled(patienceMax - spent, patienceMax));
			expect({ patienceMax, actual }).toEqual({ patienceMax, actual: sequence });
		}
	});

	it('revela no PRIMEIRO ponto gasto, para toda largura de bateria', () => {
		for (let patienceMax = 2; patienceMax <= 10; patienceMax += 1) {
			expect(isPatienceClockHidden(patienceClockFilled(patienceMax, patienceMax))).toBe(true);
			expect(isPatienceClockHidden(patienceClockFilled(patienceMax - 1, patienceMax))).toBe(false);
		}
	});

	it('enche (filled === 4) se e somente se a paciência zerou', () => {
		for (let patienceMax = 2; patienceMax <= 10; patienceMax += 1) {
			for (let patience = 0; patience <= patienceMax; patience += 1) {
				expect(patienceClockFilled(patience, patienceMax) === 4).toBe(patience === 0);
			}
		}
	});

	it('cria e ressincroniza o relógio de 4 segmentos', () => {
		const clock = createPatienceClock({ id: 'c1', npcName: 'Bram', turnCount: 4, patience: 4, patienceMax: 4 });
		expect(clock).toMatchObject({ segments: 4, filled: 0, hidden: true, createdTurn: 4 });
		expect(clock.name).toContain('Bram');
		expect(clock.payoff).toContain('Bram');

		const synced = syncPatienceClock(clock, 1, 4);
		expect(synced.filled).toBe(3);
		expect(synced.hidden).toBe(false);
	});
});

describe('custo do turno', () => {
	it('tem a tabela de custos da spec', () => {
		expect(SOCIAL_MOVE_COST).toEqual({
			repeat_refused: 3,
			repeat_topic: 2,
			hostile_move: 2,
			new_question: 1,
			stall: 1,
			address_other: 0,
			concede: 0,
		});
	});

	it('aplica o piso do aviso só quando o custo alcançaria a paciência', () => {
		expect(effectivePatienceCost(3, 3)).toBe(2);
		expect(effectivePatienceCost(4, 3)).toBe(3);
		expect(effectivePatienceCost(4, 1)).toBe(1);
		expect(effectivePatienceCost(2, 3)).toBe(3);
		expect(effectivePatienceCost(1, 3)).toBe(3);
		expect(effectivePatienceCost(10, 0)).toBe(0);
	});

	it('assume new_question quando o modelo não classifica', () => {
		const result = turn(npc(), [{ characterId: 'bram' } as SocialUpdate]);
		expect(result.charges[0].move).toBe('new_question');
		expect(result.states.bram.patience).toBe(3);
	});

	it('cobra repeat_topic quando o assunto já está em topicsCovered, mesmo rotulado como novo', () => {
		const state = npc({ topicsCovered: ['ponte'] });
		expect(resolveSocialMove(state, { characterId: 'bram', socialMove: 'new_question', topicKey: 'Ponte' })).toBe(
			'repeat_topic'
		);
	});

	it('address_other não custa nada', () => {
		const result = turn(npc(), [{ characterId: 'bram', socialMove: 'address_other' }]);
		expect(result.states.bram.patience).toBe(4);
		expect(result.charges[0].cost).toBe(0);
	});

	it('recupera 1 quando o assunto bate num interesse — uma vez por cena', () => {
		const first = turn(npc(), [{ characterId: 'bram', socialMove: 'new_question', topicKey: 'irmao' }]);
		expect(first.states.bram.patience).toBe(4);
		expect(first.charges[0].recovered).toBe(1);

		const second = applySocialTurn({
			states: first.states,
			// Sem `socialMove`: o schema exige, mas o modelo esquece — o motor assume
			// `new_question` e ainda assim cobra `repeat_topic` porque o assunto repetiu.
			updates: [{ characterId: 'bram', topicKey: 'irmao' } as SocialUpdate],
			turnCount: 2,
		});
		expect(second.charges[0].move).toBe('repeat_topic');
		expect(second.charges[0].recovered).toBe(0);
		expect(second.states.bram.patience).toBe(2);
	});

	it('presente aceito devolve 2, limitado ao máximo', () => {
		const state = npc({ patience: 1 });
		const result = applySocialTurn({
			states: { bram: state },
			updates: [{ characterId: 'bram', socialMove: 'new_question' }],
			turnCount: 1,
			giftIds: ['bram'],
		});
		expect(result.states.bram.patience).toBe(2);
	});

	it('trunca em 3 as atualizações do modelo', () => {
		const states = {
			a: npc({ characterId: 'a' }),
			b: npc({ characterId: 'b' }),
			c: npc({ characterId: 'c' }),
			d: npc({ characterId: 'd' }),
		};
		const result = applySocialTurn({
			states,
			updates: ['a', 'b', 'c', 'd'].map((id) => ({ characterId: id, socialMove: 'new_question' as const })),
			turnCount: 1,
		});
		expect(result.charges).toHaveLength(MAX_SOCIAL_UPDATES);
		expect(result.ignoredUpdates).toHaveLength(1);
		expect(result.states.d.patience).toBe(4);
	});

	it('ignora atualização de NPC desconhecido sem quebrar', () => {
		const result = turn(npc(), [{ characterId: 'fantasma', socialMove: 'hostile_move' }]);
		expect(result.charges).toHaveLength(0);
		expect(result.ignoredUpdates).toHaveLength(1);
	});

	it('toca lastInteractionTurn de quem está no palco (não acumula regen à toa)', () => {
		const result = applySocialTurn({ states: { bram: npc() }, turnCount: 12, onStageIds: ['bram'] });
		expect(result.states.bram.lastInteractionTurn).toBe(12);
	});

	it('não recalcula status de quem já está silent/withdrawn/refusing', () => {
		const result = turn(npc({ status: 'silent', patience: 0 }), [{ characterId: 'bram', socialMove: 'new_question' }]);
		expect(result.states.bram.status).toBe('silent');
	});

	it('cai em refusing quando o afeto do turno é nemesis', () => {
		const result = applySocialTurn({
			states: { bram: npc() },
			updates: [{ characterId: 'bram', socialMove: 'hostile_move' }],
			turnCount: 1,
			affection: { bram: -80 },
		});
		expect(result.states.bram.status).toBe('refusing');
	});
});

describe('limiares de status', () => {
	it('deriva engaged / impatient / leaving pelo saldo', () => {
		expect(deriveStanceStatus(5)).toBe('engaged');
		expect(deriveStanceStatus(3)).toBe('engaged');
		expect(deriveStanceStatus(2)).toBe('impatient');
		expect(deriveStanceStatus(1)).toBe('impatient');
		expect(deriveStanceStatus(0)).toBe('leaving');
	});

	it('anuncia quem entrou em impatient e quem entrou em leaving neste turno', () => {
		const result = turn(npc({ patience: 3 }), [{ characterId: 'bram', socialMove: 'repeat_topic' }]);
		expect(result.impatientIds).toEqual(['bram']);
		expect(result.leavingIds).toEqual([]);
	});
});

describe('as duas saídas', () => {
	it('gatekeeper e merchant ficam no posto; os demais vão embora', () => {
		expect(keepsPost('gatekeeper')).toBe(true);
		expect(keepsPost('merchant')).toBe(true);
		expect(keepsPost('bystander')).toBe(false);
		expect(keepsPost('bystander', true)).toBe(true);
	});

	it('silent dispensa whereNext e mantém o NPC no palco', () => {
		const result = resolveDeparture({ state: npc({ role: 'gatekeeper', patience: 0, status: 'leaving' }) });
		expect(result.status).toBe('silent');
		expect(result.staysOnStage).toBe(true);
		expect(result.requiresWhereNext).toBe(false);
		expect(result.missingWhereNext).toBe(false);
		expect(result.state.whereNext).toBeUndefined();
		expect(result.characterState).toBe('idle');
	});

	it('withdrawn exige whereNext e sinaliza quando ele falta', () => {
		const semEndereco = resolveDeparture({ state: npc({ patience: 0, status: 'leaving' }) });
		expect(semEndereco.status).toBe('withdrawn');
		expect(semEndereco.requiresWhereNext).toBe(true);
		expect(semEndereco.missingWhereNext).toBe(true);

		const comEndereco = resolveDeparture({
			state: npc({ patience: 0, status: 'leaving', whereNext: 'no mercado' }),
		});
		expect(comEndereco.missingWhereNext).toBe(false);
		expect(comEndereco.state.whereNext).toBe('no mercado');
	});

	it('o MOTOR escolhe qual das três saídas foi', () => {
		expect(resolveDeparture({ state: npc({ wantProgress: 1 }) }).exitReason).toBe('objective_met');
		expect(resolveDeparture({ state: npc(), affection: -20 }).exitReason).toBe('objective_failed');
		expect(resolveDeparture({ state: npc(), hadRepeatRefused: true }).exitReason).toBe('objective_failed');
		expect(resolveDeparture({ state: npc(), affection: 10 }).exitReason).toBe('escalated');
	});

	it('descarta o relógio da cena na saída — a bateria é que persiste', () => {
		const result = resolveDeparture({ state: npc({ patienceClockId: 'clock-1' }) });
		expect(result.state.patienceClockId).toBeUndefined();
	});
});

describe('regeneração e reengajamento', () => {
	it('devolve 1 ponto a cada 3 turnos de ausência, sem passar do máximo', () => {
		expect(pendingRegen(npc({ patience: 0, lastInteractionTurn: 10 }), 22)).toBe(4);
		const result = regeneratePatience(npc({ patience: 0, lastInteractionTurn: 10 }), 22);
		expect(result.state.patience).toBe(4);
		expect(result.state.lastInteractionTurn).toBe(22);
	});

	it('reabrir no mesmo turno devolve ZERO', () => {
		const result = regeneratePatience(npc({ patience: 1, lastInteractionTurn: 7 }), 7);
		expect(result.regen).toBe(0);
		expect(result.state.patience).toBe(1);
	});

	it('sair de silent/withdrawn exige regen >= 2 e affection > −60', () => {
		const state = npc({ status: 'withdrawn', patience: 0, lastInteractionTurn: 10 });
		expect(canReengage(state, 15, 0)).toBe(false); // regen 1
		expect(canReengage(state, 16, 0)).toBe(true); // regen 2
		expect(canReengage(state, 40, -80)).toBe(false);
		expect(canReengage(npc({ status: 'refusing' }), 100, 0)).toBe(false);
	});

	it('abre a cena zerando topicsCovered/refusedDemands e aplicando só a regen', () => {
		const states = {
			bram: npc({ patience: 1, topicsCovered: ['ponte'], refusedDemands: ['chave'], lastInteractionTurn: 0 }),
		};
		const result = openSceneSocial({ states, participantIds: ['bram'], turnCount: 6 });
		expect(result.states.bram.topicsCovered).toEqual([]);
		expect(result.states.bram.refusedDemands).toEqual([]);
		expect(result.states.bram.patience).toBe(3);
		expect(result.states.bram.status).toBe('engaged');
	});

	it('mantém fora quem ainda não juntou regen suficiente', () => {
		const states = { bram: npc({ status: 'withdrawn', patience: 0, lastInteractionTurn: 10 }) };
		const result = openSceneSocial({ states, participantIds: ['bram'], turnCount: 13 });
		expect(result.states.bram.status).toBe('withdrawn');
		expect(result.stillOutIds).toEqual(['bram']);
		expect(result.reengagedIds).toEqual([]);
	});

	it('reengaja quem já esperou o bastante', () => {
		const states = { bram: npc({ status: 'silent', patience: 0, lastInteractionTurn: 10 }) };
		const result = openSceneSocial({ states, participantIds: ['bram'], turnCount: 20 });
		expect(result.reengagedIds).toEqual(['bram']);
		expect(result.states.bram.status).toBe('engaged');
		expect(result.states.bram.patience).toBe(3);
	});

	it('nunca deixa a cena abrir com nemesis', () => {
		const states = { bram: npc({ patience: 4, lastInteractionTurn: 0 }) };
		const result = openSceneSocial({ states, participantIds: ['bram'], turnCount: 30, affection: { bram: -70 } });
		expect(result.states.bram.status).toBe('refusing');
		expect(result.stillOutIds).toEqual(['bram']);
	});

	it('ignora participante sem estado social', () => {
		const result = openSceneSocial({ states: {}, participantIds: ['ninguem'], turnCount: 3 });
		expect(result.states.ninguem).toBeUndefined();
	});
});

describe('portão de afeto', () => {
	it('entra e sai de refusing conforme o afeto cruza −60', () => {
		const gated = applyAffectionGate(npc({ patience: 4 }), -70);
		expect(gated.status).toBe('refusing');
		expect(applyAffectionGate(gated, -70)).toBe(gated);

		const released = applyAffectionGate(gated, -10);
		expect(released.status).toBe('engaged');
		expect(applyAffectionGate(npc({ patience: 4 }), 0).status).toBe('engaged');
	});
});

describe('paciência × orçamento de cena', () => {
	it('a paciência vence quando os dois disparam no mesmo turno', () => {
		expect(resolveSceneConflict({ anyLeaving: true, spent: 6, hardLimit: 6 })).toBe('patience');
		expect(resolveSceneConflict({ anyLeaving: false, spent: 6, hardLimit: 6 })).toBe('budget');
		expect(resolveSceneConflict({ anyLeaving: false, spent: 2, hardLimit: 6 })).toBe('none');
	});
});

// ============================================================================
// Os testes falsificáveis da spec (S1.7)
// ============================================================================

describe('spec S1.7 — testes falsificáveis', () => {
	it('T1.1 — 4 perguntas novas zeram um bystander e o levam a leaving', () => {
		let states: Record<string, NpcSocialState> = { bram: npc() };
		for (let index = 1; index <= 4; index += 1) {
			const result = applySocialTurn({
				states,
				updates: [{ characterId: 'bram', socialMove: 'new_question', topicKey: `assunto${index}` }],
				turnCount: index,
			});
			states = result.states;
		}
		expect(states.bram.patience).toBe(0);
		expect(states.bram.status).toBe('leaving');

		const departure = resolveDeparture({ state: states.bram, affection: 0 });
		expect(departure.requiresWhereNext).toBe(true);
	});

	it('T1.2 — repetir o mesmo topicKey custa 2, não 1: 4 → 3 → 1', () => {
		const first = turn(npc(), [{ characterId: 'bram', socialMove: 'new_question', topicKey: 'ponte' }], 1);
		expect(first.states.bram.patience).toBe(3);

		const second = applySocialTurn({
			states: first.states,
			updates: [{ characterId: 'bram', socialMove: 'repeat_topic', topicKey: 'ponte' }],
			turnCount: 2,
		});
		expect(second.charges[0].cost).toBe(2);
		expect(second.states.bram.patience).toBe(1);
	});

	it('T1.3 — concede sobe 1, marca wantProgress e leva à saída CONSEGUIU', () => {
		const state = npc({ patience: 2 });
		const result = turn(state, [{ characterId: 'bram', socialMove: 'concede' }]);
		expect(result.states.bram.patience).toBe(3);
		expect(result.states.bram.wantProgress).toBeGreaterThanOrEqual(1);
		expect(resolveDeparture({ state: result.states.bram, affection: -50 }).exitReason).toBe('objective_met');

		const cheio = turn(npc({ patience: 4 }), [{ characterId: 'bram', socialMove: 'concede' }]);
		expect(cheio.states.bram.patience).toBe(4);
	});

	it('T1.4 — quem saiu no turno 10 volta no 22 com a REGEN, não com a bateria cheia', () => {
		const state = npc({ status: 'withdrawn', patience: 0, lastInteractionTurn: 10, patienceMax: 6 });
		const result = openSceneSocial({ states: { bram: state }, participantIds: ['bram'], turnCount: 22 });
		expect(result.states.bram.patience).toBe(4);
		expect(result.states.bram.patience).toBeLessThan(result.states.bram.patienceMax);
		expect(result.states.bram.status).toBe('engaged');
	});

	it('T1.5 — cena fechada por orçamento NÃO restaura a paciência na cena seguinte', () => {
		const afterScene = npc({ patience: 3, lastInteractionTurn: 6, topicsCovered: ['a'] });
		const reopened = openSceneSocial({
			states: { bram: afterScene },
			participantIds: ['bram'],
			turnCount: 6,
		});
		expect(reopened.states.bram.patience).toBe(3);
		expect(reopened.states.bram.topicsCovered).toEqual([]);
	});

	it('T1.6 — o piso do aviso salva o turno de impatient do gatekeeper', () => {
		const gatekeeper = npc({ role: 'gatekeeper', patience: 3, patienceMax: 3 });
		const first = turn(gatekeeper, [{ characterId: 'bram', socialMove: 'repeat_refused', topicKey: 'passagem' }], 1);
		expect(first.charges[0].rawCost).toBe(3);
		expect(first.charges[0].cost).toBe(2);
		expect(first.states.bram.patience).toBe(1);
		expect(first.states.bram.status).toBe('impatient');

		const second = applySocialTurn({
			states: first.states,
			updates: [{ characterId: 'bram', socialMove: 'repeat_refused', topicKey: 'passagem' }],
			turnCount: 2,
		});
		expect(second.charges[0].cost).toBe(3);
		expect(second.states.bram.patience).toBe(0);
		expect(second.states.bram.status).toBe('leaving');
		expect(second.repeatRefusedIds).toEqual(['bram']);
	});

	it('T1.7 — o gatekeeper que zera FICA no posto: silent, sem whereNext', () => {
		const gatekeeper = npc({ role: 'gatekeeper', patience: 0, patienceMax: 3, status: 'leaving' });
		const departure = resolveDeparture({ state: gatekeeper });
		expect(departure.status).toBe('silent');
		expect(departure.status).not.toBe('withdrawn');
		expect(departure.staysOnStage).toBe(true);
		expect(departure.requiresWhereNext).toBe(false);
	});

	it('T1.8 — subir de faixa aplica a DIFERENÇA, nunca restaura a bateria', () => {
		const state = npc({ patience: 1, patienceMax: 4 });
		const result = applyBandChangeToPatience(state, { affection: 12 });
		expect(result.nextMax).toBe(5);
		expect(result.state.patience).toBe(2);
		expect(result.state.patience).not.toBe(result.nextMax);

		const queda = applyBandChangeToPatience(result.state, { affection: -30 });
		expect(queda.nextMax).toBe(2);
		expect(queda.state.patience).toBe(0);
		expect(queda.state.status).toBe('leaving');
	});
});

// ============================================================================
// Classificação — de onde vêm `role` e `want` quando ninguém os declara
// ============================================================================

const npcCharacter = (over: Partial<Character> & { id: string }): Character => ({
	name: over.id,
	description: '',
	isPlayer: false,
	locationId: 'loc-1',
	stats: { hp: 100, maxHp: 100 },
	inventory: [],
	relationships: {},
	state: 'idle',
	...over,
});

const combatScene = (hostileIds: string[]): SceneState =>
	({
		id: 'scene-1',
		kind: 'combat',
		status: 'active',
		objective: '',
		participantIds: hostileIds,
		locationId: 'loc-1',
		budget: { spent: 0, softLimit: 5, hardLimit: 8 },
		startedTurn: 0,
		clocks: [],
		combat: { sceneId: 'scene-1', hostileIds },
	}) as unknown as SceneState;

describe('inferSocialRole — o papel NA CENA, dos sinais que existem', () => {
	it('sem sinal nenhum, o degrau neutro dos sete papéis', () => {
		expect(inferSocialRole(npcCharacter({ id: 'bram' }))).toBe(DEFAULT_SOCIAL_ROLE);
		expect(DEFAULT_SOCIAL_ROLE).toBe('bystander');
		expect(BASE_PATIENCE_BY_ROLE[inferSocialRole(npcCharacter({ id: 'bram' }))]).toBe(4);
	});

	it('quem está lutando é hostile — base 2, uma frase e um aviso', () => {
		const role = inferSocialRole(npcCharacter({ id: 'bram', state: 'fighting' }));
		expect(role).toBe('hostile');
		expect(BASE_PATIENCE_BY_ROLE[role]).toBe(2);
	});

	it('quem S2 marcou como hostil na cena é hostile mesmo antes de sacar a arma', () => {
		expect(inferSocialRole(npcCharacter({ id: 'bram' }), combatScene(['bram']))).toBe('hostile');
		expect(inferSocialRole(npcCharacter({ id: 'sera' }), combatScene(['bram']))).toBe('bystander');
	});

	it('a lista de hostis pode chegar por parâmetro, sem cena montada', () => {
		expect(inferSocialRole(npcCharacter({ id: 'bram' }), undefined, { hostileIds: ['bram'] })).toBe('hostile');
	});

	/** A briga vence o vínculo: `SocialRole` é o papel NA CENA, não o histórico. */
	it('um confidant que sacou a espada é hostile NESTA cena', () => {
		const role = inferSocialRole(npcCharacter({ id: 'bram', state: 'fighting' }), undefined, {
			bond: { affection: 80, trust: 80 },
		});
		expect(role).toBe('hostile');
	});

	it('morto e inconsciente não entram por este caminho', () => {
		expect(inferSocialRole(npcCharacter({ id: 'bram', state: 'dead' }), undefined, { bond: { affection: -90 } })).toBe(
			'bystander'
		);
		expect(inferSocialRole(npcCharacter({ id: 'bram', state: 'unconscious' }))).toBe('bystander');
	});

	it('nemesis (affection <= -60) é hostile; wary e hostile são rival', () => {
		const bram = npcCharacter({ id: 'bram' });
		expect(inferSocialRole(bram, undefined, { bond: { affection: -60 } })).toBe('hostile');
		expect(inferSocialRole(bram, undefined, { bond: { affection: -59 } })).toBe('rival');
		expect(inferSocialRole(bram, undefined, { bond: { affection: -8 } })).toBe('rival');
		expect(inferSocialRole(bram, undefined, { bond: { affection: -7 } })).toBe('bystander');
	});

	/** O caso que o handoff da onda anterior citou: confidant recebia 4 em vez de 8. */
	it('affection loyal + trust open é confidant — base 8, não 4', () => {
		const bram = npcCharacter({ id: 'bram' });
		const role = inferSocialRole(bram, undefined, { bond: { affection: 40, trust: 20 } });
		expect(role).toBe('confidant');
		expect(BASE_PATIENCE_BY_ROLE[role]).toBe(8);
		expect(BASE_PATIENCE_BY_ROLE[role] - BASE_PATIENCE_BY_ROLE.bystander).toBe(4);
	});

	it('afeto alto SEM confiança não vira confidant: os dois eixos contam', () => {
		const bram = npcCharacter({ id: 'bram' });
		expect(inferSocialRole(bram, undefined, { bond: { affection: 40, trust: 7 } })).toBe('bystander');
		expect(inferSocialRole(bram, undefined, { bond: { affection: 24, trust: 80 } })).toBe('bystander');
	});

	/**
	 * A PROVA de que os sinais existentes não chegam a `patron`, `merchant` e
	 * `gatekeeper`: nenhuma combinação de vínculo e `state` os alcança. Não é
	 * esquecimento — é a ausência de `occupation` em `Character` e de `occupantId`
	 * em `Location`.
	 */
	it('nenhum vínculo possível produz patron, merchant ou gatekeeper', () => {
		const bram = npcCharacter({ id: 'bram' });
		const produced = new Set<string>();
		for (let affection = -100; affection <= 100; affection += 1) {
			for (let trust = -100; trust <= 100; trust += 25) {
				produced.add(inferSocialRole(bram, undefined, { bond: { affection, trust } }));
			}
		}
		for (const state of ['idle', 'talking', 'fighting', 'unconscious', 'dead'] as const) {
			produced.add(inferSocialRole(npcCharacter({ id: 'bram', state })));
		}
		expect([...produced].sort()).toEqual(['bystander', 'confidant', 'hostile', 'rival']);
		expect(produced.has('patron')).toBe(false);
		expect(produced.has('merchant')).toBe(false);
		expect(produced.has('gatekeeper')).toBe(false);
	});
});

describe('wantForRole — §5.1: sem `want` o NPC não fala', () => {
	it('todo papel tem um desejo concreto e não vazio', () => {
		(Object.keys(BASE_PATIENCE_BY_ROLE) as (keyof typeof BASE_PATIENCE_BY_ROLE)[]).forEach((role) => {
			expect(wantForRole(role).length).toBeGreaterThan(0);
			expect(wantForRole(role)).toBe(DEFAULT_WANT_BY_ROLE[role]);
		});
	});

	it('o chamador substitui a frase sem tocar no motor', () => {
		expect(wantForRole('hostile', { hostile: 'that you kneel' })).toBe('that you kneel');
		expect(wantForRole('rival', { hostile: 'that you kneel' })).toBe(DEFAULT_WANT_BY_ROLE.rival);
	});

	it('um NPC criado pela classificação nasce com papel E desejo', () => {
		const bond = { affection: 40, trust: 20 };
		const role = inferSocialRole(npcCharacter({ id: 'bram' }), undefined, { bond });
		const state = createNpcSocialState({ characterId: 'bram', role, want: wantForRole(role), turnCount: 0, bond });
		expect(state.role).toBe('confidant');
		expect(state.want).not.toBe('');
		// base 8 (confidant) + 2 (loyal) + 0 (open) — contra os 4 + 2 = 6 do bystander.
		expect(state.patienceMax).toBe(10);
		expect(state.patience).toBe(10);
	});
});
