import {
  buildSystemPrompt,
  buildInitializationPrompt,
  buildOnboardingPrompt,
  gmResponseSchema,
  onboardingSchema,
  StoryConfig
} from '../../services/ai/systemPrompts';
import {
  buildActionOptionsPrompt,
  actionOptionsSchema,
  buildCustomActionAnalysisPrompt,
  customActionAnalysisSchema,
  buildHeavyContextPrompt
} from '../../services/ai/prompts';
import {
  getNarrativeWindow,
  DEFAULT_RECENT_MESSAGES,
  SIDE_TASK_RECENT_MESSAGES
} from '../../services/ai/prompts/helpers';
import {
  GameState,
  GameConfig,
  Language,
  FateResult,
  SceneState,
  NpcSocialState,
  ChatMessage,
  MessageType
} from '../../types';

// Helper to create a minimal valid GameState
const createMockGameState = (overrides: Partial<GameState> = {}): GameState => ({
  id: 'test-game-id',
  title: 'Test Adventure',
  turnCount: 5,
  lastPlayed: Date.now(),
  config: {
    universeType: 'original',
    universeName: 'Fantasy World',
    combatStyle: 'descriptive',
    dialogueHeavy: true,
    language: 'en'
  },
  characters: {
    'player-1': {
      id: 'player-1',
      name: 'Hero',
      description: 'A brave warrior',
      isPlayer: true,
      locationId: 'loc-1',
      stats: { hp: 100, mana: 50 },
      inventory: ['sword', 'potion'],
      relationships: { 'npc-1': 75 },
      state: 'idle'
    },
    'npc-1': {
      id: 'npc-1',
      name: 'Merchant',
      description: 'A friendly merchant',
      isPlayer: false,
      locationId: 'loc-1',
      stats: { hp: 50 },
      inventory: ['gold', 'goods'],
      relationships: { 'player-1': 50 },
      state: 'idle'
    }
  },
  locations: {
    'loc-1': {
      id: 'loc-1',
      name: 'Town Square',
      description: 'A bustling marketplace',
      connectedLocationIds: ['loc-2']
    }
  },
  messages: [
    {
      id: 'msg-1',
      senderId: 'Narrator',
      text: 'You enter the town square.',
      type: 'NARRATION' as any,
      timestamp: Date.now() - 1000
    }
  ],
  events: [],
  playerCharacterId: 'player-1',
  currentLocationId: 'loc-1',
  ...overrides
});

