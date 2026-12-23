// Player health & esports life events: wrist RSI, burnout, visa delays, mental-health breaks,
// and streaming/sponsor obligations. Additive on p.health; no breaking save changes.
import { clamp, overall } from './data.js';
import { team, teamPlayers, allPlayers, autoStarters, mail, randInt } from './world.js';
import { coachInjuryMult, coachMentalMult } from './coach.js';
import { absDay } from './mastery.js';

export const HEALTH_EVENTS = {
  wrist_strain: {
    id: 'wrist_strain',
    label: 'Wrist RSI',
    short: 'Wrist RSI',
    kind: 'injury',
    unavailable: true,
    days: [10, 21],
    note: 'Overuse strain from heavy scrim/mechanics load. Needs medical rest.',
  },
  burnout: {
    id: 'burnout',
    label: 'Burnout',
    short: 'Burnout',
    kind: 'burnout',
    unavailable: true,
    days: [7, 14],
    note: 'Sustained exhaustion. Stepped away from stage play to recover.',
  },
  visa_delay: {
    id: 'visa_delay',
    label: 'Visa Delay',
    short: 'Visa delay',
    kind: 'visa',
    unavailable: true,
    days: [7, 14],
    note: 'Import paperwork stalled. Temporarily unavailable for stage matches.',
  },
  mental_break: {
    id: 'mental_break',
    label: 'Mental-Health Break',
    short: 'Mental break',
    kind: 'mental',
    unavailable: true,
    days: [10, 14],
    note: 'Taking a short break away from competitive pressure.',
  },
  mental_strain: {
    id: 'mental_strain',
    label: 'Playing Through Stress',
    short: 'Stressed',
    kind: 'mental',
    unavailable: false,
    attrPenalty: -0.04,
    days: [14, 14],
    note: 'Staying on the roster despite low morale; slight match performance dip.',
  },
};

export const isUnavailable = p => !!(p?.health?.unavailable && (p.health.daysLeft ?? 0) > 0);
export const healthAttrPenalty = p => (p?.health && (p.health.daysLeft ?? 0) > 0 ? (p.health.attrPenalty ?? 0) : 0);

/** Short human-readable badge string for UI (or null if healthy). */
export function healthBadge(p) {
  if (!p?.health || (p.health.daysLeft ?? 0) <= 0) return null;
  const h = p.health;
  return {
    text: `${h.unavailable ? 'OUT · ' : ''}${h.short ?? h.label} (${h.daysLeft}d)`,
    unavailable: !!h.unavailable,
    kind: h.kind,
    note: h.note ?? '',
    daysLeft: h.daysLeft,
  };
}

/**
 * Count scrim games played by team `t` in the last 7 days from `W.scrims?.history`.
 */
function recentScrimGames(W, t) {
  const hist = W?.scrims?.history;
  if (!Array.isArray(hist) || !t) return 0;
  const now = absDay(W);
  let games = 0;
  for (const b of hist) {
    if (!b || (b.teamA !== t.id && b.teamB !== t.id)) continue;
    const bDay = (b.year != null && b.day != null) ? (b.year * 400 + b.day) : now;
    if (now - bDay >= 0 && now - bDay <= 7) {
      const n = typeof b.games === 'number'
        ? b.games
        : Array.isArray(b.games)
          ? b.games.length
          : Array.isArray(b.results)
            ? b.results.length
            : 0;
      games += n;
    }
  }
  return games;
}

/** Per-player off-day SoloQ volume target (with policy fallback). */
function playerSoloqVolume(W, p, isUser) {
  if (typeof p?.soloqPlan?.offDay === 'number') return p.soloqPlan.offDay;
  if (isUser) {
    if (W?.soloq?.policy === 'grind') return 6;
    if (W?.soloq?.policy === 'light') return 2;
  }
  return 4;
}

/** Compute weekly injury/burnout chance for a single player (pure helper shared by healthWeekly & squadRiskSummary). */
function playerRisk(W, t, p, scrimGames, injMult, mentMult, isUser) {
  const cond = p.condition ?? 100;
  const morale = p.morale ?? 60;
  const profFactor = 1.15 - (p.professionalism ?? 10) / 40;
  const sqVol = playerSoloqVolume(W, p, isUser);
  const soloqMult = clamp(0.75 + Math.max(0, sqVol - 2) * 0.15, 0.75, 1.65);
  const scrimLoad = Math.max(0, scrimGames - 6) * 0.004;
  const labActive = !!(p.devLab && !p.devLab.paused);

  const wristChance = (cond < 62
    ? (0.015 + scrimLoad + (62 - cond) * 0.0012) * profFactor
    : (0.002 + scrimLoad * 0.25) * profFactor) * soloqMult * injMult;

  const burnoutChance = cond < 52
    ? (0.03 + (52 - cond) * 0.0025 + (labActive ? 0.03 : 0) + scrimLoad * 0.5) * profFactor * injMult
    : 0;

  const mentalChance = morale < 36 ? 0.09 * mentMult : 0;

  return {
    wristChance,
    burnoutChance,
    mentalChance,
    totalInj: clamp(wristChance + burnoutChance, 0, 1),
  };
}

