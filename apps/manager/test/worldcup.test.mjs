// Run: npx tsx apps/manager/test/worldcup.test.mjs
// Tests Phase 1 Lanebound World Cup engine, qualification, coach-first assembly,
// Play-In -> Groups -> Bo5 Knockouts with Tactic Cards, awards/medals/points, and Dec 31 rollover.
import assert from 'node:assert/strict';
import { fastMatch } from '../js/fastsim.js';
import {
  createWorld, setUserTeam, userTeam, team, allPlayers, COUNTRY_CODE,
  newSeason, playDay, endDay, D, CFG,
  ensureWorldCup, macroRegionOf, iso3Of, nationColor,
  eligibleNations, nationalRankings, selectWorldCupField,
  worldcupAppointCoaches, worldcupAssembleSquads, worldcupStartGroups,
  coachPlayerScore, WC_POINTS, WC_QUOTAS,
} from '../js/career.js';

const fastRun = async payloads => payloads.map(p => fastMatch(p.teamA, p.teamB, p.seed, p.opts));

// 1. Metadata helpers cover every country in COUNTRY_CODE
{
  const validMacros = new Set(['APAC', 'EMEA', 'AMERICAS']);
  for (const country of Object.keys(COUNTRY_CODE)) {
    assert.ok(validMacros.has(macroRegionOf(country)), `macroRegionOf(${country})`);
    assert.equal(iso3Of(country).length, 3, `iso3Of(${country}) should be 3 chars`);
    assert.ok(/^#[0-9A-Fa-f]{6}$/.test(nationColor(country)), `nationColor(${country}) hex`);
  }
}

// 2. Eligible nations, rankings, and Option B qualification
const W = createWorld();
const u0 = W.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0);
setUserTeam(W, u0.id);
newSeason(W);

{
  const elig = eligibleNations(W);
  assert.ok(elig.length >= 20, `expected >= 20 eligible nations, got ${elig.length}`);
  for (const n of elig) assert.ok(n.count >= 5, `${n.country} should have >= 5 players`);

  const ranks = nationalRankings(W);
  assert.equal(ranks.length, elig.length);
  for (let i = 1; i < ranks.length; i++) {
    assert.ok(ranks[i - 1].score >= ranks[i].score, 'rankings sorted descending by score');
  }

  const field = selectWorldCupField(W);
  assert.equal(field.autoQualified.length, 12, '12 auto-qualifiers');
  assert.equal(field.playIn.length, 8, '8 play-in nations');
  assert.equal(field.pairings.length, 4, '4 play-in pairings');

  // Verify regional quotas (5 APAC, 4 EMEA, 3 AMERICAS)
  const counts = { APAC: 0, EMEA: 0, AMERICAS: 0 };
  for (const n of field.autoQualified) counts[n.macroRegion]++;
  assert.deepEqual(counts, WC_QUOTAS, `regional quotas should be 5/4/3, got ${JSON.stringify(counts)}`);

  // Verify play-in pairings (#13v#20, #14v#19, #15v#18, #16v#17)
  assert.equal(field.pairings[0][0].country, field.playIn[0].country);
  assert.equal(field.pairings[0][1].country, field.playIn[7].country);
  assert.equal(field.pairings[3][0].country, field.playIn[3].country);
  assert.equal(field.pairings[3][1].country, field.playIn[4].country);

  // Verify no overlap between autoQualified and playIn
  const autoSet = new Set(field.autoQualified.map(n => n.country));
  for (const n of field.playIn) assert.ok(!autoSet.has(n.country), `${n.country} cannot be in both auto and playIn`);
}

// 3. Calendar events check: Nov 22, Nov 25, Dec 1, Dec 31 rollover
{
  const evs = W.events;
  assert.ok(evs.some(e => e.kind === 'wc_coaches' && e.day === D(W, 10, 22)), 'wc_coaches on Nov 22');
  assert.ok(evs.some(e => e.kind === 'wc_squads' && e.day === D(W, 10, 25)), 'wc_squads on Nov 25');
  assert.ok(evs.some(e => e.kind === 'wc_groups' && e.day === D(W, 11, 1)), 'wc_groups on Dec 1');
  assert.ok(evs.some(e => e.kind === 'rollover' && e.day === D(W, 11, 31)), 'rollover moved to Dec 31');
}

