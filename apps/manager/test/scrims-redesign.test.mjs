// Run: npx tsx apps/manager/test/scrims-redesign.test.mjs — dated one-off scrim booking, validation, AI booking, fastMatch execution, sharpness, analytics.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, team, overall } from '../js/career.js';
import { REGIONS } from '../js/data.js';
import { projectedSharpness, sharpness } from '../js/coach.js';
import {
  ensureScrims,
  scrimPartners,
  availableScrimSlots,
  bookScrim,
  cancelScrim,
  upcomingScrims,
  aiBookScrimsWeekly,
  getAutoScrimConfig,
  setAutoScrimConfig,
  autoBookUserScrims,
  scrimDaily,
  scrimAnalytics,
  SCRIM_MAX_PER_WEEK,
  hasOfficialMatchOn,
} from '../js/scrims.js';
import { teamChem } from '../js/people.js';
import { rngFrom } from '../js/engine-math.ts';

const rng = rngFrom(42);
const W = createWorld();
newSeason(W);
const uTeam0 = W.teams.find(t => t.tier === 0 && t.academy.length >= 1);
setUserTeam(W, uTeam0.id);
const U = userTeam(W);

// Ensure user has academy players for mixed lineup test
assert.ok(U.academy.length >= 1, 'user club should have academy players');

// Willing partners filtered by rep range and region
const partners = scrimPartners(W, U);
assert.ok(partners.length >= 2, 'should have at least 2 willing regional scrim partners');
for (const p of partners) {
  assert.notEqual(p.id, U.id);
  assert.ok(p.rep <= U.rep + 15 && p.rep >= U.rep - 25, `partner rep out of range: ${p.rep} vs ${U.rep}`);
  assert.equal(p.region, U.region);
}
const opp1 = partners[0];
const opp2 = partners[1];

// Rejection of unwilling opponent (out of rep range)
const unwilling = { id: 'unwilling_test', name: 'Far Club', rep: U.rep + 40, region: U.region, players: [], starters: [], academy: [], facilities: {}, staff: {} };
W.teams.push(unwilling);
const badRepRes = bookScrim(W, { teamA: U.id, teamB: unwilling.id, year: W.year, day: W.day + 1, slot: 'AM', games: 3 });
assert.equal(badRepRes.ok, false, 'should reject opponent outside rep range');
assert.match(badRepRes.msg, /not willing/);
W.teams.pop();

// Available slots exclude official match days and already booked slots
const slotsBefore = availableScrimSlots(W, U.id, opp1.id, 14);
assert.ok(slotsBefore.length >= 6, 'should have several available scrim slots in next 14 days');
for (const s of slotsBefore) {
  assert.equal(hasOfficialMatchOn(W, U.id, s.year, s.day), false);
  assert.equal(hasOfficialMatchOn(W, opp1.id, s.year, s.day), false);
}

// Book 1st scrim (3-game starters)
const s0 = slotsBefore[0];
const b1 = bookScrim(W, {
  teamA: U.id,
  teamB: opp1.id,
  year: s0.year,
  day: s0.day,
  slot: s0.slot,
  games: 3,
  lineupA: 'starters',
  doctrineA: 'hunt',
});
assert.equal(b1.ok, true, b1.msg);
assert.equal(upcomingScrims(W, U.id).length, 1);

// Duplicate slot rejected
const dupRes = bookScrim(W, {
  teamA: U.id,
  teamB: opp2.id,
  year: s0.year,
  day: s0.day,
  slot: s0.slot,
  games: 3,
});
assert.equal(dupRes.ok, false, 'duplicate slot must be rejected');
assert.match(dupRes.msg, /already have a scrim/);

// Available slots no longer include the booked slot
const slotsAfter = availableScrimSlots(W, U.id, opp1.id, 14);
assert.equal(slotsAfter.some(x => x.year === s0.year && x.day === s0.day && x.slot === s0.slot), false);

// Cancel & re-verify
const cancelRes = cancelScrim(W, b1.booking.id, U.id);
assert.equal(cancelRes.ok, true);
assert.equal(upcomingScrims(W, U.id).length, 0);

