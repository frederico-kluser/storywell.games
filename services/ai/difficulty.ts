/**
 * @fileoverview S3 na fronteira da IA — ADAPTADOR, não motor.
 *
 * A regra mora em `services/game/difficulty.ts`, entregue por `onda2-game-systems`
 * e canônica: a escada de 7 degraus, os tetos do Cypher, os limiares de atributo,
 * a razão de ferido e a tabela COMPLETA de passos de S3.2. Este arquivo já foi uma
 * cópia provisória daquela tabela — enquanto `services/game/**` não existia — e
 * agora não tem mais nenhuma regra própria.
 *
 * O que sobrou aqui, e por quê:
 *
 * 1. **A tradução `GameState` → `DifficultyContext`.** O motor é puro e recebe um
 *    contexto explícito; quem conhece o formato do save é a camada de IA. Os
 *    passos que dependem de um sinal que o modelo NÃO manda (`allyIdsOnStage`,
 *    `isThreat`, `targetDistance`, `dependsOnTargetBelief`) ficam desligados de
 *    propósito: o motor só concede o passo que consegue verificar.
 * 2. **`clampChances`.** Não é regra de escada: é o clamp do caminho de
 *    COMPATIBILIDADE, para quando o modelo ainda devolve `goodChance`/`badChance`
 *    crus em vez de `rung`. Quando `rung` chega, a tabela manda e este clamp não
 *    entra.
 *
 * Fonte normativa: `docs/game-mechanics-spec.md` §S3.2 e
 * `docs/rpg-design-guidelines.md` §11.7/§11.8.
 *
 * @module services/ai/difficulty
 */

import { ActionOption, DifficultyAssessment, DifficultyRung, GameState } from '../../types';
import { DifficultyContext, RUNG_TABLE, deriveDifficulty, findStatValue } from '../game/difficulty';

/** Busca tolerante na ficha (caixa e acento). Reexportada do motor. */
export const findStat = findStatValue;

/** Nenhum dos dois valores passa de 50. */
const MAX_SINGLE_CHANCE = 50;

/**
 * O teto duro: a banda neutra nunca fica abaixo de 20%.
 * `b + g <= 80` é identicamente `n = 100 − b − g >= 20`.
 */
const MAX_COMBINED_CHANCE = 80;

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/**
 * Re-clampa um par de chances CRUAS vindas do modelo: cada valor em [0, 50] e a
 * soma em 80. Quando a soma estoura, o excesso sai do `badChance` PRIMEIRO —
 * nunca do `goodChance` ([GUIDELINES §11.8]). Punir sem compensar é o erro que a
 * regra existe para impedir.
 *
 * Só o caminho de compatibilidade passa por aqui. Os pares que saem de
 * `RUNG_TABLE` já respeitam os dois tetos por construção.
 */
export const clampChances = (badChance: number, goodChance: number): { badChance: number; goodChance: number } => {
	let bad = clamp(Math.round(badChance), 0, MAX_SINGLE_CHANCE);
	const good = clamp(Math.round(goodChance), 0, MAX_SINGLE_CHANCE);

	const excess = bad + good - MAX_COMBINED_CHANCE;
	if (excess > 0) {
		bad = Math.max(0, bad - excess);
	}

	// Se `goodChance` sozinho ja passa de 80 nao ha o que tirar de `bad`; o teto
	// individual de 50 garante que isso nunca acontece, mas a conta fica honesta.
	return { badChance: bad, goodChance: Math.min(good, MAX_COMBINED_CHANCE - bad) };
};

/** As duas chances de um degrau, direto da tabela do motor. Degrau 0 não sorteia. */
export const chancesForRung = (rung: DifficultyRung): { badChance: number; goodChance: number } => {
	const { badChance, goodChance } = RUNG_TABLE[rung];
	return { badChance, goodChance };
};

/** O que o MODELO devolve por opção, antes de o motor escrever os números. */
export interface RawDifficultySignals {
	/** Degrau cru, 0..6. Um 7 devolvido pelo modelo é veto (S4), não dificuldade. */
	rung?: number;
	/** Justificativa do modelo, nomeando o obstáculo real. ≤ 12 palavras. */
	reason?: string;
	/** Chave de `CharacterStats` consultada. Busca tolerante; ausência não é erro. */
	statKey?: string;
}

