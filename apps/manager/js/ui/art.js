// Procedural Esports Team Crests & Stylized Illustrated Player Portraits (pure crisp SVG, cached).
// Zero external asset dependencies; deterministic by club/player id; updates jersey/accent live on transfers.

const crestCache = new Map();
const avatarCache = new Map();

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
  if (crestCache.has(key)) return crestCache.get(key);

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
  crestCache.set(key, url);
  return url;
}

export function crestMarkup(t, size = 24) {
  if (!t) return `<span class="crest" style="width:${size}px;height:${size}px;display:inline-block"></span>`;
  const showTag = size >= 24;
  const h = Math.round(size * 1.09);
  return `<img class="crest" src="${crestURL(t, showTag)}" width="${size}" height="${h}" alt="${escXml(t.tag ?? t.name ?? '')}">`;
}

// ============================================================================
// 2. STYLIZED ILLUSTRATED ESPORTS PLAYER PORTRAITS
// ============================================================================

const SKINS = [
  { base: '#f7d7be', shade: '#deb08e', hi: '#fde9d9' },
  { base: '#f0c7a4', shade: '#d49d74', hi: '#fae0c8' },
  { base: '#e4b38b', shade: '#c2885c', hi: '#f2c9a6' },
  { base: '#d1996e', shade: '#aa7046', hi: '#e3b28c' },
  { base: '#b57b52', shade: '#8d5834', hi: '#ca936c' },
  { base: '#8d593a', shade: '#683d24', hi: '#a46f4e' },
  { base: '#653d28', shade: '#462717', hi: '#7b4f38' },
];

// Weighted toward realistic esports pro hair colors, with occasional stylish dye.
const HAIRS = [
  { base: '#181920', shade: '#0d0e13', hi: '#343846' },
  { base: '#1c1d24', shade: '#0f1016', hi: '#383c4c' },
  { base: '#2b2019', shade: '#18110c', hi: '#4c392d' },
  { base: '#3d2a1d', shade: '#24170f', hi: '#644632' },
  { base: '#573b26', shade: '#362315', hi: '#7e593d' },
  { base: '#785334', shade: '#51361f', hi: '#9e734e' },
  { base: '#b58e52', shade: '#876532', hi: '#d9b87a' },
  { base: '#8b3a2b', shade: '#5e2318', hi: '#b55644' },
  { base: '#c4cad6', shade: '#8e96a8', hi: '#e6ebf5' }, // platinum/silver pro dye
  { base: '#2c3d63', shade: '#19243d', hi: '#4d6aa8' }, // muted navy dye
];

const EYE_COLORS = ['#1c1917', '#29201b', '#3f2c1f', '#3d5a80', '#2f6f5e', '#7c5329'];

const JAW_SHAPES = [
  'M30 43 C30 28 36 22 48 22 C60 22 66 28 66 43 C66 56 59 64 48 66 C37 64 30 56 30 43 Z', // balanced athletic
  'M31 42 C31 28 37 22 48 22 C59 22 65 28 65 42 C64 55 56 64 48 67 C40 64 32 55 31 42 Z', // sharp V-jaw
  'M29 43 C29 28 36 22 48 22 C60 22 67 28 67 43 L65 56 C61 63 55 66 48 66 C41 66 35 63 31 56 Z', // strong square
  'M30 44 C30 29 37 23 48 23 C59 23 66 29 66 44 C66 56 58 65 48 65 C38 65 30 56 30 44 Z', // youthful oval
];

function hairBack(style, h) {
  if (style === 5 || style === 9) {
    return `<path d="M26 37 C24 51 27 62 32 65 H64 C69 62 72 51 70 37 C68 20 59 14 48 14 C37 14 28 20 26 37 Z" fill="${h.shade}"/>`;
  }
  if (style === 12) {
    return `<circle cx="48" cy="12" r="8" fill="${h.shade}"/><circle cx="46" cy="10" r="3" fill="${h.hi}" opacity=".45"/>`;
  }
  return '';
}

