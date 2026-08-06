import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Agrupa dependencias de terceiros em chunks estaveis.
 *
 * Sem isto o app inteiro sai num unico arquivo (~773 kB): qualquer mudanca de uma linha
 * invalida o cache do bundle inteiro para todos os usuarios. Separando por pacote, React e
 * os icones — que quase nunca mudam — permanecem em cache entre deploys.
 *
 * O nome do pacote e extraido do caminho em vez de usar `id.includes('react')`, porque
 * `lucide-react` tambem contem "react" e cairia no chunk errado.
 */
function vendorChunk(id: string): string | undefined {
	if (!id.includes('node_modules')) return undefined;

	const segments = (id.split('node_modules/').pop() ?? '').split('/');
	const pkg = segments[0]?.startsWith('@') ? `${segments[0]}/${segments[1]}` : segments[0];

	// `scheduler` e dependencia interna do React; separa-lo do react-dom so cria
	// uma requisicao a mais sem ganho de cache.
	if (pkg === 'react' || pkg === 'react-dom' || pkg === 'scheduler') return 'vendor-react';
	if (pkg === 'lucide-react') return 'vendor-icons';

	return 'vendor';
}

export default defineConfig({
	base: '/',

	// NENHUMA variavel de ambiente e exposta ao bundle.
	//
	// O default do Vite e `['VITE_']`: qualquer `VITE_ALGO` presente no ambiente do
	// build (ou num `.env`) e inlinado no JavaScript publico. Como o deploy e GitHub
	// Pages, "inlinado no bundle" significa literalmente legivel por qualquer pessoa
	// que abra o devtools. Este projeto ja teve um vazamento por esse caminho — o
	// `define:` que embutia OPENAI_API_KEY (ver o comentario no step Build de
	// `.github/workflows/deploy-pages.yml`).
	//
	// Hoje nao ha UM uso de `import.meta.env` no codigo de aplicacao (conferido com
	// `git grep 'import.meta.env' -- '*.ts' '*.tsx'`: zero ocorrencias) e as
	// credenciais vem do `localStorage` do usuario. Entao a lista vazia nao custa
	// nada e fecha a porta: um `.env` que apareca na maquina de alguem, ou um secret
	// exportado no runner, nao tem como entrar no bundle por acidente.
	//
	// Se algum dia precisar de uma variavel PUBLICA de build (uma URL de API, um
	// numero de versao), adicione o prefixo aqui conscientemente — e a revisao desta
	// linha e que vai perguntar "isso pode mesmo ser publico?".
	envPrefix: [],

	server: {
		port: 3000,
		// `0.0.0.0` publicava o dev server (e o estado da aplicacao) para a rede local
		// inteira por padrao. Para testar em outro aparelho use `npm run dev -- --host`,
		// que e uma decisao consciente em vez de um default silencioso.
		host: 'localhost',
	},
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, '.'),
		},
	},
	build: {
		// Sem sourcemap, um erro em producao vira `index-a1b2c3.js:1:48210`. O projeto e
		// open source e o codigo ja esta publico no repositorio, entao nao ha nada a esconder.
		sourcemap: true,
		rollupOptions: {
			output: {
				manualChunks: vendorChunk,
			},
		},
	},
});
