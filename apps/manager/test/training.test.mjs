// Run: npx tsx apps/manager/test/training.test.mjs — training log, sharpness, drill growth, AI training weeks.
import assert from 'node:assert/strict';
import { PLAN_PRESETS } from '../js/data.js';
import { createWorld, newSeason, setUserTeam, userTeam, team, sharpness, coachFit, passiveCards, engineTeam, starterPlayers, AI_WEEKS, PLAN_KEYS, planKeyOf, overall } from '../js/career.js';
import { DRILLS, DEFAULT_PLAN, trainingPlan, dailyCondition, develop } from '../js/club.js';

const W = createWorld(); newSeason(W);
setUserTeam(W, W.teams[0].id);
const U = userTeam(W), AI = W.teams.find(t => t.id !== U.id && t.tier === 0);

assert.deepEqual(sharpness({ training: {} }), { dmg: 0, ms: 0, cap: 0, taken: 0 });
assert.equal(sharpness({ training: { log: Array(10).fill('teamfight') } }).dmg, 0.006);
const mixed = ['teamfight', 'teamfight', 'teamfight', 'macro', 'macro', 'vod', 'rest', 'rest', 'rest', 'rest'];
assert.deepEqual(sharpness({ training: { log: mixed } }), { dmg: 0.006, ms: 0, cap: 0.06, taken: -0.002 });
assert.deepEqual(sharpness({ training: { log: ['aggression', 'aim', 'mechanics', 'mental', 'champion'] } }), { dmg: 0.002, ms: 0.015, cap: 0, taken: 0 });

// Daily condition provides baseline recovery (drills removed from active gameplay; fatigue comes from scrims/matches/SoloQ/Dev Lab).
U.training.log = [];
const condStart = W.players[U.starters[0]].condition = 80;
dailyCondition(W, U, 1); // weekday: +4
assert.equal(W.players[U.starters[0]].condition, condStart + 4, 'weekday baseline recovery is +4');
dailyCondition(W, U, 0); // weekend: +7
assert.equal(W.players[U.starters[0]].condition, condStart + 11, 'weekend baseline recovery is +7');
assert.equal(U.training.log.length, 0, 'dailyCondition no longer logs weekday drills');
const st = U.starters.map(id => W.players[id]); st.forEach(p => { p.morale = 50; });
dailyCondition(W, U, 1);
assert.ok(st.every(p => p.morale === 50), 'dailyCondition no longer applies mental drill morale');
U.training.plan = null;

// Drills grow only below potential.
const pl = W.players[U.players[0]];
pl.age = 25; pl.focus = null;
pl.potential = overall(pl); const before = { ...pl };
for (let i = 0; i < 4; i++) develop(W, pl);
assert.ok(['aim', 'execution', 'teamwork', 'positioning', 'decision'].every(k => pl[k] === before[k]), 'no drill growth at potential');
assert.equal(pl.growth.length, 4); assert.deepEqual(Object.keys(pl.growth[0]).sort(), ['delta', 'dev', 'week']);
pl.potential = 99; pl.age = 20; develop(W, pl); assert.equal(pl.growth.length, 4);
assert.ok(pl.growth.at(-1).delta > 0, 'drills grow below potential');

// AI training weeks.
assert.deepEqual(trainingPlan(AI, W), AI_WEEKS[planKeyOf(AI.plan)] ?? DEFAULT_PLAN);
for (const k of PLAN_KEYS) { const w = AI_WEEKS[k]; assert.equal(w.length, 10); assert.ok(w.every(d => d in DRILLS)); assert.ok(w.includes('rest')); }

// Passive cards: coach fit + sharpness.
import { CHAMPS } from '../js/data.js';
import { poolOf, bestLoadout, cardSpec, loadoutError } from '../js/cards.js';
import { runFull } from '../js/engine.ts';
U.staff.head.style.plan = 'early'; U.training.log = [];
U.plan = structuredClone(PLAN_PRESETS.early);
assert.ok(coachFit(U).fit);
assert.ok(coachFit(U).dmg > 0);
U.plan = { ...structuredClone(PLAN_PRESETS.early), focus: 'Mid', protect: true, name: 'Custom' };
assert.ok(coachFit(U).fit, 'custom tweaks still fit');
U.plan = structuredClone(PLAN_PRESETS.scale);
assert.deepEqual([coachFit(U).fit, coachFit(U).want], [false, 'early']);
assert.deepEqual(passiveCards(U, U.plan), [], 'no fit, no log: nothing');
U.plan = structuredClone(PLAN_PRESETS.early);
assert.deepEqual(passiveCards(U, U.plan).map(c => c.id), ['passive:fit']);
U.training.log = Array(10).fill('teamfight');
const pc = passiveCards(U, U.plan);
assert.deepEqual(pc.map(c => c.id), ['passive:fit', 'passive:training']);
assert.ok(pc.every(c => c.passive && c.owner === 'mid' && c.effects.length === 0 && c.upfront.every(e => e.stat && Number.isFinite(e.v))));
for (const log of [[], ['mental'], ['rest'], Array(10).fill('vod')]) { U.training.log = log; passiveCards(U, U.plan).forEach(c => c.upfront.forEach(e => assert.ok(!Number.isNaN(e.v)))); }
const P5 = U.starters.map(id => Object.keys(CHAMPS).find(c => CHAMPS[c].roles?.includes(W.players[id].role)) ?? Object.keys(CHAMPS)[0]);
const keep = U.staff.head; U.staff.head = null;
assert.deepEqual([coachFit(U).fit, coachFit(U).want, coachFit(U).dmg], [false, null, 0]);
assert.ok(!passiveCards(U, U.plan).some(c => c.id === 'passive:fit'));
U.staff.head = keep;
const et = engineTeam(W, U, P5, U.plan, []);
assert.equal(et.cards.filter(c => c.id === 'passive:fit').length, 1);
{
  const loaded = bestLoadout(poolOf(starterPlayers(W, U)), [], U.plan, null);
  assert.ok(loaded.length > 0 && !loadoutError(loaded));
  const e2 = engineTeam(W, U, P5, U.plan, loaded);
  assert.deepEqual(e2.cards.filter(c => !c.passive), loaded.map(cardSpec), 'loaded cards unchanged by passives');
  assert.ok(e2.cards.some(c => c.id === 'passive:fit'));
}
W.classic = true;
assert.equal(engineTeam(W, U, P5, U.plan, []).cards.map(c => c.id).join(), 'passive:fit,passive:training', 'classic: passives only, no tactic cards');
W.classic = false;
{
  const picks = P5;
  const a = engineTeam(W, U, picks, U.plan, []), b = engineTeam(W, AI, picks, AI.plan, []);
  const r = runFull(a, b, 7, {});
  assert.ok(r.events.length > 0 && !r.events.some(e => e.type === 'card' && String(e.id).startsWith('passive:')));
}
console.log('training ok');
