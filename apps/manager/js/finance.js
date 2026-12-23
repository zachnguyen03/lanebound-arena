// Finance Overhaul v1: fanbase, revenue streams, operating costs, season budgets (with transfer/wage shifting),
// monthly P&L board reactions, staged cash crisis (embargo -> late wages -> forced sale), loans, AI parity, and v8->v9 migration.
import { REGION_INFO, clamp, overall } from './data.js';
import {
  userTeam, teamPlayers, academyPlayers, allPlayers, mail, payroll, wageCap, sponsorBase,
  ROSTER_MIN, ECONOMY_SCALE, valueOf, makePlayer, autoStarters, rand, randInt, moveLockKey, isMoveLocked, dayOfDate,
} from './world.js';
import { boardDelta } from './board.js';
import { SENTIMENT_NEUTRAL, sentimentRevMult } from './fans.js';

const fmtMoney = n => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);
const monthKey = W => `${W.year}-${String(Math.min(12, Math.floor((W.day ?? 0) / 30) + 1)).padStart(2, '0')}`;
function removeFromClub(W, p) {
  const t = W.teams.find(x => x.id === p.teamId);
  if (t) {
    t.players = t.players.filter(id => id !== p.id);
    t.academy = t.academy.filter(id => id !== p.id);
    t.starters = t.starters.filter(id => id !== p.id);
  }
  p.teamId = null;
  p.squad = null;
}

// League wage-cap sanctions: deliberately severe and escalating. Tune here, not in the tick.
export const CAP_SANCTIONS = {
  resolutionWeeks: 2,
  fineRate: 0.5,
  minFine: 100000,
  boardHit: 15,
  pointsWins: 3,
  repeatExtraWins: 3,
};

export const isCapEmbargoed = t => !!t?.capEmbargo;
export const isCapBanned = (W, t) => !!t && !!(t.capBreach && payroll(W, t) > wageCap(t));
export function capStatus(W, t) {
  const cap = wageCap(t), pay = payroll(W, t), over = Math.max(0, pay - cap), b = t?.capBreach;
  return {
    cap, pay, over, breached: over > 0, embargo: isCapEmbargoed(t), banned: isCapBanned(W, t),
    stage: b?.stage ?? 0, weeksOver: b?.weeksOver ?? 0,
    weeksLeft: Math.max(0, CAP_SANCTIONS.resolutionWeeks - (b?.weeksOver ?? 0)),
    sanctions: b?.sanctions ?? [],
  };
}
const splitOfDay = (W) => (W.day < dayOfDate(W.year, 6, 6) ? 'spring' : 'summer');

/** Apply a league-table points deduction (stored as lost wins + audit field). Queues if no league is active. */
function applyCapPointsDeduction(W, t, wins) {
  const split = splitOfDay(W);
  const league = Object.values(W.comps ?? {}).find(c =>
    c && c.kind === 'league' && c.year === W.year && c.region === t.region && c.tier === t.tier &&
    (!c.split || c.split === split) && c.table?.[t.id]);
  if (!league) {
    (t.capPendingDeduct ??= []).push({ year: W.year, split, wins });
    return false;
  }
  const row = league.table[t.id];
  row.w = Math.max(0, row.w - wins);
  row.deduct = (row.deduct ?? 0) + wins;
  row.capDeduct = (row.capDeduct ?? 0) + wins;
  return true;
}

function applyPendingCapDeductions(W, t) {
  if (!t?.capPendingDeduct?.length) return;
  const left = [];
  for (const d of t.capPendingDeduct) {
    if (d.year !== W.year) continue;
    const league = Object.values(W.comps ?? {}).find(c =>
      c && c.kind === 'league' && c.year === d.year && c.region === t.region && c.tier === t.tier &&
      c.split === d.split && c.table?.[t.id]);
    if (!league) { left.push(d); continue; }
    const row = league.table[t.id];
    row.w = Math.max(0, row.w - d.wins);
    row.deduct = (row.deduct ?? 0) + d.wins;
    row.capDeduct = (row.capDeduct ?? 0) + d.wins;
  }
  if (left.length) t.capPendingDeduct = left; else delete t.capPendingDeduct;
}

