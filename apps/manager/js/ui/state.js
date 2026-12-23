// Shared UI state: the world, settings, the worker pool, saving and navigation.
import { userTeam, CFG } from '../career.js';
import { fastMatch } from '../fastsim-core.js';
import { loadSettings, saveSettings, writeSave } from './store.js';
import { modal, download, toast } from './dom.js';

// slot: the manual slot this career saves to; null = none yet, so it only goes to the autosave.
export const state = { W: null, slot: null, settings: loadSettings(), busy: false, stop: false, rerender: () => {}, cleanupView: null };
export const applySettings = () => { CFG.simDetail = state.settings.simDetail; saveSettings(state.settings); };
applySettings();

export const go = hash => { if (location.hash === hash) state.rerender(); else location.hash = hash; };

// ---------- Inbox deep links ----------
export const INBOX_FILTER_DEFAULTS = { cat: 'all', archived: false, actionOnly: false, query: '', sel: null };
/** Reset transient inbox filters/search/selection and target one message. */
export function resetInboxFilters(filters = {}, targetId = null) {
  Object.assign(filters, INBOX_FILTER_DEFAULTS, { sel: targetId ?? null });
  return filters;
}
/** Target a specific inbox message: clear stale filters, select it and mark it read. */
export function applyInboxTarget(targetId, filters, inbox) {
  const msg = (inbox ?? []).find(m => m?.id === targetId) ?? null;
  resetInboxFilters(filters, msg?.id ?? null);
  if (msg && !msg.read) msg.read = true;
  return msg;
}
/** Find the inbox mail that carries a sponsor offer (prefer an unarchived copy). */
export function sponsorOfferMailId(W, offerId) {
  const matches = (W?.inbox ?? []).filter(m => m?.data?.offer === offerId);
  return (matches.find(m => !m.archived) ?? matches[0])?.id ?? null;
}
/** Dashboard sponsor Review target: specific inbox mail or safe Club finance fallback. */
export function sponsorOfferReviewTarget(W, offerId) {
  const targetId = sponsorOfferMailId(W, offerId);
  return targetId == null ? { href: '#/club/finance', targetId: null } : { href: '#/inbox', targetId };
}

// ---------- Worker pool (least-loaded dispatch) ----------
const workers = [];
let seq = 0;
const waiting = new Map(); // id -> { resolve, reject, entry }

function settle(id, data, err) {
  const rec = waiting.get(id);
  if (!rec) return;
  waiting.delete(id);
  rec.entry.inFlight = Math.max(0, rec.entry.inFlight - 1);
  if (err) rec.reject(err instanceof Error ? err : new Error(String(err)));
  else rec.resolve(data);
}

function pool() {
  if (workers.length || typeof Worker === 'undefined') return workers;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  for (let i = 0; i < n; i++) {
    try {
      const w = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
      const entry = { worker: w, inFlight: 0 };
      w.onmessage = ({ data }) => {
        if (!data || data.id == null) return;
        if (data.error) settle(data.id, null, data.error);
        else settle(data.id, data, null);
      };
      w.onerror = e => {
        const msg = e?.message || 'Worker error';
        for (const [id, rec] of [...waiting.entries()]) {
          if (rec.entry === entry) settle(id, null, new Error(msg));
        }
      };
      workers.push(entry);
    } catch { break; }
  }
  return workers;
}

function pickWorker(ws) {
  let best = ws[0];
  for (let i = 1; i < ws.length; i++) {
    if (ws[i].inFlight < best.inFlight) best = ws[i];
  }
  return best;
}

function dispatch(msg) {
  const ws = pool();
  if (!ws.length) return null;
  const entry = pickWorker(ws);
  const id = ++seq;
  entry.inFlight++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, entry });
    try {
      entry.worker.postMessage({ ...msg, id });
    } catch (e) {
      settle(id, null, e);
    }
  });
}

// Fast-engine jobs are cheap: run them inline. Full-engine jobs go to the least-loaded worker.
export function run(payloads) {
  const ws = pool();
  return Promise.all(payloads.map(p => {
    if (p.fast) return Promise.resolve(fastMatch(p.teamA, p.teamB, p.seed, p.opts));
    if (ws.length) return dispatch({ kind: 'match', payload: p }).then(d => d.summary);
    return import('../fastsim.js').then(m => m.runPayload(p));
  }));
}

// Re-simulate a saved or live MatchConfig with unit positions off the main thread.
export function runReplay(config, patchMods = null) {
  const p = dispatch({ kind: 'replay', config, patchMods });
  if (p) return p.then(d => d.events);
  return Promise.all([import('@sim/simulate'), import('../engine-math.ts')]).then(([{ simulate }, { kitPatch }]) => {
    const cfg = config?.kit_patch ? config : { ...config, kit_patch: kitPatch(patchMods ?? {}) };
    return simulate({ ...cfg, debug_pos: true }).events;
  });
}

// Single-pass re-simulation after live coaching pivots: returns both summary and debug_pos events.
export function runResummarize(config, teamA, teamB, patchMods = null) {
  const p = dispatch({ kind: 'resummarize', config, teamA, teamB, patchMods });
  if (p) return p.then(d => ({ summary: d.summary, events: d.events }));
  return Promise.all([import('@sim/simulate'), import('../engine.ts')]).then(([{ simulate }, { kitPatch, summarizeSim }]) => {
    const cfg = config?.kit_patch ? config : { ...config, kit_patch: kitPatch(patchMods ?? {}) };
    const r = simulate({ ...cfg, debug_pos: true });
    return { summary: summarizeSim(r, teamA, teamB, cfg), events: r.events };
  });
}

// ---------- Saving ----------
export async function save(slot = state.slot ?? 'auto', { quiet = true } = {}) {
  if (!state.W) return;
  try {
    await writeSave(slot, state.W, userTeam(state.W));
    if (!quiet) toast('Game saved.');
  } catch (e) {
    saveError(e, slot);
  }
}
export const autosave = () => save('auto');
function saveError(e, slot) {
  modal(`<div class="ch"><h3>Couldn't save</h3></div>
    <div class="mbody"><p>${e.message}</p><p class="dim">Your career is still running in this tab. Try again, download a copy of the save, or keep playing and save later.</p></div>
    <div class="mfoot"><button class="btn btn-ghost" data-close>Keep playing</button><button class="btn btn-secondary" id="dl">Download save</button><button class="btn btn-primary" id="retry">Try again</button></div>`,
  (m, close) => {
    m.querySelector('#dl').onclick = () => download(`lanebreak-${state.W.year}.json`, JSON.stringify(state.W), 'application/json');
    m.querySelector('#retry').onclick = () => { close(); save(slot, { quiet: false }); };
  });
}
