import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { VoiceSettings } from '../../components/VoiceSettings';

/**
 * Escolha da voz de narracao e do tom emocional. A previa chama TTS de verdade
 * (`generateSpeechWithTTS`) e por isso nao roda automaticamente na story.
 */
const meta = {
	title: 'Telas/VoiceSettings',
	component: VoiceSettings,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		selectedVoice: 'onyx',
		onVoiceChange: fn(),
		useTone: true,
		onUseToneChange: fn(),
		previewText: 'A maré sobe e o mapa muda.',
	},
} satisfies Meta<typeof VoiceSettings>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const VozAlternativa: Story = {
	args: { selectedVoice: 'shimmer' },
};

export const SemTom: Story = {
	args: { useTone: false },
};

export const Fechado: Story = {
	args: { isOpen: false },
};
