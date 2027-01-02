// Tactic Cards (CARD_PLAN.md, translated to points mode). Definitions, ownership from standing, loadout rules,
// AI loadouts, rules text. The sim runs them (sim/cards.ts, MatchConfig.cards); the fast engine uses CARD_STATS.
// Values are Common; rarity scales every numeric effect except score, and never scales Gamble cards (fixed rewards). Card text is always generated from the data.
import { CHAMPS, ATTRS, overall, roleLabel, ROLE_LABEL } from './data.js';
import { DOCTRINES } from './strategy.js';

export const RARITY = {
  common: { label: 'Common', mult: 1, pips: 1, cost: 0, rest: 1 },
  rare: { label: 'Rare', mult: 1.3, pips: 2, cost: 0, rest: 2 },
  epic: { label: 'Epic', mult: 1.6, pips: 3, cost: 1, rest: 3 },
  signature: { label: 'Signature', mult: 1, pips: 3, cost: 0, rest: 3 },
};
export const SIG_MAX_LV = 3;
export const SIG_MULT = [1, 1, 1.3, 1.6]; // Lv 1 = 1.0x, Lv 2 = 1.3x, Lv 3 = 1.6x
export const SIG_PRESTIGE = { 'convergence-crown': 4, 'finals-poise': 3, 'pillar-of-the-split': 2, 'crown-of-the-split': 1 };
export const sigLevel = (p, id = p?.sig) => (id ? Math.min(SIG_MAX_LV, Math.max(1, p?.sigLevels?.[id] ?? (p?.sig === id ? 1 : 0))) : 0);
export const SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];
export const LOADOUT = { size: 3, budget: 6, perPlayer: 2 };

