// Scrims: dated one-off scrim blocks (Bo3/Bo5), fast-engine simulation, analytics,
// AI weekly booking, and opponent scouting reports.
import { CHAMPS, CHAMP_IDS, ROLES, ATTRS, REGIONS } from './data.js';
import {
  team, userTeam, mail, clamp, overall, coachAttr, TRAITS, weekday, fmtDate, dayOfDate,
} from './world.js';
import { comfortPool, modPower } from './meta.js';
import { newDraft, aiChoice, effProf } from './draft.js';
import { draftPrefs, habitRead, passiveCards, doctrineSharpnessTicks } from './coach.js';
import { chemAfterGame, chemBonus, teamChem, personalityProfile, getMental, has } from './people.js';
import { pocketPicksOf } from './soloq.js';
import { absDay, grind } from './mastery.js';
import { fastMatch } from './fastsim-core.js';
import { runFull } from './engine.ts';
import { doctrineOfPlan } from './strategy.js';

export const SCRIM_MAX_PER_WEEK = 3;
export const SCRIM_FORMATS = [3, 5];
export const SCRIM_SLOTS = ['AM', 'PM'];
export const SCRIM_HISTORY_LIMIT = 60;
export const SCRIM_COND_PER_GAME = 1.5;
export const SCRIM_REPORT_KEEP = 25;

const SCRIM_TOTAL_HISTORY_LIMIT = 120;
const today = absDay;

export const scrimAbsDay = (year, day) => year * 400 + day;

export function ensureScrims(W) {
  if (!W.scrims || typeof W.scrims !== 'object') {
    W.scrims = { bookings: [], history: [], nextId: 1 };
  }
  W.scrims.bookings ??= [];
  W.scrims.history ??= [];
  W.scrims.nextId ??= 1;
  return W.scrims;
}

const daysInYear = y => dayOfDate(y, 12, 1);

function addDays(year, day, offset) {
  let y = year, d = day + offset;
  while (d >= daysInYear(y)) { d -= daysInYear(y); y++; }
  while (d < 0) { y--; d += daysInYear(y); }
  return { year: y, day: d };
}

export function hasOfficialMatchOn(W, teamId, year, day) {
  if (!W?.series || !teamId) return false;
  for (const s of Object.values(W.series)) {
    if (!s || s.winner) continue;
    if (s.a !== teamId && s.b !== teamId) continue;
    const sy = W.comps?.[s.comp]?.year ?? W.year;
    if (sy === year && s.day === day) return true;
  }
  return false;
}

const hasBookingInSlot = (W, teamId, year, day, slot) =>
  (W.scrims?.bookings ?? []).some(
    b => (b.teamA === teamId || b.teamB === teamId) && b.year === year && b.day === day && b.slot === slot,
  );

const bookingsNear = (W, teamId, year, day, span = 6) => {
  const target = scrimAbsDay(year, day);
  return (W.scrims?.bookings ?? []).filter(
    b => (b.teamA === teamId || b.teamB === teamId) && Math.abs(scrimAbsDay(b.year, b.day) - target) <= span,
  ).length;
};

// Partners: willing regional peers within rep - 25 to rep + 15 (or same bootcamp region if applicable).
// Pass an explicit regionPool (used by Auto-Book) to draw opponents from those regions instead.
export const scrimPartners = (W, u, regionPool = null) => {
  const pool = Array.isArray(regionPool) && regionPool.length ? new Set(regionPool) : null;
  return W.teams.filter(t => {
    if (t.id === u.id) return false;
    if (t.rep > u.rep + 15 || t.rep < u.rep - 25) return false;
    if (pool) return pool.has(t.region);
    if (u.region && t.region) {
      return t.region === u.region || (u.bootcamp && t.region === u.bootcamp);
    }
    return true;
  }).sort((a, b) => b.rep - a.rep);
};

export function availableScrimSlots(W, teamId, oppId = null, daysAhead = 10) {
  ensureScrims(W);
  const out = [];
  for (let i = 0; i < daysAhead; i++) {
    const { year, day } = addDays(W.year, W.day, i);
    const dow = weekday(year, day); // 0 Sun .. 6 Sat
    if (hasOfficialMatchOn(W, teamId, year, day)) continue;
    if (oppId && hasOfficialMatchOn(W, oppId, year, day)) continue;
    for (const slot of SCRIM_SLOTS) {
      const takenA = hasBookingInSlot(W, teamId, year, day, slot);
      const takenB = oppId ? hasBookingInSlot(W, oppId, year, day, slot) : false;
      if (takenA || takenB) continue;
      const dateLabel = fmtDate(year, day, { weekday: 'short', day: 'numeric', month: 'short' });
      out.push({
        year,
        day,
        dow,
        slot,
        label: `${dateLabel} · ${slot}`,
        conflict: false,
      });
    }
  }
  return out;
}

