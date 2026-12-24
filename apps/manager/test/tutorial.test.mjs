// Run: npx tsx apps/manager/test/tutorial.test.mjs
import assert from 'node:assert/strict';
import {
  TUTORIAL_TASKS,
  MATCHDAY_TIPS,
  ensureTutorial,
  markTutorialVisit,
  markTutorialEvent,
  syncTutorialProgress,
  dismissTutorial,
  replayTutorial,
  toggleTutorialCollapsed,
  getMatchdayTip,
  dismissMatchdayTip,
} from '../js/tutorial.js';

function makeWorld(overrides = {}) {
  return {
    userTeamId: 'u1',
    teams: [
      {
        id: 'u1',
        name: 'User Club',
        starters: ['p1', 'p2'],
        players: ['p1', 'p2'],
        training: {},
      },
      {
        id: 'r1',
        name: 'Rival Club',
        starters: ['p3'],
        players: ['p3'],
        training: {},
      },
    ],
    players: {
      p1: { id: 'p1', name: 'Alpha', soloqPlan: {} },
      p2: { id: 'p2', name: 'Beta', soloqPlan: {} },
      p3: { id: 'p3', name: 'Gamma', soloqPlan: {} },
    },
    scrims: { bookings: [], history: [] },
    scouting: {},
    games: [],
    ...overrides,
  };
}

// 1. Metadata shape checks
assert.equal(TUTORIAL_TASKS.length, 6);
assert.deepEqual(
  TUTORIAL_TASKS.map(t => t.id),
  ['squad', 'tactics', 'scrim', 'soloq', 'scout', 'match'],
);
for (const task of TUTORIAL_TASKS) {
  assert.ok(task.title && task.desc && task.why && task.route && task.selector, `task ${task.id} has all fields`);
}
assert.deepEqual(Object.keys(MATCHDAY_TIPS), ['reveal', 'cards', 'draft', 'live']);
for (const [phase, tip] of Object.entries(MATCHDAY_TIPS)) {
  assert.equal(tip.id, phase);
  assert.ok(tip.title && tip.body && tip.badge, `tip ${phase} has all fields`);
}

// 2. Fresh career initialization
{
  const W = makeWorld();
  const t = ensureTutorial(W);
  assert.equal(t.active, true);
  assert.equal(t.dismissed, false);
  assert.equal(t.collapsed, false);
  assert.deepEqual(t.completed, {});
  assert.deepEqual(t.seenTips, {});
  assert.deepEqual(t.visited, {});
  assert.equal(W.tutorial, t);
}

// 3. Veteran save auto-skip (games.length >= 3 and no W.tutorial)
{
  const W = makeWorld({
    games: [
      { blue: 'u1', red: 'r1' },
      { blue: 'r1', red: 'u1' },
      { blue: 'u1', red: 'r1' },
    ],
  });
  const t = ensureTutorial(W);
  assert.equal(t.active, false);
  assert.equal(t.dismissed, true);
  assert.equal(getMatchdayTip(W, 'reveal'), null);
}

// 4. Existing active tutorial is preserved even with >= 3 games
{
  const W = makeWorld({
    games: [
      { blue: 'u1', red: 'r1' },
      { blue: 'r1', red: 'u1' },
      { blue: 'u1', red: 'r1' },
    ],
    tutorial: { active: true, dismissed: false, collapsed: false, completed: {}, seenTips: {}, visited: {} },
  });
  const t = ensureTutorial(W);
  assert.equal(t.active, true);
  assert.equal(t.dismissed, false);
}

