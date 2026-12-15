// P11: Development Lab — targeted 6-week skill programs for young players (age <= 23)
// trading faster attribute/mastery growth against condition fatigue and burnout risk.
import { ATTRS, CHAMPS, CHAMP_IDS, clamp, overall } from './data.js';
import { userTeam, allPlayers, mail, rand, coachAttr } from './world.js';
import { devFactor } from './coach.js';
import { absDay, ceiling } from './mastery.js';
import { isUnavailable } from './health.js';

export const DEV_LAB_MAX_AGE = 23;
export const DEV_LAB_MAX_ACTIVE = 2;
export const DEV_LAB_WEEKS = 6;

export const DEV_PROGRAMS = {
  mechanics_camp: {
    id: 'mechanics_camp',
    name: 'Mechanics Bootcamp',
    attrs: ['aim', 'execution', 'reflexes'],
    gain: [2.5, 4.5],
    fatigue: 12,
    burnout: 0.15,
    summary: '+2.5–4.5 Aim/Exe/Ref · −12 cond · 15% burnout risk',
  },
  macro_seminar: {
    id: 'macro_seminar',
    name: 'Macro & Shotcalling Lab',
    attrs: ['decision', 'teamwork', 'positioning'],
    gain: [2.5, 4.5],
    fatigue: 6,
    burnout: 0.08,
    summary: '+2.5–4.5 Dec/Tmw/Pos · −6 cond · 8% burnout risk',
  },
  clutch_forge: {
    id: 'clutch_forge',
    name: 'Pressure & Clutch Forge',
    attrs: ['resilience', 'clutch', 'aggression'],
    gain: [2.5, 4.5],
    fatigue: 8,
    burnout: 0.12,
    summary: '+2.5–4.5 Res/Clu/Agg · −8 cond · 12% burnout risk',
  },
  champ_mastery: {
    id: 'champ_mastery',
    name: 'Champion Pool Intensive',
    attrs: [],
    masteryGain: 0.08,
    fatigue: 10,
    burnout: 0.10,
    summary: '+0.08 mastery on 2 role champs · −10 cond · 10% burnout risk',
  },
  balanced_academy: {
    id: 'balanced_academy',
    name: 'Foundations Program',
    attrs: ['aim', 'decision', 'teamwork'],
    gain: [1.5, 2.8],
    fatigue: 4,
    burnout: 0,
    summary: '+1.5–2.8 Aim/Dec/Tmw · −4 cond · 0% burnout risk',
  },
};
export const DEV_PROGRAM_IDS = Object.keys(DEV_PROGRAMS);

/** Active dev lab enrollments at team `t`. */
export const activeLabPlayers = (W, t) => allPlayers(W, t).filter(p => !p.retired && p.devLab);

/** Eligible young players at team `t` not already enrolled. */
export const eligibleLabPlayers = (W, t) =>
  allPlayers(W, t).filter(p => !p.retired && p.age <= DEV_LAB_MAX_AGE && !p.devLab && !p.loan && !isUnavailable(p));

/** Enroll a young player (age <= 23) into a 6-week Development Lab program. */
export function enrollDevLab(W, pid, programId) {
  const u = userTeam(W), p = W.players[pid], prog = DEV_PROGRAMS[programId];
  if (!u || !p || p.teamId !== u.id) return { ok: false, msg: 'Player is not at your club.' };
  if (!prog) return { ok: false, msg: 'Unknown program.' };
  if (isUnavailable(p)) return { ok: false, msg: `${p.name} is currently unavailable (${p.health.label}).` };
  if (p.age > DEV_LAB_MAX_AGE) return { ok: false, msg: `Development Lab is for players aged ${DEV_LAB_MAX_AGE} or under.` };
  if (p.devLab) return { ok: false, msg: `${p.name} is already enrolled in a lab program.` };
  if (activeLabPlayers(W, u).length >= DEV_LAB_MAX_ACTIVE) return { ok: false, msg: `At most ${DEV_LAB_MAX_ACTIVE} players in the Development Lab at once.` };

  p.devLab = { id: prog.id, weeksLeft: DEV_LAB_WEEKS, startedYear: W.year, startedDay: W.day };
  p.condition = clamp((p.condition ?? 100) - Math.round(prog.fatigue / 2), 20, 100);
  return { ok: true, msg: `${p.name} enrolled in ${prog.name} (${DEV_LAB_WEEKS} weeks).` };
}