export function bookScrim(W, {
  teamA,
  teamB,
  year,
  day,
  slot = 'PM',
  games = 3,
  lineupA = 'starters',
  lineupB = 'starters',
  doctrineA = null,
  picksA = null,
  regionPool = null,
}) {
  const S = ensureScrims(W);
  if (!teamA || !teamB || teamA === teamB) return { ok: false, msg: 'Choose two distinct clubs.' };
  const a = team(W, teamA), b = team(W, teamB);
  if (!a || !b) return { ok: false, msg: 'Club not found.' };
  if (!scrimPartners(W, a, regionPool).some(x => x.id === b.id)) {
    return { ok: false, msg: `${b.name} are not willing to scrim right now.` };
  }
  if (!SCRIM_FORMATS.includes(games)) return { ok: false, msg: 'Scrim format must be 3 or 5 games.' };
  if (!SCRIM_SLOTS.includes(slot)) return { ok: false, msg: 'Slot must be AM or PM.' };
  if (typeof year !== 'number' || typeof day !== 'number') return { ok: false, msg: 'Invalid scrim date.' };
  if (scrimAbsDay(year, day) < scrimAbsDay(W.year, W.day)) {
    return { ok: false, msg: 'Cannot book a scrim in the past.' };
  }
  if (hasOfficialMatchOn(W, teamA, year, day)) {
    return { ok: false, msg: `${a.name} have an official match that day.` };
  }
  if (hasOfficialMatchOn(W, teamB, year, day)) {
    return { ok: false, msg: `${b.name} have an official match that day.` };
  }
  if (hasBookingInSlot(W, teamA, year, day, slot)) {
    return { ok: false, msg: `${a.name} already have a scrim booked in that slot.` };
  }
  if (hasBookingInSlot(W, teamB, year, day, slot)) {
    return { ok: false, msg: `${b.name} already have a scrim booked in that slot.` };
  }
  if (bookingsNear(W, teamA, year, day) >= SCRIM_MAX_PER_WEEK) {
    return { ok: false, msg: `${a.name} reached the ${SCRIM_MAX_PER_WEEK}-scrim weekly cap.` };
  }
  if (bookingsNear(W, teamB, year, day) >= SCRIM_MAX_PER_WEEK) {
    return { ok: false, msg: `${b.name} reached the ${SCRIM_MAX_PER_WEEK}-scrim weekly cap.` };
  }

  let cleanPicksA = null;
  if (Array.isArray(picksA)) {
    const seen = new Set();
    const arr = ROLES.map((_, i) => {
      const id = picksA[i];
      if (!id || !CHAMPS[id] || seen.has(id)) return null;
      seen.add(id);
      return id;
    });
    if (arr.some(Boolean)) cleanPicksA = arr;
  }

  const booking = {
    id: S.nextId++,
    teamA,
    teamB,
    year,
    day,
    slot,
    games,
    lineupA: lineupA === 'mixed' ? 'mixed' : 'starters',
    lineupB: lineupB === 'mixed' ? 'mixed' : 'starters',
    doctrineA: doctrineA ?? null,
    ...(cleanPicksA ? { picksA: cleanPicksA } : {}),
  };
  S.bookings.push(booking);
  const label = `${fmtDate(year, day)} ${slot}`;
  return { ok: true, booking, msg: `Booked ${games}-game scrim vs ${b.name} (${label}).` };
}

export function cancelScrim(W, bookingId, teamId = W.userTeamId) {
  const S = ensureScrims(W);
  const idx = S.bookings.findIndex(b => b.id === bookingId);
  if (idx < 0) return { ok: false, msg: 'Scrim booking not found.' };
  const b = S.bookings[idx];
  if (teamId && b.teamA !== teamId && b.teamB !== teamId) {
    return { ok: false, msg: 'Not authorized to cancel this scrim.' };
  }
  S.bookings.splice(idx, 1);
  return { ok: true, booking: b, msg: 'Scrim booking cancelled.' };
}

export function upcomingScrims(W, teamId) {
  ensureScrims(W);
  const curAbs = scrimAbsDay(W.year, W.day);
  return W.scrims.bookings
    .filter(b => (b.teamA === teamId || b.teamB === teamId) && scrimAbsDay(b.year, b.day) >= curAbs)
    .sort((a, b) => scrimAbsDay(a.year, a.day) - scrimAbsDay(b.year, b.day) || (a.slot === b.slot ? 0 : a.slot === 'AM' ? -1 : 1));
}

// ---------- Lightweight lineup / engine builders (avoids calendar.js cycle) ----------
const isUnavail = p => !!(p?.health?.unavailable && (p.health.daysLeft ?? 0) > 0);
const attrPenalty = p => (p?.health && (p.health.daysLeft ?? 0) > 0 ? (p.health.attrPenalty ?? 0) : 0);

function scrimLineup(W, t, mode) {
  const base = t.starters.map(id => W.players[id]).filter(Boolean);
  if (mode !== 'mixed' || !(t.academy?.length)) return base;
  const line = [...base];
  const acad = t.academy
    .map(id => W.players[id])
    .filter(p => p && !isUnavail(p) && !line.some(x => x.id === p.id))
    .sort((a, b) => overall(b) - overall(a));
  let swaps = 0;
  for (const ap of acad) {
    if (swaps >= 2) break;
    const slot = ROLES.indexOf(ap.role);
    if (slot >= 0 && line[slot] && !t.academy.includes(line[slot].id)) {
      line[slot] = ap;
      swaps++;
    }
  }
  return line;
}