// 5. Auto-completion of all 6 tasks from routes and world state
{
  const W = makeWorld();
  let res = syncTutorialProgress(W);
  assert.equal(res.doneCount, 0);
  assert.equal(res.total, 6);
  assert.equal(res.allDone, false);
  assert.equal(res.nextTask.id, 'squad');
  assert.deepEqual(res.newlyCompleted, []);

  // Visit squad
  res = syncTutorialProgress(W, '#/squad/players');
  assert.deepEqual(res.newlyCompleted, ['squad']);
  assert.equal(res.doneCount, 1);
  assert.equal(res.nextTask.id, 'tactics');
  assert.equal(W.tutorial.visited['#/squad/players'], true);

  // Visit tactics (without leading hash should normalize)
  res = syncTutorialProgress(W, 'tactics');
  assert.deepEqual(res.newlyCompleted, ['tactics']);
  assert.equal(res.doneCount, 2);
  assert.equal(res.nextTask.id, 'scrim');
  assert.equal(W.tutorial.visited['#/tactics'], true);

  // Unrelated scrim does not complete task
  W.scrims.bookings.push({ teamA: 'r1', teamB: 'r2' });
  res = syncTutorialProgress(W);
  assert.deepEqual(res.newlyCompleted, []);

  // User scrim booking completes 'scrim'
  W.scrims.bookings.push({ teamA: 'u1', teamB: 'r1' });
  res = syncTutorialProgress(W);
  assert.deepEqual(res.newlyCompleted, ['scrim']);
  assert.equal(res.doneCount, 3);
  assert.equal(res.nextTask.id, 'soloq');

  // SoloQ focus on a roster player completes 'soloq'
  W.players.p2.soloqPlan = { champ: 'ahri' };
  res = syncTutorialProgress(W);
  assert.deepEqual(res.newlyCompleted, ['soloq']);
  assert.equal(res.doneCount, 4);
  assert.equal(res.nextTask.id, 'scout');

  // Scouting entry completes 'scout'
  W.scouting.p3 = { level: 1 };
  res = syncTutorialProgress(W);
  assert.deepEqual(res.newlyCompleted, ['scout']);
  assert.equal(res.doneCount, 5);
  assert.equal(res.nextTask.id, 'match');

  // User game played completes 'match'
  W.games.push({ blue: 'r1', red: 'u1' });
  res = syncTutorialProgress(W);
  assert.deepEqual(res.newlyCompleted, ['match']);
  assert.equal(res.doneCount, 6);
  assert.equal(res.allDone, true);
  assert.equal(res.nextTask, null);

  // Re-syncing does not re-emit newlyCompleted
  res = syncTutorialProgress(W, '#/squad/players');
  assert.deepEqual(res.newlyCompleted, []);
}

// 6. Alternate scrim completion triggers: autoScrim enabled and scrim history
{
  const W1 = makeWorld();
  W1.teams[0].training = { autoScrim: { enabled: true } };
  assert.deepEqual(syncTutorialProgress(W1).newlyCompleted, ['scrim']);

  const W2 = makeWorld();
  W2.scrims.history.push({ teamA: 'r1', teamB: 'u1' });
  assert.deepEqual(syncTutorialProgress(W2).newlyCompleted, ['scrim']);
}

// 7. markTutorialEvent rejects invalid ids and avoids duplicates
{
  const W = makeWorld();
  assert.equal(markTutorialEvent(W, 'nonexistent'), false);
  assert.equal(markTutorialEvent(W, 'squad'), true);
  assert.equal(markTutorialEvent(W, 'squad'), false);
  assert.equal(W.tutorial.completed.squad, true);
  assert.equal(W.tutorial.completed.nonexistent, undefined);
}

// 8. markTutorialVisit directly
{
  const W = makeWorld();
  assert.deepEqual(markTutorialVisit(W, '#/home'), []);
  assert.deepEqual(markTutorialVisit(W, '#/squad'), ['squad']);
  assert.deepEqual(markTutorialVisit(W, '#/squad/stats'), []);
  assert.deepEqual(markTutorialVisit(W, '#/tactics/doctrine'), ['tactics']);
}

// 9. Dismiss, collapse toggle, and replay lifecycle
{
  const W = makeWorld();
  ensureTutorial(W);
  assert.equal(toggleTutorialCollapsed(W), true);
  assert.equal(W.tutorial.collapsed, true);
  assert.equal(toggleTutorialCollapsed(W), false);
  assert.equal(W.tutorial.collapsed, false);

  markTutorialEvent(W, 'squad');
  dismissMatchdayTip(W, 'reveal');
  dismissTutorial(W);
  assert.equal(W.tutorial.active, false);
  assert.equal(W.tutorial.dismissed, true);
  assert.equal(getMatchdayTip(W, 'cards'), null);

  replayTutorial(W);
  assert.equal(W.tutorial.active, true);
  assert.equal(W.tutorial.dismissed, false);
  assert.equal(W.tutorial.collapsed, false);
  assert.deepEqual(W.tutorial.completed, {});
  assert.deepEqual(W.tutorial.seenTips, {});
  assert.deepEqual(W.tutorial.visited, {});
  assert.deepEqual(getMatchdayTip(W, 'reveal'), MATCHDAY_TIPS.reveal);
}

// 10. Matchday tip lifecycle
{
  const W = makeWorld();
  assert.deepEqual(getMatchdayTip(W, 'reveal'), MATCHDAY_TIPS.reveal);
  assert.deepEqual(getMatchdayTip(W, 'cards'), MATCHDAY_TIPS.cards);
  assert.deepEqual(getMatchdayTip(W, 'draft'), MATCHDAY_TIPS.draft);
  assert.deepEqual(getMatchdayTip(W, 'live'), MATCHDAY_TIPS.live);
  assert.equal(getMatchdayTip(W, 'unknown'), null);

  assert.equal(dismissMatchdayTip(W, 'unknown'), false);
  assert.equal(dismissMatchdayTip(W, 'draft'), true);
  assert.equal(getMatchdayTip(W, 'draft'), null);
  assert.deepEqual(getMatchdayTip(W, 'live'), MATCHDAY_TIPS.live);
}

console.log('tutorial.test.mjs: all assertions passed');