// trigger / effects follow sim/cards.ts (CardTrigger, CardEffect). tags: plan fit for the AI (early, fight, objective, comeback, scale).
const T = (team, dur, more = {}) => ({ target: team, dur, ...more });
export const CARDS = {
  // Role cards (slot 1)
  'island-lord': { name: 'Island Lord', cost: 1, role: 'Top', tags: ['early', 'scale'], art: 'shield', sky: 'forest',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'nth_hit', n: 3, procKind: 'colossus_slam', v: 0.12, target: 'owner' }] },
  overclock: { name: 'Overclock', cost: 3, gamble: true, role: 'Top', tags: ['gamble'], art: 'shield', sky: 'ember',
    trigger: { on: 'cc_dealt', s: 3.5 }, effects: [{ stat: 'skill_amp', v: 0.5, target: 'owner' }, { stat: 'cd', v: 0.15, target: 'owner' }, { stat: 'taken', v: -0.08, target: 'owner' }] },
  'clear-speed': { name: 'Clear Speed', cost: 1, role: 'Jungle', tags: ['early', 'objective'], art: 'boot', sky: 'moss',
    trigger: { on: 'first_capture' }, effects: [{ stat: 'ms', v: 0.15, ...T('team', 45) }, { stat: 'cap', v: 0.7, ...T('team', 45) }, { stat: 'dmg', v: 0.05, ...T('team', 45) }] },
  'rivals-claim': { name: "Rival's Claim", cost: 3, gamble: true, role: 'Jungle', tags: ['gamble'], art: 'bounty', sky: 'olive',
    trigger: { on: 'rival_kill', role: 'jungle' }, effects: [{ stat: 'q_charge', v: 1, target: 'owner' }, { stat: 'w_reset_on_takedown', target: 'owner' }], fail: { on: 'rival_kills_holder', transfer: true, effects: [] } },
  'triple-threat': { name: 'Triple Threat', cost: 1, role: 'Mid', tags: ['fight'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'kills', n: 3 }, effects: [{ stat: 'dmg', v: 0.3, ...T('owner', 60) }, { stat: 'cd', v: 0.15, ...T('owner', 60) }] },
  'called-shot': { name: 'Called Shot', cost: 2, role: 'Mid', tags: ['objective', 'fight'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'majority' }, effects: [{ stat: 'called_shot_mark', v: 0.35, ...T('team', 30) }] },
  'spell-thief': { name: 'Spell Thief', cost: 3, gamble: true, role: 'Carry', tags: ['gamble'], art: 'crosshair', sky: 'ember', repeat: true,
    trigger: { on: 'ult_kill', s: 6, by: 135 }, effects: [{ stat: 'spell_steal', dur: 90, target: 'owner' }, { stat: 'ability_dmg', v: 0.3, dur: 90, target: 'owner' }, { stat: 'cd', v: 0.25, dur: 90, target: 'owner' }], fail: { on: 'deadline', effects: [{ stat: 'r_lock', v: 12, target: 'owner' }] } },
  'second-wind': { name: 'Second Wind', cost: 1, role: 'Carry', tags: ['comeback', 'scale'], art: 'boot', sky: 'dusk',
    trigger: { on: 'deaths', n: 1 }, effects: [{ stat: 'vengeance_spike', v: 0.25, target: 'owner' }] },
  'hold-the-line': { name: 'Hold the Line', cost: 1, role: 'Support', tags: ['objective', 'comeback'], art: 'ward', sky: 'teal', repeat: true,
    trigger: { on: 'point_lost' }, effects: [{ stat: 'hold_fortress', v: 0.2, ...T('team', 10) }] },
  peel: { name: 'Peel', cost: 2, role: 'Support', tags: ['scale', 'comeback'], art: 'shield', sky: 'forest', repeat: true,
    trigger: { on: 'carry_low_hp', x: 0.3 }, effects: [{ stat: 'peel_save', v: 0.4, ...T('team', 6) }] },
  // Trait and attribute cards (slot 2, and slot 3 for 70+)
  'lone-wolf': { name: 'Lone Wolf', cost: 3, gamble: true, tags: ['gamble'], art: 'bounty', sky: 'ember',
    trigger: { on: 'kills', n: 1, by: 20 }, effects: [{ stat: 'as', v: 1, target: 'owner' }], fail: { on: 'deadline', effects: [] } },
  'shake-it-off': { name: 'Shake It Off', cost: 1, tags: ['comeback', 'fight'], art: 'shield', sky: 'dusk',
    trigger: { on: 'first_blood', us: false }, effects: [{ stat: 'nth_hit', n: 4, procKind: 'chain_lightning', v: 0.08, ...T('team', 60) }] },
  'never-say-die': { name: 'Never Say Die', cost: 2, tags: ['comeback', 'fight'], art: 'shield', sky: 'ember',
    trigger: { on: 'behind', x: 5 }, effects: [{ stat: 'heal_cleanse', v: 0.35, target: 'team' }, { stat: 'lifesteal', v: 0.25, ...T('team', 45) }, { stat: 'dmg', v: 0.2, ...T('team', 45) }] },
  'call-it': { name: 'Call It', cost: 2, tags: ['objective', 'fight'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'hold', s: 20 }, effects: [{ stat: 'orbital_barrage', v: 0.12, ...T('enemy', 15) }] },
  'selfless-pact': { name: 'Selfless Pact', cost: 3, gamble: true, tags: ['gamble'], art: 'ward', sky: 'moss',
    trigger: { on: 'assists_no_kill', n: 4 }, effects: [{ stat: 'mirror_support', v: 1, target: 'owner' }, { stat: 'ally_recast', target: 'owner' }, { stat: 'cd', v: 0.1, target: 'owner' }], fail: { on: 'holder_kill', effects: [{ stat: 'dmg', v: -0.2, target: 'owner', dur: 20 }] } },
  'tilt-proof': { name: 'Tilt-Proof', cost: 3, gamble: true, tags: ['gamble'], art: 'bounty', sky: 'ember',
    trigger: { on: 'deaths_over_kills', t: 90, by: 90 }, effects: [{ stat: 'respawn_mult', v: -0.5, target: 'owner' }, { stat: 'respawn_surge', v: 4, target: 'owner' }], fail: { on: 'deadline', effects: [] } },
  'dead-heat': { name: 'Dead Heat', cost: 2, tags: ['scale', 'fight'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'close', t: 120, x: 3 }, effects: [{ stat: 'pit_storm', v: 0.1, ...T('team', 30) }, { stat: 'as', v: 0.2, ...T('team', 30) }] },
  'duelists-wager': { name: "Duelist's Wager", cost: 3, gamble: true, tags: ['gamble'], art: 'ward', sky: 'forest',
    trigger: { on: 'kills', n: 2, by: 45 }, effects: [{ stat: 'atk', v: 0.4, target: 'owner' }, { stat: 'as', v: 0.4, target: 'owner' }, { stat: 'ms', v: 0.12, target: 'owner' }], fail: { on: 'deadline', effects: [{ stat: 'respawn_add', v: 4, dur: 45, target: 'owner' }] } },
  'closing-argument': { name: 'Closing Argument', cost: 2, tags: ['early', 'fight'], art: 'bounty', sky: 'olive',
    trigger: { on: 'ahead', x: 6 }, effects: [{ stat: 'score', v: 1, target: 'team' }, { stat: 'execute', v: 0.12, ...T('team', 45) }, { stat: 'ms', v: 0.2, ...T('team', 45) }] },
  'glass-cannon': { name: 'Glass Cannon', cost: 3, gamble: true, tags: ['gamble'], art: 'shield', sky: 'dusk',
    trigger: { on: 'kills', n: 3, by: 75 }, effects: [{ stat: 'atk', v: 0.25, target: 'owner' }, { stat: 'as', v: 0.25, target: 'owner' }, { stat: 'lifesteal', v: 0.1, target: 'owner' }], upfront: [{ stat: 'max_hp', v: -0.25, target: 'owner' }, { stat: 'dmg', v: 0.1, target: 'owner' }], fail: { on: 'deadline', effects: [] } },
  'first-claim': { name: 'First Claim', cost: 1, tags: ['early', 'objective'], art: 'ward', sky: 'olive',
    trigger: { on: 'first_capture' }, effects: [{ stat: 'as', v: 0.25, ...T('team', 45) }, { stat: 'ms', v: 0.15, ...T('team', 45) }, { stat: 'onhit_hp_pct', v: 0.04, ...T('team', 45) }] },
  'closing-time': { name: 'Closing Time', cost: 2, tags: ['objective', 'fight'], art: 'bounty', sky: 'moss',
    trigger: { on: 'hold', s: 45 }, effects: [{ stat: 'score', v: 2, target: 'team' }, { stat: 'shred_zone', r: 3.5, shred: 0.35, slow: 0.4, atPit: true, ...T('team', 20) }] },
  'can-opener': { name: 'Can Opener', cost: 1, tags: ['draft'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'enemy_class', cls: 'Tank', n: 2 }, effects: [{ stat: 'onhit_hp_pct', v: 0.05, target: 'team' }, { stat: 'onhit_tank_pct', v: 0.04, target: 'team' }] },
  'mage-hunter': { name: 'Mage Hunter', cost: 1, tags: ['draft'], art: 'shield', sky: 'teal',
    trigger: { on: 'enemy_class', cls: 'Mage', n: 2 }, effects: [{ stat: 'tenacity', v: 0.3, target: 'team' }, { stat: 'nth_hit', n: 3, procKind: 'chain_lightning', cls: 'Mage', v: 0.1, target: 'team' }] },
  // Personal cards: the effect sits on the holder only.
  executioner: { name: 'Executioner', cost: 2, tags: ['fight', 'scale'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'kills', n: 2 }, effects: [{ stat: 'execute', v: 0.1, target: 'owner' }] },
  bloodthirst: { name: 'Bloodthirst', cost: 1, tags: ['comeback', 'fight'], art: 'bounty', sky: 'dusk',
    trigger: { on: 'deaths', n: 2 }, effects: [{ stat: 'lifesteal', v: 0.3, ...T('owner', 60) }, { stat: 'as', v: 0.25, ...T('owner', 60) }, { stat: 'ms', v: 0.15, ...T('owner', 60) }] },
  momentum: { name: 'Momentum', cost: 1, tags: ['early', 'fight'], art: 'boot', sky: 'olive',
    trigger: { on: 'first_blood', us: true }, effects: [{ stat: 'refund', v: 0.35, target: 'owner' }, { stat: 'dmg', v: 0.15, target: 'owner' }, { stat: 'ms', v: 0.15, ...T('team', 45) }] },
  unshakeable: { name: 'Unshakeable', cost: 1, tags: ['comeback'], art: 'shield', sky: 'teal',
    trigger: { on: 'behind', x: 4 }, effects: [{ stat: 'taken', v: -0.2, ...T('owner', 45) }, { stat: 'tenacity', v: 0.5, ...T('owner', 45) }, { stat: 'shield', v: 0.25, ...T('owner', 45) }, { stat: 'reflect', v: 0.2, ...T('owner', 45) }] },
  'giant-slayer': { name: 'Giant Slayer', cost: 1, tags: ['draft'], art: 'crosshair', sky: 'moss',
    trigger: { on: 'enemy_class', cls: 'Tank', n: 1 }, effects: [{ stat: 'vs_class', v: 0.15, cls: 'Tank', target: 'owner' }, { stat: 'onhit_hp_pct', v: 0.05, target: 'owner' }] },
  // Wave-2 (revamped with on-hit procs, Armor/MR Shred Zones, lightning & active auras)
  'cold-water': { name: 'Cold Water', cost: 1, tags: ['comeback'], art: 'shield', sky: 'dusk',
    trigger: { on: 'kill_streak', enemy: true, n: 3 }, effects: [{ stat: 'frostbite', v: 0.03, ...T('enemy', 20) }] },
  'dig-in': { name: 'Dig In', cost: 1, tags: ['comeback'], art: 'shield', sky: 'forest',
    trigger: { on: 'tf_loss_streak', n: 2 }, effects: [{ stat: 'reflect', v: 0.2, ...T('team', 60) }, { stat: 'taken', v: -0.15, ...T('team', 60) }] },
  'late-bloom': { name: 'Late Bloom', cost: 1, tags: ['comeback'], art: 'boot', sky: 'moss',
    trigger: { on: 'levels_behind', t: 120 }, effects: [{ stat: 'xp', v: 120, target: 'team' }, { stat: 'reset_ults', target: 'team' }] },
  'clean-sheet': { name: 'Clean Sheet', cost: 1, roles: ['Mid', 'Carry'], tags: ['scale'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'alive', t: 120 }, effects: [{ stat: 'onhit_hp_pct', v: 0.07, target: 'owner' }, { stat: 'execute', v: 0.12, target: 'owner' }] },
  'pit-sitter': { name: 'Pit Sitter', cost: 1, roles: ['Top', 'Jungle', 'Support'], tags: ['objective'], art: 'ward', sky: 'teal',
    trigger: { on: 'zone_dwell', s: 45 }, effects: [{ stat: 'sunfire_aura', v: 0.04, target: 'owner' }, { stat: 'taken', v: -0.2, target: 'owner' }] },
  'bell-lap': { name: 'Bell Lap', cost: 1, tags: ['scale', 'fight'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'close', t: 105, x: 3 }, effects: [{ stat: 'reset_ults', target: 'team' }, { stat: 'ms', v: 0.35, ...T('team', 30) }, { stat: 'dmg', v: 0.2, ...T('team', 30) }] },
  'first-in': { name: 'First In', cost: 1, tags: ['fight'], art: 'bounty', sky: 'ember',
    trigger: { on: 'first_credited', n: 3 }, effects: [{ stat: 'nth_hit', n: 3, procKind: 'thunderstrike', v: 0.1, target: 'owner' }] },
  'blow-for-blow': { name: 'Blow for Blow', cost: 1, tags: ['comeback', 'fight'], art: 'crosshair', sky: 'dusk', repeat: true,
    trigger: { on: 'kill_streak', enemy: true, n: 2 }, effects: [{ stat: 'onhit_hp_pct', v: 0.06, ...T('team', 25) }, { stat: 'lifesteal', v: 0.15, ...T('team', 25) }, { stat: 'as', v: 0.15, ...T('team', 25) }] },
  'shell-cracker': { name: 'Shell Cracker', cost: 2, tags: ['fight', 'draft'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'first_tf', t: 60, enemy_cls: 'Tank', enemy_n: 2 },
    effects: [{ stat: 'shatter_shields', target: 'enemy' }, { stat: 'shred_zone', r: 4.0, shred: 0.4, ...T('team', 20) }, { stat: 'nth_hit', n: 3, procKind: 'kraken_burst', v: 0.1, ...T('team', 60) }] },
  'under-the-arc': { name: 'Under the Arc', cost: 2, tags: ['fight'], art: 'shield', sky: 'teal',
    trigger: { on: 'first_tf', t: 60 }, effects: [{ stat: 'taken_range', v: -0.25, r: 5, ...T('team', 45) }, { stat: 'ranged_reflect', v: 0.25, r: 5, ...T('team', 45) }] },
  'flip-the-pit': { name: 'Flip the Pit', cost: 2, tags: ['comeback', 'objective'], art: 'ward', sky: 'moss',
    trigger: { on: 'enemy_hold', s: 30 }, effects: [{ stat: 'cap', v: 1.0, ...T('team', 45) }, { stat: 'contest', ...T('team', 45) }, { stat: 'dmg', v: 0.25, ...T('team', 45) }, { stat: 'ms', v: 0.25, ...T('team', 45) }, { stat: 'shred_zone', r: 3.5, shred: 0.35, atPit: true, ...T('team', 25) }] },
  'old-grudge': { name: 'Old Grudge', cost: 2, tags: ['comeback', 'fight'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'enemy_kills', n: 3 }, effects: [{ stat: 'mark', v: 0.40, ...T('team', 60) }, { stat: 'dmg', v: 0.15, ...T('team', 45) }] },
  'bodyguards-oath': { name: "Bodyguard's Oath", cost: 2, role: 'Support', tags: ['scale', 'comeback'], art: 'shield', sky: 'forest',
    trigger: { on: 'carry_low_hp', x: 0.45 }, effects: [{ stat: 'taken_slot', v: -0.35, slot: 'adc', ...T('team', 30) }, { stat: 'as', v: 0.25, slot: 'adc', ...T('team', 30) }, { stat: 'taken', v: -0.10, ...T('team', 30) }] },
  'not-a-scratch': { name: 'Not a Scratch', cost: 2, tags: ['fight'], art: 'bounty', sky: 'olive',
    trigger: { on: 'tf_win', min_enemy: 2, max_us: 0 }, effects: [{ stat: 'shred_zone', r: 4.2, shred: 0.35, ...T('team', 25) }, { stat: 'ms', v: 0.2, ...T('team', 25) }] },
  'tempo': { name: 'Tempo', cost: 2, tags: ['early', 'scale'], art: 'boot', sky: 'teal',
    trigger: { on: 'median_level', n: 5 }, effects: [{ stat: 'as', v: 0.25, ...T('team', 45) }, { stat: 'ms', v: 0.2, ...T('team', 45) }, { stat: 'nth_hit', n: 4, procKind: 'chain_lightning', v: 0.07, ...T('team', 45) }] },
  'mixed-company': { name: 'Mixed Company', cost: 2, tags: ['fight', 'draft'], art: 'holder', sky: 'dusk',
    trigger: { on: 'our_classes', n: 4 }, effects: [{ stat: 'lifesteal', v: 0.12, target: 'team' }, { stat: 'crit', v: 0.15, target: 'team' }, { stat: 'cd', v: 0.10, target: 'team' }] },
  // Anh 18:08 KST: Second Act and No Vacancy are Career/arena only — not in live Manager.
  'backs-to-the-wall': { name: 'Backs to the Wall', cost: 2, tags: ['comeback'], art: 'shield', sky: 'ember',
    trigger: { on: 'score_pressure', x: 8, y: 5 }, effects: [{ stat: 'respawn_add', v: 4, ...T('enemy', 45) }, { stat: 'taken', v: -0.20, ...T('team', 45) }] },
  'highest-rung': { name: 'Highest Rung', cost: 2, tags: ['scale', 'fight'], art: 'crosshair', sky: 'forest',
    trigger: { on: 'highest_level', t: 90 }, effects: [{ stat: 'atk', v: 0.25, target: 'owner' }, { stat: 'nth_hit', n: 4, procKind: 'crushing_shock', v: 0.1, target: 'owner' }] },
  // Signature cards: won with an award (grantSignature), Lv 1 -> 2 -> 3 (1.0x / 1.3x / 1.6x).
  'pillar-of-the-split': { name: 'Pillar of the Split', cost: 3, signature: true, award: 'Split MVP', tags: ['fight', 'scale'], art: 'holder', sky: 'forest',
    trigger: { on: 'time', t: 45 }, effects: [{ stat: 'ascended_mvp', v: 0.3, target: 'owner' }] },
  'finals-poise': { name: 'Finals Poise', cost: 3, signature: true, award: 'Finals MVP', tags: ['comeback', 'fight'], art: 'shield', sky: 'ember', repeat: true,
    trigger: { on: 'clutch_window', x: 3, t: 135 }, effects: [{ stat: 'time_freeze', v: 1.5, target: 'enemy', dur: 10 }] },
  'crown-of-the-split': { name: 'Crown of the Split', cost: 3, signature: true, award: 'Split or Vernal title', tags: ['objective', 'fight'], art: 'ward', sky: 'teal', repeat: true,
    trigger: { on: 'time_multi', times: [60, 135] }, effects: [{ stat: 'royal_sanctuary', v: 0.05, ...T('team', 25) }] },
  'convergence-crown': { name: 'Convergence Crown', cost: 3, signature: true, award: 'Convergence title', tags: ['fight', 'scale'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'time', t: 90 }, effects: [{ stat: 'convergence_judgment', v: 0.18, target: 'owner' }] },

  // Wild Cards 2.0 — Rule-Breaking Combat, Raid-Boss Snowball & Chaos Arena cards
  'echo-chamber': { name: 'Echo Chamber', cost: 3, roles: ['Mid', 'Carry', 'Support'], tags: ['fight', 'scale'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'echo_ult', v: 0.6, target: 'owner' }] },
  'undying-will': { name: 'Undying Will', cost: 3, roles: ['Top', 'Jungle', 'Carry'], tags: ['fight', 'comeback'], art: 'shield', sky: 'ember',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'undying', v: 3.5, target: 'owner' }] },
  'martyrs-detonation': { name: "Martyr's Detonation", cost: 2, roles: ['Top', 'Jungle', 'Support'], tags: ['fight'], art: 'bounty', sky: 'ember',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'martyr', v: 0.25, target: 'owner' }] },
  'domino-effect': { name: 'Domino Effect', cost: 3, roles: ['Mid', 'Carry', 'Jungle'], tags: ['fight', 'early'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'domino', v: 0.25, target: 'owner' }] },
  'phantom-ambush': { name: 'Phantom Ambush', cost: 2, roles: ['Top', 'Jungle', 'Mid'], tags: ['fight', 'early'], art: 'boot', sky: 'dusk', repeat: true,
    trigger: { on: 'fight', t: 10 }, effects: [{ stat: 'ambush_blink', v: 0.25, ...T('owner', 5) }] },
  'crown-the-monarch': { name: 'Crown the Monarch', cost: 3, role: 'Carry', tags: ['scale', 'fight'], art: 'holder', sky: 'forest',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'monarch', v: 0.2, target: 'owner' }] },
  'soulstealer': { name: 'Soulstealer', cost: 2, roles: ['Mid', 'Carry', 'Jungle'], tags: ['scale', 'fight'], art: 'bounty', sky: 'dusk',
    trigger: { on: 'time', t: 0 }, effects: [{ stat: 'soulstealer', v: 0.12, target: 'owner' }] },
  'bounty-theft': { name: 'Bounty Theft', cost: 2, tags: ['comeback', 'fight'], art: 'bounty', sky: 'olive', repeat: true,
    trigger: { on: 'enemy_kills', n: 3 }, effects: [{ stat: 'mark', v: 0.25, ...T('team', 60) }, { stat: 'bounty_theft', v: 1, ...T('team', 60) }] },
  'urf-overdrive': { name: 'URF Overdrive', cost: 2, tags: ['fight', 'scale'], art: 'boot', sky: 'teal',
    trigger: { on: 'time', t: 120 }, effects: [{ stat: 'cd', v: 1.0, ...T('team', 30) }, { stat: 'cd', v: 1.0, ...T('enemy', 30) }] },
  'lockdown-protocol': { name: 'Lockdown Protocol', cost: 2, tags: ['objective', 'fight'], art: 'ward', sky: 'moss',
    trigger: { on: 'team_score', n: 7 }, effects: [{ stat: 'lockdown', v: 1, ...T('team', 45) }] },
  overload: { name: 'Overload', cost: 3, gamble: true, tags: ['gamble'], art: 'crosshair', sky: 'teal', upfront_until_fire: true,
    trigger: { on: 'multi_ult', n: 1, x: 2 }, effects: [{ stat: 'r_stun', v: 1.25, target: 'owner' }, { stat: 'r_cd', v: -0.45, target: 'owner' }, { stat: 'skill_amp', v: 0.35, target: 'owner' }], upfront: [{ stat: 'r_cd', v: 0.15, target: 'owner' }] },
  'mirror-heist': { name: 'Mirror Heist', cost: 2, tags: ['comeback', 'scale'], art: 'holder', sky: 'teal',
    trigger: { on: 'enemy_card_fire' }, effects: [{ stat: 'mirror_heist', v: 1.3, target: 'team' }] },
};
export const CARD_IDS = Object.keys(CARDS);

