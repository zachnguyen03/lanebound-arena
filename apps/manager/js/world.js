// World state: generation, clubs, players and shared helpers. Pure data logic (no DOM).
import { ROLES, CHAMP_IDS, CHAMPS, REGIONS, REGION_INFO, TIERS, TIER_SIZE, LEAGUE_FORMAT, isAcademySquad, ESPORTS_CLUBS, CLUB_PARTS, TEAM_COLORS, REAL_TEAM_COLORS, NAME_A, NAME_B, ATTRS, ROLE_WEIGHTS, overall, clamp, PLAN_PRESETS, clonePlan, regionOfNationality } from './data.js';
import { absDay, capProf, rollAdaptability } from './mastery.js';
import { coachStyle } from './coach.js';
import { assignAgents } from './agents.js';
import { resetSeasonBudgets } from './finance.js';
import { ensureWorldData, ensureEsportsNames, getTeamsData, getPlayersData, getCoachesData, getEsportsNames } from './world-data.js';

export { ensureWorldData, ensureEsportsNames };
const TEAMS_DATA = getTeamsData();
const PLAYERS_DATA = getPlayersData();
const COACHES_DATA = getCoachesData();

export const SAVE_VERSION = 13; // v13: champion mastery (adaptability, conf, peak, lastPlayed; prof capped at ceiling); v12: players have one preferred role (role2 dropped); v11: gamble v2 cards replace 5 ids; v10: agent relationships (P9); v9: finance overhaul (budgets, fanbase, revenue/operating streams, loans, cash crisis); v8: head coaches have a style and AI plans follow it; v7: gamble cards replace 8 card ids; v6: real LoL 2026 clubs and players
export const START_YEAR = 2027;
export const FIRST_TEAM_MAX = 10, ACADEMY_MAX = 10, ROSTER_MIN = 5;
// One league-wide wage cap for every tier; each club's board still sets its own
// wage/transfer budget below that ceiling from its revenue and cash ({ budgets }).
export const WAGE_CAP = [1_500_000, 1_500_000, 1_500_000];
export const ECONOMY_SCALE = WAGE_CAP[0] / 1_000_000; // 1.5 — scales cash, sponsors and prizes with the cap
// Prize tables in $k by placement, scaled with the wage-cap economy.
const scalePrize = k => Math.round(k * ECONOMY_SCALE);
export const PRIZES = {
  playoffs: [200, 100, 60, 60, 30, 30, 20, 20].map(scalePrize),
  vernal: [500, 250, 150, 110, 75, 75, 50, 50, 30, 30, 30, 25, 25, 25, 20, 20].map(scalePrize),
  convergence: [
    1500, 750, 450, 320, 200, 200, 140, 140,
    90, 90, 90, 90, 65, 65, 65, 65,
    40, 40, 40, 40, 40, 40, 30, 30, 30, 30, 30, 30, 25, 25, 25, 25,
  ].map(scalePrize),
};
export function compPrize(c, place) {
  if (!c || !place || place < 1 || c.kind === 'promo' || c.kind === 'league') return 0;
  const prizes = PRIZES[c.kind === 'playoffs' ? 'playoffs' : c.event] ?? [];
  const tierMult = c.kind === 'playoffs' ? [1, 0.25, 0.08][c.tier] ?? 1 : 1;
  return Math.round((prizes[place - 1] ?? 0) * tierMult) * 1000;
}

export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export { overall, clamp };

