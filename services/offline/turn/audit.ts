/**
 * @fileoverview Auditoria pós-narração (Portão 2) e escolha de reparo.
 *
 * O d1 responde quatro `noul` sobre o texto recém-gerado. Este módulo só
 * converte probabilidade em veredito e em qual `REPAIR_*` chamar — nenhuma
 * regra de ficção nova.
 *
 * @module services/offline/turn/audit
 */

import type { DecisionAnswer, TurnAudit } from '../contracts';

/** Probabilidade "sim" de um `noul`; `undefined` quando a pergunta não voltou. */
export function noulProbability(answer: DecisionAnswer | undefined): number | undefined {
	if (!answer || answer.type !== 'noul') return undefined;
	return answer.noul;
}

/** Limiar único para os quatro vereditos (calibrável; hoje conservador). */
export const AUDIT_THRESHOLD = 0.5;

/**
 * Converte as respostas da auditoria em `TurnAudit`.
 *
 * As perguntas são formuladas de modo que "sim" = o texto está correto:
 * respeitou o grau, preservou a agência, manteve o idioma e não contradisse os
 * fatos. Pergunta ausente conta como falha (não há prova de que está certo).
 */
export function auditFromAnswers(answers: Record<string, DecisionAnswer | undefined>): TurnAudit {
	const passed = (key: string): boolean => (noulProbability(answers[key]) ?? 0) >= AUDIT_THRESHOLD;
	const degreeRespected = passed('degree_audit');
	const agencyPreserved = passed('agency_audit');
	const languageKept = passed('language_audit');
	const factsRespected = passed('facts_audit');

	const repairs: TurnAudit['repairs'] = [];
	if (!agencyPreserved) repairs.push('agency');
	if (!degreeRespected) repairs.push('degree');
	if (!languageKept) repairs.push('language');

	return { degreeRespected, agencyPreserved, languageKept, factsRespected, repairs };
}

/** IDs de repair na ordem em que devem rodar (agência primeiro: reescreve mais). */
export const REPAIR_BY_AUDIT = {
	agency: 'REPAIR_AGENCY_VIOLATION',
	degree: 'REPAIR_DEGREE_MISMATCH',
	language: 'REPAIR_LANGUAGE_DRIFT',
} as const;

export function repairsNeeded(audit: TurnAudit): Array<(typeof REPAIR_BY_AUDIT)[keyof typeof REPAIR_BY_AUDIT]> {
	return audit.repairs.map((repair) => REPAIR_BY_AUDIT[repair]);
}

/**
 * Aplica o veredito determinístico de idioma sobre a auditoria do d1.
 *
 * O detector local é mais confiável para "está em pt-BR?" do que um `noul` de
 * 2B; quando ele discorda do d1, vale o detector e o reparo de idioma é
 * recalculado — nunca fica um reparo pendente por um falso negativo.
 */
export function withLanguageVerdict(audit: TurnAudit, matches: boolean): TurnAudit {
	const repairs: TurnAudit['repairs'] = audit.repairs.filter((repair) => repair !== 'language');
	if (!matches) repairs.push('language');
	return { ...audit, languageKept: matches, repairs };
}
