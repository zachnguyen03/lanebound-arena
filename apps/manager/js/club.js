// Squad, contracts, transfers, scouting, training, development, staff, facilities, sponsors and finances.
// User actions return an error string (or null / a result object). No DOM.
import { ROLE_WEIGHTS, ROLES, CHAMP_IDS, ATTRS, REGIONS, REGION_INFO, roleLabel, isV2 } from './data.js';
import { AI_WEEKS, moraleRules, planKeyOf, devFactor, recordCoachSpell, replaceCoach } from './coach.js';
import { metaFit } from './meta.js';
import { aiBookScrimsWeekly, autoBookUserScrims, hasOfficialMatchOn, upcomingScrims, SCRIM_COND_PER_GAME } from './scrims.js';
import { absDay, weeklyMastery } from './mastery.js';
import { weeklyDigest } from './highlights.js';
import { newsTransfer, newsWeekly } from './news.js';
import { weeklyFinance, transferRoom, effectiveWageBudget, recordTransferSpend, recordTransferSale, initFinance, isCapEmbargoed } from './finance.js';
import { moraleWeekly } from './morale.js';
import {
  transferWindow, ownerClub, smartAskingPrice, sellerAcceptRatio, checkBiddingWar,
  returnExpiredLoans, signPreContract, resolvePreContracts, interestedClubs, recordTransfer, marketValue,
} from './transfers.js';
import { patchWeekly } from './meta.js';
import { ensureTransferState, renewDecision, clubPlan, runTransferAI, protectedIdsOf } from './transfer-ai.js';
import { devLabWeekly, aiMentorshipWeekly } from './devlab.js';
import { buildSponsorPackage, sponsorEventsWeekly, resolveSponsorEvent } from './sponsors.js';
import { fansWeekly } from './fans.js';
import { has, chemJoin, addPromises, ensurePeople, PERSONAS, peopleWeekly, personalityProfile, evolvePersonalitiesWeekly, getMental, isRivalry } from './people.js';
import { agentLikelihoodBonus, agentFeeFactor, recordAgentDeal, agentHeadsUpWeekly, removeAgentClient, agentRel, agentClosed } from './agents.js';
import { maybeReturnAsCoach } from './history.js';
import { snapshotOnRetire } from './records.js';
import { isUnavailable, healthWeekly } from './health.js';
import { migrateSoloqPlayer, getSoloqPlan, SOLOQ_LIMITS } from './soloq.js';
import {
  rand, randInt, pick, shuffle, overall, strength, clamp, wageFor, valueOf, makePlayer, makeStaff, team, userTeam, teamPlayers, academyPlayers,
  allPlayers, autoStarters, mail, payroll, wageCap, FIRST_TEAM_MAX, ACADEMY_MAX, ROSTER_MIN, FACILITIES, STAFF_ROLES, sponsorName, sponsorBase, TRAITS, fmtDate,
  coachAttr, roleRating, ensureCoach, moveLockKey, isMoveLocked, dayOfDate, weekday,
} from './world.js';

// ---------------- Finances ----------------
export const fmtMoney = n => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);
const monthKey = W => `${W.year}-${String(new Date(Date.UTC(W.year, 0, 1 + W.day)).getUTCMonth() + 1).padStart(2, '0')}`;
export function money(W, t, amount, cat) {
  t.cash += amount;
  if (t.id !== W.userTeamId) return;
  const m = (t.fin[monthKey(W)] ??= {});
  m[cat] = (m[cat] ?? 0) + amount;
}
// Room under the club's own board-set wage budget (which is itself bounded by the league cap).
export const capRoom = (W, t) => effectiveWageBudget(t) - payroll(W, t);

// ---------------- Training ----------------
export const DRILLS = {
  aim: { name: 'Aim drills', attrs: ['aim', 'execution'], fatigue: 6 },
  mechanics: { name: 'Mechanics', attrs: ['execution', 'reflexes'], fatigue: 7 },
  teamfight: { name: 'Teamfight scrim', attrs: ['teamwork', 'positioning'], fatigue: 8 },
  vod: { name: 'VOD review', attrs: ['decision', 'positioning'], fatigue: 2 },
  macro: { name: 'Macro rotations', attrs: ['decision', 'teamwork'], fatigue: 4 },
  mental: { name: 'Mental coaching', attrs: ['resilience', 'clutch'], fatigue: 1 },
  aggression: { name: 'Skirmish drills', attrs: ['aggression', 'reflexes'], fatigue: 7 },
  champion: { name: 'Champion practice', attrs: [], fatigue: 5 },
  rest: { name: 'Rest', attrs: [], fatigue: -12 },
};
export const DEFAULT_PLAN = ['aim', 'vod', 'mechanics', 'teamfight', 'macro', 'champion', 'teamfight', 'mental', 'vod', 'rest'];
export const SESSION_LABEL = ['Mon AM', 'Mon PM', 'Tue AM', 'Tue PM', 'Wed AM', 'Wed PM', 'Thu AM', 'Thu PM', 'Fri AM', 'Fri PM'];
export const FOCUS_COST = { attr: 2, maintain: 1, champ: 1 };
export const FOCUS_POINTS = 15;
// Compatibility shim: drills are removed from active gameplay, kept for legacy imports.
export const trainingPlan = (t, W) => (!W || t.id === W.userTeamId ? t.training?.plan ?? DEFAULT_PLAN : AI_WEEKS[planKeyOf(t.plan)] ?? DEFAULT_PLAN);
const focusCostOf = focus => {
  if (!focus) return 0;
  if (focus === 'maintain') return FOCUS_COST.maintain;
  if (ATTRS.includes(focus)) return FOCUS_COST.attr;
  if (CHAMP_IDS.includes(focus)) return FOCUS_COST.champ;
  return 0;
};
export const focusSpent = (W, t) => allPlayers(W, t).reduce((n, p) => n + focusCostOf(p.focus), 0);

export function setFocus(W, pid, focus) {
  const u = userTeam(W), p = W.players[pid];
  if (!u || !p) return 'Player not found.';
  if (focus && focus !== 'maintain' && !ATTRS.includes(focus)) {
    return 'Invalid focus. Choose an attribute, maintain, or clear.';
  }
  const old = p.focus; p.focus = null;
  const cost = focusCostOf(focus);
  if (focusSpent(W, u) + cost > FOCUS_POINTS) {
    p.focus = old;
    return `Not enough focus points (${FOCUS_POINTS - focusSpent(W, u)} left). Focus budget is a squad cap; clear or swap another player's focus.`;
  }
  p.focus = focus || null;
  return null;
}
// Compatibility shim: drills are removed from active gameplay.
export function setSession(W, i, drill) {
  const u = userTeam(W);
  if (!u) return;
  u.training ??= {};
  u.training.plan = [...trainingPlan(u)];
  u.training.plan[i] = drill;
}

const daysInYear = y => dayOfDate(y, 12, 1);
function addCalendarDays(year, day, offset) {
  let y = year, d = day + offset;
  while (d >= daysInYear(y)) { d -= daysInYear(y); y++; }
  while (d < 0) { y--; d += daysInYear(y); }
  return { year: y, day: d, dow: weekday(y, d) };
}

// Daily baseline recovery (drills removed from active gameplay).
// Fatigue comes from scrims, official matches, high SoloQ volume, and Dev Lab.
export function dailyCondition(W, t, dow) {
  const rec = dow === 0 || dow === 6 ? 7 : 4;
  for (const p of allPlayers(W, t)) {
    if (isUnavailable(p)) continue; // resting/sidelined players recover in healthDaily
    p.condition = clamp(p.condition + rec, 20, 100);
  }
}
export const matchFatigue = (W, pids) => { for (const pid of pids) { const p = W.players[pid]; if (p) p.condition = clamp(p.condition - 7, 20, 100); } };

