import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { NarrativeStyleModal } from '../../components/NarrativeStyleModal';
import { t } from '../fixtures';

/**
 * Escolha do estilo narrativo: automatico (por genero) ou refinado por um
 * questionario que a IA conduz. Nada e enviado ao servidor na abertura.
 */
const meta = {
	title: 'Telas/NarrativeStyleModal',
	component: NarrativeStyleModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		currentMode: 'auto',
		genre: 'dark_fantasy',
		universeName: 'Vale de Meridian',
		onSave: fn(),
		t,
		language: 'en',
	},
	argTypes: {
		currentMode: { control: 'inline-radio', options: ['auto', 'custom'] },
	},
} satisfies Meta<typeof NarrativeStyleModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Automatico: Story = {};

export const Personalizado: Story = {
	args: {
		currentMode: 'custom',
		currentStyle: 'Prosa seca, frases curtas, sem adjetivos. O medo vem do que não é dito.',
	},
};

export const SemGenero: Story = {
	args: { genre: undefined },
};

export const Fechado: Story = {
	args: { isOpen: false },
};
