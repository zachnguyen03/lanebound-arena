// Dated calendar, competitions, series, games, awards and the season rollover. No DOM.
// Match simulation is injected (`run(payloads) -> Promise<summaries>`) so the browser can use a worker
// and Node tests can run inline.
import { ROLES, ATTRS, REGIONS, REGION_INFO, EVENTS, clamp, isV2 } from './data.js';
import { autoDraft, effProf } from './draft.js';
import { draftPrefs, headOf, matchPlan, playedDoctrine, moraleRules, passiveCards, sackCheck, offseasonCoaches } from './coach.js';
import {
  START_YEAR, dayOfDate, weekday, fmtDate, team, userTeam, teamPlayers, allPlayers, leagueTeams, overall, mail, ordinal, tierName, TRAITS, autoStarters, ECONOMY_SCALE, coachAttr, ROSTER_MIN,
} from './world.js';
import { newPatch, ensurePatchArchive, archivePatch, prunePatchArchive } from './meta.js';
import { returnAcademyLoans, aiAcademyLoans } from './transfers.js';
import { absDay, grind, stageResult } from './mastery.js';
import { poolOf, bestLoadout, cardSpec, grantSignature, sigLevel, SIG_MULT, CARDS, RARITY } from './cards.js';
import { cardGameRecord } from './card-stats.js';
import { newsSeries, newsChampion, newsIntlStart, newsPatch, newsAward } from './news.js';
import { chemBonus, chemAfterGame, has, isRivalry, addRivalry, coolRivalries, pruneChem } from './people.js';
import { initManager, boardSeries, boardSplit, boardWeekly, boardReview, setGoals } from './board.js';
import { dailyCondition, matchFatigue, weekly, scoutingTick, expireOffers, money, offseasonPlayers, aiMarket, fillAndStart, boardTarget } from './club.js';
import { recruitmentFocusTick } from './recruitment.js';
import { resetSeasonBudgets, isCapBanned } from './finance.js';
import { moraleAfterGame } from './morale.js';
import { fansAfterGame } from './fans.js';
import { historyAfterGame, historyTrophy, hasRetiredJersey } from './history.js';
import { healthDaily, healthAttrPenalty } from './health.js';
import { soloqDaily, offseasonSoloQ } from './soloq.js';
import { scrimDaily } from './scrims.js';
import { worldcupAppointCoaches, worldcupAssembleSquads, worldcupStartGroups, worldcupCheckAdvance, worldcupSummary } from './worldcup.js';
import { recordsAfterGame, hofInductClass, hofScore, HOF_KEEP_MIN } from './records.js';
import { rollArena } from './arenas.js';
import { shrinkRating } from './engine-math.ts';

// Settings the UI sets (global, not per save).
export const CFG = { simDetail: 'top' }; // simDetail: fast | top (top-league and international AI games on the full engine) | all

// Prize tables in $k, scaled with the wage-cap economy so payouts keep pace with payrolls.
const scalePrize = k => Math.round(k * ECONOMY_SCALE);
const PRIZES = {
  playoffs: [200, 100, 60, 60, 30, 30, 20, 20].map(scalePrize),
  vernal: [500, 250, 150, 110, 75, 75, 50, 50, 30, 30, 30, 25, 25, 25, 20, 20].map(scalePrize),
  convergence: [
    1500, 750, 450, 320, 200, 200, 140, 140,
    90, 90, 90, 90, 65, 65, 65, 65,
    40, 40, 40, 40, 40, 40, 30, 30, 30, 30, 30, 30, 25, 25, 25, 25,
  ].map(scalePrize),
}; // $k by placement
export function compPrize(c, place) {
  if (!c || !place || place < 1 || c.kind === 'promo' || c.kind === 'league') return 0;
  const prizes = PRIZES[c.kind === 'playoffs' ? 'playoffs' : c.event] ?? [];
  const tierMult = c.kind === 'playoffs' ? [1, 0.25, 0.08][c.tier] ?? 1 : 1;
  return Math.round((prizes[place - 1] ?? 0) * tierMult) * 1000;
}
const LEAGUE_WEEKS = 9;
const daysInYear = y => dayOfDate(y, 12, 1); // month 12 = Jan 1 of next year
export const D = (W, m, d) => dayOfDate(W.year, m, d);
export const SPLIT_START = { spring: [0, 5], summer: [6, 6] };
export const QUOTA = { 'Eastern Crown': 4, 'Jade Delta': 4, Westmark: 3, Frontier: 2, Sunward: 2 };
export const QUOTA_SWISS = {
  vernal: { 'Eastern Crown': 4, 'Jade Delta': 4, Westmark: 3, Frontier: 3, Sunward: 2 },
  convergence: { 'Eastern Crown': 7, 'Jade Delta': 9, Westmark: 6, Frontier: 5, Sunward: 5 },
};
export const intlFormatOf = W => (W?.intlFormat === 'groups' ? 'groups' : 'swiss');
export function intlQuota(W, event) {
  if (intlFormatOf(W) === 'groups') {
    return event === 'vernal'
      ? Object.fromEntries(REGIONS.map(r => [r, 2]))
      : QUOTA;
  }
  return QUOTA_SWISS[event] ?? QUOTA_SWISS.vernal;
}

// ---------------- Round robins ----------------
export function roundRobin(ids, double = true) {
  const t = [...ids]; if (t.length % 2) t.push(null);
  const n = t.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) { const a = t[i], b = t[n - 1 - i]; if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]); }
    rounds.push(pairs); t.splice(1, 0, t.pop());
  }
  return double ? [...rounds, ...rounds.map(r => r.map(([a, b]) => [b, a]))] : rounds;
}
const tableFor = ids => Object.fromEntries(ids.map(id => [id, { w: 0, l: 0, gw: 0, gl: 0, k: 0, d: 0 }]));
export const sortedTable = table => Object.entries(table).sort(([, a], [, b]) => b.w - a.w || (b.gw - b.gl) - (a.gw - a.gl) || (b.k - b.d) - (a.k - a.d)).map(([id, r]) => ({ id, ...r }));

// ---------------- Series ----------------
export function newSeries(W, comp, a, b, bestOf, day, label, match = null) {
  W.nextSeries ??= 1;
  const s = { id: `s${W.nextSeries++}`, comp: comp.key, a, b, bestOf, day, label, match, games: [], wins: { [a]: 0, [b]: 0 }, winner: null };
  W.series[s.id] = s;
  comp.left = (comp.left ?? 0) + 1;
  (W.fixtures[day] ??= []).push(s.id);
  return s;
}
export const involvesUser = (W, s) => s.a === W.userTeamId || s.b === W.userTeamId;

// ---------------- Season setup ----------------
export function newSeason(W) {
  W.fixtures = {}; W.events = [];
  if (isV2(W)) W.promoLog = [];
  for (const t of W.teams) boardTarget(W, t);
  const ev = (day, kind, label) => W.events.push({ day, kind, label });
  newPatch(W);
  ev(D(W, 0, 5), 'split', 'Spring Split begins');
  if (isV2(W)) aiAcademyLoans(W);
  startLeagues(W, 'spring');
  // Monthly balance patches + dedicated tournament patches 4 days before every international event.
  ev(D(W, 1, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 2, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 3, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 4, 2), 'patch', `${EVENTS.vernal} patch`);
  ev(D(W, 4, 6), 'vernal', `${EVENTS.vernal} begins`);
  ev(D(W, 5, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 6, 6), 'summer', 'Summer Split begins');
  ev(D(W, 6, 6), 'patch', 'Mid-season patch');
  ev(D(W, 7, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 8, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 8, 27), 'patch', `${EVENTS.convergence} patch`);
  if (isV2(W)) { ev(D(W, 3, 4), 'promo_spring', 'Spring promotion series'); ev(D(W, 8, 24), 'promo', 'Promotion series'); }
  else ev(D(W, 6, 6) + 75, 'promo', 'Promotion play-ins');
  ev(D(W, 9, 1), 'convergence', `${EVENTS.convergence} begins`);
  ev(D(W, 10, 1), 'patch', 'Monthly balance patch');
  ev(D(W, 10, 22), 'wc_coaches', 'World Cup federations appoint coaches');
  ev(D(W, 10, 25), 'wc_squads', 'World Cup squads & Play-In announced');
  ev(D(W, 10, 27), 'patch', 'World Cup patch');
  ev(D(W, 11, 1), 'wc_groups', 'Lanebound World Cup begins');
  ev(D(W, 11, 31), 'rollover', 'Season review');
}

function startLeagues(W, split) {
  const start = D(W, ...SPLIT_START[split]);
  REGIONS.forEach((region, r) => {
    for (const tier of [0, 1, 2]) {
      const ids = leagueTeams(W, region, tier).map(t => t.id);
      const key = `${W.year}-${split}-${r}-${tier}`;
      const c = W.comps[key] = { key, name: `${tierName(region, tier)} ${split === 'spring' ? 'Spring' : 'Summer'}`, kind: 'league', region, tier, year: W.year, split, teams: ids, table: tableFor(ids), done: false };
      const rounds = roundRobin(ids, !isV2(W)), k = Math.ceil(rounds.length / LEAGUE_WEEKS);
      const offs = [[5], [4, 5], [3, 4, 5], [2, 3, 4, 5]][k - 1];
      rounds.forEach((pairs, i) => {
        const day = start + 7 * Math.floor(i / k) + offs[i % k];
        for (const [a, b] of pairs) newSeries(W, c, a, b, 1, day, `Week ${Math.floor(i / k) + 1}`);
      });
    }
  });
}