describe('systemPrompts', () => {
  describe('gmResponseSchema', () => {
    it('should have required messages and stateUpdates properties', () => {
      expect(gmResponseSchema.type).toBe('object');
      expect(gmResponseSchema.required).toContain('messages');
      expect(gmResponseSchema.required).toContain('stateUpdates');
    });

    it('should define messages as an array', () => {
      expect(gmResponseSchema.properties.messages.type).toBe('array');
    });

    it('should define message items with required fields', () => {
      const messageSchema = gmResponseSchema.properties.messages.items;
      expect(messageSchema.required).toContain('type');
    });

    it('should define valid message types', () => {
      const typeEnum = gmResponseSchema.properties.messages.items.properties.type.enum;
      expect(typeEnum).toContain('dialogue');
      expect(typeEnum).toContain('narration');
      expect(typeEnum).toContain('system');
    });

    it('should define stateUpdates with eventLog as required', () => {
      expect(gmResponseSchema.properties.stateUpdates.required).toContain('eventLog');
    });

    it('should define newLocations schema', () => {
      const locSchema = gmResponseSchema.properties.stateUpdates.properties.newLocations;
      expect(locSchema.type).toBe('array');
    });

    it('should define newCharacters schema', () => {
      const charSchema = gmResponseSchema.properties.stateUpdates.properties.newCharacters;
      expect(charSchema.type).toBe('array');
    });

    it('should define updatedCharacters schema', () => {
      const charSchema = gmResponseSchema.properties.stateUpdates.properties.updatedCharacters;
      expect(charSchema.type).toBe('array');
    });
  });

  describe('onboardingSchema', () => {
    it('should have required properties', () => {
      expect(onboardingSchema.required).toContain('question');
      expect(onboardingSchema.required).toContain('controlType');
      expect(onboardingSchema.required).toContain('isComplete');
      expect(onboardingSchema.required).toContain('options');
    });

    it('should define controlType enum values', () => {
      const controlTypeEnum = onboardingSchema.properties.controlType.enum;
      expect(controlTypeEnum).toContain('select');
      expect(controlTypeEnum).toContain('finish');
      // 'text' removed - UI has built-in "Other" button for custom input
    });

    it('should define options as array', () => {
      expect(onboardingSchema.properties.options.type).toBe('array');
    });

    it('should define finalConfig structure', () => {
      const finalConfig = onboardingSchema.properties.finalConfig;
      expect(finalConfig.type).toBe('object');
      expect(finalConfig.properties.universeName).toBeDefined();
      expect(finalConfig.properties.playerName).toBeDefined();
    });
  });

  describe('buildSystemPrompt', () => {
    it('should include universe name and type', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'attack', language: 'en' });

      expect(prompt).toContain('Fantasy World');
      expect(prompt).toContain('original');
    });

    it('should include current location', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'look around', language: 'en' });

      expect(prompt).toContain('Town Square');
      expect(prompt).toContain('bustling marketplace');
    });

    it('should include player information', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'check inventory', language: 'en' });

      expect(prompt).toContain('Hero');
      expect(prompt).toContain('player-1');
      expect(prompt).toContain('sword');
      expect(prompt).toContain('potion');
    });

    it('should include characters at location', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'talk to merchant', language: 'en' });

      expect(prompt).toContain('Merchant');
      expect(prompt).toContain('npc-1');
    });

    it('should include language instruction', () => {
      const gameState = createMockGameState();

      const promptEn = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });
      expect(promptEn).toContain('English');

      const promptPt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'pt' });
      expect(promptPt).toContain('Portuguese');

      const promptEs = buildSystemPrompt({ gameState, playerInput: 'action', language: 'es' });
      expect(promptEs).toContain('Spanish');
    });

    it('should include player action in prompt', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'cast fireball', language: 'en' });

      expect(prompt).toContain('cast fireball');
    });

    it('should include action resolution logic', () => {
      const gameState = createMockGameState();
      const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

      expect(prompt).toContain('FEASIBILITY & COSTS');
      expect(prompt).toContain('MAGIC');
      expect(prompt).toContain('COMBAT');
      expect(prompt).toContain('INVENTORY');
    });

    /**
     * ONDA 2 — o bloco binario `fateInstruction` foi REVOGADO.
     *
     * Ele mandava, no ramo bom, "no partial success wording" (matando o
     * meio-termo) e, no ramo ruim, falha catastrofica. `neutral` — a MAIORIA dos
     * turnos — nao gerava instrucao nenhuma. No lugar entra `<resolution>`, que
     * cobre os SEIS graus de `OutcomeDegree` e trata a banda do meio como o caso
     * normal. Estes testes existem para que a revogacao nao volte por descuido.
     */
    describe('action resolution (replaces the binary fate block)', () => {
      it('should map a good fate roll to the critical_success degree', () => {
        const gameState = createMockGameState();
        const fateResult: FateResult = {
          type: 'good',
          hint: 'Find hidden treasure'
        };
        const prompt = buildSystemPrompt({ gameState, playerInput: 'search', language: 'en', fateResult });

        expect(prompt).toContain('<outcome_degree>critical_success</outcome_degree>');
        expect(prompt).toContain('Find hidden treasure');
      });

      it('should map a bad fate roll to the critical_failure degree', () => {
        const gameState = createMockGameState();
        const fateResult: FateResult = {
          type: 'bad',
          hint: 'Trigger a trap'
        };
        const prompt = buildSystemPrompt({ gameState, playerInput: 'open chest', language: 'en', fateResult });

        expect(prompt).toContain('<outcome_degree>critical_failure</outcome_degree>');
        expect(prompt).toContain('Trigger a trap');
      });

      it('should resolve inside the middle band when fate is neutral', () => {
        const gameState = createMockGameState();
        const fateResult: FateResult = { type: 'neutral' };
        const prompt = buildSystemPrompt({ gameState, playerInput: 'walk', language: 'en', fateResult });

        expect(prompt).toContain('<outcome_degree>middle_band</outcome_degree>');
        expect(prompt).toContain('MIDDLE BAND');
        expect(prompt).toContain('success_at_cost');
        expect(prompt).toContain('partial');
      });

      it('should resolve inside the middle band when no fate is supplied', () => {
        const gameState = createMockGameState();
        const prompt = buildSystemPrompt({ gameState, playerInput: 'walk', language: 'en' });

        expect(prompt).toContain('<outcome_degree>middle_band</outcome_degree>');
      });

      it('should narrate the supplied outcome as a fact, with position and effect', () => {
        const gameState = createMockGameState();
        const prompt = buildSystemPrompt({
          gameState,
          playerInput: 'force the door',
          language: 'en',
          outcome: { degree: 'success_at_cost', position: 'desperate', effect: 'great', cost: 'the hinge screams' },
          lastHardMove: 'social_price'
        });

        expect(prompt).toContain('<outcome_degree>success_at_cost</outcome_degree>');
        expect(prompt).toContain('<position>desperate</position>');
        expect(prompt).toContain('<effect>great</effect>');
        expect(prompt).toContain('<cost_hint>the hinge screams</cost_hint>');
        expect(prompt).toContain('<last_hard_move>social_price</last_hard_move>');
        expect(prompt).toContain('Cost severity (read from position)');
      });

      it('should list all six outcome degrees', () => {
        const gameState = createMockGameState();
        const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

        for (const degree of [
          'critical_success',
          'success_at_cost',
          'partial',
          'failure_forward',
          'critical_failure'
        ]) {
          expect(prompt).toContain(degree);
        }
      });

      it('should NOT contain the revoked binary fate block', () => {
        const gameState = createMockGameState();
        const good = buildSystemPrompt({
          gameState,
          playerInput: 'action',
          language: 'en',
          fateResult: { type: 'good' }
        });
        const bad = buildSystemPrompt({
          gameState,
          playerInput: 'action',
          language: 'en',
          fateResult: { type: 'bad' }
        });

        for (const prompt of [good, bad]) {
          expect(prompt).not.toContain('FATE EVENT');
          expect(prompt).not.toContain('no partial success wording');
          expect(prompt).not.toContain('MUST FAIL or BACKFIRE');
          expect(prompt).not.toContain('MUST succeed completely');
        }
      });
    });
  });

  describe('buildInitializationPrompt', () => {
    const mockConfig: StoryConfig = {
      universeName: 'Star Wars',
      universeType: 'existing',
      playerName: 'Luke',
      playerDesc: 'A young farm boy with a destiny',
      background: 'Raised on Tatooine by his uncle',
      memories: 'Dreams of becoming a pilot',
      startSituation: 'At the Lars homestead'
    };

    it('should include universe information', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('Star Wars');
      expect(prompt).toContain('existing');
    });

    it('should include player information', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('Luke');
      expect(prompt).toContain('young farm boy');
    });

    it('should include background', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('Tatooine');
    });

    it('should include memories', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('pilot');
    });

    it('should include start situation', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('Lars homestead');
    });

    it('should include language instruction', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'pt' });

      expect(prompt).toContain('Portuguese');
    });

    it('should request narrator introduction', () => {
      const prompt = buildInitializationPrompt({ config: mockConfig, language: 'en' });

      expect(prompt).toContain('Narrator');
      expect(prompt).toContain('introduction');
    });
  });

  describe('buildOnboardingPrompt', () => {
    it('should include universe type', () => {
      const prompt = buildOnboardingPrompt({ history: [], universeType: 'original', language: 'en' });

      expect(prompt).toContain('original');
    });

    it('should include existing universe type', () => {
      const prompt = buildOnboardingPrompt({ history: [], universeType: 'existing', language: 'en' });

      expect(prompt).toContain('existing');
    });

    it('should include conversation history', () => {
      const history = [
        { question: 'What universe?', answer: 'Star Wars' },
        { question: 'What era?', answer: 'Original Trilogy' }
      ];
      const prompt = buildOnboardingPrompt({ history, universeType: 'existing', language: 'en' });

      expect(prompt).toContain('Star Wars');
      expect(prompt).toContain('Original Trilogy');
    });

    it('should include language instruction', () => {
      const promptEn = buildOnboardingPrompt({ history: [], universeType: 'original', language: 'en' });
      expect(promptEn).toContain('English');

      const promptPt = buildOnboardingPrompt({ history: [], universeType: 'original', language: 'pt' });
      expect(promptPt).toContain('Portuguese');
    });

    it('should list required data points', () => {
      const prompt = buildOnboardingPrompt({ history: [], universeType: 'original', language: 'en' });

      expect(prompt).toContain('Universe Name');
      expect(prompt).toContain('Time Period');
      expect(prompt).toContain('Character Name');
      expect(prompt).toContain('Character Appearance');
      expect(prompt).toContain('Character Background');
      expect(prompt).toContain('Starting Location');
      expect(prompt).toContain('Character Memories');
    });

    it('should include instructions for completion', () => {
      const prompt = buildOnboardingPrompt({ history: [], universeType: 'original', language: 'en' });

      expect(prompt).toContain('isComplete');
      expect(prompt).toContain('finalConfig');
    });
  });
});

