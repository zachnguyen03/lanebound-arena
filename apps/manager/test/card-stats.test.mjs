// Run: npx tsx apps/manager/test/card-stats.test.mjs — P6 card loadout, outcome, and score-swing aggregates.
import assert from 'node:assert/strict';
import { cardGameRecord, cardRows } from '../js/card-stats.js';
import { cardSpec } from '../js/cards.js';
import { runFull } from '../js/engine.ts';
import { fastMatch } from '../js/fastsim.js';
import { game } from './fit.mjs';

const W = {
  players: { p1: { name: 'Alpha' }, p2: { name: 'Beta' }, p3: { name: 'Gamma' } },
  games: [
    {
      id: 1, comp: 'c1', blue: 'blue', red: 'red', winner: 'blue', fast: false,
      cards: {
        scored: true,
        loadouts: [
          { side: 0, id: 'island-lord', pid: 'p1', name: 'Alpha', rarity: 'common' },
          { side: 0, id: 'triple-threat', pid: 'p2', name: 'Beta', rarity: 'common' },
          { side: 1, id: 'island-lord', pid: 'p3', name: 'Gamma', rarity: 'common' },
        ],
        events: [
          { t: 20, type: 'card', side: 0, id: 'island-lord', pid: 'p1', score: 2, enemy_score: 1 },
          { t: 30, type: 'card_fail', side: 0, id: 'triple-threat', pid: 'p2', score: 0, enemy_score: 1 },
          { t: 40, type: 'card_fail', side: 1, id: 'island-lord', pid: 'p3', score: 0, enemy_score: 2 },
        ],
      },
    },
    // A legacy game without card data must be ignored safely.
    { id: 2, comp: 'c1', blue: 'blue', red: 'red', winner: 'red' },
  ],
};

const rows = cardRows(W, ['c1']);
const island = rows.find(r => r.id === 'island-lord');
const triple = rows.find(r => r.id === 'triple-threat');
assert.ok(island && triple, 'card rows');
assert.equal(island.loads, 2);
assert.equal(island.fires, 1);
assert.equal(island.expired, 1);
assert.equal(island.fireRate, 50);
assert.equal(island.firedWinPct, 100);
assert.equal(island.expiredWinPct, 0);
assert.equal(island.avgSwing, -0.5);
assert.deepEqual(island.holders.map(h => h.name), ['Alpha', 'Gamma']);
assert.equal(triple.loads, 1);
assert.equal(triple.fireRate, 0);
assert.equal(triple.firedWinPct, null);
assert.equal(triple.expiredWinPct, 100);
assert.equal(triple.avgSwing, -1);

// An event-only record is counted as a loadout, so older partial records still work.
const partial = {
  players: W.players,
  games: [{
    id: 3, comp: 'c2', blue: 'blue', red: 'red', winner: 'red',
    cards: { events: [{ t: 10, type: 'card', side: 0, id: 'island-lord', pid: 'p1', score: 3, enemy_score: 0 }] },
  }],
};
const partialRow = cardRows(partial, ['c2'])[0];
assert.equal(partialRow.loads, 1);
assert.equal(partialRow.fires, 1);
assert.equal(partialRow.firedWinPct, 0);
assert.equal(partialRow.avgSwing, 3);

const legacyEvent = {
  players: W.players,
  games: [{
    id: 4, comp: 'c3', blue: 'blue', red: 'red', winner: 'blue',
    cards: { events: [{ t: 10, type: 'card', side: 0, id: 'island-lord', pid: 'p1' }] },
  }],
};
assert.equal(cardRows(legacyEvent, ['c3'])[0].avgSwing, 0);

// Persistence keeps the holder name and the enemy score from a failed card.
const saved = cardGameRecord(W, {
  fast: false,
  events: [
    { t: 12, type: 'card_fail', side: 0, id: 'island-lord', pid: 'p1', enemy_score: 2 },
    { t: 13, type: 'card_fail', side: 0, id: 'passive:fit', pid: '', enemy_score: 0 },
  ],
}, [{ side: 0, id: 'island-lord', pid: 'p1', rarity: 'common' }]);
assert.equal(saved.scored, true);
assert.equal(saved.loadouts[0].name, 'Alpha');
assert.equal(saved.events.length, 1);
assert.equal(saved.events[0].enemy_score, 2);

// The statistical engine records every non-fire as an explicit expiry.
const [a, b] = game(0, 7);
const cold = cardSpec({ id: 'cold-water', rarity: 'common', slot: 2, pid: a.lineup[2].id });
const fast = fastMatch({ ...a, cards: [cold] }, b, 5);
assert.ok(fast.events.some(e => e.type === 'card_fail' && e.id === 'cold-water' && e.pid === a.lineup[2].id));
assert.ok(!fast.events.some(e => e.type === 'card' && e.id === 'cold-water'));

// Full-engine failed events retain the enemy score used for the point swing.
let failed = null;
for (let i = 0; i < 24 && !failed; i++) {
  const [x, y] = game(0, i);
  // No catalog card hands the enemy a point on failure any more, so the spec is inline.
  const repeatFail = { id: 'repeat-fail-test', owner: 'jungle', trigger: { on: 'alive', t: 90 }, effects: [{ stat: 'as', v: 1, target: 'owner' }], fail: { on: 'holder_death', repeat: true, until: 90, effects: [{ stat: 'score', v: 1, target: 'enemy' }] }, rarity: 'common', lv: 1, pid: x.lineup[1].id };
  failed = runFull({ ...x, cards: [repeatFail] }, y, i + 1).events.find(e => e.type === 'card_fail');
}
assert.ok(failed, 'expected a card failure');
assert.equal(failed.enemy_score, 1);

console.log('card-stats.test.mjs: ok');
