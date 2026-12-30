// Global all-time Records (single-match + career) and Hall of Fame (auto-committee, immediate on retirement, in-save only).
// Lazily initialized on W.records and W.hallOfFame with zero save-version breaks.
import { overall, REGIONS, REGION_INFO } from './data.js';
import { team, nationalityOf, mail, compPrize } from './world.js';
import { ensureClubHistory } from './history.js';
import { story } from './news.js';
import { shrinkRating } from './engine-math.ts';

export const HOF_THRESHOLD = 150;
export const HOF_IMMORTAL = 300;
export const HOF_MAX_PER_YEAR = 2;
export const HOF_KEEP_MIN = 100; // retired players above this score stay in W.players for future HoF classes

function emptyScope() {
  return {
    // Player single-match records
    mostKills: null,
    mostAssists: null,
    mostDamage: null,
    highestDpm: null,
    bestRating: null,
    mostObj: null,
    // Team / match records
    highestScore: null,
    biggestMargin: null,
    mostTeamKills: null,
    fastestWin: null,
    longestGame: null,
  };
}

function scopeKeyOf(comp) {
  if (!comp) return 'domestic';
  if (comp.kind === 'intl' || comp.kind === 'worldcup' || comp.kind === 'wc-playin') return 'intl';
  return 'domestic';
}

function updateRecord(bucket, key, cand, lowerIsBetter = false) {
  if (!cand || !Number.isFinite(cand.v)) return;
  const cur = bucket[key];
  if (!cur || (lowerIsBetter ? cand.v < cur.v : cand.v > cur.v)) {
    bucket[key] = cand;
  }
}

