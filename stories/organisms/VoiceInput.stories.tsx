import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { VoiceInput } from '../../components/VoiceInput';

/**
 * Microfone com transcricao. A permissao so e pedida no clique; sem
 * `SpeechRecognition`/`mediaDevices` o controle se desabilita sozinho.
 */
const meta = {
	title: 'Organismos/VoiceInput',
	component: VoiceInput,
	tags: ['autodocs'],
	args: {
		onTranscription: fn(),
		language: 'en',
		disabled: false,
	},
} satisfies Meta<typeof VoiceInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Desabilitado: Story = {
	args: { disabled: true },
};

export const EmPortugues: Story = {
	args: { language: 'pt' },
};
