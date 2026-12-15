import assert from 'node:assert/strict';
import { createWorld, newSeason, simTo, REGIONS, CFG } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
CFG.simDetail = 'fast';
const fast = async ps => ps.map(p => runPayload({ ...p, fast: true }));
const W = createWorld(); newSeason(W);
const comps = () => Object.values(W.comps).filter(c => c.year === W.year);
for (const c of comps().filter(c => c.kind === 'league')) {
  const games = Object.values(W.series).filter(s => s.comp === c.key);
  assert.equal(games.length, c.teams.length * (c.teams.length - 1) / 2, `${c.key} single RR`);
}
await simTo(W, fast, { until: { year: W.year, day: 120 }, autoUser: true });
for (const [r] of REGIONS.entries()) for (const tier of [0, 1, 2]) {
  const po = W.comps[`${W.year}-spring-po-${r}${tier ? `-${tier}` : ''}`];
  assert.ok(po?.done && po.seeds.length === 8 && po.tier === tier, `spring playoffs r${r} t${tier}`);
  assert.equal(po.kind, 'playoffs');
  assert.ok(po.champion && po.final.loser, `champion r${r} t${tier}`);
  assert.deepEqual([...po.seeds].sort(), W.comps[`${W.year}-spring-${r}-${tier}`].placements.slice(0, 8).sort());
}
const champs = W.champions.filter(c => c.year === W.year && /Playoffs/.test(c.comp));
assert.equal(champs.length, REGIONS.length, 'only tier-0 playoff titles in W.champions');
console.log('league-season (playoffs) ok');
