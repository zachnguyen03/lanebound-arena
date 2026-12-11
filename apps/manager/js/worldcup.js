// Lanebound World Cup: annual national-team international tournament (Nov 22 – Dec 16).
// Pure data & competition logic (no DOM). Lazily initialized on W.worldcup (zero save-version break).
import { ROLES, PLAN_PRESETS, clonePlan, overall, clamp, regionOfNationality } from './data.js';
import {
  team, userTeam, allPlayers, nationalityOf, flagOf, roleRating, ensureCoach, mail, shuffle,
} from './world.js';
import { coachStyle } from './coach.js';
import { metaFit, comfortPool } from './meta.js';
import { isUnavailable } from './health.js';
import { grantSignature, CARDS } from './cards.js';
import { story } from './news.js';
import { SENTIMENT_NEUTRAL } from './fans.js';
import { D, roundRobin, sortedTable, newSeries } from './calendar.js';

export const WC_QUOTAS = { APAC: 5, EMEA: 4, AMERICAS: 3 };
export const WC_POINTS = { champion: 40, runnerUp: 28, semi: 18, qf: 10, group: 4 };

// ---------------- Country metadata: macro-region, ISO-3 tag, distinct color ----------------
const MACRO_REGION = {
  // APAC
  'South Korea': 'APAC', China: 'APAC', Vietnam: 'APAC', Taiwan: 'APAC', 'Hong Kong': 'APAC',
  Australia: 'APAC', Japan: 'APAC', Thailand: 'APAC', Philippines: 'APAC', Malaysia: 'APAC',
  Singapore: 'APAC', India: 'APAC', Mongolia: 'APAC', Cambodia: 'APAC',
  'New Zealand': 'APAC', Indonesia: 'APAC', Macao: 'APAC', Macau: 'APAC',
  // AMERICAS
  'United States': 'AMERICAS', Canada: 'AMERICAS', Argentina: 'AMERICAS', Brazil: 'AMERICAS',
  Mexico: 'AMERICAS', Chile: 'AMERICAS', Colombia: 'AMERICAS', Peru: 'AMERICAS',
  // EMEA
  France: 'EMEA', Turkey: 'EMEA', Germany: 'EMEA', Spain: 'EMEA', Poland: 'EMEA',
  Sweden: 'EMEA', 'Czech Republic': 'EMEA', Denmark: 'EMEA', Greece: 'EMEA', Ukraine: 'EMEA',
  Lithuania: 'EMEA', Croatia: 'EMEA', Italy: 'EMEA', Egypt: 'EMEA', Serbia: 'EMEA',
  Portugal: 'EMEA', Bulgaria: 'EMEA', Israel: 'EMEA', Slovenia: 'EMEA', Lebanon: 'EMEA',
  Syria: 'EMEA', Netherlands: 'EMEA', Algeria: 'EMEA', 'North Macedonia': 'EMEA', Austria: 'EMEA',
  Latvia: 'EMEA', Montenegro: 'EMEA', Morocco: 'EMEA', Mauritius: 'EMEA',
  'United Kingdom': 'EMEA', Belgium: 'EMEA', Norway: 'EMEA', England: 'EMEA', Romania: 'EMEA',
  Hungary: 'EMEA', Finland: 'EMEA', Switzerland: 'EMEA', Slovakia: 'EMEA', Estonia: 'EMEA',
  Ireland: 'EMEA', Iceland: 'EMEA', Belarus: 'EMEA', Russia: 'EMEA',
};

const ISO3 = {
  'South Korea': 'KOR', China: 'CHN', Vietnam: 'VNM', 'United States': 'USA', Taiwan: 'TPE',
  Canada: 'CAN', 'Hong Kong': 'HKG', France: 'FRA', Turkey: 'TUR', Germany: 'DEU',
  Spain: 'ESP', Poland: 'POL', Sweden: 'SWE', 'Czech Republic': 'CZE', Denmark: 'DNK',
  Australia: 'AUS', Japan: 'JPN', Greece: 'GRC', Ukraine: 'UKR', Lithuania: 'LTU',
  Croatia: 'HRV', Argentina: 'ARG', Italy: 'ITA', Egypt: 'EGY', Serbia: 'SRB',
  Portugal: 'PRT', Bulgaria: 'BGR', Israel: 'ISR', Slovenia: 'SVN', Lebanon: 'LBN',
  Syria: 'SYR', Netherlands: 'NLD', Algeria: 'DZA', 'North Macedonia': 'MKD', Austria: 'AUT',
  India: 'IND', Latvia: 'LVA', Montenegro: 'MNE', Mongolia: 'MNG', Cambodia: 'KHM',
  Morocco: 'MAR', Mauritius: 'MUS', Thailand: 'THA', Brazil: 'BRA', Mexico: 'MEX',
  'United Kingdom': 'GBR', Belgium: 'BEL', Norway: 'NOR', Philippines: 'PHL',
  Malaysia: 'MYS', Singapore: 'SGP', 'New Zealand': 'NZL', Indonesia: 'IDN',
  Chile: 'CHL', Colombia: 'COL', Peru: 'PER', Romania: 'ROU', Hungary: 'HUN',
  Finland: 'FIN', Switzerland: 'CHE', Slovakia: 'SVK', Estonia: 'EST', Ireland: 'IRL',
  Iceland: 'ISL', Belarus: 'BLR', Russia: 'RUS',
};

