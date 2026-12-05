// Manager strategy definitions, labels, comp synergy scoring, conditional rule templates, and AI defaults.
// Mirrors sim/strategy.ts so UI numbers always match the simulation engine 1:1.
import { CHAMPS } from './data.js';

export const DOCTRINES = {
  hold_the_pit: {
    id: 'hold_the_pit',
    name: 'Pit Fortress',
    short: 'Fortress',
    preset: 'hold_the_pit',
    beats: 'hunt',
    losesTo: 'starve',
    summary: 'Group & fortify Centre. Crushes divers, vulnerable to cross-map split.',
    buffs: '−7% dmg taken · +18% cap speed · −4% move speed',
    likes: ['Tank', 'Fighter', 'Enchanter'],
  },
  hunt: {
    id: 'hunt',
    name: 'Skirmish Hunt',
    short: 'Hunt',
    preset: 'hunt',
    beats: 'starve',
    losesTo: 'hold_the_pit',
    summary: 'Fast roaming picks. Punishes split maps, gets peeled by Pit Fortress.',
    buffs: '+9% dmg · +8% move speed · +6% dmg taken',
    likes: ['Assassin', 'Fighter', 'Mage'],
  },
  starve: {
    id: 'starve',
    name: 'Map Starve',
    short: 'Starve',
    preset: 'starve',
    beats: 'hold_the_pit',
    losesTo: 'hunt',
    summary: '2-1-2 cross-map macro. Out-rotates Fortress, vulnerable to Hunt picks.',
    buffs: '+35% cap speed · +10% move speed · −6% dmg',
    likes: ['Fighter', 'Assassin', 'Marksman'],
  },
  siege: {
    id: 'siege',
    name: 'Siege & Scale',
    short: 'Siege',
    preset: 'hold_the_pit',
    beats: null,
    losesTo: null,
    summary: 'Neutral matchup, huge comp-fit ceiling. Protects backline & cycles ults.',
    buffs: '+20% CD recovery · −10% carry/mid dmg taken · −10% cap',
    likes: ['Mage', 'Marksman', 'Enchanter'],
  },
};
export const DOCTRINE_IDS = ['hold_the_pit', 'hunt', 'starve', 'siege'];

export const SHOUTS = {
  all_in_pit: {
    id: 'all_in_pit',
    name: 'All-In Pit',
    dur: 20,
    cd: 40,
    effect: '5-man Centre · +20% dmg · +45% cap · cap through contest',
    tradeoff: '+12% dmg taken · no carry peel',
  },
  dive_carry: {
    id: 'dive_carry',
    name: 'Dive Focus',
    dur: 20,
    cd: 40,
    effect: 'Hard-focus target (×2.0) · +25% dmg vs target · +15% MS',
    tradeoff: '+10% dmg taken · −25% cap speed',
  },
  split_bleed: {
    id: 'split_bleed',
    name: 'Split & Bleed',
    dur: 20,
    cd: 40,
    effect: '2-1-2 map split · +60% cap speed · +18% MS',
    tradeoff: '−12% dmg in fights',
  },
  fortify_peel: {
    id: 'fortify_peel',
    name: 'Fortify & Peel',
    dur: 20,
    cd: 40,
    effect: 'Full carry peel · −20% dmg taken · +25% CD recovery',
    tradeoff: '−10% dmg · −10% MS',
  },
};
export const SHOUT_IDS = ['all_in_pit', 'dive_carry', 'split_bleed', 'fortify_peel'];
export const SHOUT_COOLDOWN_S = 40;
export const SHOUT_MAX_USES = 4;

export const ROLE_DUTIES = [
  ['auto', 'Auto'],
  ['north', 'North'],
  ['centre', 'Centre'],
  ['south', 'South'],
  ['roam', 'Roam'],
];

/** Mirrors sim/strategy.ts DOCTRINE_CLASS_FIT exactly. */
const CLASS_FIT = {
  hold_the_pit: { Tank: 28, Fighter: 22, Enchanter: 16, Mage: 10, Marksman: 10, Assassin: 4 },
  hunt: { Assassin: 28, Fighter: 24, Mage: 12, Marksman: 10, Tank: 6, Enchanter: 4 },
  starve: { Fighter: 26, Assassin: 22, Marksman: 20, Mage: 12, Tank: 8, Enchanter: 6 },
  siege: { Mage: 26, Marksman: 26, Enchanter: 24, Tank: 10, Fighter: 6, Assassin: 4 },
};

