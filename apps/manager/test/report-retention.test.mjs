// Run: npx tsx apps/manager/test/report-retention.test.mjs
// Report retention: all games of AI-vs-AI international / World Cup / Play-in series get reports,
// retention is series-atomic and event-bulk never evicts active event series or user/final reports;
// missing reports still render a fallback page with the full series navigation.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  createWorld, newSeason, setUserTeam, team, CFG, newSeries, recordGame, gameJob, pruneReports,
} from '../js/career.js';
import { runPayload } from '../js/fastsim.js';

CFG.simDetail = 'fast';
const W = createWorld();
newSeason(W);
const u = W.teams.find(t => t.tier === 0);
setUserTeam(W, u.id);
const [A, B] = W.teams.filter(t => t.id !== W.userTeamId).slice(0, 2).map(t => t.id);

function playSeries(W, c, a, b, bo, match, pattern, label = `Test ${match ?? ''} Bo${bo}`) {
  const s = newSeries(W, c, a, b, bo, W.day, label, match);
  for (const sideIdx of pattern) {
    const job = gameJob(W, s);
    const sum = runPayload({ ...job.payload, fast: true });
    const wantTeam = sideIdx === 0 ? a : b;
    const side = job.blue === wantTeam ? 0 : 1;
    sum.winner = side;
    if (sum.score[side] < sum.score[1 - side]) sum.score = [sum.score[1], sum.score[0]];
    recordGame(W, s, sum, job.blue, job.red, job.draft, job.cards);
    if (s.winner) break;
  }
  return s;
}

// Active AI-vs-AI international + World Cup Bo5s that end 3-2.
const intlComp = {
  key: `${W.year}-test-intl`, name: 'Test International', kind: 'intl', event: 'vernal', tier: 0, year: W.year,
  teams: [A, B], left: 0, done: false, matches: [{ id: 'F', a: 'S1', b: 'S2', bo: 5, day: W.day, label: 'Placeholder', sid: '__none__' }],
};
W.comps[intlComp.key] = intlComp;
const intlSeries = playSeries(W, intlComp, A, B, 5, 'UQ1', [1, 0, 1, 0, 1]);
assert.equal(intlSeries.games.length, 5, 'international Bo5 went the distance');
assert.equal(intlSeries.wins[intlSeries.winner], 3);
assert.equal(intlSeries.wins[intlSeries.winner === A ? B : A], 2);
assert.ok(intlSeries.mvp && W.players[intlSeries.mvp], 'international series has a Series MVP');

const wcComp = {
  key: `${W.year}-test-wc`, name: 'Test World Cup', kind: 'worldcup', year: W.year,
  teams: [A, B], groups: [], matches: [], left: 0, done: false,
};
W.comps[wcComp.key] = wcComp;
const wcSeries = playSeries(W, wcComp, A, B, 5, 'SF', [0, 1, 0, 1, 0]);
assert.equal(wcSeries.games.length, 5, 'World Cup Bo5 went the distance');
assert.equal(wcSeries.wins[wcSeries.winner], 3);
assert.equal(wcSeries.wins[wcSeries.winner === A ? B : A], 2);
for (const gid of wcSeries.games) {
  assert.ok(W.reports[gid], `World Cup Bo5 game ${gid} has a report`);
  assert.ok(!W.reports[gid].config, 'AI event report is compact (no replay config)');
}
assert.ok(wcSeries.mvp && W.players[wcSeries.mvp], 'World Cup series has a Series MVP');

// Play a big block of completed AI event series after the Bo5s; old groups are pruned, never split,
// and the active event series must remain fully intact.
const doneComp = {
  key: `${W.year}-test-pi`, name: 'Test Play-In', kind: 'wc-playin', year: W.year,
  teams: [A, B], matches: [], done: true, left: 0,
};
W.comps[doneComp.key] = doneComp;
for (let i = 0; i < 35; i++) playSeries(W, doneComp, A, B, 5, `PI${i}`, [0, 1, 0, 1, 0]);

for (const s of [intlSeries, wcSeries]) {
  assert.equal(s.games.length, 5);
  for (const gid of s.games) assert.ok(W.reports[gid], `active event series ${s.id} kept all 5 reports`);
}
let prunedGroups = 0, keptGroups = 0;
for (const s of Object.values(W.series).filter(x => x.comp === doneComp.key)) {
  const kept = s.games.filter(gid => W.reports[gid]).length;
  assert.ok(kept === 0 || kept === s.games.length, `series ${s.id} is not split (${kept}/${s.games.length})`);
  if (kept === 0) prunedGroups++; else keptGroups++;
}
assert.ok(prunedGroups > 0, 'bulk event reports triggered whole-series pruning');
assert.ok(keptGroups > 0, 'some recent event series remain');

// Old saves with a report lacking sid/event metadata still group and backfill by game record.
{
  const gid = wcSeries.games[0];
  delete W.reports[gid].sid;
  delete W.reports[gid].event;
  pruneReports(W);
  assert.equal(W.reports[gid].sid, wcSeries.id, 'old report sid backfilled from game record');
}

// UI: report lifecycle through the real matchday renderer (loaded via Vite for the @watch aliases).
{
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const server = await createServer({
    root: path.resolve(root, 'apps/manager'),
    configFile: path.resolve(root, 'apps/manager/vite.config.ts'),
    server: { middlewareMode: true, watch: { ignored: () => true } }, // no file watchers: they run out on busy machines
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    const stateMod = await server.ssrLoadModule('/js/ui/state.js');
    stateMod.state.W = W;
    const { report } = await server.ssrLoadModule('/js/ui/matchday.js');

    // Full report page shows all series game tabs, even after one game's report is deleted.
    const missingGid = wcSeries.games[1];
    delete W.reports[missingGid];
    const app = { innerHTML: '', querySelectorAll: () => [] };
    report(app, wcSeries.games[0]);
    const html = app.innerHTML;
    for (const gid of wcSeries.games) assert.ok(html.includes(`#/report/${gid}`), `report nav links game ${gid}`);
    assert.ok(html.includes('Series MVP:'), 'report header shows Series MVP');
    assert.ok(html.includes(W.players[wcSeries.mvp].name), 'report header shows Series MVP name');

    // Missing report -> clear fallback using the game record, still with all game tabs.
    const g = W.games.find(x => x.id === missingGid);
    const app2 = { innerHTML: '', querySelectorAll: () => [] };
    report(app2, missingGid);
    const fallback = app2.innerHTML;
    assert.ok(fallback.includes('Detailed report not kept'), 'fallback title');
    assert.ok(fallback.includes(team(W, g.blue).name) && fallback.includes(team(W, g.red).name), 'fallback shows both teams');
    assert.ok(fallback.includes(`${g.score[0]}`) && fallback.includes(`${g.score[1]}`), 'fallback shows score');
    assert.ok(fallback.includes(`Game 2 of ${wcSeries.bestOf}`), 'fallback shows game number in series');
    assert.ok(fallback.includes(wcComp.name), 'fallback shows competition context');
    assert.ok(fallback.includes('Series'), 'fallback shows series context');
    for (const gid of wcSeries.games) assert.ok(fallback.includes(`#/report/${gid}`), `fallback nav links game ${gid}`);
    assert.ok(fallback.includes(`>Game 5<`), 'fallback nav has game 5 tab');
  } finally {
    await server.close();
  }
}

console.log(`report-retention ok (${prunedGroups} pruned series groups, ${keptGroups} kept)`);
