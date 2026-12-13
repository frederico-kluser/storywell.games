# Camada de Provedores de IA · storywell.games

_Onda 1 — substitui o acoplamento direto ao SDK `openai` por uma camada própria._

Esta camada é o único lugar do app que fala com um serviço de IA. Nada fora de
`services/providers/` deve montar URL, cabeçalho ou corpo de requisição.

---

## 1. Divisão de responsabilidade

**OpenRouter é o provedor ÚNICO e OBRIGATÓRIO.** Uma chave só cobre o jogo
inteiro: texto, decisão, imagem, voz e transcrição. O OpenCode Zen continua no código
como alternativa de texto, mas está **desligado**: `OPENCODE_ZEN_ENABLED` é
`false` em `constants/models.ts` e `hasOpenCodeKey` em
`services/providers/index.ts` só devolve `true` com a flag ligada. Uma chave
salva em `storywell_opencode_key` hoje não desvia nada — antes desviava, e a
flag era decorativa.

| Capacidade   | Provedor          | Base URL                         | Observação                                     |
| ------------ | ----------------- | -------------------------------- | ---------------------------------------------- |
| Texto        | **OpenRouter**    | `https://openrouter.ai/api/v1`   | Padrão. Modelo do registry, sempre `autor/modelo`. |
| Texto (alternativa DESLIGADA) | **OpenCode Zen** | `https://opencode.ai/zen/v1` | Inalcançável: `OPENCODE_ZEN_ENABLED = false` e o roteador OBEDECE a flag. |
| Decisão      | **OpenRouter**    | `POST /api/alpha/decisions`      | `liquid/d1.3-ultra`; resposta tipada, sem geração de texto. |
| Imagem       | **OpenRouter**    | `POST /images/generations`       | Sem chave → erro `unsupported` legível.         |
| Voz          | **OpenRouter**    | `POST /audio/speech`             | Sem chave → **Web Speech API**.                 |
| Transcrição  | **OpenRouter**    | `POST /audio/transcriptions`     | Web Speech não transcreve arquivo.              |

### 1.1 Modelos atuais (2026-12-12)

| Uso | Modelo | Rota |
| --- | --- | --- |
| Texto | `deepseek/deepseek-v4.1-flash-1017` | `POST /chat/completions` (raciocínio `high`/`max`; `minimal` desliga) |
| Decisão | `liquid/d1.3-ultra` | `POST /api/alpha/decisions` (alpha; `noul`/`choice`/`score`) |
| Imagem | `google/gemini-nano-banana-3` | `POST /images/generations`, resolução **1K** (sem 4K) |

`services/providers/decisions.ts` implementa a Decisions API. O modelo não gera
texto: devolve probabilidade por rótulo. `services/ai/decision.ts` usa isso para
veredito e dificuldade; o motor do jogo continua calculando as chances. Se a
alpha falhar (404/401/402), o chamador cai no caminho de chat existente.

### A chave do jogador

`resolveCredentials()` procura a chave do OpenRouter em TRÊS lugares, nesta ordem:

1. o que o chamador passou (`resolveCredentials({ openrouter })`);
2. `localStorage['storywell_openrouter_key']`;
3. `localStorage['infinitum_api_key']` — a chave da versão anterior.

O item 3 não é cosmético: **é a única fonte real hoje.** A UI atual grava a chave
em `infinitum_api_key` (`hooks/useGameEngine.ts`) e nada no app jamais escreveu
`storywell_openrouter_key`. Sem ler a chave legada, `getImageProvider` lança
`unsupported`, `utils/ai.ts` engole o erro e **todo avatar e cenário voltam
`undefined`**, a voz cai no Web Speech sem bytes e a transcrição estoura.

`ProviderCredentials` reflete isso: `openrouter` é **obrigatório**, `opencode` é
opcional.

### Por que OpenCode Zen não faz imagem nem áudio

Verificado empiricamente contra o serviço real:

- `GET /v1/models` → 200 (público, sem auth), 61 modelos. Busca por
  `image|tts|audio|speech|whisper|embed` no catálogo → **zero ocorrências**.
- `POST /v1/images/generations` → **404** (devolve o HTML da landing page).
- `POST /v1/audio/speech` → **404**. `POST /v1/audio/transcriptions` → **404**.

Por isso `opencodeZen.ts` implementa **apenas** `TextProvider`.

---

## 2. Contratos de API verificados

Os campos abaixo não foram inferidos de documentação: vieram das respostas de
validação do próprio OpenRouter (Zod) e das respostas de erro reais.

