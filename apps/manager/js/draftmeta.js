// What a club's staff believe about the patch: real win rates from W.games, shrunk toward the prior, blurred by staff quality.
import { CHAMP_IDS } from './data.js';
import { patchStats, metaValue } from './meta.js';

// Read at call time (never destructure): the measurement script mutates this in place.
export const DRAFT_CFG = {
  K_BASE: 20, K_LAG: 40, ERR_SD: 0.04, PATCH_TO_WR: 0.3, PIONEER_READ: 0.15,
  MAST_PT: 0.001, FIT_PT: 0.0027, FORM_PT: 0.1, TURB: 0.01, DENY: 0.3,
  dupMarksman: -0.05, thirdClass: -0.05, noFrontline: -0.04, oneDamage: -0.03,
};

const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; };

// patchStats scans every game; cache it for the latest (world, patch, game count).
let cache = null;
function rowsOf(W) {
  if (!W.games || !W.comps) return null;
  const key = `${W.patch?.id}|${W.games.length}`;
  if (cache?.W !== W || cache.key !== key) cache = { W, key, rows: patchStats(W, W.patch?.id).rows };
  return cache.rows;
}

function estimate(W, id, rows, K) {
  const p = W.patch, now = p?.mods ? metaValue(p.mods[id]) : (p?.meta?.[id] ?? 0);
  // The prior already carries the outgoing patch's mods, so with one only the change since then counts.
  const prior = p?.prior ? (p.prior[id] ?? 0.5) + DRAFT_CFG.PATCH_TO_WR * (now - (p.priorMeta?.[id] ?? 0)) : 0.5 + DRAFT_CFG.PATCH_TO_WR * now;
  const { picks, wins } = rows?.[id] ?? { picks: 0, wins: 0 };
  return (wins + K * prior) / (picks + K);
}

/** Shrunk win rate of every champion on the current patch, no staff error. */
export function trueWinRates(W) {
  const rows = rowsOf(W);
  return Object.fromEntries(CHAMP_IDS.map(id => [id, estimate(W, id, rows, DRAFT_CFG.K_BASE)]));
}

/** What a team's staff of this read (0..1) thinks each champion's win-rate edge (rate - 0.5) is. Fixed per team and patch. */
export function readMeta(W, t, read) {
  const rows = rowsOf(W), K = DRAFT_CFG.K_BASE + DRAFT_CFG.K_LAG * (1 - read), sd = DRAFT_CFG.ERR_SD * (1 - read);
  const who = `${t?.id ?? t?.name ?? ''}|${W.patch?.id ?? ''}`;
  return Object.fromEntries(CHAMP_IDS.map(id => {
    const err = sd ? (fnv(`${who}|${id}`) / 2 ** 32 * 2 - 1) * Math.sqrt(3) * sd : 0;
    return [id, estimate(W, id, rows, K) + err - 0.5];
  }));
}
