// Adaptive opponents: AI clubs read the user's most-played doctrine and may answer with its counter before the game.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, team, planHabit, matchPlan, scoutReport, draftPrefs, gameJob, playedDoctrine } from '../js/career.js';
import { CHAMP_IDS, PLAN_PRESETS, clonePlan } from '../js/data.js';
import { RULE_BY_ID, compFit, doctrineOfPlan } from '../js/strategy.js';

const W = createWorld();
setUserTeam(W, W.teams[0].id);
newSeason(W);
const U = userTeam(W), s = Object.values(W.series).find(x => x.a === U.id || x.b === U.id), opp = team(W, s.a === U.id ? s.b : s.a);
opp.plan = clonePlan(PLAN_PRESETS.scale);
const analytics = v => { for (const c of [opp.staff.head, opp.staff.analyst]) if (c) { c.attrs = { ...c.attrs, analytics: v }; c._ratingRef = c.rating; } };
const play = docs => { W.games = docs.map((d, i) => ({ id: i, year: W.year, blue: i % 2 ? opp.id : U.id, red: i % 2 ? U.id : opp.id, picks: [[], []], docs: i % 2 ? ['siege', d] : [d, 'siege'] })); };
// Five champions that suit / do not suit a doctrine.
const byFit = doc => [...CHAMP_IDS].sort((a, b) => compFit([b], doc) - compFit([a], doc));
const suits = byFit('starve').slice(0, 5), clashes = byFit('starve').slice(-5);
assert.ok(compFit(suits, 'starve') >= 58 && compFit(clashes, 'starve') < 58, 'fixture drafts');
// Share of games in which the opponent swaps plan, over many series ids.
const rate = picks => { let n = 0; for (let i = 0; i < 400; i++) n += matchPlan(W, { ...s, id: `x${i}` }, opp, picks) !== opp.plan; return n / 400; };

// 1. Habit: needs 3 games and a 60% share, and only the last 8 count.
play([]); assert.equal(planHabit(W, U), null);
play(['hunt', 'hunt']); assert.equal(planHabit(W, U), null, 'two games are not a habit');
play(['hunt', 'starve', 'hunt', 'starve']); assert.equal(planHabit(W, U), null, 'mixing plans hides you');
play([...Array(8).fill('hunt'), ...Array(8).fill('starve')]);
assert.deepEqual(planHabit(W, U), { doctrine: 'starve', n: 8, of: 8 }, 'old habits fade');
W.games.push({ id: 99, blue: U.id, red: opp.id }); assert.equal(planHabit(W, U).of, 8, 'games saved before this feature are skipped');

// 2. Sharp scouts answer with the counter more often than weak ones; weak drafts for it stop them.
play(Array(8).fill('hold_the_pit'));
analytics(20); const sharp = rate(suits);
analytics(1); const weak = rate(suits);
assert.ok(sharp > 0.9 && weak > 0.2 && weak < 0.45, `sharp ${sharp}, weak ${weak}`);
analytics(20);
assert.equal(doctrineOfPlan(matchPlan(W, s, opp, suits)), 'starve');
assert.ok(matchPlan(W, s, opp, suits).rules.every(r => !RULE_BY_ID[r].then.doctrine), 'no rule abandons the counter');
assert.equal(matchPlan(W, s, opp, suits).name, matchPlan(W, s, opp, suits).name, 'same game, same decision');
assert.equal(draftPrefs(W, opp, matchPlan(W, s, opp)).doctrine, 'starve', 'it drafts for the counter, not for its usual plan');
assert.equal(draftPrefs(W, opp).doctrine, 'siege');
assert.equal(rate(clashes), 0, 'no swap when the draft does not suit it');
assert.equal(opp.plan.name, PLAN_PRESETS.scale.name, 'the club keeps its own plan');

// 3. Nobody adapts to Siege (it has no counter), to the user's own club, or in AI-only games.
play(Array(8).fill('siege')); assert.equal(rate(suits), 0);
play(Array(8).fill('hold_the_pit'));
assert.equal(matchPlan(W, s, U, suits), U.plan);
assert.equal(matchPlan(W, { ...s, a: opp.id, b: W.teams.find(t => t !== U && t !== opp).id }, opp, suits), opp.plan);

// 4. The scouting report warns the user, and background games use the same decision.
assert.deepEqual(scoutReport(W, opp).reads, { doctrine: 'hold_the_pit', n: 8, of: 8, answer: 'starve' });
opp.plan = clonePlan(PLAN_PRESETS.split);
assert.equal(scoutReport(W, opp).reads.answer, null, 'already on the counter');
opp.plan = clonePlan(PLAN_PRESETS.scale);
const job = gameJob(W, s), side = job.blue === opp.id ? 0 : 1;
assert.deepEqual([job.payload.teamA, job.payload.teamB][side].plan, matchPlan(W, s, opp, job.draft.picks[side]));

// 5. A live pivot counts as what was really played, not what was set before kick-off.
const sum = { duration: 100, strategy: { start: ['siege', 'hunt'] }, events: [{ type: 'strategy_shift', t: 15, side: 0, doctrine: 'hold_the_pit' }, { type: 'strategy_shift', t: 90, side: 1, doctrine: 'siege' }] };
assert.deepEqual([playedDoctrine(sum, 0), playedDoctrine(sum, 1)], ['hold_the_pit', 'hunt']);
console.log(`adaptive opponents ok (sharp ${sharp}, weak ${weak})`);