// ---------------- Dates ----------------
// W.day = day of the year, 0 = Jan 1. Dates are labels only; all logic uses day numbers.
export const dateOf = (year, day) => new Date(Date.UTC(year, 0, 1 + day));
export const weekday = (year, day) => dateOf(year, day).getUTCDay(); // 0 Sun .. 6 Sat
export const fmtDate = (year, day, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dateOf(year, day).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
export const dayOfDate = (year, month, date) => Math.round((Date.UTC(year, month, date) - Date.UTC(year, 0, 1)) / 864e5);

// ---------------- Transfer window calendar & move locks ----------------
// The off-season window spans Nov 11 (day 315) to Jan 26 (day 25) across the New Year,
// so its key uses the year it started in: a signing made before Jan 1 stays locked after Jan 1.
export function transferWindowState(W) {
  const d = W?.day ?? 0, y = W?.year ?? 0;
  if (d >= 315) return { open: true, name: 'Off-season', key: `${y}:off`, daysLeft: 365 - d + 25, nextIn: 0 };
  if (d <= 25) return { open: true, name: 'Off-season', key: `${y - 1}:off`, daysLeft: 25 - d, nextIn: 0 };
  if (d >= 145 && d <= 195) return { open: true, name: 'Mid-season', key: `${y}:mid`, daysLeft: 195 - d, nextIn: 0 };
  const nextIn = d < 145 ? 145 - d : 315 - d;
  const nextKey = d < 145 ? `${y}:mid` : `${y}:off`;
  return { open: false, name: d < 145 ? 'Closed (Spring)' : 'Closed (Summer)', key: null, nextKey, daysLeft: 0, nextIn };
}
/** Window a player joining now is locked to: this window if open, otherwise the next one. */
export function moveLockKey(W) {
  const w = transferWindowState(W);
  return w.open ? w.key : w.nextKey;
}
/** True while a newly signed/traded player must stay at their club (through this window; unlock next window). */
export function isMoveLocked(W, p) {
  if (!W || !p || !p.moveLockWindow) return false;
  const w = transferWindowState(W);
  const current = w.open ? w.key : w.nextKey;
  return p.moveLockWindow === current;
}

// ---------------- Player economics ----------------
export const ability = p => overall(p);
// Annual wage the player expects. Coefficient calibrated so a full superstar roster sits just under the $1.5M cap.
export const wageFor = p => Math.round((5000 + Math.max(0, (overall(p) - 30) / 50) ** 2.5 * 86800) / 500) * 500;
export function valueOf(p) { // transfer value in $
  const ov = overall(p), age = p.age;
  const ageMult = age <= 19 ? 1.6 : age <= 22 ? 1.35 : age <= 25 ? 1 : age <= 27 ? 0.75 : 0.45;
  return Math.max(5000, Math.round((ov / 10) ** 3 * 1500 * ageMult * (1 + Math.max(0, p.potential - ov) / 60) / 1000) * 1000);
}
export const potentialStars = p => Math.round(clamp((p.potential - 40) / 12, 1, 5) * 2) / 2;
export function potentialGrade(pOrVal) {
  const v = typeof pOrVal === 'number' ? pOrVal : (pOrVal?.potential ?? 60);
  if (v >= 95) return 'SS';
  if (v >= 91) return 'S+';
  if (v >= 87) return 'S';
  if (v >= 83) return 'S-';
  if (v >= 79) return 'A+';
  if (v >= 75) return 'A';
  if (v >= 71) return 'A-';
  if (v >= 67) return 'B+';
  if (v >= 63) return 'B';
  if (v >= 59) return 'B-';
  if (v >= 55) return 'C+';
  if (v >= 51) return 'C';
  if (v >= 47) return 'C-';
  return 'D';
}
export const MASTERY = v => (v >= 1.08 ? 'S' : v >= 0.98 ? 'A' : v >= 0.85 ? 'B' : 'C');

// ---------------- Traits ----------------
export const TRAITS = {
  'Aggressive': { aggression: 8, reflexes: 3 },
  'Tilts when behind': { resilience: -12 },
  'Clutch performer': { clutch: 10 },
  'Shotcaller': { decision: 5, teamwork: 4 },
  'Sharpshooter': { aim: 8 },
  'Team player': { teamwork: 6 },
  'Hot-headed': { aggression: 10, positioning: -5 },
  'Ice cold': { resilience: 8, clutch: 4 },
  'Professional': {}, // develops faster
  'Inconsistent': { resilience: -6 },
};

// ---------------- Deterministic helpers (real players) ----------------
export function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Build attributes so overall(p) lands within ±2 of `rating` for the role's weights. Seeded from IGN. */
export function attrsFromRating(rating, role, ign) {
  const rng = mulberry32(hashStr(ign));
  const w = ROLE_WEIGHTS[role];
  const attrs = {};
  for (const k of ATTRS) {
    const emphasis = w[k] >= 0.15 ? 4 : w[k] >= 0.12 ? 1 : -1;
    const jitter = Math.floor(rng() * 9) - 4; // -4..4
    attrs[k] = clamp(Math.round(rating + emphasis + jitter), 12, 96);
  }
  for (let iter = 0; iter < 40; iter++) {
    const ov = Math.round(ATTRS.reduce((n, k) => n + attrs[k] * w[k], 0));
    const diff = rating - ov;
    if (Math.abs(diff) <= 2) break;
    const step = Math.sign(diff);
    const order = ATTRS.slice().sort((a, b) => w[b] - w[a]);
    let moved = false;
    for (const k of order) {
      const next = clamp(attrs[k] + step, 12, 96);
      if (next !== attrs[k]) { attrs[k] = next; moved = true; break; }
    }
    if (!moved) break;
  }
  return attrs;
}

// ---------------- Names ----------------
// Optional custom player IGN bank (apps/manager/data/esports-names.json).
// Entries may be "IGN" or ["IGN", "Nationality"]. Supports a flat array or weighted object ({ valorant, lol_retired, cs2, dota2, ... }).
const DEFAULT_POOL_WEIGHTS = { valorant: 0.40, lol_retired: 0.30, cs2: 0.18, dota2: 0.12 };
const normalizeNameEntry = item => {
  if (typeof item === 'string') return { name: item, nat: null, region: null };
  if (Array.isArray(item) && typeof item[0] === 'string') {
    const nat = typeof item[1] === 'string' ? item[1] : null;
    return { name: item[0], nat, region: nat ? regionOfNationality(nat, null) : null };
  }
  return null;
};
let _namePoolsSrc = null;
let _namePoolsCache = [];
function getNamePools() {
  const src = getEsportsNames();
  if (src === _namePoolsSrc) return _namePoolsCache;
  _namePoolsSrc = src;
  if (!src) { _namePoolsCache = []; return _namePoolsCache; }
  const rawEntries = Array.isArray(src)
    ? [['custom', src]]
    : Object.entries(src).filter(([, v]) => Array.isArray(v) && v.length);
  if (!rawEntries.length) { _namePoolsCache = []; return _namePoolsCache; }
  const built = rawEntries.map(([k, arr]) => {
    const all = arr.map(normalizeNameEntry).filter(Boolean);
    const byRegion = {};
    for (const e of all) {
      if (!e.region) continue;
      (byRegion[e.region] ??= []).push(e);
    }
    return { all, byRegion, w: DEFAULT_POOL_WEIGHTS[k] ?? 0.15 };
  }).filter(p => p.all.length);
  const total = built.reduce((s, x) => s + x.w, 0) || 1;
  _namePoolsCache = built.map(x => ({ ...x, w: x.w / total }));
  return _namePoolsCache;
}

function pickFromEntryList(W, list) {
  if (!list?.length) return null;
  for (let i = 0; i < 24; i++) {
    const e = list[Math.floor(Math.random() * list.length)];
    if (!W.names[e.name]) { W.names[e.name] = 1; return e; }
  }
  const start = Math.floor(Math.random() * list.length);
  for (let i = 0; i < list.length; i++) {
    const e = list[(start + i) % list.length];
    if (!W.names[e.name]) { W.names[e.name] = 1; return e; }
  }
  return null;
}

function newNameEntry(W, region = null) {
  const NAME_POOLS = getNamePools();
  if (NAME_POOLS.length) {
    let r = Math.random();
    let chosen = NAME_POOLS[0];
    for (const p of NAME_POOLS) {
      if ((r -= p.w) <= 0) { chosen = p; break; }
    }
    const order = [chosen, ...NAME_POOLS.filter(p => p !== chosen)];
    if (region) {
      if (region === 'Sunward' && Math.random() < 0.28) {
        for (const p of order) {
          const vn = p.byRegion[region]?.filter(e => e.nat === 'Vietnam');
          const hit = pickFromEntryList(W, vn);
          if (hit) return hit;
        }
      }
      for (const p of order) {
        const hit = pickFromEntryList(W, p.byRegion[region]);
        if (hit) return hit;
      }
    }
    for (const p of order) {
      const hit = pickFromEntryList(W, p.all);
      if (hit) return hit;
    }
  }
  for (let i = 0; i < 300; i++) {
    const n = pick(NAME_A) + pick(NAME_B) + (Math.random() < 0.3 ? pick(NAME_B) : '');
    if (!W.names[n]) { W.names[n] = 1; return { name: n, nat: null, region: null }; }
  }
  return { name: `Player${W.nextPid}`, nat: null, region: null };
}

function newName(W, region = null) {
  return newNameEntry(W, region).name;
}

// ---------------- Players ----------------
function fillProfAndTraits(W, p, role) {
  for (const id of CHAMP_IDS) p.prof[id] = +rand(0.6, 0.85).toFixed(2);
  const mine = shuffle(CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(role))).slice(0, 3);
  for (const id of [...mine, pick(CHAMP_IDS)]) p.prof[id] = +rand(0.95, 1.12).toFixed(2);
  if (Math.random() < 0.6) p.traits.push(pick(Object.keys(TRAITS)));
  if (Math.random() < 0.15) { const t = pick(Object.keys(TRAITS)); if (!p.traits.includes(t)) p.traits.push(t); }
  p.conf = {};
  capProf(p, absDay(W));
}

