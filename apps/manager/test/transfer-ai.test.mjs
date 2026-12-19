// AI-to-AI transfer engine: state, seeded RNG, event log, club plans and need slots.
import assert from 'node:assert/strict';
import {
  createWorld, ensureTransferState, TRANSFER_TUNING, transferRng, logTransfer, transferMetrics,
  clubPlan, refreshPlans, squadQuality, clubNeeds, buildMarketIndex, shortlistSlot,
  interestScore, FIRST_TEAM_MAX, marketValue, buyerValuation, sellerReservation,
  openTalks, advanceTalks, team, willingnessScore, negotiateTerms, addRivalry, wageFor,
  chooseShopList, canSell, repairSquad, overall, teamPlayers,
  renewDecision, aiPreContracts, runFreeAgency, offseasonPlayers, transferWindow, payroll, wageCap,
  runAiLoans, tryAiTrade, aiBids, inboundOfferChance, fairnessFloor, setNotForSale, setUserTeam,
  runTransferAI, weekly, ROSTER_MIN, userTeam,
} from '../js/career.js';
import { newsBiddingWar } from '../js/news.js';

const W = createWorld();
const top = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
const low = W.teams.find(t => t.tier === 2 && t.id !== W.userTeamId);

// 1. State, tuning, seeded RNG and the event log
{
  ensureTransferState(W);
  assert.ok(Array.isArray(W.transferLog) && W.transferLog.length === 0);
  assert.equal(typeof TRANSFER_TUNING.activity, 'number');
  const a = transferRng({ ...W, rngSalt: 7 });
  const b = transferRng({ ...W, rngSalt: 7 });
  assert.equal(a(), b(), 'same seed must give the same first draw');
  logTransfer(W, { kind: 'test' });
  assert.equal(W.transferLog.length, 1);
  logTransfer(W, { kind: 'deal', fee: 1000, value: 2000, fromTier: 1, toTier: 0 });
  logTransfer(W, { kind: 'deal', fee: 0, value: 500, fromTier: 0, toTier: 2 });
  const m = transferMetrics(W);
  assert.equal(m.deals, 2);
  assert.equal(m.freeShare, 0.5);
  assert.equal(m.netSpendByTier[0], 1000);
}

// 2. Club plans and identity
{
  const pTop = clubPlan(W, top);
  assert.ok(['win-now', 'balanced', 'develop', 'rebuild'].includes(pTop.direction));
  assert.equal(clubPlan(W, top), pTop, 'plan is cached within a window');
  const id1 = pTop.identity;
  refreshPlans(W);
  const id2 = clubPlan(W, top).identity;
  assert.deepEqual(id2, id1, 'identity is stable across a refresh');
  assert.ok(['win-now', 'balanced'].includes(pTop.direction), `top club direction ${pTop.direction}`);
  assert.ok(['develop', 'balanced', 'rebuild'].includes(clubPlan(W, low).direction));
  assert.ok(squadQuality(W, top) > 0 && squadQuality(W, top) <= 99);
}

// 3. Need slots, market index and slot shortlisting
{
  const needs = clubNeeds(W, top);
  assert.ok(needs.length <= 3, `at most 3 open slots, got ${needs.length}`);
  assert.ok(needs.every(s => typeof s.urgency === 'number' && s.status === 'open'));
  assert.equal(clubNeeds(W, top), needs, 'needs persist on the plan within a window');
  const index = buildMarketIndex(W);
  assert.ok(index instanceof Map && index.size > 0);
  const slot = { role: 'Mid', level: 'starter', minQuality: squadQuality(W, top) * 0.96, maxAge: 30, status: 'open', maxFee: 1e9, maxWage: 1e9 };
  const cands = shortlistSlot(W, top, slot, index);
  assert.ok(cands.every(c => c.pid !== top.players[0]), 'never shortlists own player');
  assert.ok(cands.every(c => c.score >= 0));
  const someClub = W.teams.find(t => clubNeeds(W, t).length > 0);
  assert.ok(someClub, 'some club has an open need');
}

