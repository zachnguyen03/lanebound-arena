// Run: npx tsx apps/manager/test/gamble-cards.test.mjs — the 8 Gamble cards in the Manager: catalog, ownership, fixed rewards,
// rules text, the full-engine summary events, and the v6 -> v7 save migration.
import assert from 'node:assert/strict';
import { CARDS, CARD_IDS, ROLE_CARDS, TRAIT_CARD, ATTR_CARDS, RENAMED_CARDS, cardView, cardSpec, costOf } from '../js/cards.js';
import { cardHTML } from '../js/ui/cards.js';
import { migrate } from '../js/ui/store.js';
import { SAVE_VERSION } from '../js/world.js';
import { runFull } from '../js/engine.ts';
import { game } from './fit.mjs';

const GAMBLE = ['lone-wolf', 'untouchable', 'clean-sweep', 'glass-cannon', 'duelists-wager', 'bounty-on-your-head', 'kingslayer', 'gatekeeper'];
const REMOVED = ['stubborn', 'bounty-hunter', 'hypercarry', 'spoils-of-war', 'press-the-claim', 'blood-in-the-water', 'long-game', 'last-stand'];

// ids
for (const id of GAMBLE) { assert.ok(CARD_IDS.includes(id), id); assert.equal(CARDS[id].gamble, true); assert.equal(CARDS[id].cost, 3); }
for (const id of REMOVED) assert.ok(!CARD_IDS.includes(id), `${id} still exists`);
assert.deepEqual(Object.keys(RENAMED_CARDS).sort(), [...REMOVED].sort());
assert.ok(Object.values(RENAMED_CARDS).every(id => GAMBLE.includes(id)));
const named = [...Object.values(ROLE_CARDS).flat(), ...Object.values(TRAIT_CARD), ...Object.values(ATTR_CARDS).flat()];
for (const id of named) assert.ok(CARDS[id], `ownership names unknown id ${id}`);
for (const id of GAMBLE) assert.ok(named.includes(id), `${id} is owned by nobody`);

// no rarity scaling
const epic = cardSpec({ id: 'glass-cannon', rarity: 'epic', slot: 2, pid: 'x' }), common = cardSpec({ id: 'glass-cannon', rarity: 'common', slot: 2, pid: 'x' });
assert.deepEqual(epic.effects, common.effects);
assert.deepEqual(epic.upfront, [{ stat: 'max_hp', v: -0.3, target: 'owner' }]);
assert.equal(cardSpec({ id: 'duelists-wager', rarity: 'rare', slot: 2, pid: 'x' }).fail.on, 'duel_lost');
assert.equal(cardSpec({ id: 'clean-sheet', rarity: 'common', slot: 2, pid: 'x' }).fail, undefined);
assert.equal(costOf({ id: 'glass-cannon', rarity: 'epic' }), 3);

// text
for (const id of GAMBLE) for (const rarity of ['common', 'rare', 'epic']) {
  const v = cardView({ id, rarity });
  assert.ok(v.when && v.then, `${id} ${rarity}`);
  assert.doesNotMatch(v.when + v.then + v.fail, /undefined|NaN/, id);
  if (CARDS[id].fail || CARDS[id].upfront) assert.ok(v.fail, `${id} has no fail line`);
}
assert.equal(cardView({ id: 'island-lord', rarity: 'common' }).fail, '');
assert.equal(cardView({ id: 'lone-wolf', rarity: 'common' }).when, 'Holder reaches 1 kill before 0:20');
assert.equal(cardView({ id: 'lone-wolf', rarity: 'common' }).then, 'Holder +100% attack speed for the game');
assert.equal(cardView({ id: 'kingslayer', rarity: 'common' }).then, 'Holder +60% attack speed for the game; enemy Carry −30% attack speed for the game');
assert.equal(cardView({ id: 'glass-cannon', rarity: 'epic' }).fail, 'Risk: holder −30% max HP for the game, met or not');

// a removed or unknown id (old saved replay, v6 config.cards) does not throw: cardView is null, cardHTML is empty
for (const id of [...REMOVED, 'no-such-card']) { assert.equal(cardView({ id, rarity: 'common' }), null, id); assert.equal(cardHTML({ id, rarity: 'common' }), '', id); }

// full-engine event: a loaded gamble card reaches the summary as card or card_fail
let seen = 0;
for (let i = 0; i < 20 && !seen; i++) {
  const [a, b] = game(0, i);
  const full = runFull({ ...a, cards: [cardSpec({ id: 'duelists-wager', rarity: 'common', slot: 2, pid: a.lineup[2].id })] }, b, i + 1);
  seen = full.events.filter(e => (e.type === 'card' || e.type === 'card_fail') && e.id === 'duelists-wager' && e.pid === a.lineup[2].id && e.side === 0).length;
}
assert.ok(seen > 0, 'duelists-wager never reached the summary in 20 games');

// a failed Bounty on Your Head gives the enemy a point: timeline, split and score must agree
let bountyFails = 0;
for (let i = 0; i < 30; i++) {
  const [a, b] = game(0, i);
  const s = runFull({ ...a, cards: [cardSpec({ id: 'bounty-on-your-head', rarity: 'common', slot: 1, pid: a.lineup[1].id })] }, b, i + 1);
  if (!s.events.some(e => e.type === 'card_fail')) continue;
  bountyFails++;
  assert.deepEqual(s.timeline.at(-1).s, s.score, `game ${i}: timeline end vs score`);
  assert.deepEqual([0, 1].map(x => s.split[x].kills + s.split[x].obj), s.score, `game ${i}: split vs score`);
}
assert.ok(bountyFails > 0, 'no Bounty fail in 30 games');

// determinism: same seed and inputs, same summary
{
  const [a, b] = game(0, 3);
  const cards = [cardSpec({ id: 'duelists-wager', rarity: 'common', slot: 2, pid: a.lineup[2].id }), cardSpec({ id: 'bounty-on-your-head', rarity: 'common', slot: 1, pid: a.lineup[1].id })];
  assert.deepEqual(runFull({ ...a, cards }, b, 4), runFull({ ...a, cards }, b, 4));
}

// v6 save migrates
const t = { id: 't1', tier: 0, cash: 500000, players: [], academy: [], starters: [], rest: { 'p1:hypercarry': 2, 'p1:gone': 1 } };
const v6 = { v: 6, year: 2027, day: 0, players: {}, teams: [t], series: { s1: { cards: { [t.id]: ['p1:stubborn', 'p2:long-game'] } } } };
const w = migrate(v6);
assert.equal(w.v, SAVE_VERSION);
assert.ok(SAVE_VERSION >= 8);
assert.deepEqual(w.teams[0].rest, { 'p1:kingslayer': 2 });
assert.deepEqual(w.series.s1.cards.t1, ['p1:untouchable', 'p2:duelists-wager']);
assert.equal(migrate({ v: 5 }), null);
console.log('ok');
