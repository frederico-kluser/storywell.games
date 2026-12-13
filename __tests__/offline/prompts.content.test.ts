/**
 * Conteúdo e contrato da biblioteca de micro-prompts do modo offline.
 *
 * O que estes testes protegem (e o teste que os justifica):
 *  - nenhum ID do contrato se perdeu nem nasceu duplicado (teste de registro);
 *  - o prompt do GM carrega a cena, o grau já resolvido e a diretriz, sem vazar
 *    número de regra (teste de conteúdo, com uma cena realista);
 *  - `thinking` só está ligado nos 4 prompts caros permitidos;
 *  - os blocos de resultado continuam sendo o conteúdo normativo de §3.3;
 *  - cada família mantém o formato prometido (JSON estrito, prosa, contagem).
 *
 * A cena é de propósito uma cena típica de meio de arco: jogador, um NPC, um
 * relógio, duas memórias e duas batidas recentes. Se um prompt estourar o teto de
 * tokens, este teste é o primeiro a reclamar — antes de a qualidade cair no app.
 */

import type { OutcomeDegree } from '../../types';
import type {
	GmPromptId,
	MaintenancePromptId,
	MediaPromptId,
	OptionsPromptId,
	OutcomeBlockId,
	PromptBuildInput,
	PromptDefinition,
	PromptOutcome,
	SceneContext,
	WorldPromptId,
} from '../../services/offline/contracts';
import { estimatePromptTokens } from '../../services/offline/prompts/context';
import { GM_PROMPTS } from '../../services/offline/prompts/gm';
import { MAINTENANCE_PROMPTS } from '../../services/offline/prompts/maintenance';
import { MEDIA_PROMPTS } from '../../services/offline/prompts/media';
import { OPTIONS_PROMPTS } from '../../services/offline/prompts/options';
import { OUTCOME_BLOCK_BY_DEGREE, OUTCOME_BLOCKS, outcomeBlockFor } from '../../services/offline/prompts/outcome';
import { WORLD_PROMPTS } from '../../services/offline/prompts/world';

const GM_IDS: GmPromptId[] = [
	'GM_EXPLORATION_ATMOSPHERE',
	'GM_SOCIAL_NEGOTIATION',
	'GM_COMBAT_TACTICAL_EXCHANGE',
	'GM_COMBAT_CLIMAX_DECISION_BEAT',
	'GM_CRITICAL_MOMENT_PIVOT',
	'GM_STEALTH_INFILTRATION',
	'GM_DOWNTIME_REFLECTION',
	'GM_VETO_RECOVERY_OR_TRANSLATE',
];

const OPTIONS_IDS: OptionsPromptId[] = [
	'OPTIONS_STANDARD_5',
	'OPTIONS_COMBAT_DECISION_3',
	'OPTIONS_SOCIAL_PRESSURE_5',
	'OPTIONS_CRITICAL_DILEMMA',
];

const WORLD_IDS: WorldPromptId[] = [
	'WORLD_BLUEPRINT_AND_SCENE',
	'WORLD_PLAYER_AND_NPCS',
	'WORLD_OPENING_HOOKS_AND_GRID',
];

const MAINTENANCE_IDS: MaintenancePromptId[] = [
	'STATE_ENTITY_DIFF',
	'MEMORY_COMPACT_SUMMARIZER',
	'SCENE_ARC_COMPRESSOR',
	'GRID_DELTA_UPDATE',
];

const MEDIA_IDS: MediaPromptId[] = [
	'IMAGE_SCENE_COMPOSER',
	'IMAGE_NPC_PORTRAIT_SHEET',
	'REPAIR_AGENCY_VIOLATION',
	'REPAIR_DEGREE_MISMATCH',
	'REPAIR_LANGUAGE_DRIFT',
];

const OUTCOME_IDS: OutcomeBlockId[] = [
	'OUTCOME_CRITICAL_FAILURE',
	'OUTCOME_FAILURE_FORWARD',
	'OUTCOME_PARTIAL',
	'OUTCOME_SUCCESS_AT_COST',
	'OUTCOME_SUCCESS',
	'OUTCOME_CRITICAL_SUCCESS',
];

