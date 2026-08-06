/**
 * @fileoverview S5 — memória episódica. Barril público do módulo.
 *
 * O motor consome daqui e nada mais. Nenhuma função deste módulo chama LLM, toca
 * React ou toca IndexedDB: são funções puras sobre `MemoryItem[]`, para que o
 * comportamento de recuperação seja testável sem infraestrutura.
 *
 * Fluxo de um turno:
 *   1. pré-prompt   → `selectMemoriesForPrompt` + `buildMemoryBlock`
 *   2. pós-turno    → `ingestEmissions`, `resolveMemories`, `breakMemories`
 *   3. manutenção   → `runMemoryMaintenance` (prazos, pins, consolidação, teto)
 *
 * @module services/memory
 */

export * from './relevance';
export * from './episodicMemory';
export * from './format';
