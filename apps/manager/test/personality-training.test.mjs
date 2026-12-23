// Run: npx tsx apps/manager/test/personality-training.test.mjs — hidden 6-stat FM personality, archetypes, evolution, trainEff, focus/maintain, conditionForecast, soloqPlan.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, overall } from '../js/career.js';
import {
  MENTAL_KEYS,
  ensurePeople,
  getMental,
  setMental,
  personalityProfile,
  syncPersonaTags,
  evolvePersonalitiesWeekly,
} from '../js/people.js';
import { develop, setFocus, conditionForecast } from '../js/club.js';
import { bookScrim, cancelScrim } from '../js/scrims.js';
import { setSoloqPlan, getSoloqPlan, applyTeamSoloqPreset } from '../js/soloq.js';
import { rngFrom } from '../js/engine-math.ts';

const rng = rngFrom(123);
const W = createWorld();
newSeason(W);
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
const U = userTeam(W);

// 1. Hidden 6-stat mental attributes: deterministic ensurePeople migration + getMental/setMental
const p0 = W.players[U.starters[0]];
delete p0.mental;
p0.professionalism = 13;
ensurePeople(W, p0);
const snapshot1 = structuredClone(p0.mental);
for (const k of MENTAL_KEYS.filter(x => x !== 'professionalism')) {
  assert.ok(typeof snapshot1[k] === 'number' && snapshot1[k] >= 1 && snapshot1[k] <= 20, `${k} out of range: ${snapshot1[k]}`);
}
delete p0.mental;
ensurePeople(W, p0);
assert.deepEqual(p0.mental, snapshot1, 'ensurePeople mental seeding should be deterministic by player ID');

setMental(p0, 'determination', 25);
assert.equal(getMental(p0, 'determination'), 20, 'setMental clamps to max 20');
setMental(p0, 'temperament', -2);
assert.equal(getMental(p0, 'temperament'), 1, 'setMental clamps to min 1');

// 2. Diverse FM archetypes and NO raw 1-20 numbers in qualitative notes
const setAll = (p, vals) => {
  for (const [k, v] of Object.entries(vals)) setMental(p, k, v);
};
const cases = [
  [{ professionalism: 18, determination: 17, ambition: 16, temperament: 17, loyalty: 17, pressure: 17 }, 'Model Citizen'],
  [{ professionalism: 19, determination: 12, ambition: 11, temperament: 14, loyalty: 11, pressure: 11 }, 'Model Pro'],
  [{ professionalism: 12, determination: 17, ambition: 15, temperament: 11, loyalty: 10, pressure: 11 }, 'Driven'],
  [{ professionalism: 10, determination: 10, ambition: 10, temperament: 10, loyalty: 10, pressure: 10 }, 'Balanced'],
  [{ professionalism: 10, determination: 10, ambition: 10, temperament: 6, loyalty: 10, pressure: 10 }, 'Temperamental'],
  [{ professionalism: 4, determination: 6, ambition: 9, temperament: 9, loyalty: 9, pressure: 9 }, 'Slack'],
];
for (const [vals, expectedLabel] of cases) {
  setAll(p0, vals);
  const pf = personalityProfile(p0);
  assert.equal(pf.label, expectedLabel, `expected ${expectedLabel}, got ${pf.label}`);
  assert.ok(!/\b\d+\s*\/\s*20\b/.test(pf.note), `note must not expose raw /20 numbers: ${pf.note}`);
  assert.ok(!/\b([1-9]|1\d|20)\b/.test(pf.note), `note must not leak raw 1-20 mental numbers: ${pf.note}`);
}

// 3. trainEff spreads growth cleanly in develop(), and attribute focus respects potential cap
const cloneStats = p => Object.fromEntries(['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork'].map(k => [k, p[k]]));
const pFast = W.players[U.starters[0]];
const pSlow = W.players[U.starters[1]];
for (const pl of [pFast, pSlow]) {
  pl.age = 19;
  pl.aim = 55; pl.reflexes = 55; pl.execution = 55;
  pl.decision = 55; pl.positioning = 55; pl.teamwork = 55;
  pl.potential = 90;
  pl.focus = null;
}
setAll(pFast, { professionalism: 19, determination: 18, ambition: 16, temperament: 16, loyalty: 15, pressure: 16 });
setAll(pSlow, { professionalism: 4, determination: 5, ambition: 7, temperament: 6, loyalty: 8, pressure: 7 });
syncPersonaTags(pFast);
syncPersonaTags(pSlow);
assert.ok(personalityProfile(pFast).trainEff > personalityProfile(pSlow).trainEff * 1.4);

const origRand = Math.random;
Math.random = () => 0.5;
try {
  for (let w = 0; w < 6; w++) { develop(W, pFast); develop(W, pSlow); }
} finally {
  Math.random = origRand;
}
const fastGrowth = pFast.growth.at(-1).delta;
const slowGrowth = pSlow.growth.at(-1).delta;
assert.ok(fastGrowth > slowGrowth, `Model Citizen should grow faster than Slack (${fastGrowth} vs ${slowGrowth})`);

// Focus at potential cap grants no bonus
pFast.potential = overall(pFast);
pFast.focus = 'aim';
const aimAtCap = pFast.aim;
Math.random = () => 0.5;
try { develop(W, pFast); } finally { Math.random = origRand; }
assert.equal(pFast.aim, aimAtCap, 'focus should not push stats above potential cap');