const NATION_COLORS = {
  'South Korea': '#CD2E3A', China: '#DE2910', Taiwan: '#0047AB', Vietnam: '#DA251D',
  'United States': '#3C3B6E', Canada: '#D80621', 'Hong Kong': '#E11D48', France: '#0055A4',
  Turkey: '#E30A17', Germany: '#F59E0B', Spain: '#C60B1E', Poland: '#DC143C',
  Sweden: '#006AA7', 'Czech Republic': '#11457E', Denmark: '#C8102E', Australia: '#00843D',
  Japan: '#BC002D', Greece: '#0D5EAF', Ukraine: '#0057B7', Lithuania: '#006A44',
  Croatia: '#FF0000', Argentina: '#75AADB', Italy: '#009246', Egypt: '#CE1126',
  Serbia: '#C6363C', Portugal: '#006600', Bulgaria: '#00966E', Israel: '#0038B8',
  Slovenia: '#005DA4', Netherlands: '#FF6600', Austria: '#ED2939', India: '#FF9933',
  Thailand: '#2D2A4A', Brazil: '#009C3B', Mexico: '#006847', 'United Kingdom': '#012169',
  Belgium: '#FDDA24', Norway: '#BA0C2F', Philippines: '#0038A8', Malaysia: '#010066',
  Singapore: '#EF3340',
};
const FALLBACK_COLORS = ['#4DA3FF', '#FF5C6C', '#F2C14E', '#3DDC97', '#B48CFF', '#46D7E0', '#FF9A4D', '#7BD65A'];

export function macroRegionOf(country) {
  if (MACRO_REGION[country]) return MACRO_REGION[country];
  const r = regionOfNationality(country);
  if (r === 'Eastern Crown' || r === 'Jade Delta' || r === 'Sunward') return 'APAC';
  if (r === 'Frontier') return 'AMERICAS';
  return 'EMEA';
}

export function iso3Of(country) {
  if (ISO3[country]) return ISO3[country];
  return String(country || 'UNK').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
}

export function nationColor(country) {
  if (NATION_COLORS[country]) return NATION_COLORS[country];
  const h = [...String(country || '')].reduce((a, c) => ((a * 31 + c.charCodeAt(0)) >>> 0), 0);
  return FALLBACK_COLORS[h % FALLBACK_COLORS.length];
}

// ---------------- Lazy state initialization ----------------
export function ensureWorldCup(W) {
  W.worldcup ??= { editions: {}, medals: {}, points: {} };
  W.worldcup.editions ??= {};
  W.worldcup.medals ??= {};
  W.worldcup.points ??= {};
  return W.worldcup;
}

function ensureMedalEntry(wc, country) {
  wc.medals[country] ??= { gold: 0, silver: 0, semi: 0, apps: 0 };
  return wc.medals[country];
}

// ---------------- Eligibility & Rankings ----------------
function bestFiveAssignment(players, scoreFn) {
  const top = ROLES.map(r => players.slice().sort((a, b) => scoreFn(b, r) - scoreFn(a, r)).slice(0, 4));
  let best = null, bestSc = -Infinity;
  const rec = (i, used, sc, chosen) => {
    if (i === 5) {
      if (sc > bestSc) { bestSc = sc; best = [...chosen]; }
      return;
    }
    for (const p of top[i]) {
      if (!used.has(p.id)) {
        used.add(p.id);
        chosen.push(p.id);
        rec(i + 1, used, sc + scoreFn(p, ROLES[i]), chosen);
        chosen.pop();
        used.delete(p.id);
      }
    }
  };
  rec(0, new Set(), 0, []);
  if (!best) {
    best = [];
    bestSc = 0;
    const used = new Set();
    for (const r of ROLES) {
      const p = players.filter(x => !used.has(x.id)).sort((a, b) => scoreFn(b, r) - scoreFn(a, r))[0];
      if (!p) break;
      used.add(p.id);
      best.push(p.id);
      bestSc += scoreFn(p, r);
    }
  }
  return { starters: best, totalScore: bestSc };
}

