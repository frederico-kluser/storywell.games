# OpenRouter — o que existe de fato

_Sondado em 5 de agosto de 2026 contra `https://openrouter.ai/api/v1`, e
re-sondado em 6 de agosto após revisão adversarial._

Este documento não resume documentação. Cada linha abaixo saiu de uma requisição
real. O script que a reproduz é `scripts/probe-openrouter.ts`:

```bash
npx tsx scripts/probe-openrouter.ts
```

**A lição da revisão, que vale mais que qualquer tabela abaixo:** os dois erros
factuais mais graves desta sondagem foram **o mesmo erro** — consultar o catálogo
pela modalidade errada e concluir que algo "não existe". Foi assim que os modelos
de imagem chineses "sumiram", e foi assim que se afirmou que "não existe modelo de
voz chinês" (existem quatro). Antes de escrever que o OpenRouter **não tem** algo,
rode `?output_modalities=` com **cada** valor do enum:
`text, image, audio, embeddings, speech, all`.

## Por que sondar sem chave é melhor do que sondar com chave

Não havia chave válida na máquina (as presentes devolvem `401 User not found.`).
Isso não atrapalhou — ao contrário. O OpenRouter valida o **corpo antes da
autenticação** em `/images/generations` e `/audio/speech`, então um corpo vazio
devolve `400 ZodError` com os campos obrigatórios listados. Mandando um **tipo
errado de propósito** num campo candidato, o Zod devolve o nome do campo e, quando
é enum, **a lista completa de valores aceitos**. Foi assim que os enums abaixo
foram obtidos, sem nunca ter gastado um centavo nem adivinhado um schema.

### Como distinguir os três tipos de "não deu certo"

| Resposta | Significado |
| --- | --- |
| `400` + `ZodError` JSON | A rota **existe** e validou o corpo. A mensagem revela o schema. |
| `401` + `{"error":{"message":"User not found."}}` | A rota **existe**; a chave enviada é inválida. |
| `401` + `{"error":{"message":"No cookie auth credentials found"}}` | A rota **existe**; nenhuma credencial foi enviada. |
| `404` + página HTML do Next.js | A rota **não existe**. |

A distinção entre as duas mensagens de 401 é útil no adapter: `User not found.`
classifica como `invalid_key`; a outra significa que o header nem foi montado.

Grupo de controle: `POST /rota-que-nao-existe` e `GET /audio/models` devolvem HTML.
Sem esse controle, não daria para afirmar que um 404 quer dizer alguma coisa.

## Tabela de rotas

A coluna **"Como falha"** e a existência de cada rota vieram desta sondagem. A
coluna **"Resposta"** é mista: onde está marcada com ⚠️, o formato **não** foi
observado aqui — veio do handoff da sondagem anterior, que tinha chave. Sem chave
válida só dá para provar o schema de **entrada**, nunca o de saída.

| Rota | Método | Corpo mínimo aceito | Resposta | Como falha |
| --- | --- | --- | --- | --- |
| `/models` | GET | — (público, sem chave) | `{data:[340 modelos]}` | não falha |
| `/models?output_modalities=image` | GET | — | `{data:[42]}` | filtro inválido → `400 ZodError` |
| `/models?input_modalities=audio` | GET | — | `{data:[26]}` | idem |
| `/models?output_modalities=audio` | GET | — | `{data:[4]}` | idem |
| `/images/models` | GET | — | `{data:[40]}` | não falha |
| `/images/models/{id}/endpoints` | GET | — | `{endpoints:[{pricing,supported_parameters}]}` | id inexistente → `404` |
| `/embeddings/models` | GET | — | `{data:[31]}` | não falha |
| `/key` | GET | — | (exige chave) | `401 User not found.` |
| `/credits` | GET | — | (exige chave) | `401 User not found.` |
| `/chat/completions` | POST | `model` + `messages` | ⚠️ `{choices:[{message:{content}}]}` | **auth ANTES do corpo** → `401` |
| `/images/generations` | POST | `model` + `prompt` | ⚠️ `{data:[{b64_json, media_type}]}` | **corpo ANTES da auth** → `400 ZodError` |
| `/audio/speech` | POST | `model` + `input` | ⚠️ **bytestream cru** (mp3/pcm), não JSON | **corpo ANTES da auth** → `400 ZodError` |
| `/audio/transcriptions` | POST | multipart | ⚠️ `{text}` | **auth ANTES do corpo** → `401` |
| `/audio/models` | GET | — | — | `404` — **não existe** |
| `/models/images`, `/speech/models`, `/video/models` | GET | — | — | `404` — **não existem** |

