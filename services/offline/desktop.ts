/**
 * @fileoverview Ponte do renderer com o Electron (quando existe).
 *
 * O app web continua funcionando sem isto. No desktop, `window.storywellDesktop`
 * é exposto pelo preload e os provedores abaixo cumprem os mesmos contratos dos
 * provedores locais do runtime — sem `fetch` direto, tudo passa pelo IPC.
 *
 * @module services/offline/desktop
 */

import type {
	DecisionProvider,
	DecisionRequest,
	DecisionResult,
	TextProvider,
	TextRequest,
	TextResult,
} from './contracts';
import type { StorywellDesktopApi, StorywellDesktopStatus } from '../../types/storywell-desktop';

export function desktopBridge(): StorywellDesktopApi | null {
	if (typeof window === 'undefined') return null;
	return window.storywellDesktop ?? null;
}

export function isOfflineDesktop(): boolean {
	return desktopBridge() !== null;
}

export async function desktopStatus(): Promise<StorywellDesktopStatus | null> {
	return (await desktopBridge()?.status()) ?? null;
}

/** Provedor de decisão via IPC (d1-2B no main). */
export function createDesktopDecisionProvider(): DecisionProvider | null {
	const bridge = desktopBridge();
	if (!bridge) return null;
	return {
		async decide(request: DecisionRequest): Promise<DecisionResult> {
			return (await bridge.decision(request)) as DecisionResult;
		},
	};
}

/** Provedor de texto via IPC (LFM3 no main). */
export function createDesktopTextProvider(): TextProvider | null {
	const bridge = desktopBridge();
	if (!bridge) return null;
	return {
		async generate(request: TextRequest): Promise<TextResult> {
			return (await bridge.text(request)) as TextResult;
		},
	};
}
