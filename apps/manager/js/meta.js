// Patches and the meta: monthly balance patches plus dedicated patches before every international event.
// Each patch diagnoses champions from the previous patch's telemetry (WR, presence, DPM, taken/m, heal/m, KDA, rating)
// against class/role baselines, then applies 4-5 kit-aware adjustments across base stats and Q/W/R skills:
// nerfs (hard/standard), buffs (major/standard), and power-shift adjustments (nerf oppressive axis, compensate another).
// W.patch = { id, year, day, mods: { champ: { hp, atk, q_cd, r_dmg, ... } }, meta: { champ: draft value }, notes }
import { CHAMPS, CHAMP_IDS } from './data.js';
import { newsPatch } from './news.js';
import { teamPlayers } from './world.js';
import { patchNerf } from './mastery.js';
import { trueWinRates } from './draftmeta.js';
import { effectiveChamp, classMeans, shrinkRating } from './engine-math.ts';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 1000) / 1000;

// Power weights per lever (positive = higher value is stronger; negative = cooldowns where lower is stronger).
// Legacy { hp, atk, cd } preserves exact prior calibration: metaValue = (hp + atk - cd*0.6)*0.5, modPower = hp + atk - cd.
export const LEVER_META = {
  hp:       { w:  1.00, fw:  1.00, cap: 0.25, axis: 'defense', short: 'HP' },
  atk:      { w:  1.00, fw:  1.00, cap: 0.25, axis: 'offense', short: 'ATK' },
  pow:      { w:  0.85, fw:  0.85, cap: 0.25, axis: 'offense', short: 'POW' },
  as:       { w:  0.90, fw:  0.90, cap: 0.20, axis: 'offense', short: 'AS' },
  pres:     { w:  0.45, fw:  0.45, cap: 0.25, axis: 'defense', short: 'ARM' },
  mres:     { w:  0.40, fw:  0.40, cap: 0.25, axis: 'defense', short: 'MR' },
  ms:       { w:  1.20, fw:  1.20, cap: 0.10, axis: 'defense', short: 'MS' },
  cd:       { w: -0.60, fw: -1.00, cap: 0.25, axis: 'utility', short: 'CD', inv: true },
  q_cd:     { w: -0.35, fw: -0.45, cap: 0.25, axis: 'utility', short: 'Q CD', inv: true },
  w_cd:     { w: -0.35, fw: -0.45, cap: 0.25, axis: 'utility', short: 'W CD', inv: true },
  r_cd:     { w: -0.30, fw: -0.40, cap: 0.25, axis: 'utility', short: 'R CD', inv: true },
  q_dmg:    { w:  0.45, fw:  0.50, cap: 0.25, axis: 'offense', short: 'Q DMG' },
  w_dmg:    { w:  0.40, fw:  0.45, cap: 0.25, axis: 'offense', short: 'W DMG' },
  r_dmg:    { w:  0.45, fw:  0.55, cap: 0.25, axis: 'offense', short: 'R DMG' },
  q_heal:   { w:  0.45, fw:  0.50, cap: 0.25, axis: 'utility', short: 'Q Heal' },
  w_heal:   { w:  0.45, fw:  0.50, cap: 0.25, axis: 'utility', short: 'W Heal' },
  r_heal:   { w:  0.50, fw:  0.55, cap: 0.25, axis: 'utility', short: 'R Heal' },
  q_shield: { w:  0.40, fw:  0.45, cap: 0.25, axis: 'defense', short: 'Q Shld' },
  w_shield: { w:  0.45, fw:  0.50, cap: 0.25, axis: 'defense', short: 'W Shld' },
  r_shield: { w:  0.45, fw:  0.50, cap: 0.25, axis: 'defense', short: 'R Shld' },
  q_cc:     { w:  0.35, fw:  0.40, cap: 0.25, axis: 'utility', short: 'Q CC' },
  w_cc:     { w:  0.40, fw:  0.45, cap: 0.25, axis: 'utility', short: 'W CC' },
  r_cc:     { w:  0.45, fw:  0.50, cap: 0.25, axis: 'utility', short: 'R CC' },
  q_dr:     { w:  0.35, fw:  0.40, cap: 0.25, axis: 'defense', short: 'Q Ward' },
  w_dr:     { w:  0.40, fw:  0.45, cap: 0.25, axis: 'defense', short: 'W Ward' },
  r_dr:     { w:  0.45, fw:  0.50, cap: 0.25, axis: 'defense', short: 'R DR' },
};

// Draft value of a champion's patch state: + for stronger, - for weaker.
export function metaValue(m) {
  if (!m) return 0;
  let sum = 0;
  for (const [k, v] of Object.entries(m)) {
    if (!v) continue;
    const meta = LEVER_META[k];
    if (meta) sum += v * meta.w;
  }
  return r2(sum * 0.5);
}

