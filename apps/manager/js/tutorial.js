// Pure state & logic module for the Hybrid (Option B + C) Beginner Tutorial.
// No DOM imports. All state is stored additively on W.tutorial with no save-version bump.

export const TUTORIAL_TASKS = [
  {
    id: 'squad',
    title: 'Review your Starting 5',
    desc: 'Check starter roles, condition, and morale.',
    why: 'Starters with low condition or off-role picks lose duels; potential & personality stay hidden like FM.',
    route: '#/squad/players',
    selector: '.sq-grid, table',
  },
  {
    id: 'tactics',
    title: 'Choose a Team Doctrine',
    desc: 'Pick your tactical identity in Tactics.',
    why: 'Your Doctrine shapes teamplay and counters rival styles; build Sharpness through scrims.',
    route: '#/tactics',
    selector: '.tact-docs',
  },
  {
    id: 'scrim',
    title: 'Book a Scrim or enable Auto-Book',
    desc: 'Schedule practice blocks in Training.',
    why: 'Scrims build Doctrine Sharpness, grind champion mastery, and unlock 60-day rival intel.',
    route: '#/training/scrims',
    selector: '#book-scrim-btn, #auto-scrim-toggle',
  },
  {
    id: 'soloq',
    title: 'Set a SoloQ Champion Focus',
    desc: 'Assign a practice champion in Training > Individual.',
    why: 'Players pick their Focus Champ more often in Solo Queue to level up mastery faster.',
    route: '#/training/individual',
    selector: 'select[data-sqchamp]',
  },
  {
    id: 'scout',
    title: 'Scout a Transfer Target',
    desc: 'Send scouts to evaluate a rival or free agent.',
    why: 'Non-user abilities, masked attributes, and champion mastery are only revealed after scouting.',
    route: '#/transfers/market',
    selector: '[data-scout], #freal',
  },
  {
    id: 'match',
    title: 'Play Your First Match',
    desc: 'Advance to your first fixture and coach match day.',
    why: 'Match Day flows through Arena Reveal → Tactic Cards → Draft → Live Coaching Shouts.',
    route: '#/home',
    selector: '#continue',
  },
];

const TASK_IDS = new Set(TUTORIAL_TASKS.map(t => t.id));

export const MATCHDAY_TIPS = {
  reveal: {
    id: 'reveal',
    badge: 'Step 1 · Arena',
    title: 'Arena Reveal',
    body: 'Each match rolls a live Arena that changes map rules, neutral objectives, and which champion classes thrive. Check the Arena modifiers before locking in your plan.',
  },
  cards: {
    id: 'cards',
    badge: 'Step 2 · Cards',
    title: 'Tactic Cards',
    body: 'You have a 6 Focus budget and can equip up to 3 Tactic Cards. Cards used in a series enter Fearless rest, so rotate around Arena Fit and matchup needs.',
  },
  draft: {
    id: 'draft',
    badge: 'Step 3 · Draft',
    title: 'Pick & Ban Draft',
    body: 'Tap or hover either team’s Tactic Cards to see the holder and effect. Watch the gold ◆ Staff hints and Comp Fit indicator to build a cohesive five into the rolled Arena.',
  },
  live: {
    id: 'live',
    badge: 'Step 4 · Live',
    title: 'Live Match Coaching',
    body: 'Use the speed controls (1x / 2x / 4x) to pace the game. Trigger Doctrine Pivots to adapt your team shape and spend Coaching Shouts when momentum swings.',
  },
};

function defaultTutorial(isVeteran = false) {
  return {
    active: !isVeteran,
    dismissed: isVeteran,
    collapsed: false,
    completed: {},
    seenTips: {},
    visited: {},
  };
}

function getUserTeam(W) {
  if (!W || !W.userTeamId) return null;
  return (W.teams ?? []).find(t => t.id === W.userTeamId) ?? null;
}

