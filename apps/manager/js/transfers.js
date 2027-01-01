// Transfer Market Overhaul: transfer windows, dynamic valuation (cards/form/rivalry/desperation),
// counter-offers on incoming AI bids, living AI-to-AI transfers + bidding wars, player loans, and Bosman pre-contracts.
import { ROLES, clamp, overall, roleLabel, isV2 } from './data.js';
import {
  team, userTeam, teamPlayers, allPlayers, mail, payroll, wageCap, valueOf, wageFor,
  autoStarters, FIRST_TEAM_MAX, ACADEMY_MAX, ROSTER_MIN, rand, randInt, pick, dayOfDate,
  transferWindowState, moveLockKey, isMoveLocked,
} from './world.js';
import { isRivalry } from './people.js';
import { newsTransfer } from './news.js';
import { transferRoom, effectiveWageBudget, recordTransferSpend, recordTransferSale } from './finance.js';
import { topChallengerAmateurs } from './soloq.js';

const fmtMoney = n => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);

/** Record a player transfer/move onto p.transfers (newest first, capped at 15). */
export function recordTransfer(W, p, fromId, toId, fee, kind, wage = null) {
  if (!W || !p) return;
  const moveKind = kind ?? (fee ? 'transfer' : 'free');
  const fromT = fromId ? team(W, fromId) : null;
  const toT = toId ? team(W, toId) : null;
  (p.transfers ??= []).unshift({
    year: W.year,
    day: W.day,
    fromId: fromId ?? null,
    toId: toId ?? null,
    from: fromId ? (fromT?.name ?? fromId) : 'Free Agent',
    fromTag: fromId ? (fromT?.tag ?? '?') : 'FA',
    to: toId ? (toT?.name ?? toId) : 'Free Agent',
    toTag: toId ? (toT?.tag ?? '?') : 'FA',
    fee: fee ?? 0,
    wage: wage ?? p.wage ?? 0,
    kind: moveKind,
  });
  if (p.transfers.length > 15) p.transfers.length = 15;
  // Newly signed/traded players must stay at least one split (until the next transfer window).
  if (toId && ['transfer', 'free', 'swap', 'pre-contract'].includes(moveKind)) p.moveLockWindow = moveLockKey(W);
}

// ---------------- 1. Transfer Windows ----------------
// Off-season: days 315..365 and 0..25 (mid-Nov through late Jan), one window across New Year
// Mid-season: days 145..195 (late May through mid July)
export function transferWindow(W) {
  return transferWindowState(W);
}

// ---------------- 2. Dynamic Valuation & Club Posture ----------------
/** Market value accounting for Signature/awards, recent form, and base OVR/age/potential. */
export function marketValue(W, p) {
  let v = valueOf(p);
  if (p.sig) v *= 1.25;
  const awardBonus = Math.min(0.3, (p.awards?.length ?? 0) * 0.08);
  v *= 1 + awardBonus;
  if (p.form?.length >= 3) {
    const avg = p.form.reduce((a, b) => a + b, 0) / p.form.length;
    v *= 1 + clamp((avg - 6.0) * 0.08, -0.15, 0.18);
  }
  return Math.max(5000, Math.round(v / 1000) * 1000);
}

/** Permanent owning club of `p` (parent club if currently out on loan, otherwise `p.teamId`). */
export function ownerClub(W, p) {
  if (!W || !p) return null;
  return p.loan?.from ? team(W, p.loan.from) : team(W, p.teamId);
}

/** Dynamic asking price factoring seller posture: starter, listed, expiring, cash crisis, rivalry tax, franchise star. */
export function smartAskingPrice(W, p, buyer = userTeam(W)) {
  const seller = ownerClub(W, p);
  if (!seller) return 0;
  let m = 1.1;
  if (seller.starters.includes(p.id)) m = 1.3;
  if (p.listed) m = 0.82;
  if (p.contractEnd <= W.year) m *= 0.6;
  if (p.wantsOut) m *= 0.82;
  // Cash-strapped seller discounts to raise liquidity
  if (seller.cash < 0) m *= seller.crisis?.redWeeks >= 4 ? 0.72 : 0.85;
  // Rivalry tax
  if (buyer && isRivalry(W, buyer.id, seller.id)) m *= 1.25;
  // Franchise star resistance
  const topOvr = Math.max(0, ...seller.starters.map(id => overall(W.players[id] ?? p)));
  if (seller.starters.includes(p.id) && overall(p) >= topOvr && seller.rep >= 65 && !p.listed) m *= 1.15;
  return Math.max(5000, Math.round((marketValue(W, p) * m) / 1000) * 1000);
}

