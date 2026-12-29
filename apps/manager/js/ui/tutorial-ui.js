// Beginner Tutorial UI renderer: floating First-Week GM Guide widget & Match Day Coach Tips.
import {
  TUTORIAL_TASKS,
  ensureTutorial,
  syncTutorialProgress,
  dismissTutorial,
  replayTutorial,
  toggleTutorialCollapsed,
  getMatchdayTip,
  dismissMatchdayTip,
} from '../tutorial.js';
import { esc } from './dom.js';
import { go, save } from './state.js';

export { replayTutorial };

const HIDDEN_ROUTE_PREFIXES = ['menu', 'match', 'guide'];

function normalizeRoute(route) {
  return String(route || '').replace(/^#?\/?/, '');
}

function isHiddenRoute(route) {
  const clean = normalizeRoute(route);
  return HIDDEN_ROUTE_PREFIXES.some(prefix => clean === prefix || clean.startsWith(`${prefix}/`) || clean.startsWith(prefix));
}

function isTaskDone(st, id) {
  if (!st) return false;
  if (Array.isArray(st.completed)) return st.completed.includes(id);
  if (st.completed && typeof st.completed === 'object') return Boolean(st.completed[id]);
  if (Array.isArray(st.done)) return st.done.includes(id);
  if (st.done && typeof st.done === 'object') return Boolean(st.done[id]);
  return false;
}

function pulseTarget(selector) {
  if (!selector) return;
  setTimeout(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    el.classList.remove('tut-pulse');
    void el.offsetWidth; // restart animation if already applied
    el.classList.add('tut-pulse');
    setTimeout(() => el.classList.remove('tut-pulse'), 1800);
  }, 180);
}

/** Remove the floating First-Week GM Guide widget and mobile top-bar trigger if present. */
export function unmountTutorialWidget() {
  document.getElementById('tut-widget')?.remove();
  document.getElementById('tut-top-btn')?.remove();
}

// On phones the full guide card covers too much of the screen, so it triggers from a compact
// top-bar button (#tut-top-btn) and only opens while the player asks for it.
let compactExpandedRoute = null;
let lastTutorialRoute = null;

function mountTopTutorialButton(W, route, doneCount, total, allDone, compactOpen) {
  const header = document.querySelector('header.top');
  if (!header) return false;
  const guideLink = header.querySelector('a[href="#/guide"]');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'tut-top-btn';
  btn.className = `icon-btn tut-top-btn${compactOpen ? ' on' : ''}${allDone ? ' done' : ''}`;
  btn.setAttribute('aria-label', `GM Guide (${doneCount} of ${total} complete)`);
  btn.setAttribute('aria-expanded', String(Boolean(compactOpen)));
  btn.setAttribute('title', 'GM Guide');
  btn.innerHTML = `<span class="tut-spark" aria-hidden="true">✦</span><span class="badge tut-badge">${doneCount}/${total}</span>`;
  if (guideLink) header.insertBefore(btn, guideLink);
  else header.appendChild(btn);
  btn.addEventListener('click', () => {
    compactExpandedRoute = compactOpen ? null : route;
    mountTutorialWidget(W, route);
  });
  return true;
}