const DEGREES: OutcomeDegree[] = [
	'critical_failure',
	'failure_forward',
	'partial',
	'success_at_cost',
	'success',
	'critical_success',
];

/** Cena realista de meio de arco: jogador + 1 NPC + 1 relógio + 2 memórias + 2 batidas. */
const sceneContext = (overrides: Partial<SceneContext> = {}): SceneContext => ({
	language: 'pt',
	storyTitle: 'A Ponte de Cinzas',
	genre: 'dark fantasy',
	universe: 'Vale de Meridian',
	location: {
		id: 'loc-bridge',
		name: 'Ponte de Cinzas',
		description: 'Três arcos de pedra partidos sobre o rio.',
		exits: ['Atracadouro', 'Estrada norte'],
	},
	scene: {
		id: 'scene-1',
		kind: 'dialogue',
		status: 'active',
		objective: 'Descobrir quem cortou a corda do poço.',
		spent: 2,
		softLimit: 5,
		hardLimit: 8,
		clocks: [
			{
				id: 'clock-1',
				name: 'Alarme do portão',
				filled: 2,
				segments: 4,
				hidden: false,
				payoff: 'a guarda fecha o portão',
			},
		],
	},
	player: {
		id: 'player-1',
		name: 'Íris, a Andarilha',
		role: 'player',
		description: 'Cartógrafa de estradas afogadas; leva um mapa que muda com a maré.',
		hpBand: 'wounded',
	},
	onStage: [
		{
			id: 'npc-1',
			name: 'Mestre Vahl',
			role: 'npc',
			description: 'Barqueiro aposentado que conhece o rio de memória.',
			want: 'saber quem cortou a corda antes da guarda',
			patience: { band: 'tense', current: 2, max: 6 },
			bond: { band: 'warm', affection: 20, trust: 12, fear: 0 },
			hpBand: 'stable',
			voiceHint: 'frases curtas, última palavra engolida',
		},
	],
	memories: ['A ponte norte desabou durante a cheia.', 'Vahl deve uma insígnia ao capitão.'],
	recentBeats: ['Você desceu até o poço.', 'O sino tocou duas vezes.'],
	arc: {
		act: 1,
		beat: 'rising',
		turn: 4,
		sceneIndex: 1,
		tension: 3,
		reward: { pacing: 'small', kind: 'knowledge', reason: 'o jogador procura uma pista' },
		exploration: { allowed: true, kind: 'investigate', reason: 'ainda há o que explorar' },
		modeBias: 'exploration',
		directive: 'Dê peso ao silêncio do poço e deixe a corda cortada render.',
		balance: { reward: 0.4, exploration: 0.5, pressure: 0.5 },
	},
	facts: ['A corda foi cortada, não arrebentou.', 'Vahl continua vivo.'],
	...overrides,
});

const resolvedOutcome = (degree: OutcomeDegree): PromptOutcome => ({
	degree,
	position: 'risky',
	effect: 'standard',
	cost: 'O canivete fica preso na fechadura.',
	advancedClockIds: ['clock-1'],
});

const build = (definition: PromptDefinition, input: Partial<PromptBuildInput> = {}): string => {
	const built = definition.build({ context: sceneContext(), ...input });
	return `${built.system}\n${built.user}`;
};

const allDefinitions: PromptDefinition[] = [
	...Object.values(GM_PROMPTS),
	...Object.values(OPTIONS_PROMPTS),
	...Object.values(WORLD_PROMPTS),
	...Object.values(MAINTENANCE_PROMPTS),
	...Object.values(MEDIA_PROMPTS),
];

// ============================================================================
// REGISTRO — nenhum ID se perde, nenhum nasce duplicado
// ============================================================================

