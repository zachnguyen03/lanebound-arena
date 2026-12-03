// Run: npx tsx apps/manager/test/training.test.mjs — training log, sharpness, drill growth, AI training weeks.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, team, sharpness, AI_WEEKS, PLAN_KEYS, planKeyOf, overall } from '../js/career.js';
import { DRILLS, DEFAULT_PLAN, trainingPlan, dailyCondition, develop } from '../js/club.js';

const W = createWorld(); newSeason(W);
setUserTeam(W, W.teams[0].id);
const U = userTeam(W), AI = W.teams.find(t => t.id !== U.id && t.tier === 0);

assert.deepEqual(sharpness({ training: {} }), { dmg: 0, ms: 0, cap: 0, taken: 0 });
assert.equal(sharpness({ training: { log: Array(10).fill('teamfight') } }).dmg, 0.03);
const mixed = ['teamfight', 'teamfight', 'teamfight', 'macro', 'macro', 'vod', 'rest', 'rest', 'rest', 'rest'];
assert.deepEqual(sharpness({ training: { log: mixed } }), { dmg: 0.03, ms: 0, cap: 0.04, taken: -0.01 });
assert.deepEqual(sharpness({ training: { log: ['aggression', 'aim', 'mechanics', 'mental', 'champion'] } }), { dmg: 0.01, ms: 0.01, cap: 0, taken: 0 });

U.training.log = [];
for (let d = 0; d < 21; d++) dailyCondition(W, U, d % 7);
assert.equal(U.training.log.length, 10);
assert.deepEqual(U.training.log.slice(-2), [DEFAULT_PLAN[8], DEFAULT_PLAN[9]]);

// Mental session: +1 morale for starters, clamped to the head coach's bounds.
U.training.plan = Array(10).fill('mental'); U.training.log = [];
const st = U.starters.map(id => W.players[id]); st.forEach(p => { p.morale = 50; });
dailyCondition(W, U, 1);
assert.ok(st.every(p => p.morale === 52), 'two mental sessions, +1 each');
st[0].morale = 100; dailyCondition(W, U, 1);
assert.ok(st[0].morale <= 100);
U.training.plan = null;

// Drills grow only below potential.
const pl = W.players[U.players[0]];
pl.age = 27; pl.focus = null;
pl.potential = overall(pl); const before = { ...pl };
for (let i = 0; i < 4; i++) develop(W, pl);
assert.ok(['aim', 'execution', 'teamwork', 'positioning', 'decision'].every(k => pl[k] === before[k]), 'no drill growth at potential');
assert.equal(pl.growth.length, 4); assert.deepEqual(Object.keys(pl.growth[0]).sort(), ['delta', 'dev', 'week']);
pl.potential = 99; pl.age = 20; develop(W, pl); assert.equal(pl.growth.length, 4);
assert.ok(pl.growth.at(-1).delta > 0, 'drills grow below potential');

// AI training weeks.
assert.deepEqual(trainingPlan(AI, W), AI_WEEKS[planKeyOf(AI.plan)] ?? DEFAULT_PLAN);
for (const k of PLAN_KEYS) { const w = AI_WEEKS[k]; assert.equal(w.length, 10); assert.ok(w.every(d => d in DRILLS)); assert.ok(w.includes('rest')); }
console.log('training ok');
