import type { Meta, StoryObj } from '@storybook/react-vite';
import { ArrowRight, Sparkles, Trash2 } from 'lucide-react';
import { fn } from 'storybook/test';
import { Button } from '../../components/atoms';

/** Botao do design system: variante, tamanho, icone, sombra retro e estado de carregamento. */
const meta = {
	title: 'Átomos/Button',
	component: Button,
	tags: ['autodocs'],
	args: {
		children: 'Começar aventura',
		variant: 'primary',
		size: 'md',
		shadow: 'sm',
		onClick: fn(),
	},
	argTypes: {
		variant: { control: 'inline-radio', options: ['primary', 'secondary', 'ghost', 'danger'] },
		size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
		shadow: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg'] },
		iconPosition: { control: 'inline-radio', options: ['left', 'right'] },
	},
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primario: Story = {};

export const Variantes: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
			{(['primary', 'secondary', 'ghost', 'danger'] as const).map((variant) => (
				<Button key={variant} {...args} variant={variant}>
					{variant}
				</Button>
			))}
		</div>
	),
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
			{(['sm', 'md', 'lg'] as const).map((size) => (
				<Button key={size} {...args} size={size}>
					{size}
				</Button>
			))}
		</div>
	),
};

export const ComIcone: Story = {
	args: { icon: Sparkles, children: 'Gerar história' },
};

export const IconeADireita: Story = {
	args: { icon: ArrowRight, iconPosition: 'right', children: 'Continuar' },
};

export const Carregando: Story = {
	args: { loading: true, children: 'Criando…' },
};

export const Desabilitado: Story = {
	args: { disabled: true },
};

export const Perigo: Story = {
	args: { variant: 'danger', icon: Trash2, children: 'Apagar campanha' },
};

export const LarguraTotal: Story = {
	args: { fullWidth: true },
	parameters: { appLayout: 'screen' },
	render: (args) => (
		<div style={{ maxWidth: 420, padding: 24 }}>
			<Button {...args} />
		</div>
	),
};
