import assert from 'node:assert/strict';
import { CHAMP_IDS } from '../js/data.js';
import {
  createWorld, setUserTeam, userTeam, teamPlayers, allPlayers, setStarter, enrollDevLab,
  applyChoice, enginePlayer,
  applyHealthStatus, isUnavailable, healthAttrPenalty, healthBadge, healthDaily, healthWeekly, activeHealthIssues,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0 && (t.players.length + t.academy.length) >= 6);
setUserTeam(W, u0.id);
const u = userTeam(W);
const starter = W.players[u.starters[0]];

// 1. Wrist RSI sidelines a starter, auto-subs them out, blocks setStarter & Dev Lab
starter.age = 20;
starter.condition = 50;
const h = applyHealthStatus(W, starter, 'wrist_strain', 5);
assert.equal(h.unavailable, true);
assert.equal(isUnavailable(starter), true);
assert.equal(u.starters.includes(starter.id), false, 'injured starter should be swapped out of lineup');
assert.equal(u.starters.length, 5);
assert.ok(healthBadge(starter).text.includes('OUT · Wrist RSI (5d)'));
assert.equal(activeHealthIssues(W, u).length, 1);

const startErr = setStarter(W, 0, starter.id);
assert.ok(startErr && startErr.includes('unavailable'), 'setStarter should reject unavailable player');

const labRes = enrollDevLab(W, starter.id, 'mechanics_camp');
assert.equal(labRes.ok, false, 'Dev Lab should reject unavailable player');

// 2. Daily recovery ticks clear injury and notify user
const inboxBefore = W.inbox.length;
for (let i = 0; i < 5; i++) healthDaily(W);
assert.equal(isUnavailable(starter), false);
assert.equal(starter.health, undefined);
assert.ok(starter.condition >= 75, 'resting player recovers condition');
assert.ok(W.inbox.length > inboxBefore, 'cleared-to-return mail sent');

// 3. Mental-health break inbox choice: grant break vs push through
const p2 = W.players[u.starters[1]];
p2.morale = 30;
const msgRest = { data: { choices: [{ act: 'health_rest', pid: p2.id }] } };
const resRest = applyChoice(W, msgRest, 0);
assert.ok(resRest.includes('10-day'));
assert.equal(isUnavailable(p2), true);
for (let i = 0; i < 10; i++) healthDaily(W);
assert.equal(isUnavailable(p2), false);
assert.ok(p2.morale >= 48, 'mental-health break restores +18 morale on return');

const p3 = W.players[u.starters[2]];
p3.morale = 35;
const baseAim = enginePlayer(p3, 2, CHAMP_IDS[0], u).aim;
const msgPush = { data: { choices: [{ act: 'health_push', pid: p3.id }] } };
applyChoice(W, msgPush, 0);
assert.equal(isUnavailable(p3), false);
assert.equal(healthAttrPenalty(p3), -0.04);
const strainedAim = enginePlayer(p3, 2, CHAMP_IDS[0], u).aim;
assert.ok(strainedAim < baseAim, 'playing through stress reduces effective match attributes');

// 4. Streaming obligation choice: approve vs decline
const p4 = W.players[u.starters[3]];
const cash0 = u.cash;
const cond0 = p4.condition = 90;
const mor0 = p4.morale = 60;
const msgStream = { data: { choices: [{ act: 'stream_approve', pid: p4.id }] } };
applyChoice(W, msgStream, 0);
assert.equal(u.cash, cash0 + 15000);
assert.equal(p4.condition, cond0 - 12);
assert.equal(p4.morale, mor0 + 5);

const p5 = W.players[u.starters[4]];
p5.condition = 90;
p5.morale = 60;
const msgDecline = { data: { choices: [{ act: 'stream_decline', pid: p5.id }] } };
applyChoice(W, msgDecline, 0);
assert.equal(p5.condition, 90);
assert.equal(p5.morale, 56);

// 5. Weekly roll fires visa delay for import player cleanly
const imp = teamPlayers(W, u).find(p => !p.health);
imp.condition = 95;
imp.morale = 80;
imp.region = u.region === 'LCK' ? 'LEC' : 'LCK';
// Clear any other health issues first so cap doesn't block
for (const x of allPlayers(W, u)) delete x.health;
// Sequence of rng values: miss wrist (0.9), miss burnout (not eligible), hit visa (0.001)
let seq = [0.9, 0.001, 0.9, 0.9, 0.9];
healthWeekly(W, () => seq.shift() ?? 0.9);
assert.equal(imp.health?.id, 'visa_delay');

console.log('health.test.mjs ok');
