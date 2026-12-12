/**
 * Regressão BUG-010 — o motor nunca confia na FORMA dos arrays do modelo.
 *
 * A spec §0.4 é explícita: nenhum JSON Schema é imposto de verdade (`response_format:
 * json_object`), então todo teto é garantia do motor, "truncar no pós-processamento,
 * nunca confiar no que o modelo devolveu". `CombatState.stakes` e
 * `CombatState.victoryConditions` são tuplas congeladas cujo contrato é "OBRIGATÓRIOS e
 * nunca `undefined`" (`types.ts` L1042-1073, `services/game/combat.ts` L16-20 e
 * L301-305), porque o bloco `<combat>` de §S2.5 as interpola sem guarda:
 *
 *     STAKES: ${stakeA} and ${stakeB}. HP alone is never the only thing at risk.
 *     WIN IF: ${victoryA} — or — ${victoryB}
 *
 * O Mestre pode devolver um array de 1 item em `sceneUpdate.stakes` /
 * `victoryConditions`; `turnPipeline` repassa cru para `createCombatState`, que copiava
 * os índices 0 e 1 sem checar comprimento/undefined — o segundo slot da tupla nascia
 * `undefined`, exatamente o caso que o contrato congelado proíbe. Este arquivo prova
 * que o slot faltante cai no padrão do motor e que o valor do modelo é preservado.
 */

import { describe, it, expect } from '@jest/globals';
import type { CombatStake } from '@/types';
import { DEFAULT_COMBAT_LABELS, DEFAULT_STAKES, createCombatState } from '@/services/game/combat';

describe('createCombatState — declarações malformadas do modelo não vazam para as tuplas', () => {
	it('mantém duas apostas quando o modelo devolve um array de 1 item', () => {
		const combat = createCombatState({
			sceneId: 'scene-1',
			hostileIds: ['npc_1'],
			// Forma de runtime de uma resposta do Mestre; o JSON Schema não é imposto (§0.4).
			stakes: ['bond'] as unknown as [CombatStake, CombatStake],
		});

		expect(combat.stakes).toHaveLength(2);
		// A declaração faltante cai no padrão do motor para aquele slot.
		expect(combat.stakes).toEqual(['bond', DEFAULT_STAKES[1]]);
		expect(combat.stakes.every((stake) => typeof stake === 'string' && stake.length > 0)).toBe(true);
	});

	it('mantém duas condições de vitória não vazias quando o modelo devolve uma', () => {
		const combat = createCombatState({
			sceneId: 'scene-1',
			hostileIds: ['npc_1'],
			victoryConditions: ['ele confessa'] as unknown as [string, string],
		});

		expect(combat.victoryConditions).toHaveLength(2);
		expect(combat.victoryConditions).toEqual(['ele confessa', DEFAULT_COMBAT_LABELS.victoryConditions[1]]);
		expect(combat.victoryConditions.every((condition) => typeof condition === 'string' && condition.length > 0)).toBe(
			true
		);
	});

	it('o bloco `<combat>` interpolado não imprime undefined', () => {
		const combat = createCombatState({
			sceneId: 'scene-1',
			hostileIds: ['npc_1'],
			stakes: ['bond'] as unknown as [CombatStake, CombatStake],
			victoryConditions: ['ele confessa'] as unknown as [string, string],
		});

		// Mesma interpolação SEM guarda do bloco `<combat>` (§S2.5); o sintoma do BUG-010 é
		// exatamente "STAKES: bond and undefined".
		const stakesLine = `STAKES: ${combat.stakes[0]} and ${combat.stakes[1]}. HP alone is never the only thing at risk.`;
		const victoryLine = `WIN IF: ${combat.victoryConditions[0]} — or — ${combat.victoryConditions[1]}`;
		expect(stakesLine).toBe('STAKES: bond and time. HP alone is never the only thing at risk.');
		expect(victoryLine).toBe('WIN IF: ele confessa — or — você sai do alcance dele');
	});
});
