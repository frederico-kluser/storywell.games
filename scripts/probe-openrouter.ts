/**
 * @fileoverview Sonda as rotas do OpenRouter e imprime o que existe de fato.
 * @module scripts/probe-openrouter
 *
 * Não confie na documentação: rode isto. O script funciona SEM chave — e é
 * justamente sem chave que ele é mais informativo, porque o OpenRouter valida o
 * CORPO antes da AUTENTICAÇÃO em `/images/generations` e `/audio/speech`. Um 400
 * com `ZodError` devolve o schema esperado de graça.
 *
 * Como ler o resultado:
 *   - `400 ZodError` → a rota EXISTE e a mensagem revela os campos obrigatórios.
 *   - `401 User not found.` → a rota EXISTE e a chave enviada é inválida.
 *   - `401 No cookie auth credentials found` → a rota EXISTE e nada foi enviado.
 *   - `404` + HTML → a rota NÃO existe.
 *
 * Uso:
 *   npx tsx scripts/probe-openrouter.ts            # sonda sem chave
 *   OPENROUTER_API_KEY=sk-or-... npx tsx scripts/probe-openrouter.ts
 */

const BASE = 'https://openrouter.ai/api/v1';
const KEY = process.env.OPENROUTER_API_KEY ?? '';

interface ProbeResult {
	route: string;
	method: string;
	status: number;
	verdict: string;
	detail: string;
}

/** Um 404 do OpenRouter volta como página HTML do Next.js, não como JSON. */
const isHtml = (body: string): boolean => body.trimStart().startsWith('<');

/**
 * Traduz o corpo da resposta na conclusão que interessa: a rota existe? o que
 * ela exige? Extrai os caminhos e enums de um `ZodError` quando houver.
 */
const summarize = (status: number, body: string): { verdict: string; detail: string } => {
	if (isHtml(body)) {
		return { verdict: 'ROTA INEXISTENTE', detail: 'resposta HTML (404 do Next.js)' };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return { verdict: 'BINÁRIO/NÃO-JSON', detail: `${body.length} bytes crus` };
	}

	const error = (parsed as { error?: { name?: string; message?: string } }).error;

	if (error?.name === 'ZodError' && typeof error.message === 'string') {
		try {
			const issues = JSON.parse(error.message) as Array<{
				path?: string[];
				values?: string[];
				message?: string;
			}>;
			const fields = issues.map((issue) => {
				const path = (issue.path ?? []).join('.') || '(raiz)';
				const values = issue.values ? ` ∈ [${issue.values.join('|')}]` : '';
				return `${path}${values || `: ${issue.message ?? ''}`}`;
			});
			return { verdict: 'EXISTE — schema revelado', detail: fields.join(' · ') };
		} catch {
			return { verdict: 'EXISTE — ZodError', detail: error.message.slice(0, 200) };
		}
	}

	if (status === 401) {
		return { verdict: 'EXISTE — exige chave', detail: error?.message ?? 'sem detalhe' };
	}
	if (status === 200) {
		const data = (parsed as { data?: unknown[] }).data;
		return {
			verdict: 'EXISTE — OK',
			detail: Array.isArray(data) ? `${data.length} itens` : 'objeto',
		};
	}
	return { verdict: `HTTP ${status}`, detail: error?.message ?? body.slice(0, 160) };
};

