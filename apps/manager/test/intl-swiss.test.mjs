// Run: npx tsx apps/manager/test/intl-swiss.test.mjs
// Verifies:
// 1. All 120 clubs use real esports org names (no fantasy generated names, unique names/tags).
// 2. Swiss + Double Elimination international format (default):
//    - 16-team Vernal Invitational -> 5-round Swiss (3W/3L, Bo1/Bo3) -> 8-team Double Elim (14 Bo5s).
//    - 32-team Grand Convergence -> 5-round Swiss (3W/3L, Bo1/Bo3) -> 16-team Double Elim (22 series).
// 3. Classic Groups format (`intlFormat = 'groups'`) still works (10-team Vernal, 15-team Convergence).
import assert from 'node:assert/strict';
import { fastMatch } from '../js/fastsim.js';
import {
  createWorld, setUserTeam, newSeason, playDay, endDay, D, CFG,
  startInternational, sortedSwiss, intlFormatOf, intlQuota, QUOTA_SWISS,
} from '../js/career.js';

CFG.simDetail = 'fast';
const fastRun = async payloads => payloads.map(p => fastMatch(p.teamA, p.teamB, p.seed, p.opts));

// 1. Real esports org names across every club in createWorld()
{
  const W = createWorld();
  assert.equal(W.intlFormat, 'swiss', 'default intlFormat should be swiss');
  assert.equal(intlFormatOf(W), 'swiss');
  assert.equal(W.teams.length, 120, 'world should have 120 teams');

  const names = new Set();
  const fantasyRe = /\b(Verdant|Crimson|Obsidian|Cobalt|Gilded|Saffron|Ashen|Silver|Iron|Jade|Storm|Shadow|Azure|Scarlet|Amber|Onyx)\s+(Saints|Vipers|Wardens|Lions|Ravens|Heralds|Stags|Owls|Wolves|Drakes|Foxes|Knights|Crowns|Eagles|Titans|Hawks)\b/;
  for (const t of W.teams) {
    assert.ok(t.name && t.name.length >= 2, `invalid club name: ${t.name}`);
    assert.ok(!fantasyRe.test(t.name), `found generated fantasy club name: ${t.name}`);
    assert.ok(!/^Club \d+$/.test(t.name), `found fallback Club N name: ${t.name}`);
    assert.ok(!names.has(t.name), `duplicate club name: ${t.name}`);
    names.add(t.name);
  }
}

async function runIntlToCompletion(W, event) {
  const c = startInternational(W, event);
  for (let guard = 0; guard < 120 && !c.done; guard++) {
    await playDay(W, fastRun, { includeUser: true });
    if (c.done) break;
    endDay(W);
  }
  return c;
}

// 2. Swiss + Double Elim: 16-team Vernal Invitational
{
  const W = createWorld();
  setUserTeam(W, W.teams[0].id);
  newSeason(W);
  // Jump to May 6 (Vernal start)
  W.day = D(W, 4, 6);
  W.events = [];
  const c = await runIntlToCompletion(W, 'vernal');

  assert.equal(c.format, 'swiss');
  assert.equal(c.teams.length, 16, 'Vernal Swiss must have 16 clubs');
  assert.equal(c.swiss.rounds.length, 5, '16-team 3W/3L Swiss runs exactly 5 rounds');

  // Verify regional quotas (4/4/3/3/2)
  const byReg = {};
  for (const id of c.teams) {
    const r = W.teams.find(t => t.id === id).region;
    byReg[r] = (byReg[r] ?? 0) + 1;
  }
  for (const [r, q] of Object.entries(QUOTA_SWISS.vernal)) {
    assert.equal(byReg[r], q, `Vernal quota mismatch for ${r}`);
  }

  // Verify exact 8 advancing (3W) and 8 eliminated (3L), zero rematches
  const sw = sortedSwiss(c);
  const adv = sw.filter(x => x.status === 'adv');
  const elim = sw.filter(x => x.status === 'elim');
  assert.equal(adv.length, 8, 'exactly 8 teams advance from 16-team Swiss');
  assert.equal(elim.length, 8, 'exactly 8 teams eliminated from 16-team Swiss');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 0).length, 2, '2 teams at 3-0');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 1).length, 3, '3 teams at 3-1');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 2).length, 3, '3 teams at 3-2');
  for (const [id, opps] of Object.entries(c.swiss.played)) {
    assert.equal(new Set(opps).size, opps.length, `Swiss rematch detected for ${id}`);
  }

  // Check Bo1 vs Bo3 rules on Swiss series
  for (const round of c.swiss.rounds) {
    for (const b of round.buckets) {
      const [w, l] = b.record.split('-').map(Number);
      const expectedBo = (w === 2 || l === 2) ? 3 : 1;
      assert.equal(b.bo, expectedBo, `Swiss bucket ${b.record} should be Bo${expectedBo}`);
    }
  }

  // Verify 8-team Double Elim playoffs (14 Bo5s) and completion
  assert.equal(c.matches.length, 14, 'Vernal Double Elim has 14 series');
  assert.ok(c.matches.every(m => m.bo === 5), 'all 8-team Double Elim series are Bo5');
  assert.equal(c.done, true, 'Vernal completes cleanly');
  assert.ok(c.champion, 'Vernal has a champion');
  assert.equal(c.placements.length, 16, 'Vernal placements include all 16 clubs');
  assert.equal(c.placements[0], c.champion);
}

