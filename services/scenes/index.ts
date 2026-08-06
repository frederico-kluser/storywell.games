/**
 * @fileoverview S7 — cache de cenário visitado. Barril público do módulo.
 *
 * A ordem de re-hidratação é determinística e a numeração abaixo é a mesma de
 * S7.2. Quem integra isto no motor NÃO pode trocar 4 por 6:
 *
 *   1. carrega o `LocationSnapshot`; ausente → caminho normal de primeira visita
 *   2. reusa `Location.backgroundImage` (já funciona hoje)
 *   3. RECONCILIA — `reconcilePlacements`, o passo 0, roda em TODO `elapsed`
 *   4. aplica a tabela de deriva — `applyDrift`
 *   5. reconstrói o grid — `buildGridSnapshotFromLocation`
 *      → NÃO chama `updateGridPositions` (−1 chamada de LLM)
 *      → NÃO chama `createInitialGridSnapshot` (que inventa uma sala vazia)
 *   6. SÓ ENTÃO abre a cena: zera `topicsCovered`/`refusedDemands` e aplica a
 *      regeneração de paciência de S1, e somente a quem sobrou no palco
 *   7. injeta `<revisit>` — `buildRevisitBlock`
 *
 * `applyDrift` já executa 3 e 4 na ordem certa.
 *
 * @module services/scenes
 */

export * from './locationSnapshot';
export * from './format';
