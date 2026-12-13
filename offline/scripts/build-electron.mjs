/**
 * Empacota main/preload do Electron com esbuild (CJS), sem electron-vite.
 *
 * O renderer NÃO é empacotado aqui: ele é o build do app web gerado por
 * `npm run build:desktop` (base relativa, `dist-desktop/`).
 *
 * @module offline/scripts/build-electron
 */

import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

mkdirSync('electron-dist', { recursive: true });

const common = {
	bundle: true,
	platform: 'node',
	target: 'node22',
	format: 'cjs',
	external: ['electron'],
	sourcemap: true,
	logLevel: 'info',
	// `import.meta` não existe em CJS; o runtime não depende dele em produção.
	define: { 'import.meta.url': '""' },
};

await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'electron-dist/main.cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'electron-dist/preload.cjs' });

console.log('[electron] main.cjs + preload.cjs prontos');
