/**
 * BUG CANDIDATE — a model-returned `rung: 7` (the "impossible" step) never
 * becomes the S4 refusal: the AI layer reads only `deriveDifficulty(...).assessment`
 * and throws away `rungOverflow`, so the typed action is rolled as Heroic (rung 6,
 * bad 50 / good 8) instead of being refused without spending the turn.
 *
 * Contract:
 *  - docs/game-mechanics-spec.md §S3.7 T3.5: "Modelo devolve `rung: 7` ... → `rung 7`
 *    vira `verdict: 'refuse'` (S4)".
 *  - services/game/difficulty.ts L22: "Acima do degrau 6 não existe 'muito difícil':
 *    existe impossível, e isso é veto (S4). Um `rung 7` devolvido pelo modelo vira
 *    `verdict: 'refuse'`." `deriveDifficulty` reports it as `rungOverflow` (L340-343).
 *  - services/game/ruling.ts L303: `if (input.rungOverflow && ruling.verdict !== 'refuse')`
 *    forces the refusal — the engine NEEDS the flag.
 *  - hooks/turnPipeline.ts L214-216: `PlayerActionSubmission.rungOverflow` — "O modelo
 *    devolveu `rung >= 7`: veto, não dificuldade" — is the flag that must travel from
 *    the model analysis to the turn gate.
 *
 * Implementation: `assessDifficulty` (services/ai/difficulty.ts L112-118) returns only
 * `.assessment`; `analyzeCustomAction` (services/ai/turn.ts L325-340) has no field to
 * carry the overflow, so nothing in production ever sets `rungOverflow` (grep: the only
 * writers are the types and `evaluateRuling`'s reader). The `rung: 7` result is then
 * reported with the normalised rung 6 and playable odds.
 */

import { describe, it, expect, jest, afterEach } from '@jest/globals';
import * as aiModule from '@/utils/ai';
import { analyzeCustomAction } from '@/services/ai/turn';
import { evaluateTurnGate } from '@/hooks/turnPipeline';
import type { GameState } from '@/types';

const gameState = (): GameState =>
	({
		id: 'game-1',
		title: 'Aethoria',
		turnCount: 3,
		lastPlayed: Date.now(),
		config: { universeName: 'Aethoria', universeType: 'original', language: 'pt', combatStyle: 'descriptive' },
		characters: {
			'player-1': {
				id: 'player-1',
				name: 'Rhea',
				description: 'uma batedora',
				isPlayer: true,
				locationId: 'loc-1',
				stats: { hp: 100, maxHp: 100, gold: 10 },
				inventory: [],
				relationships: {},
				state: 'idle',
			},
		},
		locations: { 'loc-1': { id: 'loc-1', name: 'Vilarejo', description: 'um vilarejo', connectedLocationIds: [] } },
		messages: [],
		events: [],
		playerCharacterId: 'player-1',
		currentLocationId: 'loc-1',
	}) as unknown as GameState;

/** O modelo ignora o próprio contrato: devolve um degrau que não existe. */
const mockRung7Analysis = () =>
	jest.spyOn(aiModule, 'queryLLM').mockResolvedValue({
		text: JSON.stringify({
			ruling: { verdict: 'allow' },
			rung: 7,
			reasoning: 'a parede não tem fresta',
			goodHint: 'nada',
			badHint: 'nada',
		}),
	} as never);

describe('S4 — an impossible typed action (model rung 7) must reach the turn veto', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('surfaces rungOverflow and does not hand the UI a playable roll', async () => {
		// The custom-action prompt says "There is NO rung 7 ... that is a refusal", but
		// the provider enforces no JSON schema; a model that ignores it and answers
		// `rung: 7` is exactly the T3.5 scenario the engine must still catch.
		mockRung7Analysis();

		const result = await analyzeCustomAction('sk-test', 'atravesso a parede com o corpo', gameState(), 'pt');

		const rungOverflow = (result as unknown as { rungOverflow?: boolean }).rungOverflow;

		// The veto must be surfaced to `evaluateRuling`, and an impossible action must
		// never be rolled: odds are derived from the rung table and a rung-6 "Heroic"
		// roll (bad 50 / good 8) would punish the player for trying the impossible.
		expect({
			rungOverflow,
			rollable: result.badChance + result.goodChance > 0,
		}).toEqual({ rungOverflow: true, rollable: false });
	});

	it('leva o sinal da análise ao portão do turno, que veta sem gastar nada', async () => {
		mockRung7Analysis();

		const result = await analyzeCustomAction('sk-test', 'atravesso a parede com o corpo', gameState(), 'pt');
		const gate = evaluateTurnGate({
			story: gameState(),
			input: 'atravesso a parede com o corpo',
			ruling: result.ruling,
			rungOverflow: result.rungOverflow,
			isTypedAction: true,
		});

		// O caminho de PRODUÇÃO: `useGameEngine` lê `submission?.rungOverflow` e o
		// entrega a `evaluateTurnGate`; aqui o sinal sai da camada de IA inteiro.
		expect(gate.verdict).toBe('refuse');
		expect(gate.effect.advancesTurn).toBe(false);
		expect(gate.effect.rollsFate).toBe(false);
		expect(gate.ruling?.inFiction).toBeTruthy();
		expect(gate.ruling?.sideDoor).toBeTruthy();
	});

	/** Um degrau que EXISTE continua virando as odds normais da tabela. */
	it('rung 6 continua sendo Heroico jogável (bad 50 / good 8)', async () => {
		jest.spyOn(aiModule, 'queryLLM').mockResolvedValue({
			text: JSON.stringify({ ruling: { verdict: 'allow' }, rung: 6, reasoning: 'a parede é lisa' }),
		} as never);

		const result = await analyzeCustomAction('sk-test', 'escalo a parede', gameState(), 'pt');

		expect({ bad: result.badChance, good: result.goodChance }).toEqual({ bad: 50, good: 8 });
	});
});
