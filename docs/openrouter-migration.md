# Migração para OpenRouter — nota histórica

_Escrito em 5 de agosto de 2026 pela onda `onda1-openrouter-pivot`, como plano para a
filha `onda2-ai-modules`._

> ## ⛔ DOCUMENTO HISTÓRICO — O PLANO FOI EXECUTADO
>
> **Revisado em 2026-08-06.** Este arquivo era uma **nota de hand-off** escrita **antes**
> da migração, no tempo presente. Tudo que ele descreve como "pendente", "ainda não
> ligado" ou "atrito que deixo para vocês" **já foi feito**. Lido literalmente hoje, ele
> mente.
>
> Ele fica no repositório como registro de _como a decisão foi tomada_. **Para o estado
> atual, leia [`docs/providers.md`](./providers.md) e
> [`docs/architecture.md`](./architecture.md).**
>
> ### O que já não é verdade (conferido arquivo por arquivo em 2026-08-06)
>
> | O que este documento diz | O que é verdade hoje |
> | --- | --- |
> | "Nenhum arquivo fora de `constants/models.ts` importa `TASK_MODELS` / `IMAGE_MODEL_CHAIN` / `PRIMARY_PROVIDER`" · "nada roda por OpenRouter ainda" | O caminho de execução existe ponta a ponta: `services/providers/index.ts:27-36` importa o registry; `generateTextForTask` lê `TASK_MODELS` (`index.ts:211-232`) e `generateImage` percorre `IMAGE_MODEL_CHAIN` (`index.ts:250-288`); `utils/ai.ts:26` também importa. |
> | "`ProviderCredentials` ainda declara `opencode: string` obrigatório e `openrouter?: string` opcional — isso está invertido" | **Já foi invertido.** `services/providers/contracts.ts:65-68`: `openrouter: string` obrigatório, `opencode?: string` opcional. |
> | "`services/providers/` contém apenas `contracts.ts`" | 7 módulos, todos implementados: `contracts` (223 L), `http` (538 L), `index` (417 L), `json` (333 L), `opencodeZen` (272 L), `openRouter` (596 L), `webSpeech` (172 L). |
> | "o mapa `MODEL_CONFIG` em `services/ai/openaiClient.ts:87-108`" e as 12 linhas que citam esse intervalo | `MODEL_CONFIG` **não existe mais**. `openaiClient.ts` tem **63 linhas** e é fachada de reexport. A escolha de modelo é por tarefa, em `TASK_MODELS`. |
> | "`playerMessageProcessing` não tem `AiTask` correspondente" | Tem. `constants/models.ts:279` (união) e `:376-381` (Pro, `high`, `temperature: 0.7`, JSON). |
> | A tabela "Outros literais soltos" (`gpt-4.1`, `gpt-image-1-mini`, `gpt-4o-mini-tts`, `whisper-1`, `tts-1`) | **Zero ocorrências em código.** `grep -rn "gpt-4\.1\|gpt-image-1\|gpt-4o-mini-tts\|whisper-1\|tts-1" services/ utils/ components/ hooks/ App.tsx` só devolve comentários registrando que os literais foram removidos. As linhas citadas também não existem mais. |
> | "`VoiceSettings.tsx:107-108` cita `gpt-4o-mini-tts` e `tts-1` na UI — precisa mudar" | Já mudou, e há teste travando: `__tests__/components/VoiceSettings.test.tsx:189` afirma `not.toMatch(/gpt-4o-mini-tts\|tts-1/)`. |
> | "`__tests__/services/openaiClient.test.ts:325-389` — asserções de log com `gpt-4o-mini-tts`; **estes testes quebram**" | Aquelas linhas hoje são testes de faixa de dado de `resolveAction`. A única menção ao modelo no arquivo (linha 622) afirma o oposto: que ele não existe mais. |
> | "`localStorage`: `storywell_openrouter_key`" · "ler `infinitum_api_key` uma vez para migração e remover" | **Nada no app jamais escreveu `storywell_openrouter_key`.** A UI grava e lê `infinitum_api_key` (`hooks/useGameEngine.ts:1717,1729,321`), e `resolveCredentials` a lê como credencial do OpenRouter **em toda chamada**, sem removê-la (`services/providers/index.ts:105-114`). `docs/providers.md` §1 descreve isso corretamente. |
>
> **O que continua verdadeiro:** a decisão em si (OpenRouter para tudo, uma chave),
> `PRIMARY_PROVIDER = 'openrouter'`, `OPENCODE_ZEN_ENABLED = false`, e o motivo de cada
> escolha de modelo.

