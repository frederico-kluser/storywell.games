/**
 * E2E de CRIAÇÃO no Electron offline: onboarding determinístico (6 perguntas),
 * início da jornada, criação do mundo com 3 chamadas ao LFM3 local e entrada no
 * jogo — sem chave de API e sem rede externa.
 *
 * Uso (com `dist-desktop` atualizado): `node scripts/e2e-create-electron.mjs`
 *
 * @module offline/scripts/e2e-create-electron
 */

import { _electron as electron } from 'playwright-core';

const IGNORE =
	/^(SELECIONAR AUTOMATICAMENTE|DEFINIR MANUALMENTE|NOVA HISTÓRIA|CARREGAR JORNADA|CRIAR NOVO MUNDO|MUNDO CONHECIDO|OUTRO)$/i;
const TIMEOUT = 180_000;

function assert(condition, message) {
	if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function waitFor(check, label, timeout = TIMEOUT) {
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		const value = await check();
		if (value) return value;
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
	await page.getByText('Nova História', { exact: true }).click();
	await page.waitForTimeout(500);
	await page.getByText('CRIAR NOVO MUNDO', { exact: true }).click();

	const dialog = page.locator('[role="dialog"]').first();
	let previousQuestion = '';
	for (let step = 0; step < 8; step++) {
		await waitFor(
			async () => {
				const text = await dialog.innerText();
				return text !== previousQuestion ? text : '';
			},
			`pergunta do onboarding ${step + 1}`,
			20_000
		);
		const text = await dialog.innerText();
		previousQuestion = text;
		console.log(`[e2e-create:step ${step + 1}] ${JSON.stringify(text.slice(-320))}`);
		if (/Mundo pronto|World ready|CONFIGURAÇÃO DO MUNDO COMPLETA/i.test(text)) break;
		const buttons = await dialog.locator('button').allTextContents();
		const options = buttons.map((label) => label.trim()).filter((label) => label.length > 4 && !IGNORE.test(label));
		if (options.length === 0) throw new Error(`sem opções na pergunta ${step + 1}: ${JSON.stringify(buttons)}`);
		await dialog.getByText(options[0], { exact: true }).click();
	}
	const finalText = await dialog.innerText();
	assert(
		/Mundo pronto|World ready|CONFIGURAÇÃO DO MUNDO COMPLETA/i.test(finalText),
		'onboarding não chegou ao estado final'
	);
	console.log('[e2e-create] onboarding determinístico concluído');

	const startButton = dialog.getByRole('button', { name: /iniciar jornada|start journey|executar/i }).first();
	await waitFor(async () => ((await startButton.count()) > 0 ? true : ''), 'botão iniciar jornada', 10_000);
	await startButton.click();
	console.log('[e2e-create] jornada iniciada; aguardando criação local...');

	await waitFor(
		async () => {
			const text = await page.locator('body').innerText();
			return /CICLO:\s*1/i.test(text) || /BOA AVENTURA|INVENTÁRIO|AÇÕES/i.test(text) ? text : '';
		},
		'jogo aberto após criação',
		180_000
	);

	const body = await page.locator('body').innerText();
	assert(!/Falha ao criar|erro ao criar|OFFLINE_BRIDGE_MISSING/i.test(body), 'erro de criação visível');
	assert(errors.length === 0, `erros de página: ${errors.join(' | ')}`);
	await page.screenshot({ path: '../.tmp/electron-e2e-create.png' });
	console.log(`[e2e-create] jogo aberto: ${JSON.stringify(body.slice(-700))}`);
	console.log('E2E_CREATE_OK');
	process.exitCode = 0;
} catch (error) {
	console.error(`E2E_CREATE_FAIL: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
} finally {
	await app.close();
}