### `POST /api/v1/images/generations`

```jsonc
// Requisição — obrigatórios: model, prompt; aspect_ratio e resolution são opcionais
{ "model": "qwen/qwen-image-3", "prompt": "…", "n": 1, "aspect_ratio": "16:9", "resolution": "1K" }

// Resposta — a imagem vem em BASE64; esta rota NÃO devolve URL
{ "created": 1748372400,
  "data": [{ "b64_json": "<base64>", "media_type": "image/png" }],
  "usage": { "prompt_tokens": 0, "completion_tokens": 4175, "total_tokens": 4175, "cost": 0.04 } }
```

Omitir `prompt` devolve `400 ZodError: "Invalid input: expected string, received undefined"`,
o que confirma a obrigatoriedade dos dois campos.

`resolution` aceita `512` | `1K` | `2K` | `4K` — sondado em 2026-08-06 mandando
`"resolution":"9K"` e lendo o `ZodError` (`"values": ["512","1K","2K","4K"]`);
o mesmo corpo com `"1K"` passa da validação e para no 401. O app manda `1K`
(`IMAGE_RESOLUTION`), pelo peso em bytes no IndexedDB — a conta está no registry.

### `POST /api/v1/audio/speech`

```jsonc
// Requisição — obrigatórios model e input; voice, response_format e speed opcionais.
{ "model": "openai/gpt-audio-mini", "input": "…", "voice": "alloy", "response_format": "mp3" }
```

A resposta é um **bytestream de áudio cru**, não JSON. O provedor também aceita a
variante JSON com base64, caso um gateway intermediário a devolva.

`response_format` aceita **`mp3` e `pcm`, e só** — sondado em 2026-08-06 mandando
`"wav"` e lendo o `ZodError`: `"values": ["mp3","pcm"]`. Uma versão anterior deste
documento (e o comentário de `openRouter.ts`) listava `wav`; era falso.

#### Esta rota NÃO tem `instructions` nem `language`

Sondado: a rota valida o corpo **antes** de autenticar, e o `ZodError` devolvido
expõe o schema aceito — `model` e `input` obrigatórios, mais `voice`,
`response_format` e `speed`. O contrato `SpeechRequest` continua aceitando
`instructions` (direção de tom, montada por `buildTTSInstructions`) e `language`,
mas eles **não chegam ao modelo**.

E o Zod **não recusa** o que não conhece: ele descarta. Mandar `instructions`
dentro de um corpo válido devolve **401** (auth), não 400 — sondado em
2026-08-06. Isso torna o problema pior, não melhor: a direção não daria erro
nenhum, evaporaria em silêncio. É por isso que quem a descarta é o nosso
adapter, em voz alta.

O que o provedor faz com eles, deliberadamente:

- **não** funde a direção dentro do `input` — o modelo leria "fale com raiva
  contida" em voz alta no meio da narração;
- **avisa** em `console.warn` dizendo exatamente o que foi descartado;
- **devolve** `SpeechResponse.unsupportedDirectives`, para a UI poder contar.

O inegociável é esse: a direção de tom não some em silêncio.

### `POST /api/v1/audio/transcriptions`

Multipart com `file` e `model`. A rota existe (responde 401 sem auth, não 404).

### Proporções de imagem

`square → 1:1` · `landscape → 16:9` · `portrait → 9:16`.

O mapa vive em `IMAGE_ASPECT_RATIO` (`constants/models.ts`) e `openRouter.ts` o
**reexporta** como `ASPECT_RATIOS`. Eram duas cópias literais que concordavam por
sorte; agora concordam por construção.

---

## 3. Reasoning — as duas convenções

Este é o detalhe que mais quebra integração, porque os dois provedores usam
formatos **diferentes** para a mesma ideia.

| Provedor         | Onde vai o campo                 | Nome do nível máximo |
| ---------------- | -------------------------------- | -------------------- |
| OpenRouter       | `reasoning: { effort }` **aninhado**    | `xhigh`              |
| OpenCode Zen / DeepSeek nativo | `reasoning_effort` na **RAIZ** do corpo | `max`   |

O tipo `ReasoningEffort` do contrato é **`minimal | high | xhigh`, e só**;
`openRouter.ts` envia como está, `opencodeZen.ts` traduz `xhigh → max` na saída
usando `DEEPSEEK_NATIVE_EFFORT_ALIAS` do registry.

