// Static game data: roles, champions, regions, names. No DOM, so tests and the worker can import it.

export const ROLES = ['Top', 'Jungle', 'Mid', 'Carry', 'Support'];
// Display-only zone-era names; ids above stay the data keys (saves, sim slots, ROLE_CARDS).
export const ROLE_LABEL = { Top: 'Vanguard', Jungle: 'Rover', Mid: 'Striker', Carry: 'Carry', Support: 'Warden' };
export const roleLabel = r => ROLE_LABEL[r] ?? r;

// The 14 Lanebound champions (data/champions/defs.ts): role = default_slot, cls = class. The sim owns every stat.
const C = (name, role, cls, color) => ({ name, roles: [role], cls, color });
export const CHAMPS = {
  rhedan: C('Rhedan', 'Top', 'Fighter', '#e0a060'),       brannoch: C('Brannoch', 'Top', 'Tank', '#9fb4c8'),
  vashti: C('Vashti', 'Top', 'Fighter', '#4a5a48'),       ivo: C('Ivo', 'Top', 'Fighter', '#5a3a52'),
  garrow: C('Garrow', 'Top', 'Tank', '#6a7a88'),         teodric: C('Teodric', 'Top', 'Fighter', '#8a6040'),
  sedge: C('Sedge', 'Jungle', 'Mage', '#70a070'),          torun: C('Torun', 'Jungle', 'Tank', '#8090a0'),          tolle: C('Tolle', 'Jungle', 'Tank', '#a0b090'),
  mott: C('Mott', 'Jungle', 'Assassin', '#c4b07a'),
  corvan: C('Corvan', 'Jungle', 'Fighter', '#7a6860'),    fenwick: C('Fenwick', 'Jungle', 'Mage', '#4a6a58'),
  helvar: C('Helvar', 'Mid', 'Mage', '#60b0f0'),           calder: C('Calder', 'Mid', 'Mage', '#ff6030'),           kerrig: C('Kerrig', 'Mid', 'Assassin', '#a070f0'),       mirren: C('Mirren', 'Mid', 'Mage', '#8050c0'),
  tavi: C('Tavi', 'Mid', 'Mage', '#c8b090'),             quill: C('Quill', 'Mid', 'Assassin', '#3a3a48'),
  huntress: C('Huntress', 'Carry', 'Marksman', '#c0a050'), maelis: C('Maelis', 'Carry', 'Marksman', '#e0d090'),     isra: C('Isra', 'Carry', 'Marksman', '#70d090'),
  pell: C('Pell', 'Carry', 'Marksman', '#5a6570'),
  tarq: C('Tarq', 'Carry', 'Marksman', '#a87850'),        yarrow: C('Yarrow', 'Carry', 'Marksman', '#688050'),
  ysol: C('Ysol', 'Support', 'Enchanter', '#f0e070'),      saelo: C('Saelo', 'Support', 'Mage', '#a0e0f0'),
  hobb: C('Hobb', 'Support', 'Tank', '#ac8650'),           wenna: C('Wenna', 'Support', 'Enchanter', '#3a5a3c'),
  ves: C('Ves', 'Support', 'Enchanter', '#70a0c0'),        ostra: C('Ostra', 'Support', 'Tank', '#406878'),
};
export const CHAMP_IDS = Object.keys(CHAMPS);

// ---- World regions (internal keys kept; user-facing names are real LoL leagues) ----
export const REGIONS = ['Eastern Crown', 'Jade Delta', 'Westmark', 'Frontier', 'Sunward'];
// league/tag: real league short name. tiers[1]/tiers[2]: per-region lower-tier names when known.
export const REGION_INFO = {
  'Eastern Crown': { league: 'LCK', tag: 'LCK', clubs: 10, sponsor: 1.2, talent: 1.15, blurb: 'Korea — League of Legends Champions Korea', tiers: [null, 'LCK CL', 'LCK Amateur'] },
  'Jade Delta':    { league: 'LPL', tag: 'LPL', clubs: 14, sponsor: 1.1, talent: 1.1,  blurb: 'China — Tencent LoL Pro League', tiers: [null, 'LDL', 'LPL Amateur'] },
  'Westmark':      { league: 'LEC', tag: 'LEC', clubs: 10, sponsor: 1.0, talent: 1.0,  blurb: 'EMEA — LoL EMEA Championship', tiers: [null, 'EMEA Masters', 'EMEA Challengers'] },
  'Frontier':      { league: 'LCS', tag: 'LCS', clubs: 8,  sponsor: 1.05, talent: 0.9, blurb: 'North America — League of Legends Championship Series', tiers: [null, 'NACL', 'NACL Challengers'] },
  'Sunward':       { league: 'LCP', tag: 'LCP', clubs: 8,  sponsor: 0.85, talent: 1.0, blurb: 'Pacific — League of Legends Championship Pacific', tiers: [null, 'PCS', 'VCS'] },
};
export const TIERS = ['Top league', 'Challengers', 'Amateur']; // generic labels when a screen has no region context
export const TIER_SIZE = [16, 10, 10]; // format 2 (16/10/10 pyramid per region)
export const LEAGUE_FORMAT = 2;
export const isV2 = W => W?.leagueFormat === 2;

