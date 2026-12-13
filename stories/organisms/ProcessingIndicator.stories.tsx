import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProcessingIndicator } from '../../components/ProcessingIndicator/ProcessingIndicator';

/** Fase do turno: classificando a acao, gerando a resposta ou atualizando contexto. */
const meta = {
	title: 'Organismos/ProcessingIndicator',
	component: ProcessingIndicator,
	tags: ['autodocs'],
	args: {
		phase: 'classifying',
		language: 'en',
	},
	argTypes: {
		phase: { control: 'inline-radio', options: ['classifying', 'generating', 'updating'] },
	},
} satisfies Meta<typeof ProcessingIndicator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Classificando: Story = {};

export const Gerando: Story = { args: { phase: 'generating' } };

export const AtualizandoContexto: Story = { args: { phase: 'updating' } };

export const EmPortugues: Story = { args: { language: 'pt' } };