`low` e `medium` foram **removidos da união**. Eles estavam no tipo e o adapter
os mandava crus — o que renderia 400, porque o catálogo declara
`supported_efforts: ["xhigh","high"]`. Agora o compilador recusa; e para quem
chega por JavaScript ou por um `as`, `assertSupportedEffort` recusa em runtime,
antes da requisição, com a lista aceita escrita no erro.

### O que o catálogo aceita (FATO sondado em 2026-08-05)

`GET /api/v1/models` declara, para `deepseek/deepseek-v4-pro` **e** para
`deepseek/deepseek-v4-flash`:

```jsonc
"reasoning": { "mandatory": false, "supported_efforts": ["xhigh", "high"], "default_effort": "high" }
```

Ou seja: **`low`, `medium` e `minimal` NÃO são valores aceitos** por esses
modelos. Consequências práticas, ambas implementadas:

- degradar de `xhigh` para `medium` produziria **outro 400** — por isso a
  degradação REMOVE o campo, nunca baixa o nível;
- `minimal` sempre quis dizer "não pense", então no OpenRouter ele vira
  `reasoning: { enabled: false }` — permitido, porque `mandatory` é `false` — e
  não uma string que o provedor recusaria.

### PREMISSA herdada, não fato sondado

Duas coisas continuam **não verificadas** e estão marcadas como premissa no
código (`services/providers/opencodeZen.ts`, bloco `## Reasoning`):

1. que `reasoning_effort` vai no nível RAIZ do corpo (e não aninhado);
2. que `reasoning_effort` e `thinking` são mutuamente exclusivos (mandar os dois
   daria HTTP 400) — razão pela qual `thinking` nunca é enviado.

O motivo é concreto: `/chat/completions` autentica **antes** de validar o corpo,
e não há chave válida disponível — toda sondagem devolve 401 sem chegar ao
validador. Quem tiver uma chave válida deve confirmar as duas e promover o bloco
a fato.

### Degradação automática — nos DOIS provedores

Antes só o OpenCode Zen degradava. Com o pivô, **todo** o texto do jogo passa
pelo OpenRouter, então a degradação virou obrigatória lá também: o primeiro
modelo que recusasse `reasoning` ou `json_schema` derrubaria a partida com um 400
seco. As heurísticas (`isReasoningRejection`, `isJsonSchemaRejection`) vivem em
`http.ts`, uma cópia só, usada pelos dois.

`generateText` degrada sozinho, no máximo uma vez por motivo:

1. `400` mencionando `json_schema` / `response_format` / `structured`
   → repete com `response_format: { type: 'json_object' }`.
2. `400` mencionando `reasoning` / `thinking` / `effort`
   → repete **sem** o campo de raciocínio.

Um `400` genérico (contexto estourado, prompt inválido) **não** dispara
degradação — repetir mascararia o erro real. Uma requisição jamais falha só
porque um campo opcional não era suportado.

---

## 3.1 O id do modelo nunca é adivinhado

O OpenRouter identifica todo modelo por `autor/modelo`. O registry
(`constants/models.ts`) entrega ids qualificados; se um id chegar ao roteador sem
a barra, `generateText` falha na hora com `unsupported` e uma mensagem que diz
onde arrumar — **antes** de qualquer requisição.

Existia uma função que prefixava `deepseek/` cegamente. Ela morreu: prefixar um
autor arbitrário produz um id que não existe no catálogo, e o jogador recebia um
404 sem explicação em vez de um erro que aponta o arquivo errado.

---

## 4. Módulos

```
services/providers/
  contracts.ts     interfaces CONGELADAS (TextProvider, ImageProvider, …)
  http.ts          fetch endurecido: AbortController + timeout, retry com backoff
                   exponencial + jitter, limitador de concorrência, mapeamento
                   HTTP → ProviderError
  json.ts          parseJsonResponse(): objeto balanceado, preâmbulo em prosa,
                   vírgula final, cerca markdown, truncamento
  opencodeZen.ts   TextProvider (alternativa opcional)
  openRouter.ts    Text + Image + Speech + Transcription — o provedor do jogo
  webSpeech.ts     Speech + Transcription via API nativa do browser
  index.ts         roteador por capacidade + resolução de credenciais
utils/ai.ts        fachada fina — preserva 100% da superfície pública anterior
```

### Transporte (`http.ts`)

| Ajuste                | Padrão   | Por quê                                                |
| --------------------- | -------- | ------------------------------------------------------ |
| `DEFAULT_TIMEOUT_MS`  | 90 000   | Geração de imagem é o caso lento.                      |
| `DEFAULT_RETRIES`     | 2        | Até 3 chamadas no total.                               |
| `DEFAULT_CONCURRENCY` | 4        | A inicialização dispara 6+ chamadas; sem teto vira 429.|

