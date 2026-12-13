/**
 * @fileoverview Diretórios da edição offline.
 *
 * Tudo é resolvido por variável de ambiente primeiro, para o laboratório/teste
 * apontar para outro lugar sem mexer no código:
 *
 *   STORYWELL_OFFLINE_ROOT        raiz da área offline (default: <repo>/offline)
 *   STORYWELL_OFFLINE_MODELS_DIR  onde ficam os GGUF
 *   STORYWELL_OFFLINE_ENGINE_DIR  onde ficam os binários do llama-server
 *   STORYWELL_LLAMA_SERVER        caminho explícito do llama-server(.exe)
 *
 * @module offline/runtime/paths
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Acha a pasta `offline/` sem depender de `import.meta.url` — o mesmo módulo
 * roda via `tsx` (ESM) e dentro do bundle CJS do Electron. O marcador é a
 * própria pasta `runtime/`.
 */
function detectOfflineRoot(): string {
	const cwd = process.cwd();
	if (fs.existsSync(path.join(cwd, 'offline', 'runtime'))) return path.join(cwd, 'offline');
	if (fs.existsSync(path.join(cwd, 'runtime'))) return cwd;
	return path.resolve(cwd, 'offline');
}

/** `<repo>/offline` (este arquivo está em `offline/runtime/`). */
export function offlineRoot(): string {
	return process.env.STORYWELL_OFFLINE_ROOT ? path.resolve(process.env.STORYWELL_OFFLINE_ROOT) : detectOfflineRoot();
}

export function repoRoot(): string {
	return path.resolve(offlineRoot(), '..');
}

export function modelsDir(): string {
	return process.env.STORYWELL_OFFLINE_MODELS_DIR
		? path.resolve(process.env.STORYWELL_OFFLINE_MODELS_DIR)
		: path.join(offlineRoot(), 'models');
}

export function engineDir(): string {
	return process.env.STORYWELL_OFFLINE_ENGINE_DIR
		? path.resolve(process.env.STORYWELL_OFFLINE_ENGINE_DIR)
		: path.join(offlineRoot(), 'engine');
}

/** `llama-server.exe` no Windows, `llama-server` no resto. */
export function engineExecutableName(): string {
	return process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
}

export function exists(filePath: string): boolean {
	try {
		return fs.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

export function fileSize(filePath: string): number {
	try {
		return fs.statSync(filePath).size;
	} catch {
		return 0;
	}
}

/** Nome do build do motor nesta máquina (informativo; o binário pode vir de outro lugar). */
export function engineBuildDirName(): string {
	const platform = process.platform === 'win32' ? 'win32' : process.platform;
	return `b11960-${platform}-${process.arch}-vulkan`;
}

/** Candidatos conhecidos nesta máquina (o motor do Ondokai já instalado). */
export function knownEngineCandidates(): string[] {
	const fromEnv = process.env.STORYWELL_LLAMA_SERVER ? [path.resolve(process.env.STORYWELL_LLAMA_SERVER)] : [];
	const appData = process.env.APPDATA ?? '';
	return [
		...fromEnv,
		path.join(engineDir(), engineBuildDirName(), engineExecutableName()),
		path.join(engineDir(), engineExecutableName()),
		...(appData
			? [
					path.join(appData, 'ondokai', 'local-engine', 'b11960-win32-x64-vulkan', engineExecutableName()),
					path.join(appData, 'ondokai', 'local-engine', 'b11960-win32-x64-cpu', engineExecutableName()),
				]
			: []),
	];
}

/** Candidatos de GGUF já baixados por outras ferramentas nesta máquina. */
export function knownModelCandidates(fileName: string): string[] {
	const home = process.env.USERPROFILE ?? process.env.HOME ?? '';
	return [
		path.join(modelsDir(), fileName),
		...(home
			? [
					path.join(home, '.lmstudio', 'models', 'LiquidAI', 'LFM3-1.7B-GGUF', fileName),
					path.join(home, '.cache', 'ondokai-dev', 'models', fileName),
				]
			: []),
	];
}