function ingestGame(W, rec, g, comp, sumPlayers = null, onlyRegions = false) {
  const bT = team(W, g.blue), rT = team(W, g.red);
  const compName = comp?.name ?? g.comp ?? 'Match';
  const skMain = scopeKeyOf(comp);
  const domRegion = skMain === 'domestic' ? (comp?.region ?? bT?.region ?? rT?.region ?? null) : null;
  const buckets = [];
  if (!onlyRegions) {
    if (rec.scopes?.all) buckets.push(rec.scopes.all);
    if (rec.scopes?.[skMain]) buckets.push(rec.scopes[skMain]);
  }
  if (domRegion && rec.regions?.[domRegion]) buckets.push(rec.regions[domRegion]);
  if (!buckets.length) return;
  const dur = Math.max(60, Math.round(g.dur ?? 1800));
  const mins = dur / 60;
  const score = g.score ?? [0, 0];
  const kills = g.kills ?? [0, 0];

  const bScore = Math.round(score[0] ?? 0);
  const rScore = Math.round(score[1] ?? 0);
  const bWin = g.winner === g.blue;
  const winId = bWin ? g.blue : g.red;
  const loseId = bWin ? g.red : g.blue;
  const winT = bWin ? bT : rT;
  const loseT = bWin ? rT : bT;
  const winScore = bWin ? bScore : rScore;
  const loseScore = bWin ? rScore : bScore;
  const scoreStr = `${winScore}–${loseScore}`;

  // Normalize player lines from either full sum.players or compact g.pl tuples
  // g.pl tuple: [pid, champ, k, d, a, obj, dmg, rating]
  const lines = [];
  if (Array.isArray(sumPlayers) && sumPlayers.length) {
    for (const pl of sumPlayers) {
      lines.push({
        pid: pl.pid,
        side: pl.side,
        champ: pl.champ,
        k: Math.round(pl.k ?? 0),
        d: Math.round(pl.d ?? 0),
        a: Math.round(pl.a ?? 0),
        obj: Math.round(pl.obj ?? 0),
        dmg: Math.round(pl.dmg ?? 0),
        rating: Math.round((pl.rating ?? 0) * 10) / 10,
      });
    }
  } else if (Array.isArray(g.pl) && g.pl.length) {
    g.pl.forEach((row, idx) => {
      lines.push({
        pid: row[0],
        side: idx < 5 ? 0 : 1,
        champ: row[1],
        k: Math.round(row[2] ?? 0),
        d: Math.round(row[3] ?? 0),
        a: Math.round(row[4] ?? 0),
        obj: Math.round(row[5] ?? 0),
        dmg: Math.round(row[6] ?? 0),
        rating: Math.round((row[7] ?? 0) * 10) / 10,
      });
    });
  }

  for (const bucket of buckets) {
    if (!bucket) continue;

    // Team / match records
    const hiSide = bScore >= rScore ? 0 : 1;
    const hiT = hiSide === 0 ? bT : rT;
    const hiOpp = hiSide === 0 ? rT : bT;
    const hiVal = Math.max(bScore, rScore);
    if (hiVal > 0) {
      updateRecord(bucket, 'highestScore', {
        v: hiVal,
        score: `${hiVal}–${Math.min(bScore, rScore)}`,
        teamId: hiSide === 0 ? g.blue : g.red,
        teamName: hiT?.name ?? (hiSide === 0 ? g.blue : g.red),
        teamTag: hiT?.tag ?? '?',
        oppId: hiSide === 0 ? g.red : g.blue,
        oppName: hiOpp?.name ?? (hiSide === 0 ? g.red : g.blue),
        oppTag: hiOpp?.tag ?? '?',
        compName,
        year: g.year ?? W.year,
        day: g.day ?? W.day,
        gid: g.id,
      });
    }

    const margin = Math.abs(bScore - rScore);
    if (margin > 0) {
      updateRecord(bucket, 'biggestMargin', {
        v: margin,
        score: scoreStr,
        teamId: winId,
        teamName: winT?.name ?? winId,
        teamTag: winT?.tag ?? '?',
        oppId: loseId,
        oppName: loseT?.name ?? loseId,
        oppTag: loseT?.tag ?? '?',
        compName,
        year: g.year ?? W.year,
        day: g.day ?? W.day,
        gid: g.id,
      });
    }

    const bK = Math.round(kills[0] ?? 0), rK = Math.round(kills[1] ?? 0);
    const kSide = bK >= rK ? 0 : 1;
    const maxK = Math.max(bK, rK);
    const kT = kSide === 0 ? bT : rT;
    const kOpp = kSide === 0 ? rT : bT;
    if (maxK > 0) {
      updateRecord(bucket, 'mostTeamKills', {
        v: maxK,
        score: `${maxK}–${Math.min(bK, rK)} kills`,
        teamId: kSide === 0 ? g.blue : g.red,
        teamName: kT?.name ?? (kSide === 0 ? g.blue : g.red),
        teamTag: kT?.tag ?? '?',
        oppId: kSide === 0 ? g.red : g.blue,
        oppName: kOpp?.name ?? (kSide === 0 ? g.red : g.blue),
        oppTag: kOpp?.tag ?? '?',
        compName,
        year: g.year ?? W.year,
        day: g.day ?? W.day,
        gid: g.id,
      });
    }

    updateRecord(bucket, 'fastestWin', {
      v: dur,
      dur,
      score: scoreStr,
      teamId: winId,
      teamName: winT?.name ?? winId,
      teamTag: winT?.tag ?? '?',
      oppId: loseId,
      oppName: loseT?.name ?? loseId,
      oppTag: loseT?.tag ?? '?',
      compName,
      year: g.year ?? W.year,
      day: g.day ?? W.day,
      gid: g.id,
    }, true);

    updateRecord(bucket, 'longestGame', {
      v: dur,
      dur,
      score: scoreStr,
      teamId: winId,
      teamName: winT?.name ?? winId,
      teamTag: winT?.tag ?? '?',
      oppId: loseId,
      oppName: loseT?.name ?? loseId,
      oppTag: loseT?.tag ?? '?',
      compName,
      year: g.year ?? W.year,
      day: g.day ?? W.day,
      gid: g.id,
    });

    // Player single-match records
    for (const pl of lines) {
      const p = W.players?.[pl.pid];
      if (!p) continue;
      const sideId = pl.side === 0 ? g.blue : g.red;
      const oppId = pl.side === 0 ? g.red : g.blue;
      const sideT = pl.side === 0 ? bT : rT;
      const oppT = pl.side === 0 ? rT : bT;
      const base = {
        pid: p.id,
        name: p.name,
        nat: nationalityOf(p),
        teamId: sideId,
        teamTag: sideT?.tag ?? '?',
        teamColor: sideT?.color ?? '#556',
        oppTag: oppT?.tag ?? '?',
        champ: pl.champ,
        kda: `${pl.k}/${pl.d}/${pl.a}`,
        compName,
        year: g.year ?? W.year,
        day: g.day ?? W.day,
        gid: g.id,
      };
      if (pl.k > 0) updateRecord(bucket, 'mostKills', { ...base, v: pl.k });
      if (pl.a > 0) updateRecord(bucket, 'mostAssists', { ...base, v: pl.a });
      if (pl.dmg > 0) {
        updateRecord(bucket, 'mostDamage', { ...base, v: pl.dmg });
        updateRecord(bucket, 'highestDpm', { ...base, v: Math.round(pl.dmg / mins) });
      }
      if (pl.rating > 0) updateRecord(bucket, 'bestRating', { ...base, v: pl.rating });
      if (pl.obj > 0) updateRecord(bucket, 'mostObj', { ...base, v: pl.obj });
    }
  }
}

