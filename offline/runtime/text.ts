/**
 * @fileoverview Provedor de texto local (LFM3 via `/v1/chat/completions`).
 *
 * A ordem do prompt já é a do KV prefix cache: `system` estável primeiro,
 * `user` dinâmico depois. `thinking` é desligado por padrão nos micro-prompts de
 * prosa (medido: o LFM3 gasta o orçamento de `max_tokens` raciocinando e devolve
 * `content` vazio); o modo crítico/criação de mundo liga.
 *
 * @module offline/runtime/text
 */

import type { TextProvider, TextRequest, TextResult } from '../../services/offline/contracts';
import type { LlamaServer } from './engine';

interface ChatResponse {
	choices?: Array<{
		finish_reason?: string;
		message?: { content?: string | null; reasoning_content?: string };
	}>;
	timings?: { prompt_n?: number; predicted_n?: number };
}

export interface LocalTextProviderOptions {
	/** Sampling recomendado pelo card do LFM3-1.7B. */
	temperature?: number;
	topK?: number;
	repeatPenalty?: number;
}

export function createTextProvider(server: LlamaServer, options: LocalTextProviderOptions = {}): TextProvider {
	return {
		async generate(request: TextRequest): Promise<TextResult> {
			const body: Record<string, unknown> = {
				messages: [
					{ role: 'system', content: request.system },
					{ role: 'user', content: request.user },
				],
				temperature: request.temperature ?? options.temperature ?? 0.7,
				top_k: options.topK ?? 50,
				repeat_penalty: options.repeatPenalty ?? 1.1,
				max_tokens: request.maxTokens,
				stream: false,
				chat_template_kwargs: { enable_thinking: request.thinking },
				...(request.jsonMode && !request.jsonSchema ? { response_format: { type: 'json_object' } } : {}),
				...(request.jsonSchema
					? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: request.jsonSchema } } }
					: {}),
			};
			const response = await server.post<ChatResponse>('/v1/chat/completions', body, request.signal);
			const choice = response.choices?.[0];
			const content = choice?.message?.content ?? '';
			const reasoning = choice?.message?.reasoning_content ?? undefined;
			// O LFM3 com thinking desligado deve devolver content. Se não devolver,
			// quem chama decide reparar/retentar — não inventamos texto aqui.
			return {
				text: content,
				...(reasoning ? { reasoning } : {}),
				...(typeof response.timings?.prompt_n === 'number' ? { promptTokens: response.timings.prompt_n } : {}),
				...(typeof response.timings?.predicted_n === 'number' ? { predictedTokens: response.timings.predicted_n } : {}),
			};
		},
	};
}
