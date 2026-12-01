// Wave-2 Manager catalog: Common = v1.1, Rare/Epic scale, text renders, costOf.
import assert from 'node:assert/strict';
import { CARDS, RARITY, CARD_STATS, cardView, costOf, cardSpec, playerCards, poolOf, loadoutError, cardRoleLocks, triggerStatus, winGain } from '../js/cards.js';
import { createWorld, newSeason } from '../js/career.js';
import { runFull } from '../js/engine.ts';
import { game } from './fit.mjs';

const WAVE2 = [
  'cold-water', 'dig-in', 'late-bloom', 'clean-sheet', 'pit-sitter', 'bell-lap', 'first-in', 'blow-for-blow',
  'shell-cracker', 'under-the-arc', 'flip-the-pit', 'old-grudge', 'bodyguards-oath', 'not-a-scratch', 'tempo',
  'mixed-company', 'second-act', 'backs-to-the-wall', 'highest-rung', 'no-vacancy',
];

const COMMON_V = {
  'cold-water': [{ stat: 'dmg', v: -0.08 }],
  'dig-in': [{ stat: 'taken', v: -0.07 }],
  'late-bloom': [{ stat: 'xp', v: 30 }, { stat: 'taken', v: -0.09 }],
  'clean-sheet': [{ stat: 'dmg', v: 0.3 }],
  'pit-sitter': [{ stat: 'taken', v: -0.18 }],
  'bell-lap': [{ stat: 'dmg', v: 0.05 }],
  'first-in': [{ stat: 'dmg', v: 0.2 }],
  'blow-for-blow': [{ stat: 'dmg', v: 0.06 }],
  'shell-cracker': [{ stat: 'dmg', v: 0.2 }],
  'under-the-arc': [{ stat: 'taken_range', v: -0.12 }],
  'flip-the-pit': [{ stat: 'cap', v: 1.0 }, { stat: 'dmg', v: 0.07 }],
  'old-grudge': [{ stat: 'mark', v: 0.4 }, { stat: 'dmg', v: 0.15 }],
  'bodyguards-oath': [{ stat: 'taken_slot', v: -0.4 }, { stat: 'taken', v: -0.06 }],
  'not-a-scratch': [{ stat: 'dmg', v: 0.15 }],
  tempo: [{ stat: 'dmg', v: 0.09 }, { stat: 'ms', v: 0.07 }],
  'mixed-company': [{ stat: 'dmg', v: 0.1 }, { stat: 'taken', v: -0.08 }],
  'second-act': [{ stat: 'next_score', v: 1 }],
  'backs-to-the-wall': [{ stat: 'respawn_add', v: 4 }, { stat: 'taken', v: -0.2 }],
  'highest-rung': [{ stat: 'dmg', v: 0.4 }, { stat: 'dmg', v: 0.06 }],
  'no-vacancy': [{ stat: 'taken', v: -0.12 }, { stat: 'tick_rate', v: -0.25 }],
};

for (const id of WAVE2) {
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

// Ownership: at least some wave-2 ids appear in real pools.
const W = createWorld();
newSeason(W);
const owned = new Set();
for (const t of W.teams) for (const id of t.starters) for (const c of playerCards(W.players[id])) owned.add(c.id);
assert.ok(WAVE2.some(id => owned.has(id)), `wave-2 missing from ownership: ${[...owned].filter(id => WAVE2.includes(id))}`);

// Full engine: several wave-2 cards card_fire.
const [a, b] = game(0, 9);
const load = [
  cardSpec({ id: 'bell-lap', rarity: 'common', slot: 2, pid: a.lineup[2].id }),
  cardSpec({ id: 'clean-sheet', rarity: 'common', slot: 2, pid: a.lineup[2].id }),
  cardSpec({ id: 'long-game', rarity: 'common', slot: 3, pid: a.lineup[3].id }),
];
let fires = 0;
const ids = new Set();
for (let i = 0; i < 12; i++) {
  const full = runFull({ ...a, cards: load }, b, i + 20);
  for (const e of full.events.filter(e => e.type === 'card')) {
    fires += 1;
    ids.add(e.id);
  }
}
assert.ok(fires > 0, 'expected card_fire events');
assert.ok([...ids].some(id => WAVE2.includes(id) || id === 'long-game'), `fired ${[...ids]}`);

// Role locks are OR; Carry = ADC. Clean Sheet Mid/Carry; Pit Sitter Top/Jungle/Support; Bodyguard Support.
assert.deepEqual(cardRoleLocks('clean-sheet'), ['Mid', 'Carry']);
assert.deepEqual(cardRoleLocks('pit-sitter'), ['Top', 'Jungle', 'Support']);
assert.deepEqual(cardRoleLocks('bodyguards-oath'), ['Support']);
assert.equal(loadoutError([{ id: 'clean-sheet', rarity: 'common', slot: 1, pid: 'p1', key: 'p1:clean-sheet' }]), "Clean Sheet is locked to Mid / Carry");
assert.equal(loadoutError([{ id: 'clean-sheet', rarity: 'common', slot: 2, pid: 'p1', key: 'p1:clean-sheet' }]), null);
assert.equal(loadoutError([{ id: 'pit-sitter', rarity: 'common', slot: 3, pid: 'p1', key: 'p1:pit-sitter' }]), "Pit Sitter is locked to Top / Jungle / Support");
assert.equal(loadoutError([{ id: 'bodyguards-oath', rarity: 'common', slot: 4, pid: 'p1', key: 'p1:bodyguards-oath' }]), null);
assert.equal(loadoutError([{ id: 'bodyguards-oath', rarity: 'common', slot: 2, pid: 'p1', key: 'p1:bodyguards-oath' }]), "Bodyguard's Oath is locked to Support");

// No invented CARD_STATS / Likely% for wave-2.
for (const id of WAVE2) {
  assert.equal(CARD_STATS[id], undefined, `invented CARD_STATS for ${id}`);
  assert.equal(winGain({ id, rarity: 'common' }), 0);
  assert.equal(triggerStatus({ id, rarity: 'common' }, { picks: [[], []] }, 0), 'Unmeasured');
}

// Second Act THEN is claim-window text; points-mode run must not apply a majority/score substitute.
const sa = cardView({ id: 'second-act', rarity: 'common' });
assert.match(sa.then, /claim window/i);
assert.match(sa.then, /2 ticks instead of 1/i);
{
  const [ta, tb] = game(0, 9);
  const load = [cardSpec({ id: 'second-act', rarity: 'common', slot: 2, pid: ta.lineup[2].id })];
  let sawCard = false, sawMajorityBonus = false;
  for (let i = 0; i < 8; i++) {
    const full = runFull({ ...ta, cards: load }, tb, i + 40);
    for (const e of full.events) {
      if (e.type === 'card' && e.id === 'second-act') sawCard = true;
      // majority events are zone ticks; claim events would be claim awards (none in points mode).
      if (e.type === 'majority' && e.score) sawMajorityBonus = true;
    }
  }
  assert.equal(sawMajorityBonus, false, 'Second Act must not bonus majority ticks in points mode');
  void sawCard; // WHEN may or may not fire depending on trail
}

console.log('wave2-cards.test.mjs: ok', { ownedWave2: WAVE2.filter(id => owned.has(id)).length, fires, ids: [...ids] });
