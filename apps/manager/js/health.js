// Player health & esports life events: wrist RSI, burnout, visa delays, mental-health breaks,
// and streaming/sponsor obligations. Additive on p.health; no breaking save changes.
import { clamp, overall } from './data.js';
import { team, userTeam, teamPlayers, allPlayers, autoStarters, mail, randInt } from './world.js';
import { coachInjuryMult, coachMentalMult } from './coach.js';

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
 * Put a player onto a health/life-event status.
 * If they are currently starting and become unavailable, automatically adjust the lineup
 * so neither AI nor user clubs are left with an ineligible starter.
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
  if (t && def.unavailable && t.starters.includes(p.id)) {
    // Pause any active Dev Lab enrollment while unavailable.
    if (p.devLab) delete p.devLab;
    autoStarters(W, t);
  }
  return p.health;
}

/** Daily tick: decrement health timers, heal resting players, notify user upon return. */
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
 * Kept bounded (at most 1 new event per club per week, and capped at 1 unavailable starter
 * at a time on small rosters so clubs never spiral into unplayable states).
 */
export function healthWeekly(W, rng = Math.random) {
  for (const t of W.teams ?? []) {
    const isUser = t.id === W.userTeamId;
    const roster = teamPlayers(W, t);
    const activeIssues = roster.filter(p => p.health && p.health.daysLeft > 0).length;
    if (activeIssues >= 2) continue;

    // Count heavy mechanics/aim drills in the current training plan.
    const plan = t.training?.plan ?? [];
    const heavyDrills = plan.filter(d => d === 'mechanics' || d === 'aim' || d === 'aggression').length;
    const injMult = coachInjuryMult(t);
    const mentMult = coachMentalMult(t);

    for (const p of roster) {
      if (p.retired || p.health) continue;
      const cond = p.condition ?? 100;
      const morale = p.morale ?? 60;
      const profFactor = 1.15 - (p.professionalism ?? 10) / 40;

      // 1. Wrist RSI (low condition + heavy mechanics drills; SoloQ policy & Performance/Head coach discipline scale risk)
      const soloqMult = isUser
        ? (W.soloq?.policy === 'grind' ? 1.35 : W.soloq?.policy === 'light' ? 0.75 : 1)
        : 1;
      const wristChance = (cond < 62 ? (0.015 + Math.max(0, heavyDrills - 2) * 0.012 + (62 - cond) * 0.0012) * profFactor : 0.002 * profFactor) * soloqMult * injMult;
      if (rng() < wristChance) {
        const h = applyHealthStatus(W, p, 'wrist_strain');
        if (isUser) {
          mail(W, `${p.name} ruled out: Wrist RSI`, `${p.name} picked up a wrist overuse strain (${h.daysLeft} days out). Your lineup has been adjusted if they were starting; reduce heavy mechanics drills or add rest sessions to protect the squad.`, 'squad');
        }
        break;
      }

      // 2. Burnout (very low condition or active dev lab strain; Performance/Head coach discipline scales risk)
      const burnoutChance = cond < 52 ? (0.03 + (52 - cond) * 0.0025 + (p.devLab ? 0.03 : 0)) * profFactor * injMult : 0;
      if (burnoutChance > 0 && rng() < burnoutChance) {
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

      // 4. Mental-health break request (low morale -> interactive choice for user, auto-rest for AI; Head/Performance management scales risk)
      if (morale < 36 && rng() < 0.09 * mentMult) {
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
