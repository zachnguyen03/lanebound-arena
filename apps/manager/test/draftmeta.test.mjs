import assert from 'node:assert/strict';
import { DRAFT_CFG, trueWinRates, readMeta } from '../js/draftmeta.js';
import { newPatch } from '../js/meta.js';
import { CHAMP_IDS } from '../js/data.js';

const [X, Y] = CHAMP_IDS, Z = CHAMP_IDS[2];
const mkWorld = () => {
  const games = [];
  for (let i = 0; i < 100; i++) games.push({ pt: 'p1', comp: 'c', blue: 'a', red: 'b', winner: i < 70 ? 'a' : 'b', picks: [[X], [Y]], bans: [[], []] });
  // X is on blue and wins 70; Y is on red and wins the other 30.
  return { year: 1, patch: { id: 'p1', mods: {}, meta: {} }, comps: { c: { tier: 0 } }, games };
};
const W = mkWorld(), t = { id: 't1' };
const tw = trueWinRates(W);
assert.ok(Math.abs(tw[X] - (70 + 20 * 0.5) / 120) < 1e-9);
assert.ok(Math.abs(tw[Y] - (30 + 20 * 0.5) / 120) < 1e-9);
assert.equal(readMeta(W, t, 1)[X], tw[X] - 0.5);

// weak read: noisy but stable, varies with team and patch
const r0 = readMeta(W, t, 0);
assert.ok(CHAMP_IDS.some(id => Math.abs(r0[id] - (tw[id] - 0.5)) > 0));
assert.deepEqual(readMeta(W, t, 0), r0);
const other = readMeta(W, { id: 't2' }, 0), W2 = { ...W, patch: { ...W.patch, id: 'p2' } };
assert.ok(CHAMP_IDS.some(id => other[id] !== r0[id]));
assert.ok(CHAMP_IDS.some(id => readMeta(W2, t, 0)[id] !== r0[id]));

// weak read lags toward the prior (error bounded by ERR_SD*sqrt(3))
const Wp = mkWorld(); Wp.patch.prior = { [X]: 0.5 };
const lag = (70 + 60 * 0.5) / 160 - 0.5, band = DRAFT_CFG.ERR_SD * Math.sqrt(3);
assert.ok(Math.abs(readMeta(Wp, t, 0)[X] - lag) <= band + 1e-9);
assert.ok(lag > 0 && lag < readMeta(Wp, t, 1)[X], 'weak read is pulled toward the prior');

// fallbacks
assert.ok(Math.abs(readMeta({ patch: { meta: { [X]: 0.1 } } }, {}, 1)[X] - DRAFT_CFG.PATCH_TO_WR * 0.1) < 1e-12);
const e = readMeta({}, {}, 0.5);
assert.ok(CHAMP_IDS.every(id => Number.isFinite(e[id])));

// newPatch snapshots the outgoing true win rates
const Wn = mkWorld(), expect = trueWinRates(Wn);
newPatch(Wn, () => 0.5);
assert.deepEqual(Wn.patch.prior, expect);
// A nerf across newPatch lowers the estimate; the patch term is not counted twice
{
  const Wq = { year: 1, day: 0, teams: [], games: [], comps: {}, players: {}, patch: { id: 'p0', mods: { [X]: { hp: -0.2 } }, meta: { [X]: -0.2 } } };
  const before = trueWinRates(Wq)[X];
  newPatch(Wq, () => 0.5);
  assert.equal(Wq.patch.priorMeta[X], -0.2);
  const m = Wq.patch.meta[X];
  assert.ok(Math.abs(trueWinRates(Wq)[X] - (before + DRAFT_CFG.PATCH_TO_WR * (m - -0.2))) < 1e-9);
  Wq.patch.mods[X] = { hp: -0.25 }; Wq.patch.meta[X] = m - 0.05;
  assert.ok(trueWinRates(Wq)[X] < before + DRAFT_CFG.PATCH_TO_WR * (m + 0.2), 'further nerf lowers the estimate');
}
console.log('draftmeta ok');