// Truthful condition forecast for the next n days (baseline recovery, matches, scrims, SoloQ, Dev Lab).
export function conditionForecast(W, t, p, days = 7) {
  let c = p.condition;
  const out = [];
  const isStarter = t.starters.includes(p.id);
  const scrims = upcomingScrims(W, t.id);
  const plan = getSoloqPlan(p, W);
  const profMult = 1.15 - (p.professionalism ?? 10) / 50;
  for (let d = 1; d <= days; d++) {
    const { year: y, day: dy, dow } = addCalendarDays(W.year, W.day, d);
    // Baseline daily recovery
    c += dow === 0 || dow === 6 ? 7 : 4;
    // Official match fatigue
    const isMatchDay = hasOfficialMatchOn(W, t.id, y, dy);
    if (isMatchDay && isStarter) c -= 7;
    // Booked scrim blocks
    for (const b of scrims) {
      if (b.year === y && b.day === dy) {
        const lineup = b.teamA === t.id ? b.lineupA : b.lineupB;
        if (isStarter || lineup === 'mixed') {
          c -= SCRIM_COND_PER_GAME * b.games * profMult;
        }
      }
    }
    // SoloQ extra volume drain
    const target = isMatchDay ? plan.matchDay : plan.offDay;
    const safe = isMatchDay ? SOLOQ_LIMITS.safeMatchDay : SOLOQ_LIMITS.safeOffDay;
    if (target > safe) c += (target - safe) * SOLOQ_LIMITS.extraCondPerGame;
    // Active Dev Lab weekly Monday tick drain
    if (p.devLab && !p.devLab.paused && dow === 1) c -= 1.5;
    c = clamp(c, 20, 100);
    out.push(Math.round(c));
  }
  return out;
}

// Squad workload & fatigue summary over the next 7 days (for Tab 1 card).
export function squadWorkloadSummary(W, t) {
  const starters = t.starters.map(id => W.players[id]).filter(Boolean);
  const scrims = upcomingScrims(W, t.id);
  const next7 = [];
  for (let d = 1; d <= 7; d++) next7.push(addCalendarDays(W.year, W.day, d));

  const scrimsIn7 = scrims.filter(b => next7.some(x => x.year === b.year && x.day === b.day));
  const scrimBlocks = scrimsIn7.length;
  const scrimGames = scrimsIn7.reduce((n, b) => n + (b.games ?? 0), 0);
  const matchCount = next7.filter(x => hasOfficialMatchOn(W, t.id, x.year, x.day)).length;

  let recovery = 0, matches = 0, scrimDelta = 0, soloq = 0, devLab = 0;
  for (const p of starters) {
    const plan = getSoloqPlan(p, W);
    const profMult = 1.15 - (p.professionalism ?? 10) / 50;
    for (const { year: y, day: dy, dow } of next7) {
      recovery += dow === 0 || dow === 6 ? 7 : 4;
      const isMatchDay = hasOfficialMatchOn(W, t.id, y, dy);
      if (isMatchDay) matches -= 7;
      for (const b of scrimsIn7) {
        if (b.year === y && b.day === dy) {
          scrimDelta -= SCRIM_COND_PER_GAME * b.games * profMult;
        }
      }
      const target = isMatchDay ? plan.matchDay : plan.offDay;
      const safe = isMatchDay ? SOLOQ_LIMITS.safeMatchDay : SOLOQ_LIMITS.safeOffDay;
      if (target > safe) soloq += (target - safe) * SOLOQ_LIMITS.extraCondPerGame;
      if (p.devLab && !p.devLab.paused && dow === 1) devLab -= 1.5;
    }
  }
  const n = Math.max(1, starters.length);
  const breakdown = {
    recovery: +(recovery / n).toFixed(1),
    matches: +(matches / n).toFixed(1),
    scrims: +(scrimDelta / n).toFixed(1),
    soloq: +(soloq / n).toFixed(1),
    devLab: +(devLab / n).toFixed(1),
  };
  const netDelta = +(breakdown.recovery + breakdown.matches + breakdown.scrims + breakdown.soloq + breakdown.devLab).toFixed(1);
  return {
    netDelta,
    avgCondDelta: netDelta,
    breakdown,
    scrimBlocks,
    scrimGames,
    matchCount,
  };
}

const rawOverall = p => ATTRS.reduce((n, k) => n + p[k] * ROLE_WEIGHTS[p.role][k], 0);
function devTeamCtx(W, t) {
  const hasMentor = t ? t.players.some(id => { const x = W.players[id]; return x && has(x, 'mentor'); }) : false;
  const devCoach = t?.staff?.development;
  const macroCoachEligible = !!(t && devCoach &&
    (coachAttr(devCoach, 'development') >= 13 || devCoach.traits?.includes('Youth Whisperer')));
  return { hasMentor, macroCoachEligible };
}

// Weekly growth: age, potential gap, FM personality, staff, facilities, playing time, and focus.
export function develop(W, p, _ctx = null) {
  const t = p.teamId && team(W, p.teamId), starter = t && t.starters.includes(p.id), academy = p.squad === 'academy';
  const ctx = _ctx ?? devTeamCtx(W, t);
  const ovr0 = overall(p), below = ovr0 < p.potential, gap = Math.max(0, p.potential - ovr0) / 20;
  const pers = personalityProfile(p);
  let devF = 1;
  const raw0 = rawOverall(p);
  const age = p.age;
  let rate = age <= 21 ? 0.3 * gap : age <= 25 ? 0.12 * gap : age <= 28 ? 0 : -0.07 * (age - 28);
  if (rate < 0 && p.focus === 'maintain') rate *= 0.5;
  if (rate > 0 && t) {
    rate *= 1 + 0.05 * ((academy ? t.facilities.academy : t.facilities.training) - 1);
    rate *= devF = devFactor(t, p);
    rate *= pers.trainEff;
    if (p.traits.includes('Professional')) rate *= 1.15;
    if (academy && ctx.hasMentor) rate *= 1.15;
    if (p.loan) rate *= 1.25; // loan stage time boosts prospect development
  }
  const { macroCoachEligible } = ctx;
  const macroCoachBoost = macroCoachEligible && rate > 0 && age <= 20 &&
    ((p.aim + p.execution) / 2 > (p.decision + p.teamwork) / 2 + 12);
  for (const k of ATTRS) {
    let d = rate * rand(0.3, 1.7) * (starter ? 1.2 : academy ? 1 : 0.8);
    if (macroCoachBoost && (k === 'decision' || k === 'teamwork')) d = d * 1.35 + 0.1;
    if (p.focus === k && rate > 0 && below) d += 0.25 * pers.trainEff;
    p[k] = clamp(+(p[k] + d).toFixed(2), 8, 99);
  }
  const delta = +(rawOverall(p) - raw0).toFixed(2);
  p.growth = [...(p.growth ?? []), { week: Math.floor(W.day / 7), delta, dev: delta > 0 && devF > 1 ? +(delta * (devF - 1) / devF).toFixed(2) : 0 }].slice(-4);
  weeklyMastery(p, absDay(W));
  if (t && !starter && p.squad === 'first' && t.id === W.userTeamId) p.morale = clamp(p.morale - 0.5, 20, 100);
}

// ---------------- Squad management ----------------
export function promote(W, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (u.players.length >= FIRST_TEAM_MAX) return `First team is full (${FIRST_TEAM_MAX}).`;
  u.academy = u.academy.filter(id => id !== pid); u.players.push(pid); p.squad = 'first'; p.fromAcademy = true;
  return null;
}
export function demote(W, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (u.academy.length >= ACADEMY_MAX) return `Academy is full (${ACADEMY_MAX}).`;
  if (u.players.length <= ROSTER_MIN) return `The first team needs at least ${ROSTER_MIN} players.`;
  u.players = u.players.filter(id => id !== pid); u.academy.push(pid); p.squad = 'academy';
  if (u.starters.includes(pid)) autoStarters(W, u);
  return null;
}
export function setStarter(W, slot, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (isUnavailable(p)) return `${p.name} is unavailable (${p.health.label}, ${p.health.daysLeft}d left).`;
  const other = u.starters.indexOf(pid);
  if (other >= 0) u.starters[other] = u.starters[slot];
  u.starters[slot] = pid;
  return null;
}
export function transferList(W, pid, on = true) { W.players[pid].listed = on; }
export function setNotForSale(W, pid, on = true) { W.players[pid].notForSale = on; }