/** Seller's acceptance floor ratio (no longer a fixed 0.92). */
export function sellerAcceptRatio(W, seller, buyer, p) {
  let r = 0.93;
  if (p.listed || p.wantsOut) r -= 0.06;
  if (seller.cash < 0) r -= 0.07;
  if (buyer && isRivalry(W, buyer.id, seller.id)) r += 0.08;
  return clamp(r, 0.82, 1.05);
}

/** Check if a rival AI club jumps into a bidding war on a sought-after target (OVR >= 68). */
export function checkBiddingWar(W, p, userFee, buyer) {
  if (!buyer || overall(p) < 68 || !p.teamId) return null;
  const ownerId = p.loan?.from ?? p.teamId;
  const rival = W.teams.find(
    t => t.id !== buyer.id && t.id !== p.teamId && t.id !== ownerId && t.tier <= buyer.tier &&
      t.cash > userFee * 1.15 && transferRoom(t) >= userFee * 1.08 &&
      t.players.length < FIRST_TEAM_MAX && Math.random() < 0.18,
  );
  if (!rival) return null;
  const rivalBid = Math.round((userFee * rand(1.06, 1.14)) / 1000) * 1000;
  return { team: rival, bid: rivalBid };
}

// ---------------- 3. Counter-Offers on Incoming AI Bids ----------------
/** Counter an open incoming AI offer for one of your players. */
export function counterIncomingOffer(W, oid, wantFee) {
  const o = W.offers.find(x => x.id === oid && x.status === 'open' && !oKind(x));
  if (!o) return { ok: false, msg: 'This offer is no longer open.' };
  const p = W.players[o.pid], buyer = team(W, o.from);
  if (!p || !buyer) return { ok: false, msg: 'Invalid offer.' };
  if (isMoveLocked(W, p)) return { ok: false, msg: `${p.name} joined this window and cannot be sold until the next transfer window.` };
  const ask = Math.round(wantFee / 1000) * 1000;
  if (ask <= o.fee) return { ok: false, msg: 'Counter-offer must be higher than the current bid.' };
  const maxWilling = Math.min(buyer.cash, Math.round(marketValue(W, p) * (p.listed ? 1.18 : 1.38) / 1000) * 1000);
  if (ask <= maxWilling) {
    o.fee = ask;
    o.countered = true;
    return { ok: true, result: 'accept', msg: `${buyer.name} agree to ${fmtMoney(ask)}! Click Accept to complete the sale.` };
  }
  if (ask <= maxWilling * 1.15 && !o.countered) {
    const mid = Math.round(((o.fee + maxWilling) / 2) / 1000) * 1000;
    o.fee = Math.max(o.fee + 1000, mid);
    o.countered = true;
    return { ok: true, result: 'counter', msg: `${buyer.name} counter with a final offer of ${fmtMoney(o.fee)}.` };
  }
  o.status = 'rejected';
  return { ok: false, result: 'walk', msg: `${buyer.name} walked away — ${fmtMoney(ask)} was above their valuation.` };
}
const oKind = o => o.kind;

