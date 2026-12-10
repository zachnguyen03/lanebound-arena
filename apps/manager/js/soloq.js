// Regional Solo Queue ladders, amateur prospect pool, daily MMR matchmaking, and offseason reset.
// Additive & lazily initialized on W.soloq (no save-version break). Pure data logic (no DOM).
import { ROLES, ATTRS, CHAMPS, CHAMP_IDS, REGIONS, REGION_INFO, overall, clamp } from './data.js';
import { makePlayer, team, userTeam, mail, TRAITS, rand, randInt } from './world.js';
import { isUnavailable, healthAttrPenalty } from './health.js';
import { fastMatch } from './fastsim.js';
import { story } from './news.js';

export const SOLOQ_POLICIES = {
  light:    { id: 'light',    label: 'Light',    desc: 'Half SoloQ volume for first-team pros to preserve condition.', gameMult: 0.5, extraGames: 0, extraCond: 0 },
  standard: { id: 'standard', label: 'Standard', desc: 'Balanced daily SoloQ routine (3–4 rest days, 0–1 match days).', gameMult: 1.0, extraGames: 0, extraCond: 0 },
  grind:    { id: 'grind',    label: 'Grind',    desc: '+2 SoloQ games/day for faster mastery & LP climb (−2 condition/day).', gameMult: 1.0, extraGames: 2, extraCond: -2 },
};

const AMATEURS_PER_REGION = 30;
const MATCH_RING_LIMIT = 40;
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

function initialLpFor(p, rng = Math.random) {
  const ov = overall(p);
  const base = 600 + (ov - 35) * 24 + (rng() - 0.5) * 140;
  return Math.round(clamp(base, 400, 1750));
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
  };
}

function makeAmateur(W, region, role, age = randInt(15, 20), rng = Math.random) {
  const talent = REGION_INFO[region]?.talent ?? 1.0;
  const u = rng();
  let level, potLo, potHi;
  if (u < 0.12) {
    // Rare wonderkid (85-95 potential)
    level = rand(48, 60) * talent;
    potLo = 85; potHi = 95;
  } else if (u < 0.42) {
    // Solid prospect
    level = rand(40, 54) * talent;
    potLo = 72; potHi = 84;
  } else {
    // Regional ladder grinder
    level = rand(32, 48) * talent;
    potLo = 55; potHi = 72;
  }
  const p = makePlayer(W, clamp(level, 26, 70), role, age, region);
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
export function ensureSoloQ(W) {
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
  if (!SOLOQ_POLICIES[sq.policy]) sq.policy = 'standard';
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
        const p = makeAmateur(W, r, bestRole, randInt(15, 20));
        roleCounts[bestRole]++;
        sq.amateurs.push(p.id);
        sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p));
      }
    }
  }

  // Ensure every active player has an entry in their home region ladder.
  const teamMap = new Map((W.teams ?? []).map(t => [t.id, t]));
  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired) continue;
    const r = homeRegionOf(W, p, teamMap);
    if (!sq.ladders[r][p.id]) {
      sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p));
    }
  }

  return sq;
}

/** Update user club's SoloQ policy ('light' | 'standard' | 'grind'). */
export function setSoloqPolicy(W, policy) {
  const sq = ensureSoloQ(W);
  if (!SOLOQ_POLICIES[policy]) throw new Error(`Invalid SoloQ policy: ${policy}`);
  sq.policy = policy;
  return sq.policy;
}

function patchScore(id, mods) {
  const m = mods?.[id];
  return m ? (m.hp ?? 0) + (m.atk ?? 0) - (m.cd ?? 0) : 0;
}

function pickSoloqChamp(p, role, taken, patchMods, rng) {
  const pool = CHAMPS_BY_ROLE[role].filter(id => !taken.has(id));
  const cands = pool.length ? pool : CHAMP_IDS.filter(id => !taken.has(id));
  if (!cands.length) return CHAMPS_BY_ROLE[role][0];

  // 15% limit-testing chance: pick a random available role-valid champion (slightly favoring lower prof).
  if (rng() < 0.15) {
    return cands[Math.floor(rng() * cands.length)];
  }

  let best = cands[0], bestSc = -Infinity;
  for (const id of cands) {
    const prof = p.prof?.[id] ?? 0.7;
    const focusBonus = p.focus === id ? 0.35 : 0;
    const metaBonus = patchScore(id, patchMods) * 1.5;
    const sc = prof + focusBonus + metaBonus + rng() * 0.12;
    if (sc > bestSc) { bestSc = sc; best = id; }
  }
  return best;
}

