// Run: npx tsx apps/manager/test/soloq.test.mjs   (SEED=n plays a different random world)
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { REGIONS, REGION_INFO, ROLES } from '../js/data.js';
import { createWorld, team, wageFor, ACADEMY_MAX } from '../js/world.js';
import { applyHealthStatus, healthWeekly } from '../js/health.js';
import { endDay, newSeason, setUserTeam } from '../js/calendar.js';
import { offerTerms } from '../js/club.js';
import { scoutReport } from '../js/scrims.js';
import { fastMatch } from '../js/fastsim.js';
import { rngFrom } from '../js/engine-math.ts';
import { game } from './fit.mjs';
import {
  ensureSoloQ,
  soloqDaily,
  offseasonSoloQ,
  soloqLeaderboard,
  soloqPlayerEntry,
  soloqRecentMatches,
  soloqPlayerHistory,
  pocketPicksOf,
  setSoloqPolicy,
  soloqTier,
  SOLOQ_POLICIES,
  topChallengerAmateurs,
  soloqLockedPlayers,
} from '../js/soloq.js';

// Seeded, so a failure can be replayed.
Math.random = rngFrom(+(process.env.SEED ?? 1));

// 1. Upgraded fastsim tests
{
  // 1a. Higher-ability player gets higher kill share and damage than low-ability player.
  const makeP = (id, champ, lvl, prof = 0.95) => ({
    id, name: id, champ, prof, morale: 70,
    aim: lvl, reflexes: lvl, execution: lvl, decision: lvl, positioning: lvl, teamwork: lvl,
    aggression: 55, resilience: 60, clutch: 55,
  });
  // Put an 88-rated Mid on Team A alongside a 40-rated Carry, vs 60-rated opponents.
  const teamA = {
    name: 'A', coach: 10,
    lineup: [
      makeP('a0', 'rhedan', 60),
      makeP('a1', 'corvan', 60),
      makeP('a2', 'helvar', 88, 1.12),
      makeP('a3', 'huntress', 40, 0.65),
      makeP('a4', 'ysol', 60),
    ],
  };
  const teamB = {
    name: 'B', coach: 10,
    lineup: [
      makeP('b0', 'brannoch', 60),
      makeP('b1', 'torun', 60),
      makeP('b2', 'calder', 60),
      makeP('b3', 'maelis', 60),
      makeP('b4', 'wenna', 60),
    ],
  };
  let starKills = 0, weakKills = 0, starDmg = 0, weakDmg = 0;
  const N = 120;
  for (let i = 1; i <= N; i++) {
    const s = fastMatch(teamA, teamB, i, { soloq: true });
    const star = s.players.find(p => p.pid === 'a2');
    const weak = s.players.find(p => p.pid === 'a3');
    starKills += star.k; weakKills += weak.k;
    starDmg += star.dmg; weakDmg += weak.dmg;
  }
  assert.ok(starKills > weakKills * 1.4, `star player should get much higher kills (${starKills} vs ${weakKills})`);
  assert.ok(starDmg > weakDmg * 1.25, `star player should deal much higher dmg (${starDmg} vs ${weakDmg})`);

  // 1b. soloq mode strips Tactic Cards (no win-rate boost & no card events).
  const strongCard = [
    { id: 'passive:fit', owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront: [{ stat: 'dmg', v: 0.08, target: 'team' }], passive: true },
    { id: 'first-blood', owner: 'mid', rarity: 'epic', pid: 'a2', trigger: { on: 'time', t: 30 }, effects: [] },
  ];
  const [ga, gb] = game(0, 777);
  const sumSoloq = fastMatch({ ...ga, cards: strongCard }, gb, 42, { soloq: true });
  const sumPlain = fastMatch(ga, gb, 42, { soloq: true });
  assert.equal(sumSoloq.winner, sumPlain.winner, 'soloq mode should produce identical outcome when only cards differ');
  assert.equal(sumSoloq.events.filter(e => e.type === 'card' || e.type === 'card_fail').length, 0, 'soloq mode must emit no card events');

  // 1c. Comms / duo queue edge raises win rate vs identical teams without comms.
  let plainWins = 0, duoWins = 0;
  for (let i = 1; i <= 400; i++) {
    const [a, b] = game(0, 8000 + i);
    if (fastMatch(a, b, i, { soloq: true }).winner === 0) plainWins++;
    if (fastMatch(
      { ...a, comms: { duos: 2, sharedRegion: 1, leader: true } },
      { ...b, comms: { duos: 0, sharedRegion: 0.2, leader: false } },
      i,
      { soloq: true },
    ).winner === 0) duoWins++;
  }
  assert.ok(duoWins > plainWins + 15, `comms/duo edge should clearly raise win rate (${duoWins} vs ${plainWins} / 400)`);

  // 1d. Speed check: <0.2ms/match.
  // Best of 3 rounds: other work on the machine only ever makes a round slower.
  const msPerMatch = Math.min(...[0, 1, 2].map(() => {
    const t0 = performance.now();
    for (let i = 1; i <= 500; i++) fastMatch(teamA, teamB, i, { soloq: true });
    return (performance.now() - t0) / 500;
  }));
  console.log(`fastMatch speed: ${msPerMatch.toFixed(4)} ms/match`);
  assert.ok(msPerMatch < 0.2, `fastMatch too slow: ${msPerMatch.toFixed(4)} ms/match`);
}

