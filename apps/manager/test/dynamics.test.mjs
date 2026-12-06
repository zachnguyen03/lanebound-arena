// Run: npx tsx apps/manager/test/dynamics.test.mjs — P8 squad dynamics visibility helpers.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, overall, statusOf } from '../js/career.js';
import { leaderOf, cliquesOf, tensionsOf, benchedRegulars, dynamicsData } from '../js/dynamics.js';

const W = createWorld();
newSeason(W);
setUserTeam(W, W.teams.find(t => t.tier === 0).id);
const u = W.teams.find(t => t.id === W.userTeamId);
const [a, b, c] = u.starters.map(id => W.players[id]);

// The leader combines on-field standing with age/tenure and explicitly rewards the Leader persona.
for (const p of u.starters.map(id => W.players[id])) { p.joined = W.year * 400; p.persona = []; }
a.age = Math.max(a.age, b.age + 15);
a.persona = ['leader'];
assert.equal(leaderOf(W, u), a);

// Shared region is the visible cultural group; pairs below 40 are the worst tensions.
a.region = b.region = 'Westmark';
c.region = 'Kestrel';
assert.ok(cliquesOf(W, u).some(x => x.region === 'Westmark' && x.names.length >= 2));
const pairKey = (x, y) => (x.id < y.id ? `${x.id}|${y.id}` : `${y.id}|${x.id}`);
u.chem = { [pairKey(a, b)]: 20, [pairKey(a, c)]: 30 };
const tensions = tensionsOf(W, u);
assert.equal(tensions[0].chem, 20);
assert.deepEqual(tensions.map(x => `${x.a.id}:${x.b.id}`).sort(), [`${a.id}:${b.id}`, `${a.id}:${c.id}`].sort());

// A non-starter expected to play is surfaced after two bench weeks.
const best = u.starters.map(id => W.players[id]).sort((x, y) => overall(y) - overall(x))[0];
const sub = u.players.map(id => W.players[id])
  .filter(p => !u.starters.includes(p.id))
  .sort((x, y) => overall(y) - overall(x))[0];
Object.assign(sub, { ...Object.fromEntries(Object.entries(best).filter(([k]) => !['id', 'name', 'teamId', 'joined', 'benchWeeks', 'persona'].includes(k))), teamId: sub.teamId, id: sub.id, name: sub.name, persona: [], joined: best.joined });
sub.benchWeeks = 2;
assert.ok(['star', 'starter'].includes(statusOf(W, u, sub)));
assert.ok(benchedRegulars(W, u).includes(sub));
sub.benchWeeks = 1;
assert.ok(!benchedRegulars(W, u).includes(sub));

// The panel aggregate does not mutate state and gives the UI one object to render.
const before = structuredClone(u.chem);
const data = dynamicsData(W, u);
assert.equal(data.leader.id, a.id);
assert.equal(data.tensions[0].chem, 20);
assert.equal(data.unhappy.length, 0);
assert.deepEqual(u.chem, before);
assert.ok(data.avg >= 0 && data.avg <= 100);
console.log('dynamics ok');