// 4. Shared interest scoring
{
  const rich = W.teams.find(t => t.id !== W.userTeamId && t.tier === 0);
  const own = W.players[rich.players[0]];
  assert.equal(interestScore(W, own, rich), null, 'own player is never a target');
  const fa = Object.values(W.players).find(p => !p.teamId && !p.retired);
  fa.age = 24;
  const poor = { ...rich, id: 'test-poor', cash: 0 };
  assert.equal(interestScore(W, fa, poor), null, 'no cash, no interest');
  const full = { ...rich, id: 'test-full', players: Array(FIRST_TEAM_MAX).fill(rich.players[0]) };
  assert.equal(interestScore(W, fa, full), null, 'full squad, no interest');
}

// 5. Buyer ceiling and seller reservation
{
  const seller = W.teams.find(t => t.tier === 1 && t.id !== W.userTeamId);
  const buyer = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId && t.id !== seller.id);
  const target = W.players[seller.players[0]];
  target.contractEnd = W.year + 2;
  const ask = sellerReservation(W, seller, target, buyer);
  target.listed = true;
  const listed = sellerReservation(W, seller, target, buyer);
  assert.ok(listed < ask, `listed seller asks less (${listed} vs ${ask})`);
  delete target.listed;
  const before = sellerReservation(W, seller, target, buyer);
  target.contractEnd = W.year;
  assert.ok(sellerReservation(W, seller, target, buyer) < before, 'expiring seller asks less');
  assert.ok(buyerValuation(W, buyer, target, { level: 'starter', role: target.role, minQuality: 60 }) > 0);
}

// 6. Talks: bid rounds, one winner, loser slot recycled
{
  const seller = W.teams.find(t => t.tier === 2 && t.id !== W.userTeamId);
  const buyers = W.teams.filter(t => t.tier === 0 && t.id !== W.userTeamId).slice(0, 2);
  const target = W.players[seller.players[0]];
  target.listed = true;
  target.contractEnd = W.year + 2;
  const suitors = buyers.map(club => {
    club.cash = Math.max(club.cash, 20_000_000);
    club.budgets = { ...(club.budgets ?? {}), transfer: 20_000_000, wage: 1_500_000 };
    const plan = clubPlan(W, club);
    const slot = { role: target.role, level: 'starter', minQuality: 30, status: 'talking' };
    plan.needs = [slot];
    return { club, slot };
  });
  const talk = openTalks(W, target, suitors);
  advanceTalks(W, transferRng({ ...W, rngSalt: 3 }));
  assert.equal(talk.offers.length, 2);
  assert.ok(talk.winnerClubId, 'one suitor wins');
  assert.ok(talk.fee >= talk.asking * 0.95, `fee ${talk.fee} near ask ${talk.asking}`);
  assert.equal(talk.offers.filter(o => o.active).length, 1);
  const loser = talk.offers.find(o => !o.active);
  assert.equal(team(W, loser.clubId).marketPlan.needs[0].status, 'open', 'loser slot reopens');
}

// 7. Player willingness and terms
{
  const club = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
  const p = W.players[W.teams.find(t => t.tier === 1 && t.id !== W.userTeamId).players[0]];
  const low = willingnessScore(W, p, club, { wage: 5000, years: 1 });
  const high = willingnessScore(W, p, club, { wage: wageFor(p) * 3, years: 3 });
  assert.ok(high > low, `wage raises willingness (${high} vs ${low})`);
  const rival = { ...club, id: 'test-rival' };
  addRivalry(W, p.teamId, rival.id, 4);
  assert.ok(willingnessScore(W, p, rival) < willingnessScore(W, p, club), 'rival club lowers willingness');
  const before = willingnessScore(W, p, club);
  p.transfers = [{ year: W.year, toId: p.teamId }];
  assert.ok(willingnessScore(W, p, club) < before, 'just-joined penalty');
  delete p.transfers;
  assert.equal(negotiateTerms(W, p, club, { wage: 0, years: 1 }).ok, false);
  assert.equal(negotiateTerms(W, p, club, { wage: wageFor(p) * 3, years: 3 }).ok, true);
}

