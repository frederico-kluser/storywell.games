import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ActionInput } from '../../components/ActionInput';
import { translations } from '../../i18n/locales';
import { gameState, t } from '../fixtures';

/**
 * Barra de acao do turno. As opcoes vem de `generateActionOptions` (rede), por
 * isso a historia usa um `GameState` SEM mensagens: o componente nao dispara
 * fetch ao montar e a story fica deterministica. Os estados de opcao carregada
 * exigem a API de verdade e ficam documentados na pagina do componente.
 */
const ActionInputDemo = (args: ComponentProps<typeof ActionInput>) => {
	const [value, setValue] = useState(args.inputValue);
	const [collapsed, setCollapsed] = useState(args.isCollapsed);

	return (
		<ActionInput
			{...args}
			inputValue={value}
			setInputValue={setValue}
			isCollapsed={collapsed}
			setIsCollapsed={setCollapsed}
		/>
	);
};

const meta = {
	title: 'Organismos/ActionInput',
	component: ActionInput,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		language: 'en',
		activeStory: gameState({ messages: [] }),
		inputValue: '',
		setInputValue: fn(),
		isProcessing: false,
		isUpdatingContext: false,
		onSendMessage: fn(),
		onVoiceTranscription: fn(),
		t,
		isCollapsed: false,
		setIsCollapsed: fn(),
	},
	render: (args) => (
		<div style={{ maxWidth: 720, padding: 24 }}>
			<ActionInputDemo {...args} />
		</div>
	),
} satisfies Meta<typeof ActionInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = {};

export const Processando: Story = {
	args: { isProcessing: true },
};

export const AtualizandoContexto: Story = {
	args: { isUpdatingContext: true },
};

export const Colapsado: Story = {
	args: { isCollapsed: true },
};

export const EmPortugues: Story = {
	args: { language: 'pt', t: translations.pt },
};
