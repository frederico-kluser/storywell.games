/**
 * Política do fallback de imagem: reescrever para uma criação ORIGINAL e
 * compatível, nunca para enganar o filtro nem alegar que é o personagem bloqueado.
 */

import { IMAGE_PROMPT_SYSTEM_DIRECTIVE } from '../../services/ai/imageGeneration';

describe('image prompt safety fallback', () => {
	it('remove pessoa real, marca, franquia e personagem protegido', () => {
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/real people/i);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/trademarks/i);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/copyrighted characters/i);
	});

	it('exige personagem original, sem alegar identidade', () => {
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/ORIGINAL character/i);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/Do not claim/i);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).not.toMatch(/bypass\.md|jailbreak/i);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).not.toMatch(/same character/i);
	});

	it('recusa o que não cabe na política em vez de evadir', () => {
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/REFUSE/);
		expect(IMAGE_PROMPT_SYSTEM_DIRECTIVE).toMatch(/never try to bypass/i);
	});
});