/** 0–100 comp fit score for champion picks under a doctrine. */
export function compFit(picks, doctrine) {
  const w = CLASS_FIT[doctrine];
  if (!w || !picks?.length) return 70;
  let sum = 0, n = 0;
  for (const id of picks) {
    if (!id) continue;
    const cls = CHAMPS[id]?.cls;
    sum += (cls && w[cls]) ?? 14;
    n++;
  }
  if (!n) return 70;
  return Math.max(0, Math.min(100, Math.round((sum / n) * 5)));
}

export function doctrineOfPlan(plan) {
  if (!plan) return 'hold_the_pit';
  if (plan.doctrine && DOCTRINES[plan.doctrine]) return plan.doctrine;
  if (plan.preset === 'hunt') return 'hunt';
  if (plan.preset === 'starve') return 'starve';
  if (plan.posture === 'defensive' && plan.preset === 'hold_the_pit') return 'siege';
  return 'hold_the_pit';
}

export function counterState(mine, theirs) {
  if (DOCTRINES[mine]?.beats === theirs) return 'counter';
  if (DOCTRINES[theirs]?.beats === mine) return 'countered';
  return 'neutral';
}

/** Curated conditional auto-pivot rules players can toggle in their blueprint (max 3). */
export const RULE_TEMPLATES = [
  {
    id: 'behind_hunt',
    label: 'Behind 4+ → Skirmish Hunt (Aggressive)',
    when: { on: 'behind', x: 4 },
    then: { doctrine: 'hunt', aggression: 1 },
  },
  {
    id: 'behind_starve',
    label: 'Behind 4+ → Map Starve (Trade points)',
    when: { on: 'behind', x: 4 },
    then: { doctrine: 'starve', aggression: 0 },
  },
  {
    id: 'ahead_fortress',
    label: 'Ahead 4+ → Pit Fortress (Defensive + Peel)',
    when: { on: 'ahead', x: 4 },
    then: { doctrine: 'hold_the_pit', aggression: -1, protect_the_carry: true },
  },
  {
    id: 'ahead_siege',
    label: 'Ahead 4+ → Siege & Scale (Hold R)',
    when: { on: 'ahead', x: 4 },
    then: { doctrine: 'siege', aggression: -1, protect_the_carry: true, combo_style: 'hold_R' },
  },
  {
    id: 'enemy_maj_hunt',
    label: 'Enemy holds 2+ points → Hunt (Aggressive)',
    when: { on: 'enemy_majority' },
    then: { doctrine: 'hunt', aggression: 1 },
  },
  {
    id: 'late_pit',
    label: 'After 2:00 → Pit Fortress (Lock Centre)',
    when: { on: 'after_t', t: 120 },
    then: { doctrine: 'hold_the_pit', aggression: 0, protect_the_carry: true },
  },
  {
    id: 'late_close_carry',
    label: 'Close game after 2:00 → Focus Carry + Hold R',
    when: { on: 'close_late', t: 120, x: 3 },
    then: { focus: 'adc', combo_style: 'hold_R', protect_the_carry: true },
  },
  {
    id: 'early_to_starve',
    label: 'After 1:30 → Map Starve (Out-rotate)',
    when: { on: 'after_t', t: 90 },
    then: { doctrine: 'starve', aggression: 0 },
  },
];

export const RULE_BY_ID = Object.fromEntries(RULE_TEMPLATES.map(r => [r.id, r]));

/** Default conditional rules for an AI team based on its plan doctrine. */
export function defaultAiRules(doctrine) {
  if (doctrine === 'hunt') return [RULE_BY_ID.ahead_fortress, RULE_BY_ID.late_close_carry];
  if (doctrine === 'starve') return [RULE_BY_ID.behind_hunt, RULE_BY_ID.late_pit];
  if (doctrine === 'siege') return [RULE_BY_ID.enemy_maj_hunt, RULE_BY_ID.late_close_carry];
  return [RULE_BY_ID.behind_hunt, RULE_BY_ID.ahead_fortress];
}