Só é repetido o que faz sentido repetir: `429`, `408`, `5xx` e falha de rede.
`401`, `402`, `404` e `400` **nunca** são repetidos.

O backoff é `min(maxDelay, base · 2^tentativa)` com jitter entre 50% e 100% —
o jitter evita que N avatares repitam no mesmo milissegundo.

#### `Retry-After` manda no backoff

Quando o servidor responde `Retry-After`, é ele quem decide a espera — não o
backoff. `parseRetryAfter` entende os dois formatos do RFC 9110 §10.2.3:
`delay-seconds` (`Retry-After: 120`) e `HTTP-date`; data no passado vira `0`.

Sem isso, um servidor pedindo 120 s recebia nova tentativa em 500 ms, outra em
1 000 ms, e as três tentativas queimavam em 1,5 s para colher o mesmo 429.

Acima de `DEFAULT_MAX_RETRY_AFTER_MS` (30 s) a chamada **desiste na hora**, com
aviso: repetir antes do prazo só devolveria o mesmo erro, e congelar a UI por
minutos é pior do que dizer ao jogador o que aconteceu.

#### O prazo cobre a LEITURA do corpo

`fetchAndRead(url, init, options, consume)` mantém o `AbortController` armado
enquanto o corpo é consumido. `fetchJson` e a rota de voz passam por ele.

O defeito que isso corrige era real e reproduzido: o `clearTimeout` rodava ao
receber os **cabeçalhos**, antes de `.text()`. Um gateway que devolvesse
cabeçalhos e travasse o stream deixava a promessa pendurada para sempre — medido
em 402 ms depois de um `timeoutMs: 50`.

`fetchWithRetry` (que devolve a `Response` crua) continua exportada, mas o prazo
dela termina nos cabeçalhos; prefira `fetchAndRead`.

### Classificação de erro

`ProviderError.kind` é estável entre provedores: `invalid_key`,
`insufficient_quota`, `rate_limit`, `timeout`, `aborted`, `content_policy`,
`bad_response`, `network`, `unsupported`, `unknown`.

Três formatos de corpo são reconhecidos:

```jsonc
// OpenCode Zen
{ "type": "error", "error": { "type": "AuthError", "message": "Invalid API key." } }
// OpenRouter — atenção: "code" é NÚMERO
{ "error": { "message": "User not found.", "code": 401 } }
// OpenRouter (validação)
{ "success": false, "error": { "name": "ZodError", "message": "…" } }
```

---

## 5. Como consumir

```ts
import {
	generateTextForTask,
	generateImage,
	synthesizeSpeech,
	transcribe,
	parseJsonResponse,
	resolveCredentials,
	ProviderError,
} from '../services/providers';

// Texto: a tarefa escolhe modelo, raciocínio, temperatura e formato.
const response = await generateTextForTask('gameMaster', [
	{ role: 'system', content: systemPrompt },
	{ role: 'user', content: playerAction },
]);

const turn = parseJsonResponse<GMResponse>(response.text, { label: 'gameMaster' });
```

`generateTextForTask` lê `TASK_MODELS` de `constants/models.ts`. **Nenhum
chamador deve escrever nome de modelo em literal.**

```ts
// Imagem — percorre IMAGE_MODEL_CHAIN sozinha
const image = await generateImage(prompt, credentials, { aspect: 'landscape' });
image.dataUri; // pronto para <img src>

// Voz — OpenRouter, senão Web Speech
const speech = await synthesizeSpeech(text, credentials, { voice: 'nova' });

// Transcrição — exige chave do OpenRouter
const { text } = await transcribe(audioBlob, credentials, { language: 'pt' });
```

### Tratamento de erro

```ts
try {
	await generateTextForTask('gameMaster', messages);
} catch (error) {
	if (error instanceof ProviderError) {
		switch (error.kind) {
			case 'invalid_key':        /* pedir a chave de novo */ break;
			case 'insufficient_quota': /* avisar sobre créditos */ break;
			case 'rate_limit':         /* o retry já se esgotou  */ break;
			case 'bad_response':       /* o modelo devolveu lixo */ break;
			default:                   /* genérico */
		}
	}
}
```

Para a UI, `utils/errorHandler.parseOpenAIError` já converte qualquer um desses
em `ErrorType` do `ErrorModal`, e `isRecoverableError` diz se vale oferecer um
botão de "tentar de novo" (para `ProviderError` ele usa o campo `retryable`).