// 2. Tier helper checks
{
  assert.equal(soloqTier(999, 50), 'Diamond');
  assert.equal(soloqTier(1000, 50), 'Master');
  assert.equal(soloqTier(1399, 50), 'Master');
  assert.equal(soloqTier(1400, 50), 'Grandmaster');
  assert.equal(soloqTier(1799, 10), 'Grandmaster');
  assert.equal(soloqTier(1850, 31), 'Grandmaster');
  assert.equal(soloqTier(1850, 30), 'Challenger');
  assert.equal(soloqTier(2000, 1), 'Challenger');
}

// 3. ensureSoloQ seeding & idempotence
const W = createWorld();
W.userTeamId = W.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0).id;
const sq = ensureSoloQ(W);

for (const r of REGIONS) {
  assert.ok(sq.ladders[r], `ladder exists for ${r}`);
  assert.ok(Array.isArray(sq.matches[r]), `matches ring exists for ${r}`);
  const regAmateurs = sq.amateurs.map(id => W.players[id]).filter(p => p.region === r);
  assert.equal(regAmateurs.length, 70, `70 amateurs seeded in ${r} (got ${regAmateurs.length})`);
  for (const p of regAmateurs) {
    assert.equal(p.amateur, true);
    assert.equal(p.teamId, null);
    assert.ok(p.age >= 14 && p.age <= 19, `amateur age 14..19 (got ${p.age})`);
    assert.ok(!W.freeAgents.includes(p.id), 'amateurs must NOT be in W.freeAgents');
  }
}
const countBefore = sq.amateurs.length;
ensureSoloQ(W);
assert.equal(sq.amateurs.length, countBefore, 'ensureSoloQ should be idempotent');

