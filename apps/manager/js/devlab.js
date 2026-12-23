// Development Lab: FM-style Age <= 20 Mentorship Program.
// Pairs experienced mentors with young prospects (age <= 20) across three tracks:
// Champion Mastery, Role Craft & Attributes, and Personality & Mentality.
import { ATTRS, ATTR_SHORT, CHAMPS, CHAMP_IDS, ROLE_WEIGHTS, clamp, overall } from './data.js';
import { userTeam, allPlayers, team, mail } from './world.js';
import { devFactor } from './coach.js';
import { absDay, ceiling } from './mastery.js';
import { isUnavailable } from './health.js';
import { MENTAL_KEYS, getMental, setMental, personalityProfile, syncPersonaTags, has, pairChem } from './people.js';

export const DEV_LAB_MAX_AGE = 20;
export const DEV_LAB_MIN_MENTOR_AGE = 23;
export const DEV_LAB_MAX_ACTIVE = 2;
export const DEV_LAB_WEEKS = 6;

export const MENTOR_TRACKS = {
  champ_mastery: {
    id: 'champ_mastery',
    name: 'Champion Mastery',
    fatigue: 6,
    summary: 'Mentor teaches a signature champion (+6–13% mastery)',
  },
  role_craft: {
    id: 'role_craft',
    name: 'Role Craft & Attributes',
    fatigue: 8,
    summary: 'Targeted growth in 2–3 attributes where mentor excels',
  },
  personality: {
    id: 'personality',
    name: 'Personality & Mentality',
    fatigue: 4,
    summary: 'Rub off professionalism, determination & traits (FM-style)',
  },
};
export const MENTOR_TRACK_IDS = Object.keys(MENTOR_TRACKS);

// Compatibility shims for legacy imports.
export const DEV_PROGRAMS = MENTOR_TRACKS;
export const DEV_PROGRAM_IDS = MENTOR_TRACK_IDS;

/** Active mentorship mentees at team `t`. */
export const activeLabPlayers = (W, t) => allPlayers(W, t).filter(p => !p.retired && p.devLab);

/** Set of player IDs currently serving as an active mentor at team `t`. */
export const activeMentorIds = (W, t) => {
  const ids = new Set();
  for (const p of allPlayers(W, t)) {
    if (!p.retired && p.devLab?.mentorId) ids.add(p.devLab.mentorId);
  }
  return ids;
};

/** Eligible young mentees (age <= 20) at team `t` not already enrolled. */
export const eligibleMentees = (W, t) =>
  allPlayers(W, t).filter(p => !p.retired && p.age <= DEV_LAB_MAX_AGE && !p.devLab && !p.loan && !isUnavailable(p));
export const eligibleLabPlayers = eligibleMentees;

/** Eligible mentors at team `t` (age >= 23, or age >= 22 && overall >= 70), excluding active mentors and `menteeId`. */
export const eligibleMentors = (W, t, menteeId = null) => {
  const busy = activeMentorIds(W, t);
  return allPlayers(W, t).filter(p =>
    !p.retired &&
    !p.loan &&
    !isUnavailable(p) &&
    p.id !== menteeId &&
    !busy.has(p.id) &&
    (p.age >= DEV_LAB_MIN_MENTOR_AGE || (p.age >= 22 && overall(p) >= 70)),
  );
};

/** Champions where mentor's mastery exceeds mentee's by > 3%, preferring mentee's role champs first. */
export function mentorTeachableChamps(mentor, mentee) {
  if (!mentor || !mentee) return [];
  return CHAMP_IDS
    .filter(id => (mentor.prof?.[id] ?? 0.7) > (mentee.prof?.[id] ?? 0.7) + 0.03)
    .sort((a, b) => {
      const aRole = CHAMPS[a].roles.includes(mentee.role) ? 1 : 0;
      const bRole = CHAMPS[b].roles.includes(mentee.role) ? 1 : 0;
      if (aRole !== bRole) return bRole - aRole;
      return (mentor.prof?.[b] ?? 0.7) - (mentor.prof?.[a] ?? 0.7);
    });
}

