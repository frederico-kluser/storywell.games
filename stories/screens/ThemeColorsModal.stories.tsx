import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ThemeColorsModal } from '../../components/ThemeColorsModal';

/** Ajuste do tema gerado: regerar cores/fonte, tamanho e consideracoes para a IA. */
const meta = {
	title: 'Telas/ThemeColorsModal',
	component: ThemeColorsModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		onRegenerateColors: fn(),
		onRegenerateFont: fn(),
		onFontSizeChange: fn(),
		isGeneratingColors: false,
		isGeneratingFont: false,
		language: 'en',
	},
} satisfies Meta<typeof ThemeColorsModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const GerandoCores: Story = {
	args: { isGeneratingColors: true },
};

export const GerandoFonte: Story = {
	args: { isGeneratingFont: true },
};

export const EmPortugues: Story = {
	args: { language: 'pt' },
};