function hairFront(style, h, jerseyColor) {
  switch (style) {
    case 0: // Two-block Korean curtain bangs
      return `<path d="M27 40 C26 22 35 14 48 14 C61 14 70 22 69 40 C66 31 62 27 57 26 C55 31 51 34 48 34 C45 34 41 31 39 26 C34 27 30 31 27 40 Z" fill="${h.base}"/>
        <path d="M35 20 C41 17 55 17 61 20 C56 23 40 23 35 20 Z" fill="${h.hi}" opacity=".42"/>`;
    case 1: // Side-parted comma bangs (classic pro look)
      return `<path d="M28 41 C26 22 35 13 49 13 C62 13 70 22 68 41 C65 31 60 27 54 27 C50 32 45 35 38 35 C42 30 44 27 43 24 C36 26 31 31 28 41 Z" fill="${h.base}"/>
        <path d="M44 17 C53 16 61 20 64 27 C57 22 50 20 44 17 Z" fill="${h.hi}" opacity=".45"/>`;
    case 2: // Textured messy fringe
      return `<path d="M27 39 C26 21 35 13 48 13 C61 13 70 21 69 39 L64 31 L60 35 L55 29 L49 35 L43 29 L37 35 L33 30 Z" fill="${h.base}"/>
        <path d="M36 18 L47 22 L58 18 L50 15 Z" fill="${h.hi}" opacity=".4"/>`;
    case 3: // Swept-back undercut
      return `<path d="M29 37 C28 22 35 12 49 12 C62 12 68 21 67 37 L64 28 C58 22 39 22 32 28 Z" fill="${h.base}"/>
        <path d="M34 20 C42 15 55 15 62 20 C54 19 42 19 34 20 Z" fill="${h.hi}" opacity=".5"/>`;
    case 4: // High-fade spiky crop
      return `<path d="M29 36 L29 24 L34 15 L40 19 L46 11 L52 18 L58 13 L63 20 L67 24 L67 36 L63 27 C55 24 41 24 33 27 Z" fill="${h.base}"/>
        <path d="M40 19 L46 13 L52 19 Z" fill="${h.hi}" opacity=".45"/>`;
    case 5: // Middle-parted medium flow
      return `<path d="M27 45 C25 23 35 14 48 14 C61 14 71 23 69 45 C65 36 62 29 55 26 C53 32 51 35 48 31 C45 35 43 32 41 26 C34 29 31 36 27 45 Z" fill="${h.base}"/>
        <path d="M36 20 C42 17 47 19 48 22 C49 19 54 17 60 20" fill="none" stroke="${h.hi}" stroke-width="2" opacity=".45"/>`;
    case 6: // Tousled wavy/curly top
      return `<path d="M28 38 C25 32 26 22 33 17 C36 12 45 11 49 14 C55 11 63 14 65 20 C71 24 70 33 67 38 C64 31 59 27 54 29 C50 26 45 26 41 29 C36 27 31 31 28 38 Z" fill="${h.base}"/>
        <circle cx="42" cy="19" r="3" fill="${h.hi}" opacity=".32"/><circle cx="54" cy="20" r="3" fill="${h.hi}" opacity=".32"/>`;
    case 7: // Clean buzz / crew cut
      return `<path d="M30 37 C30 23 37 16 48 16 C59 16 66 23 66 37 L64 31 C58 25 38 25 32 31 Z" fill="${h.base}"/>
        <path d="M37 20 C43 18 53 18 59 20" fill="none" stroke="${h.hi}" stroke-width="2" opacity=".35"/>`;
    case 8: // Sharp side-part slick
      return `<path d="M29 38 C28 21 36 14 49 14 C62 14 68 22 67 38 L64 29 C58 24 44 23 36 27 L33 23 L31 31 Z" fill="${h.base}"/>
        <path d="M38 18 C47 16 58 18 63 24" fill="none" stroke="${h.hi}" stroke-width="2.4" opacity=".45"/>`;
    case 9: // Layered wolf-cut
      return `<path d="M26 46 C25 22 35 13 48 13 C61 13 71 22 70 46 L65 36 L60 32 L54 36 L48 30 L42 36 L36 32 L31 36 Z" fill="${h.base}"/>
        <path d="M36 18 C43 16 53 16 60 18" fill="none" stroke="${h.hi}" stroke-width="2" opacity=".4"/>`;
    case 10: // Side-swept with subtle streak
      return `<path d="M28 40 C27 21 36 13 48 13 C61 13 69 21 68 40 L63 29 C55 26 43 32 34 34 L31 30 Z" fill="${h.base}"/>
        <path d="M40 24 C47 22 54 24 60 28 C53 29 45 31 38 32 Z" fill="${h.hi}" opacity=".65"/>`;
    case 11: // Textured quiff
      return `<path d="M29 37 C28 24 32 13 45 11 C57 10 67 16 67 37 L63 27 C55 22 40 23 33 29 Z" fill="${h.base}"/>
        <path d="M38 16 C46 13 56 14 61 19 C54 18 45 18 38 16 Z" fill="${h.hi}" opacity=".48"/>`;
    case 12: // Top knot / undercut
      return `<path d="M30 36 C30 23 37 16 48 16 C59 16 66 23 66 36 L63 27 C56 23 40 23 33 27 Z" fill="${h.base}"/>`;
    default: // Esports club snapback cap
      return `<path d="M29 38 C29 29 32 25 35 25 H61 C64 25 67 29 67 38 L64 31 H32 Z" fill="${h.base}"/>
        <path d="M26 27 C27 16 36 11 48 11 C60 11 69 16 70 27 Z" fill="${jerseyColor}"/>
        <path d="M24 27 C34 23 62 23 72 27 L70 30 C60 27 36 27 26 30 Z" fill="${mixHex(jerseyColor, '#070a12', 0.42)}"/>
        <rect x="44" y="16" width="8" height="6" rx="1" fill="#ffffff" opacity=".82"/>`;
  }
}