function targetCraftAttrs(mentor, mentee) {
  const leads = ATTRS
    .filter(a => (mentor[a] ?? 50) > (mentee[a] ?? 50))
    .sort((a, b) => ((mentor[b] ?? 50) - (mentee[b] ?? 50)) - ((mentor[a] ?? 50) - (mentee[a] ?? 50)));
  if (leads.length >= 3) return leads.slice(0, 3);
  const roleFallback = ATTRS
    .slice()
    .sort((a, b) => (ROLE_WEIGHTS[mentee.role]?.[b] ?? 0) - (ROLE_WEIGHTS[mentee.role]?.[a] ?? 0));
  return [...new Set([...leads, ...roleFallback])].slice(0, 3);
}

/** Preview compatibility score, band, warnings, target attrs, and expected summary before enrolling. */
export function mentorshipPreview(W, mentorId, menteeId, trackId, champId = null) {
  const mentor = W.players?.[mentorId];
  const mentee = W.players?.[menteeId];
  const track = MENTOR_TRACKS[trackId];
  const mentorProfile = personalityProfile(mentor);
  const menteeProfile = personalityProfile(mentee);
  const warnings = [];
  const targetAttrs = (mentor && mentee && trackId === 'role_craft') ? targetCraftAttrs(mentor, mentee) : [];

  if (!mentor || !mentee || !track) {
    return {
      score: 0,
      band: 'Poor',
      warnings: ['Select a valid mentor, mentee, and mentorship track.'],
      mentorProfile,
      menteeProfile,
      targetAttrs,
      expectedSummary: '',
    };
  }

  const t = mentee.teamId ? team(W, mentee.teamId) : userTeam(W);
  let raw = 42;
  if (mentor.role === mentee.role) raw += 18;
  const chem = t ? pairChem(t, mentor.id, mentee.id) : 50;
  raw += ((chem - 50) / 50) * 16;
  if (has(mentor, 'mentor') || has(mentor, 'leader')) raw += 15;
  raw += 25 * mentorProfile.mentorQuality;

  let chosenChamp = champId;
  if (trackId === 'champ_mastery') {
    const teachable = mentorTeachableChamps(mentor, mentee);
    if (!chosenChamp || !teachable.includes(chosenChamp)) {
      chosenChamp = teachable[0] ?? null;
    }
    if (teachable.length > 0 && chosenChamp) raw += 6;
    else {
      raw -= 15;
      warnings.push(`${mentor.name} has no champion with >3% mastery lead over ${mentee.name}.`);
    }
  } else if (trackId === 'role_craft') {
    const leads = ATTRS.filter(a => (mentor[a] ?? 50) > (mentee[a] ?? 50));
    raw += leads.length >= 2 ? 5 : -5;
  } else if (trackId === 'personality') {
    if (mentorProfile.mentorQuality > 0.2) raw += 8;
    else if (mentorProfile.mentorQuality < 0) raw -= 10;
  }

  if (mentorProfile.mentorQuality < 0 || has(mentor, 'volatile') || has(mentor, 'lazy')) {
    warnings.push(`Mentor's '${mentorProfile.label}' personality may cause negative mentality rub-off.`);
  }

  const score = Math.round(clamp(raw, 0, 100));
  const band = score >= 75 ? 'High' : score >= 58 ? 'Good' : score >= 40 ? 'Mixed' : 'Poor';

  let expectedSummary = '';
  if (trackId === 'champ_mastery') {
    const cName = chosenChamp ? (CHAMPS[chosenChamp]?.name ?? chosenChamp) : 'none available';
    expectedSummary = chosenChamp
      ? `Teach ${cName} (+6–13% mastery over ${DEV_LAB_WEEKS} weeks).`
      : 'No teachable champion advantage found.';
  } else if (trackId === 'role_craft') {
    expectedSummary = `Coach ${targetAttrs.map(a => ATTR_SHORT[a] ?? a.toUpperCase().slice(0, 3)).join(', ')} (+1.8–3.8 scaled).`;
  } else if (trackId === 'personality') {
    expectedSummary = mentorProfile.mentorQuality >= 0
      ? `Positive influence from ${mentorProfile.label} mentor toward ${menteeProfile.label} mentee.`
      : `Risk of negative mentality drift from ${mentorProfile.label} mentor.`;
  }

  return {
    score,
    band,
    warnings,
    mentorProfile,
    menteeProfile,
    targetAttrs,
    expectedSummary,
  };
}

