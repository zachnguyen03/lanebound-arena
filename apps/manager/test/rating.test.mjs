// Run: npx tsx apps/manager/test/rating.test.mjs
// Role/class-relative rating system: baseline fairness, facet activation, outcome independence,
// fast-engine class balance, shrinkage, and calibration metadata.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAMPS } from '../js/data.js';
import { CLASS_MEANS, CLASS_RATING_PROFILES, RATING_CENTER, shrinkRating, shrinkRatingSum } from '../js/engine.ts';
import { rateMatchPlayer } from '../../../packages/match-contract/src/rating.js';
import { fastMatch } from '../js/fastsim.js';
import { game } from './fit.mjs';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, msg ?? `${a} vs ${b} (tol ${tol})`);
const baselineInput = (key, profile, z = 0) => {
  const [role, cls] = key.split('/');
  const combat = Math.expm1(profile.facets.combat.center + z * profile.facets.combat.spread);
  const deaths = Math.expm1(-(profile.facets.survival.center + z * profile.facets.survival.spread));
  const share = 1 / (1 + Math.exp(-(profile.facets.damage_share.center + z * profile.facets.damage_share.spread)));
  const obj = Math.expm1(profile.facets.objective.center + z * profile.facets.objective.spread);
  const heal = profile.facets.healing
    ? Math.expm1(profile.facets.healing.center + z * profile.facets.healing.spread)
    : 0;
  return {
    role,
    ...(cls ? { champion_class: cls } : {}),
    k: combat / 2,
    a: combat / 2,
    d: deaths,
    dmg: 1000 * share,
    heal,
    obj,
    team_damage_total: 1000,
    won: true,
  };
};
const rate = (key, profile, z = 0, patch = {}) =>
  rateMatchPlayer({ ...baselineInput(key, profile, z), ...patch }, {
    profiles: CLASS_RATING_PROFILES,
    duration_minutes: 1,
  }).rating;

// 1. Every calibrated profile rates its own baseline at RATING_CENTER + offset.
let maxOffset = 0;
for (const [key, profile] of Object.entries(CLASS_RATING_PROFILES)) {
  const rating = rate(key, profile);
  close(rating, RATING_CENTER + (profile.offset ?? 0), 0.06, `${key} baseline rating`);
  assert.ok(rating >= 1 && rating <= 10, `${key} baseline in 1-10`);
  maxOffset = Math.max(maxOffset, Math.abs(profile.offset ?? 0));
}
assert.ok(maxOffset <= 0.05, `profile centring offsets stay tiny (${maxOffset})`);

// 2. Same relative performance on different classes gives comparable ratings.
{
  const carry = CLASS_RATING_PROFILES['Carry/Marksman'];
  const support = CLASS_RATING_PROFILES['Support/Enchanter'];
  const carryPlus = rate('Carry/Marksman', carry, 1);
  const supportPlus = rate('Support/Enchanter', support, 1);
  close(carryPlus, RATING_CENTER + carry.offset + carry.output_scale, 0.06);
  close(supportPlus, RATING_CENTER + support.offset + support.output_scale, 0.06);
  assert.ok(carryPlus > RATING_CENTER + 1 && supportPlus > RATING_CENTER + 1, 'one-sigma lines rate above center + 1');
  close(carryPlus, supportPlus, 0.3, 'same relative line across classes rates similarly');
}

// 3. Healing only affects classes whose expected healing is non-trivial.
{
  const carry = CLASS_RATING_PROFILES['Carry/Marksman'];
  const base = rate('Carry/Marksman', carry);
  assert.equal(rate('Carry/Marksman', carry, 0, { heal: 99999 }), base, 'non-heal class ignores healing');
  const enchanter = CLASS_RATING_PROFILES['Support/Enchanter'];
  const supportBase = rate('Support/Enchanter', enchanter);
  const supportHeal = rate('Support/Enchanter', enchanter, 0, { heal: baselineInput('Support/Enchanter', enchanter).heal * 4 });
  assert.ok(supportHeal > supportBase, 'sustain class rewards healing');
  assert.ok(CLASS_RATING_PROFILES['Support/Enchanter'].facets.healing);
  assert.equal(CLASS_RATING_PROFILES['Carry/Marksman'].facets.healing, undefined);
  for (const [key, mean] of Object.entries(CLASS_MEANS)) {
    const profile = CLASS_RATING_PROFILES[key];
    assert.ok(profile, `profile exists for ${key}`);
    assert.equal(Boolean(profile.facets.healing), mean.heal >= 100, `${key} healing activation matches class baseline`);
  }
}

