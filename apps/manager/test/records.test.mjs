// Run: npx tsx apps/manager/test/records.test.mjs
// Verifies Records tracking (single-match + career) and Hall of Fame (auto-committee, immediate, in-save only).
import assert from 'node:assert/strict';
import {
  createWorld, newSeason, setUserTeam, userTeam, retirePlayer,
  ensureRecords, recordsAfterGame, allTimeCareerLeaders,
  ensureHallOfFame, hofScore, hofInductClass, hofEligibleRetired, hofActiveOnPace,
  HOF_THRESHOLD, HOF_IMMORTAL, HOF_MAX_PER_YEAR,
} from '../js/career.js';

const W = createWorld();
const u = W.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0);
const opp = W.teams.find(t => t.region === 'Eastern Crown' && t.tier === 0 && t.id !== u.id);
setUserTeam(W, u.id);
newSeason(W);

// 1. Single-match player & team records update per scope
{
  const p0 = W.players[u.starters[0]];
  const p1 = W.players[opp.starters[0]];
  const fakeComp = { key: `${W.year}-spring-0-0`, name: 'LCK Spring', kind: 'league', region: 'Eastern Crown', year: W.year };
  const fakeGame = { id: 9001, comp: fakeComp.key, year: W.year, day: 20, blue: u.id, red: opp.id, winner: u.id, dur: 1420, kills: [24, 9], score: [100, 42] };
  const fakeSum = {
    winner: 0, duration: 1420, kills: [24, 9], score: [100, 42],
    players: [
      { pid: p0.id, side: 0, champ: 'helvar', k: 14, d: 1, a: 8, obj: 195, dmg: 38400, rating: 9.6 },
      { pid: p1.id, side: 1, champ: 'rhedan', k: 3, d: 6, a: 4, obj: 80, dmg: 14200, rating: 5.1 },
    ],
  };
  recordsAfterGame(W, fakeGame, fakeSum, fakeComp);
  const rec = ensureRecords(W);
  assert.equal(rec.scopes.all.mostKills.v, 14);
  assert.equal(rec.scopes.all.mostKills.pid, p0.id);
  assert.equal(rec.scopes.all.highestScore.v, 100);
  assert.equal(rec.scopes.all.biggestMargin.v, 58);
  assert.equal(rec.scopes.all.fastestWin.v, 1420);
  assert.equal(rec.scopes.domestic.mostKills.v, 14);
  assert.equal(rec.regions['Eastern Crown'].mostKills.v, 14, 'LCK regional bucket records domestic LCK game');
  assert.equal(rec.regions['Jade Delta'].mostKills, null, 'LPL regional bucket stays isolated from LCK game');
  assert.equal(rec.scopes.intl.mostKills, null, 'domestic game should not pollute intl scope');

  // International game updates all + intl
  const intlComp = { key: `${W.year}-convergence`, name: 'Grand Convergence', kind: 'intl', event: 'convergence', year: W.year };
  const intlGame = { id: 9002, comp: intlComp.key, year: W.year, day: 280, blue: u.id, red: opp.id, winner: opp.id, dur: 2650, kills: [12, 28], score: [70, 115] };
  const intlSum = {
    winner: 1, duration: 2650, kills: [12, 28], score: [70, 115],
    players: [
      { pid: p1.id, side: 1, champ: 'helvar', k: 17, d: 2, a: 11, obj: 240, dmg: 51000, rating: 9.8 },
    ],
  };
  recordsAfterGame(W, intlGame, intlSum, intlComp);
  assert.equal(rec.scopes.all.mostKills.v, 17);
  assert.equal(rec.scopes.intl.mostKills.v, 17);
  assert.equal(rec.scopes.all.highestScore.v, 115);
  assert.equal(rec.scopes.all.longestGame.v, 2650);
  assert.equal(rec.scopes.all.fastestWin.v, 1420, 'fastestWin keeps minimum duration');
}

