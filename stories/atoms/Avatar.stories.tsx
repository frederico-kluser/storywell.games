import type { Meta, StoryObj } from '@storybook/react-vite';
import { Avatar } from '../../components/atoms';
import { portrait } from '../fixtures';

/**
 * Retrato de personagem. Aceita `src` (data URL ou base64 puro), `url` remota e,
 * sem nenhuma das duas, cai nas iniciais ou no icone.
 */
const meta = {
	title: 'Átomos/Avatar',
	component: Avatar,
	tags: ['autodocs'],
	args: {
		name: 'Íris',
		size: 'md',
		shape: 'square',
		bordered: true,
	},
	argTypes: {
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg', 'xl'] },
		shape: { control: 'inline-radio', options: ['square', 'circle'] },
	},
} satisfies Meta<typeof Avatar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SemRetrato: Story = { name: 'Sem retrato (ícone)' };

export const Iniciais: Story = { args: { showInitial: true } };

export const ComRetrato: Story = {
	args: { src: portrait('Í', '#7c3aed', '#f5f3ff') },
};

export const Redondo: Story = {
	args: { src: portrait('V', '#0f766e', '#ecfdf5'), shape: 'circle', name: 'Mestre Vahl' },
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
			{(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((size) => (
				<Avatar key={size} {...args} size={size} src={portrait('Í', '#7c3aed', '#f5f3ff')} />
			))}
		</div>
	),
};

export const SemBorda: Story = {
	args: { bordered: false, showInitial: true },
};
