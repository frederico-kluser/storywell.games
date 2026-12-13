import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProgressBar } from '../../components/atoms';

/** Barra de progresso determinada ou indeterminada, com tom semantico. */
const meta = {
	title: 'Átomos/ProgressBar',
	component: ProgressBar,
	tags: ['autodocs'],
	args: {
		value: 62,
		max: 100,
		tone: 'accent',
		size: 'sm',
		radius: 'none',
		label: 'Progresso da história',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['accent', 'success', 'warning', 'danger'] },
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg'] },
		radius: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg', 'xl', 'full'] },
	},
} satisfies Meta<typeof ProgressBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const ComValor: Story = {
	args: { showValue: true },
};

export const Tonalidades: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 280 }}>
			{(['accent', 'success', 'warning', 'danger'] as const).map((tone) => (
				<ProgressBar key={tone} {...args} tone={tone} showValue />
			))}
		</div>
	),
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 280 }}>
			{(['xs', 'sm', 'md', 'lg'] as const).map((size) => (
				<ProgressBar key={size} {...args} size={size} />
			))}
		</div>
	),
};

export const Indeterminada: Story = {
	args: { indeterminate: true, label: 'Carregando o próximo turno' },
};

export const Arredondada: Story = {
	args: { radius: 'full', showValue: true, size: 'md' },
};
