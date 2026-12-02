// Champion damage measurements on the full engine. Not a test (not *.test.mjs).
//   tsx test/dmg-fit.mjs probe <n> <offset>  -> one JSON line of per-champion tallies
//   tsx test/dmg-fit.mjs table < lines       -> per-class and per-champion damage to champions per minute, share, burst, healing
// Even teams (fit.mjs game(0, i)). Burst: per game, the most damage one champion dealt to one enemy champion
// inside any BURST_S window, averaged over games.
import { createInterface } from 'node:readline';
import { game } from './fit.mjs';
import { matchConfig } from '../js/engine.ts';
import { simulate } from '../../../sim/simulate.ts';
import { CHAMPIONS } from '../../../data/champions/defs.ts';

const BURST_S = 3, SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];
const idx = uid => { const [t, s] = String(uid).split(':'), i = SLOTS.indexOf(s); return i < 0 || (t !== 'blue' && t !== 'red') ? -1 : (t === 'red' ? 5 : 0) + i; };

function burst(hits) { // hits: [t, dmg] sorted by t
  let best = 0, sum = 0, j = 0;
  for (let i = 0; i < hits.length; i++) { sum += hits[i][1]; while (hits[i][0] - hits[j][0] > BURST_S) sum -= hits[j++][1]; best = Math.max(best, sum); }
  return best;
}

if (process.argv[2] === 'probe') {
  const [n, off] = process.argv.slice(3).map(Number), out = {};
  for (let i = off; i < off + n; i++) {
    const [a, b] = game(0, i), r = simulate(matchConfig(a, b, i + 1)), mins = r.state.t / 60;
    const champs = [...a.lineup, ...b.lineup].map(p => p.champ), dmg = Array(10).fill(0), heal = Array(10).fill(0), pairs = new Map();
    const winner = r.state.score_blue > r.state.score_red ? 0 : r.state.score_red > r.state.score_blue ? 1 : -1;
    for (const e of r.events) {
      if (e.type === 'heal') { const s = idx(e.source_id); if (s >= 0) heal[s] += Number(e.applied) || 0; continue; }
      if (e.type !== 'hit' || e.miss) continue;
      const s = idx(e.source_id), t = idx(e.target_id), d = Number(e.mitigated) || 0;
      if (s < 0 || t < 0 || d <= 0 || (s < 5) === (t < 5)) continue;
      dmg[s] += d;
      const k = s * 10 + t; if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push([e.t, d]);
    }
    const bst = Array(10).fill(0); for (const [k, h] of pairs) bst[Math.floor(k / 10)] = Math.max(bst[Math.floor(k / 10)], burst(h));
    for (let u = 0; u < 10; u++) {
      const team = dmg.slice(u < 5 ? 0 : 5, u < 5 ? 5 : 10).reduce((x, y) => x + y, 0);
      const x = (out[champs[u]] ??= { g: 0, mins: 0, dmg: 0, heal: 0, share: 0, burst: 0, win: 0 });
      x.g++; x.mins += mins; x.dmg += dmg[u]; x.heal += heal[u]; x.share += team ? dmg[u] / team : 0; x.burst += bst[u]; x.win += winner === (u < 5 ? 0 : 1) ? 1 : 0;
    }
  }
  console.log(JSON.stringify(out));
} else if (process.argv[2] === 'table') {
  const all = {};
  for await (const l of createInterface({ input: process.stdin })) if (l.trim()) for (const [c, x] of Object.entries(JSON.parse(l))) { const y = (all[c] ??= {}); for (const [f, v] of Object.entries(x)) y[f] = (y[f] ?? 0) + v; }
  const cls = {};
  for (const [c, x] of Object.entries(all)) { const y = (cls[CHAMPIONS[c].class] ??= {}); for (const [f, v] of Object.entries(x)) y[f] = (y[f] ?? 0) + v; }
  const mm = cls.Marksman.dmg / cls.Marksman.mins;
  const row = (name, x) => `${name.padEnd(10)} n ${String(x.g).padStart(5)}  dpm ${(x.dmg / x.mins).toFixed(0).padStart(4)}  vsMM ${(x.dmg / x.mins / mm).toFixed(2)}  share ${(x.share / x.g * 100).toFixed(1).padStart(4)}%  burst3s ${(x.burst / x.g).toFixed(0).padStart(4)}  heal/min ${(x.heal / x.mins).toFixed(0).padStart(4)}  win ${(x.win / x.g * 100).toFixed(0)}%`;
  for (const [c, x] of Object.entries(cls).sort((p, q) => q[1].dmg / q[1].mins - p[1].dmg / p[1].mins)) console.log(row(c, x));
  console.log('');
  for (const [c, x] of Object.entries(all).sort((p, q) => CHAMPIONS[p[0]].class.localeCompare(CHAMPIONS[q[0]].class) || q[1].dmg / q[1].mins - p[1].dmg / p[1].mins)) console.log(row(c, x), CHAMPIONS[c].class);
}