function soloqEnginePlayer(p, slot, champ) {
  const pos = p.role === ROLES[slot] ? 1 : p.role2 === ROLES[slot] ? 0.95 : 0.88;
  const m = (0.9 + (p.condition ?? 100) * 0.001) * pos * (1 + healthAttrPenalty(p));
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
  // Count duo pairs (same non-null teamId on the same side).
  const byTeam = {};
  const byRegion = {};
  let leader = false;
  for (const item of sideItems) {
    if (item.teamId) byTeam[item.teamId] = (byTeam[item.teamId] ?? 0) + 1;
    const r = item.p.region;
    if (r) byRegion[r] = (byRegion[r] ?? 0) + 1;
    if (Array.isArray(item.p.persona) && item.p.persona.includes('leader')) leader = true;
  }
  let duos = 0;
  const duoTeams = [];
  for (const [tid, count] of Object.entries(byTeam)) {
    if (count >= 2) {
      duos += Math.floor(count / 2);
      duoTeams.push(tid);
    }
  }
  const maxReg = Object.values(byRegion).reduce((a, b) => Math.max(a, b), 0);
  const sharedRegion = sideItems.length ? maxReg / sideItems.length : 0.5;
  return { comms: { duos, sharedRegion, leader }, duoTeams };
}

/**
 * Determine active bootcamp region and set of team IDs temporarily queuing there.
 * Triggered by W.soloq.bootcampRegion or an active international competition in W.comps.
 */
function activeBootcamp(W, sq) {
  const teams = new Set();
  let region = sq.bootcampRegion && REGIONS.includes(sq.bootcampRegion) ? sq.bootcampRegion : null;
  for (const c of Object.values(W.comps ?? {})) {
    if (c && c.kind === 'intl' && !c.done) {
      if (!region) region = (c.region && REGIONS.includes(c.region)) ? c.region : 'Eastern Crown';
      for (const tid of c.teams ?? []) teams.add(tid);
    }
  }
  if (sq.bootcampRegion && REGIONS.includes(sq.bootcampRegion) && W.userTeamId) {
    teams.add(W.userTeamId);
  }
  return region && teams.size > 0 ? { region, teams } : null;
}

/**
 * Simulate one full day of regional Solo Queue across all 5 regions.
 * - Pros (Tier 0/1 first team): 3–4 games on rest days, 0–1 on match days.
 * - Academy, young (<=20), amateurs: 6–7 games/day.
 * - Unavailable players skip queuing, EXCEPT visa_delay players who CAN still grind SoloQ.
 */