const baseRoleFit = (p, role) => overall(p, role) * (p.role === role ? 1 : p.role2 === role ? 0.95 : 0.85);

/** All active, non-retired, available players grouped by nationality. Nations with >= 5 players are eligible. */
export function eligibleNations(W) {
  const byNat = new Map();
  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired || isUnavailable(p)) continue;
    const country = nationalityOf(p);
    if (!byNat.has(country)) byNat.set(country, []);
    byNat.get(country).push(p);
  }
  const out = [];
  for (const [country, players] of byNat.entries()) {
    if (players.length < 5) continue;
    out.push({
      country,
      flag: flagOf(country),
      tag: iso3Of(country),
      macroRegion: macroRegionOf(country),
      color: nationColor(country),
      players,
      count: players.length,
    });
  }
  out.sort((a, b) => b.count - a.count || a.country.localeCompare(b.country));
  return out;
}

/** Trailing 3-year World Cup ranking points for a nation. */
export function trailingPoints(W, country) {
  const wc = ensureWorldCup(W);
  const entries = wc.points[country] ?? [];
  return entries.filter(e => e.year >= W.year - 3 && e.year <= W.year).reduce((n, e) => n + (e.pts ?? 0), 0);
}

/** Rank all eligible nations by bestStarting5Strength + trailing3YrPoints. */
export function nationalRankings(W) {
  ensureWorldCup(W);
  const nations = eligibleNations(W);
  const scored = nations.map(n => {
    const { totalScore } = bestFiveAssignment(n.players, baseRoleFit);
    const strength = +(totalScore / 5).toFixed(2);
    const points = trailingPoints(W, n.country);
    const score = +(strength + points).toFixed(2);
    return {
      country: n.country,
      flag: n.flag,
      tag: n.tag,
      macroRegion: n.macroRegion,
      color: n.color,
      strength,
      points,
      score,
      count: n.count,
    };
  });
  scored.sort((a, b) => b.score - a.score || b.strength - a.strength || b.count - a.count || a.country.localeCompare(b.country));
  return scored.map((n, i) => ({ rank: i + 1, ...n }));
}

// ---------------- Option B Qualification ----------------
/**
 * 12 Auto-Qualifiers: Defending champion (if eligible) + Regional Quotas (5 APAC, 4 EMEA, 3 AMERICAS).
 * Defending champion counts toward their macro-region if already inside it, otherwise takes the last auto slot.
 * 8 Play-In Nations: next 8 highest-ranked eligible nations (#13..#20), paired #13v#20, #14v#19, #15v#18, #16v#17.
 */
export function selectWorldCupField(W) {
  const wc = ensureWorldCup(W);
  const rankings = nationalRankings(W);
  const prevChamp = wc.editions[W.year - 1]?.champion ?? null;

  const autoSet = new Set();
  const autoQualified = [];

  for (const [region, quota] of Object.entries(WC_QUOTAS)) {
    const picks = rankings.filter(n => n.macroRegion === region && !autoSet.has(n.country)).slice(0, quota);
    for (const n of picks) {
      autoSet.add(n.country);
      autoQualified.push(n);
    }
  }

  // Fallback fill if any macro-region had fewer eligible nations than its quota.
  if (autoQualified.length < 12) {
    for (const n of rankings) {
      if (autoQualified.length >= 12) break;
      if (!autoSet.has(n.country)) {
        autoSet.add(n.country);
        autoQualified.push(n);
      }
    }
  }

  // Defending champion protection: if eligible and not already auto-qualified, takes the last auto slot.
  const champEntry = prevChamp ? rankings.find(n => n.country === prevChamp) : null;
  if (champEntry && !autoSet.has(champEntry.country)) {
    autoQualified.sort((a, b) => a.rank - b.rank);
    const removed = autoQualified.pop();
    if (removed) autoSet.delete(removed.country);
    autoSet.add(champEntry.country);
    autoQualified.push(champEntry);
  }

  autoQualified.sort((a, b) => a.rank - b.rank);

  const playIn = rankings.filter(n => !autoSet.has(n.country)).slice(0, 8);
  const pairings = [];
  for (let i = 0; i < Math.floor(playIn.length / 2); i++) {
    pairings.push([playIn[i], playIn[playIn.length - 1 - i]]);
  }

  return {
    autoQualified,
    playIn,
    pairings,
    defendingChampion: champEntry ? champEntry.country : null,
    rankings,
  };
}

