// Run: npx tsx apps/manager/test/mastery.test.mjs
import assert from 'node:assert/strict';
import { ceiling, adaptMult, poolSize, playStyle, styleFits, memoryFloor, grind, weeklyMastery, stageResult, patchNerf, effMastery } from '../js/mastery.js';
import { ATTRS } from '../js/data.js';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m ?? ''} ${a} !~ ${b}`);
const mk = (o = {}) => ({ role: 'Top', adaptability: 10, prof: {}, ...Object.fromEntries(ATTRS.map(k => [k, 70])), ...o });

// ceiling, adaptMult, poolSize
assert.ok(ceiling(mk()) > 0.9 && ceiling(mk()) <= 1.15);
assert.ok(adaptMult(mk({ adaptability: 20 })) > adaptMult(mk({ adaptability: 1 })));
assert.equal(poolSize(mk({ adaptability: 1 })), 3);
assert.equal(poolSize(mk({ adaptability: 20 })), 7);

// grind: never exceeds ceiling, diminishing gains, missing prof starts at 0.7
{
  const p = mk(), c = ceiling(p);
  let g1, g100, prev = 0.7;
  for (let i = 1; i <= 300; i++) {
    grind(p, 'rhedan', i);
    if (i === 1) g1 = p.prof.rhedan - 0.7;
    if (i === 100) g100 = p.prof.rhedan - prev;
    prev = p.prof.rhedan;
    assert.ok(p.prof.rhedan <= c + 1e-12);
  }
  assert.ok(g1 > 0 && g1 > g100, `gains shrink ${g1} vs ${g100}`);
  assert.equal(p.lastPlayed.rhedan, 300);
  assert.equal(p.peak.rhedan, p.prof.rhedan);
}
// grind cost on others; below floor untouched
{
  const p = mk({ prof: { rhedan: 0.8, brannoch: 1.0, vashti: 0.7 }, peak: { brannoch: 1.0 } });
  grind(p, 'rhedan', 1);
  near(p.prof.brannoch, 1.0 - 0.0008);
  assert.equal(p.prof.vashti, 0.7);
}

// weeklyMastery decay
{
  const p = mk({ prof: { rhedan: 1.0, vashti: 0.7 }, peak: { rhedan: 1.0 }, lastPlayed: { rhedan: 70 } });
  weeklyMastery(p, 100);
  near(p.prof.rhedan, 0.985);
  for (let w = 0; w < 52; w++) weeklyMastery(p, 100 + 7 * w);
  near(p.prof.rhedan, memoryFloor(p, 'rhedan'));
  near(p.prof.rhedan, 0.85);
  assert.equal(p.prof.vashti, 0.7);
  const q = mk({ prof: { rhedan: 1.0 }, peak: { rhedan: 1.0 }, lastPlayed: { rhedan: 95 } });
  weeklyMastery(q, 100);
  assert.equal(q.prof.rhedan, 1.0, 'recent play: no decay');
}
// pool overflow
{
  const ids = ['rhedan', 'brannoch', 'vashti', 'ivo', 'garrow'];
  const p = mk({ adaptability: 1, prof: Object.fromEntries(ids.map(i => [i, 1.0])), peak: Object.fromEntries(ids.map(i => [i, 1.0])), lastPlayed: Object.fromEntries(ids.map(i => [i, 99])) });
  weeklyMastery(p, 100);
  const v = Object.values(p.prof).sort((a, b) => b - a);
  assert.deepEqual(v.slice(0, 3), [1, 1, 1]);
  near(v[3], 0.955); near(v[4], 0.955);
}
// style
assert.equal(playStyle(mk({ aggression: 90 })), 'aggressive');
assert.equal(playStyle(mk({ decision: 90, positioning: 90, execution: 90, aggression: 50, aim: 50, reflexes: 50 })), 'controlled');
assert.equal(playStyle(mk({ teamwork: 90, resilience: 90, aggression: 50, aim: 50, reflexes: 50, decision: 50 })), 'team');
assert.ok(styleFits(mk({ aggression: 90 }), 'rhedan') && !styleFits(mk({ aggression: 90 }), 'brannoch'));
// stage confidence
{
  const p = mk();
  for (let i = 0; i < 5; i++) stageResult(p, 'rhedan', true, 0.5);
  near(p.conf.rhedan, 0.06);
  near(effMastery(p, 'rhedan'), 0.76);
  weeklyMastery(p, 100);
  near(p.conf.rhedan, 0.054);
  stageResult(p, 'vashti', false, 0.1);
  near(p.conf.vashti, -0.015);
}
// patch nerf
for (const [a, f] of [[1, 0.2], [20, 0.08]]) {
  const p = mk({ adaptability: a, prof: { rhedan: 1.0 }, peak: { rhedan: 1.0 } });
  patchNerf(p, 'rhedan');
  near(p.prof.rhedan, 1.0 - 0.15 * f);
  near(p.conf.rhedan, -0.02);
}
console.log('mastery.test ok');

// Task 2: generation + v13 migration
{
  const { createWorld } = await import('../js/world.js');
  const { migrateMasteryV13 } = await import('../js/mastery.js');
  const W = createWorld();
  const ps = Object.values(W.players);
  assert.ok(ps.length > 0);
  for (const p of ps) {
    assert.ok(Number.isInteger(p.adaptability) && p.adaptability >= 1 && p.adaptability <= 20, 'adaptability');
    for (const v of Object.values(p.prof)) assert.ok(v <= ceiling(p) + 1e-9, `prof ${v} > ceiling ${ceiling(p)}`);
    assert.deepEqual(p.peak, p.prof);
    assert.deepEqual(p.conf, {}); assert.deepEqual(p.lastPlayed, {});
  }
  const old = mk({ id: 'p1', prof: { rhedan: 1.2, other: 1.2 } });
  const w12 = { v: 12, players: { p1: old, p2: { id: 'p2', retired: true, prof: {} } } };
  const m = migrateMasteryV13(w12);
  assert.equal(m.v, 13);
  const q = m.players.p1;
  for (const v of Object.values(q.prof)) assert.ok(v <= ceiling(q) + 1e-9);
  assert.deepEqual(q.peak, q.prof);
  assert.deepEqual(q.conf, {}); assert.deepEqual(q.lastPlayed, {});
  assert.ok(q.adaptability >= 4 && q.adaptability <= 18);
  assert.deepEqual(m.players.p2.peak, {});
  console.log('mastery task2 ok');
}

// Task 3: sources routed through mastery.js
{
  const { createWorld, setUserTeam } = await import('../js/career.js');
  const { soloqDaily } = await import('../js/soloq.js');
  const { develop, weekly } = await import('../js/club.js');
  const { patchDay } = await import('../js/meta.js');
  const { CHAMP_IDS } = await import('../js/data.js');
  const W = createWorld();
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  // retired passes through develop/patchDay untouched
  const ret = Object.values(W.players)[0]; ret.retired = true; ret.prof = {}; ret.conf = {};
  const snap = JSON.stringify(ret);
  W.patch = { id: 'x', mods: {}, meta: {}, notes: [{ id: CHAMP_IDS[0], dir: -1 }] };
  patchDay(W);
  assert.equal(JSON.stringify(ret), snap, 'retired untouched by patchDay');
  // nerf hits a mastered champ for an active player
  const act = Object.values(W.players).find(p => !p.retired && p.teamId);
  act.prof[CHAMP_IDS[0]] = ceiling(act); act.peak[CHAMP_IDS[0]] = 0.9;
  const before = act.prof[CHAMP_IDS[0]];
  patchDay(W);
  assert.ok(act.prof[CHAMP_IDS[0]] < before, 'nerf reduces mastery');
  W.patch = null;
  // no AI-club mastery gain on a patch-buffed champ they never played over 4 weeks
  const ai = Object.values(W.players).find(p => !p.retired && p.teamId && p.teamId !== W.userTeamId);
  const buffed = CHAMP_IDS.find(id => !(id in ai.prof));
  if (buffed) {
    W.patch = { id: 'y', mods: {}, meta: { [buffed]: 0.2 }, notes: [] };
    for (let i = 0; i < 4; i++) develop(W, ai);
    assert.ok(!(buffed in ai.prof) || ai.prof[buffed] <= 0.7 + 1e-9, 'no AI patch practice');
    W.patch = null;
  }
  // a player near ceiling gains less than the old +0.006 from solo queue
  const sq = Object.values(W.players).find(p => !p.retired && p.teamId);
  const ch = Object.keys(sq.prof)[0]; sq.prof[ch] = ceiling(sq) - 0.001;
  const b = { ...sq.prof }; sq.prof[ch] = b[ch];
  grind(sq, ch, 1);
  assert.ok(sq.prof[ch] - b[ch] < 0.006);
  // teamless player decays via weekly
  const fa = Object.values(W.players).find(p => !p.retired && !p.teamId);
  if (fa) {
    const id = Object.keys(fa.prof)[0]; if (id) {
      fa.prof[id] = 1.0; fa.peak[id] = 0; fa.lastPlayed = {};
      W.day = 100; weekly(W);
      assert.ok(fa.prof[id] < 1.0, 'teamless decay');
    }
  }
  console.log('mastery task3 ok');
}
