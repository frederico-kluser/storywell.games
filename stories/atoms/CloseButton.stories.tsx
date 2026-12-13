import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { CloseButton, Surface } from '../../components/atoms';

/** Botao de dispensar: sempre com nome acessivel, com tons por superficie. */
const meta = {
	title: 'Átomos/CloseButton',
	component: CloseButton,
	tags: ['autodocs'],
	args: {
		onClose: fn(),
		label: 'Fechar',
		tone: 'onLight',
		size: 'xl',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['onLight', 'onDark', 'themed'] },
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg', 'xl'] },
	},
} satisfies Meta<typeof CloseButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SobreClaro: Story = {};

export const SobreEscuro: Story = {
	parameters: { appLayout: 'screen' },
	render: (args) => (
		<Surface tone="base" padding="p-6" style={{ maxWidth: 360, margin: 24 }}>
			<CloseButton {...args} tone="onDark" />
		</Surface>
	),
};

export const Flutuante: Story = {
	parameters: { appLayout: 'screen' },
	render: (args) => (
		<Surface tone="secondary" padding="p-8" style={{ position: 'relative', maxWidth: 360, margin: 24 }}>
			<p style={{ margin: 0 }}>O botão fica ancorado no canto superior direito do container.</p>
			<CloseButton {...args} floating tone="themed" />
		</Surface>
	),
};
