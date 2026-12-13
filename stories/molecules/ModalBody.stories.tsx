import type { Meta, StoryObj } from '@storybook/react-vite';
import { Text } from '../../components/atoms';
import { Modal, ModalBody, ModalHeader } from '../../components/molecules';
import { longNarration } from '../fixtures';

/** Corpo do modal: padding, ritmo vertical e rolagem quando o conteudo excede. */
const meta = {
	title: 'Moléculas/ModalBody',
	component: ModalBody,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		padding: 'p-6',
		spacing: 'space-y-4',
		scrollable: true,
	},
	render: (args) => (
		<Modal isOpen onClose={() => {}} labelledBy="modal-body-demo">
			<ModalHeader title="Corpo rolável" titleId="modal-body-demo" />
			<ModalBody {...args}>
				<Text>{longNarration}</Text>
				<Text tone="secondary">{longNarration}</Text>
				<Text tone="accent">{longNarration}</Text>
			</ModalBody>
		</Modal>
	),
} satisfies Meta<typeof ModalBody>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rolavel: Story = {};

export const SemPadding: Story = { args: { padding: '', spacing: 'space-y-2' } };

export const SemRolagem: Story = { args: { scrollable: false } };
