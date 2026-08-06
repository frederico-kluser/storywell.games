/**
 * Sound Service - Web Audio API based sound system
 *
 * Uses Web Audio API for zero-latency playback with support for:
 * - Pre-loading audio into memory
 * - Instant playback without delay
 * - Interrupting previous sounds on rapid clicks
 * - Touch device support
 *
 * The AudioContext is NOT created until the first user gesture
 * (click, touchstart, or keydown), complying with browser
 * autoplay policies. Call init() early to register the gesture
 * listener; preload() calls enqueue until the context is live.
 *
 * @module services/sound
 */

type SoundBuffer = {
	buffer: AudioBuffer;
	lastSource: AudioBufferSourceNode | null;
};

type PendingPreload = {
	name: string;
	url: string;
};

class SoundService {
	private audioContext: AudioContext | null = null;
	private sounds: Map<string, SoundBuffer> = new Map();
	private initialized = false;
	private initPromise: Promise<void> | null = null;
	private gestureListenerRegistered = false;
	private gestureHandler: (() => void) | null = null;
	private pendingPreloads: PendingPreload[] = [];
	private contextCreationPromise: Promise<void> | null = null;

	/**
	 * Schedule AudioContext creation for the first user gesture.
	 * Safe to call any number of times — no-op once scheduled.
	 * The actual AudioContext is only created inside a click /
	 * touchstart / keydown handler.
	 */
	async init(): Promise<void> {
		if (this.initialized) return;

		if (this.initPromise) {
			return this.initPromise;
		}

		this.initPromise = this._doInit();
		return this.initPromise;
	}

	private async _doInit(): Promise<void> {
		try {
			this._registerGestureListener();
			this.initialized = true;
			console.log('[SoundService] Init scheduled — waiting for user gesture to create AudioContext');
		} catch (error) {
			console.error('[SoundService] Failed to schedule init:', error);
		}
	}

	/**
	 * Register one-time listeners for the common first-interaction
	 * events. The first one to fire creates the AudioContext and
	 * tears down the other listeners.
	 */
	private _registerGestureListener(): void {
		if (this.gestureListenerRegistered) return;
		this.gestureListenerRegistered = true;

		this.gestureHandler = () => {
			this._removeGestureListeners();
			this._createAudioContext();
		};

		const events: Array<keyof HTMLElementEventMap> = ['click', 'touchstart', 'keydown'];
		events.forEach((event) => {
			document.addEventListener(event, this.gestureHandler!, { once: true });
		});
	}

	/**
	 * Remove gesture listeners that haven't fired yet.
	 * Called automatically after the first gesture, or by teardown().
	 */
	private _removeGestureListeners(): void {
		if (this.gestureHandler) {
			document.removeEventListener('click', this.gestureHandler);
			document.removeEventListener('touchstart', this.gestureHandler);
			document.removeEventListener('keydown', this.gestureHandler);
			this.gestureHandler = null;
		}
		this.gestureListenerRegistered = false;
	}

	/**
	 * Create the AudioContext, resume it if suspended, and process
	 * any preloads that were enqueued before the context existed.
	 * Idempotent — safe to call multiple times.
	 */
	private async _createAudioContext(): Promise<void> {
		if (this.audioContext) return;
		if (this.contextCreationPromise) return this.contextCreationPromise;

		this.contextCreationPromise = this._doCreateAudioContext();
		return this.contextCreationPromise;
	}

	private async _doCreateAudioContext(): Promise<void> {
		try {
			const AudioContextClass =
				window.AudioContext ||
				(window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

			if (!AudioContextClass) {
				console.warn('[SoundService] Web Audio API not supported');
				return;
			}

			this.audioContext = new AudioContextClass();

			if (this.audioContext.state === 'suspended') {
				await this.audioContext.resume();
			}

			console.log('[SoundService] AudioContext created and resumed');

			// Process any preloads that were queued before the context existed
			const queued = this.pendingPreloads.splice(0);
			for (const { name, url } of queued) {
				await this._doPreload(name, url);
			}
		} catch (error) {
			console.error('[SoundService] Failed to create AudioContext:', error);
		} finally {
			this.contextCreationPromise = null;
		}
	}

	/**
	 * Explicitly ensure the AudioContext exists.
	 * Call this from within a user-gesture handler when you know
	 * the gesture has already occurred (e.g. inside a click handler
	 * that fires after the one registered by init()).
	 */
	async ensureContext(): Promise<void> {
		await this._createAudioContext();
	}

	/**
	 * Pre-load a sound file into memory for instant playback.
	 *
	 * If the AudioContext hasn't been created yet (no user gesture
	 * has occurred), the preload is enqueued and will be processed
	 * automatically once the context is created.
	 *
	 * @param name - Identifier for the sound
	 * @param url - URL or path to the audio file
	 */
	async preload(name: string, url: string): Promise<void> {
		if (!this.audioContext) {
			// Enqueue for when the context becomes available
			// Avoid duplicates by removing any previous entry for the same name
			this.pendingPreloads = this.pendingPreloads.filter((p) => p.name !== name);
			this.pendingPreloads.push({ name, url });

			// Make sure the gesture listener is registered
			await this.init();
			return;
		}

		await this._doPreload(name, url);
	}

	/**
	 * Internal: execute the actual fetch + decode for a sound.
	 */
	private async _doPreload(name: string, url: string): Promise<void> {
		if (!this.audioContext) return;

		try {
			const response = await fetch(url);
			const arrayBuffer = await response.arrayBuffer();
			const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);

			this.sounds.set(name, {
				buffer: audioBuffer,
				lastSource: null,
			});

			console.log(`[SoundService] Preloaded sound: ${name}`);
		} catch (error) {
			console.error(`[SoundService] Failed to preload sound "${name}":`, error);
		}
	}

