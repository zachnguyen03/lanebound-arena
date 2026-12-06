// Tests Finance Overhaul v1: no free sponsor baseline, revenue/operating streams, budgets & shifting,
// loans, monthly P&L board reactions, 3-stage cash crisis (user + AI parity), v8->v9 migration, and 120-club economy check.
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, teamPlayers, payroll, wageCap, ROSTER_MIN, SAVE_VERSION,
  initFinance, weeklyRevenues, weeklyExpenses, financeSummary, shiftBudget, transferRoom, effectiveWageBudget,
  takeLoan, repayLoan, executeForcedSale, weeklyFinance, monthlyPnlCheck, migrateV8,
  money, clubResponse, initManager,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
initManager(W);
const u = userTeam(W);
initFinance(W, u);

// 1. No free sponsor baseline
{
  const saved = u.sponsors;
  u.sponsors = [];
  const rev = weeklyRevenues(u);
  assert.equal(rev.sponsors, 0, 'Club with no sponsors must earn $0 sponsor income');
  assert.ok(rev.merch > 0 && rev.streaming > 0 && rev.leagueShare > 0, 'Other revenue streams should be positive');
  u.sponsors = saved;
  console.log('✓ No free sponsor baseline & revenue streams passed');
}

// 2. Season budgets & shifting
{
  const beforeT = u.budgets.transfer, beforeW = u.budgets.wage;
  // Ensure room to shift
  u.budgets.transfer = Math.max(u.budgets.transfer, 200000);
  u.budgets.wage = Math.min(wageCap(u) - 100000, Math.max(payroll(W, u) + 100000, u.budgets.wage));
  const t0 = u.budgets.transfer, w0 = u.budgets.wage;
  const r1 = shiftBudget(W, -50000);
  assert.ok(r1.ok, `Expected shift to succeed: ${r1.msg}`);
  assert.equal(u.budgets.transfer, t0 - 50000);
  assert.equal(u.budgets.wage, w0 + 50000);
  const rBad = shiftBudget(W, -(u.budgets.transfer + 100000));
  assert.ok(!rBad.ok, 'Cannot shift transfer budget below $0');
  u.budgets.transfer = beforeT; u.budgets.wage = beforeW;
  console.log('✓ Budget shifting passed');
}

// 3. Loans & early repayment
{
  const cash0 = u.cash, conf0 = W.board.conf;
  const rLoan = takeLoan(W, 200000);
  assert.ok(rLoan.ok, `Loan should succeed: ${rLoan.msg}`);
  assert.equal(u.loans.length, 1);
  assert.equal(u.cash, cash0 + 200000);
  assert.equal(W.board.conf, conf0 - 3);
  const lid = u.loans[0].id;
  const rPay = repayLoan(W, lid);
  assert.ok(rPay.ok, `Early repayment should succeed: ${rPay.msg}`);
  assert.equal(u.loans.length, 0);
  console.log('✓ Loans & repayment passed');
}

// 4. Staged cash crisis (user embargo -> late wages -> forced sale shortlist) + AI parity
{
  u.cash = -50000;
  u.sponsors = [];
  const other = W.teams.find(t => t.id !== u.id && t.tier === 0);
  const targetPid = other.players[0];
  const bid = clubResponse(W, targetPid, { fee: 10000 });
  assert.equal(bid.result, 'reject', 'Cash < 0 must enforce transfer embargo');

  const moraleBefore = teamPlayers(W, u).map(p => p.morale);
  for (let wk = 0; wk < 3; wk++) {
    u.cash = -50000;
    W.day += 7;
    weeklyFinance(W, money);
  }
  assert.ok(u.crisis.redWeeks >= 3, 'redWeeks should increment while cash < 0');
  const moraleAfter = teamPlayers(W, u).map(p => p.morale);
  assert.ok(moraleAfter.some((m, i) => m < moraleBefore[i]), 'Late wages must reduce squad morale');

  for (let wk = 0; wk < 6; wk++) {
    u.cash = -50000;
    W.day += 7;
    weeklyFinance(W, money);
  }
  assert.ok(u.crisis.forcedSale && u.crisis.forcedSale.candidates.length > 0, 'Stage 3 must open forced-sale shortlist');
  const sellId = u.crisis.forcedSale.candidates[0];
  const sale = executeForcedSale(W, u, sellId);
  assert.ok(sale.ok && sale.fee > 0, 'Manager forced sale should execute and inject cash');
  assert.ok(u.players.length >= ROSTER_MIN, 'Forced sale must respect ROSTER_MIN');

  // AI parity: put an AI club in the red for 8 weeks and ensure it sells without dropping below ROSTER_MIN
  const ai = W.teams.find(t => t.id !== u.id && t.players.length > ROSTER_MIN);
  ai.cash = -500000;
  ai.crisis = { redWeeks: 7, forcedSale: null };
  const aiCountBefore = ai.players.length + ai.academy.length;
  W.day += 7;
  weeklyFinance(W, money);
  assert.ok(ai.players.length + ai.academy.length < aiCountBefore, 'AI club at 8 weeks in red should execute forced sale');
  assert.ok(ai.players.length >= ROSTER_MIN, 'AI forced sale must preserve starter floor');
  console.log('✓ 3-stage cash crisis & AI parity passed');
}

// 5. Monthly P&L board reaction
{
  const conf0 = W.board.conf;
  u.fin['2027-01'] = { sponsors: 100000, wages: -600000 };
  monthlyPnlCheck(W, '2027-01');
  assert.ok(W.board.conf < conf0, 'Large monthly loss must reduce board confidence');
  console.log('✓ Monthly P&L board reaction passed');
}

// 6. Save migration v8 -> v9 preserves existing cash
{
  const fakeV8 = { v: 8, year: 2027, day: 10, teams: [{ id: 't1', name: 'Test', region: 'Eastern Crown', tier: 0, rep: 60, cash: 1234567, sponsors: [], facilities: { media: 2 }, staff: {}, players: [], academy: [], fin: {} }], players: {} };
  const migrated = migrateV8(fakeV8);
  assert.equal(migrated.v, 9);
  assert.ok(SAVE_VERSION >= 9);
  assert.equal(migrated.teams[0].cash, 1234567, 'v8->v9 migration must preserve existing club cash');
  assert.ok(migrated.teams[0].fans > 0 && migrated.teams[0].budgets && migrated.teams[0].crisis);
  console.log('✓ v8 -> v9 migration passed');
}

// 7. 120-club economy balance check (snapshot of projected annual net by tier)
{
  const W2 = createWorld();
  for (const tier of [0, 1, 2]) {
    const ts = W2.teams.filter(t => t.tier === tier);
    const nets = ts.map(t => financeSummary(W2, t).annualNet).sort((a, b) => a - b);
    const med = nets[Math.floor(nets.length / 2)];
    const min = nets[0], max = nets[nets.length - 1];
    console.log(`  Tier ${tier} (${ts.length} clubs) annual net — min: $${Math.round(min / 1000)}k · median: $${Math.round(med / 1000)}k · max: $${Math.round(max / 1000)}k`);
  }
}