const probe = async (method: string, route: string, body?: unknown): Promise<ProbeResult> => {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (KEY) headers.Authorization = `Bearer ${KEY}`;

	let status = 0;
	let text = '';
	try {
		const response = await fetch(`${BASE}${route}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		status = response.status;
		text = await response.text();
	} catch (error) {
		return {
			route,
			method,
			status: 0,
			verdict: 'FALHA DE REDE',
			detail: error instanceof Error ? error.message : String(error),
		};
	}
	return { route, method, status, ...summarize(status, text) };
};

/**
 * Rotas que importam para o app, mais uma inexistente como grupo de controle —
 * sem ela não dá para afirmar que um 404 significa alguma coisa.
 */
const ROUTES: Array<[string, string, unknown?]> = [
	['GET', '/models'],
	['GET', '/models?output_modalities=image'],
	['GET', '/models?output_modalities=audio'],
	['GET', '/models?output_modalities=speech'],
	['GET', '/models?input_modalities=audio'],
	/**
	 * Valor inválido de propósito: o Zod devolve o ENUM COMPLETO de modalidades.
	 * Foi assim que se descobriu que `speech` existe e é DIFERENTE de `audio` —
	 * a confusão entre os dois é a origem dos dois piores erros factuais que esta
	 * sondagem já produziu ("não há imagem chinesa", "não há voz chinesa").
	 */
	['GET', '/models?output_modalities=modalidade-invalida'],
	['GET', '/images/models'],
	['GET', '/embeddings/models'],
	['GET', '/key'],
	['GET', '/credits'],
	['POST', '/chat/completions', {}],
	['POST', '/images/generations', {}],
	['POST', '/audio/speech', {}],
	['POST', '/audio/transcriptions', {}],
	['GET', '/audio/models'],
	['POST', '/rota-que-nao-existe', {}],
];

/**
 * Modelos cujo `resolution` e `pricing` sustentam `IMAGE_RESOLUTION` e a conta de
 * `docs/image-model-selection.md`. A interseção destes quatro é {1K, 2K} — se
 * alguém afirmar de novo que é só {1K}, esta saída desmente.
 *
 * Atenção ao formato: o objeto vem na RAIZ (`{id, endpoints:[…]}`), não em `data`.
 */
const IMAGE_CHAIN = [
	'qwen/qwen-image-3',
	'bytedance-seed/seedream-4.5',
	'qwen/qwen-image-3-pro',
	'google/gemini-3.1-flash-image',
];

/**
 * Manda um TIPO errado de propósito num campo candidato. Se o Zod reclamar dele
 * pelo nome, o campo existe no schema; se a resposta pular direto para o 401, o
 * campo é ignorado pela rota.
 */
const FIELD_PROBES: Array<[string, Record<string, unknown>]> = [
	['/images/generations', { model: 'm', prompt: 'p', aspect_ratio: 1 }],
	['/images/generations', { model: 'm', prompt: 'p', resolution: 1 }],
	['/images/generations', { model: 'm', prompt: 'p', output_format: 1 }],
	['/images/generations', { model: 'm', prompt: 'p', background: 1 }],
	['/images/generations', { model: 'm', prompt: 'p', quality: 1 }],
	['/images/generations', { model: 'm', prompt: 'p', n: 'x', seed: 'x', size: 1 }],
	['/audio/speech', { model: 'm', input: 'i', response_format: 1 }],
	['/audio/speech', { model: 'm', input: 'i', voice: 1, speed: 'x' }],
];

const main = async (): Promise<void> => {
	console.info(`\n=== Rotas (${KEY ? 'COM' : 'SEM'} chave) ===\n`);
	for (const [method, route, body] of ROUTES) {
		const result = await probe(method, route, body);
		console.info(`[${String(result.status).padEnd(3)}] ${method.padEnd(4)} ${route.padEnd(34)} ${result.verdict}`);
		console.info(`        ${result.detail}\n`);
	}

	console.info('\n=== Descoberta de campos (tipo errado de propósito) ===\n');
	for (const [route, body] of FIELD_PROBES) {
		const result = await probe('POST', route, body);
		const sent = Object.keys(body)
			.filter((key) => key !== 'model' && key !== 'prompt' && key !== 'input')
			.join(',');
		console.info(`[${String(result.status).padEnd(3)}] ${route} {${sent}}`);
		console.info(`        ${result.detail}\n`);
	}

	console.info('\n=== Resolução e preço por modelo da IMAGE_MODEL_CHAIN ===\n');
	for (const id of IMAGE_CHAIN) {
		const response = await fetch(`${BASE}/images/models/${id}/endpoints`);
		const parsed = (await response.json()) as {
			endpoints?: Array<{
				supported_parameters?: { resolution?: { values?: string[] } };
				pricing?: Array<{ billable?: string; variant?: string; cost_usd?: number; unit?: string }>;
			}>;
		};
		const endpoint = parsed.endpoints?.[0];
		const resolutions = endpoint?.supported_parameters?.resolution?.values ?? [];
		/**
		 * A UNIDADE é obrigatória na saída: `unit:'image'` é preço por imagem, mas
		 * `unit:'token'` e `unit:'megapixel'` NÃO são — e imprimir os três lado a
		 * lado sem a unidade é exatamente como se erra essa comparação.
		 */
		const prices = (endpoint?.pricing ?? [])
			.filter((entry) => entry.billable === 'output_image')
			.map((entry) => `${entry.variant ?? 'flat'}=$${entry.cost_usd}/${entry.unit ?? '?'}`)
			.join(' ');
		console.info(`${id.padEnd(32)} resolution=[${resolutions.join('|')}]  ${prices}`);
	}
	console.info('');
};

void main();