export function ensureRecords(W) {
  if (!W.records) {
    W.records = {
      backfilled: false,
      regionsBackfilled: false,
      scopes: { all: emptyScope(), domestic: emptyScope(), intl: emptyScope() },
      regions: Object.fromEntries(REGIONS.map(r => [r, emptyScope()])),
    };
  }
  W.records.scopes ??= { all: emptyScope(), domestic: emptyScope(), intl: emptyScope() };
  for (const k of ['all', 'domestic', 'intl']) W.records.scopes[k] ??= emptyScope();
  W.records.regions ??= {};
  for (const r of REGIONS) W.records.regions[r] ??= emptyScope();
  if (!W.records.backfilled && (W.games?.length ?? 0) > 0) {
    W.records.backfilled = true;
    W.records.regionsBackfilled = true;
    for (const g of W.games) {
      if (!g) continue;
      ingestGame(W, W.records, g, W.comps?.[g.comp] ?? null, null, false);
    }
  } else if (!W.records.regionsBackfilled && (W.games?.length ?? 0) > 0) {
    W.records.regionsBackfilled = true;
    for (const g of W.games) {
      if (!g) continue;
      ingestGame(W, W.records, g, W.comps?.[g.comp] ?? null, null, true);
    }
  }
  return W.records;
}

/** Update global single-match records after a finished game. */
export function recordsAfterGame(W, g, sum, comp) {
  const rec = ensureRecords(W);
  rec.backfilled = true;
  rec.regionsBackfilled = true;
  ingestGame(W, rec, g, comp, sum?.players ?? null, false);
  for (const pl of sum?.players ?? []) {
    const p = W.players?.[pl.pid];
    if (p) p.peakOvr = Math.max(p.peakOvr ?? 0, overall(p));
  }
}

/** Snapshot signature champion and primary club onto a retiring player before heavy fields are cleared. */
export function snapshotOnRetire(W, p, formerTeamId = null) {
  if (!p) return;
  p.retiredYear ??= W.year;
  p.peakOvr = Math.max(p.peakOvr ?? 0, overall(p));

  if (!p.sigChamp && p.champStats) {
    const top = Object.entries(p.champStats).sort((a, b) => (b[1]?.gp ?? 0) - (a[1]?.gp ?? 0) || (b[1]?.w ?? 0) - (a[1]?.w ?? 0))[0];
    if (top) p.sigChamp = top[0];
  }

  if (!p.primaryClub) {
    let bestClub = null, bestGp = -1;
    for (const t of W.teams ?? []) {
      const app = t.clubHistory?.appearances?.[p.id];
      if (app && app.gp > bestGp) {
        bestGp = app.gp;
        bestClub = t;
      }
    }
    if (!bestClub && formerTeamId) bestClub = team(W, formerTeamId);
    if (bestClub) {
      p.primaryClub = { id: bestClub.id, name: bestClub.name, tag: bestClub.tag, color: bestClub.color };
    }
  }
}

