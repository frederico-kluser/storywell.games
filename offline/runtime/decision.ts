/**
 * @fileoverview Provedor de decisão local (d1-2B via `/v1/systemone`).
 *
 * Um forward pass por pergunta, respostas tipadas com probabilidade e confiança.
 * O cliente não interpreta nada: devolve `answers` como o servidor entregou; a
 * política (`services/offline/decision/policy.ts`) é quem transforma rótulo em
 * decisão do motor.
 *
 * @module offline/runtime/decision
 */

import type {
	DecisionAnswer,
	DecisionProvider,
	DecisionRequest,
	DecisionResult,
} from '../../services/offline/contracts';
import type { LlamaServer } from './engine';

interface SystemOneResponse {
	answers?: Record<string, unknown>;
	model?: string;
	usage?: { input_tokens?: number; output_tokens?: number };
}

export function createDecisionProvider(server: LlamaServer): DecisionProvider {
	return {
		async decide(request: DecisionRequest): Promise<DecisionResult> {
			const startedAt = Date.now();
			const response = await server.post<SystemOneResponse>(
				'/v1/systemone',
				{ state: request.state, questions: request.questions },
				request.signal
			);
			if (!response.answers || typeof response.answers !== 'object' || Array.isArray(response.answers)) {
				throw new Error('DECISION_WITHOUT_ANSWERS');
			}
			return {
				answers: response.answers as Record<string, DecisionAnswer>,
				model: response.model ?? server.endpoint.modelId,
				latencyMs: Date.now() - startedAt,
				...(typeof response.usage?.input_tokens === 'number' ? { inputTokens: response.usage.input_tokens } : {}),
			};
		},
	};
}
