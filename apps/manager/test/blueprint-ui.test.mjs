// Phase 4 verification: manager blueprint definitions, resolver, engine bridge, and diagnostics.
import assert from 'node:assert/strict';
import { DOCTRINE_DEFAULT_BLUEPRINTS as SIM_DEFAULTS } from '../../../sim/strategy.ts';
import {
  DOCTRINE_IDS,
  DOCTRINE_DEFAULT_BLUEPRINTS,
  SPACING_OPTIONS,
  POSTURE_OPTIONS,
  PATIENCE_OPTIONS,
  PEEL_OPTIONS,
  CONVERGENCE_OPTIONS,
  SLOT_POSITION_OPTIONS,
  SLOT_TARGET_OPTIONS,
  SLOT_ULT_OPTIONS,
  resolvePlanBlueprint,
} from '../js/strategy.js';
import { clonePlan } from '../js/data.js';
import { simStrategy, runFull } from '../js/engine.ts';
import { fastMatch } from '../js/fastsim.js';

const mkPlayer = (id, role, champ, v = 65) => ({
  id, name: id, role, champ, prof: 0.9,
  aim: v, reflexes: v, execution: v, decision: v, positioning: v, teamwork: v,
  aggression: 60, resilience: 60, clutch: 60,
});

const PICKS = ['brannoch', 'sedge', 'kerrig', 'huntress', 'ysol'];
const mkTeam = (tag, plan) => ({
  name: tag,
  plan,
  coach: 10,
  lineup: ['Top', 'Jungle', 'Mid', 'Carry', 'Support'].map((r, i) => mkPlayer(`${tag}-${i}`, r, PICKS[i])),
});

// 1. UI option lists exist and contain expected values.
{
  assert.deepEqual(SPACING_OPTIONS.map(([v]) => v), ['tight', 'balanced', 'wide']);
  assert.deepEqual(POSTURE_OPTIONS.map(([v]) => v), ['engage', 'front_to_back', 'kite_back']);
  assert.deepEqual(PATIENCE_OPTIONS.map(([v]) => v), ['instant', 'wait_cc', 'counter_engage']);
  assert.deepEqual(PEEL_OPTIONS.map(([v]) => v), ['none', 'carry_only', 'full']);
  assert.deepEqual(CONVERGENCE_OPTIONS.map(([v]) => v), ['loose', 'standard', 'hard']);
  assert.deepEqual(SLOT_POSITION_OPTIONS.map(([v]) => v), ['auto', 'frontline', 'flank_north', 'flank_south', 'backline_safe', 'backline_aggro', 'bodyguard']);
  assert.deepEqual(SLOT_TARGET_OPTIONS.map(([v]) => v), ['auto', 'team_focus', 'nearest_safe', 'priority_slot', 'lowest_hp', 'cc_target', 'peel_carry']);
  assert.deepEqual(SLOT_ULT_OPTIONS.map(([v]) => v), ['auto', 'open_fight', 'follow_cc', 'sync_ally', 'stagger', 'peel_save', 'execute']);
  console.log('✓ UI option lists match schema');
}

// 2. DOCTRINE_DEFAULT_BLUEPRINTS mirrors sim/strategy.ts 1:1 & resolvePlanBlueprint works across all 4 doctrines.
{
  for (const docId of DOCTRINE_IDS) {
    assert.deepEqual(
      DOCTRINE_DEFAULT_BLUEPRINTS[docId],
      SIM_DEFAULTS[docId],
      `Manager default blueprint for ${docId} must mirror sim/strategy.ts`,
    );
    const resolved = resolvePlanBlueprint({ doctrine: docId });
    assert.deepEqual(resolved, SIM_DEFAULTS[docId], `resolvePlanBlueprint default mismatch for ${docId}`);
  }

  // Overrides + legacy duties merge cleanly.
  const custom = resolvePlanBlueprint({
    doctrine: 'hold_the_pit',
    duties: { top: 'north', jungle: 'roam' },
    blueprint: {
      spacing: 'wide',
      posture: 'kite_back',
      engage_patience: 'wait_cc',
      peel_priority: 'carry_only',
      focus_convergence: 'loose',
      slots: {
        top: { position: 'flank_north', target: 'priority_slot', priority_slot: 'mid', ult: 'open_fight' },
        jungle: { map_duty: 'south', ult: 'sync_ally', sync_slot: 'top' },
        support: { position: 'bodyguard', bodyguard_slot: 'mid' },
      },
    },
  });
  assert.equal(custom.spacing, 'wide');
  assert.equal(custom.posture, 'kite_back');
  assert.equal(custom.engage_patience, 'wait_cc');
  assert.equal(custom.peel_priority, 'carry_only');
  assert.equal(custom.focus_convergence, 'loose');
  assert.equal(custom.slots.top.map_duty, 'north', 'legacy plan.duties should apply when slot.map_duty is unset');
  assert.equal(custom.slots.top.position, 'flank_north');
  assert.equal(custom.slots.top.target, 'priority_slot');
  assert.equal(custom.slots.top.priority_slot, 'mid');
  assert.equal(custom.slots.jungle.map_duty, 'south', 'slot.map_duty should override legacy plan.duties');
  assert.equal(custom.slots.jungle.ult, 'sync_ally');
  assert.equal(custom.slots.jungle.sync_slot, 'top');
  assert.equal(custom.slots.support.bodyguard_slot, 'mid');
  // Uncustomized slots still inherit hold_the_pit defaults
  assert.equal(custom.slots.adc.position, 'backline_safe');
  assert.equal(custom.slots.adc.ult, 'execute');
  console.log('✓ resolvePlanBlueprint defaults & overrides passed for all 4 doctrines');
}

