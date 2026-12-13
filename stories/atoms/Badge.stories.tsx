import type { Meta, StoryObj } from '@storybook/react-vite';
import { CircleHelp, Swords } from 'lucide-react';
import { Badge } from '../../components/atoms';

/** Etiqueta semantica: contador, estado de cena ou marcador. */
const meta = {
	title: 'Átomos/Badge',
	component: Badge,
	tags: ['autodocs'],
	args: {
		children: 'Em combate',
		tone: 'neutral',
		variant: 'outline',
		size: 'md',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['neutral', 'accent', 'success', 'warning', 'danger'] },
		variant: { control: 'inline-radio', options: ['outline', 'solid'] },
		size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
	},
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Tonalidades: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
			{(['neutral', 'accent', 'success', 'warning', 'danger'] as const).map((tone) => (
				<Badge key={tone} {...args} tone={tone}>
					{tone}
				</Badge>
			))}
		</div>
	),
};

export const Solidos: Story = {
	args: { variant: 'solid' },
	render: (args) => (
		<div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
			{(['neutral', 'accent', 'success', 'warning', 'danger'] as const).map((tone) => (
				<Badge key={tone} {...args} tone={tone}>
					{tone}
				</Badge>
			))}
		</div>
	),
};

export const Circular: Story = {
	args: { circular: true, children: '3', label: '3 cartas novas' },
};

export const ComIcone: Story = {
	args: { icon: Swords, children: 'Combate' },
};

export const ComoAjuda: Story = {
	args: { circular: true, icon: CircleHelp, children: undefined, label: 'Ajuda' },
};
