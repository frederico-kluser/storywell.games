/**
 * @fileoverview O que este arquivo prova sobre o botão ▶.
 *
 * 1. Não há autoplay: montar o hook não sintetiza nem cria `<audio>`.
 * 2. O cache não re-sintetiza — a asserção é sobre o NÚMERO de chamadas a
 *    `generateSpeech`, porque cada chamada é dinheiro do usuário.
 * 3. Parar para de verdade: `pause()` no elemento, `src` solto, object URL revogado.
 * 4. Trocar de história limpa: para o áudio e descarta o cache do escopo anterior.
 * 5. O erro aparece com a causa, nunca em silêncio.
 * 6. Nunca dois áudios ao mesmo tempo.
 */

import React from 'react';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import {
	AUDIO_CACHE_MAX_ENTRIES,
	buildSpeechCacheKey,
	clearAudioPlaybackCache,
	getAudioPlaybackCacheStats,
	stopAllAudioPlayback,
	useAudioPlayback,
	type UseAudioPlaybackOptions,
} from '../../hooks/useAudioPlayback';
import { AudioPlayButton } from '../../components/molecules/AudioPlayButton';
import { FakeAudio, installFakeAudio, type FakeAudioHarness } from '../helpers/fakeAudio';

jest.mock('../../services/ai/openaiClient', () => ({
	generateSpeech: jest.fn(),
}));

const { generateSpeech } = require('../../services/ai/openaiClient') as {
	generateSpeech: jest.Mock;
};

const AUDIO_A = btoa('audio-payload-a');
const AUDIO_B = btoa('audio-payload-b');

const baseOptions: UseAudioPlaybackOptions = {
	text: 'The wind howls through the ancient forest.',
	apiKey: 'test-key',
	voiceType: 'narrator',
	voice: 'onyx',
	language: 'en',
	scopeId: 'story-1',
	messages: {
		missingKey: 'FALTA CHAVE',
		emptyText: 'SEM TEXTO',
		synthesisFailed: 'SINTESE FALHOU',
		playbackFailed: 'NAVEGADOR RECUSOU',
	},
};

let harness: FakeAudioHarness;

beforeEach(() => {
	jest.clearAllMocks();
	clearAudioPlaybackCache();
	stopAllAudioPlayback();
	generateSpeech.mockResolvedValue(AUDIO_A);
	harness = installFakeAudio();
});

afterEach(() => {
	// Desmonta ANTES de restaurar os globais: a limpeza do hook revoga o object
	// URL, e revogar depois de `restore()` chamaria uma função que o jsdom não tem.
	cleanup();
	harness.restore();
});

