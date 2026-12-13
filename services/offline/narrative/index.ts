/**
 * @fileoverview Superfície pública do diretor narrativo do modo offline.
 *
 * Importe daqui, nunca de `./director` direto: o runtime, o compositor de
 * contexto e os testes compartilham uma única porta de entrada.
 *
 * @module services/offline/narrative
 */

export {
	NARRATIVE_STATE_VERSION,
	createNarrativeState,
	describePlan,
	narrativeStateFromUnknown,
	planTurn,
} from './director';