function finishPlayer(W, p) {
  p.wage = wageFor(p);
  p.contractEnd = W.year + randInt(0, 2);
  p.stats = {}; p.champStats = {}; p.history = []; p.awards = []; p.career = [];
  p.rookieYear = null;
  W.players[p.id] = p;
  return p;
}

// ---------------- Nationalities & flags ----------------
export const REGION_NATIONALITIES = {
  'Eastern Crown': ['South Korea'],
  'Jade Delta': ['China', 'China', 'China', 'China', 'China', 'Taiwan', 'Hong Kong'],
  'Westmark': ['France', 'Germany', 'Spain', 'Poland', 'Denmark', 'Sweden', 'Turkey', 'Czech Republic', 'Netherlands', 'United Kingdom', 'Belgium', 'Italy', 'Greece', 'Croatia', 'Portugal', 'Norway'],
  'Frontier': ['United States', 'United States', 'United States', 'Canada', 'Canada', 'Mexico', 'Brazil', 'Argentina'],
  'Sunward': ['Vietnam', 'Vietnam', 'Vietnam', 'Vietnam', 'Taiwan', 'Taiwan', 'Japan', 'Australia', 'Hong Kong', 'Thailand', 'Philippines', 'Malaysia', 'Singapore'],
};
export const COUNTRY_CODE = {
  'South Korea': 'KR', 'China': 'CN', 'Vietnam': 'VN', 'United States': 'US', 'Taiwan': 'TW',
  'Canada': 'CA', 'Hong Kong': 'HK', 'France': 'FR', 'Turkey': 'TR', 'Germany': 'DE',
  'Spain': 'ES', 'Poland': 'PL', 'Sweden': 'SE', 'Czech Republic': 'CZ', 'Denmark': 'DK',
  'Australia': 'AU', 'Japan': 'JP', 'Greece': 'GR', 'Ukraine': 'UA', 'Lithuania': 'LT',
  'Croatia': 'HR', 'Argentina': 'AR', 'Italy': 'IT', 'Egypt': 'EG', 'Serbia': 'RS',
  'Portugal': 'PT', 'Bulgaria': 'BG', 'Israel': 'IL', 'Slovenia': 'SI', 'Lebanon': 'LB',
  'Syria': 'SY', 'Netherlands': 'NL', 'Algeria': 'DZ', 'North Macedonia': 'MK', 'Austria': 'AT',
  'India': 'IN', 'Latvia': 'LV', 'Montenegro': 'ME', 'Mongolia': 'MN', 'Cambodia': 'KH',
  'Morocco': 'MA', 'Mauritius': 'MU', 'Thailand': 'TH', 'Brazil': 'BR', 'Mexico': 'MX',
  'United Kingdom': 'GB', 'Belgium': 'BE', 'Norway': 'NO', 'Philippines': 'PH', 'Malaysia': 'MY', 'Singapore': 'SG',
  'Russia': 'RU', 'Finland': 'FI', 'Estonia': 'EE', 'Romania': 'RO', 'Indonesia': 'ID', 'Peru': 'PE', 'Chile': 'CL',
};
export function flagOf(nationality) {
  const cc = COUNTRY_CODE[nationality];
  if (!cc) return '🏳️';
  return String.fromCodePoint(...[...cc].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65));
}
export function nationalityOf(p) {
  if (!p) return 'South Korea';
  if (p.nationality) return p.nationality;
  const pool = REGION_NATIONALITIES[p.region] ?? REGION_NATIONALITIES['Eastern Crown'];
  const h = [...String(p.id ?? p.name ?? '')].reduce((a, c) => ((a * 31 + c.charCodeAt(0)) >>> 0), 0);
  return pool[h % pool.length];
}