// 3. clonePlan deep-clones blueprint overrides.
{
  const orig = {
    doctrine: 'hunt',
    duties: { top: 'north' },
    rules: ['ahead_fortress'],
    blueprint: { spacing: 'wide', slots: { top: { position: 'flank_south', priority_slot: 'mid' } } },
  };
  const copy = clonePlan(orig);
  copy.blueprint.spacing = 'tight';
  copy.blueprint.slots.top.position = 'frontline';
  assert.equal(orig.blueprint.spacing, 'wide');
  assert.equal(orig.blueprint.slots.top.position, 'flank_south');
  console.log('✓ clonePlan deep-clones blueprint');
}

// 4. simStrategy() forwards plan.blueprint into SideStrategy.
{
  const bp = {
    spacing: 'wide',
    posture: 'kite_back',
    slots: { adc: { position: 'backline_safe', target: 'nearest_safe' } },
  };
  const withBp = simStrategy(mkTeam('Blue', { doctrine: 'siege', blueprint: bp }));
  assert.deepEqual(withBp.blueprint, bp, 'simStrategy should forward plan.blueprint');

  const withoutBp = simStrategy(mkTeam('Red', { doctrine: 'hunt' }));
  assert.equal('blueprint' in withoutBp, false, 'simStrategy should omit blueprint when absent');
  console.log('✓ simStrategy forwards plan.blueprint');
}

// 5. runFull() returns populated diagnostics: [blue, red]; fastMatch() returns diagnostics: null.
{
  const tA = mkTeam('Blue', {
    doctrine: 'hold_the_pit',
    blueprint: { spacing: 'wide', posture: 'front_to_back', peel_priority: 'full' },
  });
  const tB = mkTeam('Red', {
    doctrine: 'hunt',
    blueprint: { spacing: 'tight', posture: 'engage', focus_convergence: 'hard' },
  });
  const sum = runFull(tA, tB, 12345);
  assert.ok(Array.isArray(sum.diagnostics) && sum.diagnostics.length === 2, 'runFull should return diagnostics: [blue, red]');
  const FIELDS = [
    'avg_allies_hit_per_enemy_aoe',
    'ult_overlaps',
    'ult_combos_landed',
    'deaths_holding_r',
    'carry_pressure_s',
    'peel_saves',
    'focus_convergence_pct',
  ];
  for (const side of [0, 1]) {
    const d = sum.diagnostics[side];
    assert.ok(d && typeof d === 'object', `diagnostics[${side}] should be an object`);
    for (const f of FIELDS) {
      assert.equal(typeof d[f], 'number', `diagnostics[${side}].${f} should be a number`);
      assert.ok(Number.isFinite(d[f]) && d[f] >= 0, `diagnostics[${side}].${f} should be finite and >= 0 (got ${d[f]})`);
    }
    assert.ok(d.focus_convergence_pct <= 1, `focus_convergence_pct should be <= 1 (got ${d.focus_convergence_pct})`);
  }

  const fast = fastMatch(tA, tB, 12345);
  assert.equal(fast.diagnostics, null, 'fastMatch should include diagnostics: null');
  console.log('✓ runFull diagnostics & fastMatch shape parity passed');
}