function scrimEnginePlayer(p, slot, champ, t) {
  const pos = p.role === ROLES[slot] ? 1 : 0.88;
  const m = (0.9 + (p.condition ?? 100) * 0.001) * pos * (1 + attrPenalty(p));
  const out = {
    id: p.id,
    name: p.name,
    champ,
    prof: effProf(p, slot, champ),
    morale: p.morale ?? 60,
    persona: p.persona,
    region: p.region,
  };
  const chem = t ? chemBonus(t) : {};
  for (const k of ATTRS) {
    const v = p[k] + (p.traits ?? []).reduce((n, tr) => n + (TRAITS[tr]?.[k] ?? 0), 0) + (chem[k] ?? 0);
    out[k] = clamp(k === 'resilience' || k === 'clutch' ? v : v * m, 1, 99);
  }
  return out;
}

function scrimCoachRating(t) {
  const h = t.staff?.head, s = t.staff?.strategy;
  const hTact = h ? coachAttr(h, 'tactics') : 6;
  const sScore = s ? Math.round(coachAttr(s, 'tactics') * 0.5 + coachAttr(s, 'drafting') * 0.5) : 6;
  return Math.round((hTact * 2 + sScore) / 3);
}

function scrimEngineTeam(t, lineup, picks, plan, isAi = false) {
  return {
    name: t.name,
    color: t.color,
    ai: isAi,
    plan,
    coach: scrimCoachRating(t),
    lineup: lineup.map((p, i) => scrimEnginePlayer(p, i, picks[i], t)),
    cards: passiveCards(t, plan),
  };
}

function draftScrimSide(lineup, taken, patch, rng, preferredPicks = null) {
  const picks = Array(5).fill(null);
  // Lock any explicitly requested test champions first so auto-picks never take them.
  if (Array.isArray(preferredPicks)) {
    for (let slot = 0; slot < 5; slot++) {
      const pref = preferredPicks[slot];
      if (pref && CHAMPS[pref] && !taken.has(pref)) {
        picks[slot] = pref;
        taken.add(pref);
      }
    }
  }
  for (let slot = 0; slot < 5; slot++) {
    if (picks[slot]) continue;
    const p = lineup[slot];
    const role = ROLES[slot];
    const focus = p?.soloqPlan?.champ;
    if (focus && CHAMPS[focus] && !taken.has(focus) && CHAMPS[focus].roles.includes(role) && rng() < 0.65) {
      picks[slot] = focus;
      taken.add(focus);
      continue;
    }
    const cands = CHAMP_IDS.filter(id => !taken.has(id) && CHAMPS[id].roles.includes(role));
    if (!cands.length) {
      const any = CHAMP_IDS.filter(id => !taken.has(id));
      const fallback = any[0] ?? CHAMP_IDS[0];
      picks[slot] = fallback;
      taken.add(fallback);
      continue;
    }
    // Score by comfort mastery + patch mod + mild variance for scrim testing
    cands.sort((a, b) => {
      const sa = (p?.prof?.[a] ?? 0.7) + modPower(patch?.[a]) * 0.8 + (rng() - 0.5) * 0.12;
      const sb = (p?.prof?.[b] ?? 0.7) + modPower(patch?.[b]) * 0.8 + (rng() - 0.5) * 0.12;
      return sb - sa;
    });
    const pickId = cands[0];
    picks[slot] = pickId;
    taken.add(pickId);
  }
  return picks;
}

function pushSharpnessTicks(t, doctrine, games) {
  t.training ??= {};
  const log = t.training.log ?? (t.training.log = []);
  for (const tick of doctrineSharpnessTicks(doctrine, games)) log.push(tick);
  if (log.length > 10) log.splice(0, log.length - 10);
}

function pruneScrimReports(W) {
  const reports = W.reports;
  if (!reports) return;
  const groups = new Map();
  let total = 0;
  for (const [key, r] of Object.entries(reports)) {
    if (!r?.scrim) continue;
    const id = +key;
    const gk = r.scrimId != null ? `sc:${r.scrimId}` : `o:${id}`;
    let grp = groups.get(gk);
    if (!grp) { grp = { ids: [], maxId: id }; groups.set(gk, grp); }
    grp.ids.push(id);
    if (id > grp.maxId) grp.maxId = id;
    total++;
  }
  if (total <= SCRIM_REPORT_KEEP) return;
  const ordered = [...groups.values()].sort((a, b) => a.maxId - b.maxId);
  for (const grp of ordered) {
    if (total <= SCRIM_REPORT_KEEP) break;
    for (const id of grp.ids) delete reports[id];
    total -= grp.ids.length;
  }
}

