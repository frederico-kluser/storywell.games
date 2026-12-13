import type { Meta, StoryObj } from '@storybook/react-vite';
import { BookOpen } from 'lucide-react';
import { fn } from 'storybook/test';
import { Button, Input, Text } from '../../components/atoms';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '../../components/molecules';

/**
 * Dialogo acessivel: foco preso, Escape, clique no backdrop, `aria-modal` e
 * retorno de foco. A story compoe o dialogo completo (header + body + footer).
 */
const meta = {
	title: 'Moléculas/Modal',
	component: Modal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		size: 'md',
		backdrop: 'dark',
		blur: true,
		shadow: 'lg',
		radius: 'none',
		closeOnBackdrop: true,
		closeOnEsc: true,
	},
	argTypes: {
		size: { control: 'inline-radio', options: ['sm', 'md', 'lg', 'xl', 'full'] },
		backdrop: { control: 'inline-radio', options: ['dark', 'darker', 'themed', 'solid'] },
		shadow: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg'] },
		radius: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg', 'xl', 'full'] },
	},
	render: (args) => (
		<Modal {...args} labelledBy="storybook-modal-title">
			<ModalHeader title="Ajustes da campanha" titleId="storybook-modal-title" icon={BookOpen} onClose={args.onClose} />
			<ModalBody>
				<Text tone="secondary">
					O tema é gerado por história. Aqui você pode regerar cores e fonte sem perder o save.
				</Text>
				<Input placeholder="Considerações para a IA (opcional)" />
			</ModalBody>
			<ModalFooter>
				<Button variant="secondary" onClick={args.onClose}>
					Cancelar
				</Button>
				<Button onClick={args.onClose}>Salvar</Button>
			</ModalFooter>
		</Modal>
	),
} satisfies Meta<typeof Modal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DialogoCompleto: Story = {};

export const Pequeno: Story = { args: { size: 'sm' } };

export const Grande: Story = { args: { size: 'lg' } };

export const BackdropSolido: Story = { args: { backdrop: 'solid', blur: false } };

export const SemSombra: Story = { args: { shadow: 'none', radius: 'lg' } };

export const ApenasRotuloAcessivel: Story = {
	args: { ariaLabel: 'Diálogo sem título visível' },
	render: (args) => (
		<Modal {...args}>
			<ModalBody>
				<Text>Sem `ModalHeader`: o nome acessível vem de `ariaLabel`.</Text>
			</ModalBody>
		</Modal>
	),
};

export const Fechado: Story = {
	args: { isOpen: false },
};
