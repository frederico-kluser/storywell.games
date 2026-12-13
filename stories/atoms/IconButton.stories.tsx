import type { Meta, StoryObj } from '@storybook/react-vite';
import { Map, Settings, Volume2 } from 'lucide-react';
import { fn } from 'storybook/test';
import { IconButton } from '../../components/atoms';

/** Controle so de icone — `label` e obrigatorio e vira o nome acessivel. */
const meta = {
	title: 'Átomos/IconButton',
	component: IconButton,
	tags: ['autodocs'],
	args: {
		icon: Settings,
		label: 'Abrir ajustes',
		variant: 'ghost',
		size: 'lg',
		padding: 'md',
		onClick: fn(),
	},
	argTypes: {
		variant: { control: 'inline-radio', options: ['solid', 'outline', 'ghost'] },
		size: { control: 'inline-radio', options: ['xs', 'sm', 'md', 'lg', 'xl'] },
		padding: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
		shadow: { control: 'inline-radio', options: ['none', 'sm', 'md', 'lg'] },
	},
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fantasma: Story = {};

export const Variantes: Story = {
	render: (args) => (
		<div style={{ display: 'flex', gap: 12 }}>
			{(['solid', 'outline', 'ghost'] as const).map((variant) => (
				<IconButton key={variant} {...args} variant={variant} />
			))}
		</div>
	),
};

export const ComSombra: Story = {
	args: { variant: 'solid', shadow: 'sm', icon: Map, label: 'Abrir mapa' },
};

export const Carregando: Story = {
	args: { loading: true, label: 'Gerando áudio' },
};

export const Arredondado: Story = {
	args: { rounded: true, variant: 'solid', icon: Volume2, label: 'Ouvir narração' },
};
