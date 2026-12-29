// Regional Solo Queue ladders, amateur prospect pool, daily MMR matchmaking, and offseason reset.
// Additive & lazily initialized on W.soloq (no save-version break). Pure data logic (no DOM).
import { ROLES, ATTRS, CHAMPS, CHAMP_IDS, REGIONS, REGION_INFO, overall, clamp, roleLabel } from './data.js';
import { makePlayer, team, userTeam, mail, TRAITS, rand, randInt, coachAttr } from './world.js';
import { absDay, capProf, grind, styleFits } from './mastery.js';
import { isUnavailable, healthAttrPenalty } from './health.js';
import { fastMatch } from './fastsim-core.js';
import { story } from './news.js';
import { isAcademyPlayer } from './transfers.js';
import { personalityProfile } from './people.js';

export const SOLOQ_LIMITS = { offDay: [0, 8], matchDay: [0, 3], safeOffDay: 4, safeMatchDay: 1, extraCondPerGame: -1.2 };

export const SOLOQ_POLICIES = {
  light:    { id: 'light',    label: 'Light',    desc: 'Reduced SoloQ volume for first-team pros (2 off-day, 0 match-day).', offDay: 2, matchDay: 0, gameMult: 0.5, extraGames: 0, extraCond: 0 },
  standard: { id: 'standard', label: 'Standard', desc: 'Balanced daily SoloQ routine (4 off-day, 1 match-day).', offDay: 4, matchDay: 1, gameMult: 1.0, extraGames: 0, extraCond: 0 },
  grind:    { id: 'grind',    label: 'Grind',    desc: 'High-volume SoloQ grind (6 off-day, 2 match-day) for faster mastery & LP climb.', offDay: 6, matchDay: 2, gameMult: 1.0, extraGames: 2, extraCond: -2 },
};

const AMATEURS_PER_REGION = 70;
const MATCH_RING_LIMIT = 40;
const PLAYER_RECENT_LIMIT = 10;
const CHAMPS_BY_ROLE = Object.fromEntries(
  ROLES.map(r => [r, CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(r))])
);

const chemKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Tier name from LP and optional 1-based regional rank. */
export function soloqTier(lp, rank = null) {
  if (lp >= 1800 && (rank == null || rank <= 30)) return 'Challenger';
  if (lp >= 1400) return 'Grandmaster';
  if (lp >= 1000) return 'Master';
  return 'Diamond';
}

function initialLpFor() {
  return 0;
}

function makeEntry(p, lp) {
  return {
    pid: p.id,
    lp,
    peakLp: lp,
    gp: 0,
    w: 0,
    l: 0,
    streak: 0,
    bestStreak: 0,
    champStats: {},
    prodigy: false,
    lastDay: -1,
    rank1Notified: false,
    scoutTipped: false,
    streakDay: -1,
    recent: [],
  };
}

function makeAmateur(W, region, role, age = null, rng = Math.random) {
  const talent = REGION_INFO[region]?.talent ?? 1.0;
  // Heavily weighted toward 14-17yo uncontracted teens (75% aged 14-17, 25% aged 18-19).
  const a = age ?? (rng() < 0.75 ? 14 + Math.floor(rng() * 4) : 18 + Math.floor(rng() * 2));
  const u = rng();
  let level, potLo, potHi, isMechProdigy = false;
  if (u < 0.09) {
    // Minority (~9%): mechanical SoloQ prodigy — cracked hands + 1-2 S-tier pocket picks, raw pro macro.
    level = rand(50, 62) * talent;
    potLo = 86; potHi = 96;
    isMechProdigy = true;
  } else if (u < 0.38) {
    // Solid prospect
    level = rand(40, 54) * talent;
    potLo = 72; potHi = 84;
  } else {
    // Regional ladder grinder
    level = rand(30, 47) * talent;
    potLo = 54; potHi = 72;
  }
  const p = makePlayer(W, clamp(level, 26, 70), role, a, region);
  if (isMechProdigy) {
    const mechBoost = 76 + rng() * 14 * Math.min(1.1, talent);
    p.aim = Math.round(clamp(mechBoost + (rng() - 0.5) * 6, 74, 94));
    p.reflexes = Math.round(clamp(mechBoost + (rng() - 0.5) * 6, 74, 94));
    p.execution = Math.round(clamp(mechBoost + (rng() - 0.5) * 6, 74, 94));
    // Raw macro / pro stage readiness
    p.decision = Math.round(clamp(44 + rng() * 18, 40, 64));
    p.teamwork = Math.round(clamp(44 + rng() * 16, 40, 62));
    p.positioning = Math.round(clamp(48 + rng() * 18, 44, 68));
    p.resilience = Math.round(clamp(44 + rng() * 18, 40, 64));
    // 1-2 S-tier SoloQ pocket champions
    const pool = CHAMPS_BY_ROLE[role] ?? CHAMP_IDS;
    const nPockets = rng() < 0.5 ? 2 : 1;
    for (let i = 0; i < nPockets && i < pool.length; i++) {
      const c = pool[Math.floor(rng() * pool.length)];
      p.prof[c] = +(1.08 + rng() * 0.1).toFixed(3);
    }
    capProf(p, absDay(W)); // after attributes are final
  }
  const ov = overall(p);
  p.potential = Math.round(clamp(potLo + rng() * (potHi - potLo), Math.min(96, ov + 4), 96));
  p.amateur = true;
  p.teamId = null;
  p.squad = null;
  return p;
}

function homeRegionOf(W, p, teamMap) {
  if (p.teamId) {
    const t = teamMap ? teamMap.get(p.teamId) : team(W, p.teamId);
    if (t?.region) return t.region;
  }
  return REGIONS.includes(p.region) ? p.region : REGIONS[0];
}

