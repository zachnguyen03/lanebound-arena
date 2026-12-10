// Tests Transfer Market Overhaul: transfer windows, dynamic valuation (Sig/form/rivalry/desperation),
// incoming bid counter-offers, AI-to-AI transfers, player loans, and Bosman pre-contracts.
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, teamPlayers, allPlayers, ROSTER_MIN,
  transferWindow, marketValue, smartAskingPrice, clubResponse, counterIncomingOffer,
  loanTargets, loanOutPlayer, recallLoan, loanedOutPlayers, returnExpiredLoans,
  canPreContract, offerPreContract, interestedClubs, offseasonPlayers, addRivalry, weekly, playerAsk,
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
  W.day = 160;
  // List a strong player on a Tier-1 club so an affluent Tier-0 AI club buys them
  const sellerAi = W.teams.find(t => t.id !== u.id && t.tier === 1 && t.players.length > ROSTER_MIN);
  const starAi = W.players[sellerAi.players[0]];
  starAi.listed = true;
  for (const k of ['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork']) starAi[k] = 84;
  const origClub = starAi.teamId;
  let moved = false;
  for (let wk = 0; wk < 8 && !moved; wk++) {
    weekly(W);
    if (starAi.teamId && starAi.teamId !== origClub) moved = true;
  }
  assert.ok(moved, 'AI-to-AI market should buy listed high-OVR players during open window');
  console.log(`✓ Living AI-to-AI transfers passed (${starAi.name} moved to ${starAi.teamId})`);
}

// 5. Player loans (loan out, recall, and season-end return)
{
  const sub = allPlayers(W, u).find(p => !u.starters.includes(p.id));
  assert.ok(sub, 'User club should have a non-starter to loan');
  const dests = loanTargets(W, sub);
  assert.ok(dests.length > 0, 'Should have eligible loan destinations');
  const rLoan = loanOutPlayer(W, sub.id, dests[0].id);
  assert.ok(rLoan.ok, `Loan out failed: ${rLoan.msg}`);
  assert.equal(sub.teamId, dests[0].id);
  assert.equal(loanedOutPlayers(W, u).length, 1);

  const rRecall = recallLoan(W, sub.id);
  assert.ok(rRecall.ok, `Recall failed: ${rRecall.msg}`);
  assert.equal(sub.teamId, u.id);
  assert.equal(loanedOutPlayers(W, u).length, 0);

  // Loan again and verify season-end auto-return
  loanOutPlayer(W, sub.id, dests[0].id);
  const returned = returnExpiredLoans(W);
  assert.ok(returned >= 1 && sub.teamId === u.id && !sub.loan, 'Expired loans must auto-return at season end');
  console.log('✓ Player loans (out, recall, season-end return) passed');
}

// 6. Bosman pre-contracts
{
  W.day = 200; // second half of season
  const bosTarget = W.players[other.players[1]];
  bosTarget.contractEnd = W.year;
  assert.ok(canPreContract(W, bosTarget, u), 'Expiring player at day 200 should be Bosman-eligible');
  const ask = playerAsk(bosTarget, u);
  const rPre = offerPreContract(W, bosTarget.id, { wage: Math.round(ask * 1.15), years: 2, bonus: 0, promises: [] });
  assert.ok(rPre.ok, `Pre-contract should succeed: ${rPre.msg}`);
  assert.equal(bosTarget.preContract.to, u.id);
  offseasonPlayers(W);
  assert.equal(bosTarget.teamId, u.id, 'Pre-contract player must join user club at offseason rollover');
  assert.ok(!bosTarget.preContract, 'preContract field should clear on arrival');
  console.log('✓ Bosman pre-contracts passed');
}

// 7. Interested clubs (FM-style player profile interest)
{
  const star = W.players[u.starters[0]];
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