## O que mudou de decisão

O projeto usava **OpenCode Zen para texto** e OpenRouter só para imagem e voz.
Isso foi **invertido**: **OpenRouter passa a fazer tudo** — texto, imagem, voz e
transcrição — com **uma única chave**.

`constants/models.ts` marca a decisão de forma executável:

```ts
export const PRIMARY_PROVIDER: ProviderId = 'openrouter';
export const OPENCODE_ZEN_ENABLED = false;
```

OpenCode Zen continua no repositório como alternativa opcional desativada. Nenhum
caminho de execução deve depender dela. Se você precisar ramificar por provedor,
ramifique por essas duas constantes — não por presença de chave.

## Fluxo de chave — o que muda na tela inicial

**Antes:** duas chaves. `opencode` era a principal (texto) e `openrouter` era
opcional (imagem e voz); sem a segunda o app degradava — imagem desligada, voz pela
Web Speech API.

**Agora:** uma chave só, `OPENROUTER_API_KEY`, digitada na tela inicial. Sem ela o
app não funciona — não há degradação parcial a implementar, porque não há mais
capacidade que venha de outro lugar.

- `localStorage`: `storywell_openrouter_key` (ver `CREDENTIAL_STORAGE_KEYS`).
- `CREDENTIAL_STORAGE_KEYS.legacyOpenAi` (`infinitum_api_key`) é da versão OpenAI.
  Ler uma vez para migração e remover.
- A interface `ProviderCredentials` em `services/providers/contracts.ts` ainda
  declara `opencode: string` como obrigatório e `openrouter?: string` como
  opcional. **Isso está invertido em relação à decisão nova.** O contrato está
  congelado nesta onda e eu não o alterei. Quem for mexer na tela de credenciais
  vai precisar tratar isso — provavelmente passando `opencode: ''`.
  **É o principal atrito que deixo para vocês.**
- Validar a chave com a tarefa `keyValidation` do registry: Flash, `maxTokens: 1`,
  raciocínio desligado. É a chamada mais barata possível.

## A API a consumir

Toda a camada de IA passa a entrar por um módulo só:

```ts
import {
	generateTextForTask,
	generateImage,
	synthesizeSpeech,
	transcribe,
	parseJsonResponse,
	ProviderError,
} from '../services/providers';
```

⚠️ **Atenção:** no momento em que escrevo, `services/providers/` nesta worktree
contém **apenas `contracts.ts`**. A implementação vem da irmã `onda1-provider-core`
e entra na integração. Se `services/providers/index.ts` estiver vazio quando vocês
começarem, o merge dela ainda não aconteceu — não reimplementem.

Nenhum módulo de `services/ai/*` deve voltar a montar `fetch` para provedor, nem
conter nome de modelo em literal. O modelo sai de `TASK_MODELS[task]`.

## Nomes de modelo antigos ainda em literal no código

Levantados por grep em `services/`, `utils/`, `components/`, `hooks/`, `App.tsx`.
Cada um destes precisa sumir e virar uma consulta a `TASK_MODELS`.

### `services/ai/openaiClient.ts` — o mapa `MODEL_CONFIG` (linhas 87–108)

| Linha | Literal | Tarefa antiga | `AiTask` novo |
| --- | --- | --- | --- |
| 88 | `'gpt-4.1'` | `gameMaster` | `gameMaster` |
| 89 | `'gpt-4.1'` | `storyInitialization` | `storyBlueprint` |
| 90 | `'gpt-4.1'` | `universeContext` | `universeContext` |
| 93 | `'gpt-4.1-mini'` | `onboarding` | `onboarding` |
| 94 | `'gpt-4.1-mini'` | `heavyContext` | `heavyContext` |
| 95 | `'gpt-4.1-mini'` | `playerMessageProcessing` | **sem equivalente — ver abaixo** |
| 96 | `'gpt-4.1-mini'` | `customActionAnalysis` | `customActionAnalysis` |
| 99 | `'gpt-4.1-mini'` | `actionOptions` | `actionOptions` |
| 100 | `'gpt-4.1-nano'` | `textClassification` | `textClassification` |
| 101 | `'gpt-4.1-mini'` | `themeColors` | `themeColors` |
| 104 | `'gpt-4.1'` | `gridUpdate` | `gridUpdate` |
| 108 | `'gpt-4.1'` | `DEFAULT_MODEL` | não replicar — não há default |

