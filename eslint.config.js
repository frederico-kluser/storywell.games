// ESLint 10 — flat config. Ver `docs/tooling.md` para a filosofia das regras.
//
// Calibragem: este lint existe para pegar BUG, nao para brigar por estilo.
// Tudo que e puramente estetico e delegado ao Prettier (`eslint-config-prettier`
// entra por ultimo e desliga qualquer regra que conflite com ele).
//
// PRINCIPIO DE SEVERIDADE (importante, leia antes de subir uma regra):
// `npm run lint` precisa sair 0 HOJE, porque ele e gate de merge de todas as ondas
// seguintes. Uma regra que o codigo legado viola em massa entra como `warn`, nunca
// como `error` — senao a divida de 2024 trava o trabalho de 2026 e ninguem consegue
// mergear nada. `error` fica reservado para o que e bug de verdade E ja esta zerado
// na base. Cada rebaixamento abaixo diz quantas violacoes existem e como zera-las.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';

/** Mensagem unica para a proibicao do SDK `openai`. */
const NO_OPENAI_SDK =
	'Nao importe o SDK `openai`. O projeto fala com a API por `fetch` nativo em `utils/ai.ts` — ' +
	'o SDK arrasta ~200 kB para o bundle e assume um runtime Node que o browser nao tem.';

/** Regras comuns a todo TypeScript do repo, seja app, teste ou script. */
const sharedRules = {
	// Variavel/param nao usado e quase sempre codigo morto ou refactor pela metade.
	// Prefixo `_` e a valvula de escape explicita ("eu sei, e de proposito").
	'no-unused-vars': 'off',
	'@typescript-eslint/no-unused-vars': [
		'warn',
		{
			args: 'after-used',
			argsIgnorePattern: '^_',
			varsIgnorePattern: '^_',
			caughtErrors: 'all',
			caughtErrorsIgnorePattern: '^_',
			destructuredArrayIgnorePattern: '^_',
			ignoreRestSiblings: true,
		},
	],

	// `console.info/warn/error` sao o canal de telemetria do projeto (docs/coding-standards.md
	// secao 8) e continuam permitidos. Só `console.log`/`debug`/`trace` — restos de depuracao —
	// viram aviso.
	'no-console': ['warn', { allow: ['info', 'warn', 'error'] }],

	'no-restricted-imports': ['error', { patterns: [{ group: ['openai', 'openai/*'], message: NO_OPENAI_SDK }] }],

	// Erros silenciosos que o TypeScript nao pega sem `strict`.
	eqeqeq: ['warn', 'smart'],
	'no-var': 'error',
	'prefer-const': 'warn',
	'no-throw-literal': 'warn',

	// `any` explicito e endemico no codigo legado (`catch (e: any)`, payloads de API
	// sem tipo). Ligar isso hoje produziria centenas de avisos sem acao possivel numa
	// onda de infraestrutura. Nao confundir com o `any` IMPLICITO que vinha da falta
	// de `@types/react` — esse foi eliminado nesta onda (ver docs/tooling.md).
	'@typescript-eslint/no-explicit-any': 'off',
	'@typescript-eslint/no-empty-object-type': 'off',
	'@typescript-eslint/ban-ts-comment': 'warn',

	// --- REBAIXADAS PARA `warn` POR DIVIDA PRE-EXISTENTE ----------------------
	// Todas sao regras BOAS. Nenhuma foi desligada — continuam aparecendo no output.
	// So nao podem reprovar o build enquanto as violacoes abaixo existirem, e
	// corrigi-las exige mexer em codigo de producao (fora do escopo desta onda, que
	// e infraestrutura). Suba cada uma para 'error' na mesma PR que zerar sua lista.

	// 6 violacoes: components/ChatBubble/ChatBubble.view.tsx:128,
	// components/StoryCreator.tsx:326 e :332, components/VoiceInput.tsx:55 e :88,
	// hooks/useGameEngine.ts:1403.
	// `alert()` bloqueia a thread e nao passa pelo i18n — docs/coding-standards.md
	// secao 8 manda usar FateToast/banners. A correcao e trocar por componente
	// visual, o que muda comportamento de UI e pede teste proprio.
	'no-alert': 'warn',

	// 8 violacoes: App.tsx:705, components/Roulette/useRouletteLogic.ts:101-102,
	// hooks/useGameEngine.ts:735, 737, 1223-1225.
	// Regra nova do `js.configs.recommended` no ESLint 10 (nao existia quando este
	// codigo foi escrito). Valor atribuido e sobrescrito antes de ser lido: quase
	// sempre inofensivo, as vezes e um bug de verdade escondido. Vale revisar caso a
	// caso, nunca em massa.
	'no-useless-assignment': 'warn',

	// 1 violacao: services/ai/openaiClient.ts:1539.
	// Tambem nova no ESLint 10. Cobra `cause` ao relancar um erro capturado; sem ela
	// a stack original some. Corrigir e trivial, mas e codigo de producao.
	'preserve-caught-error': 'warn',

	// 1 violacao: services/db.ts:155 (`loadGame`).
	// A regra existe porque um executor `async` engole rejeicao: se o corpo lancar
	// depois do primeiro `await`, a Promise interna rejeita sozinha e a Promise
	// externa nunca resolve nem rejeita — o `await` do chamador trava para sempre.
	//
	// NESTE caso especifico o hazard esta NEUTRALIZADO: o corpo inteiro do executor
	// esta dentro de um `try` cujo `catch` chama `reject(e)` (services/db.ts:219-221),
	// entao toda excecao vira rejeicao da Promise externa, que e exatamente o que a
	// regra quer garantir. Fica em `warn` porque o padrao continua fragil — basta
	// alguem acrescentar um `await` fora do `try` para o bug voltar — mas nao ha
	// defeito ativo aqui hoje.
	//
	// (Ha um bug REAL nesse mesmo metodo, que esta regra NAO pega: `await` entre
	// requests de uma transacao IndexedDB deixa a transacao auto-fechar, e o request
	// seguinte estoura `TransactionInactiveError`. Isso e correcao de runtime em
	// `services/**`, fora do escopo desta onda — registrado no handoff para a onda
	// de persistencia.)
	'no-async-promise-executor': 'warn',
};