// Fastsim net patch power for one champion (matches legacy hp + atk - cd scale).
export function modPower(m) {
  if (!m) return 0;
  let sum = 0;
  for (const [k, v] of Object.entries(m)) {
    if (!v) continue;
    const meta = LEVER_META[k];
    if (meta) sum += v * meta.fw;
  }
  return sum;
}

// Compact summary of active cumulative mods for tables / draft panels.
export function formatModSummary(m, max = 3) {
  if (!m) return [];
  return Object.entries(m)
    .filter(([k, v]) => v && LEVER_META[k])
    .sort((a, b) => Math.abs(b[1] * LEVER_META[b[0]].w) - Math.abs(a[1] * LEVER_META[a[0]].w))
    .slice(0, max)
    .map(([k, v]) => {
      const lm = LEVER_META[k];
      const good = lm.inv ? v < 0 : v > 0;
      return { key: k, label: lm.short, pct: Math.round(v * 100), good };
    });
}

// Class-weighted axis affinities (also kept exported for compatibility).
export const CLASS_STAT_WEIGHTS = {
  Marksman:  { offense: 0.65, utility: 0.20, defense: 0.15 },
  Assassin:  { offense: 0.60, utility: 0.30, defense: 0.10 },
  Mage:      { offense: 0.50, utility: 0.40, defense: 0.10 },
  Fighter:   { offense: 0.45, defense: 0.35, utility: 0.20 },
  Tank:      { defense: 0.55, utility: 0.35, offense: 0.10 },
  Enchanter: { utility: 0.65, defense: 0.25, offense: 0.10 },
};

// Inspect a champion's resolved kit and return every valid lever it actually owns.
function validLeversFor(id, eff) {
  const cls = CHAMPS[id]?.cls ?? 'Fighter';
  const levers = [];
  const add = (key, axis, w) => levers.push({ key, axis, w });

  // Base stats
  add('hp', 'defense', cls === 'Tank' ? 1.5 : cls === 'Fighter' ? 1.2 : 0.9);
  add('atk', 'offense', cls === 'Marksman' ? 1.7 : cls === 'Assassin' ? 1.3 : cls === 'Fighter' ? 1.2 : 0.45);
  const usesPow = eff.l1.pow >= 30 || ['Q', 'W', 'R'].some(s => (eff[s].damage && eff[s].damage !== 'none' && eff[s].damage.pow) || eff[s].heal?.pow || eff[s].shield?.pow);
  if (usesPow) add('pow', 'offense', cls === 'Mage' ? 1.5 : cls === 'Enchanter' ? 1.2 : 0.8);
  if (cls === 'Marksman' || cls === 'Fighter' || cls === 'Assassin') {
    add('as', 'offense', cls === 'Marksman' ? 1.5 : 0.8);
  }
  add('pres', 'defense', cls === 'Tank' ? 1.3 : cls === 'Fighter' ? 1.0 : 0.6);
  add('mres', 'defense', cls === 'Tank' ? 1.2 : cls === 'Fighter' ? 0.9 : 0.55);
  add('ms', 'defense', 0.45);

  // Per-skill levers
  for (const s of ['Q', 'W', 'R']) {
    const k = s.toLowerCase();
    const ab = eff[s];
    const isUlt = s === 'R';
    add(`${k}_cd`, cls === 'Marksman' || cls === 'Assassin' || cls === 'Mage' ? 'offense' : 'utility', isUlt ? 1.2 : 1.1);
    if (ab.damage && ab.damage !== 'none') {
      add(`${k}_dmg`, 'offense', isUlt ? 1.35 : 1.2);
    }
    if (ab.heal) {
      add(`${k}_heal`, 'utility', cls === 'Enchanter' ? 1.6 : 1.1);
    }
    if (ab.shield) {
      add(`${k}_shield`, cls === 'Enchanter' ? 'utility' : 'defense', cls === 'Enchanter' || cls === 'Tank' ? 1.4 : 1.0);
    }
    if (ab.cc?.length || ab.slow) {
      add(`${k}_cc`, 'utility', cls === 'Tank' || cls === 'Mage' || cls === 'Enchanter' ? 1.25 : 0.85);
    }
    if (ab.self_dr || ab.ally_dr || ab.spellward_s) {
      add(`${k}_dr`, ab.ally_dr || ab.spellward_s ? 'utility' : 'defense', 1.25);
    }
  }
  return levers;
}

