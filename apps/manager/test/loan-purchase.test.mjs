import assert from 'node:assert/strict';
import {
  createWorld, newSeason, setUserTeam, team, askingPrice, clubResponse, offerTerms, playerAsk,
  returnAcademyLoans, returnExpiredLoans, loanTargets, loanOutPlayer, recordTransfer,
} from '../js/career.js';

const W = createWorld();
newSeason(W);

// Pick a wealthy Tier 0 user club so budget/interest never blocks the purchase flow.
const u = W.teams.find(t => t.tier === 0 && t.region === 'Westmark');
setUserTeam(W, u.id);
u.cash = 10_000_000;
u.budgets = { ...(u.budgets ?? {}), transfer: 5_000_000, wage: 3_000_000 };
u.rep = 95;

// 1. Buying an AI player currently out on an academy loan:
//    negotiates with & pays parent club, terminates host loan, clears p.loan, and survives split & season transitions.
const loaned = Object.values(W.players).find(p => p?.loan?.academy && p.loan.from !== u.id && p.teamId !== u.id);
assert.ok(loaned, 'Expected at least one AI academy loan in fresh season');
const parent = team(W, loaned.loan.from);
const host = team(W, loaned.teamId);
assert.notEqual(parent.id, host.id);

const parentCashBefore = parent.cash;
const hostCashBefore = host.cash;
const ask = askingPrice(W, loaned);
let bidFee = Math.max(Math.ceil(ask * 1.25 / 1000) * 1000, 100_000);

let res = clubResponse(W, loaned.id, { fee: bidFee });
if (res.result === 'counter' && res.counter) {
  bidFee = res.counter;
  res = clubResponse(W, loaned.id, { fee: bidFee });
}
assert.equal(res.result, 'accept', `Expected parent club to accept generous bid, got: ${res.msg}`);
assert.ok(res.msg.includes(parent.name), `Expected parent club name (${parent.name}) in response: ${res.msg}`);

const termsRes = offerTerms(W, loaned.id, {
  wage: Math.max(playerAsk(loaned, u) * 2, 40_000),
  years: 3,
  bonus: 10_000,
  promises: [],
});
assert.equal(termsRes.ok, true, `Expected terms acceptance, got: ${termsRes.msg}`);
assert.equal(loaned.teamId, u.id, 'Player should belong to user club');
assert.equal(loaned.loan, undefined, 'p.loan must be cleared after permanent purchase');
assert.equal(parent.cash, parentCashBefore + bidFee, 'Parent club must receive the transfer fee');
assert.equal(host.cash, hostCashBefore, 'Borrowing host club must not receive the transfer fee');
assert.ok(!host.players.includes(loaned.id), 'Player must be removed from borrowing host club');
assert.equal(loaned.transfers[0].fromId, parent.id, 'Transfer history should record parent club as seller');
assert.equal(loaned.transfers[0].toId, u.id, 'Transfer history should record user club as buyer');

// Advancing through Spring -> Summer and season end must NOT send the player back to parent.
returnAcademyLoans(W, { split: 'spring' });
returnAcademyLoans(W, { hostTop: true });
returnExpiredLoans(W);
assert.equal(loaned.teamId, u.id, 'Purchased former loanee must stay at user club across split and year rollovers');
assert.ok(u.players.includes(loaned.id) || u.academy.includes(loaned.id), 'Purchased former loanee must remain on user roster');

// 2. Stale-loan migration guard for older saves:
//    simulate a save where a player already joined user club permanently but still had stale p.loan.
const stale = W.players[u.players.find(id => id !== loaned.id)];
stale.loan = { from: parent.id, origSquad: 'academy', untilYear: W.year, academy: true, untilSplit: 'spring' };
recordTransfer(W, stale, parent.id, u.id, 50_000, 'transfer');
returnAcademyLoans(W, { split: 'spring' });
returnExpiredLoans(W);
assert.equal(stale.teamId, u.id, 'Stale loan after permanent transfer must not yank player back');
assert.equal(stale.loan, undefined, 'Stale p.loan should be cleaned up automatically');

// 3. Cannot bid on your own loaned-out player (must recall instead).
const ownSub = W.players[u.academy[0] ?? u.players.find(id => !u.starters.includes(id))];
const dest = loanTargets(W, ownSub)[0];
assert.ok(dest && loanOutPlayer(W, ownSub.id, dest.id).ok, 'Expected to loan out own player');
const ownBid = clubResponse(W, ownSub.id, { fee: 100_000 });
assert.equal(ownBid.result, 'reject', 'Bidding on own loaned-out player must be rejected');
assert.ok(ownBid.msg.includes('recall from loan'), `Expected recall hint, got: ${ownBid.msg}`);

// 4. Cannot buy a player who already agreed a Bosman pre-contract elsewhere.
const target = Object.values(W.players).find(p => p && !p.retired && p.teamId && p.teamId !== u.id && !p.loan && !p.preContract);
assert.ok(target);
const rival = W.teams.find(t => t.id !== u.id && t.id !== target.teamId);
target.preContract = { to: rival.id, wage: target.wage, years: 2, bonus: 0, promises: [], year: W.year + 1 };
const preBid = clubResponse(W, target.id, { fee: 500_000 });
assert.equal(preBid.result, 'reject', 'Bidding on a player with an active pre-contract must be rejected');

console.log('loan-purchase.test.mjs ok');
