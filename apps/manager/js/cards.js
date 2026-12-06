// Tactic Cards (CARD_PLAN.md, translated to points mode). Definitions, ownership from standing, loadout rules,
// AI loadouts, rules text. The sim runs them (sim/cards.ts, MatchConfig.cards); the fast engine uses CARD_STATS.
// Values are Common; rarity scales every numeric effect except score, and never scales Gamble cards (fixed rewards). Card text is always generated from the data.
import { CHAMPS, ATTRS, overall } from './data.js';

export const RARITY = {
  common: { label: 'Common', mult: 1, pips: 1, cost: 0, rest: 1 },
  rare: { label: 'Rare', mult: 1.3, pips: 2, cost: 0, rest: 2 },
  epic: { label: 'Epic', mult: 1.6, pips: 3, cost: 1, rest: 3 },
  signature: { label: 'Signature', mult: 1, pips: 3, cost: 0, rest: 3 },
};
export const SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];
export const LOADOUT = { size: 3, budget: 6, perPlayer: 2 };

// trigger / effects follow sim/cards.ts (CardTrigger, CardEffect). tags: plan fit for the AI (early, fight, objective, comeback, scale).
const T = (team, dur, more = {}) => ({ target: team, dur, ...more });
export const CARDS = {
  // Role cards (slot 1)
  'island-lord': { name: 'Island Lord', cost: 1, role: 'Top', tags: ['early'], art: 'shield', sky: 'forest',
    trigger: { on: 'alive', t: 45 }, effects: [{ stat: 'dmg', v: 0.2, ...T('owner', 75) }, { stat: 'taken', v: -0.2, ...T('owner', 75) }, { stat: 'tenacity', v: 0.4, ...T('owner', 75) }] },
  untouchable: { name: 'Untouchable', cost: 3, gamble: true, role: 'Top', tags: ['gamble'], art: 'shield', sky: 'ember',
    trigger: { on: 'kills_before_death', n: 3, by: 150 }, effects: [{ stat: 'atk', v: 2, target: 'owner' }, { stat: 'as', v: 1, target: 'owner' }, { stat: 'max_hp', v: 0.3, target: 'owner' }], fail: { on: 'holder_death', effects: [] } },
  'clear-speed': { name: 'Clear Speed', cost: 1, role: 'Jungle', tags: ['early', 'objective'], art: 'boot', sky: 'moss',
    trigger: { on: 'first_capture', by: 45 }, effects: [{ stat: 'cap', v: 1, ...T('team', 60) }, { stat: 'tick_rate', v: -0.18, ...T('team', 60) }, { stat: 'ms', v: 0.2, ...T('team', 60) }, { stat: 'dmg', v: 0.08, ...T('team', 60) }] },
  'bounty-on-your-head': { name: 'Bounty on Your Head', cost: 3, gamble: true, role: 'Jungle', tags: ['gamble'], art: 'bounty', sky: 'olive',
    trigger: { on: 'kills_before_death', n: 3, by: 105 }, effects: [{ stat: 'as', v: 1.8, target: 'owner' }, { stat: 'crit', v: 0.8, target: 'owner' }, { stat: 'skill_crit', target: 'owner' }, { stat: 'ms', v: 0.25, target: 'owner' }],
    fail: { on: 'holder_death', repeat: true, until: 105, effects: [{ stat: 'score', v: 1, target: 'enemy' }] } },
  'triple-threat': { name: 'Triple Threat', cost: 1, role: 'Mid', tags: ['fight'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'kills', n: 4, by: 120 }, effects: [{ stat: 'dmg', v: 0.4, ...T('owner', 75) }, { stat: 'cd', v: 0.25, ...T('owner', 75) }, { stat: 'refund', v: 0.3, ...T('owner', 75) }] },
  'called-shot': { name: 'Called Shot', cost: 2, role: 'Mid', tags: ['objective', 'fight'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'hold', s: 15 }, effects: [{ stat: 'tactic', tactic: { aggression: 1, focus: 'adc' }, ...T('team', 60) }, { stat: 'dmg', v: 0.04, ...T('team', 60) }, { stat: 'cd', v: 0.2, ...T('team', 60) }, { stat: 'cap', v: 0.35, ...T('team', 60) }] },
  kingslayer: { name: 'Kingslayer', cost: 3, gamble: true, role: 'Carry', tags: ['gamble'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'slot_kills', role: 'adc', n: 3, by: 180 }, effects: [{ stat: 'as', v: 1.5, target: 'owner' }, { stat: 'dmg', v: 0.25, target: 'owner' }, { stat: 'as', v: -0.55, target: 'enemy', slot: 'adc' }] },
  'second-wind': { name: 'Second Wind', cost: 1, role: 'Carry', tags: ['comeback'], art: 'boot', sky: 'dusk',
    trigger: { on: 'deaths', n: 3, by: 150 }, effects: [{ stat: 'respawn', v: -0.12, ...T('team', 45) }, { stat: 'shield', v: 0.12, ...T('team', 12) }, { stat: 'dmg', v: 0.06, ...T('owner', 75) }] },
  'hold-the-line': { name: 'Hold the Line', cost: 1, role: 'Support', tags: ['objective', 'comeback'], art: 'ward', sky: 'teal', repeat: true,
    trigger: { on: 'enemy_hold', s: 25 }, effects: [{ stat: 'contest', ...T('team', 30) }, { stat: 'cap', v: 0.45, ...T('team', 30) }, { stat: 'taken', v: -0.16, ...T('team', 30) }] },
  peel: { name: 'Peel', cost: 2, role: 'Support', tags: ['scale'], art: 'shield', sky: 'forest',
    trigger: { on: 'deaths', role: 'adc', n: 2, by: 150 }, effects: [{ stat: 'shield', v: 0.12, ...T('team', 10) }, { stat: 'taken_slot', v: -0.35, slot: 'adc', ...T('team', 45) }, { stat: 'tenacity', v: 0.35, ...T('team', 45) }] },
  // Trait and attribute cards (slot 2, and slot 3 for 70+)
  'lone-wolf': { name: 'Lone Wolf', cost: 3, gamble: true, tags: ['gamble'], art: 'bounty', sky: 'ember',
    trigger: { on: 'solo_kill', by: 35 }, effects: [{ stat: 'as', v: 1.8, target: 'owner' }, { stat: 'cd', v: 0.35, target: 'owner' }, { stat: 'ms', v: 0.25, target: 'owner' }], fail: { on: 'deadline', effects: [] } },
  'shake-it-off': { name: 'Shake It Off', cost: 1, tags: ['comeback'], art: 'shield', sky: 'dusk',
    trigger: { on: 'first_blood', us: false, by: 60 }, effects: [{ stat: 'dmg', v: 0.14, ...T('team', 60) }, { stat: 'taken', v: -0.1, ...T('team', 60) }, { stat: 'xp', v: 15, target: 'team' }] },
  'never-say-die': { name: 'Never Say Die', cost: 2, tags: ['comeback'], art: 'shield', sky: 'ember',
    trigger: { on: 'behind', x: 7, by: 150 }, effects: [{ stat: 'dmg', v: 0.12, ...T('team', 75) }, { stat: 'taken', v: -0.14, ...T('team', 75) }, { stat: 'respawn', v: -0.08, ...T('team', 45) }] },
  'call-it': { name: 'Call It', cost: 2, tags: ['objective', 'fight'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'hold', s: 25 }, effects: [{ stat: 'dmg', v: 0.1, ...T('team', 60) }, { stat: 'cd', v: 0.2, ...T('team', 60) }, { stat: 'next_score', v: 1, ...T('team', 60) }] },
  gatekeeper: { name: 'Gatekeeper', cost: 3, gamble: true, tags: ['gamble'], art: 'ward', sky: 'moss',
    trigger: { on: 'solo_capture', by: 150 }, effects: [{ stat: 'atk', v: 1.2, target: 'owner' }, { stat: 'crit', v: 0.5, target: 'owner' }, { stat: 'skill_crit', target: 'owner' }, { stat: 'contest', ...T('team', 45) }, { stat: 'cap', v: 0.5, ...T('team', 45) }] },
  'clean-sweep': { name: 'Clean Sweep', cost: 3, gamble: true, tags: ['gamble'], art: 'bounty', sky: 'ember',
    trigger: { on: 'fight_takedowns', n: 5, by: 180 }, effects: [{ stat: 'crit', v: 0.75, target: 'owner' }, { stat: 'skill_crit', target: 'owner' }, { stat: 'execute', v: 0.15, target: 'owner' }, { stat: 'lifesteal', v: 0.25, target: 'owner' }] },
  'dead-heat': { name: 'Dead Heat', cost: 2, tags: ['scale'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'close', t: 135, x: 2 }, effects: [{ stat: 'dmg', v: 0.09, ...T('team', 75) }, { stat: 'cap', v: 0.25, ...T('team', 75) }, { stat: 'ms', v: 0.08, ...T('team', 75) }] },
  'duelists-wager': { name: "Duelist's Wager", cost: 3, gamble: true, tags: ['gamble'], art: 'ward', sky: 'forest',
    trigger: { on: 'duel_won', by: 150 }, effects: [{ stat: 'atk', v: 2, target: 'owner' }, { stat: 'lifesteal', v: 0.4, target: 'owner' }], fail: { on: 'duel_lost', effects: [{ stat: 'respawn_add', v: 10, target: 'owner' }, { stat: 'score', v: 1, target: 'enemy' }] } },
  'closing-argument': { name: 'Closing Argument', cost: 2, tags: ['early', 'fight'], art: 'bounty', sky: 'olive',
    trigger: { on: 'ahead', x: 7, by: 150 }, effects: [{ stat: 'score', v: 1, target: 'team' }, { stat: 'ms', v: 0.12, ...T('team', 45) }, { stat: 'tick_rate', v: -0.12, ...T('team', 45) }] },
  'glass-cannon': { name: 'Glass Cannon', cost: 3, gamble: true, tags: ['gamble'], art: 'shield', sky: 'dusk',
    trigger: { on: 'kills', n: 5, by: 180 }, effects: [{ stat: 'atk', v: 2, target: 'owner' }, { stat: 'as', v: 2, target: 'owner' }, { stat: 'crit', v: 0.35, target: 'owner' }], upfront: [{ stat: 'max_hp', v: -0.4, target: 'owner' }] },
  'first-claim': { name: 'First Claim', cost: 1, tags: ['early', 'objective'], art: 'ward', sky: 'olive',
    trigger: { on: 'first_capture', by: 45 }, effects: [{ stat: 'dmg', v: 0.22, ...T('team', 60) }, { stat: 'cap', v: 0.5, ...T('team', 60) }, { stat: 'next_score', v: 1, ...T('team', 60) }] },
  'closing-time': { name: 'Closing Time', cost: 2, tags: ['objective'], art: 'bounty', sky: 'moss',
    trigger: { on: 'hold', s: 55 }, effects: [{ stat: 'score', v: 2, target: 'team' }, { stat: 'tick_rate', v: -0.12, ...T('team', 45) }, { stat: 'contest', ...T('team', 45) }] },
  'can-opener': { name: 'Can Opener', cost: 1, tags: ['draft'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'enemy_class', cls: 'Tank', n: 3 }, effects: [{ stat: 'vs_class', v: 0.25, cls: 'Tank', ...T('team', 75) }, { stat: 'cd', v: 0.15, ...T('team', 75) }] },
  'mage-hunter': { name: 'Mage Hunter', cost: 1, tags: ['draft'], art: 'shield', sky: 'teal',
    trigger: { on: 'enemy_class', cls: 'Mage', n: 3 }, effects: [{ stat: 'taken', v: -0.05, ...T('team', 75) }, { stat: 'tenacity', v: 0.4, ...T('team', 75) }, { stat: 'vs_class', v: 0.25, cls: 'Mage', ...T('team', 75) }] },
  // Personal cards: the effect sits on the holder only.
  executioner: { name: 'Executioner', cost: 2, tags: ['fight', 'scale'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'kills', n: 3, by: 150 }, effects: [{ stat: 'execute', v: 0.18, ...T('owner', 75) }, { stat: 'cd', v: 0.2, ...T('owner', 75) }] },
  bloodthirst: { name: 'Bloodthirst', cost: 1, tags: ['comeback', 'fight'], art: 'bounty', sky: 'dusk',
    trigger: { on: 'deaths', n: 3, by: 150 }, effects: [{ stat: 'lifesteal', v: 0.45, ...T('owner', 75) }, { stat: 'atk', v: 0.25, ...T('owner', 75) }, { stat: 'taken', v: -0.08, ...T('owner', 75) }] },
  momentum: { name: 'Momentum', cost: 1, tags: ['early', 'fight'], art: 'boot', sky: 'olive',
    trigger: { on: 'first_credited', n: 2, by: 75 }, effects: [{ stat: 'refund', v: 0.5, ...T('owner', 60) }, { stat: 'cd', v: 0.25, ...T('owner', 60) }, { stat: 'ms', v: 0.15, ...T('owner', 60) }] },
  unshakeable: { name: 'Unshakeable', cost: 1, tags: ['comeback'], art: 'shield', sky: 'teal',
    trigger: { on: 'behind', x: 6, by: 150 }, effects: [{ stat: 'taken', v: -0.28, ...T('owner', 75) }, { stat: 'tenacity', v: 0.65, ...T('owner', 75) }, { stat: 'ms', v: 0.15, ...T('owner', 75) }] },
  'giant-slayer': { name: 'Giant Slayer', cost: 1, tags: ['draft'], art: 'crosshair', sky: 'moss',
    trigger: { on: 'enemy_class', cls: 'Tank', n: 2 }, effects: [{ stat: 'vs_class', v: 0.35, cls: 'Tank', target: 'owner' }, { stat: 'execute', v: 0.12, target: 'owner' }] },
  // Wave-2 (batch 5): tuned values (2026-12-06); clean-sheet has no role — loadout assigns Mid/ADC holder via ATTR_CARDS.
  'cold-water': { name: 'Cold Water', cost: 1, tags: ['comeback'], art: 'shield', sky: 'dusk',
    trigger: { on: 'kill_streak', enemy: true, n: 4, by: 150 }, effects: [{ stat: 'dmg', v: -0.2, ...T('enemy', 60) }, { stat: 'respawn', v: 0.3, ...T('enemy', 45) }] },
  'dig-in': { name: 'Dig In', cost: 1, tags: ['comeback'], art: 'shield', sky: 'forest',
    trigger: { on: 'tf_loss_streak', n: 3 }, effects: [{ stat: 'taken', v: -0.16, ...T('team', 60) }, { stat: 'cap', v: 0.35, ...T('team', 60) }, { stat: 'shield', v: 0.12, ...T('team', 12) }] },
  'late-bloom': { name: 'Late Bloom', cost: 1, tags: ['comeback'], art: 'boot', sky: 'moss',
    trigger: { on: 'levels_behind', t: 135 }, effects: [{ stat: 'xp', v: 45, target: 'team' }, { stat: 'taken', v: -0.16, ...T('team', 60) }, { stat: 'tick_rate', v: -0.1, ...T('team', 60) }] },
  'clean-sheet': { name: 'Clean Sheet', cost: 1, roles: ['Mid', 'Carry'], tags: ['scale'], art: 'crosshair', sky: 'teal',
    trigger: { on: 'alive', t: 135 }, effects: [{ stat: 'dmg', v: 0.5, ...T('owner', 60) }, { stat: 'crit', v: 0.25, ...T('owner', 60) }, { stat: 'shield', v: 0.12, ...T('owner', 12) }] },
  'pit-sitter': { name: 'Pit Sitter', cost: 1, roles: ['Top', 'Jungle', 'Support'], tags: ['objective'], art: 'ward', sky: 'teal',
    trigger: { on: 'zone_dwell', s: 60 }, effects: [{ stat: 'taken', v: -0.3, ...T('owner', 60) }, { stat: 'cap', v: 0.45, ...T('team', 60) }, { stat: 'contest', ...T('team', 30) }] },
  'bell-lap': { name: 'Bell Lap', cost: 1, tags: ['scale'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'close', t: 150, x: 1 }, effects: [{ stat: 'dmg', v: 0.16, ...T('team', 45) }, { stat: 'ms', v: 0.12, ...T('team', 45) }, { stat: 'next_score', v: 1, ...T('team', 45) }] },
  'first-in': { name: 'First In', cost: 1, tags: ['fight'], art: 'bounty', sky: 'ember',
    trigger: { on: 'first_credited', n: 3, by: 180 }, effects: [{ stat: 'dmg', v: 0.4, ...T('owner', 60) }, { stat: 'cd', v: 0.2, ...T('owner', 60) }, { stat: 'ms', v: 0.12, ...T('owner', 60) }] },
  'blow-for-blow': { name: 'Blow for Blow', cost: 1, tags: ['fight'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'tf_draw', by: 180 }, effects: [{ stat: 'dmg', v: 0.14, ...T('team', 60) }, { stat: 'tenacity', v: 0.35, ...T('team', 60) }, { stat: 'shield', v: 0.12, ...T('team', 12) }] },
  'shell-cracker': { name: 'Shell Cracker', cost: 2, tags: ['fight', 'draft'], art: 'crosshair', sky: 'olive',
    trigger: { on: 'first_tf', t: 75, enemy_cls: 'Tank', enemy_n: 3 }, effects: [{ stat: 'vs_class', v: 0.4, cls: 'Tank', ...T('team', 75) }, { stat: 'cd', v: 0.2, ...T('team', 75) }, { stat: 'taken_range', v: -0.18, r: 5, ...T('team', 60) }] },
  'under-the-arc': { name: 'Under the Arc', cost: 2, tags: ['fight'], art: 'shield', sky: 'teal',
    trigger: { on: 'first_tf', t: 75 }, effects: [{ stat: 'taken_range', v: -0.22, r: 7, ...T('team', 60) }, { stat: 'tenacity', v: 0.4, ...T('team', 60) }, { stat: 'ms', v: 0.1, ...T('team', 60) }] },
  'flip-the-pit': { name: 'Flip the Pit', cost: 2, tags: ['comeback', 'objective'], art: 'ward', sky: 'moss',
    trigger: { on: 'enemy_hold', s: 40 }, effects: [{ stat: 'cap', v: 1.2, ...T('team', 60) }, { stat: 'dmg', v: 0.12, ...T('team', 60) }, { stat: 'contest', ...T('team', 60) }] },
  'old-grudge': { name: 'Old Grudge', cost: 2, tags: ['comeback', 'fight'], art: 'crosshair', sky: 'ember',
    trigger: { on: 'enemy_kills', n: 4, by: 180 }, effects: [{ stat: 'mark', v: 0.75, ...T('team', 60) }, { stat: 'dmg', v: 0.25, ...T('team', 60) }, { stat: 'cd', v: 0.2, ...T('team', 60) }] },
  'bodyguards-oath': { name: "Bodyguard's Oath", cost: 2, role: 'Support', tags: ['scale'], art: 'shield', sky: 'forest',
    trigger: { on: 'peel_saves', n: 3 }, effects: [{ stat: 'taken_slot', v: -0.55, slot: 'adc', ...T('team', 60) }, { stat: 'tenacity', v: 0.4, ...T('team', 60) }, { stat: 'shield', v: 0.15, ...T('team', 12) }] },
  'not-a-scratch': { name: 'Not a Scratch', cost: 2, tags: ['fight'], art: 'bounty', sky: 'olive',
    trigger: { on: 'tf_win', min_enemy: 3, max_us: 0, by: 210 }, effects: [{ stat: 'dmg', v: 0.25, ...T('team', 60) }, { stat: 'taken', v: -0.14, ...T('team', 60) }, { stat: 'score', v: 1, target: 'team' }] },
  'tempo': { name: 'Tempo', cost: 2, tags: ['early', 'scale'], art: 'boot', sky: 'teal',
    trigger: { on: 'median_level', n: 6 }, effects: [{ stat: 'dmg', v: 0.16, ...T('team', 60) }, { stat: 'ms', v: 0.14, ...T('team', 60) }, { stat: 'xp', v: 25, target: 'team' }] },
  'mixed-company': { name: 'Mixed Company', cost: 2, tags: ['fight', 'draft'], art: 'holder', sky: 'dusk',
    trigger: { on: 'first_tf', t: 105, our_classes: 5 }, effects: [{ stat: 'dmg', v: 0.18, ...T('team', 60) }, { stat: 'taken', v: -0.18, ...T('team', 60) }, { stat: 'xp', v: 20, target: 'team' }] },
  // Anh 18:08 KST: Second Act and No Vacancy are Career/arena only — not in live Manager.
  'backs-to-the-wall': { name: 'Backs to the Wall', cost: 2, tags: ['comeback'], art: 'shield', sky: 'ember',
    trigger: { on: 'score_pressure', x: 12, y: 5 }, effects: [{ stat: 'respawn_add', v: 5, ...T('enemy', 60) }, { stat: 'taken', v: -0.3, ...T('team', 60) }, { stat: 'cap', v: 0.4, ...T('team', 60) }] },
  'highest-rung': { name: 'Highest Rung', cost: 2, tags: ['scale', 'fight'], art: 'crosshair', sky: 'forest',
    trigger: { on: 'highest_level', t: 120 }, effects: [{ stat: 'dmg', v: 0.55, ...T('owner', 60) }, { stat: 'crit', v: 0.25, ...T('owner', 60) }, { stat: 'xp', v: 35, target: 'team' }] },
  // Signature cards: won with an award (grantSignature), one per player, the newest replaces the old (packages/career C-R-6).
  'pillar-of-the-split': { name: 'Pillar of the Split', cost: 3, signature: true, award: 'Split MVP', tags: ['fight'], art: 'holder', sky: 'forest',
    trigger: { on: 'fight', t: 105 }, effects: [{ stat: 'dmg', v: 0.8, ...T('owner', 90) }, { stat: 'taken', v: -0.35, ...T('owner', 90) }, { stat: 'refund', v: 0.35, ...T('owner', 90) }, { stat: 'dmg', v: 0.18, ...T('team', 90) }] },
  'finals-poise': { name: 'Finals Poise', cost: 3, signature: true, award: 'Finals MVP', tags: ['comeback'], art: 'shield', sky: 'ember',
    trigger: { on: 'first_capture', enemy: true, by: 90 }, effects: [{ stat: 'dmg', v: 0.45, ...T('team', 90) }, { stat: 'taken', v: -0.25, ...T('team', 90) }, { stat: 'respawn', v: -0.2, ...T('team', 60) }] },
  'crown-of-the-split': { name: 'Crown of the Split', cost: 3, signature: true, award: 'Split or Vernal title', tags: ['objective'], art: 'ward', sky: 'teal',
    trigger: { on: 'first_capture', by: 45 }, effects: [{ stat: 'dmg', v: 0.35, ...T('team', 90) }, { stat: 'taken', v: -0.2, ...T('team', 90) }, { stat: 'contest', ...T('team', 90) }, { stat: 'next_score', v: 2, ...T('team', 90) }] },
  'convergence-crown': { name: 'Convergence Crown', cost: 3, signature: true, award: 'Convergence title', tags: ['fight'], art: 'crosshair', sky: 'dusk',
    trigger: { on: 'close', t: 150, x: 1 }, effects: [{ stat: 'dmg', v: 0.5, ...T('team', 90) }, { stat: 'cd', v: 0.3, ...T('team', 90) }, { stat: 'respawn', v: 0.6, ...T('enemy', 60) }, { stat: 'next_score', v: 1, ...T('team', 90) }] },
};
export const CARD_IDS = Object.keys(CARDS);

