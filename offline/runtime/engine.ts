/**
 * @fileoverview Ciclo de vida do `llama-server` na edição offline.
 *
 * O motor oficial do llama.cpp roda **fora do processo** (sidecar): um crash de
 * driver gráfico não derruba o app, e o mesmo binário serve prosa (`/v1/chat/
 * completions`) e decisão (`/v1/systemone`).
 *
 * Regras herdadas do Ondokai e mantidas aqui:
 * - bind só em `127.0.0.1`, porta efêmera;
 * - chave aleatória por spawn entregue no AMBIENTE do filho (nunca em argv);
 * - ambiente mínimo (sem herdar segredos);
 * - `--no-webui`, `--no-slots`, `--cache-ram 0`;
 * - `--sleep-idle-seconds` como rede de segurança se o app morrer sem matar o filho;
 * - limite de crashes em janela de tempo.
 *
 * @module offline/runtime/engine
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileSize, knownEngineCandidates } from './paths';
import type { OfflineModelFile, ResolvedModel } from './models';

const READY_TIMEOUT_MS = 120_000;
const MAX_CRASHES = 3;
const CRASH_WINDOW_MS = 5 * 60_000;

export interface EngineEndpoint {
	baseUrl: string;
	apiKey: string;
	modelId: string;
	pid: number | undefined;
}

export interface LlamaServerOptions {
	model: ResolvedModel;
	/** Executável explícito; sem ele, procura no catálogo de caminhos. */
	executable?: string;
	contextTokens?: number;
	/** Camadas na GPU. Texto: 99 (tudo). Decisão: 0 (CPU). */
	gpuLayers?: number;
	threads?: number;
	extraFlags?: string[];
	readyTimeoutMs?: number;
	env?: Record<string, string | undefined>;
	/** 0 desliga o auto-stop por ociosidade (testes). */
	idleTtlMs?: number;
}

export function resolveEngineExecutable(explicit?: string): string | null {
	if (explicit && fileSize(explicit) > 0) return explicit;
	for (const candidate of knownEngineCandidates()) {
		if (fileSize(candidate) > 0) return candidate;
	}
	return null;
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.unref();
		srv.on('error', reject);
		srv.listen(0, '127.0.0.1', () => {
			const address = srv.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			srv.close(() => (port ? resolve(port) : reject(new Error('no free port'))));
		});
	});
}

function threadsFor(asked?: number): number {
	if (asked && Number.isInteger(asked) && asked > 0) return asked;
	const cpus = os.cpus()?.length ?? 4;
	return Math.max(2, Math.min(8, cpus - 1));
}

/** Os argumentos do `llama-server` para um modelo. Puro, para teste. */
export function serverArgs(args: {
	model: OfflineModelFile;
	modelPath: string;
	port: number;
	contextTokens?: number;
	gpuLayers: number;
	threads: number;
	idleTtlMs: number;
	extraFlags?: string[];
}): string[] {
	return [
		'-m',
		args.modelPath,
		'--host',
		'127.0.0.1',
		'--port',
		String(args.port),
		'-c',
		String(args.contextTokens ?? args.model.contextTokens),
		'--parallel',
		'1',
		'-t',
		String(args.threads),
		'-ngl',
		String(args.gpuLayers),
		'--no-webui',
		'--no-slots',
		'--cache-ram',
		'0',
		'--sleep-idle-seconds',
		String(Math.max(60, Math.round(args.idleTtlMs / 1000) + 300)),
		...args.model.serverFlags,
		...(args.extraFlags ?? []),
	];
}

export class LlamaServer {
	private child: ChildProcess | null = null;
	private port = 0;
	private apiKey = '';
	private logTail: string[] = [];
	private crashes: number[] = [];
	private idleTimer: NodeJS.Timeout | null = null;
	private stopping = false;

	private constructor(
		private readonly options: LlamaServerOptions,
		private readonly executable: string
	) {}

	get endpoint(): EngineEndpoint {
		return {
			baseUrl: `http://127.0.0.1:${this.port}`,
			apiKey: this.apiKey,
			modelId: this.options.model.model.id,
			pid: this.child?.pid,
		};
	}

	get isRunning(): boolean {
		return Boolean(this.child && this.child.exitCode === null && !this.child.killed);
	}

	logs(): string[] {
		return [...this.logTail];
	}

	/** Sobe o motor e espera `/health`. */
	static async start(options: LlamaServerOptions): Promise<LlamaServer> {
		const executable = resolveEngineExecutable(options.executable);
		if (!executable) {
			throw new Error('ENGINE_NOT_FOUND: defina STORYWELL_LLAMA_SERVER ou rode offline/scripts/download-engine');
		}
		const server = new LlamaServer(options, executable);
		await server.spawn();
		return server;
	}