/** Mount or refresh the First-Week GM Guide widget for the current route. */
export function mountTutorialWidget(W, route = '') {
  unmountTutorialWidget();
  if (lastTutorialRoute !== route) {
    compactExpandedRoute = null;
    lastTutorialRoute = route;
  }
  if (!W || !W.userTeamId || isHiddenRoute(route)) return;

  const pre = ensureTutorial(W);
  if (!pre || !pre.active || pre.dismissed) return;

  syncTutorialProgress(W, route);
  const st = ensureTutorial(W);
  if (!st || !st.active || st.dismissed) return;

  const compact = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width:900px),(max-height:500px)').matches;
  const compactOpen = compact && compactExpandedRoute === route;
  const collapsed = compact ? !compactOpen : st.collapsed;
  const total = TUTORIAL_TASKS.length;
  const doneFlags = TUTORIAL_TASKS.map(t => isTaskDone(st, t.id));
  const doneCount = doneFlags.filter(Boolean).length;
  const allDone = total > 0 && doneCount === total;
  const nextIndex = doneFlags.findIndex(done => !done);
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  if (compact) {
    const mountedTopBtn = mountTopTutorialButton(W, route, doneCount, total, allDone, compactOpen);
    if (collapsed && mountedTopBtn) return;
  }

  const root = document.createElement('div');
  root.id = 'tut-widget';
  root.className = `tut-widget${collapsed ? ' tut-collapsed' : ''}${compact ? ' tut-compact' : ''}${compactOpen ? ' tut-compact-open' : ''}`;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'First-Week GM Guide');

  if (collapsed) {
    root.innerHTML = `
      <button type="button" class="tut-pill" data-tut-toggle aria-expanded="false">
        <span class="tut-spark">✦</span>
        <span class="tut-pill-label">GM Guide</span>
        <span class="tut-sep">·</span>
        <span class="tut-mono">${doneCount}/${total}</span>
        <span class="tut-caret" aria-hidden="true">▴</span>
      </button>
    `;
    document.body.appendChild(root);
    root.querySelector('[data-tut-toggle]')?.addEventListener('click', () => {
      if (compact) { compactExpandedRoute = route; mountTutorialWidget(W, route); return; }
      toggleTutorialCollapsed(W);
      save();
      mountTutorialWidget(W, route);
    });
    return;
  }

  const tasksHtml = TUTORIAL_TASKS.map((task, idx) => {
    const done = doneFlags[idx];
    const isNext = !allDone && idx === nextIndex;
    const cls = done ? 'tut-item done' : isNext ? 'tut-item next' : 'tut-item';
    return `
      <button type="button" class="${cls}" data-tut-task="${esc(task.id)}" ${done ? 'aria-disabled="false"' : ''}>
        <span class="tut-check" aria-hidden="true">${done ? '✓' : idx + 1}</span>
        <span class="tut-item-body">
          <span class="tut-item-title">${esc(task.title)}</span>
          ${task.desc ? `<span class="tut-item-desc">${esc(task.desc)}</span>` : ''}
          ${isNext && task.why ? `<span class="tut-item-why">${esc(task.why)}</span>` : ''}
        </span>
      </button>
    `;
  }).join('');

  root.innerHTML = `
    <div class="tut-card">
      <div class="tut-head">
        <div class="tut-head-left">
          <span class="tut-spark">✦</span>
          <span class="tut-title">FIRST-WEEK GM GUIDE</span>
        </div>
        <div class="tut-head-right">
          <span class="tut-count">${doneCount}/${total}</span>
          <button type="button" class="tut-icon-btn" data-tut-toggle aria-label="Minimize guide" title="Minimize">—</button>
          <button type="button" class="tut-icon-btn" data-tut-skip aria-label="Skip tutorial" title="Skip tutorial">×</button>
        </div>
      </div>

      <div class="tut-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${doneCount}">
        <i class="${allDone ? 'done' : ''}" style="width:${pct}%"></i>
      </div>

      ${allDone ? `
        <div class="tut-complete">
          <div class="tut-complete-copy">
            <b>Induction Complete!</b>
            <span>You're ready to lead the club.</span>
          </div>
          <button type="button" class="btn btn-primary btn-xs tut-finish-btn" data-tut-skip>Finish &amp; Hide</button>
        </div>
      ` : ''}

      <div class="tut-list">${tasksHtml}</div>

      <div class="tut-foot">
        <button type="button" class="tut-link" data-tut-skip>Skip tutorial</button>
        <a class="tut-link tut-guide-link" href="#/guide">Full guide →</a>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  root.querySelector('[data-tut-toggle]')?.addEventListener('click', () => {
    if (compact) { compactExpandedRoute = null; mountTutorialWidget(W, route); return; }
    toggleTutorialCollapsed(W);
    save();
    mountTutorialWidget(W, route);
  });

  root.querySelectorAll('[data-tut-skip]').forEach(btn => {
    btn.addEventListener('click', () => {
      dismissTutorial(W);
      save();
      unmountTutorialWidget();
    });
  });

  root.querySelectorAll('[data-tut-task]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-tut-task');
      const task = TUTORIAL_TASKS.find(t => t.id === id);
      if (!task || isTaskDone(st, task.id)) return;
      if (compact) {
        const before = location.hash;
        compactExpandedRoute = null;
        if (task.route) go(task.route);
        if (location.hash === before) mountTutorialWidget(W, route);
      } else if (task.route) {
        go(task.route);
      }
      pulseTarget(task.selector);
    });
  });
}

/** Remove the Match Day Head Coach Tip banner from document.body if present. */
export function unmountMatchdayTip() {
  document.getElementById('tut-md-tip')?.remove();
}

/** Mount a non-blocking Head Coach Tip banner for a Match Day phase. */
export function mountMatchdayTip(W, phase) {
  unmountMatchdayTip();
  if (!W || !phase) return;

  const tip = getMatchdayTip(W, phase);
  if (!tip) return;

  const el = document.createElement('aside');
  el.id = 'tut-md-tip';
  el.className = `tut-md-tip tut-md-${phase}`;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');

  el.innerHTML = `
    <div class="tut-md-top">
      <span class="tut-md-badge">COACH TIP</span>
      ${tip.badge ? `<span class="tut-md-phase">${esc(tip.badge)}</span>` : ''}
      <strong class="tut-md-title">${esc(tip.title)}</strong>
    </div>
    <p class="tut-md-body">${esc(tip.body)}</p>
    <div class="tut-md-actions">
      <button type="button" class="btn btn-primary btn-xs" data-tut-tip-ok>Got it</button>
      <button type="button" class="btn btn-ghost btn-xs" data-tut-tip-off>Disable tips</button>
    </div>
  `;

  document.body.appendChild(el);

  el.querySelector('[data-tut-tip-ok]')?.addEventListener('click', () => {
    dismissMatchdayTip(W, phase);
    save();
    unmountMatchdayTip();
  });

  el.querySelector('[data-tut-tip-off]')?.addEventListener('click', () => {
    dismissTutorial(W);
    save();
    unmountMatchdayTip();
    unmountTutorialWidget();
  });
}