function removeFromClub(W, p) {
  const t = team(W, p.teamId);
  if (!t) return;
  t.players = t.players.filter(id => id !== p.id); t.academy = t.academy.filter(id => id !== p.id);
  if (t.protectedIds?.includes(p.id)) t.protectedIds = t.protectedIds.filter(id => id !== p.id);
  if (t.marketPlan?.protectedIds?.includes(p.id)) t.marketPlan.protectedIds = t.marketPlan.protectedIds.filter(id => id !== p.id);
  p.teamId = null; p.squad = null; p.listed = false;
  if (t.starters.includes(p.id) || t.players.length < ROSTER_MIN) fillAndStart(W, t);
}
export function releaseCompensation(W, p) { return Math.round(Math.max(0, p.contractEnd - W.year + 0.5) * p.wage * 0.5 / 1000) * 1000; }
export function releasePlayer(W, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (p.squad === 'first' && u.players.length <= ROSTER_MIN) return `The first team needs at least ${ROSTER_MIN} players.`;
  money(W, u, -releaseCompensation(W, p), 'compensation');
  delete p.loan; delete p.preContract;
  removeFromClub(W, p); W.freeAgents.push(p.id);
  recordTransfer(W, p, u.id, null, 0, 'release');
  return null;
}
function join(W, t, p, { wage = wageFor(p), years = 2, squad } = {}) {
  const wasAmateur = !!p.amateur;
  W.freeAgents = W.freeAgents.filter(id => id !== p.id);
  if (p.amateur) p.amateur = false;
  if (W.soloq?.amateurs) W.soloq.amateurs = W.soloq.amateurs.filter(id => id !== p.id);
  delete p.loan; delete p.preContract;
  p.teamId = t.id; p.wage = wage; p.contractEnd = W.year + years - 1; p.morale = 72; p.listed = false;
  p.moveLockWindow = moveLockKey(W); // must stay at least one split before another move
  p.squad = squad ?? (wasAmateur && p.age <= 20 && t.academy.length < ACADEMY_MAX
    ? 'academy'
    : (t.players.length < FIRST_TEAM_MAX ? 'first' : 'academy'));
  if (p.squad === 'first' && t.players.length >= FIRST_TEAM_MAX) p.squad = 'academy'; // hard cap safety
  (p.squad === 'first' ? t.players : t.academy).push(p.id);
  migrateSoloqPlayer(W, p, t.region);
  ensurePeople(W, p); chemJoin(W, t, p);
}
// Ensure a club has at least ROSTER_MIN first-team players after a sale:
// 1) auto-promote best-fit academy player; 2) otherwise call up a $5k/yr local emergency trialist.
export function ensureMinRoster(W, t, roleHint = null) {
  const notes = [];
  while (t.players.length < ROSTER_MIN) {
    if (t.academy.length > 0) {
      const best = academyPlayers(W, t).sort((a, b) =>
        ((roleHint && b.role === roleHint ? 15 : 0) + overall(b)) - ((roleHint && a.role === roleHint ? 15 : 0) + overall(a))
      )[0];
      if (best) {
        t.academy = t.academy.filter(id => id !== best.id);
        t.players.push(best.id);
        best.squad = 'first';
        best.fromAcademy = true;
        notes.push(`${best.name} promoted from academy`);
        continue;
      }
    }
    const role = roleHint ?? ROLES[t.players.length % 5];
    const trialist = makePlayer(W, rand(28, 38), role, randInt(17, 19), t.region);
    join(W, t, trialist, { wage: 5000, years: 1, squad: 'first' });
    recordTransfer(W, trialist, null, t.id, 0, 'free', 5000);
    notes.push(`${trialist.name} (${roleLabel(role)}) called up as $5k/yr emergency trialist`);
  }
  if (notes.length) autoStarters(W, t);
  return notes;
}

// Top up a short first team from free agents, then pick starters.
export function fillAndStart(W, t) {
  while (t.players.length < ROSTER_MIN) {
    const room = Math.max(0, capRoom(W, t));
    const maxOvr = t.tier === 0 ? 99 : t.tier === 1 ? 74 : 62;
    const pool = W.freeAgents.map(id => W.players[id]).filter(p => !p.retired && !isMoveLocked(W, p));
    if (!pool.length) break;
    // Prefer the strongest free agent the club can actually afford & attract for its tier.
    const realistic = pool.filter(p => wageFor(p) <= Math.max(15000, room) && overall(p) <= maxOvr);
    const fa = realistic.length
      ? realistic.sort((a, b) => overall(b) - overall(a))[0]
      // Emergency fallback: pick the cheapest/lowest-OVR free agent, never a superstar for pennies.
      : pool.sort((a, b) => overall(a) - overall(b))[0];
    const wage = Math.max(5000, Math.min(wageFor(fa), Math.max(5000, room)));
    join(W, t, fa, { wage, years: 1, squad: 'first' });
    recordTransfer(W, fa, null, t.id, 0, 'free');
  }
  // No free agents left: the emergency trialist path guarantees a legal roster before starting.
  if (t.players.length < ROSTER_MIN) { ensureMinRoster(W, t); return; }
  autoStarters(W, t);
}

// ---------------- Player Transfer Interest (FM-style) ----------------
// Evaluates whether player `p` is willing to enter contract talks with `buyer`.
// Uses club reputation/tier gap, squad strength, happiness & starter status, hidden FM Loyalty/Ambition,
// direct rivalry, cross-region adaptability, and agent trust — returning qualitative reasons only (no raw mental numbers).
export function playerInterest(W, p, buyer = userTeam(W)) {
  if (!p || !buyer) return { score: 0, tier: 'refuse', label: 'No Interest', willing: false, reasons: ['Unavailable'], primaryReason: 'Player is unavailable.' };
  if (p.retired) return { score: 0, tier: 'refuse', label: 'Retired', willing: false, reasons: ['Retired'], primaryReason: `${p.name} has retired.` };
  if (p.teamId === buyer.id) return { score: 100, tier: 'eager', label: 'At Club', willing: true, reasons: [], primaryReason: `${p.name} is already at your club.` };

  // Burned agent refuses all negotiations
  if (p.agentId) {
    const rel = agentRel(W, buyer, p.agentId);
    if (agentClosed(W, rel)) {
      return {
        score: 0, tier: 'refuse', label: 'No Interest', willing: false,
        reasons: ['Agent refuses talks with your club'],
        primaryReason: `${p.name}'s agent refuses to negotiate with ${buyer.name} right now.`,
      };
    }
  }

  const seller = p.teamId ? team(W, p.teamId) : null;
  const ov = overall(p);
  const loyalty = getMental(p, 'loyalty');
  const ambition = getMental(p, 'ambition');
  const morale = p.morale ?? 65;
  const reasons = [];

  // Free agents are generally open unless a star is approached by a far lower-tier/rep club
  if (!seller) {
    let score = 72;
    const minRep = ov >= 82 ? 42 : ov >= 75 ? 28 : 0;
    if ((buyer.rep ?? 50) < minRep && (buyer.tier ?? 0) >= 2) {
      const gap = minRep - (buyer.rep ?? 50);
      score -= 35 + gap * 1.2;
      reasons.push(`Looking for a higher-reputation club than ${buyer.name}`);
    } else if (buyer.rep >= 70) {
      score += 12;
      reasons.push(`Attracted by ${buyer.name}'s reputation`);
    }
    if (p.region && buyer.region && p.region !== buyer.region) {
      const adapt = p.adaptability ?? 10;
      const pen = Math.max(0, Math.round((14 - adapt) * 1.1));
      if (pen > 0) { score -= pen; reasons.push('Hesitant about relocating abroad'); }
    }
    score = clamp(Math.round(score), 0, 100);
    const willing = score >= 25;
    const tier = !willing ? 'refuse' : score >= 72 ? 'eager' : score >= 52 ? 'interested' : score >= 38 ? 'unsure' : 'reluctant';
    const label = { eager: 'Very Interested', interested: 'Interested', unsure: 'Unsure', reluctant: 'Dubious', refuse: 'No Interest' }[tier];
    const primaryReason = !willing
      ? `${p.name} has no interest in joining ${buyer.name} — holding out for a higher-reputation club.`
      : reasons[0] ? `${p.name}: ${reasons[0]}.` : `${p.name} is open to discussing a free-agent move.`;
    return { score, tier, label, willing, reasons, primaryReason };
  }

  const isStarter = (seller.starters ?? []).includes(p.id);
  const unsettled = !!p.wantsOut;
  const listed = !!p.listed;
  const expiring = (p.contractEnd ?? W.year + 1) <= W.year;
  const repDiff = (buyer.rep ?? 50) - (seller.rep ?? 50);
  const tierDiff = (seller.tier ?? 0) - (buyer.tier ?? 0); // >0 = moving UP a tier, <0 = dropping DOWN
  const strDiff = strength(W, buyer) - strength(W, seller);
  const rival = isRivalry(W, buyer.id, seller.id);

  let score = 54;
  let hardBlock = null;
  const posReasons = [];
  const negReasons = [];

  // 1. League tier & club reputation gap
  const ambMult = ambition >= 15 ? 1.35 : ambition >= 12 ? 1.15 : 0.9;
  if (tierDiff > 0) {
    score += tierDiff * 16;
    posReasons.push(`Excited to step up to a higher division`);
  } else if (tierDiff < 0) {
    score += tierDiff * Math.round(24 * ambMult);
    negReasons.push(`Reluctant to drop down to a lower division`);
  }

  if (repDiff >= 10) {
    score += Math.min(22, Math.round(repDiff * 0.7 * ambMult));
    posReasons.push(`Drawn to ${buyer.name}'s higher club reputation`);
  } else if (repDiff <= -8) {
    score += Math.max(-38, Math.round(repDiff * 1.15 * ambMult));
    negReasons.push(`Feels ${buyer.name}'s reputation is below their ambitions`);
  }

  // 2. Squad strength gap
  if (strDiff >= 5) {
    score += Math.min(14, Math.round(strDiff * 1.1 * ambMult));
    posReasons.push(`Impressed by ${buyer.name}'s roster strength`);
  } else if (strDiff <= -6) {
    score += Math.max(-18, Math.round(strDiff * 1.1 * ambMult));
    negReasons.push(`Doubts ${buyer.name}'s squad can compete at their level`);
  }

  // 3. Happiness, starter status, loyalty & unsettled overrides
  if (unsettled) {
    score += 34;
    posReasons.unshift(`Wants to leave ${seller.name}`);
  } else if (listed) {
    score += 24;
    posReasons.unshift(`Transfer-listed by ${seller.name}`);
  } else if (isStarter && morale >= 70) {
    const happyPen = Math.round(12 + Math.max(0, morale - 70) * 0.4 + Math.max(0, loyalty - 10) * 1.3);
    score -= happyPen;
    negReasons.push(`Happy starting at ${seller.name}`);
  } else if (!isStarter && (p.age <= 24 || ov >= 65)) {
    score += 18;
    posReasons.unshift(`Looking for regular starting minutes`);
  }

  if (expiring && !unsettled) {
    score += 10;
    posReasons.push('Contract expiring soon — open to offers');
  }

  // 4. Direct rivalry
  if (rival) {
    score -= 22;
    negReasons.push(`Reluctant to join ${seller.name}'s direct rival`);
  }

  // 5. Cross-region relocation
  if (p.region && buyer.region && p.region !== buyer.region) {
    const adapt = p.adaptability ?? 10;
    const pen = Math.max(0, Math.round((13 - adapt) * 1.2));
    if (pen >= 4) { score -= pen; negReasons.push('Hesitant to move to another region'); }
  }

  // Hard FM-style refusal rules (bypassed if player wantsOut or is listed)
  if (!unsettled && !listed) {
    if (tierDiff < 0 && isStarter && morale >= 55) {
      hardBlock = `${p.name} has no interest in dropping down a division from ${seller.name} to ${buyer.name}.`;
    } else if (repDiff <= -22 && isStarter && morale >= 55) {
      hardBlock = `${p.name} has no interest in joining ${buyer.name} — club reputation is too low compared to ${seller.name}.`;
    } else if (rival && loyalty >= 13 && morale >= 60) {
      hardBlock = `${p.name} refuses to discuss a move to direct rival ${buyer.name}.`;
    } else if (isStarter && loyalty >= 16 && morale >= 75 && repDiff <= 5 && strDiff <= 4) {
      hardBlock = `${p.name} is very happy and loyal at ${seller.name} and has no interest in leaving.`;
    }
  }

  score = clamp(Math.round(score), 0, 100);
  if (hardBlock) score = Math.min(score, 18);
  const willing = !hardBlock && score >= 25;
  const tier = !willing ? 'refuse' : score >= 72 ? 'eager' : score >= 52 ? 'interested' : score >= 38 ? 'unsure' : 'reluctant';
  const label = { eager: 'Very Interested', interested: 'Interested', unsure: 'Unsure', reluctant: 'Dubious', refuse: 'No Interest' }[tier];
  const allReasons = willing ? [...posReasons, ...negReasons] : [...negReasons, ...posReasons];
  const primaryReason = hardBlock
    ?? (!willing
      ? `${p.name} has no interest in entering talks with ${buyer.name}${negReasons[0] ? ` — ${negReasons[0].toLowerCase()}` : ''}.`
      : posReasons[0] ? `${posReasons[0]}.`
      : negReasons[0] ? `Open to talks, though ${negReasons[0].toLowerCase()}.`
      : `Open to discussing a move to ${buyer.name}.`);

  return { score, tier, label, willing, reasons: allReasons, primaryReason };
}