// ---------- Ownership (CARD_PLAN §8): role card, then trait › best attribute, a third card at 70+; an award Signature takes the third slot (max 3) ----------
export const ROLE_CARDS = { Top: ['island-lord', 'untouchable'], Jungle: ['clear-speed', 'bounty-on-your-head'], Mid: ['triple-threat', 'called-shot'], Carry: ['kingslayer', 'second-wind'], Support: ['hold-the-line', 'peel'] };
export const TRAIT_CARD = { Aggressive: 'lone-wolf', 'Hot-headed': 'clean-sweep', 'Clutch performer': 'never-say-die', Shotcaller: 'call-it', 'Team player': 'gatekeeper', 'Ice cold': 'dead-heat', Professional: 'duelists-wager', Sharpshooter: 'closing-time' };
export const ATTR_CARDS = {
  // Wave-2 ids interleaved at the front of each list so they enter pools the same way as the locked set.
  aim: ['clean-sheet', 'first-in', 'highest-rung', 'first-claim', 'triple-threat', 'giant-slayer'],
  reflexes: ['cold-water', 'pit-sitter', 'shake-it-off', 'unshakeable'],
  execution: ['shell-cracker', 'old-grudge', 'bell-lap', 'executioner', 'closing-argument'],
  decision: ['under-the-arc', 'mixed-company', 'tempo', 'can-opener', 'mage-hunter', 'giant-slayer', 'dead-heat'],
  positioning: ['clean-sheet', 'flip-the-pit', 'pit-sitter', 'glass-cannon', 'bloodthirst', 'under-the-arc'],
  teamwork: ['dig-in', 'blow-for-blow', 'bodyguards-oath', 'gatekeeper'],
  aggression: ['first-in', 'not-a-scratch', 'old-grudge', 'lone-wolf', 'clean-sweep', 'momentum'],
  resilience: ['late-bloom', 'backs-to-the-wall', 'duelists-wager', 'unshakeable', 'hold-the-line', 'dig-in'],
  clutch: ['backs-to-the-wall', 'cold-water', 'never-say-die'],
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
  if (p.sig) out.push({ id: p.sig, rarity: 'signature' });
  return out;
}
/** Award a Signature card: a player holds one, the newest award replaces the old. */
export const grantSignature = (p, id) => { p.sig = id; };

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
    if (hold && !locks.includes(hold)) return `${CARDS[c.id].name} is locked to ${locks.join(' / ')}`;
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
/** Best legal loadout from a pool (every 1-3 card combination). */
export function bestLoadout(pool, used = [], plan, style) {
  const free = pool.filter(c => !used.includes(c.key));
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
  "island-lord": [0.6, 0.009, 0.015], "clear-speed": [0.5, 0.02, 0.032], "triple-threat": [0.58, 0.025, 0.04], "called-shot": [0.99, 0.018, 0.028], "second-wind": [0.62, 0.016, 0.026], "hold-the-line": [1.0, 0.019, 0.031], "peel": [0.88, 0.024, 0.038], "shake-it-off": [0.5, 0.018, 0.028], "never-say-die": [0.51, 0.025, 0.04], "call-it": [0.93, 0.025, 0.04], "dead-heat": [0.43, 0.019, 0.031], "closing-argument": [0.49, 0.019, 0.03], "first-claim": [0.5, 0.025, 0.04], "closing-time": [0.61, 0.02, 0.033], "can-opener": [0.31, 0.024, 0.038], "mage-hunter": [0.61, 0.018, 0.028], "executioner": [0.78, 0.023, 0.038], "bloodthirst": [0.91, 0.025, 0.04], "momentum": [0.49, 0.022, 0.035], "unshakeable": [0.61, 0.018, 0.028],   "giant-slayer": [0.82, 0.024, 0.038], "pillar-of-the-split": [1.0, 0.125, 0.125], "finals-poise": [0.5, 0.04, 0.04], "crown-of-the-split": [0.5, 0.015, 0.015], "convergence-crown": [0.27, 0.06, 0.06],
  // Gamble cards (2026-12-02, card-fit.mjs, 1600 games each, Common; rewards are fixed so Epic = Common). Measured as is, not clamped.
  "untouchable": [0.01, 0.003, 0.003], "bounty-on-your-head": [0.04, -0.046, -0.046], "kingslayer": [0.05, 0.004, 0.004], "lone-wolf": [0.18, 0.043, 0.043],
  "gatekeeper": [0.34, 0.055, 0.055], "clean-sweep": [0.74, 0.067, 0.067], "duelists-wager": [0.07, 0.004, 0.004], "glass-cannon": [0.2, -0.102, -0.102],
  // Wave-2: unmeasured — do not invent Likely % / winGain slopes.
};
export function winGain(c) {
  const row = CARD_STATS[c.id];
  if (!row) return 0;
  const [, lo, hi] = row;
  return c.rarity === 'epic' ? hi : c.rarity === 'rare' ? lo + (hi - lo) * 0.5 : lo;
}