/** Lazily initialize W.soloq, 5 regional ladders, and ~30 uncontracted amateurs per region. */
export function ensureSoloQ(W, _bootcamp = null) {
  const sq = (W.soloq ??= {
    ladders: {},
    matches: {},
    amateurs: [],
    policy: 'standard',
    bootcampRegion: null,
    nextMatchId: 0,
    lastScoutTipDay: -999,
  });
  sq.ladders ??= {};
  sq.matches ??= {};
  sq.amateurs ??= [];
  if (!SOLOQ_POLICIES[sq.policy] && sq.policy !== 'custom') sq.policy = 'standard';
  sq.nextMatchId ??= 0;
  sq.lastScoutTipDay ??= -999;

  for (const r of REGIONS) {
    sq.ladders[r] ??= {};
    sq.matches[r] ??= [];
  }

  // Prune any amateurs that are retired or signed to a club from the unsigned amateur list.
  sq.amateurs = sq.amateurs.filter(pid => {
    const p = W.players[pid];
    return p && !p.retired && p.amateur && !p.teamId;
  });

  // Seed up to AMATEURS_PER_REGION (30) unsigned amateurs per region, balanced across roles.
  const byRegion = Object.fromEntries(REGIONS.map(r => [r, []]));
  for (const pid of sq.amateurs) {
    const p = W.players[pid];
    if (p && byRegion[p.region]) byRegion[p.region].push(p);
  }
  for (const r of REGIONS) {
    const existing = byRegion[r];
    if (existing.length < AMATEURS_PER_REGION) {
      const roleCounts = Object.fromEntries(ROLES.map(role => [role, 0]));
      for (const p of existing) if (roleCounts[p.role] != null) roleCounts[p.role]++;
      const needed = AMATEURS_PER_REGION - existing.length;
      for (let i = 0; i < needed; i++) {
        // Pick the least-populated role in this region
        let bestRole = ROLES[0], minC = Infinity;
        for (const role of ROLES) {
          if (roleCounts[role] < minC) { minC = roleCounts[role]; bestRole = role; }
        }
        const p = makeAmateur(W, r, bestRole, null);
        roleCounts[bestRole]++;
        sq.amateurs.push(p.id);
        sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p));
      }
    }
  }

  // Ensure every active player has an entry in their home region ladder (and prune stale old-region entries when not bootcamping).
  const bootcamp = _bootcamp ?? activeBootcamp(W, sq);
  for (const pid in W.players) {
    const p = W.players[pid];
    if (!p || p.retired) continue;
    const r = homeRegionOf(W, p);
    if (!sq.ladders[r][p.id]) {
      sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p));
    }
    const bcReg = bootcamp && p.teamId && bootcamp.teams.has(p.teamId) ? bootcamp.region : null;
    for (const otherR of REGIONS) {
      if (otherR !== r && otherR !== bcReg && sq.ladders[otherR]?.[p.id]) {
        delete sq.ladders[otherR][p.id];
      }
    }
  }

  return sq;
}

/** Move a player's SoloQ ladder presence when they sign for a club in a new region (prevents ghost entries). */
export function migrateSoloqPlayer(W, p, newRegion) {
  if (!W?.soloq?.ladders || !p || !REGIONS.includes(newRegion)) return;
  const sq = W.soloq;
  let prevEntry = null;
  for (const r of REGIONS) {
    if (r === newRegion) continue;
    if (sq.ladders[r]?.[p.id]) {
      if (!prevEntry || (sq.ladders[r][p.id].gp ?? 0) > (prevEntry.gp ?? 0)) {
        prevEntry = sq.ladders[r][p.id];
      }
      delete sq.ladders[r][p.id];
    }
  }
  if (!sq.ladders[newRegion][p.id]) {
    const fresh = makeEntry(p, 0);
    if (prevEntry) {
      fresh.champStats = { ...(prevEntry.champStats ?? {}) };
      fresh.prodigy = !!prevEntry.prodigy;
      fresh.recent = Array.isArray(prevEntry.recent) ? prevEntry.recent.slice(0, PLAYER_RECENT_LIMIT) : [];
    }
    sq.ladders[newRegion][p.id] = fresh;
  }
}

/** Default per-player SoloQ plan based on pro vs academy/youth status. */
export function defaultSoloqPlan(p, _W = null) {
  const isAcademyOrYouth = !!(p?.amateur || isAcademyPlayer(p) || (p?.age ?? 22) <= 20);
  return {
    champ: null,
    offDay: isAcademyOrYouth ? 6 : 4,
    matchDay: isAcademyOrYouth ? 2 : 1,
  };
}

/** Normalized per-player SoloQ plan merging `p.soloqPlan` over defaults. */
export function getSoloqPlan(p, W = null) {
  const base = defaultSoloqPlan(p, W);
  const raw = p?.soloqPlan;
  if (!raw || typeof raw !== 'object') return base;
  const champ = raw.champ && CHAMP_IDS.includes(raw.champ) ? raw.champ : null;
  const offDay = Number.isFinite(Number(raw.offDay))
    ? clamp(Math.round(Number(raw.offDay)), SOLOQ_LIMITS.offDay[0], SOLOQ_LIMITS.offDay[1])
    : base.offDay;
  const matchDay = Number.isFinite(Number(raw.matchDay))
    ? clamp(Math.round(Number(raw.matchDay)), SOLOQ_LIMITS.matchDay[0], SOLOQ_LIMITS.matchDay[1])
    : base.matchDay;
  return { champ, offDay, matchDay };
}