// 8. Shop list, core protection, sale gating and repair
{
  const seller = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
  const plan = clubPlan(W, seller);
  chooseShopList(W, seller);
  assert.ok(plan.protectedIds.length >= 2 && plan.protectedIds.length <= 5, 'core protected up to 5');
  assert.ok(plan.shopIds.every(id => !plan.protectedIds.includes(id)), 'shop list excludes the core');
  const star = teamPlayers(W, seller).sort((a, b) => overall(b) - overall(a))[0];
  assert.equal(canSell(W, seller, star, 0), false, 'protected starter blocked at a zero fee');
  assert.equal(canSell(W, seller, star, 1e12), true, 'absurd fee unblocks (premium only)');
  const rep = repairSquad(W, seller, star.role);
  assert.ok(rep.ok);
  assert.ok(rep.via === 'academy' || clubPlan(W, seller).needs.some(s => s.role === star.role && s.level === 'starter'));
}

// 9. Free agency, renewals and pre-contracts
{
  // Off-season free agency signs players, one winner each, all free.
  W.day = 340;
  assert.ok(transferWindow(W).open);
  const joinHook = (W2, t, p, { wage, squad }) => {
    W2.freeAgents = W2.freeAgents.filter(id => id !== p.id);
    p.teamId = t.id; p.wage = wage; p.squad = squad;
    (squad === 'academy' ? t.academy : t.players).push(p.id);
    t.marketPlan = null;
  };
  const n = runFreeAgency(W, {
    join: joinHook,
    removeFromClub: (W2, p) => { const ft = team(W2, p.teamId); if (ft) ft.players = ft.players.filter(id => id !== p.id); p.teamId = null; },
    autoStarters: () => {},
  });
  assert.ok(n > 0, `free agency signs players (${n})`);
  const freeDeals = W.transferLog.filter(e => e.kind === 'deal' && e.reason === 'free');
  assert.equal(freeDeals.length, n);
  assert.ok(freeDeals.every(e => !e.fee));
  const pids = new Set(freeDeals.map(e => e.pid));
  assert.equal(pids.size, freeDeals.length, 'one deal per player');
  for (const pid of pids) assert.ok(W.teams.filter(t => t.players.includes(pid) || t.academy.includes(pid)).length <= 1, 'never two winners');

  // Renewals respect the wage cap.
  const tc = W.teams.find(t => t.id !== W.userTeamId && t.players.length > 5);
  const pc = W.players[tc.players[0]];
  tc.budgets = { ...(tc.budgets ?? {}), wage: payroll(W, tc) };
  pc.contractEnd = W.year;
  const dec = renewDecision(W, tc, pc);
  const after = payroll(W, tc) - pc.wage + (dec.renew ? dec.terms.wage : 0);
  assert.ok(after <= wageCap(tc), `renewal keeps ${tc.name} within the cap (${after} <= ${wageCap(tc)})`);

  // AI pre-contracts are agreed and arrive at the rollover.
  W.day = 200;
  for (const p of Object.values(W.players)) if (p.teamId && p.teamId !== W.userTeamId) p.contractEnd = W.year;
  const pre = aiPreContracts(W);
  assert.ok(pre > 0, `AI signs pre-contracts (${pre})`);
  const sample = Object.values(W.players).find(p => p.preContract && p.age < 25);
  assert.ok(sample, 'a young pre-contract exists');
  const dest = sample.preContract.to;
  offseasonPlayers(W);
  assert.equal(sample.teamId, dest, 'pre-contract player joins at rollover');
  assert.ok(!sample.preContract, 'pre-contract clears on arrival');
}

