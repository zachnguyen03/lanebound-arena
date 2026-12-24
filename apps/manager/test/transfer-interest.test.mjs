// Run: npx tsx apps/manager/test/transfer-interest.test.mjs — FM-style player transfer interest & refusal to negotiate.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, playerInterest, offerTerms, offerPreContract, termsLikelihood, setMental, addRivalry } from '../js/career.js';

const W = createWorld();
newSeason(W);

// Pick a Tier-2 (low-rep) club as user and a Tier-0 (high-rep) club as seller
const lowClub = W.teams.find(t => t.tier === 2) ?? W.teams.slice().sort((a, b) => a.rep - b.rep)[0];
const topClub = W.teams.find(t => t.tier === 0 && t.id !== lowClub.id && t.rep >= lowClub.rep + 25) ?? W.teams.slice().sort((a, b) => b.rep - a.rep)[0];
assert.ok(lowClub && topClub, 'need both a low-rep club and a top-rep club');

setUserTeam(W, lowClub.id);
const U = userTeam(W);
U.cash = 5_000_000;

// 1. Happy starter at a top club refuses to drop down to a low-rep / lower-tier club
const star = W.players[topClub.starters[0]];
star.morale = 80;
star.listed = false;
star.wantsOut = false;
setMental(star, 'loyalty', 14);
setMental(star, 'ambition', 15);

const refuseLow = playerInterest(W, star, U);
assert.equal(refuseLow.willing, false, `expected happy top-tier star to refuse low club, got ${JSON.stringify(refuseLow)}`);
assert.equal(refuseLow.tier, 'refuse');
assert.equal(termsLikelihood(W, star, U, { wage: 500_000, years: 2 }), 0, 'likelihood must be 0 when player refuses talks');

// offerTerms & offerPreContract both reject cleanly
W.negotiations[star.id] = { attempts: 2, stage: 'terms', fee: 100_000, swapPid: null };
const termRes = offerTerms(W, star.id, { wage: 500_000, years: 2, bonus: 50_000, promises: [] });
assert.equal(termRes.ok, false);
assert.equal(termRes.refused, true);

star.contractEnd = W.year;
const preRes = offerPreContract(W, star.id, { wage: 500_000, years: 2, bonus: 0, promises: [] });
assert.equal(preRes.ok, false);
assert.equal(preRes.refused, true);
delete W.negotiations[star.id];

// 2. Same player refuses a much lower-rep Tier-0 club when happy, but becomes willing if unsettled (wantsOut)
const midTier0 = W.teams.find(t => t.tier === 0 && t.id !== topClub.id && t.rep <= topClub.rep - 22 && t.region === topClub.region)
  ?? W.teams.find(t => t.tier === 0 && t.id !== topClub.id && t.rep <= topClub.rep - 15);
if (midTier0) {
  star.wantsOut = false;
  star.morale = 80;
  const happyMid = playerInterest(W, star, midTier0);
  assert.equal(happyMid.willing, false, `happy top star should refuse much lower-rep Tier-0 club, got ${JSON.stringify(happyMid)}`);
  star.wantsOut = true;
  const unsettledRes = playerInterest(W, star, midTier0);
  assert.equal(unsettledRes.willing, true, `unsettled star should be willing to talk to Tier-0 club, got ${JSON.stringify(unsettledRes)}`);
  star.wantsOut = false;
}

// 3. Very loyal happy starter refuses even an equal-rep club
const peerClub = W.teams.find(t => t.tier === 0 && t.id !== topClub.id && Math.abs(t.rep - topClub.rep) <= 4) ?? topClub;
if (peerClub.id !== topClub.id) {
  setUserTeam(W, peerClub.id);
  setMental(star, 'loyalty', 18);
  star.morale = 82;
  const loyalRes = playerInterest(W, star, peerClub);
  assert.equal(loyalRes.willing, false, `very loyal happy starter should refuse lateral move, got ${JSON.stringify(loyalRes)}`);
  assert.match(loyalRes.primaryReason, /loyal/i);

  // If transfer-listed, they become willing
  star.listed = true;
  const listedRes = playerInterest(W, star, peerClub);
  assert.equal(listedRes.willing, true, 'transfer-listed player should be willing to talk');
  star.listed = false;
}

// 4. Direct rival refusal for loyal player
const rivalClub = W.teams.find(t => t.tier === 0 && t.id !== topClub.id);
if (rivalClub) {
  addRivalry(W, topClub.id, rivalClub.id, 5);
  setMental(star, 'loyalty', 15);
  star.morale = 75;
  const rivalRes = playerInterest(W, star, rivalClub);
  assert.equal(rivalRes.willing, false, 'loyal player should refuse direct rival');
  assert.match(rivalRes.primaryReason, /rival/i);
  W.rivals = {};
}

// 5. Lower-tier / benched player is eager to step up to a Tier-0 club
const benchProspect = W.players[lowClub.starters[0]];
benchProspect.morale = 60;
setMental(benchProspect, 'loyalty', 10);
setMental(benchProspect, 'ambition', 15);
const stepUp = playerInterest(W, benchProspect, topClub);
assert.equal(stepUp.willing, true, 'tier-2 player should be eager to step up to tier-0 club');
assert.ok(['eager', 'interested'].includes(stepUp.tier), `expected eager/interested, got ${stepUp.tier}`);

// 6. Free agent is willing to talk to a Tier-0 club
const fa = Object.values(W.players).find(p => !p.teamId && !p.retired);
if (fa) {
  const faRes = playerInterest(W, fa, topClub);
  assert.equal(faRes.willing, true, 'free agent should be willing to talk to a Tier-0 club');
}

console.log('transfer-interest.test.mjs ok');