/** Force-sell highest earners (preserving roster minimum) until compliant or no legal sale remains. */
function forceCapSales(W, t) {
  const sold = [];
  for (let i = 0; i < 8 && payroll(W, t) > wageCap(t); i++) {
    const pool = allPlayers(W, t).filter(p => !p.retired && !isMoveLocked(W, p))
      .filter(p => !(p.squad === 'first' && t.players.length <= ROSTER_MIN))
      .sort((a, b) => (b.wage ?? 0) - (a.wage ?? 0));
    const p = pool[0];
    if (!p) break;
    const r = executeForcedSale(W, t, p.id);
    if (!r?.ok) break;
    sold.push({ pid: p.id, name: p.name, fee: r.fee });
  }
  return sold;
}

/** Weekly wage-cap compliance: fine + embargo, then forced sales + points deduction if still over. */
function capCompliance(W, t, moneyFn) {
  applyPendingCapDeductions(W, t);
  const cap = wageCap(t), pay = payroll(W, t), overage = Math.max(0, pay - cap);
  if (overage <= 0) {
    if (t.capBreach) {
      delete t.capBreach;
      delete t.capEmbargo;
      if (t.id === W.userTeamId) mail(W, 'Wage cap compliant', `Payroll is now ${fmtMoney(pay)} against the ${fmtMoney(cap)} league wage cap. Transfer and renewal embargo lifted.`, 'board');
    }
    return;
  }
  const b = (t.capBreach ??= { stage: 0, weeksOver: 0 });
  b.weeksOver ??= 0;
  b.overage = overage;
  b.payroll = pay;
  b.cap = cap;
  if (b.stage === 1) b.weeksOver++;
  if (b.stage === 0) {
    if (t.capSanctionSeason !== W.year) { t.capSanctionSeason = W.year; t.capSanctionCount = 0; }
    t.capSanctionCount = (t.capSanctionCount ?? 0) + 1;
    const fine = Math.max(CAP_SANCTIONS.minFine, Math.round(overage * CAP_SANCTIONS.fineRate / 1000) * 1000);
    moneyFn(W, t, -fine, 'fines');
    b.stage = 1;
    b.firstYear = W.year; b.firstDay = W.day;
    b.overageAtStart = overage;
    b.fined = fine;
    b.weeksOver = 0;
    b.sanctions = [...(b.sanctions ?? []), { type: 'fine', amount: fine, year: W.year, day: W.day }];
    t.capEmbargo = true;
    if (t.id === W.userTeamId) {
      boardDelta(W, -CAP_SANCTIONS.boardHit, `League wage cap breach (${fmtMoney(overage)} over)`);
      mail(W, 'Wage cap breach — heavy sanction', `Payroll ${fmtMoney(pay)} exceeds the ${fmtMoney(cap)} league wage cap by ${fmtMoney(overage)}. Fined ${fmtMoney(fine)}, hit with a transfer/renewal embargo, and the board has lost ${CAP_SANCTIONS.boardHit} confidence. Sell players to get compliant; after ${CAP_SANCTIONS.resolutionWeeks} weeks the league will force sales and deduct league wins.`, 'board');
    }
  } else if (b.stage === 1 && b.weeksOver >= CAP_SANCTIONS.resolutionWeeks) {
    // Second-stage sanction: forced sales and league points deduction.
    const sold = forceCapSales(W, t);
    const repeat = (t.capSanctionCount ?? 1) > 1;
    const wins = CAP_SANCTIONS.pointsWins + (repeat ? CAP_SANCTIONS.repeatExtraWins : 0);
    const applied = applyCapPointsDeduction(W, t, wins);
    b.stage = 2;
    b.pointsDeducted = wins;
    b.forcedSales = sold;
    b.sanctions = [...(b.sanctions ?? []), { type: 'forced-sale', players: sold, year: W.year, day: W.day }, { type: 'points-deduction', wins, applied, year: W.year, day: W.day }];
    if (t.id === W.userTeamId) {
      boardDelta(W, -CAP_SANCTIONS.boardHit, `Wage cap non-compliance — forced sales and ${wins}-win deduction`);
      mail(W, 'Wage cap non-compliance — forced sales & points deduction', `${sold.length ? `The league forced the sale of ${sold.map(s => s.name).join(', ')}. ` : ''}${wins} league win${wins === 1 ? '' : 's'} have been deducted${applied ? '' : ' (queued for the next league table)'}. The club is ineligible for playoffs and international competition while over the cap.`, 'board');
    }
  } else if (b.stage >= 2 && pay > cap) {
    // Still over after forced sales: keep shedding salary and escalate the deduction each week.
    const sold = forceCapSales(W, t);
    if (sold.length) b.forcedSales = [...(b.forcedSales ?? []), ...sold];
    if (b.lastExtraYear !== W.year || b.lastExtraWeek !== Math.floor((W.day ?? 0) / 7)) {
      b.lastExtraYear = W.year; b.lastExtraWeek = Math.floor((W.day ?? 0) / 7);
      applyCapPointsDeduction(W, t, 1);
    }
  }
  if (b.stage === 2 && payroll(W, t) <= wageCap(t)) {
    t.capSanctionLog = [...(t.capSanctionLog ?? []), ...(b.sanctions ?? [])];
    delete t.capBreach;
    delete t.capEmbargo;
    if (t.id === W.userTeamId) mail(W, 'Wage cap compliant — embargo lifted', `Forced sales brought payroll to ${fmtMoney(payroll(W, t))} within the ${fmtMoney(wageCap(t))} league wage cap. The transfer and renewal embargo has been lifted; league sanctions already applied remain in place.`, 'board');
  }
}