function pruneHistory(W) {
  const hist = W.scrims.history;
  if (hist.length <= SCRIM_TOTAL_HISTORY_LIMIT) return;
  const uid = W.userTeamId;
  const userItems = [];
  const otherItems = [];
  for (const h of hist) {
    if (h.teamA === uid || h.teamB === uid) userItems.push(h);
    else otherItems.push(h);
  }
  const keepUser = userItems.slice(-SCRIM_HISTORY_LIMIT);
  const keepOther = otherItems.slice(-Math.max(0, SCRIM_TOTAL_HISTORY_LIMIT - keepUser.length));
  W.scrims.history = [...keepOther, ...keepUser].sort((a, b) => a.absDay - b.absDay || a.id - b.id);
}

// ---------- User Auto-Book Scrims ----------
const cleanRegionPool = (t, raw) => {
  const valid = Array.isArray(raw) ? [...new Set(raw.filter(r => REGIONS.includes(r)))] : [];
  if (valid.length) return valid;
  return t?.region && REGIONS.includes(t.region) ? [t.region] : [REGIONS[0]];
};

export function getAutoScrimConfig(t) {
  const raw = t?.training?.autoScrim ?? {};
  const blocks = Math.round(Number(raw.blocksPerWeek));
  return {
    enabled: !!raw.enabled,
    blocksPerWeek: Number.isFinite(blocks) ? Math.min(SCRIM_MAX_PER_WEEK, Math.max(1, blocks)) : 2,
    games: raw.games === 5 ? 5 : 3,
    lineup: raw.lineup === 'mixed' ? 'mixed' : 'starters',
    preferUnscouted: raw.preferUnscouted !== false,
    // Regions Auto-Book may draw scrim opponents from (defaults to the club's home region).
    regionPool: cleanRegionPool(t, raw.regionPool),
  };
}

export function setAutoScrimConfig(t, patch = {}) {
  if (!t) return null;
  t.training ??= {};
  const cur = getAutoScrimConfig(t);
  const blocksRaw = patch.blocksPerWeek != null ? Math.round(Number(patch.blocksPerWeek)) : cur.blocksPerWeek;
  const blocksPerWeek = Number.isFinite(blocksRaw) ? Math.min(SCRIM_MAX_PER_WEEK, Math.max(1, blocksRaw)) : cur.blocksPerWeek;
  const poolPatch = patch.regionPool !== undefined ? patch.regionPool : patch.regions;
  const next = {
    enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled,
    blocksPerWeek,
    games: patch.games != null ? (Number(patch.games) === 5 ? 5 : 3) : cur.games,
    lineup: patch.lineup != null ? (patch.lineup === 'mixed' ? 'mixed' : 'starters') : cur.lineup,
    preferUnscouted: patch.preferUnscouted !== undefined ? !!patch.preferUnscouted : cur.preferUnscouted,
    regionPool: poolPatch !== undefined ? cleanRegionPool(t, poolPatch) : cur.regionPool,
  };
  t.training.autoScrim = next;
  return next;
}

/**
 * Automatically book scrim blocks for the user's club for the upcoming 7 days.
 * Respects blocksPerWeek, avoids official match days / already-booked days,
 * skips if starters' average condition is dangerously low (< 62), and prioritizes
 * unscouted / upcoming opponents.
 */
export function autoBookUserScrims(W, rng = Math.random, { force = false } = {}) {
  ensureScrims(W);
  const u = W.teams.find(t => t.id === W.userTeamId);
  if (!u) return { booked: 0, bookings: [], skippedReason: 'no_team' };
  const cfg = getAutoScrimConfig(u);
  if (!force && !cfg.enabled) return { booked: 0, bookings: [], skippedReason: 'disabled' };

  const curAbs = scrimAbsDay(W.year, W.day);
  const weekBookings = W.scrims.bookings.filter(
    b => (b.teamA === u.id || b.teamB === u.id) && scrimAbsDay(b.year, b.day) >= curAbs && scrimAbsDay(b.year, b.day) < curAbs + 7,
  );
  const need = Math.min(SCRIM_MAX_PER_WEEK, cfg.blocksPerWeek) - weekBookings.length;
  if (need <= 0) return { booked: 0, bookings: [], skippedReason: 'already_full' };

  const starters = (u.starters ?? []).map(id => W.players[id]).filter(Boolean);
  const avgCond = starters.length ? starters.reduce((s, p) => s + (p.condition ?? 100), 0) / starters.length : 100;
  if (!force && avgCond < 62) return { booked: 0, bookings: [], skippedReason: 'low_condition' };

  const partners = scrimPartners(W, u, cfg.regionPool);
  if (!partners.length) return { booked: 0, bookings: [], skippedReason: 'no_partners' };

  // Collect opponents scheduled against user in the next 14 days for scouting priority
  const upcomingOpps = new Set();
  for (let d = 0; d < 14; d++) {
    const dt = addDays(W.year, W.day, d);
    if (dt.year !== W.year) continue;
    for (const sid of W.fixtures?.[dt.day] ?? []) {
      const s = W.series?.[sid];
      if (!s || s.winner) continue;
      if (s.a === u.id) upcomingOpps.add(s.b);
      else if (s.b === u.id) upcomingOpps.add(s.a);
    }
  }

  const usedOpps = new Set(weekBookings.map(b => (b.teamA === u.id ? b.teamB : b.teamA)));
  const usedDays = new Set(weekBookings.map(b => scrimAbsDay(b.year, b.day)));

  const ranked = partners
    .filter(o => !usedOpps.has(o.id))
    .map(o => {
      const scouted = (W.intel?.[o.id] ?? 0) >= curAbs;
      let score = 0;
      if (cfg.preferUnscouted && !scouted) score += upcomingOpps.has(o.id) ? 35 : 20;
      score += Math.max(0, 20 - Math.abs((o.rep ?? 50) - (u.rep ?? 50)) * 0.4);
      score += (o.rep ?? 50) * 0.15;
      score += rng() * 4;
      return { opp: o, score };
    })
    .sort((a, b) => b.score - a.score);

  const created = [];
  for (const { opp } of ranked) {
    if (created.length >= need) break;
    // Prefer weekdays (Mon-Fri) on days without an existing scrim; fall back to any open slot
    const allSlots = availableScrimSlots(W, u.id, opp.id, 7).filter(s => !usedDays.has(scrimAbsDay(s.year, s.day)));
    const weekdaySlots = allSlots.filter(s => s.dow >= 1 && s.dow <= 5);
    const pool = weekdaySlots.length ? weekdaySlots : allSlots;
    if (!pool.length) continue;
    // Prefer PM slots slightly or earliest clean weekday
    const chosen = pool.find(s => s.slot === 'PM') ?? pool[0];
    const res = bookScrim(W, {
      teamA: u.id,
      teamB: opp.id,
      year: chosen.year,
      day: chosen.day,
      slot: chosen.slot,
      games: cfg.games,
      lineupA: cfg.lineup,
      doctrineA: doctrineOfPlan(u.plan),
      regionPool: cfg.regionPool,
    });
    if (res.ok) {
      created.push(res.booking);
      usedOpps.add(opp.id);
      usedDays.add(scrimAbsDay(chosen.year, chosen.day));
    }
  }
  return { booked: created.length, bookings: created };
}

