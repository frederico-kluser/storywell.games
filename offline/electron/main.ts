/**
 * @fileoverview Processo principal do Electron — casca mínima da edição offline.
 *
 * Copiado/adaptado do shell do Ondokai (`monorepo/poc/electron-huu/electron/main`):
 * mesma postura de segurança (contextIsolation, nodeIntegration desligado,
 * negação de navegação/janelas externas, CSP) e o mesmo padrão de sidecar:
 * o llama-server roda fora do processo, em 127.0.0.1.
 *
 * O renderer é o build do app web (`dist-desktop/`), servido por um HTTP local
 * efêmero — assim `type="module"` funciona sem depender de `file://`.
 *
 * @module offline/electron/main
 */

import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import { LlamaServer, resolveEngineExecutable, startDecisionEngine, startTextEngine } from '../runtime/engine';
import { createDecisionProvider } from '../runtime/decision';
import { resolveModel, ensureModel, OFFLINE_MODELS, MODEL_IDS, type OfflineModelId } from '../runtime/models';
import { modelsDir, offlineRoot, repoRoot } from '../runtime/paths';
import { createTextProvider } from '../runtime/text';
import type { DecisionRequest, TextRequest } from '../../services/offline/contracts';

const SMOKE = process.env.STORYWELL_SMOKE ?? '';
const DEV_URL = process.env.STORYWELL_RENDERER_URL || '';

let mainWindow: BrowserWindow | null = null;
let staticServer: http.Server | null = null;
let textServer: LlamaServer | null = null;
let decisionServer: LlamaServer | null = null;
let shuttingDown = false;

function rendererDir(): string {
	return process.env.STORYWELL_RENDERER_DIR
		? path.resolve(process.env.STORYWELL_RENDERER_DIR)
		: path.join(repoRoot(), 'dist-desktop');
}

const MIME: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.woff2': 'font/woff2',
	'.wav': 'audio/wav',
	'.mp3': 'audio/mpeg',
	'.ogg': 'audio/ogg',
};

/** Servidor estático mínimo, só em 127.0.0.1 e só para o build do renderer. */
function startStaticServer(dir: string): Promise<{ url: string; server: http.Server }> {
	return new Promise((resolve, reject) => {
		const server = http.createServer((req, res) => {
			const requestPath = decodeURIComponent((req.url || '/').split('?')[0]);
			const relative = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/+/, '');
			const filePath = path.resolve(dir, relative);
			// Nunca sai da pasta do renderer.
			if (!filePath.startsWith(path.resolve(dir))) {
				res.writeHead(403).end('forbidden');
				return;
			}
			fs.readFile(filePath, (error, data) => {
				if (error) {
					res.writeHead(404).end('not found');
					return;
				}
				res.writeHead(200, {
					'Content-Type': MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
				});
				res.end(data);
			});
		});
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			if (!address || typeof address !== 'object') {
				reject(new Error('no port'));
				return;
			}
			resolve({ url: `http://127.0.0.1:${address.port}`, server });
		});
	});
}

function applyCsp(): void {
	const csp = [
		"default-src 'self'",
		"script-src 'self'",
		"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
		"font-src 'self' data: https://fonts.gstatic.com",
		"img-src 'self' data: blob:",
		"media-src 'self' data: blob:",
		"connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*",
		"object-src 'none'",
		"base-uri 'none'",
		"frame-ancestors 'none'",
	].join('; ');
	session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
		callback({
			responseHeaders: {
				...details.responseHeaders,
				'Content-Security-Policy': [csp],
			},
		});
	});
}

