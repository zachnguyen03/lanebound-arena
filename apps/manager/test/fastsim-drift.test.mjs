// Q8 fastsim drift guard.
// 1) sim/ai + constants hash must match the hash recorded by the last refit.
//    If not, the fast engine calibration is stale: run `npm run manager:refit`
//    and paste the printed constants into js/fastsim.js (refit updates fit-stamp.json).
// 2) A small paired-seed full-engine sample at gaps 0 and 8 must agree with the
//    fast engine within tolerance. Default N=30 per gap (~25 s); override with
//    FASTSIM_DRIFT_N=200 for a longer CI/nightly check.
import assert from 'node:assert/strict';
import { game } from './fit.mjs';
import { runFull } from '../js/engine.ts';
import { fastMatch } from '../js/fastsim.js';
import { simAiHash, readStamp } from './fit-hash.mjs';

const hash = simAiHash();
const stamp = readStamp();
assert.equal(
  hash,
  stamp.hash,
  `sim/ai or constants changed since the last fastsim refit (${stamp.refit_at}). ` +
    `Run \`npm run manager:refit\`, paste the constants block into apps/manager/js/fastsim.js, ` +
    `and commit the updated apps/manager/test/fit-stamp.json.`,
);

const N = +process.env.FASTSIM_DRIFT_N || 30;
const TOL = +(process.env.FASTSIM_DRIFT_TOL || 0.2); // win-rate tolerance at each gap
for (const gap of [0, 8]) {
  let full = 0;
  let fast = 0;
  let fastN = 0;
  for (let i = 0; i < N; i++) {
    const [a, b] = game(gap, 5000 + i);
    const seed = 7000 + i;
    full += runFull(a, b, seed).winner === 0 ? 1 : 0;
    // Paired seeds: average fast draws for the same lineup (fast is cheap).
    for (let j = 0; j < 10; j++) {
      fast += fastMatch(a, b, seed * 10 + j).winner === 0 ? 1 : 0;
      fastN++;
    }
  }
  const pf = full / N;
  const pq = fast / fastN;
  console.log(`drift gap ${gap}: n ${N}, full ${(pf * 100).toFixed(1)}%, fast ${(pq * 100).toFixed(1)}%, diff ${((pq - pf) * 100).toFixed(1)} pp`);
  assert.ok(
    Math.abs(pf - pq) <= TOL,
    `fast engine drifted from full engine at gap ${gap}: full ${(pf * 100).toFixed(1)}% vs fast ${(pq * 100).toFixed(1)}% (tolerance ${(TOL * 100).toFixed(0)} pp)`,
  );
}
console.log('fastsim drift guard ok');
