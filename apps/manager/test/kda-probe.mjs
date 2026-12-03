// KDA / class-momentum measurements on the full engine. Not a test (not *.test.mjs).
//   tsx test/kda-probe.mjs probe <n> <offset>  -> one JSON line of tallies
//   tsx test/kda-probe.mjs table < lines       -> per-role KDA and per-minute rates, momentum stack max/p99, class win rates
// Even teams (fit.mjs game(0, i)).
import { createInterface } from 'node:readline';
import { game } from './fit.mjs';
import { runFull, matchConfig } from '../js/engine.ts';
import { simulate } from '../../../sim/simulate.ts';
import { CHAMPIONS } from '../../../data/champions/defs.ts';

const R = ['Top', 'Jungle', 'Mid', 'Carry', 'Support'], SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];
const idx = uid => { const [t, s] = String(uid).split(':'), i = SLOTS.indexOf(s); return i < 0 || (t !== 'blue' && t !== 'red') ? -1 : (t === 'red' ? 5 : 0) + i; };

if (process.argv[2] === 'probe') {
  const [n, off] = process.argv.slice(3).map(Number);
  const role = Object.fromEntries(R.map(r => [r, { k: 0, d: 0, a: 0, mins: 0, dmg: 0, taken: 0, g: 0 }])), cls = {}, maxStack = [];
  for (let i = off; i < off + n; i++) {
    const [a, b] = game(0, i), r = runFull(a, b, i + 1), mins = r.duration / 60, lineup = [...a.lineup, ...b.lineup];
    const stk = Array(10).fill(0);
    for (const e of simulate(matchConfig(a, b, i + 1)).events) if (e.type === 'momentum') { const s = idx(e.unit_id); if (s >= 0) stk[s] = Math.max(stk[s], e.n); }
    maxStack.push(Math.max(...stk));
    r.players.forEach((p, j) => {
      const x = role[p.role ?? R[j % 5]]; x.k += p.k; x.d += p.d; x.a += p.a; x.dmg += p.dmg; x.taken += p.taken; x.mins += mins; x.g++;
      const c = (cls[CHAMPIONS[lineup[j].champ].class] ??= { g: 0, win: 0 }); c.g++; c.win += p.side === r.winner;
    });
  }
  console.log(JSON.stringify({ role, cls, maxStack }));
} else if (process.argv[2] === 'table') {
  const role = {}, cls = {}, ms = [];
  const add = (o, k, x) => { const y = (o[k] ??= {}); for (const [f, v] of Object.entries(x)) y[f] = (y[f] ?? 0) + v; };
  for await (const l of createInterface({ input: process.stdin })) if (l.trim()) {
    const j = JSON.parse(l); for (const [k, x] of Object.entries(j.role)) add(role, k, x); for (const [k, x] of Object.entries(j.cls)) add(cls, k, x); ms.push(...j.maxStack);
  }
  for (const [r, x] of Object.entries(role)) console.log(`${r.padEnd(8)} KDA ${((x.k + x.a) / Math.max(x.d, 1)).toFixed(1).padStart(4)}  k/min ${(x.k / x.mins).toFixed(2)}  d/min ${(x.d / x.mins).toFixed(2)}  a/min ${(x.a / x.mins).toFixed(2)}  dmg/min ${(x.dmg / x.mins).toFixed(0).padStart(5)}  taken/min ${(x.taken / x.mins).toFixed(0).padStart(5)}  n ${x.g}`);
  ms.sort((p, q) => p - q);
  console.log(`\nmomentum max stack per game: max ${ms.at(-1)}  p99 ${ms[Math.floor(ms.length * 0.99)]}  median ${ms[ms.length >> 1]}  games ${ms.length}\n`);
  for (const [c, x] of Object.entries(cls).sort((p, q) => q[1].win / q[1].g - p[1].win / p[1].g)) console.log(`${c.padEnd(10)} win ${(x.win / x.g * 100).toFixed(1)}%  n ${x.g}`);
}