	/**
	 * Play a preloaded sound.
	 * If the sound is already playing, it will be stopped and restarted.
	 * This creates the "interrupt previous sound" behavior.
	 *
	 * @param name - Identifier of the preloaded sound
	 * @param volume - Volume level (0.0 to 1.0), defaults to 1.0
	 */
	play(name: string, volume: number = 1.0): void {
		if (!this.audioContext) {
			console.warn('[SoundService] Cannot play - AudioContext not available');
			return;
		}

		const sound = this.sounds.get(name);
		if (!sound) {
			console.warn(`[SoundService] Sound "${name}" not found. Did you preload it?`);
			return;
		}

		// Stop the previous instance if it's still playing (interruption behavior)
		if (sound.lastSource) {
			try {
				sound.lastSource.stop();
			} catch {
				// Source may have already stopped, ignore
			}
		}

		// Create a new source node for this playback
		const source = this.audioContext.createBufferSource();
		source.buffer = sound.buffer;

		// Create gain node for volume control
		const gainNode = this.audioContext.createGain();
		gainNode.gain.value = Math.max(0, Math.min(1, volume));

		// Connect: source -> gain -> destination
		source.connect(gainNode);
		gainNode.connect(this.audioContext.destination);

		// Start playback
		source.start(0);

		// Store reference to stop on next play
		sound.lastSource = source;

		// Clean up reference when playback ends
		source.onended = () => {
			if (sound.lastSource === source) {
				sound.lastSource = null;
			}
		};
	}

	/**
	 * Stop a currently playing sound.
	 * @param name - Identifier of the sound to stop
	 */
	stop(name: string): void {
		const sound = this.sounds.get(name);
		if (sound?.lastSource) {
			try {
				sound.lastSource.stop();
				sound.lastSource = null;
			} catch {
				// Already stopped
			}
		}
	}

	/**
	 * Resume AudioContext, or create it on-demand if it hasn't been
	 * created yet. Call this inside a user-gesture handler (e.g.
	 * pointerdown / click) when you need sounds to play.
	 */
	async resume(): Promise<void> {
		if (!this.audioContext) {
			await this._createAudioContext();
		}

		if (this.audioContext?.state === 'suspended') {
			await this.audioContext.resume();
		}
	}

	/**
	 * Check if the service is ready to play sounds.
	 */
	isReady(): boolean {
		return this.initialized && this.audioContext?.state === 'running';
	}

	/**
	 * Get current AudioContext state.
	 */
	getState(): AudioContextState | 'not-initialized' {
		return this.audioContext?.state ?? 'not-initialized';
	}

	/**
	 * Tears down the service: stops all active sources, clears
	 * buffers and pending preloads, closes the AudioContext, and
	 * removes any gesture listeners that haven't fired yet.
	 * Call this when the app is unloading or the service is no
	 * longer needed.
	 */
	async teardown(): Promise<void> {
		this.sounds.forEach((sound) => {
			if (sound.lastSource) {
				try {
					sound.lastSource.stop();
				} catch {
					// Already stopped
				}
				sound.lastSource = null;
			}
		});
		this.sounds.clear();
		this.pendingPreloads = [];

		if (this.audioContext) {
			try {
				await this.audioContext.close();
			} catch {
				// Ignore close errors
			}
			this.audioContext = null;
		}

		this.initialized = false;
		this.initPromise = null;
		this._removeGestureListeners();
		this.contextCreationPromise = null;
	}
}

// Export singleton instance
export const soundService = new SoundService();

// Sound identifiers
export const SOUNDS = {
	UI_CLICK: 'ui-click',
} as const;

export type SoundName = (typeof SOUNDS)[keyof typeof SOUNDS];
