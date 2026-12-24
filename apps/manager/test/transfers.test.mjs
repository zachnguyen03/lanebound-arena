// Tests Transfer Market Overhaul: transfer windows, dynamic valuation (Sig/form/rivalry/desperation),
// incoming bid counter-offers, AI-to-AI transfers, player loans, and Bosman pre-contracts.
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, team, teamPlayers, allPlayers, ROSTER_MIN,
  transferWindow, marketValue, smartAskingPrice, clubResponse, counterIncomingOffer,
  loanTargets, loanOutPlayer, recallLoan, loanedOutPlayers, loanRecallInfo, canRecallLoan, returnExpiredLoans,
  canPreContract, offerPreContract, interestedClubs, offseasonPlayers, addRivalry, weekly, playerAsk,
  isMoveLocked,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
const u = userTeam(W);
const other = W.teams.find(t => t.id !== u.id && t.tier === 0);
const target = W.players[other.players[0]];

// 1. Transfer window open / closed
{
  W.day = 5;
  assert.ok(transferWindow(W).open, 'Day 5 should be in off-season open window');
  W.day = 80;
  assert.ok(!transferWindow(W).open, 'Day 80 should be closed');
  const closedResp = clubResponse(W, target.id, { fee: 500000 });
  assert.equal(closedResp.result, 'reject');
  assert.ok(closedResp.msg.includes('closed'), `Expected closed window message, got: ${closedResp.msg}`);
  W.day = 160;
  assert.ok(transferWindow(W).open, 'Day 160 should be in mid-season open window');
  console.log('✓ Transfer windows passed');
}

// 2. Dynamic valuation: Signature premium, rivalry tax, cash-strapped discount
{
  const baseVal = marketValue(W, target);
  target.sig = 'pillar-of-the-split';
  assert.ok(marketValue(W, target) > baseVal, 'Signature card should raise market value');
  delete target.sig;

  const normalAsk = smartAskingPrice(W, target, u);
  addRivalry(W, u.id, other.id, 4);
  const rivalAsk = smartAskingPrice(W, target, u);
  assert.ok(rivalAsk > normalAsk, `Rivalry tax should raise asking price (${rivalAsk} vs ${normalAsk})`);

  other.cash = -200000;
  const crisisAsk = smartAskingPrice(W, target, u);
  assert.ok(crisisAsk < rivalAsk, `Cash-strapped seller should discount asking price (${crisisAsk} vs ${rivalAsk})`);
  other.cash = 2000000;
  console.log('✓ Dynamic valuation & club posture passed');
}

// 3. Incoming AI bid counter-offers
{
  const myP = teamPlayers(W, u)[0];
  const mv = marketValue(W, myP);
  const o = { id: 'o_test_1', pid: myP.id, from: other.id, fee: Math.round(mv * 0.9 / 1000) * 1000, wage: myP.wage, contractEnd: W.year + 2, expires: W.day + 14, year: W.year, status: 'open' };
  W.offers.push(o);
  const rOk = counterIncomingOffer(W, o.id, Math.round(o.fee * 1.15));
  assert.ok(rOk.ok && o.fee > Math.round(mv * 0.9 / 1000) * 1000, `Counter +15% should raise fee: ${rOk.msg}`);

  const o2 = { id: 'o_test_2', pid: myP.id, from: other.id, fee: Math.round(mv * 0.9 / 1000) * 1000, wage: myP.wage, contractEnd: W.year + 2, expires: W.day + 14, year: W.year, status: 'open' };
  W.offers.push(o2);
  const rWalk = counterIncomingOffer(W, o2.id, Math.round(mv * 3));
  assert.ok(!rWalk.ok && o2.status === 'rejected', 'Greedy counter should make buyer walk away');
  console.log('✓ Incoming bid counter-offers passed');
}