/** Enroll a mentor -> mentee (age <= 20) pairing into a 6-week mentorship track. */
export function enrollMentorship(W, { mentorId, menteeId, trackId, champId = null } = {}, teamId = W.userTeamId) {
  const t = team(W, teamId);
  const mentor = W.players?.[mentorId];
  const mentee = W.players?.[menteeId];
  const track = MENTOR_TRACKS[trackId];

  if (!t) return { ok: false, msg: 'Club not found.' };
  if (!track) return { ok: false, msg: 'Unknown mentorship track.' };
  if (!mentee || mentee.teamId !== t.id || mentee.retired) return { ok: false, msg: 'Mentee is not at your club.' };
  if (!mentor || mentor.teamId !== t.id || mentor.retired) return { ok: false, msg: 'Mentor is not at your club.' };
  if (mentor.id === mentee.id) return { ok: false, msg: 'A player cannot mentor themselves.' };
  if (isUnavailable(mentee)) return { ok: false, msg: `${mentee.name} is currently unavailable (${mentee.health?.label}).` };
  if (isUnavailable(mentor)) return { ok: false, msg: `${mentor.name} is currently unavailable (${mentor.health?.label}).` };
  if (mentee.loan) return { ok: false, msg: `${mentee.name} is out on loan.` };
  if (mentor.loan) return { ok: false, msg: `${mentor.name} is out on loan.` };
  if (mentee.age > DEV_LAB_MAX_AGE) return { ok: false, msg: `Mentorship is for mentees aged ${DEV_LAB_MAX_AGE} or under.` };
  if (!(mentor.age >= DEV_LAB_MIN_MENTOR_AGE || (mentor.age >= 22 && overall(mentor) >= 70))) {
    return { ok: false, msg: `Mentor must be aged ${DEV_LAB_MIN_MENTOR_AGE}+ (or 22+ with OVR 70+).` };
  }
  if (mentee.devLab) return { ok: false, msg: `${mentee.name} is already enrolled in a mentorship program.` };
  if (activeMentorIds(W, t).has(mentor.id)) return { ok: false, msg: `${mentor.name} is already mentoring another player.` };
  if (activeLabPlayers(W, t).length >= DEV_LAB_MAX_ACTIVE) return { ok: false, msg: `At most ${DEV_LAB_MAX_ACTIVE} active mentorship pairings at once.` };

  let chosenChamp = champId;
  if (trackId === 'champ_mastery') {
    const teachable = mentorTeachableChamps(mentor, mentee);
    if (!chosenChamp) chosenChamp = teachable[0] ?? null;
    if (!chosenChamp || !teachable.includes(chosenChamp)) {
      return { ok: false, msg: `${mentor.name} has no teachable champion advantage for ${mentee.name}.` };
    }
  } else {
    chosenChamp = null;
  }

  mentee.devLab = {
    id: trackId,
    track: trackId,
    mentorId: mentor.id,
    menteeId: mentee.id,
    champId: chosenChamp,
    weeksLeft: DEV_LAB_WEEKS,
    totalWeeks: DEV_LAB_WEEKS,
    startedYear: W.year,
    startedDay: W.day,
    paused: false,
  };

  return {
    ok: true,
    msg: `${mentor.name} → ${mentee.name} enrolled in ${track.name} (${DEV_LAB_WEEKS} weeks).`,
  };
}

/** Compatibility wrapper for legacy callers using enrollDevLab(W, menteeId, trackId). */
export function enrollDevLab(W, pid, programId) {
  const u = userTeam(W);
  const mentee = W.players?.[pid];
  if (!u || !mentee || mentee.teamId !== u.id) return { ok: false, msg: 'Player is not at your club.' };
  if (isUnavailable(mentee)) return { ok: false, msg: `${mentee.name} is currently unavailable (${mentee.health?.label}).` };
  if (!MENTOR_TRACKS[programId]) return { ok: false, msg: 'Unknown mentorship track.' };
  const mentors = eligibleMentors(W, u, pid).sort((a, b) => personalityProfile(b).mentorQuality - personalityProfile(a).mentorQuality);
  if (!mentors.length) return { ok: false, msg: 'No eligible mentor available.' };
  return enrollMentorship(W, { mentorId: mentors[0].id, menteeId: pid, trackId: programId }, u.id);
}

