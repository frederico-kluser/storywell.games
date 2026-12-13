/**
 * Smoke test do Electron: abre a janela com o renderer real, confere que o
 * preload expôs `window.storywellDesktop` e que o app montou, imprime SMOKE_OK
 * e encerra.
 *
 * @module offline/scripts/run-electron-smoke
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const electronBinary =
	process.platform === 'win32'
		? join('node_modules', 'electron', 'dist', 'electron.exe')
		: join('node_modules', '.bin', 'electron');

if (!existsSync(electronBinary)) {
	console.error('[smoke] electron não instalado — rode `npm install` em offline/');
	process.exit(1);
}

const mode = process.argv.includes('--engines') ? 'engines' : '1';
const timeoutMs = mode === 'engines' ? 180_000 : 60_000;
const child = spawn(electronBinary, ['.'], {
	cwd: process.cwd(),
	env: { ...process.env, STORYWELL_SMOKE: mode, ELECTRON_ENABLE_LOGGING: '1' },
	stdio: ['ignore', 'pipe', 'pipe'],
	windowsHide: true,
});

let output = '';
let settled = false;
const finish = (code) => {
	if (settled) return;
	settled = true;
	clearTimeout(timer);
	try {
		child.kill();
	} catch {
		/* já saiu */
	}
	console.log(output.trim());
	process.exit(code);
};

const timer = setTimeout(() => {
	console.error('[smoke] timeout de 60 s');
	finish(1);
}, timeoutMs);

const onData = (chunk) => {
	const text = chunk.toString('utf8');
	output += text;
	process.stdout.write(text);
	if (text.includes('SMOKE_OK')) finish(0);
	if (text.includes('SMOKE_FAIL') || text.includes('SMOKE_ERROR')) finish(1);
};
child.stdout?.on('data', onData);
child.stderr?.on('data', onData);
child.on('exit', (code) => {
	if (!settled) {
		console.error(`[smoke] electron saiu com ${code} antes do veredito`);
		finish(code === 0 ? 1 : (code ?? 1));
	}
});
