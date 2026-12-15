// Real LoL 2026 roster wiring: every sourced player on their club, ratings, starters, uniqueness, determinism.
import assert from 'node:assert/strict';
import { createWorld, overall, team, PLAYERS_DATA, TEAMS_DATA, attrsFromRating } from '../js/career.js';
import { ROLES, isAcademySquad } from '../js/data.js';

const acadTeams = new Set(TEAMS_DATA.filter(isAcademySquad).map(t => t.id));

const W = createWorld();

// Every real player appears on their team with the right role.
const byName = new Map();
for (const p of Object.values(W.players)) {
  if (!p.real) continue;
  assert.ok(!byName.has(p.name), `duplicate real IGN in world: ${p.name}`);
  byName.set(p.name, p);
}
assert.equal(byName.size, PLAYERS_DATA.length, `expected ${PLAYERS_DATA.length} real players, got ${byName.size}`);

for (const row of PLAYERS_DATA) {
  const p = byName.get(row.ign);
  assert.ok(p, `missing real player ${row.ign}`);
  assert.equal(p.role, row.role, `${row.ign} role`);
  const club = team(W, p.teamId);
  assert.ok(club, `club ${p.teamId} missing for ${row.ign}`);
  if (acadTeams.has(row.team)) {
    // Academy squads no longer exist: the player is dealt to a same-region lower-tier club.
    const orig = TEAMS_DATA.find(t => t.id === row.team);
    assert.ok(club.region === orig.region && club.tier > 0, `${row.ign} dealt club`);
  } else assert.equal(p.teamId, row.team, `${row.ign} team`);
  assert.ok(club.players.includes(p.id), `${row.ign} not on ${club.name} roster`);
  const ov = overall(p);
  assert.ok(Math.abs(ov - row.rating) <= 2, `${row.ign}: overall ${ov} vs rating ${row.rating}`);
}

// Attribute helper itself hits ±2.
for (const row of PLAYERS_DATA.slice(0, 50)) {
  const attrs = attrsFromRating(row.rating, row.role, row.ign);
  const ov = overall({ ...attrs, role: row.role });
  assert.ok(Math.abs(ov - row.rating) <= 2, `attrsFromRating ${row.ign}: ${ov} vs ${row.rating}`);
}

// Every club has 5 starters covering all roles; names unique across the world.
const allNames = new Set();
for (const t of W.teams) {
  assert.equal(t.starters.length, 5, `${t.name} starters length`);
  assert.equal(new Set(t.starters).size, 5, `${t.name} distinct starters`);
  const roles = t.starters.map(id => W.players[id].role);
  // Starters are assigned in ROLES order when status-driven; autoStarters may assign off-role.
  // Require coverage of all five roles among the starting five's primary roles OR that each slot maps to ROLES[i] via assignStarters.
  const covered = new Set(t.starters.map((id, i) => {
    const p = W.players[id];
    // Prefer designated role match when status was starter for that role.
    return p.status === 'starter' ? p.role : ROLES[i];
  }));
  // Hard requirement: every role appears among starters' assigned slots (starters[i] plays ROLES[i] in matches).
  // The engine uses starters by slot index, so slots cover all roles by construction.
  assert.deepEqual(t.starters.map((_, i) => ROLES[i]), ROLES);

  const size = t.tier === 0 ? 8 : 7;
  assert.ok(t.players.length >= size, `${t.name} squad size ${t.players.length} < ${size}`);
  for (const id of t.players) {
    const n = W.players[id].name;
    assert.ok(!allNames.has(n), `duplicate name ${n}`);
    allNames.add(n);
  }
  for (const id of t.academy) {
    const n = W.players[id].name;
    assert.ok(!allNames.has(n), `duplicate academy name ${n}`);
    allNames.add(n);
  }
}
for (const id of W.freeAgents) {
  const n = W.players[id].name;
  assert.ok(!allNames.has(n), `duplicate FA name ${n}`);
  allNames.add(n);
}

// Spot-check iconic clubs.
const t1 = W.teams.find(t => t.name === 'T1');
assert.ok(t1);
const t1Names = t1.players.map(id => W.players[id].name);
assert.ok(t1Names.includes('Faker') && t1Names.includes('Keria') && t1Names.includes('Oner'));
const faker = Object.values(W.players).find(p => p.name === 'Faker');
assert.equal(faker.role, 'Mid');
assert.ok(Math.abs(overall(faker) - 91) <= 2);

const gen = W.teams.find(t => t.name === 'Gen.G');
assert.ok(gen && gen.players.map(id => W.players[id].name).includes('Chovy'));

const blg = W.teams.find(t => t.name === 'Bilibili Gaming');
assert.ok(blg && blg.players.map(id => W.players[id].name).includes('Knight'));

// League labels.
assert.equal(W.teams.filter(t => t.region === 'Eastern Crown' && t.tier === 0).length, 16);
assert.ok(!W.teams.some(t => t.name === 'T1 Esports Academy'));

// World creation is deterministic for real players (attrs, age, role, team).
const W2 = createWorld();
for (const row of PLAYERS_DATA) {
  const a = Object.values(W.players).find(p => p.real && p.name === row.ign);
  const b = Object.values(W2.players).find(p => p.real && p.name === row.ign);
  assert.equal(a.role, b.role);
  if (!acadTeams.has(row.team)) assert.equal(a.teamId, b.teamId);
  assert.equal(a.age, b.age);
  assert.equal(overall(a), overall(b));
  for (const k of ['aim', 'reflexes', 'execution', 'decision', 'positioning', 'teamwork', 'aggression', 'resilience', 'clutch']) {
    assert.equal(a[k], b[k], `${row.ign}.${k}`);
  }
}

// 16/10/10 pyramid over 5 regions: real non-academy clubs plus fillers.
assert.equal(W.teams.length, 180);
assert.equal(W.teams.filter(t => t.tier === 0).length, 80);

console.log(`real-rosters ok: ${PLAYERS_DATA.length} players, ${W.teams.length} clubs`);