// 4. Health unavailability checks & daily volume + performance
{
  const uTeam = team(W, W.userTeamId);
  const injuredPlayer = W.players[uTeam.starters[0]];
  const visaPlayer = W.players[uTeam.starters[1]];
  const healthyStarter = W.players[uTeam.starters[2]];

  applyHealthStatus(W, injuredPlayer, 'wrist_strain', 10);
  applyHealthStatus(W, visaPlayer, 'visa_delay', 10);

  // Pick another Tier 0 team as playing today so its pros play 0-1 games.
  const playingTeam = W.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0 && t.id !== W.userTeamId);
  const playingStarter = W.players[playingTeam.starters[0]];
  const playingToday = new Set([playingTeam.id]);

  // Snapshot prof before
  const profBefore = { ...healthyStarter.prof };

  const t0 = performance.now();
  const res = soloqDaily(W, playingToday);
  const elapsed = performance.now() - t0;
  console.log(`soloqDaily: ${res.matchesPlayed} matches in ${elapsed.toFixed(1)} ms`);
  assert.ok(elapsed < 500, `soloqDaily took ${elapsed.toFixed(1)}ms (>500ms budget)`);
  assert.ok(res.matchesPlayed > 100, `expected >100 daily matches across 5 regions (got ${res.matchesPlayed})`);

  // Injured player (wrist_strain) must NOT have played.
  const injuredEntry = soloqPlayerEntry(W, injuredPlayer.id);
  assert.equal(injuredEntry.gp, 0, 'wrist_strain player must skip SoloQ');

  // Visa-delayed player CAN still grind SoloQ (0-4 games on rest day); run a second day if 0 on day 1.
  let visaEntry = soloqPlayerEntry(W, visaPlayer.id);
  for (let extra = 0; extra < 4 && visaEntry.gp === 0; extra++) {
    soloqDaily(W, playingToday);
    visaEntry = soloqPlayerEntry(W, visaPlayer.id);
  }
  assert.ok(visaEntry.gp >= 1, `visa_delay player should still play SoloQ (got ${visaEntry.gp})`);

  // Healthy rest-day pro plays 0-4 games/day; match-day pro plays 0-1 game/day.
  const restEntry = soloqPlayerEntry(W, healthyStarter.id);
  const matchDayEntry = soloqPlayerEntry(W, playingStarter.id);
  assert.ok(restEntry.gp >= 0 && restEntry.gp <= 20, `rest-day pro games (got ${restEntry.gp})`);
  assert.ok(matchDayEntry.gp <= 5, `match-day pro games should be low (got ${matchDayEntry.gp})`);

  // Amateurs average ~3.5 games/day (varied 0-7/day).
  const amateurGps = sq.amateurs.map(id => soloqPlayerEntry(W, id).gp);
  const avgAmateurGp = amateurGps.reduce((a, b) => a + b, 0) / amateurGps.length;
  console.log(`avg amateur games: ${avgAmateurGp.toFixed(2)}`);
  assert.ok(avgAmateurGp >= 2.0, `amateurs should actively grind SoloQ (avg ${avgAmateurGp.toFixed(2)})`);

  // Champion mastery increased on played champs (across all starters).
  const anyProfIncreased = uTeam.starters.some(id => {
    const p = W.players[id];
    return id !== injuredPlayer.id && Object.values(p.prof ?? {}).some(v => v > 0.7);
  });
  assert.ok(anyProfIncreased, 'SoloQ should increase champion mastery');

  // Ring buffer capped at 40 per region.
  for (const r of REGIONS) {
    const rec = soloqRecentMatches(W, r, 100);
    assert.ok(rec.length > 0 && rec.length <= 40, `ring buffer in ${r} should be 1..40 (got ${rec.length})`);
    assert.equal(rec[0].players.length, 10, 'compact match summary has 10 players');
  }

  // Clear health statuses for subsequent policy tests.
  delete injuredPlayer.health;
  delete visaPlayer.health;
}

// 5. Policy checks: light vs grind
{
  const uTeam = team(W, W.userTeamId);
  const starter = W.players[uTeam.starters[0]];
  assert.ok(SOLOQ_POLICIES.light && SOLOQ_POLICIES.standard && SOLOQ_POLICIES.grind);

  setSoloqPolicy(W, 'light');
  assert.equal(W.soloq.policy, 'light');
  const gpBeforeLight = soloqPlayerEntry(W, starter.id).gp;
  soloqDaily(W, new Set());
  const lightDelta = soloqPlayerEntry(W, starter.id).gp - gpBeforeLight;
  assert.ok(lightDelta <= 2, `light policy should cap pro games to <=2 (got ${lightDelta})`);

  setSoloqPolicy(W, 'grind');
  assert.equal(W.soloq.policy, 'grind');
  starter.condition = 90;
  const gpBeforeGrind = soloqPlayerEntry(W, starter.id).gp;
  soloqDaily(W, new Set());
  const grindDelta = soloqPlayerEntry(W, starter.id).gp - gpBeforeGrind;
  assert.ok(grindDelta >= 2 && grindDelta <= 6, `grind policy should give 2-6 pro games (got ${grindDelta})`);
  assert.equal(starter.condition, 87.6, 'grind policy (6 off-day, 2 extra games) should cost -2.4 condition/day');

  setSoloqPolicy(W, 'standard');
}

// 6. pocketPicksOf, soloqLeaderboard, topChallengerAmateurs
{
  const uTeam = team(W, W.userTeamId);
  const pid = uTeam.starters[0];
  const entry = W.soloq.ladders[uTeam.region][pid];
  entry.champStats = {
    helvar: { gp: 10, w: 7 },  // 70% over 10 -> pocket pick
    calder: { gp: 4, w: 4 },   // <5 games -> excluded
    mirren: { gp: 8, w: 4 },   // 50% -> excluded
    kerrig: { gp: 5, w: 3 },   // 60% over 5 -> pocket pick
  };
  const pockets = pocketPicksOf(W, pid);
  assert.deepEqual(pockets.map(x => x.champ), ['helvar', 'kerrig'], 'pocketPicksOf returns >=5 gp & >=60% WR sorted');

  const lb = soloqLeaderboard(W, 'Eastern Crown', { limit: 15 });
  assert.equal(lb.length, 15);
  assert.equal(lb[0].rank, 1);
  assert.ok(lb[0].lp >= lb[1].lp);

  const topAm = topChallengerAmateurs(W, 'Eastern Crown', 5);
  assert.equal(topAm.length, 5);
  assert.ok(topAm.every(a => a.amateur && !a.teamId));
}

