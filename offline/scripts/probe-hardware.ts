/**
 * Sonda de hardware da edição offline: RAM, CPU, GPU e tier recomendado.
 *
 * Uso: `npx tsx offline/scripts/probe-hardware.ts [--json]`
 *
 * @module offline/scripts/probe-hardware
 */

import { execFileSync } from 'node:child_process';
import * as os from 'node:os';

export type OfflineTier = 0 | 1 | 2 | 3;

export interface HardwareReport {
	platform: string;
	arch: string;
	cpu: string;
	cores: number;
	logicalThreads: number;
	ramGB: number;
	gpus: Array<{ name: string; vramGB: number }>;
	tier: OfflineTier;
	recommendation: string;
	engineInstalled: boolean;
	models: { lfm3: boolean; d1: boolean };
}

function nvidiaGpus(): Array<{ name: string; vramGB: number }> {
	try {
		const raw = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], {
			encoding: 'utf8',
			timeout: 8000,
			windowsHide: true,
		});
		return raw
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter(Boolean)
			.map((line) => {
				const [name, memory] = line.split(',').map((part) => part.trim());
				return { name, vramGB: Math.round((Number(memory) / 1024) * 10) / 10 };
			});
	} catch {
		return [];
	}
}

function tierFor(ramGB: number, vramGB: number): OfflineTier {
	if (vramGB >= 8 && ramGB >= 16) return 3;
	if (vramGB >= 6 && ramGB >= 12) return 2;
	if (ramGB >= 12) return 1;
	return 0;
}

const RECOMMENDATION: Record<OfflineTier, string> = {
	0: 'LFM3 QAD-Q4_0 em CPU, contexto 4K, voz opcional desligada.',
	1: 'LFM3 Q4_K_M na GPU/CPU híbrida, contexto 8K, d1-2B em CPU.',
	2: 'LFM3 Q4_K_M na GPU, contexto 12K, d1-2B em CPU, imagem sob demanda.',
	3: 'LFM3 Q8_0 ou Q4_K_M na GPU, contexto 16K, d1-2B em CPU, imagem e voz locais.',
};

async function main(): Promise<void> {
	const { resolveModel } = await import('../runtime/models');
	const { resolveEngineExecutable } = await import('../runtime/engine');
	const cpus = os.cpus();
	const ramGB = Math.round(os.totalmem() / 1024 ** 3);
	const gpus = nvidiaGpus();
	// Sem nvidia-smi (Linux/Mac ou driver ausente), usa a maior VRAM informada.
	const vramGB = gpus.reduce((max, gpu) => Math.max(max, gpu.vramGB), 0);
	const tier = tierFor(ramGB, vramGB);
	const report: HardwareReport = {
		platform: process.platform,
		arch: process.arch,
		cpu: cpus[0]?.model?.trim() ?? 'unknown',
		cores: cpus.length,
		logicalThreads: os.availableParallelism?.() ?? cpus.length,
		ramGB,
		gpus,
		tier,
		recommendation: RECOMMENDATION[tier],
		engineInstalled: Boolean(resolveEngineExecutable()),
		models: { lfm3: Boolean(resolveModel('lfm3-1.7b')), d1: Boolean(resolveModel('d1-2b')) },
	};
	if (process.argv.includes('--json')) {
		console.log(JSON.stringify(report, null, 2));
		return;
	}
	console.log(`Plataforma: ${report.platform}-${report.arch}`);
	console.log(`CPU: ${report.cpu} (${report.cores} núcleos / ${report.logicalThreads} threads)`);
	console.log(`RAM: ${report.ramGB} GB`);
	console.log(
		`GPU: ${gpus.length ? gpus.map((gpu) => `${gpu.name} (${gpu.vramGB} GB)`).join(', ') : 'sem NVIDIA detectada'}`
	);
	console.log(`Tier: ${report.tier} — ${report.recommendation}`);
	console.log(`Motor llama-server: ${report.engineInstalled ? 'presente' : 'AUSENTE'}`);
	console.log(`Modelos: LFM3=${report.models.lfm3 ? 'ok' : 'falta'} d1=${report.models.d1 ? 'ok' : 'falta'}`);
}

void main();