// Read a human-readable label and formatted value for a lever on a resolved champion state.
function readLeverDisplay(lever, eff) {
  const fmtDmg = d => {
    const parts = [];
    if (d.atk) parts.push(`${d.atk.toFixed(2)} ATK`);
    if (d.pow) parts.push(`${d.pow.toFixed(2)} POW`);
    if (d.target_max_hp) parts.push(`${Math.round(d.target_max_hp * 100)}% max HP`);
    return parts.length ? `${Math.round(d.base)} (+${parts.join(' + ')})` : `${Math.round(d.base)}`;
  };
  switch (lever) {
    case 'hp':   return { label: 'Base HP', val: `${Math.round(eff.l1.hp)}` };
    case 'atk':  return { label: 'Base Attack', val: `${Math.round(eff.l1.atk)}` };
    case 'pow':  return { label: 'Base Power', val: `${Math.round(eff.l1.pow)}` };
    case 'as':   return { label: 'Attack Speed', val: `${eff.l1.as.toFixed(2)}/s` };
    case 'pres': return { label: 'Armor', val: `${Math.round(eff.l1.pres)}` };
    case 'mres': return { label: 'Magic Resist', val: `${Math.round(eff.l1.mres)}` };
    case 'ms':   return { label: 'Move Speed', val: `${eff.l1.ms.toFixed(2)}` };
  }
  const [sk, kind] = lever.split('_');
  const S = sk.toUpperCase();
  const ab = eff[S];
  const tag = `${S} (${ab.name})`;
  if (kind === 'cd') return { label: `${tag} cooldown`, val: `${ab.CD_s.toFixed(1)}s` };
  if (kind === 'dmg') return { label: `${tag} damage`, val: fmtDmg(ab.damage) };
  if (kind === 'heal') return { label: `${tag} heal`, val: `${Math.round(ab.heal.base)} (+${ab.heal.pow.toFixed(2)} POW)` };
  if (kind === 'shield') {
    const extra = ab.shield.max_hp ? ` + ${Math.round(ab.shield.max_hp * 100)}% HP` : ab.shield.pow ? ` (+${ab.shield.pow.toFixed(2)} POW)` : '';
    return { label: `${tag} shield`, val: `${Math.round(ab.shield.base)}${extra}` };
  }
  if (kind === 'cc') {
    if (ab.cc?.length) return { label: `${tag} ${ab.cc[0].kind} duration`, val: `${ab.cc[0].duration_s.toFixed(2)}s` };
    return { label: `${tag} slow`, val: `${Math.round(ab.slow.pct * 100)}%` };
  }
  if (kind === 'dr') {
    if (ab.spellward_s) return { label: `${tag} spellward`, val: `${ab.spellward_s.toFixed(1)}s` };
    if (ab.ally_dr) return { label: `${tag} ally DR`, val: `${Math.round(ab.ally_dr.pct * 100)}%` };
    return { label: `${tag} damage reduction`, val: `${Math.round(ab.self_dr.pct * 100)}%` };
  }
  return { label: lever, val: '' };
}

// Pick `count` targets from an ordered champion list with at most `maxPerRole` from the same primary role.
function pickTargets(ordered, count, exclude, maxPerRole = 2) {
  const chosen = [];
  const roleCount = {};
  for (const id of ordered) {
    if (chosen.length >= count) break;
    if (exclude.has(id)) continue;
    const role = CHAMPS[id]?.roles?.[0] ?? 'Flex';
    if ((roleCount[role] ?? 0) >= maxPerRole) continue;
    chosen.push(id);
    exclude.add(id);
    roleCount[role] = (roleCount[role] ?? 0) + 1;
  }
  if (chosen.length < count) {
    for (const id of ordered) {
      if (chosen.length >= count) break;
      if (exclude.has(id)) continue;
      chosen.push(id);
      exclude.add(id);
    }
  }
  return chosen;
}

// Champion performance on a patch across all recorded league, playoff, promo, international, and World Cup games
// (all tiers & regions, including Challenger and Amateur): pick%, ban%, presence, win rate, and per-minute telemetry.
const emptyPatchCounters = () => Object.fromEntries(CHAMP_IDS.map(id => [id, {
  picks: 0, bans: 0, wins: 0,
  gp: 0, mins: 0, k: 0, d: 0, a: 0, obj: 0, dmg: 0, taken: 0, heal: 0, ratingSum: 0,
}]));

function accumulateGame(s, g) {
  g.picks.forEach((side, i) => side.forEach(id => {
    if (!s[id]) return;
    s[id].picks++;
    if ((i ? g.red : g.blue) === g.winner) s[id].wins++;
  }));
  g.bans.flat().forEach(id => s[id] && s[id].bans++);
  if (Array.isArray(g.pl)) {
    const mins = Math.max(1, (g.dur || 180) / 60);
    for (const row of g.pl) {
      const [, id, k, d, a, obj, dmg, rating, taken, heal] = row;
      const x = s[id];
      if (!x) continue;
      x.gp++;
      x.mins += mins;
      x.k += k || 0;
      x.d += d || 0;
      x.a += a || 0;
      x.obj += obj || 0;
      x.dmg += dmg || 0;
      x.taken += taken || 0;
      x.heal += heal || 0;
      x.ratingSum += rating || 0;
    }
  }
}