// ---------- AI weekly booking ----------
export function aiBookScrimsWeekly(W, rng = Math.random) {
  ensureScrims(W);
  const candidates = W.teams.filter(t => t.id !== W.userTeamId && (t.tier === 0 || t.tier === 1));
  const curAbs = scrimAbsDay(W.year, W.day);
  let booked = 0;

  for (const t of candidates) {
    const existing = W.scrims.bookings.filter(
      b => (b.teamA === t.id || b.teamB === t.id) && scrimAbsDay(b.year, b.day) >= curAbs && scrimAbsDay(b.year, b.day) < curAbs + 7,
    ).length;
    if (existing >= 1) continue;
    const target = rng() < 0.45 ? 2 : 1;
    const peers = scrimPartners(W, t).filter(o => o.id !== W.userTeamId && (o.tier === 0 || o.tier === 1));
    if (!peers.length) continue;

    for (let k = existing; k < target; k++) {
      const opp = peers[Math.floor(rng() * peers.length)];
      const slots = availableScrimSlots(W, t.id, opp.id, 7).filter(s => s.dow >= 1 && s.dow <= 5);
      if (!slots.length) break;
      const pickSlot = slots[Math.floor(rng() * slots.length)];
      const games = rng() < 0.35 ? 5 : 3;
      const res = bookScrim(W, {
        teamA: t.id,
        teamB: opp.id,
        year: pickSlot.year,
        day: pickSlot.day,
        slot: pickSlot.slot,
        games,
        lineupA: 'starters',
        lineupB: 'starters',
      });
      if (res.ok) booked++;
    }
  }
  return booked;
}