// ---------------- Step 1: Federation Appoints National Head Coach (Nov 22) ----------------
export function worldcupAppointCoaches(W) {
  const wc = ensureWorldCup(W);
  const field = selectWorldCupField(W);

  // Make sure all club staff are registered in W.coaches and normalized.
  W.coaches ??= {};
  for (const t of W.teams ?? []) {
    for (const [role, c] of Object.entries(t.staff ?? {})) {
      if (!c) continue;
      ensureCoach(c, W.year);
      W.coaches[c.id] = c;
    }
  }
  const allCoaches = Object.values(W.coaches).filter(c => c && !c.retired);
  for (const c of allCoaches) ensureCoach(c, W.year);

  const coachScore = c => roleRating(c, 'head') + (c.reputation ?? 50) / 5 + (c.trophies?.length ?? 0) * 3;
  const participating = [...field.autoQualified, ...field.playIn];
  const used = new Set();
  const coaches = {};

  for (const n of participating) {
    const natRegion = regionOfNationality(n.country);
    const regional = allCoaches.filter(c => !used.has(c.id) && c.region === natRegion);
    const pool = regional.length ? regional : allCoaches.filter(c => !used.has(c.id));
    pool.sort((a, b) => coachScore(b) - coachScore(a) || a.id.localeCompare(b.id));
    const chosen = pool[0] ?? null;
    if (chosen) {
      used.add(chosen.id);
      coaches[n.country] = chosen.id;
    }
  }

  const ed = wc.editions[W.year] = {
    year: W.year,
    phase: 'coaches',
    defendingChampion: field.defendingChampion,
    autoQualified: field.autoQualified.map(n => n.country),
    playIn: field.playIn.map(n => n.country),
    playInPairings: field.pairings.map(([a, b]) => [a.country, b.country]),
    playInWinners: [],
    coaches,
    nations: {},
    groups: null,
    playInComp: null,
    comp: null,
    champion: null,
    runnerUp: null,
    mvp: null,
    mvpName: null,
  };

  // Notify user if any of their club's coaches was appointed by a national federation.
  const u = userTeam(W);
  if (u) {
    const userCoaches = Object.values(u.staff ?? {}).filter(Boolean);
    const appointed = [];
    for (const [country, cid] of Object.entries(coaches)) {
      const c = userCoaches.find(x => x.id === cid);
      if (c) appointed.push(`${c.name} → ${flagOf(country)} ${country}`);
    }
    if (appointed.length) {
      mail(
        W,
        'World Cup coaching appointment',
        `National federations have appointed your staff for the ${W.year} Lanebound World Cup: ${appointed.join(', ')}. Squad selections will be announced on 25 Nov.`,
        'news',
      );
    }
  }

  return ed;
}

// ---------------- Step 2: Coach Assembles National Roster & Play-In Scheduled (Nov 25) ----------------
/** Score a player for a given role under the appointed national head coach's style & traits. */
export function coachPlayerScore(W, p, role, coach) {
  let sc = baseRoleFit(p, role);
  const style = coach?.style;
  if (style?.draft === 'meta') sc += metaFit(W, p) * 20;
  if (style?.draft === 'comfort') sc += comfortPool(p).length * 0.8;
  if (style?.plan === 'early') sc += ((p.aggression ?? 50) + (p.aim ?? 50)) * 0.04;
  if (style?.plan === 'scale') sc += ((p.decision ?? 50) + (p.positioning ?? 50)) * 0.04;
  if (coach?.traits?.includes('Youth Whisperer') && (p.age ?? 25) <= 20) sc += 3.5;
  return sc;
}

const chemKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function worldcupAssembleSquads(W) {
  const wc = ensureWorldCup(W);
  const ed = wc.editions[W.year] ?? worldcupAppointCoaches(W);

  const byNat = new Map();
  for (const p of Object.values(W.players ?? {})) {
    if (!p || p.retired || isUnavailable(p)) continue;
    const country = nationalityOf(p);
    if (!byNat.has(country)) byNat.set(country, []);
    byNat.get(country).push(p);
  }

  const participating = [...ed.autoQualified, ...ed.playIn];
  for (const country of participating) {
    const pool = byNat.get(country) ?? [];
    const coach = W.coaches?.[ed.coaches[country]] ?? null;
    if (coach) ensureCoach(coach, W.year);
    const style = coach?.style ?? coachStyle(coach?.id ?? country);

    const scoreFn = (p, role) => coachPlayerScore(W, p, role, coach);
    const { starters } = bestFiveAssignment(pool, scoreFn);
    const starterSet = new Set(starters);
    const subs = pool
      .filter(p => !starterSet.has(p.id))
      .sort((a, b) => scoreFn(b, b.role) - scoreFn(a, a.role))
      .slice(0, 2)
      .map(p => p.id);

    const players = [...starters, ...subs];
    const chem = {};
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const pa = W.players[players[i]], pb = W.players[players[j]];
        const sharedClub = !!(pa?.teamId && pa.teamId === pb?.teamId);
        chem[chemKey(players[i], players[j])] = sharedClub ? 76 : 58;
      }
    }

    const avgOvr = starters.length
      ? starters.reduce((n, pid, idx) => n + overall(W.players[pid], ROLES[idx]), 0) / starters.length
      : 60;
    const iso = iso3Of(country);
    ed.nations[country] = {
      id: `wc-${W.year}-${iso}`,
      isNation: true,
      country,
      name: country,
      tag: iso,
      flag: flagOf(country),
      color: nationColor(country),
      region: regionOfNationality(country),
      macroRegion: macroRegionOf(country),
      tier: 0,
      rep: clamp(Math.round(avgOvr), 40, 99),
      starters,
      subs,
      players,
      academy: [],
      staff: { head: coach },
      coachId: coach?.id ?? null,
      plan: clonePlan(PLAN_PRESETS[style.plan ?? 'standard']),
      chem,
      rest: {},
      season: {},
      trophies: [],
    };
  }

  // Send Inbox Call-Up Report to the user.
  const u = userTeam(W);
  if (u) {
    const clubPids = new Set(allPlayers(W, u).map(p => p.id));
    const clubCids = new Set(Object.values(u.staff ?? {}).filter(Boolean).map(c => c.id));
    const calledPlayers = [];
    const calledCoaches = [];
    for (const n of Object.values(ed.nations)) {
      for (const pid of n.players) {
        if (clubPids.has(pid)) {
          const p = W.players[pid];
          const role = n.starters.includes(pid) ? 'Starter' : 'Sub';
          calledPlayers.push(`${p.name} (${n.flag} ${n.country}, ${role})`);
        }
      }
      if (n.coachId && clubCids.has(n.coachId)) {
        const c = W.coaches[n.coachId];
        calledCoaches.push(`${c.name} (${n.flag} ${n.country} Head Coach)`);
      }
    }
    const lines = [];
    if (calledPlayers.length) lines.push(`Players called up (${calledPlayers.length}): ${calledPlayers.join(', ')}.`);
    else lines.push('No players from your club were selected for national squads this year.');
    if (calledCoaches.length) lines.push(`Coaches appointed: ${calledCoaches.join(', ')}.`);
    mail(
      W,
      `World Cup ${W.year} Call-Up Report`,
      `${lines.join(' ')} The Play-In begins 27 Nov and the Group Stage starts 1 Dec.`,
      'news',
    );
  }

  // Schedule 4 × Bo3 Play-In series on Nov 27–28.
  const piKey = `${W.year}-wc-pi`;
  const piDays = [D(W, 10, 27), D(W, 10, 27), D(W, 10, 28), D(W, 10, 28)];
  const piMatches = ed.playInPairings.map(([aC, bC], i) => ({
    id: `PI${i + 1}`,
    a: ed.nations[aC].id,
    b: ed.nations[bC].id,
    bo: 3,
    day: piDays[i] ?? D(W, 10, 28),
    label: `Play-In ${i + 1}`,
    sid: null,
  }));
  const piComp = W.comps[piKey] = {
    key: piKey,
    name: 'Lanebound World Cup Play-In',
    kind: 'wc-playin',
    year: W.year,
    teams: ed.playIn.map(c => ed.nations[c].id),
    nations: Object.fromEntries(ed.playIn.map(c => [ed.nations[c].id, c])),
    matches: piMatches,
    done: false,
    left: 0,
  };
  for (const m of piMatches) {
    const s = newSeries(W, piComp, m.a, m.b, m.bo, Math.max(m.day, W.day + 1), m.label, m.id);
    m.sid = s.id;
  }

  ed.phase = 'playin';
  ed.playInComp = piKey;
  return ed;
}

