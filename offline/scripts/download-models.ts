/**
 * Baixa (ou confere) os modelos da edição offline.
 *
 * Uso:
 *   npx tsx offline/scripts/download-models.ts
 *   npx tsx offline/scripts/download-models.ts --verify
 *   npx tsx offline/scripts/download-models.ts lfm3-1.7b
 *
 * Os GGUF ficam em `offline/models/` (gitignored). Se já existir uma cópia
 * válida do LM Studio/Ondokai, ela é usada; `--verify` confere o sha256.
 *
 * @module offline/scripts/download-models
 */

import {
	MODEL_IDS,
	OFFLINE_MODELS,
	ensureModel,
	resolveModel,
	verifyModel,
	type OfflineModelId,
} from '../runtime/models';
import { modelsDir } from '../runtime/paths';

const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify');
const requested = args.filter((arg) => !arg.startsWith('--')) as OfflineModelId[];
const ids = requested.length ? requested : MODEL_IDS;

function human(bytes: number): string {
	return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
}

async function main(): Promise<void> {
	console.log(`[models] diretório: ${modelsDir()}`);
	for (const id of ids) {
		if (!OFFLINE_MODELS[id]) {
			throw new Error(`modelo desconhecido: ${id} (use ${MODEL_IDS.join(', ')})`);
		}
		if (verifyOnly) {
			const ok = await verifyModel(id);
			console.log(`[verify] ${id}: ${ok ? 'OK' : 'FALHOU'}`);
			if (!ok) process.exitCode = 1;
			continue;
		}
		const existing = resolveModel(id);
		if (existing) {
			console.log(`[presente] ${id}: ${existing.path} (${human(existing.model.sizeBytes)})`);
			const ok = await verifyModel(id, existing.path);
			if (!ok) {
				console.error(`[erro] ${id}: sha256 não confere — apague o arquivo e rode de novo`);
				process.exitCode = 1;
			}
			continue;
		}
		const model = OFFLINE_MODELS[id];
		console.log(`[baixando] ${id} ${model.quant} ${human(model.sizeBytes)} de ${model.hfRepo}`);
		let lastPct = -1;
		const resolved = await ensureModel(id, {
			onProgress: (progress) => {
				if (progress.pct === lastPct) return;
				lastPct = progress.pct;
				process.stdout.write(`\r  ${progress.pct}% (${human(progress.downloaded)}/${human(progress.total)})`);
			},
		});
		process.stdout.write('\n');
		const ok = await verifyModel(id, resolved.path);
		console.log(`[ok] ${id}: ${resolved.path} sha256=${ok ? 'verificado' : 'FALHOU'}`);
		if (!ok) process.exitCode = 1;
	}
}

main().catch((error) => {
	console.error(`[erro] ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