describe('registro de prompts', () => {
	it('GM_PROMPTS tem exatamente os 8 IDs do contrato, um de cada', () => {
		expect(Object.keys(GM_PROMPTS).sort()).toEqual([...GM_IDS].sort());
		expect(new Set(Object.keys(GM_PROMPTS)).size).toBe(GM_IDS.length);
		for (const id of GM_IDS) expect(GM_PROMPTS[id].id).toBe(id);
	});

	it('OPTIONS_PROMPTS tem exatamente os 4 IDs do contrato, um de cada', () => {
		expect(Object.keys(OPTIONS_PROMPTS).sort()).toEqual([...OPTIONS_IDS].sort());
		for (const id of OPTIONS_IDS) expect(OPTIONS_PROMPTS[id].id).toBe(id);
	});

	it('WORLD_PROMPTS tem exatamente os 3 IDs do contrato, um de cada', () => {
		expect(Object.keys(WORLD_PROMPTS).sort()).toEqual([...WORLD_IDS].sort());
		for (const id of WORLD_IDS) expect(WORLD_PROMPTS[id].id).toBe(id);
	});

	it('MAINTENANCE_PROMPTS tem exatamente os 4 IDs do contrato, um de cada', () => {
		expect(Object.keys(MAINTENANCE_PROMPTS).sort()).toEqual([...MAINTENANCE_IDS].sort());
		for (const id of MAINTENANCE_IDS) expect(MAINTENANCE_PROMPTS[id].id).toBe(id);
	});

	it('MEDIA_PROMPTS tem exatamente os 5 IDs do contrato, um de cada', () => {
		expect(Object.keys(MEDIA_PROMPTS).sort()).toEqual([...MEDIA_IDS].sort());
		for (const id of MEDIA_IDS) expect(MEDIA_PROMPTS[id].id).toBe(id);
	});

	it('OUTCOME_BLOCKS tem exatamente os 6 IDs do contrato, um de cada', () => {
		expect(Object.keys(OUTCOME_BLOCKS).sort()).toEqual([...OUTCOME_IDS].sort());
	});

	it('nenhum ID aparece em duas famílias', () => {
		const ids = allDefinitions.map((definition) => definition.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toHaveLength(24);
		expect(new Set(ids).size).toBe(24);
	});

	it('cada definição declara a família do seu registro', () => {
		for (const definition of Object.values(GM_PROMPTS)) expect(definition.family).toBe('gm');
		for (const definition of Object.values(OPTIONS_PROMPTS)) expect(definition.family).toBe('options');
		for (const definition of Object.values(WORLD_PROMPTS)) expect(definition.family).toBe('world');
		for (const definition of Object.values(MAINTENANCE_PROMPTS)) expect(definition.family).toBe('maintenance');
		for (const definition of Object.values(MEDIA_PROMPTS)) expect(definition.family).toBe('media');
	});
});

// ============================================================================
// BLOCOS DE RESULTADO — o conteúdo normativo de §3.3
// ============================================================================

describe('blocos de resultado', () => {
	it('são 6 blocos, não vazios, com exatamente 3 linhas cada', () => {
		expect(Object.keys(OUTCOME_BLOCKS)).toHaveLength(6);
		for (const id of OUTCOME_IDS) {
			const lines = OUTCOME_BLOCKS[id].split('\n');
			expect(OUTCOME_BLOCKS[id].trim().length).toBeGreaterThan(0);
			expect(lines).toHaveLength(3);
			for (const line of lines) expect(line.trim().length).toBeGreaterThan(0);
			// Bloco injetado em todo prompt de prosa: 3 linhas cabem em poucas dezenas de tokens.
			expect(estimatePromptTokens('', OUTCOME_BLOCKS[id])).toBeLessThanOrEqual(100);
		}
	});

	it('success_at_cost exige o ganho E o custo concretos', () => {
		const block = OUTCOME_BLOCKS.OUTCOME_SUCCESS_AT_COST;
		expect(block).toMatch(/gain/i);
		expect(block).toMatch(/cost/i);
	});

	it('mapeia os 6 graus para blocos válidos e distintos', () => {
		const mapped = DEGREES.map((degree) => OUTCOME_BLOCK_BY_DEGREE[degree]);
		expect(mapped).toHaveLength(6);
		expect(new Set(mapped).size).toBe(6);
		for (const blockId of mapped) expect(OUTCOME_BLOCKS[blockId]).toBeTruthy();
	});

	it('outcomeBlockFor devolve vazio sem grau e o bloco certo com grau', () => {
		expect(outcomeBlockFor()).toBe('');
		for (const degree of DEGREES) {
			expect(outcomeBlockFor(degree)).toBe(OUTCOME_BLOCKS[OUTCOME_BLOCK_BY_DEGREE[degree]]);
			expect(outcomeBlockFor(degree).length).toBeGreaterThan(0);
		}
	});
});

// ============================================================================
// GM — cena + grau + diretriz + idioma, sem número de regra
// ============================================================================

describe('prompts de GM', () => {
	const directive = 'Aprofunde a suspeita de Vahl sem revelar o culpado.';

	it('os 8 sistemas são diferentes entre si', () => {
		const systems = Object.values(GM_PROMPTS).map((definition) => definition.build({ context: sceneContext() }).system);
		expect(new Set(systems).size).toBe(8);
	});

	it.each(GM_IDS)('%s carrega NPC, local, diretriz, bloco de resultado e idioma', (id) => {
		const text = build(GM_PROMPTS[id], { outcome: resolvedOutcome('success_at_cost'), directive });

		expect(text).toContain('Mestre Vahl');
		expect(text).toContain('Ponte de Cinzas');
		expect(text).toContain(directive);
		expect(text).toContain('[DIRECTIVE');
		expect(text).toContain(OUTCOME_BLOCKS.OUTCOME_SUCCESS_AT_COST);
		expect(text).toContain('Brazilian Portuguese');
	});

	it.each(GM_IDS)('%s não vaza %%, rung, roll nem número de paciência', (id) => {
		const text = build(GM_PROMPTS[id], { outcome: resolvedOutcome('partial'), directive });

		expect(text).not.toContain('%');
		expect(text).not.toMatch(/\brung\b/i);
		expect(text).not.toMatch(/\broll\b/i);
		expect(text).not.toMatch(/patience\s*:\s*\d/i);
	});

	it.each(GM_IDS)('%s fica na faixa de 250 a 800 tokens estimados', (id) => {
		// O grau mais frequente do jogo é o caso que precisa caber, não o mais curto.
		const built = GM_PROMPTS[id].build({
			context: sceneContext(),
			outcome: resolvedOutcome('success_at_cost'),
			directive,
		});
		const tokens = estimatePromptTokens(built.system, built.user);

		expect(tokens).toBeGreaterThanOrEqual(250);
		expect(tokens).toBeLessThanOrEqual(800);
	});

	it('cada grau injeta o seu próprio bloco, nunca outro', () => {
		for (const degree of DEGREES) {
			const text = build(GM_PROMPTS.GM_EXPLORATION_ATMOSPHERE, { outcome: resolvedOutcome(degree) });
			const expected = outcomeBlockFor(degree);

			expect(text).toContain(expected);
			for (const other of DEGREES.filter((candidate) => candidate !== degree)) {
				if (outcomeBlockFor(other) !== expected) expect(text).not.toContain(outcomeBlockFor(other));
			}
		}
	});

	it('sem grau, o prompt diz que é setup e não inventa sucesso', () => {
		const text = build(GM_PROMPTS.GM_EXPLORATION_ATMOSPHERE);

		expect(text).toMatch(/resolved no degree/i);
		expect(text).toMatch(/setup and description only/i);
		expect(text).toContain('Mestre Vahl');
	});

	it('metadados: maxTokens 220–320, temperatura 0.7 e faixa alvo do projeto', () => {
		for (const definition of Object.values(GM_PROMPTS)) {
			expect(definition.maxTokens).toBeGreaterThanOrEqual(220);
			expect(definition.maxTokens).toBeLessThanOrEqual(320);
			expect(definition.temperature).toBe(0.7);
			expect(definition.targetTokens).toEqual([300, 650]);
		}
	});

	it('só GM_CRITICAL_MOMENT_PIVOT pensa entre os prompts de GM', () => {
		for (const [id, definition] of Object.entries(GM_PROMPTS)) {
			expect(definition.thinking).toBe(id === 'GM_CRITICAL_MOMENT_PIVOT');
		}
		expect(GM_PROMPTS.GM_CRITICAL_MOMENT_PIVOT.thinking).toBe(true);
	});
});

// ============================================================================
// THINKING — só os 4 caros permitidos
// ============================================================================

describe('thinking', () => {
	it('só o pivot crítico pensa (LFM3 com reasoning gasta o teto e devolve content vazio)', () => {
		const thinking = allDefinitions
			.filter((definition) => definition.thinking)
			.map((definition) => definition.id)
			.sort();

		expect(thinking).toEqual(['GM_CRITICAL_MOMENT_PIVOT']);
	});
});

// ============================================================================
// OPÇÕES — JSON estrito, contagem exata, sem dificuldade
// ============================================================================

describe('prompts de opções', () => {
	const expectedCount: Record<OptionsPromptId, RegExp> = {
		OPTIONS_STANDARD_5: /exactly 5 options/,
		OPTIONS_SOCIAL_PRESSURE_5: /exactly 5 options/,
		OPTIONS_COMBAT_DECISION_3: /exactly 3 options/,
		OPTIONS_CRITICAL_DILEMMA: /exactly 3 or 4 options/,
	};

	it.each(OPTIONS_IDS)('%s pede a contagem exata e o JSON estrito', (id) => {
		const text = build(OPTIONS_PROMPTS[id], {
			directive: 'A tensão sobe um passo.',
			payload: { previousOptions: ['Empurrar a porta.', 'Oferecer a insígnia.'] },
		});

		expect(text).toContain('STRICT JSON');
		expect(text).toContain('"options"');
		expect(text).toContain('"intent"');
		expect(text).toContain('PRESS');
		expect(text).toContain('LEVERAGE');
		expect(text).toContain('PROBE');
		expect(text).toContain('SIDESTEP');
		expect(text).toContain('ESCALATE');
		expect(text).toMatch(expectedCount[id]);
		expect(text).toContain('Empurrar a porta.');
		expect(text).not.toContain('%');
		expect(text).not.toMatch(/difficulty\s*:\s*\d/i);
	});

	it.each(OPTIONS_IDS)('%s não repete opção anterior no exemplo quando não há payload', (id) => {
		const text = build(OPTIONS_PROMPTS[id]);
		expect(text).not.toContain('PREVIOUS OPTIONS');
	});

	it('metadados: maxTokens 220, temperatura 0.35, sem thinking', () => {
		for (const definition of Object.values(OPTIONS_PROMPTS)) {
			expect(definition.maxTokens).toBe(220);
			expect(definition.temperature).toBe(0.35);
			expect(definition.thinking).toBe(false);
			expect(definition.targetTokens).toEqual([300, 650]);
		}
	});
});

// ============================================================================
// MUNDO — JSON estrito, contexto/payload, thinking ligado
// ============================================================================

describe('prompts de mundo', () => {
	const payloads: Record<WorldPromptId, Record<string, unknown>> = {
		WORLD_BLUEPRINT_AND_SCENE: { universeName: 'Vale de Meridian', genre: 'dark fantasy' },
		WORLD_PLAYER_AND_NPCS: { playerSeed: 'cartógrafa', npcSeeds: ['barqueiro', 'capitã'] },
		WORLD_OPENING_HOOKS_AND_GRID: { openingTone: 'úmido e silencioso' },
	};

	it.each(WORLD_IDS)('%s devolve JSON e usa a cena como semente', (id) => {
		const text = build(WORLD_PROMPTS[id], { payload: payloads[id] });

		expect(text).toContain('STRICT JSON');
		expect(text).toContain('Brazilian Portuguese');
		expect(text).toContain('Ponte de Cinzas');
		expect(text).toContain('Vale de Meridian');
		expect(text).toMatch(/JSON/i);
	});

	it('os 3 contratos de JSON têm as chaves pedidas', () => {
		const blueprint = build(WORLD_PROMPTS.WORLD_BLUEPRINT_AND_SCENE);
		expect(blueprint).toContain('universeName');
		expect(blueprint).toContain('"location"');
		expect(blueprint).toContain('openingImage');

		const people = build(WORLD_PROMPTS.WORLD_PLAYER_AND_NPCS);
		expect(people).toContain('"player"');
		expect(people).toContain('"npcs"');
		expect(people).toContain('"bonds"');

		const hooks = build(WORLD_PROMPTS.WORLD_OPENING_HOOKS_AND_GRID);
		expect(hooks).toContain('openingNarration');
		expect(hooks).toContain('"hooks"');
		expect(hooks).toContain('gridSeed');
	});

	it('cada prompt de mundo fica abaixo de 800 tokens estimados', () => {
		for (const id of WORLD_IDS) {
			const built = WORLD_PROMPTS[id].build({ context: sceneContext(), payload: payloads[id] });
			const tokens = estimatePromptTokens(built.system, built.user);
			expect(tokens).toBeLessThanOrEqual(800);
		}
	});
});

// ============================================================================
// MANUTENÇÃO — JSON estrito, temperatura baixa, forma vazia sem payload
// ============================================================================

describe('prompts de manutenção', () => {
	const schemas: Record<MaintenancePromptId, string> = {
		STATE_ENTITY_DIFF: 'characterDeltas',
		MEMORY_COMPACT_SUMMARIZER: 'keywords',
		SCENE_ARC_COMPRESSOR: 'arcSummary',
		GRID_DELTA_UPDATE: 'positions',
	};

	const emptyShapes: Record<MaintenancePromptId, string> = {
		STATE_ENTITY_DIFF: '{"characterDeltas":[],"newCharacters":[],"newLocations":[]}',
		MEMORY_COMPACT_SUMMARIZER: '{"summary":"","keywords":[],"kind":"discovery"}',
		SCENE_ARC_COMPRESSOR: '{"arcSummary":"","openThreads":[]}',
		GRID_DELTA_UPDATE: '{"positions":[],"elements":[]}',
	};

	it.each(MAINTENANCE_IDS)('%s diz JSON e mostra o contrato da família', (id) => {
		const text = build(MAINTENANCE_PROMPTS[id], {
			payload: { raw: 'A guarda levou a insígnia; Vahl ficou ferido.' },
		});

		expect(text).toContain('STRICT JSON ONLY');
		expect(text).toContain(schemas[id]);
		expect(text).toContain('A guarda levou a insígnia');
	});

	it.each(MAINTENANCE_IDS)('%s traz forma vazia e válida quando falta payload', (id) => {
		const text = build(MAINTENANCE_PROMPTS[id]);

		expect(text).toContain('MISSING');
		expect(text).toContain(emptyShapes[id]);
	});

	it('metadados: temperatura 0.1 e sem thinking', () => {
		for (const definition of Object.values(MAINTENANCE_PROMPTS)) {
			expect(definition.temperature).toBe(0.1);
			expect(definition.thinking).toBe(false);
			expect(definition.targetTokens).toEqual([300, 650]);
		}
	});
});

// ============================================================================
// MÍDIA — prompt visual em inglês e reparo cirúrgico
// ============================================================================

describe('prompts de mídia', () => {
	const isVisual = (id: MediaPromptId) => id === 'IMAGE_SCENE_COMPOSER' || id === 'IMAGE_NPC_PORTRAIT_SHEET';

	it.each(MEDIA_IDS)('%s declara JSON/prosa de saída e tem o formato da tarefa', (id) => {
		const text = build(MEDIA_PROMPTS[id], {
			payload: { passage: 'Você saca a lâmina e corre para o guarda.' },
			outcome: resolvedOutcome('partial'),
		});

		if (isVisual(id)) {
			expect(text).toContain('English');
			expect(text).toContain('no text in image');
			expect(text).toContain('NOT JSON');
		} else {
			expect(text).toMatch(/repair|rewrite|translate/i);
			expect(text).toMatch(/repaired passage|rewritten passage/i);
		}
	});

	it('REPAIR_DEGREE_MISMATCH usa o bloco do grau resolvido', () => {
		const text = build(MEDIA_PROMPTS.REPAIR_DEGREE_MISMATCH, { outcome: resolvedOutcome('partial') });
		expect(text).toContain(OUTCOME_BLOCKS.OUTCOME_PARTIAL);
	});

	it('REPAIR_LANGUAGE_DRIFT mira o idioma da campanha', () => {
		const text = build(MEDIA_PROMPTS.REPAIR_LANGUAGE_DRIFT, { context: sceneContext({ language: 'pt' }) });
		expect(text).toContain('Brazilian Portuguese');
	});

	it('metadados: maxTokens 400, temperatura 0.4, sem thinking', () => {
		for (const definition of Object.values(MEDIA_PROMPTS)) {
			expect(definition.maxTokens).toBe(400);
			expect(definition.temperature).toBe(0.4);
			expect(definition.thinking).toBe(false);
			expect(definition.targetTokens).toEqual([300, 650]);
		}
	});
});