// Real teams.json squads that are academy/youth sides of a parent org (27).
export const ACADEMY_SQUAD_IDS = new Set([
  'lck-t1-t1-esports-academy', 'lck-t1-kt-rolster-challengers', 'lck-t1-dplus-kia-challengers', 'lck-t1-dn-soopers-challengers',
  'lck-t1-nongshim-esports-academy', 'lck-t1-kiwoom-drx-challengers', 'lck-t1-bnk-fearx-youth', 'lck-t1-hanwha-life-esports-challengers',
  'lck-t2-hanjin-brion-challengers', 'lck-t2-gen-g-global-academy', 'lck-t2-t1-esports-academy-rookies', 'lck-t2-dplus-kia-youth',
  'lck-t2-dn-soopers-academy', 'lck-t2-kt-rolster-academy', 'lpl-t1-ultra-prime', 'lpl-t1-lng-esports', 'lpl-t1-lya-a',
  'lpl-t1-weibo-gaming', 'lpl-t1-lya-b', 'lpl-t1-oh-my-god', 'lec-t1-movistar-koi-f-nix', 'lec-t1-karmine-corp-blue',
  'lec-t1-g2-nord', 'lec-t2-team-heretics-academy', 'lcp-t1-ctbc-flying-oyster-academy', 'lcp-t1-ground-zero-academy',
  'lcp-t2-mvk-esports-academy',
]);
export const isAcademySquad = td => ACADEMY_SQUAD_IDS.has(td.id);
export const EVENTS = { vernal: 'Vernal Invitational', convergence: 'Grand Convergence' };

// Well-known club primary colours (hand-picked; others keep TEAM_COLORS).
export const REAL_TEAM_COLORS = {
  'T1': '#E2012D',
  'Gen.G': '#AA8B2B',
  'Hanwha Life Esports': '#F37321',
  'Dplus Kia': '#1BA0E3',
  'KT Rolster': '#FF0A07',
  'BNK FEARX': '#6CFA4B',
  'HANJIN BRION': '#F0E68C',
  'Nongshim RedForce': '#E60012',
  'Kiwoom DRX': '#2D3A8C',
  'DN SOOPers': '#00A0E9',
  'Bilibili Gaming': '#00A1E0',
  "Anyone's Legend": '#C9A227',
  'Invictus Gaming': '#181818',
  'JD Gaming': '#C8102E',
  'Top Esports': '#E6C200',
  'EDward Gaming': '#5B2C8A',
  'Weibo Gaming': '#E31C25',
  'LNG Esports': '#00B5E2',
  'LGD Gaming': '#C41230',
  'Team WE': '#E60012',
  'Oh My God': '#1E90FF',
  'Ninjas in Pyjamas.CN': '#AADD00',
  'ThunderTalk Gaming': '#FF6A00',
  'Ultra Prime': '#7B2D8E',
  'G2 Esports': '#F22233',
  'Fnatic': '#FF5900',
  'Movistar KOI': '#00A0E3',
  'Karmine Corp': '#0055FF',
  'Natus Vincere': '#FFEE00',
  'Team Vitality': '#FFED00',
  'GIANTX': '#7C3AED',
  'SK Gaming': '#E31C25',
  'Team Heretics': '#8B0000',
  'Shifters': '#20B2AA',
  'Team Liquid': '#60C7EB',
  'Cloud9': '#1C9AD6',
  'FlyQuest': '#00B274',
  'Shopify Rebellion': '#96BF48',
  'Sentinels': '#CE0430',
  'Dignitas': '#F5A623',
  'LYON': '#6C2EB9',
  'Disguised': '#FF4D00',
  'CTBC Flying Oyster': '#F7A800',
  'GAM Esports': '#C4A35A',
  'Team Secret Whales': '#1B2A4A',
  'MVK Esports': '#E85D04',
  'DetonatioN FocusMe': '#E60012',
  'Deep Cross Gaming': '#2E86AB',
  'Ground Zero Gaming': '#111111',
  'Fukuoka SoftBank HAWKS gaming': '#FFD700',
};

