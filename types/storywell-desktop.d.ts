import type { DecisionRequest, TextRequest } from '../services/offline/contracts';

/**
 * Ponte que o preload do Electron expõe ao renderer (`offline/electron/preload.ts`).
 * O site não tem esta ponte: `window.storywellDesktop` fica indefinido e nada
 * abaixo é usado.
 */
export interface StorywellDesktopModelStatus {
	id: string;
	label: string;
	role: string;
	quant: string;
	sizeBytes: number;
	installed: boolean;
	path: string | null;
	managed: boolean;
}

export interface StorywellDesktopStatus {
	platform: string;
	arch: string;
	version: string;
	offlineRoot: string;
	modelsDir: string;
	engineInstalled: boolean;
	models: StorywellDesktopModelStatus[];
	engines: { text: boolean; decision: boolean };
}

export interface StorywellDesktopModelProgress {
	modelId: string;
	downloaded: number;
	total: number;
	pct: number;
}

export interface StorywellDesktopApi {
	readonly version: number;
	readonly platform: string;
	status(): Promise<StorywellDesktopStatus>;
	ensureModels(): Promise<boolean>;
	startEngines(): Promise<{ text: boolean; decision: boolean }>;
	decision(request: DecisionRequest): Promise<unknown>;
	text(request: TextRequest): Promise<unknown>;
	onModelProgress(listener: (progress: StorywellDesktopModelProgress) => void): () => void;
}

declare global {
	interface Window {
		storywellDesktop?: StorywellDesktopApi;
	}
}

export {};
