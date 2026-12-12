import {
	collectJsonCandidates,
	escapeControlCharsInStrings,
	extractBalancedJson,
	parseJsonResponse,
	removeTrailingCommas,
	stripCodeFences,
	tryParseJsonResponse,
} from '../../../services/providers/json';
import { ProviderError } from '../../../services/providers/contracts';

describe('services/providers/json', () => {
	describe('parseJsonResponse — caminho feliz', () => {
		it('parseia um objeto JSON limpo', () => {
			expect(parseJsonResponse('{"a":1,"b":"dois"}')).toEqual({ a: 1, b: 'dois' });
		});

		it('parseia um array na raiz', () => {
			expect(parseJsonResponse('[1,2,3]')).toEqual([1, 2, 3]);
		});

		it('preserva objetos aninhados profundos', () => {
			const input = '{"a":{"b":{"c":[{"d":true}]}}}';
			expect(parseJsonResponse(input)).toEqual({ a: { b: { c: [{ d: true }] } } });
		});
	});

	describe('cercas markdown', () => {
		it('remove cerca com linguagem', () => {
			expect(parseJsonResponse('```json\n{"ok":true}\n```')).toEqual({ ok: true });
		});

		it('remove cerca sem linguagem', () => {
			expect(parseJsonResponse('```\n{"ok":true}\n```')).toEqual({ ok: true });
		});

		it('tolera cerca de abertura sem fechamento', () => {
			expect(parseJsonResponse('```json\n{"ok":true}')).toEqual({ ok: true });
		});

		it('stripCodeFences não altera texto sem cerca', () => {
			expect(stripCodeFences('{"a":1}')).toBe('{"a":1}');
		});
	});

	describe('prosa em volta do JSON', () => {
		it('corta preâmbulo conversacional', () => {
			const raw = 'Claro! Aqui está o JSON que você pediu:\n{"nome":"Aria","nivel":3}';
			expect(parseJsonResponse(raw)).toEqual({ nome: 'Aria', nivel: 3 });
		});

		it('corta texto depois do objeto', () => {
			const raw = '{"nome":"Aria"}\n\nEspero que ajude!';
			expect(parseJsonResponse(raw)).toEqual({ nome: 'Aria' });
		});

		it('corta preâmbulo E cerca ao mesmo tempo', () => {
			const raw = 'Segue abaixo:\n```json\n{"x":[1,2]}\n```\nPronto.';
			expect(parseJsonResponse(raw)).toEqual({ x: [1, 2] });
		});

		it('pega o PRIMEIRO objeto balanceado quando há dois', () => {
			expect(parseJsonResponse('{"a":1} e também {"b":2}')).toEqual({ a: 1 });
		});
	});

	describe('chaves e colchetes dentro de strings', () => {
		it('não se desequilibra com chave literal dentro de string', () => {
			expect(parseJsonResponse('{"texto":"use { e } com cuidado"}')).toEqual({
				texto: 'use { e } com cuidado',
			});
		});

		it('respeita aspas escapadas', () => {
			expect(parseJsonResponse('{"fala":"ele disse \\"oi\\" e saiu"}')).toEqual({
				fala: 'ele disse "oi" e saiu',
			});
		});

		it('extractBalancedJson ignora abertura dentro de string', () => {
			const result = extractBalancedJson('prefixo "{" {"real":1} sufixo');
			expect(result.json).toBe('{"real":1}');
			expect(result.truncated).toBe(false);
		});
	});

	describe('D8 — candidatos seguintes quando o primeiro objeto é inválido', () => {
		it('descarta o pseudo-objeto do exemplo e usa o JSON de verdade', () => {
			expect(parseJsonResponse('O formato é {chave: valor}. Aqui vai: {"a":1}')).toEqual({ a: 1 });
		});

		it('recupera o JSON mesmo com uma aspa ímpar antes dele', () => {
			expect(parseJsonResponse('O modelo disse "vou responder: {"a":1}')).toEqual({ a: 1 });
		});

		it('pula um candidato com fechamento trocado e aceita o seguinte', () => {
			expect(parseJsonResponse('lixo {"a":1] depois {"b":2}')).toEqual({ b: 2 });
		});

		it('coleta todos os candidatos balanceados em ordem', () => {
			expect(collectJsonCandidates('{"a":1} e {"b":2} e [3]').candidates).toEqual(['{"a":1}', '{"b":2}', '[3]']);
		});

		it('ainda prefere o primeiro candidato quando ele já é válido', () => {
			expect(parseJsonResponse('{"a":"}"} e {"b":2}')).toEqual({ a: '}' });
		});

		it('não inventa objeto quando nenhum candidato parseia', () => {
			expect(tryParseJsonResponse('{nada} e {tambem nao}')).toBeNull();
		});
	});

	describe('bordas — abertura desemparelhada na prosa e fragmento aninhado', () => {
		it('recomeça na abertura seguinte quando a prosa tem um { que nunca fecha', () => {
			expect(collectJsonCandidates('Use the opening { marker and reply with the JSON: {"a":1}')).toEqual({
				candidates: ['{"a":1}'],
				truncated: false,
			});
		});

		it('prefere o objeto externo ao fragmento aninhado quando a prosa tem uma aspa ímpar', () => {
			const raw = 'He said "here: {"a":"say \\"hi\\"","b":{"c":1}}';
			const { candidates } = collectJsonCandidates(raw);
			expect(candidates[0]).toBe('{"a":"say \\"hi\\"","b":{"c":1}}');
			expect(candidates).toContain('{"c":1}');
		});

		it('ainda acusa truncamento quando a abertura desemparelhada esconde um JSON cortado', () => {
			try {
				parseJsonResponse('Use the opening { marker and the JSON: {"a":1');
				throw new Error('deveria ter lançado');
			} catch (error) {
				expect(error).toBeInstanceOf(ProviderError);
				expect((error as ProviderError).message).toContain('truncado');
			}
		});
	});

	describe('vírgula final', () => {
		it('tolera vírgula final em objeto', () => {
			expect(parseJsonResponse('{"a":1,"b":2,}')).toEqual({ a: 1, b: 2 });
		});

		it('tolera vírgula final em array', () => {
			expect(parseJsonResponse('[1,2,3,]')).toEqual([1, 2, 3]);
		});

		it('tolera vírgula final aninhada com espaços e quebras', () => {
			expect(parseJsonResponse('{"lista":[1,2, ],\n "fim":true,\n}')).toEqual({ lista: [1, 2], fim: true });
		});

		it('removeTrailingCommas não toca em vírgula dentro de string', () => {
			expect(removeTrailingCommas('{"a":"x, }"}')).toBe('{"a":"x, }"}');
		});
	});

	describe('caracteres de controle crus', () => {
		it('escapa quebra de linha dentro de string', () => {
			expect(parseJsonResponse('{"prosa":"linha1\nlinha2"}')).toEqual({ prosa: 'linha1\nlinha2' });
		});

		it('escapa tab dentro de string', () => {
			expect(parseJsonResponse('{"prosa":"a\tb"}')).toEqual({ prosa: 'a\tb' });
		});

		it('escapeControlCharsInStrings não mexe fora de string', () => {
			expect(escapeControlCharsInStrings('{\n"a":1\n}')).toBe('{\n"a":1\n}');
		});
	});

	describe('falhas — sempre ProviderError bad_response', () => {
		const expectBadResponse = (fn: () => unknown) => {
			expect(fn).toThrow(ProviderError);
			try {
				fn();
			} catch (error) {
				expect((error as ProviderError).kind).toBe('bad_response');
				expect((error as ProviderError).retryable).toBe(false);
			}
		};

		it('rejeita string vazia', () => {
			expectBadResponse(() => parseJsonResponse(''));
		});

		it('rejeita null', () => {
			expectBadResponse(() => parseJsonResponse(null));
		});

		it('rejeita undefined', () => {
			expectBadResponse(() => parseJsonResponse(undefined));
		});

		it('rejeita só espaços', () => {
			expectBadResponse(() => parseJsonResponse('   \n  '));
		});

		it('rejeita prosa sem nenhum JSON', () => {
			expectBadResponse(() => parseJsonResponse('Desculpe, não posso ajudar com isso.'));
		});

		it('rejeita JSON truncado com mensagem explícita', () => {
			try {
				parseJsonResponse('{"a":1,"b":{"c":');
				throw new Error('deveria ter lançado');
			} catch (error) {
				expect(error).toBeInstanceOf(ProviderError);
				expect((error as ProviderError).message).toContain('truncado');
			}
		});

		it('rejeita conteúdo irreparável dentro das chaves', () => {
			expectBadResponse(() => parseJsonResponse('{isto nao e json de jeito nenhum}'));
		});

		it('inclui o rótulo da tarefa na mensagem', () => {
			try {
				parseJsonResponse('', { label: 'gameMaster', provider: 'opencode-zen' });
			} catch (error) {
				expect((error as ProviderError).message).toContain('gameMaster');
				expect((error as ProviderError).provider).toBe('opencode-zen');
			}
		});
	});

	describe('tryParseJsonResponse', () => {
		it('devolve o valor quando dá certo', () => {
			expect(tryParseJsonResponse('{"a":1}')).toEqual({ a: 1 });
		});

		it('devolve null em vez de lançar', () => {
			expect(tryParseJsonResponse('nada aqui')).toBeNull();
		});
	});
});