// Real esports organizations database (LoL, CS, Valorant, Dota 2, etc.) used whenever a club slot needs a name/tag/color.
export const ESPORTS_CLUBS = {
  'Jade Delta': [
    ['FunPlus Phoenix', 'FPX', '#FF3333'], ['Royal Never Give Up', 'RNG', '#D4AF37'], ['Rare Atom', 'RA', '#7C3AED'],
    ['Vici Gaming', 'VG', '#2563EB'], ['Rogue Warriors', 'RW', '#DC2626'], ['Victory Five', 'V5', '#9333EA'],
    ['All Gamers', 'AG', '#E11D48'], ['TYLOO', 'TYL', '#EF4444'], ['Wolves Esports', 'WOL', '#F59E0B'],
    ['Trace Esports', 'TE', '#06B6D4'], ['Nova Esports', 'NV', '#8B5CF6'], ['Xtreme Gaming', 'XG', '#38BDF8'],
    ['Azure Ray', 'AR', '#0EA5E9'], ['Suning', 'SN', '#FACC15'], ['Newbee', 'NB', '#3B82F6'],
    ['Titan Esports Club', 'TEC', '#F97316'], ['eStar Gaming', 'ES', '#00B4D8'], ['Snake Esports', 'SS', '#22C55E'],
    ['Dragon Ranger Gaming', 'DRG', '#DC2626'], ['Bilibili Gaming Junior', 'BLGJ', '#00A1E0'],
    ['Qiao Gu Reapers', 'QGR', '#7C3AED'], ['I May', 'IMY', '#F43F5E'], ['Team King', 'KING', '#FACC15'],
    ['Star Horn Royal Club', 'SHR', '#F59E0B'], ['Young Miracles', 'YM', '#22D3EE'],
  ],
  'Eastern Crown': [
    ['ROX Tigers', 'ROX', '#F97316'], ['Griffin', 'GRF', '#E11D48'], ['Jin Air Green Wings', 'JAG', '#84CC16'],
    ['CJ Entus', 'CJ', '#EF4444'], ['Afreeca Freecs', 'AF', '#2563EB'], ['MVP', 'MVP', '#0EA5E9'],
    ['Kongdoo Monster', 'KDM', '#F59E0B'], ['SANDBOX Gaming', 'SB', '#FACC15'], ['Team Dynamics', 'DYN', '#14B8A6'],
    ['bbq Olivers', 'BBQ', '#DC2626'], ['Crazy Raccoon', 'CR', '#EF4444'], ['Vision Strikers', 'VS', '#6366F1'],
    ['Samsung Galaxy', 'SSG', '#2563EB'], ['KING-ZONE DragonX', 'KZ', '#DC2626'], ['Longzhu Gaming', 'LZ', '#F59E0B'],
    ['Incredible Miracle', 'IM', '#EF4444'], ['Najin e-mFire', 'NJF', '#F97316'], ['SBENU Sonicboom', 'SBS', '#06B6D4'],
    ['Samsung Ozone', 'OZN', '#3B82F6'], ['Azubu Frost', 'AZF', '#38BDF8'], ['Azubu Blaze', 'AZB', '#EF4444'],
    ['Najin Shield', 'NJS', '#94A3B8'], ['Najin Black Sword', 'NBS', '#1E293B'], ['MBC Game Hera', 'MBC', '#10B981'],
    ['Samsung Khan', 'KHN', '#1D4ED8'], ['Kongdoo Panthera', 'KDP', '#8B5CF6'], ['Samsung White', 'SSW', '#CBD5E1'],
    ['Samsung Blue', 'SSB', '#60A5FA'],
  ],
  'Westmark': [
    ['Astralis', 'AST', '#EF4444'], ['Team Spirit', 'TS', '#CBD5E1'], ['MOUZ', 'MOUZ', '#E11D48'],
    ['Heroic', 'HERO', '#DC2626'], ['Virtus.pro', 'VP', '#F97316'], ['OG', 'OG', '#38BDF8'],
    ['ENCE', 'ENCE', '#3B82F6'], ['Team BDS', 'BDS', '#EC4899'], ['Rogue', 'RGE', '#38BDF8'],
    ['Misfits Gaming', 'MSF', '#E11D48'], ['Tundra Esports', 'TUN', '#06B6D4'], ['Gaimin Gladiators', 'GG', '#F59E0B'],
    ['Alliance', 'ALL', '#10B981'], ['BIG', 'BIG', '#64748B'], ['Eternal Fire', 'EF', '#F97316'],
    ['Unicorns of Love', 'UOL', '#F472B6'], ['Origen', 'OGN', '#0EA5E9'], ['Team Falcons', 'FLC', '#22C55E'],
    ['Schalke 04 Esports', 'S04', '#2563EB'], ['Splyce', 'SPY', '#F59E0B'], ['Excel Esports', 'XL', '#FACC15'],
    ['Giants Gaming', 'GIA', '#F97316'], ['Copenhagen Wolves', 'CW', '#3B82F6'], ['H2K-Gaming', 'H2K', '#06B6D4'],
    ['Team ROCCAT', 'ROC', '#64748B'],
  ],
  'Frontier': [
    ['FaZe Clan', 'FAZE', '#EF4444'], ['100 Thieves', '100T', '#DC2626'],
    ['Evil Geniuses', 'EG', '#2563EB'], ['TSM', 'TSM', '#94A3B8'], ['OpTic Gaming', 'OPT', '#22C55E'],
    ['Complexity', 'COL', '#38BDF8'], ['Immortals', 'IMT', '#10B981'], ['LOUD', 'LOUD', '#22C55E'],
    ['FURIA', 'FUR', '#CBD5E1'], ['MIBR', 'MIBR', '#38BDF8'], ['paiN Gaming', 'PNG', '#E11D48'],
    ['KRÜ Esports', 'KRU', '#EC4899'], ['Leviatán', 'LEV', '#0EA5E9'], ['RED Canids', 'RED', '#DC2626'],
    ['Counter Logic Gaming', 'CLG', '#3B82F6'],
    ['Echo Fox', 'FOX', '#F97316'], ['Golden Guardians', 'GGS', '#FACC15'], ['Phoenix1', 'P1', '#EF4444'],
    ['Team Envy', 'ENVY', '#22C55E'], ['Version1', 'V1', '#8B5CF6'], ['Luminosity Gaming', 'LG', '#0EA5E9'],
  ],
  'Sunward': [
    ['Paper Rex', 'PRX', '#EC4899'], ['Talon Esports', 'TLN', '#EF4444'], ['ZETA DIVISION', 'ZETA', '#CBD5E1'],
    ['BOOM Esports', 'BOOM', '#DC2626'], ['TNC Predator', 'TNC', '#F97316'], ['BLEED Esports', 'BLD', '#E11D48'],
    ['Flash Wolves', 'FW', '#3B82F6'], ['ahq e-Sports Club', 'AHQ', '#DC2626'], ['J Team', 'JT', '#FACC15'],
    ['Saigon Buffalo', 'SGB', '#EF4444'], ['Team Flash', 'FL', '#F97316'], ['Chiefs Esports Club', 'CHF', '#38BDF8'],
    ['Pentanet.GG', 'PGG', '#F59E0B'], ['Sengoku Gaming', 'SG', '#DC2626'],
    ['Taipei Assassins', 'TPA', '#DC2626'], ['Machi Esports', 'MCX', '#38BDF8'], ['Gigabyte Marines', 'GBM', '#F97316'],
    ['Beyond Gaming', 'BYG', '#6366F1'], ['Cerberus Esports', 'CER', '#EF4444'], ['Crest Gaming Act', 'CGA', '#14B8A6'],
    ['Dire Wolves', 'DW', '#64748B'], ['Mammoth', 'MMT', '#A16207'],
  ],
};

