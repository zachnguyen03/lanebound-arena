import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, simTo, REGIONS, CFG } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
CFG.simDetail = 'fast';
const fast = async ps => ps.map(p => runPayload({ ...p, fast: true }));
const W = createWorld(); newSeason(W);
const comps = () => Object.values(W.comps).filter(c => c.year === W.year);
for (const c of comps().filter(c => c.kind === 'league')) {
  const games = Object.values(W.series).filter(s => s.comp === c.key);
  assert.equal(games.length, c.teams.length * (c.teams.length - 1) / 2, `${c.key} single RR`);
}
await simTo(W, fast, { until: { year: W.year, day: 120 }, autoUser: true });
for (const [r] of REGIONS.entries()) for (const tier of [0, 1, 2]) {
  const po = W.comps[`${W.year}-spring-po-${r}${tier ? `-${tier}` : ''}`];
  assert.ok(po?.done && po.seeds.length === 8 && po.tier === tier, `spring playoffs r${r} t${tier}`);
  assert.equal(po.kind, 'playoffs');
  assert.ok(po.champion && po.final.loser, `champion r${r} t${tier}`);
  assert.deepEqual([...po.seeds].sort(), W.comps[`${W.year}-spring-${r}-${tier}`].placements.slice(0, 8).sort());
}
const champs = W.champions.filter(c => c.year === W.year && /Playoffs/.test(c.comp));
assert.equal(champs.length, REGIONS.length, 'only tier-0 playoff titles in W.champions');
console.log('league-season (playoffs) ok');

// ---- promotion and relegation after every split ----
const sizes = () => REGIONS.every(r => [16, 10, 10].every((n, t) => W.teams.filter(x => x.region === r && x.tier === t).length === n));
function checkSplit(split, moves) {
  const log = moves.filter(m => m.split === split);
  assert.ok(sizes(), `sizes after ${split}`);
  assert.equal(log.filter(m => m.to < m.from).length, log.filter(m => m.to > m.from).length);
  for (const [r] of REGIONS.entries()) {
    const lg0 = W.comps[`${W.year}-${split}-${r}-0`], lg1 = W.comps[`${W.year}-${split}-${r}-1`];
    const po1 = W.comps[`${W.year}-${split}-po-${r}-1`], po2 = W.comps[`${W.year}-${split}-po-${r}-2`];
    assert.ok(log.some(m => m.id === lg0.placements[15] && m.to === 1), '16th relegated');
    assert.ok(log.some(m => m.id === lg1.placements[9] && m.to === 2), 'chal 10th relegated');
    assert.ok(log.some(m => m.id === po1.champion && m.to === 0), 'chal champion up');
    assert.ok(log.some(m => m.id === po2.champion && m.to === 1), 'amateur champion up');
    assert.deepEqual(W.comps[`${W.year}-${split}-promo-${r}-0`].seeds, [lg0.placements[14], po1.final.loser]);
    assert.deepEqual(W.comps[`${W.year}-${split}-promo-${r}-1`].seeds, [lg1.placements[8], po2.final.loser]);
  }
}
for (let y = 0; y < 2; y++) {
  const year = W.year;
  await simTo(W, fast, { until: { year, day: 125 }, autoUser: true }); // past spring's playoffs and promo series
  await simTo(W, fast, { until: { year, day: 200 }, autoUser: true }); // summer started: spring moves applied
  checkSplit('spring', W.promoLog);
  assert.equal(await simTo(W, fast, { until: 'season', autoUser: true }), 'rollover');
  checkSplit('summer', W.rollover.moves);
  W.rollover.seen = true;
  await simTo(W, fast, { until: { year: year + 1, day: 1 }, autoUser: true });
}

// Deferral: an unfinished playoff comp holds the promotion event back a day, with no tier change.
{
  const D2 = createWorld(); newSeason(D2);
  const ev = D2.events.find(e => e.kind === 'promo_spring');
  await simTo(D2, fast, { until: { year: D2.year, day: ev.day - 1 }, autoUser: true });
  const po = D2.comps[`${D2.year}-spring-po-0`]; assert.ok(po.done, 'playoffs over by the day before'); po.done = false;
  const before = D2.teams.map(t => t.tier).join();
  await simTo(D2, fast, { until: { year: D2.year, day: ev.day }, autoUser: true });
  assert.equal(D2.day, ev.day);
  assert.equal(D2.teams.map(t => t.tier).join(), before);
  assert.ok(D2.events.some(e => e.kind === 'promo_spring' && e.day === D2.day + 1), 're-queued');
  assert.ok(!Object.values(D2.comps).some(c => c.kind === 'promo'), 'no promo comps yet');
}

// Board review counts a pending summer promotion as promoted (net over the year).
{
  const P = createWorld(); newSeason(P);
  const u = P.teams.filter(t => t.tier === 2).sort((x, y) => y.rep - x.rep)[0]; setUserTeam(P, u.id); P.board.conf = 100;
  await simTo(P, fast, { until: { year: P.year, day: 340 }, autoUser: true });
  assert.equal(P.userTeamId, u.id, 'not sacked');
  for (const c of Object.values(P.comps)) if (c.kind === 'promo' && c.seeds.includes(u.id)) c.champion = c.seeds[0];
  P.promo = P.promo.filter(m => m.id !== u.id); P.promo.push({ id: u.id, to: 0 });
  assert.equal(await simTo(P, fast, { until: 'season', autoUser: true }), 'rollover');
  assert.equal(P.rollover.review.promoted, true, 'summer promotion counts');
}

// Old format smoke.
{
  const O = createWorld(); delete O.leagueFormat; newSeason(O);
  await simTo(O, fast, { until: 'season', autoUser: true });
  assert.ok(O.comps[`${O.year}-promo-0`] && !O.comps[`${O.year}-spring-promo-0-0`], 'old promo path');
}
console.log('league-season (promotion) ok');
