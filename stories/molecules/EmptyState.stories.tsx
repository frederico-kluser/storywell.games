import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScrollText } from 'lucide-react';
import { fn } from 'storybook/test';
import { EmptyState } from '../../components/molecules';

/** Estado vazio com acao primaria: usado quando ainda nao ha historias salvas. */
const meta = {
	title: 'Moléculas/EmptyState',
	component: EmptyState,
	tags: ['autodocs'],
	args: {
		title: 'Nenhuma crônica ainda',
		description: 'Crie sua primeira história e ela aparecerá aqui, com o turno em que você parou.',
		actionLabel: 'Criar história',
		onAction: fn(),
	},
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};

export const ComIcone: Story = {
	args: { icon: ScrollText },
};

export const SemAcao: Story = {
	args: { actionLabel: undefined, onAction: undefined },
};

export const ComConteudoExtra: Story = {
	args: {
		actionLabel: undefined,
		onAction: undefined,
		children: <code style={{ fontSize: '0.8em' }}>localStorage: storywell.saves = []</code>,
	},
};
