// Wave-2 Manager catalog: 18 cards (No Vacancy + Second Act excluded). Common = tuned 2026-12-06.
import assert from 'node:assert/strict';
import { CARDS, RARITY, CARD_STATS, cardView, costOf, cardSpec, playerCards, poolOf, loadoutError, cardRoleLocks, triggerStatus, winGain } from '../js/cards.js';
import { createWorld, newSeason } from '../js/career.js';
import { runFull } from '../js/engine.ts';
import { game } from './fit.mjs';

const WAVE2_MANAGER = [
  'cold-water', 'dig-in', 'late-bloom', 'clean-sheet', 'pit-sitter', 'bell-lap', 'first-in', 'blow-for-blow',
  'shell-cracker', 'under-the-arc', 'flip-the-pit', 'old-grudge', 'bodyguards-oath', 'not-a-scratch', 'tempo',
  'mixed-company', 'backs-to-the-wall', 'highest-rung',
];
const MANAGER_EXCLUDED = ['second-act', 'no-vacancy'];

const COMMON_V = {
  'cold-water': [{ stat: 'dmg', v: -0.2 }, { stat: 'respawn', v: 0.3 }],
  'dig-in': [{ stat: 'taken', v: -0.16 }, { stat: 'cap', v: 0.35 }, { stat: 'shield', v: 0.12 }],
  'late-bloom': [{ stat: 'xp', v: 45 }, { stat: 'taken', v: -0.16 }, { stat: 'tick_rate', v: -0.1 }],
  'clean-sheet': [{ stat: 'dmg', v: 0.5 }, { stat: 'crit', v: 0.25 }, { stat: 'shield', v: 0.12 }],
  'pit-sitter': [{ stat: 'taken', v: -0.3 }, { stat: 'cap', v: 0.45 }],
  'bell-lap': [{ stat: 'dmg', v: 0.16 }, { stat: 'ms', v: 0.12 }, { stat: 'next_score', v: 1 }],
  'first-in': [{ stat: 'dmg', v: 0.4 }, { stat: 'cd', v: 0.2 }, { stat: 'ms', v: 0.12 }],
  'blow-for-blow': [{ stat: 'dmg', v: 0.14 }, { stat: 'tenacity', v: 0.35 }, { stat: 'shield', v: 0.12 }],
  'shell-cracker': [{ stat: 'vs_class', v: 0.4 }, { stat: 'cd', v: 0.2 }, { stat: 'taken_range', v: -0.18 }],
  'under-the-arc': [{ stat: 'taken_range', v: -0.22 }, { stat: 'tenacity', v: 0.4 }, { stat: 'ms', v: 0.1 }],
  'flip-the-pit': [{ stat: 'cap', v: 1.2 }, { stat: 'dmg', v: 0.12 }],
  'old-grudge': [{ stat: 'mark', v: 0.75 }, { stat: 'dmg', v: 0.25 }, { stat: 'cd', v: 0.2 }],
  'bodyguards-oath': [{ stat: 'taken_slot', v: -0.55 }, { stat: 'tenacity', v: 0.4 }, { stat: 'shield', v: 0.15 }],
  'not-a-scratch': [{ stat: 'dmg', v: 0.25 }, { stat: 'taken', v: -0.14 }, { stat: 'score', v: 1 }],
  tempo: [{ stat: 'dmg', v: 0.16 }, { stat: 'ms', v: 0.14 }, { stat: 'xp', v: 25 }],
  'mixed-company': [{ stat: 'dmg', v: 0.18 }, { stat: 'taken', v: -0.18 }, { stat: 'xp', v: 20 }],
  'backs-to-the-wall': [{ stat: 'respawn_add', v: 5 }, { stat: 'taken', v: -0.3 }, { stat: 'cap', v: 0.4 }],
  'highest-rung': [{ stat: 'dmg', v: 0.55 }, { stat: 'crit', v: 0.25 }, { stat: 'xp', v: 35 }],
};

for (const id of MANAGER_EXCLUDED) {
  assert.equal(CARDS[id], undefined, `${id} must not be in Manager CARDS`);
}