// ---------------- Step 3: Group Stage (Dec 1) ----------------
export function worldcupStartGroups(W) {
  const wc = ensureWorldCup(W);
  const ed = wc.editions[W.year];
  if (!ed) return null;

  const piComp = ed.playInComp ? W.comps[ed.playInComp] : null;
  const playInWinners = [];
  if (piComp?.matches) {
    for (const m of piComp.matches) {
      const s = m.sid ? W.series[m.sid] : null;
      const winId = s?.winner ?? m.a;
      const n = team(W, winId);
      if (n?.country) playInWinners.push(n.country);
    }
    piComp.done = true;
  }
  ed.playInWinners = playInWinners;

  const qualified16 = [...ed.autoQualified, ...playInWinners].slice(0, 16);
  // Seed into 4 Pots of 4 (already in ranking order: 12 auto + 4 play-in winners).
  const pots = [0, 1, 2, 3].map(p => shuffle(qualified16.slice(p * 4, p * 4 + 4).map(c => ed.nations[c].id)));

  const groups = ['A', 'B', 'C', 'D'].map((letter, g) => {
    const gTeams = pots.map(pot => pot[g]).filter(Boolean);
    return {
      name: `Group ${letter}`,
      teams: gTeams,
      table: Object.fromEntries(gTeams.map(id => [id, { w: 0, l: 0, gw: 0, gl: 0, k: 0, d: 0 }])),
    };
  });

  const key = `${W.year}-wc`;
  const teamIds = qualified16.map(c => ed.nations[c].id);
  const c = W.comps[key] = {
    key,
    name: 'Lanebound World Cup',
    kind: 'worldcup',
    year: W.year,
    teams: teamIds,
    nations: Object.fromEntries(qualified16.map(country => [ed.nations[country].id, country])),
    groups,
    matches: null,
    seeds: null,
    done: false,
    left: 0,
  };

  const matchDays = [D(W, 11, 1), D(W, 11, 3), D(W, 11, 5)];
  for (const g of groups) {
    roundRobin(g.teams, false).forEach((pairs, i) => {
      const day = Math.max(matchDays[i] ?? D(W, 11, 5), W.day);
      for (const [a, b] of pairs) {
        newSeries(W, c, a, b, 1, day, `${g.name} · Day ${i + 1}`);
      }
    });
  }

  ed.phase = 'groups';
  ed.comp = key;
  ed.groups = groups.map(g => g.name);

  const topNation = ed.nations[qualified16[0]];
  story(
    W,
    'worldcup',
    70,
    `Lanebound World Cup ${W.year} begins`,
    `16 national teams take the stage across four groups. ${topNation ? `${topNation.flag} ${topNation.country} enter as top seeds.` : ''}`,
    { tone: 0 },
  );

  return c;
}

// ---------------- Step 4: Knockout Stage & Advancement ----------------
function resolveWcSrc(W, c, src) {
  if (src[0] === 'S') return c.seeds[+src.slice(1) - 1] ?? null;
  const m = c.matches.find(x => x.id === src.slice(2));
  const s = m?.sid ? W.series[m.sid] : null;
  if (!s?.winner) return null;
  return src[0] === 'W' ? s.winner : (s.winner === s.a ? s.b : s.a);
}

function advanceWcBracket(W, c, ed) {
  for (const m of c.matches) {
    if (m.sid) continue;
    const a = resolveWcSrc(W, c, m.a), b = resolveWcSrc(W, c, m.b);
    if (a && b) {
      m.sid = newSeries(W, c, a, b, m.bo, Math.max(m.day, W.day + 1), m.label, m.id).id;
    }
  }
  const final = c.matches.at(-1);
  const fs = final?.sid ? W.series[final.sid] : null;
  if (fs?.winner && !c.done) {
    worldcupFinish(W, ed, fs);
  }
}

