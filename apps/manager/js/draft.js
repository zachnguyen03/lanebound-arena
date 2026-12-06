// 16-step draft: three bans each (B R B R B R), then picks B R R B B R R B B R. Side 0 = Blue (first pick).
import { CHAMPS, CHAMP_IDS, ROLES } from './data.js';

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
export const effProf = (player, slot, id) => (player.prof[id] ?? 0.7) * (CHAMPS[id].roles.includes(ROLES[slot]) ? 1 : OFF_ROLE);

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
  const cs = player?.champStats?.[id];
  if (cs && cs.gp >= 2) {
    const wr = cs.w / cs.gp;
    f += Math.max(-0.1, Math.min(0.18, (wr - 0.5) * 0.36));
  }
  return f;
}

// mine / theirs = 5 players each, in ROLES order. prefs = { meta: { id: strength delta } }.
// Bans take the opponent's best comfort pick (plus recent opponent form when the coach is good); picks take mastery + meta.
// Returns { id, slot, sc, why } — why is the analyst's reason.
export function aiChoice(d, side, mine, theirs, rng = Math.random, prefs = {}) {
  const free = CHAMP_IDS.filter(id => !isTaken(d, id)), meta = prefs.meta ?? {};
  const { comfort, meta: mw, counter, noise, form = 0 } = prefs.w ?? { comfort: 1, meta: 1, counter: 0, noise: 1, form: 0 };
  if (turn(d)[1] === 'ban') {
    const open = d.picks[1 - side].map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    const slotThreat = (i, id) => effProf(theirs[i], i, id) * (1 + 0.5 * counter) + form * formThreat(theirs[i], id);
    const threat = id => Math.max(...open.map(i => slotThreat(i, id))) + (meta[id] ?? 0) * 0.5 * mw + rng() * 0.04 * noise;
    const id = free.reduce((a, b) => (threat(b) > threat(a) ? b : a));
    const who = open.reduce((a, i) => (slotThreat(i, id) > slotThreat(a, id) ? i : a), open[0] ?? 0);
    const hot = form >= 0.6 && formThreat(theirs[who], id) >= 0.08;
    return { id, why: `Ban ${CHAMPS[id].name}: comfort pick for ${theirs[who]?.name ?? 'them'}${hot ? ', hot form' : ''}${meta[id] > 0.02 ? ', strong this patch' : ''}.` };
  }
  let best = null;
  const opp = d.picks[1 - side].map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
  d.picks[side].forEach((taken, slot) => {
    if (taken) return;
    for (const id of free) {
      const deny = counter > 0 && opp.length ? 0.3 * counter * Math.max(...opp.map(i => effProf(theirs[i], i, id))) : 0;
      const sc = comfort * effProf(mine[slot], slot, id) + rng() * 0.03 * noise + mw * (meta[id] ?? 0) + deny;
      if (!best || sc > best.sc) best = { id, slot, sc };
    }
  });
  best.why = `${CHAMPS[best.id].name} for ${mine[best.slot].name}: ${(meta[best.id] ?? 0) > 0.02 ? 'strong this patch' : 'best mastery'}.`;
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
