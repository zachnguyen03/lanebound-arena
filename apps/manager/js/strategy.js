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
    buffs: '−3% dmg taken · +10% cap speed · −2% move speed',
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
    buffs: '+4% dmg · +5% move speed · +3% dmg taken',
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
    buffs: '+35% cap speed · +10% move speed',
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
    buffs: '+12% CD recovery · −5% carry/mid dmg taken · −5% cap · −2% move speed',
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
    effect: '5-man Centre · Engage/Tight · +10% dmg · +25% cap · cap through contest',
    tradeoff: '+10% dmg taken · no carry peel',
  },
  dive_carry: {
    id: 'dive_carry',
    name: 'Dive Focus',
    dur: 20,
    cd: 40,
    effect: 'Hard-focus target (×2.0) · +15% dmg vs target · +10% MS',
    tradeoff: '+8% dmg taken · −15% cap speed · no carry peel',
  },
  split_bleed: {
    id: 'split_bleed',
    name: 'Split & Bleed',
    dur: 20,
    cd: 40,
    effect: '2-1-2 map split · Kite/Wide · +30% cap speed · +12% MS',
    tradeoff: '−8% dmg in fights',
  },
  fortify_peel: {
    id: 'fortify_peel',
    name: 'Fortify & Peel',
    dur: 20,
    cd: 40,
    effect: 'Full carry peel · Counter-engage · −10% dmg taken · +15% CD recovery',
    tradeoff: '−5% dmg · −5% MS',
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

export const SPACING_OPTIONS = [
  ['tight', 'Tight'],
  ['balanced', 'Balanced'],
  ['wide', 'Wide'],
];

export const POSTURE_OPTIONS = [
  ['engage', 'Engage'],
  ['front_to_back', 'Front-to-Back'],
  ['kite_back', 'Kite Back'],
];

export const PATIENCE_OPTIONS = [
  ['instant', 'Instant'],
  ['wait_cc', 'Wait CC'],
  ['counter_engage', 'Counter-Engage'],
];

export const PEEL_OPTIONS = [
  ['none', 'None'],
  ['carry_only', 'Carry Only'],
  ['full', 'Full'],
];

export const CONVERGENCE_OPTIONS = [
  ['loose', 'Loose'],
  ['standard', 'Standard'],
  ['hard', 'Hard'],
];

export const SLOT_POSITION_OPTIONS = [
  ['auto', 'Auto'],
  ['frontline', 'Frontline'],
  ['flank_north', 'Flank North'],
  ['flank_south', 'Flank South'],
  ['backline_safe', 'Backline Safe'],
  ['backline_aggro', 'Backline Aggro'],
  ['bodyguard', 'Bodyguard'],
];

export const SLOT_TARGET_OPTIONS = [
  ['auto', 'Auto'],
  ['team_focus', 'Team Focus'],
  ['nearest_safe', 'Nearest Safe'],
  ['priority_slot', 'Priority Slot'],
  ['lowest_hp', 'Lowest HP'],
  ['cc_target', 'CC Target'],
  ['peel_carry', 'Peel Carry'],
];

export const SLOT_ULT_OPTIONS = [
  ['auto', 'Auto'],
  ['open_fight', 'Open Fight'],
  ['follow_cc', 'Follow CC'],
  ['sync_ally', 'Sync Ally'],
  ['stagger', 'Stagger'],
  ['peel_save', 'Peel Save'],
  ['execute', 'Execute'],
];

const BLUEPRINT_SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];

function slotOrder(position, target, ult, extra = {}) {
  return {
    map_duty: extra.map_duty ?? 'auto',
    position,
    bodyguard_slot: extra.bodyguard_slot ?? 'adc',
    target,
    priority_slot: extra.priority_slot ?? null,
    ult,
    sync_slot: extra.sync_slot ?? null,
  };
}

