import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input } from '../../components/atoms';
import { FormField } from '../../components/molecules';

/**
 * Rotulo + controle + hint + erro, com os ids ligados. `children` pode ser um
 * render prop para receber o `id`/`aria-describedby` gerados.
 */
const meta = {
	title: 'Moléculas/FormField',
	component: FormField,
	tags: ['autodocs'],
	args: {
		label: 'Chave da OpenRouter',
		hint: 'Uma chave cobre texto, imagem e voz.',
		required: true,
		children: () => null,
	},
} satisfies Meta<typeof FormField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComRenderProp: Story = {
	render: (args) => (
		<div style={{ width: 360 }}>
			<FormField {...args}>
				{({ id, describedBy, invalid }) => (
					<Input id={id} aria-describedby={describedBy} invalid={invalid} placeholder="sk-or-v1-…" />
				)}
			</FormField>
		</div>
	),
};

export const ComErro: Story = {
	args: { error: 'A chave precisa começar com sk-or-v1-.' },
	render: (args) => (
		<div style={{ width: 360 }}>
			<FormField {...args}>
				{({ id, describedBy, invalid }) => (
					<Input id={id} aria-describedby={describedBy} invalid={invalid} defaultValue="sk-123" />
				)}
			</FormField>
		</div>
	),
};

export const RotuloOculto: Story = {
	args: { hideLabel: true, hint: undefined, required: false },
	render: (args) => (
		<div style={{ width: 360 }}>
			<FormField {...args}>
				{({ id, describedBy, invalid }) => (
					<Input
						id={id}
						aria-describedby={describedBy}
						invalid={invalid}
						placeholder="Campo com rótulo só para leitores de tela"
					/>
				)}
			</FormField>
		</div>
	),
};