// 4. maintain (1 pt) halves age decline for 29yo veteran
const vetA = W.players[U.starters[2]];
const vetB = W.players[U.starters[3]];
for (const v of [vetA, vetB]) {
  v.age = 29;
  v.aim = 75; v.reflexes = 75; v.execution = 75;
  v.decision = 75; v.positioning = 75; v.teamwork = 75;
  v.potential = 75;
  v.focus = null;
}
assert.equal(setFocus(W, vetA.id, 'maintain'), null);
const beforeVetA = cloneStats(vetA), beforeVetB = cloneStats(vetB);
Math.random = () => 0.5;
try { develop(W, vetA); develop(W, vetB); } finally { Math.random = origRand; }
const declineA = beforeVetA.aim - vetA.aim;
const declineB = beforeVetB.aim - vetB.aim;
assert.ok(declineA > 0 && declineB > 0, '29yo players should decline');
assert.ok(Math.abs(declineA / declineB - 0.5) < 0.1, `maintain should halve decline (${declineA} vs ${declineB})`);

// 5. evolvePersonalitiesWeekly drifts young players toward senior leaders/mentors
const young = W.players[U.academy[0] ?? U.starters[4]];
const leader = W.players[U.starters[0]];
young.age = 19;
setMental(young, 'professionalism', 8);
setMental(young, 'temperament', 8);
leader.age = 26;
leader.persona = ['leader', 'mentor'];
setMental(leader, 'professionalism', 19);
setMental(leader, 'temperament', 19);
// Ensure no other low-prof senior leaders distort the average
for (const id of U.players) {
  const pl = W.players[id];
  if (pl && pl.id !== leader.id) pl.persona = (pl.persona ?? []).filter(x => x !== 'leader' && x !== 'mentor');
}
const yProf0 = getMental(young, 'professionalism');
const yTemp0 = getMental(young, 'temperament');
for (let w = 0; w < 30; w++) evolvePersonalitiesWeekly(W, () => 0.01);
assert.ok(getMental(young, 'professionalism') > yProf0, 'young player prof should drift toward senior leader');
assert.ok(getMental(young, 'temperament') > yTemp0, 'young player temp should drift toward senior leader');

// 6. conditionForecast truthfully reflects booked scrims, official matches, soloqPlan extra games, and Dev Lab
const fPlayer = W.players[U.starters[0]];
fPlayer.condition = 80;
fPlayer.professionalism = 10;
delete fPlayer.devLab;
setSoloqPlan(W, fPlayer.id, { offDay: 4, matchDay: 1 });
const baseFc = conditionForecast(W, U, fPlayer, 7);
assert.equal(baseFc.length, 7);

// Add heavy SoloQ volume -> lower forecast
setSoloqPlan(W, fPlayer.id, { offDay: 8, matchDay: 3 });
const highSqFc = conditionForecast(W, U, fPlayer, 7);
assert.ok(highSqFc[6] < baseFc[6], `extra SoloQ should lower 7d condition (${highSqFc[6]} vs ${baseFc[6]})`);

// Add booked scrim -> even lower forecast
const opp = W.teams.find(t => t.id !== U.id && t.region === U.region && t.rep <= U.rep + 15 && t.rep >= U.rep - 25);
const sRes = bookScrim(W, { teamA: U.id, teamB: opp.id, year: W.year, day: W.day + 2, slot: 'PM', games: 5 });
assert.equal(sRes.ok, true);
const scrimFc = conditionForecast(W, U, fPlayer, 7);
assert.ok(scrimFc[6] < highSqFc[6], `booked scrim should lower 7d condition (${scrimFc[6]} vs ${highSqFc[6]})`);
cancelScrim(W, sRes.booking.id, U.id);

// Add active Dev Lab -> Monday tick lowers forecast
fPlayer.devLab = { id: 'role_craft', track: 'role_craft', mentorId: U.starters[1], menteeId: fPlayer.id, weeksLeft: 6, totalWeeks: 6, paused: false };
const labFc = conditionForecast(W, U, fPlayer, 7);
assert.ok(labFc[6] <= highSqFc[6], 'active Dev Lab should not raise 7d condition forecast');
delete fPlayer.devLab;

// 7. setSoloqPlan & applyTeamSoloqPreset preserve individual champ focus
const sP0 = W.players[U.starters[0]];
setSoloqPlan(W, sP0.id, { champ: 'helvar', offDay: 5, matchDay: 2 });
assert.equal(getSoloqPlan(sP0, W).champ, 'helvar');
assert.equal(getSoloqPlan(sP0, W).offDay, 5);
assert.equal(getSoloqPlan(sP0, W).matchDay, 2);

applyTeamSoloqPreset(W, 'grind');
assert.equal(getSoloqPlan(sP0, W).champ, 'helvar', 'team preset must preserve individual champ focus');
assert.equal(getSoloqPlan(sP0, W).offDay, 6, 'grind preset updates offDay to 6');
assert.equal(getSoloqPlan(sP0, W).matchDay, 2, 'grind preset updates matchDay to 2');

applyTeamSoloqPreset(W, 'light');
assert.equal(getSoloqPlan(sP0, W).champ, 'helvar', 'light preset must preserve individual champ focus');
assert.equal(getSoloqPlan(sP0, W).offDay, 2);
assert.equal(getSoloqPlan(sP0, W).matchDay, 0);

console.log('personality-training.test.mjs ok');