// ---------------- Brackets ----------------
// Match defs: { id, a, b, bo, day, label } where a/b are 'S3' (seed 3), 'W:M1' (winner of M1) or 'L:M1'.
const DOUBLE_ELIM = [
  ['M1', 'S3', 'S6', 3, 0, 'Upper round 1'], ['M2', 'S4', 'S5', 3, 0, 'Upper round 1'],
  ['M3', 'S1', 'W:M2', 3, 1, 'Upper semifinal'], ['M4', 'S2', 'W:M1', 3, 1, 'Upper semifinal'], ['M5', 'L:M1', 'L:M2', 3, 1, 'Lower round 1'],
  ['M6', 'W:M3', 'W:M4', 5, 2, 'Upper final'], ['M7', 'L:M3', 'W:M5', 3, 2, 'Lower round 2'],
  ['M8', 'W:M7', 'L:M4', 3, 3, 'Lower round 3'], ['M9', 'W:M8', 'L:M6', 5, 4, 'Lower final'], ['GF', 'W:M6', 'W:M9', 5, 5, 'Grand final'],
];
// 8-team Double Elimination (Vernal Swiss Playoffs: Top 8 from 16-team Swiss).
const DOUBLE_ELIM_8 = [
  ['UQ1', 'S1', 'S8', 5, 0, 'Upper QF'], ['UQ2', 'S4', 'S5', 5, 0, 'Upper QF'],
  ['UQ3', 'S2', 'S7', 5, 0, 'Upper QF'], ['UQ4', 'S3', 'S6', 5, 0, 'Upper QF'],
  ['LR1', 'L:UQ1', 'L:UQ2', 5, 1, 'Lower R1'], ['LR2', 'L:UQ3', 'L:UQ4', 5, 1, 'Lower R1'],
  ['US1', 'W:UQ1', 'W:UQ2', 5, 1, 'Upper SF'], ['US2', 'W:UQ3', 'W:UQ4', 5, 1, 'Upper SF'],
  ['LQ1', 'L:US2', 'W:LR1', 5, 2, 'Lower QF'], ['LQ2', 'L:US1', 'W:LR2', 5, 2, 'Lower QF'],
  ['LS1', 'W:LQ1', 'W:LQ2', 5, 3, 'Lower SF'], ['UF', 'W:US1', 'W:US2', 5, 3, 'Upper Final'],
  ['LF', 'L:UF', 'W:LS1', 5, 4, 'Lower Final'], ['GF', 'W:UF', 'W:LF', 5, 5, 'Grand Final'],
];
// 16-team Double Elimination (Grand Convergence Swiss Playoffs: Seeds 1-8 Upper, Seeds 9-16 Lower R1).
const DOUBLE_ELIM_16 = [
  ['L1A', 'S9', 'S16', 3, 0, 'Lower R1'], ['L1B', 'S12', 'S13', 3, 0, 'Lower R1'],
  ['L1C', 'S10', 'S15', 3, 0, 'Lower R1'], ['L1D', 'S11', 'S14', 3, 0, 'Lower R1'],
  ['UQ1', 'S1', 'S8', 5, 0, 'Upper QF'], ['UQ2', 'S4', 'S5', 5, 0, 'Upper QF'],
  ['UQ3', 'S2', 'S7', 5, 0, 'Upper QF'], ['UQ4', 'S3', 'S6', 5, 0, 'Upper QF'],
  ['L2A', 'L:UQ1', 'W:L1A', 5, 1, 'Lower R2'], ['L2B', 'L:UQ2', 'W:L1B', 5, 1, 'Lower R2'],
  ['L2C', 'L:UQ3', 'W:L1C', 5, 1, 'Lower R2'], ['L2D', 'L:UQ4', 'W:L1D', 5, 1, 'Lower R2'],
  ['L3A', 'W:L2A', 'W:L2B', 5, 2, 'Lower R3'], ['L3B', 'W:L2C', 'W:L2D', 5, 2, 'Lower R3'],
  ['US1', 'W:UQ1', 'W:UQ2', 5, 2, 'Upper SF'], ['US2', 'W:UQ3', 'W:UQ4', 5, 2, 'Upper SF'],
  ['LQ1', 'L:US2', 'W:L3A', 5, 3, 'Lower QF'], ['LQ2', 'L:US1', 'W:L3B', 5, 3, 'Lower QF'],
  ['LS1', 'W:LQ1', 'W:LQ2', 5, 4, 'Lower SF'], ['UF', 'W:US1', 'W:US2', 5, 4, 'Upper Final'],
  ['LF', 'L:UF', 'W:LS1', 5, 5, 'Lower Final'], ['GF', 'W:UF', 'W:LF', 5, 6, 'Grand Final'],
];
const defs = (rows, days) => rows.map(([id, a, b, bo, r, label]) => ({ id, a, b, bo, day: days[r], label, sid: null }));

function resolveSrc(W, c, src) {
  if (src[0] === 'S') return c.seeds[+src.slice(1) - 1] ?? null;
  const m = c.matches.find(x => x.id === src.slice(2)), s = m?.sid && W.series[m.sid];
  if (!s?.winner) return null;
  return src[0] === 'W' ? s.winner : (s.winner === s.a ? s.b : s.a);
}
function advanceBracket(W, c) {
  for (const m of c.matches) {
    if (m.sid) continue;
    const a = resolveSrc(W, c, m.a), b = resolveSrc(W, c, m.b);
    if (a && b) m.sid = newSeries(W, c, a, b, m.bo, Math.max(m.day, W.day + 1), m.label, m.id).id;
  }
  const final = c.matches.at(-1), fs = final.sid && W.series[final.sid];
  if (fs?.winner) finishCup(W, c, fs);
}
// Placement: bracket teams by the last match they played (later = better), then everyone else by seed.
function placements(W, c, final) {
  const last = {};
  c.matches.forEach((m, i) => { const s = m.sid && W.series[m.sid]; if (s) { last[s.a] = i; last[s.b] = i; } });
  const inBracket = Object.keys(last).sort((x, y) => last[y] - last[x] || (x === final.winner ? -1 : y === final.winner ? 1 : 0));
  return [...inBracket, ...c.seeds.filter(id => !(id in last))];
}

function finishCup(W, c, final) {
  if (c.done) return;
  c.done = true; c.champion = final.winner; c.placements = placements(W, c, final);
  const prizes = PRIZES[c.kind === 'playoffs' ? 'playoffs' : c.event] ?? [];
  const tierMult = c.kind === 'playoffs' ? [1, 0.25, 0.08][c.tier] ?? 1 : 1, minor = c.kind === 'playoffs' && c.tier > 0;
  const prize = i => Math.round((prizes[i] ?? 0) * tierMult);
  c.placements.forEach((id, i) => { if (prize(i)) money(W, team(W, id), prize(i) * 1000, 'prizes'); });
  const champ = team(W, final.winner);
  champ.trophies.push(`${c.name} ${W.year}`);
  historyTrophy(W, champ, c, [...champ.starters]);
  if (c.kind !== 'promo') {
    for (const [role, st] of Object.entries(champ.staff ?? {})) {
      if (!st) continue;
      (st.trophies ??= []).push({ comp: c.name, year: W.year, teamId: champ.id, teamName: champ.name, role });
    }
  }
  champ.rep = clamp(champ.rep + (c.kind === 'playoffs' ? (minor ? 1 : 3) : c.kind === 'promo' ? 0 : c.event === 'convergence' ? 10 : 6), 1, 100);
  if (c.kind !== 'promo' && !minor) W.champions.push({ year: W.year, comp: c.name, team: champ.name, teamId: champ.id });
  const loser = final.winner === final.a ? final.b : final.a;
  c.final = { loser, score: [final.wins[final.winner], final.wins[loser]], roster: [...champ.starters] };
  finalsMvp(W, c, final);
  if (c.kind === 'intl') c.awards = awardTable(W, c, 3); // event MVP and All-Event team (not added to player honours)
  // Award Signatures, in this order so the Finals MVP keeps Finals Poise over a title crown.
  const crown = minor ? null : c.kind === 'playoffs' || c.event === 'vernal' ? 'crown-of-the-split' : c.event === 'convergence' ? 'convergence-crown' : null;
  const sigAwards = [];
  if (crown) for (const pid of c.final.roster) {
    const info = signature(W, pid, crown, c, { silent: true });
    if (info) sigAwards.push(info);
  }
  if (c.finalsMvp && c.kind !== 'promo') {
    const info = signature(W, c.finalsMvp, 'finals-poise', c, { silent: true });
    if (info) sigAwards.push(info);
  }
  const u = team(W, W.userTeamId);
  const userInvolved = c.placements.includes(W.userTeamId);
  if (userInvolved && c.kind !== 'promo') {
    const place = c.placements.indexOf(W.userTeamId) + 1;
    mail(W, `${c.name}: ${place === 1 ? 'Champions!' : `finished ${ordinal(place)}`}`, place === 1 ? `${champ.name} lift the trophy and $${prize(0)}k in prize money.` : `Prize money: $${prize(place - 1)}k. ${champ.name} won the title.`, 'news');
  }
  if (c.kind !== 'promo' && (c.kind === 'intl' || c.tier === 0 || userInvolved)) {
    const immediate = c.kind === 'intl' || !u || c.region === u.region || userInvolved;
    newsChampion(W, c, champ, team(W, loser), c.final.score.join('-'), {
      finalsMvp: c.finalsMvp != null ? W.players[c.finalsMvp] : null,
      finalsWhy: c.finalsWhy ?? '',
      awards: c.awards ?? null,
      sigAwards,
      immediate,
    });
  }
}

function startPlayoffs(W, league) {
  const v2 = isV2(W), tier = league.tier;
  const r = REGIONS.indexOf(league.region), key = `${W.year}-${league.split}-po-${r}${tier ? `-${tier}` : ''}`;
  const base = D(W, ...SPLIT_START[league.split]) + 7 * LEAGUE_WEEKS + 4; // Saturday of week 10 (6 days after week 9 ends)
  const c = W.comps[key] = {
    key, name: `${v2 ? tierName(league.region, tier) : REGION_INFO[league.region].league} ${league.split === 'spring' ? 'Spring' : 'Summer'} Playoffs`, kind: 'playoffs', region: league.region, tier: v2 ? tier : 0, year: W.year, split: league.split,
    seeds: sortedTable(league.table).map(x => x.id).filter(id => !isCapBanned(W, team(W, id))).slice(0, v2 ? 8 : 6), done: false,
    matches: defs(v2 ? DOUBLE_ELIM_8 : DOUBLE_ELIM, [base, base + 1, base + 7, base + 8, base + 14, base + 15]),
  };
  c.teams = [...c.seeds];
  advanceBracket(W, c);
  if (c.seeds.includes(W.userTeamId)) mail(W, 'Playoffs!', `You finished ${ordinal(c.seeds.indexOf(W.userTeamId) + 1)} and enter the double-elimination playoffs.`, 'news');
}