// Rolling ±6d cap of 3 scrims per club
const distinctSlots = [];
for (const s of availableScrimSlots(W, U.id, opp1.id, 14)) {
  if (Math.abs(s.day - s0.day) <= 6) distinctSlots.push(s);
  if (distinctSlots.length === SCRIM_MAX_PER_WEEK + 1) break;
}
assert.equal(distinctSlots.length, 4, 'need 4 slots within ±6 days for cap test');
const createdIds = [];
for (let i = 0; i < SCRIM_MAX_PER_WEEK; i++) {
  const sl = distinctSlots[i];
  const r = bookScrim(W, { teamA: U.id, teamB: opp1.id, year: sl.year, day: sl.day, slot: sl.slot, games: 3 });
  assert.equal(r.ok, true, `booking ${i + 1} should succeed: ${r.msg}`);
  createdIds.push(r.booking.id);
}
const capFail = bookScrim(W, {
  teamA: U.id,
  teamB: opp1.id,
  year: distinctSlots[3].year,
  day: distinctSlots[3].day,
  slot: distinctSlots[3].slot,
  games: 3,
});
assert.equal(capFail.ok, false, '4th scrim within ±6d should hit cap');
assert.match(capFail.msg, /weekly cap/);

// Conflict with official match rejected
const matchYear = W.year, matchDay = W.day + 20;
const origComp = Object.keys(W.comps)[0];
W.series.test_scrim_conflict = { id: 'test_scrim_conflict', comp: origComp, a: U.id, b: opp2.id, day: matchDay, winner: null };
const conflictRes = bookScrim(W, { teamA: U.id, teamB: opp1.id, year: matchYear, day: matchDay, slot: 'AM', games: 3 });
assert.equal(conflictRes.ok, false, 'cannot book on official match day');
assert.match(conflictRes.msg, /official match/);
delete W.series.test_scrim_conflict;

// Clean up cap-test bookings
for (const id of createdIds) cancelScrim(W, id, U.id);
assert.equal(upcomingScrims(W, U.id).length, 0);

// AI weekly booking books AI scrims without touching user club
ensureScrims(W);
const aiBooked = aiBookScrimsWeekly(W, rng);
assert.ok(aiBooked > 0, `expected AI clubs to book scrims, got ${aiBooked}`);
assert.equal(upcomingScrims(W, U.id).length, 0, 'aiBookScrimsWeekly must not book for user club');

// projectedSharpness reflects booked scrims
U.training = { log: [] };
const projEmpty = projectedSharpness(W, U);
assert.equal(projEmpty.current.ms, 0);
assert.equal(projEmpty.projected.ms, 0);

const testDay = W.day + 3;
const savedDay = W.day;
const book3 = bookScrim(W, {
  teamA: U.id,
  teamB: opp1.id,
  year: W.year,
  day: testDay,
  slot: 'AM',
  games: 3,
  lineupA: 'starters',
  doctrineA: 'hunt',
});
assert.equal(book3.ok, true, book3.msg);
const book5 = bookScrim(W, {
  teamA: U.id,
  teamB: opp2.id,
  year: W.year,
  day: testDay,
  slot: 'PM',
  games: 5,
  lineupA: 'mixed',
  doctrineA: 'starve',
});
assert.equal(book5.ok, true, book5.msg);

const projBooked = projectedSharpness(W, U);
assert.ok(projBooked.projected.ms > projBooked.current.ms, 'projected sharpness should reflect booked hunt scrim');
assert.ok(projBooked.projected.cap > projBooked.current.cap, 'projected sharpness should reflect booked starve scrim');
assert.ok(projBooked.projected.dmg > projBooked.current.dmg, 'projected sharpness should include teamfight tick from hunt scrim');

// Execute scrimDaily on testDay
W.day = testDay;
for (const p of U.starters.map(id => W.players[id])) {
  p.condition = 90;
  p.prof = Object.fromEntries(Object.entries(p.prof ?? {}).map(([k, v]) => [k, Math.min(v, 0.9)]));
}
const chemBefore = teamChem(U);
const profBefore = Object.fromEntries(U.starters.map(id => [id, JSON.stringify(W.players[id].prof ?? {})]));
const histBefore = W.scrims.history.length;
const mailBefore = W.inbox.length;

const results = scrimDaily(W, new Set(), rng);
const userResults = results.filter(r => r.teamA === U.id || r.teamB === U.id);
assert.equal(userResults.length, 2, 'both 3-game and 5-game user scrim blocks should execute');
assert.ok(W.scrims.history.length >= histBefore + 2, 'scrim history updated');
assert.equal(userResults[0].boxScores.length, 3, 'first block has 3 game box scores');
assert.equal(userResults[1].boxScores.length, 5, 'second block has 5 game box scores');
assert.equal(userResults[0].winsA + userResults[0].winsB, 3);
assert.equal(userResults[1].winsA + userResults[1].winsB, 5);