// 10. AI loans and trades
{
  W.day = 340;
  const logBefore = W.transferLog.length;
  const nLoans = runAiLoans(W);
  assert.ok(nLoans > 0, `senior AI loans happen (${nLoans})`);
  const newEvents = W.transferLog.slice(0, W.transferLog.length - logBefore);
  const loanEvent = newEvents.find(e => e.kind === 'loan');
  assert.ok(loanEvent, 'a senior loan is logged');
  const loaned = W.players[loanEvent.pid];
  assert.equal(loaned.teamId, loanEvent.to);
  assert.ok(team(W, loaned.teamId).starters.includes(loaned.id), 'loanee starts at the host');

  const a = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId);
  const b = W.teams.find(t => t.tier === 0 && t.id !== W.userTeamId && t.id !== a.id);
  chooseShopList(W, a); chooseShopList(W, b);
  const pa = teamPlayers(W, a)[0];
  const pb = teamPlayers(W, b)[0];
  a.marketPlan.protectedIds = a.marketPlan.protectedIds.filter(id => id !== pa.id);
  b.marketPlan.protectedIds = b.marketPlan.protectedIds.filter(id => id !== pb.id);
  pa.role = pb.role = 'Mid';
  pa.age = pb.age = 20; pa.potential = pb.potential = 90;
  for (const p of [pa, pb]) { for (const k of ['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork']) p[k] = 90; p.sig = null; p.awards = []; p.form = []; }
  for (const [club, other] of [[a, pb], [b, pa]]) {
    clubPlan(W, club).needs = [{ role: other.role, level: 'starter', minQuality: overall(other) * 0.8, maxWage: 1e9, maxFee: 1e9, urgency: 1, status: 'open', candidates: [] }];
  }
  const hooks = {
    money: (W2, t, amt) => { t.cash += amt; },
    removeFromClub: (W2, p) => { const ft = team(W2, p.teamId); if (ft) { ft.players = ft.players.filter(id => id !== p.id); ft.academy = ft.academy.filter(id => id !== p.id); } p.teamId = null; },
    join: (W2, t, p, { wage, years, squad }) => { p.teamId = t.id; p.wage = wage; p.contractEnd = W2.year + years - 1; p.squad = squad ?? 'first'; (squad === 'academy' ? t.academy : t.players).push(p.id); },
    autoStarters: () => {},
  };
  const deal = tryAiTrade(W, a, b, hooks);
  assert.ok(deal, 'complementary needs produce a swap');
  assert.equal(W.players[deal.a].teamId, b.id);
  assert.equal(W.players[deal.b].teamId, a.id);
}

// 11. Hybrid inbound offers
{
  const u = W.teams.find(t => t.tier === 0);
  setUserTeam(W, u.id);
  const myP = W.players[u.starters[0]];
  myP.listed = false; myP.notForSale = false; myP.wantsOut = false; myP.morale = 70; myP.contractEnd = W.year + 3;
  const happy = inboundOfferChance(W, myP, false);
  const happyMajor = inboundOfferChance(W, myP, true);
  myP.contractEnd = W.year;
  const expiring = inboundOfferChance(W, myP, false);
  myP.contractEnd = W.year + 3;
  myP.listed = true;
  const listed = inboundOfferChance(W, myP, false);
  myP.listed = false;
  assert.ok(listed > expiring && expiring > happyMajor && happyMajor > happy, `${listed} > ${expiring} > ${happyMajor} > ${happy}`);
  setNotForSale(W, myP.id, true);
  assert.ok(inboundOfferChance(W, myP, true) < happyMajor, 'not-for-sale lowers the chance');
  setNotForSale(W, myP.id, false);
  assert.equal(fairnessFloor(W, myP), Math.round(marketValue(W, myP) * 0.75 / 1000) * 1000);

  const before = W.offers.length;
  aiBids(W, 0.25, () => 0);
  const made = W.offers.slice(before);
  assert.ok(made.length > 0, 'forced rng creates offers');
  for (const o of made) {
    assert.ok(o.fromPlan, 'offer carries the club direction');
    assert.ok(o.fee >= fairnessFloor(W, W.players[o.pid]), 'never below the fairness floor');
  }
}