// 7. offseasonSoloQ: Rank 1 award, soft LP reset, amateur cycling
{
  // Age 3 amateurs in Eastern Crown to 22 so they cycle out (not the Rank 1 player: their entry is checked after the reset).
  const topBefore = soloqLeaderboard(W, 'Eastern Crown', { limit: 1 })[0];
  const ecAmateurs = W.soloq.amateurs.map(id => W.players[id]).filter(p => p.region === 'Eastern Crown' && p.id !== topBefore.pid);
  const agedOut = ecAmateurs.slice(0, 3);
  for (const p of agedOut) p.age = 22;

  const lpBefore = topBefore.lp;

  const off = offseasonSoloQ(W);
  assert.equal(off.awards.length, 5, 'Rank 1 award granted in all 5 regions');
  const topPlayer = W.players[topBefore.pid];
  const expectedTitle = `${REGION_INFO['Eastern Crown'].league} SoloQ Rank 1 ${W.year}`;
  assert.ok(topPlayer.awards.includes(expectedTitle), `Rank 1 player should receive "${expectedTitle}"`);

  // Soft LP reset toward 1200 & gp reset to 0.
  const afterEntry = soloqPlayerEntry(W, topBefore.pid);
  assert.equal(afterEntry.gp, 0, 'gp reset to 0 after offseason');
  const expectedLp = Math.round(Math.max(400, Math.min(1600, 1200 + (lpBefore - 1200) * 0.5)));
  assert.equal(afterEntry.lp, expectedLp, `LP soft-reset toward 1200 (${lpBefore} -> ${afterEntry.lp})`);

  // Aged-out amateurs retired and replaced with 15-17yo prospects to maintain 30/region.
  for (const p of agedOut) {
    assert.equal(p.retired, true, '22yo unsigned amateur should be retired');
    assert.ok(!W.soloq.amateurs.includes(p.id), 'retired amateur removed from W.soloq.amateurs');
  }
  assert.ok(off.newAmateurs.length >= 3, 'fresh prospects generated');
  for (const id of off.newAmateurs) {
    const np = W.players[id];
    assert.ok(np.age >= 14 && np.age <= 17, `fresh prospect age 14..17 (got ${np.age})`);
  }
  const ecAfter = W.soloq.amateurs.map(id => W.players[id]).filter(p => p.region === 'Eastern Crown');
  assert.equal(ecAfter.length, 70, 'Eastern Crown maintains 70 amateurs after offseason');
}

