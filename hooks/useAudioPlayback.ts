/**
 * @fileoverview `useAudioPlayback` — o dono do `<audio>`, do cache de síntese e
 * da exclusão mútua entre falas.
 *
 * `AudioPlayButton` (molécula) é puramente apresentacional: renderiza um estado e
 * emite intenções. Este hook é a outra metade do contrato — ele mantém o
 * `HTMLAudioElement`, decide quando gastar dinheiro com síntese e alimenta o
 * `state` de volta.
 *
 * O QUE ESTE MÓDULO GARANTE
 *
 * 1. **Nunca autoplay.** Nenhum caminho deste arquivo chama `play()` de dentro de
 *    um `useEffect`. Só há reprodução a partir de um gesto do usuário — porque é o
 *    que o usuário pediu, porque navegador móvel bloqueia autoplay de qualquer
 *    forma, e porque cada síntese é cobrada.
 * 2. **Cache por conteúdo.** A mesma fala não é sintetizada duas vezes. Ver
 *    {@link buildSpeechCacheKey} para a chave e a seção CACHE abaixo para a conta
 *    de memória.
 * 3. **Um `<audio>` de verdade.** Pausa, retomada e parada mexem no elemento, não
 *    só num booleano de UI. O estado anunciado é reforçado pelos eventos do
 *    próprio elemento (`playing`, `pause`, `ended`, `error`).
 * 4. **Exclusão mútua.** Existe UM slot de reprodução por documento
 *    ({@link claimPlayback}). Começar um áudio para o anterior; nunca há dois ao
 *    mesmo tempo.
 * 5. **Cleanup completo.** Desmontar, trocar de escopo (história) ou trocar
 *    qualquer parâmetro da síntese para o áudio, revoga o object URL e solta o
 *    elemento. Sem `ObjectURL` vazado, sem handler órfão.
 * 6. **Erro visível.** Toda falha vira `state: 'error'` + `errorMessage`, que o
 *    `AudioPlayButton` renderiza em `role="alert"`. Não existe caminho que falhe
 *    em silêncio — foi o defeito recorrente deste repositório.
 *
 * CACHE — POR QUE MEMÓRIA E NÃO INDEXEDDB
 *
 * O áudio fica em um `Map` de módulo, vivo enquanto a aba viver, e some no reload.
 * Não vai para o IndexedDB de propósito:
 *
 * - **Custo.** Uma narração típica de ~700 caracteres dá ~35 s de fala; a ~24 kbps
 *   isso é ~105 KB de MP3, ou ~140 KB em base64 (base64 = ⌈bytes/3⌉×4). Uma
 *   história de 200 cartas persistiria ~28 MB de áudio contra ~140 KB do texto que
 *   o gerou: 200× o tamanho do registro, para um replay cosmético.
 * - **Precedente.** Este projeto já inflou o IndexedDB com base64 duplicado
 *   (corrigido em `ac5ae2d`). Repetir o padrão com um payload 100× maior seria
 *   reintroduzir o mesmo bug em escala pior.
 * - **Invalidação.** O áudio depende de voz, idioma e tom. Trocar a voz nas
 *   configurações invalida tudo o que estivesse persistido — cache persistente
 *   caro e frágil, cache de sessão barato e correto.
 *
 * O teto é duplo e explícito: {@link AUDIO_CACHE_MAX_ENTRIES} entradas e
 * {@link AUDIO_CACHE_MAX_CHARS} caracteres de base64 (~8 MB, já que o V8 guarda
 * base64 como string de 1 byte por caractere). São ~57 narrações típicas antes da
 * primeira evicção LRU.
 *
 * @module hooks/useAudioPlayback
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateSpeech } from '../services/ai/openaiClient';
import type { AudioPlayState } from '../components/molecules/AudioPlayButton';
import type { Language } from '../types';
import type { TTSVoice } from '../utils/ai';

export type { AudioPlayState };

/** Quem fala — decide o contexto que o serviço monta para o TTS. */
export type SpeechVoiceType = 'narrator' | 'player' | 'npc';

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

/** Teto de entradas. LRU: a mais antiga sai primeiro. */
export const AUDIO_CACHE_MAX_ENTRIES = 24;

/** Teto de caracteres base64 guardados (~8 MB de RAM). */
export const AUDIO_CACHE_MAX_CHARS = 8 * 1024 * 1024;

/**
 * Separador da chave de cache. NUL não aparece em texto de narração, id de
 * história, nome de voz nem código de idioma, então não há colisão por
 * concatenação (`'a' + 'bc'` vs `'ab' + 'c'`).
 */