Nota sobre `/images/models/{id}/endpoints`: o objeto vem na **raiz** (`{id,
endpoints:[…]}`), não dentro de `data`. Um `jq '.data.endpoints'` devolve `null` e
faz parecer que o campo não existe — foi o que aconteceu na primeira tentativa
desta sondagem.

### Descoberta importante: `/models` SEM FILTRO esconde os geradores de imagem

Não existe catálogo escondido — existe um parâmetro que muda o conjunto devolvido.
Os três números, sondados:

```
GET /api/v1/models                          → 340  (payload sem filtro)
GET /api/v1/models?output_modalities=image  →  42  (os 40 geradores + auto e auto-beta)
GET /api/v1/images/models                   →  40
```

O payload sem parâmetro **não carrega** os 31 geradores dedicados. Dos 40 do
catálogo de imagem, só **9** aparecem em `/models` sem filtro — justamente os que
também são modelos de chat multimodal (6 Gemini, 3 GPT). Filtrar aquele payload no
cliente por `output_modalities ∋ image` devolve **11** (esses 9 + os 2
auto-routers), e nunca vai achar `qwen/qwen-image-3` nem
`bytedance-seed/seedream-4.5`, que simplesmente não estão lá.

Com o filtro aplicado no servidor, o conjunto **cresce** para 42. Ordenando os ids,
`?output_modalities=image` e `/images/models` são a **mesma lista** — a única
diferença são os dois auto-routers. Não são catálogos distintos; são a mesma lista
com dois schemas: em `/images/models`, `supported_parameters` é um **objeto** que
descreve tipos e enums por parâmetro; no catálogo de texto é um array de strings.
Só o catálogo de texto traz `benchmarks` — em `/images/models` nenhum dos 40 tem.

**A regra:** para qualquer capacidade que não seja texto, consulte com
`?output_modalities=<modalidade>`. Sem o parâmetro, o catálogo mente por omissão.

Também existe `/embeddings/models` (31 modelos), pelo mesmo padrão.

Para áudio **não há** `/audio/models` (404), mas isso **não** impede a enumeração:
`GET /models?output_modalities=audio` devolve 4 modelos, e
`GET /models?input_modalities=audio` devolve 26. Foi assim que as tabelas de voz e
transcrição abaixo foram montadas. O que continua sem enumeração é outra coisa,
mais estreita: **quais desses modelos a rota `/audio/speech` de fato aceita** — o
catálogo lista capacidade do modelo, não cobertura da rota, e as duas coisas podem
não coincidir.

## `POST /images/generations` — schema completo extraído

Obrigatórios: `model` (string), `prompt` (string).

| Campo | Tipo | Valores aceitos |
| --- | --- | --- |
| `aspect_ratio` | enum | `1:1` `1:2` `1:4` `1:8` `2:1` `2:3` `3:2` `3:4` `4:1` `4:3` `4:5` `5:4` `8:1` `9:16` `16:9` `9:19.5` `19.5:9` `9:20` `20:9` `9:21` `21:9` `auto` |
| `resolution` | enum | `512` `1K` `2K` `4K` |
| `output_format` | enum | `png` `jpeg` `webp` `svg` |
| `background` | enum | `auto` `transparent` `opaque` |
| `quality` | enum | `auto` `low` `medium` `high` |
| `n` | number | — |
| `seed` | number | — |
| `size` | string | — |
| `input_references` | array | — |
| `provider` | object | `{ allow_fallbacks: boolean, order: array, sort: ? }` |

Campos que o Zod **ignora** (passaram direto para o 401, logo não estão no schema):
`response_format`, `width`, `height`, `image`, `user`, `style`, `moderation`,
`transparent`, `num_images`, `negative_prompt`, `models`, `extra_body`,
`image_references`.

Note que o enum de topo é a **união** do que todos os modelos suportam. O que cada
modelo aceita de fato está em `/images/models/{id}/endpoints`, e é mais restrito —
`qwen/qwen-image-3` aceita 13 dos 22 aspectos, `bytedance-seed/seedream-4.5`
aceita 18. Validar contra o enum de topo não basta.

## `POST /audio/speech` — schema completo extraído

Obrigatórios: `model` (string), `input` (string).