// 2. Hall of Fame: strictly in-save only, immediate upon retirement, max 2/yr
{
  const starters = u.starters.map(id => W.players[id]);
  const [freshRet, legendA, legendB, legendC] = starters;

  // Fresh player with 0 in-save stats/awards must score 0 and NOT be inducted
  retirePlayer(W, freshRet);
  assert.equal(hofScore(W, freshRet).score, 0, 'in-save-only: 0 achievements = 0 HoF score');

  // Give legendA an Immortal career (>= 300: 4 Convergence titles + 2 World Cups + 3 Finals MVPs + deep career stats)
  for (let k = 0; k < 4; k++) {
    W.comps[`${W.year - k}-convergence`] = { key: `${W.year - k}-convergence`, name: 'Grand Convergence', kind: 'intl', event: 'convergence', year: W.year - k, done: true, final: { roster: k === 0 ? [legendA.id, legendB.id, legendC.id] : [legendA.id] } };
  }
  legendA.awards.push(
    `Grand Convergence ${W.year} Finals MVP`, `Grand Convergence ${W.year - 1} Finals MVP`, `Grand Convergence ${W.year - 2} Finals MVP`,
    `World Cup ${W.year} Champion`, `World Cup ${W.year - 1} Champion`, `World Cup ${W.year} MVP`,
    `LCK Spring ${W.year} MVP`, `LCK Summer ${W.year} MVP`, `LCK Spring ${W.year} All-Pro 1st team`,
  );
  legendA.stats[`${W.year}-spring-0-0`] = { gp: 280, w: 220, k: 1600, d: 350, a: 1400, dmg: 5200000, mins: 8400, mvp: 35, rating: 2280 };
  legendA.champStats.helvar = { gp: 55, w: 42, k: 300, d: 70, a: 260 };

  // Give legendB and legendC HoF-worthy careers (>= 150) to verify max 2 per year + queue
  legendB.awards.push(
    `Grand Convergence ${W.year} Finals MVP`, `World Cup ${W.year} Champion`,
    `LCK Spring ${W.year} MVP`, `LCK Summer ${W.year} MVP`,
    `LCK Spring ${W.year} All-Pro 1st team`, `LCK Summer ${W.year} All-Pro 1st team`,
  );
  legendB.stats[`${W.year}-spring-0-0`] = { gp: 180, w: 135, k: 900, d: 280, a: 800, dmg: 3400000, mins: 5400, mvp: 20, rating: 1440 };
  legendC.awards.push(
    `World Cup ${W.year} Champion`, `World Cup ${W.year} MVP`,
    `LCK Spring ${W.year} MVP`, `LCK Summer ${W.year} MVP`,
    `LCK Spring ${W.year} All-Pro 1st team`, `LCK Summer ${W.year} All-Pro 1st team`,
  );
  legendC.stats[`${W.year}-spring-0-0`] = { gp: 160, w: 118, k: 780, d: 260, a: 700, dmg: 2900000, mins: 4800, mvp: 16, rating: 1260 };

  assert.ok(hofScore(W, legendA).score >= HOF_IMMORTAL, `legendA should be Immortal (${hofScore(W, legendA).score})`);
  assert.ok(hofScore(W, legendB).score >= HOF_THRESHOLD, `legendB should clear threshold (${hofScore(W, legendB).score})`);
  assert.ok(hofScore(W, legendC).score >= HOF_THRESHOLD, `legendC should clear threshold (${hofScore(W, legendC).score})`);

  // Active on-pace watchlist sees them before retirement
  const onPace = hofActiveOnPace(W, 5);
  assert.equal(onPace[0].p.id, legendA.id, 'legendA leads active on-pace list');

  // Retire all 3 legends and run immediate auto-committee induction
  retirePlayer(W, legendA);
  retirePlayer(W, legendB);
  retirePlayer(W, legendC);

  // Verify snapshotOnRetire preserved signature champ before champStats was cleared
  assert.equal(legendA.sigChamp, 'helvar', 'signature champion snapshotted on retirement');
  assert.equal(legendA.primaryClub?.id, u.id, 'primary club snapshotted on retirement');

  const cls1 = hofInductClass(W);
  assert.equal(cls1.length, HOF_MAX_PER_YEAR, 'max 2 inductees per year');
  assert.equal(cls1[0].pid, legendA.id);
  assert.equal(cls1[0].tier, 'Immortal Legend');
  assert.equal(cls1[0].sigChamp, 'helvar');
  assert.equal(legendA.hofYear, W.year);
  assert.equal(freshRet.hofYear, undefined, '0-score retiree must not be inducted');

  // 3rd qualified legend stays in eligible retired queue and gets inducted next year
  const queued = hofEligibleRetired(W, 5);
  assert.ok(queued.some(x => x.p.id === legendC.id), '3rd qualified legend waits in eligible retired queue');
  W.year++;
  const cls2 = hofInductClass(W);
  assert.equal(cls2.length, 1);
  assert.equal(cls2[0].pid, legendC.id);
  assert.equal(ensureHallOfFame(W).inductees.length, 3);

  // Career leaders include Hall of Famers
  const leaders = allTimeCareerLeaders(W, 'all', 5);
  assert.equal(leaders.kills[0].pid, legendA.id);
  assert.ok(leaders.kills[0].hofYear != null);
}

console.log('records.test.mjs OK: Records & Hall of Fame verified.');
