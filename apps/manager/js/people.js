// People: chemistry between starters, hidden personalities, squad status and promises, team talks,
// rivalries, and player conversations in the inbox (messages with choices).
import { userTeam, mail, clamp, overall, teamPlayers, pick, rand, hashStr, mulberry32 } from './world.js';
import { newsBrokenPromise } from './news.js';
import { agentBurn } from './agents.js';
import { moraleRules } from './coach.js';
import { applyHealthChoice } from './health.js';

// ---------- Hidden FM-style mental attributes & personalities ----------
// Raw 1-20 values are hidden from the UI; only derived archetypes & qualitative notes are shown.
export const MENTAL_KEYS = ['professionalism', 'determination', 'ambition', 'temperament', 'loyalty', 'pressure'];

export const PERSONAS = {
  ambitious: 'Ambitious: wants to start and to win; asks for more; sulks on the bench',
  loyal: 'Loyal: easier to re-sign, patient when benched',
  volatile: 'Volatile: big mood swings, clashes with team-mates',
  mentor: 'Mentor: academy players at the club grow faster',
  lazy: 'Lazy: develops slower',
  leader: 'Leader: lifts morale after losses and grows chemistry faster',
};
export const has = (p, k) => (p.persona ?? []).includes(k);
export const personaOf = () => { const a = pick(Object.keys(PERSONAS)); const b = Math.random() < 0.35 ? pick(Object.keys(PERSONAS).filter(x => x !== a && !(a === 'loyal' && x === 'ambitious'))) : null; return b ? [a, b] : [a]; };

function seedMental(p) {
  const rng = mulberry32(hashStr(`mental:${p.id ?? p.name ?? 'p0'}`));
  const prof = clamp(Math.round(p.professionalism ?? 11), 1, 20);
  const tags = p.persona ?? [];
  const hasTag = k => tags.includes(k);
  const jitter = (spread = 4) => Math.floor(rng() * (spread * 2 + 1)) - spread;
  return {
    determination: clamp(Math.round(prof * 0.55 + 5 + jitter(4) + (hasTag('leader') ? 2 : 0) + (hasTag('ambitious') ? 2 : 0) - (hasTag('lazy') ? 3 : 0)), 1, 20),
    ambition: clamp(Math.round(10 + jitter(5) + (hasTag('ambitious') ? 5 : 0) - (hasTag('loyal') ? 2 : 0) - (hasTag('lazy') ? 2 : 0)), 1, 20),
    temperament: clamp(Math.round(11 + jitter(4) + (hasTag('mentor') ? 3 : 0) + (hasTag('leader') ? 2 : 0) - (hasTag('volatile') ? 6 : 0)), 1, 20),
    loyalty: clamp(Math.round(10 + jitter(5) + (hasTag('loyal') ? 6 : 0) + (hasTag('mentor') ? 2 : 0) - (hasTag('ambitious') ? 3 : 0)), 1, 20),
    pressure: clamp(Math.round(prof * 0.35 + 7 + jitter(4) + (hasTag('leader') ? 3 : 0) - (hasTag('volatile') ? 3 : 0)), 1, 20),
  };
}

export function getMental(p, k) {
  if (!p) return 10;
  if (k === 'professionalism') return clamp(p.professionalism ?? 10, 1, 20);
  if (p.mental && typeof p.mental[k] === 'number' && !Number.isNaN(p.mental[k])) {
    return clamp(p.mental[k], 1, 20);
  }
  return seedMental(p)[k] ?? 10;
}

export function setMental(p, k, v) {
  if (!p || !MENTAL_KEYS.includes(k)) return 10;
  const clamped = clamp(Math.round(v * 100) / 100, 1, 20);
  if (k === 'professionalism') {
    p.professionalism = clamped;
  } else {
    if (!p.mental || typeof p.mental !== 'object') p.mental = seedMental(p);
    p.mental[k] = clamped;
  }
  return clamped;
}