function finalizePatchStats(s, n) {
  return {
    n,
    rows: Object.fromEntries(Object.entries(s).map(([id, x]) => {
      const m = x.mins || 1;
      return [id, {
        picks: x.picks, bans: x.bans, wins: x.wins,
        pickRate: n ? x.picks / n : 0,
        banRate: n ? x.bans / n : 0,
        presence: n ? (x.picks + x.bans) / n : 0,
        win: x.picks ? x.wins / x.picks : 0.5,
        gp: x.gp,
        kpm: x.gp ? x.k / m : 0,
        dpm: x.gp ? x.d / m : 0,
        apm: x.gp ? x.a / m : 0,
        dmgPm: x.gp ? x.dmg / m : 0,
        takenPm: x.gp ? x.taken / m : 0,
        healPm: x.gp ? x.heal / m : 0,
        objPm: x.gp ? x.obj / m : 0,
        avgRating: x.gp ? shrinkRating(x.ratingSum / x.gp, x.gp) : 6.0,
      }];
    })),
  };
}

function statsFromGames(games) {
  const s = emptyPatchCounters();
  for (const g of games) accumulateGame(s, g);
  return finalizePatchStats(s, games.length);
}

function snapshotPatchStats(W, pt) {
  const games = (W.games ?? []).filter(g => g.pt === pt);
  const byArena = {};
  for (const g of games) {
    const a = g.arena ?? 'sanctum';
    (byArena[a] ??= []).push(g);
  }
  const all = statsFromGames(games);
  const arenas = Object.fromEntries(Object.entries(byArena).map(([a, gs]) => [a, statsFromGames(gs)]));
  return { available: games.length > 0, n: all.n, rows: all.rows, arenas };
}

export function patchStats(W, pt = W.patch?.id, opts = {}) {
  const arena = typeof opts === 'string' ? opts : opts?.arena;
  const games = (W.games ?? []).filter(g => g.pt === pt && (!arena || (g.arena ?? 'sanctum') === arena));
  return statsFromGames(games);
}

// ---------------- Patch history archive ----------------
// Keep six months of per-patch analytics across year rollovers (raw games are pruned for save size).
export const PATCH_RETENTION_DAYS = 183;
const clonePatchData = v => JSON.parse(JSON.stringify(v ?? null));
const patchEpoch = p => {
  const y = p?.year, d = p?.day;
  if (!Number.isFinite(y) || !Number.isFinite(d)) return null;
  return Math.round(Date.UTC(y, 0, 1) / 86400000) + d;
};
const nowEpoch = W => Math.round(Date.UTC(W.year ?? 0, 0, 1) / 86400000) + (W.day ?? 0);

/** Freeze the outgoing patch's analytics, modifiers and notes before it is replaced. */
export function archivePatch(W, patch = W.patch) {
  if (!W || !patch?.id) return null;
  W.patchArchive ??= {};
  if (W.patchArchive[patch.id]) return W.patchArchive[patch.id];
  const entry = {
    id: patch.id,
    year: patch.year ?? W.year,
    day: patch.day ?? W.day,
    mods: clonePatchData(patch.mods ?? {}),
    meta: clonePatchData(patch.meta ?? {}),
    notes: clonePatchData(patch.notes ?? []),
    stats: snapshotPatchStats(W, patch.id),
  };
  W.patchArchive[patch.id] = entry;
  return entry;
}

/** Backfill archives for legacy saves from any games still present; missing history stays unavailable. */
export function ensurePatchArchive(W) {
  if (!W) return {};
  W.patchArchive ??= {};
  W.patches ??= [];
  for (const p of W.patches) {
    if (!p?.id || W.patchArchive[p.id]) continue;
    if (p.id === W.patch?.id) continue; // the live patch is always computed from games
    const stats = snapshotPatchStats(W, p.id);
    W.patchArchive[p.id] = {
      id: p.id,
      year: p.year ?? W.year,
      day: p.day ?? W.day,
      mods: null,
      meta: null,
      notes: clonePatchData(p.notes ?? []),
      stats,
    };
  }
  return W.patchArchive;
}

/** Prune patch history older than six months (calendar-based), always keeping the live patch. */
export function prunePatchArchive(W) {
  if (!W) return;
  const cutoff = nowEpoch(W) - PATCH_RETENTION_DAYS;
  const keep = p => p?.id === W.patch?.id || (patchEpoch(p) != null && patchEpoch(p) >= cutoff);
  if (W.patchArchive) for (const [id, p] of Object.entries(W.patchArchive)) if (!keep({ ...p, id })) delete W.patchArchive[id];
  if (W.patches) W.patches = W.patches.filter(keep);
}