| Campo | Tipo | Valores aceitos |
| --- | --- | --- |
| `response_format` | enum | `mp3` `pcm` |
| `voice` | string | — |
| `speed` | number | — |
| `provider` | object | — |

Ignorados pelo schema: `instructions`, `language`, `format`, `stream_format`,
`seed`, `sample_rate`.

Isto tem consequência de produto: **`instructions` não existe nesta rota**. O tom
emocional por fala de NPC, que a versão OpenAI fazia com `gpt-4o-mini-tts`, não
tem equivalente direto aqui. Ou entra no texto do `input`, ou passa por
`/chat/completions` com um modelo de saída de áudio.

## Raciocínio no DeepSeek V4 — o que o catálogo declara

`GET /models` traz, para `deepseek/deepseek-v4-pro` **e** `deepseek/deepseek-v4-flash`:

```json
"reasoning": {
  "mandatory": false,
  "supported_efforts": ["xhigh", "high"],
  "default_effort": "high"
}
```

**Só `xhigh` e `high` são valores válidos.** `low`, `medium` e `minimal` não são
aceitos por este modelo — ainda que existam no vocabulário do OpenRouter (o
catálogo inteiro exibe 20 combinações distintas de `supported_efforts`, entre elas
`max|xhigh|high|medium|low` e `high|medium|low|minimal`).

Como `mandatory` é `false`, o raciocínio **pode ser desligado** — e é essa a
semântica que `constants/models.ts` dá ao valor `minimal`.

Sobre a afirmação de que o valor de topo se chama `max` e não `xhigh`: o catálogo
do OpenRouter declara **`xhigh`** para o DeepSeek V4, e `max` aparece em
`supported_efforts` de **outros** modelos. Ou seja, `max` é o nome do topo na API
**nativa** da DeepSeek; no OpenRouter o valor normalizado é `xhigh`. A conversão
está em `DEEPSEEK_NATIVE_EFFORT_ALIAS`, e só é necessária se algum dia o app falar
direto com a DeepSeek.

## Preços de texto — do catálogo, não de memória

| Modelo | Contexto | Máx. saída | Entrada | Saída | Cache (leitura) |
| --- | --- | --- | --- | --- | --- |
| `deepseek/deepseek-v4-pro` | 1.048.576 | 384.000 | $0,435/M | $0,87/M | $0,003625/M |
| `deepseek/deepseek-v4-flash` | 1.048.576 | 131.072 | $0,0882/M | $0,1764/M | $0,01764/M |

`deepseek-v4-pro` declara `supported_parameters` com `reasoning`,
`reasoning_effort`, `response_format`, `structured_outputs`, `tools`, `seed`,
`temperature`, `top_p`, `top_k`, `logprobs` — tudo que o registry precisa.

O catálogo também traz `benchmarks` para muitos modelos. Para o `deepseek-v4-pro`:
`artificial_analysis.intelligence_index = 44.3`, `coding_index = 59.4`,
`agentic_index = 36.4`.

## Voz — `audio` e `speech` são DUAS modalidades diferentes

Mandando um valor inválido no filtro, o Zod devolve o enum completo:

```
GET /models?output_modalities=banana
→ 400 "Invalid output_modalities value: \"banana\".
       Valid values are: text, image, audio, embeddings, speech, all"
```

**`speech` é um valor distinto de `audio`, e ninguém tinha consultado.** Quem filtra
só por `audio` vê 4 modelos e conclui que o catálogo de voz é minúsculo. É falso:

| Filtro | Devolve | O que são |
| --- | --- | --- |
| `?output_modalities=audio` | **4** | modelos de CHAT que emitem áudio (2 deles são música) |
| `?output_modalities=speech` | **19** | modelos de **TTS dedicados** |

### Os 4 de `audio` (chat com saída de áudio)

| Modelo | Áudio saída |
| --- | --- |
| `openai/gpt-audio-mini` | **$2,40/M** ← `SPEECH_MODEL_CHAIN[0]` |
| `openai/gpt-audio` | $64/M |
| `google/lyria-3-pro-preview` · `google/lyria-3-clip-preview` | música, não fala |

`gpt-audio-mini` é **26x mais barato** que o `gpt-audio` na saída de áudio, para uma
diferença que o jogador não percebe em fala curta de NPC.

### Os 19 de `speech` (TTS dedicado) — e sim, há chineses

