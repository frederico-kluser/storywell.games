import { describe, it, expect } from '@jest/globals';
import { parseJsonResponse } from '../../services/providers/json';

/**
 * Defeito: a prosa ANTES do JSON contém uma abertura `{` (ou `[`) desemparelhada
 * — coisa que modelos fazem ao explicar o formato. O scanner começa nessa
 * abertura e, como ela nunca fecha, não coleta NENHUM trecho balanceado —
 * mesmo havendo um objeto JSON completo e válido depois. O resultado é
 * `bad_response` com diagnóstico falso de "JSON truncado", embora a resposta
 * esteja inteira.
 */
describe('parseJsonResponse — abertura desemparelhada na prosa não pode condenar o JSON', () => {
	it('extrai o objeto JSON completo que vem depois de uma abertura { na prosa', () => {
		const raw = 'Use the opening { marker and reply with the JSON: {"a":1}';
		expect(parseJsonResponse(raw)).toEqual({ a: 1 });
	});

	it('extrai o array JSON completo que vem depois de uma abertura [ na prosa', () => {
		const raw = 'Action: open the chest [roll needed: [1,2,3]';
		expect(parseJsonResponse(raw)).toEqual([1, 2, 3]);
	});
});
