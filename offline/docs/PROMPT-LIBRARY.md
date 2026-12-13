# Biblioteca de micro-prompts (offline)

> Fonte de verdade no código: `services/offline/prompts/` e
> `services/offline/prompts/registry.ts`. Este documento explica o desenho e as
> medições; o texto dos prompts mora no `.ts` para poder ser testado.

## Por que micro-prompts

O prompt monolítico do Mestre tem ~1.938 linhas e foi escrito para um modelo de
nuvem. O LFM3-1.7B local não sustenta isso: perde foco, contradiz estado e gasta
contexto. A biblioteca troca um prompt gigante por **24 prompts de 300–800 tokens**
(8 de mestragem, 4 de opções, 3 de criação de mundo, 4 de manutenção, 5 de
mídia/reparo) e **6 blocos de grau**.

## Ordem de composição

```
system  = persona (estável) + regras do modo (estável)          ← KV cache prefix
user    = [SCENE CONTEXT] + [OUTCOME] + [DIRECTIVE] + [REGRAS] + exemplo + idioma
```

- O `system` é igual entre turnos do mesmo modo: llama-server reaproveita o
  prefixo.
- O grau JÁ RESOLVIDO pelo motor entra como texto normativo (3 linhas). O modelo
  de prosa nunca escolhe o grau, a chance ou o degrau.
- O contexto de cena é **faixas**, não números: paciência (`calm…exhausted`),
  vínculo (`hostile…bonded`), HP (`bloodied…full`), relógios e objetivo.

## Catálogo

| Família | IDs | `maxTokens` | `thinking` |
| --- | --- | ---: | --- |
| Mestre (8) | `GM_EXPLORATION_ATMOSPHERE`, `GM_SOCIAL_NEGOTIATION`, `GM_COMBAT_TACTICAL_EXCHANGE`, `GM_COMBAT_CLIMAX_DECISION_BEAT`, `GM_CRITICAL_MOMENT_PIVOT`, `GM_STEALTH_INFILTRATION`, `GM_DOWNTIME_REFLECTION`, `GM_VETO_RECOVERY_OR_TRANSLATE` | 240–320 | só `GM_CRITICAL_MOMENT_PIVOT` |
| Opções (4) | `OPTIONS_STANDARD_5`, `OPTIONS_COMBAT_DECISION_3`, `OPTIONS_SOCIAL_PRESSURE_5`, `OPTIONS_CRITICAL_DILEMMA` | 220 | não |
| Mundo (3) | `WORLD_BLUEPRINT_AND_SCENE`, `WORLD_PLAYER_AND_NPCS`, `WORLD_OPENING_HOOKS_AND_GRID` | 500 | não (medido) |
| Manutenção (4) | `STATE_ENTITY_DIFF`, `MEMORY_COMPACT_SUMMARIZER`, `SCENE_ARC_COMPRESSOR`, `GRID_DELTA_UPDATE` | 400–600 | não |
| Mídia/reparo (5) | `IMAGE_SCENE_COMPOSER`, `IMAGE_NPC_PORTRAIT_SHEET`, `REPAIR_AGENCY_VIOLATION`, `REPAIR_DEGREE_MISMATCH`, `REPAIR_LANGUAGE_DRIFT` | 400 | não |
| Grau (6) | `OUTCOME_CRITICAL_FAILURE` … `OUTCOME_CRITICAL_SUCCESS` | — | — |

### Medição de tokens (prompt inteiro, fixture realista)

| Família | mínimo–máximo | observação |
| --- | ---: | --- |
| Mestre | 775–800 | contexto de cena + bloco de grau + exemplo |
| Opções | 776–796 | inclui opções anteriores |
| Mundo | 765–784 | com payload da campanha |
| Manutenção | 323–447 | payload curto |
| Mídia/reparo | 595–708 | trecho + grau |

O alvo original era 300–650. O contexto obrigatório (personagens, cena, relógios,
memórias, fatos) custa ~275 tokens; enxugar abaixo disso enfraquece justamente o
que um 1,7B não consegue inferir. O teto prático adotado é **800**.

## Regras que todo prompt de prosa repete

- Narrar o desfecho JÁ RESOLVIDO; sem grau, é setup/descrição.
- Nunca citar porcentagem, rolagem, degrau, dificuldade ou paciência numérica.
- Nunca escrever ação, fala ou pensamento do jogador.
- Nunca contradizer `[VERIFIED FACTS]`.
- Terminar num ponto de decisão concreto.
- Prosa apenas (sem JSON/headings/listas).

## Saídas estruturadas

- Opções: `{"options":[{"text","intent"}]}` — `intent` só no campo, nunca no texto.
- Mundo: 3 JSONs (blueprint/cena; jogador/NPCs; abertura/ganchos/grid).
- Manutenção: JSON com contrato curto por prompt.
- Reparo: prosa reescrita, não JSON.

## Adicionar/alterar um prompt

1. Editar o `PromptDefinition` na família certa (`gm/options/world/maintenance/media`).
2. Rodar `npx jest __tests__/offline/prompts.content.test.ts`.
3. Rodar `npm run offline:prompt-preview -- --full` e conferir tokens.
4. Medir com o modelo real: `npm run offline:test` ou `npm run offline:demo`.
5. Se mudar `thinking`, lembrar: no LFM3, `thinking: true` + teto curto devolve
   `content` vazio (o modelo gasta o orçamento no raciocínio). Por isso só o pivot
   crítico pensa, e mesmo ele tem retry sem raciocínio no orquestrador.
