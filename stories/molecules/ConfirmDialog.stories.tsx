import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ConfirmDialog } from '../../components/molecules';

/** Dialogo de confirmacao destrutiva, montado sobre `Modal` + `Button`. */
const meta = {
	title: 'Moléculas/ConfirmDialog',
	component: ConfirmDialog,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onCancel: fn(),
		onConfirm: fn(),
		title: 'Apagar campanha',
		message: 'O save local desta história será removido deste navegador. A ação não pode ser desfeita.',
		confirmLabel: 'Apagar',
		cancelLabel: 'Cancelar',
		closeLabel: 'Fechar',
		destructive: true,
	},
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Destrutivo: Story = {};

export const Neutro: Story = {
	args: {
		destructive: false,
		title: 'Recomeçar história',
		message: 'A campanha continua salva, mas o turno atual será descartado.',
		confirmLabel: 'Recomeçar',
	},
};

export const Carregando: Story = {
	args: { loading: true, confirmLabel: 'Apagando…' },
};

export const ConteudoRico: Story = {
	args: {
		message: (
			<div>
				<p>Você vai perder:</p>
				<ul>
					<li>12 turnos narrados</li>
					<li>3 personagens com retrato</li>
					<li>1 mapa com 5 posições</li>
				</ul>
			</div>
		),
	},
};
