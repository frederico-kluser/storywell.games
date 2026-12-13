import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { GridMap } from '../../components/GridMap';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../types';
import { gridHistory, gridSnapshot, portrait, sceneBackdrop, t } from '../fixtures';

/** O mapa recebe `colors` por prop; o wrapper aplica a paleta da toolbar. */
const ThemedGridMap = (args: Omit<ComponentProps<typeof GridMap>, 'colors'>) => {
	const { colors } = useThemeColors();
	return <GridMap {...args} colors={colors} />;
};

/** Mapa 10x10 da cena, com personagens, elementos e historico por turno. */
const meta = {
	title: 'Organismos/GridMap',
	component: GridMap,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		gridSnapshots: gridHistory(),
		currentMessageNumber: 3,
		// Placeholder: o render troca pela paleta ativa da toolbar.
		colors: DEFAULT_THEME_COLORS,
		isFlipped: true,
		onToggleFlip: fn(),
		locationName: 'Ponte de Cinzas',
		locationBackgroundImage: sceneBackdrop(),
		characterAvatars: {
			'player-1': portrait('Í', '#7c3aed', '#f5f3ff'),
			'npc-1': portrait('V', '#0f766e', '#ecfdf5'),
		},
		t,
	},
	argTypes: {
		colors: { control: false, table: { disable: true } },
	},
	render: (args) => (
		// O mapa tambem mede o pai (`h-full`); a story fixa o tamanho que a tela
		// de jogo da ao painel do mapa.
		<div style={{ width: 560, height: 620 }}>
			<ThemedGridMap {...args} />
		</div>
	),
} satisfies Meta<typeof GridMap>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Aberto: Story = {};

export const Oculto: Story = {
	args: { isFlipped: false },
	parameters: {
		docs: {
			description: {
				story:
					'Com `isFlipped: false` o componente mostra o VERSO do cartão 3D, que é vazio de propósito: no app o mapa só aparece quando o jogador o vira, sobre o card narrativo.',
			},
		},
	},
};

export const SnapshotAtual: Story = {
	args: { currentMessageNumber: 5 },
};

export const SemImagens: Story = {
	args: { characterAvatars: undefined, locationBackgroundImage: undefined },
};

export const SemDados: Story = {
	args: { gridSnapshots: [gridSnapshot({ characterPositions: [], elements: [] })] },
};