export function makePlayer(W, level, role, age = randInt(17, 27), region = pick(REGIONS)) {
  const picked = newNameEntry(W, region);
  const nationality = picked.nat ?? (region !== 'Sunward' && Math.random() < 0.03 ? 'Vietnam' : pick(REGION_NATIONALITIES[region] ?? REGION_NATIONALITIES['Eastern Crown']));
  const p = {
    id: `p${W.nextPid++}`, name: picked.name, region, nationality, age, role,
    teamId: null, squad: null, morale: 70, condition: 90, form: [], focus: null, prof: {}, traits: [],
    professionalism: randInt(5, 20),
    mental: {
      determination: randInt(4, 19),
      ambition: randInt(4, 19),
      temperament: randInt(4, 19),
      loyalty: randInt(4, 19),
      pressure: randInt(4, 19),
    },
    adaptability: rollAdaptability(), listed: false,
  };
  const w = ROLE_WEIGHTS[role];
  for (const k of ATTRS) p[k] = Math.round(clamp(level + rand(-11, 11) + (w[k] >= 0.15 ? 4 : 0), 12, 96));
  const ov = overall(p);
  p.potential = Math.round(clamp(ov + (age <= 19 ? rand(6, 32) : age <= 22 ? rand(2, 18) : age <= 24 ? rand(0, 8) : rand(0, 3)), ov, 97));
  fillProfAndTraits(W, p, role);
  return finishPlayer(W, p);
}

/** Real LoL player from players.json. Attributes and age are deterministic from the IGN. */
export function makeRealPlayer(W, row, fallbackRegion) {
  const rng = mulberry32(hashStr(row.ign));
  const role = row.role;
  const age = row.birth_year != null ? START_YEAR - row.birth_year : 18 + Math.floor(rng() * 9);
  const region = regionOfNationality(row.nationality, fallbackRegion);
  const attrs = attrsFromRating(row.rating, role, row.ign);
  const p = {
    id: `p${W.nextPid++}`, name: row.ign, realName: row.real_name ?? null, nationality: row.nationality ?? null,
    region, age, role,
    teamId: null, squad: null, morale: 70, condition: 90, form: [], focus: null, prof: {}, traits: [],
    professionalism: 5 + Math.floor(rng() * 16), adaptability: rollAdaptability(rng), listed: false,
    status: row.status, rating: row.rating, real: true,
    ...attrs,
  };
  W.names[row.ign] = 1;
  const ov = overall(p);
  const potBonus = age <= 19 ? 6 + Math.floor(rng() * 27) : age <= 22 ? 2 + Math.floor(rng() * 17) : age <= 24 ? Math.floor(rng() * 9) : Math.floor(rng() * 4);
  p.potential = Math.round(clamp(ov + potBonus, ov, 97));
  fillProfAndTraits(W, p, role);
  return finishPlayer(W, p);
}

// ---------------- Clubs ----------------
function pickEsportsClub(W, used, region) {
  const taken = new Set([...used, ...(W.teams ?? []).map(t => t.name)]);
  const regPool = shuffle((ESPORTS_CLUBS[region] ?? []).filter(([n]) => !taken.has(n)));
  if (regPool.length) {
    const [name, tag, color] = regPool[0];
    used.add(name);
    return { name, tag, color };
  }
  const globalPool = shuffle(Object.values(ESPORTS_CLUBS).flat().filter(([n]) => !taken.has(n)));
  if (globalPool.length) {
    const [name, tag, color] = globalPool[0];
    used.add(name);
    return { name, tag, color };
  }
  const fallback = `Esports Club ${W.teams.length + 1}`;
  used.add(fallback);
  return { name: fallback, tag: tagOf(fallback), color: null };
}
export const tagOf = name => { const w = name.split(/\s+/).filter(Boolean); return (w.length > 1 ? w[0].slice(0, 2) + w.at(-1)[0] : name.slice(0, 3)).toUpperCase(); };