/** Unified dataset for a patch: live stats/modifiers for the current patch, archived snapshot otherwise. */
export function patchDataset(W, patchId = W.patch?.id, opts = {}) {
  const arena = typeof opts === 'string' ? opts : opts?.arena;
  if (patchId === W.patch?.id) {
    const st = patchStats(W, patchId, arena ? { arena } : {});
    return {
      id: patchId, current: true, archived: false, available: true,
      ...st, mods: W.patch?.mods ?? null, meta: W.patch?.meta ?? null, notes: W.patch?.notes ?? [],
    };
  }
  ensurePatchArchive(W);
  const a = W.patchArchive?.[patchId];
  const empty = finalizePatchStats(emptyPatchCounters(), 0);
  if (!a) return { id: patchId, current: false, archived: true, available: false, ...empty, mods: null, meta: null, notes: [] };
  const st = arena ? (a.stats?.arenas?.[arena] ?? empty) : a.stats;
  return {
    id: patchId, current: false, archived: true, available: !!a.stats?.available,
    n: st?.n ?? 0, rows: st?.rows ?? empty.rows,
    mods: a.mods ?? null, meta: a.meta ?? null, notes: a.notes ?? [],
  };
}

// Diagnose which axis (offense / defense / utility) is most over- or under-performing vs class baseline.
function diagnoseChamp(id, row) {
  const role = CHAMPS[id]?.roles?.[0] ?? 'Mid';
  const base = classMeans(role, id);
  if (!row || row.gp < 4) {
    return { offense: 0, defense: 0, utility: 0, hasData: false, dmgPct: 0, takenPct: 0, healPct: 0 };
  }
  const rel = (v, b) => (b > 1e-3 ? clamp((v - b) / b, -0.6, 0.6) : 0);
  const dmgPct = rel(row.dmgPm, base.dmg);
  const kPct = rel(row.kpm, base.k);
  const dPct = rel(row.dpm, base.d);
  const takenPct = row.takenPm > 0 ? rel(row.takenPm, base.taken) : 0;
  const healPct = base.heal >= 40 && row.healPm > 0 ? rel(row.healPm, base.heal) : 0;
  const aPct = rel(row.apm, base.a);
  const objPct = rel(row.objPm, base.obj);

  const offense = dmgPct * 0.65 + kPct * 0.35;
  const defense = takenPct * 0.45 - dPct * 0.55; // absorbing damage while dying less = too durable
  const utility = base.heal >= 40 ? healPct * 0.55 + aPct * 0.30 + objPct * 0.15 : aPct * 0.65 + objPct * 0.35;
  return { offense, defense, utility, hasData: true, dmgPct, takenPct, healPct, dPct };
}