const ARCHETYPE_NOTES = {
  model_citizen: 'Elite habits across every facet · Ideal mentor',
  model_pro: 'Relentless training ethic · Sets the club standard',
  perfectionist: 'Obsessive standards · High drive, edge-of-seat temper',
  resolute: 'Strong work ethic · Composed and reliable in scrims',
  iron_willed: 'Unshakeable under pressure · Never folds in losses',
  professional: 'Dedicated trainer · Steady focus in scrims',
  driven: 'Hungry and disciplined · Chases mastery daily',
  determined: 'Refuses to drift · Bounces back from setbacks',
  spirited: 'Upbeat competitor · Keeps squad energy high',
  fairly_pro: 'Solid training habits · Consistent week to week',
  fairly_ambitious: 'Wants to climb · Responds well to clear targets',
  loyal: 'Club-first mindset · Patient and steady in the room',
  light_hearted: 'Relaxed under stress · Shrugs off bad games easily',
  balanced: 'Even temperament · Responds steadily to coaching',
  ambitious: 'Pushes for big stages · Needs visible progress',
  fickle: 'Wavering commitment · Easily unsettled by rumours',
  mercenary: 'Chases leverage · Low patience when benched',
  temperamental: 'Prone to tilt after losses · Needs calm management',
  low_determination: 'Slow to respond when behind · Drifts in long blocks',
  casual: 'Inconsistent training habits · Often skips extra reps',
  slack: 'Rarely hits full training load · Poor mentorship influence',
  unsporting: 'Friction in the room · Negative rub-off on prospects',
  volatile: 'Sharp mood swings · Frequent tilt and locker-room clashes',
};

function deriveArchetype(prof, det, amb, temp, loy, pres) {
  // Priority order: Elite -> Severe -> Flawed -> Positive -> Neutral
  if (prof >= 16 && det >= 15 && amb >= 14 && temp >= 15 && loy >= 15 && pres >= 15) return { id: 'model_citizen', label: 'Model Citizen', tier: 'good' };
  if (prof >= 18 && temp >= 11) return { id: 'model_pro', label: 'Model Pro', tier: 'good' };
  if (prof >= 15 && det >= 16 && amb >= 15 && temp <= 11) return { id: 'perfectionist', label: 'Perfectionist', tier: 'good' };
  if (prof >= 15 && det >= 15 && temp >= 11) return { id: 'resolute', label: 'Resolute', tier: 'good' };
  if (pres >= 17 && det >= 14) return { id: 'iron_willed', label: 'Iron-Willed', tier: 'good' };

  if (prof <= 5 && det <= 8) return { id: 'slack', label: 'Slack', tier: 'bad' };
  if (prof <= 6 && temp <= 7 && loy <= 7) return { id: 'unsporting', label: 'Unsporting', tier: 'bad' };
  if (temp <= 5) return { id: 'volatile', label: 'Volatile', tier: 'bad' };

  if (prof <= 6) return { id: 'casual', label: 'Casual', tier: 'warn' };
  if (temp <= 7) return { id: 'temperamental', label: 'Temperamental', tier: 'warn' };
  if (amb >= 16 && loy <= 6) return { id: 'mercenary', label: 'Mercenary', tier: 'warn' };
  if (amb >= 14 && loy <= 7) return { id: 'fickle', label: 'Fickle', tier: 'warn' };
  if (det <= 6) return { id: 'low_determination', label: 'Low Determination', tier: 'warn' };

  if (prof >= 15 && temp >= 10) return { id: 'professional', label: 'Professional', tier: 'info' };
  if (det >= 16 && amb >= 13) return { id: 'driven', label: 'Driven', tier: 'info' };
  if (det >= 16) return { id: 'determined', label: 'Determined', tier: 'info' };
  if (prof >= 12 && pres >= 14 && temp >= 12) return { id: 'spirited', label: 'Spirited', tier: 'info' };
  if (prof >= 13 && temp >= 9) return { id: 'fairly_pro', label: 'Fairly Pro', tier: 'info' };
  if (amb >= 14 && prof >= 11 && loy >= 8) return { id: 'fairly_ambitious', label: 'Fairly Ambitious', tier: 'info' };
  if (loy >= 16) return { id: 'loyal', label: 'Loyal', tier: 'info' };
  if (temp >= 15 && pres >= 13) return { id: 'light_hearted', label: 'Light-Hearted', tier: 'info' };

  if (amb >= 15) return { id: 'ambitious', label: 'Ambitious', tier: 'neutral' };
  return { id: 'balanced', label: 'Balanced', tier: 'neutral' };
}