function regionOfCompKey(W, ck) {
  const c = W.comps?.[ck];
  if (c?.region) return c.region;
  const m = /^\d{4}-(?:spring|summer)-(?:po-)?(\d+)(?:-\d+)?$/.exec(ck) || /^\d{4}-promo-(\d+)$/.exec(ck);
  if (m) return REGIONS[+m[1]] ?? null;
  return null;
}

// ---------------- Career totals & All-Time Leaderboards ----------------
export function careerTotalsOf(W, p, scope = 'all', region = '') {
  const out = { gp: 0, w: 0, l: 0, k: 0, d: 0, a: 0, dmg: 0, mins: 0, mvp: 0, ratingSum: 0, wcCaps: p?.wcCaps ?? 0 };
  if (!p) return { ...out, kda: 0, winPct: 0, avgRating: 0, dpm: 0 };
  for (const [ck, agg] of Object.entries(p.stats ?? {})) {
    if (!agg || !agg.gp) continue;
    const isIntl = ck.endsWith('-wc') || ck.endsWith('-wc-pi') || ck.endsWith('-vernal') || ck.endsWith('-convergence') || W.comps?.[ck]?.kind === 'intl' || W.comps?.[ck]?.kind === 'worldcup';
    if (scope === 'domestic' && isIntl) continue;
    if (scope === 'intl' && !isIntl) continue;
    if (scope === 'domestic' && region) {
      const cReg = regionOfCompKey(W, ck);
      if (cReg !== region) continue;
    }
    out.gp += agg.gp ?? 0;
    out.w += agg.w ?? 0;
    out.k += agg.k ?? 0;
    out.d += agg.d ?? 0;
    out.a += agg.a ?? 0;
    out.dmg += agg.dmg ?? 0;
    out.mins += agg.mins ?? 0;
    out.mvp += agg.mvp ?? 0;
    out.ratingSum += agg.rating ?? 0;
  }
  out.l = out.gp - out.w;
  return {
    ...out,
    kda: out.gp ? (out.k + out.a) / Math.max(1, out.d) : 0,
    winPct: out.gp ? Math.round((out.w / out.gp) * 100) : 0,
    avgRating: out.gp ? shrinkRating(out.ratingSum / out.gp, out.gp) : 0,
    dpm: out.mins > 0 ? Math.round(out.dmg / out.mins) : 0,
  };
}

/** Liquipedia-style career prize money for a player (1/5 of each completed tournament's team prize share). */
export function playerPrizeMoney(W, p, scope = 'all', region = '') {
  if (!p) return { total: 0, events: 0 };
  let total = 0, events = 0;
  for (const c of Object.values(W.comps ?? {})) {
    if (!c?.done || c.kind === 'promo' || c.kind === 'league') continue;
    if (scope === 'intl' && c.kind !== 'intl') continue;
    if (scope === 'domestic') {
      if (c.kind === 'intl') continue;
      if (region && c.region !== region) continue;
    }
    const st = p.stats?.[c.key];
    let teamId = st?.gp > 0 ? st.team : null;
    if (!teamId && c.final?.roster?.includes(p.id)) teamId = c.champion;
    if (!teamId) continue;
    const place = c.placements ? c.placements.indexOf(teamId) + 1 : 0;
    const teamPrize = compPrize(c, place);
    if (teamPrize > 0) {
      total += Math.round(teamPrize / 5);
      events++;
    }
  }
  return { total, events };
}

