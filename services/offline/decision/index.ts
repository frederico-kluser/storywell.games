/**
 * @fileoverview Ponto único de entrada da CAMADA DE DECISÃO offline.
 *
 * O fluxo do turno, em uma linha:
 *
 * ```ts
 * const input: TurnQuestionInput = { context, story, action, enginePosition, engineEffect };
 * const questions = buildTurnQuestions(input);                 // UMA chamada ao d1
 * const result = await decisionProvider.decide({ state: buildDecisionState(input), questions });
 * const { decision, chances } = resolveTurnDecision({ input, answers: result.answers, engineRung });
 * const roll = deterministicRoll(`${story.id}:${story.turnCount}:${actionIndex}`);
 * const degree = degreeFor(chances, roll);                     // o motor sorteia
 * ```
 *
 * Nada aqui importa React/DOM/rede: é contrato puro, testável no Jest e reusável
 * pelo runtime Electron. A regra do repositório vale em cada arquivo:
 * **o modelo emite rótulos; o motor calcula números.**
 *
 * @module services/offline/decision
 */

export * from './questions';
export * from './chances';
export * from './policy';
export * from './heuristic';
