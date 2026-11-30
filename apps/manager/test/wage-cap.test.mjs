// Starting payrolls fit the tier wage caps; every club can cover a season of wages from cash.
import assert from 'node:assert/strict';
import { createWorld, payroll, wageCap, WAGE_CAP, ECONOMY_SCALE } from '../js/career.js';

assert.equal(ECONOMY_SCALE, WAGE_CAP[0] / 1_000_000);
assert.deepEqual(WAGE_CAP, [3_800_000, 650_000, 200_000]);

for (let trial = 0; trial < 5; trial++) {
  const W = createWorld();
  for (const t of W.teams) {
    const pay = payroll(W, t);
    const cap = wageCap(t);
    assert.ok(pay <= cap, `${t.name} (tier ${t.tier}): payroll ${pay} exceeds cap ${cap}`);
    assert.equal(cap, WAGE_CAP[t.tier], `${t.name}: wageCap must come from WAGE_CAP`);
    assert.ok(t.cash >= pay, `${t.name}: cash ${t.cash} < one season of wages ${pay}`);
  }
}

console.log(`wage-cap ok: caps ${WAGE_CAP.map(c => `$${(c / 1e6).toFixed(2)}M`).join(' / ')}, scale ${ECONOMY_SCALE}`);
