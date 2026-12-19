// Every tier shares a $1.5M league wage cap; each club's board sets its own budget beneath it.
// Starting payrolls fit the cap and each club's budget, and every club can cover a season of wages from cash.
import assert from 'node:assert/strict';
import { createWorld, payroll, wageCap, effectiveWageBudget, WAGE_CAP, ECONOMY_SCALE } from '../js/career.js';

assert.equal(ECONOMY_SCALE, WAGE_CAP[0] / 1_000_000);
assert.deepEqual(WAGE_CAP, [1_500_000, 1_500_000, 1_500_000]);

for (let trial = 0; trial < 5; trial++) {
  const W = createWorld();
  for (const t of W.teams) {
    const pay = payroll(W, t);
    const cap = wageCap(t);
    assert.equal(cap, 1_500_000, `${t.name}: wageCap must be $1.5M for every tier`);
    const budget = effectiveWageBudget(t);
    assert.ok(budget <= cap, `${t.name}: wage budget ${budget} exceeds league cap ${cap}`);
    assert.ok(pay <= cap, `${t.name} (tier ${t.tier}): payroll ${pay} exceeds cap ${cap}`);
    assert.ok(pay <= budget, `${t.name}: payroll ${pay} exceeds its own wage budget ${budget}`);
    assert.ok(t.cash >= pay, `${t.name}: cash ${t.cash} < one season of wages ${pay}`);
  }
}
// Budgets are club-specific, not a flat per-tier ceiling.
const W = createWorld();
const budgets = W.teams.map(t => t.budgets.wage);
assert.ok(new Set(budgets).size > 20, `expected club-specific wage budgets, got ${new Set(budgets).size} distinct values`);
for (const tier of [0, 1, 2]) {
  const tierBudgets = W.teams.filter(t => t.tier === tier).map(t => effectiveWageBudget(t));
  assert.ok(new Set(tierBudgets).size > 3, `tier ${tier} budgets should vary by club`);
  assert.ok(Math.min(...tierBudgets) < Math.max(...tierBudgets), `tier ${tier} needs different budgets`);
}
console.log(`wage-cap ok: flat cap ${WAGE_CAP.map(c => `$${(c / 1e6).toFixed(2)}M`).join(' / ')}, scale ${ECONOMY_SCALE}, ${new Set(budgets).size} distinct club wage budgets`);