// ---------- Daily scrim execution ----------
export function scrimDaily(W, playingTodayTeamIds = new Set(), rng = Math.random) {
  const S = ensureScrims(W);
  const due = S.bookings.filter(b => b.year === W.year && b.day === W.day);
  if (!due.length) return [];
  S.bookings = S.bookings.filter(b => !(b.year === W.year && b.day === W.day));

  const patch = W.patch?.mods ?? null;
  const curAbs = today(W);
  const uid = W.userTeamId;
  const results = [];

  for (const b of due) {
    const a = team(W, b.teamA), o = team(W, b.teamB);
    if (!a || !o) continue;
    const involvesU = a.id === uid || o.id === uid;
    const conflict = playingTodayTeamIds?.has?.(a.id) || playingTodayTeamIds?.has?.(o.id)
      || hasOfficialMatchOn(W, a.id, W.year, W.day) || hasOfficialMatchOn(W, o.id, W.year, W.day);

    if (conflict) {
      if (involvesU) {
        const opp = a.id === uid ? o : a;
        mail(W, `Scrim vs ${opp.name} cancelled`, `Your ${b.games}-game scrim on ${fmtDate(W.year, W.day)} (${b.slot}) was cancelled because of an official match conflict.`, 'squad');
      }
      continue;
    }

    const lineA = scrimLineup(W, a, b.lineupA);
    const lineB = scrimLineup(W, o, b.lineupB);
    if (lineA.length < 5 || lineB.length < 5) continue;

    const docA = b.doctrineA ?? doctrineOfPlan(a.plan);
    const docB = doctrineOfPlan(o.plan);
    const planA = b.doctrineA ? { ...(a.plan ?? {}), doctrine: docA } : a.plan;
    const planB = o.plan;

    let winsA = 0, winsB = 0;
    const gameRecords = [];
    const scrimReportIds = [];

    for (let g = 0; g < b.games; g++) {
      const taken = new Set();
      const picksA = draftScrimSide(lineA, taken, patch, rng, b.picksA ?? null);
      const picksB = draftScrimSide(lineB, taken, patch, rng, b.picksB ?? null);
      const eA = scrimEngineTeam(a, lineA, picksA, planA, a.id !== uid);
      const eB = scrimEngineTeam(o, lineB, picksB, planB, o.id !== uid);
      const seed = Math.floor(rng() * 2 ** 31) || (g + 1);
      // User scrims run on the full simulation engine (with doctrines & replays stored);
      // background AI-vs-AI scrims stay on fastMatch for speed.
      const sum = involvesU
        ? runFull(eA, eB, seed, { stakes: 0, patch })
        : fastMatch(eA, eB, seed, { stakes: 0, patch });
      if (sum.winner === 0) winsA++;
      else winsB++;

      let reportId = null;
      if (involvesU) {
        W.reports ??= {};
        W.nextGame ??= 1;
        reportId = W.nextGame++;
        let reportSum = sum;
        if (sum.config?.kit_patch) {
          const { kit_patch: _kp, ...restConfig } = sum.config;
          reportSum = { ...sum, config: restConfig };
        }
        W.reports[reportId] = {
          ...reportSum,
          blue: a.id,
          red: o.id,
          comp: null,
          sid: null,
          scrim: true,
          scrimId: b.id,
          scrimGames: scrimReportIds,
          year: W.year,
          day: W.day,
          slot: b.slot,
          picks: [picksA, picksB],
          bans: [[], []],
          pt: W.patch?.id ?? null,
          patchMods: W.patch?.mods ? structuredClone(W.patch.mods) : {},
          event: false,
        };
        scrimReportIds.push(reportId);
      }

      // Mastery grind scaled by FM personality scrimFocus
      lineA.forEach((p, i) => {
        const pf = personalityProfile(p);
        grind(p, picksA[i], curAbs, +(0.45 * pf.scrimFocus).toFixed(3));
      });
      lineB.forEach((p, i) => {
        const pf = personalityProfile(p);
        grind(p, picksB[i], curAbs, +(0.45 * pf.scrimFocus).toFixed(3));
      });

      gameRecords.push({
        winner: sum.winner === 0 ? a.id : o.id,
        duration: Math.round(sum.duration),
        score: sum.score,
        picksA,
        picksB,
        ...(reportId != null ? { reportId } : {}),
        players: sum.players.map(pl => ({
          pid: pl.pid,
          side: pl.side,
          role: pl.role,
          champ: pl.champ,
          k: pl.k,
          d: pl.d,
          a: pl.a,
          rating: +pl.rating.toFixed(2),
        })),
        mvp: sum.mvp,
      });
    }
    if (scrimReportIds.length) {
      const frozenIds = [...scrimReportIds];
      for (const rid of frozenIds) {
        if (W.reports?.[rid]) W.reports[rid].scrimGames = frozenIds;
      }
      pruneScrimReports(W);
    }

    // Condition drain, chemistry, sharpness, and morale/tilt per side
    const sides = [
      { t: a, line: lineA, wins: winsA, losses: winsB, doc: docA, opp: o },
      { t: o, line: lineB, wins: winsB, losses: winsA, doc: docB, opp: a },
    ];
    for (const s of sides) {
      const wonBlock = s.wins > s.losses;
      const heavyLoss = (b.games <= 3 && s.wins === 0) || (b.games >= 5 && s.wins <= 1);
      const hasStabilizer = s.line.some(p => has(p, 'leader') || personalityProfile(p).scrimTilt <= 0.75);

      for (const p of s.line) {
        const prof = getMental(p, 'professionalism');
        const drain = SCRIM_COND_PER_GAME * b.games * (1.15 - prof / 50);
        p.condition = clamp(+((p.condition ?? 100) - drain).toFixed(1), 0, 100);
        if (heavyLoss) {
          const pf = personalityProfile(p);
          if (pf.scrimTilt >= 1.25) {
            const drop = 2 + Math.floor(rng() * 3) - (hasStabilizer ? 1 : 0);
            p.morale = clamp((p.morale ?? 60) - Math.max(1, drop), 0, 100);
          }
        }
      }
      chemAfterGame(W, s.t, s.line.map(p => p.id), wonBlock);
      pushSharpnessTicks(s.t, s.doc, b.games);
    }

    // Intel unlock for user
    if (involvesU) {
      const opp = a.id === uid ? o : a;
      (W.intel ??= {})[opp.id] = curAbs + 60;
    }

    const record = {
      id: b.id,
      year: W.year,
      day: W.day,
      absDay: curAbs,
      slot: b.slot,
      games: b.games,
      teamA: a.id,
      teamB: o.id,
      nameA: a.name,
      nameB: o.name,
      winsA,
      winsB,
      doctrineA: docA,
      doctrineB: docB,
      lineupA: b.lineupA,
      lineupB: b.lineupB,
      intelUnlocked: involvesU ? (a.id === uid ? o.id : a.id) : null,
      sharpnessGained: {
        A: doctrineSharpnessTicks(docA, b.games),
        B: doctrineSharpnessTicks(docB, b.games),
      },
      boxScores: gameRecords,
    };
    S.history.push(record);
    results.push(record);

    if (involvesU) {
      const isA = a.id === uid;
      const opp = isA ? o : a;
      const myW = isA ? winsA : winsB;
      const myL = isA ? winsB : winsA;
      const tag = myW > myL ? 'W' : myW < myL ? 'L' : 'D';
      mail(
        W,
        `Scrims vs ${opp.name}: ${myW}–${myL} ${tag}`,
        `Completed a ${b.games}-game scrim block (${b.slot}) vs ${opp.name}. Sharpness updated, chemistry improved, ${opp.name}'s comfort picks are scouted for 60 days, and full match replays are saved for review.`,
        'squad',
      );
    }
  }

  pruneHistory(W);
  return results;
}

