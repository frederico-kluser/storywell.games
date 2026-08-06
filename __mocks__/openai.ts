/**
 * Stub de resolucao para o pacote `openai`.
 *
 * POR QUE ISTO EXISTE
 * -------------------
 * O projeto nao fala mais com a API pelo SDK: `utils/ai.ts` usa `fetch` nativo, e
 * `eslint.config.js` proibe `import ... from 'openai'` com erro. Mesmo assim a
 * dependencia de ~200 kB continuava obrigatoria no `package.json` por UM motivo
 * indireto: `__tests__/services/openaiClient.test.ts` chama
 *
 *     jest.mock('openai', () => ({ ... }));
 *
 * e o Jest RESOLVE o caminho do modulo no momento em que registra o mock — antes
 * de qualquer fabrica rodar. Sem o pacote instalado, a resolucao falha e a suite
 * inteira quebra com "Cannot find module 'openai'". A fabrica ali e vestigial (o
 * proprio teste ja mocka `../../utils/ai`, e `services/ai/openaiClient.ts` nao
 * importa `openai`), mas remove-la e mexer em `__tests__/**`.
 *
 * O `moduleNameMapper` de `jest.config.js` aponta `^openai$` para este arquivo.
 * Assim a resolucao passa a ser satisfeita por 30 linhas locais em vez de por uma
 * dependencia inteira, e o `jest.mock(...)` daquele teste continua funcionando
 * exatamente igual — a fabrica explicita dele substitui este stub de qualquer modo.
 *
 * O QUE ISTO NAO FAZ
 * ------------------
 * Nao remove a dependencia sozinho. Neste branch `utils/ai.ts` AINDA faz
 * `import OpenAI from 'openai'`, entao o pacote continua necessario para
 * `npm run build`. Quem corta esse ultimo fio e a branch `onda1-provider-core`,
 * que reescreve `utils/ai.ts` com `fetch`. Depois que ela entrar (conferir com
 * `grep -rn "from 'openai'" utils/ services/` — tem de voltar vazio), a linha
 * `"openai": "^4.77.0"` pode sair do `package.json` sem quebrar nem build nem teste.
 * Ver "Como remover a dependencia `openai`" em `docs/tooling.md`.
 *
 * Se algum teste realmente precisar do comportamento do SDK, o lugar de descrever
 * isso e a fabrica do proprio `jest.mock`, nao este arquivo.
 */

/** Superficie minima do `new OpenAI({...})`, so o suficiente para resolver e instanciar. */
class OpenAIStub {
	constructor(_options?: unknown) {}
}

export default OpenAIStub;
export { OpenAIStub as OpenAI };
