/**
 * @fileoverview HEURÍSTICA DETERMINÍSTICA — o `DecisionProvider` de reserva.
 *
 * Não é IA e não finge ser: é um conjunto de regras explícitas, legíveis, que
 * responde QUALQUER pergunta que o pipeline pergunte para que o jogo rode
 * offline (testes, integração sem o d1-2B, fallback de emergência). Mesma
 * entrada ⇒ mesma saída; sem `Math.random()`, sem `Date.now()`, sem modelo.
 *
 * O que ela NÃO faz: imitar o d1. A confiança de cada resposta é
 * `HEURISTIC_CONFIDENCE = 0.5` de propósito — na cascata de `chances.ts` isso cai
 * na faixa 'blend', então o degrau do MOTOR continua valendo metade. Uma
 * heurística que devolvesse confiança alta fingiria saber o que não sabe.
 *
 * Os textos de razão em inglês são os mesmos do estado compacto
 * (`buildDecisionState`): a heurística lê o JSON do `DecisionRequest.state` e
 * responde por id de pergunta — nunca por posição no mapa.
 *
 * @module services/offline/decision/heuristic
 */

import type { OutcomePosition, OutcomeEffect } from '../../../types';
import { clamp } from '../../game/math';
import type {
	DecisionAnswer,
	DecisionProvider,
	DecisionQuestion,
	DecisionRequest,
	DecisionResult,
	OfflineSceneMode,
} from '../contracts';
import { decodeDecisionState, type DecisionStateSnapshot } from './questions';

// ============================================================================
// Constantes da heurística
// ============================================================================

/** Id do "modelo" nas telemetrias — deixa claro que não houve d1 nenhum. */
export const HEURISTIC_MODEL_ID = 'heuristic-deterministic';

/** Confiança de toda resposta heurística (nunca alta: ela não sabe, ela chuta por regra). */
export const HEURISTIC_CONFIDENCE = 0.5;

/** Verdade assumida para os auditores (a narração passou; o pós-portão decide de fato). */
const AUDIT_PROBABILITY = 0.95;

/** Gate de background desligado por padrão. */
const BACKGROUND_OFF = 0.05;

/** `noul` sem regra específica: sem sinal (0.5), nunca "sim" por acidente. */
const NEUTRAL_NOUL = 0.5;

/** Probabilidade de impossível quando a ação tem marcador claro de quebra de mundo. */
const WORLD_BREAKING_PROBABILITY = 0.9;

/** Probabilidade de "momento crítico" quando a tensão do plano já está no pico. */
const HIGH_TENSION_CRITICAL_PROBABILITY = 0.65;

/** Piso de tensão em que a heurística marca momento crítico. */
const HIGH_TENSION = 4;

/** Gate de grid quando o estado tem referência de grid. */
const GRID_REFERENCE_PROBABILITY = 0.65;

/**
 * Marcadores explícitos de ação impossível. São POUCOS de propósito: a
 * heurística só veta o que é grosseiramente óbvio; o resto é papel do d1.
 * Minúsculas, sem acento — o texto da ação é comparado em `toLowerCase()`.
 */
export const WORLD_BREAKING_MARKERS: readonly string[] = [
	'teleport',
	'teletransport',
	'time travel',
	'viagem no tempo',
	'resurrect',
	'ressuscit',
	'mind control',
	'controle mental',
	'god mode',
	'instant kill',
	'wish for',
	'desejo que',
	'summon ',
	'invocar um',
];

/**
 * Palavras que sugerem uma ação ARRISCADA/complexa (soma +1 no degrau). A lista
 * é deliberadamente curta e grosseira — é um chute documentado, não um modelo.
 */
export const AMBITION_KEYWORDS: readonly string[] = [
	'attack',
	'fight',
	'force',
	'break',
	'climb',
	'jump',
	'steal',
	'persuade',
	'convince',
	'intimidate',
	'hack',
	'sneak',
	'run',
	'swim',
	'carry',
	'lift',
	'lockpick',
	'atac',
	'luta',
	'forca',
	'força',
	'arromb',
	'escal',
	'salt',
	'roub',
	'persuad',
	'convenc',
	'intimid',
	'invad',
	'corr',
	'nad',
	'carreg',
	'levant',
];

/** Palavras que sugerem uma ação TRIVIAL (subtrai −1 no degrau). */
export const SIMPLE_KEYWORDS: readonly string[] = [
	'look',
	'ask',
	'talk',
	'say',
	'wait',
	'listen',
	'walk',
	'read',
	'observe',
	'olhar',
	'perguntar',
	'falar',
	'dizer',
	'esperar',
	'escutar',
	'caminhar',
	'ler',
];