// ---------------- 4. Living AI-to-AI Transfer Market ----------------
/** Weekly AI-to-AI transfer activity during open windows (buys listed players & lower-tier breakouts). */
export function aiTransfers(W, moneyFn, joinFn, removeFn) {
  const win = transferWindow(W);
  if (!win.open) return 0;
  let completed = 0;
  // Pick up to 6 active AI buyers per week
  const buyers = W.teams
    .filter(t => t.id !== W.userTeamId && t.cash > 120000 && t.players.length < FIRST_TEAM_MAX)
    .sort(() => Math.random() - 0.5)
    .slice(0, 6);

  for (const buyer of buyers) {
    const weakest = buyer.starters
      .map((pid, i) => ({ i, ov: overall(W.players[pid], ROLES[i]) }))
      .sort((a, b) => a.ov - b.ov)[0];
    if (!weakest) continue;
    const role = ROLES[weakest.i];
    const room = Math.max(0, effectiveWageBudget(buyer) - payroll(W, buyer));
    const bud = transferRoom(buyer);
    if (bud < 40000 || room < 15000) continue;

    // Look for listed players, cash-strapped sellers, or lower-tier stars better than our weakest starter
    const cands = Object.values(W.players).filter(p => {
      if (p.retired || !p.teamId || p.teamId === buyer.id || p.teamId === W.userTeamId || p.loan || isMoveLocked(W, p)) return false;
      if (p.role !== role) return false;
      if (overall(p, role) < weakest.ov + 3) return false;
      const seller = team(W, p.teamId);
      if (!seller || seller.players.length <= ROSTER_MIN) return false;
      const willing = p.listed || p.wantsOut || seller.cash < 0 || seller.tier > buyer.tier;
      return willing;
    });
    if (!cands.length) continue;

    cands.sort((a, b) => overall(b, role) - overall(a, role));
    const target = cands[0];
    const seller = team(W, target.teamId);
    const fee = smartAskingPrice(W, target, buyer);
    const newWage = Math.round(wageFor(target) * rand(1.05, 1.2) / 500) * 500;
    if (fee > bud || fee > buyer.cash * 0.7 || newWage > room) continue;

    moneyFn(W, buyer, -fee, 'transfers');
    moneyFn(W, seller, fee, 'transfers');
    recordTransferSpend(buyer, fee);
    recordTransferSale(seller, fee);
    removeFn(W, target);
    joinFn(W, buyer, target, { wage: newWage, years: randInt(2, 3), squad: 'first' });
    recordTransfer(W, target, seller.id, buyer.id, fee, 'transfer');
    autoStarters(W, buyer);
    autoStarters(W, seller);
    newsTransfer(W, target, seller, buyer, fee);
    completed++;
  }

  // Occasional AI club signings of top regional SoloQ Challenger/prodigy amateurs.
  const amateurHunters = W.teams
    .filter(t => t.id !== W.userTeamId && t.tier <= 1 && t.cash > 40000 && (t.academy.length < ACADEMY_MAX || t.players.length < FIRST_TEAM_MAX))
    .sort(() => Math.random() - 0.5)
    .slice(0, 4);
  let amateurSigned = 0;
  for (const t of amateurHunters) {
    if (amateurSigned >= 2 || Math.random() >= 0.22) continue;
    const room = Math.max(0, effectiveWageBudget(t) - payroll(W, t));
    if (room < 10000) continue;
    const topAm = topChallengerAmateurs(W, t.region, 5);
    const candRow = topAm.find(row => {
      if (row.tier !== 'Challenger' && !row.prodigy) return false;
      const p = W.players[row.pid];
      return p && !p.retired && p.amateur && !p.teamId && wageFor(p) <= room;
    });
    if (!candRow) continue;
    const p = W.players[candRow.pid];
    const wage = wageFor(p);
    const squad = t.academy.length < ACADEMY_MAX && p.age <= 20
      ? 'academy'
      : (t.players.length < FIRST_TEAM_MAX ? 'first' : 'academy');
    p.amateur = false;
    if (W.soloq?.amateurs) W.soloq.amateurs = W.soloq.amateurs.filter(id => id !== p.id);
    joinFn(W, t, p, { wage, years: randInt(2, 3), squad });
    recordTransfer(W, p, null, t.id, 0, 'free');
    autoStarters(W, t);
    newsTransfer(W, p, null, t, 0);
    amateurSigned++;
    completed++;
  }

  return completed;
}