export const LOAN_APR = 0.10;
export const LOAN_WEEKS = 52;
export const LOAN_MAX_ACTIVE = 2;
export const CRISIS_LATE_WEEKS = 2;
export const CRISIS_SALE_WEEKS = 8;
export const FORCED_SALE_DAYS = 14;

/** Initial fanbase from club reputation, tier and region market. */
export function initialFans(t) {
  const tierMult = [1, 0.28, 0.08][t.tier] ?? 0.1;
  const regMult = REGION_INFO[t.region]?.sponsor ?? 1;
  return Math.max(500, Math.round(t.rep * t.rep * 14 * tierMult * regMult));
}

/** Ensure every finance v1 field exists on a club (idempotent; preserves existing t.cash). */
export function initFinance(W, t) {
  if (typeof t.fans !== 'number') t.fans = initialFans(t);
  if (typeof t.sentiment !== 'number') t.sentiment = SENTIMENT_NEUTRAL;
  t.loans ??= [];
  t.crisis ??= { redWeeks: 0, forcedSale: null };
  if (!t.budgets) t.budgets = computeSeasonBudgets(W, t);
  return t;
}

/** Weekly revenue breakdown for a club (no free sponsor baseline). */
export function weeklyRevenues(t) {
  const tierMult = [1, 0.30, 0.08][t.tier] ?? 0.08;
  const regMult = REGION_INFO[t.region]?.sponsor ?? 1;
  const mediaLvl = t.facilities?.media ?? 1;
  const fans = t.fans ?? initialFans(t);

  const sentMult = sentimentRevMult(t);
  const sponsors = Math.round((t.sponsors ?? []).reduce((n, s) => n + s.weekly, 0));
  // Merchandise: ~$0.38/fan/yr scaled by media studio (+12% per level) and fan sentiment
  const merch = Math.round((fans * 0.38 * (1 + 0.12 * (mediaLvl - 1)) * sentMult * ECONOMY_SCALE) / 52);
  // Streaming & viewership: fanbase + tier + regional market + fan sentiment
  const streaming = Math.round((fans * 0.24 * regMult * (1 + 0.08 * (mediaLvl - 1)) * sentMult * ECONOMY_SCALE) / 52);
  // League broadcast share: fixed by tier & region
  const leagueShare = Math.round(13500 * tierMult * regMult * ECONOMY_SCALE);

  return { sponsors, merch, streaming, leagueShare, total: sponsors + merch + streaming + leagueShare };
}

