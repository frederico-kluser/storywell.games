/**
 * Fiação offline no RENDERER: onboarding determinístico e separação de fala/ação
 * não chamam modelo nenhum.
 */

import { offlineClassifyPlayerInput } from '../../services/ai/playerInput';
import { processOnboardingStep } from '../../services/ai/onboarding';

const bridge = {
	version: 1,
	platform: 'win32',
	status: async () => ({}),
	ensureModels: async () => true,
	startEngines: async () => ({ text: true, decision: true }),
	decision: async () => ({ answers: {} }),
	text: async () => ({ text: '' }),
	onModelProgress: () => () => undefined,
};

function installBridge(): void {
	Object.defineProperty(window, 'storywellDesktop', { value: bridge, configurable: true });
}

function removeBridge(): void {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	delete (window as any).storywellDesktop;
}

describe('classificação offline da entrada do jogador', () => {
	it('separa fala entre aspas de ação sem chamar LLM', () => {
		const result = offlineClassifyPlayerInput('Eu examino a corda e digo: "Quem cortou isso?"');
		expect(result.hasMultipleSegments).toBe(true);
		expect(result.segments.map((segment) => segment.type)).toEqual(['action', 'speech']);
		expect(result.segments[1]?.processedText).toBe('Quem cortou isso?');
		expect(result.wasProcessed).toBe(false);
	});

	it('sem fala, mantém uma única ação crua', () => {
		const result = offlineClassifyPlayerInput('Eu espero na névoa.');
		expect(result.segments).toHaveLength(1);
		expect(result.type).toBe('action');
		expect(result.processedText).toBe('Eu espero na névoa.');
	});
});

describe('onboarding offline', () => {
	beforeEach(installBridge);
	afterEach(removeBridge);

	it('percorre 6 perguntas fixas e devolve o finalConfig', async () => {
		const history: { question: string; answer: string }[] = [];
		const answers = [
			'Vale de Meridian',
			'Cyberpunk',
			'Íris',
			'Cartógrafa teimosa.',
			'Uma ponte caiu.',
			'Perdeu o irmão.',
		];
		let step = await processOnboardingStep('offline', [], 'original', 'pt');
		expect(step.isComplete).toBe(false);
		expect(step.controlType).toBe('select');
		for (let index = 0; index < answers.length; index++) {
			history.push({ question: String(step.question), answer: answers[index]! });
			step = await processOnboardingStep('offline', history, 'original', 'pt');
		}
		expect(step.isComplete).toBe(true);
		expect(step.controlType).toBe('finish');
		expect(step.finalConfig).toMatchObject({
			universeName: 'Vale de Meridian',
			playerName: 'Íris',
			playerDesc: 'Cartógrafa teimosa.',
			startSituation: 'Uma ponte caiu.',
			genre: 'cyberpunk',
		});
	});

	it('usa inglês quando o idioma não é pt', async () => {
		const step = await processOnboardingStep('offline', [], 'existing', 'en');
		expect(step.isComplete).toBe(false);
		expect(String(step.question).toLowerCase()).toContain('universe');
	});
});