export default tseslint.config(
	{
		ignores: [
			'node_modules/**',
			'dist/**',
			'dist-ssr/**',
			// Build estatico do Storybook (`npm run build-storybook`): milhares de
			// arquivos minificados que nao sao codigo-fonte. Sem esta linha o
			// `npm run lint` lia o bundle e acusava ~22 mil erros.
			'storybook-static/**',
			// Edicao offline: bundle do Electron, pesos GGUF e binarios do llama.cpp
			// nunca sao codigo-fonte. Sem estas linhas o lint le ~2 GB de binarios.
			'dist-desktop/**',
			'offline/electron-dist/**',
			'offline/models/**',
			'offline/engine/**',
			'.tmp/**',
			'coverage/**',
			'public/**',
			'assets/**',
			'**/__snapshots__/**',
			'**/*.snap',
		],
	},

	// --- Base ------------------------------------------------------------------
	js.configs.recommended,
	...tseslint.configs.recommended,

	// --- Codigo de aplicacao (browser) -----------------------------------------
	{
		files: ['**/*.{ts,tsx}'],
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: 'module',
			globals: { ...globals.browser },
			parserOptions: { ecmaFeatures: { jsx: true } },
		},
		plugins: { 'react-hooks': reactHooks },
		rules: {
			...sharedRules,

			// O preset `recommended` do plugin v7 liga as 29 regras do React Compiler de uma
			// vez. Numa base que nunca passou por lint isso e ruido puro, entao registramos o
			// plugin a mao e ligamos so as duas regras que pegam bug de verdade.
			'react-hooks/rules-of-hooks': 'error',
			// `exhaustive-deps` fica em `warn` DE PROPOSITO: ha dezenas de violacoes reais e
			// "corrigir" um array de deps sem entender o efeito costuma trocar um bug por outro.
			'react-hooks/exhaustive-deps': 'warn',
		},
	},

	// --- Testes ----------------------------------------------------------------
	{
		files: ['__tests__/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}', 'jest.setup.ts'],
		languageOptions: {
			globals: { ...globals.browser, ...globals.node, ...globals.jest },
		},
		rules: {
			// Teste pode fazer o que precisar para montar o cenario.
			'@typescript-eslint/no-require-imports': 'off',
			'no-console': 'off',
			// `__tests__/services/openaiClient.test.ts` faz `jest.mock('openai', ...)`.
			// E string de mock, nao import — mas manter a regra ligada aqui so criaria
			// ruido no dia em que alguem trocar o mock por import.
			'no-restricted-imports': 'off',

			// `rules-of-hooks` como ERRO reprova um padrao LEGITIMO e comum de teste: o
			// componente-sonda que escolhe qual hook exercitar.
			//
			//   const Probe = ({ safe }: { safe: boolean }) => {
			//     const colors = safe ? useColorsSafe() : useColors();   // <- 2 erros aqui
			//     ...
			//   };
			//
			// Fora de um teste isso seria bug de verdade (a ordem dos hooks muda entre
			// renders). Dentro de um teste, cada `render()` monta uma arvore nova com a
			// prop fixa, entao a ordem nunca muda no mesmo componente montado — e nao ha
			// outro jeito de cobrir os dois caminhos sem duplicar a sonda inteira.
			//
			// Isto foi medido, nao suposto: com a regra em 'error',
			// `__tests__/hooks/useThemeColors.test.tsx:206` (branch `onda1-atomic-foundation`)
			// reprova `npm run lint` — o que travaria SIMULTANEAMENTE o `.husky/pre-commit`
			// de todo commit, o step `Lint` do `ci.yml` de todo PR e o step `Lint` do
			// `deploy-pages.yml`, ou seja, o deploy de producao.
			//
			// Continua em `warn`: se aparecer numa sonda, e ruido conhecido; se aparecer
			// dentro de um `it()` chamando hook de producao fora de `renderHook`, e sinal
			// de teste mal montado e vale investigar.
			'react-hooks/rules-of-hooks': 'warn',
		},
	},

	// --- Config de build e scripts (Node) --------------------------------------
	{
		files: ['*.config.{js,ts}', 'scripts/**/*.ts'],
		languageOptions: {
			globals: { ...globals.node },
		},
		rules: {
			'no-console': 'off',
		},
	},

	// --- Edição offline (Node/Electron) ---------------------------------------
	// Runtime, scripts e main/preload falam com processos, disco e console: o
	// bloco de browser acima não serve. `services/offline` continua no bloco de
	// browser porque é código puro que também roda no renderer.
	{
		files: ['offline/**/*.{ts,mjs}'],
		languageOptions: {
			globals: { ...globals.node },
		},
		rules: {
			'no-console': 'off',
		},
	},

	// --- EXCECAO TEMPORARIA: utils/ai.ts ---------------------------------------
	// `utils/ai.ts` ainda faz `import OpenAI from 'openai'` NESTE branch. A branch
	// irma `onda1-provider-core` reescreve esse arquivo inteiro com `fetch` nativo e
	// entra ANTES desta no merge — depois dela, este override vira letra morta.
	//
	// Optei por um override de UM arquivo em vez de rebaixar `no-restricted-imports`
	// para `warn` no repo todo: assim a proibicao continua valendo como ERRO em
	// qualquer outro arquivo, hoje, e uma reintroducao acidental do SDK e barrada na
	// hora. O preco e este bloco, que deve sumir.
	//
	// >> APAGUE ESTE BLOCO assim que `onda1-provider-core` estiver mergeada. <<
	//    Como conferir:  grep -rn "from 'openai'" utils/ services/
	//    Se nao voltar nada, o bloco e lixo — remova e rode `npm run lint`.
	{
		files: ['utils/ai.ts'],
		rules: {
			'no-restricted-imports': 'off',
		},
	},

	// Precisa ser o ULTIMO: desliga tudo que conflita com o Prettier.
	prettier
);