/** Mirrors sim/strategy.ts DOCTRINE_DEFAULT_BLUEPRINTS 1:1. */
export const DOCTRINE_DEFAULT_BLUEPRINTS = {
  hold_the_pit: {
    spacing: 'tight',
    posture: 'front_to_back',
    engage_patience: 'counter_engage',
    peel_priority: 'full',
    focus_convergence: 'standard',
    slots: {
      top: slotOrder('frontline', 'nearest_safe', 'open_fight'),
      jungle: slotOrder('frontline', 'cc_target', 'follow_cc'),
      mid: slotOrder('backline_safe', 'cc_target', 'follow_cc'),
      adc: slotOrder('backline_safe', 'nearest_safe', 'execute'),
      support: slotOrder('bodyguard', 'peel_carry', 'peel_save', { bodyguard_slot: 'adc' }),
    },
  },
  hunt: {
    spacing: 'balanced',
    posture: 'engage',
    engage_patience: 'instant',
    peel_priority: 'none',
    focus_convergence: 'hard',
    slots: {
      top: slotOrder('flank_north', 'priority_slot', 'open_fight', { priority_slot: 'adc' }),
      jungle: slotOrder('flank_south', 'priority_slot', 'sync_ally', { priority_slot: 'adc', sync_slot: 'top' }),
      mid: slotOrder('backline_aggro', 'team_focus', 'stagger'),
      adc: slotOrder('backline_aggro', 'lowest_hp', 'execute'),
      support: slotOrder('frontline', 'team_focus', 'open_fight'),
    },
  },
  siege: {
    spacing: 'wide',
    posture: 'kite_back',
    engage_patience: 'wait_cc',
    peel_priority: 'carry_only',
    focus_convergence: 'loose',
    slots: {
      top: slotOrder('frontline', 'peel_carry', 'peel_save'),
      jungle: slotOrder('bodyguard', 'peel_carry', 'peel_save', { bodyguard_slot: 'adc' }),
      mid: slotOrder('backline_safe', 'nearest_safe', 'stagger'),
      adc: slotOrder('backline_safe', 'nearest_safe', 'execute'),
      support: slotOrder('bodyguard', 'peel_carry', 'peel_save', { bodyguard_slot: 'adc' }),
    },
  },
  starve: {
    spacing: 'balanced',
    posture: 'front_to_back',
    engage_patience: 'wait_cc',
    peel_priority: 'carry_only',
    focus_convergence: 'standard',
    slots: {
      top: slotOrder('frontline', 'lowest_hp', 'auto'),
      jungle: slotOrder('flank_north', 'lowest_hp', 'execute'),
      mid: slotOrder('backline_safe', 'team_focus', 'execute'),
      adc: slotOrder('backline_safe', 'nearest_safe', 'auto'),
      support: slotOrder('bodyguard', 'peel_carry', 'peel_save', { bodyguard_slot: 'adc' }),
    },
  },
};

/** Resolve a plan's effective TeamfightBlueprint (doctrine defaults + plan.blueprint overrides + legacy plan.duties). */
export function resolvePlanBlueprint(plan) {
  const docId = doctrineOfPlan(plan);
  const base = DOCTRINE_DEFAULT_BLUEPRINTS[docId] ?? DOCTRINE_DEFAULT_BLUEPRINTS.hold_the_pit;
  const overrides = plan?.blueprint;
  const slots = {};
  for (const slot of BLUEPRINT_SLOTS) {
    const b = base.slots[slot];
    const o = overrides?.slots?.[slot];
    const legacyDuty = plan?.duties?.[slot];
    slots[slot] = {
      map_duty: o?.map_duty ?? legacyDuty ?? b.map_duty,
      position: o?.position ?? b.position,
      bodyguard_slot: o?.bodyguard_slot ?? b.bodyguard_slot,
      target: o?.target ?? b.target,
      priority_slot: o?.priority_slot !== undefined ? o.priority_slot : b.priority_slot,
      ult: o?.ult ?? b.ult,
      sync_slot: o?.sync_slot !== undefined ? o.sync_slot : b.sync_slot,
    };
  }
  return {
    spacing: overrides?.spacing ?? base.spacing,
    posture: overrides?.posture ?? base.posture,
    engage_patience: overrides?.engage_patience ?? base.engage_patience,
    peel_priority: overrides?.peel_priority ?? base.peel_priority,
    focus_convergence: overrides?.focus_convergence ?? base.focus_convergence,
    slots,
  };
}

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
  // Ahead of a Fortress that pivots to Hunt, Fortress is the answer; pivoting to Hunt ourselves would be countered.
  if (doctrine === 'starve') return [RULE_BY_ID.ahead_fortress, RULE_BY_ID.late_pit];
  if (doctrine === 'siege') return [RULE_BY_ID.enemy_maj_hunt, RULE_BY_ID.late_close_carry];
  return [RULE_BY_ID.behind_hunt, RULE_BY_ID.ahead_fortress];
}
