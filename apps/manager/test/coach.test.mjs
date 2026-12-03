// Run: npx tsx apps/manager/test/coach.test.mjs — head coach styles, AI plan from coach, v7 -> v8 migration.
import assert from 'node:assert/strict';
import { createWorld, newSeason, userTeam, setUserTeam, coachStyle, styleScale, planKeyOf, headOf, PLAN_KEYS, DRAFT_STYLES, RISKS, MENTAL, STYLE_TAGS } from '../js/career.js';
import { PLAN_PRESETS } from '../js/data.js';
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
console.log('coach.test OK');
