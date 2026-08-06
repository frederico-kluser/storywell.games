/**
 * @fileoverview MOTOR de jogo da Onda 2 — ponto único de entrada.
 *
 * Tudo aqui é **função pura**: mesma entrada, mesma saída. Nada de React, nada de
 * IndexedDB, nada de rede, nada de `Date.now()` e nada de `Math.random()`. O turno
 * chega como `turnCount`; o sorteio chega como parâmetro (`roll: () => number`),
 * para o teste injetar um gerador determinístico.
 *
 * A regra que atravessa os cinco módulos é a mesma de [GUIDELINES Regra zero]:
 * **o modelo emite rótulos; o motor calcula números.**
 *
 * | módulo | sistema | o que resolve |
 * |---|---|---|
 * | `scene.ts`      | §2.3/§3.5 | orçamento por `SceneKind`, posição e efeito |
 * | `social.ts`     | S1 | orçamento de conversa por personagem (paciência) |
 * | `combat.ts`     | S2 | cadência de batalha (escalada, respondente, moral) |
 * | `difficulty.ts` | S3 | escada de 7 degraus, passos de ajuste, chances |
 * | `ruling.ts`     | S4 | veto do Mestre (allow / translate / refuse) |
 * | `bonds.ts`      | S6 | grafo de afinidade (afeto, confiança, medo) |
 *
 * Ordem de execução dentro do turno (§8 da spec), para quem for ligar isto:
 * ```
 * 1  ação digitada? evaluateRuling (S4) — 'refuse' PARA AQUI, nada é consumido
 * 3  deriveDifficulty (S3) → applyEscalationChances (S2) → resolveDegree
 * 4  applySocialTurn (S1) / advanceCombatRound (S2) / spent++
 *    ao mudar de local: deriva de cenário (S7) ANTES de openSceneSocial (S1)
 * 6  drainPendingBonds → applyBondStep (S6) → applyBandChangeToPatience (S1)
 * ```
 */

export * from './math';
export * from './scene';
export * from './bonds';
export * from './social';
export * from './difficulty';
export * from './combat';
export * from './ruling';