const CLUB_A = ['Hanok', 'Neon', 'Iron', 'Coral Bay', 'Vanta', 'Sable', 'Northgate', 'Juniper', 'Plum', 'Velum', 'Gilded', 'Harbor', 'Ashen', 'Cobalt', 'Saffron', 'Granite', 'Willow', 'Ember', 'Quartz', 'Lumen', 'Cinder', 'Mistral', 'Onyx', 'Tidal', 'Copper', 'Verdant', 'Basalt', 'Indigo', 'Marble', 'Thistle', 'Cedar', 'Hollow', 'Brass', 'Pale', 'Scarlet', 'Silver', 'Kestrel', 'Lantern', 'Moss', 'Rune'];
const CLUB_B = ['Wolves', 'Tide', 'Lotus', 'Ravens', 'Owls', 'Comets', 'Foxes', 'Rush', 'Ward', 'Knights', 'Tern', 'Nine', 'Union', 'Herons', 'Lynx', 'Pilots', 'Vipers', 'Guard', 'Monarchs', 'Drift', 'Spark', 'Bastion', 'Hounds', 'Crows', 'Rangers', 'Order', 'Stags', 'Harriers', 'Lancers', 'Wardens', 'Sharks', 'Echo', 'Collective', 'Gale', 'Sentinels', 'Embers', 'Orbit', 'Crowns', 'Falcons', 'Saints'];
export const CLUB_PARTS = [CLUB_A, CLUB_B];
export const TEAM_COLORS = ['#4DA3FF', '#FF5C6C', '#F2C14E', '#3DDC97', '#B48CFF', '#FF8FD0', '#46D7E0', '#FF9A4D', '#9FB4C8', '#E06C9F', '#7BD65A', '#E8E06A'];