/** Update a player's SoloQ plan (champion focus & daily game targets). */
export function setSoloqPlan(W, pid, patch = {}) {
  const p = W?.players?.[pid];
  if (!p) return { ok: false, msg: 'Player not found.' };
  const next = getSoloqPlan(p, W);
  let volumeChanged = false;

  if ('champ' in patch) {
    if (patch.champ === null || patch.champ === '') {
      next.champ = null;
    } else if (CHAMP_IDS.includes(patch.champ)) {
      next.champ = patch.champ;
    } else {
      return { ok: false, msg: `Invalid champion: ${patch.champ}` };
    }
  }
  if ('offDay' in patch && patch.offDay != null) {
    const raw = Number(patch.offDay);
    if (!Number.isFinite(raw)) return { ok: false, msg: 'Invalid offDay value.' };
    const v = clamp(Math.round(raw), SOLOQ_LIMITS.offDay[0], SOLOQ_LIMITS.offDay[1]);
    if (v !== next.offDay) volumeChanged = true;
    next.offDay = v;
  }
  if ('matchDay' in patch && patch.matchDay != null) {
    const raw = Number(patch.matchDay);
    if (!Number.isFinite(raw)) return { ok: false, msg: 'Invalid matchDay value.' };
    const v = clamp(Math.round(raw), SOLOQ_LIMITS.matchDay[0], SOLOQ_LIMITS.matchDay[1]);
    if (v !== next.matchDay) volumeChanged = true;
    next.matchDay = v;
  }

  p.soloqPlan = next;
  if (volumeChanged && W.userTeamId && p.teamId === W.userTeamId) {
    const sq = ensureSoloQ(W);
    sq.policy = 'custom';
  }
  return { ok: true, plan: next };
}

/** Batch-apply a SoloQ volume preset ('light' | 'standard' | 'grind') to user first-team players while preserving champion focus. */
export function applyTeamSoloqPreset(W, presetId) {
  const sq = ensureSoloQ(W);
  const preset = SOLOQ_POLICIES[presetId];
  if (!preset) throw new Error(`Invalid SoloQ policy: ${presetId}`);
  sq.policy = presetId;
  const u = userTeam(W);
  if (u) {
    for (const pid of u.players ?? []) {
      const p = W.players[pid];
      if (!p) continue;
      const cur = getSoloqPlan(p, W);
      p.soloqPlan = { champ: cur.champ, offDay: preset.offDay, matchDay: preset.matchDay };
    }
  }
  return sq.policy;
}

/** Update user club's SoloQ policy ('light' | 'standard' | 'grind'). */
export function setSoloqPolicy(W, policy) {
  return applyTeamSoloqPreset(W, policy);
}

function patchScore(id, mods) {
  const m = mods?.[id];
  return m ? (m.hp ?? 0) + (m.atk ?? 0) - (m.cd ?? 0) : 0;
}

function focusChampOf(p) {
  const c = p?.soloqPlan?.champ;
  if (c && CHAMP_IDS.includes(c)) return c;
  return CHAMP_IDS.includes(p?.focus) ? p.focus : null;
}

function pickSoloqChamp(p, role, taken, patchMods, rng) {
  const pool = CHAMPS_BY_ROLE[role].filter(id => !taken.has(id));
  const cands = pool.length ? pool : CHAMP_IDS.filter(id => !taken.has(id));
  if (!cands.length) return CHAMPS_BY_ROLE[role][0];

  const focusChamp = focusChampOf(p);
  const focusAvailable = !!(focusChamp && cands.includes(focusChamp));

  // 15% limit-testing chance (halved to 7.5% when focusChamp is set & available).
  const limitTestChance = focusAvailable ? 0.075 : 0.15;
  if (rng() < limitTestChance) {
    return cands[Math.floor(rng() * cands.length)];
  }

  let best = cands[0], bestSc = -Infinity;
  for (const id of cands) {
    const prof = p.prof?.[id] ?? 0.7;
    const focusBonus = focusChamp === id ? 0.55 : 0;
    const metaBonus = patchScore(id, patchMods) * 1.5;
    const sc = prof + focusBonus + metaBonus + (styleFits(p, id) ? 0.08 : 0) + rng() * 0.12;
    if (sc > bestSc) { bestSc = sc; best = id; }
  }
  return best;
}

function soloqEnginePlayer(p, slot, champ, entry = null, pers = null) {
  const pProf = pers ?? personalityProfile(p);
  const tilted = !!(entry && entry.streak <= -3 && pProf.scrimTilt >= 1.25);
  const tiltMult = tilted ? 0.97 : 1;
  const pos = p.role === ROLES[slot] ? 1 : 0.88;
  const m = (0.9 + (p.condition ?? 100) * 0.001) * pos * (1 + healthAttrPenalty(p)) * tiltMult;
  const out = {
    id: p.id,
    name: p.name,
    champ,
    prof: p.prof?.[champ] ?? 0.7,
    morale: p.morale ?? 60,
    region: p.region,
    persona: p.persona,
  };
  const traits = p.traits ?? [];
  for (const k of ATTRS) {
    let v = p[k] ?? 50;
    for (const tr of traits) v += TRAITS[tr]?.[k] ?? 0;
    out[k] = clamp(k === 'resilience' || k === 'clutch' ? v : v * m, 1, 99);
  }
  return out;
}

function sideComms(sideItems) {
  const byRegion = {};
  let leader = false;
  for (const item of sideItems) {
    const r = item.p.region;
    if (r) byRegion[r] = (byRegion[r] ?? 0) + 1;
    if (Array.isArray(item.p.persona) && item.p.persona.includes('leader')) leader = true;
  }
  const maxReg = Object.values(byRegion).reduce((a, b) => Math.max(a, b), 0);
  const sharedRegion = sideItems.length ? maxReg / sideItems.length : 0.5;
  return { comms: { duos: 0, sharedRegion, leader } };
}

/**
 * Explicit user bootcamp region (W.soloq.bootcampRegion). International competitions no longer
 * auto-route attending clubs into a host region: those clubs stay on their home ladders and are
 * locked out of SoloQ while the event is active.
 */
function activeBootcamp(W, sq) {
  if (!sq.bootcampRegion || !REGIONS.includes(sq.bootcampRegion)) return null;
  const teams = new Set();
  if (W.userTeamId) teams.add(W.userTeamId);
  return teams.size > 0 ? { region: sq.bootcampRegion, teams } : null;
}