### Parsing de JSON

Use **sempre** `parseJsonResponse` para respostas de modelo. Ele resolve:

| Sintoma                                | Tratamento             |
| -------------------------------------- | ---------------------- |
| ` ```json … ``` ` (inclusive sem fechar) | remove a cerca        |
| `"Claro! Aqui está: { … }"`            | corta a prosa          |
| `{ "a": 1, }`                          | remove vírgula final   |
| quebra de linha crua dentro de string  | escapa                 |
| resposta cortada por limite de tokens  | `ProviderError('bad_response')` explícito |
| `"O formato é {chave: valor}. Aqui: {\"a\":1}"` | tenta o candidato SEGUINTE |
| aspa ímpar na prosa antes do JSON      | segunda varredura, ignorando strings |
| abertura `{`/`[` solta na prosa        | recomeça na abertura seguinte; devolve o JSON íntegro |
| aspa ímpar + aspas escapadas no JSON   | objeto externo vence o fragmento aninhado |

As linhas do candidato SEGUINTE e da segunda varredura são o defeito D8: o scanner
pegava o primeiro trecho balanceado e desistia se ele não parseasse. Modelos gostam de
mostrar um formato de exemplo antes do JSON de verdade, e isso perdia a resposta
inteira. Agora `collectJsonCandidates` junta **todos** os candidatos — os da varredura
que respeita strings primeiro, depois os da varredura crua — e cada um leva as três
tentativas de reparo.

As duas últimas linhas da tabela foram implementadas no lote de correções de
2026-12-12 (BUG-003 e BUG-012), em dois modos de falha que ainda escapavam:

- **Abertura solta na prosa não condena o resto do texto (BUG-012).** `scanCandidates`
  guarda o sinal de truncamento de uma varredura que terminou com a abertura aberta e
  **recomeça na abertura seguinte**. Um `{` desemparelhado em texto como
  `Use the opening { marker … {"a":1}` deixou de produzir erro falso de "JSON
  truncado": o `{"a":1}` íntegro é devolvido. O erro de truncamento só aparece quando
  **nenhum** candidato balanceado existe nas duas varreduras — ou seja, quando o próprio
  JSON de verdade foi cortado.
- **Fragmento aninhado não vence o objeto externo (BUG-003).** Com uma aspa ímpar na
  prosa, a varredura que respeita strings começa com o estado invertido e pode fechar um
  trecho **aninhado** dentro do objeto real. Como o fragmento também é JSON válido, ele
  era devolvido em silêncio no lugar do objeto completo — corrupção de dados, não
  recuperação. `collectJsonCandidates` ordena por contenção (`outermostFirst`): os
  trechos que contêm outros vêm primeiro, então o objeto externo é tentado antes do
  fragmento, que continua na lista mas nunca é devolvido no lugar dele.

Prova (exit 0, 2 suites / 4 testes):

```bash
npx jest --maxWorkers=2 \
  __tests__/regression/json-odd-quote-fragment.test.ts \
  __tests__/regression/json-unmatched-prose-opener.test.ts
```

Existe `tryParseJsonResponse`, que devolve `null` em vez de lançar.

---

## 6. Limitação da Web Speech API

`speechSynthesis` **fala, mas não entrega bytes**. Como o contrato pede
`audioBase64`, o provedor devolve string vazia e `mimeType: WEB_SPEECH_MIME`.

```ts
const speech = await synthesizeSpeech(text, credentials);
if (isInlineSynthesis(speech)) {
	// Já tocou. Não persista, não chame playMP3Audio('').
	return;
}
```

`SpeechRecognition` transcreve o **microfone ao vivo** e não aceita `Blob`, então
`webSpeechProvider.transcribe()` falha com `unsupported` e uma mensagem que diz
o porquê. Para ditado use `transcribeFromMicrophone(language)`.

Em ambiente sem `window` (Node, jsdom cru) tudo reporta `unsupported` em vez de
estourar `ReferenceError`.

---

## 7. Harness de verificação real

```bash
OPENROUTER_API_KEY=sk-or-... npx tsx scripts/verify-providers.ts
# OPENCODE_API_KEY é opcional e só acrescenta a verificação da alternativa de texto
```

O script **não usa mock**. Ele executa, em ordem:

1. `deepseek-v4-pro` no OpenRouter com `reasoning xhigh`, pedindo JSON, e valida
   que a resposta é parseável.