// 12. Orchestration, caps and determinism
{
  W.day = 160;
  W.rngSalt = 11;
  W.transferRngState = undefined;
  const mkHooks = () => ({
    money: (W2, t, amt) => { t.cash += amt; },
    join: (W2, t, p, { wage, years, squad }) => {
      W2.freeAgents = W2.freeAgents.filter(id => id !== p.id);
      p.teamId = t.id; p.wage = wage; p.contractEnd = W2.year + years - 1; p.squad = squad ?? 'first';
      (squad === 'academy' ? t.academy : t.players).push(p.id); t.marketPlan = null;
    },
    removeFromClub: (W2, p) => { const ft = team(W2, p.teamId); if (ft) { ft.players = ft.players.filter(id => id !== p.id); ft.academy = ft.academy.filter(id => id !== p.id); } p.teamId = null; },
    autoStarters: () => {},
    aiMarket: () => {},
  });
  const clone = structuredClone(W);
  const len0 = W.transferLog.length;
  const s1 = runTransferAI(W, mkHooks());
  const s2 = runTransferAI(clone, mkHooks());
  assert.equal(s1.clubs, W.teams.filter(t => t.id !== W.userTeamId).length, 'every AI club evaluated');
  assert.ok(s1.talks <= TRANSFER_TUNING.paidTalkCap, 'talk cap');
  for (const t of W.teams) assert.ok((t.marketPlan?.windowDeals ?? 0) <= 3, 'deal cap per club');
  assert.deepEqual(s1, s2, 'same state -> same stats');
  assert.deepEqual(
    W.transferLog.slice(0, W.transferLog.length - len0),
    clone.transferLog.slice(0, clone.transferLog.length - len0),
    'same state -> same transfer log',
  );

  const W3 = createWorld();
  W3.day = 160;
  weekly(W3);
  for (const t of W3.teams) assert.ok(t.players.length >= ROSTER_MIN, `${t.name} keeps a legal roster`);
}

// 14. News and identity surfaces
{
  W.newsQ = [];
  const winner = W.teams.find(t => t.id !== W.userTeamId);
  const p = W.players[winner.players[0]];
  newsBiddingWar(W, p, 3, winner, 500000);
  assert.equal(W.newsQ.length, 1);
  assert.ok(W.newsQ[0].headline.includes(p.name) && W.newsQ[0].headline.includes(winner.name));
  assert.ok(W.newsQ[0].body.includes('3 clubs'));

  // Inbound offer mail carries the buyer's direction and fee-vs-value context.
  const u = userTeam(W);
  assert.ok(u, 'user club set by the hybrid test');
  W.offers = W.offers.filter(o => o.status !== 'open');
  const beforeInbox = W.inbox.length;
  aiBids(W, 0.25, () => 0);
  const offerMail = W.inbox.slice(0, W.inbox.length - beforeInbox).find(m => m.cat === 'offer');
  assert.ok(offerMail, 'an offer mail exists');
  assert.ok(/\((win-now|balanced|develop|rebuild)\)/.test(offerMail.body), 'mail names the club direction');
  assert.ok(/market value/.test(offerMail.body), 'mail shows fee vs value');

  // Engine moves land in the player transfer history with a kind the UI can label.
  const anyTx = Object.values(W.players).flatMap(x => x.transfers ?? []).find(tr => ['free', 'transfer', 'loan', 'swap'].includes(tr.kind));
  assert.ok(anyTx, 'engine moves land in player transfer history');
}

console.log('transfer-ai state ok');
