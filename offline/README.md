# storywell.games — edição offline

App desktop **100% local**: Electron carregando o mesmo React do site, um
`llama-server` sidecar e dois modelos pequenos:

| Papel | Modelo | Tamanho |
| --- | --- | --- |
| Prosa do Mestre | LFM3-1.7B Q4_K_M | 1,03 GB |
| Decisão (noul/choice/score) | d1-2B Q4_K_M | 1,03 GB |
| Motor | llama.cpp **b11960** (Vulkan) | ~100 MB |

Depois do download dos pesos, não há nenhuma chamada externa: o motor escuta só
`127.0.0.1`, a CSP do Electron permite apenas `http://127.0.0.1:*`, e nenhuma
chave de API é necessária.

## Começar

```bash
# 1. modelos (uma vez; usa cópia local se já existir, senão baixa do HF)
npm run offline:models

# 2. runtime (sobe o llama-server, pergunta ao d1 e gera prosa)
npm run offline:runtime:smoke

# 3. gate de jogabilidade (opções → ação digitada → turno, modelos reais)
npm run offline:test

# 4. criação de campanha local (3 prompts de mundo)
npm run offline:create

# 5. demo de 3 turnos com o diretor narrativo
npm run offline:demo

# 6. tipagem, prompts e hardware
npm run offline:typecheck
npm run offline:prompt-preview
npm run offline:hardware

# 7. janela Electron (build do renderer + bundle + smoke)
npm run offline:desktop:smoke

# 8. E2E no Electron: turno completo e criação completa
npm run offline:fixture         # (re)gera offline/scripts/fixtures/offline-import-fixture.json
npm run offline:e2e
npm run offline:e2e:create

# 9. abrir o app
npm run offline:desktop:build
npm --prefix offline start
```

## O que está onde

```text
services/offline/          código puro (contratos, 24 prompts, narrativa, decisão, turno)
  theme/                   catálogo fechado de paletas; o d1 só ESCOLHE a paleta
  actions/                 opções e ação digitada (motor escreve as chances)
  world/                   criação de campanha em 3 chamadas
offline/runtime/           engine llama-server, catálogo/download de modelos, clientes
offline/electron/          main + preload do Electron
offline/scripts/           download, hardware, smoke, demo
offline/engine/            binários do llama.cpp (gitignored)
offline/models/            GGUF (gitignored)
offline/docs/              arquitetura
```

Arquitetura completa: [docs/OFFLINE-ARCHITECTURE.md](docs/OFFLINE-ARCHITECTURE.md).
Biblioteca de prompts: [docs/PROMPT-LIBRARY.md](docs/PROMPT-LIBRARY.md).

## Cores: presets + escolha do d1

Um modelo de 1,7B não gera hexadecimal confiável. O motor define **9 presets**
(`pedra`, `pergaminho`, `grimdark`, `neon`, `terminal`, `espacial`, `noir`,
`pastoral`, `contraste`) em `services/offline/theme/presets.ts`; o d1-2B responde
duas perguntas (`preset` = choice; `font_size` = score de 3 degraus) e o motor
aplica a paleta, a fonte e o multiplicador. Sem resposta/confiança, cai no preset
heurístico do gênero.

## Garantias de offline

- O engine é spawnado com ambiente mínimo e chave aleatória por execução; nada
  sensível vai em `argv`.
- `--no-webui`, `--no-slots`, `--cache-ram 0`, `--sleep-idle-seconds` (o filho
  não fica órfão se o app morrer).
- O renderer é servido por um HTTP local efêmero (não `file://`), e o main nega
  navegação/janelas externas.
- Modelos e engine são verificados por tamanho e sha256 antes do uso.

## Licenças

- **LFM3** (LFM Open License v1.0): uso comercial abaixo de US$ 10M de receita
  anual; avisos preservados. Os GGUF **não** são commitados.
- **llama.cpp**: MIT.
- O restante segue a licença do repositório.

## Limites desta entrega

- Imagem e voz locais (sd-server/Kokoro-Chatterbox) estão fora deste lote; o
  contrato de mídia (`IMAGE_*`) já existe para a próxima fase.
- O modo offline é acionado pela ponte `window.storywellDesktop`; o site
  continua no caminho OpenRouter BYOK.