/** Pure summary of current squad injury/burnout & mental risk for UI (Tab 1 Workload & Fatigue card). */
export function squadRiskSummary(W, t) {
  if (!t) return { injuryPct: 0, injuryBand: 'Low', mentalBand: 'Low' };
  const isUser = t.id === W.userTeamId;
  const roster = teamPlayers(W, t).filter(p => !p.retired);
  if (!roster.length) return { injuryPct: 0, injuryBand: 'Low', mentalBand: 'Low' };
  const scrimGames = recentScrimGames(W, t);
  const injMult = coachInjuryMult(t);
  const mentMult = coachMentalMult(t);

  let noInjProb = 1;
  let noMentProb = 1;
  for (const p of roster) {
    if (p.health) continue;
    const r = playerRisk(W, t, p, scrimGames, injMult, mentMult, isUser);
    noInjProb *= (1 - r.totalInj);
    noMentProb *= (1 - r.mentalChance);
  }
  const injuryPct = Math.round(clamp((1 - noInjProb) * 100, 0, 99));
  const mentalPct = Math.round(clamp((1 - noMentProb) * 100, 0, 99));
  const injuryBand = injuryPct >= 25 ? 'High' : injuryPct >= 10 ? 'Moderate' : 'Low';
  const mentalBand = mentalPct >= 20 ? 'High' : mentalPct >= 8 ? 'Moderate' : 'Low';
  return { injuryPct, injuryBand, mentalBand };
}

/**
 * Put a player onto a health/life-event status.
 * If they become unavailable:
 * - Pause any active mentorship enrollment on them (do NOT delete it!).
 * - Pause any clubmate mentorship where this player is the mentor.
 * - Automatically adjust starting lineup if they are currently starting.
 */
export function applyHealthStatus(W, p, eventId, daysOverride = null) {
  const def = HEALTH_EVENTS[eventId];
  if (!p || !def) return null;
  const days = daysOverride ?? randInt(def.days[0], def.days[1]);
  p.health = {
    id: def.id,
    label: def.label,
    short: def.short,
    kind: def.kind,
    unavailable: !!def.unavailable,
    attrPenalty: def.attrPenalty ?? 0,
    daysLeft: days,
    totalDays: days,
    note: def.note,
  };

  const t = p.teamId ? team(W, p.teamId) : null;
  if (def.unavailable) {
    if (p.devLab) p.devLab.paused = true;
    if (t) {
      for (const mate of allPlayers(W, t)) {
        if (mate.devLab?.mentorId === p.id) mate.devLab.paused = true;
      }
      if (t.starters.includes(p.id)) autoStarters(W, t);
    }
  }
  return p.health;
}

/** Daily tick: decrement health timers, heal resting players, resume paused mentorships, notify user upon return. */
export function healthDaily(W) {
  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired || !p.health) continue;
    p.health.daysLeft = (p.health.daysLeft ?? 1) - 1;
    if (p.health.unavailable) {
      p.condition = clamp((p.condition ?? 80) + 6, 20, 100);
    }
    if (p.health.daysLeft <= 0) {
      const prev = p.health;
      delete p.health;
      if (prev.id === 'burnout') {
        p.condition = Math.max(p.condition ?? 80, 88);
        p.morale = clamp((p.morale ?? 60) + 6, 20, 100);
      } else if (prev.id === 'mental_break') {
        p.condition = Math.max(p.condition ?? 80, 85);
        p.morale = clamp((p.morale ?? 60) + 18, 20, 100);
      }

      // Resume paused mentorship on this player (if mentor is also healthy).
      if (p.devLab?.paused) {
        const mentor = p.devLab.mentorId ? W.players?.[p.devLab.mentorId] : null;
        if (!mentor || !isUnavailable(mentor)) p.devLab.paused = false;
      }
      // Resume any mentee whose mentor just recovered (if mentee is healthy).
      if (p.teamId) {
        const t = team(W, p.teamId);
        if (t) {
          for (const mate of allPlayers(W, t)) {
            if (mate.devLab?.mentorId === p.id && mate.devLab.paused && !isUnavailable(mate)) {
              mate.devLab.paused = false;
            }
          }
        }
      }

      if (p.teamId && p.teamId === W.userTeamId) {
        mail(W, `${p.name} cleared to return`, `${p.name} has recovered from ${prev.label} and is available for selection again.`, 'squad');
      } else if (p.teamId) {
        const t = team(W, p.teamId);
        if (t) autoStarters(W, t);
      }
    }
  }
}

/**
 * Weekly roll for player health & esports life events.
 * Scales risk with recent scrim volume, per-player SoloQ volume, low condition, active Dev Lab,
 * and coach injury/mental multipliers. Bounded to at most 1 new event per club per week.
 */
