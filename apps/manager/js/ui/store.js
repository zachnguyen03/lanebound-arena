// Saves (IndexedDB: 3 slots + autosave, each with a .bak copy; export/import as .json) and global settings.
import { SAVE_VERSION } from '../career.js';
import { migrateV7 } from '../coach.js';
import { migrateV8 } from '../finance.js';
import { migrateV10 } from '../agents.js';
import { renameCardIds } from '../cards.js';
import { migrateMasteryV13 } from '../mastery.js';

export const SLOTS = ['slot1', 'slot2', 'slot3', 'auto'];
export const SLOT_LABEL = { slot1: 'Slot 1', slot2: 'Slot 2', slot3: 'Slot 3', auto: 'Autosave' };
const LEGACY_KEY = 'lanebreak-career'; // v0.3 single save

// ---------- Settings ----------
const SETTINGS_KEY = 'lanebreak-settings';
export const DEFAULT_SETTINGS = {
  speed: 2,
  simDetail: 'top',
  simSpeed: 'normal',
  confirmContinue: false,
  pauseMustRespond: true,
  pauseOffers: true,
  pauseScouting: false,
  pauseInjuries: true,
  pauseEvents: false,
  autosave: 'weekly',
  firstWeek: null, // first-week tasks, see first-week.js
};
export function loadSettings() { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }; } catch { return { ...DEFAULT_SETTINGS }; } }
export function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* settings stay in memory */ } }

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('IndexedDB unavailable'));
    const r = indexedDB.open('lanebreak', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('saves');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('saves', mode), st = t.objectStore('saves'), out = fn(st); t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); }); };

// gzip when the browser supports it (saves are ~5 MB of JSON, ~1 MB compressed).
// Strip transient AI marketPlan scratch state on serialize without mutating live W.
async function pack(W) {
  const json = JSON.stringify(W, (k, v) => (k === 'marketPlan' ? undefined : v));
  if (typeof CompressionStream === 'undefined') return json;
  return new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
async function unpack(data) {
  if (typeof data === 'string') return JSON.parse(data);
  return JSON.parse(await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
const metaOf = (W, club) => ({ v: W.v, career: W.careerId, club: club?.name ?? '—', color: club?.color, year: W.year, day: W.day, savedAt: Date.now() });

export async function writeSave(slot, W, club) {
  W.careerId ??= newCareerId();
  const meta = metaOf(W, club);
  const rec = { meta, data: await pack(W) };
  try {
    const old = await tx('readonly', st => st.get(slot));
    await tx('readwrite', st => {
      if (old) st.put(old, `${slot}.bak`);
      st.put(meta, `meta:${slot}`);
      return st.put(rec, slot);
    });
  } catch (e) { throw new Error(`Could not write the save (${e.message}). Storage may be full or blocked.`); }
}
export async function listSaves() {
  const out = {};
  for (const slot of SLOTS) {
    try {
      const meta = await tx('readonly', st => st.get(`meta:${slot}`));
      if (meta) { out[slot] = meta; continue; }
      // Legacy save written before separate meta keys: read once and opportunistically backfill.
      const r = await tx('readonly', st => st.get(slot));
      if (r?.meta) {
        out[slot] = r.meta;
        tx('readwrite', st => st.put(r.meta, `meta:${slot}`)).catch(() => {});
      }
    } catch { /* none */ }
  }
  return out;
}
// Every career has an id, so an autosave can find the manual slot it came from.
const newCareerId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
/** The manual slot holding the same career as the autosave (the latest one if there are copies), or null if unknown. */
export function homeSlot(saves) {
  const id = saves.auto?.career;
  if (!id) return null;
  return SLOTS.filter(s => s !== 'auto' && saves[s]?.career === id).sort((a, b) => saves[b].savedAt - saves[a].savedAt)[0] ?? null;
}
// Returns { W } or { error } ; tries the .bak copy if the main record is unreadable.
export async function readSave(slot) {
  for (const key of [slot, `${slot}.bak`]) {
    try {
      let r = null;
      try { r = await tx('readonly', st => st.get(key)); } catch { /* idb unavailable */ }
      if (!r) continue;
      const W = migrate(await unpack(r.data));
      if (W) return { W, fromBackup: key !== slot };
      return { error: 'This save is from an older version of Lanebreak and cannot be loaded. Start a new career.' };
    } catch { /* try backup */ }
  }
  return { error: 'Save not found or unreadable.' };
}
export async function deleteSave(slot) {
  try {
    await tx('readwrite', st => {
      st.delete(`${slot}.bak`);
      st.delete(`meta:${slot}`);
      return st.delete(slot);
    });
  } catch { /* ignore */ }
}
// Schema migrations: add `[from]: W => W'` steps as the save format changes.
// v5 and older (pre-real LoL rosters / pre-Lanebound) can't be converted — start a new career.
// v6 -> v7: eight card ids were replaced by gamble cards.
// v7 -> v8: head coach styles; AI plans follow them.
// v8 -> v9: finance overhaul (budgets, fanbase, loans, crisis; existing cash preserved).
// v11 -> v12: players keep one preferred role (role2 dropped).
// v12 -> v13: champion mastery fields; prof capped at ceiling.
const MIGRATIONS = { 6: W => ({ ...renameCardIds(W), v: 7 }), 7: migrateV7, 8: migrateV8, 9: migrateV10, 10: W => ({ ...renameCardIds(W), v: 11 }), 11: W => { for (const p of Object.values(W.players ?? {})) delete p.role2; return { ...W, v: 12 }; }, 12: migrateMasteryV13 };
// Import a downloaded .json save; returns { W } or { error }.
export function importSave(text) {
  try { const W = migrate(JSON.parse(text)); if (!W) return { error: 'That save is too old to load.' }; W.careerId = newCareerId(); return { W }; } catch { return { error: 'Not a Lanebreak save file.' }; }
}
export function migrate(W) {
  if (!W || typeof W.v !== 'number' || W.v < 6) return null;
  while (W.v < SAVE_VERSION) { const m = MIGRATIONS[W.v]; if (!m) return null; W = m(W); }
  return W;
}
export const hasLegacySave = () => { try { return !!localStorage.getItem(LEGACY_KEY); } catch { return false; } };
export const clearLegacySave = () => { try { localStorage.removeItem(LEGACY_KEY); } catch { /* ignore */ } };