// ---------------- 5. Player Loans (Academy / Prospects) ----------------
/** Eligible lower-tier or weaker AI clubs that can take a player on loan. */
export const isAcademyPlayer = p => p.squad === 'academy' || !!p.loan?.academy;
// Same day as calendar.js SPLIT_START.summer (not imported: calendar -> club -> transfers would cycle).
const currentSplit = W => (W.day < dayOfDate(W.year, 6, 6) ? 'spring' : 'summer');
const splitForDay = (year, day) => (day < dayOfDate(year, 6, 6) ? 'spring' : 'summer');
const splitOrder = (year, split) => year * 2 + (split === 'summer' ? 1 : 0);
const nextSplitAfter = (year, split) => (split === 'spring' ? { year, split: 'summer' } : { year: year + 1, split: 'spring' });
const splitLabel = split => (split === 'summer' ? 'Summer' : 'Spring');
const SPLIT_START_DAY = { spring: [0, 5], summer: [6, 6] };
const splitStartAbs = (year, split) => { const [m, d] = SPLIT_START_DAY[split]; return year * 400 + dayOfDate(year, m, d); };

/** Split eligibility fields for a loan starting in `year`/`split`: recall opens after that split ends. */
function loanRecallFields(year, split) {
  const next = nextSplitAfter(year, split);
  return {
    startYear: year,
    startSplit: split,
    split,
    recallFrom: next.split,
    recallFromYear: next.year,
    recallFromDay: splitStartAbs(next.year, next.split),
  };
}

/**
 * Lazily migrate legacy loan records: derive the starting split from the latest loan transfer
 * (or default to the current split, meaning recall unlocks next split), then fill recall fields.
 */
function ensureLoanRecall(W, p) {
  const loan = p?.loan;
  if (!loan || !W) return null;
  let startYear = loan.startYear ?? null;
  let startSplit = [loan.startSplit, loan.split, loan.untilSplit].find(s => s === 'spring' || s === 'summer') ?? null;
  const move = (p.transfers ?? []).find(t => t && t.kind === 'loan' && (!loan.from || !t.fromId || t.fromId === loan.from));
  if (!startSplit) {
    if (move && move.year != null) {
      startYear = move.year;
      startSplit = splitForDay(move.year, move.day ?? 0);
    } else {
      startYear = startYear ?? W.year;
      startSplit = currentSplit(W);
    }
  } else if (startYear == null) {
    startYear = move?.year ?? W.year;
  }
  Object.assign(loan, loanRecallFields(startYear, startSplit));
  return loan;
}

/** Recall eligibility and timing for a loaned-out player (migrates legacy records in place). */
export function loanRecallInfo(W, p) {
  if (!W || !p?.loan) return null;
  const loan = ensureLoanRecall(W, p);
  const eligible = splitOrder(W.year, currentSplit(W)) >= splitOrder(loan.recallFromYear, loan.recallFrom);
  const startLabel = splitLabel(loan.startSplit);
  const recallFromLabel = splitLabel(loan.recallFrom);
  return {
    ...loan,
    eligible,
    startLabel,
    recallFromLabel,
    reason: eligible
      ? `Recall available (after the ${startLabel} split).`
      : `Cannot recall until the ${startLabel} split ends (available from the ${recallFromLabel} ${loan.recallFromYear} split).`,
  };
}

/** Whether a loaned-out player can be recalled right now. */
export function canRecallLoan(W, p) {
  return !!loanRecallInfo(W, p)?.eligible;
}

/** Restore a returning loanee to their parent club using the existing squad-placement rules. */
function placeReturnedPlayer(p, club, origSquad) {
  club.players = club.players.filter(id => id !== p.id);
  club.academy = club.academy.filter(id => id !== p.id);
  p.teamId = club.id;
  p.squad = origSquad === 'first' && club.players.length < FIRST_TEAM_MAX ? 'first' : 'academy';
  (p.squad === 'first' ? club.players : club.academy).push(p.id);
}

export function loanTargets(W, p) {
  const u = userTeam(W);
  if (!u || !p) return [];
  if (isV2(W) && p.squad === 'academy') {
    return W.teams
      .filter(t => t.id !== u.id && t.region === u.region && t.tier > 0 && t.players.length < FIRST_TEAM_MAX)
      .sort((a, b) => b.rep - a.rep);
  }
  return W.teams
    .filter(t => t.id !== u.id && (t.tier > u.tier || t.rep < u.rep - 8) && t.players.length < FIRST_TEAM_MAX && t.cash >= 0)
    .sort((a, b) => b.rep - a.rep)
    .slice(0, 8);
}