// Sharpness log updated
assert.ok(U.training.log.length > 0, 'scrimDaily should push sharpness ticks');
const shAfter = sharpness(U);
assert.ok(shAfter.ms > 0 || shAfter.cap > 0 || shAfter.dmg > 0, 'sharpness stats should increase after scrims');

// Condition drained
for (const id of U.starters) {
  assert.ok(W.players[id].condition < 90, `starter ${id} should lose condition after scrims`);
}

// Mastery updated for at least one starter
const anyProfChanged = U.starters.some(id => JSON.stringify(W.players[id].prof ?? {}) !== profBefore[id]);
assert.ok(anyProfChanged, 'scrims should grind champion mastery');

// Chemistry increased
assert.ok(teamChem(U) > chemBefore, `chemistry should grow after scrims (${chemBefore} -> ${teamChem(U)})`);

// Intel unlocked for both opponents
assert.ok((W.intel?.[opp1.id] ?? 0) > W.year * 400 + W.day, 'opp1 intel should be unlocked');
assert.ok((W.intel?.[opp2.id] ?? 0) > W.year * 400 + W.day, 'opp2 intel should be unlocked');

// Inbox mail sent
assert.ok(W.inbox.length >= mailBefore + 2, 'inbox notifications sent for completed scrims');

// Mixed lineup used at least one academy player in the 5-game block
const acadIds = new Set(U.academy);
const usedAcad = userResults[1].boxScores[0].players.some(pl => pl.side === 0 && acadIds.has(pl.pid));
assert.ok(usedAcad, 'mixed lineup should field at least one academy prospect');

// Analytics aggregation
const analytics = scrimAnalytics(W, U.id, 30);
assert.equal(analytics.blocks, 2);
assert.equal(analytics.gameW + analytics.gameL, 8);
assert.ok(analytics.avgRating > 0 && analytics.avgRating <= 10, `valid avgRating: ${analytics.avgRating}`);
assert.ok(['hunt', 'starve'].includes(analytics.bestDoctrine), `bestDoctrine should be hunt or starve, got ${analytics.bestDoctrine}`);
assert.equal(analytics.rivalsScouted, 2);
assert.ok(analytics.champions.length > 0, 'should track played champions');
assert.ok(analytics.players.length >= 5, 'should track participating players');
assert.ok(analytics.players.every(p => p.gp > 0 && p.personality && p.avgRating > 0));

// Restore day cleanly
W.day = savedDay;

// Auto-Book Scrims tests
for (const b of upcomingScrims(W, U.id)) cancelScrim(W, b.id, U.id);
assert.equal(getAutoScrimConfig(U).enabled, false, 'auto-book off by default');
assert.equal(autoBookUserScrims(W, rng).booked, 0, 'skips when disabled');

// Low condition guard skips auto-booking
setAutoScrimConfig(U, { enabled: true, blocksPerWeek: 2, games: 5, lineup: 'mixed' });
for (const id of U.starters) W.players[id].condition = 50;
const lowCondRes = autoBookUserScrims(W, rng);
assert.equal(lowCondRes.booked, 0, 'skips auto-booking when starters fatigued');
assert.equal(lowCondRes.skippedReason, 'low_condition');

// Healthy starters auto-book up to blocksPerWeek with configured format/lineup and distinct days/opponents
for (const id of U.starters) W.players[id].condition = 92;
const autoRes = autoBookUserScrims(W, rng);
assert.equal(autoRes.booked, 2, `expected 2 auto-booked scrims, got ${autoRes.booked}`);
assert.equal(autoRes.bookings[0].games, 5);
assert.equal(autoRes.bookings[0].lineupA, 'mixed');
assert.notEqual(autoRes.bookings[0].day, autoRes.bookings[1].day, 'auto-book spreads across distinct days');
assert.notEqual(autoRes.bookings[0].teamB, autoRes.bookings[1].teamB, 'auto-book picks distinct opponents');

// Second call same week does not overbook
const secondRes = autoBookUserScrims(W, rng);
assert.equal(secondRes.booked, 0);
assert.equal(secondRes.skippedReason, 'already_full');

