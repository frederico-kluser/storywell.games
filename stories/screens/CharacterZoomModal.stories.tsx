import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { CharacterZoomModal } from '../../components/CharacterZoomModal';
import { portrait } from '../fixtures';

/** Retrato em tamanho grande, aberto ao tocar no avatar do card. */
const meta = {
	title: 'Telas/CharacterZoomModal',
	component: CharacterZoomModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		imageSrc: portrait('Í', '#7c3aed', '#f5f3ff'),
		characterName: 'Íris, a Andarilha',
	},
} satisfies Meta<typeof CharacterZoomModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Aberto: Story = {};

export const SemImagem: Story = {
	args: { imageSrc: null, characterName: 'Mestre Vahl' },
};

export const Fechado: Story = {
	args: { isOpen: false },
};