/** Weekly operating overhead (gaming house, travel, facility upkeep). */
export function weeklyOperating(t) {
  const tierBase = [11500, 3200, 900][t.tier] ?? 900;
  const facSum = Object.values(t.facilities ?? {}).reduce((n, v) => n + (v ?? 1), 0); // 4..20
  const upkeep = Math.max(0, facSum - 4) * [1800, 500, 150][t.tier];
  return Math.round((tierBase + upkeep) * ECONOMY_SCALE);
}

/** Weekly loan payments across active loans. */
export function weeklyLoanCost(t) {
  return (t.loans ?? []).reduce((n, l) => n + (l.weeksLeft > 0 ? l.weekly : 0), 0);
}

/** Weekly expenses breakdown for a club. */
export function weeklyExpenses(W, t) {
  const wages = Math.round(payroll(W, t) / 52);
  const staff = Math.round(Object.values(t.staff ?? {}).reduce((n, c) => n + (c?.wage ?? 0), 0) / 52);
  const operating = weeklyOperating(t);
  const loans = weeklyLoanCost(t);
  return { wages, staff, operating, loans, total: wages + staff + operating + loans };
}

/** Projected season budgets set by the board from revenue & cash reserves. */
export function computeSeasonBudgets(W, t) {
  const rev = weeklyRevenues(t).total * 52;
  const exp = weeklyExpenses(W, t);
  const cap = wageCap(t);
  const curPay = payroll(W, t);
  // Wage budget sits between current payroll and league cap, scaled by projected revenue.
  const wage = Math.round(clamp(Math.max(curPay * 1.05, Math.min(cap, rev * 0.56)), curPay, cap) / 1000) * 1000;
  // Transfer budget: slice of positive cash + projected surplus, 0 when in the red.
  const cashAvail = Math.max(0, t.cash);
  const transfer = Math.round(Math.max(0, cashAvail * 0.35 + Math.max(0, rev - exp.total * 52) * 0.4) / 1000) * 1000;
  // Board annual P&L target: break-even for mid-table, small profit for top clubs.
  const targetNet = Math.round((rev * (t.tier === 0 ? 0.02 : 0)) / 1000) * 1000;
  return { transfer, wage, targetNet, spentTransfers: 0 };
}

/** Reset season budgets for all clubs at the start of a new year. */
export function resetSeasonBudgets(W) {
  for (const t of W.teams) {
    initFinance(W, t);
    t.budgets = computeSeasonBudgets(W, t);
  }
}

/** Effective remaining transfer budget (capped by cash). */
export function transferRoom(t) {
  const b = t.budgets?.transfer ?? Math.max(0, t.cash);
  return Math.max(0, Math.min(t.cash, b));
}

/** Effective wage budget (bounded by league wageCap). */
export function effectiveWageBudget(t) {
  const cap = wageCap(t);
  return Math.min(cap, t.budgets?.wage ?? cap);
}

/** Shift funds between transfer budget and annual wage budget (deltaTransfer > 0 moves wage -> transfer). */
export function shiftBudget(W, deltaTransfer) {
  const u = userTeam(W);
  if (!u) return { ok: false, msg: 'No club.' };
  initFinance(W, u);
  const step = Math.round(deltaTransfer / 1000) * 1000;
  if (!step) return { ok: false, msg: 'No change.' };
  const cap = wageCap(u), curPay = payroll(W, u);
  const nextTransfer = u.budgets.transfer + step;
  const nextWage = u.budgets.wage - step;
  if (nextTransfer < 0) return { ok: false, msg: 'Transfer budget cannot go below $0.' };
  if (nextWage < curPay) return { ok: false, msg: `Wage budget cannot drop below current payroll (${fmtMoney(curPay)}).` };
  if (nextWage > cap) return { ok: false, msg: `Wage budget cannot exceed league cap (${fmtMoney(cap)}).` };
  u.budgets.transfer = nextTransfer;
  u.budgets.wage = nextWage;
  return { ok: true, msg: `Budgets updated: Transfer ${fmtMoney(nextTransfer)} · Wage ${fmtMoney(nextWage)}.` };
}