// ---------------- Contracts ----------------
// Likelihood (0-1) that the player accepts these terms. Used by renewals, free agents and transfers.
export function termsLikelihood(W, p, t, { wage, years, bonus = 0, promises }) {
  const ask = wageFor(p) * (1 + Math.max(0, (60 - t.rep) / 200));
  const value = (wage * years + bonus) / (ask * years);
  let l = 0.5 + (value - 1) * 2.2;
  l += (p.morale - 60) / 200;
  if (p.teamId === t.id && !t.starters.includes(p.id) && p.squad === 'first' && overall(p) > 60) l -= 0.1; // wants to play
  if (years === 3 && p.age >= 27) l += 0.05;
  if (years === 1 && p.age <= 22) l -= 0.05;
  if (p.teamId === t.id) l += has(p, 'loyal') ? 0.1 : 0;
  if (has(p, 'ambitious')) l -= t.rep < 55 ? 0.1 : 0.03;
  if (p.wantsOut && p.teamId === t.id) l -= 0.3;
  if (p.teamId !== t.id) {
    const intr = playerInterest(W, p, t);
    if (!intr.willing) return 0;
    if (intr.tier === 'reluctant') l -= 0.18;
    else if (intr.tier === 'unsure') l -= 0.08;
    else if (intr.tier === 'eager') l += 0.06;
  }
  l += (promises ?? []).length * (has(p, 'ambitious') ? 0.1 : 0.06); // promises sweeten a deal, and must be kept
  l += agentLikelihoodBonus(W, p, t);
  return clamp(l, 0, 1);
}
export const playerAsk = (p, t) => Math.round(wageFor(p) * (1 + Math.max(0, (60 - t.rep) / 200)) / 500) * 500;

export function renew(W, pid, terms) {
  const u = userTeam(W), p = W.players[pid];
  if (isCapEmbargoed(u)) return { ok: false, likelihood: 0, msg: 'Wage cap embargo: the club cannot renew contracts until payroll is compliant.' };
  const l = termsLikelihood(W, p, u, terms);
  if (payroll(W, u) - p.wage + terms.wage > effectiveWageBudget(u)) return { ok: false, likelihood: l, msg: 'That wage would break the wage budget.' };
  if (terms.bonus > u.cash) return { ok: false, likelihood: l, msg: 'Not enough cash for the signing bonus.' };
  if (l < 0.5) { recordAgentDeal(W, u, p.agentId, false); p.morale = clamp(p.morale - 3, 20, 100); return { ok: false, likelihood: l, msg: `${p.name} turns the offer down.` }; }
  p.wage = terms.wage; p.contractEnd = W.year + terms.years; money(W, u, -terms.bonus, 'bonuses'); addPromises(W, p, terms.promises);
  recordAgentDeal(W, u, p.agentId, true, terms.bonus / Math.max(1, terms.wage));
  mail(W, `${p.name} renews`, `New deal: ${fmtMoney(terms.wage)} a year until the end of ${p.contractEnd}.`, 'news');
  return { ok: true, likelihood: l, msg: `${p.name} signs a new contract.` };
}

// ---------------- Scouting ----------------
export const SCOUT_COST = 1000;
export const scoutDays = t => Math.max(7, 15 - t.facilities.analytics - Math.floor((t.staff.analyst ? coachAttr(t.staff.analyst, 'analytics') : 0) / 7));
export function scout(W, pid) {
  const u = userTeam(W);
  if (W.scouting[pid]) return 'Already scouted or in progress.';
  if (u.cash < SCOUT_COST) return 'Not enough cash.';
  money(W, u, -SCOUT_COST, 'scouting');
  W.scouting[pid] = { start: W.day, year: W.year, days: scoutDays(u), done: false };
  // Scouting a player always adds them to the shortlist so the report is easy to follow up.
  W.shortlist ??= [];
  if (!W.shortlist.includes(pid)) W.shortlist.push(pid);
  return null;
}
// What the user knows: exact for own players; otherwise a range that narrows while scouting.
export function knowledge(W, p) {
  const u = userTeam(W), ov = overall(p);
  if (p.teamId === u?.id) return { exact: true, ability: [ov, ov], potential: [p.potential, p.potential], progress: 1 };
  const sc = W.scouting[p.id];
  const prog = sc ? clamp(((W.year - sc.year) * 365 + W.day - sc.start) / sc.days, 0, 1) : 0;
  const wa = Math.round(12 * (1 - prog)), wp = Math.round(18 * (1 - prog));
  const off = (p.nextPid ?? p.id.length) % 3 - 1; // stable small offset so ranges aren't centred on the truth
  return { exact: prog >= 1, ability: [clamp(ov - wa + off, 1, 99), clamp(ov + wa + off, 1, 99)], potential: [clamp(p.potential - wp, 1, 99), clamp(p.potential + wp, 1, 99)], progress: prog, scouting: !!sc && prog < 1 };
}
export function scoutingTick(W) {
  for (const [pid, sc] of Object.entries(W.scouting)) {
    if (sc.done) continue;
    if ((W.year - sc.year) * 365 + W.day - sc.start >= sc.days) {
      sc.done = true; const p = W.players[pid];
      if (p) { ensurePeople(W, p); p.personaKnown = true; }
      if (p) mail(W, `Scouting report: ${p.name}`, `${roleLabel(p.role)}, age ${p.age}. Ability ${overall(p)}. ${p.traits.length ? `Traits: ${p.traits.join(', ')}. ` : ''}Personality: ${p.persona.map(k => PERSONAS[k].split(':')[0]).join(', ')}.`, 'scouting', { pid });
    }
  }
}