// 4. Outcome is ignored and extreme lines stay inside 1-10.
{
  const profile = CLASS_RATING_PROFILES['Mid/Mage'];
  const input = baselineInput('Mid/Mage', profile);
  const won = rateMatchPlayer({ ...input, won: true }, { profiles: CLASS_RATING_PROFILES });
  const lost = rateMatchPlayer({ ...input, won: false }, { profiles: CLASS_RATING_PROFILES });
  assert.deepEqual(lost, won, 'win/loss has no bonus');
  const huge = rate('Mid/Mage', profile, 0, { k: 999, a: 999, d: 0, dmg: 1000, obj: 9999, heal: 99999 });
  const zero = rate('Mid/Mage', profile, 0, { k: 0, a: 0, d: 999, dmg: 0, obj: 0, heal: 0 });
  assert.ok(huge <= 10 && huge > RATING_CENTER, `huge line bounded (${huge})`);
  assert.ok(zero >= 1 && zero < RATING_CENTER, `zero line bounded (${zero})`);
  assert.ok(CLASS_RATING_PROFILES['Mid/Mage'].facets.healing === undefined);
}

// 5. Fast engine is class-balanced: every role/class mean ~6.0 and sd ~1.0, MVPs from winners.
{
  const by = new Map();
  for (const gap of [0, 4, 8, 16]) for (let i = 0; i < 100; i++) {
    const [a, b] = game(gap, 4000 + i), s = fastMatch(a, b, 9000 + gap * 100 + i);
    assert.ok(s.players.every(p => p.rating >= 1 && p.rating <= 10));
    assert.equal(s.players.find(p => p.pid === s.mvp)?.side, s.winner, 'fast MVP from winning side');
    for (const p of s.players) {
      const key = `${p.role}/${CHAMPS[p.champ]?.cls}`;
      if (!CLASS_MEANS[key]) continue;
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(p.rating);
    }
  }
  assert.ok(by.size >= 12, 'fast corpus covers every role/class');
  for (const [key, arr] of by) {
    if (arr.length < 80) continue;
    const m = arr.reduce((x, v) => x + v, 0) / arr.length;
    const sd = Math.sqrt(arr.reduce((x, v) => x + (v - m) ** 2, 0) / arr.length);
    assert.ok(m >= RATING_CENTER - 0.25 && m <= RATING_CENTER + 0.25, `${key} fast mean ${m.toFixed(2)}`);
    assert.ok(sd >= 0.7 && sd <= 1.3, `${key} fast sd ${sd.toFixed(2)}`);
  }
}

// 6. Empirical-Bayes shrinkage helper and calibration metadata.
{
  close(shrinkRating(RATING_CENTER + 2, 6, 6), RATING_CENTER + 1, 1e-9);
  close(shrinkRatingSum((RATING_CENTER + 2) * 6, 6, 6), RATING_CENTER + 1, 1e-9);
  assert.equal(shrinkRating(9, 0), RATING_CENTER);
  assert.equal(shrinkRating(8, 6, 0), 8);
  const stamp = JSON.parse(readFileSync(new URL('./fit-stamp.json', import.meta.url), 'utf8'));
  const cal = stamp.rating_calibration;
  assert.ok(cal, 'fit-stamp carries rating calibration metadata');
  assert.ok(cal.games >= 300 && cal.classes_checked >= 12, 'calibration corpus covers all classes');
  assert.equal(cal.heal_active_min, 100);
  assert.ok(cal.max_abs_mean_error <= 0.05, `calibration mean error ${cal.max_abs_mean_error}`);
  assert.ok(cal.sd_range[0] >= 0.85 && cal.sd_range[1] <= 1.15, `calibration sd range ${cal.sd_range}`);
}

console.log('rating ok');