export const FACILITIES = {
  training: { name: 'Training centre', effect: 'Faster player growth', cost: lvl => 120000 * lvl, days: lvl => 20 + 10 * lvl },
  analytics: { name: 'Analytics room', effect: 'Faster, sharper scouting; better draft reads', cost: lvl => 90000 * lvl, days: lvl => 15 + 10 * lvl },
  academy: { name: 'Academy', effect: 'Academy growth and better newgens', cost: lvl => 100000 * lvl, days: lvl => 20 + 10 * lvl },
  media: { name: 'Media studio', effect: 'More sponsor income', cost: lvl => 80000 * lvl, days: lvl => 15 + 8 * lvl },
};
export const STAFF_ROLES = {
  head: 'Head coach',
  strategy: 'Strategy coach',
  development: 'Development coach',
  analyst: 'Analyst',
  performance: 'Performance coach',
};
export const COACH_ATTRS = ['tactics', 'drafting', 'management', 'development', 'analytics', 'discipline'];
export const COACH_ATTR_LABEL = {
  tactics: 'Tactics',
  drafting: 'Drafting',
  management: 'Man-Management',
  development: 'Development',
  analytics: 'Analytics',
  discipline: 'Discipline',
};
export const COACH_TRAITS = {
  'Draft Architect': 'Sharpens ban/pick reads and cuts draft noise.',
  'Youth Whisperer': 'Accelerates development of prospects aged 19 and under.',
  'Playoff Closer': 'Boosts tactical execution and coach fit in playoffs and internationals.',
  'Culture Builder': 'Strengthens dressing-room stability and lowers mental-break risk.',
  'Meta Pioneer': 'Adapts faster after every patch, cutting meta noise further.',
  'SoloQ Scout': 'Widens Solo Queue prodigy detection and shortens scout-tip cooldowns.',
};
export const COACH_ROLE_WEIGHTS = {
  head:        { tactics: 0.30, management: 0.30, discipline: 0.20, drafting: 0.20 },
  strategy:    { drafting: 0.45, tactics: 0.40, analytics: 0.15 },
  development: { development: 0.55, discipline: 0.25, management: 0.20 },
  analyst:     { analytics: 0.55, drafting: 0.30, tactics: 0.15 },
  performance: { discipline: 0.55, management: 0.30, development: 0.15 },
};
export const coachWageFor = r => Math.round((20000 + r * 5000) * (r >= 15 ? 1.2 : 1));

export function roleRating(c, role = null) {
  if (!c) return 0;
  const r = role ?? c.role ?? c.preferredRole ?? 'head';
  const w = COACH_ROLE_WEIGHTS[r] ?? COACH_ROLE_WEIGHTS.head;
  if (!c.attrs) return clamp(Math.round(c.rating ?? 6), 1, 20);
  let sum = 0;
  for (const [k, wt] of Object.entries(w)) sum += (c.attrs[k] ?? c.rating ?? 6) * wt;
  return clamp(Math.round(sum), 1, 20);
}

/** Read a single coach attribute (respects direct c.rating overrides in legacy tests/saves). */
export function coachAttr(c, attr) {
  if (!c) return 6;
  if (c._ratingRef != null && c.rating !== c._ratingRef) return clamp(c.rating ?? 6, 1, 20);
  return clamp(c.attrs?.[attr] ?? c.rating ?? 6, 1, 20);
}

/** Lazily initialize 6 attributes and metadata on a coach (100% additive for legacy saves). */
export function ensureCoach(c, year = START_YEAR) {
  if (!c) return null;
  c.style ??= coachStyle(c.id ?? c.name ?? 'c0');
  const rng = mulberry32(hashStr(String(c.id ?? c.name ?? 'c0')));
  const base = clamp(Math.round(c.rating ?? 10), 1, 20);
  if (!c.attrs) {
    const attrs = {};
    for (const k of COACH_ATTRS) {
      let v = base + Math.floor(rng() * 5) - 2; // -2..+2
      if (k === 'drafting' && (c.style.draft === 'meta' || c.style.draft === 'counter')) v += 1;
      if (k === 'management' && (c.style.mental === 'motivator' || c.style.mental === 'players')) v += 1;
      if (k === 'discipline' && c.style.mental === 'disciplinarian') v += 2;
      if (k === 'tactics' && (c.style.plan === 'objective' || c.style.plan === 'split')) v += 1;
      attrs[k] = clamp(Math.round(v), 1, 20);
    }
    c.attrs = attrs;
  }
  c.preferredRole ??= c.role ?? 'head';
  c.age ??= 28 + Math.floor(rng() * 25); // 28..52
  c.reputation ??= clamp(Math.round(base * 4.5 + 5), 10, 99);
  c.contractEnd ??= year + 1;
  c.traits ??= [];
  c.history ??= [];
  c.trophies ??= [];
  if (!('teamId' in c)) c.teamId = null;
  if (!('role' in c)) c.role = null;
  c.rating ??= roleRating(c, c.role ?? c.preferredRole);
  c.wage ??= coachWageFor(c.rating);
  if (c._ratingRef == null) c._ratingRef = c.rating;
  return c;
}

