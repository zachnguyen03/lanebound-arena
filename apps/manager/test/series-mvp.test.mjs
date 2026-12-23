// Run: npx tsx apps/manager/test/series-mvp.test.mjs
// Series MVP: winner-only rating aggregation, tie-breaks, result-only fallback, Finals MVP agreement,
// and bracket card rendering.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, simTo, team, CFG, seriesMvpOf, currentSplit, REGIONS } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
import { state } from '../js/ui/state.js';
import { competitions } from '../js/ui/comps.js';

CFG.simDetail = 'fast';
const fast = async ps => ps.map(p => runPayload({ ...p, fast: true }));

// 1. Helper unit tests (synthetic games): winner-only, rating mean, tie-breaks, fallback.
{
  const row = (pid, rating, st = {}) => [pid, 'champ', st.k ?? 0, st.d ?? 0, st.a ?? 0, st.obj ?? 0, st.dmg ?? 0, rating, st.taken ?? 0, st.heal ?? 0];
  const side = list => Array.from({ length: 5 }, (_, i) => {
    const x = list[i];
    return x ? row(x.pid, x.rating, x) : row(`fill${i}`, 1, {});
  });
  const game = (id, winnerSide, mvp, blue, red) => ({ id, blue: 'A', red: 'B', winner: winnerSide === 0 ? 'A' : 'B', mvp, pl: [...side(blue), ...side(red)] });

  // Only players on the series-winning side count; losing side's 10.0 is ignored.
  const W1 = { games: [game(1, 0, 'p1', [{ pid: 'p1', rating: 8.0 }, { pid: 'p2', rating: 9.0 }], [{ pid: 'p3', rating: 10.0 }])], players: {} };
  assert.equal(seriesMvpOf(W1, { winner: 'A', games: [1] }), 'p2', 'winner-side highest rating');
  const W1r = { games: [game(1, 1, 'p3', [{ pid: 'p1', rating: 9.9 }], [{ pid: 'p2', rating: 8.0 }, { pid: 'p3', rating: 9.0 }])], players: {} };
  assert.equal(seriesMvpOf(W1r, { winner: 'B', games: [1] }), 'p3', 'red-side winner aggregation');

  // Equal mean rating -> more game MVPs wins (even against a lower stable id).
  const mkMvp = (id, mvp) => game(id, 0, mvp, [{ pid: 'p9', rating: 8.0 }, { pid: 'p2', rating: 8.0 }], []);
  const W2 = { games: [mkMvp(1, 'p9'), mkMvp(2, 'p9'), mkMvp(3, 'p2')], players: {} };
  assert.equal(seriesMvpOf(W2, { winner: 'A', games: [1, 2, 3] }), 'p9', 'game MVP count tie-break');

  // Equal rating + MVP -> secondary stats (damage), then stable id.
  const W3 = { games: [game(1, 0, null, [{ pid: 'p9', rating: 8.0, dmg: 900 }, { pid: 'p2', rating: 8.0, dmg: 500 }], [])], players: {} };
  assert.equal(seriesMvpOf(W3, { winner: 'A', games: [1] }), 'p9', 'secondary damage tie-break');
  const W4 = { games: [game(1, 0, null, [{ pid: 'p9', rating: 8.0, dmg: 500 }, { pid: 'p2', rating: 8.0, dmg: 500 }], [])], players: {} };
  assert.equal(seriesMvpOf(W4, { winner: 'A', games: [1] }), 'p2', 'stable lower id tie-break');

  // Fallback: result-only games (pl absent) count game MVPs on series wins, preferring the winning team.
  const W5 = {
    games: [
      { id: 1, blue: 'A', red: 'B', winner: 'A', mvp: 'p2', pl: null },
      { id: 2, blue: 'A', red: 'B', winner: 'A', mvp: 'p2', pl: null },
      { id: 3, blue: 'A', red: 'B', winner: 'A', mvp: 'p1', pl: null },
      { id: 4, blue: 'A', red: 'B', winner: 'B', mvp: 'p9', pl: null },
    ],
    players: { p1: {}, p2: {}, p9: {} },
  };
  assert.equal(seriesMvpOf(W5, { winner: 'A', games: [1, 2, 3, 4] }), 'p2', 'fallback game MVP count');

  // Unavailable/no telemetry returns null gracefully.
  assert.equal(seriesMvpOf({ games: [], players: {} }, { winner: 'A', games: [99] }), null);
}

