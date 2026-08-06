/**
 * @fileoverview Prompt Helpers - Utility Functions for Prompt Construction
 *
 * This module re-exports inventory formatting functions and provides
 * additional helpers specific to prompt construction.
 *
 * @module prompts/helpers
 */

import { ChatMessage, MessageType } from '../../../types';

// Re-export inventory formatting functions
export {
  formatInventoryForPrompt,
  formatInventorySimple,
  formatNPCsForPrompt,
  formatStatsForPrompt,
  formatItem,
  normalizeInventory,
} from '../../../utils/inventory';

// Re-export economy formatting functions
export {
  formatEconomyRulesForPrompt,
  formatPriceRangesForPrompt,
  getEconomyRulesForGMPrompt,
  getItemAwarenessRulesForPrompt,
  calculateSellPrice,
} from '../../../constants/economy';

// ============================================================================
// JANELA NARRATIVA (S5/B3)
// ============================================================================
//
// ESTE ARQUIVO É O ÚNICO PONTO DE ACOPLAMENTO. Os três prompts que leem o
// histórico (`actionOptions`, `customActionAnalysis`, `textClassification`) e
// `openaiClient.ts` passam TODOS por aqui. Trocar a implementação por
// `utils/messages.ts` na integração é editar UM arquivo, não cinco.
//
// >>> NOTA DE INTEGRAÇÃO (onda2-memory-persistence) <<<
// A filha `onda2-memory-persistence` entregou em `utils/messages.ts` as funções
// `DEFAULT_RECENT_MESSAGES`, `SIDE_TASK_RECENT_MESSAGES`, `getNarrativeWindow`,
// `formatRecentMessagesForPrompt`, `createSenderNameResolver` e
// `formatMessagesForPrompt`. Elas NÃO existem nesta worktree (aqui
// `utils/messages.ts` só tem `sanitizeMessages`), e `utils/**` está fora do meu
// escopo — então o que segue é um SHIM com o MESMO contrato.
//
// Ao integrar, apague o corpo das três definições abaixo e re-exporte:
//
//     export {
//       DEFAULT_RECENT_MESSAGES,
//       SIDE_TASK_RECENT_MESSAGES,
//       getNarrativeWindow,
//     } from '../../../utils/messages';
//
// Nenhum chamador muda: as assinaturas são idênticas de propósito.

/** Orçamento de FICÇÃO da janela do Mestre. Era 100 — a causa do contexto inchado. */
export const DEFAULT_RECENT_MESSAGES = 12;

/** Orçamento de FICÇÃO das tarefas laterais (opções, ação livre, classificação). */
export const SIDE_TASK_RECENT_MESSAGES = 6;

/**
 * Orçamento SEPARADO para linhas `SYSTEM`. Existe porque S5/S6 passam a emitir
 * mensagens de sistema ("Promessa cumprida", "Bram passou a confiar em você") e
 * um `slice(-12)` cego deixaria elas COMEREM os slots da ficção.
 */
export const DEFAULT_SYSTEM_MESSAGES = 2;

/** O recorte de histórico que vai ao prompt, com os dois orçamentos separados. */
export interface NarrativeWindow {
  /** Ficção + sistema remesclados em ORDEM CRONOLÓGICA. É isto que vai ao prompt. */
  ordered: ChatMessage[];
  /** Só `NARRATION` e `DIALOGUE`, na ordem original. */
  fiction: ChatMessage[];
  /** Só `SYSTEM`, na ordem original. */
  system: ChatMessage[];
}

/**
 * Recorta o histórico com orçamentos independentes para ficção e para sistema.
 *
 * O caso que isto resolve, medido: 12 narrações seguidas de 6 linhas `SYSTEM`.
 * `slice(-12)` devolve **6** mensagens de ficção; esta janela devolve **12**,
 * mais as 2 linhas de sistema mais recentes, tudo em ordem cronológica.
 *
 * Mensagens `ephemeral` (a fala do mundo numa recusa de S4) NUNCA entram: elas
 * são mostradas e descartadas, e não podem poluir o contexto com coisas que não
 * aconteceram.
 */
export function getNarrativeWindow(
  messages: ChatMessage[],
  fictionBudget: number = DEFAULT_RECENT_MESSAGES,
  systemBudget: number = DEFAULT_SYSTEM_MESSAGES,
): NarrativeWindow {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ordered: [], fiction: [], system: [] };
  }

  const fictionSlots = Math.max(0, fictionBudget);
  const systemSlots = Math.max(0, systemBudget);

  // Percorre de trás para frente gastando cada orçamento no seu próprio bolso.
  const keptIndexes = new Set<number>();
  let fictionLeft = fictionSlots;
  let systemLeft = systemSlots;

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.ephemeral) {
      continue;
    }
    const isSystem = message.type === MessageType.SYSTEM;
    if (isSystem && systemLeft > 0) {
      systemLeft -= 1;
      keptIndexes.add(i);
    } else if (!isSystem && fictionLeft > 0) {
      fictionLeft -= 1;
      keptIndexes.add(i);
    }
    if (fictionLeft === 0 && systemLeft === 0) {
      break;
    }
  }

  // Remescla pela ordem do array original, que já é a ordem cronológica.
  const ordered = messages.filter((_, index) => keptIndexes.has(index));

  return {
    ordered,
    fiction: ordered.filter((m) => m.type !== MessageType.SYSTEM),
    system: ordered.filter((m) => m.type === MessageType.SYSTEM),
  };
}

/**
 * Recorte do histórico para prompt.
 *
 * @deprecated Prefira `getNarrativeWindow(...).ordered`, que deixa os dois
 * orçamentos explícitos. Mantido com a assinatura original porque
 * `openaiClient.ts` (de outra filha) o importa — trocar a semântica por dentro
 * é seguro; trocar a assinatura quebraria o build dela.
 */
export function getRecentMessagesForPrompt(
  messages: ChatMessage[],
  limit: number = DEFAULT_RECENT_MESSAGES,
): ChatMessage[] {
  return getNarrativeWindow(messages, limit, DEFAULT_SYSTEM_MESSAGES).ordered;
}
