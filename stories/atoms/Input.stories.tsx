import type { Meta, StoryObj } from '@storybook/react-vite';
import { KeyRound, Search } from 'lucide-react';
import { fn } from 'storybook/test';
import { Input } from '../../components/atoms';

/** Campo de texto com tamanho, icone, estado invalido e sombra retro. */
const meta = {
	title: 'Átomos/Input',
	component: Input,
	tags: ['autodocs'],
	args: {
		placeholder: 'O que você faz?',
		inputSize: 'md',
		fullWidth: true,
		elevated: true,
		onChange: fn(),
	},
	argTypes: {
		inputSize: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
	},
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const ComIcone: Story = {
	args: { icon: Search, placeholder: 'Buscar nas crônicas' },
};

export const Invalido: Story = {
	args: { invalid: true, defaultValue: 'chave-invalida', icon: KeyRound },
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
			{(['sm', 'md', 'lg'] as const).map((size) => (
				<Input key={size} {...args} inputSize={size} placeholder={size} />
			))}
		</div>
	),
};

export const Desabilitado: Story = {
	args: { disabled: true, defaultValue: 'Somente leitura' },
};

export const SemSombra: Story = {
	args: { elevated: false },
};
