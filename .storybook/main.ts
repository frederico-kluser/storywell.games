import type { StorybookConfig } from '@storybook/react-vite';

/**
 * Configuracao do Storybook.
 *
 * As stories vivem em `stories/`, FORA de `components/`, de proposito:
 *  - `jest.config.js` mede cobertura sobre `components/**` — story nao e teste e
 *    nao pode diluir o piso de cobertura;
 *  - `tsconfig.json` (codigo de aplicacao) nao inclui `stories/`, entao o build
 *    de producao nunca arrasta fixture nem `@storybook/*` para o bundle.
 *
 * A folha global do app (`src/styles/app.css`) e importada pelo `preview.tsx`,
 * a mesma que o `index.html` carrega: o Storybook nao tem uma copia propria.
 */
const config: StorybookConfig = {
	stories: ['../stories/docs/**/*.mdx', '../stories/**/*.stories.@(ts|tsx)'],

	addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],

	framework: {
		name: '@storybook/react-vite',
		options: {},
	},

	// `public/` e o mesmo diretorio servido pelo Vite em producao: favicon e o
	// pacote de SFX de UI ficam disponiveis nas stories.
	staticDirs: ['../public'],

	typescript: {
		// `react-docgen-typescript` le as props reais dos componentes (unions,
		// defaults e JSDoc) em vez de inferir pelo JSX. E o que popula a aba
		// "Controls" e a tabela de props das paginas de documentacao.
		reactDocgen: 'react-docgen-typescript',
		reactDocgenTypescriptOptions: {
			shouldExtractLiteralValuesFromEnum: true,
			shouldRemoveUndefinedFromOptional: true,
			propFilter: (prop) => (prop.parent ? !/node_modules/.test(prop.parent.fileName) : true),
		},
	},

	core: {
		disableTelemetry: true,
	},

	docs: {
		// Nome da aba e do "Docs" gerado por `tags: ['autodocs']`.
		defaultName: 'Documentacao',
	},
};

export default config;