function resolveRosterPlayers(W, u) {
  const seen = new Set();
  const out = [];
  const list = [...(u?.starters ?? []), ...(u?.players ?? [])];
  for (const entry of list) {
    if (!entry) continue;
    const p = typeof entry === 'string' ? W.players?.[entry] : entry;
    if (!p) continue;
    const key = p.id ?? entry;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function normalizeRoute(route) {
  if (typeof route !== 'string') return '';
  const trimmed = route.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('#/')) return trimmed;
  if (trimmed.startsWith('/')) return `#${trimmed}`;
  return `#/${trimmed}`;
}

export function ensureTutorial(W) {
  if (!W || typeof W !== 'object') return defaultTutorial(true);
  if (!W.tutorial || typeof W.tutorial !== 'object') {
    const isVeteran = (W.games?.length ?? 0) >= 3;
    W.tutorial = defaultTutorial(isVeteran);
    return W.tutorial;
  }
  const t = W.tutorial;
  t.active = typeof t.active === 'boolean' ? t.active : !t.dismissed;
  t.dismissed = Boolean(t.dismissed);
  t.collapsed = Boolean(t.collapsed);
  t.completed = t.completed && typeof t.completed === 'object' ? t.completed : {};
  t.seenTips = t.seenTips && typeof t.seenTips === 'object' ? t.seenTips : {};
  t.visited = t.visited && typeof t.visited === 'object' ? t.visited : {};
  return t;
}

export function markTutorialEvent(W, taskId) {
  const t = ensureTutorial(W);
  if (!TASK_IDS.has(taskId)) return false;
  if (t.completed[taskId]) return false;
  t.completed[taskId] = true;
  return true;
}

export function markTutorialVisit(W, route) {
  const t = ensureTutorial(W);
  const norm = normalizeRoute(route);
  const newlyCompleted = [];
  if (!norm) return newlyCompleted;
  t.visited[norm] = true;
  if (norm === '#/squad' || norm.startsWith('#/squad/')) {
    if (markTutorialEvent(W, 'squad')) newlyCompleted.push('squad');
  }
  if (norm === '#/tactics' || norm.startsWith('#/tactics/')) {
    if (markTutorialEvent(W, 'tactics')) newlyCompleted.push('tactics');
  }
  return newlyCompleted;
}

function hasScrimActivity(W, u) {
  if (!u) return false;
  if (u.training?.autoScrim?.enabled) return true;
  const bookings = W.scrims?.bookings ?? [];
  if (bookings.some(b => b && (b.teamA === u.id || b.teamB === u.id))) return true;
  const history = W.scrims?.history ?? [];
  if (history.some(h => h && (h.teamA === u.id || h.teamB === u.id))) return true;
  return false;
}

function hasSoloqFocus(W, u) {
  if (!u) return false;
  return resolveRosterPlayers(W, u).some(p => Boolean(p?.soloqPlan?.champ));
}

function hasScoutingActivity(W) {
  return Object.keys(W.scouting ?? {}).length > 0;
}

function hasPlayedMatch(W, u) {
  if (!u) return false;
  return (W.games ?? []).some(g => g && (g.blue === u.id || g.red === u.id));
}

export function syncTutorialProgress(W, route = '') {
  const state = ensureTutorial(W);
  const newlyCompleted = [];

  if (route) {
    newlyCompleted.push(...markTutorialVisit(W, route));
  }

  const u = getUserTeam(W);
  if (hasScrimActivity(W, u) && markTutorialEvent(W, 'scrim')) newlyCompleted.push('scrim');
  if (hasSoloqFocus(W, u) && markTutorialEvent(W, 'soloq')) newlyCompleted.push('soloq');
  if (hasScoutingActivity(W) && markTutorialEvent(W, 'scout')) newlyCompleted.push('scout');
  if (hasPlayedMatch(W, u) && markTutorialEvent(W, 'match')) newlyCompleted.push('match');

  const doneCount = TUTORIAL_TASKS.filter(task => Boolean(state.completed[task.id])).length;
  const total = TUTORIAL_TASKS.length;
  const allDone = doneCount === total;
  const nextTask = TUTORIAL_TASKS.find(task => !state.completed[task.id]) ?? null;

  return { newlyCompleted, doneCount, total, allDone, nextTask, state };
}

export function dismissTutorial(W) {
  const t = ensureTutorial(W);
  t.active = false;
  t.dismissed = true;
  return t;
}

export function replayTutorial(W) {
  W.tutorial = defaultTutorial(false);
  return W.tutorial;
}

export function toggleTutorialCollapsed(W) {
  const t = ensureTutorial(W);
  t.collapsed = !t.collapsed;
  return t.collapsed;
}

export function getMatchdayTip(W, phase) {
  const t = ensureTutorial(W);
  if (!t.active || t.dismissed) return null;
  const tip = MATCHDAY_TIPS[phase];
  if (!tip) return null;
  if (t.seenTips[phase]) return null;
  return tip;
}

export function dismissMatchdayTip(W, phase) {
  const t = ensureTutorial(W);
  if (!Object.hasOwn(MATCHDAY_TIPS, phase)) return false;
  t.seenTips[phase] = true;
  return true;
}