export function makeStaff(W, level, opts = {}) {
  // every generated staff gets 6 attributes, a style, and is registered in W.coaches
  const role = opts.role ?? opts.preferredRole ?? pick(Object.keys(STAFF_ROLES));
  const base = clamp(Math.round(level / 5 + rand(-3, 3)), 3, 20);
  const w = COACH_ROLE_WEIGHTS[role] ?? COACH_ROLE_WEIGHTS.head;
  const attrs = {};
  for (const k of COACH_ATTRS) {
    const emphasis = (w[k] ?? 0) >= 0.4 ? 2 : (w[k] ?? 0) >= 0.2 ? 1 : -1;
    attrs[k] = clamp(Math.round(base + emphasis + rand(-2, 2)), 1, 20);
  }
  const r = roleRating({ attrs }, role);
  const id = `c${W.nextPid++}`;
  const traits = opts.traits ?? (r >= 15 && Math.random() < 0.35 ? [pick(Object.keys(COACH_TRAITS))] : []);
  const c = {
    id,
    name: opts.name ?? newName(W),
    rating: r,
    _ratingRef: r,
    attrs,
    wage: opts.wage ?? coachWageFor(r),
    style: opts.style ?? coachStyle(id),
    age: opts.age ?? randInt(28, 52),
    region: opts.region ?? pick(REGIONS),
    preferredRole: role,
    traits,
    reputation: opts.reputation ?? clamp(Math.round(r * 4.5 + rand(-5, 8)), 10, 95),
    contractEnd: opts.contractEnd ?? (W.year + randInt(1, 2)),
    history: [],
    trophies: [],
    teamId: opts.teamId ?? null,
    role: opts.assignedRole ?? null,
  };
  (W.coaches ??= {})[c.id] = c;
  return c;
}

function emptyClub(W, { id, name, tag, region, tier, color, rep }) {
  const t = {
    id, name, tag, region, tier, color, rep,
    cash: Math.round((tier === 0 ? 800000 + rep * 25000 : tier === 1 ? 250000 + rep * 6000 : 80000 + rep * 2000) * ECONOMY_SCALE),
    players: [], academy: [], starters: [], plan: null,
    facilities: { training: 1 + Math.floor(rep / 30), analytics: 1 + Math.floor(rep / 35), academy: 1 + Math.floor(rep / 35), media: 1 + Math.floor(rep / 30) },
    build: null, sponsors: [], staff: {}, fin: {}, trophies: [], history: [], season: {}, target: '', targetPlace: 6,
    training: { plan: null }, focusPoints: 15, scrims: [], agentRels: {},
  };
  for (const k of Object.keys(STAFF_ROLES)) {
    if (tier === 0 || k === 'head') {
      const c = makeStaff(W, rep, { role: k, region, teamId: id, assignedRole: k, contractEnd: W.year + randInt(1, 2) });
      c.since = W.year;
      t.staff[k] = c;
    } else {
      t.staff[k] = null;
    }
  }
  t.plan = clonePlan(PLAN_PRESETS[t.staff.head.style.plan]);
  t.sponsors = [{ name: sponsorName(), weekly: sponsorBase(t), until: W.year + randInt(0, 1) }];
  W.teams.push(t);
  return t;
}

function clubColor(name, idx) {
  return REAL_TEAM_COLORS[name] ?? TEAM_COLORS[idx % TEAM_COLORS.length];
}

function makeRealClub(W, td, roster, idx, used) {
  const name = td.name;
  used.add(name);
  const tag = td.tag || tagOf(name);
  const t = emptyClub(W, {
    id: td.id, name, tag, region: td.region, tier: td.tier,
    color: td.color ?? clubColor(name, idx), rep: td.reputation,
  });
  const size = td.tier === 0 ? 8 : 7;
  const fallbackLevel = td.tier === 0 ? 48 + td.reputation * 0.36 : td.tier === 1 ? 33 + td.reputation * 0.3 : 28 + td.reputation * 0.25;

  for (const row of roster) {
    const p = makeRealPlayer(W, row, td.region);
    p.teamId = t.id; p.squad = 'first'; t.players.push(p.id);
  }

  const starterRatings = roster.filter(r => r.status === 'starter').map(r => r.rating);
  const avgStarter = starterRatings.length ? starterRatings.reduce((a, b) => a + b, 0) / starterRatings.length : fallbackLevel;

  for (const slot of (td.filler ?? [])) {
    if (t.players.length >= size) break;
    const role = slot.role || pick(ROLES);
    const level = slot.status === 'starter' ? avgStarter : avgStarter - 6;
    const p = makePlayer(W, level, role, undefined, td.region);
    p.teamId = t.id; p.squad = 'first'; p.status = slot.status || 'sub'; t.players.push(p.id);
  }
  // Safety: ensure squad size and every role has someone if data underspecified.
  while (t.players.length < size) {
    const role = pick(ROLES);
    const p = makePlayer(W, avgStarter - 6, role, undefined, td.region);
    p.teamId = t.id; p.squad = 'first'; p.status = 'sub'; t.players.push(p.id);
  }
  if (td.tier === 0) for (let i = 0; i < 4; i++) {
    const p = makePlayer(W, fallbackLevel - 14, pick(ROLES), randInt(15, 18), td.region);
    p.teamId = t.id; p.squad = 'academy'; t.academy.push(p.id);
  }
  assignStarters(W, t);
  return t;
}

/** Prefer designated starters by role; fall back to autoStarters if a role is missing. */
export function assignStarters(W, t) {
  const pool = teamPlayers(W, t);
  const byRole = {};
  for (const p of pool) {
    if (p.status === 'starter' && ROLES.includes(p.role) && !byRole[p.role]) byRole[p.role] = p.id;
  }
  if (ROLES.every(r => byRole[r])) { t.starters = ROLES.map(r => byRole[r]); return; }
  autoStarters(W, t);
}

