// Tests P2: Weekly morale & form loop (form vs trailing 4-week mean, wins/losses/blowouts,
// MVP bonus, bench dip, coach mental style bounds, bounded formRoll effect, additive save safety).
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, teamPlayers,
  moraleAfterGame, moraleWeekly, moraleFormNudge, MORALE_FORM_MAX,
} from '../js/career.js';
import { formRoll } from '../js/engine.ts';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
const u = userTeam(W);
const starters = u.starters.map(id => W.players[id]);
const subs = teamPlayers(W, u).filter(p => !u.starters.includes(p.id));

// 1. Positive week (high rating vs trailing mean + win + MVP) raises morale & records delta/why
{
  const p = starters[0];
  p.morale = 60;
  p.moraleHistory = [6.0, 6.0, 6.0, 6.0];
  p.weekGames = [];
  moraleAfterGame(W, {
    winner: 0, score: [28, 18], sd60: 4, mvp: p.id,
    players: [{ pid: p.id, side: 0, rating: 7.6 }],
  }, u.id, 'opp');
  moraleWeekly(W);
  assert.ok(p.morale > 60, `Expected morale to rise, got ${p.morale}`);
  assert.ok(p.moraleDelta > 0, `Expected positive moraleDelta, got ${p.moraleDelta}`);
  assert.ok(p.moraleWhy.includes('MVP') && p.moraleWhy.includes('1W'), `Expected MVP & 1W in why: ${p.moraleWhy}`);
  assert.equal(p.weekGames.length, 0, 'weekGames should clear after weekly tick');
  assert.equal(p.moraleHistory.length, 4, 'moraleHistory capped at 4 weeks');
  console.log(`✓ Win + MVP + strong form: morale 60 -> ${p.morale} (${p.moraleWhy})`);
}

// 2. Blowout loss + poor rating lowers morale more than a close loss
{
  const pClose = starters[1], pBlow = starters[2];
  for (const p of [pClose, pBlow]) { p.morale = 65; p.moraleHistory = [6.5, 6.5]; p.weekGames = []; }
  moraleAfterGame(W, { winner: 1, score: [26, 28], sd60: -1, mvp: 'x', players: [{ pid: pClose.id, side: 0, rating: 5.0 }] }, u.id, 'opp');
  moraleAfterGame(W, { winner: 1, score: [12, 28], sd60: -8, mvp: 'x', players: [{ pid: pBlow.id, side: 0, rating: 5.0 }] }, u.id, 'opp');
  moraleWeekly(W);
  assert.ok(pBlow.morale < pClose.morale, `Blowout (${pBlow.morale}) should hurt more than close loss (${pClose.morale})`);
  assert.ok(pBlow.moraleWhy.includes('blowout'), `Expected blowout in why: ${pBlow.moraleWhy}`);
  console.log(`✓ Blowout vs close loss: close ${pClose.morale} vs blowout ${pBlow.morale}`);
}

// 3. Rotation bench dip
if (subs.length > 0) {
  const sub = subs[0];
  sub.morale = 65;
  sub.weekGames = [];
  moraleWeekly(W);
  assert.ok(sub.morale < 65 && sub.moraleWhy.includes('Benched'), `Expected bench dip, got ${sub.morale} (${sub.moraleWhy})`);
  console.log(`✓ Bench dip passed: 65 -> ${sub.morale} (${sub.moraleWhy})`);
}

// 4. Coach mental style bounds (players' coach clamps morale to [45, 85])
{
  u.staff.head = { id: 'hc_test', name: 'Test Coach', rating: 18, wage: 100000, style: { mental: 'players' } };
  const p = starters[3];
  p.morale = 46;
  p.moraleHistory = [7.0];
  p.weekGames = [{ rating: 3.5, win: false, blowout: true, mvp: false }];
  moraleWeekly(W);
  assert.ok(p.morale >= 45 && p.morale <= 85, `Players' coach must clamp morale to [45, 85], got ${p.morale}`);
  console.log(`✓ Coach mental style bounds passed: floor=${p.morale}`);
}

// 5. Bounded formRoll effect (no death spirals: <= ±1.2% form roll)
{
  const midRng = () => 0.5;
  const fLow = formRoll({ id: 'a', name: 'A', champ: 'kerrig', prof: 0.9, resilience: 60, clutch: 50, morale: 20 }, midRng, 0);
  const fMid = formRoll({ id: 'a', name: 'A', champ: 'kerrig', prof: 0.9, resilience: 60, clutch: 50, morale: 60 }, midRng, 0);
  const fHigh = formRoll({ id: 'a', name: 'A', champ: 'kerrig', prof: 0.9, resilience: 60, clutch: 50, morale: 100 }, midRng, 0);
  const fMissing = formRoll({ id: 'a', name: 'A', champ: 'kerrig', prof: 0.9, resilience: 60, clutch: 50 }, midRng, 0);
  assert.equal(fMid, fMissing, 'Missing morale defaults to neutral 60');
  assert.ok(fLow < fMid && fMid < fHigh, 'Higher morale should give slightly better formRoll');
  assert.ok(Math.abs(fHigh - fMid) <= MORALE_FORM_MAX + 1e-9, `Expected bounded formRoll nudge <= ${MORALE_FORM_MAX}`);
  assert.ok(Math.abs(moraleFormNudge(20)) <= MORALE_FORM_MAX + 1e-9);
  console.log(`✓ Bounded formRoll passed: morale 20=${fLow.toFixed(4)} · 60=${fMid.toFixed(4)} · 100=${fHigh.toFixed(4)}`);
}
