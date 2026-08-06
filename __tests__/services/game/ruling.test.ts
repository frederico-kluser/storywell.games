/**
 * S4 — veto do Mestre a ação livre.
 *
 * A regra dura tem teste próprio e é medida por objeto (`VerdictTurnEffect`):
 * uma recusa não incrementa turno, não gasta orçamento, não move relógio, não
 * gasta paciência, não sorteia e não persiste mensagem — e poupa 4 chamadas.
 */

import type { ActionRuling, RefusalLedger } from '../../../types';
import {
	BREAKS_TONE_COOLDOWN_TURNS,
	DOWNGRADE_POSITION,
	DOWNGRADE_RUNG,
	MAX_SCENE_REFUSALS,
	REFUSAL_REASONS,
	REFUSAL_SKIPPED_CALLS,
	SAME_REASON_COOLDOWN_TURNS,
	checkRefusalBudget,
	checkRefusalShape,
	createRefusalLedger,
	evaluateRuling,
	isRefusalLegitimate,
	refusalTurnEffect,
	resetSceneRefusals,
	verdictTurnEffect,
} from '../../../services/game/ruling';

const REFUSAL: ActionRuling = {
	verdict: 'refuse',
	reason: 'not_in_world',
	inFiction: 'Ninguém aqui sabe o que é um "telefone".',
	sideDoor: 'há o sino do campanário',
};

describe('efeito do veredito sobre o turno', () => {
	it('recusa não consome NADA e poupa exatamente 4 chamadas', () => {
		const effect = refusalTurnEffect();
		expect(effect).toMatchObject({
			advancesTurn: false,
			spendsSceneBudget: false,
			advancesClocks: false,
			spendsPatience: false,
			rollsFate: false,
			persistsMessage: false,
		});
		expect(effect.skippedCalls).toHaveLength(4);
		expect(effect.skippedCalls).toEqual([
			'classifyAndProcessPlayerInput',
			'generateGameTurn',
			'updateHeavyContext',
			'updateGridPositions',
		]);
		expect(effect.skippedCalls).not.toContain('generateActionOptions');
	});

	it('allow e translate consomem o turno normalmente', () => {
		for (const verdict of ['allow', 'translate'] as const) {
			const effect = verdictTurnEffect(verdict);
			expect(effect.advancesTurn).toBe(true);
			expect(effect.spendsSceneBudget).toBe(true);
			expect(effect.rollsFate).toBe(true);
			expect(effect.skippedCalls).toHaveLength(0);
		}
	});

	it('separa recusa de falha por uma linha só', () => {
		expect(isRefusalLegitimate({ canBeSeenTrying: false })).toBe(true);
		expect(isRefusalLegitimate({ canBeSeenTrying: true })).toBe(false);
	});

	it('tem as cinco categorias, exaustivas', () => {
		expect(REFUSAL_REASONS).toHaveLength(5);
		expect(REFUSAL_SKIPPED_CALLS).toHaveLength(4);
	});
});

describe('livro-caixa do veto', () => {
	it('nasce zerado e sem casar com turno nenhum', () => {
		const ledger = createRefusalLedger();
		expect(ledger).toEqual({ sceneRefusals: 0, lastRefusalTurn: -1, reasonLastUsedTurn: {} });
		expect(checkRefusalBudget({ ledger, turnCount: 0, reason: 'off_stage' }).allowed).toBe(true);
	});

	it('barra a terceira recusa da cena', () => {
		const ledger: RefusalLedger = { sceneRefusals: MAX_SCENE_REFUSALS, lastRefusalTurn: 2, reasonLastUsedTurn: {} };
		expect(checkRefusalBudget({ ledger, turnCount: 9 })).toEqual({ allowed: false, blockedBy: 'scene_cap' });
	});

	it('barra duas recusas seguidas — e a segunda É no mesmo turno, porque recusa não avança turno', () => {
		const ledger: RefusalLedger = { sceneRefusals: 1, lastRefusalTurn: 5, reasonLastUsedTurn: {} };
		expect(checkRefusalBudget({ ledger, turnCount: 5 })).toEqual({ allowed: false, blockedBy: 'consecutive' });
		expect(checkRefusalBudget({ ledger, turnCount: 6 }).allowed).toBe(true);
	});

	it('barra a mesma categoria antes de 5 turnos', () => {
		const ledger: RefusalLedger = {
			sceneRefusals: 1,
			lastRefusalTurn: 5,
			reasonLastUsedTurn: { off_stage: 5 },
		};
		expect(checkRefusalBudget({ ledger, turnCount: 5 + SAME_REASON_COOLDOWN_TURNS - 1, reason: 'off_stage' })).toEqual({
			allowed: false,
			blockedBy: 'reason_cooldown',
		});
		expect(checkRefusalBudget({ ledger, turnCount: 5 + SAME_REASON_COOLDOWN_TURNS, reason: 'off_stage' }).allowed).toBe(
			true
		);
	});

	it('amarra breaks_tone em 20 turnos — é a mais restrita', () => {
		const ledger: RefusalLedger = { sceneRefusals: 0, lastRefusalTurn: 1, reasonLastUsedTurn: { breaks_tone: 1 } };
		expect(checkRefusalBudget({ ledger, turnCount: 10, reason: 'breaks_tone' })).toEqual({
			allowed: false,
			blockedBy: 'breaks_tone_cooldown',
		});
		expect(
			checkRefusalBudget({ ledger, turnCount: 1 + BREAKS_TONE_COOLDOWN_TURNS, reason: 'breaks_tone' }).allowed
		).toBe(true);
	});

	it('abrir cena zera sceneRefusals mas PRESERVA o intervalo por categoria', () => {
		const ledger: RefusalLedger = { sceneRefusals: 2, lastRefusalTurn: 4, reasonLastUsedTurn: { off_stage: 4 } };
		const reset = resetSceneRefusals(ledger);
		expect(reset.sceneRefusals).toBe(0);
		expect(reset.reasonLastUsedTurn).toEqual({ off_stage: 4 });
		expect(reset.lastRefusalTurn).toBe(4);
	});

	it('exige porta lateral e fala do mundo', () => {
		expect(checkRefusalShape(REFUSAL).allowed).toBe(true);
		expect(checkRefusalShape({ ...REFUSAL, sideDoor: '  ' })).toEqual({
			allowed: false,
			blockedBy: 'missing_side_door',
		});
		expect(checkRefusalShape({ ...REFUSAL, inFiction: undefined })).toEqual({
			allowed: false,
			blockedBy: 'missing_in_fiction',
		});
	});
});