/** Club team IDs currently attending an active international competition. */
function activeIntlTeamIds(W) {
  const ids = new Set();
  for (const c of Object.values(W.comps ?? {})) {
    if (c && c.kind === 'intl' && !c.done) {
      for (const tid of c.teams ?? []) ids.add(tid);
    }
  }
  return ids;
}

/** Player IDs called up to any nation in an active World Cup edition. */
function activeWorldCupPlayerIds(W) {
  const ids = new Set();
  const editions = W.worldcup?.editions ?? {};
  const wcComps = Object.values(W.comps ?? {}).filter(c => c && (c.kind === 'worldcup' || c.kind === 'wc-playin'));
  const active = wcComps.filter(c => !c.done);
  const editionsToLock = [];
  if (wcComps.length) {
    if (!active.length) return ids; // every World Cup comp is done -> release all call-ups
    for (const c of active) {
      const ed = editions[c.year] ?? editions[W.year] ?? Object.values(editions).find(e => e && e.year === c.year);
      if (ed) editionsToLock.push(ed);
    }
  } else {
    // Saves/tests without explicit comp records: lock the current active edition while it is in progress.
    const ed = editions[W.year];
    if (ed?.nations && Object.keys(ed.nations).length && !['done', 'coaches'].includes(ed.phase)) editionsToLock.push(ed);
  }
  for (const ed of editionsToLock) {
    for (const n of Object.values(ed.nations ?? {})) {
      for (const pid of n?.players ?? []) ids.add(pid);
    }
  }
  return ids;
}

/** SoloQ lock status: attending international clubs and called-up World Cup players cannot play. */
export function soloqLockedPlayers(W) {
  const teamIds = activeIntlTeamIds(W);
  const playerIds = activeWorldCupPlayerIds(W);
  return {
    teamIds,
    playerIds,
    isLocked: p => !!(p && ((p.teamId && teamIds.has(p.teamId)) || playerIds.has(p.id))),
  };
}

/**
 * Simulate one full day of regional Solo Queue across all 5 regions.
 * - Pros (Tier 0/1 first team): 3–4 games on rest days, 0–1 on match days.
 * - Academy, young (<=20), amateurs: 6–7 games/day.
 * - Unavailable players skip queuing, EXCEPT visa_delay players who CAN still grind SoloQ.
 */
