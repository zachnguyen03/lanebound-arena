// 16-step draft: three bans each (B R B R B R), then picks B R R B B R R B B R. Side 0 = Blue (first pick).
import { CHAMPS, CHAMP_IDS, ROLES } from './data.js';
import { effMastery } from './mastery.js';
import { DRAFT_CFG } from './draftmeta.js';
import { DOCTRINES, compFit } from './strategy.js';

export const DRAFT_ORDER = [
  [0, 'ban'], [1, 'ban'], [0, 'ban'], [1, 'ban'], [0, 'ban'], [1, 'ban'],
  [0, 'pick'], [1, 'pick'], [1, 'pick'], [0, 'pick'], [0, 'pick'], [1, 'pick'], [1, 'pick'], [0, 'pick'], [0, 'pick'], [1, 'pick'],
];
export const OFF_ROLE = 0.85;

export const newDraft = () => ({ i: 0, bans: [[], []], picks: [Array(5).fill(null), Array(5).fill(null)] });
export const isTaken = (d, id) => d.bans.flat().includes(id) || d.picks.flat().includes(id);
export const turn = d => DRAFT_ORDER[d.i] ?? null;
export const draftDone = d => d.i >= DRAFT_ORDER.length;

// Effective proficiency of a player (in role slot) on a champion.
export const effProf = (player, slot, id) => effMastery(player, id) * (CHAMPS[id].roles.includes(ROLES[slot]) ? 1 : OFF_ROLE);

export function applyDraft(d, id, slot) {
  const [side, type] = turn(d);
  if (isTaken(d, id)) throw new Error(`${id} not available`);
  if (type === 'ban') d.bans[side].push(id);
  else {
    if (slot == null || d.picks[side][slot]) slot = d.picks[side].findIndex((v, i) => !v && CHAMPS[id].roles.includes(ROLES[i]));
    if (slot < 0) slot = d.picks[side].indexOf(null);
    d.picks[side][slot] = id;
  }
  d.i++;
}

// Opponent form & recent champion performance threat (used more strongly by good coaches).
export function formThreat(player, id) {
  let f = 0;
  if (player?.form?.length) {
    const avg = player.form.reduce((a, b) => a + b, 0) / player.form.length;
    f += Math.max(-0.18, Math.min(0.28, (avg - 6.0) * 0.14));
  }
  return f + (player?.conf?.[id] ?? 0) * 3;
}

const grade = v => (v >= 1.08 ? 'S' : v >= 0.98 ? 'A' : v >= 0.85 ? 'B' : 'C'); // = MASTERY in world.js (importing it would cycle)
const mastPts = (player, slot, id) => (Math.max(0, Math.min(100, 50 + (effProf(player, slot, id) - 0.85) * 200)) - 50) * DRAFT_CFG.MAST_PT;
const DMG = { Mage: 'magic', Marksman: 'physical', Fighter: 'physical', Assassin: 'physical' };
const FRONT = c => c === 'Tank' || c === 'Fighter';
const openSlots = picks => picks.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);

// Comp penalty (<= 0) for adding id to our picks, with the reason that applies. open = our open slots incl. this one.
function compOf(classes, id, open) {
  const cls = CHAMPS[id].cls, C = DRAFT_CFG, all = [...classes, cls];
  let pen = 0, why = null;
  const hit = (p, w) => { pen += p; why ??= w; };
  if (cls === 'Marksman' && classes.includes('Marksman')) hit(C.dupMarksman, 'team already has a Marksman');
  if (classes.filter(c => c === cls).length >= 2) hit(C.thirdClass, `team already has two ${cls}s`);
  if (open <= 2 && !classes.some(FRONT) && !FRONT(cls)) hit(C.noFrontline, 'team needs a frontline');
  if (open === 1) for (const t of ['magic', 'physical']) if (!all.some(c => DMG[c] === t)) hit(C.oneDamage, `team needs ${t} damage`);
  return { pen, why };
}