**`playerMessageProcessing` não tem `AiTask` correspondente.** Ou vocês acrescentam
o membro ao tipo `AiTask` (o que obriga a decidir modelo e esforço, que é o ponto
do registry), ou mapeiam para `customActionAnalysis`. Decidam explicitamente; não
deixem cair num default, porque não existe default.

### Outros literais soltos

| Arquivo:linha | Literal | Vira |
| --- | --- | --- |
| `services/ai/openaiClient.ts:167` | `'gpt-4.1-mini'` | `TASK_MODELS` (tarefa a identificar no contexto) |
| `services/ai/openaiClient.ts:219` | `'gpt-4.1-mini'` | idem |
| `services/ai/openaiClient.ts:785` | `'gpt-4o-mini-tts'` / `'tts-1'` (log) | `SPEECH_MODEL_CHAIN` |
| `services/ai/storyInitialization.ts:290` | `'gpt-4.1'` | `TASK_MODELS.storyBlueprint` |
| `services/ai/storyInitialization.ts:293` | `'gpt-4.1'` (telemetria) | modelo devolvido em `TextResponse.model` |
| `services/ai/storyInitialization.ts:298` | `'gpt-4.1'` | idem |
| `services/ai/storyInitialization.ts:466` | `'gpt-image-1-mini'` (telemetria) | `ImageResponse.model` |
| `services/ai/storyInitialization.ts:471` | `'gpt-image-1-mini'` | `IMAGE_MODEL_CHAIN[0]` |
| `utils/ai.ts:208` | `'whisper-1'` | `TRANSCRIPTION_MODEL` |
| `utils/ai.ts:230` | `'gpt-4.1'` | `TASK_MODELS` |
| `utils/ai.ts:268` | `'gpt-image-1-mini'` | `IMAGE_MODEL_CHAIN` |
| `utils/ai.ts:335` | `'gpt-4o-mini-tts'` / `'tts-1'` | `SPEECH_MODEL_CHAIN` |

Nas telemetrias, prefiram o modelo **devolvido** pela resposta em vez do pedido:
com cadeia de fallback, o que respondeu pode não ser o que foi pedido.

### Menções em comentário e em UI (não quebram, mas mentem)

- `components/VoiceSettings/VoiceSettings.tsx:107-108` — texto **visível ao
  usuário** citando `gpt-4o-mini-tts` e `tts-1`. Precisa mudar.
- `hooks/useGameEngine.ts:478-479`, `services/ai/openaiClient.ts:77-108, 473, 525,
  583, 642, 756-764`, `utils/ai.ts:21, 29, 244-245, 265, 292, 309-316, 333-334` —
  comentários com preço e nome de modelo OpenAI. Todos desatualizados.
- `__tests__/services/openaiClient.test.ts:325-389` — asserções de log com
  `gpt-4o-mini-tts`. **Estes testes quebram** quando o modelo mudar.

## Armadilhas provadas na sondagem

Detalhe em `docs/openrouter-capabilities.md`. O que mais afeta vocês:

1. **`reasoning_effort` só aceita `high` e `xhigh` no DeepSeek V4.** O catálogo
   declara `supported_efforts: ["xhigh","high"]`. `low`, `medium` e `minimal` são
   inválidos. Por isso o registry só usa três valores, e `minimal` significa
   **raciocínio desligado** (`mandatory: false` permite), não uma string de effort.
   Use `DEEPSEEK_SUPPORTED_EFFORTS` para nunca mandar valor inválido.
