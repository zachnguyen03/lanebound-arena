// Tests P12: Patch-day events (player morale reactions from comfort pools, bounded,
// league-wide patchFocus adaptation window, draft noise drop, weekly decay, news digest).
import assert from 'node:assert/strict';
import { createWorld, setUserTeam, userTeam, patchDay, patchWeekly, newPatch, draftWeights } from '../js/career.js';
import { CHAMP_IDS, CHAMPS } from '../js/data.js';

const W = createWorld();
setUserTeam(W, W.teams.find(t => t.tier === 0).id);
const u = userTeam(W);
const t0 = W.teams[0] === u ? W.teams[1] : W.teams[0];
const [A, B, C] = CHAMP_IDS.slice(0, 3);

// 1. Comfort-pool reactions: nerfed comfort -2, buffed comfort +1, untouched 0; bounded
{
  const [p1, p2, p3] = u.players.map(id => W.players[id]);
  p1.prof = { [A]: 1 }; p1.morale = 60;
  p2.prof = { [B]: 1 }; p2.morale = 60;
  p3.prof = { [C]: 1 }; p3.morale = 60;
  W.patch = { id: '26.9', mods: {}, meta: {}, notes: [
    { id: A, dir: -1, stat: 'hp', pct: 8, text: `${CHAMPS[A].name}: base HP −8%` },
    { id: B, dir: 1, stat: 'cd', pct: 6, text: `${CHAMPS[B].name}: cooldowns −6%` },
  ] };
  const line = patchDay(W);
  assert.equal(p1.morale, 58, `nerfed comfort champ: 60 -> ${p1.morale}`);
  assert.equal(p2.morale, 61, `buffed comfort champ: 60 -> ${p2.morale}`);
  assert.equal(p3.morale, 60, 'untouched comfort pool unchanged');
  assert.ok(line.some(s => s.startsWith(p1.name) && s.includes('-2')), `user reaction line: ${line}`);
  // Bounded: a big nerf stack cannot crater morale below 20, buffs cannot exceed +2 total
  p1.morale = 21; p1.prof = { [A]: 1 }; p1.peak = { [A]: 1 }; // first nerf dropped A below comfort; restore
  W.patch.notes = [{ id: A, dir: -1, stat: 'hp', pct: 8, text: 'x' }, { id: A, dir: -1, stat: 'atk', pct: 8, text: 'x' }, { id: A, dir: -1, stat: 'cd', pct: 8, text: 'x' }];
  patchDay(W);
  assert.equal(p1.morale, 20, `morale floor respected: ${p1.morale}`);
}

// 2. Adaptation window scales with staff sharpness; draft noise drops while it lasts
{
  t0.staff.head = { id: 'hc_p12', name: 'Sharp Coach', rating: 18, wage: 100000, style: { plan: 'standard', mental: 'motivator', draft: 'meta', cards: { tags: ['fight'], risk: 'balanced' } } };
  W.patch = { id: '26.9', mods: {}, meta: {}, notes: [{ id: A, dir: -1, stat: 'hp', pct: 8, text: 'x' }] };
  patchDay(W);
  assert.equal(t0.patchFocus, 4, `rating-18 head: 4 weeks, got ${t0.patchFocus}`);
  const focused = draftWeights(t0).noise;
  t0.patchFocus = 0;
  const baseline = draftWeights(t0).noise;
  assert.ok(focused < baseline, `focused noise ${focused.toFixed(3)} < baseline ${baseline.toFixed(3)}`);
  // Additive save safety: teams without the field behave exactly as before
  delete t0.patchFocus;
  assert.equal(draftWeights(t0).noise, baseline);
}

// 3. Weekly decay closes the window; 0 stays 0
{
  t0.patchFocus = 3;
  patchWeekly(W); patchWeekly(W); patchWeekly(W);
  assert.equal(t0.patchFocus, 0, '3 weeks -> 0');
  t0.patchFocus = 0;
  patchWeekly(W);
  assert.equal(t0.patchFocus, 0, 'no negative drift');
  assert.equal(draftWeights(t0).noise, draftWeights({ ...t0, patchFocus: 0 }).noise);
}

// 4. Real newPatch integration: patch day sets the window league-wide and posts the digest
{
  let seed = 12345;
  const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const before = W.newsQ?.length ?? 0;
  const p = newPatch(W, rng);
  assert.ok(p.notes.length >= 2, `patch notes: ${p.notes.length}`);
  for (const t of W.teams) assert.equal(typeof t.patchFocus, 'number', `patchFocus set for ${t.name}`);
  const story = (W.newsQ ?? []).at(-1);
  assert.equal(story.type, 'patch');
  assert.ok(story.body.includes('Balance changes'), 'digest posted');
}

console.log('patch-day ok');