const SPONSOR_A = ['Lumacore', 'Brightway', 'Kestrel', 'Northlight', 'Velo', 'Quanta', 'Halcyon', 'Ridgeline', 'Ostra', 'Pinecrest', 'Sola', 'Arcwell'];
const SPONSOR_B = ['Energy', 'Telecom', 'Snacks', 'Hardware', 'Bank', 'Apparel', 'Mobility', 'Cloud', 'Drinks', 'Peripherals'];
export const sponsorName = () => `${pick(SPONSOR_A)} ${pick(SPONSOR_B)}`;
export const sponsorBase = t => Math.round(t.rep * 185 * REGION_INFO[t.region].sponsor * [1, 0.35, 0.12][t.tier] * (1 + 0.06 * ((t.facilities?.media ?? 1) - 1)) * ECONOMY_SCALE / 100) * 100;

// ---------------- World ----------------
export function createWorld() {
  const teamsData = getTeamsData() ?? [];
  const playersData = getPlayersData() ?? [];
  const coachesData = getCoachesData() ?? [];
  const W = {
    v: SAVE_VERSION, year: START_YEAR, day: 0, userTeamId: null, intlFormat: 'swiss', players: {}, coaches: {}, teams: [], freeAgents: [], names: {},
    nextPid: 1, comps: {}, series: {}, fixtures: {}, brackets: [], inbox: [], offers: [], scouting: {}, shortlist: [], negotiations: {}, agents: {},
    champions: [], games: [], reports: {}, nextGame: 1, nextMsg: 1, pendingUserSeries: null, rollover: null, news: [],
  };
  for (const row of playersData) W.names[row.ign] = 1;
  for (const row of coachesData) W.names[row.name] = 1;

  const byTeam = new Map();
  for (const row of playersData) {
    if (!byTeam.has(row.team)) byTeam.set(row.team, []);
    byTeam.get(row.team).push(row);
  }

  let fillerN = 0;
  for (const region of REGIONS) {
    const used = new Set(W.teams.map(t => t.name));
    const real = teamsData.filter(t => t.region === region && t.name && !isAcademySquad(t));
    const realTopReps = real.filter(t => t.tier === 0).map(t => t.reputation);
    const minRealTopRep = realTopReps.length ? Math.min(...realTopReps) : 20;
    const hasRoster = new Set(real.filter(t => byTeam.get(t.id)?.length).map(t => t.id));
    const clubs = [...real];
    const rowsOf = new Map(real.map(t => [t.id, [...(byTeam.get(t.id) || [])]]));
    for (const tier of [0, 1, 2]) {
      for (let n = real.filter(t => t.tier === tier).length; n < TIER_SIZE[tier]; n++) {
        const picked = pickEsportsClub(W, used, region);
        used.add(picked.name);
        const reputation = tier === 0 ? Math.max(1, minRealTopRep - randInt(2, 8)) : tier === 1 ? randInt(18, 40) : randInt(5, 20);
        const td = { id: `t${fillerN++}`, name: picked.name, tag: picked.tag || tagOf(picked.name), color: picked.color, region, tier, reputation, filler: [] };
        clubs.push(td); rowsOf.set(td.id, []);
      }
    }
    // Deal academy-squad players to lower-tier clubs, preferring clubs without a real roster.
    for (const sq of teamsData.filter(t => t.region === region && isAcademySquad(t))) {
      for (const row of byTeam.get(sq.id) || []) {
        const ok = c => c.tier === sq.tier && rowsOf.get(c.id).length < FIRST_TEAM_MAX;
        const cand = clubs.filter(c => ok(c) && !hasRoster.has(c.id));
        const pool = cand.length ? cand : clubs.filter(ok);
        const load = c => [rowsOf.get(c.id).filter(r => r.role === row.role).length, rowsOf.get(c.id).length];
        pool.sort((x, y) => { const a = load(x), b = load(y); return a[0] - b[0] || a[1] - b[1]; });
        rowsOf.get(pool[0].id).push(row);
      }
    }
    // Generated clubs: one starter per role not already covered by a dealt starter, then subs (makeRealClub sizes the rest).
    for (const td of clubs) if (td.filler) {
      const have = new Set(rowsOf.get(td.id).filter(r => r.status === 'starter').map(r => r.role));
      for (const role of ROLES) if (!have.has(role)) td.filler.push({ role, status: 'starter' });
      for (let i = 0; i < 2; i++) td.filler.push({ status: 'sub' });
    }
    let colorIdx = 0;
    for (const td of clubs) makeRealClub(W, td, rowsOf.get(td.id), colorIdx++, used);
  }
  W.leagueFormat = LEAGUE_FORMAT;
  // Seed real Tier-0 Head Coaches and real/cross-sport free agents from coaches.json into W.coaches.
  const teamMap = new Map(W.teams.map(t => [t.id, t]));
  for (const row of coachesData) {
    const pref = row.preferredRole ?? 'head';
    const assignedRole = row.teamId ? 'head' : null;
    const rating = roleRating({ attrs: row.attrs }, assignedRole ?? pref);
    const c = {
      id: row.id,
      name: row.name,
      region: row.region,
      age: row.age ?? 35,
      preferredRole: pref,
      attrs: { ...row.attrs },
      style: row.style ? structuredClone(row.style) : coachStyle(row.id),
      traits: [...(row.traits ?? [])],
      reputation: row.reputation ?? clamp(Math.round(rating * 4.5 + 5), 10, 99),
      trophies: [...(row.trophies ?? [])],
      history: [],
      rating,
      _ratingRef: rating,
      wage: coachWageFor(rating),
      contractEnd: row.teamId ? W.year + 2 : W.year,
      teamId: row.teamId ?? null,
      role: assignedRole,
      since: row.teamId ? W.year : null,
      real: true,
    };
    if (row.teamId && teamMap.has(row.teamId)) {
      const t = teamMap.get(row.teamId);
      if (t.staff.head && W.coaches[t.staff.head.id]) delete W.coaches[t.staff.head.id];
      t.staff.head = c;
      t.plan = clonePlan(PLAN_PRESETS[c.style.plan]);
    }
    W.coaches[c.id] = c;
  }
  for (let i = 0; i < 60; i++) { const p = makePlayer(W, rand(28, 55), pick(ROLES)); W.freeAgents.push(p.id); }
  for (let i = 0; i < 30; i++) { const p = makePlayer(W, rand(26, 52), pick(ROLES), randInt(14, 17)); W.freeAgents.push(p.id); }
  assignAgents(W);
  resetSeasonBudgets(W); // every club starts with its own board-set budgets under the shared league cap
  return W;
}

