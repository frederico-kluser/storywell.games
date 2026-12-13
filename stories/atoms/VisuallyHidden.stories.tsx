import type { Meta, StoryObj } from '@storybook/react-vite';
import { VisuallyHidden } from '../../components/atoms';

/**
 * Conteudo apenas para tecnologia assistiva. Na story, o texto continua na
 * arvore de acessibilidade (visivel na aba Accessibility) mas nao na tela.
 */
const meta = {
	title: 'Átomos/VisuallyHidden',
	component: VisuallyHidden,
	tags: ['autodocs'],
	args: {
		children: '3 novas cartas disponíveis',
		as: 'span',
	},
	argTypes: {
		as: { control: 'inline-radio', options: ['span', 'div', 'p', 'label'] },
	},
} satisfies Meta<typeof VisuallyHidden>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {
	render: (args) => (
		<div>
			<span aria-hidden="true">🔔</span>
			<VisuallyHidden {...args} />
		</div>
	),
};

export const ComoRotulo: Story = {
	args: { as: 'label', htmlFor: 'campo-demo', children: 'Nome do personagem' },
	render: (args) => (
		<div>
			<VisuallyHidden {...args} />
			<input id="campo-demo" placeholder="Sem rótulo visível" />
		</div>
	),
};