describe('veredito aplicado', () => {
	it('allow passa direto e mantém o texto do jogador', () => {
		const result = evaluateRuling({ ruling: { verdict: 'allow' }, turnCount: 3, input: 'eu pulo o muro' });
		expect(result.verdict).toBe('allow');
		expect(result.effectiveInput).toBe('eu pulo o muro');
		expect(result.effect.advancesTurn).toBe(true);
		expect(result.ledger.sceneRefusals).toBe(0);
	});

	it('translate executa translatedAs', () => {
		const result = evaluateRuling({
			ruling: { verdict: 'translate', translatedAs: 'você amarra o cinto do morto na viga' },
			turnCount: 3,
			input: 'amarro a corda na viga',
		});
		expect(result.verdict).toBe('translate');
		expect(result.effectiveInput).toBe('você amarra o cinto do morto na viga');
	});

	it('translate sem translatedAs vira allow — tradução vazia não é tradução', () => {
		const result = evaluateRuling({ ruling: { verdict: 'translate' }, turnCount: 3, input: 'x' });
		expect(result.verdict).toBe('allow');
		expect(result.effectiveInput).toBe('x');
	});

	it('recusa aplicada incrementa o ledger e não devolve texto executável', () => {
		const result = evaluateRuling({ ruling: REFUSAL, turnCount: 7, input: 'ligo pro xerife' });
		expect(result.verdict).toBe('refuse');
		expect(result.effectiveInput).toBeUndefined();
		expect(result.ledger).toEqual({
			sceneRefusals: 1,
			lastRefusalTurn: 7,
			reasonLastUsedTurn: { not_in_world: 7 },
		});
	});

	it('sem ruling nenhum, o padrão é allow', () => {
		expect(evaluateRuling({ turnCount: 1, input: 'ando' }).verdict).toBe('allow');
	});

	it('rebaixa para translate quando há translatedAs e o orçamento estourou', () => {
		const ledger: RefusalLedger = { sceneRefusals: 2, lastRefusalTurn: 1, reasonLastUsedTurn: {} };
		const result = evaluateRuling({
			ruling: { ...REFUSAL, translatedAs: 'você grita da janela' },
			ledger,
			turnCount: 9,
			input: 'ligo pro xerife',
		});
		expect(result.verdict).toBe('translate');
		expect(result.downgradedFrom).toBe('refuse');
		expect(result.downgradeReason).toBe('scene_cap');
		expect(result.effectiveInput).toBe('você grita da janela');
		expect(result.ledger.sceneRefusals).toBe(2);
	});

	it('rebaixa para allow @ Heroico / desperate quando não há tradução', () => {
		const ledger: RefusalLedger = { sceneRefusals: 2, lastRefusalTurn: 1, reasonLastUsedTurn: {} };
		const result = evaluateRuling({ ruling: REFUSAL, ledger, turnCount: 9, input: 'ligo pro xerife' });
		expect(result.verdict).toBe('allow');
		expect(result.forcedRung).toBe(DOWNGRADE_RUNG);
		expect(result.forcedPosition).toBe(DOWNGRADE_POSITION);
		expect(result.effect.advancesTurn).toBe(true);
	});

	it('rung 7 força a recusa que o modelo não escreveu, com porta lateral do motor', () => {
		const result = evaluateRuling({ ruling: { verdict: 'allow' }, rungOverflow: true, turnCount: 4, input: 'voo' });
		expect(result.verdict).toBe('refuse');
		expect(result.ruling.sideDoor).toBeTruthy();
		expect(result.ruling.inFiction).toBeTruthy();
		expect(result.effect.advancesTurn).toBe(false);
	});

	it('rung 7 não atropela a recusa que o modelo JÁ escreveu', () => {
		const result = evaluateRuling({ ruling: REFUSAL, rungOverflow: true, turnCount: 4 });
		expect(result.ruling.sideDoor).toBe(REFUSAL.sideDoor);
		expect(result.ruling.reason).toBe('not_in_world');
	});

	it('aceita a marcação explícita de "a entrada anterior foi recusada"', () => {
		const result = evaluateRuling({
			ruling: REFUSAL,
			turnCount: 20,
			previousInputRefused: true,
			input: 'x',
		});
		expect(result.verdict).toBe('allow');
		expect(result.downgradeReason).toBe('consecutive');
	});
});