// ---------------- Transfers ----------------
export function askingPrice(W, p) {
  const base = smartAskingPrice(W, p, userTeam(W));
  if (!base) return 0;
  return Math.max(5000, Math.round(base * agentFeeFactor(W, p, userTeam(W)) * (1 + clamp(metaFit(W, p), -0.1, 0.25)) / 1000) * 1000);
}
export function offerPreContract(W, pid, terms) {
  const u = userTeam(W), p = W.players[pid];
  if (isCapEmbargoed(u)) return { ok: false, msg: 'Wage cap embargo: the club cannot sign pre-contracts until payroll is compliant.' };
  const intr = playerInterest(W, p, u);
  if (!intr.willing) return { ok: false, refused: true, msg: intr.primaryReason };
  return signPreContract(W, pid, terms, termsLikelihood);
}
// Step 1: the selling club's answer to a fee (optionally with one of your players as part-exchange).
// For players currently out on loan, negotiations and payment go to their parent club (`p.loan.from`).
export function clubResponse(W, pid, { fee, swapPid = null }) {
  const p = W.players[pid], seller = ownerClub(W, p), u = userTeam(W);
  const win = transferWindow(W);
  if (!win.open) return { result: 'reject', msg: `Transfer window is closed (${win.name}). Opens in ${win.nextIn} days.`, attemptsLeft: 0 };
  if (!seller) return { result: 'reject', msg: `${p.name} is a free agent — offer contract terms directly.`, attemptsLeft: 0 };
  if (seller.id === u.id) return { result: 'reject', msg: `${p.name} already belongs to your club${p.loan ? ' (recall from loan instead)' : ''}.`, attemptsLeft: 0 };
  if (p.preContract) return { result: 'reject', msg: `${p.name} has already agreed a pre-contract with ${team(W, p.preContract.to)?.name ?? 'another club'}.`, attemptsLeft: 0 };
  if (isMoveLocked(W, p)) return { result: 'reject', msg: `${p.name} only joined ${seller?.name ?? 'their club'} this window and must stay at least one split before another move.`, attemptsLeft: 0 };
  if (swapPid && W.players[swapPid]?.loan) return { result: 'reject', msg: `${W.players[swapPid].name} is currently out on loan and cannot be included in a swap.`, attemptsLeft: 0 };
  if (swapPid && isMoveLocked(W, W.players[swapPid])) return { result: 'reject', msg: `${W.players[swapPid].name} only joined this window and cannot be included in a swap yet.`, attemptsLeft: 0 };
  const neg = (W.negotiations[pid] ??= { attempts: 3, stage: 'fee' });
  if (neg.attempts <= 0) return { result: 'reject', msg: `${seller.name} have ended talks.`, attemptsLeft: 0 };
  if (!p.loan && seller.players.length + seller.academy.length <= ROSTER_MIN + (swapPid ? -1 : 0) && p.squad === 'first') return { result: 'reject', msg: `${seller.name} won't sell below ${ROSTER_MIN} players.`, attemptsLeft: neg.attempts };
  const swapVal = swapPid ? valueOf(W.players[swapPid]) * 0.8 : 0;
  if (u.cash < 0) return { result: 'reject', msg: 'Transfer embargo: club finances are in the red.', attemptsLeft: neg.attempts };
  if (fee > transferRoom(u)) return { result: 'reject', msg: `Exceeds transfer budget (${fmtMoney(transferRoom(u))} available).`, attemptsLeft: neg.attempts };
  const ask = askingPrice(W, p), ratio = sellerAcceptRatio(W, seller, u, p);
  let floor = Math.round(ask * ratio / 1000) * 1000;
  const total = fee + swapVal;
  neg.attempts--;
  // Rival AI bidding war on high-profile targets
  const war = total >= floor && !neg.war ? checkBiddingWar(W, p, fee, u) : null;
  if (war) {
    neg.war = war.bid;
    return { result: 'counter', counter: Math.max(0, war.bid - swapVal), msg: `Bidding war! ${war.team.name} bid ${fmtMoney(war.bid)} for ${p.name}. Match or beat it to win talks.`, attemptsLeft: neg.attempts };
  }
  if (neg.war) floor = Math.max(floor, neg.war);
  if (total >= floor) { neg.stage = 'terms'; neg.fee = fee; neg.swapPid = swapPid; return { result: 'accept', msg: `${seller.name} accept. Now agree terms with ${p.name}.`, attemptsLeft: neg.attempts }; }
  if (total >= ask * 0.68) return { result: 'counter', counter: Math.max(0, floor - swapVal), msg: `${seller.name} want at least ${fmtMoney((floor - swapVal))}${swapPid ? ' plus the player' : ''}.`, attemptsLeft: neg.attempts };
  return { result: 'reject', msg: `${seller.name} reject the offer outright.`, attemptsLeft: neg.attempts };
}
// Step 2: player terms; completes the transfer when accepted.
export function offerTerms(W, pid, terms) {
  const p = W.players[pid], u = userTeam(W), neg = W.negotiations[pid], seller = ownerClub(W, p), free = !seller;
  if (isCapEmbargoed(u)) return { ok: false, msg: 'Wage cap embargo: the club cannot sign players until payroll is compliant.' };
  if (seller?.id === u.id) return { ok: false, msg: `${p.name} already belongs to your club.` };
  if (p.preContract) return { ok: false, msg: `${p.name} has already agreed a pre-contract with ${team(W, p.preContract.to)?.name ?? 'another club'}.` };
  if (isMoveLocked(W, p)) return { ok: false, msg: `${p.name} must stay at least one split at their current club before another move.` };
  const intr = playerInterest(W, p, u);
  if (!intr.willing) return { ok: false, likelihood: 0, refused: true, msg: intr.primaryReason };
  if (!free && neg?.stage !== 'terms') return { ok: false, msg: 'Agree a fee with the club first.' };
  if (!free && neg.swapPid && W.players[neg.swapPid]?.loan) return { ok: false, msg: 'Loaned players cannot be included in a part-exchange.' };
  if (u.players.length + u.academy.length >= FIRST_TEAM_MAX + ACADEMY_MAX) return { ok: false, msg: 'Your squad is full (20).' };
  const out = !free && neg.swapPid ? W.players[neg.swapPid].wage : 0;
  const wBud = effectiveWageBudget(u);
  const fee = free ? 0 : neg.fee;
  const upfront = fee + (terms.bonus ?? 0);
  // Transfer embargo blocks paid fees/bonuses, NOT $0 free-agent signings.
  const emergencyFree = free && upfront === 0 && terms.wage <= 25000 && u.players.length <= ROSTER_MIN;
  if (!emergencyFree && payroll(W, u) - out + terms.wage > wBud) return { ok: false, msg: `That wage breaks the wage budget (${fmtMoney(Math.max(0, wBud - payroll(W, u)))} room).` };
  if (emergencyFree && payroll(W, u) - out + terms.wage > wageCap(u)) return { ok: false, msg: 'That wage would break the league wage cap.' };
  if (upfront > 0 && upfront > u.cash) return { ok: false, msg: 'Not enough cash for the fee and bonus.' };
  if (fee > 0 && fee > transferRoom(u)) return { ok: false, msg: `Exceeds transfer budget (${fmtMoney(transferRoom(u))} available).` };
  const l = termsLikelihood(W, p, u, terms);
  if (l < 0.5) { recordAgentDeal(W, u, p.agentId, false); return { ok: false, likelihood: l, msg: `${p.name} wants a better offer.` }; }
  const host = p.loan ? team(W, p.teamId) : null;
  if (!free) {
    money(W, u, -fee, 'transfers'); money(W, seller, fee, 'transfers');
    recordTransferSpend(u, fee); recordTransferSale(seller, fee);
    if (neg.swapPid) { const sw = W.players[neg.swapPid]; removeFromClub(W, sw); join(W, seller, sw, { wage: sw.wage, years: Math.max(1, sw.contractEnd - W.year + 1) }); recordTransfer(W, sw, u.id, seller.id, 0, 'swap'); autoStarters(W, seller); }
    removeFromClub(W, p);
  }
  money(W, u, -(terms.bonus ?? 0), 'bonuses');
  join(W, u, p, { wage: terms.wage, years: terms.years }); addPromises(W, p, terms.promises);
  recordTransfer(W, p, seller?.id ?? null, u.id, fee, free ? 'free' : 'transfer');
  recordAgentDeal(W, u, p.agentId, true, (terms.bonus ?? 0) / Math.max(1, terms.wage));
  delete W.negotiations[pid];
  W.shortlist = W.shortlist.filter(id => id !== pid);
  newsTransfer(W, p, seller, u, fee);
  const loanNote = host && host.id !== seller.id ? ` (loan at ${host.name} ended)` : '';
  mail(W, `${p.name} signs`, `${free ? 'Free transfer' : `Fee ${fmtMoney(fee)} from ${seller.name}${loanNote}`}. ${fmtMoney(terms.wage)} a year until the end of ${p.contractEnd}.`, 'news');
  return { ok: true, likelihood: l, msg: `${p.name} joins the club.` };
}
export function toggleShortlist(W, pid) { W.shortlist = W.shortlist.includes(pid) ? W.shortlist.filter(id => id !== pid) : [...W.shortlist, pid]; }