// mine / theirs = 5 players each, in ROLES order. prefs = { meta: { id: edge }, w, doctrine } — see draftPrefs.
// Picks score in win-rate points: meta + mastery + plan fit + comp shape + deny + turbulence. Bans: strongest champion first, then what the opponent gains most.
// Returns { id, slot, sc, why } — why is the analyst's reason.
export function aiChoice(d, side, mine, theirs, rng = Math.random, prefs = {}) {
  const free = CHAMP_IDS.filter(id => !isTaken(d, id)), meta = prefs.meta ?? {}, C = DRAFT_CFG;
  const { comfort, meta: mw, counter, noise, form = 0 } = prefs.w ?? { comfort: 1, meta: 1, counter: 0, noise: 1, form: 0 };
  const turb = () => (rng() - 0.5) * 2 * C.TURB * noise, edge = id => meta[id] ?? 0;
  const opp = openSlots(d.picks[1 - side]), ours = openSlots(d.picks[side]);
  const classes = d.picks[side].filter(Boolean).map(id => CHAMPS[id].cls);
  // Comp-fit points a champion adds under our doctrine, against an average class (14 of 28).
  const plan = id => (prefs.doctrine ? C.FIT_PT * (compFit([id], prefs.doctrine) / 5 - 14) : 0);
  const gain = (id, i) => mw * edge(id) + comfort * mastPts(theirs[i], i, id);
  // Pick terms for one (slot, id); `top` = our best candidate ignoring turbulence.
  const terms = (slot, id) => {
    const deny = counter > 0 && opp.length ? counter * C.DENY * Math.max(...opp.map(i => mw * edge(id) + mastPts(theirs[i], i, id))) : 0;
    const c = compOf(classes, id, ours.length);
    return { m: mw * edge(id), mast: comfort * mastPts(mine[slot], slot, id), fit: plan(id), comp: c.pen, why: c.why, deny };
  };
  const sum = t => t.m + t.mast + t.fit + t.comp + t.deny;
  const bestPick = (score) => {
    let best = null;
    for (const slot of ours) for (const id of free) { const t = terms(slot, id), sc = score(t); if (!best || sc > best.sc) best = { id, slot, sc, t }; }
    return best;
  };

  if (turn(d)[1] === 'ban') {
    const first = !d.bans[side].length;
    // The first ban hits the patch's strongest champion even if it is our own best pick; later bans spare our best pick.
    const cands = first ? free : free.filter(id => id !== bestPick(sum)?.id);
    if (first) {
      const id = cands.map(id => [id, edge(id) + turb()]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      return { id, why: `Ban ${CHAMPS[id].name}: strongest this patch (staff read ${Math.round((0.5 + edge(id)) * 100)}%).` };
    }
    const threat = (id, i) => gain(id, i) + form * C.FORM_PT * formThreat(theirs[i], id);
    let best = null;
    for (const id of cands) {
      const who = opp.reduce((a, i) => (threat(id, i) > threat(id, a) ? i : a), opp[0]);
      const sc = threat(id, who) + turb();
      if (!best || sc > best.sc) best = { id, who, sc };
    }
    const { id, who } = best, p = theirs[who], hot = form >= 0.6 && formThreat(p, id) >= 0.08;
    return { id, sc: best.sc, why: `Ban ${CHAMPS[id].name}: ${p?.name ?? 'their'} best pick (${grade(effProf(p, who, id))} mastery${hot ? ', hot form' : ''}).` };
  }
  // Turbulence is drawn once per candidate, so the reason is judged on the same scores the pick was.
  let best = null, bestNc = -Infinity;
  for (const slot of ours) for (const id of free) {
    const t = terms(slot, id), sc = sum(t) + turb();
    bestNc = Math.max(bestNc, sc - t.comp);
    if (!best || sc > best.sc) best = { id, slot, sc, t };
  }
  const { t } = best, cls = CHAMPS[best.id].cls;
  const needs = best.sc - t.comp < bestNc && ours.length <= 2 && !classes.some(FRONT) && FRONT(cls) ? 'team needs a frontline'
    : best.sc - t.comp < bestNc && ours.length === 1 ? ['magic', 'physical'].filter(x => !classes.some(c => DMG[c] === x) && DMG[cls] === x).map(x => `team needs ${x} damage`)[0] : null;
  const reason = needs ?? (t.fit > Math.max(0, t.m, t.mast) ? `suits ${DOCTRINES[prefs.doctrine].name}` : t.m >= t.mast ? `staff read ${Math.round((0.5 + edge(best.id)) * 100)}%` : `${grade(effProf(mine[best.slot], best.slot, best.id))} mastery`);
  best.why = `${CHAMPS[best.id].name} for ${mine[best.slot].name}: ${reason}.`;
  delete best.t;
  return best;
}

export function autoDraft(a, b, rng = Math.random, opts = {}) {
  const d = newDraft();
  while (!draftDone(d)) {
    const side = turn(d)[0];
    const c = aiChoice(d, side, side ? b : a, side ? a : b, rng, opts.prefs?.[side]);
    applyDraft(d, c.id, c.slot);
  }
  return d;
}
