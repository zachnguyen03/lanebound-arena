// Run: npx tsx apps/manager/test/coach.test.mjs — head coach styles, AI plan from coach, v7 -> v8 migration.
import assert from 'node:assert/strict';
import { createWorld, newSeason, userTeam, setUserTeam, coachStyle, styleScale, planKeyOf, headOf, draftWeights, draftPrefs, moraleRules, peopleWeekly, scoutReport, strategyHint, teamTalk, teamPlayers, sackCheck, staffLines, bonusPct, sharpLine, takeJob, FIT_DMG, devFactor, hireStaff, staffMarket, PLAN_KEYS, DRAFT_STYLES, RISKS, MENTAL, STYLE_TAGS } from '../js/career.js';
import { PLAN_PRESETS, CHAMPS, CHAMP_IDS, ROLES } from '../js/data.js';
import { seriesDone } from '../js/calendar.js';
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
assert.ok(M.v >= 8);
for (const t of M.teams) assert.deepEqual(t.staff.head.style, coachStyle(t.staff.head.id));
assert.ok(M.teams.filter(t => t.id !== M.userTeamId).every(t => planKeyOf(t.plan) === t.staff.head.style.plan));
assert.deepEqual(userTeam(M).plan, userPlan);

// Draft styles
const seeded = a => () => ((a = (a + 0x6d2b79f5) | 0), (((t = Math.imul(a ^ (a >>> 15), 1 | a)), (t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t), ((t ^ (t >>> 14)) >>> 0) / 4294967296)));
let t;
const NEUTRAL = { comfort: 1, meta: 1, counter: 0, noise: 1, form: 0 };
const inSlot = (slot, n = 2) => CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(ROLES[slot])).slice(0, n);
const squad = prof => Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, prof: { ...(prof[i] ?? {}) } }));
const [C, A] = inSlot(0), [T, MC] = inSlot(1), [H0] = inSlot(2), [H1] = inSlot(3);
const FILL = CHAMP_IDS.filter(i => ![C, A, T, MC, H0, H1].includes(i));
// pick state: slot 0 loves C; meta favours A
const mine = squad({ 0: { [C]: 1 } }), theirs = squad({ 1: { [T]: 1 } });
const pickState = () => { const d = newDraft(); for (let n = 0; n < 6; n++) applyDraft(d, FILL[n], 0); return d; };
const pick = (w, meta = { [A]: 0.08 }) => aiChoice(pickState(), 0, mine, theirs, () => 0.5, w ? { meta, w } : { meta }).id;
assert.equal(pick(null), pick(NEUTRAL));
assert.equal(pick(NEUTRAL), A);
assert.equal(pick({ ...NEUTRAL, comfort: 1.5 }), C);
assert.equal(pick({ ...NEUTRAL, meta: 1.5 }), A);
// first ban = strongest champion; targeted bans = what the opponent gains most
assert.equal(aiChoice(newDraft(), 0, mine, theirs, () => 0.5, { meta: { [MC]: 0.05 }, w: NEUTRAL }).id, MC);
const targeted = () => { const d = newDraft(); applyDraft(d, FILL[0], 0); applyDraft(d, FILL[1], 0); return d; };
const ban = (w, opp = theirs) => aiChoice(targeted(), 0, mine, opp, () => 0.5, { w });
for (const w of [NEUTRAL, { ...NEUTRAL, counter: 1 }]) { const b = ban(w); assert.equal(b.id, T); assert.match(b.why, /best pick/); }
// noise spreads first picks
const flat = squad({ 0: { [C]: 0.8 } });
const firsts = w => new Set(Array.from({ length: 50 }, (_, i) => aiChoice({ ...newDraft(), i: 6 }, 0, flat, theirs, seeded(i + 1), { w }).id)).size;
assert.ok(firsts({ ...NEUTRAL, noise: 4 }) >= 3, 'wildcard noise');
assert.ok(firsts(NEUTRAL) <= 2, 'neutral noise');
// good AI coaches ban based on opponent form + champion results, not just raw proficiency
const formOpp = Array.from({ length: 5 }, (_, i) => ({
  name: `O${i}`,
  prof: i === 2 ? { [H0]: 1.05 } : i === 3 ? { [H1]: 1.0 } : {},
  form: i === 2 ? [4.8, 5.0, 4.9] : i === 3 ? [8.1, 8.4, 7.9] : [6.0],
  champStats: i === 3 ? { [H1]: { gp: 5, w: 5 } } : {},
}));
const weakCoachBan = ban({ ...NEUTRAL, form: 0 }, formOpp), eliteCoachBan = ban({ ...NEUTRAL, form: 1 }, formOpp);
assert.equal(weakCoachBan.id, H0, 'weak coach bans purely by raw proficiency');
assert.equal(eliteCoachBan.id, H1, 'good coach target-bans hot-form opponent champion');
assert.match(eliteCoachBan.why, /hot form/);
// draftWeights: styles, rating scaling, missing staff
const club = (style, rating, strat) => ({ staff: { head: { rating, style: { draft: style } }, strategy: strat ? { rating: strat } : null } });
assert.deepEqual(draftWeights(club('comfort', 20, 20)), { comfort: 1.5, meta: 1, counter: 0, noise: 0.5, form: 1, read: 1 });
assert.ok(draftWeights(club('comfort', 4, 4)).read < draftWeights(club('comfort', 18, 18)).read);
assert.ok(draftWeights(club('comfort', 4, 4)).form < draftWeights(club('comfort', 18, 18)).form);
assert.equal(draftWeights(club('meta', 20, 20)).meta, 1.5);
assert.equal(draftWeights(club('counter', 20, 20)).counter, 1);
assert.equal(draftWeights(club('wildcard', 20, 20)).noise, 1.5);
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
const cpool = [pc('glass-cannon', 'a', 0), pc('lone-wolf', 'b', 1), pc('clear-speed', 'c', 2), pc('peel', 'd', 3), pc('called-shot', 'e', 4)];
const ids = l => l.map(c => c.id);
const sty = (risk, tags = []) => ({ cards: { risk, tags } });
assert.ok(CARD_STATS['lone-wolf'][1] >= 0.03);
for (let i = 0; i < 20; i++) {
  const pl = [...cpool].sort(() => Math.random() - 0.5);
  const safe = ids(bestLoadout(pl, [], PLAN_PRESETS.scale, sty('safe')));
  assert.ok(!safe.includes('glass-cannon'));
  assert.ok(!ids(bestLoadout(pl, [], PLAN_PRESETS.scale, sty('gambler'))).includes('glass-cannon'));
}
assert.ok(ids(bestLoadout(cpool, [], PLAN_PRESETS.scale, sty('safe'))).includes('lone-wolf'));
assert.equal(cardValue(cpool[0], PLAN_PRESETS.scale, sty('safe')), -Infinity);
assert.deepEqual(ids(bestLoadout(cpool, [], PLAN_PRESETS.scale)), ids(bestLoadout(cpool, [], PLAN_PRESETS.scale, undefined)));
assert.equal(cardValue(cpool[2], PLAN_PRESETS.scale), cardValue(cpool[2], PLAN_PRESETS.scale, undefined));
// Mental style and morale: loss swing from 70, non-volatile non-leader players, no rivalry.
W.rivals = {};
const [TA, TB] = [W.teams[0], W.teams[1]];
const calm = t => { for (const p of teamPlayers(W, t)) p.persona = ['loyal']; };
const setMental = (t, m, r = 20) => { t.staff.head.style.mental = m; t.staff.head.rating = r; t.lostWeek = false; for (const p of teamPlayers(W, t)) p.morale = 70; };
const lose = t => { const o = t === TA ? TB : TA, c = Object.values(W.comps).find(c => c.kind === 'league'); const sr = { id: 'x', comp: c.key, a: t.id, b: o.id, games: [], wins: {}, bestOf: 3 }; seriesDone(W, sr, o.id); };
calm(TA); calm(TB);
const starter = () => W.players[TA.starters[0]];
for (const [m, d] of [['motivator', -1.5], ['disciplinarian', -4.5], ['players', -1.8], [undefined, -3]]) {
  setMental(TA, m); setMental(TB, undefined);
  if (!m) delete TA.staff.head.style.mental;
  lose(TA);
  assert.ok(Math.abs(starter().morale - 70 - d) < 1e-9, `${m}: ${starter().morale}`);
}
assert.deepEqual(moraleRules({ staff: {} }), { win: 1, loss: 1, lo: 20, hi: 100, demand: 0, drift: 0, grace: 0 });
setMental(TA, 'players'); starter().morale = 50;
for (let i = 0; i < 10; i++) lose(TA);
assert.equal(starter().morale, 45);