/**
 * Traduz o save para o contexto puro que o motor espera.
 *
 * Entra só o que o `GameState` de fato prova. Os relógios da cena (S5) e o grafo
 * social (S6) passam porque agora existem; os passos que dependem de um alvo
 * nomeado ou de distância de grid continuam fora até alguém saber QUAL é o alvo
 * da ação — o modelo não diz, e inventar o alvo daria um passo falso.
 */
const contextFromGameState = (gameState: GameState, statKey?: string): DifficultyContext => {
	const player = gameState.characters?.[gameState.playerCharacterId];
	return {
		statKey,
		playerStats: player?.stats,
		playerHp: player?.stats?.hp,
		playerMaxHp: player?.stats?.maxHp,
		clocks: gameState.scene?.clocks,
		bonds: gameState.bonds,
		subjectId: gameState.playerCharacterId,
	};
};

/** A avaliação de S3 MAIS o sinal de veto de S4. */
export interface AssessedDifficulty {
	/** O que a UI mostra: degrau final, modificadores e as duas chances. */
	assessment: DifficultyAssessment;
	/**
	 * O modelo devolveu `rung >= 7`. **Degrau 7 não existe** (S3.7/T3.5): é
	 * `verdict: 'refuse'` (S4), não dificuldade. Quem aplica a regra dura é
	 * `evaluateRuling`; aqui o sinal só VIAJA — sem ele, a ação impossível era
	 * sorteada como Heroica (bad 50 / good 8) e o turno era gasto.
	 */
	rungOverflow: boolean;
}

/**
 * A avaliação de `assessDifficulty` com o `rungOverflow` que o motor calcula e
 * a versão só-assessment descartava.
 *
 * O campo é exatamente o que `PlayerActionSubmission.rungOverflow` documenta
 * (`hooks/turnPipeline.ts` L214-216) e o que `evaluateRuling` procura para forçar
 * a recusa. Quem devolve análise para a UI tem de usar ESTA função: `rung: 7`
 * chegando ao jogador com as odds da tabela é o BUG-009.
 *
 * @param signals - `rung`, `reason` e `statKey`, como vieram do modelo.
 * @param gameState - Estado de onde saem os passos verificáveis.
 * @returns A avaliação e o sinal de overflow, ambos do motor.
 */
export const assessDifficultyWithVeto = (signals: RawDifficultySignals, gameState: GameState): AssessedDifficulty => {
	const derived = deriveDifficulty({
		rung: signals.rung,
		reason: (signals.reason || '').trim(),
		statKey: signals.statKey,
		context: contextFromGameState(gameState, signals.statKey),
	});
	return { assessment: derived.assessment, rungOverflow: derived.rungOverflow };
};

/**
 * Monta a avaliação completa de uma ação a partir do rótulo do modelo.
 *
 * @param signals - `rung`, `reason` e `statKey`, como vieram do modelo.
 * @param gameState - Estado de onde saem os passos verificáveis.
 * @returns A avaliação, com `finalRung` e as duas chances já derivadas.
 */
export const assessDifficulty = (signals: RawDifficultySignals, gameState: GameState): DifficultyAssessment =>
	assessDifficultyWithVeto(signals, gameState).assessment;

/**
 * Escreve `difficulty`, `goodChance` e `badChance` numa opção — o passo que
 * fecha o buraco aberto quando o schema parou de pedir os dois números ao
 * modelo.
 *
 * COMPATIBILIDADE: um modelo antigo ainda pode devolver `goodChance`/`badChance`
 * e nenhum `rung`. Nesse caso os números do modelo são preservados (só
 * re-clampados), e nenhuma opção sai zerada. Quando `rung` chega, ele MANDA — o
 * palpite do modelo sobre porcentagem nunca vence a tabela.
 */
export const applyDifficultyToOption = (
	option: ActionOption,
	signals: RawDifficultySignals,
	gameState: GameState,
	fallback?: { goodChance?: number; badChance?: number }
): ActionOption => {
	if (typeof signals.rung === 'number') {
		const difficulty = assessDifficulty(signals, gameState);
		return {
			...option,
			difficulty,
			goodChance: difficulty.goodChance,
			badChance: difficulty.badChance,
		};
	}

	const { badChance, goodChance } = clampChances(fallback?.badChance ?? 0, fallback?.goodChance ?? 0);
	return { ...option, goodChance, badChance };
};
