// Run: npx tsx apps/manager/test/mentorship.test.mjs — Dev Lab mentorship eligibility, preview, 3 tracks, negative rub-off, pause/resume, AI parity.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, overall, allPlayers } from '../js/career.js';
import {
  DEV_LAB_MAX_AGE,
  DEV_LAB_MAX_ACTIVE,
  DEV_LAB_WEEKS,
  MENTOR_TRACKS,
  eligibleMentees,
  eligibleMentors,
  mentorTeachableChamps,
  mentorshipPreview,
  enrollMentorship,
  cancelDevLab,
  devLabWeekly,
  aiMentorshipWeekly,
  activeLabPlayers,
} from '../js/devlab.js';
import { setMental, getMental, syncPersonaTags, personalityProfile } from '../js/people.js';
import { applyHealthStatus, healthDaily } from '../js/health.js';
import { rngFrom } from '../js/engine-math.ts';

const rng = rngFrom(7);
const W = createWorld();
newSeason(W);
const u0 = W.teams.find(t => t.tier === 0 && (t.players.length + t.academy.length) >= 8);
setUserTeam(W, u0.id);
const U = userTeam(W);

// Ensure clean roster: 3 young mentees (<=20) and 3 eligible mentors (>=24)
const roster = allPlayers(W, U);
for (const p of roster) { delete p.devLab; delete p.health; delete p.loan; }
const [m1, m2, m3, y1, y2, y3] = roster;
m1.age = 26; m1.role = 'Mid';
m2.age = 25; m2.role = 'Carry';
m3.age = 27; m3.role = 'Top';
y1.age = 18; y1.role = 'Mid'; y1.potential = 90;
y2.age = 20; y2.role = 'Carry'; y2.potential = 90;
y3.age = 19; y3.role = 'Top'; y3.potential = 90;

// Clear any other <=20 age confusion for clean assertions on m1/y1
assert.equal(DEV_LAB_MAX_AGE, 20);
assert.ok(eligibleMentees(W, U).some(p => p.id === y1.id));
assert.ok(eligibleMentees(W, U).some(p => p.id === y2.id));
assert.ok(!eligibleMentees(W, U).some(p => p.id === m1.id), '26yo cannot be a mentee');
assert.ok(eligibleMentors(W, U, y1.id).some(p => p.id === m1.id));

// Too old mentee rejected
const oldMentee = enrollMentorship(W, { mentorId: m1.id, menteeId: m2.id, trackId: 'role_craft' }, U.id);
assert.equal(oldMentee.ok, false);
assert.match(oldMentee.msg, /20 or under/);

// Too young / low OVR mentor rejected
y3.age = 21;
const youngMentor = enrollMentorship(W, { mentorId: y3.id, menteeId: y1.id, trackId: 'role_craft' }, U.id);
assert.equal(youngMentor.ok, false);
assert.match(youngMentor.msg, /Mentor must be aged/);
y3.age = 19;

// 1. Champion Mastery track + preview
m1.prof = { ...(m1.prof ?? {}), helvar: 1.05 };
y1.prof = { ...(y1.prof ?? {}), helvar: 0.72 };
// Set mentor as Model Pro for clean positive preview
setMental(m1, 'professionalism', 19);
setMental(m1, 'determination', 17);
setMental(m1, 'temperament', 16);
syncPersonaTags(m1);
const teachable = mentorTeachableChamps(m1, y1);
assert.ok(teachable.includes('helvar'));

const prevChamp = mentorshipPreview(W, m1.id, y1.id, 'champ_mastery', 'helvar');
assert.ok(prevChamp.score >= 58, `expected strong compatibility for role-matched Model Pro mentor, got ${prevChamp.score}`);
assert.equal(prevChamp.warnings.length, 0);

const en1 = enrollMentorship(W, { mentorId: m1.id, menteeId: y1.id, trackId: 'champ_mastery', champId: 'helvar' }, U.id);
assert.equal(en1.ok, true, en1.msg);

// 2. Role Craft track
m2.aim = 88; m2.execution = 86; m2.decision = 85;
y2.aim = 60; y2.execution = 62; y2.decision = 61;
const en2 = enrollMentorship(W, { mentorId: m2.id, menteeId: y2.id, trackId: 'role_craft' }, U.id);
assert.equal(en2.ok, true, en2.msg);

// Max 2 active enforced
const en3Fail = enrollMentorship(W, { mentorId: m3.id, menteeId: y3.id, trackId: 'role_craft' }, U.id);
assert.equal(en3Fail.ok, false);
assert.match(en3Fail.msg, /At most 2 active/);