2. **`thinking` e `reasoning_effort` são mutuamente exclusivos** e
   `reasoning_effort` vai na **raiz** do corpo. Isto é **premissa herdada, não
   sondada** — `/chat/completions` autentica antes de validar o corpo, então sem
   chave válida não deu para confirmar. Confirmem no primeiro teste com chave real.
3. **`/images/generations` devolve base64, nunca URL** (`{data:[{b64_json,
   media_type}]}`). Confirmado no handoff anterior.
4. **`/audio/speech` devolve bytestream cru, não JSON.** Não chamem `.json()`.
5. **`/audio/speech` não tem campo `instructions`.** Sondado: o Zod ignora. O tom
   emocional por NPC que existia com `gpt-4o-mini-tts` **não tem equivalente** nesta
   rota. Ou o tom entra no texto do `input`, ou passa por `/chat/completions` com
   modelo de saída de áudio. É uma perda de funcionalidade a decidir com produto.
6. **O enum de `aspect_ratio` da rota é a união de todos os modelos.** Validar
   contra ele não garante que o modelo escolhido aceita. Usem `IMAGE_ASPECT_RATIO`,
   que só contém os três valores suportados por toda a `IMAGE_MODEL_CHAIN`.
7. **Dois 401 diferentes:** `User not found.` = chave inválida (`invalid_key`);
   `No cookie auth credentials found` = header não foi montado (bug nosso).

## O registry, em uma frase

`constants/models.ts` é o único lugar com nome de modelo. Texto é
`deepseek/deepseek-v4-pro` por padrão, com `deepseek/deepseek-v4-flash` em **cinco**
tarefas inertes ao jogador; imagem é a cadeia chinesa liderada por
`qwen/qwen-image-3` a `1K`; voz é `openai/gpt-audio-mini`, e transcrição é
`openai/gpt-audio-mini` com `google/gemini-3.5-flash-lite` de fallback. A
justificativa de cada escolha está no cabeçalho do arquivo e em
`docs/image-model-selection.md`.

### Correções aplicadas depois da revisão adversarial

Se vocês leram uma versão anterior destes docs, estes quatro pontos mudaram:

| O que dizia | O que é |
| --- | --- |
| `actionOptions` em Flash com raciocínio desligado | **Pro com `reasoningEffort: 'high'`** — é o texto que o jogador lê e escolhe a cada turno; não é tarefa mecânica. Custa ~$0,0022 a mais por turno. |
| `1K` é o único `resolution` aceito por toda a cadeia | Falso. A interseção é **{1K, 2K}**. Seguimos em `1K`, mas por causa do peso base64 no IndexedDB (4x por save), não por falta de opção. |
| `TRANSCRIPTION_FALLBACK_MODEL = mistralai/voxtral-small-24b-2507` | **`google/gemini-3.5-flash-lite`** — o anterior foi escolhido por palavra-chave na descrição e era o modelo **mais caro do catálogo** ($100/M vs $0,30/M). |
| Chineses "em paridade prática" com o Nano Banana 2 | Não é paridade: ~5% atrás no Qwen-Image-Bench. A escolha se paga no custo (2,2–3,4x), não na qualidade. |
| "Não existe modelo de voz chinês" | **Falso** — ver abaixo. |

### ⚠️ O achado que sobrou para vocês: o catálogo de TTS

`output_modalities` aceita `text, image, audio, embeddings, speech, all` — e
**`speech` é diferente de `audio`**. Esta onda só tinha consultado `audio` (4
modelos) e concluiu que não havia voz chinesa. `?output_modalities=speech` devolve
**19 modelos de TTS dedicados**, entre eles `qwen/qwen-audio-3.0-tts-flash` ($15/M
de texto), `qwen/qwen-audio-3.0-tts-plus` ($20/M) e `minimax/speech-2.8-turbo`
($60/M).

`SPEECH_MODEL_CHAIN` **não foi alterada** porque a comparação não fecha sem dois
números que não consegui obter sem chave: a taxa de tokens de áudio por segundo do
`gpt-audio-mini` (os 19 cobram por token de TEXTO, ele cobra por token de ÁUDIO) e
a confirmação de que `/audio/speech` aceita esses ids. **Consigam os dois e
refaçam a escolha** — o usuário pediu custo-benefício chinês, e aqui há opção real.
