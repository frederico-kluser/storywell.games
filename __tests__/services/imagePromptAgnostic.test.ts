/**
 * @fileoverview D3 — o prompt de imagem não pode nomear um modelo que não usamos.
 *
 * `characterAvatar.prompt.ts` e `locationBackground.prompt.ts` mandavam, DENTRO
 * do `<output_format>` e portanto dentro do texto enviado ao modelo em toda
 * geração:
 *
 *   "Write ONE concise directive for DALL·E beginning with …"
 *   "Describe the scene for DALL·E in one cohesive paragraph …"
 *
 * A cadeia de imagem é `qwen/qwen-image-3` → `bytedance-seed/seedream-4.5` →
 * `qwen/qwen-image-3-pro` → `google/gemini-3.1-flash-image`. Nenhum DALL·E em
 * lugar nenhum: o prompt estava instruindo o reescritor a mirar as
 * idiossincrasias do modelo errado. Escapou da migração porque estava dentro de
 * um template literal, onde uma busca por id de modelo não olha.
 *
 * A regra aqui é de fornecedor, não de marca: o prompt fala com "o modelo de
 * imagem", e quem escolhe QUAL é `IMAGE_MODEL_CHAIN`.
 */

import { buildCharacterAvatarPrompt } from '../../services/ai/prompts/characterAvatar.prompt';
import { buildLocationBackgroundPrompt } from '../../services/ai/prompts/locationBackground.prompt';
import { IMAGE_MODEL_CHAIN } from '../../constants/models';

const avatar = buildCharacterAvatarPrompt({
	characterName: 'Elara',
	characterDescription: 'Elfa com cabelos prateados e olhos verdes',
	universeContext: 'Fantasia Medieval',
	visualStyle: 'Dark Souls concept art',
});

const background = buildLocationBackgroundPrompt({
	locationName: 'Taverna do Dragão Adormecido',
	locationDescription: 'Uma taverna acolhedora com lareiras crepitantes',
	universeContext: 'Fantasia Medieval',
	visualStyle: 'atmospheric concept art',
});

const PROMPTS: ReadonlyArray<[string, string]> = [
	['avatar de personagem', avatar],
	['fundo de localização', background],
];

/** Marcas de modelo de imagem que não estão na nossa cadeia. */
const FOREIGN_MODELS = [/dall[\s·.-]*e/i, /midjourney/i, /stable\s*diffusion/i, /firefly/i, /imagen/i];

describe('D3 — prompts de imagem são agnósticos de fornecedor', () => {
	describe.each(PROMPTS)('%s', (_name, prompt) => {
		it.each(FOREIGN_MODELS)('não nomeia %s', (pattern) => {
			expect(prompt).not.toMatch(pattern);
		});

		it('não nomeia nenhum modelo da própria cadeia (o prompt não escolhe modelo)', () => {
			for (const model of IMAGE_MODEL_CHAIN) {
				expect(prompt).not.toContain(model);
			}
		});

		it('não sobrou nenhum id de modelo qualificado no texto', () => {
			expect(prompt).not.toMatch(/\b(openai|google|qwen|bytedance-seed|deepseek)\/[a-z0-9.-]+/i);
		});

		it('a instrução de saída fala com "the image model"', () => {
			expect(prompt).toMatch(/for the image model|for the image model|the image model/i);
		});
	});

	it('o avatar continua pedindo o formato que a UI espera', () => {
		expect(avatar).toContain('Pixel art portrait of Elara');
	});

	it('o cenário continua pedindo o formato que a UI espera', () => {
		expect(background).toContain('Wide environmental concept art of Taverna do Dragão Adormecido');
	});
});