/** Loan a non-starter/prospect out to `targetTeamId` for the rest of the season (borrower pays 70% wage). */
export function loanOutPlayer(W, pid, targetTeamId) {
  const u = userTeam(W), p = W.players[pid], dest = team(W, targetTeamId);
  if (!u || !p || p.teamId !== u.id) return { ok: false, msg: 'Player is not at your club.' };
  if (p.loan) return { ok: false, msg: 'Player is already on loan.' };
  if (isMoveLocked(W, p)) return { ok: false, msg: `${p.name} only joined this transfer window and must stay at least one split before going out on loan.` };
  if (u.starters.includes(p.id)) return { ok: false, msg: 'Remove the player from your starting five before loaning them out.' };
  if (p.squad === 'first' && u.players.length <= ROSTER_MIN) return { ok: false, msg: `Keep at least ${ROSTER_MIN} first-team players.` };
  if (!dest || dest.id === u.id) return { ok: false, msg: 'Choose a valid destination club.' };
  if (dest.players.length >= FIRST_TEAM_MAX) return { ok: false, msg: `${dest.name}'s squad is full.` };
  const academy = isV2(W) && p.squad === 'academy';
  if (academy && !loanTargets(W, p).some(t => t.id === dest.id)) return { ok: false, msg: 'Academy players can only be loaned to lower-tier clubs in your region.' };

  const origSquad = p.squad;
  const startedSplit = currentSplit(W);
  u.players = u.players.filter(id => id !== p.id);
  u.academy = u.academy.filter(id => id !== p.id);
  p.teamId = dest.id;
  p.squad = 'first';
  dest.players.push(p.id);
  p.loan = { from: u.id, origSquad, untilYear: W.year, wageShare: 0.7, ...loanRecallFields(W.year, startedSplit) };
  if (academy) Object.assign(p.loan, { academy: true, untilSplit: startedSplit });
  recordTransfer(W, p, u.id, dest.id, 0, 'loan');
  autoStarters(W, dest);
  mail(W, `Loan agreed: ${p.name} → ${dest.name}`, `${p.name} joins ${dest.name} on loan until the end of ${academy ? `the ${splitLabel(startedSplit)} split` : W.year}. They will cover 70% of wages while ${p.name} gets stage time.`, 'squad');
  return { ok: true, msg: `${p.name} loaned to ${dest.name}.` };
}

/** Recall a loaned-out player back to your club (only after the split in which the loan started ends). */
export function recallLoan(W, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (!u || !p || !p.loan || p.loan.from !== u.id) return { ok: false, msg: 'Player is not out on loan from your club.' };
  const info = loanRecallInfo(W, p);
  if (!info.eligible) return { ok: false, msg: `${p.name}: ${info.reason}` };
  const dest = team(W, p.teamId);
  if (dest) {
    dest.players = dest.players.filter(id => id !== p.id);
    dest.starters = dest.starters.filter(id => id !== p.id);
    autoStarters(W, dest);
  }
  const origSquad = p.loan.origSquad ?? 'academy';
  delete p.loan;
  placeReturnedPlayer(p, u, origSquad);
  return { ok: true, msg: `${p.name} recalled from loan.` };
}

const PERMANENT_TRANSFER_KINDS = new Set(['transfer', 'free', 'pre-contract', 'swap']);

/** Clear stale `p.loan` metadata left behind on older saves after a permanent transfer to `p.teamId`. */
export function clearStaleLoan(p) {
  if (!p?.loan) return false;
  const latest = p.transfers?.[0];
  if (latest && PERMANENT_TRANSFER_KINDS.has(latest.kind) && latest.toId && latest.toId === p.teamId) {
    delete p.loan;
    return true;
  }
  return false;
}