export function soloqDaily(W, playingTodayTeamIds = new Set(), rng = Math.random) {
  const bootcamp = W.soloq ? activeBootcamp(W, W.soloq) : null;
  const sq = ensureSoloQ(W, bootcamp);
  const playing = playingTodayTeamIds instanceof Set ? playingTodayTeamIds : new Set(playingTodayTeamIds ?? []);
  const policy = SOLOQ_POLICIES[sq.policy] ?? SOLOQ_POLICIES.standard;
  const activeBc = bootcamp ?? activeBootcamp(W, sq);
  const locked = soloqLockedPlayers(W);
  const patchMods = W.patch?.mods ?? null;

  // Build per-region queues grouped by role.
  const queues = Object.fromEntries(REGIONS.map(r => [r, Object.fromEntries(ROLES.map(role => [role, []]))]));

  for (const pid in W.players) {
    const p = W.players[pid];
    if (!p || p.retired) continue;
    // Attending international clubs and World Cup call-ups are locked out of SoloQ for the event.
    if (locked.isLocked(p)) continue;
    // Skip unavailable players EXCEPT visa_delay.
    if (isUnavailable(p) && p.health?.id !== 'visa_delay') continue;

    const t = p.teamId ? team(W, p.teamId) : null;
    const isPro = !!(t && t.tier <= 1 && p.squad !== 'academy' && !p.loan?.academy);
    const isYouthOrAmateur = !!(p.amateur || isAcademyPlayer(p) || (p.age ?? 22) <= 20);
    const isPlayingToday = !!(p.teamId && playing.has(p.teamId));
    const isUserPlayer = !!(p.teamId && p.teamId === W.userTeamId);
    const hasExplicitPlan = !!(p.soloqPlan && typeof p.soloqPlan === 'object');
    const pers = personalityProfile(p);

    let games = 0;
    if (isUserPlayer || hasExplicitPlan) {
      const plan = getSoloqPlan(p, W);
      const target = isPlayingToday ? plan.matchDay : plan.offDay;
      const maxGames = isPlayingToday ? SOLOQ_LIMITS.matchDay[1] : SOLOQ_LIMITS.offDay[1];
      games = target;
      if (pers.soloqCompliance < 1) {
        const skipChance = clamp(1 - pers.soloqCompliance, 0, 0.4);
        let kept = 0;
        for (let g = 0; g < target; g++) {
          if (rng() >= skipChance) kept++;
        }
        games = kept;
      } else if (pers.soloqCompliance > 1.05 && target > 0) {
        if (rng() < (pers.soloqCompliance - 1) * 3) {
          games = Math.min(maxGames, games + 1);
        }
      }
    } else if (isPro) {
      // Pros: varied 0-4 games on rest days, 0-1 on match days, modulated by personality compliance.
      const base = isPlayingToday ? (rng() < 0.45 ? 1 : 0) : Math.floor(rng() * 5);
      games = Math.round(base * pers.soloqCompliance);
    } else if (isYouthOrAmateur) {
      // Amateurs, academy & young grinders: varied 0-7 games on rest days (0-2 on match days).
      const base = isPlayingToday ? Math.floor(rng() * 3) : Math.floor(rng() * 8);
      games = Math.round(base * pers.soloqCompliance);
    } else {
      const base = isPlayingToday ? (rng() < 0.45 ? 1 : 0) : Math.floor(rng() * 5);
      games = Math.round(base * pers.soloqCompliance);
    }

    // Extra condition drain for user/pro players exceeding safe daily volume.
    if (isUserPlayer || isPro) {
      const safeLimit = isPlayingToday ? SOLOQ_LIMITS.safeMatchDay : SOLOQ_LIMITS.safeOffDay;
      const extra = Math.max(0, games - safeLimit);
      if (extra > 0) {
        p.condition = clamp((p.condition ?? 90) + extra * SOLOQ_LIMITS.extraCondPerGame, 20, 100);
      }
    }

    if (games <= 0) continue;

    const qRegion = (activeBc && p.teamId && activeBc.teams.has(p.teamId))
      ? activeBc.region
      : homeRegionOf(W, p);
    const ladder = sq.ladders[qRegion];
    const entry = (ladder[p.id] ??= makeEntry(p, initialLpFor(p, rng)));
    const role = ROLES.includes(p.role) ? p.role : ROLES[0];

    queues[qRegion][role].push({
      pid: p.id,
      p,
      entry,
      pers,
      role,
      teamId: p.teamId ?? null,
      gamesLeft: games,
      sortKey: 0,
    });
  }

  let totalMatches = 0;
  const byRegion = {};

  for (const region of REGIONS) {
    const rQueue = queues[region];
    const matchRing = sq.matches[region];
    let regionMatches = 0;

    // Run matchmaking round by round (max 9 rounds covers grind policy 4+2=6 and amateurs 7).
    for (let round = 0; round < 9; round++) {
      let totalActive = 0;
      const activeByRole = new Array(5);
      for (let ri = 0; ri < 5; ri++) {
        const filtered = rQueue[ROLES[ri]].filter(x => x.gamesLeft > 0);
        rQueue[ROLES[ri]] = filtered;
        activeByRole[ri] = filtered.slice();
        totalActive += filtered.length;
      }
      if (totalActive < 10) break;

      // Light autofill: only bridge small role deficits (at most 1 pair above strict on-role minPairs)
      // with reduced probability, preferring lower-LP amateurs over pros and protecting the user's squad.
      const strictMinPairs = Math.min(...activeByRole.map(list => Math.floor(list.length / 2)));
      const totalPairs = Math.floor(totalActive / 10);
      const maxFillPairs = Math.min(totalPairs, strictMinPairs + (rng() < 0.35 ? 1 : 0));
      if (maxFillPairs > strictMinPairs) {
        const targetPerRole = maxFillPairs * 2;
        const fillPriority = item =>
          (item.teamId === W.userTeamId ? 10000 : 0) +
          (item.p.amateur ? 0 : 2000) +
          (focusChampOf(item.p) ? 500 : 0) +
          (item.entry.lp ?? 0) * 0.1;
        for (let ri = 0; ri < 5; ri++) {
          while (activeByRole[ri].length < targetPerRole) {
            let donor = -1, bestLen = targetPerRole;
            for (let j = 0; j < 5; j++) {
              if (j !== ri && activeByRole[j].length > bestLen) { bestLen = activeByRole[j].length; donor = j; }
            }
            if (donor < 0) break;
            // Pick the lowest-priority candidate in the donor role; never autofill the user's own players.
            let pickIdx = -1, bestPri = Infinity;
            const dList = activeByRole[donor];
            for (let k = 0; k < dList.length; k++) {
              if (dList[k].teamId === W.userTeamId) continue;
              const pri = fillPriority(dList[k]);
              if (pri < bestPri) { bestPri = pri; pickIdx = k; }
            }
            if (pickIdx < 0) break;
            const [moved] = dList.splice(pickIdx, 1);
            activeByRole[ri].push(moved);
          }
        }
      }

      let minPairs = Infinity;
      for (let ri = 0; ri < 5; ri++) {
        const list = activeByRole[ri];
        if (list.length < 2) { minPairs = 0; break; }
        for (const x of list) x.sortKey = x.entry.lp + (rng() - 0.5) * 70;
        list.sort((a, b) => b.sortKey - a.sortKey);
        const pairs = Math.floor(list.length / 2);
        if (pairs < minPairs) minPairs = pairs;
      }
      if (minPairs <= 0) break;

      for (let m = 0; m < minPairs; m++) {
        // Pull 2 players per role within tight LP band.
        const rolePairs = [];
        for (let ri = 0; ri < 5; ri++) {
          const a = activeByRole[ri][2 * m];
          const b = activeByRole[ri][2 * m + 1];
          a.gamesLeft--;
          b.gamesLeft--;
          rolePairs.push([a, b]);
        }

        // Pure 10-solo matchmaking: balance Blue (0) and Red (1) strictly by LP (largest gap first).
        const blue = new Array(5);
        const red = new Array(5);
        let blueLp = 0, redLp = 0;
        const order = [0, 1, 2, 3, 4].sort((i, j) =>
          Math.abs(rolePairs[j][0].entry.lp - rolePairs[j][1].entry.lp) -
          Math.abs(rolePairs[i][0].entry.lp - rolePairs[i][1].entry.lp)
        );
        for (const ri of order) {
          const [a, b] = rolePairs[ri];
          const hi = a.entry.lp >= b.entry.lp ? a : b;
          const lo = hi === a ? b : a;
          const hiToBlue = blueLp < redLp || (blueLp === redLp && rng() < 0.5);
          if (hiToBlue) {
            blue[ri] = hi; red[ri] = lo;
            blueLp += hi.entry.lp; redLp += lo.entry.lp;
          } else {
            red[ri] = hi; blue[ri] = lo;
            redLp += hi.entry.lp; blueLp += lo.entry.lp;
          }
        }

        // Draft role-valid champions without duplicates.
        const taken = new Set();
        const blueLineup = new Array(5);
        const redLineup = new Array(5);
        for (let ri = 0; ri < 5; ri++) {
          const cb = pickSoloqChamp(blue[ri].p, ROLES[ri], taken, patchMods, rng);
          taken.add(cb);
          blueLineup[ri] = soloqEnginePlayer(blue[ri].p, ri, cb, blue[ri].entry, blue[ri].pers);

          const cr = pickSoloqChamp(red[ri].p, ROLES[ri], taken, patchMods, rng);
          taken.add(cr);
          redLineup[ri] = soloqEnginePlayer(red[ri].p, ri, cr, red[ri].entry, red[ri].pers);
        }

        const blueC = sideComms(blue);
        const redC = sideComms(red);
        const teamA = { name: `${region} Blue`, coach: 10, lineup: blueLineup, comms: blueC.comms };
        const teamB = { name: `${region} Red`, coach: 10, lineup: redLineup, comms: redC.comms };
        const seed = Math.floor(rng() * 0x7fffffff) || 1;
        const sum = fastMatch(teamA, teamB, seed, { soloq: true, patch: patchMods });

        // LP updates, champion mastery, duo chemistry, and prodigy flags.
        const blueAvgLp = blueLp / 5;
        const redAvgLp = redLp / 5;
        const avgLp = Math.round((blueAvgLp + redAvgLp) / 2);
        const expBlue = 1 / (1 + 10 ** ((redAvgLp - blueAvgLp) / 400));
        const allItems = [...blue, ...red];
        const compactPlayers = new Array(10);

        for (let i = 0; i < sum.players.length; i++) {
          const pl = sum.players[i];
          const item = allItems[i];
          const entry = item.entry;
          const p = item.p;
          const won = pl.side === sum.winner;
          const expWin = pl.side === 0 ? expBlue : 1 - expBlue;

          // Base ±22 LP adjusted by underdog factor + individual performance.
          const baseDelta = won
            ? Math.round(22 * (1 + (0.5 - expWin) * 0.5))
            : -Math.round(22 * (1 + (expWin - 0.5) * 0.5));
          const perfAdj = (pl.pid === sum.mvp || pl.rating >= 8.5) ? 4 : (pl.rating < 4.5 ? -3 : 0);
          const lpDelta = baseDelta + perfAdj;

          entry.lp = Math.max(0, entry.lp + lpDelta);
          if (entry.lp > (entry.peakLp ?? 0)) entry.peakLp = entry.lp;
          entry.gp++;
          if (won) entry.w++; else entry.l++;
          entry.streak = won ? Math.max(0, entry.streak) + 1 : Math.min(0, entry.streak) - 1;
          if (entry.streak > (entry.bestStreak ?? 0)) entry.bestStreak = entry.streak;
          entry.lastDay = W.day;

          const cs = (entry.champStats[pl.champ] ??= { gp: 0, w: 0 });
          cs.gp++;
          if (won) cs.w++;

          // Champion mastery gain (diminishing toward ceiling; focus champ & personality trainEff boost).
          p.prof ??= {};
          const focusChamp = focusChampOf(p);
          const masteryMult = (pl.champ === focusChamp ? 1.35 : 1) * item.pers.trainEff;
          grind(p, pl.champ, absDay(W), masteryMult);

          // Prodigy signal for rising amateurs.
          if (p.amateur && entry.gp >= 10 && (entry.lp >= 1400 || entry.w / entry.gp >= 0.58)) {
            entry.prodigy = true;
          }

          // Per-player last 10 SoloQ match history (newest first).
          const rec = (entry.recent ??= []);
          rec.unshift([W.year, W.day, won ? 1 : 0, pl.role, pl.champ, pl.k, pl.d, pl.a, pl.rating, lpDelta, pl.pid === sum.mvp ? 1 : 0]);
          if (rec.length > PLAYER_RECENT_LIMIT) rec.length = PLAYER_RECENT_LIMIT;

          compactPlayers[i] = [pl.pid, pl.side, pl.role, pl.champ, pl.k, pl.d, pl.a, pl.rating, lpDelta];
        }

        // Ring buffer: store last 40 compact match summaries per region (newest first).
        matchRing.unshift({
          id: ++sq.nextMatchId,
          year: W.year,
          day: W.day,
          region,
          dur: Math.round(sum.duration),
          winner: sum.winner,
          avgLp,
          mvp: sum.mvp,
          players: compactPlayers,
        });
        if (matchRing.length > MATCH_RING_LIMIT) matchRing.length = MATCH_RING_LIMIT;

        regionMatches++;
        totalMatches++;
      }
    }

    byRegion[region] = regionMatches;

    // End-of-day region signals: Rank 1 morale + news, 5-win streaks, and scout tips.
    const ladder = sq.ladders[region];
    let topEntry = null;
    for (const entry of Object.values(ladder)) {
      const p = W.players[entry.pid];
      if (!p || p.retired || locked.isLocked(p)) continue;
      if (entry.gp > 0 && (!topEntry || entry.lp > topEntry.lp)) topEntry = entry;

      // 5-win streak signal for user players or top pros
      if (entry.streak >= 5 && entry.streak % 5 === 0 && entry.streakDay !== W.day) {
        const isUser = p.teamId && p.teamId === W.userTeamId;
        if (isUser || overall(p) >= 72) {
          entry.streakDay = W.day;
          p.morale = clamp((p.morale ?? 60) + 2, 20, 100);
          if (isUser) {
            story(
              W, 'soloq', 32,
              `${p.name} on a ${entry.streak}-game SoloQ win streak`,
              `${p.name} is tearing up the ${REGION_INFO[region].league} ladder (${entry.lp} LP, ${entry.streak}W streak).`,
              { clubs: [p.teamId], players: [p.id], tone: 1 }
            );
          }
        }
      }
    }

    if (topEntry && !topEntry.rank1Notified) {
      const p = W.players[topEntry.pid];
      const isUser = p?.teamId && p.teamId === W.userTeamId;
      if (p && (isUser || overall(p) >= 70)) {
        topEntry.rank1Notified = true;
        p.morale = clamp((p.morale ?? 60) + 2, 20, 100);
        const clubName = p.teamId ? team(W, p.teamId)?.name : 'Unsigned';
        story(
          W, 'soloq', isUser ? 48 : 34,
          `${p.name} hits Rank 1 on the ${REGION_INFO[region].league} ladder`,
          `${p.name} (${clubName}) has climbed to #1 in ${REGION_INFO[region].league} Solo Queue at ${topEntry.lp} LP.`,
          { clubs: p.teamId ? [p.teamId] : [], players: [p.id], tone: 1 }
        );
      }
    }
  }

  // Occasional scout tip inbox mail for top rising amateur in user's region.
  // Analyst with analytics >= 14 or SoloQ Scout trait lowers cooldown & widens prodigy detection.
  const uTeam = W.userTeamId ? team(W, W.userTeamId) : null;
  const uAnalyst = uTeam?.staff?.analyst;
  const analystVal = uAnalyst ? coachAttr(uAnalyst, 'analytics') : 0;
  const hasSoloqScout = !!(uAnalyst?.traits?.includes('SoloQ Scout') || uTeam?.staff?.head?.traits?.includes('SoloQ Scout'));
  const tipCooldown = hasSoloqScout ? 7 : analystVal >= 14 ? 10 : 14;
  const tipChance = hasSoloqScout ? 0.28 : analystVal >= 14 ? 0.22 : 0.15;
  const wideDetect = hasSoloqScout || analystVal >= 14;
  if (uTeam && (W.day - (sq.lastScoutTipDay ?? -999) >= tipCooldown || W.day < (sq.lastScoutTipDay ?? 0)) && rng() < tipChance) {
    const uLadder = sq.ladders[uTeam.region] ?? {};
    const prodigy = Object.values(uLadder)
      .filter(e => {
        const p = W.players[e.pid];
        if (!p || !p.amateur || p.teamId || p.retired || e.scoutTipped) return false;
        if (e.prodigy) return true;
        return wideDetect && e.gp >= 6 && (e.lp >= 1200 || e.w / Math.max(1, e.gp) >= 0.55);
      })
      .sort((a, b) => b.lp - a.lp)[0];
    if (prodigy) {
      const p = W.players[prodigy.pid];
      prodigy.scoutTipped = true;
      sq.lastScoutTipDay = W.day;
      const wr = Math.round((prodigy.w / Math.max(1, prodigy.gp)) * 100);
      mail(
        W,
        `SoloQ Scout Tip: ${p.name}`,
        `Our scouts flagged ${p.age}-year-old amateur ${roleLabel(p.role)} ${p.name}, who is climbing the ${REGION_INFO[uTeam.region].league} ladder (${prodigy.lp} LP, ${wr}% WR over ${prodigy.gp} games). Check the SoloQ Leaderboard to scout or approach them.`,
        'scouting',
        { pid: p.id }
      );
    }
  }

  return { matchesPlayed: totalMatches, byRegion };
}