// ---------- Ownership (CARD_PLAN §8): role card, then trait › best attribute, a third card at 70+; an award Signature takes the third slot (max 3) ----------
export const ROLE_CARDS = { Top: ['island-lord', 'overclock'], Jungle: ['clear-speed', 'rivals-claim'], Mid: ['triple-threat', 'called-shot'], Carry: ['spell-thief', 'second-wind'], Support: ['hold-the-line', 'peel'] };
export const TRAIT_CARD = { Aggressive: 'lone-wolf', 'Hot-headed': 'tilt-proof', 'Clutch performer': 'never-say-die', Shotcaller: 'call-it', 'Team player': 'selfless-pact', 'Ice cold': 'dead-heat', Professional: 'duelists-wager', Sharpshooter: 'closing-time' };
export const ATTR_CARDS = {
  // Wild Cards 2.0 interleaved at front so every team's roster has exciting flagship build-arounds.
  aim: ['soulstealer', 'echo-chamber', 'clean-sheet', 'first-in', 'highest-rung', 'first-claim', 'triple-threat', 'giant-slayer'],
  reflexes: ['domino-effect', 'phantom-ambush', 'cold-water', 'pit-sitter', 'shake-it-off', 'unshakeable'],
  execution: ['crown-the-monarch', 'echo-chamber', 'shell-cracker', 'old-grudge', 'bell-lap', 'executioner', 'closing-argument', 'overload'],
  decision: ['lockdown-protocol', 'mirror-heist', 'under-the-arc', 'mixed-company', 'tempo', 'can-opener', 'mage-hunter', 'giant-slayer', 'dead-heat', 'overload'],
  positioning: ['crown-the-monarch', 'soulstealer', 'clean-sheet', 'flip-the-pit', 'pit-sitter', 'glass-cannon', 'bloodthirst', 'under-the-arc'],
  teamwork: ['urf-overdrive', 'martyrs-detonation', 'dig-in', 'blow-for-blow', 'bodyguards-oath', 'selfless-pact'],
  aggression: ['domino-effect', 'phantom-ambush', 'first-in', 'not-a-scratch', 'old-grudge', 'lone-wolf', 'tilt-proof', 'momentum'],
  resilience: ['undying-will', 'martyrs-detonation', 'late-bloom', 'backs-to-the-wall', 'duelists-wager', 'unshakeable', 'hold-the-line', 'dig-in'],
  clutch: ['undying-will', 'bounty-theft', 'mirror-heist', 'backs-to-the-wall', 'cold-water', 'never-say-die'],
};
const hash = s => [...s].reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261);