/** Cancel an active mentorship pairing early. */
export function cancelDevLab(W, menteeId) {
  const u = userTeam(W), p = W.players?.[menteeId];
  if (!u || !p || p.teamId !== u.id || !p.devLab) return { ok: false, msg: 'Not enrolled.' };
  delete p.devLab;
  return { ok: true, msg: `${p.name} withdrawn from Development Lab.` };
}

/** Weekly tick: advance active mentorship pairings and resolve completions. */
export function devLabWeekly(W, rng = Math.random) {
  for (const t of W.teams ?? []) {
    const facLvl = Math.max(t.facilities?.training ?? 1, t.facilities?.academy ?? 1);
    for (const p of allPlayers(W, t)) {
      if (!p.devLab) continue;
      if (p.devLab.paused) continue;

      const trackId = p.devLab.track ?? p.devLab.id;
      const track = MENTOR_TRACKS[trackId];
      const mentor = W.players?.[p.devLab.mentorId];
      if (!track || !mentor || mentor.retired || mentor.teamId !== t.id) {
        delete p.devLab;
        continue;
      }
      if (isUnavailable(mentor) || isUnavailable(p)) continue;

      p.devLab.weeksLeft -= 1;
      p.condition = clamp((p.condition ?? 100) - Math.max(1, Math.round(track.fatigue / DEV_LAB_WEEKS)), 20, 100);
      mentor.condition = clamp((mentor.condition ?? 100) - 1, 20, 100);
      if (p.devLab.weeksLeft > 0) continue;

      // Completion!
      const ovBefore = overall(p);
      const preview = mentorshipPreview(W, mentor.id, p.id, trackId, p.devLab.champId);
      const facMult = 1 + 0.06 * (facLvl - 1);
      const compatMult = clamp(preview.score / 80, 0.55, 1.3);
      const effMult = preview.menteeProfile.trainEff;
      const scale = facMult * devFactor(t, p) * compatMult * effMult;
      const gained = [];
      let archetypeShift = null;

      if (trackId === 'champ_mastery') {
        const cid = p.devLab.champId && CHAMPS[p.devLab.champId]
          ? p.devLab.champId
          : (mentorTeachableChamps(mentor, p)[0] ?? null);
        if (cid) {
          const baseAdd = 0.06 + rng() * 0.07;
          const add = +(baseAdd * scale).toFixed(3);
          p.prof ??= {};
          const prev = p.prof[cid] ?? 0.7;
          p.prof[cid] = Math.min(ceiling(p), +(prev + add).toFixed(3));
          const actual = Math.max(0, +(p.prof[cid] - prev).toFixed(3));
          (p.peak ??= {})[cid] = Math.max(p.peak[cid] ?? 0, p.prof[cid]);
          (p.lastPlayed ??= {})[cid] = absDay(W);
          gained.push(`${CHAMPS[cid].name} +${Math.round(actual * 100)}%`);
        }
        if (preview.score >= 75 && rng() < 0.35) {
          p.adaptability = clamp((p.adaptability ?? 50) + 1, 0, 100);
          gained.push('Adaptability +1');
        }
      } else if (trackId === 'role_craft') {
        const attrs = targetCraftAttrs(mentor, p);
        for (const a of attrs) {
          const raw = (1.8 + rng() * 2.0) * scale;
          const room = Math.max(0.5, (p.potential - (p[a] ?? 50)) / 12);
          const add = +Math.min(raw, Math.max(1.0, room * 2)).toFixed(2);
          p[a] = clamp(+((p[a] ?? 50) + add).toFixed(2), 8, 99);
          gained.push(`${ATTR_SHORT[a] ?? a.toUpperCase().slice(0, 3)} +${add.toFixed(1)}`);
        }
      } else if (trackId === 'personality') {
        const beforeLabel = preview.menteeProfile.label;
        let shiftsUp = 0;
        let shiftsDown = 0;
        for (const k of MENTAL_KEYS) {
          const mVal = getMental(mentor, k);
          const pVal = getMental(p, k);
          const diff = mVal - pVal;
          if (Math.abs(diff) < 0.5) continue;
          const step = 1 + Math.floor(rng() * 3); // 1..3
          const delta = Math.sign(diff) * Math.min(step, Math.abs(diff));
          setMental(p, k, pVal + delta);
          if (delta > 0) shiftsUp++;
          else shiftsDown++;
        }
        syncPersonaTags(p);

        const tags = new Set(p.persona ?? []);
        let traitNote = '';
        if ((has(mentor, 'mentor') || has(mentor, 'leader') || has(mentor, 'loyal')) && preview.mentorProfile.mentorQuality > 0.25) {
          if (tags.has('lazy') && rng() < 0.4) { tags.delete('lazy'); traitNote = 'shed Lazy habit'; }
          else if (tags.has('volatile') && rng() < 0.4) { tags.delete('volatile'); traitNote = 'shed Volatile habit'; }
          else if (!tags.has('loyal') && rng() < 0.25) { tags.add('loyal'); traitNote = 'gained Loyal outlook'; }
        } else if (preview.mentorProfile.mentorQuality < -0.15) {
          if (!tags.has('volatile') && rng() < 0.35) { tags.add('volatile'); traitNote = 'picked up Volatile edge'; }
          else if (!tags.has('lazy') && rng() < 0.35) { tags.add('lazy'); traitNote = 'picked up Lazy habits'; }
        }
        p.persona = [...tags];

        const afterProfile = personalityProfile(p);
        const afterLabel = afterProfile.label;
        if (beforeLabel !== afterLabel) {
          archetypeShift = `${beforeLabel} → ${afterLabel}`;
          p._lastArchetype = afterLabel;
          gained.push(`Personality: ${archetypeShift}`);
        } else if (shiftsUp > shiftsDown) {
          gained.push('Mentality matured');
        } else if (shiftsDown > shiftsUp) {
          gained.push('Mentality slipped');
        } else {
          gained.push('Mentality steady');
        }
        if (traitNote) gained.push(traitNote);
      }

      const ovDelta = overall(p) - ovBefore;
      const summary = gained.join(', ');
      const entry = {
        year: W.year,
        day: W.day,
        track: trackId,
        program: track.name,
        mentorId: mentor.id,
        mentorName: mentor.name,
        menteeId: p.id,
        menteeName: p.name,
        gained: summary,
        archetypeShift,
        ovDelta,
      };
      (p.devLabLog ??= []).unshift(entry);
      p.devLabLog.length = Math.min(p.devLabLog.length, 6);
      (t.devLabHistory ??= []).unshift(entry);
      t.devLabHistory.length = Math.min(t.devLabHistory.length, 12);

      delete p.devLab;

      if (t.id === W.userTeamId) {
        mail(
          W,
          `Mentorship complete: ${mentor.name} → ${p.name} (${track.name})`,
          `${mentor.name} finished mentoring ${p.name} on ${track.name}: ${summary}${ovDelta > 0 ? ` (+${ovDelta} OVR)` : ''}.`,
          'squad',
        );
      }
    }
  }
}