// ===========================================================================
// ONDA 2 — as revogacoes, com endereco
// ===========================================================================
//
// Cada bloco abaixo prova que uma instrucao especifica SAIU e que a instrucao
// oposta ENTROU. Sao os quatro elos da realimentacao positiva do dialogo eterno:
//
//   B1 gameMaster.prompt.ts:672        NPC espera indefinidamente
//   B2 actionOptions.prompt.ts:350     sempre existe uma opcao de falar
//   B3 gameMaster.prompt.ts:626-631    sempre pode entrar mais gente na cena
//   B4 heavyContext.prompt.ts:322,372  a missao nunca atualiza
//
// Nenhum dos quatro e suficiente sozinho; nenhum dos quatro pode ficar de pe.

const mockScene = (overrides: Partial<SceneState> = {}): SceneState => ({
  id: 'scene-1',
  kind: 'dialogue',
  status: 'active',
  objective: 'Does the merchant hand over the ledger before the bell?',
  participantIds: ['player-1', 'npc-1'],
  locationId: 'loc-1',
  budget: { spent: 1, softLimit: 4, hardLimit: 6 },
  startedTurn: 4,
  clocks: [],
  ...overrides
});

const mockSocial = (overrides: Partial<NpcSocialState> = {}): NpcSocialState => ({
  characterId: 'npc-1',
  role: 'merchant',
  patience: 4,
  patienceMax: 5,
  status: 'engaged',
  want: 'to be paid what he is owed',
  wantProgress: 0,
  interests: ['ledger'],
  topicsCovered: [],
  refusedDemands: [],
  lastInteractionTurn: 4,
  ...overrides
});