function jerseyMarkup(style, color) {
  const dark = mixHex(color, '#070a12', 0.46);
  const light = mixHex(color, '#ffffff', 0.34);
  const base = `<path d="M10 96 C12 78 21 71 36 69 L48 76 L60 69 C75 71 84 78 86 96 Z" fill="${color}"/>`;
  const shade = `<path d="M48 76 L60 69 C75 71 84 78 86 96 H48 Z" fill="${dark}" opacity=".26"/>`;
  let trim = '';
  if (style === 0) {
    // V-neck esports collar + shoulder panels
    trim = `<path d="M10 96 C12 80 19 73 30 71 L24 96 Z M86 96 C84 80 77 73 66 71 L72 96 Z" fill="${dark}" opacity=".55"/>
      <path d="M35 69 L48 80 L61 69" fill="none" stroke="${light}" stroke-width="2.4" stroke-linejoin="round"/>`;
  } else if (style === 1) {
    // Pro zip collar + crisp diagonal chest stripe
    trim = `<polygon points="18,96 40,74 50,78 32,96" fill="${light}" opacity=".25"/>
      <path d="M36 69 L48 77 L60 69" fill="none" stroke="#f8fafc" stroke-width="2" opacity=".8"/>
      <line x1="48" y1="77" x2="48" y2="87" stroke="${dark}" stroke-width="2"/>`;
  } else if (style === 2) {
    // Raglan dark sleeves + bright chest chevron
    trim = `<path d="M10 96 C12 79 20 72 34 70 L28 96 Z M86 96 C84 79 76 72 62 70 L68 96 Z" fill="#141824" opacity=".68"/>
      <polyline points="30,85 48,91 66,85" fill="none" stroke="${light}" stroke-width="2.4" opacity=".65"/>`;
  } else {
    // Collar band + double racing stripes
    trim = `<rect x="26" y="72" width="4" height="24" fill="${light}" opacity=".28"/>
      <rect x="66" y="72" width="4" height="24" fill="${light}" opacity=".28"/>
      <path d="M36 69 C40 76 56 76 60 69" fill="none" stroke="${light}" stroke-width="2.6"/>`;
  }
  const badge = `<polygon points="60,81 64,83 63,87 60,89 57,87 56,83" fill="#ffffff" opacity=".78"/>`;
  return base + shade + trim + badge;
}

function glassesMarkup(kind) {
  if (kind === 1) {
    // Thin round wire-frames
    return `<g fill="#38bdf8" fill-opacity=".10" stroke="#cbd5e1" stroke-width="1.5">
      <circle cx="40" cy="43" r="6.2"/><circle cx="56" cy="43" r="6.2"/>
      <path d="M46.2 43 H49.8 M33.8 42.5 L30 41 M62.2 42.5 L66 41" fill="none"/>
    </g>`;
  }
  if (kind === 2) {
    // Matte-black rectangular esports frames
    return `<g fill="#93c5fd" fill-opacity=".10" stroke="#181b24" stroke-width="2">
      <rect x="33.5" y="38.5" width="12.5" height="8.5" rx="2"/><rect x="50" y="38.5" width="12.5" height="8.5" rx="2"/>
      <path d="M46 42 H50 M33.5 41.5 L30 40.5 M62.5 41.5 L66 40.5" fill="none"/>
    </g>`;
  }
  if (kind === 3) {
    // Half-rim sharp frames
    return `<g fill="#e0f2fe" fill-opacity=".08" stroke="#334155" stroke-width="1.8">
      <path d="M33.5 40 H46 V45.5 C46 47 44 47.5 39.8 47.5 C35.5 47.5 33.5 47 33.5 45.5 Z"/>
      <path d="M50 40 H62.5 V45.5 C62.5 47 60.5 47.5 56.2 47.5 C52 47.5 50 47 50 45.5 Z"/>
      <path d="M46 41.5 H50" fill="none"/>
    </g>`;
  }
  return '';
}

