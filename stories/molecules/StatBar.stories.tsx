import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heart, Sparkles } from 'lucide-react';
import { StatBar } from '../../components/molecules';

/**
 * Barra de atributo com tom derivado do preenchimento: perigo abaixo de 25%,
 * alerta abaixo de 50%, sucesso acima. O tom explicito vence a derivacao.
 */
const meta = {
	title: 'Moléculas/StatBar',
	component: StatBar,
	tags: ['autodocs'],
	args: {
		label: 'HP',
		value: 82,
		max: 100,
		showNumbers: true,
	},
	argTypes: {
		tone: { control: 'inline-radio', options: ['accent', 'success', 'warning', 'danger'] },
	},
} satisfies Meta<typeof StatBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = { args: { icon: Heart } };

export const TonsDerivados: Story = {
	render: (args) => (
		<div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: 320 }}>
			<StatBar {...args} value={18} label="HP (perigo)" />
			<StatBar {...args} value={42} label="HP (alerta)" />
			<StatBar {...args} value={82} label="HP (saudável)" />
		</div>
	),
};

export const TomExplicito: Story = {
	args: { tone: 'accent', value: 30, icon: Sparkles, label: 'Mana' },
};

export const ComUnidade: Story = {
	args: { unit: '%', value: 55 },
};

export const SemNumeros: Story = {
	args: { showNumbers: false, value: 64 },
};