/** Cancel an active Development Lab program early. */
export function cancelDevLab(W, pid) {
  const u = userTeam(W), p = W.players[pid];
  if (!u || !p || p.teamId !== u.id || !p.devLab) return { ok: false, msg: 'Not enrolled.' };
  delete p.devLab;
  return { ok: true, msg: `${p.name} withdrawn from Development Lab.` };
}

/** Weekly tick: advance active programs and resolve completions (gains + burnout roll). */
export function devLabWeekly(W, rng = Math.random) {
  for (const t of W.teams ?? []) {
    const facLvl = Math.max(t.facilities?.training ?? 1, t.facilities?.academy ?? 1);
    const devCoach = t.staff?.development;
    const disc = devCoach ? coachAttr(devCoach, 'discipline') : 10;
    const discBurnoutMult = disc >= 12 ? clamp(1 - (disc - 11) * 0.03, 0.72, 1) : 1;
    for (const p of allPlayers(W, t)) {
      if (!p.devLab) continue;
      const prog = DEV_PROGRAMS[p.devLab.id];
      if (!prog) { delete p.devLab; continue; }
      p.devLab.weeksLeft -= 1;
      p.condition = clamp((p.condition ?? 100) - Math.max(1, Math.round(prog.fatigue / DEV_LAB_WEEKS)), 20, 100);
      if (p.devLab.weeksLeft > 0) continue;

      // Program complete!
      const ovBefore = overall(p);
      const mult = (1 + 0.06 * (facLvl - 1)) * devFactor(t, p);
      const profMult = 0.85 + (p.professionalism ?? 10) / 50;
      const burnedOut = rng() < prog.burnout * (1.2 - (p.professionalism ?? 10) / 40) * discBurnoutMult;
      const scale = mult * profMult * (burnedOut ? 0.55 : 1);
      const gained = [];

      if (prog.masteryGain) {
        const roleChamps = CHAMP_IDS
          .filter(id => CHAMPS[id].roles.includes(p.role))
          .sort((a, b) => (p.prof[a] ?? 0.7) - (p.prof[b] ?? 0.7))
          .slice(0, 2);
        for (const id of roleChamps) {
          const add = +(prog.masteryGain * scale).toFixed(3);
          p.prof[id] = Math.min(ceiling(p), +((p.prof[id] ?? 0.7) + add).toFixed(3));
          (p.peak ??= {})[id] = Math.max(p.peak[id] ?? 0, p.prof[id]);
          (p.lastPlayed ??= {})[id] = absDay(W);
          gained.push(`${CHAMPS[id].name} +${Math.round(add * 100)}%`);
        }
      } else {
        for (const a of prog.attrs) {
          if (!ATTRS.includes(a)) continue;
          const raw = (prog.gain[0] + rng() * (prog.gain[1] - prog.gain[0])) * scale;
          const room = Math.max(0.5, (p.potential - p[a]) / 12);
          const add = +Math.min(raw, Math.max(1.2, room * 2)).toFixed(2);
          p[a] = clamp(+(p[a] + add).toFixed(2), 8, 99);
          gained.push(`${a.toUpperCase().slice(0, 3)} +${add.toFixed(1)}`);
        }
      }

      if (burnedOut) {
        p.morale = clamp((p.morale ?? 60) - 6, 20, 100);
        p.condition = clamp((p.condition ?? 100) - 8, 20, 100);
      } else {
        p.morale = clamp((p.morale ?? 60) + 2, 20, 100);
      }

      const ovDelta = overall(p) - ovBefore;
      (p.devLabLog ??= []).unshift({ year: W.year, day: W.day, program: prog.name, gained: gained.join(', '), burnedOut, ovDelta });
      p.devLabLog.length = Math.min(p.devLabLog.length, 6);
      delete p.devLab;

      if (t.id === W.userTeamId) {
        mail(
          W,
          `Dev Lab complete: ${p.name} (${prog.name})`,
          `${p.name} finished ${prog.name}: ${gained.join(', ')}${ovDelta > 0 ? ` (+${ovDelta} OVR)` : ''}.${burnedOut ? ' Heavy workload caused mild burnout (−6 morale, −8 condition).' : ' Strong response (+2 morale).'}`,
          'squad',
        );
      }
    }
  }
}