function headsetMarkup(mode, color) {
  const glow = mixHex(color, '#ffffff', 0.25);
  if (mode === 1) {
    // Full over-ear pro headset with club-colored LED accent + boom mic
    return `<g>
      <path d="M24 44 C22 20 33 10 48 10 C63 10 74 20 72 44" fill="none" stroke="#181c26" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M27 36 C27 19 36 12 48 12 C60 12 69 19 69 36" fill="none" stroke="#334155" stroke-width="1.4" opacity=".7"/>
      <rect x="21" y="36" width="8" height="17" rx="3.5" fill="#181c26" stroke="#334155" stroke-width="1.2"/>
      <rect x="67" y="36" width="8" height="17" rx="3.5" fill="#181c26" stroke="#334155" stroke-width="1.2"/>
      <rect x="22.8" y="40" width="2.2" height="9" rx="1" fill="${glow}"/>
      <rect x="71" y="40" width="2.2" height="9" rx="1" fill="${glow}"/>
      <path d="M26 51 C28 58 35 60 43 59" fill="none" stroke="#1e2433" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="44" cy="59" rx="2.6" ry="1.7" fill="#0f131d" stroke="#475569" stroke-width=".7"/>
    </g>`;
  }
  if (mode === 2) {
    // Resting around the neck (post-match / media day look)
    return `<g>
      <path d="M32 67 C34 75 62 75 64 67" fill="none" stroke="#181c26" stroke-width="3.5" stroke-linecap="round"/>
      <rect x="29" y="65" width="7" height="11" rx="3" transform="rotate(-14 32 70)" fill="#181c26" stroke="#334155" stroke-width="1"/>
      <rect x="60" y="65" width="7" height="11" rx="3" transform="rotate(14 63 70)" fill="#181c26" stroke="#334155" stroke-width="1"/>
      <circle cx="32.5" cy="70.5" r="1.4" fill="${glow}"/>
      <circle cx="63.5" cy="70.5" r="1.4" fill="${glow}"/>
    </g>`;
  }
  return '';
}