export function personalityProfile(p) {
  const prof = getMental(p, 'professionalism');
  const det = getMental(p, 'determination');
  const amb = getMental(p, 'ambition');
  const temp = getMental(p, 'temperament');
  const loy = getMental(p, 'loyalty');
  const pres = getMental(p, 'pressure');
  const arch = deriveArchetype(prof, det, amb, temp, loy, pres);

  const rawEff = 1 + ((prof - 10.5) * 0.019) + ((det - 10.5) * 0.011) + ((amb - 10.5) * 0.005);
  const traitEffMod = (has(p ?? {}, 'lazy') ? -0.05 : 0) + (((p?.traits ?? []).includes('Professional')) ? 0.04 : 0);
  const tierMod = arch.tier === 'good' ? 0.03 : arch.tier === 'bad' ? -0.04 : 0;
  const trainEff = +clamp(rawEff + traitEffMod + tierMod, 0.68, 1.32).toFixed(3);

  const scrimFocus = +clamp(1 + ((prof - 10.5) * 0.014) + ((det - 10.5) * 0.009) + ((temp - 10.5) * 0.004), 0.75, 1.25).toFixed(3);

  const rawTilt = 1 + ((10.5 - temp) * 0.055) + ((10.5 - pres) * 0.03) + (has(p ?? {}, 'volatile') ? 0.25 : 0) + (arch.tier === 'good' ? -0.15 : 0);
  const scrimTilt = +clamp(rawTilt, 0.5, 1.8).toFixed(3);

  const rawComp = 0.96 + ((prof - 10.5) * 0.018) + ((det - 10.5) * 0.009) + ((amb - 10.5) * 0.004) + (has(p ?? {}, 'lazy') ? -0.08 : 0);
  const soloqCompliance = +clamp(rawComp, 0.65, 1.12).toFixed(3);

  let rawMentor = ((prof - 10.5) * 0.06) + ((temp - 10.5) * 0.045) + ((det - 10.5) * 0.025) + ((loy - 10.5) * 0.015);
  if (has(p ?? {}, 'mentor')) rawMentor += 0.25;
  if (has(p ?? {}, 'leader')) rawMentor += 0.2;
  if (has(p ?? {}, 'lazy')) rawMentor -= 0.2;
  if (has(p ?? {}, 'volatile')) rawMentor -= 0.25;
  if (arch.tier === 'bad') rawMentor = Math.min(rawMentor, -0.35);
  if (arch.id === 'model_citizen' || arch.id === 'model_pro') rawMentor = Math.max(rawMentor, 0.75);
  const mentorQuality = +clamp(rawMentor, -1.0, 1.0).toFixed(2);

  return {
    id: arch.id,
    label: arch.label,
    tier: arch.tier,
    trainEff,
    scrimFocus,
    scrimTilt,
    soloqCompliance,
    mentorQuality,
    note: ARCHETYPE_NOTES[arch.id] ?? ARCHETYPE_NOTES.balanced,
  };
}

export function syncPersonaTags(p) {
  if (!p) return [];
  const tags = new Set(p.persona ?? []);
  const prof = getMental(p, 'professionalism');
  const temp = getMental(p, 'temperament');
  const loy = getMental(p, 'loyalty');
  const amb = getMental(p, 'ambition');

  if (prof <= 6) tags.add('lazy');
  else if (prof >= 11) tags.delete('lazy');

  if (temp <= 6) tags.add('volatile');
  else if (temp >= 11) tags.delete('volatile');

  if (loy >= 16) tags.add('loyal');
  else if (loy <= 8) tags.delete('loyal');

  if (amb >= 16) tags.add('ambitious');
  else if (amb <= 8) tags.delete('ambitious');

  p.persona = [...tags];
  return p.persona;
}

// Known after 60 days together: from the player's arrival or the manager's, whichever is later.
export const personaKnown = (W, p) => p.personaKnown || (p.teamId === W.userTeamId && p.joined != null && W.year * 400 + W.day - Math.max(p.joined, W.manager?.sinceKey ?? 0) >= 60);
export function ensurePeople(W, p) { // older saves
  p.persona ??= personaOf();
  if (p.professionalism == null) {
    const rng = mulberry32(hashStr(`prof:${p.id ?? p.name ?? 'p0'}`));
    const base = has(p, 'lazy') ? 5 : has(p, 'mentor') || has(p, 'leader') ? 14 : 10;
    p.professionalism = clamp(base + Math.floor(rng() * 5) - 1, 1, 20);
  }
  if (!p.mental || typeof p.mental !== 'object') {
    p.mental = seedMental(p);
  } else {
    const seeded = seedMental(p);
    for (const k of ['determination', 'ambition', 'temperament', 'loyalty', 'pressure']) {
      if (typeof p.mental[k] !== 'number' || Number.isNaN(p.mental[k])) p.mental[k] = seeded[k];
      else p.mental[k] = clamp(p.mental[k], 1, 20);
    }
  }
  if (p.joined == null && p.teamId) p.joined = W.year * 400 + W.day - 90;
  if (p._lastArchetype == null && personaKnown(W, p)) {
    p._lastArchetype = personalityProfile(p).label;
  }
}

