// Tests P3: Post-match press conference beats (one question per user series, deterministic
// from seed, bounded effects: rookie morale / coach goodwill+rep / rivalry heat+rep).
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, initManager, coachFit,
  pressAfterSeries, answerPress, pressWeekly, PRESS_OPTIONS,
} from '../js/career.js';
import { team } from '../js/world.js';

const W = createWorld();
initManager(W);
setUserTeam(W, W.teams.find(t => t.tier === 0).id);
const u = userTeam(W);
const opp = W.teams.find(t => t.id !== u.id);
const series = won => ({ id: 's_press', a: won ? u.id : opp.id, b: won ? opp.id : u.id });

// 1. A finished user series creates exactly one pending question; shape is valid
{
  const p = pressAfterSeries(W, series(true), u.id);
  assert.ok(p, 'pending question created');
  assert.equal(p.sid, 's_press');
  assert.ok(PRESS_OPTIONS[p.q], `question ${p.q} is in the pool`);
  assert.deepEqual([...p.order].sort(), ['opponents', 'plan', 'rookies'], 'order is a permutation of the 3 options');
  assert.equal(p.opp, opp.id);
  assert.equal(p.won, true);
}

// 2. Deterministic from seed: same series asks the same question in the same order
{
  const p1 = pressAfterSeries(W, series(true), u.id);
  const p2 = pressAfterSeries(W, series(true), u.id);
  assert.deepEqual({ q: p1.q, order: p1.order, seed: p1.seed }, { q: p2.q, order: p2.order, seed: p2.seed });
}

// 3. No press for series that don't involve the user
{
  const other = W.teams.find(t => t.id !== u.id && t.id !== opp.id);
  assert.equal(pressAfterSeries(W, { id: 's_ai', a: opp.id, b: other.id }, opp.id), null);
  assert.ok(W.press.pending, 'previous pending question is untouched');
}

// 4. Rookies: young players gain bounded morale, veterans don't; board takes a tiny hit after a loss
{
  const young = u.starters.map(id => W.players[id])[0];
  const old = u.starters.map(id => W.players[id])[1];
  young.age = 20; young.morale = 60;
  old.age = 29; old.morale = 60;
  const before = W.board.conf;
  pressAfterSeries(W, series(false), opp.id); // user lost
  const res = answerPress(W, 'rookies');
  assert.ok(res, 'rookies answered');
  assert.ok(young.morale > 60, `young starter morale rose: ${young.morale}`);
  assert.equal(old.morale, 60, 'veteran morale untouched');
  assert.ok(W.board.conf < before, `board confidence dipped after crediting rookies in a loss: ${before} -> ${W.board.conf}`);
  assert.ok(W.press.pending === null, 'question cleared after answering');
  assert.equal(answerPress(W, 'plan'), null, 'a second answer is rejected');
  assert.ok(W.press.log[0].lines.some(l => l.includes('morale')), 'effect lines recorded');
}

// 5. Plan: coach goodwill +4 (clamped 0-100) and a small sponsor-appeal rep bump
{
  u.rep = 50;
  const before = W.board.conf;
  pressAfterSeries(W, series(true), u.id);
  const res = answerPress(W, 'plan');
  assert.deepEqual(res.lines, ['Coach goodwill +4', 'Sponsor appeal +0.3 rep']);
  assert.equal(u.coachGoodwill, 54);
  assert.equal(u.rep, 50.3);
  assert.equal(W.board.conf, before, 'board confidence unchanged when the club won');
  // Bounded: goodwill clamps at 100 and coachFit dmg stays tiny
  u.coachGoodwill = 98;
  answerPress === answerPress; // no-op to keep the block honest
  pressAfterSeries(W, series(true), u.id);
  answerPress(W, 'plan');
  assert.equal(u.coachGoodwill, 100, 'goodwill clamped at 100');
  u.staff.head = { id: 'hc_press', name: 'Press Coach', rating: 18, wage: 100000, style: { plan: 'standard', mental: 'motivator', draft: 'comfort', cards: { tags: ['fight'], risk: 'safe' } } };
  u.plan = { preset: 'hold_the_pit', posture: 'balanced' };
  const fit = coachFit(u);
  assert.equal(fit.fit, true);
  assert.ok(fit.dmg > 0 && fit.dmg < 0.03, `fitted dmg stays tiny: ${fit.dmg}`);
}

// 6. Opponents: rivalry heat +1 (capped 10) and a small media rep bump, no morale change
{
  u.rep = 50;
  const starter = u.starters.map(id => W.players[id])[0];
  starter.morale = 60;
  pressAfterSeries(W, series(true), u.id);
  const res = answerPress(W, 'opponents');
  assert.deepEqual(res.lines, [`Rivalry heat with ${opp.name} +1`, 'Media buzz +0.4 rep']);
  assert.equal(u.rep, 50.4);
  assert.equal(starter.morale, 60, 'no morale change from crediting opponents');
  for (let i = 0; i < 12; i++) {
    pressAfterSeries(W, series(true), u.id);
    answerPress(W, 'opponents');
  }
  assert.equal(W.rivals[[u.id, opp.id].sort((a, b) => a - b).join('|')], 10, 'rivalry heat capped at 10');
}

// 7. Weekly decay drifts goodwill back toward 50 (no permanent stacking)
{
  const t = team(W, u.id);
  t.coachGoodwill = 90;
  pressWeekly(W);
  assert.equal(t.coachGoodwill, 80, '90 -> 80 after one weekly tick');
  pressWeekly(W);
  assert.equal(t.coachGoodwill, 72.5, '80 -> 72.5');
}

console.log('press ok');
