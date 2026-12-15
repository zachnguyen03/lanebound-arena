import assert from 'node:assert/strict';
import { createWorld, REGIONS, PLAYERS_DATA, TEAMS_DATA } from '../js/career.js';
import { isAcademySquad, ROLES, overall } from '../js/data.js';
const W = createWorld();
assert.equal(W.leagueFormat, 2);
for (const r of REGIONS) [16, 10, 10].forEach((n, tier) =>
  assert.equal(W.teams.filter(t => t.region === r && t.tier === tier).length, n, `${r} tier ${tier}`));
assert.equal(new Set(W.teams.map(t => t.name)).size, W.teams.length, 'unique club names');
for (const td of TEAMS_DATA.filter(td => td.name && !isAcademySquad(td))) {
  const t = W.teams.find(x => x.id === td.id); assert.ok(t, td.name); assert.equal(t.tier, td.tier, td.name);
}
for (const td of TEAMS_DATA.filter(isAcademySquad)) assert.ok(!W.teams.some(t => t.id === td.id), `academy squad ${td.name} removed`);
const acadIds = new Set(TEAMS_DATA.filter(isAcademySquad).map(t => t.id));
for (const row of PLAYERS_DATA.filter(r => acadIds.has(r.team))) {
  const p = Object.values(W.players).find(x => x.real && x.name === row.ign); assert.ok(p, row.ign);
  const t = W.teams.find(x => x.id === p.teamId);
  assert.ok(t && t.tier > 0 && t.region === TEAMS_DATA.find(x => x.id === row.team).region && p.squad === 'first', `${row.ign} on a same-region lower-tier first team`);
}
const owners = {}; for (const t of W.teams) for (const id of [...t.players, ...t.academy]) { assert.ok(!owners[id], `player ${id} twice`); owners[id] = t.id; }
assert.ok(W.teams.every(t => t.starters.length === 5 && t.players.length <= 10));
for (const r of REGIONS) {
  const top = W.teams.filter(t => t.region === r && t.tier === 0), real = top.filter(t => TEAMS_DATA.some(d => d.id === t.id));
  const minReal = Math.min(...real.map(t => t.rep));
  assert.ok(top.filter(t => !real.includes(t)).every(t => t.rep < minReal), `${r} filler rep below real`);
}
const avgStarter = t => t.starters.reduce((a, id) => a + overall(W.players[id]), 0) / 5;
const isReal = t => TEAMS_DATA.some(d => d.id === t.id);
const mean = ts => ts.reduce((a, t) => a + avgStarter(t), 0) / ts.length;
for (const t of W.teams) assert.deepEqual(t.starters.map(id => W.players[id].role), ROLES, `${t.name} starts one on-role player per role`);
for (const r of REGIONS) {
  const top = W.teams.filter(t => t.region === r && t.tier === 0), chal = W.teams.filter(t => t.region === r && t.tier === 1);
  const gen = top.filter(t => !isReal(t)), minReal = Math.min(...top.filter(isReal).map(avgStarter));
  const realChal = chal.filter(isReal), floor = mean(realChal.length ? realChal : chal.filter(t => !isReal(t)));
  assert.ok(mean(gen) < minReal, `${r} generated top ${mean(gen).toFixed(1)} below weakest real top ${minReal.toFixed(1)}`);
  assert.ok(mean(gen) > floor, `${r} generated top ${mean(gen).toFixed(1)} above Challengers ${floor.toFixed(1)}`);
}
console.log('league-world ok');
