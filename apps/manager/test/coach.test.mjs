// Run: npx tsx apps/manager/test/coach.test.mjs — head coach styles, AI plan from coach, v7 -> v8 migration.
import assert from 'node:assert/strict';
import { createWorld, newSeason, userTeam, setUserTeam, coachStyle, styleScale, planKeyOf, headOf, draftWeights, draftPrefs, PLAN_KEYS, DRAFT_STYLES, RISKS, MENTAL, STYLE_TAGS } from '../js/career.js';
import { PLAN_PRESETS, CHAMPS, CHAMP_IDS, ROLES } from '../js/data.js';
import { newDraft, aiChoice, applyDraft } from '../js/draft.js';
import { bestLoadout, cardValue, CARD_STATS } from '../js/cards.js';
import { migrate } from '../js/ui/store.js';

const s = coachStyle('c42');
assert.deepEqual(s, coachStyle('c42'));
const ok = (v, list) => assert.ok(list.includes(v), `${v} not in ${list}`);
const check = st => { ok(st.draft, DRAFT_STYLES); ok(st.cards.risk, RISKS); ok(st.plan, PLAN_KEYS); ok(st.mental, MENTAL); assert.ok([1, 2].includes(st.cards.tags.length)); st.cards.tags.forEach(t => ok(t, STYLE_TAGS)); };
check(s);
const seen = { draft: new Set(), risk: new Set(), mental: new Set(), plan: new Set() };
for (let i = 0; i < 200; i++) { const st = coachStyle(`c${i}`); check(st); seen.draft.add(st.draft); seen.risk.add(st.cards.risk); seen.mental.add(st.mental); seen.plan.add(st.plan); }
assert.equal(seen.draft.size, DRAFT_STYLES.length); assert.equal(seen.risk.size, RISKS.length);
assert.equal(seen.mental.size, MENTAL.length); assert.equal(seen.plan.size, PLAN_KEYS.length);

assert.equal(planKeyOf(PLAN_PRESETS.scale), 'scale');
assert.equal(planKeyOf({ ...PLAN_PRESETS.scale, focus: 'Mid', protect: false, name: 'Custom' }), 'scale');
assert.equal(planKeyOf({ preset: 'hunt', posture: 'defensive' }), null);

assert.ok(Math.abs(styleScale(3) - 1 / 3) < 1e-9);
assert.equal(styleScale(20), 1); assert.equal(styleScale(30), 1);

const W = createWorld();
newSeason(W);
setUserTeam(W, W.teams[0].id);
const aiPlansOk = () => W.teams.filter(t => t.id !== W.userTeamId && headOf(t)).every(t => planKeyOf(t.plan) === headOf(t).style.plan);
assert.ok(aiPlansOk());

// v7 -> v8
const userPlan = structuredClone(userTeam(W).plan);
for (const t of W.teams) { delete t.staff.head.style; if (t.id !== W.userTeamId) t.plan = { ...PLAN_PRESETS.standard, preset: 'hunt', posture: 'aggressive' }; }
W.v = 7;
const M = migrate(W);
assert.equal(M.v, 8);
for (const t of M.teams) assert.deepEqual(t.staff.head.style, coachStyle(t.staff.head.id));
assert.ok(M.teams.filter(t => t.id !== M.userTeamId).every(t => planKeyOf(t.plan) === t.staff.head.style.plan));
assert.deepEqual(userTeam(M).plan, userPlan);

