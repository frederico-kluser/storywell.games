/**
 * @fileoverview Harness de verificação REAL da camada de provedores.
 * @module scripts/verify-providers
 *
 * Executa cada capacidade contra os serviços de verdade e imprime a evidência do
 * que aconteceu — não há mock aqui. É a contraprova dos testes unitários: eles
 * garantem que o código faz o que promete; este script garante que a PROMESSA
 * corresponde às APIs reais.
 *
 * Uso:
 *   OPENROUTER_API_KEY=sk-or-... npx tsx scripts/verify-providers.ts
 *
 * UMA chave cobre tudo: texto, imagem, voz e transcrição saem todos pelo
 * OpenRouter. `OPENCODE_API_KEY` é OPCIONAL e só acrescenta a verificação da
 * alternativa de texto no OpenCode Zen — nenhum caminho do jogo depende dela.
 *
 * Cada passo depende só das chaves que a sua capacidade exige. Uma chave ausente
 * produz SKIP com o motivo escrito — NUNCA um PASS falso. O código de saída é 1
 * se qualquer passo falhar; SKIP não reprova.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
	DECISION_MODEL,
	IMAGE_MODEL_CHAIN,
	SPEECH_MODEL_CHAIN,
	TEXT_MODELS,
	TRANSCRIPTION_MODEL,
} from '../constants/models.ts';
import { ProviderError } from '../services/providers/contracts.ts';
import type { ProviderCredentials } from '../services/providers/contracts.ts';
import { isFatalForChain } from '../services/providers/http.ts';
import { parseJsonResponse } from '../services/providers/json.ts';
import { openRouterProvider } from '../services/providers/openRouter.ts';
import { opencodeZenProvider } from '../services/providers/opencodeZen.ts';
import { decide } from '../services/providers/index.ts';

type Status = 'PASS' | 'FAIL' | 'SKIP';

interface StepResult {
	capability: string;
	status: Status;
	detail: string;
}

const results: StepResult[] = [];

const OUT_DIR = path.join(os.tmpdir(), 'storywell-verify-providers');

const log = (message: string): void => {
	process.stdout.write(`${message}\n`);
};

const heading = (title: string): void => {
	log('');
	log(`──────────────────────────────────────────────────────────────`);
	log(`  ${title}`);
	log(`──────────────────────────────────────────────────────────────`);
};

const record = (capability: string, status: Status, detail: string): void => {
	results.push({ capability, status, detail });
	log(`  → ${status}: ${detail}`);
};

const describeError = (error: unknown): string => {
	if (error instanceof ProviderError) {
		return `${error.kind}${error.status ? ` (HTTP ${error.status})` : ''} — ${error.message}`;
	}
	return error instanceof Error ? error.message : String(error);
};

/** Assinaturas binárias, para provar que o arquivo é o que dizemos que é. */
const isPng = (bytes: Uint8Array): boolean =>
	bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;

const isMp3 = (bytes: Uint8Array): boolean => {
	if (bytes.length < 3) {
		return false;
	}
	// "ID3" (com tag) ou sync frame 0xFF 0xFB / 0xFF 0xF3 / 0xFF 0xF2 (sem tag).
	const hasId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
	const hasSync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
	return hasId3 || hasSync;
};

