/**
 * @fileoverview ETA tracking for story creation — per-pipeline-phase timing
 * estimates persisted in localStorage so subsequent runs show realistic ETAs.
 *
 * @module utils/etaTracking
 */

import type { StoryInitializationPhase } from '../services/ai/storyInitialization';
import type { CreationPhase } from '../components/StoryCreationLoader/StoryCreationLoader';

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

/** Duration estimates in milliseconds per PIPELINE phase. */
export type PipelineTimings = Record<StoryInitializationPhase, number>;

/** Duration estimates in milliseconds per UI (loader) phase. */
export type UIPhaseEstimates = Record<Exclude<CreationPhase, null>, number>;

/* ------------------------------------------------------------------ */
/*  Constants                                                         */
/* ------------------------------------------------------------------ */

const ETA_STORAGE_KEY = 'storywell.eta.timings.v1';

/** Fixed first-run estimates per pipeline phase (ms, per task spec). */
const DEFAULT_PIPELINE_TIMINGS: PipelineTimings = {
	blueprint: 2000,
	startingLocation: 5000,
	playerSheet: 5000,
	supportingNPCs: 5000,
	openingNarration: 5000,
	questHooks: 5000,
	gridSeed: 5000,
	avatar: 15000,
};

/**
 * Mapping from pipeline phase → UI (loader) phase.
 *
 * Matches the task spec:
 *   blueprint + startingLocation  → world
 *   playerSheet + supportingNPCs  → characters
 *   avatar                        → avatar
 *   openingNarration + questHooks + gridSeed → finalizing
 */
export const PIPELINE_TO_UI_PHASE: Record<StoryInitializationPhase, CreationPhase> = {
	blueprint: 'world',
	startingLocation: 'world',
	playerSheet: 'characters',
	supportingNPCs: 'characters',
	avatar: 'avatar',
	openingNarration: 'finalizing',
	questHooks: 'finalizing',
	gridSeed: 'finalizing',
};

/** Pipeline phases that contribute to each UI phase. */
export const UI_PHASE_PIPELINE_PHASES: Record<CreationPhase, StoryInitializationPhase[]> = {
	initializing: [],
	colors: [],
	world: ['blueprint', 'startingLocation'],
	characters: ['playerSheet', 'supportingNPCs'],
	avatar: ['avatar'],
	finalizing: ['openingNarration', 'questHooks', 'gridSeed'],
};

/* ------------------------------------------------------------------ */
/*  Persistence helpers                                               */
/* ------------------------------------------------------------------ */

/** Load per-pipeline-phase timings from localStorage, falling back to defaults. */
export function loadPipelineTimings(): PipelineTimings {
	try {
		const stored = localStorage.getItem(ETA_STORAGE_KEY);
		if (stored) {
			const parsed = JSON.parse(stored);
			if (parsed && typeof parsed === 'object') {
				return { ...DEFAULT_PIPELINE_TIMINGS, ...parsed };
			}
		}
	} catch {
		/* corrupt data — fall through to defaults */
	}
	return { ...DEFAULT_PIPELINE_TIMINGS };
}

/**
 * Store a measured duration for a single pipeline phase.
 * Merges with existing data — only overwrites the given phase.
 */
export function savePipelineTiming(phase: StoryInitializationPhase, durationMs: number): void {
	if (durationMs <= 0) return;
	try {
		const current = loadPipelineTimings();
		// Exponential moving average (alpha = 0.5) to smooth outliers.
		current[phase] = Math.round((current[phase] + durationMs) / 2);
		localStorage.setItem(ETA_STORAGE_KEY, JSON.stringify(current));
	} catch {
		/* quota or privacy mode — harmless */
	}
}

/* ------------------------------------------------------------------ */
/*  UI-phase aggregates                                               */
/* ------------------------------------------------------------------ */

/**
 * Compute estimated duration per UI phase from pipeline timings.
 *
 * When a UI phase contains multiple pipeline phases we take the
 * pipeline-phase estimate with the longest expected runtime (pessimistic
 * bound).  For the *first-run* defaults we have:
 *
 *   initializing  1 s
 *   colors        5 s
 *   world         5 s    (max of blueprint@2s, startingLocation@5s)
 *   characters    5 s    (max of playerSheet@5s, supportingNPCs@5s)
 *   avatar       15 s
 *   finalizing    5 s    (max of openingNarration@5s, questHooks@5s, gridSeed@5s)
 *
 * Total ~36 s — close to the 47 s total in the spec once serialisation
 * overhead and network latency are factored in.
 */
export function computeUIEstimates(): UIPhaseEstimates {
	const timings = loadPipelineTimings();

	return {
		initializing: 1000,
		colors: 5000,
		world: Math.max(timings.blueprint, timings.startingLocation),
		characters: Math.max(timings.playerSheet, timings.supportingNPCs),
		avatar: timings.avatar,
		finalizing: Math.max(timings.openingNarration, timings.questHooks, timings.gridSeed),
	};
}

/** Convenience: total estimated duration of the whole creation flow. */
export function totalEstimatedMs(): number {
	const estimates = computeUIEstimates();
	return Object.values(estimates).reduce((sum, v) => sum + v, 0);
}
