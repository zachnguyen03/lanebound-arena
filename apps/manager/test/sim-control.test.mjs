import assert from 'node:assert/strict';
import {
  createWorld, setUserTeam, userTeam, initManager, newSeason, mail,
  mustRespondItems, primaryContinueState, nextMilestones, calendarStripDays,
  simBaseline, simStopCheck, collectDayTicker,
} from '../js/career.js';

const W = createWorld();
const u0 = W.teams.find(t => t.tier === 0);
setUserTeam(W, u0.id);
initManager(W);
newSeason(W);
const u = userTeam(W);

// 1. Clean day -> primaryContinueState is 'continue' (or 'match' if day 0 has a match)
{
  const st = primaryContinueState(W);
  assert.ok(['continue', 'match'].includes(st.kind));
}

// 2. Must-Respond detection (unanswered inbox choice)
{
  const base = simBaseline(W);
  mail(W, 'Player asks for break', 'Needs 10 days rest.', 'squad', {
    choices: [{ label: 'Grant break', act: 'health_rest', pid: u.starters[0] }],
  });
  const items = mustRespondItems(W);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'inbox_choice');

  const st = primaryContinueState(W);
  if (st.kind !== 'match') {
    assert.equal(st.kind, 'respond');
    assert.equal(st.count, 1);
  }

  const chk = simStopCheck(W, base, { pauseMustRespond: true, autoUser: true });
  assert.equal(chk.stop, true);
  assert.ok(chk.reason.includes('Action needed'));

  // Marking chosen clears Must-Respond
  W.inbox[0].data.chosen = 0;
  assert.equal(mustRespondItems(W).length, 0);

  // Multiple Must-Respond items -> oldest item is selected first
  const day0 = W.day;
  W.day = day0 + 1;
  mail(W, 'Older choice', 'Came earlier.', 'squad', { choices: [{ label: 'Ok' }] });
  const olderId = W.inbox[0].id;
  W.day = day0 + 5;
  mail(W, 'Newer choice', 'Came later.', 'squad', { choices: [{ label: 'Ok' }] });
  const newerId = W.inbox[0].id;
  const ordered = mustRespondItems(W);
  assert.equal(ordered.length, 2);
  assert.equal(ordered[0].id, olderId);
  assert.equal(ordered[1].id, newerId);
  const stOld = primaryContinueState(W);
  if (stOld.kind === 'respond') assert.equal(stOld.targetItem.id, olderId);
  // Clean up
  W.inbox.find(m => m.id === olderId).data.chosen = 0;
  W.inbox.find(m => m.id === newerId).data.chosen = 0;
  W.day = day0;
}

// 3. Pause on incoming transfer offer
{
  const base = simBaseline(W);
  const buyer = W.teams.find(t => t.id !== u.id && t.tier === 0);
  W.offers.push({ id: 'o-test', pid: u.starters[0], from: buyer.id, fee: 200000, wage: 80000, contractEnd: W.year + 2, expires: W.day + 14, year: W.year, status: 'open' });
  const chk = simStopCheck(W, base, { pauseOffers: true, autoUser: true });
  assert.equal(chk.stop, true);
  assert.equal(chk.route, '#/transfers/offers');
  W.offers.pop();
}

// 4. Upcoming milestones & 7-day calendar strip
{
  const ms = nextMilestones(W, 6);
  assert.ok(ms.length >= 3, 'should list upcoming season milestones');
  const strip = calendarStripDays(W, 1, 5);
  assert.ok(strip.length >= 6 && strip.length <= 7);
  assert.equal(strip.filter(d => d.isToday).length, 1);
}

// 5. Live ticker collection
{
  const cursor = { finishedSeries: new Set(), lastMailId: (W.inbox[0]?.id ?? 0) };
  mail(W, 'Test Transfer News', 'Big signing!', 'news');
  const tick = collectDayTicker(W, cursor);
  assert.equal(tick.events.length, 1);
  assert.equal(tick.events[0].title, 'Test Transfer News');
  // Calling again with no new events returns empty
  const tick2 = collectDayTicker(W, cursor);
  assert.equal(tick2.events.length, 0);
}

console.log('sim-control.test.mjs ok');