⚠️ **Correção de um erro que atravessou a revisão.** Estava escrito aqui que **"não
existe modelo de voz chinês"**. É **FALSO**, e o erro é o mesmo do catálogo de
imagem: consultar a modalidade errada. Há quatro chineses, sondados em 2026-08-06:

Preços do campo `pricing.prompt` (token de texto de ENTRADA); todos têm
`completion: 0`. Só marco origem onde ela é inequívoca — para os demais não
verifiquei a jurisdição e não vou supor:

| Modelo | $/M token de texto | Origem |
| --- | --- | --- |
| `hexgrad/kokoro-82m` | **$0,62** | — (o mais barato dos 19) |
| `zyphra/zonos-v0.1-transformer` · `-hybrid`, `sesame/csm-1b`, `canopylabs/orpheus-3b-0.1-ft` | $7 | — |
| **`qwen/qwen-audio-3.0-tts-flash`** | **$15** | 🇨🇳 **Alibaba** |
| `fish-audio/s1` · `s2-pro` · `s2.1-pro` | $15 | — |
| `microsoft/mai-voice-2-flash` | $15 | 🇺🇸 Microsoft |
| `x-ai/grok-voice-tts-1.0` | $15 | 🇺🇸 xAI |
| `mistralai/voxtral-mini-tts-2603` | $16 | 🇫🇷 Mistral |
| **`qwen/qwen-audio-3.0-tts-plus`** | **$20** | 🇨🇳 **Alibaba** |
| `microsoft/mai-voice-2` | $22 | 🇺🇸 Microsoft |
| `deepgram/aura-2` | $30 | 🇺🇸 Deepgram |
| **`minimax/speech-2.8-turbo`** | **$60** | 🇨🇳 **MiniMax** |
| **`minimax/speech-2.8-hd`** | **$100** | 🇨🇳 **MiniMax** |
| `google/gemini-3.1-flash-tts-preview` | $1 in + $20 out | 🇺🇸 Google |
| `fish-audio/s2.1-pro-free:free` | $0 | — (tier `:free`, com limite de taxa) |

**Não mudei `SPEECH_MODEL_CHAIN` nesta onda**, por dois motivos honestos:

1. **A base de cobrança é outra.** Estes 19 cobram por token de **texto de entrada**
   (`completion: 0`); o `gpt-audio-mini` cobra por token de **áudio de saída**
   ($2,40/M). Comparar exige uma taxa verificada de tokens de áudio por segundo de
   fala, que **não consegui verificar** — e chutar essa taxa seria repetir
   exatamente o erro que este documento acabou de corrigir.
2. **Não dá para provar que `/audio/speech` aceita estes ids.** A rota valida corpo
   antes da auth, mas o `model` só é resolvido depois. O catálogo declara
   capacidade do modelo, não cobertura da rota.

**Isto é trabalho para a onda seguinte, e é material:** o usuário pediu modelo
chinês de custo-benefício, e `qwen/qwen-audio-3.0-tts-flash` é uma opção real que
esta onda não sabia que existia. Quem for medir precisa (a) obter a taxa de tokens
de áudio do `gpt-audio-mini` com chave real e (b) confirmar a rota. Com esses dois
números a comparação fecha.

## Transcrição — escolhida por modalidade e preço

`GET /models?input_modalities=audio` devolve 26 modelos. Os que declaram tarifa
própria de áudio no campo `pricing.audio`:

| Modelo | `pricing.audio` | Fornecedor | Papel |
| --- | --- | --- | --- |
| `google/gemini-3.5-flash-lite` | **$0,30/M** | Google | **fallback** |
| `google/gemini-3.1-flash-lite` | $0,50/M | Google | — |
| `openai/gpt-audio-mini` | $0,60/M | OpenAI | **principal** |
| `openai/gpt-audio` | $32,00/M | OpenAI | — |
| `mistralai/voxtral-small-24b-2507` | $100,00/M | Mistral | ❌ descartado |

⚠️ **Correção de método, e o motivo desta tabela existir.** Uma versão anterior
escolheu o `voxtral-small-24b-2507` como fallback porque era "o único cuja
descrição se declara ASR". Selecionar por palavra-chave na descrição, em vez de por
`input_modalities`, elegeu **o modelo mais caro do catálogo inteiro** — $100/M,
**333x** o do substituto. Filtrando por modalidade, como acima, a lista real
aparece e a escolha é trivial.

