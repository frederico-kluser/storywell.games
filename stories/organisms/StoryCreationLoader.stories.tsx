import type { Meta, StoryObj } from '@storybook/react-vite';
import { StoryCreationLoader } from '../../components/StoryCreationLoader/StoryCreationLoader';

/** Tela cheia de criacao de historia, uma fase por vez. */
const meta = {
	title: 'Organismos/StoryCreationLoader',
	component: StoryCreationLoader,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		phase: 'initializing',
		language: 'en',
	},
	argTypes: {
		phase: {
			control: 'inline-radio',
			options: ['initializing', 'colors', 'world', 'characters', 'avatar', 'finalizing'],
		},
	},
} satisfies Meta<typeof StoryCreationLoader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Inicializando: Story = {};

export const Cores: Story = { args: { phase: 'colors' } };

export const Mundo: Story = { args: { phase: 'world' } };

export const Personagens: Story = { args: { phase: 'characters' } };

export const Retratos: Story = { args: { phase: 'avatar' } };

export const Finalizando: Story = { args: { phase: 'finalizing' } };
