// Per-patch analytics archive: frozen snapshots, 6-month retention, arena filtering, historical tier lists, legacy backfill.
import assert from 'node:assert/strict';
import { createWorld, setUserTeam, newPatch, patchStats, patchDataset, tierList, prunePatchArchive, PATCH_RETENTION_DAYS } from '../js/career.js';
import { CHAMP_IDS } from '../js/data.js';

let seed = 24680;
const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const game = (i, pt, arena = 'sanctum') => {
  const picks = [CHAMP_IDS.slice(0, 5), CHAMP_IDS.slice(5, 10)];
  const pl = [];
  for (let side = 0; side < 2; side++) picks[side].forEach((id, j) => {
    pl.push([`p${side}${j}`, id, 2 + j, 1, 4, 20, 4000 + i * 100, 6 + (side === 0 ? 0.2 : -0.2), 3000, id === 'wenna' ? 800 : 0]);
  });
  return { id: 5000 + i, comp: 'test', year: 2026, day: 0, blue: 'A', red: 'B', winner: i % 2 ? 'A' : 'B', dur: 180, picks, bans: [[], []], pt, arena, pl };
};

// 1. Real newPatch freezes the outgoing patch and historical selection reads its own stats.
{
  const W = createWorld();
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  W.patch = { id: '26.1', year: W.year, day: 0, mods: { [CHAMP_IDS[0]]: { hp: 0.05 } }, meta: { [CHAMP_IDS[0]]: 0.05 }, notes: [] };
  W.patches = [{ id: '26.1', year: W.year, day: 0, notes: [] }];
  W.games = [game(0, '26.1'), game(1, '26.1', 'ember'), game(2, '26.1')];
  const prevStats = patchStats(W, '26.1');
  const p = newPatch(W, rng);
  assert.notEqual(p.id, '26.1');
  assert.ok(W.patchArchive?.['26.1'], 'outgoing patch archived');
  const frozen = W.patchArchive['26.1'];
  assert.equal(frozen.stats.n, 3);
  assert.equal(frozen.stats.rows[CHAMP_IDS[0]].picks, prevStats.rows[CHAMP_IDS[0]].picks);
  assert.deepEqual(frozen.mods[CHAMP_IDS[0]], { hp: 0.05 });
  assert.equal(frozen.stats.arenas.ember.n, 1);

  const hist = patchDataset(W, '26.1');
  assert.equal(hist.available, true);
  assert.equal(hist.current, false);
  assert.equal(hist.n, 3);
  const histEmber = patchDataset(W, '26.1', { arena: 'ember' });
  assert.equal(histEmber.n, 1);
  const histTier = tierList(W, { patchId: '26.1' });
  assert.ok(histTier.every(r => r.games === 3));

  // Backfill a legacy save: archive missing, games still present -> reconstructed.
  delete W.patchArchive['26.1'];
  const backfilled = patchDataset(W, '26.1');
  assert.equal(backfilled.available, true);
  assert.equal(backfilled.n, 3);

  // Unknown old patch is explicitly unavailable rather than showing live numbers.
  const missing = patchDataset(W, '20.9');
  assert.equal(missing.available, false);
  assert.equal(missing.n, 0);

  // 6-month calendar retention: old patches pruned, current + recent kept.
  W.patches = [
    { id: '20.1', year: W.year - 2, day: 0, notes: [] },
    { id: '26.1', year: W.year, day: 0, notes: [] },
    { id: p.id, year: p.year, day: p.day, notes: p.notes ?? [] },
  ];
  W.patchArchive['20.1'] = { id: '20.1', year: W.year - 2, day: 0, mods: {}, meta: {}, notes: [], stats: frozen.stats };
  W.patchArchive[p.id] = { ...frozen, id: p.id, year: W.year, day: W.day };
  W.year = W.year + 1; W.day = PATCH_RETENTION_DAYS + 5;
  prunePatchArchive(W);
  assert.equal(W.patchArchive['20.1'], undefined, 'older than six months pruned');
  assert.ok(W.patchArchive[p.id], 'live patch retained');
  assert.ok(W.patches.some(x => x.id === p.id), 'live patch history retained');
  assert.ok(!W.patches.some(x => x.id === '20.1'), 'expired patch history pruned');
}

console.log('patch-archive ok');