const _teamCache = new WeakMap();
export const team = (W, id) => {
  if (!W || id == null) return undefined;
  const teams = W.teams;
  if (teams) {
    let entry = _teamCache.get(W);
    if (!entry || entry.len !== teams.length || entry.teams !== teams) {
      const map = new Map();
      for (let i = 0; i < teams.length; i++) map.set(teams[i].id, teams[i]);
      entry = { len: teams.length, teams, map };
      _teamCache.set(W, entry);
    }
    const club = entry.map.get(id);
    if (club) return club;
  }
  if (typeof id === 'string' && id.startsWith('wc-') && W.worldcup?.editions) {
    for (const ed of Object.values(W.worldcup.editions)) {
      for (const n of Object.values(ed.nations ?? {})) {
        if (n.id === id) return n;
      }
    }
  }
  return undefined;
};
export const userTeam = W => team(W, W.userTeamId);
export const teamPlayers = (W, t) => t.players.map(id => W.players[id]);
export const academyPlayers = (W, t) => t.academy.map(id => W.players[id]);
export const allPlayers = (W, t) => [...t.players, ...t.academy].map(id => W.players[id]);
export const strength = (W, t) => Math.round(t.starters.reduce((n, pid, i) => n + overall(W.players[pid], ROLES[i]), 0) / 5);
export const leagueTeams = (W, region, tier = 0) => W.teams.filter(t => t.region === region && t.tier === tier);
export const payroll = (W, t) => allPlayers(W, t).reduce((n, p) => n + p.wage, 0);
export const wageCap = t => Math.round(WAGE_CAP[t.tier] * (1 + (t.capBonus ?? 0)));
export const wageBudgetOf = (W, t) => Math.min(wageCap(t), t?.budgets?.wage ?? wageCap(t));

const fit = (p, role) => {
  const base = overall(p, role) * (p.role === role ? 1 : 0.85) * (0.85 + 0.15 * (p.condition ?? 100) / 100);
  return p?.health?.unavailable && (p.health.daysLeft ?? 0) > 0 ? base - 1000 : base;
};
export { fit };
// Best total fit over all role assignments (prefers available first-team players; pulls from academy if <5 first-team available).
export function autoStarters(W, t) {
  const first = teamPlayers(W, t);
  const availFirst = first.filter(p => !(p.health?.unavailable && (p.health.daysLeft ?? 0) > 0));
  const pool = availFirst.length >= 5 ? availFirst : [...availFirst, ...academyPlayers(W, t).filter(p => !(p.health?.unavailable && (p.health.daysLeft ?? 0) > 0))];
  const cand = pool.length >= 5 ? pool : first;
  const top = ROLES.map(r => cand.slice().sort((a, b) => fit(b, r) - fit(a, r)).slice(0, 4)); // prune: top 4 per role
  let best = null, bestSc = -Infinity;
  const rec = (i, used, sc, chosen) => {
    if (i === 5) { if (sc > bestSc) { bestSc = sc; best = [...chosen]; } return; }
    for (const p of top[i]) if (!used.has(p.id)) { used.add(p.id); chosen.push(p.id); rec(i + 1, used, sc + fit(p, ROLES[i]), chosen); chosen.pop(); used.delete(p.id); }
  };
  rec(0, new Set(), 0, []);
  if (!best) { // fewer distinct candidates than roles: fill greedily, never past the available pool
    best = []; const used = new Set();
    for (const r of ROLES) {
      const p = cand.filter(x => !used.has(x.id)).sort((a, b) => fit(b, r) - fit(a, r))[0];
      if (!p) break;
      used.add(p.id); best.push(p.id);
    }
  }
  t.starters = best;
}

// ---------------- Inbox ----------------
// cat: offer | scouting | highlights | news | board
export function mail(W, title, body, cat = 'news', data = null) {
  W.inbox.unshift({ id: W.nextMsg++, year: W.year, day: W.day, title, body, cat, read: false, data });
  if (W.inbox.length > 150) W.inbox.length = 150;
}
export const unread = W => W.inbox.filter(m => !m.read && !m.archived).length;
export const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`;
export const tierName = (region, tier) => {
  if (tier === 0) return REGION_INFO[region].league;
  const named = REGION_INFO[region].tiers?.[tier];
  return named || `${REGION_INFO[region].tag} ${TIERS[tier]}`;
};
export { REGIONS, REGION_INFO, TIERS, TEAMS_DATA, PLAYERS_DATA, COACHES_DATA };
