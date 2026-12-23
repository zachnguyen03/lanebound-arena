// Run: npx tsx apps/manager/test/agents.test.mjs -- P9 agent relationship helpers.
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, termsLikelihood, playerAsk, renew, agentHeadsUpWeekly } from '../js/career.js';
import { assignAgents, agentOf, agentRel, agentLabel, recordAgentDeal, agentBurn, agentClosed, agentLikelihoodBonus, agentFeeFactor, canAgentMediate, agentMediate, migrateV10 } from '../js/agents.js';

const W = createWorld(); newSeason(W);
setUserTeam(W, W.teams.find(t => t.tier === 0).id);
const u = userTeam(W);

// New and migrated worlds assign every active player to an agency of 2-8 clients.
assert.ok(W.v >= 10, 'agencies arrived in save version 10');
const agencies = Object.values(W.agents);
assert.ok(agencies.length > 10, `enough agencies: ${agencies.length}`);
for (const a of agencies) assert.ok(a.clients.length >= 2 && a.clients.length <= 8, `agency size ${a.clients.length}`);
const active = Object.values(W.players).filter(p => !p.retired && p.teamId);
assert.ok(active.every(p => p.agentId && agentOf(W, p)), 'every active player has an agent');

// Relationships start neutral and visible deals move trust in both directions.
const p = W.players[u.starters[0]], rel = agentRel(W, u, p.agentId);
assert.equal(rel.trust, 35); assert.equal(agentLabel(rel), 'Neutral');
recordAgentDeal(W, u, p.agentId, true, 0.06);
assert.equal(rel.trust, 38, 'an accepted deal with a bonus gains 3');
recordAgentDeal(W, u, p.agentId, false);
assert.equal(rel.trust, 37, 'a rejection costs 1');

// Warm terms and fee help are bounded, then a burn locks the agency for a season.
const baseTerms = { wage: Math.round(playerAsk(p, u) * 0.8 / 500) * 500, years: 2, bonus: 0, promises: [] };
const before = termsLikelihood(W, p, u, baseTerms);
rel.trust = 100;
assert.ok(termsLikelihood(W, p, u, baseTerms) > before);
assert.equal(agentLikelihoodBonus(W, p, u), 0.4);
assert.equal(agentFeeFactor(W, p, u).toFixed(2), '0.97');
agentBurn(W, u, p.agentId, 'promise broken');
assert.equal(rel.trust, 65); assert.equal(agentClosed(W, rel), true); assert.equal(agentLabel(rel), 'Burned');
assert.equal(agentLikelihoodBonus(W, p, u), 0); assert.equal(agentFeeFactor(W, p, u), 1);
recordAgentDeal(W, u, p.agentId, true); assert.equal(rel.trust, 65, 'closed agencies ignore deals');

// A trusted agent can mediate an unhappy client and visibly restores morale.
const q = [...u.players, ...u.academy].map(id => W.players[id]).find(x => x.agentId !== p.agentId);
const qrel = agentRel(W, u, q.agentId);
q.wantsOut = true; q.promises = []; q.morale = 60; qrel.trust = 50;
assert.equal(canAgentMediate(W, u, q), true);
assert.equal(agentMediate(W, u, q.id), null);
assert.equal(q.wantsOut, false); assert.equal(q.morale, 66); assert.equal(qrel.trust, 53);

// A rejected renewal is the visible lowball consequence; a burned agency cannot mediate.
const lowballTrust = qrel.trust;
const rejected = renew(W, q.id, { wage: 1000, years: 2, bonus: 0 });
assert.equal(rejected.ok, false); assert.equal(qrel.trust, lowballTrust - 1);
p.wantsOut = true;
assert.equal(canAgentMediate(W, u, p), false);
p.wantsOut = false;

// A trusted agency sends one per-year heads-up for a listed client elsewhere.
const listed = Object.values(W.players).find(x => !x.retired && x.teamId !== u.id && !x.loan && x.agentId && agentRel(W, u, x.agentId).trust < 65);
agentRel(W, u, listed.agentId).trust = 65; listed.listed = true;
const beforeInbox = W.inbox.length;
assert.equal(agentHeadsUpWeekly(W).length, 1);
assert.ok(W.inbox.some((m, i) => i < W.inbox.length - beforeInbox && m.title.includes('heads-up')));
assert.equal(agentHeadsUpWeekly(W).length, 0, 'the same listed player is not tipped twice in a year');

// v9 saves receive agents and per-club relationships without changing the version contract.
const old = { v: 9, year: 2026, players: { p1: { id: 'p1', role: 'Top', region: 'Westmark', retired: false }, p2: { id: 'p2', role: 'Jungle', region: 'Westmark', retired: false } }, teams: [{ id: 't1', agentRels: undefined }] };
const migrated = migrateV10(old);
assert.equal(migrated.v, 10);
assert.ok(Object.values(migrated.agents).length >= 1);
assert.ok(migrated.teams[0].agentRels);
assert.ok(migrated.players.p1.agentId && migrated.players.p2.agentId);

console.log(`agents ok: ${agencies.length} agencies, avg clients ${(agencies.reduce((n, a) => n + a.clients.length, 0) / agencies.length).toFixed(1)}`);
