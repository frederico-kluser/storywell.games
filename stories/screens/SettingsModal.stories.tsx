import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { SettingsModal } from '../../components/SettingsModal';
import { t } from '../fixtures';

/** Central de ajustes: voz, estilo, tema, apagar base local e sair da chave. */
const meta = {
	title: 'Telas/SettingsModal',
	component: SettingsModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		onOpenVoiceSettings: fn(),
		onOpenNarrativeStyle: fn(),
		onOpenThemeColors: fn(),
		onDeleteDatabase: fn(),
		onDeleteApiKey: fn(),
		canEditNarrativeStyle: true,
		canEditThemeColors: true,
		t,
	},
} satisfies Meta<typeof SettingsModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Completo: Story = {};

export const SemHistoriaAberta: Story = {
	args: { canEditNarrativeStyle: false, canEditThemeColors: false },
};

export const Fechado: Story = {
	args: { isOpen: false },
};
