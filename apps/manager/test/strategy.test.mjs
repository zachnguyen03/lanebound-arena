// Verifies deep in-game strategy: rock-paper-scissors counterplay, comp synergy swing,
// conditional rules, and deterministic live coaching order branching.
import assert from 'node:assert/strict';
import { simulate } from '../../../sim/simulate.js';
import { compFitScore } from '../../../sim/strategy.js';
import { matchConfig, runFull, resummarizeConfig } from '../js/engine.ts';
import { CHAMPS, CHAMP_IDS, PLAN_PRESETS, ROLES, clonePlan } from '../js/data.js';

const mkPlayer = (id, role, champ, v = 65) => ({
  id, name: id, role, champ, prof: 0.9,
  aim: v, reflexes: v, execution: v, decision: v, positioning: v, teamwork: v, aggression: 60, resilience: 60, clutch: 60,
});

const BALANCED_PICKS = ['brannoch', 'sedge', 'kerrig', 'huntress', 'ysol'];
const SIEGE_PICKS = ['brannoch', 'saelo', 'kerrig', 'huntress', 'ysol']; // Tank + Enchanter + Mage + Marksman + Enchanter

const mkTeam = (tag, picks, plan) => ({
  name: tag,
  plan,
  coach: 10,
  lineup: ['Top', 'Jungle', 'Mid', 'Carry', 'Support'].map((r, i) => mkPlayer(`${tag}-${i}`, r, picks[i])),
});

// 1. Deterministic live order branching: past [0..T-1] is identical, future branches at T.
{
  const teamA = mkTeam('Blue', BALANCED_PICKS, { doctrine: 'hold_the_pit', posture: 'balanced', focus: 'auto', protect: true });
  const teamB = mkTeam('Red', BALANCED_PICKS, { doctrine: 'hold_the_pit', posture: 'balanced', focus: 'auto', protect: true });
  const cfg0 = matchConfig(teamA, teamB, 424242);
  const r0 = simulate(cfg0);

  const T = 200; // t = 20.0s
  const cfg1 = {
    ...cfg0,
    strategy: {
      ...cfg0.strategy,
      live_orders: [
        { tick: T, team: 'blue', kind: 'shout', shout: 'all_in_pit' },
        { tick: T + 10, team: 'blue', kind: 'pivot', patch: { doctrine: 'hunt', aggression: 1 } },
      ],
    },
  };
  const r1 = simulate(cfg1);

  const before0 = r0.events.filter(e => e.tick < T);
  const before1 = r1.events.filter(e => e.tick < T);
  assert.deepEqual(before1, before0, 'Live order must not alter any event before its tick');

  const shoutEv = r1.events.find(e => e.type === 'strategy_shout' && e.tick === T);
  const shiftEv = r1.events.find(e => e.type === 'strategy_shift' && e.tick === T + 10);
  assert.ok(shoutEv, 'Live shout event should fire at scheduled tick');
  assert.ok(shiftEv && shiftEv.doctrine === 'hunt', 'Live pivot event should fire at scheduled tick');
  assert.notEqual(r0.digest, r1.digest, 'Live coaching orders should diverge the match outcome/events');

  const sum1 = resummarizeConfig(cfg1, teamA, teamB);
  assert.ok(sum1.strategy && sum1.strategy.shouts >= 1 && sum1.strategy.shifts >= 1, 'Summary should track live shifts and shouts');
  console.log('✓ Deterministic live order branching passed');
}

// 2. Conditional auto-pivot rules fire at the expected time.
{
  const teamA = mkTeam('Blue', BALANCED_PICKS, { doctrine: 'hold_the_pit', posture: 'balanced', rules: ['early_to_starve'] });
  const teamB = mkTeam('Red', BALANCED_PICKS, { doctrine: 'hold_the_pit', posture: 'balanced' });
  const sum = runFull(teamA, teamB, 7777);
  const ruleEv = sum.events.find(e => e.type === 'strategy_shift' && e.side === 0 && e.source === 'rule');
  assert.ok(ruleEv && ruleEv.doctrine === 'starve', 'Conditional rule should fire and shift doctrine to starve');
  assert.equal(sum.strategy.end[0], 'starve', 'Ending doctrine should reflect triggered rule');
  console.log('✓ Conditional rule auto-pivot passed');
}