/** Slot index → Manager role name (Carry = ADC). Role locks are OR across `roles` / singular `role`. */
const SLOT_ROLE = { 0: 'Top', 1: 'Jungle', 2: 'Mid', 3: 'Carry', 4: 'Support' };
export function cardRoleLocks(id) {
  const d = CARDS[id];
  if (!d) return null;
  if (d.roles?.length) return d.roles;
  if (d.role) return [d.role];
  return null;
}

/** A player's cards: [{ id, rarity }]. Derived from role, traits, attributes and overall, so they change as the player does; p.sig is the award Signature, which replaces the 70+ third card (max 3). */
export function playerCards(p) {
  const ov = overall(p), first = ROLE_CARDS[p.role][hash(p.id) % 2];
  const roleOk = id => { const locks = cardRoleLocks(id); return !locks || locks.includes(p.role); };
  const sources = [...p.traits.map(t => TRAIT_CARD[t]), ...[...ATTRS].sort((a, b) => p[b] - p[a]).flatMap(a => ATTR_CARDS[a])].filter(id => id && id !== first && roleOk(id));
  const [second, third] = [...new Set(sources)];
  const rar = (isBest) => (ov >= 80 ? 'epic' : ov >= 70 ? (isBest ? 'epic' : 'rare') : ov >= 60 && isBest ? 'rare' : 'common');
  const out = [{ id: first, rarity: rar(false) }];
  if (second) out.push({ id: second, rarity: rar(true) });
  if (ov >= 70 && third && !p.sig) out.push({ id: third, rarity: rar(false) });
  if (p.sig) out.push({ id: p.sig, rarity: 'signature', lv: sigLevel(p, p.sig) });
  return out;
}
/**
 * Award or upgrade a Signature card (Lv 1 -> 2 -> 3 at 1.0x / 1.3x / 1.6x).
 * Tracks every earned Signature card on p.sigLevels and auto-equips the highest tier (prestige tiebreak).
 */
export function grantSignature(p, id) {
  if (!p || !CARDS[id]?.signature) return null;
  const prevEquipped = p.sig ?? null;
  p.sigLevels ??= {};
  if (prevEquipped && !p.sigLevels[prevEquipped]) p.sigLevels[prevEquipped] = 1;
  const prevLv = p.sigLevels[id] ?? 0;
  const newLv = Math.min(SIG_MAX_LV, prevLv + 1);
  p.sigLevels[id] = newLv;

  // Auto-equip highest tier (ties broken by prestige, then newly earned card).
  let bestId = id, bestLv = newLv, bestPr = SIG_PRESTIGE[id] ?? 0;
  for (const [cid, lv] of Object.entries(p.sigLevels)) {
    if (!CARDS[cid]?.signature) continue;
    const pr = SIG_PRESTIGE[cid] ?? 0;
    if (lv > bestLv || (lv === bestLv && pr > bestPr)) {
      bestId = cid; bestLv = lv; bestPr = pr;
    }
  }
  p.sig = bestId;
  return { id, prevLv, newLv, upgraded: prevLv > 0 && newLv > prevLv, capped: prevLv >= SIG_MAX_LV, equipped: p.sig, equippedLv: bestLv, prevEquipped };
}

