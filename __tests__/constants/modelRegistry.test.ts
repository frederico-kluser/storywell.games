/**
 * @fileoverview Contrato de modelos do site, em literais — revisado em 2026-12-12.
 *
 * Pedido do dono:
 *   LLM: `deepseek/deepseek-v4.1-flash-1017`
 *   decisão: `liquid/d1.3-ultra` (Decisions API, não chat)
 *   imagem: `google/gemini-nano-banana-3` em 1K, sem 4K
 */

import {
	DEEPSEEK_DEFAULT_EFFORT,
	DEEPSEEK_NATIVE_EFFORT_ALIAS,
	DEEPSEEK_SUPPORTED_EFFORTS,
	DECISION_MODEL,
	IMAGE_MODEL_CHAIN,
	IMAGE_RESOLUTION,
	IMAGE_RESOLUTION_AVATAR,
	OPENCODE_ZEN_ENABLED,
	PRIMARY_PROVIDER,
	SPEECH_MODEL_CHAIN,
	TASK_MODELS,
	TEXT_MODELS,
	TRANSCRIPTION_FALLBACK_MODEL,
	TRANSCRIPTION_MODEL,
} from '../../constants/models';
import type { AiTask } from '../../constants/models';

const LLM = 'deepseek/deepseek-v4.1-flash-1017';
const DECISION = 'liquid/d1.3-ultra';
const IMAGE = 'google/gemini-nano-banana-3';

describe('constants/models — contrato do site em 2026-12-12', () => {
	it('o provedor é OpenRouter e o Zen continua desligado', () => {
		expect(PRIMARY_PROVIDER).toBe('openrouter');
		expect(OPENCODE_ZEN_ENABLED).toBe(false);
	});

	it('todas as aliases de texto apontam para o DeepSeek V4.1 Flash 1017', () => {
		expect(TEXT_MODELS.default).toBe(LLM);
		expect(TEXT_MODELS.pro).toBe(LLM);
		expect(TEXT_MODELS.flash).toBe(LLM);
		expect(TEXT_MODELS.geminiFlash).toBe(LLM);
	});

	it('toda tarefa de LLM usa o mesmo modelo — não há tier escondido', () => {
		const tasks = Object.keys(TASK_MODELS) as AiTask[];
		for (const task of tasks) {
			expect(TASK_MODELS[task].model).toBe(LLM);
		}
	});

	it('nenhuma tarefa desliga raciocínio em superfície lida pelo jogador', () => {
		const playerFacing: AiTask[] = [
			'gameMaster',
			'customActionAnalysis',
			'actionOptions',
			'playerMessageProcessing',
			'universeContext',
			'heavyContext',
		];
		for (const task of playerFacing) {
			expect(TASK_MODELS[task].reasoningEffort).not.toBe('minimal');
		}
	});

	it('o topo de raciocínio continua sendo xhigh no vocabulário interno', () => {
		expect(TASK_MODELS.gameMaster.reasoningEffort).toBe('xhigh');
		expect(TASK_MODELS.customActionAnalysis.reasoningEffort).toBe('high');
	});

	it('a decisão é o Liquid d1.3-ultra', () => {
		expect(DECISION_MODEL).toBe(DECISION);
		expect(DECISION_MODEL.startsWith('liquid/')).toBe(true);
	});

	it('a imagem é Nano Banana 3 em 1K, sem cadeia de 4K', () => {
		expect([...IMAGE_MODEL_CHAIN]).toEqual([IMAGE]);
		expect(IMAGE_RESOLUTION).toBe('1K');
		expect(IMAGE_RESOLUTION_AVATAR).toBe('1K');
		expect(IMAGE_MODEL_CHAIN).not.toContain('google/gemini-3.1-flash-image');
		expect(IMAGE_MODEL_CHAIN).not.toContain('bytedance-seed/seedream-4.5');
	});

	it('DeepSeek V4.1 declara max/high/low e o topo nativo é max', () => {
		expect([...DEEPSEEK_SUPPORTED_EFFORTS]).toEqual(['max', 'high', 'low']);
		expect(DEEPSEEK_DEFAULT_EFFORT).toBe('high');
		expect(DEEPSEEK_NATIVE_EFFORT_ALIAS.xhigh).toBe('max');
	});

	it('voz, transcrição e fallback continuam nos modelos existentes', () => {
		expect(SPEECH_MODEL_CHAIN.length).toBeGreaterThan(0);
		expect(TRANSCRIPTION_MODEL).toBe('openai/gpt-audio-mini');
		expect(TRANSCRIPTION_FALLBACK_MODEL).toBe('google/gemini-3.5-flash-lite');
	});
});
