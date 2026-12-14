// Club history: trophy cabinet, all-time club records, legends, retired jerseys,
// and retired players returning to the coaching market. Additive, lazily initialized.
import { clamp, overall, roleLabel } from './data.js';
import { team, userTeam, mail, randInt, roleRating, STAFF_ROLES } from './world.js';
import { coachStyle } from './coach.js';

export const MAX_RETIRED_JERSEYS = 8;
export const LEGEND_MIN_GAMES = 10;

export function ensureClubHistory(t) {
  if (!t) return null;
  t.clubHistory ??= {
    games: 0,
    wins: 0,
    curStreak: 0,
    bestStreak: 0,
    biggestWin: null,
    mostKillsGame: null,
    bestRatingGame: null,
    appearances: {},
    retiredJerseys: [],
    trophies: [],
  };
  const h = t.clubHistory;
  h.appearances ??= {};
  h.retiredJerseys ??= [];
  h.trophies ??= [];
  // Backfill structured trophies from legacy t.trophies strings if empty.
  if (!h.trophies.length && t.trophies?.length) {
    h.trophies = t.trophies.map(label => {
      const m = /^(.*)\s(\d{4})$/.exec(label);
      return { comp: m ? m[1] : label, year: m ? +m[2] : 0, label };
    });
  }
  return h;
}

/** Record one finished game into both participating clubs' all-time history & player ledgers. */
export function historyAfterGame(W, sum, blue, red) {
  const winner = sum.winner === 0 ? blue : red;
  const sides = [
    { tid: blue, oppId: red, side: 0 },
    { tid: red, oppId: blue, side: 1 },
  ];

  for (const { tid, oppId, side } of sides) {
    const t = team(W, tid), opp = team(W, oppId);
    if (!t) continue;
    const h = ensureClubHistory(t);
    const won = tid === winner;
    h.games++;
    if (won) {
      h.wins++;
      h.curStreak++;
      if (h.curStreak > h.bestStreak) h.bestStreak = h.curStreak;
      const myScore = Math.round(sum.score?.[side] ?? 0);
      const oppScore = Math.round(sum.score?.[1 - side] ?? 0);
      const diff = myScore - oppScore;
      if (!h.biggestWin || diff > h.biggestWin.diff) {
        h.biggestWin = {
          diff,
          score: `${myScore}-${oppScore}`,
          oppId,
          oppName: opp?.name ?? oppId,
          oppTag: opp?.tag ?? '?',
          year: W.year,
          day: W.day,
        };
      }
    } else {
      h.curStreak = 0;
    }

    for (const pl of sum.players ?? []) {
      if (pl.side !== side) continue;
      const p = W.players[pl.pid];
      if (!p) continue;
      const a = (h.appearances[p.id] ??= {
        pid: p.id,
        name: p.name,
        role: p.role,
        gp: 0,
        w: 0,
        k: 0,
        d: 0,
        a: 0,
        mvp: 0,
        trophies: 0,
        firstYear: W.year,
        lastYear: W.year,
      });
      a.name = p.name;
      a.gp++;
      if (won) a.w++;
      a.k += Math.round(pl.k ?? 0);
      a.d += Math.round(pl.d ?? 0);
      a.a += Math.round(pl.a ?? 0);
      if (pl.pid === sum.mvp) a.mvp++;
      a.lastYear = W.year;

      const kills = Math.round(pl.k ?? 0);
      if (!h.mostKillsGame || kills > h.mostKillsGame.kills) {
        h.mostKillsGame = {
          pid: p.id,
          name: p.name,
          kills,
          kda: `${kills}/${Math.round(pl.d ?? 0)}/${Math.round(pl.a ?? 0)}`,
          champ: pl.champ,
          year: W.year,
          day: W.day,
        };
      }
      const rating = Math.round((pl.rating ?? 0) * 10) / 10;
      if (!h.bestRatingGame || rating > h.bestRatingGame.rating) {
        h.bestRatingGame = {
          pid: p.id,
          name: p.name,
          rating,
          champ: pl.champ,
          year: W.year,
          day: W.day,
        };
      }
    }
  }
}

/** Record a trophy win for a club and credit the championship roster in club appearances. */
export function historyTrophy(W, champ, comp, rosterIds = []) {
  if (!champ) return;
  const h = ensureClubHistory(champ);
  const label = `${comp.name} ${W.year}`;
  h.trophies.push({ comp: comp.name, year: W.year, kind: comp.kind, event: comp.event ?? null, label });
  for (const pid of rosterIds) {
    const p = W.players[pid];
    if (!p) continue;
    const a = (h.appearances[pid] ??= {
      pid,
      name: p.name,
      role: p.role,
      gp: 0,
      w: 0,
      k: 0,
      d: 0,
      a: 0,
      mvp: 0,
      trophies: 0,
      firstYear: W.year,
      lastYear: W.year,
    });
    a.trophies++;
    a.lastYear = W.year;
  }
}

