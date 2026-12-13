import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlertTriangle, BookOpen } from 'lucide-react';
import { fn } from 'storybook/test';
import { ModalHeader } from '../../components/molecules';

/** Barra de titulo do modal: titulo, icone, tom e botao de fechar opcional. */
const meta = {
	title: 'Moléculas/ModalHeader',
	component: ModalHeader,
	tags: ['autodocs'],
	args: {
		title: 'Ajustes',
		icon: BookOpen,
		tone: 'default',
		onClose: fn(),
		closeLabel: 'Fechar',
		titleId: 'modal-header-demo',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['default', 'accent', 'danger', 'inverted'] },
	},
} satisfies Meta<typeof ModalHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Tons: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 420 }}>
			{(['default', 'accent', 'danger', 'inverted'] as const).map((tone) => (
				<ModalHeader key={tone} {...args} tone={tone} title={`tone: ${tone}`} />
			))}
		</div>
	),
};

export const ComAcoes: Story = {
	args: {
		title: 'Perigo',
		tone: 'danger',
		icon: AlertTriangle,
		actions: <span style={{ fontSize: 12 }}>turno 12</span>,
	},
};

export const SemFechar: Story = {
	args: { onClose: undefined },
};