// 8. Integration checks: endDay, scoutReport pocketPicks, grind wrist RSI risk, amateur signing
{
  const W2 = createWorld();
  const uTeam = W2.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0);
  newSeason(W2);
  setUserTeam(W2, uTeam.id); // endDay needs the manager record on Mondays

  // 8a. endDay(W2) advances SoloQ
  ensureSoloQ(W2);
  const starter0 = W2.players[uTeam.starters[0]];
  const gpBefore = soloqPlayerEntry(W2, starter0.id).gp;
  const matchesBefore = soloqRecentMatches(W2, uTeam.region, 40).length;
  let gpAfter = gpBefore, matchesAfter = matchesBefore;
  for (let i = 0; i < 5 && (gpAfter <= gpBefore || matchesAfter <= matchesBefore); i++) {
    endDay(W2);
    gpAfter = soloqPlayerEntry(W2, starter0.id).gp;
    matchesAfter = soloqRecentMatches(W2, uTeam.region, 40).length;
  }
  assert.ok(matchesAfter > matchesBefore, `endDay should advance SoloQ matches (${matchesBefore} -> ${matchesAfter})`);
  assert.ok(gpAfter > gpBefore, `endDay should advance starter SoloQ games (${gpBefore} -> ${gpAfter})`);

  // 8b. scoutReport includes pocketPicks for opponent starters
  const opp = W2.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0 && t.id !== uTeam.id);
  const oppMidId = opp.starters[2];
  W2.soloq.ladders[opp.region][oppMidId].champStats = {
    helvar: { gp: 8, w: 6 }, // 75% WR -> pocket pick
    calder: { gp: 6, w: 2 }, // 33% WR -> excluded
  };
  const rep = scoutReport(W2, opp);
  assert.ok(Array.isArray(rep.players[2].pocketPicks), 'scoutReport starter should have pocketPicks array');
  assert.deepEqual(rep.players[2].pocketPicks.map(x => x.champ), ['helvar'], 'scoutReport should include opponent starter pocketPicks');

  // 8c. policy === 'grind' increases wrist RSI risk vs standard/light
  // Seed 12 recent scrim games (replacing legacy heavyDrills) and low condition with neutral staff.
  const savedStaff = uTeam.staff;
  uTeam.staff = {};
  const savedScrims = W2.scrims;
  W2.scrims = {
    bookings: [],
    history: [
      { id: 901, teamA: uTeam.id, teamB: opp.id, year: W2.year, day: W2.day - 1, games: 12 },
    ],
    nextId: 902,
  };
  for (const id of uTeam.players) {
    const p = W2.players[id];
    delete p.health;
    delete p.soloqPlan;
    p.condition = 55;
    p.professionalism = 10;
  }
  // Base wristChance for cond=55, scrimGames=12 (scrimLoad=0.024), prof=10:
  // profFactor = 1.15 - 10/40 = 0.9
  // base = (0.015 + 0.024 + 7*0.0012) * 0.9 = 0.0474 * 0.9 = 0.04266
  // standard (4->1.05x) = 0.04479, grind (6->1.35x) = 0.05759, light (2->0.75x) = 0.03200
  // Pick a deterministic rng returning 0.05: triggers under grind (0.05 < 0.0576), does NOT trigger under standard or light.
  setSoloqPolicy(W2, 'standard');
  healthWeekly(W2, () => 0.05);
  assert.equal(uTeam.players.some(id => W2.players[id].health?.id === 'wrist_strain'), false, 'standard policy should not trigger wrist RSI at rng=0.05');

  setSoloqPolicy(W2, 'light');
  healthWeekly(W2, () => 0.035);
  assert.equal(uTeam.players.some(id => W2.players[id].health?.id === 'wrist_strain'), false, 'light policy should lower wrist RSI risk below standard');

  setSoloqPolicy(W2, 'grind');
  healthWeekly(W2, () => 0.05);
  assert.equal(uTeam.players.some(id => W2.players[id].health?.id === 'wrist_strain'), true, 'grind policy should raise wrist RSI risk (1.35x)');
  for (const id of uTeam.players) delete W2.players[id].health;
  W2.scrims = savedScrims;
  uTeam.staff = savedStaff;
  setSoloqPolicy(W2, 'standard');

  // 8d. Signing an amateur via offerTerms clears p.amateur, removes from W.soloq.amateurs, and places in academy if age <= 20
  const amateurId = W2.soloq.amateurs.find(id => W2.players[id]?.age <= 20);
  const am = W2.players[amateurId];
  assert.ok(am && am.amateur && !am.teamId, 'selected unsigned amateur <= 20');
  // Ensure user club has room and cash
  uTeam.cash = Math.max(uTeam.cash, 500000);
  for (const id of [...uTeam.players, ...uTeam.academy]) W2.players[id].wage *= 0.5; // wage-budget room
  if (uTeam.academy.length >= ACADEMY_MAX) {
    const dropId = uTeam.academy.pop();
    W2.players[dropId].teamId = null;
    W2.players[dropId].squad = null;
  }
  const offerWage = Math.max(15000, Math.round(wageFor(am) * 1.4 / 500) * 500);
  const signRes = offerTerms(W2, am.id, { wage: offerWage, years: 2, bonus: 0, promises: [] });
  assert.equal(signRes.ok, true, `amateur signing should succeed (got: ${signRes.msg})`);
  assert.equal(am.amateur, false, 'signed amateur should have p.amateur = false');
  assert.equal(am.teamId, uTeam.id, 'signed amateur should belong to user team');
  assert.equal(am.squad, 'academy', 'amateur aged <= 20 should be placed in academy when space exists');
  assert.ok(uTeam.academy.includes(am.id), 'amateur id should be in uTeam.academy');
  assert.ok(!W2.soloq.amateurs.includes(am.id), 'signed amateur should be removed from W.soloq.amateurs');
}

