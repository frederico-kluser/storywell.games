import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { FateToast } from '../../components/FateToast';

/**
 * Selo de destino critico. So dois graus abrem o toast (`critical_success` e
 * `critical_failure`); o texto do hint vem da jogada ja resolvida pelo motor.
 */
const meta = {
	title: 'Organismos/FateToast',
	component: FateToast,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		degree: 'critical_success',
		hint: 'A maré revela o fundo do rio — e algo antigo dormindo nele.',
		onClose: fn(),
		labels: { fateGood: 'Destino favorável', fateBad: 'Destino cruel' },
	},
	argTypes: {
		degree: { control: 'inline-radio', options: ['critical_success', 'critical_failure'] },
	},
} satisfies Meta<typeof FateToast>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SucessoCritico: Story = {};

export const FalhaCritica: Story = {
	args: {
		degree: 'critical_failure',
		hint: 'A corda arrebenta a três metros da margem.',
	},
};

export const SemDica: Story = {
	args: { hint: undefined },
};
