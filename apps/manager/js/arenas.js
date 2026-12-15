// Permanent 5-Arena Map Pool rolled fresh before every map (equal 20% odds each).
// Pure data & synergy helpers shared by Card Select, Draft, Match Reveal, Calendar, and Watch.

export const ARENAS = {
  sanctum: {
    id: 'sanctum',
    name: 'The Sanctum',
    shortRule: 'Standard Rules',
    rule: 'Classic Lanebound Arena — no environmental modifiers.',
    hint: 'Balanced drafts and standard macro tempo apply.',
    accent: '#94a3b8',
    bg: '/arena-sandbox/terrain/layoutB-terrain-hd.png',
    bgFilter: 'brightness(0.42) saturate(0.55) contrast(1.08)',
    synergyTags: [],
    synergyClasses: [],
    synergyCards: [],
  },
  mire: {
    id: 'mire',
    name: 'The Mire',
    shortRule: '−20% Move Speed',
    rule: 'Heavy sunken ground reduces movement speed by 20% for all champions.',
    hint: 'Long-range artillery, dashes, and move-speed cards gain priority.',
    accent: '#2dd4bf',
    bg: '/arena-sandbox/terrain/layoutB-terrain-hd.png',
    bgFilter: 'brightness(0.38) saturate(0.85) hue-rotate(135deg) contrast(1.08)',
    synergyTags: ['early', 'objective'],
    synergyClasses: ['Marksman', 'Mage'],
    synergyCards: ['clear-speed', 'first-claim', 'tempo', 'closing-argument', 'phantom-ambush'],
  },
  overclock: {
    id: 'overclock',
    name: 'Overclock',
    shortRule: '−50% Cooldowns',
    rule: 'Arcane conduits halve all Q, W, and R ability cooldowns for every champion.',
    hint: 'Spell-heavy Mages, Enchanter shields, and CC chains surge.',
    accent: '#38bdf8',
    bg: '/arena-sandbox/terrain/layoutB-terrain-hd.png',
    bgFilter: 'brightness(0.38) saturate(1.1) hue-rotate(190deg) contrast(1.12)',
    synergyTags: ['fight', 'scale'],
    synergyClasses: ['Mage', 'Enchanter', 'Assassin'],
    synergyCards: ['urf-overdrive', 'echo-chamber', 'triple-threat', 'peel', 'never-say-die', 'domino-effect'],
  },
  kings_pit: {
    id: 'kings_pit',
    name: "King's Pit",
    shortRule: 'Center Pit = 2 pts',
    rule: 'Holding the Center Pit awards 2 points per majority tick instead of 1 (side points stay 1).',
    hint: 'Frontline Tanks, zone-control Ults, and pit-defense cards dominate.',
    accent: '#d4af37',
    bg: '/arenas/kings_pit.jpg',
    bgFilter: 'brightness(0.58) saturate(0.88) contrast(1.05)',
    synergyTags: ['objective'],
    synergyClasses: ['Tank', 'Fighter'],
    synergyCards: ['pit-sitter', 'closing-time', 'flip-the-pit', 'hold-the-line', 'call-it', 'dead-heat', 'first-claim'],
  },
  ascension: {
    id: 'ascension',
    name: 'Ascension',
    shortRule: '2× XP Gain',
    rule: 'All XP gain is doubled — champions unlock Level 5 Ultimates roughly twice as fast.',
    hint: 'High-impact Ultimate comps, scaling carries, and late-game cards spike early.',
    accent: '#f59e0b',
    bg: '/arena-sandbox/terrain/layoutB-terrain-hd.png',
    bgFilter: 'brightness(0.45) saturate(0.95) sepia(0.35) contrast(1.08)',
    synergyTags: ['scale', 'fight'],
    synergyClasses: ['Mage', 'Marksman', 'Fighter'],
    synergyCards: ['late-bloom', 'highest-rung', 'soulstealer', 'crown-the-monarch', 'glass-cannon', 'duelists-wager'],
  },
};

export const ARENA_IDS = Object.keys(ARENAS);

/** Safe lookup (defaults to The Sanctum). */
export const arenaOf = id => ARENAS[id] ?? ARENAS.sanctum;

/** Roll one of the 5 arenas at equal 20% odds (fresh per map, repeats allowed). */
export function rollArena(rng = Math.random) {
  return ARENA_IDS[Math.floor(rng() * ARENA_IDS.length)] ?? 'sanctum';
}

/** True when a Tactic Card has direct tactical synergy with the rolled arena. */
export function cardArenaFit(cardDefOrSpec, arenaId) {
  const a = ARENAS[arenaId];
  if (!a || arenaId === 'sanctum' || !cardDefOrSpec) return false;
  const id = cardDefOrSpec.id;
  if (id && a.synergyCards.includes(id)) return true;
  const effects = cardDefOrSpec.effects ?? [];
  if (arenaId === 'mire' && effects.some(e => e.stat === 'ms' || e.stat === 'cap')) return true;
  if (arenaId === 'overclock' && effects.some(e => e.stat === 'cd' || e.stat === 'echo_cast')) return true;
  if (arenaId === 'kings_pit' && effects.some(e => e.stat === 'pit_storm' || e.stat === 'shred_zone' || e.stat === 'hold_fortress' || e.atPit)) return true;
  if (arenaId === 'ascension' && effects.some(e => e.stat === 'xp')) return true;
  return false;
}

/** Compute per-arena champion win-rate delta from world game history (returns { gp, wr, delta } or null). */
export function champArenaStats(W, champId, arenaId) {
  if (!W?.games?.length || !champId) return null;
  let allGp = 0, allW = 0, arGp = 0, arW = 0;
  for (const g of W.games) {
    if (!g.picks) continue;
    for (let sd = 0; sd < 2; sd++) {
      if (!g.picks[sd]?.includes(champId)) continue;
      const won = (sd === 0 ? g.blue : g.red) === g.winner ? 1 : 0;
      allGp++; allW += won;
      if ((g.arena ?? 'sanctum') === arenaId) { arGp++; arW += won; }
    }
  }
  const overallWr = allGp ? allW / allGp : null;
  const arenaWr = arGp >= 3 ? arW / arGp : null;
  return {
    allGp,
    overallWr,
    arGp,
    arenaWr,
    delta: overallWr != null && arenaWr != null ? arenaWr - overallWr : null,
  };
}
