import type { Meta, StoryObj } from '@storybook/react-vite';
import { Compass, Shield, Swords } from 'lucide-react';
import { fn } from 'storybook/test';
import { Badge } from '../../components/atoms';
import { OptionCard } from '../../components/molecules';

/** Cartao de opcao selecionavel (estilo de narrativa, voz, dificuldade). */
const meta = {
	title: 'Moléculas/OptionCard',
	component: OptionCard,
	tags: ['autodocs'],
	args: {
		title: 'Fantasia sombria',
		description: 'Violência gráfica, moralidade cinza e um mundo que não perdoa.',
		selected: false,
		onSelect: fn(),
		showCheck: true,
	},
} satisfies Meta<typeof OptionCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Selecionado: Story = {
	args: { selected: true, icon: Swords },
};

export const Desabilitado: Story = {
	args: { disabled: true, disabledReason: 'Disponível só depois de criar a história.', icon: Shield },
};

export const ComIcone: Story = {
	args: { icon: Compass, title: 'Exploração', description: 'Mapa, viagem e descoberta.' },
};

export const ComTrailing: Story = {
	args: {
		trailing: <Badge tone="accent">grátis</Badge>,
		children: <span style={{ fontSize: '0.85em' }}>18 estilos no catálogo</span>,
	},
};

export const ListaDeEstilos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 420 }}>
			{['Fantasia sombria', 'Ficção científica', 'Noir'].map((title, index) => (
				<OptionCard key={title} {...args} title={title} selected={index === 1} />
			))}
		</div>
	),
};