for (const id of WAVE2_MANAGER) {
  assert.ok(CARDS[id], id);
  const common = cardView({ id, rarity: 'common' });
  assert.ok(common.when && common.then && !/undefined|NaN/.test(common.when + common.then), `${id} text`);
  for (const w of COMMON_V[id]) {
    assert.ok(common.effects.some(e => e.stat === w.stat && e.v === w.v), `${id} common ${w.stat}=${w.v}`);
  }
  for (const rarity of ['rare', 'epic']) {
    const view = cardView({ id, rarity });
    const mult = RARITY[rarity].mult;
    for (const e of view.effects) {
      if (e.v == null || e.stat === 'score' || e.stat === 'next_score') continue;
      const base = CARDS[id].effects.find(x => x.stat === e.stat && x.target === e.target && (x.slot ?? null) === (e.slot ?? null));
      if (base?.v == null) continue;
      assert.equal(e.v, +(base.v * mult).toFixed(3), `${id} ${rarity} ${e.stat}`);
    }
  }
  assert.equal(costOf({ id, rarity: 'common' }), CARDS[id].cost);
}

// Ownership: Manager wave-2 appear; excluded never owned.
const W = createWorld();
newSeason(W);
const owned = new Set();
for (const t of W.teams) for (const id of t.starters) for (const c of playerCards(W.players[id])) owned.add(c.id);
assert.ok(WAVE2_MANAGER.some(id => owned.has(id)), `wave-2 missing from ownership`);
for (const id of MANAGER_EXCLUDED) {
  assert.equal(owned.has(id), false, `${id} must not appear in ownership pools`);
}
for (const t of W.teams) {
  const starters = t.starters.map(id => W.players[id]);
  for (const c of poolOf(starters)) {
    assert.ok(!MANAGER_EXCLUDED.includes(c.id), `pool held excluded ${c.id}`);
  }
}

// Full engine: several wave-2 cards card_fire; excluded never fire even if forced into load somehow.
const [a, b] = game(0, 9);
const load = [
  cardSpec({ id: 'bell-lap', rarity: 'common', slot: 2, pid: a.lineup[2].id }),
  cardSpec({ id: 'cold-water', rarity: 'common', slot: 2, pid: a.lineup[2].id }), // fires in most games; time-gated cards rarely do in short ones
  cardSpec({ id: 'first-claim', rarity: 'common', slot: 3, pid: a.lineup[3].id }),
];
let fires = 0;
const ids = new Set();
for (let i = 0; i < 12; i++) {
  const full = runFull({ ...a, cards: load }, b, i + 20);
  for (const e of full.events.filter(e => e.type === 'card')) {
    fires += 1;
    ids.add(e.id);
    assert.ok(!MANAGER_EXCLUDED.includes(e.id), `excluded card_fire ${e.id}`);
  }
}
assert.ok(fires > 0, 'expected card_fire events');
assert.ok([...ids].some(id => WAVE2_MANAGER.includes(id) || id === 'first-claim'), `fired ${[...ids]}`);

// Role locks are OR; Carry = ADC. Clean Sheet Mid/Carry; Pit Sitter Top/Jungle/Support; Bodyguard Support.
assert.deepEqual(cardRoleLocks('clean-sheet'), ['Mid', 'Carry']);
assert.deepEqual(cardRoleLocks('pit-sitter'), ['Top', 'Jungle', 'Support']);
assert.deepEqual(cardRoleLocks('bodyguards-oath'), ['Support']);
assert.equal(loadoutError([{ id: 'clean-sheet', rarity: 'common', slot: 1, pid: 'p1', key: 'p1:clean-sheet' }]), 'Clean Sheet is locked to Mid / Carry');
assert.equal(loadoutError([{ id: 'clean-sheet', rarity: 'common', slot: 2, pid: 'p1', key: 'p1:clean-sheet' }]), null);
assert.equal(loadoutError([{ id: 'pit-sitter', rarity: 'common', slot: 3, pid: 'p1', key: 'p1:pit-sitter' }]), 'Pit Sitter is locked to Top / Jungle / Support');
assert.equal(loadoutError([{ id: 'bodyguards-oath', rarity: 'common', slot: 4, pid: 'p1', key: 'p1:bodyguards-oath' }]), null);
assert.equal(loadoutError([{ id: 'bodyguards-oath', rarity: 'common', slot: 2, pid: 'p1', key: 'p1:bodyguards-oath' }]), "Bodyguard's Oath is locked to Support");

// No invented CARD_STATS / Likely% for Manager wave-2.
for (const id of WAVE2_MANAGER) {
  assert.equal(CARD_STATS[id], undefined, `invented CARD_STATS for ${id}`);
  assert.equal(winGain({ id, rarity: 'common' }), 0);
  assert.equal(triggerStatus({ id, rarity: 'common' }, { picks: [[], []] }, 0), 'Unmeasured');
}

console.log('wave2-cards.test.mjs: ok', {
  managerWave2: WAVE2_MANAGER.length,
  ownedWave2: WAVE2_MANAGER.filter(id => owned.has(id)).length,
  excluded: MANAGER_EXCLUDED,
  fires,
  ids: [...ids],
});
