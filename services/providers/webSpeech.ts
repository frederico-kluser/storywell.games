/**
 * @fileoverview Web Speech API — voz nativa do browser, sem chave e sem custo.
 * @module services/providers/webSpeech
 *
 * É o fallback de voz quando o jogador não configurou chave do OpenRouter.
 *
 * ## Limitação que o chamador PRECISA conhecer
 * A Web Speech API **fala, mas não entrega bytes**: `speechSynthesis` toca o áudio
 * direto na saída do sistema e não expõe o buffer. Como o contrato
 * `SpeechResponse` pede `audioBase64`, este provedor devolve `audioBase64: ''` e
 * `mimeType: WEB_SPEECH_MIME`, sinalizando "já toquei; não há nada para guardar".
 * Use `isInlineSynthesis(response)` antes de tentar persistir ou reproduzir o
 * resultado — chamar `playMP3Audio('')` tocaria silêncio.
 *
 * Do mesmo modo, `SpeechRecognition` transcreve o MICROFONE AO VIVO e não aceita
 * um `Blob`. Portanto `transcribe()` falha com `unsupported` (mensagem explícita,
 * nunca um erro obscuro) e quem quiser ditado deve usar `transcribeFromMicrophone`.
 *
 * Em ambiente sem `window` (jsdom sem stubs, Node no harness), todas as operações
 * reportam `unsupported` em vez de estourar `ReferenceError`.
 */

import { ProviderError } from './contracts';
import type {
	ProviderId,
	SpeechProvider,
	SpeechRequest,
	SpeechResponse,
	TranscriptionProvider,
	TranscriptionRequest,
	TranscriptionResponse,
} from './contracts';

const PROVIDER: ProviderId = 'web-speech';

/** Marca a resposta cujo áudio já foi tocado e não tem bytes associados. */
export const WEB_SPEECH_MIME = 'audio/x-web-speech';

/** `true` quando o resultado foi falado na hora e `audioBase64` está vazio de propósito. */
export const isInlineSynthesis = (response: SpeechResponse): boolean =>
	response.mimeType === WEB_SPEECH_MIME;

const unsupported = (message: string): ProviderError =>
	new ProviderError({ kind: 'unsupported', message: `[web-speech] ${message}`, provider: PROVIDER, retryable: false });

interface RecognitionLike {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	start: () => void;
	stop: () => void;
	onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
	onerror: ((event: { error?: string }) => void) | null;
	onend: (() => void) | null;
}

type RecognitionConstructor = new () => RecognitionLike;

const getWindow = (): (Window & typeof globalThis) | null =>
	typeof window === 'undefined' ? null : window;

export const isSpeechSynthesisSupported = (): boolean => {
	const view = getWindow();
	return Boolean(view && typeof view.speechSynthesis !== 'undefined' && view.speechSynthesis);
};

const getRecognitionConstructor = (): RecognitionConstructor | null => {
	const view = getWindow() as (Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }) | null;
	if (!view) {
		return null;
	}
	const ctor = view.SpeechRecognition ?? view.webkitSpeechRecognition;
	return typeof ctor === 'function' ? (ctor as RecognitionConstructor) : null;
};

export const isSpeechRecognitionSupported = (): boolean => getRecognitionConstructor() !== null;

export const createWebSpeechProvider = (): SpeechProvider & TranscriptionProvider => {
	/**
	 * Fala o texto e resolve quando a fala termina.
	 * Devolve `audioBase64: ''` — ver a nota de limitação no topo do módulo.
	 */
	const synthesizeSpeech = async (request: SpeechRequest): Promise<SpeechResponse> => {
		if (!isSpeechSynthesisSupported()) {
			throw unsupported('speechSynthesis indisponível neste ambiente');
		}

		const view = getWindow() as Window & typeof globalThis;
		const synth = view.speechSynthesis;

		await new Promise<void>((resolve, reject) => {
			try {
				const utterance = new view.SpeechSynthesisUtterance(request.text);
				if (request.language) {
					utterance.lang = request.language;
				}

				const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
				const chosen = voices.find((voice) => voice.name === request.voice || voice.voiceURI === request.voice);
				if (chosen) {
					utterance.voice = chosen;
				}

				utterance.onend = () => resolve();
				utterance.onerror = (event) => reject(unsupported(`falha ao sintetizar: ${event.error ?? 'desconhecido'}`));

				synth.speak(utterance);
			} catch (error) {
				reject(error instanceof ProviderError ? error : unsupported(String(error)));
			}
		});

		return {
			audioBase64: '',
			mimeType: WEB_SPEECH_MIME,
			model: 'web-speech',
			provider: PROVIDER,
		};
	};

	const listVoices = (): readonly string[] => {
		if (!isSpeechSynthesisSupported()) {
			return [];
		}
		const synth = (getWindow() as Window & typeof globalThis).speechSynthesis;
		if (typeof synth.getVoices !== 'function') {
			return [];
		}
		return synth.getVoices().map((voice) => voice.name);
	};

	/** A Web Speech API não transcreve arquivos. Falha explicitamente. */
	const transcribe = async (_request: TranscriptionRequest): Promise<TranscriptionResponse> => {
		throw unsupported(
			'SpeechRecognition só transcreve o microfone ao vivo, não um Blob — configure a chave do OpenRouter para transcrever áudio gravado',
		);
	};

	return { id: PROVIDER, synthesizeSpeech, listVoices, transcribe };
};

/**
 * Ditado ao vivo pelo microfone — o único modo de reconhecimento que a Web Speech
 * API realmente oferece. Resolve com o texto final reconhecido.
 */
export const transcribeFromMicrophone = (language = 'pt-BR'): Promise<string> => {
	const Recognition = getRecognitionConstructor();
	if (!Recognition) {
		return Promise.reject(unsupported('SpeechRecognition indisponível neste ambiente'));
	}

	return new Promise<string>((resolve, reject) => {
		const recognition = new Recognition();
		recognition.lang = language;
		recognition.continuous = false;
		recognition.interimResults = false;

		let transcript = '';

		recognition.onresult = (event) => {
			const first = event.results?.[0]?.[0];
			if (first?.transcript) {
				transcript = first.transcript;
			}
		};
		recognition.onerror = (event) => reject(unsupported(`reconhecimento falhou: ${event.error ?? 'desconhecido'}`));
		recognition.onend = () => resolve(transcript);

		recognition.start();
	});
};

/** Instância padrão usada pelo roteador. */
export const webSpeechProvider = createWebSpeechProvider();
