import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Toast } from '../../components/molecules';

/**
 * Aviso flutuante com auto-dismiss (ou inline). `duration: 0` desliga o timer;
 * sem `onClose` nao existe botao de fechar.
 */
const meta = {
	title: 'Moléculas/Toast',
	component: Toast,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		message: 'Sua história foi salva neste navegador.',
		tone: 'info',
		position: 'top',
		duration: 0,
		onClose: fn(),
		closeLabel: 'Fechar aviso',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['info', 'success', 'warning', 'danger'] },
		position: { control: 'inline-radio', options: ['top', 'bottom', 'top-right', 'bottom-right'] },
	},
} satisfies Meta<typeof Toast>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Informacao: Story = {};

export const Tons: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 24 }}>
			{(['info', 'success', 'warning', 'danger'] as const).map((tone) => (
				<Toast key={tone} {...args} tone={tone} inline message={`tone: ${tone}`} />
			))}
		</div>
	),
};

export const ComTitulo: Story = {
	args: { title: 'Save concluído', tone: 'success', message: 'Turno 7 registrado no IndexedDB.' },
};

export const Erro: Story = {
	args: { tone: 'danger', title: 'Falha na síntese', message: 'A chave expirou. Atualize em Ajustes.' },
};

export const Inline: Story = {
	args: { inline: true, tone: 'warning' },
};

export const SemFechar: Story = {
	args: { onClose: undefined },
};