// ---------- Analytics ----------
export function scrimAnalytics(W, teamId, days = 30) {
  ensureScrims(W);
  const cutoff = scrimAbsDay(W.year, W.day) - days;
  const recentBlocks = W.scrims.history
    .filter(h => (h.teamA === teamId || h.teamB === teamId) && h.absDay >= cutoff)
    .sort((a, b) => b.absDay - a.absDay || b.id - a.id);

  let blocks = 0, wins = 0, losses = 0, gameW = 0, gameL = 0;
  let ratingSum = 0, ratingCount = 0;
  const doctrines = {};
  const champMap = new Map();
  const playerMap = new Map();
  const rivalsScoutedSet = new Set();

  for (const h of recentBlocks) {
    blocks++;
    const isA = h.teamA === teamId;
    const side = isA ? 0 : 1;
    const myW = isA ? h.winsA : h.winsB;
    const myL = isA ? h.winsB : h.winsA;
    const oppId = isA ? h.teamB : h.teamA;
    const doc = (isA ? h.doctrineA : h.doctrineB) ?? 'siege';

    gameW += myW;
    gameL += myL;
    if (myW > myL) wins++;
    else if (myL > myW) losses++;
    if (oppId) rivalsScoutedSet.add(oppId);

    const ds = (doctrines[doc] ??= { blocks: 0, wins: 0, gameW: 0, gameL: 0, wr: 0 });
    ds.blocks++;
    if (myW > myL) ds.wins++;
    ds.gameW += myW;
    ds.gameL += myL;
    ds.wr = ds.gameW + ds.gameL ? Math.round((ds.gameW / (ds.gameW + ds.gameL)) * 100) : 0;

    for (const g of h.boxScores ?? []) {
      const wonGame = g.winner === teamId;
      for (const pl of g.players ?? []) {
        if (pl.side !== side) continue;
        ratingSum += pl.rating;
        ratingCount++;

        const cs = champMap.get(pl.champ) ?? { id: pl.champ, gp: 0, w: 0, wr: 0 };
        cs.gp++;
        if (wonGame) cs.w++;
        cs.wr = Math.round((cs.w / cs.gp) * 100);
        champMap.set(pl.champ, cs);

        const ps = playerMap.get(pl.pid) ?? {
          pid: pl.pid,
          role: pl.role,
          gp: 0,
          w: 0,
          mvps: 0,
          k: 0,
          d: 0,
          a: 0,
          ratingSum: 0,
          bestRating: 0,
          champs: new Map(),
        };
        ps.gp++;
        if (wonGame) ps.w++;
        if (g.mvp === pl.pid) ps.mvps++;
        ps.k += pl.k;
        ps.d += pl.d;
        ps.a += pl.a;
        ps.ratingSum += pl.rating;
        if (pl.rating > ps.bestRating) ps.bestRating = pl.rating;
        const pc = ps.champs.get(pl.champ) ?? { id: pl.champ, gp: 0, w: 0, k: 0, d: 0, a: 0, ratingSum: 0 };
        pc.gp++;
        if (wonGame) pc.w++;
        pc.k += pl.k;
        pc.d += pl.d;
        pc.a += pl.a;
        pc.ratingSum += pl.rating;
        ps.champs.set(pl.champ, pc);
        playerMap.set(pl.pid, ps);
      }
    }
  }

  let bestDoctrine = null;
  let bestDocWr = -1;
  for (const [doc, ds] of Object.entries(doctrines)) {
    if (ds.wr > bestDocWr) {
      bestDocWr = ds.wr;
      bestDoctrine = doc;
    }
  }

  const champions = [...champMap.values()].sort((a, b) => b.gp - a.gp || b.wr - a.wr);
  const players = [...playerMap.values()].map(ps => {
    const p = W.players?.[ps.pid];
    const pf = p ? personalityProfile(p) : null;
    const avg = ps.gp ? +(ps.ratingSum / ps.gp).toFixed(2) : 0;
    const wr = ps.gp ? Math.round((ps.w / ps.gp) * 100) : 0;
    const kda = +((ps.k + ps.a) / Math.max(1, ps.d)).toFixed(2);
    const champs = [...ps.champs.values()].map(pc => ({
      id: pc.id,
      gp: pc.gp,
      w: pc.w,
      wr: pc.gp ? Math.round((pc.w / pc.gp) * 100) : 0,
      avgRating: pc.gp ? +(pc.ratingSum / pc.gp).toFixed(2) : 0,
      kda: +((pc.k + pc.a) / Math.max(1, pc.d)).toFixed(2),
      avgK: +(pc.k / Math.max(1, pc.gp)).toFixed(1),
      avgD: +(pc.d / Math.max(1, pc.gp)).toFixed(1),
      avgA: +(pc.a / Math.max(1, pc.gp)).toFixed(1),
    })).sort((a, b) => b.gp - a.gp || b.avgRating - a.avgRating || b.wr - a.wr);
    const bestChamps = champs.slice().sort((a, b) => b.avgRating - a.avgRating || b.wr - a.wr || b.gp - a.gp);
    return {
      pid: ps.pid,
      name: p?.name ?? ps.pid,
      role: p?.role ?? ps.role,
      gp: ps.gp,
      w: ps.w,
      wr,
      mvps: ps.mvps,
      avgRating: avg,
      bestRating: +ps.bestRating.toFixed(2),
      avgK: +(ps.k / Math.max(1, ps.gp)).toFixed(1),
      avgD: +(ps.d / Math.max(1, ps.gp)).toFixed(1),
      avgA: +(ps.a / Math.max(1, ps.gp)).toFixed(1),
      kda,
      champs,
      bestChamps,
      personality: pf ? pf.label : 'Balanced',
      note: pf ? pf.note : '',
    };
  }).sort((a, b) => b.avgRating - a.avgRating || b.gp - a.gp);

  return {
    blocks,
    wins,
    losses,
    gameW,
    gameL,
    wr: gameW + gameL ? Math.round((gameW / (gameW + gameL)) * 100) : 0,
    avgRating: ratingCount ? +(ratingSum / ratingCount).toFixed(2) : 0,
    bestDoctrine,
    doctrines,
    rivalsScouted: rivalsScoutedSet.size,
    champions,
    players,
    recentBlocks,
  };
}