// 3. Rock-paper-scissors counterplay win-rate swing (even teams, 100 games per pair: 30 was too few to tell 66% from 61%).
{
  const N = 100;
  const pairs = [
    ['hold_the_pit', 'hunt'],
    ['hunt', 'starve'],
    ['starve', 'hold_the_pit'],
  ];
  let totalWins = 0, totalGames = 0;
  for (const [winnerDoc, loserDoc] of pairs) {
    let wins = 0;
    for (let i = 0; i < N; i++) {
      // Alternate blue/red side to cancel side bias
      const blueIsCounter = i % 2 === 0;
      const tA = mkTeam('A', BALANCED_PICKS, { doctrine: blueIsCounter ? winnerDoc : loserDoc, posture: 'balanced' });
      const tB = mkTeam('B', BALANCED_PICKS, { doctrine: blueIsCounter ? loserDoc : winnerDoc, posture: 'balanced' });
      const sum = runFull(tA, tB, 10000 + i * 37 + pairs.indexOf(pairs.find(p => p[0] === winnerDoc)));
      if ((blueIsCounter && sum.winner === 0) || (!blueIsCounter && sum.winner === 1)) wins++;
    }
    const pct = Math.round((wins / N) * 100);
    console.log(`  Counter matchup ${winnerDoc} vs ${loserDoc}: ${wins}/${N} (${pct}%)`);
    totalWins += wins;
    totalGames += N;
  }
  const overallPct = Math.round((totalWins / totalGames) * 100);
  console.log(`✓ Overall counter-doctrine win rate: ${totalWins}/${totalGames} (${overallPct}%)`);
  assert.ok(overallPct >= 62, `Expected counter doctrine to win >= 62%, got ${overallPct}%`);
}

// 4. Comp synergy win-rate swing (Siege comp on Siege vs same comp mismatched on Hunt, 40 games).
{
  const fitSiege = compFitScore(SIEGE_PICKS, 'siege');
  const fitHunt = compFitScore(SIEGE_PICKS, 'hunt');
  assert.ok(fitSiege >= 85 && fitHunt <= 65, `Expected clear comp fit gap, got siege=${fitSiege}, hunt=${fitHunt}`);
  const N = 30;
  let siegeWins = 0;
  for (let i = 0; i < N; i++) {
    const blueSiege = i % 2 === 0;
    const tA = mkTeam('A', SIEGE_PICKS, { doctrine: blueSiege ? 'siege' : 'hunt', posture: 'balanced' });
    const tB = mkTeam('B', SIEGE_PICKS, { doctrine: blueSiege ? 'hunt' : 'siege', posture: 'balanced' });
    const sum = runFull(tA, tB, 20000 + i * 53);
    if ((blueSiege && sum.winner === 0) || (!blueSiege && sum.winner === 1)) siegeWins++;
  }
  const pct = Math.round((siegeWins / N) * 100);
  console.log(`✓ Comp synergy (Siege ${fitSiege}% fit vs Hunt ${fitHunt}% fit): ${siegeWins}/${N} (${pct}%)`);
  assert.ok(pct >= 60, `Expected high comp fit to win >= 60%, got ${pct}%`);
}

// 5. Starve must beat Fortress on its own, with the shipped presets (rules included) and varied drafts:
//    the triangle average above hid a 29% matchup.
{
  const N = 80, byRole = ROLES.map(r => CHAMP_IDS.filter(c => CHAMPS[c].roles[0] === r));
  let wins = 0;
  for (let i = 0; i < N; i++) {
    const mine = byRole.map((l, r) => l[(i * (r + 1) + r) % l.length]);
    const theirs = byRole.map((l, r) => l[(i * (r + 1) + r + 1 + (i % (l.length - 1))) % l.length]);
    const starve = mkTeam('S', mine, clonePlan(PLAN_PRESETS.split)), fort = mkTeam('F', theirs, clonePlan(PLAN_PRESETS.standard));
    const blue = i % 2 === 0;
    if (runFull(blue ? starve : fort, blue ? fort : starve, 30000 + i * 41).winner === (blue ? 0 : 1)) wins++;
  }
  console.log(`✓ Split map vs Standard: ${wins}/${N} (${Math.round(wins / N * 100)}%)`);
  assert.ok(wins / N > 0.5, `Map Starve should beat Pit Fortress, won ${wins}/${N}`);
}