export function worldcupCheckAdvance(W, comp = null) {
  const wc = ensureWorldCup(W);
  const ed = wc.editions[W.year];
  if (!ed) return;

  const c = comp ?? (ed.comp ? W.comps[ed.comp] : null) ?? (ed.playInComp ? W.comps[ed.playInComp] : null);
  if (!c) return;

  // Play-In completion
  if (c.kind === 'wc-playin') {
    if (!c.done && c.left === 0) {
      c.done = true;
      ed.playInWinners = c.matches
        .map(m => team(W, W.series[m.sid]?.winner)?.country)
        .filter(Boolean);
    }
    return;
  }

  if (c.kind !== 'worldcup') return;

  // Group stage -> Quarterfinals (Top 2 from each group: A1vB2, C1vD2, B1vA2, D1vC2)
  if (c.groups && !c.matches) {
    if (c.left === 0) {
      const ranked = c.groups.map(g => sortedTable(g.table));
      const [A, B, C, Dg] = ranked;
      c.seeds = [
        A[0].id, B[1].id,
        C[0].id, Dg[1].id,
        B[0].id, A[1].id,
        Dg[0].id, C[1].id,
      ];
      c.matches = [
        { id: 'QF1', a: 'S1', b: 'S2', bo: 5, day: D(W, 11, 8), label: 'Quarterfinal 1', sid: null },
        { id: 'QF2', a: 'S3', b: 'S4', bo: 5, day: D(W, 11, 8), label: 'Quarterfinal 2', sid: null },
        { id: 'QF3', a: 'S5', b: 'S6', bo: 5, day: D(W, 11, 9), label: 'Quarterfinal 3', sid: null },
        { id: 'QF4', a: 'S7', b: 'S8', bo: 5, day: D(W, 11, 9), label: 'Quarterfinal 4', sid: null },
        { id: 'SF1', a: 'W:QF1', b: 'W:QF2', bo: 5, day: D(W, 11, 12), label: 'Semifinal 1', sid: null },
        { id: 'SF2', a: 'W:QF3', b: 'W:QF4', bo: 5, day: D(W, 11, 13), label: 'Semifinal 2', sid: null },
        { id: 'F', a: 'W:SF1', b: 'W:SF2', bo: 5, day: D(W, 11, 16), label: 'World Cup Final', sid: null },
      ];
      ed.phase = 'knockouts';
      advanceWcBracket(W, c, ed);
    }
    return;
  }

  // Knockout progression
  if (c.matches) {
    advanceWcBracket(W, c, ed);
  }
}