// 4. Coach style bias check on coachPlayerScore
{
  const samplePlayer = Object.values(W.players).find(p => !p.retired && p.age <= 20);
  const plainCoach = { style: { draft: 'counter', plan: 'standard' }, traits: [] };
  const youthCoach = { style: { draft: 'counter', plan: 'standard' }, traits: ['Youth Whisperer'] };
  const earlyCoach = { style: { draft: 'counter', plan: 'early' }, traits: [] };
  const baseSc = coachPlayerScore(W, samplePlayer, samplePlayer.role, plainCoach);
  const youthSc = coachPlayerScore(W, samplePlayer, samplePlayer.role, youthCoach);
  const earlySc = coachPlayerScore(W, samplePlayer, samplePlayer.role, earlyCoach);
  assert.ok(Math.abs((youthSc - baseSc) - 3.5) < 0.01, 'Youth Whisperer adds +3.5 for age <= 20');
  assert.ok(earlySc > baseSc, 'early plan boosts players by aggression + aim');
}

// 5. Full World Cup lifecycle end-to-end (Nov 22 -> Dec 31)
// Jump W.day directly to Nov 21 so we run the entire World Cup + Dec 31 rollover via real calendar events & playDay/endDay.
W.day = D(W, 10, 21);
CFG.simDetail = 'fast';

// Advance to Nov 22 -> triggers wc_coaches
endDay(W);
assert.equal(W.day, D(W, 10, 22));
const ed = W.worldcup?.editions?.[W.year];
assert.ok(ed, 'World Cup edition created on Nov 22');
assert.equal(ed.phase, 'coaches');
assert.equal(ed.autoQualified.length, 12);
assert.equal(ed.playIn.length, 8);
assert.equal(Object.keys(ed.coaches).length, 20, '20 nations appointed coaches');
assert.equal(new Set(Object.values(ed.coaches)).size, 20, 'all 20 appointed coaches are unique');
for (const cid of Object.values(ed.coaches)) {
  assert.ok(W.coaches[cid], `appointed coach ${cid} exists in W.coaches`);
}
assert.equal(Object.keys(ed.nations).length, 0, 'rosters not yet assembled on Nov 22');

// Advance to Nov 25 -> triggers wc_squads
while (W.day < D(W, 10, 25)) endDay(W);
assert.equal(W.day, D(W, 10, 25));
assert.equal(ed.phase, 'playin');
assert.equal(Object.keys(ed.nations).length, 20, '20 national squads assembled on Nov 25');

for (const [country, n] of Object.entries(ed.nations)) {
  assert.equal(n.isNation, true);
  assert.equal(n.starters.length, 5, `${country} has 5 starters`);
  assert.equal(n.subs.length, 2, `${country} has 2 subs`);
  assert.equal(n.players.length, 7, `${country} has 7 total players`);
  assert.ok(n.staff?.head, `${country} has appointed head coach`);
  assert.equal(n.staff.head.id, ed.coaches[country]);
  assert.equal(team(W, n.id), n, `team(W, ${n.id}) resolves national team`);
}

// Verify Inbox Call-Up Report sent
const callUpMail = W.inbox.find(m => m.title.includes('Call-Up Report'));
assert.ok(callUpMail, 'user received World Cup Call-Up Report in inbox');

// Verify 4 x Bo3 Play-In scheduled
const piComp = W.comps[`${W.year}-wc-pi`];
assert.ok(piComp, 'Play-In comp created');
assert.equal(piComp.kind, 'wc-playin');
assert.equal(piComp.matches.length, 4);
for (const m of piComp.matches) {
  const s = W.series[m.sid];
  assert.ok(s, `Play-In series ${m.id} scheduled`);
  assert.equal(s.bestOf, 3);
}

// Sim through Play-In (Nov 25 -> Nov 30)
while (W.day < D(W, 10, 30)) {
  await playDay(W, fastRun, { includeUser: true });
  endDay(W);
}
assert.equal(piComp.done, true, 'Play-In finished by Nov 30');
assert.equal(ed.playInWinners.length, 4, '4 Play-In winners recorded');