// AI clubs bid for the user's players. Hybrid policy: listed > unsettled > happy-unlisted,
// with a fairness floor so insulting bids are never created. Offers expire after 14 days.
export function fairnessFloor(W, p) { return Math.round(marketValue(W, p) * 0.75 / 1000) * 1000; }

/** Weekly chance a club bids for `p`. `hasMajor` gates the happy-unlisted case. */
export function inboundOfferChance(W, p, hasMajor = false) {
  const u = userTeam(W);
  const unsettled = !p.listed && (
    p.contractEnd <= W.year || p.wantsOut || (p.morale ?? 60) < 50 ||
    (u && !u.starters.includes(p.id) && overall(p) > 60)
  );
  const rate = p.listed ? 0.35 : unsettled ? 0.12 : hasMajor ? 0.03 : 0;
  return rate * (p.notForSale ? 0.35 : 1);
}

export function aiBids(W, chance = 0.25, rng = Math.random) {
  const u = userTeam(W);
  if (!u) return;
  const protectedIds = protectedIdsOf(W, u);
  for (const p of allPlayers(W, u)) {
    if (isMoveLocked(W, p)) continue;
    if (W.offers.some(o => o.pid === p.id && o.status === 'open')) continue;
    const protectedP = protectedIds.includes(p.id);
    const minValue = valueOf(p) * (protectedP ? 1.35 : 1);
    const interested = interestedClubs(W, p, 8).filter(x =>
      x.level !== 'Bid' && x.team.id !== u.id && x.team.cash > minValue && capRoom(W, x.team) > p.wage && x.team.players.length < FIRST_TEAM_MAX
    );
    const hasMajor = interested.some(x => x.level === 'Major');
    const want = inboundOfferChance(W, p, hasMajor) * chance * 4 * (overall(p) > 55 ? 1 : 0.4);
    if (rng() > want) continue;
    // Weight Major-interest clubs 3x over Minor-interest clubs so profile interest drives real bids.
    const weighted = [];
    for (const x of interested) {
      const w = x.level === 'Major' ? 3 : 1;
      for (let i = 0; i < w; i++) weighted.push(x.team);
    }
    const buyer = weighted.length
      ? weighted[Math.floor(rng() * weighted.length)]
      : (p.listed ? (() => {
          const fallback = W.teams.filter(t => t.id !== u.id && t.tier <= u.tier && t.cash > minValue && capRoom(W, t) > p.wage && t.players.length < FIRST_TEAM_MAX);
          return fallback.length ? fallback[Math.floor(rng() * fallback.length)] : null;
        })() : null);
    if (!buyer) continue;
    const lo = p.listed ? 0.8 : 1, hi = p.listed ? 1.1 : 1.35;
    const premium = protectedP ? 1.35 : 1; // protected players only leave for a premium offer
    const fee = Math.round(valueOf(p) * (lo + rng() * (hi - lo)) * premium / 1000) * 1000;
    if (fee < fairnessFloor(W, p)) continue; // never an insulting lowball
    const o = {
      id: `o${W.nextMsg}`, pid: p.id, from: buyer.id, fee,
      wage: Math.round(p.wage * (1.1 + rng() * 0.4) / 500) * 500,
      contractEnd: W.year + 1 + Math.floor(rng() * 3),
      expires: W.day + 14, year: W.year, status: 'open',
      fromPlan: clubPlan(W, buyer).direction,
    };
    W.offers.push(o);
    mail(W, `${buyer.name} want ${p.name}`, `${buyer.name} (${o.fromPlan}) offer ${fmtMoney(fee)} against a ${fmtMoney(marketValue(W, p))} market value. ${p.name} would earn ${fmtMoney(o.wage)} a year there. The offer expires in 14 days.`, 'offer', { offer: o.id });
  }
}
export function acceptOffer(W, oid) {
  const o = W.offers.find(x => x.id === oid), p = W.players[o.pid], u = userTeam(W), buyer = team(W, o.from);
  if (o.status !== 'open') return 'This offer is no longer open.';
  if (isMoveLocked(W, p)) return `${p.name} joined this window and cannot be sold until the next transfer window.`;
  const soldRole = p.role;
  money(W, u, o.fee, 'transfers'); money(W, buyer, -o.fee, 'transfers');
  recordTransferSale(u, o.fee); recordTransferSpend(buyer, o.fee);
  removeFromClub(W, p); join(W, buyer, p, { wage: o.wage, years: o.contractEnd - W.year + 1 }); autoStarters(W, buyer);
  recordTransfer(W, p, u.id, buyer.id, o.fee, 'transfer');
  newsTransfer(W, p, u, buyer, o.fee);
  o.status = 'accepted';
  const fillNotes = ensureMinRoster(W, u, soldRole);
  if (fillNotes.length) {
    mail(W, `Roster fill after selling ${p.name}`, `${fillNotes.join('; ')} so ${u.name} stays at 5 first-team players.`, 'squad');
  }
  return null;
}
export function rejectOffer(W, oid) { const o = W.offers.find(x => x.id === oid); if (o) o.status = 'rejected'; }
export function expireOffers(W) {
  for (const o of W.offers) if (o.status === 'open' && (o.year < W.year || W.day >= o.expires)) {
    o.status = 'expired';
    if (o.kind === 'sponsor') { mail(W, `Sponsor offer expired: ${o.name}`, 'The offer lapsed without an answer.', 'board', { offer: o.id }); continue; }
    const p = W.players[o.pid];
    mail(W, `Offer expired: ${p?.name}`, `${team(W, o.from).name}'s bid lapsed. ${p?.listed ? 'The player stays transfer-listed.' : 'Transfer-list the player to attract new bids.'}`, 'offer', { offer: o.id });
  }
  W.offers = W.offers.filter(o => o.status === 'open' || (W.year === o.year && W.day - o.expires < 30));
}

// ---------------- Staff, facilities, sponsors ----------------
export function buyoutOf(W, c) {
  if (!c) return 0;
  const yrsLeft = Math.max(1, (c.contractEnd ?? W.year) - W.year + 1);
  return Math.max(10000, Math.round((c.wage ?? 50000) * yrsLeft * 0.75 / 1000) * 1000);
}

export function staffMarket(W, role = null) {
  W.coaches ??= {};
  if (!W.staffPool || W.staffPool.day !== Math.floor(W.day / 7)) {
    W.staffPool = { day: Math.floor(W.day / 7), list: Array.from({ length: 6 }, () => makeStaff(W, randInt(25, 95))) };
  }
  const seen = new Set();
  const out = [];
  const add = c => {
    if (!c || c.retired || c.teamId || seen.has(c.id)) return;
    ensureCoach(c, W.year);
    seen.add(c.id);
    out.push(c);
  };
  for (const c of Object.values(W.coaches)) add(c);
  for (const c of (W.formerPlayerCoaches ?? [])) if ((W.year - (c.joinedYear ?? W.year)) <= 2) add(c);
  for (const c of (W.staffPool.list ?? [])) add(c);
  const keyRole = c => role ?? c.preferredRole ?? 'head';
  out.sort((a, b) => roleRating(b, keyRole(b)) - roleRating(a, keyRole(a)) || (b.reputation ?? 0) - (a.reputation ?? 0));
  return out;
}

