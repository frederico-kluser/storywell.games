import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { LandingPage } from '../../components/LandingPage';
import { t, tPt } from '../fixtures';

/**
 * Porta de entrada: idioma, chave da OpenRouter e validacao. E a unica tela que
 * pede credencial; a chave fica no `localStorage` do jogador, nunca no bundle.
 */
const meta = {
	title: 'Telas/LandingPage',
	component: LandingPage,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		language: 'en',
		setLanguage: fn(),
		apiKey: '',
		setApiKey: fn(),
		onValidateKey: fn(),
		validating: false,
		keyError: '',
		t,
	},
} satisfies Meta<typeof LandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SemChave: Story = {};

export const ComChave: Story = {
	args: { apiKey: 'sk-or-v1-storybook-demo-key' },
};

export const Validando: Story = {
	args: { apiKey: 'sk-or-v1-storybook-demo-key', validating: true },
};

export const ErroDeChave: Story = {
	args: {
		apiKey: 'sk-invalid',
		keyError: 'A chave foi recusada pela OpenRouter (401).',
	},
};

export const EmPortugues: Story = {
	args: { language: 'pt', t: tPt },
};