2. `deepseek-v4-flash` com `reasoning minimal`.
3. O mesmo texto pelo OpenCode Zen — SKIP se `OPENCODE_API_KEY` não existir.
4. Percorre `IMAGE_MODEL_CHAIN`, salva o PNG em disco e confere o magic number
   `\x89PNG`.
5. Percorre `SPEECH_MODEL_CHAIN`, salva o MP3 e confere `ID3` ou `\xff\xfb`.
6. Reenvia o MP3 do passo anterior para transcrição.
7. Imprime PASS/FAIL/SKIP por capacidade.

As cadeias usam o **mesmo** `isFatalForChain` do roteador (importado de
`http.ts`): no primeiro `invalid_key`, `insufficient_quota` ou cancelamento a
cadeia para. Antes o script não replicava essa regra e uma chave inválida
queimava seis requisições para redescobrir o mesmo 401.

Os artefatos vão para `$TMPDIR/storywell-verify-providers/` — o repositório não é
poluído. Sai com código 1 se qualquer passo falhar; SKIP não reprova.

**Chave ausente vira SKIP, nunca PASS.** Quando toda uma cadeia cai com 401, o
relatório diz explicitamente que a credencial foi recusada e que, portanto, o
formato da requisição não pôde ser verificado de ponta a ponta — para ninguém
sair caçando um bug de payload que não existe.

---

## 8. Defeitos corrigidos nesta onda

| Defeito anterior                                                     | Correção                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| 5 × `new OpenAI({ dangerouslyAllowBrowser: true })` por chamada       | Zero SDK; `fetch` nativo com clientes reaproveitados.  |
| Zero timeout — uma chamada travada travava o turno para sempre        | `AbortController` armado em toda requisição.           |
| Zero retry                                                            | Backoff exponencial + jitter só no que é retentável.   |
| Zero limite de concorrência (6+ chamadas paralelas → 429 garantido)   | `ConcurrencyLimiter` FIFO, teto 4.                     |
| `isRecoverableError` existia e nunca era chamada                      | Passou a considerar `ProviderError.retryable`.         |
| `parseOpenAIError` só entendia o formato da OpenAI                    | Entende os três formatos reais + `ProviderError`.      |
| `validateOpenAIKey` devolvia `false` em QUALQUER exceção              | Só um 401/403 devolve `false`; quota e rede relançam.  |
| Parsing de JSON só removia cercas markdown                            | `parseJsonResponse` cobre todos os modos degenerados.  |

---

## 9. O pivô para o OpenRouter e os defeitos internos

| # | Onde                        | O que era                                                   | O que virou                                                |
| - | --------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| A1 | `utils/ai.ts`              | a chave digitada virava credencial do **Zen**, então o texto NUNCA ia ao OpenRouter | a chave digitada É a do OpenRouter                          |
| A2 | `services/providers/index.ts` | `getTextProvider` cravado em `hasOpenCodeKey → Zen`       | OpenRouter primeiro; o erro pede a chave certa              |
| A3 | `contracts.ts`             | `opencode` obrigatório, `openrouter` opcional               | invertido                                                   |
| A4 | `index.ts`                 | `infinitum_api_key` nunca era lida → imagem/voz mortas       | lida como credencial do OpenRouter                          |
| A5 | `index.ts`                 | `toOpenRouterTextModel` prefixava `deepseek/` às cegas       | função apagada; id sem `/` falha com mensagem acionável     |
| A6 | `services/ai/*`            | literais `gpt-4.1`, `-mini`, `-nano`, `gpt-image-1-mini`     | tudo pela tarefa do registry (`queryLLM({ task })`)         |
| D3 | `openRouter.ts`            | `instructions`/`language` aceitos e descartados em silêncio  | warn + `unsupportedDirectives` na resposta                  |
| D4 | `http.ts`                  | timeout terminava nos cabeçalhos; corpo travado pendurava    | `fetchAndRead` mantém o prazo até o consumo                 |
| D5 | `http.ts`                  | `Retry-After` ignorado                                       | respeitado (segundos e data HTTP), com teto de 30 s         |
| D6 | `openRouter.ts`            | sem degradação de `reasoning` / `json_schema`                | degradação portada, removendo o campo (nunca baixando nível)|
| D8 | `json.ts`                  | primeiro candidato inválido condenava a resposta             | tenta todos os candidatos balanceados                       |
| D9 | `scripts/verify-providers` | não replicava `isFatalForChain`                              | importa a MESMA regra do roteador                           |
