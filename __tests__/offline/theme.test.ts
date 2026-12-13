/**
 * Testes do sistema de cor por PRESETS: o catálogo é fechado e o d1 só escolhe.
 */

import { getFontByFamily } from '../../constants/fonts';
import type { DecisionProvider } from '../../services/offline/contracts';
import {
	FONT_SIZE_CHOICES,
	THEME_PRESETS,
	THEME_PRESET_IDS,
	colorsFromPreset,
	fontSizeMultiplier,
	heuristicThemePreset,
} from '../../services/offline/theme/presets';
import { buildThemeQuestions, chooseOfflineTheme, fallbackThemeColors } from '../../services/offline/theme/choose';

const THEME_COLOR_KEYS = [
	'background',
	'backgroundSecondary',
	'backgroundAccent',
	'text',
	'textSecondary',
	'textAccent',
	'border',
	'borderStrong',
	'buttonPrimary',
	'buttonPrimaryText',
	'buttonSecondary',
	'buttonSecondaryText',
	'success',
	'warning',
	'danger',
	'shadow',
] as const;

function fakeDecision(answerPreset: string, fontSize = 1, confidence = 0.9): DecisionProvider {
	return {
		async decide() {
			return {
				answers: {
					preset: {
						type: 'choice',
						choice: answerPreset,
						probabilities: { [answerPreset]: confidence },
						confidence,
					},
					font_size: {
						type: 'score',
						score: fontSize,
						legend: {},
						probabilities: {},
						confidence,
					},
				},
				model: 'fake-d1',
				latencyMs: 1,
			};
		},
	};
}

describe('catálogo de presets', () => {
	it('todo preset tem a paleta completa, hex válido e fonte existente', () => {
		expect(THEME_PRESET_IDS.length).toBeGreaterThanOrEqual(8);
		for (const id of THEME_PRESET_IDS) {
			const preset = THEME_PRESETS[id];
			expect(preset.colors.fontFamily).toBe(preset.fontFamily);
			expect(getFontByFamily(preset.fontFamily)).toBeDefined();
			for (const key of THEME_COLOR_KEYS) {
				expect(preset.colors[key]).toMatch(/^#[0-9a-fA-F]{6}$/);
			}
			expect(preset.fontSize).toBeGreaterThanOrEqual(0.8);
			expect(preset.fontSize).toBeLessThanOrEqual(1.3);
		}
	});

	it('aplica multiplicador e clampa o tamanho', () => {
		const preset = THEME_PRESETS.pergaminho;
		expect(colorsFromPreset(preset, 1).fontSize).toBe(1);
		expect(colorsFromPreset(preset, 3).fontSize).toBe(1.3);
		expect(fontSizeMultiplier(2)).toBe(FONT_SIZE_CHOICES[2]!.multiplier);
		expect(fontSizeMultiplier(99)).toBe(FONT_SIZE_CHOICES[2]!.multiplier);
	});

	it('heurística mapeia gênero/estilo para o preset certo', () => {
		expect(heuristicThemePreset({ genre: 'cyberpunk' }).id).toBe('neon');
		expect(heuristicThemePreset({ genre: 'dark_fantasy' }).id).toBe('grimdark');
		expect(heuristicThemePreset({ genre: 'epic_fantasy' }).id).toBe('pergaminho');
		expect(heuristicThemePreset({ genre: 'noir' }).id).toBe('noir');
		expect(heuristicThemePreset({ genre: 'sci_fi_space' }).id).toBe('espacial');
		expect(heuristicThemePreset({ visualStyle: 'green phosphor arcade' }).id).toBe('terminal');
		expect(heuristicThemePreset({}).id).toBe('pedra');
	});
});

describe('escolha pelo d1', () => {
	it('pede apenas preset e tamanho, com critérios descritivos', () => {
		const questions = buildThemeQuestions({ universeName: 'Vale', language: 'pt' });
		expect(Object.keys(questions)).toEqual(['preset', 'font_size']);
		expect(questions.preset?.type).toBe('choice');
		expect(questions.font_size?.type).toBe('score');
		if (questions.preset?.type === 'choice') {
			expect(Object.keys(questions.preset.criteria)).toEqual(THEME_PRESET_IDS);
		}
	});

	it('usa a escolha do modelo quando a confiança passa do piso', async () => {
		const result = await chooseOfflineTheme(
			{ universeName: 'Neon City', genre: 'cyberpunk', language: 'pt' },
			fakeDecision('neon', 2, 0.9)
		);
		expect(result.source).toBe('model');
		expect(result.presetId).toBe('neon');
		expect(result.colors).toEqual(colorsFromPreset(THEME_PRESETS.neon, fontSizeMultiplier(2)));
	});

	it('cai na heurística com confiança baixa, escolha inválida ou erro', async () => {
		const low = await chooseOfflineTheme(
			{ universeName: 'Vale', genre: 'dark_fantasy', language: 'pt' },
			fakeDecision('neon', 1, 0.1)
		);
		expect(low.source).toBe('heuristic');
		expect(low.presetId).toBe('grimdark');

		const invalid = await chooseOfflineTheme(
			{ universeName: 'Vale', genre: 'epic_fantasy', language: 'pt' },
			fakeDecision('does-not-exist', 1, 0.99)
		);
		expect(invalid.presetId).toBe('pergaminho');

		const broken: DecisionProvider = {
			async decide() {
				throw new Error('d1 offline');
			},
		};
		const fallback = await chooseOfflineTheme({ universeName: 'Vale', genre: 'noir', language: 'pt' }, broken);
		expect(fallback.source).toBe('heuristic');
		expect(fallback.presetId).toBe('noir');
	});

	it('fallback puro devolve paleta completa sem provedor', () => {
		const colors = fallbackThemeColors({ universeName: 'Vale', genre: 'cyberpunk', language: 'pt' });
		expect(colors.fontFamily).toBe('Orbitron');
		expect(colors.background).toBe(THEME_PRESETS.neon.colors.background);
	});
});
