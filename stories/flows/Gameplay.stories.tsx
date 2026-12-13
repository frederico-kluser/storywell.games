import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Map, Settings } from 'lucide-react';
import { fn } from 'storybook/test';
import { ActionInput } from '../../components/ActionInput';
import { GridMap } from '../../components/GridMap';
import { StoryCard } from '../../components/StoryCard';
import { Badge, IconButton, Text } from '../../components/atoms';
import { useThemeColors } from '../../hooks/useThemeColors';
import { dialogue, gameState, gridHistory, narration, portrait, sceneBackdrop, t, tPt } from '../fixtures';

/**
 * A tela de jogo montada com componentes reais: cabecalho, card narrativo e
 * barra de acao. E o "de ponta a ponta" do catalogo — se um deles muda de
 * tamanho ou de contraste, quebra aqui primeiro.
 *
 * O `GameState` da barra de acao vai SEM mensagens de proposito: e o que impede
 * a story de chamar `generateActionOptions` na OpenRouter. O card mostra a
 * narracao vinda da fixture, entao a composicao continua legivel.
 */
interface GameplayProps {
	/** Fase do turno: desabilita a barra de acao como no app. */
	processing?: boolean;
	/** Mostra o mapa ao lado do card (layout de duas colunas). */
	showMap?: boolean;
	/** Jogador no idioma portugues. */
	portuguese?: boolean;
}

const GameplayScreen = ({ processing = false, showMap = false, portuguese = false }: GameplayProps) => {
	const { colors } = useThemeColors();
	const [value, setValue] = useState('');
	const [collapsed, setCollapsed] = useState(false);
	const stats = gameState();
	const player = stats.characters['player-1'];
	const labels = portuguese
		? { title: 'A Ponte de Cinzas', turn: 'turno', narrator: 'Mestre', input: 'O que você faz?' }
		: { title: 'A Ponte de Cinzas', turn: 'turn', narrator: 'Game Master', input: 'What do you do?' };

	return (
		<div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
			<header
				style={{
					display: 'flex',
					alignItems: 'center',
					gap: 12,
					padding: '12px 20px',
					borderBottom: '2px solid var(--theme-border-strong)',
					background: 'var(--theme-bg-secondary)',
				}}
			>
				<Text as="strong" size="lg" uppercase>
					{labels.title}
				</Text>
				<Badge tone="accent">
					{labels.turn} {stats.turnCount}
				</Badge>
				<Text tone="secondary" size="sm" style={{ marginLeft: 'auto' }}>
					{player.name} · {player.stats.hp}/{player.stats.maxHp} HP · {player.stats.gold} ouro
				</Text>
				<IconButton icon={Map} label="Abrir mapa" variant="ghost" size="lg" onClick={fn()} />
				<IconButton icon={Settings} label="Ajustes" variant="ghost" size="lg" onClick={fn()} />
			</header>

			<main
				style={{
					flex: 1,
					width: '100%',
					maxWidth: showMap ? 1180 : 820,
					margin: '0 auto',
					padding: 24,
					display: 'grid',
					gridTemplateColumns: showMap ? 'minmax(0, 1fr) 360px' : 'minmax(0, 1fr)',
					gap: 24,
					alignItems: 'start',
				}}
			>
				<div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
					<div style={{ height: 620 }}>
						<StoryCard
							message={narration()}
							isPlayer={false}
							senderName={labels.narrator}
							avatarBase64={portrait('M', '#57534e', '#fafaf9')}
							locationBackgroundImage={sceneBackdrop()}
							skipAnimation
							colors={colors}
							currentIndex={2}
							totalCards={6}
							onPrevious={fn()}
							onNext={fn()}
							canGoPrevious
							canGoNext
							isActive
							t={portuguese ? tPt : t}
							language={portuguese ? 'pt' : 'en'}
							selectedVoice="onyx"
							useTone
							gridSnapshots={gridHistory()}
							currentLocationName="Ponte de Cinzas"
							characterAvatars={{
								'player-1': portrait('Í', '#7c3aed', '#f5f3ff'),
								'npc-1': portrait('V', '#0f766e', '#ecfdf5'),
							}}
							showNextPulse
							newCardsCount={2}
						/>
					</div>

					<ActionInput
						language={portuguese ? 'pt' : 'en'}
						activeStory={gameState({ messages: [] })}
						inputValue={value}
						setInputValue={setValue}
						isProcessing={processing}
						onSendMessage={async () => {}}
						onVoiceTranscription={() => {}}
						t={portuguese ? tPt : t}
						isCollapsed={collapsed}
						setIsCollapsed={setCollapsed}
					/>
				</div>

				{showMap && (
					<div style={{ height: 420 }}>
						<GridMap
							gridSnapshots={gridHistory()}
							currentMessageNumber={3}
							colors={colors}
							isFlipped
							onToggleFlip={fn()}
							locationName="Ponte de Cinzas"
							locationBackgroundImage={sceneBackdrop()}
							characterAvatars={{
								'player-1': portrait('Í', '#7c3aed', '#f5f3ff'),
								'npc-1': portrait('V', '#0f766e', '#ecfdf5'),
							}}
							t={t}
						/>
					</div>
				)}
			</main>

			<footer
				style={{
					padding: '10px 20px',
					borderTop: '2px solid var(--theme-border)',
					color: 'var(--theme-text-secondary)',
					fontSize: 13,
				}}
			>
				<Text tone="secondary" size="xs" as="span">
					Última fala: “{dialogue().text}”
				</Text>
			</footer>
		</div>
	);
};

const meta = {
	title: 'Fluxos/Gameplay',
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		processing: false,
		showMap: false,
		portuguese: false,
	},
	argTypes: {
		processing: { control: 'boolean' },
		showMap: { control: 'boolean' },
		portuguese: { control: 'boolean' },
	},
	render: (args) => <GameplayScreen {...args} />,
} satisfies Meta<GameplayProps>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TurnoCompleto: Story = {};

export const ComMapa: Story = {
	args: { showMap: true },
};

export const Processando: Story = {
	args: { processing: true },
};

export const EmPortugues: Story = {
	args: { portuguese: true },
};
