// Procedural Esports Team Crests & Stylized Illustrated Player Portraits (pure crisp SVG, cached).
// Zero external asset dependencies; deterministic by club/player id; updates jersey/accent live on transfers.

const CREST_CACHE_MAX = 256;
const AVATAR_CACHE_MAX = 512;
const crestCache = new Map();
const avatarCache = new Map();

function cacheGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}
function cacheSet(cache, key, val, max) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, val);
  while (cache.size > max) cache.delete(cache.keys().next().value);
}

function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rngOf(seedStr) {
  let a = hash(seedStr) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
function hexToRgb(hex) {
  const m = String(hex ?? '#4DA3FF').replace('#', '');
  const full = m.length === 3 ? m.split('').map(c => c + c).join('') : m.padEnd(6, '8').slice(0, 6);
  const n = parseInt(full, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [77, 163, 255];
}
function mixHex(hexA, hexB, t) {
  const [r1, g1, b1] = hexToRgb(hexA), [r2, g2, b2] = hexToRgb(hexB);
  const c = (a, b) => Math.max(0, Math.min(255, Math.round(a + (b - a) * t))).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
const escXml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const toDataUrl = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// ============================================================================
// 1. PROCEDURAL ESPORTS TEAM CRESTS & EMBLEMS
// ============================================================================

// 8 distinct esports shield/badge silhouettes (viewBox 0 0 64 70).
const SHIELD_PATHS = {
  heraldic: 'M32 3 L58 11 L56 34 C55 50 45 60 32 67 C19 60 9 50 8 34 L6 11 Z',
  winged:   'M32 4 L49 11 L61 9 L55 24 L59 29 L51 39 C48 52 41 60 32 67 C23 60 16 52 13 39 L5 29 L9 24 L3 9 L15 11 Z',
  hex:      'M32 3 L58 17 L58 51 L32 67 L6 51 L6 17 Z',
  diamond:  'M32 3 L59 30 L52 45 L32 67 L12 45 L5 30 Z',
  chevron:  'M8 8 L32 4 L56 8 L58 38 L32 67 L6 38 Z',
  crown:    'M8 14 L18 6 L26 13 L32 4 L38 13 L46 6 L56 14 L54 38 C52 52 43 60 32 67 C21 60 12 52 10 38 Z',
  roundel:  'M32 5 A27 27 0 1 1 31.99 5 Z',
  banner:   'M7 6 L57 6 L55 16 L58 22 L53 46 L32 67 L11 46 L6 22 L9 16 Z',
};
const SHIELD_KEYS = Object.keys(SHIELD_PATHS);
const PATTERNS = ['split', 'diag', 'chevron', 'stripe', 'rays', 'solid'];

// 24 bold vector icons centered around (32, 31) inside the crest.
const EMBLEMS = {
  wings:    '<path d="M32 23 L16 14 L19 22 L12 21 L20 29 L16 32 L28 34 L32 39 L36 34 L48 32 L44 29 L52 21 L45 22 L48 14 Z"/><polygon points="32,16 36,24 32,32 28,24" opacity=".95"/>',
  tiger:    '<path d="M18 19 L23 13 L27 19 L37 19 L41 13 L46 19 L48 31 L40 40 L32 43 L24 40 L16 31 Z"/><path d="M21 25 L28 28 L22 30 Z M43 25 L36 28 L42 30 Z M28 34 L32 37 L36 34 L34 39 L30 39 Z" fill="#0d1118"/>',
  crown:    '<path d="M14 38 L12 19 L22 27 L32 14 L42 27 L52 19 L50 38 Z"/><rect x="15" y="40" width="34" height="4" rx="1"/>',
  flame:    '<path d="M33 11 C38 19 46 24 45 34 C44 41 39 45 32 45 C24 45 19 39 20 31 C21 25 25 22 26 18 C28 21 28 24 31 23 C30 18 31 14 33 11 Z"/><path d="M32 27 C36 31 38 35 36 39 C35 41 33 42 31 42 C28 42 26 39 27 35 C28 32 30 30 32 27 Z" fill="#0d1118" opacity=".45"/>',
  samurai:  '<path d="M13 15 L25 21 L32 13 L39 21 L51 15 L45 25 L48 33 L32 44 L16 33 L19 25 Z"/><path d="M22 27 L30 30 L23 32 Z M42 27 L34 30 L41 32 Z M26 36 L32 39 L38 36" fill="#0d1118"/>',
  horse:    '<path d="M21 43 L24 31 L18 27 L21 19 L29 14 L34 11 L35 16 L44 21 L46 28 L40 31 L36 28 L38 36 L43 43 Z"/><circle cx="33" cy="21" r="1.8" fill="#0d1118"/>',
  cloud:    '<path d="M21 38 A8 8 0 0 1 20 23 A11 11 0 0 1 41 21 A8 8 0 0 1 44 38 Z"/><path d="M24 33 C26 27 34 27 36 33" fill="none" stroke="#0d1118" stroke-width="2.5" stroke-linecap="round"/>',
  bolt:     '<polygon points="36,11 18,32 30,32 26,46 46,25 34,25"/>',
  dragon:   '<path d="M17 37 C17 25 24 16 35 13 L45 16 L39 21 L47 24 L37 28 C41 32 41 39 34 43 L24 42 L29 36 C24 36 21 34 21 29 L17 37 Z"/><circle cx="34" cy="20" r="1.8" fill="#0d1118"/>',
  lion:     '<polygon points="32,12 40,16 47,15 46,23 51,29 45,35 45,42 37,42 32,46 27,42 19,42 19,35 13,29 18,23 17,15 24,16"/><path d="M24 25 L29 27 L25 29 Z M40 25 L35 27 L39 29 Z M29 33 L32 36 L35 33" fill="#0d1118"/>',
  wolf:     '<polygon points="18,14 26,21 38,21 46,14 47,28 40,38 32,45 24,38 17,28"/><polygon points="22,27 29,29 24,32" fill="#0d1118"/><polygon points="42,27 35,29 40,32" fill="#0d1118"/><polygon points="29,36 35,36 32,40" fill="#0d1118"/>',
  fox:      '<polygon points="15,15 27,23 37,23 49,15 46,32 32,44 18,32"/><polygon points="22,28 28,31 23,33" fill="#0d1118"/><polygon points="42,28 36,31 41,33" fill="#0d1118"/>',
  bee:      '<polygon points="32,13 43,20 43,36 32,43 21,36 21,20"/><path d="M21 25 H43 M21 31 H43" stroke="#0d1118" stroke-width="3"/><polygon points="21,22 12,18 14,29 21,29" opacity=".8"/><polygon points="43,22 52,18 50,29 43,29" opacity=".8"/>',
  hawk:     '<path d="M12 20 L27 16 L32 12 L42 17 L52 21 L42 25 L48 32 L36 33 L32 43 L28 33 L16 32 L22 25 Z"/><polygon points="36,20 43,22 37,24" fill="#0d1118"/>',
  whale:    '<path d="M14 34 C14 23 23 17 34 17 C43 17 48 23 48 31 C48 36 44 39 39 39 L22 39 L16 44 L17 37 C15 36 14 35 14 34 Z"/><path d="M44 27 L52 20 L51 31 Z"/><circle cx="24" cy="27" r="2" fill="#0d1118"/>',
  oyster:   '<path d="M15 34 C15 22 22 15 32 15 C42 15 49 22 49 34 L42 40 L22 40 Z"/><circle cx="32" cy="31" r="6" fill="#0d1118" opacity=".35"/><circle cx="32" cy="30" r="4.5" fill="#fff"/>',
  star:     '<polygon points="32,11 37,24 51,24 40,32 44,45 32,37 20,45 24,32 13,24 27,24"/>',
  sword:    '<polygon points="32,10 36,16 35,34 43,34 43,38 35,38 35,45 29,45 29,38 21,38 21,34 29,34 28,16"/>',
  shield_x: '<polygon points="17,17 22,13 32,23 42,13 47,17 37,28 47,39 42,43 32,33 22,43 17,39 27,28"/>',
  ninja:    '<polygon points="32,11 37,23 49,28 37,33 32,45 27,33 15,28 27,23"/><circle cx="32" cy="28" r="4.5" fill="#0d1118"/>',
  ghost:    '<path d="M20 42 L20 26 A12 12 0 0 1 44 26 L44 42 L39 38 L35 42 L32 38 L29 42 L25 38 Z"/><circle cx="27" cy="26" r="2.6" fill="#0d1118"/><circle cx="37" cy="26" r="2.6" fill="#0d1118"/>',
  trident:  '<path d="M30 45 V22 L25 25 V14 L21 19 V28 L29 31 M34 45 V22 L39 25 V14 L43 19 V28 L35 31 M32 11 L35 19 H29 Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
  phoenix:  '<path d="M32 12 L37 21 L51 15 L44 26 L52 31 L39 34 L36 44 L32 39 L28 44 L25 34 L12 31 L20 26 L13 15 L27 21 Z"/>',
  gem:      '<polygon points="32,12 47,24 32,45 17,24"/><polygon points="32,12 39,24 32,45 25,24" fill="#0d1118" opacity=".28"/>',
};
const EMBLEM_KEYS = Object.keys(EMBLEMS);

// Hand-mapped crests for all 50 Tier-0 real orgs: [shield, pattern, emblem, accentHex]
const TIER0_CRESTS = {
  // LCK
  'lck-t0-gen-g':                         ['hex',      'chevron', 'tiger',    '#151821'],
  'lck-t0-hanwha-life-esports':           ['chevron',  'rays',    'flame',    '#1A1F2E'],
  'lck-t0-t1':                            ['winged',   'diag',    'wings',    '#F5C451'],
  'lck-t0-dplus-kia':                     ['banner',   'split',   'gem',      '#0F172A'],
  'lck-t0-kt-rolster':                    ['chevron',  'diag',    'bolt',     '#F1F5F9'],
  'lck-t0-bnk-fearx':                     ['diamond',  'chevron', 'fox',      '#181512'],
  'lck-t0-hanjin-brion':                  ['heraldic', 'stripe',  'shield_x', '#ECFDF5'],
  'lck-t0-nongshim-redforce':             ['heraldic', 'stripe',  'flame',    '#FEF08A'],
  'lck-t0-kiwoom-drx':                    ['winged',   'diag',    'dragon',   '#93C5FD'],
  'lck-t0-dn-soopers':                    ['hex',      'rays',    'star',     '#E0F2FE'],
  // LPL
  'lpl-t0-anyone-s-legend':               ['crown',    'split',   'lion',     '#FDE047'],
  'lpl-t0-bilibili-gaming':               ['hex',      'diag',    'bolt',     '#F472B6'],
  'lpl-t0-invictus-gaming':               ['winged',   'split',   'wings',    '#F8FAFC'],
  'lpl-t0-lgd-gaming':                    ['heraldic', 'chevron', 'dragon',   '#FDE68A'],
  'lpl-t0-ninjas-in-pyjamas-cn':          ['hex',      'diag',    'ninja',    '#141A15'],
  'lpl-t0-team-we':                       ['roundel',  'stripe',  'crown',    '#FDE68A'],
  'lpl-t0-jd-gaming':                     ['diamond',  'split',   'wolf',     '#F1F5F9'],
  'lpl-t0-top-esports':                   ['heraldic', 'chevron', 'sword',    '#FBBF24'],
  'lpl-t0-edward-gaming':                 ['crown',    'stripe',  'crown',    '#FACC15'],
  'lpl-t0-thundertalk-gaming':            ['chevron',  'diag',    'bolt',     '#BAE6FD'],
  'lpl-t0-weibo-gaming':                  ['heraldic', 'rays',    'phoenix',  '#FDE047'],
  'lpl-t0-lng-esports':                   ['hex',      'diag',    'dragon',   '#67E8F9'],
  'lpl-t0-ultra-prime':                   ['diamond',  'chevron', 'gem',      '#93C5FD'],
  'lpl-t0-oh-my-god':                     ['roundel',  'split',   'star',     '#F8FAFC'],
  // LEC
  'lec-t0-g2-esports':                    ['banner',   'split',   'samurai',  '#EF4444'],
  'lec-t0-movistar-koi':                  ['roundel',  'rays',    'dragon',   '#38BDF8'],
  'lec-t0-karmine-corp':                  ['heraldic', 'stripe',  'crown',    '#BAE6FD'],
  'lec-t0-natus-vincere':                 ['diamond',  'diag',    'star',     '#14161D'],
  'lec-t0-team-vitality':                 ['hex',      'chevron', 'bee',      '#16181F'],
  'lec-t0-giantx':                        ['chevron',  'split',   'shield_x', '#38BDF8'],
  'lec-t0-fnatic':                        ['chevron',  'diag',    'flame',    '#141418'],
  'lec-t0-sk-gaming':                     ['roundel',  'split',   'star',     '#E2E8F0'],
  'lec-t0-team-heretics':                 ['banner',   'chevron', 'sword',    '#FDE68A'],
  'lec-t0-shifters':                      ['hex',      'diag',    'wolf',     '#A5F3FC'],
  // LCS
  'lcs-t0-team-liquid':                   ['roundel',  'split',   'horse',    '#E2E8F0'],
  'lcs-t0-lyon':                          ['crown',    'split',   'lion',     '#1C1917'],
  'lcs-t0-cloud9':                        ['hex',      'rays',    'cloud',    '#F0F9FF'],
  'lcs-t0-shopify-rebellion':             ['chevron',  'diag',    'bolt',     '#86EFAC'],
  'lcs-t0-flyquest':                      ['winged',   'chevron', 'wings',    '#FEF08A'],
  'lcs-t0-sentinels':                     ['diamond',  'stripe',  'shield_x', '#F8FAFC'],
  'lcs-t0-disguised':                     ['banner',   'split',   'ghost',    '#E2E8F0'],
  'lcs-t0-dignitas':                      ['banner',   'chevron', 'ghost',    '#18181B'],
  // LCP
  'lcp-t0-team-secret-whales':            ['roundel',  'chevron', 'whale',    '#7DD3FC'],
  'lcp-t0-ctbc-flying-oyster':            ['roundel',  'rays',    'oyster',   '#F0FDFA'],
  'lcp-t0-mvk-esports':                   ['heraldic', 'diag',    'sword',    '#FDE047'],
  'lcp-t0-gam-esports':                   ['heraldic', 'diag',    'star',     '#141418'],
  'lcp-t0-deep-cross-gaming':             ['diamond',  'split',   'trident',  '#67E8F9'],
  'lcp-t0-ground-zero-gaming':            ['hex',      'chevron', 'phoenix',  '#FCA5A5'],
  'lcp-t0-detonation-focusme':            ['winged',   'rays',    'flame',    '#93C5FD'],
  'lcp-t0-fukuoka-softbank-hawks-gaming': ['winged',   'stripe',  'hawk',     '#18181B'],
};

function patternMarkup(pat, dark, light) {
  switch (pat) {
    case 'split':   return `<rect x="32" y="0" width="32" height="70" fill="${dark}" opacity=".45"/>`;
    case 'diag':    return `<polygon points="0,48 64,12 64,34 0,70" fill="${light}" opacity=".22"/><polygon points="0,0 44,0 0,38" fill="${dark}" opacity=".32"/>`;
    case 'chevron': return `<polygon points="0,18 32,36 64,18 64,32 32,50 0,32" fill="${dark}" opacity=".36"/>`;
    case 'stripe':  return `<rect x="23" y="0" width="18" height="70" fill="${dark}" opacity=".36"/>`;
    case 'rays':    return `<polygon points="32,34 10,0 24,0" fill="${light}" opacity=".18"/><polygon points="32,34 40,0 54,0" fill="${light}" opacity=".18"/><polygon points="32,34 64,22 64,38" fill="${light}" opacity=".14"/><polygon points="32,34 0,22 0,38" fill="${light}" opacity=".14"/>`;
    default:        return `<ellipse cx="32" cy="18" rx="28" ry="18" fill="${light}" opacity=".16"/>`;
  }
}

export function crestURL(t, showTag = true) {
  const id = t?.id ?? t?.name ?? 'club';
  const primary = t?.color ?? '#4DA3FF';
  const tag = String(t?.tag ?? '').slice(0, 4).toUpperCase();
  const key = `${id}|${primary}|${tag}|${showTag ? 1 : 0}`;
  const cached = cacheGet(crestCache, key);
  if (cached !== undefined) return cached;

  const preset = TIER0_CRESTS[id];
  const r = rngOf(`crest:${id}`);
  const shape = preset?.[0] ?? pick(r, SHIELD_KEYS);
  const pat = preset?.[1] ?? pick(r, PATTERNS);
  const embKey = preset?.[2] ?? pick(r, EMBLEM_KEYS);

  const isLightPrimary = luminance(primary) > 0.62;
  const isVeryDarkPrimary = luminance(primary) < 0.16;
  const darkTone = isVeryDarkPrimary ? '#090b10' : mixHex(primary, '#070a12', 0.48);
  const lightTone = mixHex(primary, '#ffffff', 0.42);
  const defaultAccent = isLightPrimary ? '#141720' : pick(r, ['#f8fafc', '#fde68a', '#bae6fd', '#e2e8f0']);
  const accent = preset?.[3] ?? defaultAccent;
  const trim = isLightPrimary ? mixHex(primary, '#111522', 0.55) : mixHex(primary, '#ffffff', 0.52);

  // Choose emblem color that always has strong contrast against primary.
  let iconFill = accent;
  if (Math.abs(luminance(iconFill) - luminance(primary)) < 0.25) {
    iconFill = isLightPrimary ? '#141720' : '#f8fafc';
  }

  const d = SHIELD_PATHS[shape] ?? SHIELD_PATHS.heraldic;
  const emb = EMBLEMS[embKey] ?? EMBLEMS.star;
  const embTransform = showTag && tag ? 'translate(0,-4) scale(0.82) translate(7,5)' : 'translate(0,3)';
  const tagTextColor = isLightPrimary ? '#f8fafc' : '#ffffff';
  const tagBg = mixHex(primary, '#070a12', 0.72);
  const fontSize = tag.length >= 4 ? 10.5 : tag.length === 3 ? 12.5 : 14;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 70">
    <defs>
      <clipPath id="c"><path d="${d}"/></clipPath>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${mixHex(primary, '#ffffff', 0.14)}"/>
        <stop offset="65%" stop-color="${primary}"/>
        <stop offset="100%" stop-color="${darkTone}"/>
      </linearGradient>
      <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${trim}"/>
        <stop offset="50%" stop-color="${mixHex(trim, '#94a3b8', 0.3)}"/>
        <stop offset="100%" stop-color="${darkTone}"/>
      </linearGradient>
    </defs>
    <g clip-path="url(#c)">
      <rect width="64" height="70" fill="url(#bg)"/>
      ${patternMarkup(pat, darkTone, lightTone)}
      <path d="M0 0 H64 V24 C46 16 18 16 0 24 Z" fill="#fff" opacity=".10"/>
      <g transform="${embTransform}" fill="${iconFill}" color="${iconFill}">${emb}</g>
      ${showTag && tag ? `<g>
        <rect x="6" y="45" width="52" height="15" fill="${tagBg}" opacity=".88"/>
        <line x1="6" y1="45" x2="58" y2="45" stroke="${trim}" stroke-width="1.2" opacity=".75"/>
        <text x="32" y="56.5" text-anchor="middle" font-family="Saira Semi Condensed,Arial Narrow,sans-serif" font-weight="800" font-size="${fontSize}" letter-spacing="0.6" fill="${tagTextColor}">${escXml(tag)}</text>
      </g>` : ''}
    </g>
    <path d="${d}" fill="none" stroke="url(#rim)" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="#000" stroke-width="0.9" opacity=".45" stroke-linejoin="round"/>
  </svg>`;

  const url = toDataUrl(svg);
  cacheSet(crestCache, key, url, CREST_CACHE_MAX);
  return url;
}

export function crestMarkup(t, size = 24) {
  if (!t) return `<span class="crest" style="width:${size}px;height:${size}px;display:inline-block"></span>`;
  const showTag = size >= 24;
  const h = Math.round(size * 1.09);
  return `<img class="crest" src="${crestURL(t, showTag)}" width="${size}" height="${h}" alt="${escXml(t.tag ?? t.name ?? '')}">`;
}

// ============================================================================
// 2. CEL-SHADED BROADCAST ESPORTS PLAYER PORTRAITS (Option A)
// ============================================================================

const INK = '#0e1118';

const SKINS = [
  { base: '#f7d7be', shade: '#d9a480', hi: '#fde9d9' },
  { base: '#f0c7a4', shade: '#cc9268', hi: '#fae0c8' },
  { base: '#e4b38b', shade: '#b97e52', hi: '#f2c9a6' },
  { base: '#d1996e', shade: '#a2683e', hi: '#e3b28c' },
  { base: '#b57b52', shade: '#875330', hi: '#ca936c' },
  { base: '#8d593a', shade: '#633921', hi: '#a46f4e' },
  { base: '#653d28', shade: '#432415', hi: '#7b4f38' },
];

// Weighted toward realistic esports pro hair colors, with occasional stylish dye.
const HAIRS = [
  { base: '#161820', shade: '#0a0b10', hi: '#3c4358' },
  { base: '#1b1d26', shade: '#0d0e14', hi: '#424962' },
  { base: '#2b1f18', shade: '#160f0b', hi: '#543c2e' },
  { base: '#3d2a1d', shade: '#22160e', hi: '#694933' },
  { base: '#573b26', shade: '#332013', hi: '#855e40' },
  { base: '#785334', shade: '#4d331d', hi: '#a87b54' },
  { base: '#b89254', shade: '#84632f', hi: '#e0c082' },
  { base: '#8c3a2b', shade: '#592016', hi: '#bc5a48' },
  { base: '#c4cbd6', shade: '#8892a6', hi: '#eef3fa' }, // platinum/silver pro dye
  { base: '#2b3e66', shade: '#17233d', hi: '#5273b8' }, // muted navy dye
];

const EYE_COLORS = ['#171b26', '#261d18', '#3d2a1d', '#335882', '#2b6b5a', '#7c5329'];

// 4 sharp cel-shaded jaw silhouettes
const JAW_SHAPES = [
  'M30 42 C30 27 36 20 48 20 C60 20 66 27 66 42 L64 54 L48 66 L32 54 Z', // sharp broadcast V-jaw
  'M30 43 C30 27 36 20 48 20 C60 20 66 27 66 43 L63 55 L48 67 L33 55 Z', // slender angular
  'M29 42 C29 27 36 20 48 20 C60 20 67 27 67 42 L65 55 L56 64 L48 66 L40 64 L31 55 Z', // strong square jaw
  'M30 43 C30 28 37 21 48 21 C59 21 66 28 66 43 C65 55 58 64 48 66 C38 64 31 55 30 43 Z', // balanced oval
];

function hairBack(style, h) {
  if (style === 5 || style === 9) {
    return `<path d="M25 37 C23 51 27 63 32 66 H64 C69 63 73 51 71 37 C69 19 60 12 48 12 C36 12 27 19 25 37 Z" fill="${h.shade}" stroke="${INK}" stroke-width="2"/>`;
  }
  if (style === 12) {
    return `<circle cx="48" cy="11" r="8" fill="${h.shade}" stroke="${INK}" stroke-width="2"/><circle cx="46" cy="9" r="3" fill="${h.hi}" opacity=".55"/>`;
  }
  return '';
}

function hairFront(style, h, jerseyColor) {
  const s = `fill="${h.base}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`;
  switch (style) {
    case 0: // Two-block Korean curtain bangs
      return `<path d="M26 42 C24 20 34 11 48 11 C62 11 72 20 70 42 C66 32 61 27 56 25 C54 31 51 35 48 35 C45 35 42 31 40 25 C35 27 30 32 26 42 Z" ${s}/>
        <path d="M35 18 C42 15 54 15 61 18 C55 21 41 21 35 18 Z" fill="${h.hi}" opacity=".55"/>`;
    case 1: // Side-parted comma bangs (classic pro look)
      return `<path d="M27 44 C24 21 35 10 50 10 C64 10 72 21 69 44 L64 31 C58 26 52 34 41 36 C45 30 46 25 43 23 C36 25 31 32 27 44 Z" ${s}/>
        <path d="M44 15 C54 14 62 18 65 26 C57 20 50 18 44 15 Z" fill="${h.hi}" opacity=".55"/>`;
    case 2: // Textured messy fringe
      return `<path d="M26 42 C24 20 34 11 48 11 C62 11 72 20 70 42 L65 30 L60 36 L54 26 L48 35 L42 26 L36 36 L31 30 Z" ${s}/>
        <path d="M36 17 L48 21 L60 17 L50 14 Z" fill="${h.hi}" opacity=".52"/>`;
    case 3: // Swept-back undercut
      return `<path d="M28 38 C26 19 35 10 49 10 C63 10 70 19 68 38 L63 26 C55 21 41 21 33 26 Z" ${s}/>
        <path d="M35 18 C43 13 56 13 63 18 C54 18 42 18 35 18 Z" fill="${h.hi}" opacity=".58"/>`;
    case 4: // High-fade spiky crop
      return `<path d="M27 41 L28 24 L35 12 L42 18 L49 8 L56 17 L63 12 L68 23 L69 41 L64 28 C55 24 41 24 32 28 Z" ${s}/>
        <path d="M42 18 L49 11 L56 18 Z" fill="${h.hi}" opacity=".55"/>`;
    case 5: // Middle-parted medium flow
      return `<path d="M26 48 C24 22 34 11 48 11 C62 11 72 22 70 48 C65 36 61 28 54 25 C52 32 50 35 48 30 C46 35 44 32 42 25 C35 28 31 36 26 48 Z" ${s}/>
        <path d="M36 18 C42 15 47 17 48 21 C49 17 54 15 60 18" fill="none" stroke="${h.hi}" stroke-width="2.2" opacity=".55"/>`;
    case 6: // Tousled wavy/curly top
      return `<path d="M27 40 C24 33 25 21 33 15 C36 10 45 9 49 12 C56 9 64 13 66 19 C72 23 71 33 68 40 C64 31 59 26 54 29 C50 25 45 25 41 29 C36 26 31 31 27 40 Z" ${s}/>
        <path d="M36 18 Q42 14 48 17 Q54 14 60 18" fill="none" stroke="${h.hi}" stroke-width="2" opacity=".5"/>`;
    case 7: // Clean buzz / crew cut
      return `<path d="M29 38 C29 22 36 14 48 14 C60 14 67 22 67 38 L64 30 C57 24 39 24 32 30 Z" ${s}/>
        <path d="M37 19 C43 17 53 17 59 19" fill="none" stroke="${h.hi}" stroke-width="2" opacity=".45"/>`;
    case 8: // Sharp side-part slick
      return `<path d="M28 40 C27 20 35 12 49 12 C63 12 69 20 68 40 L64 28 C57 23 43 22 36 27 L33 22 L31 31 Z" ${s}/>
        <path d="M38 16 C47 14 58 16 64 23" fill="none" stroke="${h.hi}" stroke-width="2.4" opacity=".55"/>`;
    case 9: // Layered wolf-cut
      return `<path d="M25 48 C24 21 34 11 48 11 C62 11 72 21 71 48 L65 36 L60 31 L54 36 L48 29 L42 36 L36 31 L31 36 Z" ${s}/>
        <path d="M36 17 C43 14 53 14 60 17" fill="none" stroke="${h.hi}" stroke-width="2.2" opacity=".5"/>`;
    case 10: // Side-swept with bold highlight streak
      return `<path d="M27 42 C26 20 35 11 48 11 C62 11 70 20 69 42 L63 29 C55 25 43 32 34 35 L31 29 Z" ${s}/>
        <path d="M40 23 C47 20 55 22 61 27 C53 28 45 31 38 32 Z" fill="${h.hi}" opacity=".72"/>`;
    case 11: // Textured quiff
      return `<path d="M28 38 C27 23 32 11 46 9 C58 8 68 15 68 38 L63 26 C55 21 40 22 33 28 Z" ${s}/>
        <path d="M38 14 C46 11 56 12 62 18 C54 17 45 17 38 14 Z" fill="${h.hi}" opacity=".58"/>`;
    case 12: // Top knot / undercut
      return `<path d="M29 37 C29 22 36 14 48 14 C60 14 67 22 67 37 L63 27 C56 22 40 22 33 27 Z" ${s}/>`;
    default: // Esports club snapback cap
      return `<path d="M29 38 C28 28 32 24 35 24 H61 C64 24 68 28 67 38 L64 30 H32 Z" ${s}/>
        <path d="M25 26 C27 14 36 9 48 9 C60 9 69 14 71 26 Z" fill="${jerseyColor}" stroke="${INK}" stroke-width="2"/>
        <path d="M22 26 C35 22 61 22 74 26 L71 30 C59 27 37 27 25 30 Z" fill="${mixHex(jerseyColor, '#070a12', 0.45)}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="48,14 52,18 48,22 44,18" fill="#ffffff" opacity=".88"/>`;
  }
}

function jerseyMarkup(style, color) {
  const dark = mixHex(color, '#060910', 0.5);
  const light = mixHex(color, '#ffffff', 0.36);
  const base = `<path d="M9 96 L16 74 L35 68 L48 77 L61 68 L80 74 L87 96 Z" fill="${color}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`;
  let trim = '';
  if (style === 0) {
    trim = `<polygon points="9,96 16,74 30,70 25,96" fill="${dark}"/><polygon points="87,96 80,74 66,70 71,96" fill="${dark}"/>
      <polyline points="35,68 48,79 61,68" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>`;
  } else if (style === 1) {
    trim = `<polygon points="18,96 40,73 50,78 33,96" fill="${light}" opacity=".30"/>
      <polyline points="35,68 48,78 61,68" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="48" y1="78" x2="48" y2="89" stroke="${INK}" stroke-width="2"/>`;
  } else if (style === 2) {
    trim = `<polygon points="9,96 16,74 33,69 27,96" fill="#141926"/><polygon points="87,96 80,74 63,69 69,96" fill="#141926"/>
      <polyline points="29,85 48,92 67,85" fill="none" stroke="${light}" stroke-width="2.4" opacity=".8"/>
      <polyline points="35,68 48,78 61,68" fill="none" stroke="${light}" stroke-width="2.2" stroke-linejoin="round"/>`;
  } else {
    trim = `<polygon points="24,96 27,72 31,71 29,96" fill="${light}" opacity=".38"/>
      <polygon points="72,96 69,72 65,71 67,96" fill="${light}" opacity=".38"/>
      <polyline points="35,68 48,78 61,68" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/>`;
  }
  const badge = `<polygon points="60,81 64,83 63,87 60,89 57,87 56,83" fill="#ffffff" stroke="${INK}" stroke-width="1" opacity=".88"/>`;
  return base + trim + badge;
}

function glassesMarkup(kind) {
  if (kind === 1) {
    return `<g fill="#38bdf8" fill-opacity=".14" stroke="#e2e8f0" stroke-width="1.6">
      <circle cx="39.5" cy="43.5" r="6"/><circle cx="56.5" cy="43.5" r="6"/>
      <path d="M45.5 43.5 H50.5 M33.5 42.5 L29.5 41 M62.5 42.5 L66.5 41" fill="none"/>
    </g>`;
  }
  if (kind === 2) {
    return `<g fill="#93c5fd" fill-opacity=".14" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round">
      <polygon points="32.5,39 46,39 45,47.5 33.5,47.5"/><polygon points="50,39 63.5,39 62.5,47.5 51,47.5"/>
      <path d="M46 42 H50 M32.5 41.5 L29.5 40.5 M63.5 41.5 L66.5 40.5" fill="none"/>
    </g>`;
  }
  if (kind === 3) {
    return `<g fill="#e0f2fe" fill-opacity=".10" stroke="#334155" stroke-width="2" stroke-linejoin="round">
      <path d="M33 39.5 H46 V45.5 L44 47.2 H35 L33 45.5 Z"/>
      <path d="M50 39.5 H63 V45.5 L61 47.2 H52 L50 45.5 Z"/>
      <path d="M46 41.5 H50" fill="none"/>
    </g>`;
  }
  return '';
}

function headsetMarkup(mode, color) {
  const glow = mixHex(color, '#ffffff', 0.35);
  if (mode === 1) {
    return `<g>
      <path d="M23 44 C21 19 32 8 48 8 C64 8 75 19 73 44" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
      <path d="M23 44 C21 19 32 8 48 8 C64 8 75 19 73 44" fill="none" stroke="#293245" stroke-width="3" stroke-linecap="round"/>
      <rect x="19" y="35" width="9" height="19" rx="3" fill="#181e2c" stroke="${INK}" stroke-width="2"/>
      <rect x="68" y="35" width="9" height="19" rx="3" fill="#181e2c" stroke="${INK}" stroke-width="2"/>
      <rect x="21.5" y="39" width="2.5" height="11" rx="1" fill="${glow}"/>
      <rect x="72" y="39" width="2.5" height="11" rx="1" fill="${glow}"/>
      <path d="M25 52 C28 59 35 61 43 60" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
      <ellipse cx="44" cy="60" rx="3" ry="1.8" fill="#1e2536" stroke="${INK}" stroke-width="1.2"/>
    </g>`;
  }
  if (mode === 2) {
    return `<g>
      <path d="M31 68 C35 77 61 77 65 68" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
      <rect x="28" y="65" width="8" height="12" rx="3" transform="rotate(-14 32 71)" fill="#181e2c" stroke="${INK}" stroke-width="1.8"/>
      <rect x="60" y="65" width="8" height="12" rx="3" transform="rotate(14 64 71)" fill="#181e2c" stroke="${INK}" stroke-width="1.8"/>
      <rect x="30.5" y="68" width="2" height="6" rx="1" transform="rotate(-14 32 71)" fill="${glow}"/>
      <rect x="63.5" y="68" width="2" height="6" rx="1" transform="rotate(14 64 71)" fill="${glow}"/>
    </g>`;
  }
  return '';
}

export function avatarURL(id, color = '#4DA3FF') {
  const clubCol = color || '#4DA3FF';
  const key = `${id}|${clubCol}`;
  const cached = cacheGet(avatarCache, key);
  if (cached !== undefined) return cached;

  const r = rngOf(`av:${id}`);
  const skin = pick(r, SKINS);
  const hair = pick(r, HAIRS);
  const eyeCol = pick(r, EYE_COLORS);
  const jaw = pick(r, JAW_SHAPES);
  const hairStyle = Math.floor(r() * 14);
  const jerseyStyle = Math.floor(r() * 4);
  const browStyle = Math.floor(r() * 4);
  const mouthStyle = Math.floor(r() * 4);
  const glassesRoll = r();
  const glasses = glassesRoll < 0.11 ? 1 : glassesRoll < 0.22 ? 2 : glassesRoll < 0.29 ? 3 : 0;
  // Cap players never wear over-ear headset on top of cap; otherwise ~48% on-head, ~24% around-neck, ~28% clean studio.
  const hsRoll = r();
  const headset = hairStyle === 13 ? (hsRoll < 0.4 ? 2 : 0) : (hsRoll < 0.48 ? 1 : hsRoll < 0.72 ? 2 : 0);
  const beardRoll = r();
  const stubble = beardRoll < 0.16 ? 1 : beardRoll < 0.24 ? 2 : 0;
  const stud = r() < 0.10;

  const bg1 = mixHex(clubCol, '#0d1320', 0.72);
  const bg2 = '#090c14';
  const rim = mixHex(clubCol, '#ffffff', 0.35);

  // Expressive inked eyebrows
  const brows = browStyle === 0
    ? `<path d="M34.5 38.2 L44.5 39.8 M61.5 38.2 L51.5 39.8" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>` // intense focused
    : browStyle === 1
      ? `<path d="M35 38.5 Q39.5 36.2 44 38.5 M52 38.5 Q56.5 36.2 61 38.5" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>` // calm
      : browStyle === 2
        ? `<path d="M34.5 38.5 H44.5 M51.5 38.5 H61.5" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>` // stoic thick
        : `<path d="M35 39 L44.5 38.5 M51.5 38.2 Q56.5 35.5 61.5 37.8" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`; // confident smirk brow

  // Crisp cel-shaded mouth
  const mouth = mouthStyle === 0
    ? `<path d="M43 56.5 L48 57.5 L54 55" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>` // confident smirk
    : mouthStyle === 1
      ? `<path d="M43.5 56.5 H52.5" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>` // stoic focused
      : mouthStyle === 2
        ? `<path d="M42.5 55.8 Q48 59.5 53.5 55.8" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>` // warm smile
        : `<path d="M43.5 56 Q48 57.8 52.5 56" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/>`; // calm slight smile

  const facialHair = stubble === 1
    ? `<path d="M34 51 C35 60 41 65 48 66 C55 65 61 60 62 51 C60 57 55 61 48 61 C41 61 36 57 34 51 Z" fill="${hair.shade}" opacity=".24"/>`
    : stubble === 2
      ? `<path d="M41 59 C43 64 53 64 55 59 C52 61 44 61 41 59 Z" fill="${hair.shade}" opacity=".40"/>`
      : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
      <clipPath id="face"><path d="${jaw}"/></clipPath>
    </defs>
    <rect width="96" height="96" fill="url(#bg)"/>
    <polygon points="0,0 38,0 14,96 0,96" fill="${clubCol}" opacity=".16"/>
    <polygon points="74,0 96,0 96,96 58,96" fill="${rim}" opacity=".10"/>
    ${hairBack(hairStyle, hair)}
    ${jerseyMarkup(jerseyStyle, clubCol)}
    <path d="M41 59 V71 L48 76 L55 71 V59 Z" fill="${skin.base}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <polygon points="41,60 55,60 55,66 41,63" fill="${skin.shade}"/>
    <ellipse cx="30" cy="45" rx="3.4" ry="5.2" fill="${skin.shade}" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="66" cy="45" rx="3.4" ry="5.2" fill="${skin.shade}" stroke="${INK}" stroke-width="1.6"/>
    ${stud ? `<circle cx="29.5" cy="49.5" r="1.4" fill="#e2e8f0" stroke="${INK}" stroke-width=".6"/>` : ''}
    <path d="${jaw}" fill="${skin.base}" stroke="${INK}" stroke-width="2.1" stroke-linejoin="round"/>
    <g clip-path="url(#face)">
      <path d="M53 20 C61 23 65 30 65 42 L63 53 L48 66 L54 53 C57 44 57 31 53 20 Z" fill="${skin.shade}" opacity=".75"/>
      <path d="M30 40 C30 30 35 23 41 21 C35 28 33 38 34 52 L43 61 L32 53 Z" fill="${rim}" opacity=".28"/>
      ${facialHair}
    </g>
    <path d="${jaw}" fill="none" stroke="${INK}" stroke-width="2.1" stroke-linejoin="round"/>
    <polygon points="48,43 46.5,50.5 50,51" fill="${skin.shade}"/>
    <g>
      <polygon points="35,41.5 44,42 43.5,45.5 36,45.2" fill="#fff" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>
      <polygon points="61,41.5 52,42 52.5,45.5 60,45.2" fill="#fff" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>
      <circle cx="40.2" cy="43.5" r="2.1" fill="${eyeCol}"/>
      <circle cx="55.8" cy="43.5" r="2.1" fill="${eyeCol}"/>
      <circle cx="40.2" cy="43.5" r="1.0" fill="#090b10"/>
      <circle cx="55.8" cy="43.5" r="1.0" fill="#090b10"/>
      <circle cx="41" cy="42.7" r="0.8" fill="#fff"/>
      <circle cx="56.6" cy="42.7" r="0.8" fill="#fff"/>
    </g>
    ${brows}
    ${mouth}
    ${hairFront(hairStyle, hair, clubCol)}
    ${glassesMarkup(glasses)}
    ${headsetMarkup(headset, clubCol)}
    <rect x="0.75" y="0.75" width="94.5" height="94.5" fill="none" stroke="${rim}" stroke-opacity=".24" stroke-width="1.5"/>
  </svg>`;

  const url = toDataUrl(svg);
  cacheSet(avatarCache, key, url, AVATAR_CACHE_MAX);
  return url;
}

export function avatarMarkup(id, color, size = 40) {
  return `<span class="sprite av" style="width:${size}px;height:${size}px"><img class="av-img" src="${avatarURL(id, color)}" alt=""></span>`;
}