/** Ranked club legends derived from appearances, wins, MVPs, and trophies won at the club. */
export function clubLegends(W, t, limit = 6) {
  const h = ensureClubHistory(t);
  if (!h) return [];
  const retiredIds = new Set(h.retiredJerseys.map(r => r.pid));
  const list = Object.values(h.appearances)
    .filter(a => a.gp >= 1 || a.trophies >= 1)
    .map(a => {
      const p = W.players[a.pid];
      const score = a.gp * 1.2 + a.w * 1.5 + a.mvp * 8 + a.trophies * 25 + (p?.awards?.length ?? 0) * 6;
      const tier = score >= 110 || a.trophies >= 2 ? 'Legend' : score >= 50 || a.trophies >= 1 ? 'Icon' : 'Favoured';
      return {
        ...a,
        winPct: a.gp ? Math.round((a.w / a.gp) * 100) : 0,
        kda: +((a.k + a.a) / Math.max(1, a.d)).toFixed(1),
        score: Math.round(score),
        tier,
        active: !!(p && !p.retired && p.teamId === t.id),
        retired: !p || !!p.retired,
        jersey: h.retiredJerseys.find(r => r.pid === a.pid)?.number ?? null,
        hasRetiredJersey: retiredIds.has(a.pid),
      };
    })
    .sort((a, b) => b.score - a.score || b.gp - a.gp);
  return list.slice(0, limit);
}

/** Club all-time leaderboards (most games, most kills, most MVPs) + team records. */
export function clubRecords(W, t) {
  const h = ensureClubHistory(t);
  if (!h) return null;
  const apps = Object.values(h.appearances);
  const topBy = fn => apps.length ? apps.slice().sort((a, b) => fn(b) - fn(a))[0] : null;
  const mostGames = topBy(a => a.gp);
  const mostKills = topBy(a => a.k);
  const mostMvps = topBy(a => a.mvp);
  return {
    games: h.games,
    wins: h.wins,
    winPct: h.games ? Math.round((h.wins / h.games) * 100) : 0,
    bestStreak: h.bestStreak,
    curStreak: h.curStreak,
    biggestWin: h.biggestWin,
    mostKillsGame: h.mostKillsGame,
    bestRatingGame: h.bestRatingGame,
    mostGames: mostGames?.gp ? mostGames : null,
    mostKills: mostKills?.k ? mostKills : null,
    mostMvps: mostMvps?.mvp ? mostMvps : null,
  };
}

/** Retire a club legend's jersey number (1-99). */
export function retireJersey(W, teamId, pid, number) {
  const t = team(W, teamId);
  if (!t) return { ok: false, msg: 'Club not found.' };
  const h = ensureClubHistory(t);
  if (h.retiredJerseys.length >= MAX_RETIRED_JERSEYS) {
    return { ok: false, msg: `At most ${MAX_RETIRED_JERSEYS} retired jerseys per club.` };
  }
  const num = Math.round(+number);
  if (!Number.isFinite(num) || num < 1 || num > 99) {
    return { ok: false, msg: 'Choose a jersey number between 1 and 99.' };
  }
  if (h.retiredJerseys.some(r => r.pid === pid)) {
    return { ok: false, msg: 'This player already has a retired jersey here.' };
  }
  if (h.retiredJerseys.some(r => r.number === num)) {
    return { ok: false, msg: `Jersey #${num} is already retired.` };
  }
  const app = h.appearances[pid];
  const p = W.players[pid];
  if (!app && (!p || p.teamId !== t.id)) {
    return { ok: false, msg: 'Player has no history with this club.' };
  }
  const gp = app?.gp ?? 0;
  const trophies = app?.trophies ?? 0;
  if (gp < LEGEND_MIN_GAMES && trophies < 1) {
    return { ok: false, msg: `Needs at least ${LEGEND_MIN_GAMES} games or 1 trophy with the club.` };
  }
  const entry = {
    pid,
    name: app?.name ?? p?.name ?? pid,
    role: app?.role ?? p?.role ?? '',
    number: num,
    year: W.year,
    gp,
    trophies,
  };
  h.retiredJerseys.push(entry);
  if (p) {
    p.retiredJerseys ??= [];
    p.retiredJerseys.push({ teamId: t.id, teamName: t.name, number: num, year: W.year });
  }
  if (t.id === W.userTeamId) {
    mail(W, `#${num} retired for ${entry.name}`, `${t.name} have raised #${num} to the rafters in honour of ${entry.name} (${gp} games, ${trophies} trophies).`, 'news');
  }
  return { ok: true, msg: `Retired #${num} in honour of ${entry.name}.`, entry };
}

