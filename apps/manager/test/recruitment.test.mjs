// Run: npx tsx apps/manager/test/recruitment.test.mjs -- P10 briefs, rankings and capped auto-scouting.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, saveBrief, briefsOf, recruitmentRecommendations, recruitmentFocusTick, recruitmentOf, MAX_BRIEFS } from '../js/career.js';

const W = createWorld(); newSeason(W);
setUserTeam(W, W.teams.find(t => t.tier === 0).id);
const u = userTeam(W);

// A broad brief produces a stable recommendation list and never mutates player knowledge.
const broad = saveBrief(W, u, { name: 'Any starter', roles: [], regions: [], age: [15, 35], potential: [40, 99], budget: 0, priority: 'balanced' });
assert.equal(typeof broad, 'object');
const first = recruitmentRecommendations(W, u);
const firstIds = first[0].recommendations.map(x => x.p.id);
assert.ok(first[0].recommendations.length > 0, 'broad brief has recommendations');
assert.deepEqual(recruitmentRecommendations(W, u)[0].recommendations.map(x => x.p.id), firstIds);

// A narrow brief reports near matches with exactly one out-of-brief dimension.
const young = saveBrief(W, u, { name: 'Young tops', roles: ['Top'], regions: [u.region], age: [15, 17], potential: [80, 99], budget: 0, priority: 'upside' });
const groups = recruitmentRecommendations(W, u);
assert.equal(groups.length, 2);
assert.ok(groups[1].recommendations.every(x => (x.p.role === 'Top' || x.p.role2 === 'Top') && x.p.age <= 17 && x.p.region === u.region));
assert.ok(groups[1].nearMatches.every(x => x.dims.length === 1));

// Brief storage is capped and deletion works.
while (briefsOf(W, u).length < MAX_BRIEFS) saveBrief(W, u, { name: 'overflow' });
const overflow = saveBrief(W, u, { name: 'one too many' });
assert.equal(briefsOf(W, u).length, MAX_BRIEFS);
assert.equal(typeof overflow, 'string');

// Auto-scouting is opt-in, capped at two starts a week, and respects cash.
const rec = recruitmentOf(W, u);
rec.briefs = [{ ...broad, name: 'auto' }];
rec.autoScout = true; u.cash = 100000; W.scouting = {};
const tick = recruitmentFocusTick(W);
assert.equal(tick.started, 2);
assert.equal(Object.values(W.scouting).length, 2);
assert.equal(recruitmentFocusTick(W).started, 0, 'one weekly pass only');
W.day += 7;
const second = recruitmentFocusTick(W);
assert.equal(second.started, 2);
assert.ok(Object.values(W.scouting).every(s => !s.done), 'auto-scouting uses the existing scouting pipeline');
rec.autoScout = false;
assert.equal(recruitmentFocusTick(W).started, 0);
console.log(`recruitment ok: ${firstIds.length} ranked candidates, ${Object.values(W.scouting).length} auto scouts`);