// Advance 6 weeks to complete both champ_mastery and role_craft
const helvarBefore = y1.prof.helvar;
const aimBefore = y2.aim;
const execBefore = y2.execution;
const decBefore = y2.decision;
for (let w = 0; w < DEV_LAB_WEEKS; w++) devLabWeekly(W, rng);
assert.equal(y1.devLab, undefined, 'champ_mastery completed after 6 weeks');
assert.ok(y1.prof.helvar > helvarBefore + 0.04, `helvar mastery should grow (${helvarBefore} -> ${y1.prof.helvar})`);
assert.equal(y2.devLab, undefined, 'role_craft completed after 6 weeks');
assert.ok(y2.aim > aimBefore && y2.execution > execBefore && y2.decision > decBefore, 'role_craft attributes should grow');
assert.ok((U.devLabHistory ?? []).length >= 2, 'completed mentorships recorded in team history');

// 3. Personality track — POSITIVE rub-off
setMental(m1, 'professionalism', 19);
setMental(m1, 'determination', 18);
setMental(m1, 'ambition', 16);
setMental(m1, 'temperament', 17);
setMental(m1, 'loyalty', 17);
setMental(m1, 'pressure', 17);
syncPersonaTags(m1);

setMental(y1, 'professionalism', 8);
setMental(y1, 'determination', 8);
setMental(y1, 'temperament', 8);
syncPersonaTags(y1);
const profBeforePos = getMental(y1, 'professionalism');
const detBeforePos = getMental(y1, 'determination');
const enPos = enrollMentorship(W, { mentorId: m1.id, menteeId: y1.id, trackId: 'personality' }, U.id);
assert.equal(enPos.ok, true, enPos.msg);
for (let w = 0; w < DEV_LAB_WEEKS; w++) devLabWeekly(W, rng);
assert.ok(getMental(y1, 'professionalism') > profBeforePos, 'positive mentor raises mentee professionalism');
assert.ok(getMental(y1, 'determination') > detBeforePos, 'positive mentor raises mentee determination');

// 4. Personality track — NEGATIVE rub-off warning & downward drift
setMental(m3, 'professionalism', 4);
setMental(m3, 'determination', 5);
setMental(m3, 'temperament', 4);
setMental(m3, 'loyalty', 5);
syncPersonaTags(m3);
const m3Prof = personalityProfile(m3);
assert.equal(m3Prof.tier, 'bad', `expected bad tier mentor, got ${m3Prof.label} (${m3Prof.tier})`);

const prevNeg = mentorshipPreview(W, m3.id, y3.id, 'personality');
assert.ok(prevNeg.warnings.some(w => /negative mentality rub-off/i.test(w)), `expected negative rub-off warning, got: ${prevNeg.warnings}`);

setMental(y3, 'professionalism', 14);
setMental(y3, 'determination', 14);
setMental(y3, 'temperament', 14);
syncPersonaTags(y3);
const profBeforeNeg = getMental(y3, 'professionalism');
const enNeg = enrollMentorship(W, { mentorId: m3.id, menteeId: y3.id, trackId: 'personality' }, U.id);
assert.equal(enNeg.ok, true, enNeg.msg);
for (let w = 0; w < DEV_LAB_WEEKS; w++) devLabWeekly(W, rng);
assert.ok(getMental(y3, 'professionalism') < profBeforeNeg, 'Slack/Volatile mentor drags mentee professionalism down');

// 5. Injury pauses mentorship instead of deleting, and resumes on recovery
const enPause = enrollMentorship(W, { mentorId: m1.id, menteeId: y1.id, trackId: 'role_craft' }, U.id);
assert.equal(enPause.ok, true);
assert.equal(y1.devLab.paused, false);
assert.equal(y1.devLab.weeksLeft, DEV_LAB_WEEKS);

applyHealthStatus(W, y1, 'wrist_strain', 3);
assert.ok(y1.devLab, 'injury must pause, NOT delete devLab');
assert.equal(y1.devLab.paused, true, 'devLab.paused should be true while injured');
devLabWeekly(W, rng);
assert.equal(y1.devLab.weeksLeft, DEV_LAB_WEEKS, 'paused mentorship must not decrement weeksLeft');

// Recover via healthDaily ticks
for (let d = 0; d < 3; d++) healthDaily(W);
assert.equal(y1.health, undefined);
assert.equal(y1.devLab.paused, false, 'devLab should auto-resume on recovery');
devLabWeekly(W, rng);
assert.equal(y1.devLab.weeksLeft, DEV_LAB_WEEKS - 1, 'resumed mentorship advances normally');

// Cancel cleans up
const cRes = cancelDevLab(W, y1.id);
assert.equal(cRes.ok, true);
assert.equal(y1.devLab, undefined);

// 6. AI mentorship parity enrolls AI youth pairings
const aiTeams = W.teams.filter(t => t.id !== U.id);
for (const t of aiTeams) for (const p of allPlayers(W, t)) delete p.devLab;
aiMentorshipWeekly(W, rng);
const totalAiActive = aiTeams.reduce((n, t) => n + activeLabPlayers(W, t).length, 0);
assert.ok(totalAiActive > 0, 'aiMentorshipWeekly should enroll AI youth pairings');
for (const t of aiTeams) {
  assert.ok(activeLabPlayers(W, t).length <= DEV_LAB_MAX_ACTIVE, `${t.name} exceeds max active mentorships`);
}

console.log('mentorship.test.mjs ok');
