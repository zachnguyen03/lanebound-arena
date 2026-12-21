// Champion mastery model (spec: docs/superpowers/specs/2026-12-15-champion-mastery-design.md).
// Every function tolerates missing prof/conf/peak/lastPlayed/adaptability.
import { CHAMPS, overall, clamp } from './data.js';

export const MASTERY_CFG = {
  ceilBase: 0.90, ceilSlope: 0.0075, ceilMin: 0.90, ceilMax: 1.15,
  grindRate: 0.012, styleFit: 1.15, styleMiss: 0.9, offRole: 0.6, otherCost: 0,
  defaultProf: 0.7, defaultAdapt: 10,
  decayDays: 21, decayStep: 0.015, overflowMult: 3, poolBase: 3, poolPerAdapt: 5, poolTier: 0.98,
  floorMin: 0.80, floorMax: 0.90, floorDrop: 0.15,
  confWin: 0.02, confLoss: -0.015, confStakes: 0.4, confCap: 0.06, confFade: 0.9,
  nerfBase: 0.20, nerfSpread: 0.12, nerfConf: -0.02,
};
const C = MASTERY_CFG;
const round3 = v => Math.round(v * 1000) / 1000;
const PEAK_KEEP_MIN = C.floorMin + C.floorDrop; // 0.95: peaks <= 0.95 produce memoryFloor == floorMin (0.80)
/** Absolute day (year rollover resets W.day, so mastery must store/compare this). */
export const absDay = W => W.year * 400 + W.day;
const adapt = p => p.adaptability ?? C.defaultAdapt;
const STYLE_CLASSES = { aggressive: ['Assassin', 'Fighter'], controlled: ['Mage', 'Marksman'], team: ['Tank', 'Enchanter'] };

export const ceiling = p => clamp(C.ceilBase + (overall(p) - 50) * C.ceilSlope, C.ceilMin, C.ceilMax);
export const adaptMult = p => 0.7 + adapt(p) / 33;
export const poolSize = p => C.poolBase + Math.floor(adapt(p) / C.poolPerAdapt);

export function playStyle(p) {
  const avg = ks => ks.reduce((n, k) => n + (p[k] ?? 50), 0) / ks.length;
  const s = {
    aggressive: avg(['aggression', 'aim', 'reflexes']),
    controlled: avg(['decision', 'positioning', 'execution']),
    team: avg(['teamwork', 'resilience', 'decision']),
  };
  return Object.keys(s).reduce((a, b) => (s[b] > s[a] ? b : a)); // ties: aggressive > controlled > team
}
export const styleFits = (p, id) => STYLE_CLASSES[playStyle(p)].includes(CHAMPS[id].cls);

export const memoryFloor = (p, id) => Math.min(C.floorMax, Math.max(C.floorMin, (p.peak?.[id] ?? 0) - C.floorDrop));
export const effMastery = (p, id) => (p.prof[id] ?? C.defaultProf) + (p.conf?.[id] ?? 0);

export function grind(p, id, day, extra = 1) {
  const cur = p.prof[id] ?? C.defaultProf;
  const mult = adaptMult(p) * (styleFits(p, id) ? C.styleFit : C.styleMiss) * (CHAMPS[id].roles.includes(p.role) ? 1 : C.offRole) * extra;
  const next = round3(Math.max(cur, Math.min(ceiling(p), cur + C.grindRate * (ceiling(p) - cur) * mult)));
  p.prof[id] = next;
  const pk = round3(Math.max(p.peak?.[id] ?? 0, next));
  if (pk > PEAK_KEEP_MIN) (p.peak ??= {})[id] = pk;
  else if (p.peak && id in p.peak) delete p.peak[id];
  (p.lastPlayed ??= {})[id] = day;
  if (C.otherCost) {
    for (const k in p.prof) if (k !== id) p.prof[k] = round3(Math.max(Math.min(p.prof[k], memoryFloor(p, k)), p.prof[k] - C.otherCost));
  }
}

export function weeklyMastery(p, day) {
  const lp = p.lastPlayed ?? {}, cap = ceiling(p);
  const over = new Set(Object.keys(p.prof).filter(k => p.prof[k] >= C.poolTier).sort((a, b) => p.prof[b] - p.prof[a]).slice(poolSize(p)));
  for (const k in p.prof) {
    const step = over.has(k) ? C.decayStep * C.overflowMult : day - (lp[k] ?? -Infinity) >= C.decayDays ? C.decayStep : 0;
    let v = round3(Math.max(Math.min(p.prof[k], memoryFloor(p, k)), p.prof[k] - step));
    if (v > cap) v = round3(Math.max(cap, memoryFloor(p, k))); // overall declined: clamp to ceiling, never below memory floor
    p.prof[k] = v;
  }
  for (const k in p.conf) { p.conf[k] = round3(p.conf[k] * C.confFade); if (Math.abs(p.conf[k]) < 1e-3) delete p.conf[k]; }
}

const addConf = (p, id, d) => { (p.conf ??= {})[id] = round3(clamp((p.conf[id] ?? 0) + d, -C.confCap, C.confCap)); };
export const stageResult = (p, id, won, stakes) => addConf(p, id, (won ? C.confWin : C.confLoss) * (stakes >= C.confStakes ? 2 : 1));

export function patchNerf(p, id) {
  const cur = p.prof[id] ?? C.defaultProf, fl = memoryFloor(p, id);
  if (cur > fl) p.prof[id] = round3(cur - (cur - fl) * (C.nerfBase - C.nerfSpread * (adapt(p) - 1) / 19));
  addConf(p, id, C.nerfConf);
}

/** Clamp every prof to ceiling(p), snapshot peak, and (if day given) stamp lastPlayed for comfort-tier champs. Call after attributes exist. */
export function capProf(p, day) {
  const c = ceiling(p);
  for (const id of Object.keys(p.prof)) {
    p.prof[id] = p.prof[id] > c ? Math.floor(c * 1000) / 1000 : round3(p.prof[id]);
  }
  p.peak = { ...p.prof };
  p.lastPlayed = {};
  if (day != null) for (const id in p.prof) if (p.prof[id] >= C.poolTier) p.lastPlayed[id] = day;
}

export const rollAdaptability = (rnd = Math.random) => 4 + Math.floor(rnd() * 8) + Math.floor(rnd() * 8);

/** v12 -> v13: add adaptability/conf/peak/lastPlayed, clamp legacy mastery to the ceiling. */
export function migrateMasteryV13(W) {
  for (const p of Object.values(W.players ?? {})) {
    p.adaptability ??= rollAdaptability();
    p.conf = {}; p.lastPlayed = {};
    p.prof ??= {};
    if (Object.keys(p.prof).length) capProf(p, absDay(W)); else p.peak = {};
  }
  return { ...W, v: 13 };
}