const KEY_SEPARATOR = '\u0000';

interface CacheEntry {
	base64: string;
	chars: number;
}

const speechCache = new Map<string, CacheEntry>();
let cachedChars = 0;

/** Tudo o que é enviado ao serviço de síntese. Se um campo muda, o áudio muda. */
export interface SpeechCacheKeyInput {
	text: string;
	scopeId?: string;
	voiceType?: SpeechVoiceType;
	voiceTone?: string;
	voice?: TTSVoice;
	useTone?: boolean;
	language?: Language;
}

/**
 * Monta a chave de cache.
 *
 * A regra é deliberadamente grosseira: **a chave é a tupla exata dos argumentos
 * da síntese** (escopo, idioma, voz, tipo de falante, `useTone`, tom e texto).
 * Seria possível ser mais fino — com `useTone: false` o serviço hoje descarta tom
 * e idioma —, mas isso amarraria o cache a um detalhe interno de
 * `services/ai/voice.ts`. Se aquele arquivo mudar, o pior que acontece aqui é uma
 * síntese extra; nunca devolver o áudio errado.
 *
 * @param input - Argumentos da síntese.
 * @returns Chave estável e sem colisão.
 */
export const buildSpeechCacheKey = (input: SpeechCacheKeyInput): string =>
	[
		input.scopeId ?? '',
		input.language ?? 'en',
		input.voice ?? '',
		input.voiceType ?? 'npc',
		input.useTone === false ? '0' : '1',
		input.voiceTone ?? '',
		input.text,
	].join(KEY_SEPARATOR);

const readCache = (key: string): string | undefined => {
	const entry = speechCache.get(key);
	if (!entry) return undefined;
	// LRU: reinsere no fim para que a mais antiga seja sempre a primeira da ordem.
	speechCache.delete(key);
	speechCache.set(key, entry);
	return entry.base64;
};

const writeCache = (key: string, base64: string): void => {
	const chars = base64.length;
	// Um clipe maior que o teto inteiro não pode desalojar todo o resto.
	if (chars > AUDIO_CACHE_MAX_CHARS) return;

	const previous = speechCache.get(key);
	if (previous) {
		cachedChars -= previous.chars;
		speechCache.delete(key);
	}

	speechCache.set(key, { base64, chars });
	cachedChars += chars;

	while (speechCache.size > AUDIO_CACHE_MAX_ENTRIES || cachedChars > AUDIO_CACHE_MAX_CHARS) {
		const oldest = speechCache.keys().next();
		if (oldest.done) break;
		const victim = speechCache.get(oldest.value);
		speechCache.delete(oldest.value);
		cachedChars -= victim ? victim.chars : 0;
	}
};

/**
 * Esvazia o cache de síntese.
 * @param scopeId - Quando informado, remove só as entradas daquele escopo
 * (história). Sem ele, limpa tudo.
 */
export const clearAudioPlaybackCache = (scopeId?: string): void => {
	if (scopeId === undefined) {
		speechCache.clear();
		cachedChars = 0;
		return;
	}

	const prefix = `${scopeId}${KEY_SEPARATOR}`;
	for (const [key, entry] of speechCache) {
		if (key.startsWith(prefix)) {
			speechCache.delete(key);
			cachedChars -= entry.chars;
		}
	}
};

/** Estatísticas do cache — existe para o teste poder provar a conta. */
export const getAudioPlaybackCacheStats = (): { entries: number; chars: number } => ({
	entries: speechCache.size,
	chars: cachedChars,
});

// ---------------------------------------------------------------------------
// Exclusão mútua
// ---------------------------------------------------------------------------

interface PlaybackSession {
	stop: () => void;
}

let activeSession: PlaybackSession | null = null;

/** Reivindica o único slot de reprodução, parando quem estiver nele. */
const claimPlayback = (session: PlaybackSession): void => {
	if (activeSession && activeSession !== session) {
		activeSession.stop();
	}
	activeSession = session;
};

const releasePlayback = (session: PlaybackSession): void => {
	if (activeSession === session) {
		activeSession = null;
	}
};

/** Para qualquer áudio em reprodução no documento. */
export const stopAllAudioPlayback = (): void => {
	const session = activeSession;
	activeSession = null;
	session?.stop();
};

// ---------------------------------------------------------------------------
// Fonte de áudio
// ---------------------------------------------------------------------------

const AUDIO_MIME = 'audio/mpeg';