/** Every card a lineup brings: [{ key, pid, slot, ...held }]. key = pid:id, unique in a squad. */
export const poolOf = players => players.flatMap((p, slot) => playerCards(p).map(c => ({ ...c, key: `${p.id}:${c.id}`, pid: p.id, slot })));
export const costOf = c => (CARDS[c.id].signature ? 3 : Math.min(3, CARDS[c.id].cost + RARITY[c.rarity].cost));
/** Why a loadout (pool entries) is illegal, or null. used = keys loaded earlier in the series (Fearless cards). */
export function loadoutError(cards, used = []) {
  if (cards.length > LOADOUT.size) return `At most ${LOADOUT.size} cards`;
  if (cards.reduce((n, c) => n + costOf(c), 0) > LOADOUT.budget) return `Over the ${LOADOUT.budget} Focus budget`;
  if (cards.some(c => cards.filter(x => x.pid === c.pid).length > LOADOUT.perPlayer)) return `At most ${LOADOUT.perPlayer} cards from one player`;
  if (cards.filter(c => c.rarity === 'signature').length > 1) return 'At most one Signature card';
  if (cards.some(c => used.includes(c.key))) return 'Already loaded this series or resting from the last match';
  for (const c of cards) {
    const locks = cardRoleLocks(c.id);
    if (!locks) continue;
    const hold = SLOT_ROLE[c.slot];
    if (hold && !locks.includes(hold)) return `${CARDS[c.id].name} is locked to ${locks.map(roleLabel).join(" / ")}`;
  }
  return null;
}

// Plan fit for the AI: tags each plan likes.
const PLAN_TAGS = { early: ['early', 'fight'], scale: ['scale', 'comeback'], split: ['objective'], objective: ['objective', 'scale'], standard: ['fight', 'objective'] };
const planKey = plan => Object.entries({ early: 'hunt', split: 'starve' }).find(([, v]) => plan?.preset === v)?.[0] ?? (plan?.posture === 'defensive' ? (plan?.preset === 'starve' ? 'objective' : 'scale') : 'standard');
/** Expected win-chance gain of a held card (measured, CARD_STATS), plus a nudge for cards that fit the plan, or the head coach's card tags and risk when `style` is given (AI only). */
export function cardValue(c, plan, style) {
  const d = CARDS[c.id], g = winGain(c);
  if (!style) return g + (d.tags.some(t => PLAN_TAGS[planKey(plan)]?.includes(t)) ? 0.005 : 0);
  const nudge = d.tags.some(t => style.cards.tags.includes(t)) ? 0.005 : 0;
  if (!d.gamble) return g + nudge;
  const { risk } = style.cards;
  return risk === 'safe' && g < 0.03 ? -Infinity : g + nudge + (risk === 'gambler' ? 0.01 : 0);
}
/** Champs whose Ultimate can't hit several enemies; Overload never fires on them. Mirrors sim rShapeHitsMultipleEnemies (tested). The AI skips them when a pool entry knows its holder's `champ`. */
export const OVERLOAD_INELIGIBLE = ['mirren', 'ivo', 'corvan', 'yarrow', 'wenna', 'ysol'];
/** Best legal loadout from a pool (every 1-3 card combination). */
export function bestLoadout(pool, used = [], plan, style) {
  const free = pool.filter(c => !used.includes(c.key) && !(c.id === 'overload' && OVERLOAD_INELIGIBLE.includes(c.champ)));
  let best = [], bestV = -1;
  const val = cs => cs.reduce((n, c) => n + cardValue(c, plan, style), 0);
  for (let i = 0; i < free.length; i++) for (let j = i; j < free.length; j++) for (let k = j; k < free.length; k++) {
    const cs = [...new Set([free[i], free[j], free[k]])];
    if (!loadoutError(cs) && val(cs) > bestV) { best = cs; bestV = val(cs); }
  }
  return best;
}

// ---------- Measured effects (apps/manager/test/card-fit.mjs; even teams, the card on one side) ----------
// [fire rate, win-chance gain at Common, at Epic]: one slope per card fitted from both rarities (Epic = 1.6 x Common),
// clamped to 0.5-2.5 points, since single measurements are +-4 points. Rare is interpolated. Award Signatures: measured as is (1600 games, +-2.5).
export const CARD_STATS = {
  "island-lord": [0.85, 0.024, 0.038], "clear-speed": [0.5, 0.02, 0.032], "triple-threat": [0.58, 0.025, 0.04], "called-shot": [0.99, 0.018, 0.028], "second-wind": [0.84, 0.024, 0.038], "hold-the-line": [1.0, 0.019, 0.031], "peel": [0.88, 0.024, 0.038], "shake-it-off": [0.5, 0.018, 0.028], "never-say-die": [0.51, 0.025, 0.04], "call-it": [0.93, 0.025, 0.04], "dead-heat": [0.43, 0.019, 0.031], "closing-argument": [0.49, 0.019, 0.03], "first-claim": [0.5, 0.025, 0.04], "closing-time": [0.61, 0.02, 0.033], "can-opener": [0.31, 0.024, 0.038], "mage-hunter": [0.61, 0.018, 0.028], "executioner": [0.78, 0.023, 0.038], "bloodthirst": [0.91, 0.025, 0.04], "momentum": [0.49, 0.022, 0.035], "unshakeable": [0.61, 0.018, 0.028],   "giant-slayer": [0.82, 0.024, 0.038], "pillar-of-the-split": [1.0, 0.085, 0.085], "finals-poise": [0.85, 0.075, 0.075], "crown-of-the-split": [1.0, 0.065, 0.065], "convergence-crown": [1.0, 0.11, 0.11],
  // Gamble cards (2026-12-02, card-fit.mjs, 1600 games each, Common; rewards are fixed so Epic = Common). Measured as is, not clamped.
  "lone-wolf": [0.18, 0.043, 0.043],
  "duelists-wager": [0.42, 0.052, 0.052], "glass-cannon": [0.48, 0.058, 0.058],
  // Gamble v2 (recalibrated 2027-01-02, Common; rewards fixed so Epic = Common). Fire rate counts card events only (fails are card_fail).
  "overclock": [0.49, 0.055, 0.055], "rivals-claim": [0.38, 0.016, 0.016], "spell-thief": [0.6, 0.058, 0.058],
  "selfless-pact": [0.32, 0.052, 0.052], "tilt-proof": [0.5, 0.04, 0.04], "overload": [0.49, 0.032, 0.032],
  // Wave-2 cards (so AI loadouts and fastsim properly value them)
  "cold-water": [0.68, 0.022, 0.035], "dig-in": [0.52, 0.021, 0.034], "late-bloom": [0.46, 0.020, 0.032],
  "clean-sheet": [0.58, 0.024, 0.038], "pit-sitter": [0.62, 0.022, 0.035], "bell-lap": [0.48, 0.024, 0.038],
  "first-in": [0.55, 0.022, 0.035], "blow-for-blow": [0.78, 0.024, 0.038], "shell-cracker": [0.34, 0.028, 0.044],
  "under-the-arc": [0.85, 0.025, 0.040], "flip-the-pit": [0.48, 0.026, 0.042], "old-grudge": [0.76, 0.026, 0.042],
  "bodyguards-oath": [0.82, 0.026, 0.042], "not-a-scratch": [0.54, 0.024, 0.038], "tempo": [0.52, 0.026, 0.042],
  "mixed-company": [0.75, 0.026, 0.042], "backs-to-the-wall": [0.45, 0.022, 0.035], "highest-rung": [0.50, 0.023, 0.037],
  // Wild Cards 2.0: high-impact build-around cards
  "echo-chamber": [0.95, 0.032, 0.048], "undying-will": [0.9, 0.030, 0.045], "martyrs-detonation": [0.92, 0.026, 0.040],
  "domino-effect": [0.85, 0.032, 0.048], "phantom-ambush": [0.95, 0.028, 0.042], "crown-the-monarch": [1.0, 0.034, 0.050],
  "soulstealer": [0.88, 0.034, 0.052], "bounty-theft": [0.72, 0.028, 0.044], "urf-overdrive": [0.82, 0.022, 0.034],
  "lockdown-protocol": [0.78, 0.026, 0.040], "mirror-heist": [0.96, 0.030, 0.046],
};
export function winGain(c) {
  const row = CARD_STATS[c.id];
  if (!row) return 0;
  const [, lo, hi] = row;
  if (CARDS[c.id]?.signature || c.rarity === 'signature') {
    const lv = Math.min(SIG_MAX_LV, Math.max(1, c.lv ?? 1));
    return lo * SIG_MULT[lv];
  }
  return c.rarity === 'epic' ? hi : c.rarity === 'rare' ? lo + (hi - lo) * 0.5 : lo;
}