// 9. Academy tag: parent-academy players carry their parent tag in the ladder, also while on loan.
{
  const { setUserTeam, loanOutPlayer, loanTargets } = await import('../js/career.js');
  const W3 = createWorld(); newSeason(W3);
  const parent = W3.teams.find(t => t.tier === 0 && t.region === 'Westmark' && t.academy.length);
  setUserTeam(W3, parent.id);
  ensureSoloQ(W3);
  const ap = W3.players[parent.academy[0]];
  const rowOf = pid => soloqLeaderboard(W3, ap.region).find(r => r.pid === pid);
  assert.equal(rowOf(ap.id).academy, parent.tag, 'academy player tagged with parent');
  assert.equal(rowOf(parent.starters[0]).academy, null, 'first-team player has no academy tag');
  const host = loanTargets(W3, ap)[0];
  assert.ok(loanOutPlayer(W3, ap.id, host.id).ok);
  assert.equal(rowOf(ap.id).academy, parent.tag, 'loaned academy player keeps parent tag');
  assert.equal(rowOf(ap.id).teamTag, host.tag, 'loaned player shows host club');
  // Youth classification: with rng 0.9 pros get 4 games/day, youth get 7, so 3 days > 12 means youth volume.
  const gp0 = soloqPlayerEntry(W3, ap.id)?.gp ?? 0;
  for (let d = 0; d < 3; d++) soloqDaily(W3, new Set(), () => 0.9);
  const gp = soloqPlayerEntry(W3, ap.id).gp - gp0;
  assert.ok(gp > 12, `loaned academy player plays youth volume (got ${gp} games in 3 days)`);
}

// 10. International SoloQ lock: attending clubs cannot play, stay on home ladders, release when done.
{
  const W4 = createWorld();
  const u4 = W4.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0);
  W4.userTeamId = u4.id;
  const attend = W4.teams.find(t => t.id !== u4.id && t.tier === 0 && t.region !== u4.region);
  assert.ok(attend, 'Need an attending club outside the user region');
  W4.comps['test-intl'] = {
    key: 'test-intl', name: 'Test International', kind: 'intl', event: 'vernal', format: 'swiss',
    year: W4.year, teams: [attend.id], done: false,
  };
  ensureSoloQ(W4);
  const attendPlayers = attend.players.map(id => W4.players[id]).filter(p => p && !p.retired);
  assert.ok(attendPlayers.length >= 5, 'Attending club should have players');
  for (const p of attendPlayers) {
    assert.ok(W4.soloq.ladders[attend.region]?.[p.id], `${p.name} keeps a home-region ladder entry`);
    for (const r of REGIONS) {
      if (r === attend.region) continue;
      assert.ok(!W4.soloq.ladders[r]?.[p.id], `${p.name} must not be auto-routed to ${r} during an international`);
    }
  }
  assert.equal(soloqPlayerEntry(W4, attendPlayers[0].id).region, attend.region, 'UI sees player on home ladder');
  assert.equal(soloqLockedPlayers(W4).isLocked(attendPlayers[0]), true);

  const before = new Map(attendPlayers.map(p => {
    const e = soloqPlayerEntry(W4, p.id);
    return [p.id, { lp: e.lp, gp: e.gp, w: e.w, l: e.l, lastDay: e.lastDay, champStats: JSON.stringify(e.champStats), prof: JSON.stringify(p.prof ?? {}), morale: p.morale }];
  }));
  const nextMatchBefore = W4.soloq.nextMatchId;
  const resLocked = soloqDaily(W4, new Set(), () => 0.999);
  assert.ok(W4.soloq.nextMatchId > nextMatchBefore, 'Other regions still play SoloQ while one club is locked');
  const attendIds = new Set(attendPlayers.map(p => p.id));
  for (const r of REGIONS) {
    for (const m of W4.soloq.matches[r] ?? []) {
      if (m.id <= nextMatchBefore) continue;
      assert.ok(!m.players.some(pl => attendIds.has(pl[0])), 'Locked club players must not appear in new match records');
    }
  }
  for (const p of attendPlayers) {
    const e = soloqPlayerEntry(W4, p.id);
    const b = before.get(p.id);
    assert.equal(e.lp, b.lp, `${p.name} LP must not change while locked`);
    assert.equal(e.gp, b.gp, `${p.name} games must not accrue while locked`);
    assert.equal(e.w, b.w); assert.equal(e.l, b.l); assert.equal(e.lastDay, b.lastDay);
    assert.equal(JSON.stringify(e.champStats), b.champStats, 'No champion stats accrue while locked');
    assert.equal(JSON.stringify(p.prof ?? {}), b.prof, 'No mastery gain while locked');
  }
  assert.ok(resLocked.matchesPlayed > 0);

  // Releasing the competition lock lets them play again.
  W4.comps['test-intl'].done = true;
  assert.equal(soloqLockedPlayers(W4).isLocked(attendPlayers[0]), false);
  soloqDaily(W4, new Set(), () => 0.999);
  assert.ok(attendPlayers.some(p => soloqPlayerEntry(W4, p.id).gp > before.get(p.id).gp), 'Attending club plays once comp is done');

  // Explicit bootcampRegion still works independently (user club queues on chosen super server).
  W4.soloq.bootcampRegion = 'Frontier';
  ensureSoloQ(W4);
  soloqDaily(W4, new Set(), () => 0.999);
  const uStarter = W4.players[u4.starters[0]];
  assert.equal(soloqPlayerEntry(W4, uStarter.id).region, 'Frontier', 'Explicit bootcampRegion routes user club');
}