/** Spend from transfer budget when signing/buying a player. */
export function recordTransferSpend(t, amount) {
  if (!t?.budgets || amount <= 0) return;
  t.budgets.transfer = Math.max(0, t.budgets.transfer - amount);
  t.budgets.spentTransfers = (t.budgets.spentTransfers ?? 0) + amount;
}

/** Add transfer sale proceeds (70% flows back into transfer budget). */
export function recordTransferSale(t, amount) {
  if (!t?.budgets || amount <= 0) return;
  t.budgets.transfer += Math.round(amount * 0.7);
}

/** Request a bank loan (needs board confidence >= 35, max 2 active loans, up to 40% annual rev). */
export function takeLoan(W, amount) {
  const u = userTeam(W);
  if (!u) return { ok: false, msg: 'No club.' };
  initFinance(W, u);
  const active = u.loans.filter(l => l.weeksLeft > 0);
  if (active.length >= LOAN_MAX_ACTIVE) return { ok: false, msg: `At most ${LOAN_MAX_ACTIVE} active loans allowed.` };
  if (W.board && W.board.conf < 35) return { ok: false, msg: `Board refuses loan: confidence is ${Math.round(W.board.conf)} (needs 35).` };
  const maxLoan = maxLoanAmount(u);
  const principal = Math.round(clamp(amount, 50000, maxLoan) / 10000) * 10000;
  if (principal <= 0) return { ok: false, msg: 'Loan amount too small.' };
  const totalRepay = Math.round(principal * (1 + LOAN_APR));
  const weekly = Math.ceil(totalRepay / LOAN_WEEKS);
  const loan = {
    id: `ln_${W.year}_${W.day}_${u.loans.length + 1}`,
    principal,
    remaining: totalRepay,
    weekly,
    weeksLeft: LOAN_WEEKS,
    takenYear: W.year,
    takenDay: W.day,
  };
  u.loans.push(loan);
  u.cash += principal;
  const mk = monthKey(W);
  const m = (u.fin[mk] ??= {});
  m.loans = (m.loans ?? 0) + principal;
  if (u.cash >= 0) clearCrisis(u);
  boardDelta(W, -3, `Approved ${fmtMoney(principal)} club loan`);
  mail(W, `Loan approved: ${fmtMoney(principal)}`, `The board approved a ${fmtMoney(principal)} loan (${Math.round(LOAN_APR * 100)}% interest). Weekly repayment: ${fmtMoney(weekly)} for ${LOAN_WEEKS} weeks.`, 'board');
  return { ok: true, msg: `Loan of ${fmtMoney(principal)} deposited.` };
}

/** Early-repay an active loan from cash. */
export function repayLoan(W, loanId) {
  const u = userTeam(W);
  if (!u) return { ok: false, msg: 'No club.' };
  initFinance(W, u);
  const loan = u.loans.find(l => l.id === loanId && l.weeksLeft > 0);
  if (!loan) return { ok: false, msg: 'Loan not found.' };
  if (u.cash < loan.remaining) return { ok: false, msg: `Need ${fmtMoney(loan.remaining)} cash to pay off this loan.` };
  u.cash -= loan.remaining;
  const mk = monthKey(W);
  const m = (u.fin[mk] ??= {});
  m.loans = (m.loans ?? 0) - loan.remaining;
  loan.remaining = 0;
  loan.weeksLeft = 0;
  u.loans = u.loans.filter(l => l.weeksLeft > 0);
  boardDelta(W, 2, 'Paid off club loan early');
  return { ok: true, msg: 'Loan paid off in full.' };
}

export function maxLoanAmount(t) {
  const annualRev = Math.max(200000, weeklyRevenues(t).total * 52);
  return Math.round((annualRev * 0.4) / 10000) * 10000;
}

function clearCrisis(t) {
  if (!t.crisis) return;
  t.crisis.redWeeks = 0;
  t.crisis.forcedSale = null;
}