async function createWindow(): Promise<void> {
	const dir = rendererDir();
	if (!fs.existsSync(path.join(dir, 'index.html'))) {
		throw new Error(`RENDERER_MISSING: ${path.join(dir, 'index.html')} — rode \`npm run build:desktop\``);
	}
	if (!DEV_URL) {
		const started = await startStaticServer(dir);
		staticServer = started.server;
	}
	const targetUrl = DEV_URL || `http://127.0.0.1:${(staticServer!.address() as { port: number }).port}/index.html`;

	return new Promise((resolve, reject) => {
		const window = new BrowserWindow({
			width: 1280,
			height: 900,
			minWidth: 960,
			minHeight: 600,
			show: false,
			backgroundColor: '#f5f5f4',
			title: 'storywell.games — Offline',
			webPreferences: {
				preload: path.join(__dirname, 'preload.cjs'),
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: false,
				webSecurity: true,
				spellcheck: false,
			},
		});
		mainWindow = window;
		window.once('ready-to-show', () => window.show());
		window.webContents.setWindowOpenHandler(({ url: openUrl }) => {
			void shell.openExternal(openUrl);
			return { action: 'deny' };
		});
		window.webContents.on('will-navigate', (event, navigationUrl) => {
			const allowed = DEV_URL || targetUrl;
			if (!navigationUrl.startsWith(allowed)) event.preventDefault();
		});
		window.webContents.on('did-fail-load', (_event, code, description) => {
			reject(new Error(`RENDERER_LOAD_FAILED: ${code} ${description}`));
		});
		window.webContents.once('did-finish-load', () => resolve());
		window.loadURL(DEV_URL || targetUrl).catch(reject);
	});
}

async function getTextServer(): Promise<LlamaServer> {
	if (textServer?.isRunning) return textServer;
	const model = resolveModel('lfm3-1.7b');
	if (!model) throw new Error('MODEL_NOT_INSTALLED: lfm3-1.7b');
	textServer = await startTextEngine(model, { idleTtlMs: 10 * 60_000 });
	return textServer;
}

async function getDecisionServer(): Promise<LlamaServer> {
	if (decisionServer?.isRunning) return decisionServer;
	const model = resolveModel('d1-2b');
	if (!model) throw new Error('MODEL_NOT_INSTALLED: d1-2b');
	decisionServer = await startDecisionEngine(model, { idleTtlMs: 10 * 60_000 });
	return decisionServer;
}

async function stopEngines(): Promise<void> {
	await Promise.allSettled([textServer?.stop(), decisionServer?.stop()]);
	textServer = null;
	decisionServer = null;
}

/** Só aceita IPC vindo da janela do próprio app. */
function trustedSender(frameUrl: string | undefined): boolean {
	if (!frameUrl) return false;
	return frameUrl.startsWith('http://127.0.0.1:') || frameUrl.startsWith('file://');
}

function registerIpc(): void {
	ipcMain.handle('offline:status', () => ({
		platform: process.platform,
		arch: process.arch,
		version: app.getVersion(),
		offlineRoot: offlineRoot(),
		modelsDir: modelsDir(),
		engineInstalled: Boolean(resolveEngineExecutable()),
		models: MODEL_IDS.map((id: OfflineModelId) => {
			const entry = OFFLINE_MODELS[id];
			const resolved = resolveModel(id);
			return {
				id,
				label: entry.label,
				role: entry.role,
				quant: entry.quant,
				sizeBytes: entry.sizeBytes,
				installed: Boolean(resolved),
				path: resolved?.path ?? null,
				managed: resolved?.managed ?? false,
			};
		}),
		engines: {
			text: Boolean(textServer?.isRunning),
			decision: Boolean(decisionServer?.isRunning),
		},
	}));

	ipcMain.handle('offline:models:ensure', async (event) => {
		if (!trustedSender(event.senderFrame?.url)) throw new Error('UNTRUSTED_SENDER');
		for (const id of MODEL_IDS) {
			const resolved = await ensureModel(id, {
				onProgress: (progress) => event.sender.send('offline:model-progress', progress),
			});
			if (!resolved) throw new Error(`MODEL_NOT_INSTALLED: ${id}`);
		}
		return true;
	});

	ipcMain.handle('offline:engines:start', async (event) => {
		if (!trustedSender(event.senderFrame?.url)) throw new Error('UNTRUSTED_SENDER');
		await Promise.all([getTextServer(), getDecisionServer()]);
		return { text: textServer?.isRunning ?? false, decision: decisionServer?.isRunning ?? false };
	});

	ipcMain.handle('offline:decision', async (event, request: DecisionRequest) => {
		if (!trustedSender(event.senderFrame?.url)) throw new Error('UNTRUSTED_SENDER');
		const server = await getDecisionServer();
		return createDecisionProvider(server).decide(request);
	});

	ipcMain.handle('offline:text', async (event, request: TextRequest) => {
		if (!trustedSender(event.senderFrame?.url)) throw new Error('UNTRUSTED_SENDER');
		const server = await getTextServer();
		return createTextProvider(server).generate(request);
	});
}