const hex = (bytes: Uint8Array, count = 4): string =>
	Array.from(bytes.subarray(0, count))
		.map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`)
		.join('');

/**
 * Quando TODA a cadeia caiu por credencial, o que falhou foi a chave — não o
 * formato da requisição. Dizer isso explicitamente evita mandar o próximo agente
 * caçar um bug de payload que não existe.
 */
const credentialRejection = (failures: readonly string[]): boolean =>
	failures.length > 0 && failures.every((failure) => failure.includes('invalid_key'));

const chainFailureDetail = (kind: string, failures: readonly string[]): string =>
	credentialRejection(failures)
		? `credencial recusada em toda a cadeia (401) — a chave do ambiente não é válida, ` +
			`portanto o formato da requisição de ${kind} NÃO pôde ser verificado de ponta a ponta`
		: `nenhum modelo da cadeia entregou ${kind}. ${failures.join(' | ')}`;

const credentials: ProviderCredentials = {
	openrouter: process.env.OPENROUTER_API_KEY ?? '',
	...(process.env.OPENCODE_API_KEY ? { opencode: process.env.OPENCODE_API_KEY } : {}),
};

const hasRouter = Boolean(credentials.openrouter.trim());
const hasZen = Boolean(credentials.opencode?.trim());

/**
 * Interrompe a cadeia no primeiro erro que vale para TODOS os modelos — chave,
 * quota ou cancelamento. A regra é importada de `services/providers/http.ts`, a
 * MESMA que o roteador usa: quando este script tinha a sua própria cópia (ou
 * nenhuma), uma chave inválida queimava seis requisições para redescobrir o
 * mesmo 401 em cada modelo da cadeia.
 */
const abortChain = (error: unknown, kind: string, failures: string[]): boolean => {
	if (!isFatalForChain(error)) {
		return false;
	}
	log(`  fatal para a cadeia inteira — parando aqui em vez de repetir o mesmo erro nos outros modelos.`);
	record(kind, 'FAIL', chainFailureDetail(kind, failures));
	return true;
};

// ---------------------------------------------------------------------------
// 1 e 2 — TEXTO no OpenRouter (o provedor único); 3 — Zen, se o operador quiser
// ---------------------------------------------------------------------------

const verifyText = async (
	label: string,
	model: string,
	reasoningEffort: 'xhigh' | 'minimal',
	via: 'openrouter' | 'opencode-zen' = 'openrouter'
): Promise<void> => {
	heading(`${label} — ${model} via ${via} (reasoning: ${reasoningEffort})`);

	if (via === 'openrouter' && !hasRouter) {
		record(label, 'SKIP', 'OPENROUTER_API_KEY não definida no ambiente');
		return;
	}
	if (via === 'opencode-zen' && !hasZen) {
		record(label, 'SKIP', 'OPENCODE_API_KEY não definida (alternativa opcional — não bloqueia o jogo)');
		return;
	}
	if (via === 'openrouter' && !model.includes('/')) {
		record(
			label,
			'FAIL',
			`o id "${model}" não está qualificado — o OpenRouter exige "autor/modelo". Corrija constants/models.ts.`
		);
		return;
	}

	const provider = via === 'openrouter' ? openRouterProvider : opencodeZenProvider;
	const started = Date.now();
	try {
		const response = await provider.generateText(
			{
				messages: [
					{
						role: 'user',
						content:
							'Responda SOMENTE com um objeto JSON no formato {"cidade":"<nome>","populacao":<numero>} descrevendo uma cidade fictícia de fantasia.',
					},
				],
				model,
				reasoningEffort,
				responseFormat: 'json',
				temperature: 0.3,
				label,
			},
			credentials
		);

		const elapsed = Date.now() - started;
		log(`  modelo respondido: ${response.model}`);
		log(`  tokens: ${JSON.stringify(response.usage ?? {})}`);
		log(`  raciocínio exposto: ${response.reasoning ? `${response.reasoning.length} chars` : 'nenhum'}`);
		log(`  bruto: ${JSON.stringify(response.text)?.slice(0, 240)}`);

		const parsed = parseJsonResponse<{ cidade?: string; populacao?: number }>(response.text, { label });
		log(`  parseado: ${JSON.stringify(parsed)}`);

		// `typeof parsed === 'object'` sozinho aprovava `{}` — e `{}` é exatamente o
		// que um modelo devolve quando ignorou o pedido. O contrato pedido foi
		// `{"cidade": string, "populacao": number}`; é isso que tem de voltar.
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			record(label, 'FAIL', 'JSON parseado não é um objeto');
			return;
		}
		if (typeof parsed.cidade !== 'string' || parsed.cidade.trim().length === 0) {
			record(label, 'FAIL', `o objeto não trouxe "cidade" como string não vazia: ${JSON.stringify(parsed)}`);
			return;
		}
		if (typeof parsed.populacao !== 'number' || !Number.isFinite(parsed.populacao)) {
			record(label, 'FAIL', `o objeto não trouxe "populacao" como número: ${JSON.stringify(parsed)}`);
			return;
		}

		record(
			label,
			'PASS',
			`JSON no formato pedido em ${elapsed}ms (cidade="${parsed.cidade}", populacao=${parsed.populacao})`
		);
	} catch (error) {
		record(label, 'FAIL', describeError(error));
	}
};

/**
 * Prova a Decisions API real. Não é chat: uma resposta correta traz `answers`
 * tipadas (`choice`/`score`), sem prosa. Se a conta não tiver a alpha, o
 * resultado é SKIP explícito — o jogo continua pelo fallback de chat.
 */
const verifyDecision = async (): Promise<void> => {
	heading(`decisão — ${DECISION_MODEL} via /api/alpha/decisions`);
	if (!hasRouter) {
		record('decisao', 'SKIP', 'OPENROUTER_API_KEY não definida no ambiente');
		return;
	}
	const started = Date.now();
	try {
		const response = await decide(
			{
				model: DECISION_MODEL,
				state: 'Um jogador tenta abrir uma porta trancada com um grampo.',
				questions: {
					possible: {
						type: 'noul',
						instructions: 'A ação é possível neste mundo?',
						criteria: { true: 'Sim, é plausível.', false: 'Não, é impossível.' },
					},
					difficulty: {
						type: 'score',
						instructions: 'Qual a dificuldade?',
						criteria: ['trivial', 'simples', 'padrão', 'exigente', 'difícil', 'formidável', 'heroica'],
					},
				},
				label: 'verify-decision',
			},
			credentials
		);
		const answer = response.answers.possible;
		if (!answer || answer.type === 'refusal') {
			record('decisao', 'FAIL', `resposta sem veredito tipado: ${JSON.stringify(response.answers)}`);
			return;
		}
		record(
			'decisao',
			'PASS',
			`${response.model} devolveu answers em ${Date.now() - started}ms: ${JSON.stringify(response.answers).slice(0, 240)}`
		);
	} catch (error) {
		const detail = describeError(error);
		record(
			'decisao',
			/diagnóstico|404|unsupported|alpha/i.test(detail) ? 'SKIP' : 'FAIL',
			`${detail} (o jogo cai no caminho de chat quando a alpha não está disponível)`
		);
	}
};

// ---------------------------------------------------------------------------
// 3 — IMAGEM no OpenRouter
// ---------------------------------------------------------------------------

const verifyImage = async (): Promise<string | null> => {
	heading('imagem — percorrendo IMAGE_MODEL_CHAIN');

	if (!hasRouter) {
		record('imagem', 'SKIP', 'OPENROUTER_API_KEY não definida no ambiente');
		return null;
	}

	const failures: string[] = [];

	for (const model of IMAGE_MODEL_CHAIN) {
		log(`  tentando ${model}...`);
		try {
			const response = await openRouterProvider.generateImage(
				{
					prompt: 'A lone lighthouse on a stormy cliff, dramatic cinematic lighting, digital painting',
					model,
					aspect: 'landscape',
					label: 'verify',
				},
				credentials
			);

			const base64 = response.dataUri.split(',')[1] ?? '';
			const bytes = new Uint8Array(Buffer.from(base64, 'base64'));
			fs.mkdirSync(OUT_DIR, { recursive: true });
			const file = path.join(OUT_DIR, `image-${model.replace(/[^a-z0-9]+/gi, '_')}.png`);
			fs.writeFileSync(file, bytes);

			log(`  salvo em ${file} (${bytes.length} bytes)`);
			log(`  magic number: ${hex(bytes)}`);

			if (!isPng(bytes)) {
				failures.push(`${model}: bytes não começam com \\x89PNG (${hex(bytes)})`);
				continue;
			}

			record('imagem', 'PASS', `${model} devolveu PNG válido (${bytes.length} bytes) em ${file}`);
			return file;
		} catch (error) {
			const detail = describeError(error);
			log(`  falhou: ${detail}`);
			failures.push(`${model}: ${detail}`);
			if (abortChain(error, 'imagem', failures)) {
				return null;
			}
		}
	}

	record('imagem', 'FAIL', chainFailureDetail('PNG', failures));
	return null;
};

// ---------------------------------------------------------------------------
// 4 — VOZ no OpenRouter
// ---------------------------------------------------------------------------

/**
 * A frase falada no passo de voz E esperada de volta no passo de transcrição.
 * Ter UMA constante é o que torna o passo 5 uma verificação de verdade: antes ele
 * aprovava qualquer texto não vazio, então um modelo que devolvesse "obrigado"
 * passava.
 */
const SPEECH_TEST_PHRASE = 'O farol resistiu à tempestade por mais uma noite.';

/** Palavras de conteúdo da frase, para comparar sem exigir pontuação idêntica. */
const contentWords = (phrase: string): string[] =>
	phrase
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9\s]/g, ' ')
		.split(/\s+/)
		.filter((word) => word.length > 3);

const verifySpeech = async (): Promise<string | null> => {
	heading('voz — percorrendo SPEECH_MODEL_CHAIN');

	if (!hasRouter) {
		record('voz', 'SKIP', 'OPENROUTER_API_KEY não definida no ambiente');
		return null;
	}

	const failures: string[] = [];

	for (const model of SPEECH_MODEL_CHAIN) {
		log(`  tentando ${model}...`);
		try {
			const response = await openRouterProvider.synthesizeSpeech(
				{
					text: SPEECH_TEST_PHRASE,
					model,
					voice: 'alloy',
					language: 'pt-BR',
					label: 'verify',
				},
				credentials
			);

			const bytes = new Uint8Array(Buffer.from(response.audioBase64, 'base64'));
			fs.mkdirSync(OUT_DIR, { recursive: true });
			const file = path.join(OUT_DIR, `speech-${model.replace(/[^a-z0-9]+/gi, '_')}.mp3`);
			fs.writeFileSync(file, bytes);

			log(`  salvo em ${file} (${bytes.length} bytes)`);
			log(`  magic number: ${hex(bytes)}`);

			if (!isMp3(bytes)) {
				failures.push(`${model}: bytes não são MP3 (${hex(bytes)})`);
				continue;
			}

			record('voz', 'PASS', `${model} devolveu MP3 válido (${bytes.length} bytes) em ${file}`);
			return file;
		} catch (error) {
			const detail = describeError(error);
			log(`  falhou: ${detail}`);
			failures.push(`${model}: ${detail}`);
			if (abortChain(error, 'voz', failures)) {
				return null;
			}
		}
	}

	record('voz', 'FAIL', chainFailureDetail('MP3', failures));
	return null;
};

// ---------------------------------------------------------------------------
// 5 — TRANSCRIÇÃO (devolve o MP3 do passo 4)
// ---------------------------------------------------------------------------

const verifyTranscription = async (mp3Path: string | null): Promise<void> => {
	heading('transcrição — reenviando o MP3 gerado no passo anterior');

	if (!hasRouter) {
		record('transcrição', 'SKIP', 'OPENROUTER_API_KEY não definida no ambiente');
		return;
	}
	if (!mp3Path) {
		record('transcrição', 'SKIP', 'nenhum MP3 foi gerado no passo de voz — nada para transcrever');
		return;
	}

	try {
		const buffer = fs.readFileSync(mp3Path);
		const blob = new Blob([buffer], { type: 'audio/mpeg' });
		log(`  enviando ${mp3Path} (${buffer.length} bytes) para ${TRANSCRIPTION_MODEL}`);

		const response = await openRouterProvider.transcribe(
			{ audio: blob, model: TRANSCRIPTION_MODEL, language: 'pt', label: 'verify' },
			credentials
		);

		log(`  texto: ${JSON.stringify(response.text)}`);
		log(`  esperado: ${JSON.stringify(SPEECH_TEST_PHRASE)}`);

		if (!response.text.trim()) {
			record('transcrição', 'FAIL', 'a resposta veio com texto vazio');
			return;
		}

		// Texto não vazio NÃO é transcrição correta. Comparamos com a frase que o
		// passo 4 mandou falar, por palavras de conteúdo — exigir a string exata
		// reprovaria por uma vírgula, e não exigir nada aprovava qualquer coisa.
		const expected = contentWords(SPEECH_TEST_PHRASE);
		const got = new Set(contentWords(response.text));
		const hits = expected.filter((word) => got.has(word));
		const ratio = expected.length > 0 ? hits.length / expected.length : 0;
		log(`  palavras de conteúdo reconhecidas: ${hits.length}/${expected.length} (${hits.join(', ')})`);

		if (ratio < 0.6) {
			record(
				'transcrição',
				'FAIL',
				`o texto devolvido não corresponde à frase falada — ${hits.length} de ${expected.length} ` +
					`palavras de conteúdo. Recebido: ${JSON.stringify(response.text.trim())}`
			);
			return;
		}

		record(
			'transcrição',
			'PASS',
			`transcreveu a frase falada (${hits.length}/${expected.length} palavras de conteúdo)`
		);
	} catch (error) {
		record('transcrição', 'FAIL', describeError(error));
	}
};

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

const report = (): number => {
	heading('RELATÓRIO FINAL');

	const width = Math.max(...results.map((result) => result.capability.length), 12);
	for (const result of results) {
		log(`  ${result.capability.padEnd(width)}  ${result.status.padEnd(4)}  ${result.detail}`);
	}

	const failed = results.filter((result) => result.status === 'FAIL').length;
	const skipped = results.filter((result) => result.status === 'SKIP').length;
	const passed = results.filter((result) => result.status === 'PASS').length;

	log('');
	log(`  ${passed} PASS · ${failed} FAIL · ${skipped} SKIP`);

	if (skipped > 0) {
		log('');
		log('  Passos pulados NÃO são aprovações. Defina a chave e rode de novo:');
		log('    OPENROUTER_API_KEY=... (texto, imagem, voz, transcrição — obrigatória)');
		log('    OPENCODE_API_KEY=...   (texto pelo OpenCode Zen — opcional)');
	}

	return failed > 0 ? 1 : 0;
};

const main = async (): Promise<void> => {
	heading('storywell.games — verificação real da camada de provedores');
	log(`  OPENROUTER_API_KEY: ${hasRouter ? 'presente' : 'AUSENTE'} (obrigatória — cobre tudo)`);
	log(`  OPENCODE_API_KEY:   ${hasZen ? 'presente' : 'AUSENTE'} (opcional — só texto alternativo)`);
	log(`  artefatos em:       ${OUT_DIR}`);

	await verifyText('texto-pro', TEXT_MODELS.pro, 'xhigh');
	await verifyText('texto-flash', TEXT_MODELS.flash, 'minimal');
	await verifyText('texto-zen', TEXT_MODELS.pro, 'xhigh', 'opencode-zen');
	await verifyDecision();

	await verifyImage();
	const mp3Path = await verifySpeech();
	await verifyTranscription(mp3Path);

	process.exit(report());
};

void main();
