// Measurement script (not a test): world size and season speed. Prints one JSON line.
// Run: npx tsx apps/manager/test/league-measure.mjs   (works on old- and new-format code alike)
import { createWorld, newSeason, simTo, CFG } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';

CFG.simDetail = 'fast';
const fast = async ps => ps.map(p => runPayload({ ...p, fast: true }));
const kb = W => Math.round(JSON.stringify(W).length / 1024);
const ms = t0 => Math.round(performance.now() - t0);

let t = performance.now();
const W = createWorld();
const createMs = ms(t), createKB = kb(W);
t = performance.now();
newSeason(W);
const newSeasonMs = ms(t);
t = performance.now();
await simTo(W, fast, { until: 'season', autoUser: true });
const seasonMs = ms(t);
console.log(JSON.stringify({
  teams: W.teams.length, players: Object.keys(W.players).length,
  createKB, createMs, newSeasonMs, seasonMs, afterSeasonKB: kb(W),
}));
