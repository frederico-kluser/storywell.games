import type { Meta, StoryObj } from '@storybook/react-vite';
import { Text } from '../../components/atoms';
import { longNarration } from '../fixtures';

/** Texto com tom, tamanho, peso e variantes mono/maiusculas. */
const meta = {
	title: 'Átomos/Text',
	component: Text,
	tags: ['autodocs'],
	args: {
		children: 'O rio devolve o que a maré leva.',
		tone: 'primary',
		size: 'md',
		weight: 'normal',
		as: 'p',
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['primary', 'secondary', 'accent', 'success', 'warning', 'danger'] },
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg'] },
		weight: { control: 'inline-radio', options: ['normal', 'bold', 'black'] },
		as: { control: 'inline-radio', options: ['p', 'span', 'div', 'label', 'small', 'strong'] },
	},
} satisfies Meta<typeof Text>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Tons: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
			{(['primary', 'secondary', 'accent', 'success', 'warning', 'danger'] as const).map((tone) => (
				<Text key={tone} {...args} tone={tone}>
					tone: {tone}
				</Text>
			))}
		</div>
	),
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
			{(['xs', 'sm', 'md', 'lg'] as const).map((size) => (
				<Text key={size} {...args} size={size}>
					size: {size}
				</Text>
			))}
		</div>
	),
};

export const MaeusculasRetro: Story = {
	name: 'Maiúsculas (estilo retro)',
	args: { uppercase: true, weight: 'bold', tone: 'accent' },
};

export const Mono: Story = {
	args: { mono: true, children: 'sk-or-v1-…9f2c', size: 'sm' },
};

export const ParagrafoLongo: Story = {
	args: { children: longNarration, style: { maxWidth: 520 } },
};
