import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { ErrorModal } from '../../components/ErrorModal';

/**
 * Erros de credencial/rede. Cada `errorType` tem titulo e corpo proprios; o
 * `errorMessage` cru aparece como detalhe tecnico.
 */
const meta = {
	title: 'Telas/ErrorModal',
	component: ErrorModal,
	tags: ['autodocs'],
	parameters: { appLayout: 'screen' },
	args: {
		isOpen: true,
		onClose: fn(),
		errorType: 'generic',
		language: 'en',
	},
	argTypes: {
		errorType: {
			control: 'inline-radio',
			options: ['insufficient_quota', 'invalid_key', 'rate_limit', 'network', 'generic'],
		},
	},
} satisfies Meta<typeof ErrorModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Generico: Story = {};

export const ChaveInvalida: Story = { args: { errorType: 'invalid_key' } };

export const SemSaldo: Story = { args: { errorType: 'insufficient_quota' } };

export const LimiteDeTaxa: Story = { args: { errorType: 'rate_limit' } };

export const Rede: Story = { args: { errorType: 'network' } };

export const ComDetalhe: Story = {
	args: { errorMessage: 'HTTP 401: No auth credentials found' },
};

export const EmPortugues: Story = {
	args: { language: 'pt', errorType: 'invalid_key' },
};
