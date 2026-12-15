// Measurement script (not a test): sim one season, report S/A/B/C champion counts for tier-0 starters.
// Run: npx tsx apps/manager/test/mastery-season.mjs
import { createWorld, newSeason, setUserTeam, simTo } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
import { overall } from '../js/data.js';
import { MASTERY } from '../js/world.js';

const fast = async payloads => payloads.map(p => runPayload({ ...p, fast: true }));
const W = createWorld();
newSeason(W);
setUserTeam(W, W.teams.find(t => t.tier === 0 && t.region === 'Westmark').id);
const t0 = performance.now();
await simTo(W, fast, { until: 'season', autoUser: true });
const starters = W.teams.filter(t => t.tier === 0).flatMap(t => t.starters.map(id => W.players[id]));
const ovr = starters.map(p => overall(p)).sort((a, b) => b - a);
const cut = ovr[Math.floor(starters.length * 0.2) - 1];
const row = ps => {
  const c = { S: 0, A: 0, B: 0, C: 0 };
  for (const p of ps) for (const v of Object.values(p.prof)) c[MASTERY(v)]++;
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, (v / ps.length).toFixed(2)]));
};
console.log(`starters ${starters.length}, top-20% overall >= ${cut.toFixed(1)}, runtime ${Math.round((performance.now() - t0) / 1000)} s`);
console.log('mean champions per player (all)  ', JSON.stringify(row(starters)));
console.log('mean champions per player (top20)', JSON.stringify(row(starters.filter(p => overall(p) >= cut))));
console.log('mean champions per player (rest) ', JSON.stringify(row(starters.filter(p => overall(p) < cut))));
