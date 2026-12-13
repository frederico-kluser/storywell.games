/**
 * Smoke test do runtime offline: sobe o llama-server, pergunta ao d1-2B e
 * gera prosa com o LFM3-1.7B, tudo em 127.0.0.1, sem rede externa.
 *
 * Uso: `npx tsx offline/scripts/smoke-runtime.ts`
 *
 * @module offline/scripts/smoke-runtime
 */

import { startDecisionEngine, startTextEngine } from '../runtime/engine';
import { createDecisionProvider } from '../runtime/decision';
import { createTextProvider } from '../runtime/text';
import { resolveModel } from '../runtime/models';

async function main(): Promise<void> {
	const text = resolveModel('lfm3-1.7b');
	const decision = resolveModel('d1-2b');
	if (!text || !decision) throw new Error('modelos ausentes: rode offline/scripts/download-models.ts');

	const t0 = Date.now();
	const textEngine = await startTextEngine(text, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	console.log(`[text] engine pronto em ${Date.now() - t0} ms (${textEngine.endpoint.baseUrl})`);
	try {
		const provider = createTextProvider(textEngine);
		const started = Date.now();
		const result = await provider.generate({
			system: 'You are a terse assistant.',
			user: 'Respond with exactly: OK',
			maxTokens: 32,
			temperature: 0.1,
			thinking: false,
		});
		console.log(`[text] ${Date.now() - started} ms → "${result.text.trim()}"`);
		if (!result.text.trim()) throw new Error('LFM3 devolveu texto vazio com thinking desligado');
	} finally {
		await textEngine.stop();
	}

	const d0 = Date.now();
	const decisionEngine = await startDecisionEngine(decision, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	console.log(`[decision] engine pronto em ${Date.now() - d0} ms (${decisionEngine.endpoint.baseUrl})`);
	try {
		const provider = createDecisionProvider(decisionEngine);
		const started = Date.now();
		const result = await provider.decide({
			state:
				'A wounded ranger stands before a collapsed stone bridge at dusk. A hostile ferryman waits on the far bank. The player says: I swim across.',
			questions: {
				difficulty: {
					type: 'score',
					instructions: 'How hard is swimming across this river right now?',
					criteria: ['trivial', 'easy', 'moderate', 'hard', 'very hard', 'nearly impossible'],
				},
				impossible: { type: 'noul', instructions: 'Is swimming across impossible in this world?' },
				mode: {
					type: 'choice',
					instructions: 'Which scene mode fits this moment?',
					criteria: {
						exploration: 'travel, discovery, investigation',
						social: 'negotiation or dialogue',
						combat: 'active physical confrontation',
					},
				},
			},
		});
		console.log(`[decision] ${Date.now() - started} ms → ${JSON.stringify(result.answers)}`);
		if (!result.answers.difficulty || !result.answers.mode) throw new Error('d1 devolveu respostas incompletas');
	} finally {
		await decisionEngine.stop();
	}
}

main().catch((error) => {
	console.error(`[falhou] ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