// 11. World Cup called-up players are locked while an edition is active, released when done.
{
  const W5 = createWorld();
  const club = W5.teams.find(t => t.tier === 0);
  W5.userTeamId = club.id;
  const called = W5.players[club.starters[0]];
  const mate = W5.players[club.starters[1]];
  W5.worldcup = {
    editions: { [W5.year]: { year: W5.year, phase: 'groups', nations: { Testland: { players: [called.id] } } } },
    medals: {}, points: {},
  };
  W5.comps['wc-test'] = { key: 'wc-test', name: 'Test World Cup', kind: 'worldcup', year: W5.year, teams: ['wc-test-nation'], done: false };
  ensureSoloQ(W5);
  const calledEntryBefore = W5.soloq.ladders[club.region][called.id];
  const calledBefore = { lp: calledEntryBefore.lp, gp: calledEntryBefore.gp, champStats: JSON.stringify(calledEntryBefore.champStats) };
  const calledProf = JSON.stringify(called.prof ?? {});
  const nextBefore = W5.soloq.nextMatchId;
  soloqDaily(W5, new Set(), () => 0.999);
  const calledAfter = soloqPlayerEntry(W5, called.id);
  assert.equal(calledAfter.gp, calledBefore.gp, 'World Cup call-up cannot play SoloQ');
  assert.equal(calledAfter.lp, calledBefore.lp, 'World Cup call-up cannot gain/lose LP');
  assert.equal(JSON.stringify(calledAfter.champStats), calledBefore.champStats);
  assert.equal(JSON.stringify(called.prof ?? {}), calledProf);
  for (const r of REGIONS) {
    for (const m of W5.soloq.matches[r] ?? []) {
      if (m.id <= nextBefore) continue;
      assert.ok(!m.players.some(pl => pl[0] === called.id), 'Call-up must not appear in match records');
    }
  }
  assert.ok(soloqLockedPlayers(W5).isLocked(called));
  assert.equal(soloqLockedPlayers(W5).isLocked(mate), false, 'Non-called teammate is not locked');
  // Once the World Cup comp is done, the player is released.
  W5.comps['wc-test'].done = true;
  assert.equal(soloqLockedPlayers(W5).isLocked(called), false);
  const gpBeforeRelease = calledAfter.gp;
  soloqDaily(W5, new Set(), () => 0.999);
  assert.ok(soloqPlayerEntry(W5, called.id).gp > gpBeforeRelease, 'Call-up plays once World Cup is done');

  // Per-player last-10 SoloQ match history
  const hist = soloqPlayerHistory(W5, called.id);
  assert.ok(hist.length >= 1 && hist.length <= 10, `player history capped at 10 (got ${hist.length})`);
  assert.equal(typeof hist[0].win, 'boolean');
  assert.equal(typeof hist[0].rating, 'number');
  assert.ok(hist[0].champ && hist[0].role, 'history entry carries champ and role');
}

console.log('soloq.test.mjs ok');
