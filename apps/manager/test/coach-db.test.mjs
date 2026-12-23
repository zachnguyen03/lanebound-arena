// Run: npx tsx apps/manager/test/coach-db.test.mjs
// Tests Phases 1 & 2 coach system: 6 attributes, 5 staff roles, traits, W.coaches DB,
// contracts/poaching/renewals, performance coach health protection, and alumni coaching.
import assert from 'node:assert/strict';
import { PLAN_PRESETS } from '../js/data.js';
import {
  createWorld, setUserTeam, userTeam, team, teamPlayers,
  STAFF_ROLES, COACH_ATTRS, COACH_ATTR_LABEL, COACH_TRAITS,
  roleRating, ensureCoach, makeStaff,
  draftWeights, coachFit, devFactor, staffLines, coachInjuryMult, coachMentalMult, offseasonCoaches, replaceCoach,
  staffMarket, employedCoaches, buyoutOf, hireStaff, poachCoach, renewCoach, fireStaff,
  develop, scoutReport, healthWeekly, maybeReturnAsCoach,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
const u = userTeam(W);

// 1. coaches.json loaded into W.coaches: 50 Tier-0 Head Coaches + 25 free agents
{
  const realCoaches = Object.values(W.coaches).filter(c => c.real);
  const realEmployed = realCoaches.filter(c => c.teamId !== null);
  const realFreeAgents = realCoaches.filter(c => c.teamId === null);
  assert.equal(realCoaches.length, 75, `expected 75 real coaches in W.coaches (got ${realCoaches.length})`);
  assert.equal(realEmployed.length, 50, `expected 50 real Tier-0 head coaches (got ${realEmployed.length})`);
  assert.equal(realFreeAgents.length, 25, `expected 25 real free-agent coaches (got ${realFreeAgents.length})`);

  // Every Tier-0 club (80 = 50 real + 30 generated) has a head coach seated (50 real, checked above) and all 5 staff slots filled & registered in W.coaches
  const tier0 = W.teams.filter(t => t.tier === 0);
  assert.equal(tier0.length, 80);
  for (const t of tier0) {
    assert.ok(t.staff.head, `${t.name} should have a head coach`);
    assert.equal(t.staff.head.teamId, t.id);
    assert.equal(t.staff.head.role, 'head');
    for (const role of Object.keys(STAFF_ROLES)) {
      const c = t.staff[role];
      assert.ok(c, `${t.name} should have ${role} staff`);
      assert.equal(W.coaches[c.id], c, `${t.name} ${role} must be registered in W.coaches`);
    }
  }
}

// 2. 5 Staff Roles, 6 Attributes, Traits, and roleRating weights
{
  assert.deepEqual(Object.keys(STAFF_ROLES), ['head', 'strategy', 'development', 'analyst', 'performance']);
  assert.equal(STAFF_ROLES.performance, 'Performance coach');
  assert.deepEqual(COACH_ATTRS, ['tactics', 'drafting', 'management', 'development', 'analytics', 'discipline']);
  for (const k of COACH_ATTRS) assert.ok(COACH_ATTR_LABEL[k]);
  for (const tr of ['Draft Architect', 'Youth Whisperer', 'Playoff Closer', 'Culture Builder', 'Meta Pioneer', 'SoloQ Scout']) {
    assert.ok(COACH_TRAITS[tr], `missing trait ${tr}`);
  }

  const specialist = {
    attrs: { tactics: 10, drafting: 20, management: 10, development: 10, analytics: 20, discipline: 20 },
  };
  // head: 0.30*10 + 0.30*10 + 0.20*20 + 0.20*20 = 14
  assert.equal(roleRating(specialist, 'head'), 14);
  // strategy: 0.45*20 + 0.40*10 + 0.15*20 = 16
  assert.equal(roleRating(specialist, 'strategy'), 16);
  // development: 0.55*10 + 0.25*20 + 0.20*10 = 12.5 -> 13
  assert.equal(roleRating(specialist, 'development'), 13);
  // analyst: 0.55*20 + 0.30*20 + 0.15*10 = 18.5 -> 19
  assert.equal(roleRating(specialist, 'analyst'), 19);
  // performance: 0.55*20 + 0.30*10 + 0.15*10 = 15.5 -> 16
  assert.equal(roleRating(specialist, 'performance'), 16);

  // staffLines covers all 5 roles cleanly
  const lines = staffLines(W, u);
  assert.equal(lines.length, 5);
  assert.equal(lines[4].role, 'Performance coach');
  for (const l of lines) assert.ok(!/undefined|NaN/.test(l.text), l.text);
}

// 3. ensureCoach backwards compatibility on legacy single-rating coaches
{
  const legacy = { id: 'c_legacy_1', name: 'Old Timer', rating: 14, wage: 90000 };
  ensureCoach(legacy, W.year);
  assert.ok(legacy.attrs, 'legacy coach gets attrs');
  for (const k of COACH_ATTRS) {
    assert.ok(legacy.attrs[k] >= 1 && legacy.attrs[k] <= 20, `attr ${k} in 1..20`);
  }
  assert.ok(legacy.age >= 28 && legacy.age <= 52);
  assert.ok(legacy.reputation >= 10 && legacy.reputation <= 99);
  assert.equal(legacy.preferredRole, 'head');
  assert.ok(Array.isArray(legacy.traits));
  assert.ok(Array.isArray(legacy.history));
  assert.ok(Array.isArray(legacy.trophies));
  assert.equal(legacy.teamId, null);
  assert.equal(legacy.role, null);

  // Idempotent on second call
  const snap = structuredClone(legacy);
  ensureCoach(legacy, W.year);
  assert.deepEqual(legacy, snap);
}

// 4. Hiring free-agent coach, renewing, firing (returns to free agents with history spell), and poaching
{
  u.cash = 10_000_000;
  const faMarket = staffMarket(W, 'head');
  const pep = faMarket.find(c => c.name === 'Pep Guardiola');
  assert.ok(pep, 'real free agent Pep Guardiola should appear in staffMarket');

  const oldHead = u.staff.head;
  const hireErr = hireStaff(W, 'head', pep.id, { years: 3 });
  assert.equal(hireErr, null);
  assert.equal(u.staff.head.id, pep.id);
  assert.equal(pep.teamId, u.id);
  assert.equal(pep.role, 'head');
  assert.equal(pep.contractEnd, W.year + 2);
  // Old head returned to W.coaches free agents with closed spell
  assert.equal(oldHead.teamId, null);
  assert.equal(oldHead.history.at(-1).how, 'replaced');

  // Renew contract
  const prevEnd = pep.contractEnd;
  const ren = renewCoach(W, 'head', 2);
  assert.equal(ren.ok, true);
  assert.equal(pep.contractEnd, prevEnd + 2);

  // Fire returns coach to W.coaches free agents with 'released' history spell
  fireStaff(W, 'head');
  assert.equal(u.staff.head, null);
  assert.equal(pep.teamId, null);
  assert.equal(pep.role, null);
  assert.equal(pep.history.at(-1).how, 'released');
  assert.ok(staffMarket(W, 'head').some(c => c.id === pep.id), 'fired coach re-enters staffMarket');

  // Re-hire oldHead so user has a head coach again
  assert.equal(hireStaff(W, 'head', oldHead.id), null);

  // Poaching an employed strategy coach from another club (promotion to head or lateral to strategy)
  const employed = employedCoaches(W, 'strategy');
  assert.ok(employed.length > 0);
  const target = employed.find(c => c.role === 'strategy' && c.clubRep <= u.rep);
  assert.ok(target, 'should find a poachable strategy coach');
  const oldClub = team(W, target.teamId);
  const fee = buyoutOf(W, W.coaches[target.id]);
  assert.ok(fee >= 10000);
  const cashBefore = u.cash;
  const oldClubCashBefore = oldClub.cash;
  const poachRes = poachCoach(W, 'strategy', target.id, { years: 2 });
  assert.equal(poachRes.ok, true, poachRes.msg);
  assert.equal(poachRes.fee, fee);
  assert.equal(u.cash, cashBefore - fee);
  assert.equal(oldClub.cash, oldClubCashBefore + fee);
  assert.equal(u.staff.strategy.id, target.id);
  assert.equal(oldClub.staff.strategy, null);
  assert.equal(W.coaches[target.id].history.at(-1).how, 'poached');
}

// 5. Performance coach reduces Wrist RSI & mental-health break risk
{
  const lowStaffClub = { staff: { head: null, performance: null } };
  const elitePerfClub = {
    staff: {
      head: null,
      performance: {
        id: 'c_perf_elite',
        rating: 20,
        _ratingRef: 20,
        attrs: { tactics: 10, drafting: 10, management: 20, development: 14, analytics: 10, discipline: 20 },
        traits: [],
      },
    },
  };
  assert.equal(coachInjuryMult(lowStaffClub), 1);
  assert.equal(coachInjuryMult(elitePerfClub), 0.72);
  assert.equal(coachMentalMult(lowStaffClub), 1);
  assert.equal(coachMentalMult(elitePerfClub), 0.72);

  // Verify in healthWeekly: with 12 recent scrim games (scrimLoad=0.024) and cond=55, prof=10,
  // rng value 0.038 triggers wrist_strain with no performance coach (0.04479),
  // but is prevented with an elite discipline-20 performance coach (0.04479 * 0.72 = 0.03225 < 0.038).
  const savedStaff = u.staff;
  const savedScrims = W.scrims;
  const oppScrim = W.teams.find(t => t.id !== u.id);
  W.scrims = {
    bookings: [],
    history: [{ id: 801, teamA: u.id, teamB: oppScrim.id, year: W.year, day: W.day - 1, games: 12 }],
    nextId: 802,
  };
  for (const p of teamPlayers(W, u)) { delete p.health; delete p.soloqPlan; p.condition = 55; p.professionalism = 10; p.morale = 80; }

  u.staff = { head: null, performance: null };
  healthWeekly(W, () => 0.038);
  assert.equal(teamPlayers(W, u).some(p => p.health?.id === 'wrist_strain'), true, 'without performance coach, wrist RSI should trigger at 0.038');

  for (const p of teamPlayers(W, u)) delete p.health;
  u.staff = elitePerfClub.staff;
  healthWeekly(W, () => 0.038);
  assert.equal(teamPlayers(W, u).some(p => p.health?.id === 'wrist_strain'), false, 'elite performance coach should prevent wrist RSI at 0.038');

  u.staff = savedStaff;
  W.scrims = savedScrims;
}

// 6. Alumni pro retiring into W.coaches with derived 6 attributes
{
  const star = W.players[u.starters[0]];
  star.decision = 86;
  star.teamwork = 84;
  star.resilience = 82;
  star.positioning = 80;
  star.professionalism = 18;
  star.awards.push('Worlds MVP 2027');
  const alumni = maybeReturnAsCoach(W, star, u.id, () => 0.01);
  assert.ok(alumni, 'notable pro should return as coach');
  assert.equal(W.coaches[alumni.id], alumni, 'alumni coach must be registered in W.coaches');
  for (const k of COACH_ATTRS) {
    assert.ok(alumni.attrs[k] >= 4 && alumni.attrs[k] <= 19, `alumni attr ${k} derived cleanly`);
  }
  assert.ok(Object.keys(STAFF_ROLES).includes(alumni.preferredRole));
  assert.equal(alumni.teamId, null);
}

// 7. Trait & attribute effects: Meta Pioneer, Playoff Closer, Youth Whisperer, Analyst >= 15 comfort picks, offseasonCoaches
{
  // Meta Pioneer extra patchFocus noise reduction
  const baseClub = { patchFocus: 2, staff: { head: { rating: 18, _ratingRef: 18, attrs: { drafting: 18 }, style: { draft: 'meta' }, traits: [] }, strategy: null } };
  const pioneerClub = { patchFocus: 2, staff: { head: { rating: 18, _ratingRef: 18, attrs: { drafting: 18 }, style: { draft: 'meta' }, traits: ['Meta Pioneer'] }, strategy: null } };
  assert.ok(draftWeights(pioneerClub).noise < draftWeights(baseClub).noise, 'Meta Pioneer should reduce patchFocus noise further');

  // Playoff Closer bonus in playoffs
  const closerClub = { plan: PLAN_PRESETS.standard, staff: { head: { rating: 18, _ratingRef: 18, attrs: { tactics: 18 }, style: { plan: 'standard' }, traits: ['Playoff Closer'] } } };
  const regFit = coachFit(closerClub, closerClub.plan, { playoffs: false });
  const poFit = coachFit(closerClub, closerClub.plan, { playoffs: true });
  assert.ok(regFit.fit && poFit.dmg > regFit.dmg, 'Playoff Closer should boost coachFit damage in playoffs');

  // Youth Whisperer bonus in devFactor for age <= 19
  const ywCoach = { rating: 15, _ratingRef: 15, attrs: { development: 15 }, traits: ['Youth Whisperer'] };
  assert.ok(devFactor(ywCoach, { age: 18 }) > devFactor(ywCoach, { age: 22 }), 'Youth Whisperer should boost age <= 19');

  // Analyst with analytics >= 15 reveals comfort picks without scrimming
  const opp = W.teams.find(t => t.id !== u.id && t.tier === 0);
  if (W.intel) delete W.intel[opp.id];
  const savedFac = u.facilities.analytics;
  const savedAn = u.staff.analyst;
  u.facilities.analytics = 1;
  u.staff.analyst = { id: 'c_an_low', rating: 12, _ratingRef: 12, attrs: { analytics: 12 } };
  assert.equal(scoutReport(W, opp).known, false);
  u.staff.analyst = { id: 'c_an_hi', rating: 16, _ratingRef: 16, attrs: { analytics: 16 } };
  assert.equal(scoutReport(W, opp).known, true, 'analytics >= 15 should reveal comfort picks without scrimming');
  assert.ok(Array.isArray(scoutReport(W, opp).players[0].comfort));
  u.facilities.analytics = savedFac;
  u.staff.analyst = savedAn;

  // offseasonCoaches ages and retires coaches >= 62
  const elder = makeStaff(W, 80, { age: 61 });
  const off = offseasonCoaches(W);
  assert.equal(elder.retired, true, 'coach reaching age 62 should retire in offseasonCoaches');
  assert.ok(off.retired.includes(elder.id));

  // An AI club's head coach retiring is replaced, with one closed spell and a story that says "retire", not "sacked".
  const club = W.teams.find(t => t.id !== W.userTeamId && t.staff.head);
  const old = club.staff.head;
  old.age = 61; old.contractEnd = W.year + 5; W.newsQ = [];
  const spells = (old.history ?? []).length;
  offseasonCoaches(W);
  assert.equal(old.retired, true);
  assert.equal(old.teamId, null);
  assert.ok(club.staff.head && club.staff.head.id !== old.id, 'a new head coach takes over');
  assert.deepEqual(old.history.slice(spells).map(h => h.how), ['retired']);
  const tale = W.newsQ.find(n => n.type === 'coach' && n.clubs.includes(club.id));
  assert.match(tale.body, /retire/i);

  // Poaching an AI club's head coach leaves the job empty before the replacement is hired: same path.
  club.staff.head = null; W.newsQ = [];
  replaceCoach(W, club, 'poached', old);
  assert.ok(club.staff.head);
  assert.match(W.newsQ.at(-1).body, /poached/i);
}

console.log('coach-db.test.mjs ok');
