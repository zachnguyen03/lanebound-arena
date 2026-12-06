// Squad dynamics: the social graph made visible. Leaders, cliques, friction pairs and
// benched regulars are all derived from chemistry, personas and tenure the sim already tracks.
import { overall } from './data.js';
import { teamPlayers, allPlayers } from './world.js';
import { has, ensurePeople, pairChem, teamChem, statusOf, isRivalry } from './people.js';

const dayKey = W => W.year * 400 + W.day;

/** The most influential player: overall, age, tenure and the Leader persona. */
export function leaderOf(W, t) {
  let best = null, bestSc = -1;
  for (const p of teamPlayers(W, t)) {
    ensurePeople(W, p);
    const tenure = p.joined != null ? Math.max(0, dayKey(W) - p.joined) : 0;
    const sc = overall(p) * 0.5 + p.age * 0.3 + tenure / 400 + (has(p, 'leader') ? 8 : 0);
    if (sc > bestSc) { bestSc = sc; best = p; }
  }
  return best;
}

/** Cliques: groups of 2+ players sharing a region (language/culture stand-in). */
export function cliquesOf(W, t) {
  const groups = {};
  for (const p of allPlayers(W, t)) (groups[p.region] ??= []).push(p.name);
  return Object.entries(groups).filter(([, names]) => names.length >= 2)
    .map(([region, names]) => ({ region, names })).sort((a, b) => b.names.length - a.names.length);
}

/** Friction pairs: chemistry below 40, worst first. */
export function tensionsOf(W, t, n = 3) {
  const ps = teamPlayers(W, t), out = [];
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const c = pairChem(t, ps[i].id, ps[j].id);
    if (c < 40) out.push({ a: ps[i], b: ps[j], chem: Math.round(c), rivalry: isRivalry(W, ps[i].id, ps[j].id) });
  }
  return out.sort((x, y) => x.chem - y.chem).slice(0, n);
}

/** Benched players who expect to start and have sat for 2+ weeks. */
export function benchedRegulars(W, t) {
  return teamPlayers(W, t).filter(p => !t.starters.includes(p.id)
    && (p.benchWeeks ?? 0) >= 2 && ['star', 'starter'].includes(statusOf(W, t, p)));
}

/** One aggregate for the Dynamics panel. */
export function dynamicsData(W, t) {
  return {
    leader: leaderOf(W, t),
    cliques: cliquesOf(W, t),
    tensions: tensionsOf(W, t),
    avg: Math.round(teamChem(t)),
    unhappy: benchedRegulars(W, t),
  };
}
