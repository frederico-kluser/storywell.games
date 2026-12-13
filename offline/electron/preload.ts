/**
 * @fileoverview API segura exposta ao renderer (`window.storywellDesktop`).
 *
 * O renderer nunca fala direto com o llama-server nem recebe o binário: cada
 * chamada atravessa o IPC e é validada no main. `contextIsolation` está ligado;
 * este preload é a única ponte.
 *
 * @module offline/electron/preload
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { DecisionRequest, TextRequest } from '../../services/offline/contracts';

export interface OfflineModelStatus {
	id: string;
	label: string;
	role: string;
	quant: string;
	sizeBytes: number;
	installed: boolean;
	path: string | null;
	managed: boolean;
}

export interface OfflineStatus {
	platform: string;
	arch: string;
	version: string;
	offlineRoot: string;
	modelsDir: string;
	engineInstalled: boolean;
	models: OfflineModelStatus[];
	engines: { text: boolean; decision: boolean };
}

export interface ModelProgress {
	modelId: string;
	downloaded: number;
	total: number;
	pct: number;
}

export interface StorywellDesktopApi {
	readonly version: 1;
	readonly platform: string;
	status(): Promise<OfflineStatus>;
	ensureModels(): Promise<boolean>;
	startEngines(): Promise<{ text: boolean; decision: boolean }>;
	decision(request: DecisionRequest): Promise<unknown>;
	text(request: TextRequest): Promise<unknown>;
	onModelProgress(listener: (progress: ModelProgress) => void): () => void;
}

const api: StorywellDesktopApi = {
	version: 1,
	platform: process.platform,
	status: () => ipcRenderer.invoke('offline:status') as Promise<OfflineStatus>,
	ensureModels: () => ipcRenderer.invoke('offline:models:ensure') as Promise<boolean>,
	startEngines: () => ipcRenderer.invoke('offline:engines:start') as Promise<{ text: boolean; decision: boolean }>,
	decision: (request) => ipcRenderer.invoke('offline:decision', request) as Promise<unknown>,
	text: (request) => ipcRenderer.invoke('offline:text', request) as Promise<unknown>,
	onModelProgress: (listener) => {
		const handler = (_event: unknown, progress: ModelProgress): void => listener(progress);
		ipcRenderer.on('offline:model-progress', handler);
		return () => ipcRenderer.removeListener('offline:model-progress', handler);
	},
};

contextBridge.exposeInMainWorld('storywellDesktop', api);