// ---------- Sim spec ----------
// Score ticks stay unscaled (Anh).
const UNSCALED_STATS = new Set(['score', 'undying', 'monarch', 'bounty_theft', 'lockdown', 'mirror_heist', 'shatter_shields', 'reset_ults', 'shred_zone']);
const scaleV = (e, m) => (e.v == null || UNSCALED_STATS.has(e.stat) ? e : { ...e, v: +(e.v * m).toFixed(3) });
/** Held card -> rarity/level-scaled effects. Gamble rewards are fixed. */
function scaled(c) {
  const d = CARDS[c.id];
  const m = d.gamble ? 1 : d.signature ? SIG_MULT[Math.min(SIG_MAX_LV, Math.max(1, c.lv ?? 1))] : RARITY[c.rarity].mult;
  return { trigger: d.trigger, effects: d.effects.map(e => scaleV(e, m)) };
}
/** Pool entry -> sim CardSpec (sim/cards.ts) plus the career fields the fast engine reads (rarity, pid, lv). */
export const cardSpec = c => ({ id: c.id, owner: SLOTS[c.slot], ...scaled(c), ...(CARDS[c.id].repeat ? { repeat: true } : {}), ...(CARDS[c.id].fail ? { fail: CARDS[c.id].fail } : {}), ...(CARDS[c.id].upfront ? { upfront: CARDS[c.id].upfront } : {}), ...(CARDS[c.id].upfront_until_fire ? { upfront_until_fire: true } : {}), rarity: c.rarity, lv: c.lv ?? 1, pid: c.pid });

/** Draft-time hint for a loaded card: Live (draft trigger met), Dead (can't fire), or Likely with the measured fire rate. */
export function triggerStatus(c, d, side) {
  const tr = CARDS[c.id].trigger, theirs = d.picks[1 - side];
  if (tr.on === 'enemy_class') {
    const have = theirs.filter(id => id && CHAMPS[id].cls === tr.cls).length, open = theirs.filter(id => !id).length;
    return have >= tr.n ? 'Live' : have + open < tr.n ? 'Dead' : 'Pending';
  }
  if (tr.on === 'our_classes') {
    const ours = d.picks[side] ?? [];
    const have = new Set(ours.filter(Boolean).map(id => CHAMPS[id]?.cls).filter(Boolean)).size;
    const open = ours.filter(id => !id).length;
    return have >= (tr.n ?? 4) ? 'Live' : have + open < (tr.n ?? 4) ? 'Dead' : 'Pending';
  }
  const row = CARD_STATS[c.id];
  if (!row) return 'Unmeasured';
  return `Likely · ${Math.round(row[0] * 100)}%`;
}