	private async spawn(): Promise<void> {
		const now = Date.now();
		this.crashes = this.crashes.filter((time) => now - time < CRASH_WINDOW_MS);
		if (this.crashes.length >= MAX_CRASHES) {
			throw new Error(`ENGINE_CRASH_LOOP: ${this.logTail.slice(-3).join(' | ')}`);
		}

		const model = this.options.model.model;
		const idleTtlMs = this.options.idleTtlMs ?? 10 * 60_000;
		this.port = await freePort();
		this.apiKey = randomBytes(24).toString('hex');
		const args = serverArgs({
			model,
			modelPath: this.options.model.path,
			port: this.port,
			contextTokens: this.options.contextTokens,
			gpuLayers: this.options.gpuLayers ?? (model.role === 'decision' ? 0 : 99),
			threads: threadsFor(this.options.threads),
			idleTtlMs,
			extraFlags: this.options.extraFlags,
		});

		const parent = this.options.env ?? process.env;
		const env: NodeJS.ProcessEnv = {
			LLAMA_API_KEY: this.apiKey,
			PATH: parent.PATH ?? '',
			...(parent.SystemRoot ? { SystemRoot: parent.SystemRoot } : {}),
			...(parent.TEMP ? { TEMP: parent.TEMP } : {}),
			...(parent.TMP ? { TMP: parent.TMP } : {}),
			...(parent.HOME ? { HOME: parent.HOME } : {}),
			...(parent.USERPROFILE ? { USERPROFILE: parent.USERPROFILE } : {}),
			...(parent.GGML_VK_VISIBLE_DEVICES ? { GGML_VK_VISIBLE_DEVICES: parent.GGML_VK_VISIBLE_DEVICES } : {}),
		};

		this.logTail = [];
		const child = spawn(this.executable, args, {
			cwd: path.dirname(this.executable),
			env,
			stdio: ['ignore', 'pipe', 'pipe'],
			windowsHide: true,
		});
		this.child = child;
		const capture = (chunk: Buffer): void => {
			for (const line of chunk.toString('utf8').split('\n')) {
				if (line.trim()) this.logTail.push(line.slice(0, 400));
			}
			if (this.logTail.length > 80) this.logTail.splice(0, this.logTail.length - 80);
		};
		child.stdout?.on('data', capture);
		child.stderr?.on('data', capture);
		child.once('error', (error) => {
			this.logTail.push(`spawn error: ${error.message}`.slice(0, 400));
			this.crashes.push(Date.now());
		});
		child.once('exit', () => {
			if (!this.stopping) this.crashes.push(Date.now());
			if (this.child === child) this.child = null;
		});

		await this.waitReady(this.options.readyTimeoutMs ?? READY_TIMEOUT_MS);
		if (idleTtlMs > 0) this.armIdle(idleTtlMs);
	}

	private async waitReady(timeoutMs: number): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			if (!this.isRunning) {
				throw new Error(`ENGINE_EXITED: ${this.logTail.slice(-4).join(' | ')}`);
			}
			try {
				const res = await fetch(`${this.endpoint.baseUrl}/health`, {
					headers: { Authorization: `Bearer ${this.apiKey}` },
				});
				if (res.ok) return;
			} catch {
				/* ainda não escutou */
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		await this.stop();
		throw new Error(`ENGINE_TIMEOUT: ${Math.round(timeoutMs / 1000)}s`);
	}

	private armIdle(idleTtlMs: number): void {
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = setTimeout(() => void this.stop(), idleTtlMs);
		this.idleTimer.unref?.();
	}

	private headers(): Record<string, string> {
		return { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` };
	}

	/** POST JSON no servidor; erro HTTP vira `ENGINE_HTTP_<status>: <corpo>`. */
	async post<T>(route: string, body: unknown, signal?: AbortSignal): Promise<T> {
		const res = await fetch(`${this.endpoint.baseUrl}${route}`, {
			method: 'POST',
			headers: this.headers(),
			body: JSON.stringify(body),
			signal,
		});
		if (!res.ok) {
			const text = await res.text().catch(() => '');
			throw new Error(`ENGINE_HTTP_${res.status}: ${text.slice(0, 400)}`);
		}
		return (await res.json()) as T;
	}

	async stop(): Promise<void> {
		this.stopping = true;
		if (this.idleTimer) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
		const child = this.child;
		this.child = null;
		if (!child || child.exitCode !== null) return;
		try {
			child.kill('SIGTERM');
		} catch {
			/* já saiu */
		}
		const gone = new Promise<void>((resolve) => {
			const timer = setTimeout(resolve, 3000);
			timer.unref?.();
			child.once('exit', () => {
				clearTimeout(timer);
				resolve();
			});
		});
		await gone;
		if (child.exitCode === null) {
			try {
				child.kill('SIGKILL');
			} catch {
				/* já saiu */
			}
		}
	}
}

/** Sobe o motor de prosa (LFM3 na GPU). */
export function startTextEngine(model: ResolvedModel, options: Partial<LlamaServerOptions> = {}): Promise<LlamaServer> {
	return LlamaServer.start({ model, gpuLayers: 99, contextTokens: 8192, ...options });
}

/** Sobe o motor de decisão (d1 em CPU por padrão). */
export function startDecisionEngine(
	model: ResolvedModel,
	options: Partial<LlamaServerOptions> = {}
): Promise<LlamaServer> {
	return LlamaServer.start({ model, gpuLayers: 0, contextTokens: 8192, ...options });
}
