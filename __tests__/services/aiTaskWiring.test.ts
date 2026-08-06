/**
 * A6 — nenhum literal de modelo sobrevive em `services/ai`.
 *
 * Antes deste pivô, `openaiClient.ts` e `storyInitialization.ts` mandavam
 * `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano` e `gpt-image-1-mini`. Nenhum desses
 * ids existe no provedor novo: o OpenRouter recusa os quatro. Agora quem escolhe
 * é o registry (`constants/models.ts`), pela TAREFA — e é isso que estes testes
 * trancam.
 */

jest.mock('../../utils/ai', () => ({
	queryLLM: jest.fn().mockResolvedValue({ text: 'ok' }),
	validateOpenAIKey: jest.fn().mockResolvedValue(true),
	transcribeAudioWithWhisper: jest.fn().mockResolvedValue(''),
	generateImage: jest.fn().mockResolvedValue(undefined),
	generateSpeechWithTTS: jest.fn().mockResolvedValue(undefined),
	getImageGenerationPreset: jest.fn().mockReturnValue({ imageSize: '1024x1024', quality: 'medium' }),
	applyImagePresetToBase64: jest.fn().mockImplementation((image: string) => Promise.resolve(image)),
	LLMMessage: jest.fn(),
}));

import { queryLLM } from '../../utils/ai';
import { MODEL_CONFIG, normalizeNarrativeStyleBrief } from '../../services/ai/openaiClient';
import { PHASE_TASKS } from '../../services/ai/storyInitialization';
import { TASK_MODELS } from '../../constants/models';

const REGISTRY_TASKS = Object.keys(TASK_MODELS);

const configOf = (index = 0) => (queryLLM as jest.Mock).mock.calls[index][2];

describe('A6 — services/ai só fala em tarefas do registry', () => {
	beforeEach(() => {
		(queryLLM as jest.Mock).mockClear();
		(queryLLM as jest.Mock).mockResolvedValue({ text: 'estilo normalizado' });
	});

	it('toda tarefa de openaiClient existe no registry', () => {
		for (const [name, task] of Object.entries(MODEL_CONFIG)) {
			expect({ name, task }).toEqual({ name, task: expect.any(String) });
			expect(REGISTRY_TASKS).toContain(task);
		}
	});

	it('toda fase de storyInitialization existe no registry', () => {
		for (const [phase, task] of Object.entries(PHASE_TASKS)) {
			expect({ phase, task }).toEqual({ phase, task: expect.any(String) });
			expect(REGISTRY_TASKS).toContain(task);
		}
	});

	it('nenhum mapa carrega um id de modelo disfarçado de tarefa', () => {
		const all = [...Object.values(MODEL_CONFIG), ...Object.values(PHASE_TASKS)];
		for (const task of all) {
			expect(task).not.toMatch(/^gpt-|^deepseek|\//);
		}
	});

	it('a chamada de verdade viaja com `task`, nunca com um `model` literal', async () => {
		await normalizeNarrativeStyleBrief('sk-do-jogador', 'noir chuvoso, frases curtas');

		const config = configOf(0);
		expect(config.task).toBe('narrativeStyleNormalize');
		expect(REGISTRY_TASKS).toContain(config.task);
		expect(config.model).toBeUndefined();
	});
});
