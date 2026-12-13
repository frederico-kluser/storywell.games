import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { StoryCreator } from '../../components/StoryCreator';

/**
 * Fluxo de criacao: descricao do universo, refinamento de estilo e geracao da
 * campanha. As chamadas de IA so acontecem ao enviar — a story mostra o
 * formulario inicial e o estado de criacao.
 */
const meta = {
	title: 'Telas/StoryCreator',
	component: StoryCreator,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		onCreate: fn(),
		isCreating: false,
		onCancel: fn(),
		language: 'en',
	},
} satisfies Meta<typeof StoryCreator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FormularioInicial: Story = {};

export const Criando: Story = {
	args: { isCreating: true },
};

export const EmPortugues: Story = {
	args: { language: 'pt' },
};