export function evolvePersonalitiesWeekly(W, rng = Math.random) {
  const u = userTeam(W);
  const changed = [];
  for (const t of W.teams) {
    const roster = [...t.players, ...t.academy].map(id => W.players[id]).filter(Boolean);
    for (const p of roster) ensurePeople(W, p);

    // Squad culture: senior leaders & mentors aged >= 23 shape the dressing room.
    const seniors = roster.filter(p => (p.age ?? 20) >= 23 && (has(p, 'leader') || has(p, 'mentor')));
    const avgProf = seniors.length ? seniors.reduce((s, x) => s + getMental(x, 'professionalism'), 0) / seniors.length : null;
    const avgTemp = seniors.length ? seniors.reduce((s, x) => s + getMental(x, 'temperament'), 0) / seniors.length : null;

    for (const p of roster) {
      let moved = false;
      if ((p.age ?? 20) <= 21 && seniors.length) {
        if (avgProf != null && Math.abs(avgProf - getMental(p, 'professionalism')) >= 1.5 && rng() < 0.08) {
          const step = avgProf > getMental(p, 'professionalism') ? 1 : -1;
          setMental(p, 'professionalism', getMental(p, 'professionalism') + step);
          moved = true;
        }
        if (avgTemp != null && Math.abs(avgTemp - getMental(p, 'temperament')) >= 1.5 && rng() < 0.08) {
          const step = avgTemp > getMental(p, 'temperament') ? 1 : -1;
          setMental(p, 'temperament', getMental(p, 'temperament') + step);
          moved = true;
        }
      }
      if ((p.age ?? 20) >= 25 && rng() < 0.015) {
        const key = rng() < 0.5 ? 'professionalism' : 'temperament';
        const cur = getMental(p, key);
        if (cur < 18) {
          setMental(p, key, cur + 1);
          moved = true;
        }
      }
      if (moved) syncPersonaTags(p);

      if (t === u && personaKnown(W, p)) {
        const label = personalityProfile(p).label;
        if (p._lastArchetype && p._lastArchetype !== label) {
          changed.push({ name: p.name, from: p._lastArchetype, to: label });
          mail(W, `${p.name}'s personality evolved`, `${p.name}'s outlook has shifted from ${p._lastArchetype} to ${label}.`, 'squad');
        }
        p._lastArchetype = label;
      }
    }
  }
  return changed;
}

// ---------- Chemistry: pair values 0-100 between first-team players ----------
const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const pairChem = (t, a, b) => t.chem?.[key(a, b)] ?? 50;
export function teamChem(t) {
  const s = t.starters; let n = 0, c = 0;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { n += pairChem(t, s[i], s[j]); c++; }
  return c ? n / c : 50;
}
// After a game: the five who played grow closer (faster with a leader, and when they win).
export function chemAfterGame(W, t, pids, won) {
  t.chem ??= {};
  const lead = pids.some(id => has(W.players[id] ?? {}, 'leader')) ? 1.3 : 1;
  for (let i = 0; i < pids.length; i++) for (let j = i + 1; j < pids.length; j++) {
    const k = key(pids[i], pids[j]);
    t.chem[k] = clamp(+((t.chem[k] ?? 50) + (0.5 + (won ? 0.4 : 0)) * lead).toFixed(1), 0, 100);
  }
}
// A new arrival starts with low chemistry with everyone at the club.
export function chemJoin(W, t, p) {
  t.chem ??= {}; p.joined = W.year * 400 + W.day; p.benchWeeks = 0; p.promises = []; p.wantsOut = false;
  for (const id of [...t.players, ...t.academy]) if (id !== p.id) t.chem[key(p.id, id)] = 35;
}
// Engine effect: chemistry above/below 50 moves Teamwork by up to ±5 and Decision Making (shot-calling) by up to ±2.
export const chemBonus = t => { const c = teamChem(t); return { teamwork: (c - 50) / 10, decision: (c - 50) / 25 }; };
// Drop chemistry entries for players who left (save size).
export function pruneChem(t) {
  if (!t.chem) return;
  const ids = new Set([...t.players, ...t.academy]);
  for (const k of Object.keys(t.chem)) { const [a, b] = k.split('|'); if (!ids.has(a) || !ids.has(b)) delete t.chem[k]; }
}