export function employedCoaches(W, role = null) {
  W.coaches ??= {};
  // Ensure every club's staff is registered in W.coaches.
  for (const t of W.teams ?? []) {
    for (const [r, c] of Object.entries(t.staff ?? {})) {
      if (!c) continue;
      ensureCoach(c, W.year);
      c.teamId = t.id;
      c.role = r;
      W.coaches[c.id] = c;
    }
  }
  const out = [];
  for (const c of Object.values(W.coaches)) {
    if (!c || c.retired || !c.teamId || c.teamId === W.userTeamId) continue;
    ensureCoach(c, W.year);
    const club = team(W, c.teamId);
    const fitRating = roleRating(c, role ?? c.role ?? 'head');
    out.push({
      ...c,
      clubName: club?.name ?? c.teamId,
      clubRep: club?.rep ?? 50,
      buyout: buyoutOf(W, c),
      fitRating,
    });
  }
  out.sort((a, b) => b.fitRating - a.fitRating || (b.reputation ?? 0) - (a.reputation ?? 0));
  return out;
}

export function poachWillingness(W, c, u, role) {
  const curClub = c?.teamId ? team(W, c.teamId) : null;
  const isPromotion = c.role !== 'head' && role === 'head';
  const repDiff = (u?.rep ?? 50) - (curClub?.rep ?? 50);
  if (isPromotion) {
    if (repDiff >= -18) return { willing: true, reason: `${c.name} is eager to step up to Head Coach.` };
    return { willing: false, reason: `${c.name} prefers to stay at ${curClub?.name ?? 'their club'} rather than drop too far in reputation.` };
  }
  if (repDiff >= -5) return { willing: true, reason: `${c.name} is open to joining ${u.name}.` };
  return { willing: false, reason: `${c.name} won't leave ${curClub?.name ?? 'their club'} for a lower-reputation lateral move.` };
}

export function hireStaff(W, role, cid, { years = 2 } = {}) {
  const u = userTeam(W);
  const c = staffMarket(W, role).find(x => x.id === cid) ?? (W.coaches?.[cid] && !W.coaches[cid].teamId && !W.coaches[cid].retired ? W.coaches[cid] : null);
  if (!c) return 'Candidate not found.';
  if (u.cash < c.wage / 4) return 'Not enough cash.';
  const prev = u.staff[role];
  if (prev && prev.id !== c.id) {
    ensureCoach(prev, W.year);
    recordCoachSpell(prev, u, prev.since ?? W.year, W.year, 'replaced');
    prev.teamId = null;
    prev.role = null;
    (W.coaches ??= {})[prev.id] = prev;
  }
  ensureCoach(c, W.year);
  c.teamId = u.id;
  c.role = role;
  c.contractEnd = W.year + years - 1;
  c.since = W.year;
  c.rating = roleRating(c, role);
  c._ratingRef = c.rating;
  (W.coaches ??= {})[c.id] = c;
  u.staff[role] = c;
  if (role === 'head') u.coachSince = W.year * 400 + W.day;
  if (W.staffPool?.list) W.staffPool.list = W.staffPool.list.filter(x => x.id !== cid);
  if (W.formerPlayerCoaches) W.formerPlayerCoaches = W.formerPlayerCoaches.filter(x => x.id !== cid);
  mail(W, `${c.name} joins as ${STAFF_ROLES[role]}`, `Rating ${c.rating}/20, ${fmtMoney(c.wage)} a year until ${c.contractEnd}.`, 'news');
  return null;
}

export function poachCoach(W, role, cid, { years = 2 } = {}) {
  const u = userTeam(W);
  const c = W.coaches?.[cid];
  if (!u || !c || c.retired || !c.teamId || c.teamId === u.id) return { ok: false, msg: 'Coach is not available to poach.' };
  ensureCoach(c, W.year);
  const check = poachWillingness(W, c, u, role);
  if (!check.willing) return { ok: false, msg: check.reason };
  const fee = buyoutOf(W, c);
  if (u.cash < fee) return { ok: false, msg: `Not enough cash for ${fmtMoney(fee)} buyout.` };
  const oldClub = team(W, c.teamId);
  const oldRole = c.role;
  money(W, u, -fee, 'staff');
  if (oldClub) money(W, oldClub, fee, 'staff');
  if (oldClub) {
    recordCoachSpell(c, oldClub, c.since ?? W.year, W.year, 'poached');
    if (oldRole && oldClub.staff[oldRole]?.id === c.id) oldClub.staff[oldRole] = null;
  }
  const prev = u.staff[role];
  if (prev && prev.id !== c.id) {
    ensureCoach(prev, W.year);
    recordCoachSpell(prev, u, prev.since ?? W.year, W.year, 'replaced');
    prev.teamId = null;
    prev.role = null;
    W.coaches[prev.id] = prev;
  }
  c.teamId = u.id;
  c.role = role;
  c.contractEnd = W.year + years - 1;
  c.since = W.year;
  c.rating = roleRating(c, role);
  c._ratingRef = c.rating;
  u.staff[role] = c;
  if (role === 'head') u.coachSince = W.year * 400 + W.day;
  if (oldClub && oldRole === 'head') replaceCoach(W, oldClub, 'poached', c);
  mail(W, `Poached ${c.name} as ${STAFF_ROLES[role]}`, `Paid ${fmtMoney(fee)} buyout to ${oldClub?.name ?? 'their former club'}. Signed until ${c.contractEnd}.`, 'news');
  return { ok: true, fee, msg: `${c.name} joins as ${STAFF_ROLES[role]} (${fmtMoney(fee)} buyout).` };
}

export function renewCoach(W, role, years = 2) {
  const u = userTeam(W), c = u?.staff?.[role];
  if (!c) return { ok: false, msg: `No ${STAFF_ROLES[role]?.toLowerCase() ?? role} to renew.` };
  ensureCoach(c, W.year);
  c.contractEnd = Math.max(W.year, c.contractEnd ?? W.year) + years;
  mail(W, `${c.name} renews`, `${STAFF_ROLES[role]} ${c.name} extended until the end of ${c.contractEnd}.`, 'news');
  return { ok: true, contractEnd: c.contractEnd, msg: `${c.name} extended until ${c.contractEnd}.` };
}

export function fireStaff(W, role) {
  const u = userTeam(W), c = u?.staff?.[role];
  if (!c) return;
  ensureCoach(c, W.year);
  recordCoachSpell(c, u, c.since ?? W.year, W.year, 'released');
  c.teamId = null;
  c.role = null;
  (W.coaches ??= {})[c.id] = c;
  u.staff[role] = null;
}
export function upgradeFacility(W, key) {
  const u = userTeam(W), lvl = u.facilities[key];
  if (u.build) return 'One build at a time.';
  if (lvl >= 5) return 'Already at the top level.';
  const cost = FACILITIES[key].cost(lvl + 1);
  if (u.cash < cost) return 'Not enough cash.';
  money(W, u, -cost, 'facilities');
  u.build = { key, done: W.day + FACILITIES[key].days(lvl + 1), year: W.year };
  return null;
}
function buildTick(W, t) {
  if (t.build && (t.build.year < W.year || W.day >= t.build.done)) {
    t.facilities[t.build.key]++;
    if (t.id === W.userTeamId) mail(W, `${FACILITIES[t.build.key].name} upgraded`, `Now level ${t.facilities[t.build.key]}: ${FACILITIES[t.build.key].effect.toLowerCase()}.`, 'board');
    t.build = null;
  }
}
export function sponsorOffer(W) {
  const u = userTeam(W);
  if (!u || u.sponsors.length >= 3 || W.offers.some(o => o.kind === 'sponsor' && o.status === 'open')) return;
  const o = buildSponsorPackage(W, u);
  W.offers.push(o);
  mail(W, `Sponsor package: ${o.name}`, `${fmtMoney(o.upfront)} upfront + $${(o.weekly / 1000).toFixed(1)}k/wk until ${o.until}, plus ${fmtMoney(o.bonus)} top-4 bonus (${o.eventsLeft} engagement events). Answer within 7 days.`, 'board', { offer: o.id });
}
export function acceptSponsor(W, oid) {
  const o = W.offers.find(x => x.id === oid), u = userTeam(W);
  if (!o || o.status !== 'open') return 'This offer is no longer open.';
  if (o.upfront) money(W, u, o.upfront, 'sponsors');
  u.sponsors.push({ name: o.name, upfront: o.upfront ?? 0, weekly: o.weekly, until: o.until, bonus: o.bonus, eventsLeft: o.eventsLeft ?? 2 });
  o.status = 'accepted';
  return null;
}
export function answerSponsorEvent(W, eventId, choiceId) {
  return resolveSponsorEvent(W, eventId, choiceId, money);
}