/** Collect all titles won by a player strictly within this save (deduplicated). */
export function titlesOf(W, p) {
  if (!p) return [];
  const list = [];
  const seen = new Set();
  const add = (key, label, kind, year) => {
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ key, label, kind, year });
  };
  for (const c of Object.values(W.comps ?? {})) {
    if (!c?.done || !c.final?.roster) continue;
    if (c.kind === 'promo') continue;
    if (!c.final.roster.includes(p.id)) continue;
    const kind = c.event === 'convergence' ? 'convergence' : c.event === 'vernal' ? 'vernal' : 'domestic';
    add(`${c.key}`, `${c.name} ${c.year}`, kind, c.year);
  }
  for (const aw of p.awards ?? []) {
    const m = /^World Cup (\d{4}) Champion$/.exec(aw);
    if (m) add(`wc-${m[1]}`, aw, 'worldcup', +m[1]);
  }
  return list.sort((a, b) => b.year - a.year);
}

export function primaryClubOf(W, p) {
  if (p?.primaryClub) return p.primaryClub;
  if (p?.teamId) {
    const t = team(W, p.teamId);
    if (t) return { id: t.id, name: t.name, tag: t.tag, color: t.color };
  }
  let best = null, bestGp = -1;
  for (const t of W.teams ?? []) {
    const app = t.clubHistory?.appearances?.[p?.id];
    if (app && app.gp > bestGp) { bestGp = app.gp; best = t; }
  }
  return best ? { id: best.id, name: best.name, tag: best.tag, color: best.color } : null;
}

export function sigChampOf(p) {
  if (p?.sigChamp) return p.sigChamp;
  const top = Object.entries(p?.champStats ?? {}).sort((a, b) => (b[1]?.gp ?? 0) - (a[1]?.gp ?? 0) || (b[1]?.w ?? 0) - (a[1]?.w ?? 0))[0];
  return top ? top[0] : null;
}

/** All-time career leaderboards across active + retired players + Hall of Famers. */
export function allTimeCareerLeaders(W, scope = 'all', limit = 8, region = '') {
  const hof = ensureHallOfFame(W);
  const byPid = new Map();
  const leagueTag = scope === 'domestic' && region ? (REGION_INFO[region]?.league ?? '') : '';

  for (const p of Object.values(W.players ?? {})) {
    if (!p) continue;
    const tot = careerTotalsOf(W, p, scope, region);
    const titlesAll = titlesOf(W, p);
    const titles = leagueTag ? titlesAll.filter(t => t.kind === 'domestic' && t.label.includes(leagueTag)) : titlesAll;
    const awardsCount = leagueTag
      ? (p.awards ?? []).filter(a => a.includes(leagueTag)).length
      : (p.awards ?? []).length;
    const prize = playerPrizeMoney(W, p, scope, region).total;
    if (!tot.gp && !awardsCount && !titles.length && !prize) continue;
    const cl = primaryClubOf(W, p);
    byPid.set(p.id, {
      pid: p.id,
      name: p.name,
      nat: nationalityOf(p),
      role: p.role,
      retired: !!p.retired,
      hofYear: p.hofYear ?? null,
      club: cl,
      gp: tot.gp,
      w: tot.w,
      k: tot.k,
      a: tot.a,
      kda: tot.kda,
      mvp: tot.mvp,
      wcCaps: tot.wcCaps,
      titles: titles.length,
      awards: awardsCount,
      honours: titles.length + awardsCount,
      prize,
    });
  }

  // Merge any Hall of Famers whose W.players record might not be present
  if (scope === 'all') {
    for (const ind of hof.inductees ?? []) {
      if (byPid.has(ind.pid)) continue;
      byPid.set(ind.pid, {
        pid: ind.pid,
        name: ind.name,
        nat: ind.nationality,
        role: ind.role,
        retired: true,
        hofYear: ind.inductedYear,
        club: ind.primaryClub ?? null,
        gp: ind.totals?.gp ?? 0,
        w: ind.totals?.w ?? 0,
        k: ind.totals?.k ?? 0,
        a: ind.totals?.a ?? 0,
        kda: ind.totals?.kda ?? 0,
        mvp: ind.totals?.mvp ?? 0,
        wcCaps: ind.totals?.wcCaps ?? 0,
        titles: (ind.titles ?? []).length,
        awards: (ind.awards ?? []).length,
        honours: (ind.titles ?? []).length + (ind.awards ?? []).length,
        prize: ind.prize ?? 0,
      });
    }
  }

  const all = [...byPid.values()];
  const topBy = (fn, minVal = 1) => all.filter(x => fn(x) >= minVal).sort((a, b) => fn(b) - fn(a) || b.gp - a.gp).slice(0, limit);

  // Club win streaks (all-time, optionally scoped to selected domestic region)
  const clubStreaks = (W.teams ?? [])
    .filter(t => !(scope === 'domestic' && region) || t.region === region)
    .map(t => {
      const h = ensureClubHistory(t);
      return { teamId: t.id, name: t.name, tag: t.tag, color: t.color, region: t.region, bestStreak: h?.bestStreak ?? 0, trophies: (h?.trophies ?? []).length, wins: h?.wins ?? 0, games: h?.games ?? 0 };
    })
    .filter(x => x.bestStreak >= 2)
    .sort((a, b) => b.bestStreak - a.bestStreak || b.wins - a.wins)
    .slice(0, limit);

  return {
    kills: topBy(x => x.k),
    assists: topBy(x => x.a),
    games: topBy(x => x.gp),
    wins: topBy(x => x.w),
    mvps: topBy(x => x.mvp),
    honours: topBy(x => x.honours),
    earnings: topBy(x => x.prize),
    wcCaps: topBy(x => x.wcCaps),
    clubStreaks,
  };
}

