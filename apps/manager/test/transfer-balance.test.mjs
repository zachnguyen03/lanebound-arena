// Long-run AI transfer balance harness. Drives the club-level weekly loop (no match simulation)
// for N seasons and checks the market stays sane: legal rosters, tier dispersion, cap drift,
// value inflation and a free-agency-heavy market.
// Override the horizon with TRANSFER_BALANCE_SEASONS=2 for a quick run.
import assert from 'node:assert/strict';
import {
  createWorld, weekly, offseasonPlayers, refreshPlans, resetSeasonBudgets, transferMetrics,
  strength, payroll, wageCap, marketValue, ROSTER_MIN, aiMarket,
} from '../js/career.js';

const SEASONS = Number(process.env.TRANSFER_BALANCE_SEASONS ?? 10);
const avg = xs => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const sd = xs => { const m = avg(xs); return Math.sqrt(avg(xs.map(x => (x - m) ** 2))); };
const avgValue = W => avg(Object.values(W.players).filter(p => p && !p.retired).map(p => marketValue(W, p)));

const W = createWorld();
const startValue = avgValue(W);
const t0 = Date.now();

for (let s = 0; s < SEASONS; s++) {
  for (let d = 0; d < 365; d += 7) { W.day = d; weekly(W); }
  W.day = 0;
  offseasonPlayers(W);
  aiMarket(W, true);
  refreshPlans(W);
  W.year++;
  resetSeasonBudgets(W);
}

const m = transferMetrics(W);
const elapsed = Math.round((Date.now() - t0) / 1000);
console.log(`${SEASONS} seasons in ${elapsed}s · deals ${m.deals} · freeShare ${m.freeShare.toFixed(2)} · fee/value ${m.feeOverValue.toFixed(2)} · ${JSON.stringify(m.byReason)}`);
const tierMean = [];
for (const tier of [0, 1, 2]) {
  const ts = W.teams.filter(t => t.tier === tier);
  const strengths = ts.map(t => strength(W, t));
  tierMean[tier] = avg(strengths);
  const spread = sd(strengths);
  console.log(`tier ${tier} (${ts.length} clubs) strength mean ${tierMean[tier].toFixed(1)} sd ${spread.toFixed(1)}`);
  // No total collapse to equality and no explosion. The no-match harness converges more
  // than a played season (no promotion/prize dispersion), so the floor is deliberately low.
  assert.ok(spread > 1, `tier ${tier} still competitive (sd ${spread.toFixed(1)})`);
  assert.ok(spread < 20, `tier ${tier} not absurdly spread (sd ${spread.toFixed(1)})`);
}
assert.ok(tierMean[0] >= tierMean[2], 'the pyramid keeps its order');

// Rosters stay legal.
for (const t of W.teams) {
  assert.ok(t.players.length >= ROSTER_MIN, `${t.name} first team ${t.players.length}`);
  assert.equal(new Set(t.starters).size, 5, `${t.name} has five distinct starters`);
  assert.ok(t.starters.every(id => W.players[id]?.teamId === t.id), `${t.name} starters belong to the club`);
}

// Payroll drift stays bounded (the existing economy tolerates some clubs over the cap).
const over = W.teams.filter(t => payroll(W, t) > wageCap(t) * 1.15);
assert.ok(over.length <= W.teams.length * 0.3, `${over.length}/${W.teams.length} clubs far over the cap`);

// Market health: free agency dominates (esports), paid deals still happen, fees stay sane.
assert.ok(m.deals > 0, 'the market moves');
assert.ok(m.freeShare >= 0.5, `free agency dominates (${m.freeShare.toFixed(2)})`);
assert.ok(m.freeShare <= 0.98, `some paid deals happen (${m.freeShare.toFixed(2)})`);
assert.ok(m.feeOverValue > 0 && m.feeOverValue < 3, `fees stay sane (${m.feeOverValue.toFixed(2)})`);

// Values inflate with development but never explode.
const endValue = avgValue(W);
assert.ok(endValue < startValue * 8, `value inflation bounded (${(endValue / startValue).toFixed(1)}x)`);

console.log('transfer-balance ok');
