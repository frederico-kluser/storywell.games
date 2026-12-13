import type { Meta, StoryObj } from '@storybook/react-vite';
import { Divider } from '../../components/atoms';

/** Separador horizontal/vertical com espessura, forca e rotulo opcional. */
const meta = {
	title: 'Átomos/Divider',
	component: Divider,
	tags: ['autodocs'],
	args: {
		orientation: 'horizontal',
		thickness: 2,
		strong: false,
	},
	argTypes: {
		orientation: { control: 'inline-radio', options: ['horizontal', 'vertical'] },
		thickness: { control: { type: 'number', min: 1, max: 8, step: 1 } },
	},
} satisfies Meta<typeof Divider>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {};

export const ComRotulo: Story = {
	args: { label: 'Turno 7' },
};

export const Forte: Story = {
	args: { strong: true, label: 'Fim da cena' },
};

export const Vertical: Story = {
	args: { orientation: 'vertical', thickness: 2 },
	render: (args) => (
		<div style={{ display: 'flex', gap: 16, alignItems: 'center', height: 80 }}>
			<span>Antes</span>
			<Divider {...args} />
			<span>Depois</span>
		</div>
	),
};
