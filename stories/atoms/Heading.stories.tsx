import type { Meta, StoryObj } from '@storybook/react-vite';
import { BookOpen } from 'lucide-react';
import { Heading } from '../../components/atoms';

/** Titulo semantico (h1…h6) com tamanho visual independente do nivel. */
const meta = {
	title: 'Átomos/Heading',
	component: Heading,
	tags: ['autodocs'],
	args: {
		children: 'A Ponte de Cinzas',
		level: 2,
		size: 'md',
		uppercase: true,
	},
	argTypes: {
		level: { control: 'inline-radio', options: [1, 2, 3, 4, 5, 6] },
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg', 'xl'] },
	},
} satisfies Meta<typeof Heading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const Niveis: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
			{([1, 2, 3, 4, 5, 6] as const).map((level) => (
				<Heading key={level} {...args} level={level} size="sm">
					H{level} — {args.children}
				</Heading>
			))}
		</div>
	),
};

export const Tamanhos: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
			{(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((size) => (
				<Heading key={size} {...args} size={size}>
					{size}
				</Heading>
			))}
		</div>
	),
};

export const ComIcone: Story = {
	args: { icon: BookOpen, level: 1, size: 'xl', children: 'Crônicas do Vale' },
};

export const SemMaiusculas: Story = {
	args: { uppercase: false, size: 'lg', children: 'Uma noite no atracadouro' },
};