/** AI parity: each AI club pairs up to 2 <= 20y prospects with its highest-mentorQuality mentors. */
export function aiMentorshipWeekly(W, rng = Math.random) {
  for (const t of W.teams ?? []) {
    if (t.id === W.userTeamId) continue;
    let activeCount = activeLabPlayers(W, t).length;
    if (activeCount >= DEV_LAB_MAX_ACTIVE) continue;

    const mentees = eligibleMentees(W, t).sort((a, b) => (b.potential ?? 70) - (a.potential ?? 70));
    const mentors = eligibleMentors(W, t).sort((a, b) => personalityProfile(b).mentorQuality - personalityProfile(a).mentorQuality);
    if (!mentees.length || !mentors.length) continue;

    const usedMentors = new Set();
    for (const mentee of mentees) {
      if (activeCount >= DEV_LAB_MAX_ACTIVE) break;
      const mentor = mentors.find(m => m.id !== mentee.id && !usedMentors.has(m.id));
      if (!mentor) break;

      const mProf = personalityProfile(mentee);
      const teachable = mentorTeachableChamps(mentor, mentee);
      let trackId = 'role_craft';
      let champId = null;
      if ((mProf.tier === 'warn' || mProf.tier === 'bad') && personalityProfile(mentor).mentorQuality > 0.1) {
        trackId = 'personality';
      } else if (teachable.length > 0 && rng() < 0.55) {
        trackId = 'champ_mastery';
        champId = teachable[0];
      }

      const res = enrollMentorship(W, { mentorId: mentor.id, menteeId: mentee.id, trackId, champId }, t.id);
      if (res.ok) {
        usedMentors.add(mentor.id);
        activeCount++;
      }
    }
  }
}