/** Send loaned player `p` back to their parent club (shared by every loan-return path). Returns true if they rejoined. */
function returnLoan(W, p) {
  if (clearStaleLoan(p)) return false;
  const home = team(W, p.loan.from), dest = team(W, p.teamId);
  if (dest) {
    dest.players = dest.players.filter(id => id !== p.id);
    if (dest.starters.includes(p.id)) { dest.starters = dest.starters.filter(id => id !== p.id); if (isV2(W) && dest.players.length >= 5) autoStarters(W, dest); }
  }
  const origSquad = p.loan.origSquad ?? 'academy';
  delete p.loan;
  if (!home || p.retired) return false;
  placeReturnedPlayer(p, home, origSquad);
  if (home.id === W.userTeamId) mail(W, `Loan ended: ${p.name} returns`, `${p.name} has returned from loan to ${home.name}.`, 'squad');
  return true;
}

/** Return all expired loans at season end. */
export function returnExpiredLoans(W) {
  let n = 0;
  for (const p of Object.values(W.players)) if (p.loan && p.loan.untilYear <= W.year && returnLoan(W, p)) n++;
  return n;
}

/** Return academy loans: those ending with `split`, and (hostTop) those whose host now plays in the top league. */
export function returnAcademyLoans(W, { split, hostTop } = {}) {
  let n = 0;
  for (const p of Object.values(W.players)) {
    if (!p.loan?.academy) continue;
    if ((split && p.loan.untilSplit === split) || (hostTop && team(W, p.teamId)?.tier === 0)) if (returnLoan(W, p)) n++;
  }
  return n;
}

/** AI academy players go on loan to same-region tier 1/2 AI clubs where they would start. One player per host per split. */
export function aiAcademyLoans(W) {
  const split = currentSplit(W), taken = new Set(Object.values(W.players).filter(p => p.loan?.academy).map(p => p.teamId));
  let n = 0;
  for (const parent of W.teams) {
    if (parent.id === W.userTeamId || parent.players.length < 5) continue; // academy fills the lineup when the first team is short
    for (const pid of [...parent.academy]) {
      const p = W.players[pid];
      let best = null, margin = 0;
      for (const h of W.teams) {
        if (h.id === W.userTeamId || h.id === parent.id || h.region !== parent.region || h.tier < 1 || h.tier > 2 || h.starters.length < 5 || taken.has(h.id) || h.players.length >= FIRST_TEAM_MAX) continue;
        const cur = W.players[h.starters[ROLES.indexOf(p.role)]];
        const m = overall(p) - (cur ? overall(cur, p.role) : 0);
        if (m > margin) { best = h; margin = m; }
      }
      if (!best) continue;
      parent.academy = parent.academy.filter(id => id !== p.id);
      if (parent.starters.includes(p.id)) { parent.starters = parent.starters.filter(id => id !== p.id); autoStarters(W, parent); }
      p.teamId = best.id; p.squad = 'first'; best.players.push(p.id);
      p.loan = { from: parent.id, origSquad: 'academy', untilYear: W.year, wageShare: 0.7, academy: true, untilSplit: split, ...loanRecallFields(W.year, split) };
      autoStarters(W, best);
      if (!best.starters.includes(p.id)) { returnLoan(W, p); continue; } // not actually starting -> no loan
      taken.add(best.id);
      recordTransfer(W, p, parent.id, best.id, 0, 'loan');
      n++;
    }
  }
  return n;
}

/** List players currently loaned out from team `t` (normalizes legacy recall fields). */
export function loanedOutPlayers(W, t) {
  const out = [];
  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired || p.loan?.from !== t?.id) continue;
    if (clearStaleLoan(p)) continue;
    ensureLoanRecall(W, p);
    out.push(p);
  }
  return out;
}

// ---------------- 6. Bosman Pre-Contracts ----------------
/** Whether a player can be approached on a $0 pre-contract (final year, second half of season). */
export function canPreContract(W, p, u = userTeam(W)) {
  if (!u || !p || p.retired || !p.teamId || p.teamId === u.id || p.loan?.from === u.id || p.preContract) return false;
  return p.contractEnd <= W.year && (W.day ?? 0) >= 180;
}

