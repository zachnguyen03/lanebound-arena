// Measurement script (not a test): sim seasons, report S/A/B/C champion counts for tier-0 starters.
// Run: npx tsx apps/manager/test/mastery-season.mjs ['{"grindRate":0.008}'] [worlds=1]
import { createWorld, newSeason, setUserTeam, simTo } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
import { overall } from '../js/data.js';
import { MASTERY } from '../js/world.js';
import { MASTERY_CFG, memoryFloor } from '../js/mastery.js';

Object.assign(MASTERY_CFG, JSON.parse(process.argv[2] || '{}'));
const worlds = +(process.argv[3] || 1);
const fast = async payloads => payloads.map(p => runPayload({ ...p, fast: true }));
const stats = ps => {
  const c = { S: 0, A: 0, B: 0, C: 0 }; let above = 0;
  for (const p of ps) for (const [id, v] of Object.entries(p.prof)) { c[MASTERY(v)]++; if (v > memoryFloor(p, id) + 1e-9) above++; }
  return { ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, +(v / ps.length).toFixed(2)])), aboveFloor: +(above / ps.length).toFixed(1) };
};
const tier0 = W => W.teams.filter(t => t.tier === 0).flatMap(t => t.starters.map(id => W.players[id]));
const out = (label, ps) => console.log(label.padEnd(18), JSON.stringify(stats(ps)));

for (let w = 0; w < worlds; w++) {
  const W = createWorld();
  newSeason(W);
  setUserTeam(W, W.teams.find(t => t.tier === 0 && t.region === 'Westmark').id);
  out(`w${w} start (all)`, tier0(W));
  const t0 = performance.now();
  await simTo(W, fast, { until: 'season', autoUser: true });
  const starters = tier0(W);
  const ovr = starters.map(p => overall(p)).sort((a, b) => b - a);
  const cut = ovr[Math.floor(starters.length * 0.2) - 1];
  console.log(`w${w} starters ${starters.length}, top-20% overall >= ${cut.toFixed(1)}, ${Math.round((performance.now() - t0) / 1000)} s`);
  out(`w${w} end (all)`, starters);
  out(`w${w} end (top20)`, starters.filter(p => overall(p) >= cut));
  out(`w${w} end (rest)`, starters.filter(p => overall(p) < cut));
}
