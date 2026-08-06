/** @type {import('jest').Config} */
export default {
	preset: 'ts-jest',
	testEnvironment: 'jsdom',
	testTimeout: 10000,
	roots: ['<rootDir>'],
	modulePaths: ['<rootDir>'],
	moduleNameMapper: {
		'^@/(.*)$': '<rootDir>/$1',

		// Desamarra a suite do pacote `openai`. O Jest resolve o caminho do modulo
		// quando REGISTRA um `jest.mock('openai', ...)` — antes de rodar a fabrica —
		// entao `__tests__/services/openaiClient.test.ts` obrigava o pacote de ~200 kB
		// a existir mesmo o projeto nao usando o SDK em lugar nenhum de producao.
		// Com este mapeamento a resolucao e satisfeita por `__mocks__/openai.ts`, e o
		// `jest.mock` daquele teste continua substituindo tudo com a fabrica dele.
		// Ver o cabecalho de `__mocks__/openai.ts` para o passo que falta remover a dep.
		'^openai$': '<rootDir>/__mocks__/openai.ts',
	},
	setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
	testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
	collectCoverageFrom: [
		'App.tsx',
		'components/**/*.{ts,tsx}',
		'contexts/**/*.{ts,tsx}',
		'hooks/**/*.{ts,tsx}',
		'i18n/**/*.ts',
		'services/**/*.ts',
		'utils/**/*.ts',
		'!**/*.d.ts',
		'!**/node_modules/**',
	],
	coverageThreshold: {
		// Piso de catraca (ratchet).
		//
		// Cobertura REAL medida neste branch em 2026-08-06 (`npm run test:coverage`,
		// 24 suites / 639 testes):
		//     statements 49.28 (2490/5053)   branches  37.49 (1212/3233)
		//     functions  41.18 (418/1015)    lines     49.74 (2299/4622)
		//
		// O antigo valor de 70% nunca reprovou nada porque o CI rodava `npm test` sem
		// `--coverage`; agora o CI roda `npm run test:coverage`, entao o numero passou a
		// ter consequencia e precisa ser verdadeiro.
		//
		// POR QUE A FOLGA E DE ~3 PONTOS E NAO DE ~1 --------------------------------
		// Este piso e uma PORCENTAGEM GLOBAL, e porcentagem global cai quando se APAGA
		// codigo bem testado — mesmo sem escrever uma linha pior. Com folga de 1 ponto o
		// gate reprovava refatoracao honesta. Nao e hipotese: simulando o merge de
		// `onda1-dead-code-purge` (que remove ChatBubble, ProgressLoader, Roulette,
		// LoadingContext e geminiService com seus testes), `branches` cai para 36.43 —
		// 0.43 de folga contra o piso de 36. Bastava a segunda branch da onda para
		// reprovar o CI e o deploy por um efeito aritmetico, nao por regressao.
		//
		// ~3 pontos absorvem o rearranjo da Onda 1 e ainda barram o que este gate existe
		// para barrar: um subsistema novo entrar sem teste move a agulha MUITO mais que
		// isso. Um piso que reprova por motivo errado e desativado na primeira urgencia,
		// e ai nao protege mais nada.
		//
		// POLITICA (a catraca so funciona se for reapertada) -------------------------
		//   - SUBIR o piso: no fim de cada onda, remeça e realinhe ~3 pontos abaixo do
		//     medido. E o unico passo que impede esta folga de virar teto permanente.
		//   - DESCER o piso: so acompanhado da medicao nova E da razao no commit. Se a
		//     razao for "apaguei codigo testado", e legitimo. Se for "adicionei codigo
		//     sem teste", escreva o teste — foi exatamente para isso que o piso existe.
		global: {
			statements: 46,
			branches: 34,
			functions: 38,
			lines: 46,
		},
	},
	// NAO declare ESM aqui. A config antiga tinha `useESM: true` +
	// `extensionsToTreatAsEsm`, mas o script `test` nunca passou
	// `NODE_OPTIONS=--experimental-vm-modules` — entao o Jest ignorava a declaracao e
	// rodava tudo como CommonJS. Ligar a flag hoje reprova as 24 suites de uma vez: em ESM
	// real o global `jest` deixa de existir e passa a exigir
	// `import { jest } from '@jest/globals'` em jest.setup.ts e em todo teste que usa
	// `jest.fn()`. Migrar para ESM de verdade e trabalho de outra onda (mexe em
	// `__tests__/**`); ate la a config diz a verdade sobre o que executa.
	transform: {
		'^.+\\.tsx?$': [
			'ts-jest',
			{
				// Aponta para um tsconfig REAL em vez de repetir opcoes inline. Antes havia um
				// `strict: true` aqui que divergia do tsconfig da aplicacao — duas verdades de
				// tipagem no mesmo repositorio. Agora ha uma so: `tsconfig.test.json`.
				tsconfig: '<rootDir>/tsconfig.test.json',
			},
		],
	},
	moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
	testPathIgnorePatterns: ['/node_modules/', '/dist/'],
	verbose: true,
};