export function soloqDaily(W, playingTodayTeamIds = new Set(), rng = Math.random) {
  const sq = ensureSoloQ(W);
  const playing = playingTodayTeamIds instanceof Set ? playingTodayTeamIds : new Set(playingTodayTeamIds ?? []);
  const teamMap = new Map((W.teams ?? []).map(t => [t.id, t]));
  const policy = SOLOQ_POLICIES[sq.policy] ?? SOLOQ_POLICIES.standard;
  const bootcamp = activeBootcamp(W, sq);
  const patchMods = W.patch?.mods ?? null;

  // Build per-region queues grouped by role.
  const queues = Object.fromEntries(REGIONS.map(r => [r, Object.fromEntries(ROLES.map(role => [role, []]))]));

  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired) continue;
    // Skip unavailable players EXCEPT visa_delay.
    if (isUnavailable(p) && p.health?.id !== 'visa_delay') continue;

    const t = p.teamId ? teamMap.get(p.teamId) : null;
    const isPro = !!(t && t.tier <= 1 && p.squad !== 'academy');
    const isYouthOrAmateur = !!(p.amateur || p.squad === 'academy' || (p.age ?? 22) <= 20);
    const isPlayingToday = !!(p.teamId && playing.has(p.teamId));

    let games = 0;
    if (isPro) {
      games = isPlayingToday ? (rng() < 0.5 ? 1 : 0) : (3 + (rng() < 0.5 ? 1 : 0));
      if (p.teamId === W.userTeamId) {
        if (policy.id === 'light') {
          games = Math.floor(games * policy.gameMult);
        } else if (policy.id === 'grind') {
          games += policy.extraGames;
          if (games > 0) p.condition = clamp((p.condition ?? 90) + policy.extraCond, 20, 100);
        }
      }
    } else if (isYouthOrAmateur) {
      games = 6 + (rng() < 0.5 ? 1 : 0);
    } else {
      games = isPlayingToday ? (rng() < 0.5 ? 1 : 0) : (3 + (rng() < 0.5 ? 1 : 0));
    }

    if (games <= 0) continue;

    const qRegion = (bootcamp && p.teamId && bootcamp.teams.has(p.teamId))
      ? bootcamp.region
      : homeRegionOf(W, p, teamMap);
    const ladder = sq.ladders[qRegion];
    const entry = (ladder[p.id] ??= makeEntry(p, initialLpFor(p, rng)));
    const role = ROLES.includes(p.role) ? p.role : ROLES[0];

    queues[qRegion][role].push({
      pid: p.id,
      p,
      entry,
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
      const activeByRole = ROLES.map(role => rQueue[role].filter(x => x.gamesLeft > 0));
      const totalActive = activeByRole.reduce((n, l) => n + l.length, 0);
      if (totalActive < 10) break;

      // Autofill fallback: if a role is short (<2) while >=10 players are queued, borrow from the largest surplus role.
      for (let ri = 0; ri < 5; ri++) {
        while (activeByRole[ri].length < 2) {
          let donor = -1, bestLen = 2;
          for (let j = 0; j < 5; j++) {
            if (j !== ri && activeByRole[j].length > bestLen) { bestLen = activeByRole[j].length; donor = j; }
          }
          if (donor < 0) break;
          // Prefer a player whose secondary role matches the needed role.
          const prefIdx = activeByRole[donor].findIndex(x => x.p.role2 === ROLES[ri]);
          const moved = activeByRole[donor].splice(prefIdx >= 0 ? prefIdx : activeByRole[donor].length - 1, 1)[0];
          activeByRole[ri].push(moved);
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

        // Balance Blue (0) and Red (1) by LP while keeping teammates as Duo Queue on the same side when possible.
        const blue = new Array(5);
        const red = new Array(5);
        const assigned = [false, false, false, false, false];
        let blueLp = 0, redLp = 0;

        // Detect teammate pairs across different roles in this lobby.
        const teamRoles = new Map();
        for (let ri = 0; ri < 5; ri++) {
          for (let idx = 0; idx < 2; idx++) {
            const tid = rolePairs[ri][idx].teamId;
            if (!tid) continue;
            if (!teamRoles.has(tid)) teamRoles.set(tid, []);
            teamRoles.get(tid).push({ ri, idx, item: rolePairs[ri][idx] });
          }
        }
        // Assign duo teammates to the same side first.
        let duoSide = rng() < 0.5 ? 0 : 1;
        for (const members of teamRoles.values()) {
          if (members.length < 2) continue;
          const distinct = [];
          const seenR = new Set();
          for (const mem of members) {
            if (!assigned[mem.ri] && !seenR.has(mem.ri)) {
              seenR.add(mem.ri);
              distinct.push(mem);
            }
          }
          if (distinct.length < 2) continue;
          for (const mem of distinct.slice(0, 2)) {
            const other = rolePairs[mem.ri][1 - mem.idx];
            if (duoSide === 0) {
              blue[mem.ri] = mem.item; red[mem.ri] = other;
              blueLp += mem.item.entry.lp; redLp += other.entry.lp;
            } else {
              red[mem.ri] = mem.item; blue[mem.ri] = other;
              redLp += mem.item.entry.lp; blueLp += other.entry.lp;
            }
            assigned[mem.ri] = true;
          }
          duoSide = 1 - duoSide;
        }

        // Assign remaining role pairs to balance total LP.
        for (let ri = 0; ri < 5; ri++) {
          if (assigned[ri]) continue;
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
          blueLineup[ri] = soloqEnginePlayer(blue[ri].p, ri, cb);

          const cr = pickSoloqChamp(red[ri].p, ROLES[ri], taken, patchMods, rng);
          taken.add(cr);
          redLineup[ri] = soloqEnginePlayer(red[ri].p, ri, cr);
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

          // Champion mastery gain (+0.006 per game, capped at 1.2).
          p.prof ??= {};
          p.prof[pl.champ] = Math.min(1.2, +((p.prof[pl.champ] ?? 0.7) + 0.006).toFixed(3));

          // Prodigy signal for rising amateurs.
          if (p.amateur && entry.gp >= 10 && (entry.lp >= 1400 || entry.w / entry.gp >= 0.58)) {
            entry.prodigy = true;
          }

          compactPlayers[i] = [pl.pid, pl.side, pl.role, pl.champ, pl.k, pl.d, pl.a, pl.rating, lpDelta];
        }

        // Duo Queue chemistry bonus (+0.3 pair chem on duo win).
        const winSideItems = sum.winner === 0 ? blue : red;
        const winDuoTeams = sum.winner === 0 ? blueC.duoTeams : redC.duoTeams;
        for (const tid of winDuoTeams) {
          const t = teamMap.get(tid);
          if (!t) continue;
          const mates = winSideItems.filter(x => x.teamId === tid).map(x => x.pid);
          t.chem ??= {};
          for (let a = 0; a < mates.length; a++) {
            for (let b = a + 1; b < mates.length; b++) {
              const k = chemKey(mates[a], mates[b]);
              t.chem[k] = clamp(+((t.chem[k] ?? 50) + 0.3).toFixed(1), 0, 100);
            }
          }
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
      if (!p || p.retired) continue;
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
        const clubName = p.teamId ? teamMap.get(p.teamId)?.name : 'Unsigned';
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
  const uTeam = W.userTeamId ? teamMap.get(W.userTeamId) : null;
  if (uTeam && (W.day - (sq.lastScoutTipDay ?? -999) >= 14 || W.day < (sq.lastScoutTipDay ?? 0)) && rng() < 0.15) {
    const uLadder = sq.ladders[uTeam.region] ?? {};
    const prodigy = Object.values(uLadder)
      .filter(e => {
        const p = W.players[e.pid];
        return p && p.amateur && !p.teamId && !p.retired && e.prodigy && !e.scoutTipped;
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
        `Our scouts flagged ${p.age}-year-old amateur ${p.role} ${p.name}, who is climbing the ${REGION_INFO[uTeam.region].league} ladder (${prodigy.lp} LP, ${wr}% WR over ${prodigy.gp} games). Check the SoloQ Leaderboard to scout or approach them.`,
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
      const p = makeAmateur(W, r, bestRole, randInt(15, 17), rng);
      roleCounts[bestRole]++;
      sq.amateurs.push(p.id);
      sq.ladders[r][p.id] = makeEntry(p, initialLpFor(p, rng));
      newAmateurs.push(p.id);
    }
  }

  sq.bootcampRegion = null;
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

/** Single player's SoloQ ladder entry (with region, rank, tier). */
export function soloqPlayerEntry(W, pid) {
  const sq = ensureSoloQ(W);
  const p = W.players[pid];
  if (!p || p.retired) return null;

  const preferred = homeRegionOf(W, p);
  const regions = [preferred, ...REGIONS.filter(r => r !== preferred)];
  for (const r of regions) {
    const ladder = sq.ladders[r];
    const entry = ladder?.[pid];
    if (!entry) continue;
    // Compute rank in this region
    let rank = 1;
    for (const other of Object.values(ladder)) {
      if (other.pid === pid) continue;
      const op = W.players[other.pid];
      if (!op || op.retired) continue;
      if (other.lp > entry.lp || (other.lp === entry.lp && other.w > entry.w)) rank++;
    }
    return {
      ...entry,
      region: r,
      rank,
      tier: soloqTier(entry.lp, rank),
      wr: entry.gp ? entry.w / entry.gp : 0,
    };
  }
  return null;
}

/** Last `limit` compact match summaries for a region (newest first). */
export function soloqRecentMatches(W, region, limit = 20) {
  const sq = ensureSoloQ(W);
  return (sq.matches[region] ?? []).slice(0, limit);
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
