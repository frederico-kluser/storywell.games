/**
 * @fileoverview Decisions API do OpenRouter — modelos de decisão (System One).
 *
 * `liquid/d1.3-ultra` NÃO é um modelo de chat: não gera texto. Recebe `state` +
 * `questions` tipadas (`noul`, `choice`, `score`) e devolve uma probabilidade
 * para cada rótulo. O motor do jogo continua sendo quem escreve as porcentagens
 * finais; aqui só entram os rótulos calibrados.
 *
 * Rota alfa: `POST https://openrouter.ai/api/alpha/decisions` (não `/api/v1`).
 * Se a conta/chave não tiver acesso à alpha, o chamador DEVE cair para o caminho
 * de chat — a decisão é enriquecimento, não requisito para jogar.
 *
 * @module services/providers/decisions
 */

import { DECISION_MODEL } from '../../constants/models';
import { ProviderError } from './contracts';
import type {
	DecisionAnswer,
	DecisionProvider,
	DecisionRequest,
	DecisionResponse,
	ProviderCredentials,
	ProviderId,
	TokenUsage,
} from './contracts';
import { fetchJson } from './http';

const PROVIDER: ProviderId = 'openrouter';
const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';
const APP_REFERER = 'https://storywell.games';
const APP_TITLE = 'storywell.games';

interface RawDecisionAnswer {
	type?: string;
	noul?: number;
	choice?: string;
	confidence?: number;
	probabilities?: Record<string, number>;
	score?: number;
	legend?: Record<string, string>;
	reason?: string;
}

interface RawDecisionResponse {
	answers?: Record<string, RawDecisionAnswer>;
	model?: string;
	usage?: {
		input_tokens?: number;
		output_tokens?: number;
		cost?: number;
	};
}

const requireKey = (credentials: ProviderCredentials): string => {
	const key = credentials.openrouter?.trim();
	if (!key) {
		throw new ProviderError({
			kind: 'invalid_key',
			message: '[openrouter] decisão exige a chave do OpenRouter',
			provider: PROVIDER,
			retryable: false,
		});
	}
	return key;
};

const toTokenUsage = (usage: RawDecisionResponse['usage']): TokenUsage | undefined => {
	if (!usage) return undefined;
	const promptTokens = usage.input_tokens ?? 0;
	const completionTokens = usage.output_tokens ?? 0;
	return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens };
};

/** Normaliza a resposta sem deixar campos ausentes virarem `NaN`. */
const normalizeAnswer = (raw: RawDecisionAnswer): DecisionAnswer => {
	if (raw.type === 'choice' && typeof raw.choice === 'string') {
		return {
			type: 'choice',
			choice: raw.choice,
			confidence: Number(raw.confidence ?? 0),
			probabilities: raw.probabilities ?? {},
		};
	}
	if (raw.type === 'score' && typeof raw.score === 'number') {
		return {
			type: 'score',
			score: raw.score,
			confidence: Number(raw.confidence ?? 0),
			legend: raw.legend ?? {},
			probabilities: raw.probabilities ?? {},
		};
	}
	if (raw.type === 'noul' && typeof raw.noul === 'number') {
		return { type: 'noul', noul: raw.noul };
	}
	if (raw.type === 'refusal') {
		return { type: 'refusal', ...(raw.reason ? { reason: raw.reason } : {}) };
	}
	throw new ProviderError({
		kind: 'bad_response',
		message: `[openrouter] resposta de decisão sem tipo reconhecível: ${JSON.stringify(raw).slice(0, 200)}`,
		provider: PROVIDER,
		retryable: false,
	});
};

export const openRouterDecisionProvider: DecisionProvider = {
	id: PROVIDER,
	async decide(request: DecisionRequest, credentials: ProviderCredentials): Promise<DecisionResponse> {
		const key = requireKey(credentials);
		const payload = await fetchJson<RawDecisionResponse>(
			DECISIONS_URL,
			{
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${key}`,
					'HTTP-Referer': APP_REFERER,
					'X-Title': APP_TITLE,
				},
				body: JSON.stringify({
					model: request.model || DECISION_MODEL,
					state: request.state,
					questions: request.questions,
				}),
			},
			{
				provider: PROVIDER,
				...(request.signal ? { signal: request.signal } : {}),
				...(request.label ? { label: `decision:${request.label}` } : {}),
			}
		);

		if (!payload.answers || typeof payload.answers !== 'object') {
			throw new ProviderError({
				kind: 'bad_response',
				message: '[openrouter] Decisions respondeu sem `answers`',
				provider: PROVIDER,
				retryable: false,
			});
		}

		const answers: Record<string, DecisionAnswer> = {};
		for (const [keyName, raw] of Object.entries(payload.answers)) {
			answers[keyName] = normalizeAnswer(raw);
		}

		return {
			answers,
			model: payload.model ?? request.model ?? DECISION_MODEL,
			provider: PROVIDER,
			...(toTokenUsage(payload.usage) ? { usage: toTokenUsage(payload.usage) } : {}),
		};
	},
};