/** Sign a player on a $0 pre-contract to join on Jan 1 next season. */
export function signPreContract(W, pid, terms, likelihoodFn) {
  const u = userTeam(W), p = W.players[pid];
  if (!canPreContract(W, p, u)) return { ok: false, msg: 'Player is not eligible for a pre-contract (needs expiring deal after mid-season).' };
  const l = likelihoodFn(W, p, u, terms);
  if (l < 0.5) return { ok: false, likelihood: l, msg: `${p.name} turns down the pre-contract offer.` };
  p.preContract = { to: u.id, wage: terms.wage, years: terms.years, bonus: terms.bonus ?? 0, promises: terms.promises ?? [], year: W.year + 1 };
  mail(W, `Pre-contract agreed: ${p.name}`, `${p.name} will join ${u.name} on a free transfer at the start of ${W.year + 1} (${fmtMoney(terms.wage)}/yr).`, 'news');
  return { ok: true, likelihood: l, msg: `Pre-contract agreed! ${p.name} joins in ${W.year + 1}.` };
}

/** Complete all agreed pre-contracts at season rollover. */
export function resolvePreContracts(W, joinFn, removeFn, moneyFn) {
  let n = 0;
  for (const p of Object.values(W.players)) {
    if (!p.preContract || p.retired) continue;
    const pc = p.preContract;
    delete p.preContract;
    const dest = team(W, pc.to);
    if (!dest) continue;
    const prev = team(W, p.teamId);
    if (prev) removeFn(W, p);
    if (pc.bonus > 0) moneyFn(W, dest, -pc.bonus, 'bonuses');
    const squad = dest.players.length < FIRST_TEAM_MAX ? 'first' : 'academy';
    joinFn(W, dest, p, { wage: pc.wage, years: pc.years, squad });
    recordTransfer(W, p, prev?.id ?? null, dest.id, 0, 'pre-contract');
    newsTransfer(W, p, prev, dest, 0);
    if (dest.id === W.userTeamId) {
      mail(W, `Pre-contract arrival: ${p.name}`, `${p.name} has officially joined ${dest.name} on a free transfer.`, 'news');
    }
    n++;
  }
  return n;
}

// ---------------- 7. Interested Clubs (FM-style Player Profile transfer interest) ----------------
/**
 * Return AI clubs currently interested in signing player `p`, ranked by urgency/fit.
 * Combines active bids/pre-contracts with real roster need, budget, region, and SoloQ buzz.
 * @returns {Array<{ team: object, level: 'Bid' | 'Major' | 'Minor', reason: string }>}
 */
export function interestedClubs(W, p, limit = 5) {
  if (!W || !p || p.retired) return [];
  const out = [];
  const seen = new Set();

  // 1. Active pre-contract or open incoming bids always appear first.
  if (p.preContract?.to) {
    const dest = team(W, p.preContract.to);
    if (dest) {
      seen.add(dest.id);
      out.push({ team: dest, level: 'Bid', reason: `Pre-contract (${p.preContract.year})`, score: 1000 });
    }
  }
  for (const o of W.offers ?? []) {
    if (o.status !== 'open' || o.pid !== p.id) continue;
    const buyer = team(W, o.from);
    if (!buyer || seen.has(buyer.id)) continue;
    seen.add(buyer.id);
    out.push({ team: buyer, level: 'Bid', reason: `Active bid (${fmtMoney(o.fee)})`, score: 950 });
  }

  // SoloQ buzz for uncontracted amateurs: clubs only notice amateurs who are climbing or prodigies.
  const isAmateur = !!(p.amateur && !p.teamId);
  let sqEntry = null;
  if (isAmateur && W.soloq?.ladders?.[p.region]) {
    sqEntry = W.soloq.ladders[p.region][p.id] ?? null;
  }
  if (isAmateur) {
    const buzz = sqEntry && (sqEntry.prodigy || sqEntry.lp >= 500 || (sqEntry.gp >= 10 && sqEntry.w / sqEntry.gp >= 0.56));
    if (!buzz && p.potential < 82) return out.slice(0, limit);
  }

  for (const t of W.teams ?? []) {
    if (seen.has(t.id)) continue;
    const r = interestScore(W, p, t);
    if (!r) continue;
    seen.add(t.id);
    out.push(r);
  }

  out.sort((a, b) => b.score - a.score || b.team.rep - a.team.rep);
  return out.slice(0, limit).map(({ team: t, level, reason }) => ({ team: t, level, reason }));
}

