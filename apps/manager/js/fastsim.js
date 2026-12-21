// Full + statistical match runner facade (keeps Node tests and dynamic worker fallbacks working).
// UI main-thread modules that only need fastMatch should import from './fastsim-core.js'.
import { fastMatch } from './fastsim-core.js';
import { runFull } from './engine.ts';

export * from './fastsim-core.js';

// One engine job (see calendar.gameJob): fast or full engine.
export const runPayload = ({ teamA, teamB, seed, fast, opts }) => (fast ? fastMatch(teamA, teamB, seed, opts) : runFull(teamA, teamB, seed, opts));