// ---------------- Step 5: Completion, Awards, Medals & Points ----------------
export function worldcupFinish(W, ed, finalSeries) {
  const wc = ensureWorldCup(W);
  const c = W.comps[ed.comp];
  if (!c || c.done) return;
  c.done = true;

  const champId = finalSeries.winner;
  const runnerUpId = champId === finalSeries.a ? finalSeries.b : finalSeries.a;
  const champNation = team(W, champId);
  const runnerUpNation = team(W, runnerUpId);

  const loserOf = mid => {
    const m = c.matches.find(x => x.id === mid);
    const s = m?.sid ? W.series[m.sid] : null;
    if (!s?.winner) return null;
    return s.winner === s.a ? s.b : s.a;
  };
  const sfLosers = ['SF1', 'SF2'].map(loserOf).filter(Boolean);
  const qfLosers = ['QF1', 'QF2', 'QF3', 'QF4'].map(loserOf).filter(Boolean);
  const koSet = new Set([champId, runnerUpId, ...sfLosers, ...qfLosers]);
  const groupElim = c.teams.filter(id => !koSet.has(id));

  c.champion = champId;
  c.placements = [champId, runnerUpId, ...sfLosers, ...qfLosers, ...groupElim];
  c.final = {
    loser: runnerUpId,
    score: [finalSeries.wins[champId], finalSeries.wins[runnerUpId]],
    roster: [...champNation.starters],
  };

  // Determine Finals MVP
  const winGames = finalSeries.games.map(id => W.games.find(g => g.id === id)).filter(g => g?.winner === champId);
  const mvpCounts = {};
  for (const g of winGames) if (g.mvp) mvpCounts[g.mvp] = (mvpCounts[g.mvp] ?? 0) + 1;
  let mvpPid = Object.entries(mvpCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? champNation.starters[0] ?? null;
  if (mvpPid && !W.players[mvpPid]) mvpPid = champNation.starters[0] ?? null;

  c.finalsMvp = mvpPid;
  ed.champion = champNation.country;
  ed.runnerUp = runnerUpNation.country;
  ed.mvp = mvpPid;
  ed.mvpName = mvpPid ? W.players[mvpPid]?.name ?? null : null;
  ed.phase = 'done';

  // Award Champion honours & +10 morale to all starters + subs of the winning nation
  for (const pid of champNation.players) {
    const p = W.players[pid];
    if (!p) continue;
    (p.awards ??= []).push(`World Cup ${W.year} Champion`);
    p.morale = clamp((p.morale ?? 60) + 10, 20, 100);
  }

  // Award Finals MVP + finals-poise signature card
  if (mvpPid && W.players[mvpPid]) {
    const mp = W.players[mvpPid];
    (mp.awards ??= []).push(`World Cup ${W.year} MVP`);
    if (!W.classic && mp.sig !== 'finals-poise') {
      grantSignature(mp, 'finals-poise');
    }
  }

  // Record trophy on winning national coach
  if (champNation.staff?.head) {
    (champNation.staff.head.trophies ??= []).push({
      comp: 'Lanebound World Cup',
      year: W.year,
      teamId: champNation.id,
      teamName: champNation.country,
      role: 'head',
    });
  }

  // Update W.worldcup.medals & W.worldcup.points
  const addPts = (nationId, pts) => {
    const n = team(W, nationId);
    if (!n?.country) return;
    const m = ensureMedalEntry(wc, n.country);
    m.apps += 1;
    (wc.points[n.country] ??= []).push({ year: W.year, pts });
  };
  addPts(champId, WC_POINTS.champion);
  ensureMedalEntry(wc, champNation.country).gold += 1;

  addPts(runnerUpId, WC_POINTS.runnerUp);
  ensureMedalEntry(wc, runnerUpNation.country).silver += 1;

  for (const id of sfLosers) {
    addPts(id, WC_POINTS.semi);
    const n = team(W, id);
    if (n?.country) ensureMedalEntry(wc, n.country).semi += 1;
  }
  for (const id of qfLosers) addPts(id, WC_POINTS.qf);
  for (const id of groupElim) addPts(id, WC_POINTS.group);

  // Boost club fan sentiment (+4) for any club with a World Cup Champion on its roster
  const champPids = new Set(champNation.players);
  for (const t of W.teams ?? []) {
    const hasChamp = allPlayers(W, t).some(p => champPids.has(p.id));
    if (hasChamp) {
      t.sentiment = clamp(Math.round((t.sentiment ?? SENTIMENT_NEUTRAL) + 4), 0, 100);
    }
  }

  // Press news story
  const scoreStr = c.final.score.join('-');
  story(
    W,
    'worldcup',
    95,
    `${champNation.flag} ${champNation.country} win the ${W.year} Lanebound World Cup`,
    `${champNation.country} defeated ${runnerUpNation.country} ${scoreStr} in the Grand Final.${ed.mvpName ? ` ${ed.mvpName} was named World Cup MVP.` : ''}`,
    { players: mvpPid ? [mvpPid] : [], tone: 1 },
  );

  // Inbox mail if any user club player won or reached the final
  const u = userTeam(W);
  if (u) {
    const clubPlayers = allPlayers(W, u);
    const wonList = clubPlayers.filter(p => champPids.has(p.id));
    const runnerPids = new Set(runnerUpNation.players);
    const silverList = clubPlayers.filter(p => runnerPids.has(p.id));
    if (wonList.length) {
      const names = wonList.map(p => p.name).join(', ');
      mail(
        W,
        `World Cup Champions on your roster!`,
        `${names} lifted the ${W.year} Lanebound World Cup with ${champNation.flag} ${champNation.country} (${scoreStr} vs ${runnerUpNation.country}). Club fan sentiment +4 and champion morale +10!${mvpPid && wonList.some(p => p.id === mvpPid) ? ` ${W.players[mvpPid].name} also won World Cup MVP (${CARDS['finals-poise']?.name ?? 'Finals Poise'}).` : ''}`,
        'news',
      );
    } else if (silverList.length) {
      const names = silverList.map(p => p.name).join(', ');
      mail(
        W,
        `World Cup Finalists on your roster`,
        `${names} reached the ${W.year} Lanebound World Cup Final with ${runnerUpNation.flag} ${runnerUpNation.country}, falling ${scoreStr} to ${champNation.flag} ${champNation.country}.`,
        'news',
      );
    }
  }
}

/** Compact summary for W.rollover.worldCup on Dec 31. */
export function worldcupSummary(W, year = W.year) {
  const ed = W.worldcup?.editions?.[year];
  if (!ed?.champion) return null;
  return {
    champion: ed.champion,
    championFlag: flagOf(ed.champion),
    runnerUp: ed.runnerUp,
    mvp: ed.mvp,
    mvpName: ed.mvpName,
  };
}
