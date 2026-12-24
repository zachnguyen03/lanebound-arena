// New transfer rules: one-split stay restriction for newly signed/traded players, and
// club protection lists (up to 5 players, premium pricing only).
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, transferWindow, moveLockKey, isMoveLocked, clubResponse, offerTerms,
  acceptOffer, marketValue, wageFor, team, teamPlayers, allPlayers, overall, chooseShopList, clubPlan,
  sellerReservation, canSell, setProtected, protectedIdsOf, PROTECTED_LIMIT, ensureTransferState,
  interestScore, payroll, effectiveWageBudget, wageCap, WAGE_CAP, ECONOMY_SCALE, weekly,
} from '../js/career.js';

// 1. The off-season window is one logical window across New Year, and a signing locks the player
//    until the next window (at least one split) — no GenG -> HLE -> GenG ten-day U-turns.
{
  const W = createWorld();
  ensureTransferState(W);
  const u = W.teams.filter(t => t.tier === 0).sort((a, b) => payroll(W, a) - payroll(W, b))[0];
  setUserTeam(W, u.id);
  W.day = 350; // off-season started in W.year (2027)
  const kOff = transferWindow(W).key;
  assert.equal(kOff, `${W.year}:off`);
  W.day = 10; W.year++; // Jan 10 next year, still the same off-season window
  assert.equal(transferWindow(W).key, kOff, 'off-season window must keep its identity across Jan 1');
  W.day = 145;
  assert.notEqual(transferWindow(W).key, kOff, 'mid-season is the next window');
  // restore the pre-signing timeline
  W.year--; W.day = 350;

  const seller = W.teams.find(t => t.tier === u.tier && t.id !== u.id) ?? W.teams.find(t => t.id !== u.id);
  const p = teamPlayers(W, seller).sort((a, b) => wageFor(a) - wageFor(b))[0];
  p.contractEnd = W.year + 2;
  p.listed = false;
  p.wantsOut = true; // willing to sign so this test isolates the move-lock rule
  u.cash = 20_000_000;
  u.budgets = { ...(u.budgets ?? {}), transfer: 20_000_000, wage: wageCap(u) };
  const fee = Math.max(100_000, Math.round(marketValue(W, p) * 2 / 1000) * 1000);
  const resp = clubResponse(W, p.id, { fee });
  assert.equal(resp.result, 'accept', resp.msg);
  const wage = Math.max(20_000, Math.round(wageFor(p) * 2 / 500) * 500);
  const terms = offerTerms(W, p.id, { wage, years: 3, bonus: 0, promises: [] });
  assert.ok(terms.ok, terms.msg);
  assert.equal(p.teamId, u.id);
  assert.ok(p.moveLockWindow, 'signing records the window lock');
  assert.equal(p.moveLockWindow, kOff);
  assert.equal(isMoveLocked(W, p), true, 'signed in the off-season window: locked');

  // Cross Jan 1 inside the same off-season window: still locked, cannot be sold back.
  W.year++;
  W.day = 10;
  assert.equal(isMoveLocked(W, p), true, 'still locked after New Year inside the same window');
  const offer = { id: 'o_kiin_return', pid: p.id, from: seller.id, fee: fee * 2, wage: p.wage, contractEnd: W.year + 2, expires: W.day + 14, year: W.year, status: 'open' };
  W.offers.push(offer);
  const err = acceptOffer(W, offer.id);
  assert.ok(err && p.teamId === u.id, 'a newly signed player cannot be sold in the same window');
  assert.ok(err.includes('next transfer window'), err);
  // Another club trying to buy a locked player is rejected at the fee stage too.
  const lockedOther = teamPlayers(W, seller)[0];
  lockedOther.moveLockWindow = kOff;
  assert.equal(isMoveLocked(W, lockedOther), true);
  assert.equal(interestScore(W, lockedOther, u), null, 'no interest in a locked player');
  const blocked = clubResponse(W, lockedOther.id, { fee: 5_000_000 });
  assert.equal(blocked.result, 'reject');
  assert.ok(blocked.msg.includes('must stay'), blocked.msg);

  // Next window (mid-season, after Spring split): unlocked and sellable again.
  W.day = 145;
  assert.equal(transferWindow(W).key, `${W.year}:mid`);
  assert.equal(isMoveLocked(W, p), false, 'unlocked in the next transfer window (one split later)');
  offer.year = W.year; offer.expires = W.day + 14;
  const ok = acceptOffer(W, offer.id);
  assert.equal(ok, null);
  assert.equal(p.teamId, seller.id);
}

