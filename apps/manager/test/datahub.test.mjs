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

// Fast-simmed / recorded games (no g.events on W.games; uses g.fc, g.fb, g.ek, g.cards.events)
const Wfast = {
  teams: [{ id: 'a', name: 'Alpha', region: 'Westmark', tier: 0 }, { id: 'b', name: 'Beta', region: 'Westmark', tier: 0 }],
  comps: { c1: { key: 'c1', year: 2027, split: 'spring', region: 'Westmark', tier: 0 } },
  games: [
    { id: 1, comp: 'c1', blue: 'a', red: 'b', winner: 'a', dur: 210, kills: [8, 5], fb: 0, fc: 0, ek: 4, fast: true, picks: [['c1', 'c2'], ['c3', 'c4']], bans: [['c9'], ['c8']], cards: { loadouts: [], events: [{ t: 30, type: 'card', side: 0, id: 'first-claim' }, { t: 210, type: 'card_fail', side: 1, id: 'clear-speed' }], scored: false } },
    { id: 2, comp: 'c1', blue: 'b', red: 'a', winner: 'a', dur: 200, kills: [6, 9], fb: 1, fc: 0, ek: 6, fast: true, picks: [['c3', 'c4'], ['c1', 'c2']], bans: [['c9'], ['c7']], cards: { loadouts: [], events: [{ t: 45, type: 'card', side: 1, id: 'first-claim' }], scored: false } },
    { id: 3, comp: 'c1', blue: 'a', red: 'b', winner: 'b', dur: 240, kills: [4, 7], fb: 1, fc: 1, ek: 2, fast: true, picks: [['c1', 'c5'], ['c3', 'c6']], bans: [['c9'], ['c8']], cards: { loadouts: [], events: [{ t: 240, type: 'card_fail', side: 0, id: 'first-claim' }], scored: false } },
  ],
};
const fa = datahubSummary(Wfast, { year: 2027, split: 'spring', teamId: 'a' });
assert.equal(fa.sample, 3);
assert.equal(fa.firstObjectiveSamples, 3);
assert.equal(fa.firstObjectiveRate, 33.3);
assert.equal(fa.firstBloodSamples, 3);
assert.equal(fa.firstBloodRate, 66.7);
assert.equal(fa.earlyFightsPerGame, 4);
assert.equal(fa.cards.style.find(r => r.tag === 'early')?.uses, 3);
assert.equal(fa.cards.style.find(r => r.tag === 'early')?.rate, 66.7);
assert.ok(fa.draft.some(r => r.id === 'c9' && r.bans === 3 && r.picks === 0 && r.winPct === null), 'banned-only champions appear in draft clusters');

console.log('datahub ok: 2-game sample, fast-sim records, read-only aggregates');