// ---- Player attributes (1-99) ----
// The first six feed the sim 1:1 (career 60 = sim 70, see engine.ts); aggression sets the tactics posture,
// resilience and clutch shape the day's form roll.
export const ATTRS = ['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork', 'aggression', 'resilience', 'clutch'];
export const ATTR_LABEL = { aim: 'Aim', reflexes: 'Reflexes', execution: 'Execution', decision: 'Decision Making', positioning: 'Positioning', teamwork: 'Teamwork', aggression: 'Aggression', resilience: 'Resilience', clutch: 'Clutch' };
export const ATTR_SHORT = { aim: 'AIM', reflexes: 'REF', execution: 'EXE', decision: 'DEC', positioning: 'POS', teamwork: 'TMW', aggression: 'AGG', resilience: 'RES', clutch: 'CLU' };

// Overall rating = role-weighted average of the attributes (each row sums to 1).
export const ROLE_WEIGHTS = {
  Top:     { aim: 0.12, reflexes: 0.14, execution: 0.16, decision: 0.12, positioning: 0.14, teamwork: 0.12, aggression: 0.08, resilience: 0.06, clutch: 0.06 },
  Jungle:  { aim: 0.1,  reflexes: 0.12, execution: 0.12, decision: 0.22, positioning: 0.1,  teamwork: 0.14, aggression: 0.08, resilience: 0.06, clutch: 0.06 },
  Mid:     { aim: 0.2,  reflexes: 0.14, execution: 0.16, decision: 0.12, positioning: 0.1,  teamwork: 0.1,  aggression: 0.06, resilience: 0.06, clutch: 0.06 },
  Carry:   { aim: 0.22, reflexes: 0.12, execution: 0.14, decision: 0.08, positioning: 0.18, teamwork: 0.1,  aggression: 0.04, resilience: 0.06, clutch: 0.06 },
  Support: { aim: 0.08, reflexes: 0.14, execution: 0.1,  decision: 0.2,  positioning: 0.14, teamwork: 0.2,  aggression: 0.04, resilience: 0.05, clutch: 0.05 },
};
export const overall = (p, role = p.role) => Math.round(ATTRS.reduce((n, k) => n + (p[k] ?? 50) * ROLE_WEIGHTS[role][k], 0));