// 2. AI buying/selling paths respect the same one-split lock.
{
  const W = createWorld();
  ensureTransferState(W);
  W.day = 160; // mid-season open
  const club = W.teams.find(t => t.tier === 0);
  const other = W.teams.find(t => t.tier === 0 && t.id !== club.id);
  const bench = teamPlayers(W, club).find(p => !club.starters.includes(p.id));
  assert.ok(bench);
  const key = transferWindow(W).key;
  bench.moveLockWindow = key;
  assert.equal(isMoveLocked(W, bench), true);
  assert.equal(interestScore(W, bench, other), null);
  assert.equal(canSell(W, club, bench, 1e12), false, 'locked player cannot be sold even for a huge fee');
  assert.ok(!(clubPlan(W, club).needs ?? []).some(() => false)); // plan still accessor-safe
  W.day = 315; // next (off-season) window
  assert.equal(isMoveLocked(W, bench), false);
  assert.equal(canSell(W, club, bench, 1e12), true);
}

// 3. Protection list: up to 5 players, premium pricing only (not a hard untouchable block).
{
  const W = createWorld();
  const club = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
  chooseShopList(W, club);
  const plan = clubPlan(W, club);
  assert.ok(plan.protectedIds.length <= PROTECTED_LIMIT, `at most ${PROTECTED_LIMIT} protected`);
  assert.ok(plan.protectedIds.length >= 1);
  assert.ok(plan.shopIds.length <= 5);
  assert.ok(plan.shopIds.every(id => !plan.protectedIds.includes(id)));
  // Listed players are never protected.
  const listed = teamPlayers(W, club).find(p => !plan.protectedIds.includes(p.id)) ?? teamPlayers(W, club)[0];
  listed.listed = true;
  chooseShopList(W, club);
  assert.ok(!clubPlan(W, club).protectedIds.includes(listed.id), 'listed player is not protected');
  listed.listed = false;
  chooseShopList(W, club);

  const buyer = W.teams.find(t => t.tier === 0 && t.id !== club.id && t.id !== W.userTeamId);
  const star = teamPlayers(W, club).find(p => club.starters.includes(p.id) && clubPlan(W, club).protectedIds.includes(p.id));
  assert.ok(star, 'a protected starter exists');
  const protectedAsk = sellerReservation(W, club, star, buyer);
  // Temporarily drop from the protection list to compare the premium.
  const saved = clubPlan(W, club).protectedIds;
  clubPlan(W, club).protectedIds = saved.filter(id => id !== star.id);
  const baseAsk = sellerReservation(W, club, star, buyer);
  clubPlan(W, club).protectedIds = saved;
  assert.ok(protectedAsk > baseAsk, `protected premium should raise the ask (${protectedAsk} vs ${baseAsk})`);
  assert.equal(canSell(W, club, star, 0), false, 'a lowball cannot buy a protected starter');
  assert.equal(canSell(W, club, star, protectedAsk), true, 'paying the premium can still buy them');

  // User protection: max 5, toggleable, and listed players cannot be protected.
  const user = W.teams.find(t => t.id !== club.id);
  setUserTeam(W, user.id);
  const myPlayers = allPlayers(W, user);
  for (let i = 0; i < PROTECTED_LIMIT; i++) assert.equal(setProtected(W, myPlayers[i].id, true), null);
  assert.equal(protectedIdsOf(W, user).length, PROTECTED_LIMIT);
  const err = setProtected(W, myPlayers[PROTECTED_LIMIT].id, true);
  assert.ok(typeof err === 'string' && err.includes(String(PROTECTED_LIMIT)), `sixth protection rejected: ${err}`);
  assert.equal(setProtected(W, myPlayers[0].id, false), null);
  assert.equal(protectedIdsOf(W, user).length, PROTECTED_LIMIT - 1);
  myPlayers[0].listed = true;
  const listedErr = setProtected(W, myPlayers[0].id, true);
  assert.ok(typeof listedErr === 'string' && listedErr.includes('Unlist'), listedErr);
  myPlayers[0].listed = false;
}

// 4. Wage cap is a flat $1.5M for every tier while club budgets differ beneath it.
{
  assert.deepEqual(WAGE_CAP, [1_500_000, 1_500_000, 1_500_000]);
  assert.equal(ECONOMY_SCALE, 1.5);
  const W = createWorld();
  const budgets = new Set(W.teams.map(t => effectiveWageBudget(t)));
  assert.ok(budgets.size > 20, 'each club has its own budget');
  for (const t of W.teams) {
    assert.equal(wageCap(t), 1_500_000);
    assert.ok(effectiveWageBudget(t) <= wageCap(t));
    assert.ok(payroll(W, t) <= wageCap(t));
  }
}

console.log('transfer-rules ok');