// ---------------- Hall of Fame (Auto Committee · Immediate · In-Save Only) ----------------
export function ensureHallOfFame(W) {
  W.hallOfFame ??= { inductees: [], lastYear: null };
  W.hallOfFame.inductees ??= [];
  return W.hallOfFame;
}

/**
 * Pure in-save Hall of Fame Legacy Score.
 * Strictly earned from simulated titles, individual awards, retired jerseys, and career stats.
 */
export function hofScore(W, p) {
  if (!p) return { score: 0, tier: 'None', breakdown: {}, totals: careerTotalsOf(W, null), titles: [] };
  const totals = careerTotalsOf(W, p, 'all');
  const titles = titlesOf(W, p);

  let titlePts = 0;
  for (const t of titles) {
    if (t.kind === 'convergence') titlePts += 30;
    else if (t.kind === 'worldcup') titlePts += 22;
    else if (t.kind === 'vernal') titlePts += 20;
    else titlePts += 12;
  }

  let awardPts = 0;
  for (const aw of p.awards ?? []) {
    if (/^World Cup \d{4} Champion$/.test(aw)) continue; // already counted in titlePts
    if (/^World Cup \d{4} MVP$/.test(aw) || /(Convergence|Vernal).*Finals MVP/i.test(aw)) awardPts += 20;
    else if (/Finals MVP$/i.test(aw) || / MVP$/.test(aw)) awardPts += 12;
    else if (/All-Pro 1st team$/i.test(aw)) awardPts += 7;
    else if (/All-Pro 2nd team$/i.test(aw)) awardPts += 3;
    else if (/SoloQ Rank 1|Rookie of the Year/i.test(aw)) awardPts += 4;
    else awardPts += 3;
  }

  const jerseyPts = (p.retiredJerseys?.length ?? 0) * 10;

  let statPts = totals.gp * 0.08 + totals.k * 0.015 + totals.mvp * 1.5 + totals.wcCaps * 0.6;
  if (totals.gp >= 40 && totals.winPct > 55) {
    statPts += Math.min(15, (totals.winPct - 55) * 0.6);
  }
  statPts = Math.round(statPts * 10) / 10;

  const score = Math.round((titlePts + awardPts + jerseyPts + statPts) * 10) / 10;
  const tier = score >= HOF_IMMORTAL ? 'Immortal Legend' : score >= HOF_THRESHOLD ? 'Hall of Famer' : score >= 100 ? 'Contender' : 'Prospect';
  return {
    score,
    tier,
    breakdown: { titles: titlePts, awards: awardPts, jerseys: jerseyPts, stats: statPts },
    totals,
    titles,
  };
}

