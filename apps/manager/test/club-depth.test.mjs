// Tests P11 (Development Lab), P15 (Sponsor Packages & Engagement Events), and P16 (Fan Sentiment & Viewership).
import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, allPlayers, teamPlayers,
  enrollDevLab, cancelDevLab, devLabWeekly, activeLabPlayers, DEV_LAB_WEEKS,
  sponsorOffer, acceptSponsor, sponsorEventsWeekly, openSponsorEvents, answerSponsorEvent,
  fansAfterGame, fansWeekly, sentimentRevMult, matchViewership, weeklyRevenues, initManager,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
initManager(W);
const u = userTeam(W);

// 1. P11: Development Lab (Mentorship) enroll, 6-week progression, completion gains & age cap
{
  const young = allPlayers(W, u).find(p => p.age <= 20) ?? allPlayers(W, u)[0];
  young.age = 20;
  young.aim = 55; young.execution = 55; young.reflexes = 55;
  young.decision = 55; young.positioning = 55; young.teamwork = 55;
  young.potential = 88;
  const mentor = allPlayers(W, u).find(p => p.id !== young.id);
  mentor.age = 26;
  mentor.aim = 80; mentor.execution = 80; mentor.reflexes = 80;
  const rEn = enrollDevLab(W, young.id, 'role_craft');
  assert.ok(rEn.ok, `Enroll failed: ${rEn.msg}`);
  assert.equal(activeLabPlayers(W, u).length, 1);

  // Old player rejected
  const old = allPlayers(W, u).find(p => p.id !== young.id);
  old.age = 28;
  assert.ok(!enrollDevLab(W, old.id, 'role_craft').ok, 'Players over 20 should be rejected');

  // Tick 6 weeks with no burnout (rng = 0.99)
  for (let w = 0; w < DEV_LAB_WEEKS; w++) devLabWeekly(W, () => 0.99);
  assert.equal(activeLabPlayers(W, u).length, 0, 'Program should complete after 6 weeks');
  assert.ok(young.aim > 55 && young.execution > 55 && young.reflexes > 55, 'Target attributes must grow on completion');
  assert.ok(young.devLabLog?.length === 1, 'Completion should be logged');

  // Cancel works
  enrollDevLab(W, young.id, 'personality');
  assert.ok(cancelDevLab(W, young.id).ok && !young.devLab);
  console.log(`✓ P11 Development Lab passed (Aim 55 -> ${young.aim}, Exe 55 -> ${young.execution})`);
}

// 2. P15: Sponsor package upfront payment + engagement event tradeoffs
{
  u.sponsors = [];
  const cash0 = u.cash;
  sponsorOffer(W);
  const off = W.offers.find(o => o.kind === 'sponsor' && o.status === 'open');
  assert.ok(off && off.upfront > 0 && off.eventsLeft === 2, 'Sponsor package should include upfront fee & engagement count');
  assert.equal(acceptSponsor(W, off.id), null);
  assert.equal(u.cash, cash0 + off.upfront, 'Accepting package must deposit upfront fee');

  // Force an engagement event to spawn (rng = 0.01)
  const ev = sponsorEventsWeekly(W, () => 0.01);
  assert.ok(ev && openSponsorEvents(W).length === 1, 'Engagement event should spawn');
  const cashBefore = u.cash, fansBefore = u.fans ?? 5000, sentBefore = u.sentiment ?? 55;
  const res = answerSponsorEvent(W, ev.id, ev.choices[0].id);
  assert.ok(res.ok, `Resolving event failed: ${res.msg}`);
  assert.ok(u.cash > cashBefore && u.fans > fansBefore && u.sentiment > sentBefore, 'Top choice should raise cash, fans, and sentiment');
  assert.equal(openSponsorEvents(W).length, 0);
  console.log(`✓ P15 Sponsor Packages & Events passed (+$${Math.round((u.cash - cashBefore) / 1000)}k, sentiment ${sentBefore} -> ${u.sentiment})`);
}

// 3. P16: Fan sentiment, match viewership, revenue scaling, and weekly home-crowd nudge
{
  const opp = W.teams.find(t => t.id !== u.id && t.tier === 0);
  u.sentiment = 55;
  const vReg = matchViewership(W, u.id, opp.id, 0);
  const vFinal = matchViewership(W, u.id, opp.id, 1.0);
  assert.ok(vFinal > vReg * 2, `Finals viewership (${vFinal}) should far exceed regular season (${vReg})`);

  const sum = { winner: 0, score: [28, 15], kills: [18, 9], sweeps: [1, 0] };
  const viewers = fansAfterGame(W, sum, u.id, opp.id, 0.5);
  assert.ok(viewers > 0 && u.peakViewers >= viewers, 'Peak viewership should be recorded');
  assert.ok(u.sentiment > 55, `Win + exciting kills should lift sentiment, got ${u.sentiment}`);

  // Revenue scales with sentiment
  u.sentiment = 20;
  const revLow = weeklyRevenues(u).merch + weeklyRevenues(u).streaming;
  u.sentiment = 90;
  const revHigh = weeklyRevenues(u).merch + weeklyRevenues(u).streaming;
  assert.ok(revHigh > revLow, `High sentiment rev (${revHigh}) must exceed low sentiment rev (${revLow})`);
  assert.ok(sentimentRevMult(u) > 1.05);

  // Weekly home-crowd morale nudge when electric (>= 75)
  const p = teamPlayers(W, u)[0];
  p.morale = 60;
  u.sentiment = 85;
  fansWeekly(W);
  assert.ok(p.morale > 60, 'Electric fanbase should give gentle +0.5 weekly morale nudge');
  console.log(`✓ P16 Fan Sentiment & Viewership passed (regular ${vReg} vs final ${vFinal}, rev ${revLow} -> ${revHigh})`);
}
