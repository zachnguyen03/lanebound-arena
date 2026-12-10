import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, team, staffMarket, hireStaff,
  ensureClubHistory, historyAfterGame, historyTrophy, clubLegends, clubRecords,
  retireJersey, hasRetiredJersey, maybeReturnAsCoach, LEGEND_MIN_GAMES,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
const u = userTeam(W);
const opp = W.teams.find(t => t.id !== u.id && t.region === u.region);
const star = W.players[u.starters[0]];
const otherBlue = u.starters.slice(1).map(id => W.players[id]);
const redPlayers = opp.starters.map(id => W.players[id]);

function fakeSum(winnerSide, blueScore, redScore, starKills = 8, starRating = 8.4) {
  return {
    winner: winnerSide,
    score: [blueScore, redScore],
    duration: 240,
    mvp: star.id,
    players: [
      { pid: star.id, side: 0, role: star.role, champ: 'vanguard', k: starKills, d: 1, a: 6, rating: starRating },
      ...otherBlue.map(p => ({ pid: p.id, side: 0, role: p.role, champ: 'vanguard', k: 2, d: 2, a: 5, rating: 6.5 })),
      ...redPlayers.map(p => ({ pid: p.id, side: 1, role: p.role, champ: 'vanguard', k: 1, d: 4, a: 2, rating: 5.2 })),
    ],
  };
}

// 1. Game history & all-time records
historyAfterGame(W, fakeSum(0, 18, 6, 9, 8.9), u.id, opp.id);
historyAfterGame(W, fakeSum(0, 22, 4, 12, 9.4), u.id, opp.id);
historyAfterGame(W, fakeSum(1, 7, 15, 3, 5.1), u.id, opp.id);

const rec = clubRecords(W, u);
assert.equal(rec.games, 3);
assert.equal(rec.wins, 2);
assert.equal(rec.bestStreak, 2);
assert.equal(rec.curStreak, 0);
assert.equal(rec.biggestWin.score, '22-4');
assert.equal(rec.mostKillsGame.pid, star.id);
assert.equal(rec.mostKillsGame.kills, 12);
assert.equal(rec.bestRatingGame.rating, 9.4);
assert.equal(rec.mostGames.gp, 3);
assert.equal(rec.mostKills.k, 24);
assert.equal(rec.mostMvps.mvp, 3);

// 2. Trophy cabinet & legends
historyTrophy(W, u, { name: 'LCK Spring Playoffs', kind: 'playoffs' }, [...u.starters]);
const h = ensureClubHistory(u);
assert.equal(h.trophies.length, 1);
assert.equal(h.trophies[0].label, `LCK Spring Playoffs ${W.year}`);

const legends = clubLegends(W, u);
assert.ok(legends.length >= 5);
assert.equal(legends[0].pid, star.id);
assert.equal(legends[0].trophies, 1);
assert.ok(['Icon', 'Legend'].includes(legends[0].tier));

// 3. Jersey retirement rules & persistence
const badNum = retireJersey(W, u.id, star.id, 105);
assert.equal(badNum.ok, false);

const okRetire = retireJersey(W, u.id, star.id, 7);
assert.equal(okRetire.ok, true);
assert.equal(hasRetiredJersey(W, star.id), true);
assert.equal(star.retiredJerseys[0].number, 7);

const dupPlayer = retireJersey(W, u.id, star.id, 10);
assert.equal(dupPlayer.ok, false);

const dupNum = retireJersey(W, u.id, otherBlue[0].id, 7);
assert.equal(dupNum.ok, false);

// Ineligible player (0 games, 0 trophies) cannot have jersey retired
const rookie = W.players[opp.starters[0]];
const inelig = retireJersey(W, u.id, rookie.id, 99);
assert.equal(inelig.ok, false);

// 4. Retired notable player returns as coach & persists in staffMarket
star.decision = 82;
star.teamwork = 80;
star.resilience = 78;
star.awards.push('LCK MVP 2026');
const mailBefore = W.inbox.length;
const coach = maybeReturnAsCoach(W, star, u.id, () => 0.01);
assert.ok(coach, 'notable player should enter coaching market');
assert.equal(coach.formerPlayerId, star.id);
assert.equal(coach.formerClubId, u.id);
assert.ok(coach.rating >= 10 && coach.rating <= 19);
assert.ok(W.inbox.length > mailBefore, 'user club receives alumni coaching mail');

// Staff market includes former-pro coach even after weekly pool refresh
W.day += 14;
const market = staffMarket(W);
assert.ok(market.some(c => c.id === coach.id), 'former-pro coach persists in staffMarket');

// Hiring removes them from W.formerPlayerCoaches
u.cash = 5_000_000;
const hireErr = hireStaff(W, 'strategy', coach.id);
assert.equal(hireErr, null);
assert.equal(u.staff.strategy.id, coach.id);
assert.equal(W.formerPlayerCoaches.some(c => c.id === coach.id), false);

console.log(`history.test.mjs ok (LEGEND_MIN_GAMES=${LEGEND_MIN_GAMES})`);