const stripDataPrefix = (value: string): string => {
	if (!value.startsWith('data:')) return value;
	const comma = value.indexOf(',');
	return comma >= 0 ? value.slice(comma + 1) : value;
};

const base64ToBlob = (base64: string): Blob | null => {
	if (typeof atob !== 'function' || typeof Blob !== 'function') return null;
	try {
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) {
			bytes[i] = binary.charCodeAt(i);
		}
		return new Blob([bytes], { type: AUDIO_MIME });
	} catch (error) {
		console.warn('🔊 [useAudioPlayback] base64 inválido; caindo para data: URI.', error);
		return null;
	}
};

interface AudioSource {
	url: string;
	/** `true` só para object URL — é o que precisa de `revokeObjectURL`. */
	revocable: boolean;
}

/**
 * Transforma o base64 do provedor em algo que o `<audio>` toca.
 *
 * Prefere object URL: o `data:` URI obriga o navegador a guardar uma segunda
 * cópia da string, enquanto o blob guarda só os bytes (~25% menor que o base64) e
 * é liberado por `revokeObjectURL`. Onde `createObjectURL` não existe (jsdom sem
 * polyfill), cai para `data:` — que não vaza porque não há o que revogar.
 */
const createAudioSource = (base64: string): AudioSource => {
	const payload = stripDataPrefix(base64);

	if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
		const blob = base64ToBlob(payload);
		if (blob) return { url: URL.createObjectURL(blob), revocable: true };
	}

	return { url: `data:${AUDIO_MIME};base64,${payload}`, revocable: false };
};

// ---------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------

/** Causas que o jogador lê na tela. Traduza-as no chamador. */
export interface AudioPlaybackMessages {
	/** Não há chave de API configurada. */
	missingKey: string;
	/** Não há texto para ler. */
	emptyText: string;
	/** O serviço não devolveu áudio. */
	synthesisFailed: string;
	/** O navegador recusou tocar o áudio devolvido. */
	playbackFailed: string;
}

/** Fallback em inglês — usado quando o chamador esquece de traduzir. */
export const DEFAULT_AUDIO_PLAYBACK_MESSAGES: AudioPlaybackMessages = {
	missingKey: 'Audio needs an API key.',
	emptyText: 'There is no text to read.',
	synthesisFailed: 'Voice synthesis failed. Try again.',
	playbackFailed: 'The browser refused to play this audio.',
};

/**
 * Extrai a causa legível de qualquer coisa que tenha sido lançada.
 *
 * Não usa `instanceof Error`: o que o `<audio>` rejeita é `DOMException`
 * (`NotAllowedError`, `NotSupportedError`), que nem sempre herda de `Error`. É
 * justamente essa causa — a política de autoplay do navegador, por exemplo — que
 * precisa chegar à tela.
 */
