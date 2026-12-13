# Escolha do modelo de imagem

> **Revisão de 2026-12-12 (vale sobre o resto do documento):** o dono pediu
> **gerações baratas do Nano Banana 3, sem 4K**. A cadeia atual em
> `constants/models.ts` é `['google/gemini-nano-banana-3']`, sempre em **1K**
> ($0,0336/imagem de saída no padrão; ~$0,038–$0,068 com tokens de raciocínio).
> As seções históricas abaixo descrevem a escolha anterior (Qwen/Seedream) e
> ficam como registro; não são o estado atual. O fallback de prompt agora é
> **política, não evasão**: remove IP/pessoa real e propõe um personagem
> original; se não couber na política, devolve `REFUSE` e não gera imagem.

_Decidido em 5 de agosto de 2026, a partir do catálogo real do OpenRouter.
Revisado em 6 de agosto de 2026 após revisão adversarial: a seção de qualidade foi
reescrita (a citação anterior estava mal atribuída e media um modelo que não está
no catálogo), a narrativa do "catálogo escondido" foi corrigida, e a resolução foi
redecidida com a conta explícita. A cadeia de modelos não mudou._

**Decisão:** primário `qwen/qwen-image-3` (Alibaba, $0,030/imagem), com cadeia de
fallback `bytedance-seed/seedream-4.5` → `qwen/qwen-image-3-pro` →
`google/gemini-3.1-flash-image`.

## O erro que quase entrou aqui

A primeira leitura do catálogo concluiu que **o OpenRouter não tem nenhum modelo de
imagem chinês**. Errado — e vale registrar o mecanismo exato do erro, porque a
primeira versão deste documento também o descreveu errado.

**Não existe catálogo escondido.** O que existe é um parâmetro que muda o conjunto
devolvido. Sondado em 2026-08-06:

| Consulta | Devolve |
| --- | --- |
| `GET /models` (sem parâmetro) e filtrar `output_modalities` no cliente | **11** — 9 modelos de chat multimodal (Gemini, GPT) + 2 auto-routers |
| `GET /models?output_modalities=image` | **42** — os 40 geradores + 2 auto-routers |
| `GET /images/models` | **40** |

O erro foi baixar os 340 de `/models` e filtrar **no cliente**. O payload sem
parâmetro simplesmente **não carrega** os 31 geradores dedicados — só vazam os 9
que também são modelos de chat. Filtrar aquele payload nunca ia achar Seedream nem
Qwen-Image, por mais correto que fosse o filtro.

Com o parâmetro no servidor, `?output_modalities=image` devolve exatamente o mesmo
conjunto de `/images/models` mais os dois auto-routers — `diff` dos ids ordenados
não acusa nenhuma outra diferença. Os dois catálogos são a **mesma lista**, com
schemas diferentes: em `/images/models`, `supported_parameters` é um objeto que
descreve tipos e enums por parâmetro; no catálogo de texto é um array de strings.

**A regra prática, que é o achado útil:** `/models` sem filtro esconde os geradores
de imagem; use `?output_modalities=image` (ou `/images/models`). O detalhe está em
`docs/openrouter-capabilities.md`, que já documentava o filtro corretamente — era
este documento que estava fora de sincronia.

**Nenhum candidato foi perdido por causa disso.** A varredura final foi feita sobre
os 40, e é dela que sai a seção seguinte.

## Quais fornecedores chineses existem de fato

Os 40 modelos de `/images/models` vêm de 10 fornecedores: `black-forest-labs`,
`bytedance-seed`, `google`, `krea`, `microsoft`, `openai`, `qwen`, `recraft`,
`sourceful`, `x-ai`.

**Chineses: apenas dois fornecedores, três modelos.**

Dos candidatos prováveis levantados no briefing, os que **não existem** como
geradores de imagem no OpenRouter: Tencent Hunyuan Image, Zhipu/Z-AI GLM Image,
MiniMax, Kling, Baidu ERNIE-iRAG. Um `grep` por
`hunyuan|cogview|glm|minimax|kling|wan|ernie|step|doubao` na lista dos 40 devolve
**zero**. Esses fornecedores existem no catálogo, mas só como **texto** —
`tencent/hy3`, `z-ai/glm-5.2`, `minimax/minimax-m3`,
`baidu/ernie-4.5-vl-424b-a47b` (os quatro ids conferidos contra `/models`). Não são
opção para imagem.