/**
 * Offseason SoloQ rollover:
 * - Awards Rank 1 per region (`${REGION_INFO[r].league} SoloQ Rank 1 ${W.year}`).
 * - Soft LP reset toward 1200 and resets season stats.
 * - Cycles out unsigned amateurs aged 22+ and generates fresh 15–17yo prospects to maintain ~30/region.
 */
export function offseasonSoloQ(W, rng = Math.random) {
  const sq = ensureSoloQ(W);
  const awards = [];

  for (const r of REGIONS) {
    const ladder = sq.ladders[r];
    const entries = Object.values(ladder).filter(e => {
      const p = W.players[e.pid];
      return p && !p.retired;
    });

    // Rank 1 award (prefer players who played games this season, fallback to highest LP).
    const active = entries.filter(e => e.gp > 0);
    const pool = active.length ? active : entries;
    if (pool.length) {
      pool.sort((a, b) => b.lp - a.lp || b.w - a.w);
      const top = pool[0];
      const p = W.players[top.pid];
      if (p) {
        const title = `${REGION_INFO[r].league} SoloQ Rank 1 ${W.year}`;
        (p.awards ??= []).push(title);
        awards.push({ region: r, pid: p.id, name: p.name, lp: top.lp, title });
      }
    }

    // Soft LP reset toward 1200 & clear seasonal counters.
    for (const [pid, entry] of Object.entries(ladder)) {
      const p = W.players[pid];
      if (!p || p.retired) { delete ladder[pid]; continue; }
      const newLp = Math.round(clamp(1200 + (entry.lp - 1200) * 0.5, 400, 1600));
      ladder[pid] = makeEntry(p, newLp);
    }

    // Clear recent match ring for the new season.
    sq.matches[r] = [];
  }

  // Cycle out unsigned amateurs aged 22+ (and drop signed amateurs from amateur list).
  const retiredAmateurs = [];
  sq.amateurs = sq.amateurs.filter(pid => {
    const p = W.players[pid];
    if (!p || p.retired || !p.amateur || p.teamId) return false;
    if ((p.age ?? 0) >= 22) {
      p.retired = true;
      retiredAmateurs.push(pid);
      for (const r of REGIONS) delete sq.ladders[r][pid];
      return false;
    }
    return true;
  });

  // Generate fresh 15–17yo prospects to maintain ~30 unsigned amateurs per region.
  const newAmateurs = [];
  for (const r of REGIONS) {
    const current = sq.amateurs.map(id => W.players[id]).filter(p => p && p.region === r);
    const roleCounts = Object.fromEntries(ROLES.map(role => [role, 0]));
    for (const p of current) if (roleCounts[p.role] != null) roleCounts[p.role]++;
    const needed = Math.max(0, AMATEURS_PER_REGION - current.length);
    for (let i = 0; i < needed; i++) {
      let bestRole = ROLES[0], minC = Infinity;
      for (const role of ROLES) {
        if (roleCounts[role] < minC) { minC = roleCounts[role]; bestRole = role; }
      }
      const p = makeAmateur(W, r, bestRole, 14 + Math.floor(rng() * 3), rng);
      roleCounts[bestRole]++;
      sq.amateurs.push(p.id);
      sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p, rng));
      newAmateurs.push(p.id);
    }
  }

  sq.bootcampRegion = null;
  if (awards.length) {
    (sq.history ??= []).unshift({ year: W.year, awards });
  }
  return { awards, retiredAmateurs, newAmateurs };
}