// 4. Living AI-to-AI transfers during open window
{
  // List one strong player per role, each from a different Tier-1 club, so whichever role the
  // week's AI buyers are short in, there is a listed high-OVR target (tighter club budgets and
  // per-role shopping made a single listing knife-edge).
  const listed = [];
  const usedSellers = new Set();
  for (const role of ['Top', 'Jungle', 'Mid', 'Carry', 'Support']) {
    const sellerAi = W.teams.find(t => t.id !== u.id && t.tier === 1 && !usedSellers.has(t.id) && t.players.length > ROSTER_MIN
      && t.players.some(pid => W.players[pid].role === role));
    if (!sellerAi) continue;
    usedSellers.add(sellerAi.id);
    const p = W.players[sellerAi.players.find(pid => W.players[pid].role === role)];
    p.listed = true;
    for (const k of ['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork']) p[k] = 84;
    listed.push({ p, origClub: p.teamId });
  }
  assert.ok(listed.length >= 3, `Expected listed stars from at least 3 Tier-1 sellers, got ${listed.length}`);
  // Walk the whole mid-season window (days 145..194), one weekly tick per week.
  let mover = null;
  for (let day = 145; day <= 194 && !mover; day += 7) {
    W.day = day;
    assert.ok(transferWindow(W).open, `Day ${day} should be inside the mid-season window`);
    weekly(W);
    mover = listed.find(({ p, origClub }) => p.teamId && p.teamId !== origClub && p.teamId !== u.id)?.p ?? null;
  }
  assert.ok(mover, 'AI-to-AI market should buy listed high-OVR players during open window');
  console.log(`✓ Living AI-to-AI transfers passed (${mover.name} moved to ${mover.teamId})`);
}

// 5. Player loans (loan out, recall eligibility, and season-end return)
{
  W.day = 80; // Spring split
  const sub = allPlayers(W, u).find(p => !u.starters.includes(p.id));
  assert.ok(sub, 'User club should have a non-starter to loan');
  const origSquad = sub.squad;
  const dests = loanTargets(W, sub);
  assert.ok(dests.length > 0, 'Should have eligible loan destinations');
  const rLoan = loanOutPlayer(W, sub.id, dests[0].id);
  assert.ok(rLoan.ok, `Loan out failed: ${rLoan.msg}`);
  assert.equal(sub.teamId, dests[0].id);
  assert.equal(loanedOutPlayers(W, u).length, 1);
  assert.equal(sub.loan.startSplit, 'spring');
  assert.equal(sub.loan.recallFrom, 'summer');
  assert.equal(sub.loan.recallFromYear, W.year);
  assert.ok(!u.players.includes(sub.id) && !u.academy.includes(sub.id), 'Loaned player must leave active squad lists');
  assert.ok(!u.starters.includes(sub.id), 'Loaned player must not be in active starters');
  assert.equal(canRecallLoan(W, sub), false, 'Recall must be blocked before the starting split ends');
  const early = recallLoan(W, sub.id);
  assert.equal(early.ok, false);
  assert.match(early.msg, /Cannot recall until the Spring split ends/);
  assert.ok(sub.loan && sub.teamId === dests[0].id, 'Rejected recall must leave the loan intact');

  // After the starting split ends (Summer split) recall is allowed.
  W.day = 200;
  assert.equal(canRecallLoan(W, sub), true);
  const rRecall = recallLoan(W, sub.id);
  assert.ok(rRecall.ok, `Recall failed: ${rRecall.msg}`);
  assert.equal(sub.teamId, u.id);
  const expectedSquad = origSquad === 'first' ? 'first' : 'academy';
  assert.equal(sub.squad, expectedSquad, 'Recall should restore the original squad');
  assert.ok((expectedSquad === 'first' ? u.players : u.academy).includes(sub.id));
  assert.equal(loanedOutPlayers(W, u).length, 0);
  assert.ok(!(team(W, dests[0].id)?.players ?? []).includes(sub.id), 'Recalled player must leave the host squad');

  // Summer loan is not recallable within the same split; season-end auto-return still works.
  assert.ok(loanOutPlayer(W, sub.id, dests[0].id).ok);
  assert.equal(canRecallLoan(W, sub), false, 'Summer loan recall is locked until the split ends');
  const returned = returnExpiredLoans(W);
  assert.ok(returned >= 1 && sub.teamId === u.id && !sub.loan, 'Expired loans must auto-return at season end');
  console.log('✓ Player loans (out, recall eligibility, season-end return) passed');
}

// 6. Bosman pre-contracts
let preContractArrivalId = null;
{
  W.day = 200; // second half of season
  const bosTarget = W.players[other.players[1]];
  bosTarget.contractEnd = W.year;
  bosTarget.wantsOut = true; // willing to enter Bosman pre-contract talks even if clubs are rivals
  assert.ok(canPreContract(W, bosTarget, u), 'Expiring player at day 200 should be Bosman-eligible');
  const ask = playerAsk(bosTarget, u);
  const rPre = offerPreContract(W, bosTarget.id, { wage: Math.round(ask * 1.15), years: 2, bonus: 0, promises: [] });
  assert.ok(rPre.ok, `Pre-contract should succeed: ${rPre.msg}`);
  assert.equal(bosTarget.preContract.to, u.id);
  offseasonPlayers(W);
  assert.equal(bosTarget.teamId, u.id, 'Pre-contract player must join user club at offseason rollover');
  assert.ok(!bosTarget.preContract, 'preContract field should clear on arrival');
  preContractArrivalId = bosTarget.id;
  console.log('✓ Bosman pre-contracts passed');
}