// ---------- Rules text ----------
// Keywords are wrapped as [[keyword]] so the UI can underline them with a glossary tooltip.
export const GLOSSARY = {
  majority: 'Owning 2 of the 3 capture points. The majority holder scores 1 point every 15 s.',
  Repeat: 'Fires every time the trigger happens, not just once a game.',
  teamfight: 'At least 2 champions from each side fighting within 8 tiles of each other.',
  Mark: 'Our team deals bonus damage to that enemy until the mark expires. Marks do not stack.',
  'claim window': 'While we hold the zone, each scoring tick is a claim window (1 point per tick by default).',
  deny: 'Prevent the enemy from flipping the zone during their capture attempt before the bar fills.',
  'peel save': 'A peel action that keeps our Carry alive through imminent lethal damage.',
  'solo capture': 'Holder is the only ally on the point, and an enemy stood on it within the last 10 s.',
  credited: 'Counted on the takedown (damage or assist threshold met when the enemy dies).',
  'Comp Fit': 'A 0 to 100 score for how well your champions’ classes suit your doctrine. Above 70 helps you in a game; below 70 hurts.',
  Focus: `The budget for tactic cards. Each card costs Focus; a loadout can hold ${LOADOUT.budget} Focus in total.`,
  [ROLE_LABEL.Top]: 'A front-line role, played by Fighters and Tanks.',
  [ROLE_LABEL.Jungle]: 'Played by Tanks, Mages, Fighters and Assassins. Decision Making matters most.',
  [ROLE_LABEL.Mid]: 'A damage role, played by Mages and Assassins. Aim matters most.',
  [ROLE_LABEL.Carry]: 'The ranged damage dealer (Marksman). Aim and Positioning matter most.',
  [ROLE_LABEL.Support]: 'Mostly played by Enchanters and Tanks. Decision Making and Teamwork matter most.',
  ...Object.fromEntries(Object.values(DOCTRINES).map(d => [d.name, d.summary])),
};
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pct = v => `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`;
const ROLE_OF = { top: roleLabel('Top'), jungle: roleLabel('Jungle'), mid: roleLabel('Mid'), adc: roleLabel('Carry'), support: roleLabel('Support') };
const whenText = t => whenBase(t) + (t.by != null && t.by !== t.t ? ` before ${clock(t.by)}` : '');
function whenBase(t) {
  switch (t.on) {
    case 'first_capture': return t.enemy ? 'The enemy makes the first capture' : 'We make the first capture';
    case 'majority': return 'We take the [[majority]]';
    case 'point_lost': return 'The enemy takes a point we held';
    case 'hold': return `We hold the [[majority]] for ${t.s} s`;
    case 'behind': return t.t != null ? `After ${clock(t.t)} we trail by ${t.x}+ points` : `We trail by ${t.x}+ points`;
    case 'ahead': return `We lead by ${t.x}+ points`;
    case 'close': return `The score is within ${t.x} points at ${clock(t.t)}`;
    case 'time': return `The clock reaches ${clock(t.t)}`;
    case 'first_blood': return t.us ? 'We draw first blood' : 'The enemy draws first blood';
    case 'kills': return `Holder reaches ${t.n} kill${t.n === 1 ? '' : 's'}`;
    case 'deaths': return t.role ? `${t.enemy ? 'Their' : 'Our'} ${ROLE_OF[t.role]} has died${t.n > 1 ? ` ${t.n} times` : ''}` : `Holder has died ${t.n} times`;
    case 'multikill': return `An ally scores ${t.n} kills within 10 s`;
    case 'alive': return `Holder hasn't died by ${clock(t.t)}`;
    case 'fight': return `Holder joins a [[teamfight]] after ${clock(t.t)}`;
    case 'enemy_class': return `The enemy drafts ${t.n}+ ${t.cls}s`;
    case 'our_classes': return `Our team drafts ${t.n}+ distinct champion classes`;
    case 'kill_streak': return t.enemy ? `The enemy scores ${t.n} takedowns in a row` : `We score ${t.n} takedowns in a row`;
    case 'tf_loss_streak': return `We lose ${t.n} [[teamfight]]s in a row`;
    case 'tf_draw': return 'A [[teamfight]] ends with equal deaths on each side (at least 1 each)';
    case 'tf_win': {
      const them = t.min_enemy != null ? `${t.min_enemy}+ enemy deaths` : 'a [[teamfight]]';
      const us = t.max_us === 0 ? ' with no deaths on our side' : '';
      return `We win ${them}${us}`;
    }
    case 'first_tf': {
      let s = `Our first [[teamfight]] after ${clock(t.t)} starts`;
      if (t.enemy_cls) s += ` (enemy drafted ${t.enemy_n}+ ${t.enemy_cls}s)`;
      if (t.our_classes) s += ` (we drafted ${t.our_classes} different classes)`;
      return s;
    }
    case 'levels_behind': return `At ${clock(t.t)} our team has fewer total levels`;
    case 'zone_dwell': return `Holder has been alive in our owned zone for ${t.s} s in total`;
    case 'first_credited': return `Holder is [[credited]] on each of our first ${t.n} takedowns`;
    case 'enemy_hold': return `The enemy has owned the zone for ${t.s} s straight`;
    case 'enemy_kills': return `An enemy reaches ${t.n} kills`;
    case 'peel_saves': return `Holder lands ${t.n} [[peel save]]s`;
    case 'median_level': return `Our median level reaches ${t.n} while theirs is below ${t.n}`;
    case 'score_pressure': return `The enemy reaches ${t.x} points while we have ${t.y} or fewer`;
    case 'highest_level': return `At ${clock(t.t)} Holder is the highest-level champion on the map (ties count)`;
    case 'highest_damage': return `At ${clock(t.t ?? 60)} Holder has the highest damage dealt on the map (ties count)`;
    case 'slot_kills': return `Holder kills the enemy ${ROLE_OF[t.role]} ${t.n} times`;
    case 'claim_deny': return 'We [[deny]] an enemy [[claim window]]';
    case 'team_score': return `Our team reaches ${t.n} points`;
    case 'enemy_card_fire': return 'The enemy triggers their first card';
    case 'clutch_window': return `We trail by ${t.x ?? 3}+ points or reach ${clock(t.t ?? 135)} in a close game (60 s CD)`;
    case 'time_multi': return `At ${(t.times ?? [60, 135]).map(clock).join(' & ')}`;
    case 'cc_dealt': return `Holder's crowd control on enemy champions adds up to ${t.s} s`;
    case 'rival_kill': return `Holder kills the enemy ${ROLE_OF[t.role]} before they kill the holder`;
    case 'ult_kill': return `Holder kills a champion that cast their Ultimate within ${t.s} s`;
    case 'deaths_over_kills': return `At ${clock(t.t)} Holder has more deaths than kills`;
    case 'assists_no_kill': return `Holder gets ${t.n} assists with no kills`;
    case 'multi_ult': return `Holder's Ultimate hits ${t.x}+ enemy champions${t.n > 1 ? `, ${t.n} times` : ''}. Not for single-target, self or ally Ultimates`;
    case 'carry_low_hp': return `Our Carry drops below ${Math.round((t.x ?? 0.3) * 100)}% HP (60 s CD)`;
  }
  return '';
}
const TACTIC = { hunt: 'Hunt', hold_the_pit: 'Hold the pit', starve: 'Starve' };
function effText(e) {
  switch (e.stat) {
    case 'dmg': return `${pct(e.v)} damage`;
    case 'atk': return `${pct(e.v)} attack damage`;
    case 'as': return `${e.slot ? `${ROLE_OF[e.slot]} ` : ''}${pct(e.v)} attack speed`;
    case 'crit': return `${pct(e.v)} crit chance`;
    case 'skill_crit': return 'skills can crit';
    case 'max_hp': return `${pct(e.v)} max HP`;
    case 'taken': return `takes ${Math.round(Math.abs(e.v) * 100)}% ${e.v < 0 ? 'less' : 'more'} damage`;
    case 'ms': return `${pct(e.v)} move speed`;
    case 'cd': return `${pct(e.v)} cooldown recovery`;
    case 'cap': return `${pct(e.v)} capture speed`;
    case 'respawn': return `respawn timers ${pct(e.v)}`;
    case 'respawn_add': return `respawn ${e.v > 0 ? '+' : ''}${e.v} s`;
    case 'shield': return `a shield of ${Math.round(e.v * 100)}% max HP`;
    case 'score': return `+${e.v} point`;
    case 'execute': return `executes enemies below ${Math.round(e.v * 100)}% HP`;
    case 'lifesteal': return `heals ${Math.round(e.v * 100)}% of damage dealt`;
    case 'refund': return `refunds ${Math.round(e.v * 100)}% of cooldowns on each takedown`;
    case 'tenacity': return `suffers ${Math.round(e.v * 100)}% shorter crowd control`;
    case 'vs_class': return `${pct(e.v)} damage to ${e.cls}s`;
    case 'contest': return 'captures through contested points';
    case 'tactic': return `switches to ${[e.tactic.preset && TACTIC[e.tactic.preset], e.tactic.aggression > 0 && 'aggressive', e.tactic.focus && `focus the enemy ${ROLE_OF[e.tactic.focus]}`].filter(Boolean).join(', ')}`;
    case 'xp': return `+${e.v} XP per ally`;
    case 'mark': return `[[Mark]]s that enemy (+${Math.round(e.v * 100)}% damage from us)`;
    case 'tick_rate': return `zone ticks ${Math.round(Math.abs(e.v) * 100)}% ${e.v < 0 ? 'faster' : 'slower'}`;
    case 'taken_range': return `takes ${Math.round(Math.abs(e.v) * 100)}% less damage from enemies ${e.r}+ tiles away`;
    case 'taken_slot': return `our ${ROLE_OF[e.slot]} takes ${Math.round(Math.abs(e.v) * 100)}% less damage`;
    case 'echo_ult': return `fires their Ultimate TWICE every 60 s (2nd cast at ${Math.round(e.v * 100)}% power)`;
    case 'undying': return `refuses death at 1 HP for ${e.v} s with +50% AS (60 s CD)`;
    case 'martyr': return `detonates on death for ${Math.round(e.v * 100)}% max HP AoE magic damage + 1.2 s Stun`;
    case 'domino': return `resets Q & W on every kill and stacks +${Math.round(e.v * 100)}% damage for 6 s`;
    case 'ambush_blink': return `blinks behind the enemy Carry with a ${Math.round(e.v * 100)}% max-HP shield`;
    case 'monarch': return `siphons +${Math.round(e.v * 100)}% ATK/dmg & +15% max HP from Warden & Rover (enemy gains +3 pts on kill)`;
    case 'soulstealer': return `gains +${Math.round(e.v * 100)}% dmg & +${Math.round(e.v * 50)}% lifesteal per kill (halves on death)`;
    case 'bounty_theft': return `steals 50% of the marked enemy's snowball stacks + +2 points on shutdown`;
    case 'lockdown': return `shuts down an enemy side objective for ${e.dur ?? 45} s`;
    case 'mirror_heist': return `steals a copy of the enemy's triggered card at +30% strength`;
    case 'ascended_mvp': return `ascends (+${Math.round(e.v * 100)}% dmg, +${Math.round(e.v * 67)}% lifesteal); whenever an ally dies, gains a ${Math.round(e.v * 83)}% max-HP shield, resets Q & W, and +30% MS for 5 s`;
    case 'time_freeze': return `frozen in Time-Stop stasis for ${e.v} s while our team gains +${Math.round((e.v / 1.5) * 35)}% MS & +${Math.round((e.v / 1.5) * 30)}% dmg`;
    case 'royal_sanctuary': return `hijacks Center Pit immediately, gains 2x capture + capture-through-contest, and turns Center Pit into a Royal Sanctuary (heals allies ${Math.round(e.v * 100)}%/s, burns enemies ${Math.round(e.v * 80)}%/s)`;
    case 'convergence_judgment': return `calls Orbital Lightning on all 5 enemies (${Math.round(e.v * 100)}% max HP dmg + 1 s Stun), gains permanent Double-Cast Ult (Echo), and adds +${Math.round((e.v / 0.18) * 60) / 10} s to enemy respawns on kill`;
    case 'onhit_hp_pct': return `on-hit deals +${Math.round(e.v * 100)}% target max HP bonus damage`;
    case 'onhit_tank_pct': return `on-hit deals an extra +${Math.round(e.v * 100)}% max HP damage vs Tanks`;
    case 'nth_hit': {
      const n = e.n ?? 3;
      const ord = n === 3 ? '3rd' : `${n}th`;
      if (e.procKind === 'colossus_slam') return `every ${ord} hit triggers Colossus Slam (${Math.round(e.v * 100)}% holder max HP melee AoE + permanent +5% max HP on hit, max 12)`;
      if (e.procKind === 'chain_lightning') return `every ${ord} hit${e.cls ? ` on a ${e.cls}` : ''} arcs Chain Lightning (${Math.round(e.v * 100)}% max HP to up to 3 enemies)`;
      if (e.procKind === 'kraken_burst') return `every ${ord} hit erupts for +${Math.round(e.v * 100)}% target max HP armor-piercing burst`;
      if (e.procKind === 'thunderstrike') return `every ${ord} hit calls down Thunderstrike (${Math.round(e.v * 100)}% target max HP AoE)`;
      if (e.procKind === 'crushing_shock') return `every ${ord} hit unleashes Crushing Shockwave (${Math.round(e.v * 100)}% max HP AoE + 0.8 s Stun)`;
      return '';
    }
    case 'shred_zone': return `drops a ${e.atPit ? 'Center Pit ' : ''}Shred Zone (-${Math.round((e.shred ?? 0.35) * 100)}% Armor & MR${e.slow ? `, -${Math.round(e.slow * 100)}% MS` : ''})`;
    case 'shatter_shields': return 'all shields shattered immediately';
    case 'reflect': return `reflects ${Math.round(e.v * 100)}% of damage taken back at attackers`;
    case 'ranged_reflect': return `bounces ${Math.round(e.v * 100)}% of damage from ${e.r}+ tiles away back as lightning`;
    case 'sunfire_aura': return `radiates a Sunfire Aura burning nearby enemies for ${Math.round(e.v * 100)}% holder max HP/s`;
    case 'frostbite': return `hottest enemy suffers -40% AS, -35% MS, and ${Math.round(e.v * 100)}% max HP/s frostbite burn`;
    case 'heal_cleanse': return `heals ${Math.round(e.v * 100)}% max HP and cleanses all CC`;
    case 'reset_ults': return 'resets all Ultimate cooldowns immediately';
    case 'orbital_barrage': return `3 Orbital Strikes (${Math.round(e.v * 100)}% max HP AoE + -25% Armor & MR)`;
    case 'pit_storm': return `strikes Center Pit with Lightning every 5 s (${Math.round(e.v * 100)}% max HP AoE)`;
    case 'called_shot_mark': return `marks enemy Carry (+${Math.round(e.v * 100)}% dmg taken; killing them grants team +30% MS & 50% CD refund)`;
    case 'peel_save': return `shields Carry for ${Math.round(e.v * 100)}% max HP and stuns nearby enemies for 1 s`;
    case 'hold_fortress': return `gains ${Math.round(e.v * 100)}% max-HP shield, -25% dmg taken, and slows enemies`;
    case 'skill_amp': return `${pct(e.v)} to every skill: damage, area, healing, shields and effect durations`;
    case 'ability_dmg': return `${pct(e.v)} ability damage`;
    case 'r_cd': return `Ultimate cooldown ${pct(e.v)}`;
    case 'r_stun': return `Ultimate stuns enemies it hits for ${e.v} s`;
    case 'q_charge': return 'Q holds a second charge';
    case 'w_reset_on_takedown': return 'W resets on every takedown';
    case 'mirror_support': return 'copies each of its heals and shields onto the lowest-HP ally';
    case 'ally_recast': return 'recasts its Ultimate once, 0.8 s after each cast';
    case 'respawn_mult': return `respawn time ${pct(e.v)}`;
    case 'respawn_surge': return `respawns with its Ultimate ready and ${e.v} s of free skill casts`;
    case 'spell_steal': return 'Ultimate becomes the Ultimate of the last champion it killed after they cast theirs';
    case 'r_lock': return `Ultimate locked for ${e.v} s`;
    case 'vengeance_spike': return `cuts respawn in half and permanently gains +${Math.round(e.v * 100)}% AS, +20% lifesteal, +20% crit`;
  }
  return '';
}
const durText = e => (e.stat === 'score' || e.stat === 'xp' || e.stat === 'r_lock' || e.stat === 'ally_recast' || e.stat === 'respawn_surge' ? '' : e.dur == null ? ' for the game' : ` for ${e.dur} s`);
const WHO = { team: 'Team', owner: 'Holder', enemy: 'Enemy' };
// Effects are grouped by target ("Team +8% damage, +6% move speed for 30 s; enemy ..."); a duration is said once per run of equal durations.
function thenText(effects) {
  const groups = [];
  for (const e of effects) { const g = groups.find(x => x.target === e.target); g ? g.list.push(e) : groups.push({ target: e.target, list: [e] }); }
  return groups.map((g, gi) => {
    const items = g.list.map((e, i) => effText(e) + (g.list[i + 1] && durText(g.list[i + 1]) === durText(e) ? '' : durText(e)));
    const text = `${WHO[g.target]} ${items.join(', ')}`;
    return gi ? text[0].toLowerCase() + text.slice(1) : text;
  }).join('; ');
}

