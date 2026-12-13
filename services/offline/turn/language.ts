/**
 * @fileoverview Detector determinístico de idioma para a auditoria offline.
 *
 * O d1-2B é bom em rótulos curtos, mas "esta narração está em português?" é uma
 * pergunta meta que ele erra com frequência (medido: prosa claramente em pt-BR
 * classificada como "não" e um reparo de idioma disparado à toa). Este módulo
 * substitui o `language_audit` por contagem de script + palavras funcionais,
 * que é determinística e não gasta um forward pass.
 *
 * @module services/offline/turn/language
 */

import type { Language } from '../../../types';

const STOPWORDS: Record<'en' | 'pt' | 'es' | 'fr', readonly string[]> = {
	en: [
		'the',
		'and',
		'you',
		'your',
		'with',
		'from',
		'that',
		'this',
		'have',
		'was',
		'are',
		'not',
		'but',
		'for',
		'his',
		'her',
	],
	pt: [
		'que',
		'você',
		'voce',
		'não',
		'nao',
		'uma',
		'para',
		'com',
		'dos',
		'das',
		'ele',
		'ela',
		'seu',
		'sua',
		'mais',
		'como',
		'mas',
	],
	es: [
		'que',
		'usted',
		'no',
		'una',
		'para',
		'con',
		'los',
		'las',
		'él',
		'ella',
		'su',
		'más',
		'como',
		'pero',
		'del',
		'por',
	],
	fr: [
		'que',
		'vous',
		'pas',
		'une',
		'pour',
		'avec',
		'les',
		'des',
		'il',
		'elle',
		'son',
		'sa',
		'plus',
		'comme',
		'mais',
		'du',
	],
};

export interface LanguageVerdict {
	language: Language;
	detected: Language;
	matches: boolean;
	confidence: number;
}

const tokenize = (text: string): string[] =>
	text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.split(/[^a-zß-ÿ]+/u)
		.filter(Boolean);

function scriptOf(text: string): 'cyrillic' | 'cjk' | 'latin' | 'mixed' {
	const letters = [...text].filter((char) => /\p{L}/u.test(char));
	if (letters.length === 0) return 'latin';
	const cyrillic = letters.filter((char) => /\p{Script=Cyrillic}/u.test(char)).length;
	const cjk = letters.filter((char) => /\p{Script=Han}/u.test(char)).length;
	const latin = letters.filter((char) => /\p{Script=Latin}/u.test(char)).length;
	const total = letters.length;
	if (cyrillic / total > 0.5) return 'cyrillic';
	if (cjk / total > 0.3) return 'cjk';
	if (latin / total > 0.8) return 'latin';
	return 'mixed';
}

function scoreLatin(tokens: string[], language: 'en' | 'pt' | 'es' | 'fr'): number {
	const words = new Set(STOPWORDS[language]);
	return tokens.reduce((score, token) => score + (words.has(token) ? 1 : 0), 0);
}

/**
 * Verifica se o texto está no idioma pedido.
 *
 * Abaixo de 40 caracteres devolve `matches: true` com confiança baixa: texto
 * curto demais não permite julgar e um falso negativo custaria um reparo.
 */
export function languageMatches(text: string, target: Language): LanguageVerdict {
	const trimmed = text.trim();
	const script = scriptOf(trimmed);
	if (trimmed.length < 40) {
		return { language: target, detected: target, matches: true, confidence: 0.2 };
	}
	if (target === 'ru' || target === 'zh') {
		const expected = target === 'ru' ? 'cyrillic' : 'cjk';
		const matches = script === expected;
		return {
			language: target,
			detected: matches ? target : script === 'cyrillic' ? 'ru' : script === 'cjk' ? 'zh' : 'en',
			matches,
			confidence: 0.95,
		};
	}
	const tokens = tokenize(trimmed);
	const scores = {
		en: scoreLatin(tokens, 'en'),
		pt: scoreLatin(tokens, 'pt'),
		es: scoreLatin(tokens, 'es'),
		fr: scoreLatin(tokens, 'fr'),
	} as const;
	const targetScore = scores[target];
	const best = (Object.entries(scores) as Array<[keyof typeof scores, number]>).sort((a, b) => b[1] - a[1])[0];
	const total = Object.values(scores).reduce((sum, value) => sum + value, 0);
	// Sem nenhuma palavra funcional, não há evidência para reprovar.
	if (total === 0) {
		return { language: target, detected: target, matches: true, confidence: 0.25 };
	}
	const confidence = Math.min(0.95, total / Math.max(12, tokens.length) + 0.35);
	// Reprova só quando outro idioma domina com folga e o alvo tem pouca evidência.
	let matches = targetScore >= best[1] * 0.5 && targetScore > 0;
	// Frase inteira em outro idioma no meio da prosa (o LFM3 derrapa no começo da
	// resposta): pelo menos 6 tokens, 2+ palavras funcionais do outro idioma e
	// nenhuma do alvo. Isso é deriva de idioma, não termo estrangeiro solto.
	if (matches && target !== 'en' && best[0] !== target) {
		const sentences = trimmed.split(/(?<=[.!?…])\s+|\n+/);
		for (const sentence of sentences) {
			const sentenceTokens = tokenize(sentence);
			if (sentenceTokens.length < 6) continue;
			const targetHits = scoreLatin(sentenceTokens, target);
			const otherHits = scoreLatin(sentenceTokens, best[0] as 'en' | 'pt' | 'es' | 'fr');
			if (targetHits === 0 && otherHits >= 2) {
				matches = false;
				break;
			}
		}
	}
	return {
		language: target,
		detected: best[0] as Language,
		matches,
		confidence: Math.round(confidence * 100) / 100,
	};
}
