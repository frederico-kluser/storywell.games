# Modelos da edição offline

Os pesos ficam em `offline/models/` (gitignored) e são baixados por
`npm run offline:models`, que:

1. procura uma cópia válida em `offline/models/`, no LM Studio e no cache do
   Ondokai (basta o tamanho bater);
2. se não houver, baixa do Hugging Face na revisão pinada, com retomada
   (`Range`) e progresso;
3. confere o **sha256** antes de aceitar — um GGUF truncado nunca é usado.

| id | arquivo | quant | bytes | sha256 (prefixo) | revisão HF |
| --- | --- | --- | ---: | --- | --- |
| `lfm3-1.7b` | `LFM3-1.7B-Q4_K_M.gguf` | Q4_K_M | 1.099.627.808 | `3793e1e6…` | `bad5729bba61d076fff20d2548e62526665af215` |
| `d1-2b` | `d1-2B-Q4_K_M.gguf` | Q4_K_M | 1.099.629.888 | `adca5789…` | `e968f6575f0d4fad928312d7af15cad90fd365c0` |

`--verify` relê os arquivos e compara o hash completo:

```bash
npx tsx offline/scripts/download-models.ts --verify
```

## Por que Q4_K_M

O card do LFM3 aponta Q4_K_M como melhor equilíbrio em GGUF; nesta máquina
(RTX 4070 Laptop, 8 GB) os dois modelos somam ~2,1 GB e cabem junto do KV cache.
O d1 roda em CPU (`-ngl 0`) para não disputar VRAM com a prosa.

## Motor

O binário é o release oficial **b11960** do llama.cpp, build Vulkan para Windows.
Já vem copiado em `offline/engine/b11960-win32-x64-vulkan/` (gitignored). Para
usar outro build, aponte `STORYWELL_LLAMA_SERVER` para o `llama-server(.exe)`.