/** Check if any club has retired this player's jersey (prevents pruning from W.players). */
export function hasRetiredJersey(W, pid) {
  return (W.teams ?? []).some(t => t.clubHistory?.retiredJerseys?.some(r => r.pid === pid));
}

/**
 * When a notable player retires, give them a chance to return as a hireable coach.
 * Stored in W.formerPlayerCoaches so they persist across weekly staff market refreshes.
 */
export function maybeReturnAsCoach(W, p, formerTeamId = null, rng = Math.random) {
  if (!W || !p) return null;
  const ov = overall(p);
  const awards = p.awards?.length ?? 0;
  // Notable pros: high overall, award winners, or seasoned veterans with strong game sense.
  const qualified = ov >= 58 || awards >= 1 || (p.age >= 28 && (p.decision + p.teamwork) / 2 >= 55);
  if (!qualified) return null;

  const chance = clamp(0.28 + (awards ? 0.25 : 0) + Math.max(0, ov - 58) * 0.015, 0.25, 0.85);
  if (rng() > chance) return null;

  W.formerPlayerCoaches ??= [];
  if (W.formerPlayerCoaches.some(c => c.formerPlayerId === p.id)) return null;

  const mentalAvg = ((p.decision ?? 50) + (p.teamwork ?? 50) + (p.resilience ?? 50)) / 3;
  const rating = clamp(Math.round(6 + (mentalAvg - 40) / 4.2 + Math.min(3, awards)), 6, 19);
  const wage = Math.round((30 + rating * rating * 0.9) * 1000);
  const id = `c${W.nextPid++}`;
  const formerTeam = formerTeamId ? team(W, formerTeamId) : null;
  const champBreadth = Object.keys(p.champStats ?? {}).length;
  const hasPersona = k => Array.isArray(p.persona) && p.persona.includes(k);
  const toAttr = v => clamp(Math.round(4 + (v - 35) / 3.8 + Math.min(2, awards * 0.6)), 4, 19);
  const attrs = {
    tactics: toAttr(((p.decision ?? 55) + (p.positioning ?? 55)) / 2),
    drafting: toAttr((p.decision ?? 55) + Math.min(10, champBreadth)),
    management: toAttr(((p.teamwork ?? 55) + (p.resilience ?? 55)) / 2 + (hasPersona('leader') ? 8 : 0)),
    development: toAttr(((p.teamwork ?? 55) + (p.professionalism ?? 10) * 3.5) / 2 + (hasPersona('mentor') ? 8 : 0)),
    analytics: toAttr(((p.decision ?? 55) + (p.positioning ?? 55)) / 2 + (p.role === 'Support' || p.role === 'Jungle' ? 4 : 0)),
    discipline: toAttr(((p.resilience ?? 55) + (p.professionalism ?? 10) * 3.5) / 2),
  };
  const preferredRole = Object.keys(STAFF_ROLES).sort((a, b) => roleRating({ attrs }, b) - roleRating({ attrs }, a))[0] ?? 'head';
  const traits = [];
  if (hasPersona('mentor') || attrs.development >= 16) traits.push('Youth Whisperer');
  if (awards >= 2 || (p.clutch ?? 50) >= 80) traits.push('Playoff Closer');
  if (attrs.analytics >= 16 && traits.length < 2) traits.push('SoloQ Scout');
  const reputation = clamp(Math.round(rating * 4.5 + awards * 4), 20, 90);
  const coach = {
    id,
    name: p.name,
    rating,
    _ratingRef: rating,
    attrs,
    wage,
    age: p.age ?? 30,
    region: p.region,
    preferredRole,
    traits,
    reputation,
    contractEnd: W.year,
    history: [],
    trophies: [],
    teamId: null,
    role: null,
    style: coachStyle(id),
    formerPlayerId: p.id,
    formerRole: p.role,
    formerClubId: formerTeamId ?? null,
    formerClubName: formerTeam?.name ?? null,
    joinedYear: W.year,
  };
  (W.coaches ??= {})[coach.id] = coach;
  W.formerPlayerCoaches.unshift(coach);
  // Keep pool bounded to most recent 16 former-pro coaches.
  if (W.formerPlayerCoaches.length > 16) W.formerPlayerCoaches.length = 16;

  if (formerTeamId && formerTeamId === W.userTeamId) {
    mail(
      W,
      `${p.name} enters coaching`,
      `Former ${formerTeam.name} ${roleLabel(p.role)} ${p.name} has retired from playing and joined the coaching market (rating ${rating}/20). You can hire them from the Club screen.`,
      'news',
    );
  }
  return coach;
}
