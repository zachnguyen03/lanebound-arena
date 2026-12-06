// Run: npx tsx test/fastsim.test.mjs [n]  — fast engine vs full engine win rates by attribute gap, and the fast summary shape.
// The fit itself (hundreds of games per gap) is test/fit.mjs.
import assert from 'node:assert/strict';
import { game } from './fit.mjs';
import { runFull } from '../js/engine.ts';
import { fastMatch } from '../js/fastsim.js';

const N = +process.argv[2] || 30;
for (const gap of [0, 16]) {
  let full = 0, fast = 0;
  for (let i = 0; i < N; i++) {
    const [a, b] = game(gap, 5000 + i);
    if (runFull(a, b, i + 1).winner === 0) full++;
    for (let j = 0; j < 5; j++) if (fastMatch(a, b, i * 10 + j).winner === 0) fast++;
  }
  const pf = full / N, pq = fast / (N * 5);
  console.log(`gap ${gap}: full ${(pf * 100).toFixed(0)}%  fast ${(pq * 100).toFixed(0)}%`);
  assert.ok(Math.abs(pf - pq) < 0.2, `fast engine off by more than 20 points at gap ${gap}`);
}
const [a, b] = game(8, 1), s = fastMatch(a, b, 5), f = runFull(a, b, 5);
// The fast summary drops the full engine's live-strategy block; compare the shared shape.
const shape = k => k !== 'fast' && k !== 'strategy';
assert.deepEqual(Object.keys(s).filter(shape).sort(), Object.keys(f).filter(shape).sort(), 'same summary shape');
assert.deepEqual(Object.keys(s.players[0]).sort(), Object.keys(f.players[0]).sort());
assert.equal(s.players.filter(p => p.side === 0).reduce((n, p) => n + p.k, 0), s.kills[0]);
assert.ok(s.players.every(p => p.rating >= 1 && p.rating <= 10));
// A passive fit card (PASSIVE_STATS) raises the fast engine's win chance: same seeds with and without it.
{
  const fit = [{ id: 'passive:fit', owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront: [{ stat: 'dmg', v: 0.03, target: 'team' }], passive: true }];
  let plain = 0, carded = 0;
  for (let i = 0; i < 400; i++) { const [a, b] = game(0, 9000 + i); plain += fastMatch(a, b, i).winner === 0 ? 1 : 0; carded += fastMatch({ ...a, cards: fit }, b, i).winner === 0 ? 1 : 0; }
  assert.ok(carded > plain, `fit card should raise win chance (${carded} vs ${plain})`);
}
console.log('ok');