/**
 * Interest of one club `t` in player `p`, shared by the profile UI, AI bids and the AI market.
 * `slot` optionally adds need-gap weight for the AI buyer engine.
 * @returns {{ team: object, level: 'Major' | 'Minor', reason: string, score: number } | null}
 */
export function interestScore(W, p, t, slot = null) {
  if (!W || !p || !t || p.retired) return null;
  if (t.id === p.teamId || t.id === W.userTeamId) return null;
  if (p.teamId && isMoveLocked(W, p)) return null; // just joined: must stay at least one split
  if (t.cash < 60000) return null;

  const ov = overall(p);
  const seller = p.teamId ? team(W, p.teamId) : null;
  const sameRegion = t.region === (seller?.region ?? p.region);
  // Cross-region interest is mostly for elite stars or high-potential prodigies.
  if (!sameRegion && ov < 76 && p.potential < 86) return null;

  const isFree = !p.teamId;
  const isExpiring = !!(p.teamId && p.contractEnd <= W.year);
  const isAmateur = !!(p.amateur && !p.teamId);

  // Check squad capacity & wage/transfer affordability.
  const wantsAcademy = isAmateur || (p.age <= 19 && ov < 66);
  if (wantsAcademy) {
    if ((t.academy?.length ?? 0) >= ACADEMY_MAX) return null;
  } else if ((t.players?.length ?? 0) >= FIRST_TEAM_MAX) {
    return null;
  }

  const estWage = wageFor(p);
  const wageRoom = Math.max(0, effectiveWageBudget(t) - payroll(W, t));
  const bud = transferRoom(t);
  const needFee = isFree || isExpiring ? 0 : marketValue(W, p) * (p.listed ? 0.85 : 1.0);
  if (estWage > wageRoom * 1.15) return null;
  if (needFee > 0 && (needFee > bud * 1.15 || needFee > t.cash * 0.85)) return null;

  // Evaluate roster upgrade vs current starter in the player's role.
  const roleIdx = ROLES.indexOf(p.role);
  const cur1 = roleIdx >= 0 && t.starters?.[roleIdx] ? W.players[t.starters[roleIdx]] : null;
  const bestGap = cur1 ? overall(p, p.role) - overall(cur1, p.role) : 0;
  const youthAppeal = p.age <= 20 && p.potential >= 76 ? (p.potential - 70) * 0.9 : 0;
  if (bestGap < 2 && youthAppeal < 8 && !p.listed && !isFree) return null;

  let sqEntry = null;
  if (isAmateur && W.soloq?.ladders?.[p.region]) sqEntry = W.soloq.ladders[p.region][p.id] ?? null;

  let score = 0;
  let reason = '';
  if (isAmateur) {
    score = (sqEntry?.prodigy ? 30 : 0) + (sqEntry?.lp ?? 0) / 40 + youthAppeal + (sameRegion ? 18 : -10) + (t.tier === 0 ? 8 : 4);
    reason = sqEntry?.prodigy ? 'Scouting SoloQ prodigy' : 'Tracking SoloQ prospect';
  } else {
    score = bestGap * 4.5 + youthAppeal + (sameRegion ? 14 : -8)
      + (p.listed ? 16 : 0) + (p.wantsOut ? 12 : 0) + (isExpiring ? 14 : 0) + (isFree ? 10 : 0)
      + (seller && seller.tier > t.tier ? 8 : 0);
    if (bestGap >= 5) reason = `Upgrade at ${roleLabel(p.role)}`;
    else if (isExpiring) reason = 'Monitoring expiring deal';
    else if (p.listed) reason = 'Tracking listed player';
    else if (youthAppeal >= 10) reason = 'High-potential prospect';
    else reason = `Squad depth (${roleLabel(p.role)})`;
  }
  if (slot) score += Math.max(0, overall(p, slot.role ?? p.role) - (slot.minQuality ?? 0)) * 2;

  if (score < 22) return null;
  return { team: t, level: score >= 44 ? 'Major' : 'Minor', reason, score };
}