// ---------- Sim spec ----------
// Score ticks and next_score stay unscaled (Anh).
const scaleV = (e, m) => (e.v == null || e.stat === 'score' || e.stat === 'next_score' ? e : { ...e, v: +(e.v * m).toFixed(3) });
/** Held card -> rarity-scaled effects. Gamble rewards are fixed. */
function scaled(c) {
  const d = CARDS[c.id], m = d.gamble ? 1 : RARITY[d.signature ? 'signature' : c.rarity].mult;
  return { trigger: d.trigger, effects: d.effects.map(e => scaleV(e, m)) };
}
/** Pool entry -> sim CardSpec (sim/cards.ts) plus the career fields the fast engine reads (rarity, pid). */
export const cardSpec = c => ({ id: c.id, owner: SLOTS[c.slot], ...scaled(c), ...(CARDS[c.id].repeat ? { repeat: true } : {}), ...(CARDS[c.id].fail ? { fail: CARDS[c.id].fail } : {}), ...(CARDS[c.id].upfront ? { upfront: CARDS[c.id].upfront } : {}), rarity: c.rarity, pid: c.pid });

/** Draft-time hint for a loaded card: Live (draft trigger met), Dead (can't fire), or Likely with the measured fire rate. */
export function triggerStatus(c, d, side) {
  const tr = CARDS[c.id].trigger, theirs = d.picks[1 - side];
  if (tr.on === 'enemy_class') {
    const have = theirs.filter(id => id && CHAMPS[id].cls === tr.cls).length, open = theirs.filter(id => !id).length;
    return have >= tr.n ? 'Live' : have + open < tr.n ? 'Dead' : 'Pending';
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
  'solo kill': 'The killing blow, with no assists on the kill.',
  'solo capture': 'Holder is the only ally on the point, and an enemy stood on it within the last 10 s.',
  duel: 'The first death involving the holder where neither side had an assist. Killing the enemy wins it, dying loses it. It resolves once.',
  credited: 'Counted on the takedown (damage or assist threshold met when the enemy dies).',
};
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pct = v => `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`;
const ROLE_OF = { top: 'Top', jungle: 'Jungle', mid: 'Mid', adc: 'Carry', support: 'Support' };
const whenText = t => whenBase(t) + (t.by != null ? ` before ${clock(t.by)}` : '');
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
    case 'solo_kill': return 'Holder scores a [[solo kill]]';
    case 'kills_before_death': return `Holder reaches ${t.n} kills before dying`;
    case 'fight_takedowns': return `Holder gets ${t.n} takedowns in one [[teamfight]]`;
    case 'duel_won': return 'Holder wins their first [[duel]]';
    case 'slot_kills': return `Holder kills the enemy ${ROLE_OF[t.role]} ${t.n} times`;
    case 'solo_capture': return 'Holder makes a [[solo capture]] of a contested point';
    case 'claim_deny': return 'We [[deny]] an enemy [[claim window]]';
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
    case 'score': return `+${e.v} point${e.v === 1 ? '' : 's'}`;
    case 'next_score': return `next [[claim window]] scores +${e.v} extra point${e.v === 1 ? '' : 's'}`;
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
  }
  return '';
}
const durText = e => (e.stat === 'score' || e.stat === 'xp' ? '' : e.dur == null ? ' for the game' : ` for ${e.dur} s`);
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
const FAIL_IF = { deadline: f => `not met before ${clock(f.by)}`, holder_death: f => `the holder dies${f.until != null ? ` before ${clock(f.until)}` : ''}`, duel_lost: () => 'the holder loses the duel' };
function failText(d) {
  const f = d.fail, up = d.upfront;
  if (!f && !up) return '';
  const parts = [];
  if (up) parts.push(`Risk: ${thenText(up).replace(/^./, c => c.toLowerCase())}, met or not`);
  if (f) parts.push(`Fails if ${FAIL_IF[f.on]({ ...f, by: d.trigger.by })}${f.effects.length ? `: ${thenText(f.effects).replace(/^./, c => c.toLowerCase())}${f.repeat ? ' each time' : ''}` : ''}`);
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
export const RENAMED_CARDS = { stubborn: 'untouchable', 'bounty-hunter': 'bounty-on-your-head', hypercarry: 'kingslayer', 'spoils-of-war': 'lone-wolf', 'press-the-claim': 'gatekeeper', 'blood-in-the-water': 'clean-sweep', 'long-game': 'duelists-wager', 'last-stand': 'glass-cannon' };
/** Rewrite 'pid:cardId' keys in resting maps and series Fearless lists to the new ids; keys of ids that no longer exist are dropped. */
export function renameCardIds(W) {
  const key = k => { const [pid, id] = k.split(':'), nid = RENAMED_CARDS[id] ?? id; return CARDS[nid] ? `${pid}:${nid}` : null; };
  for (const t of W.teams ?? []) if (t.rest) t.rest = Object.fromEntries(Object.entries(t.rest).flatMap(([k, n]) => (key(k) ? [[key(k), n]] : [])));
  for (const s of Object.values(W.series ?? {})) for (const tid in s.cards ?? {}) s.cards[tid] = s.cards[tid].map(key).filter(Boolean);
  return W;
}