/** Pick up to 3 sellable players for a forced-sale shortlist (5-man clubs can sell via academy/trialist fill). */
function forcedSaleCandidates(W, t) {
  const ps = allPlayers(W, t).filter(p => !p.retired);
  if (!ps.length) return [];
  // Prefer high-wage / high-value players so a sale actually fixes cash.
  return ps
    .sort((a, b) => (b.wage + valueOf(b) * 0.4) - (a.wage + valueOf(a) * 0.4))
    .slice(0, 3)
    .map(p => p.id);
}

/** Execute a forced sale of player `pid` at 80% market value. */
export function executeForcedSale(W, t, pid) {
  const p = W.players[pid];
  if (!p || p.teamId !== t.id) return { ok: false, msg: 'Player is no longer at the club.' };
  const soldRole = p.role;
  const fee = Math.max(10000, Math.round((valueOf(p) * 0.8) / 1000) * 1000);
  // Pick an affluent AI club in the same or higher tier as buyer, else release to free agency with league buyout.
  const buyer = W.teams
    .filter(x => x.id !== t.id && x.id !== W.userTeamId && x.cash >= fee && x.players.length < 10 && x.tier <= t.tier)
    .sort((a, b) => b.cash - a.cash)[0];
  removeFromClub(W, p);
  t.cash += fee;
  const mk = monthKey(W);
  const m = (t.fin[mk] ??= {});
  m.transfers = (m.transfers ?? 0) + fee;
  if (buyer) {
    buyer.cash -= fee;
    const bm = (buyer.fin[mk] ??= {});
    bm.transfers = (bm.transfers ?? 0) - fee;
    p.teamId = buyer.id;
    p.squad = 'first';
    p.listed = false;
    p.moveLockWindow = moveLockKey(W);
    buyer.players.push(p.id);
    (p.transfers ??= []).unshift({ year: W.year, day: W.day, fromId: t.id, toId: buyer.id, from: t.name, fromTag: t.tag, to: buyer.name, toTag: buyer.tag, fee, wage: p.wage ?? 0, kind: 'transfer' });
    if (p.transfers.length > 15) p.transfers.length = 15;
  } else {
    p.listed = false;
    (p.transfers ??= []).unshift({ year: W.year, day: W.day, fromId: t.id, toId: null, from: t.name, fromTag: t.tag, to: 'Free Agent', toTag: 'FA', fee: 0, wage: 0, kind: 'release' });
    if (p.transfers.length > 15) p.transfers.length = 15;
    W.freeAgents.push(p.id);
  }
  // Keep selling club at a legal 5-man lineup: promote academy player or call up a $5k/yr emergency trialist.
  while (t.players.length < ROSTER_MIN) {
    if (t.academy.length > 0) {
      const best = academyPlayers(W, t).sort((a, b) => ((b.role === soldRole ? 15 : 0) + overall(b)) - ((a.role === soldRole ? 15 : 0) + overall(a)))[0];
      if (best) {
        t.academy = t.academy.filter(id => id !== best.id);
        t.players.push(best.id);
        best.squad = 'first';
        best.fromAcademy = true;
        continue;
      }
    }
    const trialist = makePlayer(W, rand(28, 38), soldRole, randInt(17, 19), t.region);
    trialist.teamId = t.id;
    trialist.squad = 'first';
    trialist.wage = 5000;
    trialist.contractEnd = W.year;
    trialist.moveLockWindow = moveLockKey(W);
    t.players.push(trialist.id);
    (trialist.transfers ??= []).unshift({ year: W.year, day: W.day, fromId: null, toId: t.id, from: 'Free Agent', fromTag: 'FA', to: t.name, toTag: t.tag, fee: 0, wage: 5000, kind: 'free' });
  }
  autoStarters(W, t);
  if (t.crisis) {
    t.crisis.forcedSale = null;
    if (t.cash >= 0) t.crisis.redWeeks = 0;
    else t.crisis.redWeeks = Math.max(0, t.crisis.redWeeks - 4);
  }
  if (t.id === W.userTeamId) {
    mail(W, `Forced sale: ${p.name} sold for ${fmtMoney(fee)}`, `${p.name} was sold ${buyer ? `to ${buyer.name}` : 'into the market'} for ${fmtMoney(fee)} to ease the club's cash crisis.`, 'board');
  }
  return { ok: true, msg: `${p.name} sold for ${fmtMoney(fee)}.`, fee };
}