/** Sorted regional leaderboard with rank, tier, winrate, and optional filters. */
export function soloqLeaderboard(W, region, opts = {}) {
  const sq = ensureSoloQ(W);
  const ladder = sq.ladders[region];
  if (!ladder) return [];
  const teamMap = new Map((W.teams ?? []).map(t => [t.id, t]));

  const rows = [];
  for (const entry of Object.values(ladder)) {
    const p = W.players[entry.pid];
    if (!p || p.retired) continue;
    rows.push({ entry, p });
  }
  rows.sort((a, b) => b.entry.lp - a.entry.lp || b.entry.w - a.entry.w || b.entry.gp - a.entry.gp);

  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const { entry, p } = rows[i];
    const rank = i + 1;
    if (opts.role && p.role !== opts.role) continue;
    if (opts.amateursOnly && !(p.amateur && !p.teamId)) continue;
    if (opts.prosOnly && !p.teamId) continue;

    const t = p.teamId ? teamMap.get(p.teamId) : null;
    const topChamps = Object.entries(entry.champStats ?? {})
      .sort((a, b) => b[1].gp - a[1].gp || b[1].w - a[1].w)
      .slice(0, 3)
      .map(([champ, st]) => ({ champ, gp: st.gp, w: st.w, wr: st.gp ? st.w / st.gp : 0 }));

    out.push({
      pid: p.id,
      name: p.name,
      role: p.role,
      age: p.age,
      region: p.region,
      teamId: p.teamId ?? null,
      teamTag: t?.tag ?? (p.amateur ? 'AM' : 'FA'),
      amateur: !!p.amateur,
      academy: isAcademyPlayer(p) ? (teamMap.get(p.loan?.academy ? p.loan.from : p.teamId)?.tag ?? null) : null,
      lp: entry.lp,
      peakLp: entry.peakLp ?? entry.lp,
      gp: entry.gp,
      w: entry.w,
      l: entry.l,
      wr: entry.gp ? entry.w / entry.gp : 0,
      streak: entry.streak,
      bestStreak: entry.bestStreak ?? 0,
      tier: soloqTier(entry.lp, rank),
      rank,
      prodigy: !!entry.prodigy,
      topChamps,
    });
    if (opts.limit && out.length >= opts.limit) break;
  }
  return out;
}

