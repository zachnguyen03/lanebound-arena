// Tests multi-lever Dota/League-style balance patches:
// 8-10 champions (nerfs, buffs, power-shift adjustments), 4-5 kit-aware before->after changes per champion,
// stat-driven diagnosis (WR, presence, DPM, taken/m, heal/m), engine kitPatch application, and legacy compatibility.
import assert from 'node:assert/strict';
import { createWorld, setUserTeam, newPatch, patchStats, metaValue, modPower, formatModSummary } from '../js/career.js';
import { kitPatch, effectiveChamp } from '../js/engine.ts';
import { CHAMP_IDS, CHAMPS } from '../js/data.js';
import { KITS } from '../../../data/champions/kits.ts';

let seed = 424242;
const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// 1. Stat-driven diagnosis: feed a patch where Huntress (Marksman) has 90% WR + massive DPM,
//    and Wenna (Enchanter) has 15% WR + low heal/m.
{
  const W = createWorld();
  setUserTeam(W, W.teams.find(t => t.tier === 0).id);
  W.comps.t0 = { tier: 0 };
  const compKey = 't0';
  W.patch ??= { id: '26.1', year: W.year, day: W.day, mods: {}, meta: {}, notes: [] };
  const pt = W.patch.id;
  const others = CHAMP_IDS.filter(id => id !== 'huntress' && id !== 'wenna');

  for (let i = 0; i < 20; i++) {
    const huntressWins = i < 18; // 90% WR
    const bluePicks = [others[0], others[1], others[2], 'huntress', others[3]];
    const redPicks = [others[4], others[5], others[6], others[7], 'wenna'];
    const winner = huntressWins ? 'A' : 'B';
    W.games.push({
      id: 9000 + i, comp: compKey, year: W.year, day: W.day, blue: 'A', red: 'B', winner, dur: 180,
      picks: [bluePicks, redPicks], bans: [[], []], pt,
      pl: [
        // [pid, champ, k, d, a, obj, dmg, rating, taken, heal]
        ['p0', bluePicks[0], 2, 4, 6, 30, 5000, 6.0, 8000, 0],
        ['p1', bluePicks[1], 3, 4, 7, 45, 6000, 6.2, 7500, 0],
        ['p2', bluePicks[2], 4, 3, 7, 40, 7200, 6.5, 5800, 0],
        ['p3', 'huntress', 12, 1, 9, 40, 12500, 9.2, 3200, 0], // huge DPM & KDA
        ['p4', bluePicks[4], 2, 3, 12, 20, 4800, 6.4, 5200, 1800],
        ['p5', redPicks[0], 2, 5, 5, 25, 4800, 5.5, 8100, 0],
        ['p6', redPicks[1], 3, 5, 5, 40, 5600, 5.4, 7600, 0],
        ['p7', redPicks[2], 3, 5, 6, 35, 6500, 5.6, 5900, 0],
        ['p8', redPicks[3], 4, 4, 6, 35, 6800, 5.7, 3800, 0],
        ['p9', 'wenna', 0, 7, 4, 10, 2600, 3.8, 5200, 700], // struggling enchanter
      ],
    });
  }

  // Verify patchStats aggregates taken & heal telemetry
  const st = patchStats(W, pt);
  assert.equal(st.rows.huntress.picks, 20);
  assert.equal(st.rows.huntress.win, 0.9);
  assert.ok(st.rows.huntress.dmgPm > 4000, `huntress dmgPm=${st.rows.huntress.dmgPm}`);
  assert.ok(st.rows.wenna.healPm > 200, `wenna healPm=${st.rows.wenna.healPm}`);
  assert.ok(st.rows.huntress.takenPm > 1000, `huntress takenPm=${st.rows.huntress.takenPm}`);

  const p = newPatch(W, rng);
  assert.ok(p.notes.length >= 8 && p.notes.length <= 10, `8-10 champions patched, got ${p.notes.length}`);

  const hNote = p.notes.find(n => n.id === 'huntress');
  assert.ok(hNote, '90% WR Huntress must be patched');
  assert.equal(hNote.kind, 'nerf');
  assert.equal(hNote.severity, 'hard', '90% WR Huntress gets a hard nerf');
  assert.equal(hNote.changes.length, 5, `hard nerf has 5 adjustments, got ${hNote.changes.length}`);
  assert.ok(hNote.changes.every(c => c.dir === -1 && c.before !== c.after && c.text.includes('→')), 'every nerf line shows before → after');
  assert.ok(hNote.reason.includes('90% WR'), `reason mentions 90% WR: ${hNote.reason}`);

  // Verify all 3 categories exist (nerf, buff, adjust)
  assert.ok(p.notes.some(n => n.kind === 'nerf'), 'has nerfs');
  assert.ok(p.notes.some(n => n.kind === 'buff'), 'has buffs');
  const adjs = p.notes.filter(n => n.kind === 'adjust');
  assert.equal(adjs.length, 2, 'has 2 power-shift adjustments');
  for (const a of adjs) {
    assert.equal(a.dir, 0);
    assert.ok(a.changes.length >= 4 && a.changes.length <= 5, `adjust has 4-5 changes, got ${a.changes.length}`);
    assert.ok(a.changes.some(c => c.dir < 0) && a.changes.some(c => c.dir > 0), 'adjust has both nerfs and buffs');
  }

  // Every patched champion gets 4-5 valid kit-aware changes
  for (const n of p.notes) {
    assert.ok(n.changes.length >= 4 && n.changes.length <= 5, `${n.id} has 4-5 changes, got ${n.changes.length}`);
    for (const c of n.changes) {
      assert.notEqual(c.before, c.after, `${n.id} ${c.lever} before !== after`);
      assert.ok(c.text.includes('→'), `${n.id} ${c.lever} uses arrow`);
      // Verify skill levers only target abilities that actually have that property
      const m = c.lever.match(/^(q|w|r)_(dmg|heal|shield|cc|dr)$/);
      if (m) {
        const ab = KITS[n.id][m[1].toUpperCase()];
        if (m[2] === 'dmg') assert.ok(ab.damage && ab.damage !== 'none', `${n.id}.${m[1]} has damage`);
        if (m[2] === 'heal') assert.ok(ab.heal, `${n.id}.${m[1]} has heal`);
        if (m[2] === 'shield') assert.ok(ab.shield || (n.id === 'wenna' && m[1] === 'w'), `${n.id}.${m[1]} has shield`);
        if (m[2] === 'cc') assert.ok(ab.cc?.length || ab.slow, `${n.id}.${m[1]} has cc/slow`);
      }
    }
  }

  // Verify kitPatch applies Huntress's mods to the actual sim config
  const kpBase = kitPatch({});
  const kpPatched = kitPatch(W.patch.mods);
  const effBase = effectiveChamp('huntress', {});
  const effPatched = effectiveChamp('huntress', W.patch.mods);
  assert.ok(kpPatched.huntress, 'kitPatch contains huntress');
  assert.ok(metaValue(W.patch.mods.huntress) < 0, 'hard-nerfed huntress has negative metaValue');
  assert.ok(modPower(W.patch.mods.huntress) < 0, 'hard-nerfed huntress has negative modPower');
  assert.ok(formatModSummary(W.patch.mods.huntress, 3).length >= 3, 'formatModSummary returns top levers');
  // At least one base stat or skill CD/damage visibly moved
  const changedAny =
    effPatched.l1.atk !== effBase.l1.atk ||
    effPatched.l1.as !== effBase.l1.as ||
    effPatched.l1.hp !== effBase.l1.hp ||
    effPatched.Q.CD_s !== effBase.Q.CD_s ||
    effPatched.W.CD_s !== effBase.W.CD_s ||
    effPatched.R.CD_s !== effBase.R.CD_s ||
    effPatched.Q.damage?.base !== effBase.Q.damage?.base ||
    effPatched.R.damage?.base !== effBase.R.damage?.base;
  assert.ok(changedAny, 'effectiveChamp reflects applied patch levers');
  assert.ok(kpBase, 'base kitPatch works');
}

// 2. Legacy { hp, atk, cd } calibration preserved identically
{
  const leg = { hp: 0.1, atk: -0.05, cd: -0.1 };
  assert.equal(metaValue(leg), Math.round(((0.1 - 0.05 - (-0.1) * 0.6) * 0.5) * 1000) / 1000);
  assert.ok(Math.abs(modPower(leg) - (0.1 - 0.05 - (-0.1))) < 1e-9);
}

console.log('patch-complex ok');
