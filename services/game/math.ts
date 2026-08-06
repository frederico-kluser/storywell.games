/**
 * @fileoverview Aritmética compartilhada pelo MOTOR de jogo (Onda 2).
 *
 * Regras deste diretório, sem exceção:
 * - funções puras: mesma entrada, mesma saída;
 * - nada de React, IndexedDB ou rede;
 * - nada de `Date.now()` nem `Math.random()` — o turno chega como `turnCount` e
 *   o sorteio chega como parâmetro, para o teste injetar um gerador determinístico.
 */

/** Prende `value` no intervalo fechado [min, max]. */
export function clamp(value: number, min: number, max: number): number {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

/**
 * Arredonda EM DIREÇÃO A ZERO (−4.8 → −4, +4.8 → +4).
 * É o arredondamento da fatia de testemunha de S6: `insulted` (−10) ⇒ −4, não −5.
 */
export function roundTowardZero(value: number): number {
	return value < 0 ? Math.ceil(value) : Math.floor(value);
}

/**
 * Normaliza uma chave de ficha para busca tolerante (S3.2): minúsculas, sem
 * acento, sem espaço nas pontas. `"Força"` e `"forca"` viram a mesma chave.
 */
export function normalizeKey(key: string): string {
	const decomposed = key.normalize('NFD');
	let stripped = '';
	for (const char of decomposed) {
		const code = char.codePointAt(0) ?? 0;
		// Bloco "Combining Diacritical Marks" (U+0300..U+036F): o acento em si.
		if (code >= 0x0300 && code <= 0x036f) continue;
		stripped += char;
	}
	return stripped.trim().toLowerCase();
}

/**
 * Move `value` na direção de `target`, no máximo `step` por vez, sem ultrapassar.
 * É a decadência de S6: nunca cruza a borda da faixa.
 */
export function stepToward(value: number, target: number, step: number): number {
	if (value === target) return target;
	if (value > target) return Math.max(target, value - step);
	return Math.min(target, value + step);
}

/** Limita um rótulo a `maxWords` palavras. As etiquetas da UI têm teto duro. */
export function limitWords(text: string, maxWords: number): string {
	const words = text.trim().split(/\s+/).filter(Boolean);
	if (words.length <= maxWords) return words.join(' ');
	return words.slice(0, maxWords).join(' ');
}
