/**
 * Gera um JSON de exportação v3 para importar no app Electron via UI
 * ("Carregar Jornada"), sem passar pela criação de mundo.
 *
 * Uso: `npx tsx offline/scripts/write-import-fixture.ts`
 *
 * @module offline/scripts/write-import-fixture
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildScenario } from './scenario';

// Fica versionado junto do E2E para `npm run offline:e2e` funcionar num clone
// limpo; `.tmp` é gitignored e não serviria de fixture.
const outDir = join(process.cwd(), 'offline', 'scripts', 'fixtures');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'offline-import-fixture.json');
const payload = { version: 3, exportedAt: Date.now(), game: buildScenario() };
writeFileSync(out, JSON.stringify(payload, null, 2), 'utf8');
console.log(out);