/** Ids de auditoria: a heurística "aprova" — quem reprova de verdade é o d1. */
const AUDIT_KEYS: readonly string[] = ['degree_audit', 'agency_audit', 'language_audit', 'facts_audit'];

// ============================================================================
// Regras por id de pergunta
// ============================================================================

/** A ação tem marcador de quebra de mundo? (documentado: é só uma lista de strings) */
export function actionBreaksWorld(snapshot: DecisionStateSnapshot | undefined): boolean {
	const text = (snapshot?.action?.text ?? '').toLowerCase();
	return WORLD_BREAKING_MARKERS.some((marker) => text.includes(marker));
}

/**
 * Degrau heurístico da régua de dificuldade (0..5), determinístico:
 *
 * | sinal | ajuste |
 * |---|---|
 * | base (padrão) | 2 |
 * | ação longa (≥ 20 palavras) | +1 |
 * | ação de 1–3 palavras | −1 |
 * | palavra de AMBITION_KEYWORDS | +1 |
 * | palavra de SIMPLE_KEYWORDS | −1 |
 * | cena de `combat` | +1 |
 * | tensão do plano ≥ 4 | +1 |
 *
 * Prende em [0, 5]. É um chute com placa de "chute", não uma estimativa séria.
 */
export function heuristicDifficultyIndex(snapshot: DecisionStateSnapshot | undefined): number {
	if (!snapshot) return 2;
	const text = (snapshot.action?.text ?? '').toLowerCase();
	const words = text.split(/\s+/).filter(Boolean).length;
	let index = 2;
	if (words >= 20) index += 1;
	if (words > 0 && words <= 3) index -= 1;
	if (AMBITION_KEYWORDS.some((keyword) => text.includes(keyword))) index += 1;
	if (SIMPLE_KEYWORDS.some((keyword) => text.includes(keyword))) index -= 1;
	if (snapshot.scene?.kind === 'combat') index += 1;
	if ((snapshot.scene?.tension ?? 0) >= HIGH_TENSION) index += 1;
	return clamp(index, 0, 5);
}

/** Modo de cena por tipo/tensão — o mapa mais curto que ainda é jogável. */
export function heuristicMode(snapshot: DecisionStateSnapshot | undefined): OfflineSceneMode {
	const kind = snapshot?.scene?.kind;
	const tension = snapshot?.scene?.tension ?? 2;
	if (kind === 'combat') return tension >= HIGH_TENSION ? 'climax' : 'combat';
	if (kind === 'dialogue') return 'social';
	if (kind === 'downtime') return 'downtime';
	if (kind === 'travel') return 'exploration';
	if (kind === 'exploration') return tension >= HIGH_TENSION ? 'critical_pivot' : 'exploration';
	return 'exploration';
}

/** Probabilidade de cada `noul` conhecido; ids desconhecidos caem no neutro. */
function noulProbability(key: string, snapshot: DecisionStateSnapshot | undefined): number {
	if (key === 'impossible') return actionBreaksWorld(snapshot) ? WORLD_BREAKING_PROBABILITY : BACKGROUND_OFF;
	if (key === 'critical') {
		return (snapshot?.scene?.tension ?? 0) >= HIGH_TENSION ? HIGH_TENSION_CRITICAL_PROBABILITY : BACKGROUND_OFF;
	}
	if (key === 'grid_update') return snapshot?.scene?.grid ? GRID_REFERENCE_PROBABILITY : BACKGROUND_OFF;
	if (key === 'heavy_context' || key === 'image_trigger' || key === 'audio_trigger' || key === 'memory_write') {
		return BACKGROUND_OFF;
	}
	if (AUDIT_KEYS.includes(key)) return AUDIT_PROBABILITY;
	return NEUTRAL_NOUL;
}

/** Escolha preferida de cada `choice` conhecido (`undefined` ⇒ a primeira opção). */
function preferredChoice(key: string, snapshot: DecisionStateSnapshot | undefined): string | undefined {
	if (key === 'verdict') return actionBreaksWorld(snapshot) ? 'refuse' : 'allow';
	if (key === 'refusal_reason') return 'not_in_world';
	if (key === 'mode') return heuristicMode(snapshot);
	if (key === 'position') return snapshot?.engine?.position;
	if (key === 'effect') return snapshot?.engine?.effect;
	if (key === 'target') return 'none';
	if (key === 'image_kind') return 'none';
	if (key === 'audio_emotion') return 'calm';
	if (key === 'memory_kind') return 'discovery';
	if (key.startsWith('social_')) return 'new_question';
	if (key.startsWith('bond_')) return 'none';
	return undefined;
}