// Motivator drift after a series loss: toward 75, never past, only after a loss week.
setMental(TA, 'motivator'); starter().morale = 60;
const weekly = () => { const r = Math.random; Math.random = () => 0.5; try { peopleWeekly(W); } finally { Math.random = r; } }; // no random clashes
lose(TA); const after = starter().morale; weekly();
assert.ok(Math.abs(starter().morale - after - 2) < 1e-9, `${after} -> ${starter().morale}`);
weekly(); assert.ok(Math.abs(starter().morale - after - 2) < 1e-9); // no loss since: no drift
starter().morale = 74; TA.lostWeek = true; weekly(); assert.equal(starter().morale, 75);
starter().morale = 90; TA.lostWeek = true; weekly(); assert.equal(starter().morale, 90);

// Disciplinarian demand talk: +3 over neutral for the same player.
const talk = m => { setMental(TA, m); if (!m) delete TA.staff.head.style.mental; const r = Math.random; Math.random = () => 0.5; try { return teamTalk(W, TA, 'demand').find(x => x.name === starter().name).d; } finally { Math.random = r; } };
assert.equal(talk('disciplinarian') - talk(undefined), 3);

// Scouting report: coach style, two distinct likely bans, tags only with a good analyst.
const UT = userTeam(W), OT = W.teams.find(t => t.id !== UT.id);
UT.staff.analyst = { ...(UT.staff.analyst ?? {}), rating: 8 };
let rep = scoutReport(W, OT);
assert.equal(rep.coach.style.draft, OT.staff.head.style.draft); assert.equal(rep.coach.name, OT.staff.head.name);
assert.equal(rep.bans.length, 3); assert.equal(new Set(rep.bans).size, 3); rep.bans.forEach(b => assert.ok(CHAMPS[b]));
assert.deepEqual(rep.bans, scoutReport(W, OT).bans);
assert.equal(rep.tags, undefined);
UT.staff.analyst.rating = 12; rep = scoutReport(W, OT);
assert.deepEqual(rep.tags, OT.staff.head.style.cards.tags);
const headless = { ...OT, staff: { ...OT.staff, head: null } };
assert.equal(scoutReport(W, headless).coach, null);