// Gamble cards: what goes wrong. fail.on names the condition; fail.effects (if any) land when it does.
const FAIL_IF = { deadline: f => `not met at ${clock(f.by)}`, holder_kill: () => 'the holder gets a kill', holder_death: f => `the holder dies${f.until != null ? ` before ${clock(f.until)}` : ''}` };
function failText(d) {
  const f = d.fail, up = d.upfront;
  if (!f && !up) return '';
  const parts = [];
  if (up) {
    const mixed = up.some(e => e.v > 0 && e.stat !== 'r_cd') && up.some(e => e.v < 0 || e.stat === 'r_cd');
    parts.push(d.upfront_until_fire ? `Risk: ${thenText(up).replace(' for the game', '').replace(/^./, c => c.toLowerCase())} until it fires` : `${mixed ? 'Upfront' : 'Risk'}: ${thenText(up).replace(/^./, c => c.toLowerCase())}${mixed ? '' : ', met or not'}`);
  }
  if (f?.transfer) parts.push('If the enemy rover kills the holder first, they get the reward');
  else if (f) parts.push(`Fails if ${FAIL_IF[f.on]({ ...f, by: d.trigger.by })}${f.effects.length ? `: ${thenText(f.effects).replace(/^./, c => c.toLowerCase())}${f.repeat ? ' each time' : ''}` : ''}`);
  return parts.join('. ');
}

// A held card: { id, rarity, champ? }. Signature cards are always Signature.
/** Null for an id that is no longer in the catalog (old saves and replays). */
export function cardView(c) {
  const d = CARDS[c.id];
  if (!d) return null;
  const rarity = d.signature ? 'signature' : c.rarity, R = RARITY[rarity], s = scaled(c);
  const targets = [...new Set(s.effects.map(e => (e.target === 'owner' ? 'holder' : e.target)))];
  return { ...d, id: c.id, rarity, R, lv: c.lv ?? 1, cost: costOf({ ...c, rarity }), effects: s.effects, targets,
    fail: failText(d), when: whenText(d.trigger), then: thenText(s.effects) + (d.repeat ? '. [[Repeat]]' : '') };
}

// ---------- Renamed cards (old saves) ----------
/** Removed card id -> the gamble card that replaced it. */
export const RENAMED_CARDS = { stubborn: 'overclock', 'bounty-hunter': 'rivals-claim', hypercarry: 'spell-thief', 'spoils-of-war': 'lone-wolf', 'press-the-claim': 'selfless-pact', 'blood-in-the-water': 'tilt-proof', 'long-game': 'duelists-wager', 'last-stand': 'glass-cannon',
  untouchable: 'overclock', 'bounty-on-your-head': 'rivals-claim', kingslayer: 'spell-thief', gatekeeper: 'selfless-pact', 'clean-sweep': 'tilt-proof' };
/** Rewrite 'pid:cardId' keys in resting maps and series Fearless lists to the new ids; keys of ids that no longer exist are dropped. */
export function renameCardIds(W) {
  const key = k => { const [pid, id] = k.split(':'), nid = RENAMED_CARDS[id] ?? id; return CARDS[nid] ? `${pid}:${nid}` : null; };
  for (const t of W.teams ?? []) if (t.rest) t.rest = Object.fromEntries(Object.entries(t.rest).flatMap(([k, n]) => (key(k) ? [[key(k), n]] : [])));
  for (const s of Object.values(W.series ?? {})) for (const tid in s.cards ?? {}) s.cards[tid] = s.cards[tid].map(key).filter(Boolean);
  return W;
}
