// P3: Post-match press conference beats (Manager).
// After each finished series involving the user, one press question with 3 answers.
// Effects are tiny and bounded (no option is strictly dominant); coach goodwill and
// reputation drift back weekly. AI clubs have no press state (additive save fields only).
import { clamp } from './data.js';
import { team, userTeam, teamPlayers } from './world.js';
import { addRivalry } from './people.js';
import { boardDelta } from './board.js';
import { moraleRules } from './coach.js';

/** Deterministic 32-bit seed from a string (same pattern as coach.js). */
const hash = s => [...String(s)].reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261);
/** mulberry32: seeded PRNG so a series always asks the same question in the same order. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PRESS_OPTIONS = {
  rookies: {
    label: 'Credit the rookies',
    question: 'Your young players kept the tempo up tonight. Were they the difference?',
    lines: won => [won ? 'The kids are alright.' : 'Praising youth after a loss raised some eyebrows upstairs.'],
  },
  plan: {
    label: 'Credit the plan',
    question: 'The game plan looked sharp on camera. How much credit does the staff deserve?',
    lines: () => ['The staff appreciate the vote of confidence.'],
  },
  opponents: {
    label: 'Credit the opponents',
    question: 'Your opponents looked strong tonight. Do you expect them to go deep?',
    lines: () => ['Respect between the two camps makes the next meeting spicier.'],
  },
};
const OPTION_KEYS = ['rookies', 'plan', 'opponents'];

/** The one pending press question, or null. Additive save shape: W.press = { pending, log }. */
export function pressAfterSeries(W, s, winner) {
  const u = userTeam(W);
  if (!u || (s.a !== u.id && s.b !== u.id)) return null;
  const won = winner === u.id;
  const rng = seeded(hash(`${s.id}:${s.a}:${s.b}:${W.year}`));
  const q = OPTION_KEYS[Math.floor(rng() * OPTION_KEYS.length)];
  const order = [...OPTION_KEYS].sort(() => rng() - 0.5);
  W.press = {
    pending: { sid: s.id, won, opp: s.a === u.id ? s.b : s.a, q, order, seed: hash(`${s.id}:${W.year}:${W.day}`) },
    log: W.press?.log ?? [],
  };
  return W.press.pending;
}

/** Answer the pending question. Returns the effect lines for the UI, or null if already answered. */
export function answerPress(W, key) {
  const p = W.press?.pending, u = userTeam(W);
  if (!p || !OPTION_KEYS.includes(key) || !u || !u.starters) return null;
  const t = team(W, u.id), m = moraleRules(t), opp = team(W, p.opp), won = p.won;
  const out = [];
  const bumpRep = d => { u.rep = clamp(Math.round((u.rep + d) * 10) / 10, 1, 100); };
  if (key === 'rookies') {
    const young = teamPlayers(W, t).filter(pl => (pl.age ?? 99) <= 22 || pl.firstYear === W.year);
    for (const pl of young.slice(0, 3)) {
      const d = Math.round(3 + (p.seed % 3) + (won ? 1 : 0));
      pl.morale = clamp((typeof pl.morale === 'number' ? pl.morale : 60) + d, m.lo, m.hi);
      out.push(`${pl.name} +${d} morale`);
    }
    if (!out.length) out.push('No young players to credit — the squad shrugs.');
    if (!won) boardDelta(W, -0.6, 'Press: rookies praised after a loss');
  } else if (key === 'plan') {
    t.coachGoodwill = clamp((t.coachGoodwill ?? 50) + 4, 0, 100);
    bumpRep(0.3);
    out.push('Coach goodwill +4', 'Sponsor appeal +0.3 rep');
  } else {
    addRivalry(W, u.id, opp.id, 1);
    bumpRep(0.4);
    out.push(`Rivalry heat with ${opp.name} +1`, 'Media buzz +0.4 rep');
  }
  W.press.log.unshift({ year: W.year, day: W.day, q: p.q, key, won, lines: out });
  W.press.log.length = Math.min(W.press.log.length, 6);
  W.press.pending = null;
  return { key, lines: out };
}

/** Weekly: coach goodwill drifts back toward neutral 50 (no permanent stacking). */
export function pressWeekly(W) {
  for (const t of W.teams ?? []) {
    const gw = t.coachGoodwill;
    if (typeof gw === 'number') t.coachGoodwill = Math.round((gw + (50 - gw) * 0.25) * 10) / 10;
  }
}
