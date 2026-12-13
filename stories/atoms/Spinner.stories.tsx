import type { Meta, StoryObj } from '@storybook/react-vite';
import { Spinner } from '../../components/atoms';

/** Indicador de carregamento; decorativo quando o controle ao lado ja anuncia o estado. */
const meta = {
	title: 'Átomos/Spinner',
	component: Spinner,
	tags: ['autodocs'],
	args: {
		size: 'md',
		label: 'Carregando',
	},
	argTypes: {
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg', 'xl'] },
	},
} satisfies Meta<typeof Spinner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
			{(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((size) => (
				<Spinner key={size} {...args} size={size} />
			))}
		</div>
	),
};

export const CorCustomizada: Story = {
	args: { color: '#22d3ee', size: 'lg', label: 'Gerando imagem' },
};

export const Decorativo: Story = {
	args: { decorative: true, label: undefined },
};
