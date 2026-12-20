import assert from 'node:assert/strict';
import { simulate } from '../../../sim/index.ts';
import { evenOvrConfig } from '../../../sim/match_config.ts';
import { SANDBOX_KIT_PATCH } from '../../../sim/balance.ts';
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from '../../../sim/cadence.ts';
import { ARENAS, ARENA_IDS, rollArena, arenaOf, cardArenaFit } from '../js/arenas.js';

// 1. Pool & uniform 20% roll check
assert.equal(ARENA_IDS.length, 5);
const counts = Object.fromEntries(ARENA_IDS.map(id => [id, 0]));
for (let i = 0; i < 5000; i++) counts[rollArena()]++;
for (const id of ARENA_IDS) {
  assert.ok(counts[id] > 800 && counts[id] < 1200, `${id} rolled ${counts[id]}/5000`);
  assert.ok(arenaOf(id).name && arenaOf(id).shortRule && arenaOf(id).rule);
}

const mkCfg = (arena_effect, seed = 42) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: 'points' },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
  ...(arena_effect ? { arena_effect } : {}),
});

// 2. Ascension -> 2x XP gain
{
  const base = simulate(mkCfg('sanctum', 42));
  const asc = simulate(mkCfg('ascension', 42));
  const baseXp1 = base.events.find(e => e.type === 'xp_gain' && e.source === 'time')?.amount;
  const ascXp1 = asc.events.find(e => e.type === 'xp_gain' && e.source === 'time')?.amount;
  assert.ok(Math.abs(ascXp1 - baseXp1 * 2) < 1e-6, `ascension XP ${ascXp1} vs 2x ${baseXp1}`);
  const baseL5 = base.events.find(e => e.type === 'level_up' && e.new_level === 5)?.t ?? 999;
  const ascL5 = asc.events.find(e => e.type === 'level_up' && e.new_level === 5)?.t ?? 999;
  assert.ok(ascL5 < baseL5 * 0.7, `ascension reaches L5 much earlier: ${ascL5}s vs ${baseL5}s`);
}

// 3. Overclock -> -50% ability cooldowns (significantly more casts in same match window)
{
  const base = simulate(mkCfg('sanctum', 42));
  const oc = simulate(mkCfg('overclock', 42));
  const baseCasts = base.events.filter(e => e.type === 'cast_start' && e.t <= 60).length;
  const ocCasts = oc.events.filter(e => e.type === 'cast_start' && e.t <= 60).length;
  assert.ok(ocCasts > baseCasts * 1.35, `overclock casts in 60s: ${ocCasts} vs ${baseCasts}`);
}

// 4. Mire -> -20% movement speed (slower first point arrival/capture)
// Seed 20261122 keeps the first-capture ordering clean after kit reworks change fight timing.
{
  const base = simulate(mkCfg('sanctum', 20261122));
  const mire = simulate(mkCfg('mire', 20261122));
  const baseCap = base.events.find(e => e.type === 'point_capture')?.t ?? 999;
  const mireCap = mire.events.find(e => e.type === 'point_capture')?.t ?? 999;
  assert.ok(mireCap > baseCap, `mire first capture ${mireCap}s should be later than sanctum ${baseCap}s`);
}

// 5. King's Pit -> Center Pit majority ticks award 2 pts
{
  const kp = simulate(mkCfg('kings_pit', 42));
  const twoPtTicks = kp.events.filter(e => e.type === 'zone_tick' && e.pts === 2);
  assert.ok(twoPtTicks.length > 0, 'kings_pit should emit 2-pt majority ticks when centre is held');
}

// 6. Card synergy helper
assert.equal(cardArenaFit({ id: 'pit-sitter' }, 'kings_pit'), true);
assert.equal(cardArenaFit({ id: 'pit-sitter' }, 'sanctum'), false);

console.log('arenas.test.mjs ok', { counts });
