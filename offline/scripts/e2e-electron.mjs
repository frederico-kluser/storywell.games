/**
 * E2E do modo offline no Electron, sem atalhos:
 * importa um save v3 → abre a história → espera as opções geradas pelo LFM3 +
 * d1 → digita uma ação → confirma → espera o turno completo (diretor, d1,
 * micro-prompt, prosa, auditoria) → verifica que a história avançou.
 *
 * Uso (depois de `npm run build:desktop`):
 *   node scripts/e2e-electron.mjs
 *
 * @module offline/scripts/e2e-electron
 */

import { _electron as electron } from 'playwright-core';

const TIMEOUT = 90_000;

function assert(condition, message) {
	if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function waitFor(check, label, timeout = TIMEOUT) {
	const deadline = Date.now() + timeout;
	let last;
	while (Date.now() < deadline) {
		last = await check();
		if (last) return last;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	throw new Error(`TIMEOUT: ${label}`);
}

const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env } });
try {
	const page = await app.firstWindow();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));

	await page.waitForTimeout(1200);
	assert(await page.evaluate('typeof window.storywellDesktop'), 'ponte offline ausente');

	// 1. Importa o cenário (formato v3 do próprio app).
	await page.locator('input[type=file]').setInputFiles('scripts/fixtures/offline-import-fixture.json');
	await waitFor(async () => (await page.getByText('Jornada importada com sucesso!').count()) > 0, 'importação');
	await page.getByText('A Ponte de Cinzas', { exact: true }).first().click();

	// 2. As opções offline chegam (LFM3 + d1); o botão "Outro..." fecha a lista.
	await waitFor(async () => (await page.getByText('Outro...', { exact: true }).count()) > 0, 'opções offline');
	const optionsText = await page.locator('body').innerText();
	assert(/\d+%/.test(optionsText), 'opções sem porcentagem do motor');
	console.log('[e2e] opções offline renderizadas com chances do motor');

	// 3. Ação digitada → análise (S3/S4 local) → confirmação.
	await page.getByText('Outro...', { exact: true }).click();
	const textarea = page.locator('textarea').first();
	await textarea.fill('Eu examino o corte na corda e pergunto a Vahl quem a cortou.');
	await textarea.press('Enter');
	await waitFor(
		async () => (await page.getByRole('button', { name: 'Confirmar', exact: true }).count()) > 0,
		'confirmação da ação'
	);
	const analysisText = await page.locator('body').innerText();
	assert(/DIFICULDADE/i.test(analysisText), 'confirmação sem dificuldade');
	assert(!/confidence 0\./.test(analysisText), 'telemetria interna vazou para a UI');
	console.log('[e2e] análise local exibida sem telemetria interna');

	// 4. Confirma e espera o turno completo (o ciclo vira 2).
	await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
	await waitFor(
		async () => {
			const text = await page.locator('body').innerText();
			return /CICLO:\s*2/i.test(text) ? text : '';
		},
		'turno offline concluído (ciclo 2)',
		180_000
	);
	const finalText = await page.locator('body').innerText();
	console.log(`[e2e] trecho final: ${JSON.stringify(finalText.slice(-1200))}`);
	assert(!/Falha|Erro ao gerar|OFFLINE_BRIDGE_MISSING/.test(finalText), 'erro visível na UI');
	await page.screenshot({ path: '../.tmp/electron-e2e-turn2.png' });
	console.log('[e2e] turno offline concluído; história avançou para o ciclo 2');
	assert(errors.length === 0, `erros de página: ${errors.join(' | ')}`);
	console.log('E2E_OK');
	process.exitCode = 0;
} catch (error) {
	console.error(`E2E_FAIL: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
} finally {
	await app.close();
}
