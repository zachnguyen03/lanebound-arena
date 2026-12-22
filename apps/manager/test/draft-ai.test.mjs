// Run: npx tsx apps/manager/test/draft-ai.test.mjs — AI draft: comp fit, ban protection, determinism, completeness, why text.
import assert from 'node:assert/strict';
import { CHAMPS, CHAMP_IDS, ROLES } from '../js/data.js';
import { DRAFT_CFG } from '../js/draftmeta.js';
import { newDraft, aiChoice, applyDraft, autoDraft } from '../js/draft.js';
import { DOCTRINES, DOCTRINE_IDS, compFit } from '../js/strategy.js';

const NEUTRAL = { comfort: 1, meta: 1, counter: 0, noise: 1, form: 0 };
const half = () => 0.5;
const of = (cls, role) => CHAMP_IDS.filter(id => CHAMPS[id].cls === cls && (role == null || CHAMPS[id].roles.includes(ROLES[role])));
const squad = prof => Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, prof: { ...(prof[i] ?? {}) } }));
const pickDraft = picks => { const d = { ...newDraft(), i: 6 }; Object.entries(picks).forEach(([slot, id]) => (d.picks[0][slot] = id)); return d; };
const empty = squad({});

// Comp: we already hold a Marksman; a second Marksman loses to another class at equal meta and mastery.
{
  const [M1, M2] = of('Marksman', 3), [G] = of('Mage', 2);
  const players = squad({ 3: { [M2]: 0.86, [G]: 1 } }); // effProf: M2 on-role 0.86, Mage off-role 0.85 (M2 slightly ahead)
  const d = pickDraft({ 4: M1, 0: of('Fighter', 0)[0], 1: of('Tank', 1)[0], 2: of('Mage', 2)[1] }); // open slot 3 only; frontline and both damage types present
  const c = aiChoice(d, 0, players, empty, half, { meta: {}, w: NEUTRAL });
  assert.notEqual(CHAMPS[c.id].cls, 'Marksman', 'no second Marksman at equal value');
  DRAFT_CFG.dupMarksman = 0; // the test must depend on the penalty
  try { assert.equal(CHAMPS[aiChoice(d, 0, players, empty, half, { meta: {}, w: NEUTRAL }).id].cls, 'Marksman'); } finally { DRAFT_CFG.dupMarksman = -0.05; }
  // frontline: last two picks, no Tank/Fighter yet -> a frontline pick wins even against a slightly stronger meta pick
  const [MG] = of('Mage', 1);
  const d2 = pickDraft({ 2: of('Mage', 2)[0], 3: M1, 4: of('Enchanter', 4)[0] });
  const c2 = aiChoice(d2, 0, empty, empty, half, { meta: { [MG]: 0.02 }, w: NEUTRAL });
  assert.ok(['Tank', 'Fighter'].includes(CHAMPS[c2.id].cls), `${c2.id} should be frontline`);
  assert.match(c2.why, /frontline/);
}

// Protect: the champion the opponent covets most is our own best pick, so the ban goes elsewhere.
{
  const [C, D] = of('Fighter', 0), fill = CHAMP_IDS.filter(id => id !== C && id !== D);
  const d = newDraft(); applyDraft(d, fill[0], 0); applyDraft(d, fill[1], 0);
  const ours = squad({ 0: { [C]: 1.1 } }), their = squad({ 0: { [C]: 1.1 } });
  assert.equal(aiChoice(d, 0, squad({ 0: { [D]: 1.1 } }), their, half, { w: NEUTRAL }).id, C, 'unprotected, C is the target');
  assert.notEqual(aiChoice(d, 0, ours, their, half, { w: NEUTRAL }).id, C, 'protected');
}

// First ban hits the top meta champion even when it is our own best pick candidate.
{
  const [C] = of('Fighter', 0), s = squad({ 0: { [C]: 1.1 } });
  assert.equal(aiChoice(newDraft(), 0, s, s, half, { meta: { [C]: 0.15 }, w: NEUTRAL }).id, C);
}

// Determinism with a constant rng.
{
  const [C] = of('Fighter', 0), p = { meta: { [C]: 0.03 }, w: NEUTRAL };
  const run = () => { const { id, slot } = aiChoice({ ...newDraft(), i: 6 }, 0, empty, empty, half, p); return { id, slot }; };
  assert.deepEqual(run(), run());
}

// Completeness: 200 seeded drafts finish with 16 distinct champions.
{
  let a = 12345;
  const rng = () => ((a = (a + 0x6d2b79f5) | 0), (((a ^ (a >>> 15)) * (1 | a)) >>> 0) / 4294967296);
  const roster = () => squad(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [i, Object.fromEntries(CHAMP_IDS.map(id => [id, 0.6 + rng() * 0.5]))])));
  for (let n = 0; n < 200; n++) {
    const meta = Object.fromEntries(CHAMP_IDS.map(id => [id, (rng() - 0.5) * 0.2]));
    const w = { comfort: 1, meta: 1, counter: rng() < 0.5 ? 1 : 0, noise: 1 + rng() * 2, form: rng() };
    const d = autoDraft(roster(), roster(), rng, { prefs: [{ meta, w }, { meta, w }] });
    assert.equal(new Set([...d.bans.flat(), ...d.picks.flat()]).size, 16);
    assert.ok(d.picks.flat().every(Boolean));
  }
}

// Why text names the deciding factor.
{
  const [C, A] = of('Fighter', 0), s = squad({ 0: { [C]: 1 } });
  const d = () => pickDraft({});
  assert.match(aiChoice(d(), 0, empty, empty, half, { meta: { [A]: 0.12 }, w: NEUTRAL }).why, /staff read 62%/);
  const c = aiChoice(d(), 0, s, empty, half, { meta: {}, w: NEUTRAL });
  assert.equal(c.id, C);
  assert.match(c.why, /mastery/);
}
console.log('draft-ai.test OK');

// Plan fit: the same players draft different champions for different doctrines, and the reason says so.
{
  const pickFor = doctrine => aiChoice(pickDraft({}), 0, empty, empty, half, { meta: {}, w: NEUTRAL, doctrine });
  const avgFit = (plan, scored) => { let n = 0; for (let i = 0; i < 40; i++) { let a = i + 1; const rng = () => ((a = (a * 16807) % 2147483647) / 2147483647); n += compFit(autoDraft(empty, empty, rng, { prefs: [{ w: NEUTRAL, doctrine: plan }, { w: NEUTRAL }] }).picks[0], scored); } return n / 40; };
  for (const doc of DOCTRINE_IDS) assert.ok(DOCTRINES[doc].likes.includes(CHAMPS[pickFor(doc).id].cls), `${doc} should first-pick a class it likes`);
  assert.match(pickFor('hunt').why, /suits Skirmish Hunt/);
  for (const doc of DOCTRINE_IDS) assert.ok(avgFit(doc, doc) >= avgFit(undefined, doc) + 5, `${doc} drafts should suit ${doc}`);
}