export function avatarURL(id, color = '#4DA3FF') {
  const clubCol = color || '#4DA3FF';
  const key = `${id}|${clubCol}`;
  if (avatarCache.has(key)) return avatarCache.get(key);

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
  // Cap players never wear over-ear headset on top of cap; otherwise ~46% on-head, ~24% around-neck, ~30% clean studio.
  const hsRoll = r();
  const headset = hairStyle === 13 ? (hsRoll < 0.4 ? 2 : 0) : (hsRoll < 0.46 ? 1 : hsRoll < 0.70 ? 2 : 0);
  const beardRoll = r();
  const stubble = beardRoll < 0.16 ? 1 : beardRoll < 0.24 ? 2 : 0;
  const stud = r() < 0.10;

  const bgTop = mixHex(clubCol, '#0c101a', 0.78);
  const bgBot = mixHex(clubCol, '#080b12', 0.88);
  const rimGlow = mixHex(clubCol, '#ffffff', 0.22);

  // Eyebrows
  const browStroke = mixHex(hair.base, '#111116', 0.25);
  const brows = browStyle === 0
    ? `<path d="M35 37.5 L44 38.8 M61 37.5 L52 38.8" stroke="${browStroke}" stroke-width="2.1" stroke-linecap="round"/>` // focused
    : browStyle === 1
      ? `<path d="M35 38 Q39.5 35.8 44 38 M52 38 Q56.5 35.8 61 38" fill="none" stroke="${browStroke}" stroke-width="1.9" stroke-linecap="round"/>` // calm
      : browStyle === 2
        ? `<path d="M35 38.2 H44 M52 38.2 H61" stroke="${browStroke}" stroke-width="2.4" stroke-linecap="round"/>` // thick serious
        : `<path d="M35 38.5 Q39.5 36.5 44 38 M52 37.5 Q56.5 35.2 61 37" fill="none" stroke="${browStroke}" stroke-width="1.9" stroke-linecap="round"/>`; // confident

  // Mouth
  const mouthCol = mixHex(skin.shade, '#6b3228', 0.55);
  const mouth = mouthStyle === 0
    ? `<path d="M43 56 Q48 58 53 56" fill="none" stroke="${mouthCol}" stroke-width="1.7" stroke-linecap="round"/>` // calm slight smile
    : mouthStyle === 1
      ? `<path d="M43 56.5 Q49 58 54 54.8" fill="none" stroke="${mouthCol}" stroke-width="1.7" stroke-linecap="round"/>` // confident smirk
      : mouthStyle === 2
        ? `<path d="M44 56.5 H52" stroke="${mouthCol}" stroke-width="1.8" stroke-linecap="round"/>` // stoic focused
        : `<path d="M42.5 55.8 Q48 59.5 53.5 55.8" fill="none" stroke="${mouthCol}" stroke-width="1.7" stroke-linecap="round"/>`; // warm smile

  // Subtle stubble / neat beard
  const facialHair = stubble === 1
    ? `<path d="M34 51 C35 60 41 65 48 66 C55 65 61 60 62 51 C60 57 55 61 48 61 C41 61 36 57 34 51 Z" fill="${hair.shade}" opacity=".20"/>`
    : stubble === 2
      ? `<path d="M41 59 C43 64 53 64 55 59 C52 61 44 61 41 59 Z" fill="${hair.shade}" opacity=".35"/>`
      : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${bgTop}"/>
        <stop offset="100%" stop-color="${bgBot}"/>
      </linearGradient>
      <radialGradient id="halo" cx="50%" cy="42%" r="52%">
        <stop offset="0%" stop-color="${rimGlow}" stop-opacity=".30"/>
        <stop offset="100%" stop-color="${rimGlow}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="face"><path d="${jaw}"/></clipPath>
    </defs>
    <rect width="96" height="96" fill="url(#bg)"/>
    <rect width="96" height="96" fill="url(#halo)"/>
    ${hairBack(hairStyle, hair)}
    ${jerseyMarkup(jerseyStyle, clubCol)}
    <rect x="41" y="59" width="14" height="15" rx="5" fill="${skin.base}"/>
    <path d="M41 61 C44 66 52 66 55 61 V66 C51 69 45 69 41 66 Z" fill="${skin.shade}" opacity=".65"/>
    <ellipse cx="30" cy="45" rx="3.4" ry="5.2" fill="${skin.shade}"/>
    <ellipse cx="66" cy="45" rx="3.4" ry="5.2" fill="${skin.shade}"/>
    ${stud ? '<circle cx="29.5" cy="49.5" r="1.3" fill="#e2e8f0"/>' : ''}
    <path d="${jaw}" fill="${skin.base}"/>
    <g clip-path="url(#face)">
      <path d="M54 22 H70 V68 H48 C56 62 60 52 60 40 C60 31 58 25 54 22 Z" fill="${skin.shade}" opacity=".32"/>
      <ellipse cx="42" cy="34" rx="8" ry="5" fill="${skin.hi}" opacity=".25"/>
      ${facialHair}
    </g>
    <path d="M48 44 L46.8 50.5 L49.6 51.2" fill="none" stroke="${skin.shade}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <g>
      <ellipse cx="40" cy="43.2" rx="3.6" ry="2.2" fill="#f8fafc"/>
      <ellipse cx="56" cy="43.2" rx="3.6" ry="2.2" fill="#f8fafc"/>
      <circle cx="40.3" cy="43.2" r="2.1" fill="${eyeCol}"/>
      <circle cx="56.3" cy="43.2" r="2.1" fill="${eyeCol}"/>
      <circle cx="40.3" cy="43.2" r="1.0" fill="#090b10"/>
      <circle cx="56.3" cy="43.2" r="1.0" fill="#090b10"/>
      <circle cx="41.1" cy="42.4" r="0.65" fill="#fff"/>
      <circle cx="57.1" cy="42.4" r="0.65" fill="#fff"/>
      <path d="M36 42 Q40 40.2 44 42 M52 42 Q56 40.2 60 42" fill="none" stroke="#18181f" stroke-width="1.3" stroke-linecap="round"/>
    </g>
    ${brows}
    ${mouth}
    ${hairFront(hairStyle, hair, clubCol)}
    ${glassesMarkup(glasses)}
    ${headsetMarkup(headset, clubCol)}
    <rect x="0.75" y="0.75" width="94.5" height="94.5" fill="none" stroke="${rimGlow}" stroke-opacity=".22" stroke-width="1.5"/>
  </svg>`;

  const url = toDataUrl(svg);
  avatarCache.set(key, url);
  return url;
}

export function avatarMarkup(id, color, size = 40) {
  return `<span class="sprite av" style="width:${size}px;height:${size}px"><img class="av-img" src="${avatarURL(id, color)}" alt=""></span>`;
}
