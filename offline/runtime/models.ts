/**
 * @fileoverview Catálogo e download verificado dos modelos da edição offline.
 *
 * Os modelos são os do produto (LFM3-1.7B para prosa e d1-2B para decisão),
 * fixados por revisão do Hugging Face e sha256. O download é resumível e só
 * aceita o arquivo com o hash esperado — nunca inicia uma campanha com um GGUF
 * truncado.
 *
 * Os GGUF ficam em `offline/models/` (gitignored). O laboratório também aceita
 * os arquivos já existentes na máquina (LM Studio/Ondokai), desde que o tamanho
 * bata; `--verify` confere o sha256 completo.
 *
 * @module offline/runtime/models
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileSize, knownModelCandidates, modelsDir } from './paths';

export type OfflineModelId = 'lfm3-1.7b' | 'd1-2b';

export interface OfflineModelFile {
	id: OfflineModelId;
	label: string;
	role: 'text' | 'decision';
	quant: string;
	fileName: string;
	sizeBytes: number;
	sha256: string;
	hfRepo: string;
	hfRevision: string;
	/** Contexto que o motor carrega por padrão. */
	contextTokens: number;
	/** Flags extras do llama-server para este modelo. */
	serverFlags: string[];
	/** Contexto mostrado na UI/decisão. */
	description: string;
}

const HF = 'https://huggingface.co';

export const OFFLINE_MODELS: Record<OfflineModelId, OfflineModelFile> = {
	'lfm3-1.7b': {
		id: 'lfm3-1.7b',
		label: 'LFM3-1.7B (Q4_K_M)',
		role: 'text',
		quant: 'Q4_K_M',
		fileName: 'LFM3-1.7B-Q4_K_M.gguf',
		sizeBytes: 1099627808,
		sha256: '3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4',
		hfRepo: 'LiquidAI/LFM3-1.7B-GGUF',
		hfRevision: 'bad5729bba61d076fff20d2548e62526665af215',
		contextTokens: 8192,
		serverFlags: [],
		description: 'Prosa e JSON do Mestre; 256K de contexto nativo, 1,1 GB em Q4_K_M.',
	},
	'd1-2b': {
		id: 'd1-2b',
		label: 'd1-2B (Q4_K_M)',
		role: 'decision',
		quant: 'Q4_K_M',
		fileName: 'd1-2B-Q4_K_M.gguf',
		sizeBytes: 1099629888,
		sha256: 'adca5789ad30ae6027e8e936749bb9f19673097492ab26fa1c5b69643ca50b4b',
		hfRepo: 'LiquidAI/d1-2B-GGUF',
		hfRevision: 'e968f6575f0d4fad928312d7af15cad90fd365c0',
		contextTokens: 8192,
		serverFlags: ['-b', '8192', '-ub', '8192'],
		description: 'Decisor local (noul/choice/score) em um forward pass; 1,1 GB em Q4.',
	},
};

export const MODEL_IDS: OfflineModelId[] = ['lfm3-1.7b', 'd1-2b'];

export function modelUrl(model: OfflineModelFile): string {
	return `${HF}/${model.hfRepo}/resolve/${model.hfRevision}/${model.fileName}`;
}

export interface ResolvedModel {
	model: OfflineModelFile;
	path: string;
	/** `false` quando veio de outro diretório (LM Studio/Ondokai). */
	managed: boolean;
}

/** Acha um modelo instalado (tamanho exato) sem baixar nada. */
export function resolveModel(id: OfflineModelId): ResolvedModel | null {
	const model = OFFLINE_MODELS[id];
	for (const candidate of knownModelCandidates(model.fileName)) {
		if (fileSize(candidate) === model.sizeBytes) {
			return { model, path: candidate, managed: candidate.startsWith(modelsDir()) };
		}
	}
	return null;
}

export async function sha256File(filePath: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(fs.createReadStream(filePath), hash);
	return hash.digest('hex');
}

/** Confere o sha256 completo (lento em disco; use em teste/release). */
export async function verifyModel(id: OfflineModelId, filePath?: string): Promise<boolean> {
	const model = OFFLINE_MODELS[id];
	const resolved = filePath ?? resolveModel(id)?.path;
	if (!resolved) return false;
	if (fileSize(resolved) !== model.sizeBytes) return false;
	return (await sha256File(resolved)) === model.sha256;
}

export interface DownloadProgress {
	modelId: OfflineModelId;
	downloaded: number;
	total: number;
	pct: number;
}

export interface EnsureModelOptions {
	/** false = só procura; não baixa (útil em teste sem rede). */
	allowDownload?: boolean;
	onProgress?: (progress: DownloadProgress) => void;
	/** Impede o download (teste). */
	signal?: AbortSignal;
}

async function downloadResumable(
	url: string,
	dest: string,
	expectedSize: number,
	onProgress: (downloaded: number, total: number) => void,
	signal?: AbortSignal
): Promise<void> {
	await fsp.mkdir(path.dirname(dest), { recursive: true });
	const part = `${dest}.part`;
	let start = 0;
	try {
		start = (await fsp.stat(part)).size;
	} catch {
		start = 0;
	}
	if (start > expectedSize) {
		await fsp.rm(part, { force: true });
		start = 0;
	}
	if (start === expectedSize) {
		await fsp.rename(part, dest);
		return;
	}

	const headers: Record<string, string> = start > 0 ? { Range: `bytes=${start}-` } : {};
	const res = await fetch(url, { headers, signal, redirect: 'follow' });
	if (!res.ok || !res.body) {
		throw new Error(`HTTP_${res.status}: ${url}`);
	}
	const total = Number(res.headers.get('content-length') ?? 0) + start || expectedSize;
	const out = fs.createWriteStream(part, { flags: start > 0 ? 'a' : 'w' });
	let downloaded = start;
	let lastReport = 0;
	const body = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
	body.on('data', (chunk: Buffer) => {
		downloaded += chunk.length;
		if (downloaded - lastReport > 32 * 1024 * 1024 || downloaded === total) {
			lastReport = downloaded;
			onProgress(downloaded, total);
		}
	});
	await pipeline(body, out);
	if (downloaded !== expectedSize) {
		throw new Error(`DOWNLOAD_SIZE_MISMATCH: ${downloaded} != ${expectedSize}`);
	}
	await fsp.rename(part, dest);
}

/**
 * Garante um modelo no diretório gerenciado. Já instalado (tamanho exato) →
 * devolve. Se não, baixa do HF (resumível) e confere o sha256.
 */
export async function ensureModel(id: OfflineModelId, options: EnsureModelOptions = {}): Promise<ResolvedModel> {
	const installed = resolveModel(id);
	if (installed) return installed;
	if (options.allowDownload === false) {
		throw new Error(`MODEL_NOT_INSTALLED: ${id}`);
	}
	const model = OFFLINE_MODELS[id];
	const dest = path.join(modelsDir(), model.fileName);
	const url = modelUrl(model);
	await downloadResumable(
		url,
		dest,
		model.sizeBytes,
		(downloaded, total) =>
			options.onProgress?.({
				modelId: id,
				downloaded,
				total,
				pct: total > 0 ? Math.round((downloaded / total) * 100) : 0,
			}),
		options.signal
	);
	const digest = await sha256File(dest);
	if (digest !== model.sha256) {
		await fsp.rm(dest, { force: true });
		throw new Error(`MODEL_SHA256_MISMATCH: ${id} ${digest}`);
	}
	return { model, path: dest, managed: true };
}