// Compatibility shim: weekly Monday scrims were replaced by dated one-off bookings.
export function scrimWeekly(_W) {
  return;
}

const known = (W, t) => {
  const us = userTeam(W);
  const analystAnalytics = us?.staff?.analyst ? coachAttr(us.staff.analyst, 'analytics') : 0;
  return (W.intel?.[t.id] ?? 0) >= today(W) || (us?.facilities.analytics ?? 0) >= 4 || analystAnalytics >= 15;
};

// What the analysts know about a club: form, plan, recent picks, and comfort picks if scrimmed, level-4 analytics room, or elite analyst (analytics >= 15).
export function scoutReport(W, t) {
  const games = W.games.filter(g => g.blue === t.id || g.red === t.id).slice(-8);
  const counts = {};
  for (const g of games) for (const c of g.picks[g.blue === t.id ? 0 : 1]) counts[c] = (counts[c] ?? 0) + 1;
  const series = Object.values(W.series).filter(s => s.winner && (s.a === t.id || s.b === t.id)).slice(-5);
  const head = t.staff?.head, mine = t.starters.map(id => W.players[id]), us = userTeam(W);
  const analystAnalytics = us?.staff?.analyst ? coachAttr(us.staff.analyst, 'analytics') : 0;
  // Their first three bans against our starters: ban scoring from their side, steady rng, each marked banned.
  const bans = [], d = newDraft();
  if (us) for (let k = 0; k < 3; k++) { const c = aiChoice(d, 0, mine, us.starters.map(id => W.players[id]), () => 0.5, draftPrefs(W, t)); bans.push(c.id); d.bans[0].push(c.id); }
  return {
    coach: head ? { id: head.id, name: head.name, style: head.style } : null, bans,
    ...(analystAnalytics >= 12 && head ? { tags: head.style.cards.tags } : {}),
    form: series.map(s => (s.winner === t.id ? 'W' : 'L')).join(''),
    plan: t.plan?.name ?? 'Standard', chem: Math.round(teamChem(t)),
    reads: habitRead(W, t),
    recent: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ id, n })),
    known: known(W, t),
    players: t.starters.map((id, i) => {
      const p = W.players[id];
      return {
        name: p.name,
        role: ROLES[i],
        ovr: overall(p),
        comfort: known(W, t) ? comfortPool(p).filter(c => CHAMPS[c].roles.includes(ROLES[i])).sort((a, b) => p.prof[b] - p.prof[a]).slice(0, 3) : null,
        pocketPicks: pocketPicksOf(W, p.id),
      };
    }),
  };
}