// Weighted random selection without replacement from candidate levers.
function weightedPickLevers(candidates, count, rng) {
  const pool = candidates.map(c => ({ ...c }));
  const picked = [];
  while (picked.length < count && pool.length) {
    const total = pool.reduce((n, c) => n + Math.max(0.05, c.score), 0);
    let roll = rng() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      roll -= Math.max(0.05, pool[i].score);
      if (roll <= 0) { idx = i; break; }
    }
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

// Build a short Riot/Valve-style developer context line explaining why this champion was touched.
function buildContext(kind, severity, row, diag, topAxis, prevPatchId) {
  const stats = [];
  if (row && row.picks >= 4) stats.push(`${Math.round(row.win * 100)}% WR`);
  if (row && row.presence >= 0.05) stats.push(`${Math.round(row.presence * 100)}% P/B`);
  if (diag.hasData && Math.abs(diag.dmgPct) >= 0.08) stats.push(`${diag.dmgPct > 0 ? '+' : ''}${Math.round(diag.dmgPct * 100)}% DPM`);
  else if (diag.hasData && Math.abs(diag.healPct) >= 0.10) stats.push(`${diag.healPct > 0 ? '+' : ''}${Math.round(diag.healPct * 100)}% heal/m`);
  else if (diag.hasData && Math.abs(diag.dPct) >= 0.12) stats.push(`${diag.dPct > 0 ? '+' : ''}${Math.round(diag.dPct * 100)}% deaths/m`);
  const statPrefix = stats.length ? `${stats.join(' · ')} on ${prevPatchId ?? 'prior patch'} — ` : '';

  const axisPhrase = {
    offense: kind === 'nerf' ? 'pulling back damage output and burst' : kind === 'buff' ? 'sharpening damage and scaling' : 'trimming peak damage while shoring up survivability',
    defense: kind === 'nerf' ? 'trimming durability and survivability' : kind === 'buff' ? 'reinforcing frontline durability' : 'reducing unkillable tankiness in exchange for active impact',
    utility: kind === 'nerf' ? 'increasing cooldown windows and trimming utility' : kind === 'buff' ? 'improving spell uptime and utility' : 'opening wider cooldown windows while adding combat punch',
  }[topAxis] ?? 'rebalancing kit numbers';

  if (kind === 'nerf' && severity === 'hard') return `${statPrefix}dominant outlier; ${axisPhrase}.`;
  if (kind === 'buff' && severity === 'major') return `${statPrefix}struggling to find footing; ${axisPhrase}.`;
  if (kind === 'adjust') return `${statPrefix}power shift: ${axisPhrase}.`;
  return `${statPrefix}${axisPhrase}.`;
}

// Power score used to pick patch targets: presence, win rate (with enough picks), and a small rating nudge.
const power = x => x.presence + (x.picks >= 8 ? (x.win - 0.5) * 2 : 0) + (x.gp >= 8 ? (x.avgRating - 6) * 0.08 : 0);

// Adjustment score: high presence near 50% WR OR large single-axis stat skew.
function adjustScore(id, row, diag) {
  const wrNearEven = row.picks >= 6 ? Math.max(0, 1 - Math.abs(row.win - 0.5) * 8) : 0.5;
  const skew = diag.hasData ? Math.max(Math.abs(diag.offense), Math.abs(diag.defense), Math.abs(diag.utility)) : 0;
  return row.presence * 0.8 * wrNearEven + skew * 1.2;
}

export function newPatch(W, rng = Math.random) {
  const prev = W.patch, n = prev?.year === W.year ? +prev.id.split('.')[1] + 1 : 1;
  ensurePatchArchive(W);
  if (prev) archivePatch(W, prev);
  const prevMods = JSON.parse(JSON.stringify(prev?.mods ?? {}));
  const mods = JSON.parse(JSON.stringify(prevMods));
  const { n: games, rows } = patchStats(W, prev?.id);
  const ranked = CHAMP_IDS.slice().sort((a, b) => (games ? power(rows[b]) - power(rows[a]) : rng() - 0.5));

  // 8-10 champions total: 3-4 nerfs, 3-4 buffs, 2 power-shift adjustments.
  const nNerf = 3 + Math.floor(rng() * 2); // 3-4
  const nBuff = 3 + Math.floor(rng() * 2); // 3-4
  const nAdj = 2;                          // 2 power shifts (total 8-10)
  const used = new Set();
  const nerfIds = pickTargets(ranked, nNerf, used, 2);
  const buffIds = pickTargets(ranked.slice().reverse(), nBuff, used, 2);

  const diags = Object.fromEntries(CHAMP_IDS.map(id => [id, diagnoseChamp(id, rows[id])]));
  const adjRanked = CHAMP_IDS.filter(id => !used.has(id))
    .sort((a, b) => (games ? adjustScore(b, rows[b], diags[b]) - adjustScore(a, rows[a], diags[a]) : rng() - 0.5));
  const adjIds = pickTargets(adjRanked, nAdj, used, 2);

  const touchedLevers = new Set(); // `${id}:${lever}`
  const notes = [];

  const applyChampPatch = (id, kind) => {
    const row = rows[id];
    const diag = diags[id];
    const cls = CHAMPS[id]?.cls ?? 'Fighter';
    const classAff = CLASS_STAT_WEIGHTS[cls] ?? { offense: 0.34, defense: 0.33, utility: 0.33 };
    const m = mods[id] ??= {};
    const effBefore = effectiveChamp(id, { [id]: prevMods[id] ?? {} });
    const levers = validLeversFor(id, effBefore);

    // Determine severity and step sizes from previous patch performance.
    let severity = 'standard';
    if (kind === 'nerf' && row && ((row.picks >= 6 && row.win >= 0.58) || (row.presence >= 0.65 && (row.picks < 6 || row.win >= 0.50)))) severity = 'hard';
    if (kind === 'buff' && row && ((row.picks >= 6 && row.win <= 0.42) || (games >= 12 && row.presence <= 0.08))) severity = 'major';
    if (kind === 'adjust') severity = 'shift';

    const axes = ['offense', 'defense', 'utility'];
    const sortedAxes = axes.slice().sort((a, b) => diag[b] - diag[a]);
    const topAxis = kind === 'buff'
      ? (diag.hasData ? sortedAxes[2] : axes.slice().sort((a, b) => classAff[b] - classAff[a])[0])
      : (diag.hasData ? sortedAxes[0] : axes.slice().sort((a, b) => classAff[b] - classAff[a])[0]);
    const weakAxis = diag.hasData ? sortedAxes[2] : axes.find(a => a !== topAxis) ?? 'defense';

    const numLevers = severity === 'hard' || severity === 'major' ? 5 : 4 + (rng() < 0.5 ? 1 : 0); // 4-5 changes per champion
    const stepRange = severity === 'hard' || severity === 'major' ? [0.06, 0.11] : [0.04, 0.08];

    // Assign per-lever directions: all -1 for nerf, all +1 for buff, mixed (2-3 nerf + 2 buff) for adjust.
    let plan = [];
    if (kind === 'adjust') {
      const nerfCount = numLevers === 5 ? 3 : 2;
      const buffCount = numLevers - nerfCount;
      const nerfCands = levers.map(l => ({
        ...l,
        score: l.w * (l.axis === topAxis ? 2.2 : 0.7) * (classAff[l.axis] + 0.3),
      }));
      const pickedNerfs = weightedPickLevers(nerfCands, nerfCount, rng);
      const pickedSet = new Set(pickedNerfs.map(l => l.key));
      const buffCands = levers.filter(l => !pickedSet.has(l.key)).map(l => ({
        ...l,
        score: l.w * (l.axis === weakAxis ? 2.2 : l.axis !== topAxis ? 1.3 : 0.4) * (classAff[l.axis] + 0.3),
      }));
      const pickedBuffs = weightedPickLevers(buffCands, buffCount, rng);
      plan = [...pickedNerfs.map(l => ({ ...l, dir: -1 })), ...pickedBuffs.map(l => ({ ...l, dir: 1 }))];
    } else {
      const dir = kind === 'nerf' ? -1 : 1;
      const cands = levers.map(l => {
        const lm = LEVER_META[l.key];
        const cur = m[l.key] ?? 0;
        const sign = lm.inv ? -dir : dir;
        const headroom = sign > 0 ? (lm.cap - cur) : (lm.cap + cur);
        const capFactor = headroom > 0.04 ? 1 : 0.2;
        const axisBoost = l.axis === topAxis ? 1.9 : 0.85;
        return { ...l, dir, score: l.w * axisBoost * (classAff[l.axis] + 0.25) * capFactor };
      });
      plan = weightedPickLevers(cands, numLevers, rng);
    }

    const changes = [];
    const beforeMeta = metaValue(prevMods[id]);
    for (const item of plan) {
      const lm = LEVER_META[item.key];
      const baseStep = stepRange[0] + rng() * (stepRange[1] - stepRange[0]);
      // Move speed uses smaller steps so it doesn't distort map tempo wildly.
      const scaled = item.key === 'ms' ? baseStep * 0.5 : baseStep;
      const sign = lm.inv ? -item.dir : item.dir;
      const beforeVal = m[item.key] ?? 0;
      let nextVal = r2(clamp(beforeVal + sign * scaled, -lm.cap, lm.cap));
      if (Math.abs(nextVal - beforeVal) < 0.005) continue;

      const tmpBefore = effectiveChamp(id, { [id]: m });
      const dispBefore = readLeverDisplay(item.key, tmpBefore);
      m[item.key] = nextVal;
      let tmpAfter = effectiveChamp(id, { [id]: m });
      let dispAfter = readLeverDisplay(item.key, tmpAfter);

      // Ensure displayed before -> after actually differs (avoid rounding no-ops like 24 -> 24).
      if (dispBefore.val === dispAfter.val) {
        const bumped = r2(clamp(beforeVal + sign * Math.max(scaled * 1.8, 0.08), -lm.cap, lm.cap));
        m[item.key] = bumped;
        tmpAfter = effectiveChamp(id, { [id]: m });
        dispAfter = readLeverDisplay(item.key, tmpAfter);
        if (dispBefore.val === dispAfter.val) {
          if (beforeVal === 0) delete m[item.key];
          else m[item.key] = beforeVal;
          continue;
        }
        nextVal = bumped;
      }

      touchedLevers.add(`${id}:${item.key}`);
      changes.push({
        lever: item.key,
        dir: item.dir,
        label: dispBefore.label,
        before: dispBefore.val,
        after: dispAfter.val,
        text: `${dispBefore.label}: ${dispBefore.val} → ${dispAfter.val}`,
      });
    }

    if (!changes.length) return;
    const afterMeta = metaValue(m);
    const dir = kind === 'nerf' ? -1 : kind === 'buff' ? 1 : 0;
    const pct = Math.max(1, Math.round(Math.abs(afterMeta - beforeMeta) * 100));
    const reason = buildContext(kind, severity, row, diag, topAxis, prev?.id);
    const summaryText = `${CHAMPS[id].name}: ${changes.map(c => c.text).join('; ')}`;
    notes.push({ id, kind, severity, dir, pct, reason, changes, text: summaryText });
  };

  nerfIds.forEach(id => applyChampPatch(id, 'nerf'));
  buffIds.forEach(id => applyChampPatch(id, 'buff'));
  adjIds.forEach(id => applyChampPatch(id, 'adjust'));

  // Old untouched changes drift back 30% each patch so the meta keeps evolving instead of stacking forever.
  for (const [id, m] of Object.entries(mods)) {
    for (const st of Object.keys(m)) {
      if (!touchedLevers.has(`${id}:${st}`)) m[st] = r2(m[st] * 0.7);
      if (Math.abs(m[st]) < 0.01) delete m[st];
    }
    if (!Object.keys(m).length) delete mods[id];
  }

  const id = `${W.year % 100}.${n}`;
  const prior = trueWinRates(W); // outgoing patch's picture, so staff carry knowledge across the games prune
  W.patch = {
    id, year: W.year, day: W.day, prior, priorMeta: W.patch?.meta, mods,
    meta: Object.fromEntries(Object.entries(mods).map(([c, m]) => [c, metaValue(m)])),
    notes,
  };
  (W.patches ??= []).push({ id, year: W.year, day: W.day, notes });
  prunePatchArchive(W);
  const reactions = patchDay(W);
  if (W.userTeamId) newsPatch(W, W.patch, reactions);
  return W.patch;
}

// P12: Patch day is an event, not a silent dice roll. Every club's players react to the
// changes touching their comfort pool (nerfs sting, small buffs lift; power shifts are neutral),
// and the whole league spends a few weeks adapting its drafts — faster where the staff is sharper.
export function patchDay(W) {
  const notes = W.patch?.notes ?? [];
  const nerfs = notes.filter(n => n.dir < 0).map(n => n.id);
  const buffs = notes.filter(n => n.dir > 0).map(n => n.id);
  if (!nerfs.length && !buffs.length) return null;
  let userLine = null;
  for (const t of W.teams ?? []) {
    const staffRating = t.staff?.head?.rating ?? t.staff?.strategy?.rating ?? 6;
    t.patchFocus = 2 + (staffRating >= 12 ? 2 : staffRating >= 7 ? 1 : 0);
    for (const p of teamPlayers(W, t)) {
      const comfort = comfortPool(p);
      const d = Math.max(-4, Math.min(2,
        nerfs.reduce((n, id) => n + (comfort.includes(id) ? -2 : 0), 0) +
        buffs.reduce((n, id) => n + (comfort.includes(id) ? 1 : 0), 0)));
      if (!d) continue;
      p.morale = Math.max(20, Math.min(100, (typeof p.morale === 'number' ? p.morale : 60) + d));
      if (t.id === W.userTeamId) (userLine ??= []).push(`${p.name} ${d > 0 ? '+' : ''}${d}`);
    }
  }
  // Nerfs hit mastery after the comfort-pool morale reaction above (which reads pre-nerf comfort).
  const uniqueNerfs = [...new Set(nerfs)];
  for (const p of Object.values(W.players ?? {})) if (!p.retired) for (const id of uniqueNerfs) patchNerf(p, id);
  return userLine;
}

/** Weekly: the league's patch adaptation window closes (draft noise returns to normal). */
export function patchWeekly(W) {
  for (const t of W.teams ?? []) if ((t.patchFocus ?? 0) > 0) t.patchFocus--;
}

// Tier list for a patch (default current): S/A/B/C by presence and win rate, with the patch change.
export function tierList(W, opts = {}) {
  const arena = typeof opts === 'string' ? opts : opts?.arena;
  const patchId = typeof opts === 'object' && opts?.patchId ? opts.patchId : W.patch?.id;
  const data = patchDataset(W, patchId, arena ? { arena } : {});
  const { n, rows } = data;
  const mods = data.mods ?? {}, meta = data.meta ?? {};
  return CHAMP_IDS.map(id => {
    const x = rows[id], sc = n ? power(x) : metaValue(mods[id]) * 4;
    return { id, ...x, games: n, score: sc, mod: mods[id] ?? null, meta: meta[id] ?? 0 };
  }).sort((a, b) => b.score - a.score).map((r, i, all) => ({ ...r, tier: i < all.length * 0.15 ? 'S' : i < all.length * 0.4 ? 'A' : i < all.length * 0.75 ? 'B' : 'C' }));
}

// Players: comfort pool (A or S mastery) and meta fit (mastery on buffed champions of their role).
export const comfortPool = p => CHAMP_IDS.filter(id => (p.prof[id] ?? 0) >= 0.98);
export function metaFit(W, p) {
  const buffed = Object.entries(W.patch?.meta ?? {}).filter(([id, v]) => v > 0.01 && CHAMPS[id].roles.includes(p.role)).map(([id]) => id);
  return buffed.length ? buffed.reduce((n, id) => n + ((p.prof[id] ?? 0.7) - 0.85), 0) / buffed.length : 0;
}