// 3. Swiss + Double Elim: 32-team Grand Convergence
{
  const W = createWorld();
  setUserTeam(W, W.teams[0].id);
  newSeason(W);
  // Trigger Summer Split creation cleanly, then jump to Oct 1 (Convergence start)
  W.day = D(W, 6, 6) - 1;
  endDay(W);
  W.day = D(W, 9, 1);
  W.events = [];
  const c = await runIntlToCompletion(W, 'convergence');

  assert.equal(c.format, 'swiss');
  assert.equal(c.teams.length, 32, 'Convergence Swiss must have 32 clubs');
  assert.equal(c.swiss.rounds.length, 5, '32-team 3W/3L Swiss runs exactly 5 rounds');

  // Verify regional quotas (7/9/6/5/5)
  const byReg = {};
  for (const id of c.teams) {
    const r = W.teams.find(t => t.id === id).region;
    byReg[r] = (byReg[r] ?? 0) + 1;
  }
  for (const [r, q] of Object.entries(QUOTA_SWISS.convergence)) {
    assert.equal(byReg[r], q, `Convergence quota mismatch for ${r}`);
  }

  // Verify exact 16 advancing and 16 eliminated
  const sw = sortedSwiss(c);
  const adv = sw.filter(x => x.status === 'adv');
  const elim = sw.filter(x => x.status === 'elim');
  assert.equal(adv.length, 16, 'exactly 16 teams advance from 32-team Swiss');
  assert.equal(elim.length, 16, 'exactly 16 teams eliminated from 32-team Swiss');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 0).length, 4, '4 teams at 3-0');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 1).length, 6, '6 teams at 3-1');
  assert.equal(adv.filter(x => x.w === 3 && x.l === 2).length, 6, '6 teams at 3-2');
  for (const [id, opps] of Object.entries(c.swiss.played)) {
    assert.equal(new Set(opps).size, opps.length, `Convergence Swiss rematch detected for ${id}`);
  }

  // Verify 16-team Double Elim playoffs (22 series: 4 Lower R1 Bo3 + 18 Bo5)
  assert.equal(c.matches.length, 22, 'Convergence Double Elim has 22 series');
  assert.equal(c.matches.filter(m => m.id.startsWith('L1') && m.bo === 3).length, 4, '4 Lower R1 Bo3 series');
  assert.equal(c.done, true, 'Convergence completes cleanly');
  assert.ok(c.champion, 'Convergence has a champion');
  assert.equal(c.placements.length, 32, 'Convergence placements include all 32 clubs');
  assert.equal(c.placements[0], c.champion);
}

// 4. Classic Groups format remains fully supported
{
  const W = createWorld();
  W.intlFormat = 'groups';
  assert.equal(intlFormatOf(W), 'groups');
  assert.equal(Object.values(intlQuota(W, 'vernal')).reduce((a, b) => a + b, 0), 10);
  assert.equal(Object.values(intlQuota(W, 'convergence')).reduce((a, b) => a + b, 0), 15);
  setUserTeam(W, W.teams[0].id);
  newSeason(W);
  W.day = D(W, 4, 6);
  W.events = [];
  const v = await runIntlToCompletion(W, 'vernal');
  assert.equal(v.format, 'groups');
  assert.equal(v.teams.length, 10);
  assert.equal(v.groups.length, 2);
  assert.equal(v.matches.length, 3);
  assert.equal(v.done, true);
}

console.log('intl-swiss.test.mjs ok');
