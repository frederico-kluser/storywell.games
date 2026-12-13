import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../../components/atoms';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '../../components/molecules';

/** Barra de acoes do modal, com alinhamento e separador configuraveis. */
const meta = {
	title: 'Moléculas/ModalFooter',
	component: ModalFooter,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		align: 'end',
		bordered: true,
		padding: 'p-4',
	},
	argTypes: {
		align: { control: 'inline-radio', options: ['start', 'center', 'end', 'between'] },
	},
	render: (args) => (
		<Modal isOpen onClose={() => {}} labelledBy="modal-footer-demo">
			<ModalHeader title="Rodapé" titleId="modal-footer-demo" />
			<ModalBody>Conteúdo do diálogo.</ModalBody>
			<ModalFooter {...args}>
				<Button variant="secondary">Cancelar</Button>
				<Button>Confirmar</Button>
			</ModalFooter>
		</Modal>
	),
} satisfies Meta<typeof ModalFooter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fim: Story = {};

export const EntreOsDois: Story = {
	args: { align: 'between' },
	render: (args) => (
		<Modal isOpen onClose={() => {}} labelledBy="modal-footer-between">
			<ModalHeader title="Entre os dois" titleId="modal-footer-between" />
			<ModalBody>Um botão em cada ponta.</ModalBody>
			<ModalFooter {...args}>
				<Button variant="ghost">Ajuda</Button>
				<Button>Continuar</Button>
			</ModalFooter>
		</Modal>
	),
};

export const SemBorda: Story = { args: { bordered: false, align: 'center' } };