describe('useAudioPlayback', () => {
	describe('nunca autoplay', () => {
		it('montar o hook não sintetiza nem cria elemento de áudio', () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			expect(generateSpeech).not.toHaveBeenCalled();
			expect(FakeAudio.instances).toHaveLength(0);
			expect(result.current.state).toBe('idle');
		});

		it('re-renderizar com texto novo continua sem tocar nada', () => {
			const { rerender } = renderHook((props: UseAudioPlaybackOptions) => useAudioPlayback(props), {
				initialProps: baseOptions,
			});

			rerender({ ...baseOptions, text: 'Outro texto qualquer.' });

			expect(generateSpeech).not.toHaveBeenCalled();
			expect(FakeAudio.instances).toHaveLength(0);
		});
	});

	describe('cache por conteúdo', () => {
		it('não re-sintetiza a mesma fala: dois plays, UMA chamada', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			expect(generateSpeech).toHaveBeenCalledTimes(1);
			expect(result.current.state).toBe('playing');

			act(() => {
				harness.last().end();
			});
			expect(result.current.state).toBe('idle');

			await act(async () => {
				result.current.play();
			});

			// A asserção que importa: o replay não custou nada.
			expect(generateSpeech).toHaveBeenCalledTimes(1);
			expect(result.current.state).toBe('playing');
			expect(FakeAudio.instances).toHaveLength(2);
		});

		it('sobrevive à desmontagem: outra carta com o mesmo texto reaproveita', async () => {
			const first = renderHook(() => useAudioPlayback(baseOptions));
			await act(async () => {
				first.result.current.play();
			});
			expect(generateSpeech).toHaveBeenCalledTimes(1);
			first.unmount();

			const second = renderHook(() => useAudioPlayback(baseOptions));
			await act(async () => {
				second.result.current.play();
			});

			expect(generateSpeech).toHaveBeenCalledTimes(1);
			second.unmount();
		});

		it('trocar a voz é conteúdo diferente e sintetiza de novo', async () => {
			const { result, rerender } = renderHook((props: UseAudioPlaybackOptions) => useAudioPlayback(props), {
				initialProps: baseOptions,
			});

			await act(async () => {
				result.current.play();
			});
			expect(generateSpeech).toHaveBeenCalledTimes(1);

			generateSpeech.mockResolvedValue(AUDIO_B);
			rerender({ ...baseOptions, voice: 'nova' });
			await act(async () => {
				result.current.play();
			});

			expect(generateSpeech).toHaveBeenCalledTimes(2);
			expect(getAudioPlaybackCacheStats().entries).toBe(2);
		});

		it('a chave cobre a tupla inteira da síntese', () => {
			const key = buildSpeechCacheKey({ text: 'oi', scopeId: 's', voice: 'onyx', language: 'pt' });

			expect(key).not.toBe(buildSpeechCacheKey({ text: 'oi', scopeId: 's', voice: 'nova', language: 'pt' }));
			expect(key).not.toBe(buildSpeechCacheKey({ text: 'oi', scopeId: 's', voice: 'onyx', language: 'en' }));
			expect(key).not.toBe(buildSpeechCacheKey({ text: 'oi', scopeId: 'x', voice: 'onyx', language: 'pt' }));
			expect(key).toBe(buildSpeechCacheKey({ text: 'oi', scopeId: 's', voice: 'onyx', language: 'pt' }));
		});

		it('a concatenação de campos não colide', () => {
			expect(buildSpeechCacheKey({ text: 'b', scopeId: 'a' })).not.toBe(
				buildSpeechCacheKey({ text: '', scopeId: 'ab' })
			);
		});

		it('respeita o teto de entradas com evicção LRU', async () => {
			const { result, rerender } = renderHook((props: UseAudioPlaybackOptions) => useAudioPlayback(props), {
				initialProps: baseOptions,
			});

			for (let i = 0; i < AUDIO_CACHE_MAX_ENTRIES + 3; i += 1) {
				rerender({ ...baseOptions, text: `fala numero ${i}` });
				await act(async () => {
					result.current.play();
				});
			}

			expect(getAudioPlaybackCacheStats().entries).toBe(AUDIO_CACHE_MAX_ENTRIES);
			expect(getAudioPlaybackCacheStats().chars).toBe(AUDIO_CACHE_MAX_ENTRIES * AUDIO_A.length);
		});

		it('guarda o áudio mesmo quando o usuário para durante a síntese', async () => {
			let resolveSpeech: (value: string) => void = () => undefined;
			generateSpeech.mockImplementation(
				() =>
					new Promise<string>((resolve) => {
						resolveSpeech = resolve;
					})
			);

			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			act(() => {
				result.current.play();
			});
			expect(result.current.state).toBe('loading');

			act(() => {
				result.current.stop();
			});
			expect(result.current.state).toBe('idle');

			await act(async () => {
				resolveSpeech(AUDIO_A);
			});

			// O áudio abortado não tocou, mas foi pago — então fica no cache.
			expect(FakeAudio.instances).toHaveLength(0);
			expect(getAudioPlaybackCacheStats().entries).toBe(1);

			generateSpeech.mockResolvedValue(AUDIO_A);
			await act(async () => {
				result.current.play();
			});
			expect(generateSpeech).toHaveBeenCalledTimes(1);
		});
	});

	describe('um <audio> de verdade', () => {
		it('pausa o elemento e retoma de onde parou', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			const audio = harness.last();
			expect(audio.paused).toBe(false);

			act(() => {
				result.current.pause();
			});
			expect(audio.paused).toBe(true);
			expect(audio.pauseCalls).toBe(1);
			expect(result.current.state).toBe('paused');

			await act(async () => {
				result.current.play();
			});

			// Retomou o MESMO elemento: nada de nova síntese, nada de novo <audio>.
			expect(FakeAudio.instances).toHaveLength(1);
			expect(audio.playCalls).toBe(2);
			expect(result.current.state).toBe('playing');
			expect(generateSpeech).toHaveBeenCalledTimes(1);
		});

		it('parar para de verdade: pausa, solta o src e revoga o object URL', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			const audio = harness.last();
			expect(harness.created).toHaveLength(1);
			expect(audio.src).toBe(harness.created[0]);

			act(() => {
				result.current.stop();
			});

			expect(audio.paused).toBe(true);
			expect(audio.src).toBe('');
			expect(audio.loadCalls).toBe(1);
			expect(harness.revoked).toEqual(harness.created);
			expect(harness.leaked()).toEqual([]);
			expect(result.current.state).toBe('idle');
		});

		it('o fim natural volta para idle e libera o recurso', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			act(() => {
				harness.last().end();
			});

			expect(result.current.state).toBe('idle');
			expect(harness.leaked()).toEqual([]);
		});

		it('uma pausa disparada pelo próprio elemento é anunciada', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			act(() => {
				harness.last().pause();
			});

			expect(result.current.state).toBe('paused');
		});
	});

	describe('exclusão mútua', () => {
		it('começar um áudio para o anterior', async () => {
			const first = renderHook(() => useAudioPlayback(baseOptions));
			const second = renderHook(() => useAudioPlayback({ ...baseOptions, text: 'Outra fala inteiramente.' }));

			await act(async () => {
				first.result.current.play();
			});
			const firstAudio = harness.last();

			await act(async () => {
				second.result.current.play();
			});
			const secondAudio = harness.last();

			expect(firstAudio).not.toBe(secondAudio);
			expect(firstAudio.paused).toBe(true);
			expect(secondAudio.paused).toBe(false);
			expect(first.result.current.state).toBe('idle');
			expect(second.result.current.state).toBe('playing');

			first.unmount();
			second.unmount();
		});

		it('stopAllAudioPlayback silencia o que estiver tocando', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));
			await act(async () => {
				result.current.play();
			});

			act(() => {
				stopAllAudioPlayback();
			});

			expect(harness.last().paused).toBe(true);
			expect(result.current.state).toBe('idle');
			expect(harness.leaked()).toEqual([]);
		});
	});

	describe('cleanup', () => {
		it('desmontar para o áudio e não vaza object URL', async () => {
			const { result, unmount } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			const audio = harness.last();

			unmount();

			expect(audio.paused).toBe(true);
			expect(audio.src).toBe('');
			expect(harness.leaked()).toEqual([]);
		});

		it('trocar de história para o áudio e descarta o cache da anterior', async () => {
			const { result, rerender } = renderHook((props: UseAudioPlaybackOptions) => useAudioPlayback(props), {
				initialProps: baseOptions,
			});

			await act(async () => {
				result.current.play();
			});
			const audio = harness.last();
			expect(getAudioPlaybackCacheStats().entries).toBe(1);

			await act(async () => {
				rerender({ ...baseOptions, scopeId: 'story-2' });
			});

			expect(audio.paused).toBe(true);
			expect(result.current.state).toBe('idle');
			expect(harness.leaked()).toEqual([]);
			expect(getAudioPlaybackCacheStats().entries).toBe(0);

			// E a história nova paga a própria síntese, não herda a anterior.
			await act(async () => {
				result.current.play();
			});
			expect(generateSpeech).toHaveBeenCalledTimes(2);
		});

		it('trocar o texto da carta para o áudio em curso', async () => {
			const { result, rerender } = renderHook((props: UseAudioPlaybackOptions) => useAudioPlayback(props), {
				initialProps: baseOptions,
			});

			await act(async () => {
				result.current.play();
			});
			const audio = harness.last();

			await act(async () => {
				rerender({ ...baseOptions, text: 'A carta virou; este texto é outro.' });
			});

			expect(audio.paused).toBe(true);
			expect(result.current.state).toBe('idle');
			expect(harness.leaked()).toEqual([]);
		});
	});

	describe('erro visível', () => {
		it('síntese sem áudio vira estado de erro com causa', async () => {
			generateSpeech.mockResolvedValue(undefined);
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});

			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toBe('SINTESE FALHOU');
		});

		it('exceção inesperada na síntese carrega a mensagem real', async () => {
			generateSpeech.mockRejectedValue(new Error('Network down'));
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});

			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toContain('SINTESE FALHOU');
			expect(result.current.errorMessage).toContain('Network down');
		});

		it('recusa do navegador mostra o nome real da exceção (política de autoplay)', async () => {
			const denial = Object.assign(new Error('play() failed because the user did not interact'), {
				name: 'NotAllowedError',
			});
			FakeAudio.playRejection = denial;

			const { result } = renderHook(() => useAudioPlayback(baseOptions));
			await act(async () => {
				result.current.play();
			});

			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toContain('NAVEGADOR RECUSOU');
			expect(result.current.errorMessage).toContain('NotAllowedError');
			expect(harness.leaked()).toEqual([]);
		});

		it('erro do elemento durante a reprodução vira alerta com o código', async () => {
			const { result } = renderHook(() => useAudioPlayback(baseOptions));
			await act(async () => {
				result.current.play();
			});

			act(() => {
				harness.last().failWith(3);
			});

			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toContain('NAVEGADOR RECUSOU');
			expect(result.current.errorMessage).toContain('code 3');
		});

		it('sem chave de API explica a falta, em vez de não fazer nada', async () => {
			const { result } = renderHook(() => useAudioPlayback({ ...baseOptions, apiKey: undefined }));

			await act(async () => {
				result.current.play();
			});

			expect(generateSpeech).not.toHaveBeenCalled();
			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toBe('FALTA CHAVE');
		});

		it('texto vazio explica que não há o que ler', async () => {
			const { result } = renderHook(() => useAudioPlayback({ ...baseOptions, text: '   ' }));

			await act(async () => {
				result.current.play();
			});

			expect(generateSpeech).not.toHaveBeenCalled();
			expect(result.current.state).toBe('error');
			expect(result.current.errorMessage).toBe('SEM TEXTO');
		});

		it('tentar de novo depois do erro sintetiza outra vez', async () => {
			generateSpeech.mockResolvedValueOnce(undefined).mockResolvedValueOnce(AUDIO_A);
			const { result } = renderHook(() => useAudioPlayback(baseOptions));

			await act(async () => {
				result.current.play();
			});
			expect(result.current.state).toBe('error');

			await act(async () => {
				result.current.play();
			});

			expect(result.current.state).toBe('playing');
			expect(result.current.errorMessage).toBeUndefined();
		});
	});

	describe('contrato com o AudioPlayButton', () => {
		const Harnessed: React.FC = () => {
			const audio = useAudioPlayback(baseOptions);
			return (
				<AudioPlayButton
					state={audio.state}
					onPlay={audio.play}
					onPause={audio.pause}
					onStop={audio.stop}
					errorMessage={audio.errorMessage}
					labels={{ idle: 'Ouvir', playing: 'Pausar', paused: 'Retomar', error: 'Tentar de novo' }}
					data-testid="audio-button"
				/>
			);
		};

		it('a falha chega à tela num role="alert" com a causa', async () => {
			generateSpeech.mockResolvedValue(undefined);
			render(<Harnessed />);

			await act(async () => {
				screen.getByTestId('audio-button').click();
			});

			const alert = screen.getByRole('alert');
			expect(alert).toHaveTextContent('SINTESE FALHOU');
			expect(screen.getByTestId('audio-button')).toHaveAttribute('data-state', 'error');
		});

		it('o estado anunciado acompanha o elemento', async () => {
			render(<Harnessed />);
			const button = screen.getByTestId('audio-button');

			await act(async () => {
				button.click();
			});
			expect(button).toHaveAttribute('data-state', 'playing');
			expect(button).toHaveAttribute('aria-label', 'Pausar');

			await act(async () => {
				button.click();
			});
			expect(harness.last().paused).toBe(true);
			expect(button).toHaveAttribute('data-state', 'paused');
			expect(button).toHaveAttribute('aria-label', 'Retomar');
		});
	});
});