// ---------- Status, playing time and promises ----------
// Expected status by overall rank in the first team: 1-2 star, 3-5 starter, 6-8 rotation, rest prospect.
export function statusOf(W, t, p) {
  if (p.squad === 'academy') return 'prospect';
  const rank = teamPlayers(W, t).sort((a, b) => overall(b) - overall(a)).findIndex(x => x.id === p.id);
  return rank < 2 ? 'star' : rank < 5 ? 'starter' : rank < 8 ? 'rotation' : 'prospect';
}
export const STATUS_LABEL = { star: 'Star player', starter: 'First-team regular', rotation: 'Rotation', prospect: 'Prospect' };
export const PROMISES = { start: 'You will start', title: 'We will compete for a title' };
export function addPromises(W, p, promises = []) {
  for (const k of promises) (p.promises ??= []).push({ kind: k, made: W.year * 400 + W.day, year: W.year });
}

// ---------- Weekly: playing time, promises, clashes, personality reveals ----------
export function peopleWeekly(W) {
  const u = userTeam(W), met = [];
  for (const t of W.teams) {
    const mr = moraleRules(t), lost = t.lostWeek; t.lostWeek = false;
    for (const id of t.academy) if (W.players[id]) ensurePeople(W, W.players[id]);
    for (const p of teamPlayers(W, t)) {
      ensurePeople(W, p);
      const starter = t.starters.includes(p.id), st = statusOf(W, t, p);
      p.benchWeeks = starter ? 0 : (p.benchWeeks ?? 0) + 1;
      if (lost && mr.drift && p.morale < 75) p.morale = clamp(p.morale + mr.drift, mr.lo, Math.min(75, mr.hi)); // motivator: bounce back toward 75
      if (!starter && (st === 'star' || st === 'starter')) p.morale = clamp(p.morale - (has(p, 'ambitious') ? 2 : has(p, 'loyal') ? 0.5 : 1), 20, 100);
      if (t !== u) continue;
      // Broken "you will start" promise after 4 weeks on the bench.
      const pr = (p.promises ?? []).find(x => x.kind === 'start' && !x.broken);
      if (pr && p.benchWeeks >= 4 + mr.grace) {
        pr.broken = true; newsBrokenPromise(W, p, t); agentBurn(W, t, p.agentId); p.morale = clamp(p.morale - 15, 20, 100); p.wantsOut = true;
        for (const o of t.starters) if (t.chem) t.chem[key(p.id, o)] = clamp((t.chem[key(p.id, o)] ?? 50) - 8, 0, 100);
        mail(W, `${p.name} feels betrayed`, `You promised ${p.name} a starting spot. After ${4 + mr.grace} weeks on the bench, they want to leave.`, 'squad', { choices: [{ label: 'Put them back in the lineup', act: 'start', pid: p.id }, { label: 'Transfer-list them', act: 'list', pid: p.id }] });
      } else if (!pr && !starter && (st === 'star' || st === 'starter') && p.benchWeeks === 3) {
        mail(W, `${p.name} wants to talk`, `${p.name} expects to be a ${STATUS_LABEL[st].toLowerCase()} and has been on the bench for three weeks.`, 'squad', {
          choices: [{ label: 'Promise a starting spot', act: 'promise', pid: p.id }, { label: 'Tell them to fight for it', act: 'fight', pid: p.id }, { label: 'Transfer-list them', act: 'list', pid: p.id }],
        });
      }
      if (!p.personaKnown && personaKnown(W, p)) { p.personaKnown = true; met.push(`${p.name}: ${p.persona.map(k => PERSONAS[k].split(':')[0]).join(', ')}`); }
    }
    // Clashes: volatile players fall out with team-mates.
    const ps = t.starters.map(id => W.players[id]).filter(Boolean);
    for (const p of ps) {
      if (Math.random() > (has(p, 'volatile') ? 0.06 : 0.008)) continue;
      const o = pick(ps.filter(x => x !== p)); if (!o) continue;
      t.chem ??= {}; t.chem[key(p.id, o.id)] = clamp((t.chem[key(p.id, o.id)] ?? 50) - 15, 0, 100);
      p.morale = clamp(p.morale - 5, 20, 100); o.morale = clamp(o.morale - 5, 20, 100);
      if (t === u) mail(W, `${p.name} and ${o.name} clash`, `A heated argument after scrims. Their chemistry has taken a hit.`, 'squad', {
        choices: [{ label: `Back ${p.name}`, act: 'side', pid: p.id, other: o.id }, { label: `Back ${o.name}`, act: 'side', pid: o.id, other: p.id }, { label: 'Fine them both', act: 'fine', pid: p.id, other: o.id }],
      });
      break;
    }
  }
  if (met.length) mail(W, 'Getting to know the squad', `Staff report on personalities. ${met.join('. ')}.`, 'squad');
}
// Resolve a conversation choice from the inbox.
export function applyChoice(W, msg, i) {
  const c = msg.data?.choices?.[i]; if (!c || msg.data.chosen != null) return null;
  const u = userTeam(W), p = W.players[c.pid]; if (!u || !p) return null;
  const o = c.other && W.players[c.other];
  msg.data.chosen = i;
  switch (c.act) {
    case 'promise': addPromises(W, p, ['start']); p.morale = clamp(p.morale + 8, 20, 100); return `${p.name} is happy, for now. Start them within ${4 + moraleRules(u).grace} weeks.`;
    case 'fight': { const ok = has(p, 'leader') || has(p, 'loyal') || Math.random() < 0.4; p.morale = clamp(p.morale + (ok ? 3 : -8), 20, 100); return ok ? `${p.name} accepts the challenge.` : `${p.name} is not impressed.`; }
    case 'list': p.listed = true; p.morale = clamp(p.morale - 5, 20, 100); return `${p.name} is on the transfer list.`;
    case 'start': if (!u.starters.includes(p.id)) { const slot = u.starters.findIndex(id => W.players[id]?.role === p.role); if (slot >= 0) u.starters[slot] = p.id; } p.morale = clamp(p.morale + 5, 20, 100); p.wantsOut = false; return `${p.name} is back in the lineup.`;
    case 'side': p.morale = clamp(p.morale + 6, 20, 100); o.morale = clamp(o.morale - (has(o, 'volatile') ? 12 : 6), 20, 100); return `You backed ${p.name}. ${o.name} sulks.`;
    case 'fine': for (const x of [p, o]) x.morale = clamp(x.morale - 3, 20, 100); u.chem[key(p.id, o.id)] = clamp((u.chem[key(p.id, o.id)] ?? 50) + 6, 0, 100); return 'Both fined. The air clears a little.';
    case 'health_rest':
    case 'health_push':
    case 'stream_approve':
    case 'stream_decline':
      return applyHealthChoice(W, u, p, c.act);
  }
  return null;
}