const describeError = (error: unknown): string => {
	if (typeof error === 'string') return error;
	if (error && typeof error === 'object') {
		const candidate = error as { name?: unknown; message?: unknown };
		const name = typeof candidate.name === 'string' ? candidate.name : '';
		const message = typeof candidate.message === 'string' ? candidate.message : '';
		if (name && message && name !== 'Error') return `${name}: ${message}`;
		return message || name;
	}
	return '';
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface UseAudioPlaybackOptions {
	/** Texto a ser falado. Vazio ⇒ o botão fica em erro explicado, não mudo. */
	text: string;
	/** Chave do OpenRouter. Ausente ⇒ `play()` explica que falta a chave. */
	apiKey?: string;
	/** Quem fala. Padrão `npc`. */
	voiceType?: SpeechVoiceType;
	/**
	 * Tom emocional PEDIDO — e provavelmente não aplicado. `POST /audio/speech` do
	 * OpenRouter não tem campo `instructions`; o provedor devolve a direção
	 * descartada em `SpeechResponse.unsupportedDirectives`, mas
	 * `services/ai/voice.ts#generateSpeech` só devolve `string | undefined` e joga
	 * esse campo fora. Por isso este hook NÃO mostra nada sobre tom na tela: não dá
	 * para prometer o que o provedor não entrega, nem para saber se entregou.
	 */
	voiceTone?: string;
	/** Voz do TTS. Ausente ⇒ o serviço escolhe a padrão. */
	voice?: TTSVoice;
	/** Se a direção de tom é montada e enviada. Padrão `true`. */
	useTone?: boolean;
	/** Idioma da fala. Padrão `en`. */
	language?: Language;
	/**
	 * Escopo do cache — normalmente o id da história. Trocar de escopo para o
	 * áudio e descarta o que foi sintetizado para o escopo anterior.
	 */
	scopeId?: string;
	/** Mensagens de erro traduzidas. */
	messages?: Partial<AudioPlaybackMessages>;
}

export interface AudioPlaybackController {
	/** Estado real do `<audio>`, no vocabulário do `AudioPlayButton`. */
	state: AudioPlayState;
	/** Causa da falha, já traduzida. `undefined` fora de `error`. */
	errorMessage?: string;
	/** Começa (ou retoma, ou tenta de novo). Só de um gesto do usuário. */
	play: () => void;
	/** Pausa mantendo a posição. */
	pause: () => void;
	/** Para, zera e libera o recurso. */
	stop: () => void;
}

/**
 * Reprodução de áudio sob demanda para uma fala.
 *
 * @param options - Texto e parâmetros da síntese.
 * @returns Estado e comandos para alimentar um `AudioPlayButton`.
 */
export const useAudioPlayback = (options: UseAudioPlaybackOptions): AudioPlaybackController => {
	const { text, apiKey, voiceType = 'npc', voiceTone, voice, useTone = true, language = 'en', scopeId } = options;

	const [state, setState] = useState<AudioPlayState>('idle');
	const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);

	const audioRef = useRef<HTMLAudioElement | null>(null);
	const objectUrlRef = useRef<string | null>(null);
	/** Invalida resultados de síntese que chegaram tarde demais. */
	const runIdRef = useRef(0);
	const mountedRef = useRef(true);

	// Padrão "latest ref": os comandos são callbacks estáveis, mas precisam ler a
	// tradução mais recente na hora em que o erro acontece.
	const messagesRef = useRef<AudioPlaybackMessages>(DEFAULT_AUDIO_PLAYBACK_MESSAGES);
	messagesRef.current = { ...DEFAULT_AUDIO_PLAYBACK_MESSAGES, ...options.messages };

	const cacheKey = useMemo(
		() => buildSpeechCacheKey({ text, scopeId, voiceType, voiceTone, voice, useTone, language }),
		[text, scopeId, voiceType, voiceTone, voice, useTone, language]
	);

	/**
	 * Solta o elemento e o object URL. Idempotente — pode ser chamado de novo sem
	 * efeito, o que importa sob `React.StrictMode` (que monta, desmonta e monta).
	 */
	const releaseAudio = useCallback(() => {
		const audio = audioRef.current;
		audioRef.current = null;

		if (audio) {
			audio.onplaying = null;
			audio.onpause = null;
			audio.onended = null;
			audio.onerror = null;
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
		}

		if (objectUrlRef.current) {
			URL.revokeObjectURL(objectUrlRef.current);
			objectUrlRef.current = null;
		}
	}, []);

	// A sessão é a identidade deste hook no slot único de reprodução. Precisa ser
	// estável entre renders, e o `stop` de dentro dela é sempre o mais recente.
	const sessionRef = useRef<PlaybackSession | null>(null);
	if (!sessionRef.current) {
		sessionRef.current = { stop: () => undefined };
	}
	const session = sessionRef.current;

	const stop = useCallback(() => {
		// Invalida qualquer síntese em voo: o dinheiro já foi gasto e o áudio ainda
		// entra no cache, mas não começa a tocar depois de o usuário mandar parar.
		runIdRef.current += 1;
		releaseAudio();
		releasePlayback(session);
		if (!mountedRef.current) return;
		setState('idle');
		setErrorMessage(undefined);
	}, [releaseAudio, session]);

	session.stop = stop;

	const fail = useCallback(
		(message: string) => {
			runIdRef.current += 1;
			releaseAudio();
			releasePlayback(session);
			if (!mountedRef.current) return;
			setState('error');
			setErrorMessage(message);
		},
		[releaseAudio, session]
	);

	const pause = useCallback(() => {
		const audio = audioRef.current;
		if (!audio) return;
		audio.pause();
		if (!mountedRef.current) return;
		setState('paused');
	}, []);

	/** Liga o elemento aos seus eventos e começa a tocar. */
	const startElement = useCallback(
		async (base64: string, runId: number): Promise<void> => {
			releaseAudio();

			const source = createAudioSource(base64);
			const audio = new Audio(source.url);
			audioRef.current = audio;
			if (source.revocable) {
				objectUrlRef.current = source.url;
			}

			// O estado anunciado segue o elemento, não o nosso otimismo.
			audio.onplaying = () => {
				if (mountedRef.current && audioRef.current === audio) setState('playing');
			};
			audio.onpause = () => {
				if (mountedRef.current && audioRef.current === audio) {
					setState((previous) => (previous === 'playing' ? 'paused' : previous));
				}
			};
			audio.onended = () => {
				if (audioRef.current !== audio) return;
				releaseAudio();
				releasePlayback(session);
				if (mountedRef.current) setState('idle');
			};
			audio.onerror = () => {
				if (audioRef.current !== audio) return;
				const code = audio.error ? ` (code ${audio.error.code})` : '';
				fail(`${messagesRef.current.playbackFailed}${code}`);
			};

			try {
				await audio.play();
			} catch (error) {
				// Política de autoplay, formato não suportado, rede — a causa real é a
				// do navegador e vai inteira para a tela.
				if (runIdRef.current !== runId) return;
				const detail = describeError(error);
				fail(detail ? `${messagesRef.current.playbackFailed} ${detail}` : messagesRef.current.playbackFailed);
				return;
			}

			if (runIdRef.current !== runId) {
				// Pararam enquanto o `play()` resolvia.
				releaseAudio();
				return;
			}
			if (mountedRef.current) setState('playing');
		},
		[fail, releaseAudio, session]
	);

	const play = useCallback(() => {
		const audio = audioRef.current;

		// Retomada: o elemento ainda existe e guardou a posição.
		if (audio && audio.paused && audio.src) {
			claimPlayback(session);
			const runId = runIdRef.current;
			void (async () => {
				try {
					await audio.play();
					if (runIdRef.current === runId && mountedRef.current) setState('playing');
				} catch (error) {
					const detail = describeError(error);
					fail(detail ? `${messagesRef.current.playbackFailed} ${detail}` : messagesRef.current.playbackFailed);
				}
			})();
			return;
		}

		if (!text || !text.trim()) {
			fail(messagesRef.current.emptyText);
			return;
		}
		if (!apiKey) {
			fail(messagesRef.current.missingKey);
			return;
		}

		claimPlayback(session);
		releaseAudio();

		runIdRef.current += 1;
		const runId = runIdRef.current;
		setState('loading');
		setErrorMessage(undefined);

		void (async () => {
			const cached = readCache(cacheKey);
			let base64 = cached;

			if (base64 === undefined) {
				try {
					base64 = await generateSpeech(apiKey, text, voiceType, voiceTone, voice, useTone, language);
				} catch (error) {
					// `generateSpeech` já engole os erros dele, mas um throw inesperado
					// (rede caindo antes do try interno) não pode virar silêncio.
					const detail = describeError(error);
					if (runIdRef.current !== runId) return;
					fail(detail ? `${messagesRef.current.synthesisFailed} ${detail}` : messagesRef.current.synthesisFailed);
					return;
				}

				// Guarda ANTES de checar se o pedido ainda vale: a síntese já foi paga,
				// e jogar fora o resultado só faria o próximo clique pagar de novo.
				if (base64) writeCache(cacheKey, base64);
			}

			if (runIdRef.current !== runId) return;

			if (!base64) {
				// `services/ai/voice.ts` captura a exceção e devolve `undefined`, então
				// a causa exata do provedor fica só no console. Ver o handoff.
				fail(messagesRef.current.synthesisFailed);
				return;
			}

			await startElement(base64, runId);
		})();
	}, [
		apiKey,
		cacheKey,
		fail,
		language,
		releaseAudio,
		session,
		startElement,
		text,
		useTone,
		voice,
		voiceTone,
		voiceType,
	]);

	// Ciclo de vida. Declarado ANTES do efeito de escopo para que, na desmontagem,
	// `mountedRef` já esteja falso quando a limpeza seguinte rodar (o React executa
	// as limpezas na ordem de declaração).
	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			runIdRef.current += 1;
			releaseAudio();
			releasePlayback(session);
		};
	}, [releaseAudio, session]);

	// Trocar qualquer parâmetro da síntese (inclusive a história) para o que estiver
	// tocando: o áudio no ar não é mais o áudio desta carta.
	useEffect(() => {
		return () => {
			stop();
		};
	}, [cacheKey, stop]);

	// Trocar de história descarta o áudio sintetizado para a anterior.
	const previousScopeRef = useRef(scopeId);
	useEffect(() => {
		const previous = previousScopeRef.current;
		if (previous !== scopeId) {
			if (previous !== undefined) clearAudioPlaybackCache(previous);
			previousScopeRef.current = scopeId;
		}
	}, [scopeId]);

	return { state, errorMessage: state === 'error' ? errorMessage : undefined, play, pause, stop };
};

export default useAudioPlayback;