/** Single player's SoloQ ladder entry in their current region (or active bootcamp region). */
export function soloqPlayerEntry(W, pid) {
  const sq = ensureSoloQ(W);
  const p = W.players[pid];
  if (!p || p.retired) return null;

  const bootcamp = activeBootcamp(W, sq);
  const activeRegion = (bootcamp && p.teamId && bootcamp.teams.has(p.teamId) && sq.ladders[bootcamp.region]?.[pid])
    ? bootcamp.region
    : homeRegionOf(W, p);
  const ladder = sq.ladders[activeRegion];
  const entry = ladder?.[pid];
  if (!entry) return null;

  let rank = 1;
  for (const other of Object.values(ladder)) {
    if (other.pid === pid) continue;
    const op = W.players[other.pid];
    if (!op || op.retired) continue;
    if (other.lp > entry.lp || (other.lp === entry.lp && other.w > entry.w)) rank++;
  }
  return {
    ...entry,
    region: activeRegion,
    rank,
    tier: soloqTier(entry.lp, rank),
    wr: entry.gp ? entry.w / entry.gp : 0,
  };
}

/** Last `limit` compact match summaries for a region (newest first). */
export function soloqRecentMatches(W, region, limit = 20) {
  const sq = ensureSoloQ(W);
  return (sq.matches[region] ?? []).slice(0, limit);
}

/** Last 10 SoloQ matches for one player on a region ladder (newest first). */
export function soloqPlayerHistory(W, pid, region = null, limit = PLAYER_RECENT_LIMIT) {
  const sq = ensureSoloQ(W);
  let entry = region ? sq.ladders[region]?.[pid] : null;
  if (!entry) {
    const pe = soloqPlayerEntry(W, pid);
    entry = pe ? sq.ladders[pe.region]?.[pid] : null;
  }
  const raw = Array.isArray(entry?.recent) ? entry.recent.slice(0, limit) : [];
  return raw.map(([year, day, win, role, champ, k, d, a, rating, lpDelta, mvp]) => ({
    year, day, win: !!win, role, champ, k, d, a, rating, lpDelta, mvp: !!mvp,
  }));
}

/** Pocket picks: SoloQ champions with >= 5 games and >= 60% win rate. */
export function pocketPicksOf(W, pid) {
  const sq = ensureSoloQ(W);
  const agg = {};
  for (const r of REGIONS) {
    const cs = sq.ladders[r]?.[pid]?.champStats;
    if (!cs) continue;
    for (const [champ, st] of Object.entries(cs)) {
      agg[champ] ??= { gp: 0, w: 0 };
      agg[champ].gp += st.gp;
      agg[champ].w += st.w;
    }
  }
  return Object.entries(agg)
    .map(([champ, st]) => ({ champ, gp: st.gp, w: st.w, wr: st.gp ? st.w / st.gp : 0 }))
    .filter(x => x.gp >= 5 && x.wr >= 0.6)
    .sort((a, b) => b.wr - a.wr || b.gp - a.gp);
}

/** Top unsigned amateur prospects in `region` (or across all regions if omitted). */
export function topChallengerAmateurs(W, region = null, limit = 10) {
  const sq = ensureSoloQ(W);
  if (region) {
    return soloqLeaderboard(W, region, { amateursOnly: true, limit });
  }
  const all = [];
  for (const r of REGIONS) {
    for (const row of soloqLeaderboard(W, r, { amateursOnly: true })) {
      all.push({ ...row, ladderRegion: r });
    }
  }
  all.sort((a, b) => b.lp - a.lp || b.w - a.w);
  return all.slice(0, limit);
}