// 2. Real spring playoffs + promotion series: every completed Bo3/Bo5 has a winner-side Series MVP,
//    each final series MVP is the Finals MVP, and lower-tier result-only series use the fallback.
const W = createWorld();
newSeason(W);
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
await simTo(W, fast, { until: { year: W.year, day: 120 }, autoUser: true });

const poComps = Object.values(W.comps).filter(c => c.year === W.year && c.kind === 'playoffs' && c.done);
assert.ok(poComps.length > 0, 'spring playoffs completed');
let checked = 0, fallbackSeries = 0;
const rosterOf = tid => {
  const t = team(W, tid);
  return new Set([...(t?.starters ?? []), ...(t?.players ?? [])]);
};
for (const po of poComps) {
  const series = Object.values(W.series).filter(s => s.comp === po.key && s.winner && s.bestOf >= 3);
  assert.ok(series.length > 0, `${po.name} has completed Bo3/Bo5 series`);
  for (const s of series) {
    checked++;
    assert.ok(s.mvp && W.players[s.mvp], `${po.name} ${s.label} has Series MVP`);
    assert.ok(rosterOf(s.winner).has(s.mvp), `${po.name} ${s.label} MVP belongs to winner`);
    assert.equal(seriesMvpOf(W, s), s.mvp, `${po.name} ${s.label} helper agrees with stored MVP`);
    assert.ok(s.mvpWhy, `${po.name} ${s.label} stores mvpWhy`);
    const anyPl = s.games.some(gid => W.games.find(g => g.id === gid)?.pl);
    if (!anyPl) fallbackSeries++;
  }
  const final = W.series[po.matches.at(-1).sid];
  assert.ok(final.winner, `${po.name} final completed`);
  assert.equal(final.mvp, po.finalsMvp, `${po.name} final series MVP matches Finals MVP`);
  assert.ok(po.finalsWhy, `${po.name} Finals MVP why populated`);
}
assert.ok(checked > 0, 'playoff series checked');
assert.ok(fallbackSeries > 0, 'lower-tier AI playoff series exercised result-only fallback');

// Promotion series (Bo5) also get a winner-side Series MVP.
const promos = Object.values(W.comps).filter(c => c.kind === 'promo' && c.year === W.year && c.done);
assert.ok(promos.length > 0, 'promotion series completed');
for (const c of promos) {
  const s = W.series[c.matches[0].sid];
  assert.ok(s.winner && s.bestOf >= 3);
  assert.ok(s.mvp && rosterOf(s.winner).has(s.mvp), `${c.name} promo Series MVP belongs to winner`);
}

// Regular-season Bo1 league games are excluded.
const leagueSeries = Object.values(W.series).filter(s => s.winner && s.bestOf === 1 && W.comps[s.comp]?.kind === 'league');
assert.ok(leagueSeries.length > 0);
assert.ok(leagueSeries.every(s => s.mvp === undefined), 'league Bo1 series have no Series MVP');

// 3. UI: bracket match cards show the stored Series MVP.
{
  const sp = currentSplit(W);
  const r = REGIONS.indexOf(W.teams.find(t => t.id === W.userTeamId).region);
  const po = W.comps[`${W.year}-${sp}-po-${r}`] ?? null;
  if (po) {
    state.W = W; state.rerender = () => {};
    const el = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    competitions(el, {}, 'bracket');
    const final = W.series[po.matches.at(-1).sid];
    if (final?.mvp) {
      const name = W.players[final.mvp].name;
      assert.ok(el.innerHTML.includes('★ MVP'), 'bracket match card renders series MVP badge');
      assert.ok(el.innerHTML.includes(name), 'bracket match card renders series MVP name');
    }
  }
}

console.log(`series-mvp ok (${checked} playoff series, ${fallbackSeries} fallback)`);
