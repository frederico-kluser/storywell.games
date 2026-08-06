import {
	createWebSpeechProvider,
	isInlineSynthesis,
	isSpeechRecognitionSupported,
	isSpeechSynthesisSupported,
	transcribeFromMicrophone,
	WEB_SPEECH_MIME,
} from '../../../services/providers/webSpeech';

const provider = createWebSpeechProvider();

interface StubUtterance {
	text: string;
	lang: string;
	voice: unknown;
	onend: (() => void) | null;
	onerror: ((event: { error?: string }) => void) | null;
}

const installSpeechSynthesis = (options: { fail?: boolean; voices?: string[] } = {}) => {
	class StubUtteranceImpl implements StubUtterance {
		text: string;
		lang = '';
		voice: unknown = null;
		onend: (() => void) | null = null;
		onerror: ((event: { error?: string }) => void) | null = null;

		constructor(text: string) {
			this.text = text;
		}
	}

	const spoken: StubUtterance[] = [];
	const synth = {
		speak: (utterance: StubUtterance) => {
			spoken.push(utterance);
			setTimeout(() => {
				if (options.fail) {
					utterance.onerror?.({ error: 'synthesis-failed' });
				} else {
					utterance.onend?.();
				}
			}, 0);
		},
		getVoices: () => (options.voices ?? ['Luciana', 'Daniel']).map((name) => ({ name, voiceURI: name })),
	};

	Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true, writable: true });
	Object.defineProperty(window, 'SpeechSynthesisUtterance', {
		value: StubUtteranceImpl,
		configurable: true,
		writable: true,
	});

	return { spoken };
};

const removeSpeechSynthesis = () => {
	Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'speechSynthesis');
	Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'SpeechSynthesisUtterance');
};

describe('services/providers/webSpeech', () => {
	afterEach(() => {
		removeSpeechSynthesis();
		Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'SpeechRecognition');
		Reflect.deleteProperty(window as unknown as Record<string, unknown>, 'webkitSpeechRecognition');
	});

	describe('detecção de suporte', () => {
		it('reporta ausência quando o ambiente não tem speechSynthesis', () => {
			expect(isSpeechSynthesisSupported()).toBe(false);
		});

		it('reporta presença quando o browser oferece a API', () => {
			installSpeechSynthesis();
			expect(isSpeechSynthesisSupported()).toBe(true);
		});

		it('reporta ausência de SpeechRecognition em jsdom', () => {
			expect(isSpeechRecognitionSupported()).toBe(false);
		});

		it('reconhece o prefixo webkit', () => {
			Object.defineProperty(window, 'webkitSpeechRecognition', {
				value: function StubRecognition() {},
				configurable: true,
				writable: true,
			});
			expect(isSpeechRecognitionSupported()).toBe(true);
		});
	});

	describe('synthesizeSpeech', () => {
		it('falha com unsupported quando não há API (ambiente node/jsdom cru)', async () => {
			await expect(
				provider.synthesizeSpeech({ text: 'oi', model: 'web-speech', voice: 'alloy' }, { openrouter: '' }),
			).rejects.toMatchObject({ kind: 'unsupported', provider: 'web-speech' });
		});

		it('fala o texto e sinaliza que não há bytes para guardar', async () => {
			const { spoken } = installSpeechSynthesis();

			const result = await provider.synthesizeSpeech(
				{ text: 'era uma vez', model: 'web-speech', voice: 'Luciana', language: 'pt-BR' },
				{ openrouter: '' },
			);

			expect(spoken[0].text).toBe('era uma vez');
			expect(spoken[0].lang).toBe('pt-BR');
			expect(result.audioBase64).toBe('');
			expect(result.mimeType).toBe(WEB_SPEECH_MIME);
			expect(result.provider).toBe('web-speech');
			expect(isInlineSynthesis(result)).toBe(true);
		});

		it('propaga falha da síntese como unsupported', async () => {
			installSpeechSynthesis({ fail: true });
			await expect(
				provider.synthesizeSpeech({ text: 'x', model: 'web-speech', voice: 'alloy' }, { openrouter: '' }),
			).rejects.toMatchObject({ kind: 'unsupported' });
		});
	});

	describe('listVoices', () => {
		it('devolve lista vazia sem suporte', () => {
			expect(provider.listVoices()).toEqual([]);
		});

		it('devolve os nomes das vozes do sistema', () => {
			installSpeechSynthesis({ voices: ['Luciana', 'Alex'] });
			expect(provider.listVoices()).toEqual(['Luciana', 'Alex']);
		});
	});

	describe('transcribe', () => {
		it('falha com unsupported e explica o porquê', async () => {
			await expect(
				provider.transcribe({ audio: new Blob(['x']), model: 'web-speech' }, { openrouter: '' }),
			).rejects.toMatchObject({ kind: 'unsupported' });

			await provider
				.transcribe({ audio: new Blob(['x']), model: 'web-speech' }, { openrouter: '' })
				.catch((error) => {
					expect(error.message).toContain('microfone ao vivo');
					expect(error.message).toContain('OpenRouter');
				});
		});
	});

	describe('transcribeFromMicrophone', () => {
		it('rejeita quando SpeechRecognition não existe', async () => {
			await expect(transcribeFromMicrophone()).rejects.toMatchObject({ kind: 'unsupported' });
		});

		it('resolve com o texto reconhecido', async () => {
			class StubRecognition {
				lang = '';
				continuous = false;
				interimResults = false;
				onresult: ((event: unknown) => void) | null = null;
				onerror: ((event: unknown) => void) | null = null;
				onend: (() => void) | null = null;

				start() {
					setTimeout(() => {
						this.onresult?.({ results: [[{ transcript: 'abrir a porta' }]] });
						this.onend?.();
					}, 0);
				}

				stop() {}
			}

			Object.defineProperty(window, 'SpeechRecognition', {
				value: StubRecognition,
				configurable: true,
				writable: true,
			});

			await expect(transcribeFromMicrophone('pt-BR')).resolves.toBe('abrir a porta');
		});
	});
});