describe('Onda 2 — revoked prompt rules', () => {
  describe('B1 — the infinite wait rule is gone (gameMaster)', () => {
    it('should NOT tell the GM to narrate an NPC awaiting a reply', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'stay quiet',
        language: 'en'
      });

      expect(prompt).not.toContain('narrate that they await');
      expect(prompt).not.toContain('await the player');
      expect(prompt).not.toContain('<player_agency>');
    });

    it('should carry the opposite rule instead', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'stay quiet',
        language: 'en'
      });

      expect(prompt).toContain('<dialogue_rules>');
      expect(prompt).toContain('An NPC NEVER waits indefinitely');
      expect(prompt).toContain('NEVER end a turn with an NPC merely awaiting a reply');
      expect(prompt).toContain('The three NPC exits');
    });

    it('should still protect player agency', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'stay quiet',
        language: 'en'
      });

      expect(prompt).toContain('NEVER write dialogue or decisions for Hero');
      expect(prompt).toContain('Silence IS a choice');
    });
  });

  describe('B3 — reopening a closing scene with a new face is forbidden (gameMaster)', () => {
    it('should NOT invite the GM to introduce characters on its own', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'look around',
        language: 'en'
      });

      expect(prompt).not.toContain('Introduce new characters naturally');
      expect(prompt).toContain('When NOT to introduce anyone');
    });

    it('should forbid new characters outright when an NPC is impatient', () => {
      const gameState = createMockGameState({
        scene: mockScene(),
        npcSocial: { 'npc-1': mockSocial({ status: 'impatient', patience: 2 }) }
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'keep talking', language: 'en' });

      expect(prompt).toContain('FORBIDDEN THIS TURN');
    });

    it('should forbid new characters when the scene budget says converge', () => {
      const gameState = createMockGameState({
        scene: mockScene({ budget: { spent: 5, softLimit: 4, hardLimit: 6 } })
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'keep talking', language: 'en' });

      expect(prompt).toContain('<scene_pressure>closing</scene_pressure>');
      expect(prompt).toContain('FORBIDDEN THIS TURN');
    });
  });

  describe('B5 — character.state returns to idle (gameMaster)', () => {
    it('should instruct the GM to reset state after the exchange ends', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'leave',
        language: 'en'
      });

      expect(prompt).toContain('State hygiene');
      expect(prompt).toContain("return that\ncharacter to state \"idle\"");
    });

    it('should say the same thing in the schema', () => {
      const stateSchema = gmResponseSchema.properties.stateUpdates.properties.updatedCharacters.items.properties
        .state as { enum: string[]; description: string };

      expect(stateSchema.enum).toContain('idle');
      expect(stateSchema.description).toContain("'idle'");
    });
  });

  describe('conditional state blocks (gameMaster)', () => {
    it('should stay silent when the Onda 2 state does not exist yet', () => {
      const prompt = buildSystemPrompt({
        gameState: createMockGameState(),
        playerInput: 'action',
        language: 'en'
      });

      expect(prompt).not.toContain('<scene>');
      expect(prompt).not.toContain('<clocks>');
      expect(prompt).not.toContain('<combat>');
      expect(prompt).not.toContain('<npc_patience>');
      expect(prompt).not.toContain('<bonds>');
      expect(prompt).not.toContain('<memory>');
      expect(prompt).not.toContain('<revisit>');
    });

    it('should render the scene block once the engine opens a scene', () => {
      const gameState = createMockGameState({ scene: mockScene() });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

      expect(prompt).toContain('<scene_kind>dialogue</scene_kind>');
      expect(prompt).toContain('<scene_budget>turn 1 of 6 (soft limit: 4)</scene_budget>');
      expect(prompt).toContain('<scene_pressure>normal</scene_pressure>');
      expect(prompt).toContain('Enter LATE, leave EARLY');
    });

    it('should render clocks and never ask the model to write filled', () => {
      const gameState = createMockGameState({
        scene: mockScene({
          clocks: [
            {
              id: 'clock-1',
              name: 'The guard rotation reaches the gate',
              filled: 2,
              segments: 6,
              hidden: false,
              createdTurn: 3,
              payoff: 'the gate closes for the night'
            }
          ]
        })
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

      expect(prompt).toContain('<clocks>');
      expect(prompt).toContain('The guard rotation reaches the gate | 2/6 | visible');
      expect(prompt).toContain('You NEVER write "filled"');
    });

    it('should render the patience block with the status, never with a number to compute', () => {
      const gameState = createMockGameState({
        scene: mockScene(),
        npcSocial: { 'npc-1': mockSocial({ status: 'leaving', patience: 0 }) }
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

      expect(prompt).toContain('<npc_patience>');
      expect(prompt).toContain('It is spent by the engine, not by you');
      expect(prompt).toContain('| Merchant | to be paid what he is owed | 0/5 | leaving |');
      expect(prompt).toContain('ENDS THE CONVERSATION THIS TURN');
    });

    it('should render bonds as bands, never as scores', () => {
      const gameState = createMockGameState({
        bonds: {
          'npc-1->player-1': {
            fromId: 'npc-1',
            toId: 'player-1',
            affection: 31,
            trust: -11,
            fear: 4,
            lastEventTurn: 3,
            note: 'you left his brother behind'
          }
        }
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'action', language: 'en' });

      expect(prompt).toContain('Merchant — affection: loyal · trust: guarded · fear: none');
      expect(prompt).toContain('holds: you left his brother behind');
      expect(prompt).toContain('Return LABELS in "bondEvents", never numbers');
      expect(prompt).not.toContain('affection: 31');
    });

    it('should render the combat block only in a combat scene', () => {
      const gameState = createMockGameState({
        scene: mockScene({
          kind: 'combat',
          budget: { spent: 6, softLimit: 5, hardLimit: 8 },
          combat: {
            sceneId: 'scene-1',
            round: 7,
            escalation: 6,
            hostileIds: ['npc-1'],
            allyIds: [],
            respondentId: 'npc-1',
            broken: [],
            stakes: ['position', 'time'],
            victoryConditions: ['the ledger is yours', 'the guard walks away'],
            defeatCondition: 'you are taken and the ledger burns'
          }
        })
      });
      const prompt = buildSystemPrompt({ gameState, playerInput: 'swing', language: 'en' });

      expect(prompt).toContain('# Combat Round 7 — Escalation 6/6');
      expect(prompt).toContain('RESPONDS THIS ROUND: Merchant');
      expect(prompt).toContain('DECISION BEAT');
      expect(prompt).toContain('NEVER write damage numbers');
    });
  });

  describe('gmResponseSchema — Onda 2 keys', () => {
    const properties = gmResponseSchema.properties as Record<string, Record<string, unknown>>;

    it('should cap the number of messages', () => {
      expect(gmResponseSchema.properties.messages.maxItems).toBe(3);
    });

    it('should have dropped updatedCharacters[].relationships', () => {
      const charProps = gmResponseSchema.properties.stateUpdates.properties.updatedCharacters.items
        .properties as Record<string, unknown>;

      expect(charProps.relationships).toBeUndefined();
    });

    it('should carry bondEvents in its place, capped and label-only', () => {
      const bondEvents = properties.bondEvents as {
        maxItems: number;
        items: { properties: Record<string, unknown>; required: string[] };
      };

      expect(bondEvents.maxItems).toBe(4);
      expect(bondEvents.required).toBeUndefined();
      expect(bondEvents.items.required).toEqual(['targetId', 'kind']);
      expect(bondEvents.items.properties.score).toBeUndefined();
    });

    it('should expose exactly ONE sceneUpdate key, at the top level', () => {
      const stateUpdateProps = gmResponseSchema.properties.stateUpdates.properties as Record<string, unknown>;

      expect(properties.sceneUpdate).toBeDefined();
      expect(stateUpdateProps.sceneUpdate).toBeUndefined();
    });

    it('should merge the guidelines and the systems spec into that one key', () => {
      const sceneUpdate = properties.sceneUpdate as { properties: Record<string, unknown> };

      // Diretrizes §11.12.2
      expect(sceneUpdate.properties.status).toBeDefined();
      expect(sceneUpdate.properties.exitReason).toBeDefined();
      expect(sceneUpdate.properties.summary).toBeDefined();
      // Spec S2.5
      expect(sceneUpdate.properties.kind).toBeDefined();
      expect(sceneUpdate.properties.objective).toBeDefined();
      expect(sceneUpdate.properties.stakes).toBeDefined();
      expect(sceneUpdate.properties.victoryConditions).toBeDefined();
      expect(sceneUpdate.properties.defeatCondition).toBeDefined();
    });

    it('should declare the remaining Onda 2 keys with their engine-side caps', () => {
      expect(properties.clockUpdates).toBeDefined();
      expect(properties.socialUpdates.maxItems).toBe(3);
      expect(properties.memories.maxItems).toBe(2);
      expect(properties.hardMoveUsed.enum).toContain('spend_resource');
      expect(properties.locationUpdate).toBeDefined();
      expect(properties.resolvedMemoryIds).toBeDefined();
      expect(properties.brokenMemoryIds).toBeDefined();
    });

    it('should keep the turn essentials required and everything new optional', () => {
      expect(gmResponseSchema.required).toEqual(['messages', 'stateUpdates']);
    });
  });

  describe('B2 — the mandatory dialogue option is gone (actionOptions)', () => {
    const gameState = createMockGameState();

    it('should NOT require one dialogue option every single turn', () => {
      const prompt = buildActionOptionsPrompt({ gameState, language: 'en' });

      expect(prompt).not.toContain('At least 1 dialogue option');
      expect(prompt).not.toContain('At least 1 exploration option');
      expect(prompt).toContain('Talking is one bet among five, not a mandatory slot');
    });

    it('should replace probability calibration with the difficulty ladder', () => {
      const prompt = buildActionOptionsPrompt({ gameState, language: 'en' });

      expect(prompt).not.toContain('<probability_calibration>');
      expect(prompt).not.toContain('Risk Bands');
      expect(prompt).toContain('<difficulty>');
      expect(prompt).toContain('Name the Rung. Do NOT invent percentages.');
      expect(prompt).toContain('COMPLEXITY IS NOT DIFFICULTY');
      expect(prompt).toContain('NEVER output goodChance or badChance');
    });

    it('should ask for five different dramatic intents', () => {
      const prompt = buildActionOptionsPrompt({ gameState, language: 'en' });

      expect(prompt).toContain('<option_intents>');
      for (const intent of ['PRESS', 'LEVERAGE', 'PROBE', 'SIDESTEP', 'ESCALATE']) {
        expect(prompt).toContain(intent);
      }
    });

    it('should collapse to three exits on a combat decision beat', () => {
      const decisionBeat = createMockGameState({
        scene: mockScene({
          kind: 'combat',
          combat: {
            sceneId: 'scene-1',
            round: 7,
            escalation: 6,
            hostileIds: ['npc-1'],
            allyIds: [],
            broken: [],
            stakes: ['position', 'time'],
            victoryConditions: ['a', 'b'],
            defeatCondition: 'c'
          }
        })
      });
      const prompt = buildActionOptionsPrompt({ gameState: decisionBeat, language: 'en' });

      expect(prompt).toContain('DECISION BEAT');
      expect(prompt).toContain('Generate EXACTLY 3 options and ALL THREE ARE EXITS');
    });

    it('should take the two probabilities out of the model schema', () => {
      const itemSchema = actionOptionsSchema.properties.options.items as {
        properties: Record<string, unknown>;
        required: string[];
      };

      expect(itemSchema.required).toEqual(['text', 'intent', 'risks', 'costs', 'rung', 'goodHint', 'badHint']);
      expect(itemSchema.required).not.toContain('goodChance');
      expect(itemSchema.required).not.toContain('badChance');
      expect(itemSchema.properties.goodChance).toBeUndefined();
      expect(itemSchema.properties.badChance).toBeUndefined();
      expect(itemSchema.properties.rung).toBeDefined();
    });
  });

  describe('creativity is not punished (customActionAnalysis)', () => {
    const gameState = createMockGameState();
    const prompt = buildCustomActionAnalysisPrompt({
      gameState,
      customAction: 'I wedge the ledger under the door and tip the brazier onto the rug',
      language: 'en'
    });

    it('should NOT charge badChance for elaboration', () => {
      expect(prompt).not.toContain('Over-complicated');
      expect(prompt).not.toContain('higher badChance');
      expect(prompt).toContain('COMPLEXITY CHANGES EFFECT, NEVER ODDS');
    });

    it('should refuse the impossible instead of rolling for it', () => {
      expect(prompt).not.toContain('Impossible/absurd');
      expect(prompt).not.toContain('still provide low goodChance');
      expect(prompt).toContain('<free_action_ruling>');
      expect(prompt).toContain('THE TEST THAT SEPARATES REFUSAL FROM FAILURE');
    });

    it('should require a side door on every refusal', () => {
      expect(prompt).toContain('sideDoor   — what WOULD work. Ten words at most. MANDATORY.');
      expect(prompt).toContain('A refusal with no sideDoor. That is a dead end and it is a bug.');
      expect(prompt).toContain('Refusing twice in a row');
    });

    it('should ask for a verdict and a rung, never for percentages', () => {
      const properties = customActionAnalysisSchema.properties as Record<string, Record<string, unknown>>;

      expect(customActionAnalysisSchema.required).toContain('ruling');
      expect(customActionAnalysisSchema.required).toContain('rung');
      expect(customActionAnalysisSchema.required).not.toContain('goodChance');
      expect(customActionAnalysisSchema.required).not.toContain('badChance');
      expect(properties.goodChance).toBeUndefined();
      expect(properties.badChance).toBeUndefined();
      expect((properties.ruling.properties as Record<string, unknown>).sideDoor).toBeDefined();
    });
  });

  /**
   * B3 — a janela de historico era 100 mensagens INTEIRAS. O endereco real da
   * constante e `services/ai/prompts/helpers.ts:31` (nao `utils/helpers.ts`).
   *
   * O `slice(-N)` cego e armadilha: as linhas SYSTEM de S5/S6 ("Promessa
   * cumprida", "Bram passou a confiar em voce") comem os slots da ficcao. Por
   * isso os dois orcamentos sao separados.
   */
  describe('B3 — the narrative window (prompts/helpers.ts)', () => {
    const makeMessage = (index: number, type: MessageType): ChatMessage => ({
      id: `m${index}`,
      senderId: type === MessageType.SYSTEM ? 'SYSTEM' : 'GM',
      text: `${type}-${index}`,
      type,
      timestamp: index,
      pageNumber: index
    });

    it('should have shrunk the default window from 100 to 12', () => {
      expect(DEFAULT_RECENT_MESSAGES).toBe(12);
      expect(SIDE_TASK_RECENT_MESSAGES).toBe(6);
    });

    it('should NOT let SYSTEM lines eat the fiction budget', () => {
      // O caso medido: 12 narracoes seguidas de 6 linhas SYSTEM.
      const messages = [
        ...Array.from({ length: 12 }, (_, i) => makeMessage(i, MessageType.NARRATION)),
        ...Array.from({ length: 6 }, (_, i) => makeMessage(12 + i, MessageType.SYSTEM))
      ];

      // O que o slice(-12) cego entregaria:
      const naive = messages.slice(-12).filter((m) => m.type !== MessageType.SYSTEM);
      expect(naive).toHaveLength(6);

      // O que a janela entrega:
      const window = getNarrativeWindow(messages, DEFAULT_RECENT_MESSAGES);
      expect(window.fiction).toHaveLength(12);
      expect(window.system).toHaveLength(2);
    });

    it('should keep the two budgets in chronological order', () => {
      const messages = [
        makeMessage(0, MessageType.NARRATION),
        makeMessage(1, MessageType.SYSTEM),
        makeMessage(2, MessageType.DIALOGUE),
        makeMessage(3, MessageType.SYSTEM),
        makeMessage(4, MessageType.NARRATION)
      ];

      const window = getNarrativeWindow(messages, 3, 2);

      expect(window.ordered.map((m) => m.id)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
      expect(window.ordered.map((m) => m.timestamp)).toEqual([0, 1, 2, 3, 4]);
    });

    it('should keep the most recent of each kind when both overflow', () => {
      const messages = [
        makeMessage(0, MessageType.NARRATION),
        makeMessage(1, MessageType.NARRATION),
        makeMessage(2, MessageType.SYSTEM),
        makeMessage(3, MessageType.SYSTEM),
        makeMessage(4, MessageType.SYSTEM),
        makeMessage(5, MessageType.NARRATION)
      ];

      const window = getNarrativeWindow(messages, 2, 1);

      expect(window.fiction.map((m) => m.id)).toEqual(['m1', 'm5']);
      expect(window.system.map((m) => m.id)).toEqual(['m4']);
    });

    it('should never let an ephemeral refusal into the context', () => {
      const messages = [
        makeMessage(0, MessageType.NARRATION),
        { ...makeMessage(1, MessageType.SYSTEM), ephemeral: true },
        makeMessage(2, MessageType.NARRATION)
      ];

      const window = getNarrativeWindow(messages, 12);

      expect(window.ordered.map((m) => m.id)).toEqual(['m0', 'm2']);
      expect(window.system).toHaveLength(0);
    });

    it('should survive an empty or malformed history', () => {
      expect(getNarrativeWindow([], 12).ordered).toEqual([]);
      expect(getNarrativeWindow(undefined as unknown as ChatMessage[], 12).ordered).toEqual([]);
    });

    it('should feed the side-task prompts the smaller budget', () => {
      const messages = Array.from({ length: 40 }, (_, i) => makeMessage(i, MessageType.NARRATION));
      const gameState = createMockGameState({ messages });
      const prompt = buildActionOptionsPrompt({ gameState, language: 'en' });

      expect(prompt).toContain('NARRATION-39');
      expect(prompt).toContain('NARRATION-34');
      expect(prompt).not.toContain('NARRATION-33');
    });
  });

  describe('B4 — the frozen mission (heavyContext)', () => {
    const prompt = buildHeavyContextPrompt({
      gameState: createMockGameState(),
      recentResponse: {
        messages: [{ senderName: 'Merchant', text: 'Bring me the badge before the bell.', type: 'dialogue' }],
        eventLog: 'The merchant made a demand with a deadline'
      },
      language: 'en'
    });

    it('should NOT tell the analyzer to be conservative about consequences', () => {
      expect(prompt).not.toContain('Be conservative - trivial events should NOT trigger updates');
      expect(prompt).not.toContain('Be CONSERVATIVE with updates');
    });

    it('should list what forces an update', () => {
      expect(prompt).toContain('You MUST set shouldUpdate=true whenever ANY of these happened');
      expect(prompt).toContain('a scene closed');
      expect(prompt).toContain('a clock advanced or filled');
      expect(prompt).toContain('an NPC changed stance');
      expect(prompt).toContain('"Casual conversation" is NOT a category');
    });

    it('should name what may never be discarded', () => {
      expect(prompt).toContain('<memory_rules>');
      expect(prompt).toContain('PROMISES AND DEBTS');
      expect(prompt).toContain('[SCENE <kind> @ <place>]');
    });
  });
});
