// League wage-cap compliance: immediate heavy fine + embargo, then forced sales + points deduction, and clearing on compliance.
import assert from 'node:assert/strict';
import {
  createWorld, newSeason, setUserTeam, userTeam, payroll, wageCap, effectiveWageBudget, weeklyFinance,
  CAP_SANCTIONS, isCapEmbargoed, isCapBanned, capStatus, renew,
} from '../js/career.js';

const pay = (W, t, amount) => { t.cash += amount; };

// 1. No league sanction when merely over the internal board budget (still under league cap).
{
  const W = createWorld(); newSeason(W);
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  const u = userTeam(W);
  u.budgets.wage = Math.max(0, payroll(W, u) - 1000);
  assert.ok(payroll(W, u) <= wageCap(u));
  weeklyFinance(W, pay);
  assert.equal(u.capBreach, undefined, 'under league cap must not trigger cap sanctions');
  assert.ok(!isCapEmbargoed(u));
}

// 2. First breach: heavy fine, transfer/renewal embargo, board hit; repeated weeks force sales + points deduction.
{
  const W = createWorld(); newSeason(W);
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  const u = userTeam(W);
  const league = Object.values(W.comps).find(c => c.kind === 'league' && c.year === W.year && c.region === u.region && c.tier === u.tier);
  assert.ok(league?.table?.[u.id], 'current league table exists');
  league.table[u.id].w = 5;
  let finedTotal = 0;
  const payTracked = (W2, t, amount, cat) => { t.cash += amount; if (cat === 'fines' && t.id === u.id) finedTotal += -amount; };
  const high = W.players[u.players[0]];
  high.wage += 600000;
  assert.ok(payroll(W, u) > wageCap(u));
  weeklyFinance(W, payTracked);
  assert.equal(u.capBreach.stage, 1);
  assert.ok(u.capBreach.fined >= CAP_SANCTIONS.minFine, 'heavy fine applied');
  assert.equal(u.capEmbargo, true, 'embargo active');
  assert.equal(finedTotal, u.capBreach.fined, 'fine booked and deducted through the finance ledger');
  assert.ok(isCapEmbargoed(u));
  assert.ok(capStatus(W, u).breached);
  assert.ok(isCapBanned(W, u), 'non-compliant club banned from playoffs/internationals');
  const rr = renew(W, u.players[0], { wage: W.players[u.players[0]].wage, years: 2, bonus: 0, promises: [] });
  assert.equal(rr.ok, false);
  assert.match(rr.msg, /embargo/i);

  weeklyFinance(W, payTracked);
  assert.equal(u.capBreach.stage, 1, 'resolution window still open after one week');
  weeklyFinance(W, payTracked);
  const pointSanction = u.capSanctionLog.find(x => x.type === 'points-deduction');
  assert.ok(pointSanction && pointSanction.wins >= CAP_SANCTIONS.pointsWins, 'league win deduction applied');
  assert.equal(league.table[u.id].deduct, pointSanction.wins);
  assert.equal(league.table[u.id].w, Math.max(0, 5 - pointSanction.wins));
  assert.ok(payroll(W, u) <= wageCap(u), 'forced sales bring payroll under the cap');
  assert.equal(u.capEmbargo, undefined, 'embargo lifted immediately once compliant');
  assert.equal(u.capBreach, undefined);
  assert.ok(u.capSanctionLog.some(x => x.type === 'fine'));
  assert.ok(u.capSanctionLog.some(x => x.type === 'forced-sale' && x.players.length > 0));
}

// 3. Voluntary compliance before the deadline clears the breach and embargo.
{
  const W = createWorld(); newSeason(W);
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  const u = userTeam(W);
  W.players[u.players[0]].wage += 600000;
  weeklyFinance(W, pay);
  assert.equal(u.capBreach.stage, 1);
  W.players[u.players[0]].wage -= 600000;
  weeklyFinance(W, pay);
  assert.equal(u.capBreach, undefined);
  assert.equal(u.capEmbargo, undefined);
}

// 4. AI clubs face the same compliance rules.
{
  const W = createWorld(); newSeason(W);
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  const ai = W.teams.find(t => t.id !== W.userTeamId && t.tier === 0);
  W.players[ai.players[0]].wage += 700000;
  assert.ok(payroll(W, ai) > wageCap(ai));
  weeklyFinance(W, pay);
  assert.equal(ai.capBreach?.stage, 1);
  assert.equal(ai.capEmbargo, true);
  assert.ok(ai.capBreach.fined >= CAP_SANCTIONS.minFine);
  assert.equal(isCapBanned(W, ai), true);
}

console.log('wage-cap-sanctions ok');
