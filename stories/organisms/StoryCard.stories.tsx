import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { StoryCard, type StoryCardProps } from '../../components/StoryCard';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DEFAULT_THEME_COLORS } from '../../types';
import { dialogue, narration, playerLine, portrait, sceneBackdrop, t } from '../fixtures';

/**
 * `StoryCard` recebe `colors` por prop (o app ja le o tema da historia no
 * save). Para a toolbar de tema funcionar na story, o wrapper le o provider e
 * passa a paleta ativa — sem isso o card ficaria sempre na paleta padrao.
 */
const ThemedStoryCard = (args: Omit<StoryCardProps, 'colors'>) => {
	const { colors } = useThemeColors();
	return <StoryCard {...args} colors={colors} />;
};

/**
 * Card narrativo com typewriter, navegacao entre cartas, audio (TTS) e mapa.
 * As stories usam `skipAnimation` para o texto aparecer inteiro de imediato.
 */
const meta = {
	title: 'Organismos/StoryCard',
	component: StoryCard,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		message: narration(),
		// Placeholder: o render abaixo troca pela paleta ATIVA do provider, para a
		// toolbar de tema valer tambem no card. O control fica desligado.
		colors: DEFAULT_THEME_COLORS,
		isPlayer: false,
		senderName: 'Mestre',
		avatarBase64: portrait('M', '#57534e', '#fafaf9'),
		locationBackgroundImage: sceneBackdrop(),
		skipAnimation: true,
		currentIndex: 2,
		totalCards: 6,
		onPrevious: fn(),
		onNext: fn(),
		canGoPrevious: true,
		canGoNext: true,
		isActive: true,
		t,
		language: 'en',
		selectedVoice: 'onyx',
		useTone: true,
	},
	argTypes: {
		colors: { control: false, table: { disable: true } },
	},
	render: (args) => (
		// O card ocupa `h-full` e posiciona as faces em `absolute`: sem uma altura
		// explicita ele colapsa. No app quem da a altura e o layout da tela cheia;
		// aqui a story faz esse papel.
		<div style={{ width: '100%', maxWidth: 860, height: 700 }}>
			<ThemedStoryCard {...args} />
		</div>
	),
} satisfies Meta<typeof StoryCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Narracao: Story = {};

export const Dialogo: Story = {
	args: {
		message: dialogue(),
		senderName: 'Mestre Vahl',
		avatarBase64: portrait('V', '#0f766e', '#ecfdf5'),
	},
};

export const Jogador: Story = {
	args: {
		message: playerLine(),
		isPlayer: true,
		senderName: 'Íris',
		avatarBase64: portrait('Í', '#7c3aed', '#f5f3ff'),
	},
};

export const PrimeiraCarta: Story = {
	args: { currentIndex: 0, canGoPrevious: false },
};

export const UltimaCarta: Story = {
	args: { currentIndex: 5, canGoNext: false },
};

export const SemRetrato: Story = {
	args: { avatarBase64: undefined, avatarUrl: undefined },
};

export const ComMapa: Story = {
	args: { hasUnviewedGridChanges: true, onMapViewed: fn(), currentLocationName: 'Ponte de Cinzas' },
};