export function healthWeekly(W, rng = Math.random) {
  for (const t of W.teams ?? []) {
    const isUser = t.id === W.userTeamId;
    const roster = teamPlayers(W, t);
    const activeIssues = roster.filter(p => p.health && p.health.daysLeft > 0).length;
    if (activeIssues >= 2) continue;

    const scrimGames = recentScrimGames(W, t);
    const injMult = coachInjuryMult(t);
    const mentMult = coachMentalMult(t);

    for (const p of roster) {
      if (p.retired || p.health) continue;
      const cond = p.condition ?? 100;
      const morale = p.morale ?? 60;
      const risk = playerRisk(W, t, p, scrimGames, injMult, mentMult, isUser);

      // 1. Wrist RSI
      if (rng() < risk.wristChance) {
        const h = applyHealthStatus(W, p, 'wrist_strain');
        if (isUser) {
          mail(W, `${p.name} ruled out: Wrist RSI`, `${p.name} picked up a wrist overuse strain (${h.daysLeft} days out). Your lineup has been adjusted if they were starting; reduce scrim/SoloQ volume or allow recovery days to protect the squad.`, 'squad');
        }
        break;
      }

      // 2. Burnout
      if (risk.burnoutChance > 0 && rng() < risk.burnoutChance) {
        const h = applyHealthStatus(W, p, 'burnout');
        if (isUser) {
          mail(W, `${p.name} sidelined with burnout`, `${p.name} is exhausted (condition ${Math.round(cond)}) and needs ${h.daysLeft} days away from stage play to reset.`, 'squad');
        }
        break;
      }

      // 3. Visa delay (import players whose home region differs from club region)
      if (p.region && t.region && p.region !== t.region && rng() < 0.012) {
        const h = applyHealthStatus(W, p, 'visa_delay');
        if (isUser) {
          mail(W, `Visa delay for ${p.name}`, `Import paperwork for ${p.name} (${p.region}) has been delayed. They will miss stage matches for ${h.daysLeft} days.`, 'squad');
        }
        break;
      }

      // 4. Mental-health break request (low morale -> interactive choice for user, auto-rest for AI)
      if (risk.mentalChance > 0 && rng() < risk.mentalChance) {
        if (isUser) {
          mail(
            W,
            `${p.name} asks for a mental-health break`,
            `${p.name} is struggling with pressure (morale ${Math.round(morale)}) and asked for 10 days away from stage matches to reset.`,
            'squad',
            {
              choices: [
                { label: 'Grant 10-day break (+18 morale on return)', act: 'health_rest', pid: p.id },
                { label: 'Keep on roster (−6 morale, −4% match form for 14d)', act: 'health_push', pid: p.id },
              ],
            },
          );
        } else {
          applyHealthStatus(W, p, 'mental_break', 10);
        }
        break;
      }

      // 5. Streaming / sponsor obligation (star user players -> interactive trade-off)
      if (isUser && overall(p) >= 72 && t.starters.includes(p.id) && rng() < 0.025) {
        mail(
          W,
          `Streaming obligation for ${p.name}`,
          `A partner wants ${p.name} to run a sponsored marathon stream this week. Approving brings +$15k and fan goodwill, but drains condition (−12).`,
          'squad',
          {
            choices: [
              { label: 'Approve stream (+$15k, +3 fans, −12 cond, +5 morale)', act: 'stream_approve', pid: p.id },
              { label: 'Decline to focus on scrims (−4 morale)', act: 'stream_decline', pid: p.id },
            ],
          },
        );
        break;
      }
    }
  }
}

/** Resolve interactive health / life-event inbox choices (delegated from people.js applyChoice). */
export function applyHealthChoice(W, u, p, act) {
  switch (act) {
    case 'health_rest': {
      applyHealthStatus(W, p, 'mental_break', 10);
      return `${p.name} is taking a 10-day mental-health break. They'll return refreshed.`;
    }
    case 'health_push': {
      p.morale = clamp((p.morale ?? 60) - 6, 20, 100);
      applyHealthStatus(W, p, 'mental_strain', 14);
      return `${p.name} stays on the roster, but is visibly drained (−4% form for 14 days).`;
    }
    case 'stream_approve': {
      u.cash = (u.cash ?? 0) + 15000;
      if (u.fanState) u.fanState.sentiment = clamp((u.fanState.sentiment ?? 55) + 3, 0, 100);
      p.condition = clamp((p.condition ?? 100) - 12, 20, 100);
      p.morale = clamp((p.morale ?? 60) + 5, 20, 100);
      return `${p.name}'s stream was a hit (+$15k, +3 fan sentiment, −12 condition).`;
    }
    case 'stream_decline': {
      p.morale = clamp((p.morale ?? 60) - 4, 20, 100);
      return `Stream declined. ${p.name} stays focused on scrims.`;
    }
    default:
      return null;
  }
}

/** All players currently affected by a health/life event at team `t`. */
export function activeHealthIssues(W, t) {
  return allPlayers(W, t).filter(p => !p.retired && p.health && p.health.daysLeft > 0);
}