// ---------- Team talks (before a series, between games) ----------
export const TALKS = { calm: 'Stay calm, play our game', motivate: 'Believe in yourselves', demand: 'I expect more from you' };
// diff = our series wins minus theirs (0 before the series). Returns one line per player with their reaction.
export function teamTalk(W, t, kind, diff = 0) {
  const out = [];
  for (const id of t.starters) {
    const p = W.players[id]; if (!p) continue;
    ensurePeople(W, p);
    let d = kind === 'calm' ? (diff < 0 ? 4 : 2) : kind === 'motivate' ? (diff < 0 ? 6 : diff > 0 ? 1 : 4) : (diff > 0 ? -4 : 3);
    if (kind === 'demand') d += has(p, 'ambitious') || has(p, 'leader') ? 4 : has(p, 'volatile') ? -6 : 0;
    if (kind === 'demand') d += moraleRules(t).demand;
    if (kind === 'motivate' && has(p, 'lazy')) d -= 2;
    if (has(p, 'volatile')) d *= 1.5;
    d = Math.round(d + rand(-1.5, 1.5));
    p.morale = clamp(p.morale + d, 20, 100);
    out.push({ name: p.name, d, mood: d >= 4 ? 'fired up' : d >= 1 ? 'focused' : d > -3 ? 'unmoved' : 'rattled' });
  }
  return out;
}

// ---------- Rivalries ----------
export const rivalKey = (a, b) => key(a, b);
export const rivalry = (W, a, b) => W.rivals?.[key(a, b)] ?? 0;
export function addRivalry(W, a, b, n) { W.rivals ??= {}; W.rivals[key(a, b)] = Math.min(10, (W.rivals[key(a, b)] ?? 0) + n); }
// Rivalries cool by one point a season.
export function coolRivalries(W) { for (const k of Object.keys(W.rivals ?? {})) if (--W.rivals[k] <= 0) delete W.rivals[k]; }
export const isRivalry = (W, a, b) => rivalry(W, a, b) >= 3;