// Advance to Dec 1 -> triggers wc_groups
while (W.day < D(W, 11, 1)) endDay(W);
assert.equal(W.day, D(W, 11, 1));
assert.equal(ed.phase, 'groups');
const wcComp = W.comps[`${W.year}-wc`];
assert.ok(wcComp, 'World Cup main comp created on Dec 1');
assert.equal(wcComp.kind, 'worldcup');
assert.equal(wcComp.teams.length, 16, '16 nations in main stage');
assert.equal(wcComp.groups.length, 4, '4 groups');
for (const g of wcComp.groups) assert.equal(g.teams.length, 4, `${g.name} has 4 nations`);
assert.equal(wcComp.left, 24, '24 group-stage Bo1 games scheduled');

// Snapshot club sentiments before World Cup finishes & club seasons before games
const preSentiments = Object.fromEntries(W.teams.map(t => [t.id, t.sentiment ?? 55]));

// Sim through Group Stage (Dec 1 -> Dec 6)
while (W.day < D(W, 11, 6)) {
  await playDay(W, fastRun, { includeUser: true });
  endDay(W);
}
assert.equal(ed.phase, 'knockouts', 'advanced to knockouts after Dec 5');
assert.ok(wcComp.matches, 'knockout bracket created');
assert.equal(wcComp.matches.length, 7, '4 QF + 2 SF + 1 Final');
assert.equal(wcComp.seeds.length, 8, '8 knockout teams');
for (const m of wcComp.matches) assert.equal(m.bo, 5, `${m.id} is Bo5`);

// Sim through Knockouts (Dec 6 -> Dec 18)
while (W.day < D(W, 11, 18)) {
  await playDay(W, fastRun, { includeUser: true });
  endDay(W);
}

assert.equal(wcComp.done, true, 'World Cup finished by Dec 18');
assert.equal(ed.phase, 'done');
assert.ok(ed.champion, 'champion recorded');
assert.ok(ed.runnerUp, 'runnerUp recorded');
assert.notEqual(ed.champion, ed.runnerUp);
assert.ok(ed.mvp && W.players[ed.mvp], 'MVP recorded');

// Verify Tactic Cards were loaded in World Cup games
const wcGames = W.games.filter(g => g.comp === wcComp.key);
assert.ok(wcGames.length >= 24 + 21, `expected >= 45 WC games, got ${wcGames.length}`);
assert.ok(wcGames.some(g => g.cards?.loadouts?.length > 0), 'Tactic Cards loaded in World Cup matches');

// Verify knockout reports stored in W.reports
const finalMatch = wcComp.matches.find(m => m.id === 'F');
const finalSeries = W.series[finalMatch.sid];
assert.ok(finalSeries.games.some(gid => W.reports[gid]), 'Final game reports stored in W.reports');
assert.equal(finalSeries.mvp, wcComp.finalsMvp, 'World Cup final series MVP matches Finals MVP');
// Every AI-vs-AI World Cup / Play-In series game has a report and every Bo3/Bo5 has a winner-side Series MVP.
const wcEventSeries = Object.values(W.series).filter(s => s && (s.comp === wcComp.key || s.comp === piComp.key) && s.winner);
for (const s of wcEventSeries) {
  for (const gid of s.games) assert.ok(W.reports[gid], `${s.label} game ${gid} report stored`);
  if (s.bestOf >= 3) {
    assert.ok(s.mvp && W.players[s.mvp], `${s.label} Series MVP recorded`);
    const nat = team(W, s.winner);
    assert.ok(ed.nations[nat.country].players.includes(s.mvp), `${s.label} MVP belongs to series winner`);
  }
}

// Verify awards, signature card, wcCaps, p.stats['YYYY-wc']
const champNation = ed.nations[ed.champion];
for (const pid of champNation.players) {
  const p = W.players[pid];
  assert.ok(p.awards.includes(`World Cup ${W.year} Champion`), `${p.name} has World Cup Champion award`);
}
for (const pid of champNation.starters) {
  const p = W.players[pid];
  assert.ok((p.wcCaps ?? 0) >= 12, `${p.name} wcCaps incremented (got ${p.wcCaps})`);
  assert.ok(p.stats[`${W.year}-wc`]?.gp >= 12, `${p.name} has ${W.year}-wc stats`);
}
const mvpPlayer = W.players[ed.mvp];
assert.ok(mvpPlayer.awards.includes(`World Cup ${W.year} MVP`), 'MVP award granted');
assert.equal(mvpPlayer.sig, 'finals-poise', 'MVP granted finals-poise signature card');