Vale registrar que três deles aparecem no Qwen-Image-Bench (HunyuanImage 3.0, Kling
Image 2.1, GLM Image), e todos os três ficam nas **últimas cinco posições** de 18.
Não estarmos podendo escolhê-los não é perda.

## Os três candidatos chineses — números do catálogo

Preços de `GET /images/models/{id}/endpoints`, campo `pricing`, unidade `image`.
São preços por imagem gerada, exatos, não estimados.

| Modelo | Fornecedor | Preço/imagem | Resoluções | Aspectos | `n` | Refs. entrada |
| --- | --- | --- | --- | --- | --- | --- |
| **`qwen/qwen-image-3`** | Alibaba Cloud Int. | **$0,030 em 1K _e_ em 2K** | 1K, 2K | 13 | 1–6 | 0–4 (+$0,003 cada) |
| `bytedance-seed/seedream-4.5` | Seed (ByteDance) | $0,040 flat | 1K, 2K, **4K** | **18** | 1–**10** | 0–**14** |
| `qwen/qwen-image-3-pro` | Alibaba Cloud Int. | $0,040 (1K) · $0,075 (2K) | 1K, 2K | 13 | 1–6 | 0–4 (+$0,003 cada) |

O detalhe que decide: **`qwen-image-3` cobra o mesmo $0,030 em 2K e em 1K.** O
catálogo declara duas entradas de `variant` (`1k` e `2k`) com o mesmo `cost_usd`;
não há variante mais cara. O irmão `qwen-image-3-pro` quase dobra no mesmo salto
($0,040 → $0,075). O `seedream-4.5` também não cobra a mais — mas por outro motivo:
tem **uma única** entrada de preço, sem `variant`, então é flat por construção.

## Comparação de preço com os não-chineses

Três bases de cobrança diferentes convivem no catálogo, e misturá-las é como se
erra essa conta. Cada linha declara a sua.

| Modelo | Origem | Base | Preço/imagem 1K | Preço/imagem 2K |
| --- | --- | --- | --- | --- |
| `black-forest-labs/flux.2-klein-4b` | 🇩🇪 Alemanha | $0,014/megapixel | ~$0,015 | ~$0,059 |
| **`qwen/qwen-image-3`** | 🇨🇳 **China** | **por imagem** | **$0,030** | **$0,030** |
| `black-forest-labs/flux.2-pro` | 🇩🇪 Alemanha | $0,030/megapixel | ~$0,031 | ~$0,126 |
| `google/gemini-3.1-flash-lite-image` | 🇺🇸 EUA | $30/M tokens | ~$0,034 | n/d (só 1K) |
| `recraft/recraft-v4.1` | 🇺🇸 EUA | por imagem | $0,035 | $0,035 |
| `bytedance-seed/seedream-4.5` | 🇨🇳 **China** | por imagem | $0,040 | $0,040 |
| `qwen/qwen-image-3-pro` | 🇨🇳 **China** | por imagem | $0,040 | $0,075 |
| `x-ai/grok-imagine-image-quality` | 🇺🇸 EUA | por imagem | $0,050 | $0,070 |
| `google/gemini-3.1-flash-image` (Nano Banana 2) | 🇺🇸 EUA | $60/M tokens | $0,067 | $0,101 |
| `sourceful/riverflow-v2.5-pro` | 🇺🇸 EUA | por imagem | $0,130 | $0,150 |
| `google/gemini-3-pro-image` (Nano Banana Pro) | 🇺🇸 EUA | $120/M tokens | $0,134 | $0,134 |

Notas de método, para a conta ser auditável:

