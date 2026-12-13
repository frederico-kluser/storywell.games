/**
 * Integração da CRIAÇÃO DE MUNDO offline: três chamadas reais ao LFM3-1.7B
 * (blueprint, jogador/NPCs, abertura/grid) e validação do `GMResponse`.
 *
 * Uso: `npx tsx offline/scripts/offline-create-test.ts`
 *
 * @module offline/scripts/offline-create-test
 */

import { initializeOfflineWorld } from '../../services/offline/world/createWorld';
import { startTextEngine } from '../runtime/engine';
import { resolveModel } from '../runtime/models';
import { createTextProvider } from '../runtime/text';

function assert(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function main(): Promise<void> {
	const model = resolveModel('lfm3-1.7b');
	if (!model) throw new Error('modelo ausente: rode `npm run offline:models`');
	const engine = await startTextEngine(model, { idleTtlMs: 0, readyTimeoutMs: 120_000 });
	try {
		const started = Date.now();
		const result = await initializeOfflineWorld({
			config: {
				universeName: 'Vale de Meridian',
				universeType: 'original',
				playerName: 'Íris, a Andarilha',
				playerDesc: 'Cartógrafa de estradas afogadas, casaco encharcado, mapa de sal nas mãos.',
				startSituation: 'Uma ponte de pedra desabou na cheia e o barqueiro sabe mais do que diz.',
				background: 'Íris perdeu o irmão numa travessia e mapeia rios para não se perder de novo.',
				memories: 'O irmão desapareceu na mesma curva do rio.',
				genre: 'dark_fantasy',
				visualStyle: 'pintura a óleo sombria, luz de lanterna',
			},
			language: 'pt',
			text: createTextProvider(engine),
			onPhase: (phase) => console.log(`[create] fase ${phase}`),
			onRaw: (phase, json) => console.log(`[create:raw:${phase}] ${JSON.stringify(json).slice(0, 1200)}`),
		});
		const { gmResponse } = result;
		assert(gmResponse.messages.length >= 1, 'sem narração de abertura');
		assert((gmResponse.messages[0]?.text?.length ?? 0) > 40, 'abertura curta');
		const characters = gmResponse.stateUpdates.newCharacters ?? [];
		const locations = gmResponse.stateUpdates.newLocations ?? [];
		assert(characters.length >= 2, `personagens insuficientes (${characters.length})`);
		assert(locations.length === 1, `locais: ${locations.length}`);
		assert(
			characters.some((character) => character.isPlayer),
			'sem personagem do jogador'
		);
		assert(result.universeContext.length > 80, 'universeContext curto');
		assert(Boolean(result.gridSeed), 'sem semente de grid');
		assert(
			result.telemetry.length === 3 && result.telemetry.every((entry) => entry.success),
			'telemetria de criação incompleta'
		);
		console.log(
			`[create] ${Date.now() - started} ms · ${characters.length} personagens · ${result.telemetry.map((entry) => `${entry.phase}:${entry.durationMs}ms`).join(', ')}`
		);
		console.log(`[create] local: ${locations[0]?.name}`);
		console.log(`[create] personagens: ${characters.map((character) => character.name).join(', ')}`);
		console.log(`[create] abertura: ${gmResponse.messages[0]?.text?.replace(/\s+/g, ' ').slice(0, 220)}…`);
		console.log('[create] OK — criação de campanha local com LFM3.');
	} finally {
		await engine.stop();
	}
}

main().catch((error) => {
	console.error(`[create] FALHOU: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
