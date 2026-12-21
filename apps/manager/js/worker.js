// Background match runner: keeps the UI responsive while the rest of the world plays,
// and runs replay / live-pivot re-simulations off the main thread.
import { simulate } from '@sim/simulate';
import { runPayload } from './fastsim.js';
import { kitPatch, summarizeSim } from './engine.ts';

function hydrateConfig(config, patchMods) {
  if (config?.kit_patch) return config;
  return { ...config, kit_patch: kitPatch(patchMods ?? {}) };
}

self.onmessage = ({ data }) => {
  const { id, kind = 'match' } = data ?? {};
  try {
    if (kind === 'replay') {
      const cfg = hydrateConfig(data.config, data.patchMods);
      const events = simulate({ ...cfg, debug_pos: true }).events;
      self.postMessage({ id, events });
    } else if (kind === 'resummarize') {
      const cfg = hydrateConfig(data.config, data.patchMods);
      const r = simulate({ ...cfg, debug_pos: true });
      const summary = summarizeSim(r, data.teamA, data.teamB, cfg);
      self.postMessage({ id, summary, events: r.events });
    } else {
      self.postMessage({ id, summary: runPayload(data.payload) });
    }
  } catch (err) {
    self.postMessage({ id, error: err?.message ?? String(err) });
  }
};
