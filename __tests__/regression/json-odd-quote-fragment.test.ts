import { describe, it, expect } from '@jest/globals';
import { parseJsonResponse } from '../../services/providers/json';

/**
 * Defeito provado: quando a prosa antes do JSON tem uma aspa ímpar (o modo de
 * falha D8 que `json.ts` diz recuperar) E o JSON contém aspas escapadas dentro
 * de strings (fala de NPC — o caso mais comum do jogo), o scanner "que respeita
 * strings" fica com o estado invertido e coleta um FRAGMENTO interno como
 * candidato. O fragmento é JSON válido, então `parseJsonResponse` o devolve em
 * silêncio no lugar do objeto inteiro — corrupção de dados, não erro.
 */
describe('parseJsonResponse — aspa ímpar na prosa + aspas escapadas no JSON', () => {
	it('devolve o objeto inteiro em vez do fragmento aninhado', () => {
		const raw = 'He said "here: {"a":"say \\"hi\\"","b":{"c":1}}';
		expect(parseJsonResponse(raw)).toEqual({ a: 'say "hi"', b: { c: 1 } });
	});

	it('devolve o objeto inteiro mesmo quando o último campo é um array', () => {
		const raw = 'He said "here: {"a":"x","b":"He said \\"hi\\"","c":[1,2]}';
		expect(parseJsonResponse(raw)).toEqual({ a: 'x', b: 'He said "hi"', c: [1, 2] });
	});
});
