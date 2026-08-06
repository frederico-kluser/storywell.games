/**
 * @fileoverview Dublê de `HTMLAudioElement` para os testes de reprodução.
 *
 * O `jest.setup.ts` global instala um `Audio` mínimo (só `play` e `onended`), o
 * suficiente para o código antigo que só sabia "tocar do começo ao fim". A
 * reprodução sob demanda precisa de mais: `pause`, `paused`, `load`,
 * `removeAttribute` e os eventos que fazem o estado anunciado bater com o estado
 * real do elemento.
 *
 * `install()` troca o `Audio` global e devolve a função que restaura o anterior,
 * junto com os registros de object URL criados e revogados — é com eles que o
 * teste de vazamento faz a conta.
 *
 * @module __tests__/helpers/fakeAudio
 */

export class FakeAudio {
	/** Toda instância criada, na ordem. `at(-1)` é a que está tocando. */
	static instances: FakeAudio[] = [];
	/** Quando não-nulo, o próximo `play()` rejeita com este valor. */
	static playRejection: unknown = null;

	src = '';
	paused = true;
	currentTime = 0;
	error: { code: number } | null = null;

	onplaying: (() => void) | null = null;
	onpause: (() => void) | null = null;
	onended: (() => void) | null = null;
	onerror: (() => void) | null = null;

	playCalls = 0;
	pauseCalls = 0;
	loadCalls = 0;

	constructor(src?: string) {
		if (src) this.src = src;
		FakeAudio.instances.push(this);
	}

	play = async (): Promise<void> => {
		this.playCalls += 1;
		if (FakeAudio.playRejection) throw FakeAudio.playRejection;
		this.paused = false;
		this.onplaying?.();
	};

	pause = (): void => {
		this.pauseCalls += 1;
		const wasPlaying = !this.paused;
		this.paused = true;
		if (wasPlaying) this.onpause?.();
	};

	load = (): void => {
		this.loadCalls += 1;
	};

	removeAttribute = (name: string): void => {
		if (name === 'src') this.src = '';
	};

	/** Simula o fim natural da faixa. */
	end(): void {
		this.paused = true;
		this.onended?.();
	}

	/** Simula um erro de decodificação/rede no elemento. */
	failWith(code = 4): void {
		this.error = { code };
		this.onerror?.();
	}
}

export interface FakeAudioHarness {
	/** Object URLs criados por `URL.createObjectURL`. */
	created: string[];
	/** Object URLs passados a `URL.revokeObjectURL`. */
	revoked: string[];
	/** URLs criados e ainda não revogados — deve terminar vazio. */
	leaked: () => string[];
	/** A instância mais recente de `<audio>`. */
	last: () => FakeAudio;
	restore: () => void;
}

/**
 * Instala o dublê de `Audio` e os mocks de object URL.
 * @returns Registros e a função de restauração.
 */
export const installFakeAudio = (): FakeAudioHarness => {
	FakeAudio.instances = [];
	FakeAudio.playRejection = null;

	const created: string[] = [];
	const revoked: string[] = [];

	const previousAudio = global.Audio;
	const previousCreate = URL.createObjectURL;
	const previousRevoke = URL.revokeObjectURL;

	global.Audio = FakeAudio as unknown as typeof Audio;
	URL.createObjectURL = ((): string => {
		const url = `blob:fake/${created.length}`;
		created.push(url);
		return url;
	}) as typeof URL.createObjectURL;
	URL.revokeObjectURL = ((url: string): void => {
		revoked.push(url);
	}) as typeof URL.revokeObjectURL;

	return {
		created,
		revoked,
		leaked: () => created.filter((url) => !revoked.includes(url)),
		last: () => FakeAudio.instances[FakeAudio.instances.length - 1],
		restore: () => {
			global.Audio = previousAudio;
			URL.createObjectURL = previousCreate;
			URL.revokeObjectURL = previousRevoke;
			FakeAudio.instances = [];
			FakeAudio.playRejection = null;
		},
	};
};
