import type { Preview } from '@storybook/react-vite';
import { ApiKeyProvider } from '../contexts';
import { ThemeColorsProvider } from '../hooks/useThemeColors';
import { DEFAULT_PRESET, THEME_PRESETS, type ThemePresetName } from '../stories/themes';

// A MESMA folha do app (index.html) e o Tailwind, nesta ordem: os utilitarios
// retro/`--theme-*` declaram-se antes das camadas do Tailwind, como em producao.
import '../src/styles/app.css';
import '../src/index.css';
import './preview.css';

/** Chave fictícia: nenhuma story chama a API de verdade, mas o contexto precisa dela. */
const DEMO_API_KEY = 'sk-or-v1-storybook-demo-key';

const isPreset = (value: unknown): value is ThemePresetName =>
	typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_PRESETS, value);

/**
 * Decorator global: todo componente do app espera `ThemeColorsProvider` (le
 * `--theme-*` e o `fontSize`) e alguns leem `useApiKey()`. Montar os dois aqui e
 * o que permite uma story de `StoryCard` ou `ActionInput` renderizar como no app
 * sem repetir providers em cada arquivo.
 *
 * `key={presetName}` forca o provider a remontar quando o tema muda pela
 * toolbar — a prop `initialColors` so e lida na montagem.
 */
const preview: Preview = {
	decorators: [
		(Story, context) => {
			const presetName = isPreset(context.globals.theme) ? context.globals.theme : DEFAULT_PRESET;
			const preset = THEME_PRESETS[presetName];
			const withoutKey = context.globals.apiKey === 'sem-chave';
			const screen = context.parameters.appLayout === 'screen';

			return (
				<ThemeColorsProvider key={presetName} initialColors={preset.colors}>
					<ApiKeyProvider initialApiKey={withoutKey ? '' : DEMO_API_KEY}>
						<div
							className={
								screen
									? 'storybook-app-root storybook-app-root--screen'
									: 'storybook-app-root storybook-app-root--component'
							}
						>
							<Story />
						</div>
					</ApiKeyProvider>
				</ThemeColorsProvider>
			);
		},
	],

	globalTypes: {
		theme: {
			description: 'Paleta de runtime gerada por historia (cores + fonte)',
			toolbar: {
				title: 'Tema',
				icon: 'paintbrush',
				items: Object.entries(THEME_PRESETS).map(([value, preset]) => ({
					value,
					title: preset.label,
				})),
				dynamicTitle: true,
			},
		},
		apiKey: {
			description: 'Presenca de chave no ApiKeyContext',
			toolbar: {
				title: 'Chave',
				icon: 'key',
				items: [
					{ value: 'com-chave', title: 'Com chave (demo)' },
					{ value: 'sem-chave', title: 'Sem chave' },
				],
				dynamicTitle: true,
			},
		},
	},

	initialGlobals: {
		theme: DEFAULT_PRESET,
		apiKey: 'com-chave',
	},

	parameters: {
		layout: 'fullscreen',

		controls: {
			matchers: {
				color: /(background|color)$/i,
				date: /Date$/i,
			},
		},

		docs: {
			toc: true,
		},

		options: {
			storySort: {
				order: ['Introdução', 'Fundamentos', 'Átomos', 'Moléculas', 'Organismos', 'Telas', 'Fluxos'],
			},
		},
	},
};

export default preview;