/** Auto-committee induction: runs at Dec 31 rollover, immediate upon retirement, max 2 per year, score >= 150. */
export function hofInductClass(W) {
  const hof = ensureHallOfFame(W);
  const already = new Set(hof.inductees.map(x => x.pid));

  const candidates = Object.values(W.players ?? {})
    .filter(p => p && p.retired && !already.has(p.id))
    .map(p => ({ p, ev: hofScore(W, p) }))
    .filter(x => x.ev.score >= HOF_THRESHOLD)
    .sort((a, b) =>
      b.ev.score - a.ev.score ||
      b.ev.titles.length - a.ev.titles.length ||
      b.ev.totals.w - a.ev.totals.w ||
      b.ev.totals.k - a.ev.totals.k
    );

  const picked = candidates.slice(0, HOF_MAX_PER_YEAR);
  const inducted = [];

  for (const { p, ev } of picked) {
    const plaque = {
      pid: p.id,
      name: p.name,
      nationality: nationalityOf(p),
      role: p.role,
      firstYear: p.firstYear ?? W.year,
      retiredYear: p.retiredYear ?? W.year,
      inductedYear: W.year,
      tier: ev.tier,
      score: ev.score,
      breakdown: ev.breakdown,
      titles: ev.titles,
      awards: [...(p.awards ?? [])],
      totals: ev.totals,
      prize: playerPrizeMoney(W, p).total,
      sigChamp: sigChampOf(p),
      primaryClub: primaryClubOf(W, p),
      retiredJerseys: [...(p.retiredJerseys ?? [])],
    };
    hof.inductees.unshift(plaque);
    p.hofYear = W.year;
    p.hofTier = ev.tier;
    inducted.push(plaque);
  }

  hof.lastYear = W.year;

  if (inducted.length) {
    const names = inducted.map(x => `${x.name} (${x.tier}, Score ${Math.round(x.score)})`).join(' & ');
    story(
      W,
      'award',
      70,
      `Hall of Fame Class of ${W.year}: ${inducted.map(x => x.name).join(' & ')}`,
      `${names} ${inducted.length === 1 ? 'has' : 'have'} been inducted into the Lanebound Hall of Fame following legendary careers.`,
      { clubs: inducted.map(x => x.primaryClub?.id).filter(Boolean), players: inducted.map(x => x.pid), tone: 1 },
    );
    const u = W.userTeamId;
    if (u && inducted.some(x => x.primaryClub?.id === u)) {
      mail(
        W,
        `Club legend inducted into the Hall of Fame!`,
        `${names} entered the Hall of Fame Class of ${W.year}. View their permanent plaque in Stats › Hall of Fame.`,
        'news',
      );
    }
  }

  return inducted;
}

/** Retired players who haven't been inducted yet, sorted by HoF Score (watchlist / queue). */
export function hofEligibleRetired(W, limit = 10) {
  const hof = ensureHallOfFame(W);
  const already = new Set(hof.inductees.map(x => x.pid));
  return Object.values(W.players ?? {})
    .filter(p => p && p.retired && !already.has(p.id))
    .map(p => ({ p, ...hofScore(W, p), club: primaryClubOf(W, p) }))
    .filter(x => x.score >= 25)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Active players currently on pace for the Hall of Fame, sorted by live in-save HoF Score. */
export function hofActiveOnPace(W, limit = 10) {
  return Object.values(W.players ?? {})
    .filter(p => p && !p.retired)
    .map(p => ({ p, ...hofScore(W, p), club: primaryClubOf(W, p) }))
    .filter(x => x.score >= 15)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