// Auto-Book supports up to 3 scrims per week and an explicit region pool.
for (const b of upcomingScrims(W, U.id)) cancelScrim(W, b.id, U.id);
for (const id of U.starters) W.players[id].condition = 95;
setAutoScrimConfig(U, { enabled: true, blocksPerWeek: 3, games: 3, lineup: 'starters' });
assert.equal(getAutoScrimConfig(U).blocksPerWeek, 3, 'auto-book can target 3 blocks per week');
assert.deepEqual(getAutoScrimConfig(U).regionPool, [U.region], 'region pool defaults to the home region');
const res3 = autoBookUserScrims(W, rng);
assert.equal(res3.booked, 3, `expected 3 auto-booked scrims, got ${res3.booked}`);
assert.ok(res3.bookings.every(b => team(W, b.teamA === U.id ? b.teamB : b.teamA).region === U.region), 'home region pool only draws home-region opponents');

for (const b of upcomingScrims(W, U.id)) cancelScrim(W, b.id, U.id);
const otherRegion = REGIONS.find(r => r !== U.region);
assert.ok(scrimPartners(W, U, [otherRegion]).length > 0, 'a different region pool should have willing partners');
setAutoScrimConfig(U, { blocksPerWeek: 1, regionPool: [otherRegion] });
assert.deepEqual(getAutoScrimConfig(U).regionPool, [otherRegion]);
const resOther = autoBookUserScrims(W, rng);
assert.equal(resOther.booked, 1);
const autoOpp = team(W, resOther.bookings[0].teamA === U.id ? resOther.bookings[0].teamB : resOther.bookings[0].teamA);
assert.equal(autoOpp.region, otherRegion, 'region pool restricts auto-booked opponents to selected regions');
assert.equal(setAutoScrimConfig(U, { blocksPerWeek: 99 }).blocksPerWeek, SCRIM_MAX_PER_WEEK, 'blocksPerWeek is capped at the weekly max');
assert.deepEqual(setAutoScrimConfig(U, { regionPool: ['Not a region'] }).regionPool, [U.region], 'invalid region pool falls back to the home region');

// Verify user scrims run on the full engine with doctrine and store full replays in W.reports.
const userHist = W.scrims.history.find(h => h.teamA === U.id || h.teamB === U.id);
assert.ok(userHist && userHist.boxScores.length >= 3, 'user scrim history recorded');
for (const g of userHist.boxScores) {
  assert.ok(g.reportId != null, 'each user scrim game stores a reportId');
  const rep = W.reports?.[g.reportId];
  assert.ok(rep && rep.scrim === true, 'scrim report stored in W.reports');
  assert.ok(rep.config && rep.config.strategy, 'scrim report includes full-engine replay config and strategy');
  assert.equal(rep.scrimGames?.length, userHist.boxScores.length, 'scrimGames links all games in the block');
}

// Verify per-player champion analytics in scrimAnalytics
const postAna = scrimAnalytics(W, U.id, 30);
assert.ok(postAna.players.length >= 5, 'per-player analytics present');
assert.ok(postAna.players.every(pl => Array.isArray(pl.champs) && pl.champs.length >= 1 && typeof pl.wr === 'number'), 'each player has per-champion stats and win rate');

// Verify booking with explicit test champions locks those picks in scrimDaily
for (const b of upcomingScrims(W, U.id)) cancelScrim(W, b.id, U.id);
const pickSlot = availableScrimSlots(W, U.id, opp1.id, 14)[0];
const wantedPicks = ['rhedan', null, 'helvar', 'maelis', null];
const bPicks = bookScrim(W, {
  teamA: U.id,
  teamB: opp1.id,
  year: pickSlot.year,
  day: pickSlot.day,
  slot: pickSlot.slot,
  games: 3,
  picksA: wantedPicks,
});
assert.equal(bPicks.ok, true, bPicks.msg);
assert.deepEqual(bPicks.booking.picksA, wantedPicks, 'booking stores requested test champions');
W.year = pickSlot.year;
W.day = pickSlot.day;
const pickRes = scrimDaily(W, new Set(), rng);
const pickRec = pickRes.find(r => r.id === bPicks.booking.id);
assert.ok(pickRec, 'scrim with test champions executed');
for (const g of pickRec.boxScores) {
  assert.equal(g.picksA[0], 'rhedan', 'locked Top test champion picked');
  assert.equal(g.picksA[2], 'helvar', 'locked Mid test champion picked');
  assert.equal(g.picksA[3], 'maelis', 'locked Carry test champion picked');
}

// Verify opening patch notes were delivered immediately to inbox on Day 1
assert.ok((W.inbox ?? []).some(m => m.data?.patchId === W.patch.id), 'patch notes delivered immediately to inbox');

console.log('scrims-redesign.test.mjs ok (including auto-book scrims, full-engine replays, test picks & patch mail)');
