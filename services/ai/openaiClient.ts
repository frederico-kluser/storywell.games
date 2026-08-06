/**
 * @fileoverview Fachada de `services/ai` — a porta única do app para a IA.
 *
 * Este arquivo tinha 2.407 linhas e acumulava turno, contexto, grid, imagem,
 * tema, voz e inicialização no mesmo lugar. Agora cada assunto tem módulo
 * próprio e este arquivo só reexporta, para que nenhum chamador precise mudar
 * de import por causa da quebra.
 *
 * O nome está errado desde o pivô: o provedor é o OpenRouter, não a OpenAI. Ele
 * fica porque renomear o arquivo mexeria em nove chamadores fora do escopo desta
 * onda; quem for renomeá-lo, renomeie junto `__tests__/services/openaiClient.test.ts`.
 *
 * Mapa dos módulos:
 * - `./turn` — opções de ação, análise de ação livre e o turno do Mestre
 * - `./difficulty` — S3: o degrau vira número (casa provisória, ver o arquivo)
 * - `./actionResolution` — o sorteio e a leitura do desfecho (MOTOR, não modelo)
 * - `./playerInput` — reescrita da fala do jogador e separação ação/fala
 * - `./context` — documento do universo e memória pesada
 * - `./grid` — grid tático 10x10 (fusão delta)
 * - `./imageGeneration` — avatar e cenário, com guarda de prompt
 * - `./theme` — paleta e tipografia
 * - `./voice` — transcrição e síntese de fala
 * - `./narrativeStyle` — normalização e refino do estilo narrativo
 * - `./onboarding` — entrevista de criação de mundo
 * - `./init` — validação de chave e criação da história
 * - `./responseTransform` — normalização do JSON cru em `GMResponse`
 *
 * @module services/ai/openaiClient
 */

export { normalizeNarrativeStyleBrief, processNarrativeStyleStep } from './narrativeStyle';

export { transcribeAudio, generateSpeech } from './voice';

export { generateCharacterAvatar, generateLocationBackground } from './imageGeneration';

export { processPlayerMessage, classifyAndProcessPlayerInput } from './playerInput';
export type { ProcessedPlayerMessage, ProcessedSegment, ClassifiedPlayerInput } from './playerInput';

export { generateGameTurn, generateActionOptions, analyzeCustomAction } from './turn';
export type { CustomActionAnalysisResult } from './turn';

export { resolveAction, toFateResult, deriveBands, degreeForRoll } from './actionResolution';
export type { ActionResolutionContext, OutcomeBands } from './actionResolution';

export { assessDifficulty, applyDifficultyToOption, chancesForRung, clampChances, findStat } from './difficulty';
export type { RawDifficultySignals } from './difficulty';

export { transformRawResponse, TURN_CAPS } from './responseTransform';

export { generateUniverseContext, updateHeavyContext } from './context';
export type { HeavyContextUpdateResult } from './context';

export { generateThemeColors, generateColorsOnly, generateFontOnly } from './theme';
export type { GenerateThemeColorsParams } from './theme';

export { processOnboardingStep } from './onboarding';

export { updateGridPositions, createInitialGridSnapshot } from './grid';
export type { GridUpdateResult } from './grid';

export { validateApiKey, initializeStory } from './init';
export type { StoryInitializationResult } from './init';