// ---- Game plan -> sim tactics (engine.ts simTactics) ----
// preset: hold_the_pit (group on the centre point), hunt (chase fights, take enemy points), starve (spread over the points, avoid fights).
// posture: aggressive | balanced | defensive (team Aggression can shift it one step). focus: auto or an enemy role. protect: peel for the carry.
export const PLAN_PRESETS = {
  standard: { name: 'Standard', preset: 'hold_the_pit', doctrine: 'hold_the_pit', posture: 'balanced', focus: 'auto', protect: true, combo: 'auto', duties: {}, rules: ['behind_hunt'] },
  early: { name: 'Early aggression', preset: 'hunt', doctrine: 'hunt', posture: 'aggressive', focus: 'auto', protect: false, combo: 'auto', duties: {}, rules: ['ahead_fortress'] },
  scale: { name: 'Scale and teamfight', preset: 'hold_the_pit', doctrine: 'siege', posture: 'defensive', focus: 'Carry', protect: true, combo: 'hold_R', duties: {}, rules: ['late_close_carry'] },
  split: { name: 'Split map', preset: 'starve', doctrine: 'starve', posture: 'balanced', focus: 'auto', protect: true, combo: 'auto', duties: {}, rules: ['ahead_fortress'] },
  objective: { name: 'Objective control', preset: 'starve', doctrine: 'starve', posture: 'defensive', focus: 'auto', protect: true, combo: 'hold_R', duties: {}, rules: ['ahead_fortress', 'late_pit'] },
};
export const clonePlan = p => {
  const base = p ?? PLAN_PRESETS.standard;
  const bp = base.blueprint
    ? {
        ...base.blueprint,
        ...(base.blueprint.slots
          ? { slots: Object.fromEntries(Object.entries(base.blueprint.slots).map(([k, v]) => [k, v ? { ...v } : v])) }
          : {}),
      }
    : undefined;
  return { ...base, duties: { ...(base.duties ?? {}) }, rules: [...(base.rules ?? [])], ...(bp ? { blueprint: bp } : {}) };
};
export const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export const NAME_A = ['Ka', 'Ze', 'Vo', 'Mi', 'Ru', 'Ny', 'Sol', 'Tor', 'Ax', 'Li', 'Fen', 'Qu', 'Da', 'Ori', 'Bel', 'Cy', 'Jin', 'Mar', 'Pyr', 'Vex', 'Wy', 'Hal', 'Isk', 'Ro'];
export const NAME_B = ['ro', 'ph', 'x', 'ne', 'ka', 'vin', 'ra', 'lo', 'zen', 'ix', 'mo', 'sa', 'th', 'ky', 'rin', 'dan', 'us', 'el', 'on', 'ia', 'ek', 'ar', 'is', 'um'];

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Nationality → nearest game region (for real LoL players).
export const NAT_REGION = {
  'South Korea': 'Eastern Crown', Korea: 'Eastern Crown',
  China: 'Jade Delta',
  Taiwan: 'Sunward', 'Hong Kong': 'Sunward', Macao: 'Sunward', 'Macau': 'Sunward',
  Vietnam: 'Sunward', Japan: 'Sunward', Australia: 'Sunward', 'New Zealand': 'Sunward', Singapore: 'Sunward',
  Philippines: 'Sunward', Indonesia: 'Sunward', Malaysia: 'Sunward', Thailand: 'Sunward',
  'United States': 'Frontier', Canada: 'Frontier', Mexico: 'Frontier', Argentina: 'Frontier', Brazil: 'Frontier',
  Chile: 'Frontier', Colombia: 'Frontier', Peru: 'Frontier',
  France: 'Westmark', Germany: 'Westmark', Spain: 'Westmark', Poland: 'Westmark', Sweden: 'Westmark',
  Denmark: 'Westmark', 'Czech Republic': 'Westmark', Greece: 'Westmark', Ukraine: 'Westmark',
  Lithuania: 'Westmark', Croatia: 'Westmark', Italy: 'Westmark', Egypt: 'Westmark', Serbia: 'Westmark',
  Portugal: 'Westmark', Bulgaria: 'Westmark', Israel: 'Westmark', Slovenia: 'Westmark', Lebanon: 'Westmark',
  Turkey: 'Westmark', Netherlands: 'Westmark', Belgium: 'Westmark', 'United Kingdom': 'Westmark',
  England: 'Westmark', Romania: 'Westmark', Hungary: 'Westmark', Norway: 'Westmark', Finland: 'Westmark',
  Austria: 'Westmark', Switzerland: 'Westmark', Slovakia: 'Westmark', Latvia: 'Westmark', Estonia: 'Westmark',
  Ireland: 'Westmark', Iceland: 'Westmark', Belarus: 'Westmark', Russia: 'Westmark',
};
export const regionOfNationality = (nat, fallback = 'Westmark') => (nat && NAT_REGION[nat]) || fallback;
