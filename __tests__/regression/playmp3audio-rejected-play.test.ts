import { describe, it, expect, afterEach } from '@jest/globals';
import { playMP3Audio } from '@/utils/ai';

/**
 * Defeito: `HTMLMediaElement.play()` devolve uma Promise e o navegador a REJEITA
 * quando a política de autoplay bloqueia o áudio (NotAllowedError) ou o formato
 * não é suportado. `playMP3Audio` nunca observa essa rejeição: o `onerror` só
 * cobre erro de mídia, então a Promise devolvida NUNCA assenta — ela não resolve
 * (não há `onended`) e não rejeita. O JSDoc promete "Promise que resolve quando
 * a reprodução termina", e o caminho de erro já rejeita em `audio.onerror` e no
 * `catch` síncrono; a rejeição de `play()` ficou de fora.
 *
 * Regressão do BUG-015 (relatório huu, base 9369785): reprodução recusada pelo
 * navegador precisa assentar (rejeitar), nunca ficar pendente para sempre.
 *
 * Consequência no app: `VoiceSettings.handlePreview` faz `await playMP3Audio(...)`
 * dentro de try/finally, e o `finally` (que limpa `previewingVoice`) nunca roda —
 * o botão fica travado em "previewing" para sempre.
 */
describe('playMP3Audio — reprodução recusada pelo navegador', () => {
	afterEach(() => {
		delete (globalThis as any).Audio;
	});

	it('rejeita (não fica pendente) quando audio.play() é rejeitado', async () => {
		const play = (): Promise<void> => {
			// O navegador rejeita play() (ex.: NotAllowedError). O código de produção
			// ignora a Promise; este catch só evita o unhandled rejection no Jest.
			const rejected = Promise.reject(new Error('NotAllowedError: play() failed'));
			rejected.catch(() => undefined);
			return rejected;
		};
		class FakeAudio {
			onended: (() => void) | null = null;
			onerror: ((event: unknown) => void) | null = null;
			play = play;
		}
		(globalThis as any).Audio = FakeAudio;

		const settle = (): Promise<string> =>
			playMP3Audio('QUJD').then(
				() => 'resolved',
				() => 'rejected'
			);
		const outcome = await Promise.race([
			settle(),
			new Promise<string>((resolve) => setTimeout(() => resolve('pending-forever'), 250)),
		]);

		expect(outcome).toBe('rejected');
	});
});

/**
 * AC2 — a correção não pode quebrar os desfechos que já funcionavam: terminar a
 * reprodução resolve, erro de mídia (`onerror`) rejeita, e `play()` sem Promise
 * (navegador antigo) não explode.
 */
describe('playMP3Audio — desfechos preservados', () => {
	afterEach(() => {
		delete (globalThis as any).Audio;
	});

	const installFakeAudio = (play: () => unknown) => {
		const playing: any[] = [];
		class FakeAudio {
			onended: (() => void) | null = null;
			onerror: ((event: unknown) => void) | null = null;
			play = play;
			constructor(public src: string) {
				playing.push(this);
			}
		}
		(globalThis as any).Audio = FakeAudio;
		return playing;
	};

	it('resolve quando a reprodução termina e limpa os handlers', async () => {
		const playing = installFakeAudio(() => Promise.resolve());

		const promise = playMP3Audio('QUJD');
		expect(playing).toHaveLength(1);
		const element = playing[0];
		element.onended?.();

		await expect(promise).resolves.toBeUndefined();
		expect(element.onended).toBeNull();
		expect(element.onerror).toBeNull();
	});

	it('rejeita quando a mídia dispara onerror', async () => {
		const playing = installFakeAudio(() => Promise.resolve());
		const mediaError = new Error('formato não suportado');

		const promise = playMP3Audio('QUJD');
		playing[0].onerror?.(mediaError);

		await expect(promise).rejects.toBe(mediaError);
		expect(playing[0].onended).toBeNull();
		expect(playing[0].onerror).toBeNull();
	});

	it('resolve por onended quando play() devolve undefined (navegador antigo)', async () => {
		const playing = installFakeAudio(() => undefined);

		const promise = playMP3Audio('QUJD');
		playing[0].onended?.();

		await expect(promise).resolves.toBeUndefined();
	});
});
