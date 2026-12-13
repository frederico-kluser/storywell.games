import type { Meta, StoryObj } from '@storybook/react-vite';
import { Volume2 } from 'lucide-react';
import { fn } from 'storybook/test';
import { ToggleRow } from '../../components/molecules';

/** Linha com switch: usada para preferencias de som, tom e acessibilidade. */
const meta = {
	title: 'Moléculas/ToggleRow',
	component: ToggleRow,
	tags: ['autodocs'],
	args: {
		label: 'Sons de interface',
		description: 'Clique curto ao tocar em botões e links.',
		checked: true,
		onChange: fn(),
		icon: Volume2,
	},
} satisfies Meta<typeof ToggleRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ligado: Story = {};

export const Desligado: Story = {
	args: { checked: false, label: 'Sons de interface (desligado)' },
};

export const Desabilitado: Story = {
	args: { disabled: true, disabledReason: 'Disponível apenas com uma história aberta.', checked: false },
};

export const SemDescricao: Story = {
	args: { description: undefined, label: 'Usar tom de voz' },
};