// Verify no club team.season pollution for WC comps
for (const t of W.teams) {
  assert.equal(t.season[wcComp.key], undefined, `club ${t.name} season must not contain WC key`);
  assert.equal(t.season[piComp.key], undefined, `club ${t.name} season must not contain WC Play-In key`);
}

// Verify club fan sentiment boost (+4) for clubs with World Cup champions
const champPidSet = new Set(champNation.players);
const clubsWithChamp = W.teams.filter(t => allPlayers(W, t).some(p => champPidSet.has(p.id)));
assert.ok(clubsWithChamp.length > 0, 'at least one club has a World Cup champion');
for (const t of clubsWithChamp) {
  assert.ok((t.sentiment ?? 55) >= preSentiments[t.id] + 2, `club ${t.name} sentiment boosted`);
}

// Verify W.worldcup.medals and W.worldcup.points
const wc = ensureWorldCup(W);
assert.equal(wc.medals[ed.champion].gold, 1);
assert.equal(wc.medals[ed.champion].apps, 1);
assert.equal(wc.medals[ed.runnerUp].silver, 1);
assert.equal(wc.medals[ed.runnerUp].apps, 1);
const totalGold = Object.values(wc.medals).reduce((n, m) => n + m.gold, 0);
const totalSilver = Object.values(wc.medals).reduce((n, m) => n + m.silver, 0);
const totalSemi = Object.values(wc.medals).reduce((n, m) => n + m.semi, 0);
const totalApps = Object.values(wc.medals).reduce((n, m) => n + m.apps, 0);
assert.equal(totalGold, 1, '1 gold medal');
assert.equal(totalSilver, 1, '1 silver medal');
assert.equal(totalSemi, 2, '2 semifinal medals');
assert.equal(totalApps, 16, '16 main-stage appearances');

assert.equal(wc.points[ed.champion].at(-1).pts, WC_POINTS.champion);
assert.equal(wc.points[ed.runnerUp].at(-1).pts, WC_POINTS.runnerUp);

// Verify press news story queued/published
const allStories = [...(W.newsQ ?? []), ...(W.news ?? [])];
assert.ok(allStories.some(s => s.type === 'worldcup' && s.imp >= 95), 'World Cup champion press story created');

// Advance to Dec 31 -> triggers rollover with W.rollover.worldCup
const targetYear = W.year;
while (W.day < D(W, 11, 31)) {
  await playDay(W, fastRun, { includeUser: true });
  endDay(W);
}
assert.equal(W.day, D(W, 11, 31));
assert.ok(W.rollover, 'rollover triggered on Dec 31');
assert.ok(W.rollover.worldCup, 'W.rollover.worldCup populated');
assert.equal(W.rollover.worldCup.champion, ed.champion);
assert.equal(W.rollover.worldCup.runnerUp, ed.runnerUp);
assert.equal(W.rollover.worldCup.mvp, ed.mvp);
assert.equal(W.rollover.worldCup.mvpName, ed.mvpName);
assert.ok(W.rollover.worldCup.championFlag);

// Verify MVP actually belongs to the champion nation
assert.ok(champNation.players.includes(ed.mvp), 'World Cup MVP must be on the champion nation roster');

// 6. Test Defending Champion protection in next year's field selection
{
  const origChamp = ed.champion;
  // Advance 1 day into next year
  endDay(W);
  assert.equal(W.year, targetYear + 1);
  // Pretend a lower-ranked eligible nation won last year
  const rankings = nationalRankings(W);
  const underdog = rankings.at(-1).country;
  W.worldcup.editions[targetYear].champion = underdog;
  const nextField = selectWorldCupField(W);
  assert.equal(nextField.autoQualified.length, 12, 'still exactly 12 auto-qualifiers');
  assert.ok(nextField.autoQualified.some(n => n.country === underdog), 'defending champion underdog gets auto-qualifier slot');
  W.worldcup.editions[targetYear].champion = origChamp;
}

console.log(`World Cup ${targetYear} OK: ${ed.champion} def. ${ed.runnerUp} (MVP: ${ed.mvpName}), ${wcGames.length} main games.`);
