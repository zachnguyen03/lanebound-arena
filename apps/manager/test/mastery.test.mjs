// Run: npx tsx apps/manager/test/mastery.test.mjs
import assert from 'node:assert/strict';
import { ceiling, adaptMult, poolSize, playStyle, styleFits, memoryFloor, grind, weeklyMastery, stageResult, patchNerf, effMastery } from '../js/mastery.js';
import { ATTRS } from '../js/data.js';
import { absDay, MASTERY_CFG } from '../js/mastery.js';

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
  near(p.prof.brannoch, 1.0 - MASTERY_CFG.otherCost);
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
// year boundary: absolute days keep decaying after W.day resets
{
  const p = mk({ prof: { rhedan: 0.97 }, peak: { rhedan: 0.97 }, lastPlayed: { rhedan: absDay({ year: 1, day: 350 }) } });
  for (let w = 0; w < 4; w++) weeklyMastery(p, absDay({ year: 2, day: 7 * w }));
  assert.ok(p.prof.rhedan < 0.97, `decayed across year rollover: ${p.prof.rhedan}`);
  assert.equal(absDay({ year: 2, day: 0 }) - absDay({ year: 1, day: 350 }), 50);
}
// ceiling clamp when overall declines, never below memory floor
{
  const p = mk({ prof: { rhedan: 1.10, vashti: 0.95 }, peak: { rhedan: 1.10, vashti: 0.95 }, lastPlayed: { rhedan: 100, vashti: 100 } });
  for (const k of ATTRS) p[k] = 40;
  weeklyMastery(p, 100);
  assert.ok(p.prof.rhedan <= ceiling(p) + 1e-9, `clamped ${p.prof.rhedan} <= ${ceiling(p)}`);
  assert.ok(p.prof.rhedan >= memoryFloor(p, 'rhedan'));
  assert.ok(p.prof.vashti <= ceiling(p) + 1e-9);
  const q = mk({ prof: { rhedan: 1.10 }, peak: { rhedan: 1.10 }, lastPlayed: { rhedan: 100 } });
  for (const k of ATTRS) q[k] = 40;
  q.peak.rhedan = 1.2; // floor capped at floorMax 0.90 == ceiling min
  weeklyMastery(q, 100);
  assert.ok(q.prof.rhedan >= memoryFloor(q, 'rhedan') - 1e-9);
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
  const { migrateMasteryV13, absDay } = await import('../js/mastery.js');
  const W = createWorld();
  const ps = Object.values(W.players);
  assert.ok(ps.length > 0);
  for (const p of ps) {
    assert.ok(Number.isInteger(p.adaptability) && p.adaptability >= 1 && p.adaptability <= 20, 'adaptability');
    for (const v of Object.values(p.prof)) assert.ok(v <= ceiling(p) + 1e-9, `prof ${v} > ceiling ${ceiling(p)}`);
    assert.deepEqual(p.peak, p.prof);
    assert.deepEqual(p.conf, {});
    assert.deepEqual(Object.keys(p.lastPlayed).sort(), Object.keys(p.prof).filter(k => p.prof[k] >= 0.98).sort(), 'lastPlayed stamped for comfort champs');
    for (const d of Object.values(p.lastPlayed)) assert.equal(d, absDay(W));
  }
  const old = mk({ id: 'p1', prof: { rhedan: 1.2, other: 1.2 } });
  const w12 = { v: 12, year: 5, day: 7, players: { p1: old, p2: { id: 'p2', retired: true, prof: {} } } };
  const m = migrateMasteryV13(w12);
  assert.equal(m.v, 13);
  const q = m.players.p1;
  for (const v of Object.values(q.prof)) assert.ok(v <= ceiling(q) + 1e-9);
  assert.deepEqual(q.peak, q.prof);
  assert.deepEqual(q.conf, {}); assert.deepEqual(q.lastPlayed, { rhedan: 5 * 400 + 7, other: 5 * 400 + 7 });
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
  const { CHAMP_IDS, CHAMPS } = await import('../js/data.js');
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
  // no AI-club mastery gain on a patch-buffed, never-played champion (AI patch practice gone)
  const ai = Object.values(W.players).find(p => !p.retired && p.teamId && p.teamId !== W.userTeamId);
  const buffed = CHAMP_IDS.find(id => CHAMPS[id].roles.includes(ai.role));
  ai.prof[buffed] = 0.8; ai.peak[buffed] = 0.8; ai.lastPlayed[buffed] = absDay(W); // fresh: no decay
  W.patch = { id: 'y', mods: {}, meta: { [buffed]: 0.2 }, notes: [] };
  for (let i = 0; i < 4; i++) develop(W, ai);
  assert.ok(ai.prof[buffed] <= 0.8 + 1e-9, `no AI patch practice: ${ai.prof[buffed]}`);
  W.patch = null;
  // Weekday champion drills were removed from develop(); retired still passes through safely
  const u = W.teams.find(t => t.id === W.userTeamId), up = W.players[u.starters[0]];
  develop(W, up);
  assert.equal(up.champSessions, undefined, 'develop no longer counts removed weekday champion drills');
  develop(W, ret); // weekly() skips retired, but develop must not throw on prof = {}
  assert.deepEqual(ret.prof, {});
  // soloqDaily routes through grind: everyone near ceiling, so any game gains < 0.006
  for (const p of Object.values(W.players)) if (!p.retired) { p.lastPlayed = {}; for (const id of Object.keys(p.prof)) { p.prof[id] = ceiling(p) - 0.001; p.peak[id] = p.prof[id]; } }
  const pre = Object.fromEntries(Object.values(W.players).map(p => [p.id, { ...p.prof }]));
  soloqDaily(W, new Set());
  let played = 0;
  for (const p of Object.values(W.players)) for (const [id, d] of Object.entries(p.lastPlayed ?? {})) if (d === absDay(W) && pre[p.id]?.[id] !== undefined) {
    played++;
    const gain = p.prof[id] - pre[p.id][id];
    assert.ok(gain < 0.006, `soloq gain ${gain}`);
  }
  assert.ok(played > 0, 'soloqDaily ran grind');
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

// Task 4: confidence feeds match mastery, draft reads, and recordGame
{
  const { effProf, formThreat } = await import('../js/draft.js');
  const { createWorld } = await import('../js/career.js');
  const { newSeries, recordGame } = await import('../js/calendar.js');
  const { CHAMP_IDS, CHAMPS, ROLES } = await import('../js/data.js');
  const id = CHAMP_IDS.find(c => CHAMPS[c].roles.includes(ROLES[0])), off = CHAMP_IDS.find(c => !CHAMPS[c].roles.includes(ROLES[0]));
  const p = mk({ prof: { [id]: 1.0, [off]: 1.0 }, conf: { [id]: 0.05, [off]: 0.05 } });
  near(effProf(p, 0, id), 1.05, 'on-role');
  near(effProf(p, 0, off), 1.05 * 0.85, 'off-role');
  near(formThreat({ conf: { [id]: 0.06 } }, id), 0.18, 'formThreat conf');
  near(formThreat({ form: [6], champStats: { [id]: { gp: 5, w: 5 } } }, id), 0, 'no winrate term');

  const W = createWorld();
  const comp = { key: 'tf', kind: 'intl', tier: 0, left: 0 }; W.comps.tf = comp;
  const [a, b] = W.teams.map(t => t.id);
  const s = newSeries(W, comp, a, b, 5, W.day, 'F', 'F');
  const pl = W.players[W.teams[0].starters[0]]; pl.conf = {}; pl.prof[id] = 0.8;
  const before = pl.prof[id];
  const sum = { winner: 0, duration: 900, kills: [1, 0], score: [1, 0], caps: [0, 0], fbSide: 0, mvp: pl.id, players: [{ pid: pl.id, side: 0, role: pl.role, champ: id, k: 1, d: 0, a: 0, obj: 0, dmg: 0, taken: 0, heal: 0, rating: 7 }] };
  try { recordGame(W, s, sum, a, b, { picks: [[], []], bans: [[], []] }); } catch (e) { if (!/stakes|series|seriesDone/i.test(e.message)) throw e; }
  near(pl.conf[id], 0.04, 'final win conf');
  assert.ok(pl.prof[id] > before && pl.prof[id] < before + 0.02, 'prof only by grind');
  console.log('mastery task4 ok');
}

// devlab champ_mastery mentorship gain updates peak/lastPlayed
{
  const { createWorld, setUserTeam } = await import('../js/career.js');
  const { devLabWeekly } = await import('../js/devlab.js');
  const { CHAMP_IDS, CHAMPS } = await import('../js/data.js');
  const W = createWorld(); setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  const t = W.teams.find(x => x.id === W.userTeamId);
  const mentee = W.players[t.starters[0]];
  const mentor = W.players[t.starters[1]];
  const cid = CHAMP_IDS.find(c => CHAMPS[c].roles.includes(mentee.role)) ?? CHAMP_IDS[0];
  mentee.age = 19; mentee.prof = { ...(mentee.prof ?? {}), [cid]: 0.72 };
  mentor.age = 26; mentor.prof = { ...(mentor.prof ?? {}), [cid]: 1.05 };
  mentee.peak = {}; mentee.lastPlayed = {};
  mentee.devLab = { id: 'champ_mastery', track: 'champ_mastery', mentorId: mentor.id, menteeId: mentee.id, champId: cid, weeksLeft: 1, totalWeeks: 6, paused: false };
  devLabWeekly(W, () => 0.5);
  const ids = Object.keys(mentee.lastPlayed);
  assert.ok(ids.includes(cid), 'devlab stamped lastPlayed for mentored champion');
  assert.equal(mentee.lastPlayed[cid], absDay(W));
  assert.ok(mentee.peak[cid] >= mentee.prof[cid]);
  console.log('mastery devlab ok');
}