// ---------------- Internationals ----------------
function shuffleRng(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const PERMS3 = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2],
  [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

/**
 * Region-protected seeded pot draw for Vernal Invitational (2×5) and Grand Convergence (3×5).
 * Maximizes inter-region matchups while keeping pot seeding balanced and randomized each year.
 */
export function drawIntlGroups(W, qualified, event, rng = Math.random) {
  const nGroups = event === 'vernal' ? 2 : 3;
  const groups = Array.from({ length: nGroups }, (_, g) => ({ name: `Group ${'ABC'[g]}`, teams: [] }));
  const regOf = id => team(W, id)?.region ?? '';

  if (event === 'vernal') {
    // 10 clubs (2 per region): strictly 1 club per region in each group (0 domestic civil wars).
    const byReg = new Map();
    for (const q of qualified) {
      const r = regOf(q.id);
      if (!byReg.has(r)) byReg.set(r, []);
      byReg.get(r).push(q);
    }
    const regs = [...byReg.entries()]
      .map(([r, list]) => {
        list.sort((a, b) => a.seed - b.seed || (team(W, b.id)?.rep ?? 0) - (team(W, a.id)?.rep ?? 0));
        return { r, list, topRep: team(W, list[0].id)?.rep ?? 0 };
      })
      .sort((a, b) => b.topRep - a.topRep);

    // Separate top 2 #1 seeds into opposite groups; randomly distribute remaining #1 seeds (2 vs 3 split).
    const topGroup = rng() < 0.5 ? 0 : 1;
    const assigned = new Map();
    if (regs[0]) assigned.set(regs[0].r, topGroup);
    if (regs[1]) assigned.set(regs[1].r, 1 - topGroup);
    const rest = shuffleRng(regs.slice(2), rng);
    rest.forEach((x, idx) => assigned.set(x.r, idx === 0 ? topGroup : 1 - topGroup));

    for (const { r, list } of regs) {
      const g0 = assigned.get(r) ?? 0;
      if (list[0]) groups[g0].teams.push(list[0].id);
      if (list[1]) groups[1 - g0].teams.push(list[1].id);
    }
    groups.forEach(g => { g.teams = shuffleRng(g.teams, rng); });
    return groups;
  }

  // Grand Convergence (15 clubs -> 3 groups of 5): 5 seeded pots of 3 with backtracking region protection.
  // Guarantees 0 civil wars for regions with <= 3 seeds, strict 2/1/1 for 4-seed regions, and no double-stacked group.
  const regTotal = {};
  for (const q of qualified) { const r = regOf(q.id); regTotal[r] = (regTotal[r] ?? 0) + 1; }
  const maxForReg = r => Math.ceil((regTotal[r] ?? 1) / nGroups);

  const pots = [];
  for (let i = 0; i < qualified.length; i += nGroups) {
    pots.push(qualified.slice(i, i + nGroups).map(q => ({ id: q.id, r: regOf(q.id) })));
  }

  const gCounts = Array.from({ length: nGroups }, () => ({}));
  const gDoubles = [0, 0, 0];
  const picks = new Array(pots.length);

  const solve = pIdx => {
    if (pIdx === pots.length) return true;
    const pot = pots[pIdx];
    const perms = shuffleRng(PERMS3, rng);
    for (const perm of perms) {
      let ok = true;
      for (let i = 0; i < pot.length; i++) {
        const g = perm[i], r = pot[i].r;
        const nextC = (gCounts[g][r] ?? 0) + 1;
        if (nextC > maxForReg(r)) { ok = false; break; }
        if (nextC === 2 && gDoubles[g] >= 1) { ok = false; break; }
      }
      if (!ok) continue;
      for (let i = 0; i < pot.length; i++) {
        const g = perm[i], r = pot[i].r;
        gCounts[g][r] = (gCounts[g][r] ?? 0) + 1;
        if (gCounts[g][r] === 2) gDoubles[g]++;
      }
      picks[pIdx] = perm;
      if (solve(pIdx + 1)) return true;
      for (let i = 0; i < pot.length; i++) {
        const g = perm[i], r = pot[i].r;
        if (gCounts[g][r] === 2) gDoubles[g]--;
        gCounts[g][r]--;
      }
    }
    return false;
  };

  if (solve(0)) {
    pots.forEach((pot, pIdx) => {
      const perm = picks[pIdx];
      pot.forEach((item, i) => groups[perm[i]].teams.push(item.id));
    });
  } else {
    // Fallback: greedy minimum same-region collision across pots.
    const counts = Array.from({ length: nGroups }, () => ({}));
    for (const pot of pots) {
      let bestPerm = PERMS3[0], bestPen = Infinity;
      for (const perm of shuffleRng(PERMS3, rng)) {
        let pen = 0;
        for (let i = 0; i < pot.length; i++) {
          const c = counts[perm[i]][pot[i].r] ?? 0;
          pen += c * c * 10 + c;
        }
        if (pen < bestPen) { bestPen = pen; bestPerm = perm; }
      }
      pot.forEach((item, i) => {
        const g = bestPerm[i];
        groups[g].teams.push(item.id);
        counts[g][item.r] = (counts[g][item.r] ?? 0) + 1;
      });
    }
  }
  return groups;
}

// ---------------- Swiss Stage engine (16-team Vernal & 32-team Convergence) ----------------
export function swissBuchholz(c, id) {
  const sw = c?.swiss;
  if (!sw) return 0;
  return (sw.played[id] ?? []).reduce((n, opp) => {
    const r = sw.table[opp];
    return n + (r ? (r.w - r.l) : 0);
  }, 0);
}

export function sortedSwiss(c) {
  const sw = c?.swiss;
  if (!sw) return [];
  const winReq = sw.winsToAdv ?? 3, lossReq = sw.lossesToElim ?? 3;
  const statusRank = r => (r.w >= winReq ? 2 : r.l >= lossReq ? 0 : 1);
  return Object.entries(sw.table)
    .map(([id, r]) => ({
      id, ...r,
      buchholz: swissBuchholz(c, id),
      status: r.w >= winReq ? 'adv' : r.l >= lossReq ? 'elim' : 'active',
    }))
    .sort((a, b) =>
      statusRank(b) - statusRank(a) ||
      (b.w - b.l) - (a.w - a.l) ||
      b.w - a.w ||
      b.buchholz - a.buchholz ||
      (b.gw - b.gl) - (a.gw - a.gl) ||
      (b.k - b.d) - (a.k - a.d)
    );
}

/**
 * Pair an even list of team IDs inside a Swiss bucket.
 * Round 1: top half vs bottom half with inter-region swaps.
 * Later rounds: avoids rematches strictly and prefers inter-region matchups via 2-opt swaps.
 */
function pairSwissBucket(W, ids, played, isRound1, rng = Math.random) {
  const n = ids.length;
  if (n < 2) return [];
  const regOf = id => team(W, id)?.region ?? '';
  const hasPlayed = (a, b) => (played[a] ?? []).includes(b);
  const pairCost = (a, b) => (hasPlayed(a, b) ? 1000 : 0) + (regOf(a) && regOf(a) === regOf(b) ? 25 : 0);

  let pairs = [];
  if (isRound1) {
    const half = Math.floor(n / 2);
    const top = shuffleRng(ids.slice(0, half), rng);
    const bot = shuffleRng(ids.slice(half), rng);
    for (let i = 0; i < half; i++) pairs.push([top[i], bot[i]]);
  } else {
    const pool = shuffleRng(ids, rng);
    for (let i = 0; i < n; i += 2) pairs.push([pool[i], pool[i + 1]]);
  }

  // Improve pairings via 2-opt swaps to eliminate rematches and minimize same-region clashes.
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const [a, b] = pairs[i], [c, d] = pairs[j];
        const cur = pairCost(a, b) + pairCost(c, d);
        if (cur === 0) continue;
        const sw1 = pairCost(a, d) + pairCost(c, b);
        const sw2 = isRound1 ? Infinity : (pairCost(a, c) + pairCost(b, d));
        if (sw1 < cur && sw1 <= sw2) {
          pairs[i] = [a, d]; pairs[j] = [c, b]; improved = true;
        } else if (sw2 < cur) {
          pairs[i] = [a, c]; pairs[j] = [b, d]; improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return pairs;
}

function scheduleSwissRound(W, c, rng = Math.random) {
  const sw = c.swiss;
  sw.round++;
  const winReq = sw.winsToAdv ?? 3, lossReq = sw.lossesToElim ?? 3;
  const active = Object.entries(sw.table)
    .filter(([, r]) => r.w < winReq && r.l < lossReq)
    .map(([id, r]) => ({ id, w: r.w, l: r.l }));
  if (!active.length) return false;

  // Group active teams by exact W-L record (highest wins first).
  const byRec = new Map();
  for (const x of active) {
    const key = `${x.w}-${x.l}`;
    if (!byRec.has(key)) byRec.set(key, []);
    byRec.get(key).push(x.id);
  }
  const bucketKeys = [...byRec.keys()].sort((a, b) => {
    const [aw, al] = a.split('-').map(Number);
    const [bw, bl] = b.split('-').map(Number);
    return (bw - bl) - (aw - al) || bw - aw;
  });

  // Preserve initial seed order for Round 1 top-half vs bottom-half split.
  const seedIdx = new Map(c.teams.map((id, i) => [id, i]));
  const day = Math.max(W.day + 1, c.startDay + (sw.round <= 3 ? sw.round : sw.round === 4 ? 5 : 7));
  const roundEntry = { round: sw.round, day, buckets: [] };

  for (const key of bucketKeys) {
    const [w, l] = key.split('-').map(Number);
    const list = byRec.get(key);
    if (sw.round === 1) list.sort((a, b) => (seedIdx.get(a) ?? 0) - (seedIdx.get(b) ?? 0));
    const bo = (w === winReq - 1 || l === lossReq - 1) ? 3 : 1;
    const pairs = pairSwissBucket(W, list, sw.played, sw.round === 1, rng);
    const sids = [];
    const tag = w === winReq - 1 && l === lossReq - 1 ? 'Decider' : w === winReq - 1 ? 'Advancement' : l === lossReq - 1 ? 'Elimination' : `Round ${sw.round}`;
    for (const [a, b] of pairs) {
      (sw.played[a] ??= []).push(b);
      (sw.played[b] ??= []).push(a);
      const s = newSeries(W, c, a, b, bo, day, `Swiss R${sw.round} (${key}) · ${tag}`);
      sids.push(s.id);
    }
    roundEntry.buckets.push({ record: key, bo, tag, sids });
  }
  sw.rounds.push(roundEntry);
  return true;
}

function advanceSwiss(W, c) {
  const sw = c.swiss;
  if (!sw || c.matches) return;
  const winReq = sw.winsToAdv ?? 3, lossReq = sw.lossesToElim ?? 3;
  const remaining = Object.values(sw.table).filter(r => r.w < winReq && r.l < lossReq).length;
  if (remaining > 0) {
    scheduleSwissRound(W, c);
  } else {
    startIntlKnockouts(W, c);
  }
}

export function startInternational(W, event) {
  const split = event === 'vernal' ? 'spring' : 'summer';
  const format = intlFormatOf(W);
  const quotaMap = intlQuota(W, event);
  const qualified = [];
  REGIONS.forEach((region, r) => {
    const po = W.comps[`${W.year}-${split}-po-${r}`], lg = W.comps[`${W.year}-${split}-${r}-0`];
    const order = [...(po?.placements ?? []), ...(lg ? sortedTable(lg.table).map(x => x.id) : [])].filter((id, i, a) => a.indexOf(id) === i);
    order.filter(id => !isCapBanned(W, team(W, id))).slice(0, quotaMap[region] ?? 2).forEach((id, seed) => qualified.push({ id, seed }));
  });
  qualified.sort((a, b) => a.seed - b.seed || (team(W, b.id)?.rep ?? 0) - (team(W, a.id)?.rep ?? 0));

  const key = `${W.year}-${event}`, start = W.day;
  const teamIds = qualified.map(q => q.id);

  if (format === 'swiss') {
    const c = W.comps[key] = {
      key, name: EVENTS[event], kind: 'intl', event, format: 'swiss', year: W.year, startDay: start,
      teams: teamIds, groups: null,
      swiss: { winsToAdv: 3, lossesToElim: 3, round: 0, table: tableFor(teamIds), played: Object.fromEntries(teamIds.map(id => [id, []])), rounds: [] },
      matches: null, seeds: null, done: false, left: 0,
    };
    scheduleSwissRound(W, c);
    if (c.teams.includes(W.userTeamId)) {
      mail(W, `Qualified for the ${c.name}!`, `You are among the ${c.teams.length} clubs entering the Swiss Stage (3 wins to advance, 3 losses eliminated), followed by Double Elimination playoffs.`, 'news');
    }
    if (qualified[0]) newsIntlStart(W, c, team(W, qualified[0].id));
    return c;
  }

  // Classic Groups format (10 clubs for Vernal, 15 for Convergence)
  const groups = drawIntlGroups(W, qualified, event);
  const c = W.comps[key] = { key, name: EVENTS[event], kind: 'intl', event, format: 'groups', year: W.year, startDay: start, teams: teamIds, groups, swiss: null, matches: null, seeds: null, done: false, left: 0 };
  for (const g of groups) {
    g.table = tableFor(g.teams);
    roundRobin(g.teams, false).forEach((pairs, i) => { for (const [a, b] of pairs) newSeries(W, c, a, b, 1, start + 1 + i, `Group stage day ${i + 1}`); });
  }
  c.koStart = start + 9;
  if (c.teams.includes(W.userTeamId)) mail(W, `Qualified for the ${c.name}!`, `${groups.find(g => g.teams.includes(W.userTeamId)).name}. The group stage starts tomorrow; the top teams reach the Bo5 knockouts.`, 'news');
  if (qualified[0]) newsIntlStart(W, c, team(W, qualified[0].id));
  return c;
}

function startIntlKnockouts(W, c) {
  if (c.swiss) {
    const ordered = sortedSwiss(c);
    c.seeds = ordered.map(x => x.id);
    const b = Math.max(W.day + 2, (c.startDay ?? W.day) + 9);
    if (c.event === 'vernal') {
      // 8-team Double Elimination (all 8 Swiss qualifiers)
      c.bracketKind = 'de8';
      c.matches = defs(DOUBLE_ELIM_8, [b, b + 2, b + 5, b + 7, b + 9, b + 12]);
    } else {
      // 16-team Double Elimination (Seeds 1-8 Upper Bracket, Seeds 9-16 Lower R1)
      c.bracketKind = 'de16';
      c.matches = defs(DOUBLE_ELIM_16, [b, b + 2, b + 4, b + 7, b + 9, b + 12, b + 15]);
    }
    advanceBracket(W, c);
    return;
  }

  const ranked = c.groups.map(g => sortedTable(g.table));
  const cmp = (x, y) => y.w - x.w || (y.k - y.d) - (x.k - x.d);
  const byPos = pos => ranked.map(r => r[pos]).filter(Boolean).sort(cmp).map(x => x.id);
  const b = c.koStart;
  if (c.event === 'vernal') {
    c.seeds = [...byPos(0), ...byPos(1), ...byPos(2), ...byPos(3), ...byPos(4)];
    c.matches = defs([['SF1', 'S1', 'S4', 5, 0, 'Semifinal'], ['SF2', 'S2', 'S3', 5, 0, 'Semifinal'], ['F', 'W:SF1', 'W:SF2', 5, 1, 'Final']], [b, b + 6]);
  } else {
    c.seeds = [...byPos(0), ...byPos(1), ...byPos(2), ...byPos(3), ...byPos(4)];
    c.matches = defs([
      ['QF1', 'S1', 'S8', 5, 0, 'Quarterfinal'], ['QF2', 'S4', 'S5', 5, 0, 'Quarterfinal'], ['QF3', 'S2', 'S7', 5, 1, 'Quarterfinal'], ['QF4', 'S3', 'S6', 5, 1, 'Quarterfinal'],
      ['SF1', 'W:QF1', 'W:QF2', 5, 2, 'Semifinal'], ['SF2', 'W:QF3', 'W:QF4', 5, 2, 'Semifinal'], ['F', 'W:SF1', 'W:SF2', 5, 3, 'Final'],
    ], [b, b + 1, b + 7, b + 14]);
  }
  advanceBracket(W, c);
}

// ---------------- Promotion and relegation ----------------
// Per region, decided on the summer tables: Top league last <-> Tier 2 first (direct); Top league 2nd-last v
// Tier 2 second (Bo5 play-in); Tier 2 last <-> Academy first (direct).
const SPLIT_LABEL = { spring: 'Spring', summer: 'Summer' };
// v2, per region and after every split: league 16th <-> Challengers champion; Challengers 10th <-> Amateur champion (direct);
// league 15th v Challengers playoff runner-up and Challengers 9th v Amateur playoff runner-up (Bo5, lower seed up on a win).
function startTierSeries(W, split, event) {
  const comps = Object.values(W.comps).filter(c => c.year === W.year && c.split === split && c.kind === 'playoffs');
  if (comps.some(c => !c.done)) { W.events.push({ day: W.day + 1, kind: event, label: SPLIT_LABEL[split] + ' promotion series' }); return; }
  W.promo = [];
  REGIONS.forEach((region, r) => {
    const lg = tier => W.comps[`${W.year}-${split}-${r}-${tier}`].placements;
    const po = tier => W.comps[`${W.year}-${split}-po-${r}${tier ? `-${tier}` : ''}`];
    const [l0, l1] = [lg(0), lg(1)];
    W.promo.push({ id: l0[15], to: 1 }, { id: po(1).champion, to: 0 }, { id: l1[9], to: 2 }, { id: po(2).champion, to: 1 });
    for (const tier of [0, 1]) {
      const key = `${W.year}-${split}-promo-${r}-${tier}`;
      const c = W.comps[key] = { key, name: `${tierName(region, tier)} promotion series`, kind: 'promo', region, tier, year: W.year, split, seeds: tier ? [l1[8], po(2).final.loser] : [l0[14], po(1).final.loser], done: false, matches: defs([['P', 'S1', 'S2', 5, 0, 'Promotion series']], [W.day + 3]) };
      c.teams = [...c.seeds];
      advanceBracket(W, c);
      if (c.seeds.includes(W.userTeamId)) mail(W, 'Promotion series', `A Bo5 decides who plays in the ${tierName(region, tier)} next.`, 'board');
    }
  });
}
// Auto moves plus each series result (lower seed won -> swap).
function tierMoves(W, split) {
  const moves = [...(W.promo ?? [])];
  for (const c of Object.values(W.comps)) if (c.kind === 'promo' && c.year === W.year && c.split === split) {
    const [top, low] = c.seeds;
    if (c.champion === low) moves.push({ id: low, to: c.tier }, { id: top, to: c.tier + 1 });
  }
  return moves;
}
// A host that loses its academy loanee can fall below the minimum squad: top up AI clubs from free agents.
const refillShortClubs = W => { for (const t of W.teams) if (t.id !== W.userTeamId && t.players.length < ROSTER_MIN) fillAndStart(W, t); };
export function applyTierMoves(W, moves, split) {
  const done = moves.map(m => ({ id: m.id, from: team(W, m.id).tier, to: m.to, split }));
  for (const m of done) team(W, m.id).tier = m.to;
  for (const m of done) {
    const t = team(W, m.id);
    boardTarget(W, t);
    if (m.id === W.userTeamId && m.to !== m.from) mail(W, m.to < m.from ? 'Promoted!' : 'Relegated', m.to < m.from ? `You move up to the ${tierName(t.region, m.to)}.` : `You drop to the ${tierName(t.region, m.to)}. The wage cap falls to match.`, 'board');
  }
  (W.promoLog ??= []).push(...done);
  returnAcademyLoans(W, { hostTop: true }); refillShortClubs(W);
  return done;
}

function startPromotion(W) {
  W.promo = [];
  REGIONS.forEach((region, r) => {
    const t0 = sortedTable(W.comps[`${W.year}-summer-${r}-0`].table), t1 = sortedTable(W.comps[`${W.year}-summer-${r}-1`].table), t2 = sortedTable(W.comps[`${W.year}-summer-${r}-2`].table);
    W.promo.push({ id: t0.at(-1).id, to: 1 }, { id: t1[0].id, to: 0 }, { id: t1.at(-1).id, to: 2 }, { id: t2[0].id, to: 1 });
    const key = `${W.year}-promo-${r}`;
    const c = W.comps[key] = { key, name: `${region} promotion play-in`, kind: 'promo', region, tier: 0, year: W.year, seeds: [t0.at(-2).id, t1[1].id], done: false, matches: defs([['P', 'S1', 'S2', 5, 0, 'Promotion play-in']], [W.day + 3]) };
    c.teams = [...c.seeds];
    advanceBracket(W, c);
    for (const m of W.promo.slice(-4)) if (m.id === W.userTeamId) mail(W, m.to < team(W, m.id).tier ? 'Promoted!' : 'Relegated', m.to < team(W, m.id).tier ? `You move up to the ${tierName(region, m.to)} next season.` : `You drop to the ${tierName(region, m.to)} next season. The wage cap falls to match.`, 'board');
    if (c.seeds.includes(W.userTeamId)) mail(W, 'Promotion play-in', `A Bo5 decides who plays in the ${REGION_INFO[region].league} next season.`, 'board');
  });
}
function applyPromotion(W) {
  const moves = [...(W.promo ?? [])];
  for (const c of Object.values(W.comps)) if (c.kind === 'promo' && c.year === W.year && c.done) {
    const [top, chall] = c.seeds;
    if (c.champion === chall) moves.push({ id: chall, to: 0 }, { id: top, to: 1 });
  }
  for (const m of moves) team(W, m.id).tier = m.to;
  W.promo = null;
  return moves;
}

// ---------------- Games ----------------
export const nextGameSides = s => (s.games.length % 2 === 0 ? [s.a, s.b] : [s.b, s.a]);
export const starterPlayers = (W, t) => t.starters.map(id => W.players[id]);
// Traits, condition and playing out of position scale a player's attributes for the engine;
// morale is passed through to engine.ts formRoll (capped around ±1 win-prob point, no death spirals).
export function enginePlayer(p, slot, champ, t) {
  const pos = p.role === ROLES[slot] ? 1 : 0.88;
  const m = (0.9 + (p.condition ?? 100) * 0.001) * pos * (1 + healthAttrPenalty(p));
  const out = { id: p.id, name: p.name, champ, prof: effProf(p, slot, champ), morale: p.morale ?? 60 };
  const chem = t ? chemBonus(t) : {};
  for (const k of ATTRS) {
    const v = p[k] + p.traits.reduce((n, tr) => n + (TRAITS[tr]?.[k] ?? 0), 0) + (chem[k] ?? 0);
    out[k] = clamp(k === 'resilience' || k === 'clutch' ? v : v * m, 1, 99);
  }
  return out;
}
export const coachRating = t => {
  const h = t.staff?.head, s = t.staff?.strategy;
  const hTact = h ? coachAttr(h, 'tactics') : 6;
  const sScore = s ? Math.round(coachAttr(s, 'tactics') * 0.5 + coachAttr(s, 'drafting') * 0.5) : 6;
  return Math.round((hTact * 2 + sScore) / 3);
};
export function engineTeam(W, t, picks, plan = t.plan, cards = [], opts = {}) {
  return { name: t.name, color: t.color, ai: t.id !== W.userTeamId, plan, coach: coachRating(t), lineup: starterPlayers(W, t).map((p, i) => enginePlayer(p, i, picks[i], t)), cards: [...cards.map(cardSpec), ...passiveCards(t, plan, opts)] };
}
// ---------- Tactic Cards (js/cards.js): pool of the starters, Fearless within a series, rest after a match, AI loadouts ----------
export const cardPool = (W, t) => poolOf(starterPlayers(W, t));
/** Resting cards of a team: { 'pid:cardId': games still to sit out }. */
export const restOf = t => (t.rest ??= {});
/** Cards a team can't load: used this series (Fearless) plus resting ones. */
export const usedCards = (s, t) => [...new Set([...(s.cards?.[t.id] ?? []), ...Object.keys(restOf(t))])];
/** The AI coach's loadout: the best measured cards still legal this series, nudged toward the club's plan. Classic mode: none. */
export const aiLoadout = (W, s, t) => (W.classic ? [] : bestLoadout(cardPool(W, t), usedCards(s, t), t.plan, headOf(t)?.style));
/** Mark a loadout used for the rest of the series (Fearless cards); it then rests for the team's next 1 (Common), 2 (Rare) or 3 (Epic, Signature) games. Called once per team game. */
export function loadCards(s, t, cards) {
  const rest = restOf(t);
  for (const k in rest) if (--rest[k] <= 0) delete rest[k];
  for (const c of cards) rest[c.key] = RARITY[CARDS[c.id].signature ? 'signature' : c.rarity].rest;
  (s.cards ??= {})[t.id] = [...(s.cards[t.id] ?? []), ...cards.map(c => c.key)];
  return cards;
}
export function stakesOf(W, s) {
  const c = W.comps[s.comp];
  const rival = isRivalry(W, s.a, s.b) ? 0.3 : 0;
  if (c.kind === 'league') return rival;
  const decider = Object.values(s.wins).every(w => w === Math.floor(s.bestOf / 2));
  return Math.min(1, (s.match === 'GF' || s.match === 'F' ? 0.7 : 0.4) + (decider ? 0.3 : 0) + rival);
}
// A background game: AI draft both sides, return a serializable engine job.
export function gameJob(W, s) {
  const [blue, red] = nextGameSides(s).map(id => team(W, id));
  const c = W.comps[s.comp];
  const isWC = c.kind === 'worldcup' || c.kind === 'wc-playin';
  const [cb, cr] = [blue, red].map(t => loadCards(s, t, aiLoadout(W, s, t)));
  const sideCards = [cb, cr];
  const d = autoDraft(starterPlayers(W, blue), starterPlayers(W, red), Math.random, {
    prefs: [blue, red].map((t, side) => ({
      ...draftPrefs(W, t, matchPlan(W, s, t)),
      cards: sideCards[side],
      enemyCards: sideCards[1 - side],
    })),
  });
  const full = involvesUser(W, s) || CFG.simDetail === 'all' || (CFG.simDetail === 'top' && (c.tier === 0 || c.kind === 'intl' || isWC));
  const cards = [cb, cr].flatMap((loadout, side) => loadout.map(c => ({ side, id: c.id, pid: c.pid, rarity: c.rarity })));
  const playoffs = c.kind === 'playoffs' || c.kind === 'intl' || isWC;
  const arena = rollArena();
  return { s, blue: blue.id, red: red.id, draft: { picks: d.picks, bans: d.bans }, cards, arena, payload: { teamA: engineTeam(W, blue, d.picks[0], matchPlan(W, s, blue, d.picks[0]), cb, { playoffs }), teamB: engineTeam(W, red, d.picks[1], matchPlan(W, s, red, d.picks[1]), cr, { playoffs }), seed: Math.floor(Math.random() * 2 ** 31), fast: !full, opts: { stakes: stakesOf(W, s), patch: W.patch?.mods, arena } } };
}

// obj = seconds on capture points.
const emptyAgg = () => ({ gp: 0, w: 0, k: 0, d: 0, a: 0, obj: 0, dmg: 0, taken: 0, heal: 0, rating: 0, mins: 0, mvp: 0 });
export const emptyTeam = () => ({ gp: 0, w: 0, kills: 0, deaths: 0, score: 0, scoreAgainst: 0, caps: 0, mins: 0, fb: 0 });
export { emptyAgg };
// Reports keep a dedicated, series-atomic retention:
// - main pool: your games + finals, pruned as whole completed series at REPORT_KEEP game reports;
// - event pool: AI-vs-AI international / World Cup / Play-in games, stored compact (no replay config) in a
//   separate budget so bulk event games can never evict your games, finals or the running event's series.
const REPORT_KEEP = 40;
const EVENT_REPORT_KEEP = 160;
const SCRIM_REPORT_KEEP = 25;
const isEventComp = c => !!c && (c.kind === 'intl' || c.kind === 'worldcup' || c.kind === 'wc-playin');
const isFinalSeries = s => s?.match === 'GF' || s?.match === 'F';
function compactEventReport(sum, s, blue, red, draft) {
  const { config, diagnostics, strategy, ...rest } = sum;
  return { ...rest, blue, red, comp: s.comp, sid: s.id, picks: draft.picks, bans: draft.bans, event: true };
}
function reportPoolOf(W, r, g, s) {
  if (r?.scrim) return 'scrim';
  if (s) return involvesUser(W, s) || isFinalSeries(s) ? 'main' : (isEventComp(W.comps?.[s.comp]) ? 'event' : 'main');
  if (r?.event === true) return 'event';
  if (r?.event === false) return 'main';
  return isEventComp(W.comps?.[r?.comp ?? g?.comp]) ? 'event' : 'main';
}
// Keep reports series-atomic: a series is either wholly kept or wholly pruned, so a report tab never loses
// games 1-2 while games 3-5 survive. Active series / active event comps are never pruned until they finish.
export function pruneReports(W) {
  const reports = W.reports;
  if (!reports) return;
  const keys = Object.keys(reports);
  if (!keys.length) return;
  const gameCache = new Map();
  const gameOf = id => {
    if (gameCache.has(id)) return gameCache.get(id);
    const g = (W.games ?? []).find(x => x && (x.id === id || x.id === +id)) ?? null;
    gameCache.set(id, g);
    return g;
  };
  const pools = { main: new Map(), event: new Map(), scrim: new Map() };
  for (const key of keys) {
    const r = reports[key];
    if (!r) continue;
    const id = +key;
    let g = null;
    if (!r.scrim && r.sid == null) {
      g = gameOf(id);
      if (g?.sid) r.sid = g.sid; // lazily backfill old saves so their partial series prune as a group
    }
    const sid = r.sid ?? null;
    const s = sid ? W.series?.[sid] ?? null : null;
    const pool = reportPoolOf(W, r, g, s);
    const groups = pools[pool];
    const gkey = r.scrim ? (r.scrimId != null ? `sc:${r.scrimId}` : `o:${id}`) : (sid ? `s:${sid}` : `o:${id}`);
    let grp = groups.get(gkey);
    if (!grp) {
      const c = s ? W.comps?.[s.comp] : null;
      const protect = s ? (pool === 'event' ? (!s.winner || (c ? !c.done : false)) : !s.winner) : false;
      grp = { sid, pool, ids: [], maxId: id, day: s?.day ?? g?.day ?? -1, protect };
      groups.set(gkey, grp);
    }
    grp.ids.push(id);
    if (id > grp.maxId) grp.maxId = id;
    if (g && g.day > grp.day) grp.day = g.day;
  }
  const prunePool = (pool, keep) => {
    let total = pool.reduce((n, grp) => n + grp.ids.length, 0);
    if (total <= keep) return;
    const ordered = pool.filter(grp => !grp.protect).sort((a, b) => a.maxId - b.maxId || a.day - b.day || String(a.sid ?? '').localeCompare(String(b.sid ?? '')));
    for (const grp of ordered) {
      if (total <= keep) break;
      for (const id of grp.ids) delete reports[id];
      total -= grp.ids.length;
    }
  };
  prunePool([...pools.main.values()], REPORT_KEEP);
  prunePool([...pools.event.values()], EVENT_REPORT_KEEP);
  prunePool([...pools.scrim.values()], SCRIM_REPORT_KEEP);
}

export function recordGame(W, s, sum, blue, red, draft, cardLoadouts = []) {
  const winner = sum.winner === 0 ? blue : red, c = W.comps[s.comp];
  const isWC = c.kind === 'worldcup' || c.kind === 'wc-playin';
  const arena = sum.config?.arena_effect ?? 'sanctum';
  const firstCap = sum.events?.find(e => e.type === 'capture')?.side ?? -1;
  const earlyKills = sum.events ? sum.events.filter(e => e.type === 'kill' && e.t <= 90).length : 0;
  const g = {
    id: W.nextGame++, comp: s.comp, sid: s.id, year: W.year, day: W.day, n: s.games.length + 1, blue, red, winner, dur: Math.round(sum.duration),
    kills: sum.kills, score: sum.score, caps: sum.caps, fb: sum.fbSide, fc: firstCap, ek: earlyKills, mvp: sum.mvp, picks: draft.picks, bans: draft.bans, arena,
    pl: c.tier === 0 || c.kind === 'intl' || isWC || involvesUser(W, s) ? sum.players.map(p => [p.pid, p.champ, p.k, p.d, p.a, p.obj, p.dmg, p.rating, Math.round(p.taken ?? 0), Math.round(p.heal ?? 0)]) : null, // lower tiers: result only (save size)
    fast: !!sum.fast, pt: W.patch?.id,
  };
  if (involvesUser(W, s) && sum.strategy) g.docs = [playedDoctrine(sum, 0), playedDoctrine(sum, 1)]; // what adaptive opponents scout
  const cards = cardGameRecord(W, sum, cardLoadouts);
  if (cards) g.cards = cards;
  W.games.push(g);
  s.games.push(g.id); s.wins[winner]++;
  W.reports ??= {};
  const userReport = involvesUser(W, s), finalReport = isFinalSeries(s), eventReport = !userReport && !finalReport && isEventComp(c);
  if (userReport || finalReport) {
    let reportSum = sum;
    if (sum.config?.kit_patch) {
      const { kit_patch: _kp, ...restConfig } = sum.config;
      reportSum = { ...sum, config: restConfig };
    }
    W.reports[g.id] = {
      ...reportSum, blue, red, comp: s.comp, sid: s.id, picks: draft.picks, bans: draft.bans,
      pt: W.patch?.id ?? null, patchMods: W.patch?.mods ?? null, event: false,
    };
    pruneReports(W);
  } else if (eventReport) {
    W.reports[g.id] = {
      ...compactEventReport(sum, s, blue, red, draft),
      pt: W.patch?.id ?? null, patchMods: W.patch?.mods ?? null,
    };
    pruneReports(W);
  }
  const stakes = stakesOf(W, s);
  const statKey = isWC ? `${W.year}-wc` : s.comp;
  for (const pl of sum.players) {
    const p = W.players[pl.pid];
    if (!p) continue;
    const won = (pl.side === 0 ? blue : red) === winner;
    p.firstYear ??= W.year;
    if (isWC) p.wcCaps = (p.wcCaps ?? 0) + 1;
    const agg = p.stats[statKey] ??= emptyAgg();
    agg.gp++; if (won) agg.w++;
    agg.team = pl.side === 0 ? blue : red; // ponytail: club of the latest game in this competition; split rows per club if mid-split moves matter
    (agg.rc ??= [0, 0, 0, 0, 0])[ROLES.indexOf(pl.role)]++;
    for (const k of ['k', 'd', 'a', 'obj', 'dmg', 'taken', 'heal']) agg[k] += Math.round(pl[k]);
    agg.rating = Math.round((agg.rating + pl.rating) * 10) / 10;
    agg.mins = Math.round((agg.mins + sum.duration / 60) * 100) / 100;
    if (pl.pid === sum.mvp) agg.mvp++;
    const cs = p.champStats[pl.champ] ??= { gp: 0, w: 0, k: 0, d: 0, a: 0 };
    cs.gp++; if (won) cs.w++; cs.k += pl.k; cs.d += pl.d; cs.a += pl.a;
    p.history.unshift({ year: W.year, day: W.day, g: g.id, comp: s.comp, opp: pl.side === 0 ? red : blue, champ: pl.champ, k: pl.k, d: pl.d, a: pl.a, rating: pl.rating, win: won });
    p.history.length = Math.min(p.history.length, 5);
    p.form.push(pl.rating); if (p.form.length > 5) p.form.shift();
    grind(p, pl.champ, absDay(W), 0.5);
    stageResult(p, pl.champ, won, stakes);
  }
  matchFatigue(W, sum.players.map(p => p.pid));
  moraleAfterGame(W, sum, blue, red);
  recordsAfterGame(W, g, sum, c);
  if (!isWC) {
    historyAfterGame(W, sum, blue, red);
    g.viewers = fansAfterGame(W, sum, blue, red, stakesOf(W, s));
    for (const side of [0, 1]) chemAfterGame(W, team(W, side === 0 ? blue : red), sum.players.filter(p => p.side === side).map(p => p.pid), (side === 0 ? blue : red) === winner);
    [blue, red].forEach((tid, side) => {
      const ts = team(W, tid).season[s.comp] ??= emptyTeam();
      ts.gp++; if (tid === winner) ts.w++;
      ts.kills += sum.kills[side]; ts.deaths += sum.players.reduce((n, p) => n + (p.side === side ? p.d : 0), 0); // includes deaths with no killer
      ts.score += sum.score[side]; ts.scoreAgainst += sum.score[1 - side]; ts.caps += sum.caps[side];
      ts.mins += sum.duration / 60; if (sum.fbSide === side) ts.fb++;
    });
  }
  if (s.wins[winner] >= Math.ceil(s.bestOf / 2)) seriesDone(W, s, winner);
  return g;
}

const cmpPlayerId = (a, b) => {
  const sa = String(a), sb = String(b);
  const na = Number(sa.replace(/\D+/g, '')), nb = Number(sb.replace(/\D+/g, ''));
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb && /^\D*\d+$/.test(sa) && /^\D*\d+$/.test(sb)) return na - nb;
  return sa < sb ? -1 : sa > sb ? 1 : 0;
};
function seriesGameRecords(W, s) {
  const out = [];
  for (const id of s?.games ?? []) {
    const g = (W.games ?? []).find(x => x && (x.id === id || x.id === +id));
    if (g) out.push(g);
  }
  return out;
}
function winningTeamRows(W, g, winner) {
  const pl = Array.isArray(g?.pl) ? g.pl : [];
  if (!pl.length) return [];
  const blueWon = g.blue === winner, redWon = g.red === winner;
  if ((blueWon || redWon) && pl.length % 2 === 0) {
    const half = pl.length / 2;
    if (half > 0) return blueWon ? pl.slice(0, half) : pl.slice(half);
  }
  const t = W.teams ? team(W, winner) : null;
  const roster = new Set([...(t?.starters ?? []), ...(t?.players ?? [])]);
  if (roster.size) {
    const rows = pl.filter(l => roster.has(l?.[0]));
    if (rows.length) return rows;
  }
  return blueWon || redWon ? pl : [];
}
// Series MVP: only the series-winning team's players, highest mean rating across the series' game lines
// (g.pl), then game MVP count, wins, secondary stats and a stable player id. Falls back to counting game
// MVPs when result-only games have no player telemetry (lower-tier AI series).
function seriesMvpDetail(W, s) {
  if (!s?.winner) return null;
  const winner = s.winner;
  const games = seriesGameRecords(W, s);
  if (!games.length) return null;
  const agg = new Map();
  for (const g of games) {
    const won = g.winner === winner;
    for (const l of winningTeamRows(W, g, winner)) {
      if (!Array.isArray(l) || l.length < 8) continue;
      const pid = l[0];
      if (pid == null) continue;
      let a = agg.get(pid);
      if (!a) a = { pid, maps: 0, rating: 0, mvp: 0, wins: 0, k: 0, d: 0, a: 0, obj: 0, dmg: 0, taken: 0, heal: 0 }, agg.set(pid, a);
      a.maps++;
      a.rating += Number(l[7]) || 0;
      a.k += Number(l[2]) || 0; a.d += Number(l[3]) || 0; a.a += Number(l[4]) || 0;
      a.obj += Number(l[5]) || 0; a.dmg += Number(l[6]) || 0;
      a.taken += Number(l[8]) || 0; a.heal += Number(l[9]) || 0;
      if (won) a.wins++;
    }
  }
  if (agg.size) {
    const mvpCounts = new Map();
    for (const g of games) if (g.winner === winner && g.mvp != null) mvpCounts.set(g.mvp, (mvpCounts.get(g.mvp) ?? 0) + 1);
    for (const a of agg.values()) a.mvp = mvpCounts.get(a.pid) ?? 0;
    const list = [...agg.values()];
    const mean = x => (x.maps ? x.rating / x.maps : 0);
    list.sort((x, y) =>
      mean(y) - mean(x) || y.mvp - x.mvp || y.wins - x.wins ||
      y.dmg - x.dmg || y.k - x.k || y.a - x.a || y.obj - x.obj || y.heal - x.heal || y.taken - x.taken ||
      cmpPlayerId(x.pid, y.pid)
    );
    const top = list[0], avg = mean(top);
    const why = `Average rating ${avg.toFixed(2)} across ${top.maps} game${top.maps === 1 ? '' : 's'}${top.mvp ? `, ${top.mvp} game MVP${top.mvp === 1 ? '' : 's'}` : ''}.`;
    return { pid: top.pid, why };
  }
  const counts = new Map();
  let winGames = 0;
  for (const g of games) {
    if (g.winner !== winner) continue;
    winGames++;
    if (g.mvp == null) continue;
    counts.set(g.mvp, (counts.get(g.mvp) ?? 0) + 1);
  }
  const t = W.teams ? team(W, winner) : null;
  const roster = new Set([...(t?.starters ?? []), ...(t?.players ?? [])]);
  let pool = [...counts.entries()];
  if (!pool.length) return null;
  const withRoster = roster.size ? pool.filter(([pid]) => roster.has(pid)) : pool;
  if (withRoster.length) pool = withRoster;
  const known = pool.filter(([pid]) => W.players?.[pid]);
  if (known.length) pool = known;
  pool.sort((a, b) => b[1] - a[1] || cmpPlayerId(a[0], b[0]));
  const [pid, n] = pool[0];
  return { pid, why: `Game MVP in ${n} of ${winGames} win${winGames === 1 ? '' : 's'} in the series.` };
}
export function seriesMvpOf(W, s) {
  return seriesMvpDetail(W, s)?.pid ?? null;
}

export function seriesDone(W, s, winner) {
  s.winner = winner;
  const loser = winner === s.a ? s.b : s.a, c = W.comps[s.comp];
  if (c && (s.bestOf ?? 1) >= 3 && c.kind !== 'league') {
    const mv = seriesMvpDetail(W, s);
    if (mv?.pid != null) { s.mvp = mv.pid; s.mvpWhy = mv.why; }
  }
  c.left--;
  const table = c.kind === 'league' ? c.table
    : c.swiss && !c.matches ? c.swiss.table
    : c.groups && !c.matches ? c.groups.find(g => g.teams.includes(s.a))?.table
    : null;
  if (table) {
    table[winner].w++; table[loser].l++;
    for (const gid of s.games) {
      const g = W.games.find(x => x.id === gid);
      for (const [tid, side] of [[g.blue, 0], [g.red, 1]]) { table[tid].k += g.kills[side]; table[tid].d += g.kills[1 - side]; if (g.winner === tid) table[tid].gw++; else table[tid].gl++; }
    }
  }
  if (c.kind === 'worldcup' || c.kind === 'wc-playin') {
    worldcupCheckAdvance(W, c);
    // World Cup keeps its own Finals MVP award path; make the final series agree with it.
    if (c.kind === 'worldcup' && s.match === 'F' && c.finalsMvp != null && W.players?.[c.finalsMvp]) {
      s.mvp = c.finalsMvp;
      const wins = s.games.map(id => W.games.find(g => g.id === id)).filter(g => g?.winner === winner).length;
      const n = s.games.map(id => W.games.find(g => g.id === id)).filter(g => g?.winner === winner && g.mvp === c.finalsMvp).length;
      s.mvpWhy = `Game MVP in ${n} of ${wins} win${wins === 1 ? '' : 's'} in the final.`;
      if (!c.finalsWhy) c.finalsWhy = s.mvpWhy;
    }
    return;
  }
  const swing = isRivalry(W, s.a, s.b) ? 2 : 1; // rival games: double the morale swing
  for (const id of [winner, loser]) {
    const t = team(W, id), m = moraleRules(t), ps = teamPlayers(W, t), lead = id === loser && ps.some(p => has(p, 'leader')) ? 0.5 : 1; // a leader softens a loss
    if (id === loser) t.lostWeek = true;
    if (c.kind === 'league') t.seriesLossStreak = id === loser ? (t.seriesLossStreak ?? 0) + 1 : 0;
    for (const p of ps) p.morale = clamp(p.morale + (id === winner ? 3 * m.win : -3 * lead * m.loss) * swing * (has(p, 'volatile') ? 1.5 : 1), m.lo, m.hi);
  }
  if (c.kind === 'league') sackCheck(W, team(W, loser), 'streak');
  newsSeries(W, s, winner, isRivalry(W, s.a, s.b));
  if (s.match === 'GF' || s.match === 'F') addRivalry(W, s.a, s.b, 2);
  if (involvesUser(W, s)) {
    const won = winner === W.userTeamId, opp = team(W, won ? loser : winner);
    mail(W, `${won ? 'Win' : 'Loss'} vs ${opp.name} (${s.wins[W.userTeamId]}-${s.wins[opp.id]})`, `${c.name}, ${s.label}. ${won ? 'Morale is up.' : 'The squad needs a response.'}`, 'news', { series: s.id });
    boardSeries(W, s, won, c);
  }
  // Stage transitions.
  if (c.kind === 'league') {
    if (!c.done && c.left === 0) {
      c.done = true; c.placements = sortedTable(c.table).map(x => x.id);
      addRivalry(W, c.placements[0], c.placements[1], 1);
      for (const id of c.placements.slice(-2)) sackCheck(W, team(W, id), 'table');
      if (c.tier === 0) splitAwards(W, c);
      if (c.tier === 0 || isV2(W)) startPlayoffs(W, c);
      boardSplit(W, c);
    }
  } else if (c.swiss && !c.matches) {
    if (c.left === 0) advanceSwiss(W, c);
  } else if (c.groups && !c.matches) {
    if (c.left === 0) startIntlKnockouts(W, c);
  } else if (c.matches) advanceBracket(W, c);
}
export const seriesOf = (W, c) => Object.values(W.series).filter(s => s.comp === c.key);

// ---------------- Awards ----------------
const avgRating = (p, key, minGp) => { const a = p.stats[key]; return a && a.gp >= minGp ? shrinkRating(a.rating / a.gp, a.gp) : -1; };
// MVP, All-Pro teams and stat leaders of a competition, snapshotted (club, signature champion, reason) so they survive transfers and pruning.
export function awardTable(W, c, minGp) {
  const pool = Object.values(W.players).filter(p => p.stats[c.key]);
  const ranked = pool.filter(p => avgRating(p, c.key, minGp) > 0).sort((a, b) => avgRating(b, c.key, minGp) - avgRating(a, c.key, minGp));
  if (!ranked.length) return null;
  const byRole = role => ranked.filter(p => p.role === role);
  const mvp = ranked[0], agg = p => p.stats[c.key];
  const allPro1 = ROLES.map(r => byRole(r)[0]?.id ?? null), allPro2 = ROLES.map(r => byRole(r)[1]?.id ?? null);
  // Champions played per player in this competition (games with player lines).
  const played = {};
  for (const g of W.games) if (g.comp === c.key && g.pl) for (const [pid, champ] of g.pl) ((played[pid] ??= {})[champ] = (played[pid]?.[champ] ?? 0) + 1);
  const sig = id => { const m = played[id]; return m ? Object.entries(m).sort((a, b) => b[1] - a[1])[0][0] : null; };
  const teamDmg = {};
  for (const p of pool) teamDmg[agg(p).team] = (teamDmg[agg(p).team] ?? 0) + agg(p).dmg;
  const best = (fn, ps = ranked) => { const p = ps.slice().sort((a, b) => fn(b) - fn(a))[0]; return p ? { pid: p.id, team: agg(p).team, v: +fn(p).toFixed(2) } : null; };
  const rookies = ranked.filter(p => p.firstYear === c.year && p.age <= 21);
  const place = c.placements ? c.placements.indexOf(agg(mvp).team) + 1 : 0;
  const ids = [mvp.id, ...allPro1, ...allPro2, ...rookies.slice(0, 1).map(p => p.id)].filter(Boolean);
  return {
    mvp: mvp.id, allPro1, allPro2,
    why: `${place ? `${ordinal(place)} with ${team(W, agg(mvp).team).name} in the regular season. ` : ''}Average rating ${avgRating(mvp, c.key, minGp).toFixed(2)} over ${agg(mvp).gp} games, ${agg(mvp).mvp} game MVPs.`,
    teams: Object.fromEntries(ids.map(id => [id, agg(W.players[id]).team])),
    sig: Object.fromEntries(ids.map(id => [id, sig(id)])),
    leaders: {
      kda: best(p => (agg(p).k + agg(p).a) / Math.max(1, agg(p).d)),
      share: best(p => agg(p).dmg / Math.max(1, teamDmg[agg(p).team])),
      objm: best(p => agg(p).obj / Math.max(1, agg(p).mins)),
      pool: best(p => Object.keys(played[p.id] ?? {}).length),
      rookie: best(p => avgRating(p, c.key, minGp), rookies),
    },
  };
}
function splitAwards(W, c) {
  const minGp = Math.ceil((c.teams.length - 1) * 2 * 0.5);
  const a = awardTable(W, c, minGp);
  if (!a) return;
  c.awards = a;
  const mvp = W.players[a.mvp], { allPro1, allPro2 } = a;
  const tag = `${c.name} ${W.year}`;
  mvp.awards.push(`${tag} MVP`);
  allPro1.forEach(id => id && W.players[id].awards.push(`${tag} All-Pro 1st team`));
  allPro2.forEach(id => id && W.players[id].awards.push(`${tag} All-Pro 2nd team`));
  const sig = signature(W, mvp.id, 'pillar-of-the-split', c, { silent: true });
  const u = team(W, W.userTeamId);
  const immediate = !u || c.region === u.region || c.teams.includes(W.userTeamId) || [mvp.id, ...allPro1].some(id => id && u.players.includes(id));
  newsAward(W, c, mvp, avgRating(mvp, c.key, minGp), { awards: a, sig, immediate });
}
function signature(W, pid, id, c, { silent = false } = {}) {
  const p = W.players[pid];
  if (!p || W.classic) return null;
  const res = grantSignature(p, id);
  if (!res || res.capped) return null;
  const rom = ['', 'I', 'II', 'III'][res.newLv] ?? res.newLv;
  const eqName = CARDS[res.equipped]?.name ?? res.equipped;
  const eqNote = res.equipped === id
    ? (res.prevEquipped && res.prevEquipped !== id ? ` Auto-equipped over ${CARDS[res.prevEquipped].name}.` : '')
    : ` Keeping higher-tier ${eqName} Lv ${res.equippedLv} equipped.`;
  const isUserPlayer = !!team(W, W.userTeamId)?.players.includes(pid);
  if (!silent && isUserPlayer) {
    if (res.upgraded) {
      mail(W, `Signature upgraded: ${CARDS[id].name} ${rom}`, `${p.name} upgraded ${CARDS[id].name} to Tier ${rom} (${SIG_MULT[res.newLv]}× effect · ${CARDS[id].award}, ${c.name} ${W.year}).${eqNote}`, 'news');
    } else {
      mail(W, `Signature card: ${CARDS[id].name}`, `${p.name} earned ${CARDS[id].name} (${CARDS[id].award}, ${c.name} ${W.year}).${eqNote}`, 'news');
    }
  }
  return {
    pid,
    name: p.name,
    teamId: p.teamId,
    cardId: id,
    cardName: CARDS[id].name,
    award: CARDS[id].award,
    level: res.newLv,
    rom,
    upgraded: !!res.upgraded,
    mult: SIG_MULT[res.newLv],
    eqNote: isUserPlayer ? eqNote : '',
  };
}
function finalsMvp(W, c, final) {
  // Finals MVP is the final series' Series MVP (same player, stored once on the series and the comp).
  let pid = final.mvp != null && W.players?.[final.mvp] ? final.mvp : null;
  if (pid == null) {
    const mv = seriesMvpDetail(W, final);
    if (mv?.pid != null) { pid = mv.pid; final.mvp = pid; if (mv.why) final.mvpWhy = mv.why; }
  }
  if (pid == null || !W.players?.[pid]) return;
  c.finalsMvp = pid;
  W.players[pid].awards.push(`${c.name} ${W.year} Finals MVP`);
  const games = seriesGameRecords(W, final);
  const wins = games.filter(g => g.winner === final.winner);
  const mvpWins = wins.filter(g => g.mvp === pid).length;
  const lines = games.map(g => g?.pl?.find(l => l[0] === pid)).filter(Boolean);
  const champs = new Set(lines.map(l => l[1])).size, [k, d, a] = [2, 3, 4].map(i => lines.reduce((n, l) => n + l[i], 0));
  c.finalsWhy = `Game MVP in ${mvpWins} of ${wins.length} wins in the final${lines.length ? `; ${k}/${d}/${a} on ${champs} champion${champs > 1 ? 's' : ''}` : ''}.`;
}
function rookieAwards(W) {
  const out = {};
  REGIONS.forEach((region, r) => {
    const keys = ['spring', 'summer'].map(sp => `${W.year}-${sp}-${r}-0`);
    const rating = p => { let n = 0, gp = 0; for (const k of keys) { const a = p.stats[k]; if (a) { n += a.rating; gp += a.gp; } } return gp >= 10 ? shrinkRating(n / gp, gp) : -1; };
    const roy = Object.values(W.players).filter(p => p.firstYear === W.year && p.age <= 21 && rating(p) > 0).sort((a, b) => rating(b) - rating(a))[0];
    if (roy) { out[region] = roy.id; roy.awards.push(`${REGION_INFO[region].league} ${W.year} Rookie of the Year`); }
  });
  return out;
}

// ---------------- Day loop ----------------
export const todaySeries = W => (W.fixtures[W.day] ?? []).map(id => W.series[id]);
export const userSeriesToday = W => todaySeries(W).find(s => !s.winner && involvesUser(W, s)) ?? null;
export function nextUserSeries(W) {
  const days = Object.keys(W.fixtures).map(Number).filter(d => d >= W.day).sort((a, b) => a - b);
  for (const d of days) for (const id of W.fixtures[d]) { const s = W.series[id]; if (!s.winner && involvesUser(W, s)) return s; }
  return null;
}

// Play every unfinished series today (the user's too when includeUser). Series run game by game in parallel.
export async function playDay(W, run, { includeUser = false } = {}) {
  let pending = todaySeries(W).filter(s => !s.winner && (includeUser || !involvesUser(W, s)));
  while (pending.length) {
    const jobs = pending.map(s => gameJob(W, s));
    const sums = await run(jobs.map(j => j.payload));
    sums.forEach((sum, i) => recordGame(W, jobs[i].s, sum, jobs[i].blue, jobs[i].red, jobs[i].draft, jobs[i].cards));
    pending = pending.filter(s => !s.winner);
  }
}

// Close the day and move to the next: training, scouting, offers, weekly club tick on Mondays, dated events.
export function endDay(W) {
  const dow = weekday(W.year, W.day);
  for (const t of W.teams) dailyCondition(W, t, dow);
  healthDaily(W);
  const playingTodayTeamIds = new Set();
  for (const s of todaySeries(W)) { playingTodayTeamIds.add(s.a); playingTodayTeamIds.add(s.b); }
  scrimDaily(W, playingTodayTeamIds);
  soloqDaily(W, playingTodayTeamIds);
  scoutingTick(W); expireOffers(W);
  W.day++;
  if (W.day >= daysInYear(W.year)) { W.year++; W.day = 0; newSeason(W); }
  if (weekday(W.year, W.day) === 1) { weekly(W); boardWeekly(W); }
  recruitmentFocusTick(W);
  for (const e of W.events.filter(x => x.day === W.day)) runEvent(W, e);
}
function domesticDoneForIntl(W, event) {
  const split = event === 'vernal' ? 'spring' : 'summer';
  const leaguesOk = REGIONS.every((_, r) => {
    const lg = W.comps[`${W.year}-${split}-${r}-0`];
    if (!lg) return true;
    const po = W.comps[`${W.year}-${split}-po-${r}`];
    return !!(lg.done && po?.done);
  });
  if (!leaguesOk) return false;
  if (event === 'convergence') {
    if (Object.values(W.comps).some(c => c.kind === 'promo' && c.year === W.year && !c.done)) return false;
  }
  return true;
}
function runEvent(W, e) {
  switch (e.kind) {
    case 'summer':
      if (isV2(W)) {
        if (Object.values(W.comps).some(c => c.kind === 'promo' && c.year === W.year && c.split === 'spring' && !c.done)) { W.events.push({ ...e, day: W.day + 1 }); break; }
        applyTierMoves(W, tierMoves(W, 'spring'), 'spring'); W.promo = null;
        returnAcademyLoans(W, { split: 'spring' }); refillShortClubs(W); aiAcademyLoans(W);
      }
      startLeagues(W, 'summer'); break;
    case 'vernal':
      if (!domesticDoneForIntl(W, 'vernal')) { W.events.push({ ...e, day: W.day + 1 }); break; }
      startInternational(W, 'vernal');
      break;
    case 'convergence':
      if (!domesticDoneForIntl(W, 'convergence')) { W.events.push({ ...e, day: W.day + 1 }); break; }
      startInternational(W, 'convergence');
      break;
    case 'promo': isV2(W) ? startTierSeries(W, 'summer', 'promo') : startPromotion(W); break;
    case 'promo_spring': startTierSeries(W, 'spring', 'promo_spring'); break;
    case 'patch': newPatch(W); break;
    case 'wc_coaches': worldcupAppointCoaches(W); break;
    case 'wc_squads': worldcupAssembleSquads(W); break;
    case 'wc_groups': worldcupStartGroups(W); break;
    case 'rollover': rollover(W); break;
    default: break;
  }
}

// Sim controls. until: 'match' (stop before the user's next fixture), { year, day }, or 'season' (to the review).
// Stops on the user's fixture unless autoUser; shouldStop() lets the UI interrupt.
export async function simTo(W, run, { until = 'match', autoUser = false, shouldStop = () => false, onDay } = {}) {
  const employed = !!W.userTeamId;
  for (let guard = 0; guard < 800; guard++) {
    if (shouldStop()) return 'stopped';
    if (employed && !W.userTeamId) return 'sacked';
    if (until === 'match' && userSeriesToday(W) && guard > 0) return 'match';
    if (typeof until === 'object' && (W.year > until.year || (W.year === until.year && W.day >= until.day))) return 'date';
    if (W.rollover && !W.rollover.seen) return 'rollover';
    const mine = userSeriesToday(W);
    if (mine && !autoUser) return 'match';
    await playDay(W, run, { includeUser: autoUser });
    endDay(W);
    await onDay?.();
    if (until === 'match' && userSeriesToday(W)) return 'match';
  }
  return 'limit';
}

// ---------------- Rollover (Dec 31) ----------------
function rollover(W) {
  const u = userTeam(W);
  const roy = rookieAwards(W);
  let review = null;
  if (u) {
    const mine = Object.values(W.comps).filter(c => c.year === W.year && c.placements?.includes(u.id) && (c.kind === 'playoffs' || c.kind === 'league'));
    const best = mine.length ? Math.min(...mine.map(c => c.placements.indexOf(u.id) + 1)) : 99;
    // v2: net over the year (spring moves already applied, summer ones still pending): ends in a higher tier than it started.
    const pending = isV2(W) ? tierMoves(W, 'summer').filter(m => m.id === u.id) : [];
    const startTier = isV2(W) ? (W.promoLog.find(m => m.id === u.id)?.from ?? u.tier) : u.tier;
    const promoted = isV2(W) ? (pending.at(-1)?.to ?? u.tier) < startTier : (W.promo ?? []).some(m => m.id === u.id && m.to < u.tier);
    const met = best <= u.targetPlace || promoted;
    u.rep = clamp(u.rep + (met ? 5 : -5), 1, 100);
    review = { target: u.target, best, met, promoted };
    u.history.push({ year: W.year, best, target: u.target, met, tier: u.tier });
    mail(W, `Board review: target ${met ? 'met' : 'missed'}`, `Target: ${u.target}. Best finish: ${best < 99 ? ordinal(best) : 'none'}. Reputation is now ${u.rep}.`, 'board');
    for (const p of teamPlayers(W, u)) for (const pr of p.promises ?? []) if (pr.kind === 'title' && pr.year === W.year && !pr.broken && best > 2) {
      pr.broken = true; p.morale = clamp(p.morale - 10, 20, 100); p.wantsOut = true;
      mail(W, `${p.name} is unhappy`, `You promised ${p.name} a title challenge. A best finish of ${best < 99 ? ordinal(best) : 'none'} was not that.`, 'squad');
    }
    review.goals = boardReview(W, review);
    review.conf = W.board?.conf ?? null; review.sacked = !W.userTeamId;
  }
  coolRivalries(W);
  for (const t of W.teams) pruneChem(t);
  let moves;
  if (isV2(W)) { applyTierMoves(W, tierMoves(W, 'summer'), 'summer'); W.promo = null; moves = W.promoLog; } else moves = applyPromotion(W);
  const people = offseasonPlayers(W);
  offseasonCoaches(W);
  const sqRes = offseasonSoloQ(W);
  const hofClass = hofInductClass(W);
  resetSeasonBudgets(W);
  aiMarket(W, true);
  for (const t of W.teams) fillAndStart(W, t);
  for (const t of W.teams) if (t.id !== W.userTeamId) t.history.push({ year: W.year, tier: t.tier });
  // Archive the outgoing patch before any game data can be pruned, then prune patch history older than six months.
  ensurePatchArchive(W); if (W.patch) archivePatch(W, W.patch); prunePatchArchive(W);
  // Prune for save size: games and series detail of earlier years (results stay on the comps), retired players without awards/HoF eligibility.
  W.games = W.games.filter(g => g.year >= W.year);
  for (const [id, s] of Object.entries(W.series)) if (+s.comp.slice(0, 4) < W.year) delete W.series[id];
  for (const p of Object.values(W.players)) {
    if (p.retired && !p.hofYear && !p.awards.length && !hasRetiredJersey(W, p.id) && hofScore(W, p).score < HOF_KEEP_MIN) delete W.players[p.id];
  }
  W.rollover = {
    year: W.year, seen: false, review, moves: moves.map(m => ({ ...m, name: team(W, m.id).name, region: team(W, m.id).region })), roy,
    champions: W.champions.filter(c => c.year === W.year), worldCup: worldcupSummary(W, W.year),
    soloqRank1: sqRes?.awards ?? [],
    hofClass: hofClass.map(x => ({ pid: x.pid, name: x.name, tier: x.tier, score: x.score })),
    retired: people.retired, left: people.left, newgens: people.newgens.length,
  };
  mail(W, `${W.year} season review`, `The season is over. Contracts that ended have expired, ${people.newgens.length} newgens entered the free-agent pool, and the ${W.year + 1} schedule starts on ${fmtDate(W.year + 1, dayOfDate(W.year + 1, 0, 5))}.`, 'board');
}

// ---------------- Career start ----------------
export function setUserTeam(W, id) {
  W.userTeamId = id;
  const u = userTeam(W);
  initManager(W); W.manager.since = W.year; W.manager.sinceKey = W.year * 400 + W.day;
  boardTarget(W, u);
  if (!u.goals?.some(g => !g.done)) setGoals(W, u);
  for (const p of allPlayers(W, u)) p.morale = 72;
  autoStarters(W, u);
  mail(W, `Welcome to ${u.name}`, `The board expects you to ${u.target}. The Spring Split starts on ${fmtDate(W.year, D(W, 0, 5))}. Set your lineup and training, then press Continue.`, 'board');
  if (W.patch && !(W.inbox ?? []).some(m => m.data?.patchId === W.patch.id)) newsPatch(W, W.patch);
}
export const compsThisYear = W => Object.values(W.comps).filter(c => c.year === W.year);
export const userLeague = (W, split) => {
  const u = userTeam(W), r = REGIONS.indexOf(u.region);
  return W.comps[`${W.year}-${split ?? currentSplit(W)}-${r}-${u.tier}`];
};
export const currentSplit = W => (W.day >= D(W, 6, 6) ? 'summer' : 'spring');
export { START_YEAR };