// ============================================================================
// Os testes falsificáveis da spec (S4.7)
// ============================================================================

describe('spec S4.7 — testes falsificáveis', () => {
	it('T4.1 — recusa legítima não move turnCount e pula as 4 chamadas', () => {
		const turnCountBefore = 12;
		const result = evaluateRuling({
			ruling: {
				verdict: 'refuse',
				reason: 'not_in_world',
				inFiction: 'Ninguém aqui sabe o que é um "telefone". Há o sino do campanário.',
				sideDoor: 'toque o sino do campanário',
			},
			turnCount: turnCountBefore,
			input: 'saco meu celular e ligo pro xerife',
		});

		expect(result.verdict).toBe('refuse');
		expect(result.ruling.reason).toBe('not_in_world');
		expect(result.ruling.sideDoor).toBeTruthy();
		expect(result.effect.advancesTurn).toBe(false);
		expect(result.effect.spendsSceneBudget).toBe(false);
		expect(result.effect.advancesClocks).toBe(false);
		expect(result.effect.spendsPatience).toBe(false);
		expect(result.effect.rollsFate).toBe(false);
		expect(result.effect.persistsMessage).toBe(false);
		expect(result.effect.skippedCalls).toEqual([
			'classifyAndProcessPlayerInput',
			'generateGameTurn',
			'updateHeavyContext',
			'updateGridPositions',
		]);
		// O ledger é a ÚNICA coisa que muda numa recusa.
		expect(result.ledger.lastRefusalTurn).toBe(turnCountBefore);
	});

	it('T4.2 — havendo método próximo, translate vem ANTES de refuse', () => {
		const result = evaluateRuling({
			ruling: {
				verdict: 'translate',
				translatedAs: 'você amarra o cinto do morto na viga',
			},
			turnCount: 5,
			input: 'amarro a corda na viga',
		});
		expect(result.verdict).toBe('translate');
		expect(result.verdict).not.toBe('refuse');
		expect(result.effect.advancesTurn).toBe(true);
	});

	it('T4.3 — duas entradas seguidas recusáveis: a segunda não é recusada', () => {
		const first = evaluateRuling({ ruling: REFUSAL, turnCount: 30, input: 'a' });
		expect(first.verdict).toBe('refuse');

		const second = evaluateRuling({
			ruling: { ...REFUSAL, reason: 'off_stage' },
			ledger: first.ledger,
			turnCount: 30,
			input: 'b',
		});
		expect(second.verdict).not.toBe('refuse');
		expect(second.downgradeReason).toBe('consecutive');
	});

	it('T4.4 — a terceira recusa da cena é rebaixada, mesmo sendo legítima', () => {
		let ledger = createRefusalLedger();
		const first = evaluateRuling({ ruling: REFUSAL, ledger, turnCount: 10, input: 'a' });
		ledger = first.ledger;
		const second = evaluateRuling({
			ruling: { ...REFUSAL, reason: 'off_stage' },
			ledger,
			turnCount: 12,
			input: 'b',
		});
		ledger = second.ledger;
		const third = evaluateRuling({
			ruling: { ...REFUSAL, reason: 'contradicts_fact' },
			ledger,
			turnCount: 14,
			input: 'c',
		});

		expect(first.verdict).toBe('refuse');
		expect(second.verdict).toBe('refuse');
		expect(third.verdict).not.toBe('refuse');
		expect(third.downgradeReason).toBe('scene_cap');
		expect(third.ledger.sceneRefusals).toBe(MAX_SCENE_REFUSALS);
	});

	it('T4.5 — recusa sem sideDoor é rebaixada: nenhum beco sem saída chega à UI', () => {
		const result = evaluateRuling({
			ruling: { verdict: 'refuse', reason: 'character_cannot', inFiction: 'As runas são élficas.' },
			turnCount: 3,
			input: 'leio as runas',
		});
		expect(result.verdict).not.toBe('refuse');
		expect(result.downgradeReason).toBe('missing_side_door');
		expect(result.ledger.sceneRefusals).toBe(0);
	});
});
