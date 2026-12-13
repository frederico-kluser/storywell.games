import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { AudioPlayButton } from '../../components/molecules';

/**
 * Controle de audio do card. O componente NAO conhece TTS: recebe o estado de
 * reproducao e emite intencoes (`onPlay`/`onPause`/`onStop`).
 */
const meta = {
	title: 'Moléculas/AudioPlayButton',
	component: AudioPlayButton,
	tags: ['autodocs'],
	args: {
		state: 'idle',
		onPlay: fn(),
		onPause: fn(),
		onStop: fn(),
		size: 'md',
		variant: 'outline',
		rounded: true,
	},
	argTypes: {
		state: { control: 'inline-radio', options: ['idle', 'loading', 'playing', 'paused', 'error'] },
		size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
		variant: { control: 'inline-radio', options: ['solid', 'outline', 'ghost'] },
	},
} satisfies Meta<typeof AudioPlayButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ocioso: Story = {};

export const Estados: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
			{(['idle', 'loading', 'playing', 'paused', 'error'] as const).map((state) => (
				<AudioPlayButton key={state} {...args} state={state} />
			))}
		</div>
	),
};

export const ComParar: Story = {
	args: { state: 'playing', showStop: true },
};

export const ComLegenda: Story = {
	args: { state: 'paused', children: 'Narração pausada', variant: 'ghost' },
};

export const DesabilitadoSemChave: Story = {
	args: { disabled: true, disabledReason: 'Adicione uma chave em Ajustes para ouvir a narração.' },
};

export const Erro: Story = {
	args: { state: 'error', errorMessage: 'A síntese de voz falhou. Verifique a chave e a conexão.' },
};