// ---------------- Weekly / daily ticks ----------------
export function weekly(W) {
  ensureTransferState(W);
  weeklyFinance(W, money);
  for (const t of W.teams) buildTick(W, t);
  const ctxByTeam = new Map();
  const day = absDay(W);
  for (const pid in W.players) {
    const p = W.players[pid];
    if (!p || p.retired) continue;
    if (p.teamId) {
      let ctx = ctxByTeam.get(p.teamId);
      if (!ctx) { ctx = devTeamCtx(W, team(W, p.teamId)); ctxByTeam.set(p.teamId, ctx); }
      develop(W, p, ctx);
    } else {
      weeklyMastery(p, day); // teamless (amateurs/free agents) skip develop() but still decay
    }
  }
  for (const t of W.teams) if (t.id !== W.userTeamId) autoStarters(W, t);
  const u = userTeam(W);
  if (u) {
    initFinance(W, u);
    if (u.cash < 0 && u.crisis.redWeeks === 1) mail(W, 'Finances in the red', `Cash is ${fmtMoney(u.cash)}. Transfers are embargoed until finances recover.`, 'board');
    aiBids(W);
    agentHeadsUpWeekly(W);
    if (Math.random() < 0.14) sponsorOffer(W);
  }
  runTransferAI(W, { money, join, removeFromClub, autoStarters, aiMarket });
  peopleWeekly(W);
  evolvePersonalitiesWeekly(W);
  moraleWeekly(W);
  patchWeekly(W);
  devLabWeekly(W);
  aiMentorshipWeekly(W);
  sponsorEventsWeekly(W);
  fansWeekly(W);
  aiBookScrimsWeekly(W);
  autoBookUserScrims(W);
  healthWeekly(W);
  weeklyDigest(W);
  newsWeekly(W);
}

// ---------------- AI market ----------------
export function aiMarket(W, offseason) {
  // Higher-tier & higher-rep clubs get first crack at top free agents.
  const ordered = W.teams.slice().sort((a, b) => a.tier - b.tier || b.rep - a.rep);
  for (const t of ordered) {
    if (t.id === W.userTeamId) continue;
    if (offseason) { // release weak bench players
      const avg = t.starters.length ? t.starters.reduce((n, id) => n + overall(W.players[id]), 0) / 5 : 50;
      for (const p of teamPlayers(W, t)) if (!t.starters.includes(p.id) && !isMoveLocked(W, p) && overall(p) < avg - 15 && t.players.length > ROSTER_MIN + 1) { recordTransfer(W, p, t.id, null, 0, 'release', 0); removeFromClub(W, p); W.freeAgents.push(p.id); }
      // Over the wage budget/cap (e.g. after relegation): shed the priciest non-starters, academy first.
      for (const p of allPlayers(W, t).filter(x => !t.starters.includes(x.id) && !isMoveLocked(W, x)).sort((a, b) => (a.squad === 'academy' ? -1 : 0) - (b.squad === 'academy' ? -1 : 0) || b.wage - a.wage)) {
        if (capRoom(W, t) >= 0) break;
        if (p.squad === 'first' && t.players.length <= ROSTER_MIN) continue;
        recordTransfer(W, p, t.id, null, 0, 'release', 0); removeFromClub(W, p); W.freeAgents.push(p.id);
      }
    }
    // Academy: top-league clubs keep a few prospects.
    if (offseason && t.tier === 0) {
      while (t.academy.length < 4) {
        const prospect = W.freeAgents.map(id => W.players[id]).filter(p => !p.retired && !isMoveLocked(W, p) && p.age <= 19).sort((a, b) => b.potential - a.potential)[0];
        if (!prospect) break;
        join(W, t, prospect, { wage: Math.min(wageFor(prospect), 15000), years: 2, squad: 'academy' });
        recordTransfer(W, prospect, null, t.id, 0, 'free');
      }
      // Promote the best academy prospect if they beat the weakest bench player.
      const best = academyPlayers(W, t).sort((a, b) => overall(b) - overall(a))[0];
      if (best && t.players.length < FIRST_TEAM_MAX && overall(best) > 55) { t.academy = t.academy.filter(id => id !== best.id); t.players.push(best.id); best.squad = 'first'; }
    }
    autoStarters(W, t);
  }
}

// ---------------- Off-season: aging, retirement, contracts, newgens ----------------
export function offseasonPlayers(W) {
  returnExpiredLoans(W);
  resolvePreContracts(W, join, removeFromClub, money);
  const u = userTeam(W);
  const retired = [], left = [];
  for (const p of Object.values(W.players)) {
    if (p.retired) continue;
    p.age++;
    const ov = overall(p);
    const retire = p.age >= 36 || (p.age >= 30 && Math.random() < (p.age - 29) * 0.18) || (!p.teamId && !p.amateur && p.age > 25 && ov < 38);
    if (retire) { if (p.teamId === u?.id) retired.push(p.name); retirePlayer(W, p); continue; }
    if (p.teamId && p.contractEnd < W.year + 1) {
      const t = team(W, p.teamId);
      if (t.id === W.userTeamId) { left.push(p.name); recordTransfer(W, p, t.id, null, 0, 'expired', 0); removeFromClub(W, p); W.freeAgents.push(p.id); }
      else {
        const dec = renewDecision(W, t, p);
        if (dec.renew) { p.contractEnd = W.year + dec.terms.years; p.wage = dec.terms.wage; }
        else { recordTransfer(W, p, t.id, null, 0, 'expired', 0); removeFromClub(W, p); W.freeAgents.push(p.id); }
      }
    }
  }
  // Newgens: 8 per role per region (200/yr), aged 15-19.
  const newgens = [];
  for (const region of REGIONS) for (const role of ROLES) for (let i = 0; i < 8; i++) {
    const p = makePlayer(W, rand(24, 44) * REGION_INFO[region].talent, role, randInt(15, 19), region);
    p.potential = Math.round(clamp(p.potential + rand(0, 10), overall(p), 97)); p.rookieYear = W.year + 1;
    W.freeAgents.push(p.id); newgens.push(p.id);
  }
  // Free-agent pool stays bounded.
  W.freeAgents = W.freeAgents.filter(id => W.players[id] && !W.players[id].retired);
  if (W.freeAgents.length > 520) {
    const drop = W.freeAgents.map(id => W.players[id]).sort((a, b) => (overall(a) + a.potential / 2) - (overall(b) + b.potential / 2)).slice(0, W.freeAgents.length - 520);
    for (const p of drop) { retirePlayer(W, p); }
  }
  for (const t of W.teams) for (const p of allPlayers(W, t)) p.focus = null;
  return { retired, left, newgens };
}
export function retirePlayer(W, p) {
  const formerTeamId = p.teamId;
  removeFromClub(W, p);
  removeAgentClient(W, p);
  W.freeAgents = W.freeAgents.filter(id => id !== p.id);
  p.retired = true;
  snapshotOnRetire(W, p, formerTeamId);
  maybeReturnAsCoach(W, p, formerTeamId);
  // Keep retired players only while someone may look them up (history); drop heavy fields.
  p.history = p.history.slice(0, 5); p.prof = {}; p.champStats = {};
}

// ---------------- Board ----------------
export function boardTarget(W, t = userTeam(W)) {
  const league = W.teams.filter(x => x.region === t.region && x.tier === t.tier);
  const rank = league.sort((a, b) => b.rep - a.rep).findIndex(x => x.id === t.id) + 1;
  const [text, place] = isV2(W) ? (t.tier > 0 ? (rank <= 2 ? ['win promotion', 1] : rank <= 8 || t.tier === 2 ? ['make the playoffs', 8] : ['avoid relegation', league.length - 2])
    : rank === 1 ? ['win a domestic split', 1] : rank <= 3 ? ['reach a domestic final', 2] : rank <= 8 ? ['make the playoffs', 8] : ['avoid relegation', league.length - 2])
    : t.tier > 0 ? (rank <= 2 ? ['win promotion', 1] : ['finish in the top half', Math.ceil(league.length / 2)])
    : rank === 1 ? ['win a domestic split', 1] : rank <= 3 ? ['reach a domestic final', 2] : rank <= 6 ? ['make the playoffs', 6] : ['avoid relegation', league.length - 2];
  t.target = text; t.targetPlace = place;
}
export { fmtDate };