// Draft styles
const seeded = a => () => ((a = (a + 0x6d2b79f5) | 0), (((t = Math.imul(a ^ (a >>> 15), 1 | a)), (t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t), ((t ^ (t >>> 14)) >>> 0) / 4294967296)));
let t;
const NEUTRAL = { comfort: 1, meta: 1, counter: 0, noise: 1 };
const inSlot = (slot, n = 2) => CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(ROLES[slot])).slice(0, n);
const squad = prof => Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, prof: { ...(prof[i] ?? {}) } }));
const [C, A] = inSlot(0), [T, MC] = inSlot(1);
// pick state: slot 0 loves C; meta favours A
const mine = squad({ 0: { [C]: 1 } }), theirs = squad({ 1: { [T]: 1 } });
const pickState = () => { const d = newDraft(); applyDraft(d, CHAMP_IDS.find(i => ![C, A, T, MC].includes(i)), 0); applyDraft(d, CHAMP_IDS.find(i => ![C, A, T, MC].includes(i) && !d.bans.flat().includes(i)), 0); return d; };
const pick = (w, meta = { [A]: 0.5 }) => aiChoice(pickState(), 0, mine, theirs, () => 0, w ? { meta, w } : { meta }).id;
assert.equal(pick(null), pick(NEUTRAL));
assert.equal(pick(NEUTRAL), A);
assert.equal(pick({ comfort: 1.5, meta: 0.5, counter: 0, noise: 1 }), C);
assert.equal(pick({ comfort: 1, meta: 2.5, counter: 0, noise: 1 }), A);
// counter bans the opponent's top comfort champion; meta weight bans the meta champion
const ban = w => aiChoice(newDraft(), 0, mine, theirs, () => 0, { meta: { [MC]: 0.3 }, w }).id;
assert.equal(ban({ ...NEUTRAL, counter: 1 }), T);
assert.equal(ban({ ...NEUTRAL, meta: 2.5 }), MC);
// noise spreads first picks
const flat = squad({ 0: { [C]: 0.8 } });
const firsts = w => new Set(Array.from({ length: 50 }, (_, i) => aiChoice({ ...newDraft(), i: 2 }, 0, flat, theirs, seeded(i + 1), { w }).id)).size;
assert.ok(firsts({ ...NEUTRAL, noise: 4 }) >= 3, 'wildcard noise');
assert.ok(firsts(NEUTRAL) <= 2, 'neutral noise');
// draftWeights: styles, rating scaling, missing staff
const club = (style, rating, strat) => ({ staff: { head: { rating, style: { draft: style } }, strategy: strat ? { rating: strat } : null } });
assert.deepEqual(draftWeights(club('comfort', 20, 20)), { comfort: 2.5, meta: 1.5, counter: 0, noise: 0.5 });
assert.equal(draftWeights(club('meta', 20, 20)).meta, 3.5);
assert.equal(draftWeights(club('counter', 20, 20)).counter, 1);
assert.equal(draftWeights(club('wildcard', 20, 20)).noise, 5 * 0.5);
assert.ok(draftWeights(club('meta', 3, 20)).meta < draftWeights(club('meta', 20, 20)).meta);
assert.ok(draftWeights(club('comfort', 12, 3)).noise > draftWeights(club('comfort', 12, 20)).noise);
// no head coach: neutral weights, finite noise, draftPrefs works
const bare = { staff: { head: null } }, w0 = draftWeights(bare);
assert.deepEqual([w0.comfort, w0.meta, w0.counter], [1, 1, 0]);
assert.ok(Number.isFinite(w0.noise) && w0.noise > 0);
assert.doesNotThrow(() => draftPrefs(W, bare));
assert.deepEqual(draftPrefs(W, bare).w, w0);

// card style in AI loadouts
const pc = (id, pid, slot, rarity = 'common') => ({ id, rarity, key: `${pid}:${id}`, pid, slot });
const cpool = [pc('glass-cannon', 'a', 0), pc('clean-sweep', 'b', 1), pc('clear-speed', 'c', 2), pc('peel', 'd', 3), pc('called-shot', 'e', 4)];
const ids = l => l.map(c => c.id);
const sty = (risk, tags = []) => ({ cards: { risk, tags } });
assert.ok(CARD_STATS['clean-sweep'][1] >= 0.03);
for (let i = 0; i < 20; i++) {
  const pl = [...cpool].sort(() => Math.random() - 0.5);
  const safe = ids(bestLoadout(pl, [], PLAN_PRESETS.scale, sty('safe')));
  assert.ok(!safe.includes('glass-cannon'));
  assert.ok(!ids(bestLoadout(pl, [], PLAN_PRESETS.scale, sty('gambler'))).includes('glass-cannon'));
}
assert.ok(ids(bestLoadout(cpool, [], PLAN_PRESETS.scale, sty('safe'))).includes('clean-sweep'));
assert.equal(cardValue(cpool[0], PLAN_PRESETS.scale, sty('safe')), -Infinity);
assert.deepEqual(ids(bestLoadout(cpool, [], PLAN_PRESETS.scale)), ids(bestLoadout(cpool, [], PLAN_PRESETS.scale, undefined)));
assert.equal(cardValue(cpool[2], PLAN_PRESETS.scale), cardValue(cpool[2], PLAN_PRESETS.scale, undefined));
console.log('coach.test OK');