/** Índice do nível de cada `score` conhecido (`undefined` ⇒ o meio da régua). */
function scoreIndex(key: string, snapshot: DecisionStateSnapshot | undefined, levelCount: number): number {
	if (levelCount <= 0) return 0;
	const lastIndex = levelCount - 1;
	if (key === 'difficulty') return clamp(heuristicDifficultyIndex(snapshot), 0, lastIndex);
	if (key === 'tension') return clamp((snapshot?.scene?.tension ?? 2) - 1, 0, lastIndex);
	// A régua de relógio é [-1, 0, +1, +2, +3]: o índice 1 é "nada se move".
	if (key === 'clock') return clamp(1, 0, lastIndex);
	return clamp(Math.floor(lastIndex / 2), 0, lastIndex);
}

// ============================================================================
// Resposta por tipo de pergunta
// ============================================================================

function noulAnswer(probability: number): DecisionAnswer {
	return { type: 'noul', noul: clamp(probability, 0, 1) };
}

function choiceAnswer(
	key: string,
	question: DecisionQuestion,
	snapshot: DecisionStateSnapshot | undefined
): DecisionAnswer | undefined {
	if (question.type !== 'choice') return undefined;
	const options = Object.keys(question.criteria ?? {});
	if (options.length === 0) return undefined;
	const preferred = preferredChoice(key, snapshot);
	const choice = preferred && options.includes(preferred) ? preferred : options[0];
	return { type: 'choice', choice, probabilities: { [choice]: 1 }, confidence: HEURISTIC_CONFIDENCE };
}

function scoreAnswer(
	key: string,
	question: DecisionQuestion,
	snapshot: DecisionStateSnapshot | undefined
): DecisionAnswer | undefined {
	if (question.type !== 'score') return undefined;
	const levels = question.criteria ?? [];
	if (levels.length === 0) return undefined;
	const index = scoreIndex(key, snapshot, levels.length);
	const legend: Record<string, string> = {};
	levels.forEach((level, levelIndex) => {
		legend[String(levelIndex)] = level;
	});
	return {
		type: 'score',
		score: index,
		legend,
		probabilities: { [String(index)]: 1 },
		confidence: HEURISTIC_CONFIDENCE,
	};
}

function answerQuestion(
	key: string,
	question: DecisionQuestion,
	snapshot: DecisionStateSnapshot | undefined
): DecisionAnswer | undefined {
	if (question.type === 'noul') return noulAnswer(noulProbability(key, snapshot));
	if (question.type === 'choice') return choiceAnswer(key, question, snapshot);
	if (question.type === 'score') return scoreAnswer(key, question, snapshot);
	return undefined;
}

// ============================================================================
// O provedor
// ============================================================================

/**
 * O `DecisionProvider` determinístico. Itera `Object.keys(request.questions)` e
 * devolve uma resposta VÁLIDA para cada pergunta, qualquer que seja o lote —
 * inclusive ids que ele não conhece (neutro/first/middle). Nada de rede, nada
 * de tempo: `latencyMs` é 0 de propósito.
 */
export const heuristicDecisionProvider: DecisionProvider = {
	decide(request: DecisionRequest): Promise<DecisionResult> {
		const snapshot = decodeDecisionState(request.state);
		const questions = request.questions ?? {};
		const answers: Record<string, DecisionAnswer> = {};
		for (const key of Object.keys(questions)) {
			const answer = answerQuestion(key, questions[key], snapshot);
			if (answer) answers[key] = answer;
		}
		return Promise.resolve({ answers, model: HEURISTIC_MODEL_ID, latencyMs: 0 });
	},
};

/** Atalho síncrono (testes e reuso interno): a mesma regra, sem Promise. */
export function heuristicAnswers(
	questions: Record<string, DecisionQuestion>,
	state: unknown
): Record<string, DecisionAnswer> {
	const snapshot = decodeDecisionState(state);
	const answers: Record<string, DecisionAnswer> = {};
	for (const key of Object.keys(questions)) {
		const answer = answerQuestion(key, questions[key], snapshot);
		if (answer) answers[key] = answer;
	}
	return answers;
}

/** Leitura opcional do estado para quem quiser a posição/efeito do motor. */
export function engineStanceOf(state: unknown): { position?: OutcomePosition; effect?: OutcomeEffect } {
	const snapshot = decodeDecisionState(state);
	return {
		...(snapshot?.engine?.position ? { position: snapshot.engine.position } : {}),
		...(snapshot?.engine?.effect ? { effect: snapshot.engine.effect } : {}),
	};
}