- **Por megapixel** (Flux): geometria pura. 1:1 a 1024×1024 = 1,049 MP → $0,031 no
  `flux.2-pro`. Um 16:9 a 1024×576 (0,59 MP) sai $0,018 — mais barato, porque a
  imagem tem menos pixels. É a única família cujo preço muda com o formato.
- **Por token** (Google, OpenAI, Microsoft): o catálogo dá o preço do token, não a
  contagem por imagem. As conversões do Gemini usam contagens de fonte externa:
  1120 tokens em 1K/2K e 2000 em 4K para o Gemini 3 Pro Image
  ([r/Bard](https://www.reddit.com/r/Bard/comments/1rfdmhh/nano_banana_2_pricing/)),
  batendo com $120/M × 1120 = $0,134 do catálogo; e $0,045/$0,067/$0,101/$0,151 por
  resolução no Nano Banana 2
  ([aifreeapi](https://www.aifreeapi.com/en/posts/nano-banana-2-pricing),
  [Tech Jacks](https://techjacksolutions.com/ai-tools/google-gemini/nano-banana-2-vs-veo-3-1/)).
  O preço de catálogo e a contagem citada fecham entre si — por isso a conversão é
  confiável.
- **`openai/gpt-image-2`** cobra $30/M tokens de saída, mas **não achei contagem de
  tokens por imagem citável** para ele. Fica sem conversão de propósito, em vez de
  chutar um número.

### O que isso custa no jogo

Por 100 imagens (o jogo gera 1 retrato por personagem, 1 fundo por local novo, e
itens ocasionais):

| | 1K | 2K |
| --- | --- | --- |
| `qwen/qwen-image-3` | **$3,00** | **$3,00** |
| `bytedance-seed/seedream-4.5` | $4,00 | $4,00 |
| Nano Banana 2 | $6,70 | $10,10 |
| Nano Banana Pro | $13,40 | $13,40 |

**O primário é 2,2x mais barato que o Nano Banana 2 em 1K e 3,4x mais barato em 2K.**
Contra o Nano Banana Pro, 4,5x. Essa é a justificativa numérica do custo-benefício.

## Qualidade — o que dá para afirmar e o que não dá

Antes dos números: **os modelos da nossa cadeia são mensuravelmente um pouco
piores** que o Nano Banana 2 no único benchmark público que consegui verificar com
metodologia declarada e tabela completa. A escolha não se justifica por qualidade —
se justifica por custo, e pelo fato de que o pedido é explicitamente por modelo
chinês de custo-benefício. A seção inteira existe para não deixar isso maquiado.

### O benchmark citável: Qwen-Image-Bench (arXiv 2605.28091)

Verificado direto no artigo (`arxiv.org/abs/2605.28091` v1, 27/05/2026, CC BY 4.0),
**Tabela 2** — 18 modelos T2I, 1.000 prompts, escala [0,100], juiz único
(Q-Judger, fine-tune de Qwen3.6-27B supervisionado por anotação humana):

| # | Modelo | Overall | Origem |
| --- | --- | --- | --- |
| 1 | GPT Image 2 | **64,69** | 🇺🇸 |
| 2 | **Nano Banana 2.0** | **59,82** | 🇺🇸 |
| 3 | GPT Image 1.5 | 59,65 | 🇺🇸 |
| 4 | Nano Banana Pro | 59,45 | 🇺🇸 |
| 5 | Qwen Image 2.0 Pro | 57,84 | 🇨🇳 |
| 6 | Seedream 5.0 | 57,22 | 🇨🇳 |
| 7 | **Seedream 4.5** | **56,78** | 🇨🇳 ← _está na nossa cadeia_ |
| 8 | Seedream 4.0 | 56,21 | 🇨🇳 |
| 9 | FLUX 2 Max | 55,33 | 🇩🇪 |
| 10 | FLUX 2 Pro | 54,57 | 🇩🇪 |
| 11 | GPT Image 1 | 54,07 | 🇺🇸 |
| 12 | Qwen Image 2512 | 52,06 | 🇨🇳 |
| 13 | Imagen 4.0 Ultra | 51,99 | 🇺🇸 |
| 14 | HunyuanImage 3.0 | 50,81 | 🇨🇳 |
| 15 | Imagen 4.0 | 50,29 | 🇺🇸 |
| 16 | Qwen Image | 49,23 | 🇨🇳 |
| 17 | Kling Image 2.1 | 48,26 | 🇨🇳 |
| 18 | GLM Image | 48,19 | 🇨🇳 |

**O que isso diz, sem enfeite:** `bytedance-seed/seedream-4.5`, que é o primeiro
fallback da nossa cadeia, marca 56,78 contra 59,82 do Nano Banana 2.0 — **3,04
pontos, ou 5,1% relativo, atrás.** É pouco, mas é uma diferença real e na direção
desfavorável.

Dois qualificadores, os dois importantes:

1. **O benchmark é da Qwen (Alibaba)** — vendor self-report, a mesma objeção que
   invalidou a citação anterior. A diferença é o SINAL: aqui o próprio dono do
   benchmark coloca seu melhor modelo em 5º, atrás de três americanos. Um
   self-report que contraria o interesse de quem publica é evidência forte; um
   que o favorece não é. Por isso este entra e o outro saiu.
2. **`qwen/qwen-image-3`, o nosso primário, NÃO está na tabela.** O artigo é de
   maio/2026 e mede a geração anterior (Qwen Image 2.0 Pro, 2512, Qwen Image). O
   proxy menos ruim é o 2.0 Pro em 57,84 — 2,0 pontos (3,3%) atrás do Nano Banana
   2.0. Assumir que o `qwen-image-3` herda essa posição é inferência, não medida.
   **Não há benchmark público do `qwen-image-3` que eu tenha conseguido verificar.**

### A citação que saiu daqui, e por quê

A versão anterior deste documento afirmava: _"Teste da Atlas Cloud: Seedream 5.0 Pro
contra Nano Banana 2, 24,02% contra 23,95%"_, e concluía **paridade prática**. Fui
ler a página. O que ela diz, literalmente:

> "**ByteDance's own internal** cross-industry benchmark puts Seedream 5.0 Pro at a
> 24.02% usable-generation rate against Nano Banana 2's 23.95%"
> — [atlascloud](https://www.atlascloud.ai/blog/guides/seedream-5-pro-vs-nano-banana-2)

Dois erros somados, e o número era a única evidência quantitativa de qualidade que
o documento tinha:

- **Não é teste de terceiro.** É auto-relato da ByteDance sobre a própria ByteDance;
  a Atlas Cloud só hospeda. Auto-relato favorável ao autor não sustenta conclusão.
- **Mede o modelo errado.** Seedream **5.0 Pro** não está no OpenRouter. O catálogo
  tem `bytedance-seed/seedream-4.5` e mais nada da família. Comparar com um modelo
  que não podemos chamar não decide nada.

A conclusão de "paridade prática" caiu junto. O que ficou no lugar está acima.

### Design Arena — o que o catálogo do OpenRouter traz

`GET /models?output_modalities=image` traz `benchmarks.design_arena` para 11
modelos. (Note: é o catálogo de TEXTO filtrado; em `/images/models` **nenhum**
modelo carrega `benchmarks` — sondado.) Na categoria `image`:

| Rank | Modelo | Elo | Win rate |
| --- | --- | --- | --- |
| 1 | `sourceful/riverflow-v2.5-pro` | 1406 | 73,1% |
| 2 | `google/gemini-3.1-flash-image-preview` | 1298 | 65,1% |
| 3 | `google/gemini-3-pro-image-preview` | 1266 | 62,1% |
| 4 | `microsoft/mai-image-2.5` | 1238 | 53,6% |
| 5 | `black-forest-labs/flux.2-flex` | 1224 | 56,0% |
| 6 | `black-forest-labs/flux.2-pro` | 1217 | 49,5% |
| 7 | `openai/gpt-5-image` | 1213 | 53,9% |
| 8 | `google/gemini-2.5-flash-image` | 1209 | 55,6% |
| 9 | `openai/gpt-5-image-mini` | 1206 | 51,1% |
| 10 | `black-forest-labs/flux.2-klein-4b` | 1085 | 39,0% |

**Nenhum dos três modelos chineses aparece nessa tabela** — `benchmarks` vem vazio
para eles. Então esse ranking **não** serve para decidir entre chinês e não-chinês;
serve para escolher o disjuntor não-chinês, e para mostrar que o `flux.2-klein-4b`,
o mais barato de todos, é também o último colocado. Barato demais custa caro.

⚠️ **Atenção ao id:** o rank 2 é do
`google/gemini-3.1-flash-image-**preview**`. O id que a cadeia usa é
`google/gemini-3.1-flash-image` (sem `-preview`), e esse tem `benchmarks: {}` —
sondado. São entradas distintas do catálogo. É razoável supor que sejam o mesmo
modelo, mas o Elo **não está declarado** para o id que chamamos, e este documento
não vai atribuir a um id um número que pertence a outro.

Além disso, a Design Arena mede **design gráfico e logotipo**, não retrato de
personagem de RPG. É o benchmark que existe, não o que a gente queria.

### Comparativos qualitativos — impressões, não medidas

Nenhum destes é reprodutível; entram como contexto, não como evidência, e nenhum
deles sustenta sozinho uma decisão:

- Banana Designer: Seedream "chega muito perto da qualidade do Nano Banana em
  muitos cenários", com força em edição dirigida
  ([bananadesigner](https://www.bananadesigner.com/pages/product/compare/model-comparison)).
- FlowHunt (15/05/2026): o Nano Banana "geralmente fica atrás em precisão de
  iluminação e consistência de ambiente" frente aos concorrentes, com a família
  Qwen citada favoravelmente nesse ponto
  ([flowhunt](https://www.flowhunt.io/blog/ai-image-generation-models-compared/)).
- Contraponto honesto: numa comparação de r/singularity (17/12/2025) o Seedream foi
  criticado por realismo "plastificado" em retrato humano
  ([r/singularity](https://www.reddit.com/r/singularity/comments/1poq4mg/gpt_15_image_vs_nano_banana_pro_vs_seedream_45_vs/)).
- PicFlex (03/06/2026): a família Banana é elogiada por velocidade (~10s) e por
  estilo ilustrado/anime — que é exatamente o registro visual de um RPG narrativo
  ([picflex](https://www.picflex.app/blog/picflex-ai-models-comparison-guide)).

### Leitura final — a conclusão honesta

Não é paridade. **Os chineses da cadeia estão medidamente atrás.** No único
benchmark verificável (Qwen-Image-Bench), o Seedream 4.5 fica **5,1% abaixo** do
Nano Banana 2.0 no agregado, e o proxy do Qwen fica 3,3% abaixo. Duas fontes
qualitativas sugerem que a distância é menor em ilustração do que em fotorrealismo
de rosto — o que favorece este jogo, cujo registro é ilustrado — mas isso é
impressão, não medida, e não vou promovê-la a argumento.

A escolha se sustenta assim:

| | |
| --- | --- |
| **O que se perde** | ~5% de qualidade agregada num benchmark de terceiros |
| **O que se ganha** | **2,23x** mais barato que o Nano Banana 2 em 1K, **3,37x** em 2K, **4,47x** que o Nano Banana Pro |
| **O que o usuário pediu** | explicitamente modelo **chinês de custo-benefício** |

Trocar 5% de qualidade por 2,2–3,4x de custo é uma troca boa em qualquer leitura, e
é exatamente a troca que foi pedida. O ponto é que agora ela está declarada como
troca — antes estava disfarçada de empate.

**Se um dia a prioridade inverter** (qualidade acima de custo, sem restrição de
origem), a decisão muda de forma óbvia e já medida: `openai/gpt-image-2` lidera o
benchmark com folga (64,69, +8,1% sobre o Nano Banana 2.0). Não é a nossa
prioridade hoje, e o preço por imagem dele nem sequer é convertível a partir do
catálogo (ver nota de método acima).

## Os aspectos que o jogo precisa

O jogo gera retrato de personagem (quadrado), fundo de cenário (paisagem) e itens
(vertical). O contrato mapeia isso em `square` / `landscape` / `portrait`.

| Modelo | `1:1` quadrado | `16:9` paisagem | `9:16` vertical |
| --- | --- | --- | --- |
| `qwen/qwen-image-3` | ✅ | ✅ | ✅ |
| `bytedance-seed/seedream-4.5` | ✅ | ✅ | ✅ |
| `qwen/qwen-image-3-pro` | ✅ | ✅ | ✅ |
| `google/gemini-3.1-flash-image` | ✅ | ✅ | ✅ |

Os quatro cobrem os três formatos. A cadeia inteira é intercambiável sem que o
chamador precise saber qual modelo respondeu — que é a condição para um fallback
ser honesto.

## Decisão e cadeia

```ts
export const IMAGE_MODEL_CHAIN = [
	'qwen/qwen-image-3',             // $0,030/img — primário
	'bytedance-seed/seedream-4.5',   // $0,040/img — outro fornecedor chinês
	'qwen/qwen-image-3-pro',         // $0,040/img — mesma família, tier acima
	'google/gemini-3.1-flash-image', // ~$0,067/img — disjuntor não-chinês
] as const;
```

**1. `qwen/qwen-image-3` — primário.** O mais barato dos chineses ($0,030), 25%
abaixo do Seedream 4.5, e o único que não cobra a mais por 2K. Cobre os três
aspectos, aceita `seed` (reprodutibilidade entre turnos) e até 4 imagens de
referência (consistência de personagem). É a definição de custo-benefício aqui.

**2. `bytedance-seed/seedream-4.5` — primeiro fallback.** Escolhido por ser de
**outro fornecedor** (ByteDance, não Alibaba): uma pane na Alibaba Cloud não o
derruba junto. Custa 33% mais, e em troca dá 18 aspectos (inclui `auto`), 4K, `n`
até 10 e **14 imagens de referência** — o melhor da lista para consistência de
personagem, se algum dia isso virar requisito.

**3. `qwen/qwen-image-3-pro` — segundo fallback.** Mesma família e **mesma lista de
13 aspectos** do primário, então cai aqui sem nenhuma reescrita de prompt ou de
parâmetro. Serve para falha de modelo, não para falha de fornecedor.

**4. `google/gemini-3.1-flash-image` — disjuntor.** Existe para o caso de Alibaba e
ByteDance caírem juntas (mesma região, mesma jurisdição regulatória). É o mais caro
da cadeia, e por isso o último. Seu gêmeo `-preview` é o rank 2 da Design Arena; o
id sem `-preview`, que é o que chamamos, não declara Elo (ver ressalva acima).
Cumprido o pedido de "modelo chinês", ele nunca é a primeira escolha — mas sem ele
o jogo fica sem imagem quando a China inteira fica fora do ar.

## Resolução: `1K` — e a conta que leva até lá

A versão anterior deste documento dizia que `1K` era **o único valor aceito por
todos os modelos da cadeia**, e citava o `flash-lite-image` como prova. Errado duas
vezes: o `flash-lite-image` **não está na cadeia** (o membro é o `flash-image`,
outro modelo), e a interseção real não é `{1K}`. Sondado em 2026-08-06 via
`GET /images/models/{id}/endpoints`:

| Modelo | `resolution` aceito |
| --- | --- |
| `qwen/qwen-image-3` | `1K`, `2K` |
| `bytedance-seed/seedream-4.5` | `1K`, `2K`, `4K` |
| `qwen/qwen-image-3-pro` | `1K`, `2K` |
| `google/gemini-3.1-flash-image` | `512`, `1K`, `2K`, `4K` |

**A interseção é `{1K, 2K}`.** 2K sempre esteve disponível — inclusive de graça no
primário, que era justamente o argumento de venda dele. Então a escolha de 1K
precisa se sustentar sozinha. Sustenta, mas por outro motivo.

### O que 2K custaria em dinheiro: quase nada

| Modelo | 1K | 2K | Delta |
| --- | --- | --- | --- |
| `qwen/qwen-image-3` (primário) | $0,030 | $0,030 | **$0** |
| `bytedance-seed/seedream-4.5` | $0,040 | $0,040 | **$0** (preço flat, sem `variant`) |
| `qwen/qwen-image-3-pro` | $0,040 | $0,075 | +$0,035 (+88%) |
| `google/gemini-3.1-flash-image` | ~$0,067 | ~$0,101 | +$0,034 (+50%) |

Os dois primeiros da cadeia — que atendem quase todo o tráfego — sobem para 2K sem
cobrar um centavo a mais. **O preço não é o obstáculo.**

### O que 2K custaria em bytes: 4x, em cada save

- 2K tem **exatamente 4x os pixels** de 1K (2048²/1024² = 4; e 2048×1152 /
  1024×576 = 4 no 16:9).
- As imagens são persistidas como data URI base64 — `Character.avatarBase64`
  (`types.ts:119`) e `Location.backgroundImage` (`types.ts:130`). Base64 codifica 3
  bytes em 4 caracteres: **exatamente `ceil(n/3)×4`**, ou ~1,333x sobre o binário,
  mais os 22 caracteres do prefixo `data:image/png;base64,`.
- `dbService.saveGame` (`services/db.ts:169`, com os laços de `put` em
  `services/db.ts:186-194`) grava **toda** linha de personagem e **toda** linha de
  local a cada save. Cada imagem é re-serializada em **cada save**, não uma vez.

Ordem de grandeza (o fator 4x e o 1,333x são exatos; o tamanho do PNG é
estimativa — depende de conteúdo e de `output_format`):

| | 1K | 2K |
| --- | --- | --- |
| PNG ilustrado, binário | ~1,2 MB | ~4,8 MB |
| Como base64 no IndexedDB | ~1,6 MB | ~6,4 MB |
| Campanha com 20 personagens + 15 locais, **por save** | ~56 MB | **~224 MB** |

### E o que 2K compraria em pixels visíveis: nada

- **Avatar:** renderiza a `w-12 h-12` (48 px) no mobile e `md:w-16 md:h-16` (64 px)
  no desktop — `components/StoryCard/StoryCard.view.tsx:443`. A 2x de DPR são 128 px
  de device. Uma fonte de 1024 px já é **8x superamostrada por lado** (64x em área).
  2K seria 16x por lado.
  _(Correção: revisões anteriores deste documento — e o comentário de
  `constants/models.ts:203-204` — citavam `ChatBubble.view.tsx:239` e `h-10 w-10`.
  `ChatBubble` foi removido na purga de código morto e a classe do mobile é `w-12`.
  A conta não muda: 48 px continua muito abaixo de 1024.)_
- **Fundo de local:** entra como `bg-cover` atrás de um overlay de opacidade
  **0,85** (`App.tsx:660`). Só 15% do sinal da imagem chega ao olho. 2K melhoraria a
  nitidez de uma camada que está 85% coberta.

**Decisão: `1K`.** Não porque 2K seja impossível — é possível e sai de graça no
primário — mas porque 2K multiplica por 4 o volume que o IndexedDB reescreve a cada
save para comprar resolução que a interface descarta. O fato foi corrigido; a
escolha continua a mesma, agora por um motivo verdadeiro.

**A alavanca que sobra, para a onda seguinte:** o enum `output_format` da rota
aceita `webp`, e o app não o pede. O data URI é montado em
`services/providers/openRouter.ts:261` como
`` `data:${entry.media_type ?? 'image/png'};base64,${entry.b64_json}` `` — ou seja, o
mime **vem da resposta** e o `image/png` é só o padrão quando o provedor não o
informa; quem fixa `data:image/png;base64,` de verdade é o caminho de redimensionamento
por canvas (`utils/ai.ts:136`, em `blobToDataUrl`). WebP na mesma resolução corta o
binário numa fração do PNG, sem custo nenhum de API. Se o peso no IndexedDB virar
problema — e com ~56 MB por save ele vira — **esse** é o lugar de mexer primeiro, não a
resolução.