/** Update fanbase weekly from recent streak, media studio, and tier. */
function tickFans(t) {
  const streak = t.streak ?? 0;
  const mediaLvl = t.facilities?.media ?? 1;
  const deltaPct = clamp(streak * 0.004 + (mediaLvl - 1) * 0.0015, -0.025, 0.03);
  t.fans = Math.max(500, Math.round((t.fans ?? initialFans(t)) * (1 + deltaPct)));
}

/** Weekly finance tick for every club (replaces old club.js sponsor/wage block). */
export function weeklyFinance(W, moneyFn) {
  for (const t of W.teams) {
    initFinance(W, t);
    tickFans(t);

    // Revenue streams (no free sponsor baseline!)
    const rev = weeklyRevenues(t);
    if (rev.sponsors) moneyFn(W, t, rev.sponsors, 'sponsors');
    if (rev.merch) moneyFn(W, t, rev.merch, 'merch');
    if (rev.streaming) moneyFn(W, t, rev.streaming, 'streaming');
    if (rev.leagueShare) moneyFn(W, t, rev.leagueShare, 'league_share');

    // Expenses
    const exp = weeklyExpenses(W, t);
    moneyFn(W, t, -exp.wages, 'wages');
    if (exp.staff) moneyFn(W, t, -exp.staff, 'staff');
    if (exp.operating) moneyFn(W, t, -exp.operating, 'operating');

    // Loan repayments
    for (const loan of t.loans) {
      if (loan.weeksLeft <= 0) continue;
      const pay = Math.min(loan.weekly, loan.remaining);
      moneyFn(W, t, -pay, 'loans');
      loan.remaining -= pay;
      loan.weeksLeft -= 1;
    }
    t.loans = t.loans.filter(l => l.weeksLeft > 0 && l.remaining > 0);

    // League wage-cap compliance (distinct from the board's lower internal wage budget).
    capCompliance(W, t, moneyFn);

    // Staged cash crisis
    if (t.cash < 0) {
      t.crisis.redWeeks = (t.crisis.redWeeks ?? 0) + 1;

      // Stage 2: late wages -> morale drops & stars ask to leave
      if (t.crisis.redWeeks >= CRISIS_LATE_WEEKS) {
        const ps = teamPlayers(W, t);
        for (const p of ps) p.morale = clamp((p.morale ?? 60) - 4, 5, 100);
        if (t.crisis.redWeeks === CRISIS_LATE_WEEKS && t.id === W.userTeamId) {
          mail(W, 'Wages paid late — squad unrest', `Cash is ${fmtMoney(t.cash)} (${t.crisis.redWeeks} weeks in the red). Player morale is falling and stars may demand to leave.`, 'board');
        }
        // Star unrest: list top player if prolonged
        if (t.crisis.redWeeks >= 4) {
          const star = ps.filter(p => overall(p) >= 72 && !p.listed).sort((a, b) => overall(b) - overall(a))[0];
          if (star) {
            star.listed = true;
            if (t.id === W.userTeamId) {
              mail(W, `${star.name} demands a transfer`, `After weeks of late wages, ${star.name} has asked to be transfer-listed.`, 'squad');
            }
          }
        }
      }

      // Stage 3: 8 weeks in the red -> forced sale
      if (t.crisis.redWeeks >= CRISIS_SALE_WEEKS) {
        if (t.id === W.userTeamId) {
          const fs = t.crisis.forcedSale;
          const nowKey = W.year * 400 + W.day;
          if (!fs) {
            const cands = forcedSaleCandidates(W, t);
            if (cands.length) {
              t.crisis.forcedSale = {
                candidates: cands,
                deadlineKey: nowKey + FORCED_SALE_DAYS,
                deadlineYear: W.year,
                deadlineDay: W.day + FORCED_SALE_DAYS,
              };
              const names = cands.map(id => W.players[id]?.name).filter(Boolean).join(', ');
              mail(W, 'Board orders a forced player sale', `The club has been in the red for ${t.crisis.redWeeks} weeks. Sell one of [${names}] within ${FORCED_SALE_DAYS} days on the Club screen, or the board will sell automatically.`, 'board');
            }
          } else if (nowKey >= fs.deadlineKey) {
            const pick = fs.candidates.find(id => W.players[id]?.teamId === t.id);
            if (pick) executeForcedSale(W, t, pick);
            else t.crisis.forcedSale = null;
          }
        } else {
          // AI club forced sale (preserves ROSTER_MIN floor)
          const cands = forcedSaleCandidates(W, t);
          if (cands.length) executeForcedSale(W, t, cands[0]);
        }
      }
    } else {
      clearCrisis(t);
    }

    // AI sponsor renewal when sponsors expire so AI clubs stay competitive without free money
    if (t.id !== W.userTeamId && t.sponsors.length < 2 && Math.random() < 0.18) {
      t.sponsors.push({
        name: `Partner ${randInt(10, 99)}`,
        weekly: Math.round((sponsorBase(t) * (0.28 + Math.random() * 0.2)) / 100) * 100,
        until: W.year + 1,
        bonus: 0,
      });
    }
  }

  // Monthly P&L check & board reaction
  const curMonth = monthKey(W);
  if (W.lastFinanceMonth && W.lastFinanceMonth !== curMonth) {
    monthlyPnlCheck(W, W.lastFinanceMonth);
  }
  W.lastFinanceMonth = curMonth;
}

