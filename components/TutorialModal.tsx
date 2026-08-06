/**
 * @fileoverview TutorialModal organism — the quick-start guide.
 *
 * Migrated to the design system: the `bg-black/70` backdrop + hand-rolled dialog
 * (no focus trap, no Escape, `aria-modal` but no accessible name) is now
 * {@link Modal}; the floating close button is {@link CloseButton} via
 * `floating`; the local `QuestionBadge` is {@link Badge} with `circular`; the
 * four feature panels are {@link Surface}; and the inline `12px 12px 0` shadow
 * comes from the retro shadow token.
 *
 * @module components/TutorialModal
 */

import React, { useId } from 'react';
import { Backpack, Compass, Map, MessageSquare, Swords } from 'lucide-react';
import { ThemeColors } from '../types';
import { ICON_SIZE_CLASS, RADIUS } from '../constants/tokens';
import { Badge, CloseButton, Heading, Surface, Text } from './atoms';
import { Modal, ModalBody } from './molecules';

interface TutorialModalProps {
	isOpen: boolean;
	onClose: () => void;
	colors: ThemeColors;
}

const SectionTitle: React.FC<{
	icon: React.ReactNode;
	title: string;
	colors: ThemeColors;
	children?: React.ReactNode;
}> = ({ icon, title, colors, children }) => (
	<div>
		<div className="flex items-center gap-2 mb-2">
			<span
				className="p-1.5 border"
				style={{
					borderColor: colors.border,
					backgroundColor: colors.backgroundSecondary,
					borderRadius: RADIUS.sm,
				}}
			>
				{icon}
			</span>
			<Heading level={3} size="sm" uppercase={false} className="font-bold uppercase tracking-wide">
				{title}
			</Heading>
		</div>
		<Text size="sm" tone="secondary" as="div" className="leading-relaxed">
			{children}
		</Text>
	</div>
);

/** Feature panel of the 2x2 grid at the bottom of the guide. */
const FeatureCard: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({
	icon,
	title,
	children,
}) => (
	<Surface tone="base" padding="p-4" shadow="none" strongBorder={false} radius="sm" className="h-full">
		<div className="flex items-center gap-2 mb-2">
			{icon}
			<Text as="span" size="xs" weight="bold" uppercase>
				{title}
			</Text>
		</div>
		<Text size="sm" tone="secondary">
			{children}
		</Text>
	</Surface>
);

export const TutorialModal: React.FC<TutorialModalProps> = ({ isOpen, onClose, colors }) => {
	const titleId = `tutorial-modal-title-${useId()}`;

	if (!isOpen) return null;

	const sectionIconStyle = { color: colors.text };

	return (
		<Modal
			isOpen={isOpen}
			onClose={onClose}
			size="xl"
			backdrop="darker"
			blur={false}
			radius="md"
			labelledBy={titleId}
			contentClassName="md:max-w-3xl mx-4"
		>
			<CloseButton onClose={onClose} tone="themed" size="md" label="Fechar tutorial" floating className="z-10" />

			<ModalBody padding="p-6" spacing="space-y-6">
				<header>
					<div className="flex items-center gap-2 mb-2">
						<Badge tone="accent" size="lg" circular>
							?
						</Badge>
						<Heading id={titleId} level={2} size="lg" className="tracking-wider">
							Guia Rápido do Storywell
						</Heading>
					</div>
					<Text size="sm" tone="secondary">
						Você é o protagonista e conversa com o universo por texto ou voz. Cada turno traz novas cenas, decisões e
						consequências — este painel explica os símbolos e onde encontrar cada recurso.
					</Text>
				</header>

				<SectionTitle
					icon={<MessageSquare className={ICON_SIZE_CLASS.md} style={sectionIconStyle} aria-hidden="true" />}
					title="Como funciona o turno"
					colors={colors}
				>
					<ul className="list-disc pl-5 space-y-1">
						<li>Leia a carta atual: ela mostra a narração, diálogos e resultados do turno.</li>
						<li>
							Use as opções sugeridas ou descreva sua ação; o Mestre resolve tudo com o motor de física e destino.
						</li>
						<li>
							Cada resposta do jogo vira uma nova página. Avance com os botões ou gestos para acompanhar a história.
						</li>
					</ul>
				</SectionTitle>

				<SectionTitle
					icon={<Compass className={ICON_SIZE_CLASS.md} style={sectionIconStyle} aria-hidden="true" />}
					title="Dicas para explorar"
					colors={colors}
				>
					<ul className="list-disc pl-5 space-y-1">
						<li>Se mencionar portas, escadas ou portais, o cenário muda — repare nas descrições e use o mapa.</li>
						<li>Itens importantes aparecem no inventário; pergunte aos NPCs sobre rumores para desbloquear missões.</li>
						<li>
							O Fate (dado do destino) pode virar a situação para o bem ou para o mal — arrisque quando o ganho valer a
							pena.
						</li>
					</ul>
				</SectionTitle>

				<div className="grid gap-4 md:grid-cols-2">
					<FeatureCard icon={<Map className={ICON_SIZE_CLASS.md} aria-hidden="true" />} title="Mapa">
						Clique no botão <strong>Mapa</strong> ou no tabuleiro da carta para ver a posição de cada personagem. Quando
						o ícone piscar, significa que há atualizações não vistas.
					</FeatureCard>
					<FeatureCard icon={<Swords className={ICON_SIZE_CLASS.md} aria-hidden="true" />} title="Ações">
						Abra o painel de ações para ver sugestões com risco/recompensa ou digite seu próprio plano. Cada opção
						mostra o que pode dar <em>bom</em> ou <em>ruim</em> no turno.
					</FeatureCard>
					<FeatureCard icon={<Backpack className={ICON_SIZE_CLASS.md} aria-hidden="true" />} title="Inventário">
						Use o botão de mochila para abrir a ficha do personagem, conferir atributos, itens e relacionamentos.
					</FeatureCard>
					<FeatureCard
						icon={
							<Badge tone="accent" size="md" circular>
								?
							</Badge>
						}
						title="Ajuda"
					>
						Este mesmo ícone de interrogação fica ao lado do botão de mapa. Clique quando quiser rever este guia.
					</FeatureCard>
				</div>

				<Text as="div" size="xs" tone="secondary" className="uppercase tracking-wider text-center">
					Boa aventura! Faça perguntas, experimente ações malucas e deixe a história reagir a você.
				</Text>
			</ModalBody>
		</Modal>
	);
};
