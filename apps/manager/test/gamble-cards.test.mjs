// Run: npx tsx apps/manager/test/gamble-cards.test.mjs — the 9 Gamble cards in the Manager: catalog, ownership, fixed rewards,
// rules text, the full-engine summary events, and the v6 -> v7 save migration.
import assert from 'node:assert/strict';
import { CARDS, CARD_IDS, ROLE_CARDS, TRAIT_CARD, ATTR_CARDS, RENAMED_CARDS, OVERLOAD_INELIGIBLE, bestLoadout, cardView, cardSpec, costOf } from '../js/cards.js';
import { rShapeHitsMultipleEnemies } from '../../../sim/ability_mods.ts';
import { KITS } from '../../../data/champions/kits.ts';
import { cardHTML } from '../js/ui/cards.js';
import { migrate } from '../js/ui/store.js';
import { SAVE_VERSION } from '../js/world.js';
import { runFull } from '../js/engine.ts';
import { game } from './fit.mjs';

const GAMBLE = ['lone-wolf', 'glass-cannon', 'duelists-wager', 'overclock', 'rivals-claim', 'spell-thief', 'selfless-pact', 'tilt-proof', 'overload'];
const REMOVED = ['stubborn', 'bounty-hunter', 'hypercarry', 'spoils-of-war', 'press-the-claim', 'blood-in-the-water', 'long-game', 'last-stand', 'untouchable', 'bounty-on-your-head', 'kingslayer', 'gatekeeper', 'clean-sweep'];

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
assert.equal(cardSpec({ id: 'duelists-wager', rarity: 'rare', slot: 2, pid: 'x' }).fail.on, 'deadline');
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

// ownership
assert.deepEqual(ROLE_CARDS.Top, ['island-lord', 'overclock']);
assert.deepEqual(ROLE_CARDS.Jungle, ['clear-speed', 'rivals-claim']);
assert.deepEqual(ROLE_CARDS.Carry, ['spell-thief', 'second-wind']);
assert.equal(TRAIT_CARD['Hot-headed'], 'tilt-proof');
assert.equal(TRAIT_CARD['Team player'], 'selfless-pact');
assert.ok(ATTR_CARDS.execution.includes('overload') && ATTR_CARDS.decision.includes('overload'));
assert.equal(cardSpec({ id: 'overclock', rarity: 'common', slot: 0, pid: 'x' }).upfront, undefined);
for (const id of ['overload']) assert.equal(cardSpec({ id, rarity: 'common', slot: 0, pid: 'x' }).upfront_until_fire, true);
assert.equal(cardSpec({ id: 'tilt-proof', rarity: 'common', slot: 0, pid: 'x' }).upfront_until_fire, undefined);
assert.equal(cardView({ id: 'tilt-proof', rarity: 'common' }).then, 'Holder respawn time −50% for the game, respawns with its Ultimate ready and 4 s of free skill casts');
assert.equal(cardView({ id: 'overclock', rarity: 'common' }).then, 'Holder +50% to every skill: damage, area, healing, shields and effect durations for the game');
assert.equal(CARDS.overload.art, 'crosshair'); assert.equal(CARDS.overload.sky, 'teal');

// rules text
for (const id of GAMBLE) {
  const v = cardView({ id, rarity: 'common' });
  // Overclock has no risk line since 2026-12-14 (no upfront, no fail).
  for (const k of id === 'overclock' ? ['when', 'then'] : ['when', 'then', 'fail']) { assert.ok(v[k], `${id}.${k} empty`); assert.ok(!/undefined|NaN/.test(v[k]), `${id}.${k}: ${v[k]}`); }
}
assert.ok(cardView({ id: 'overload', rarity: 'common' }).when.includes('Not for single-target, self or ally Ultimates'));
assert.ok(cardView({ id: 'rivals-claim', rarity: 'common' }).fail.includes('If the enemy jungler kills the holder first, they get the reward'));

// Overload's ineligible list mirrors the sim
assert.deepEqual([...OVERLOAD_INELIGIBLE].sort(), Object.keys(KITS).filter(c => !rShapeHitsMultipleEnemies(c)).sort());
const pcard = (id, champ) => ({ id, rarity: 'common', key: `p:${id}`, pid: 'p', slot: 3, champ });
assert.ok(!bestLoadout([pcard('overload', 'mirren')], [], undefined, undefined).length);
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

// a failed Rival's Claim: timeline, split and score must stay consistent
let rivalsFails = 0;
for (let i = 0; i < 30; i++) {
  const [a, b] = game(0, i);
  const s = runFull({ ...a, cards: [cardSpec({ id: 'rivals-claim', rarity: 'common', slot: 1, pid: a.lineup[1].id })] }, b, i + 1);
  if (!s.events.some(e => e.type === 'card_fail')) continue;
  rivalsFails++;
  assert.deepEqual(s.timeline.at(-1).s, s.score, `game ${i}: timeline end vs score`);
  assert.deepEqual([0, 1].map(x => s.split[x].kills + s.split[x].obj), s.score, `game ${i}: split vs score`);
}
assert.ok(rivalsFails > 0, 'no Rivals Claim fail in 30 games');

// determinism: same seed and inputs, same summary
{
  const [a, b] = game(0, 3);
  const cards = [cardSpec({ id: 'duelists-wager', rarity: 'common', slot: 2, pid: a.lineup[2].id }), cardSpec({ id: 'rivals-claim', rarity: 'common', slot: 1, pid: a.lineup[1].id })];
  assert.deepEqual(runFull({ ...a, cards }, b, 4), runFull({ ...a, cards }, b, 4));
}

// v6 save migrates
const t = { id: 't1', tier: 0, cash: 500000, players: [], academy: [], starters: [], rest: { 'p1:kingslayer': 2, 'p1:gone': 1 } };
const v6 = { v: 6, year: 2027, day: 0, players: {}, teams: [t], series: { s1: { cards: { [t.id]: ['p1:untouchable', 'p2:long-game'] } } } };
const w = migrate(v6);
assert.equal(w.v, SAVE_VERSION);
assert.ok(SAVE_VERSION >= 8);
assert.deepEqual(w.teams[0].rest, { 'p1:spell-thief': 2 });
assert.deepEqual(w.series.s1.cards.t1, ['p1:overclock', 'p2:duelists-wager']);
const v6b = { ...v6, series: { s1: { cards: { t1: ['p1:stubborn'] } } }, teams: [{ ...t, rest: {} }] };
assert.deepEqual(migrate(v6b).series.s1.cards.t1, ['p1:overclock']);
const v10 = { v: 10, year: 2027, day: 0, players: {}, teams: [{ ...t, rest: { 'blue-p1:untouchable': 1 } }], series: {} };
assert.deepEqual(migrate(v10).teams[0].rest, { 'blue-p1:overclock': 1 });
assert.equal(migrate({ v: 5 }), null);
console.log('ok');