// Strategy hint: none without a strategy coach; rating 20 always the best pick; low rating sometimes the second best.
{
  const us = UT.starters.map(id => W.players[id]), them = OT.starters.map(id => W.players[id]), pf = draftPrefs(W, UT), steady = () => 0.5;
  const d = newDraft(), neutral = { meta: pf.meta, w: { comfort: 1, meta: 1, counter: 0, noise: 1 } }; const best = aiChoice(d, 0, us, them, steady, neutral);
  assert.equal(strategyHint(d, 0, us, them, pf, undefined), null);
  for (let i = 0; i < 20; i++) assert.equal(strategyHint({ ...d, i: 0 }, 0, us, them, pf, 20, i).id, best.id);
  const ids = new Set(Array.from({ length: 60 }, (_, i) => strategyHint(d, 0, us, them, pf, 3, i).id));
  assert.equal(ids.size, 2); assert.ok(ids.has(best.id));
  assert.deepEqual(strategyHint(d, 0, us, them, pf, 3, 5), strategyHint(d, 0, us, them, pf, 3, 5));
}

// Coach market: AI clubs sack after 6 straight league series losses (or bottom two in tier 0), never within 26 weeks of a hire; the user is never sacked.
{
  const day = () => W.year * 400 + W.day, AI = W.teams.filter(t => t.id !== W.userTeamId), [A1, A2, A3] = AI.filter(t => t.tier === 0), B1 = AI.find(t => t.tier === 1);
  const pool0 = staffMarket(W).map(c => c.id).join(), poolLen = W.staffPool.list.length;
  const league = Object.values(W.comps).find(c => c.kind === 'league');
  const loss = t => { const o = AI.find(x => x !== t); const sr = { id: 'x', comp: league.key, a: t.id, b: o.id, games: [], wins: {}, bestOf: 3 }; seriesDone(W, sr, o.id); };
  const news0 = () => (W.newsQ ?? []).length;
  // streak counted in seriesDone; a win resets it
  A1.coachSince = day() - 200; delete A1.seriesLossStreak; const old1 = A1.staff.head.id, n0 = news0();
  for (let i = 0; i < 5; i++) loss(A1);
  assert.equal(A1.seriesLossStreak, 5); assert.equal(A1.staff.head.id, old1);
  loss(A1);
  assert.notEqual(A1.staff.head.id, old1); assert.equal(planKeyOf(A1.plan), A1.staff.head.style.plan);
  assert.equal(A1.seriesLossStreak, 0); assert.equal(A1.coachSince, day()); assert.ok(news0() > n0);
  assert.equal(W.staffPool.list.length, poolLen); assert.equal(W.coaches[old1].teamId, null); assert.ok(staffMarket(W).some(c => c.id === old1));
  // one sacking per club per season
  A1.coachSince = day() - 200; A1.seriesLossStreak = 6; const again = A1.staff.head.id; sackCheck(W, A1, 'streak'); assert.equal(A1.staff.head.id, again);
  // hired under 26 weeks ago: unchanged
  A2.coachSince = day() - 100; A2.seriesLossStreak = 5; const old2 = A2.staff.head.id;
  loss(A2); assert.equal(A2.staff.head.id, old2);
  // clubs from before this task have no coachSince: eligible
  delete A3.coachSince; const old3 = A3.staff.head.id; sackCheck(W, A3, 'streak'); assert.equal(A3.staff.head.id, old3, 'streak below 6 does nothing');
  A3.seriesLossStreak = 6; sackCheck(W, A3, 'streak'); assert.notEqual(A3.staff.head.id, old3);
  // user: never sacked
  const U = userTeam(W), oldU = U.staff.head.id, planU = structuredClone(U.plan); U.coachSince = day() - 200; U.seriesLossStreak = 6;
  sackCheck(W, U, 'streak'); sackCheck(W, U, 'table'); assert.equal(U.staff.head.id, oldU); assert.deepEqual(U.plan, planU);
  // table: tier 0 sacks, tier 1 does not
  B1.coachSince = day() - 200; const oldB = B1.staff.head.id; sackCheck(W, B1, 'table'); assert.equal(B1.staff.head.id, oldB);
  const A4 = AI.find(t => t.tier === 0 && ![A1, A2, A3].includes(t)); A4.coachSince = day() - 200; const old4 = A4.staff.head.id; sackCheck(W, A4, 'table'); assert.notEqual(A4.staff.head.id, old4);
  // user hiring a head coach keeps the user's plan
  U.cash = 1e9; U.staff.head = null; hireStaff(W, 'head', staffMarket(W)[0].id); assert.deepEqual(U.plan, planU); assert.ok(U.staff.head);
}
// Staff panel text: numbers present, no undefined/NaN, empty roles say "No ..."
{
  const T = userTeam(W), keep = T.staff.head.style.mental, bad = /undefined|NaN/;
  for (const m of MENTAL) {
    T.staff.head.style.mental = m;
    const [h, st, dv, an] = staffLines(W, T);
    for (const l of [h, st, dv, an]) assert.ok(!bad.test(l.text), l.text);
    assert.match(h.text, /%/); assert.match(h.text, new RegExp(`fit \\+\\d+(\\.\\d)?% damage with ${PLAN_PRESETS[T.staff.head.style.plan].name}`));
  }
  T.staff.head.style.mental = keep;
  const saved = { ...T.staff }; T.staff.strategy = null; T.staff.analyst = null;
  const L = staffLines(W, T);
  assert.equal(L[1].name, null); assert.equal(L[1].text, 'No strategy coach'); assert.equal(L[3].text, 'No analyst');
  T.staff = saved;
  T.staff.analyst = { ...(T.staff.analyst ?? T.staff.head), rating: 14 }; assert.match(staffLines(W, T)[3].text, /scouting \d+ days, report shows card style/);
  T.staff.analyst.rating = 8; assert.ok(!/card style/.test(staffLines(W, T)[3].text));
  T.staff.strategy = { ...T.staff.head, rating: 20 }; assert.match(staffLines(W, T)[1].text, /draft noise −50%/);
  T.staff.development = { ...T.staff.head, rating: 14 }; assert.match(staffLines(W, T)[2].text, /^growth \+20%$/);
}
console.log('coach.test OK');

