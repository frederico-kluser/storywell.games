/**
 * BUG-002 (huu-20261212) — S1/S6: `refusing` precisa ser LIBERADO quando o afeto
 * sai de nemesis.
 *
 * Contrato:
 * - `types.ts` L951-957: `refusing` significa `affection <= -60` ("não abre cena
 *   de diálogo"). É a projeção da faixa ATUAL do vínculo, não uma bandeira
 *   permanente.
 * - `docs/game-mechanics-spec.md` §S6.2 (tabela de portões): "não conversa |
 *   `affection` = `nemesis` | `NpcSocialState.status = 'refusing'`; nenhuma cena
 *   `dialogue` abre com ele". Quando o vínculo sai de `nemesis`, o portão não vale
 *   mais.
 * - `services/game/social.ts` documenta a liberação em `applyAffectionGate` (e
 *   `__tests__/services/game/social.test.ts` L389-397 prova a entrada e a saída),
 *   mas a função não tinha nenhum call site de produção: nem `applySocialTurn` nem
 *   `openSceneSocial` — as duas funções donas do status — a chamavam.
 *
 * Consequência que este teste fecha: um único beat hostil trancava o NPC fora de
 * toda cena de diálogo para sempre, mesmo depois de reparar o vínculo
 * (`saved_life`, `defended_them`, `kept_promise` …).
 */

import { describe, it, expect } from '@jest/globals';
import { applySocialTurn, canOpenDialogue, createNpcSocialState, openSceneSocial } from '@/services/game/social';
import type { NpcSocialState } from '@/types';

function freshBram(): NpcSocialState {
	return createNpcSocialState({
		characterId: 'bram',
		role: 'bystander',
		want: 'ser deixado em paz',
		turnCount: 0,
	});
}

/** Bram cai para nemesis no turno 1 — o motor o marca `refusing`. */
function nemesisBram(): NpcSocialState {
	const result = applySocialTurn({
		states: { bram: freshBram() },
		updates: [{ characterId: 'bram', socialMove: 'hostile_move' }],
		turnCount: 1,
		affection: { bram: -70 },
	});
	return result.states.bram;
}

describe('S6.2 portão de afeto: refusing must track the CURRENT affection band', () => {
	it('applySocialTurn releases refusing when the bond leaves nemesis', () => {
		const refusing = nemesisBram();
		expect(refusing.status).toBe('refusing');

		// O jogador repara o vínculo: o afeto agora é -10 (faixa `wary`), que não é
		// mais `nemesis`. A condição do portão de S6.2 não vale mais.
		const repaired = applySocialTurn({
			states: { bram: refusing },
			updates: [{ characterId: 'bram', socialMove: 'new_question' }],
			turnCount: 6,
			affection: { bram: -10 },
		});

		expect(repaired.states.bram.status).not.toBe('refusing');
		expect(canOpenDialogue(repaired.states.bram)).toBe(true);
	});

	it('openSceneSocial re-engages a refusing NPC whose affection recovered', () => {
		const refusing: NpcSocialState = {
			...nemesisBram(),
			lastInteractionTurn: 1,
			patience: 1,
			patienceMax: 4,
		};

		const opened = openSceneSocial({
			states: { bram: refusing },
			participantIds: ['bram'],
			turnCount: 30,
			affection: { bram: -10 },
		});

		expect(opened.reengagedIds).toEqual(['bram']);
		expect(canOpenDialogue(opened.states.bram)).toBe(true);
		expect(opened.stillOutIds).not.toContain('bram');
	});
});