O fallback ficou `google/gemini-3.5-flash-lite`: metade do preço do próprio
principal e de **outro fornecedor**, que é o ponto de um fallback.

Aceitam áudio na entrada mas **não declaram `pricing.audio`**, e por isso ficaram
de fora apesar de terem `prompt` mais barato: `xiaomi/mimo-v2.5` ($0,14/M),
`thinkingmachines/inkling-small` ($0,50/M) e
`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` ($0). A tarifa do token de
áudio deles é desconhecida — não dá para orçar, então não entram.

## Limites do que foi possível provar

Honestidade sobre o alcance desta sondagem:

1. **`/chat/completions` autentica antes de validar o corpo.** Sem chave válida
   não dá para provar empiricamente que `thinking` e `reasoning_effort` são
   mutuamente exclusivos, nem que `reasoning_effort` precisa ir na raiz. Ambos
   seguem como **premissa herdada**, não como fato sondado. O primeiro teste com
   chave real deve confirmá-los.
2. **Não há `/audio/models` — mas há como enumerar.** A rota é 404; a enumeração
   sai de `GET /models?output_modalities=audio` (4), `=speech` (19) e
   `?input_modalities=audio` (26), que funcionam. O que **não** é verificável sem
   chave é mais estreito: se a rota `/audio/speech` aceita cada um desses ids. O
   catálogo declara capacidade do modelo, não cobertura da rota.
   `SPEECH_MODEL_CHAIN` e `TRANSCRIPTION_FALLBACK_MODEL` são escolhas informadas
   pelo catálogo, não listas verificadas contra a rota.
3. **O formato de resposta de `/images/generations`, `/audio/speech`,
   `/audio/transcriptions` e `/chat/completions`** (`b64_json`, bytestream,
   `{text}`, `choices[]`) vem do handoff da sondagem anterior, feita com chave.
   Esta sondagem confirmou os schemas de **entrada**, não os de saída. As células
   correspondentes estão marcadas com ⚠️ na tabela de rotas.
4. **`TRANSCRIPTION_FALLBACK_MODEL` é um modelo Google numa rota de formato
   OpenAI.** `/audio/transcriptions` autentica antes de validar o corpo, então não
   dá para confirmar sem chave que ela aceita `google/gemini-3.5-flash-lite`. Se
   recusar, o fallback tem de entrar por `/chat/completions` com o áudio como
   content part. O adapter precisa prever as duas formas.
5. **Nenhum benchmark de imagem cobre os modelos que escolhemos.** Os 40 de
   `/images/models` não trazem `benchmarks`; o catálogo de texto traz
   `design_arena` para 11, e nenhum é chinês. A evidência de qualidade da cadeia é
   externa e está em `docs/image-model-selection.md`, com as ressalvas lá.
6. **A comparação TTS × chat-com-áudio ficou em aberto.** Os 19 modelos de
   `?output_modalities=speech` cobram por token de TEXTO de entrada; o
   `gpt-audio-mini` cobra por token de ÁUDIO de saída. Sem uma taxa verificada de
   tokens de áudio por segundo de fala, as duas escalas não são comparáveis, e
   **não estimei essa taxa de propósito** — foi exatamente esse tipo de número
   chutado que produziu os erros que esta revisão corrigiu. É a única decisão de
   modelo desta onda que fica declaradamente incompleta.
7. **Nenhuma destas escolhas foi exercida contra a API.** Não há chave válida:
   `npx tsx scripts/verify-providers.ts` devolve **0 PASS · 4 FAIL · 2 SKIP** (as
   falhas são `401 invalid_key`). Tudo aqui é decisão baseada em catálogo — o
   primeiro turno de jogo real por OpenRouter ainda não aconteceu.

   **O registry, esse sim, já é consumido pelo código** — a frase anterior desta
   linha, que dizia o contrário, estava errada. Ele é importado por
   `services/providers/index.ts:27-36` (`TASK_MODELS`, `IMAGE_MODEL_CHAIN`,
   `SPEECH_MODEL_CHAIN`, `PRIMARY_PROVIDER`, `OPENCODE_ZEN_ENABLED`,
   `CREDENTIAL_STORAGE_KEYS`, `TRANSCRIPTION_MODEL`,
   `TRANSCRIPTION_FALLBACK_MODEL`), por `utils/ai.ts:26` e por
   `scripts/verify-providers.ts:26`. O caminho de execução existe ponta a ponta; o
   que não existe é a prova contra o serviço real.
