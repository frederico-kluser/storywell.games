import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TutorialModal } from '../../components/TutorialModal';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../types';

/** O tutorial recebe `colors` por prop; o wrapper aplica a paleta da toolbar. */
const ThemedTutorialModal = (args: Omit<ComponentProps<typeof TutorialModal>, 'colors'>) => {
	const { colors } = useThemeColors();
	return <TutorialModal {...args} colors={colors} />;
};

/** Tutorial de mecânicas: acao, destino, relogios e mapa. */
const meta = {
	title: 'Telas/TutorialModal',
	component: TutorialModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		// Placeholder: o render troca pela paleta ativa da toolbar.
		colors: DEFAULT_THEME_COLORS,
	},
	argTypes: {
		colors: { control: false, table: { disable: true } },
	},
	render: (args) => <ThemedTutorialModal {...args} />,
} satisfies Meta<typeof TutorialModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Aberto: Story = {};

export const Fechado: Story = {
	args: { isOpen: false },
};