// Non-league series never touch the loss streak or sack.
{
  const AI = W.teams.filter(t => t.id !== W.userTeamId), T = AI.find(t => t.tier === 0 && t.staff.head), o = AI.find(x => x !== T);
  const cup = { ...Object.values(W.comps).find(c => c.kind === 'league'), key: 'testcup', kind: 'playoffs', matches: [{ id: 'F', sid: 'none' }] }; W.comps.testcup = cup;
  const head = T.staff.head.id; T.coachSince = null; T.lastSackYear = null;
  for (const start of [0, 5]) {
    T.seriesLossStreak = start;
    for (let i = 0; i < 3; i++) seriesDone(W, { id: 'c' + i, comp: 'testcup', a: T.id, b: o.id, games: [], wins: {}, bestOf: 3 }, o.id);
    assert.equal(T.seriesLossStreak, start, 'cup loss leaves the streak alone');
    seriesDone(W, { id: 'cw', comp: 'testcup', a: T.id, b: o.id, games: [], wins: {}, bestOf: 3 }, T.id);
    assert.equal(T.seriesLossStreak, start, 'cup win does not reset it');
  }
  assert.equal(T.staff.head.id, head, 'no streak sacking from non-league series');
  delete W.comps.testcup;
}

// Bonus text: one formatter, 1 decimal, Unicode minus, same on every screen.
{
  assert.equal(bonusPct(-0.003), '−0.3%'); assert.equal(bonusPct(0.013), '+1.3%'); assert.equal(bonusPct(0.02), '+2%');
  const t = userTeam(W), h = t.staff.head, keep = [h.rating, t.training];
  h.rating = 6; const fit = bonusPct(FIT_DMG * styleScale(6));
  t.training = { log: ['vod'] };
  assert.ok(sharpLine(t).includes('−0.2% damage taken'), sharpLine(t));
  assert.ok(staffLines(W, t).find(l => l.role === 'Head coach').text.includes(`fit ${fit} damage`));
  assert.equal(fit, '+0.8%');
  [h.rating, t.training] = keep;
  // missing development coach: growth from the same factor develop uses
  const dev = t.staff.development; t.staff.development = null;
  assert.equal(staffLines(W, t).find(l => l.role === 'Development coach').text, 'No development coach: growth −20%');
  assert.equal(devFactor(undefined), 0.8); t.staff.development = dev;
}

// Strategy hint ignores the user's head-coach draft style: same hint whatever the head draft style is.
{
  const UT2 = userTeam(W), OT2 = W.teams.find(t => t.id !== W.userTeamId), us = UT2.starters.map(id => W.players[id]), them = OT2.starters.map(id => W.players[id]), d = newDraft();
  const head = UT2.staff.head, orig = head.style.draft, pick = st => { head.style.draft = st; return strategyHint(d, 0, us, them, draftPrefs(W, UT2), 20).id; };
  const ids = new Set(DRAFT_STYLES.map(pick)); head.style.draft = orig;
  assert.equal(ids.size, 1);
}

// Leaving a club resets the old plan to its head coach's preset.
{
  const old = userTeam(W), other = W.teams.find(t => t.id !== old.id && t.tier === old.tier);
  old.plan = { ...old.plan, preset: 'hunt', posture: 'defensive' };
  takeJob(W, other.id, setUserTeam);
  assert.equal(planKeyOf(old.plan), old.staff.head.style.plan);
}