// 7. Interested clubs (FM-style player profile interest)
{
  // Players who just joined (e.g. the §6 pre-contract arrival) are move-locked for a split and
  // must not attract interest; use an unlocked starter for the positive case.
  const locked = W.players[preContractArrivalId];
  assert.ok(isMoveLocked(W, locked), 'Fresh pre-contract arrival should be move-locked');
  assert.equal(interestedClubs(W, locked, 5).length, 0, 'Move-locked player must not attract interested clubs');
  const star = teamPlayers(W, u).find(p => u.starters.includes(p.id) && !isMoveLocked(W, p));
  assert.ok(star, 'User squad should have an unlocked starter for interest test');
  star.listed = true;
  star.contractEnd = W.year;
  // Give a same-region rival cash & open slot
  const rival = W.teams.find(t => t.id !== u.id && t.region === u.region && t.tier === 0);
  if (rival) rival.cash = Math.max(rival.cash, 3_000_000);
  const clubs = interestedClubs(W, star, 5);
  assert.ok(clubs.length > 0, 'Listed expiring star should attract interested clubs');
  assert.ok(clubs.every(c => c.team.id !== u.id && ['Bid', 'Major', 'Minor'].includes(c.level)));
  console.log(`✓ Interested clubs passed (${clubs.map(c => `${c.team.tag}:${c.level}`).join(', ')})`);
}

// 8. Legacy loan migration: derive recall eligibility from loan transfer history or default next split.
{
  const W4 = createWorld();
  const u4t = W4.teams.find(t => t.tier === 0);
  setUserTeam(W4, u4t.id);
  const u4 = userTeam(W4);
  const p = allPlayers(W4, u4).find(x => !u4.starters.includes(x.id));
  assert.ok(p, 'Need a non-starter for legacy loan migration test');
  const host = W4.teams.find(t => t.id !== u4.id && t.tier > 0);
  assert.ok(host, 'Need a lower-tier host');
  u4.players = u4.players.filter(id => id !== p.id);
  u4.academy = u4.academy.filter(id => id !== p.id);
  host.players.push(p.id);
  p.teamId = host.id; p.squad = 'first';
  p.loan = { from: u4.id, origSquad: 'first', untilYear: W4.year, wageShare: 0.7 };
  p.transfers = [{ year: W4.year, day: 10, fromId: u4.id, toId: host.id, from: u4.name, to: host.name, kind: 'loan', fee: 0 }];
  W4.day = 80; // Spring split, after the recorded loan move (also Spring)
  const info = loanRecallInfo(W4, p);
  assert.equal(info.startSplit, 'spring', 'Legacy loan start split derived from transfer history');
  assert.equal(info.startYear, W4.year);
  assert.equal(info.recallFrom, 'summer');
  assert.equal(info.eligible, false, 'Legacy spring loan not recallable until summer');
  assert.equal(canRecallLoan(W4, p), false);
  W4.day = 200; // Summer split
  assert.equal(canRecallLoan(W4, p), true, 'Legacy spring loan becomes recallable after the split ends');

  // No transfer history: default to the current split, so recall unlocks in the next split.
  const p2 = Object.values(W4.players).find(x => x.id !== p.id && x.teamId === u4.id && !u4.starters.includes(x.id));
  assert.ok(p2, 'Need a second non-starter for no-history legacy loan');
  u4.players = u4.players.filter(id => id !== p2.id);
  u4.academy = u4.academy.filter(id => id !== p2.id);
  host.players.push(p2.id);
  p2.teamId = host.id; p2.squad = 'first';
  p2.loan = { from: u4.id, origSquad: 'first', untilYear: W4.year, wageShare: 0.7 };
  p2.transfers = [];
  W4.day = 80;
  const info2 = loanRecallInfo(W4, p2);
  assert.equal(info2.startSplit, 'spring');
  assert.equal(info2.recallFrom, 'summer');
  assert.equal(info2.eligible, false, 'No-history legacy loan defaults to next split');
  W4.day = 200;
  assert.equal(canRecallLoan(W4, p2), true);
  console.log('✓ Legacy loan recall migration passed');
}
