import type { Meta, StoryObj } from '@storybook/react-vite';
import { Surface } from '../../components/atoms';

/** Superficie/camada com borda, sombra retro e raio. E a base dos paineis. */
const meta = {
	title: 'Átomos/Surface',
	component: Surface,
	tags: ['autodocs'],
	args: {
		children: 'Um painel de pergaminho',
		tone: 'secondary',
		shadow: 'sm',
		radius: 'none',
		bordered: true,
		padding: 'p-4',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['base', 'secondary', 'accent'] },
		shadow: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg'] },
		radius: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg', 'xl', 'full'] },
	},
} satisfies Meta<typeof Surface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Tons: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
			{(['base', 'secondary', 'accent'] as const).map((tone) => (
				<Surface key={tone} {...args} tone={tone}>
					tone: {tone}
				</Surface>
			))}
		</div>
	),
};

export const Sombras: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', padding: 8 }}>
			{(['none', 'sm', 'md', 'lg'] as const).map((shadow) => (
				<Surface key={shadow} {...args} shadow={shadow}>
					shadow: {shadow}
				</Surface>
			))}
		</div>
	),
};

export const Bordas: Story = {
	args: { strongBorder: true, radius: 'lg', padding: 'p-6' },
};

export const SemBorda: Story = {
	args: { bordered: false, tone: 'accent', shadow: 'none' },
};