/** Monthly P&L evaluation: board confidence reacts to monthly profit/loss vs target. */
export function monthlyPnlCheck(W, closedMonth) {
  const u = userTeam(W);
  if (!u) return;
  initFinance(W, u);
  const row = u.fin[closedMonth];
  if (!row) return;
  const rev = Object.values(row).filter(v => v > 0).reduce((a, b) => a + b, 0);
  const exp = Object.values(row).filter(v => v < 0).reduce((a, b) => a + b, 0);
  const net = rev + exp;
  const monthlyTarget = (u.budgets?.targetNet ?? 0) / 12;
  const gap = net - monthlyTarget;
  const scale = Math.max(50000, weeklyRevenues(u).total * 4);
  if (gap < -scale * 0.25) {
    const pen = clamp(Math.round((gap / scale) * 4), -5, -1);
    boardDelta(W, pen, `Monthly loss (${closedMonth}: ${fmtMoney(net)})`);
  } else if (gap > scale * 0.15 && u.cash > 0) {
    boardDelta(W, 1, `Monthly profit (${closedMonth}: ${fmtMoney(net)})`);
  }
  mail(
    W,
    `Monthly P&L (${closedMonth}): ${net >= 0 ? '+' : ''}${fmtMoney(net)}`,
    `Revenue ${fmtMoney(rev)} · Expenses ${fmtMoney(Math.abs(exp))} · Net ${fmtMoney(net)}. Current cash: ${fmtMoney(u.cash)}.`,
    'board',
  );
}

/** Full P&L summary & 52-week cash forecast for the UI. */
export function financeSummary(W, t) {
  initFinance(W, t);
  const rev = weeklyRevenues(t);
  const exp = weeklyExpenses(W, t);
  const weeklyNet = rev.total - exp.total;
  const annualNet = weeklyNet * 52;
  const forecastCash = t.cash + annualNet;
  const runwayWeeks = weeklyNet < 0 ? Math.max(0, Math.floor(Math.max(0, t.cash) / Math.abs(weeklyNet))) : null;
  const stage = t.cash >= 0 ? 0 : t.crisis.redWeeks >= CRISIS_SALE_WEEKS ? 3 : t.crisis.redWeeks >= CRISIS_LATE_WEEKS ? 2 : 1;
  return { rev, exp, weeklyNet, annualNet, forecastCash, runwayWeeks, stage, redWeeks: t.crisis.redWeeks, forcedSale: t.crisis.forcedSale };
}

/** Save migration v8 -> v9: initialize finance v1 fields while preserving existing club cash. */
export function migrateV8(W) {
  for (const t of W.teams ?? []) initFinance(W, t);
  W.lastFinanceMonth ??= monthKey(W);
  W.v = 9;
  return W;
}