async function runSmoke(): Promise<void> {
	const window = mainWindow;
	if (!window) throw new Error('SMOKE_NO_WINDOW');
	const result = await window.webContents.executeJavaScript(
		`JSON.stringify({ title: document.title, bridge: typeof window.storywellDesktop, root: !!document.querySelector('#root') })`
	);
	const parsed = JSON.parse(result) as { title: string; bridge: string; root: boolean };
	const status = {
		engineInstalled: Boolean(resolveEngineExecutable()),
		models: MODEL_IDS.map((id) => ({ id, installed: Boolean(resolveModel(id)) })),
	};
	console.log(`SMOKE_RESULT ${JSON.stringify({ ...parsed, status })}`);
	let engineResult: unknown = null;
	if (SMOKE === 'engines') {
		engineResult = await window.webContents.executeJavaScript(`(async () => {
			await window.storywellDesktop.startEngines();
			const text = await window.storywellDesktop.text({
				system: 'You are a terse assistant.',
				user: 'Respond with exactly: OK',
				maxTokens: 24,
				temperature: 0.1,
				thinking: false
			});
			const decision = await window.storywellDesktop.decision({
				state: 'A player stands at a broken bridge at dusk.',
				questions: { sky: { type: 'noul', instructions: 'Is the sky blue?' } }
			});
			return { text: text.text, decision: decision.answers };
		})()`);
		console.log(`SMOKE_ENGINES ${JSON.stringify(engineResult)}`);
		const typed = engineResult as { text?: string; decision?: unknown };
		if (!typed.text || !String(typed.text).trim()) {
			console.log('SMOKE_FAIL');
			app.exit(1);
			return;
		}
	}
	if (parsed.bridge === 'object' && parsed.root) {
		console.log('SMOKE_OK');
		app.exit(0);
	} else {
		console.log('SMOKE_FAIL');
		app.exit(1);
	}
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
	app.quit();
} else {
	app.on('second-instance', () => {
		if (mainWindow) {
			if (mainWindow.isMinimized()) mainWindow.restore();
			mainWindow.focus();
		}
	});

	app.whenReady().then(async () => {
		applyCsp();
		registerIpc();
		await createWindow();
		if (SMOKE) {
			// Deixa o React montar antes de medir.
			setTimeout(() => {
				runSmoke().catch((error) => {
					console.error(`SMOKE_ERROR ${error instanceof Error ? error.message : String(error)}`);
					app.exit(1);
				});
			}, 1500);
		}
		app.on('activate', () => {
			if (!BrowserWindow.getAllWindows().length) void createWindow();
		});
	});

	app.on('window-all-closed', () => {
		if (process.platform !== 'darwin') app.quit();
	});

	app.on('before-quit', (event) => {
		if (shuttingDown) return;
		shuttingDown = true;
		event.preventDefault();
		void Promise.allSettled([
			stopEngines(),
			new Promise<void>((resolve) => staticServer?.close(() => resolve()) ?? resolve()),
		]).then(() => app.exit(0));
	});
}
