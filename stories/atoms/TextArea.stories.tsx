import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { TextArea } from '../../components/atoms';

/** Campo multilinha para descrever universos e customizar estilos narrativos. */
const meta = {
	title: 'Átomos/TextArea',
	component: TextArea,
	tags: ['autodocs'],
	args: {
		placeholder: 'Descreva o universo da sua história…',
		rows: 5,
		inputSize: 'md',
		fullWidth: true,
		elevated: true,
		onChange: fn(),
	},
	argTypes: {
		inputSize: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
		rows: { control: { type: 'number', min: 2, max: 12, step: 1 } },
	},
} satisfies Meta<typeof TextArea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Invalido: Story = {
	args: { invalid: true, defaultValue: 'Texto curto demais.' },
};

export const SemRedimensionar: Story = {
	args: { noResize: true, defaultValue: 'Linha fixa, sem alça de resize.' },
};

export const Desabilitado: Story = {
	args: { disabled: true, defaultValue: 'Somente leitura' },
};

export const SemSombra: Story = {
	args: { elevated: false },
};
