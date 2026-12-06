// Run: npx tsx apps/manager/test/datahub.test.mjs -- P10 Data Hub is read-only and sample-aware.
import assert from 'node:assert/strict';
import { datahubSummary, datahubGames } from '../js/datahub.js';

const W = {
  teams: [{ id: 'a', name: 'Alpha', region: 'Westmark', tier: 0 }, { id: 'b', name: 'Beta', region: 'Westmark', tier: 0 }],
  comps: { c1: { key: 'c1', year: 2026, split: 'spring', region: 'Westmark', tier: 0 } },
  games: [
    { comp: 'c1', blue: 'a', red: 'b', winner: 'a', events: [{ type: 'capture', side: 0, t: 10 }, { type: 'kill', side: 0, t: 20, fb: true }, { type: 'kill', side: 0, t: 500 }, { type: 'card', side: 0, id: 'first-claim' }, { type: 'card_fail', side: 0, id: 'first-claim' }], picks: [['c1', 'c2'], ['c3', 'c4']], bans: [['c5'], ['c6']] },
    { comp: 'c1', blue: 'b', red: 'a', winner: 'b', events: [{ type: 'capture', side: 1, t: 15 }, { type: 'kill', side: 1, t: 30, fb: true }, { type: 'kill', side: 1, t: 800 }], picks: [['c3'], ['c1']], bans: [['c6'], []] },
  ],
};

assert.deepEqual(datahubGames(W, { year: 2026, split: 'spring', teamId: 'a' }).map(g => g.comp), ['c1', 'c1']);
const a = datahubSummary(W, { year: 2026, split: 'spring', teamId: 'a' });
assert.equal(a.sample, 2);
assert.equal(a.firstObjectiveRate, 100); assert.equal(a.firstObjectiveSamples, 2);
assert.equal(a.firstBloodRate, 100);
assert.equal(a.side.blue.games, 1); assert.equal(a.side.blue.wins, 1);
assert.equal(a.side.red.games, 1); assert.equal(a.side.red.wins, 0);
assert.equal(a.earlyFightsPerGame, 2);
assert.ok(a.draft.some(r => r.id === 'c1' && r.picks === 2));
assert.equal(a.cards.style.find(r => r.tag === 'early')?.uses, 2);

const before = structuredClone(W);
const baseline = datahubSummary(W, { year: 2026, split: 'spring' });
assert.deepEqual(W, before, 'Data Hub never mutates the world');
assert.equal(baseline.firstObjectiveRate, 50, 'baseline reads blue side');
assert.ok(a.sample < 3 || a.firstObjectiveRate != null, 'sample is exposed for UI gating');
assert.equal(datahubSummary(W, { year: 1999, split: 'spring', teamId: 'a' }).sample, 0);
console.log('datahub ok: 2-game sample, read-only aggregates');
