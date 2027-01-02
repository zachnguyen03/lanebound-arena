// App shell: hash router, top bar with tabs / inbox / settings / date + Continue, sim controls,
// main menu, new career, settings, season rollover and inbox.
import {
  createWorld, newSeason, setUserTeam, userTeam, team, unread, fmtDate, playDay, endDay, simTo, userSeriesToday, nextUserSeries, currentSplit,
  ensureWorldData, ensureEsportsNames,
  REGIONS, REGION_INFO, TIERS, WAGE_CAP, leagueTeams, strength, D, overall, teamPlayers, tierName, acceptOffer, rejectOffer, acceptSponsor, ordinal, money as addMoney,
  QUOTA_SWISS, intlFormatOf,
  takeJob, confLabel, applyChoice, gameSummary,
  primaryContinueState, nextMilestones, calendarStripDays, simBaseline, simStopCheck, collectDayTicker,
} from '../career.js';
import { state, go, run, save, autosave, applySettings, applyInboxTarget } from './state.js';
import { listSaves, homeSlot, readSave, deleteSave, SLOTS, SLOT_LABEL, hasLegacySave, clearLegacySave, importSave } from './store.js';
import { esc, $, on, money, crest, sprite, flagIcon, modal, toast, empty, card, seg, select, download, newsMeta, fmtNewsBody, scoreGraph, isPhone } from './dom.js';
import * as S from './screens.js';
import { guide } from './guide.js';
import { mountTutorialWidget, unmountTutorialWidget, unmountMatchdayTip, replayTutorial } from './tutorial-ui.js';
import { CHAMPS, roleLabel } from '../data.js';

// Cached lazy loaders for heavy views so the initial bundle stays small.
let compsP, matchdayP, championsP, cardsP;
const loadComps = () => (compsP ??= import('./comps.js'));
const loadMatchday = () => (matchdayP ??= import('./matchday.js'));
const loadChampions = () => (championsP ??= import('./champions.js'));
const loadCards = () => (cardsP ??= import('./cards.js'));

const app = document.getElementById('app');
const TABS = [
  ['home', 'Home'], ['squad', 'Squad'], ['training', 'Training'], ['tactics', 'Tactics'], ['transfers', 'Transfers'],
  ['soloq', 'Solo Queue'], ['competitions', 'Competitions'], ['champions', 'Champions'], ['stats', 'Stats'], ['club', 'Club'],
];
const SUBS = {
  squad: [['players', 'Players'], ['lineup', 'Lineup'], ['contracts', 'Contracts'], ['academy', 'Academy']],
  transfers: [['market', 'Market'], ['shortlist', 'Shortlist'], ['offers', 'Offers'], ['world', 'World Transfers']],
  competitions: [['league', 'League'], ['world', 'World'], ['bracket', 'Bracket'], ['international', 'International'], ['worldcup', 'World Cup'], ['schedule', 'Schedule'], ['awards', 'Awards']],
  champions: [['spotlight', 'Spotlight'], ['meta', 'Meta'], ['cards', 'Cards']],
  stats: [['overview', 'Overview'], ['datahub', 'Data Hub'], ['players', 'Players'], ['champions', 'Champions'], ['cards', 'Cards'], ['teams', 'Teams'], ['games', 'Games'], ['replays', 'Replays'], ['economy', 'Economy'], ['records', 'Records'], ['hof', 'Hall of Fame']],
  club: [['finance', 'Finance'], ['board', 'Board & Governance'], ['history', 'Club History']],
};
const VIEWS = {
  home: S.home, squad: S.squad, training: S.training, tactics: S.tactics, transfers: S.transfers, soloq: S.soloqScreen, club: S.club, player: S.player, team: S.teamView, coach: S.coachView, negotiate: S.negotiate,
  inbox, settings, guide,
};

// ---------- Router ----------
let routeSeq = 0;
async function route() {
  const mySeq = ++routeSeq;
  if (state.cleanupView) {
    try { state.cleanupView(); } catch (e) { console.warn('cleanupView failed', e); }
    state.cleanupView = null;
  }
  const [name = 'menu', ...args] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const W = state.W;
  if (name === 'dev' && args[0] === 'cards') {
    unmountTutorialWidget();
    unmountMatchdayTip();
    const { devCards } = await loadCards();
    if (mySeq !== routeSeq) return;
    return devCards(app); // dev-only card gallery, works without a save
  }
  if (!W?.userTeamId || name === 'menu' || name === 'new') {
    unmountTutorialWidget();
    unmountMatchdayTip();
  }
  if (name === 'guide' && !W?.userTeamId) return barePage(guide);
  if (name === 'settings' && !W) return barePage(settings);
  if (name === 'menu' || (!W && name !== 'new')) return mainMenu();
  if (name === 'new') return newCareer(args[0], mySeq);
  if (W && !W.userTeamId) return name === 'jobs' ? jobs() : go('#/jobs');
  if (!W?.userTeamId) return go('#/menu');
  if (name === 'match') {
    unmountTutorialWidget();
    const M = await loadMatchday();
    if (mySeq !== routeSeq) return;
    return M.match(app, args[0]);
  }
  if (name === 'report') {
    unmountMatchdayTip();
    const M = await loadMatchday();
    if (mySeq !== routeSeq) return;
    return M.report(app, args[0], +args[1] || null);
  }
  if (name === 'rollover') {
    unmountTutorialWidget();
    unmountMatchdayTip();
    return rollover();
  }
  if (name === 'competitions' && args[0] === 'meta') return go('#/champions/meta');

  const tab = TABS.find(t => t[0] === name) ? name : null;
  const subMatch = !!SUBS[name] && !!args[0] && SUBS[name].some(s => s[0] === args[0]);
  const sub = SUBS[name] ? (subMatch ? args[0] : SUBS[name][0][0]) : null;
  const viewArgs = SUBS[name] ? (subMatch ? args.slice(1) : args) : args;
  const topTab = tab ?? (['inbox', 'settings', 'guide'].includes(name) ? name : '');
  app.innerHTML = `${topBar(topTab, name)}${sub ? `<nav class="subtabs" aria-label="Sections">${SUBS[name].map(([k, l]) => `<a href="#/${name}/${k}" class="${k === sub ? 'on' : ''}"><span class="${k === sub ? 'on' : ''}">${l}</span></a>`).join('')}</nav>` : ''}<main id="view" class="view"></main>`;
  try {
    app.querySelector('.subtabs a.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
  } catch { /* ignore unsupported scrollIntoView options */ }
  wireTop();
  const el = $('#view', app);
  try {
    let view = VIEWS[name];
    if (name === 'stats' && sub === 'replays') {
      const M = await loadMatchday();
      if (mySeq !== routeSeq) return;
      view = M.replays;
    } else if (name === 'competitions' || name === 'stats') {
      const C = await loadComps();
      if (mySeq !== routeSeq) return;
      view = name === 'competitions' ? C.competitions : C.stats;
    } else if (name === 'champions') {
      const { championsView } = await loadChampions();
      if (mySeq !== routeSeq) return;
      view = championsView;
    }
    (view ?? S.home)(el, viewArgs, sub);
    if (name !== 'match') unmountMatchdayTip();
    mountTutorialWidget(W, `${name}${sub ? '/' + sub : ''}`);
  } catch (e) { console.error(e); el.innerHTML = errorState(e); }
}
// Page without a career: no top bar, just a way back.
function barePage(view) {
  app.innerHTML = `<header class="top"><a class="wm" href="#/menu">LANE<i>/</i>BOUND</a><span class="sp"></span><a class="btn btn-ghost" href="#/menu">Main menu</a></header><main id="view" class="view"></main>`;
  view($('#view', app));
}
state.rerender = route;
window.addEventListener('hashchange', route);
const errorState = e => `<div class="pad">${empty('Something went wrong drawing this screen', esc(e.message), '<a class="btn btn-secondary" href="#/home">Back to Home</a>')}</div>`;

// ---------- Top bar ----------
const ROUTE_TITLES = {
  inbox: 'Inbox',
  settings: 'Settings',
  guide: 'How to Play',
  player: 'Player',
  team: 'Team',
  coach: 'Coach',
  negotiate: 'Negotiate',
};
const BACK_ROUTES = new Set(['player', 'team', 'coach', 'negotiate', 'inbox', 'settings', 'guide']);
const DOCK_TABS = new Set(['home', 'squad', 'tactics']);
const MORE_TABS = [
  ['training', 'Training'],
  ['transfers', 'Transfers'],
  ['soloq', 'Solo Queue'],
  ['competitions', 'Competitions'],
  ['champions', 'Champions'],
  ['stats', 'Stats'],
  ['club', 'Club'],
  ['inbox', 'Inbox'],
  ['settings', 'Settings'],
];
const TAB_ICONS = {
  home: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 8.2 9 2.6l6.5 5.6"/><path d="M4.5 7v8.2h3.2v-4.2h2.6v4.2h3.2V7"/></svg>',
  squad: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.8" cy="5.8" r="2.5"/><path d="M2.3 15.2c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2"/><circle cx="12.8" cy="6.6" r="2"/><path d="M12.5 11.3c1.9.2 3.2 1.6 3.2 3.9"/></svg>',
  tactics: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.8" width="13" height="12.4" rx="1.5"/><circle cx="5.8" cy="11.5" r="1.2"/><circle cx="12.2" cy="6.5" r="1.2"/><path d="M6.8 10.6 11.2 7.4"/></svg>',
  more: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="2.8" width="5" height="5" rx="1"/><rect x="10.2" y="2.8" width="5" height="5" rx="1"/><rect x="2.8" y="10.2" width="5" height="5" rx="1"/><rect x="10.2" y="10.2" width="5" height="5" rx="1"/></svg>',
};
const MORE_ICONS = {
  training: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="6"/><circle cx="9" cy="9" r="2.2"/><path d="M9 3v2M9 13v2M3 9h2M13 9h2"/></svg>',
  transfers: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.2h11.5l-2.8-2.8"/><path d="M15 11.8H3.5l2.8 2.8"/></svg>',
  soloq: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.2 14.5 9 9 15.8 3.5 9Z"/><path d="M9 6.2v5.6M6.2 9h5.6"/></svg>',
  competitions: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 3.2h7v4.5a3.5 3.5 0 0 1-7 0Z"/><path d="M5.5 4.8H3.2v1.6a2.2 2.2 0 0 0 2.3 2.2M12.5 4.8h2.3v1.6a2.2 2.2 0 0 1-2.3 2.2"/><path d="M9 11.2v3.3M6 14.8h6"/></svg>',
  champions: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2.4 14.2 4.6v4.3c0 3.3-2.2 5.6-5.2 6.7-3-1.1-5.2-3.4-5.2-6.7V4.6Z"/></svg>',
  stats: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 14.8V9.5M7.2 14.8V6.2M10.8 14.8V8M14.5 14.8V3.8"/></svg>',
  club: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15.2h12"/><path d="M4.5 15.2V6.8L9 3.2l4.5 3.6v8.4"/><path d="M7.6 15.2v-3.5h2.8v3.5"/></svg>',
  inbox: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="4" width="13.6" height="10" rx="1.2"/><path d="m2.6 4.8 6.4 4.8 6.4-4.8"/></svg>',
  settings: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="2.4"/><path d="M9 2v2M9 14v2M2 9h2M14 9h2M4.1 4.1l1.4 1.4M12.5 12.5l1.4 1.4M4.1 13.9l1.4-1.4M12.5 5.5l1.4-1.4"/></svg>',
};

export function dateLabel(W) {
  const d = W.day, y = W.year;
  const phase = d < D(W, 0, 5) ? 'Pre-season' : d < D(W, 3, 31) ? 'Spring Split' : d < D(W, 4, 6) ? 'Spring break' : d < D(W, 5, 1) ? 'Vernal Invitational'
    : d < D(W, 6, 6) ? 'Mid-season' : d < D(W, 8, 30) ? 'Summer Split' : d < D(W, 9, 1) ? 'Promotion' : d < D(W, 10, 1) ? 'Grand Convergence'
    : d >= D(W, 10, 22) && d <= D(W, 11, 20) ? 'World Cup' : 'Off-season';
  return `${fmtDate(y, d)} ${y} · <b>${phase}</b>`;
}
function topBar(tab, routeName = tab) {
  const W = state.W, n = unread(W);
  const cst = primaryContinueState(W);
  const btnCls = cst.kind === 'match' ? 'btn-blue' : cst.kind === 'respond' ? 'btn-warn' : 'btn-primary';
  const moreOn = !!tab && MORE_TABS.some(([k]) => k === tab);
  const activeRoute = routeName || tab || 'home';
  const title = TABS.find(t => t[0] === activeRoute)?.[1] ?? ROUTE_TITLES[activeRoute] ?? 'Home';
  const showBack = BACK_ROUTES.has(activeRoute);
  return `<header class="top">
    <a class="wm" href="#/home">LANE<i>/</i>BOUND</a>
    ${showBack ? '<button type="button" class="m-back" id="m-back" aria-label="Go back">←</button>' : ''}
    <span class="m-top-title">${esc(title)}</span>
    <nav class="tabs" aria-label="Main">${TABS.map(([k, l]) => DOCK_TABS.has(k)
      ? `<a class="tab ${tab === k ? 'on' : ''}" data-tab="${k}" href="#/${k}"><span class="tab-ic" aria-hidden="true">${TAB_ICONS[k]}</span><span class="tab-lbl">${l}</span></a>`
      : `<a class="tab ${tab === k ? 'on' : ''}" data-tab="${k}" href="#/${k}">${l}</a>`).join('')}<button type="button" class="tab tab-more ${moreOn ? 'on' : ''}" id="more" aria-expanded="false" aria-controls="more-sheet"><span class="tab-ic" aria-hidden="true">${TAB_ICONS.more}</span><span class="tab-lbl">More</span></button></nav>
    <div class="more-scrim" id="more-scrim" aria-hidden="true"></div>
    <div class="more-sheet" id="more-sheet" role="dialog" aria-label="Navigation menu">
      <div class="more-head"><span>Navigation</span><button type="button" class="more-close" id="more-close" aria-label="Close menu">×</button></div>
      <div class="more-grid">${MORE_TABS.map(([k, l]) => `<a class="more-item ${tab === k ? 'on' : ''}" data-more-tab="${k}" href="#/${k}"><span class="more-ic" aria-hidden="true">${MORE_ICONS[k]}</span><span class="more-lbl">${l}</span>${k === 'inbox' && n ? `<span class="more-badge">${n > 99 ? '99+' : n}</span>` : ''}</a>`).join('')}</div>
    </div>
    <span class="sp"></span>
    <a class="icon-btn ${tab === 'inbox' ? 'on' : ''}" href="#/inbox" aria-label="Inbox, ${n} unread"><svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" stroke-width="1.5"><rect x=".75" y=".75" width="16.5" height="12.5"/><path d="m1 1 8 6 8-6"/></svg>${n ? `<span class="badge">${n > 99 ? '99+' : n}</span>` : ''}</a>
    <a class="icon-btn ${tab === 'guide' ? 'on' : ''}" href="#/guide" aria-label="How to play" title="How to play"><b>?</b></a>
    <a class="icon-btn ${tab === 'settings' ? 'on' : ''}" href="#/settings" aria-label="Settings"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="9" cy="9" r="2.5"/><path d="M9 1v2.5M9 14.5V17M1 9h2.5M14.5 9H17M3.3 3.3l1.8 1.8M12.9 12.9l1.8 1.8M3.3 14.7l1.8-1.8M12.9 5.1l1.8-1.8"/></svg></a>
    <span class="date" id="date">${dateLabel(W)}</span>
    ${state.busy
      ? '<button class="btn btn-secondary" id="stop">Stop</button>'
      : `<span class="cont"><button class="btn ${btnCls}" id="continue" title="Spacebar">${esc(cst.label)}</button><button class="btn btn-ghost btn-xs" id="stepday" title="Advance 1 day">+1d</button><button class="btn btn-ghost" id="simmenu" aria-label="Sim & Holiday controls" aria-haspopup="menu" title="Sim / Go on Holiday">▾</button></span>`}
  </header>`;
}
function setMoreOpen(open) {
  const sheet = $('#more-sheet', app);
  const scrim = $('#more-scrim', app);
  const more = $('#more', app);
  sheet?.classList.toggle('open', open);
  scrim?.classList.toggle('open', open);
  scrim?.setAttribute('aria-hidden', String(!open));
  more?.classList.toggle('open-on', open);
  more?.setAttribute('aria-expanded', String(open));
}
function wireTop() {
  $('#continue', app)?.addEventListener('click', () => handlePrimaryContinue());
  $('#stepday', app)?.addEventListener('click', () => advance('day'));
  $('#stop', app)?.addEventListener('click', () => { state.stop = true; });
  $('#simmenu', app)?.addEventListener('click', simMenu);
  $('#m-back', app)?.addEventListener('click', () => {
    const before = location.hash;
    if (history.length > 1) {
      history.back();
      setTimeout(() => {
        if (location.hash === before) go('#/home');
      }, 120);
    } else {
      go('#/home');
    }
  });
  $('#more', app)?.addEventListener('click', e => {
    e.stopPropagation();
    const isOpen = $('#more-sheet', app)?.classList.contains('open');
    setMoreOpen(!isOpen);
  });
  $('#more-scrim', app)?.addEventListener('click', () => setMoreOpen(false));
  $('#more-close', app)?.addEventListener('click', () => setMoreOpen(false));
  $('#more-sheet', app)?.addEventListener('click', e => {
    if (e.target.closest('a')) setMoreOpen(false);
  });
  $('.tabs', app)?.addEventListener('click', e => {
    if (!e.target.closest('a.tab')) return;
    setMoreOpen(false);
  });
}
document.addEventListener('click', e => {
  const sheet = document.querySelector('#more-sheet.open');
  if (sheet && !sheet.contains(e.target) && !e.target.closest('#more')) {
    setMoreOpen(false);
  }
});
// Phones keep a copy of the game, so it opens and plays with no signal (sw.js, built files only).
if (import.meta.env?.PROD && isPhone()) navigator.serviceWorker?.register('/sw.js').catch(() => {});
// Phones drop background tabs without warning, so save when the game is hidden. Not mid-match: a game only counts once it is recorded.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.W?.userTeamId && !state.busy && !location.hash.startsWith('#/match')) autosave();
});

// Global FM hotkeys: Space triggers Continue (or pauses while simming); Esc pauses simulation.
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.querySelector('#more-sheet.open')) {
    e.preventDefault();
    setMoreOpen(false);
    return;
  }
  if (!state.W || !state.W.userTeamId) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'Escape' && state.busy) {
    e.preventDefault();
    state.stop = true;
    return;
  }
  if (e.code === 'Space') {
    if (document.querySelector('.scrim')) return;
    if (['#/match/', '#/report/', '#/guide'].some(h => location.hash.startsWith(h))) return; // guide: Space scrolls
    e.preventDefault();
    if (state.busy) state.stop = true;
    else handlePrimaryContinue();
  }
});

function handlePrimaryContinue() {
  const W = state.W;
  if (!W || state.busy) return;
  const cst = primaryContinueState(W);
  if (cst.kind === 'respond' && cst.targetItem?.kind === 'inbox_choice') {
    state.inboxTarget = cst.targetItem.id;
    if (location.hash === '#/inbox') return route();
    return go('#/inbox');
  }
  if (cst.route) return go(cst.route);
  advance('continue', { label: 'Next event or match' });
}

function simMenu() {
  const W = state.W, next = nextUserSeries(W);
  const nextOpp = next ? team(W, next.a === W.userTeamId ? next.b : next.a) : null;
  const milestones = nextMilestones(W, 4);
  const s = state.settings;
  const targetDateVal = new Date(Date.UTC(W.year, 0, W.day + 15)).toISOString().slice(0, 10);
  const tipHtml = isPhone()
    ? 'Tip: The sim pauses when something needs your call.'
    : 'Tip: Press <b>Space</b> to Continue or Pause anytime.';

  modal(`<div class="ch"><h3>Sim &amp; Go on Holiday</h3><span class="meta">FM-style processing controls</span></div>
    <div class="mbody sim-modal-grid">
      <div class="stack">
        <h4 class="caps dim">Quick targets</h4>
        <div class="sim-presets">
          <button class="btn btn-secondary" data-mode="day">+1 Day</button>
          <button class="btn btn-secondary" data-mode="match">Next Match${next ? ` · ${esc(nextOpp?.tag ?? '')} (${fmtDate(W.year, next.day)})` : ''}</button>
          <button class="btn btn-secondary" data-jump="7">+1 Week</button>
          <button class="btn btn-secondary" data-jump="14">+2 Weeks</button>
          <button class="btn btn-secondary" data-jump="30">+1 Month</button>
          <button class="btn btn-secondary" data-mode="season">End of Season (Dec 31)</button>
        </div>
        ${milestones.length ? `<h4 class="caps dim mt">Next milestones</h4><div class="sim-presets">${milestones.map(ms => `<button class="btn btn-ghost sim-ms" data-msyear="${ms.year}" data-msday="${ms.day}" data-mslabel="${esc(ms.label)}"><span>${esc(ms.label)}</span><span class="dim small">${fmtDate(ms.year, ms.day)}</span></button>`).join('')}</div>` : ''}
        <h4 class="caps dim mt">Custom date</h4>
        <div class="row" style="gap:8px"><input type="date" id="until" value="${targetDateVal}"><button class="btn btn-primary btn-xs" data-mode="date">Go to date ▸</button></div>
      </div>

      <div class="stack sim-dirs">
        <h4 class="caps dim">Holiday &amp; pause directives</h4>
        <label class="sim-chk"><input type="checkbox" id="dirAuto"> <span><b>Go on Holiday</b> (auto-play my matches)</span></label>
        <label class="sim-chk"><input type="checkbox" id="dirMust" ${s.pauseMustRespond !== false ? 'checked' : ''}> <span>Pause on Must-Respond decisions</span></label>
        <label class="sim-chk"><input type="checkbox" id="dirOffers" ${s.pauseOffers !== false ? 'checked' : ''}> <span>Pause on transfer offers &amp; job approaches</span></label>
        <label class="sim-chk"><input type="checkbox" id="dirInj" ${s.pauseInjuries !== false ? 'checked' : ''}> <span>Pause on player injuries &amp; recoveries</span></label>
        <label class="sim-chk"><input type="checkbox" id="dirScout" ${s.pauseScouting ? 'checked' : ''}> <span>Pause on scouting reports</span></label>
        <label class="sim-chk"><input type="checkbox" id="dirEv" ${s.pauseEvents ? 'checked' : ''}> <span>Pause on major events (Patch / World Cup)</span></label>
        <div class="row between mt small"><span class="dim">Processing speed</span>${seg('simspd', [['normal', 'Normal'], ['fast', 'Fast']], s.simSpeed ?? 'normal')}</div>
      </div>
    </div>
    <div class="mfoot"><span class="dim small">${tipHtml}</span><span class="sp"></span><button class="btn btn-ghost" data-close>Cancel</button></div>`, (m, close) => {
    const syncDirs = () => {
      s.pauseMustRespond = m.querySelector('#dirMust').checked;
      s.pauseOffers = m.querySelector('#dirOffers').checked;
      s.pauseInjuries = m.querySelector('#dirInj').checked;
      s.pauseScouting = m.querySelector('#dirScout').checked;
      s.pauseEvents = m.querySelector('#dirEv').checked;
      applySettings();
    };
    on(m, 'input[type="checkbox"]', 'change', syncDirs);
    on(m, '[data-simspd]', 'click', b => {
      s.simSpeed = b.dataset.simspd;
      applySettings();
      m.querySelectorAll('[data-simspd]').forEach(x => x.classList.toggle('on', x === b));
    });
    const getAuto = () => m.querySelector('#dirAuto').checked;

    on(m, '[data-mode]', 'click', b => {
      syncDirs();
      const mode = b.dataset.mode;
      let until = mode, label = mode === 'season' ? 'End of Season' : mode === 'match' ? 'Next Match' : '1 Day';
      const autoUser = mode === 'season' ? true : getAuto();
      if (mode === 'date') {
        const v = new Date(m.querySelector('#until').value);
        if (isNaN(v)) return toast('Pick a date.', true);
        until = { year: v.getUTCFullYear(), day: Math.round((v - Date.UTC(v.getUTCFullYear(), 0, 1)) / 864e5) };
        label = fmtDate(until.year, until.day);
      }
      close();
      advance(until, { autoUser, label });
    });
    on(m, '[data-jump]', 'click', b => {
      syncDirs();
      const days = +b.dataset.jump;
      const dt = new Date(Date.UTC(W.year, 0, 1 + W.day + days));
      const yr = dt.getUTCFullYear();
      const until = { year: yr, day: Math.round((dt - Date.UTC(yr, 0, 1)) / 864e5) };
      close();
      advance(until, { autoUser: getAuto(), label: `+${days} days` });
    });
    on(m, '[data-msday]', 'click', b => {
      syncDirs();
      const until = { year: +b.dataset.msyear, day: +b.dataset.msday };
      close();
      advance(until, { autoUser: getAuto(), label: b.dataset.mslabel });
    });
  }, { wide: true });
}

// ---------- FM-style Live Processing Overlay ----------
let simOverlayEl = null;
let simOverlayRefs = null;
function ensureSimOverlay() {
  if (simOverlayEl && simOverlayRefs) return simOverlayRefs;
  simOverlayEl = document.createElement('div');
  simOverlayEl.className = 'sim-ov-bg';
  simOverlayEl.innerHTML = `<div class="sim-ov-card card">
    <div class="sim-ov-head">
      <div>
        <span class="caps gold sim-ov-kicker"></span>
        <h2 class="disp xl sim-ov-date"></h2>
      </div>
      <div class="row" style="gap:10px;align-items:center">
        <span class="num small dim sim-ov-day"></span>
        ${seg('ovspd', [['normal', 'Normal'], ['fast', 'Fast']], state.settings.simSpeed ?? 'normal')}
      </div>
    </div>
    <div class="sim-strip"></div>
    <div class="sim-prog"><i></i></div>
    <div class="sim-ticker">
      <div class="sim-tcol">
        <h4 class="caps dim">Live results</h4>
        <div class="sim-tlist sim-tlist-res"></div>
      </div>
      <div class="sim-tcol">
        <h4 class="caps dim">Club &amp; world activity</h4>
        <div class="sim-tlist sim-tlist-ev"></div>
      </div>
    </div>
    <div class="sim-ov-foot">
      <span class="small dim sim-ov-hint"></span>
      <button class="btn btn-secondary" id="ovStop"></button>
    </div>
  </div>`;
  document.body.append(simOverlayEl);
  simOverlayRefs = {
    kicker: simOverlayEl.querySelector('.sim-ov-kicker'),
    date: simOverlayEl.querySelector('.sim-ov-date'),
    day: simOverlayEl.querySelector('.sim-ov-day'),
    spdBtns: [...simOverlayEl.querySelectorAll('[data-ovspd]')],
    strip: simOverlayEl.querySelector('.sim-strip'),
    prog: simOverlayEl.querySelector('.sim-prog i'),
    res: simOverlayEl.querySelector('.sim-tlist-res'),
    ev: simOverlayEl.querySelector('.sim-tlist-ev'),
    hint: simOverlayEl.querySelector('.sim-ov-hint'),
    stop: simOverlayEl.querySelector('#ovStop'),
    lastCtx: null,
    lastW: null,
  };
  simOverlayRefs.stop.onclick = () => {
    state.stop = true;
    if (simOverlayRefs.lastW && simOverlayRefs.lastCtx) renderSimOverlay(simOverlayRefs.lastW, simOverlayRefs.lastCtx);
  };
  on(simOverlayEl, '[data-ovspd]', 'click', b => {
    state.settings.simSpeed = b.dataset.ovspd;
    applySettings();
    if (simOverlayRefs.lastW && simOverlayRefs.lastCtx) renderSimOverlay(simOverlayRefs.lastW, simOverlayRefs.lastCtx);
  });
  return simOverlayRefs;
}
function hideSimOverlay() {
  simOverlayEl?.remove();
  simOverlayEl = null;
  simOverlayRefs = null;
}
function renderSimOverlay(W, ctx) {
  const r = ensureSimOverlay();
  r.lastW = W;
  r.lastCtx = ctx;
  const strip = calendarStripDays(W, 1, 5);
  const pct = ctx.totalDays > 0 ? Math.min(100, Math.round((ctx.daysDone / ctx.totalDays) * 100)) : null;
  const spd = state.settings.simSpeed ?? 'normal';
  r.kicker.textContent = `${ctx.autoUser ? 'On Holiday' : 'Processing'} · ${ctx.label}`;
  r.date.innerHTML = dateLabel(W);
  r.day.textContent = `Day ${ctx.daysDone}${ctx.totalDays > 0 ? ` / ${ctx.totalDays}` : ''}`;
  for (const btn of r.spdBtns) btn.classList.toggle('on', btn.dataset.ovspd === spd);
  r.strip.innerHTML = strip.map(d => `<div class="sim-day ${d.isToday ? 'today' : ''} ${d.isPast ? 'past' : ''} ${d.userMatch ? 'has-match' : ''}">
    <span class="caps">${d.dow}</span>
    <b class="small">${esc(d.dateShort)}</b>
    ${d.userMatch ? `<span class="tag hi">vs ${esc(d.userMatch.oppTag)}</span>` : d.event ? `<span class="tag sim-ev-tag" title="${esc(d.event.label)}">${esc(d.event.label.slice(0, 12))}</span>` : d.seriesCount ? `<span class="dim small">${d.seriesCount} ser</span>` : '<span class="dim small">·</span>'}
  </div>`).join('');
  r.prog.className = pct == null ? 'indet' : '';
  r.prog.style.width = `${pct ?? 35}%`;
  r.res.innerHTML = ctx.results.length
    ? ctx.results.slice(0, 10).map(x => `<div class="sim-trow ${x.mine ? 'me' : ''}"><span class="small ${x.winner === 0 ? 'good' : ''}"><b>${esc(x.aTag)}</b></span><b class="num small">${esc(x.score)}</b><span class="small ${x.winner === 1 ? 'good' : ''}"><b>${esc(x.bTag)}</b></span><span class="dim small sim-tcomp">${esc(x.comp)}</span></div>`).join('')
    : '<span class="dim small">No matches completed yet…</span>';
  r.ev.innerHTML = ctx.events.length
    ? ctx.events.slice(0, 10).map(ev => `<div class="sim-erow"><span class="tag">${esc(ev.cat)}</span><span class="small">${esc(ev.title)}</span></div>`).join('')
    : '<span class="dim small">Listening for headlines, transfers, and reports…</span>';
  r.hint.textContent = state.stop ? 'Stopping after today…' : (isPhone() ? 'Tap Pause / Stop to pause' : 'Press Space or Esc to pause');
  r.stop.textContent = state.stop ? 'Stopping…' : 'Pause / Stop';
}

// Continue / sim. mode: 'day' | 'continue' | 'match' | 'season' | { year, day }
async function advance(mode, opts = {}) {
  const W = state.W;
  if (state.busy) return;
  if (W.rollover && !W.rollover.seen) return go('#/rollover');
  const autoUser = opts.autoUser ?? (mode === 'season');
  const mine = userSeriesToday(W);
  if (mine && !autoUser) return go(`#/match/${mine.id}`);
  if (state.settings.confirmContinue && mode === 'day' && !confirm('Advance to the next day?')) return;

  const base = simBaseline(W);
  const s = state.settings;
  const directives = {
    autoUser,
    pauseMustRespond: s.pauseMustRespond !== false,
    pauseOffers: s.pauseOffers !== false,
    pauseScouting: !!s.pauseScouting,
    pauseInjuries: s.pauseInjuries !== false,
    pauseEvents: !!s.pauseEvents,
  };
  const cursor = {
    finishedSeries: new Set(base.finishedSeries),
    lastMailId: base.inboxMaxId,
  };
  const totalDays = typeof mode === 'object'
    ? Math.max(1, (mode.year - W.year) * 365 + (mode.day - W.day))
    : 0;
  const ctx = {
    label: opts.label ?? (mode === 'continue' ? 'Continue' : mode === 'match' ? 'Next Match' : mode === 'season' ? 'End of Season' : 'Simulating'),
    autoUser,
    daysDone: 0,
    totalDays,
    results: [],
    events: [],
  };

  state.busy = true; state.stop = false;
  // The header isn't redrawn until the sim ends: its controls would look live but do nothing.
  for (const b of app.querySelectorAll('.cont button')) b.disabled = true;
  let res = 'day';
  let stopInfo = { stop: false, reason: null, route: null };

  try {
    if (mode === 'day') {
      await playDay(W, run, { includeUser: autoUser });
      endDay(W);
    } else {
      renderSimOverlay(W, ctx);
      const until = mode === 'continue' ? 'match' : mode;
      res = await simTo(W, run, {
        until,
        autoUser,
        shouldStop: () => {
          if (state.stop) return true;
          if (ctx.daysDone === 0) return false;
          const chk = simStopCheck(W, base, directives);
          if (chk.stop) { stopInfo = chk; return true; }
          return false;
        },
        onDay: () => {
          ctx.daysDone++;
          const tick = collectDayTicker(W, cursor);
          if (tick.results.length) ctx.results = [...tick.results.reverse(), ...ctx.results].slice(0, 20);
          if (tick.events.length) ctx.events = [...tick.events.reverse(), ...ctx.events].slice(0, 20);
          const d = $('#date', app);
          if (d) d.innerHTML = dateLabel(W);
          renderSimOverlay(W, ctx);
          const delay = (state.settings.simSpeed ?? 'normal') === 'fast' ? 0 : 95;
          return new Promise(r => setTimeout(r, delay));
        },
      });
    }
  } catch (e) {
    console.error(e);
    toast(`Simulation error: ${e.message}`, true);
  }

  hideSimOverlay();
  state.busy = false;
  if (state.settings.autosave === 'daily' || new Date(Date.UTC(W.year, 0, 1 + W.day)).getUTCDay() === 1 || res !== 'day') autosave();
  if (res === 'sacked') return go('#/jobs');
  if (W.rollover && !W.rollover.seen) return go('#/rollover');
  if (stopInfo.reason) {
    toast(`Paused: ${stopInfo.reason}`);
    if (stopInfo.route && stopInfo.route !== '#/inbox' && stopInfo.route.startsWith('#/match/')) return go(stopInfo.route);
  } else if (res === 'match' && !autoUser) {
    const mToday = userSeriesToday(W);
    if (mToday) toast(`Matchday vs ${team(W, mToday.a === W.userTeamId ? mToday.b : mToday.a)?.name ?? 'opponent'}!`);
  } else if (ctx.daysDone > 1) {
    toast(`Simulated ${ctx.daysDone} days.`);
  }
  route();
}

// ---------- Main menu ----------
async function mainMenu() {
  const saves = await listSaves();
  const latest = Object.entries(saves).sort((a, b) => b[1].savedAt - a[1].savedAt)[0];
  app.innerHTML = `<main class="menu">
    <div class="menu-l">
      <div class="wm big">LANE<i>/</i>BOUND</div>
      <p class="dim">Esports manager · 5v5 arena · ${REGIONS.length} regions</p>
      <div class="stack menu-actions">
        ${latest ? `<button class="btn btn-primary btn-lg" data-load="${latest[0]}">Continue career ▸</button><span class="dim small">${esc(latest[1].club)} · ${fmtDate(latest[1].year, latest[1].day)} ${latest[1].year} · ${SLOT_LABEL[latest[0]]}</span>` : ''}
        <a class="btn ${latest ? 'btn-secondary' : 'btn-primary btn-lg'}" href="#/new">New career</a>
        <a class="btn btn-ghost" href="#/guide">How to play</a>
        <a class="btn btn-ghost" href="#/settings">Settings</a>
        <label class="btn btn-ghost">Import save (.json)<input type="file" id="import" accept=".json,application/json" hidden></label>
      </div>
      ${hasLegacySave() ? `<div class="notice">A save from an older version (v0.3, pre-arena) was found. It can't be converted to the new world. <button class="btn btn-ghost" id="clearLegacy">Remove it</button></div>` : ''}
    </div>
    <div class="menu-r card">
      <div class="ch"><h3>Saves</h3><span class="meta">3 slots + autosave · each keeps a backup</span></div>
      ${SLOTS.map(slot => { const m = saves[slot]; return `<div class="slot-row">${m ? `<span class="sw" style="background:${m.color ?? '#333'}"></span><div><b>${esc(m.club)}</b><div class="dim small">${fmtDate(m.year, m.day)} ${m.year} · saved ${new Date(m.savedAt).toLocaleString()}</div></div><span class="sp"></span><button class="btn btn-secondary" data-load="${slot}">Load</button><button class="btn btn-ghost" data-del="${slot}" aria-label="Delete ${SLOT_LABEL[slot]}">Delete</button>` : `<span class="sw"></span><div class="dim">${SLOT_LABEL[slot]} · empty</div>`}</div>`; }).join('')}
    </div></main>`;
  on(app, '[data-load]', 'click', async b => {
    const r = await readSave(b.dataset.load);
    if (r.error) return modal(`<div class="ch"><h3>Can't load this save</h3></div><div class="mbody">${esc(r.error)}</div><div class="mfoot"><button class="btn btn-ghost" data-close>Close</button><a class="btn btn-primary" href="#/new" data-close>New career</a></div>`);
    state.W = r.W; state.slot = b.dataset.load === 'auto' ? homeSlot(saves) : b.dataset.load;
    await ensureEsportsNames();
    if (r.fromBackup) toast('The main save was unreadable; loaded its backup.');
    go('#/home');
  });
  on(app, '[data-del]', 'click', b => modal(`<div class="ch"><h3>Delete ${SLOT_LABEL[b.dataset.del]}?</h3></div><div class="mbody">This removes the save and its backup. It can't be undone.</div><div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-secondary danger" id="yes">Delete</button></div>`, (m, close) => { m.querySelector('#yes').onclick = async () => { await deleteSave(b.dataset.del); close(); mainMenu(); }; }));
  $('#clearLegacy', app)?.addEventListener('click', () => { clearLegacySave(); mainMenu(); });
  $('#import', app).onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const r = importSave(await f.text());
    if (r.error) return toast(r.error, true);
    state.W = r.W; state.slot = null; await ensureEsportsNames(); toast('Save imported. Save it to a slot to keep it.'); go('#/home');
  };
}

// ---------- New career (16, 16b) ----------
let pending = null; // world generated for the new-career flow
async function newCareer(region, mySeq) {
  if (!pending) {
    app.innerHTML = `<main class="focus"><div class="focus-head"><span class="caps">New career</span><h1 class="disp">Loading leagues…</h1><p class="dim">Fetching regional clubs, rosters, and coaches.</p></div></main>`;
    await Promise.all([ensureWorldData(), ensureEsportsNames()]);
    if (mySeq != null && mySeq !== routeSeq) return;
    if (!pending) { pending = createWorld(); newSeason(pending); }
  }
  const W = pending;
  if (!region) {
    app.innerHTML = `<main class="focus"><div class="focus-head"><span class="caps">New career · step 1 of 2</span><h1 class="disp">Choose a league</h1><p class="dim">Each region has a top league plus Challengers and Academy tiers. Finish high to qualify for the Vernal Invitational (May) and the Grand Convergence (October).</p></div>
      <div class="region-grid">${REGIONS.map(r => { const info = REGION_INFO[r], top = leagueTeams(W, r, 0); return `<a class="card region" href="#/new/${encodeURIComponent(r)}"><div class="ch"><h3>${esc(info.league)}</h3><span class="pill">${top.length} clubs</span></div><div class="pad-s"><p class="dim">${esc(info.blurb)}</p><div class="kv"><span>Sponsor market</span><b>${'●'.repeat(Math.round(info.sponsor * 3))}</b></div><div class="kv"><span>Talent</span><b>${'●'.repeat(Math.round(info.talent * 3))}</b></div><div class="kv"><span>Vernal / Convergence spots</span><b>${QUOTA_SWISS.vernal[r]} / ${QUOTA_SWISS.convergence[r]}</b></div></div></a>`; }).join('')}</div>
      <div class="focus-foot"><a class="btn btn-ghost" href="#/menu">◂ Back</a></div></main>`;
    return;
  }
  region = decodeURIComponent(region);
  const tiers = [0, 1, 2].map(t => leagueTeams(W, region, t).sort((a, b) => strength(W, b) - strength(W, a)));
  let sel = tiers[0].at(-1).id, tierSel = 0, classic = false, intlFormat = 'swiss';
  const draw = () => {
    const y = $('#start', app) ? $('.focus', app).scrollTop : 0; // keep the place in the list on a redraw
    const t = team(W, sel);
    app.innerHTML = `<main class="focus"><div class="focus-head"><span class="caps">New career · step 2 of 2 · ${esc(REGION_INFO[region].league)}</span><h1 class="disp">Choose your club</h1></div>
      <div class="split2">
        <section class="card"><div class="ch"><h3>Clubs</h3>${seg('tier', [[0, REGION_INFO[region].league], [1, REGION_INFO[region].tiers[1]], [2, REGION_INFO[region].tiers[2]]], tierSel)}</div>
          <table><thead><tr><th>Club</th><th class="n">Strength</th><th class="n">Rep</th><th class="n">Budget</th><th>Expectation</th></tr></thead><tbody>
          ${tiers[tierSel].map(c => `<tr class="link ${c.id === sel ? 'me' : ''}" data-club="${c.id}"><td><span class="tm">${crest(c, 20)} ${esc(c.name)}</span></td><td class="n">${strength(W, c)}</td><td class="n">${c.rep}</td><td class="n">${money(c.cash)}</td><td class="dim">${esc(c.target)}</td></tr>`).join('')}</tbody></table></section>
        <section class="card"><div class="ch"><h3>${esc(t.name)}</h3><span class="meta">${esc(tierName(region, t.tier))}</span></div>
          <div class="pad-s">${crest(t, 64)}
            <div class="kv"><span>Board expects</span><b>${esc(t.target)}</b></div><div class="kv"><span>Cash</span><b>${money(t.cash)}</b></div>
            <div class="kv"><span>Wage budget</span><b>${money(t.budgets?.wage ?? WAGE_CAP[t.tier])}</b></div>
            <div class="kv"><span>League wage cap</span><b>${money(WAGE_CAP[t.tier])}</b></div>
            <h4 class="caps mt">Starting five</h4>
            ${t.starters.map(id => W.players[id]).map(p => `<div class="kv"><span>${roleLabel(p.role)} · ${esc(p.name)}</span><b>${overall(p)}</b></div>`).join('')}
          </div>
          <div class="mfoot" style="flex-wrap:wrap;gap:10px">
            <div class="stack" style="gap:6px;flex:1;min-width:260px">
              <label class="small">Intl Format ${seg('intlfmt', [['swiss', 'Swiss + Double Elim (16 / 32)'], ['groups', 'Classic Groups (10 / 15)']], intlFormat)}</label>
              <label class="small">Tactic Cards ${seg('classic', [[false, 'On'], [true, 'Classic (off)']], classic)}</label>
            </div>
            <button class="btn btn-primary btn-lg" id="start">Start career ▸</button>
          </div></section>
      </div><div class="focus-foot"><a class="btn btn-ghost" href="#/new">◂ Regions</a></div></main>`;
    $('.focus', app).scrollTop = y;
    on(app, '[data-club]', 'click', r => { sel = r.dataset.club; draw(); });
    on(app, '[data-tier]', 'click', b => { tierSel = +b.dataset.tier; sel = tiers[tierSel].at(-1).id; draw(); });
    on(app, '[data-classic]', 'click', b => { classic = b.dataset.classic === 'true'; draw(); });
    on(app, '[data-intlfmt]', 'click', b => { intlFormat = b.dataset.intlfmt; draw(); });
    $('#start', app).onclick = async () => {
      if (classic) W.classic = true; // fixed for the career
      W.intlFormat = intlFormat; // fixed for the career
      setUserTeam(W, sel);
      state.W = W; pending = null;
      const saves = await listSaves();
      state.slot = SLOTS.slice(0, 3).find(s => !saves[s]) ?? null;
      await save();
      if (!state.slot) toast('All slots are full, so this career is only autosaved. Pick a slot in Settings to keep it.', true);
      go('#/home');
    };
  };
  draw();
}

// ---------- Settings (13) ----------
function settings(el) {
  const s = state.settings;
  el.innerHTML = `<div class="pad g2">
    ${card('Match', '', `<div class="pad-s form">
      <label>Default live speed ${seg('speed', [[1, '1×'], [2, '2×'], [4, '4×']], s.speed)}</label>
      <label>Background sim detail ${seg('simDetail', [['fast', 'Fast (statistical)'], ['top', 'Full engine for top leagues'], ['all', 'Full engine for every game']], s.simDetail)}<small class="dim">The full engine takes about 0.3 s a game in a worker: Top leagues adds about 1 s per week of fixtures, Every game 5–10 s. Lower tiers on Fast use a statistical engine calibrated to the full one.</small></label>
    </div>`)}
    ${card('Sim and saving', '', `<div class="pad-s form">
      <label>Pause when a new offer arrives ${seg('pauseOffers', [[true, 'On'], [false, 'Off']], s.pauseOffers)}</label>
      <label>Pause when a scouting report arrives ${seg('pauseScouting', [[true, 'On'], [false, 'Off']], s.pauseScouting)}</label>
      <label>Confirm before Continue ${seg('confirmContinue', [[true, 'On'], [false, 'Off']], s.confirmContinue)}</label>
      <label>Autosave ${seg('autosave', [['weekly', 'Weekly'], ['daily', 'Daily']], s.autosave)}</label>
      ${state.W?.userTeamId ? `<div class="kv"><span>Beginner Tutorial</span><button class="btn btn-secondary btn-xs" id="replay-tut">Replay Tutorial</button></div>` : ''}
      ${state.W ? `<div class="kv"><span>Tactic Cards</span><b>${state.W.classic ? 'Off (Classic mode); coach and training bonuses stay' : 'On'}</b></div>` : ''}
      ${state.W ? `<div class="kv"><span>Intl Format</span><b>${intlFormatOf(state.W) === 'swiss' ? 'Swiss + Double Elim (Vernal 16 / Convergence 32)' : 'Classic Groups (Vernal 10 / Convergence 15)'}</b></div>` : ''}
      ${state.W ? `<div class="row">Save to ${SLOTS.slice(0, 3).map(sl => `<button class="btn btn-secondary" data-save="${sl}">${SLOT_LABEL[sl]}${sl === state.slot ? ' (current)' : ''}</button>`).join('')}</div>
      <div class="row"><button class="btn btn-ghost" id="export">Download save (.json)</button><a class="btn btn-ghost" href="#/menu" id="quit">Main menu</a></div>` : '<a class="btn btn-ghost" href="#/menu">◂ Main menu</a>'}
    </div>`)}</div>`;
  for (const k of ['speed', 'simDetail', 'pauseOffers', 'pauseScouting', 'confirmContinue', 'autosave']) {
    on(el, `[data-${k}]`, 'click', b => { const v = b.dataset[k]; s[k] = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v; applySettings(); settings(el); });
  }
  on(el, '[data-save]', 'click', async b => { state.slot = b.dataset.save; await save(state.slot, { quiet: false }); settings(el); });
  $('#replay-tut', el)?.addEventListener('click', () => { replayTutorial(state.W); save(); toast('Beginner tutorial restarted.'); go('#/home'); });
  $('#quit', el)?.addEventListener('click', () => save());
  $('#export', el)?.addEventListener('click', () => download(`lanebreak-${state.W.year}-${state.W.day}.json`, JSON.stringify(state.W), 'application/json'));
}

// ---------- Inbox (17) ----------
let inboxCat = 'all', inboxSel = null, showArchived = false, inboxActionOnly = false, inboxQuery = '';
let inboxKeyHandler = null;
const CAT_CLS = { offer: 'gold', scouting: 'blue', news: 'dim', squad: 'good', highlights: 'gold', board: 'warn' };

function msgNeedsAction(W, m) {
  if (!m || m.archived) return false;
  if (m.data?.offer) {
    const o = W.offers.find(x => x.id === m.data.offer);
    if (o && o.status === 'open') return true;
  }
  if (m.data?.choices?.length && m.data.chosen == null) return true;
  return false;
}
function msgStoryInfo(W, m) {
  if (m?.cat !== 'news') return null;
  const linked = m.data?.news ? (W.news ?? []).find(x => x.id === m.data.news) : null;
  const type = m.data?.type ?? linked?.type ?? 'news';
  const tone = m.data?.tone ?? linked?.tone ?? 0;
  return { type, tone, meta: newsMeta(type, tone) };
}
function inbox(el) {
  const W = state.W, u = userTeam(W);
  if (state.inboxTarget != null) {
    const filters = { cat: inboxCat, archived: showArchived, actionOnly: inboxActionOnly, query: inboxQuery, sel: inboxSel };
    applyInboxTarget(state.inboxTarget, filters, W.inbox);
    inboxCat = filters.cat; showArchived = filters.archived; inboxActionOnly = filters.actionOnly; inboxQuery = filters.query; inboxSel = filters.sel;
    state.inboxTarget = null;
  }
  const cats = [['all', 'All'], ['offer', 'Offers'], ['scouting', 'Scouting'], ['news', 'News'], ['squad', 'Squad'], ['highlights', 'Highlights'], ['board', 'Board']];
  const q = inboxQuery.trim().toLowerCase();
  const list = W.inbox.filter(m => {
    if (m.id !== inboxSel && !!m.archived !== showArchived) return false;
    if (inboxCat !== 'all' && m.cat !== inboxCat) return false;
    if (inboxActionOnly && !msgNeedsAction(W, m)) return false;
    if (q && !`${m.title} ${m.body}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const m = list.find(x => x.id === inboxSel) ?? list[0] ?? null;
  if (m) { inboxSel = m.id; if (!m.read) m.read = true; }
  const offer = m?.data?.offer && W.offers.find(o => o.id === m.data.offer);
  const actionCount = W.inbox.filter(x => msgNeedsAction(W, x)).length;
  const nextUnread = W.inbox.find(x => !x.archived && !x.read && x.id !== m?.id);
  const storyInfo = msgStoryInfo(W, m);
  const isNews = m?.cat === 'news';
  const clubs = (m?.data?.clubs ?? []).map(id => team(W, id)).filter(Boolean);
  const players = (m?.data?.players ?? []).map(id => W.players[id]).filter(Boolean);
  const mineNews = isNews && u && (m?.data?.clubs ?? []).includes(u.id);
  const mAction = msgNeedsAction(W, m);

  const rowHtml = x => {
    const si = msgStoryInfo(W, x);
    const act = msgNeedsAction(W, x);
    const badgeLabel = si ? si.meta.label : x.cat.toUpperCase();
    const badgeCls = si ? si.meta.cls : (CAT_CLS[x.cat] ?? 'dim');
    const preview = String(x.body ?? '').replace(/\s+/g, ' ').trim();
    return `<button class="inb-row ${x === m ? 'on' : ''} ${x.read ? '' : 'unread'}" data-msg="${x.id}">
      <div class="inb-row-top">
        <span class="inb-dot ${x.read ? 'off' : ''}"></span>
        <span class="hd-kicker ${badgeCls}">${badgeLabel}</span>
        ${act ? '<span class="inb-act-tag">ACTION</span>' : ''}
        <span class="dim small inb-date">${fmtDate(x.year, x.day, { day: 'numeric', month: 'short' })}</span>
      </div>
      <div class="inb-row-title">${esc(x.title)}</div>
      ${preview ? `<div class="inb-row-snip dim small">${esc(preview)}</div>` : ''}
    </button>`;
  };

  const readerHtml = !m
    ? `<div class="pad">${empty(showArchived ? 'No archived messages' : 'Nothing selected', 'Pick a message on the left to read it.')}</div>`
    : `<div class="ch inb-rhead">
        <div class="row wrap">
          <span class="hd-kicker ${storyInfo ? storyInfo.meta.cls : (CAT_CLS[m.cat] ?? 'dim')}">${storyInfo ? storyInfo.meta.label : m.cat.toUpperCase()}</span>
          ${mineNews ? '<span class="hd-you">YOUR CLUB</span>' : ''}
          ${mineNews && storyInfo?.tone > 0 ? '<span class="inb-tone good">Positive press</span>' : ''}
          ${mineNews && storyInfo?.tone < 0 ? '<span class="inb-tone bad">Media pressure</span>' : ''}
          ${mAction ? '<span class="inb-act-tag">ACTION NEEDED</span>' : ''}
        </div>
        <span class="meta">${fmtDate(m.year, m.day)} ${m.year}</span>
      </div>
      <div class="inb-rbody">
        <div class="inb-mast inb-mast-${storyInfo ? storyInfo.meta.cls : (CAT_CLS[m.cat] ?? 'dim')}">
          <div class="inb-mast-copy">
            <h2 class="disp xl">${esc(m.title)}</h2>
          </div>
          ${isNews && (clubs.length || players.length) ? `<div class="inb-mast-vis">
            ${players.slice(0, 1).map(p => sprite(p.id, team(W, p.teamId)?.color ?? '#556', 44)).join('')}
            ${clubs.slice(0, 2).map(t => crest(t, 34)).join('')}
          </div>` : ''}
        </div>
        <div class="inb-body">${m.data?.plays ? topFive(m.data.plays) : fmtNewsBody(m.body)}</div>
        ${offerBox(W, offer)}
        ${m.data?.pid ? `<p><a class="btn btn-secondary" href="#/player/${m.data.pid}">View player ▸</a></p>` : ''}
        ${m.data?.series ? seriesRecap(W, m.data.series) : ''}
        ${(clubs.length || players.length) ? `<div class="inb-entities">
          ${clubs.map(t => `<a class="inb-ent" href="#/team/${t.id}">${crest(t, 24)}<div><b>${esc(t.name)}</b><span class="dim small">${esc(tierName(t.region, t.tier))}</span></div></a>`).join('')}
          ${players.map(p => `<a class="inb-ent" href="#/player/${p.id}">${sprite(p.id, team(W, p.teamId)?.color ?? '#556', 24)}<div><b>${esc(p.name)}</b><span class="dim small">${roleLabel(p.role)} · OVR ${overall(p)}</span></div></a>`).join('')}
        </div>` : ''}
        ${m.data?.choices ? `<div class="row wrap inb-choices">${m.data.choices.map((c, i) => `<button class="btn ${m.data.chosen === i ? 'btn-primary' : 'btn-secondary'}" data-choice="${i}" ${m.data.chosen != null ? 'disabled' : ''}>${esc(c.label)}</button>`).join('')}</div>` : ''}
      </div>
      <div class="mfoot inb-rfoot">
        <span class="dim small inb-keys">↑/↓ navigate · E archive · U next unread</span>
        <span class="sp"></span>
        ${isNews && storyInfo?.meta?.href && storyInfo.meta.href !== '#/inbox' ? `<a class="btn btn-secondary" href="${storyInfo.meta.href}">${storyInfo.meta.cta} ▸</a>` : ''}
        <button class="btn btn-ghost" id="toggleArch">${m.archived ? 'Unarchive' : 'Archive'}</button>
        ${nextUnread ? '<button class="btn btn-primary" id="nextUnread">Next unread ▸</button>' : ''}
      </div>`;

  el.innerHTML = `<div class="inbox inb-dash">
    <section class="card inb-list-card">
      <div class="ch">
        <div class="row"><h3>Inbox</h3><span class="meta">${unread(W)} unread</span></div>
        <div class="row inb-tools">
          <button class="btn btn-ghost btn-xs" id="markRead" title="Mark all visible messages as read">Mark read</button>
          <button class="btn btn-ghost btn-xs" id="archRead" title="Archive read messages without open actions">Archive read</button>
        </div>
      </div>
      <div class="inb-filters">
        <div class="inb-search-row">
          <input type="search" id="inbSearch" placeholder="Search inbox…" value="${esc(inboxQuery)}">
          <button class="chip ${inboxActionOnly ? 'on' : ''}" id="actOnly">Action ${actionCount ? `<span class="inb-cnt">${actionCount}</span>` : ''}</button>
        </div>
        <div class="chips inb-cats">${cats.map(([k, l]) => `<button class="chip ${inboxCat === k && !showArchived ? 'on' : ''}" data-cat="${k}">${l} <span class="dim">${W.inbox.filter(x => (k === 'all' || x.cat === k) && !x.read && !x.archived).length || ''}</span></button>`).join('')}<button class="chip ${showArchived ? 'on' : ''}" id="arch">Archive</button></div>
      </div>
      <div class="list inb-list">${list.length ? list.map(rowHtml).join('') : empty(showArchived ? 'No archived messages' : inboxActionOnly ? 'No actions needed' : 'Inbox zero', showArchived ? 'Archived messages show up here.' : inboxActionOnly ? 'All offers and decisions are handled.' : 'Offers, scouting reports and news land here as the season moves.')}</div>
    </section>
    <section class="card reader inb-reader">${readerHtml}</section>
  </div>`;

  on(el, '[data-cat]', 'click', b => { inboxCat = b.dataset.cat; showArchived = false; inboxSel = null; route(); });
  on(el, '[data-msg]', 'click', b => { inboxSel = +b.dataset.msg; route(); });
  $('#arch', el).onclick = () => { showArchived = !showArchived; inboxSel = null; route(); };
  $('#actOnly', el).onclick = () => { inboxActionOnly = !inboxActionOnly; showArchived = false; inboxSel = null; route(); };
  $('#markRead', el).onclick = () => {
    let n = 0;
    for (const x of list) if (!x.read) { x.read = true; n++; }
    if (n) toast(`Marked ${n} message${n === 1 ? '' : 's'} as read.`);
    route();
  };
  $('#archRead', el).onclick = () => {
    let n = 0;
    for (const x of list) if (x.read && !x.archived && !msgNeedsAction(W, x)) { x.archived = true; n++; }
    if (n) toast(`Archived ${n} read message${n === 1 ? '' : 's'}.`);
    inboxSel = null; route();
  };
  const searchEl = $('#inbSearch', el);
  searchEl.oninput = e => {
    inboxQuery = e.target.value;
    inboxSel = null;
    const qNext = inboxQuery.trim().toLowerCase();
    const filtered = W.inbox.filter(x => {
      if (!!x.archived !== showArchived) return false;
      if (inboxCat !== 'all' && x.cat !== inboxCat) return false;
      if (inboxActionOnly && !msgNeedsAction(W, x)) return false;
      if (qNext && !`${x.title} ${x.body}`.toLowerCase().includes(qNext)) return false;
      return true;
    });
    const listEl = el.querySelector('.inb-list');
    if (listEl) {
      listEl.innerHTML = filtered.length
        ? filtered.map(rowHtml).join('')
        : empty(showArchived ? 'No archived messages' : inboxActionOnly ? 'No actions needed' : 'Inbox zero', showArchived ? 'Archived messages show up here.' : inboxActionOnly ? 'All offers and decisions are handled.' : 'Offers, scouting reports and news land here as the season moves.');
      on(listEl, '[data-msg]', 'click', b => { inboxSel = +b.dataset.msg; route(); });
    }
  };
  $('#toggleArch', el)?.addEventListener('click', () => {
    const idx = list.indexOf(m);
    m.archived = !m.archived;
    inboxSel = list[idx + 1]?.id ?? list[idx - 1]?.id ?? null;
    route();
  });
  $('#nextUnread', el)?.addEventListener('click', () => {
    if (!nextUnread) return;
    inboxCat = 'all'; showArchived = false; inboxActionOnly = false; inboxQuery = '';
    inboxSel = nextUnread.id;
    route();
  });
  on(el, '[data-accept]', 'click', () => { const err = offer.kind === 'sponsor' ? acceptSponsor(W, offer.id) : acceptOffer(W, offer.id); toast(err ?? 'Offer accepted.', !!err); route(); });
  on(el, '[data-choice]', 'click', b => { const r = applyChoice(W, m, +b.dataset.choice); if (r) toast(r); route(); });
  on(el, '[data-reject]', 'click', () => { rejectOffer(W, offer.id); toast('Offer rejected.'); route(); });

  if (inboxKeyHandler) document.removeEventListener('keydown', inboxKeyHandler);
  inboxKeyHandler = e => {
    if (!location.hash.startsWith('#/inbox')) { document.removeEventListener('keydown', inboxKeyHandler); inboxKeyHandler = null; return; }
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (!list.length) return;
    const idx = list.findIndex(x => x.id === inboxSel);
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); inboxSel = list[Math.min(list.length - 1, idx + 1)].id; route(); }
    else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); inboxSel = list[Math.max(0, idx - 1)].id; route(); }
    else if (e.key === 'e' && m) { e.preventDefault(); m.archived = !m.archived; inboxSel = list[idx + 1]?.id ?? list[idx - 1]?.id ?? null; route(); }
    else if (e.key === 'u' && nextUnread) { e.preventDefault(); inboxCat = 'all'; showArchived = false; inboxActionOnly = false; inboxQuery = ''; inboxSel = nextUnread.id; route(); }
  };
  document.addEventListener('keydown', inboxKeyHandler);
}
function offerBox(W, o) {
  if (!o) return '';
  const days = o.expires - W.day;
  if (o.status !== 'open') return `<div class="notice">${o.status === 'expired' ? `This offer expired. ${o.kind === 'sponsor' ? '' : 'Transfer-list the player to draw new bids.'}` : `Offer ${o.status}.`}</div>`;
  if (o.kind === 'sponsor') return `<div class="offer"><div class="kv"><span>Weekly</span><b>${money(o.weekly)}</b></div><div class="kv"><span>Top-4 bonus</span><b>${money(o.bonus)}</b></div><div class="kv"><span>Expires</span><b class="warn">${days} days</b></div><div class="row"><button class="btn btn-secondary" data-reject>Decline</button><button class="btn btn-primary" data-accept>Accept</button></div></div>`;
  const p = W.players[o.pid];
  return `<div class="offer"><div class="kv"><span>Player</span><b><a href="#/player/${p.id}">${esc(p.name)}</a> · ${roleLabel(p.role)} · ${overall(p)}</b></div><div class="kv"><span>Fee</span><b>${money(o.fee)}</b></div><div class="kv"><span>From</span><b>${esc(team(W, o.from).name)}</b></div><div class="kv"><span>Expires</span><b class="warn">${days} days</b></div><div class="row"><button class="btn btn-secondary" data-reject>Reject</button><button class="btn btn-primary" data-accept>Accept ${money(o.fee)}</button></div></div>`;
}
// Result mails: one recap and a small score-lead graph per game (blue side up).
const seriesRecap = (W, sid) => {
  const s = W.series[sid]; if (!s) return '';
  return `<div class="recaps">${s.games.map((g, i) => { const r = W.reports[g], sum = gameSummary(W, g); return `<div class="recap"><div class="row between"><span class="caps">Game ${i + 1}${r ? ` · <span class="blue">${esc(team(W, r.blue)?.tag ?? '')}</span> v <span class="red">${esc(team(W, r.red)?.tag ?? '')}</span>` : ''}</span><a class="btn btn-ghost" href="#/report/${g}">Report ▸</a></div>${sum ? `<p class="small">${esc(sum)}</p>` : ''}${r?.timeline?.length > 1 ? `<div class="recap-graph">${scoreGraph(r.timeline, 340, 46)}</div>` : ''}</div>`; }).join('')}</div>`;
};
// Weekly highlights (17b): rank, champion, one-line title, who · champion · match · minute, Watch.
const topFive = plays => `<p class="dim small">Picked by the highlight engine: multi-kills, solo outplays, game-turning ultimates, aces and comebacks. Each opens the replay just before the moment.</p>
  <div class="top5">${plays.map((p, i) => `<div class="t5-row"><b class="disp xl">${i + 1}</b><span class="t5-thumb">${p.champ ? S.champSprite(p.champ, 44) : ''}</span><div><b>${esc(p.title ?? p.text)}</b><span class="dim small">${[p.who, p.champ && CHAMPS[p.champ]?.name, p.match, fmtClock(p.t)].filter(Boolean).map(esc).join(' · ')}</span></div><a class="btn btn-secondary" href="#/report/${p.gid}/${Math.max(0, Math.round(p.t) - 5)}">Watch ▸</a></div>`).join('')}</div>`;
const fmtClock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------- Jobs (after a sacking) ----------
function jobs() {
  const W = state.W, m = W.manager, key = W.year * 400 + W.day;
  if (W.rollover && !W.rollover.seen) W.rollover.seen = true; // no club to review
  const offers = m.offers.filter(o => o.until > key).map(o => ({ ...o, t: team(W, o.teamId) }));
  const last = m.history.at(-1);
  app.innerHTML = `<main class="focus"><div class="focus-head"><span class="caps">Out of work · ${fmtDate(W.year, W.day)} ${W.year}</span><h1 class="disp">Find your next club</h1>
    <p class="dim">Manager reputation <b>${m.rep}</b>${last ? ` · last job ${esc(last.club)} (${last.w}-${last.l}, ${last.how})` : ''}. Clubs offer jobs that fit your reputation; wait for better ones or take what is on the table.</p></div>
    <div class="g3">${offers.map(o => `<div class="card"><div class="pad-s stack"><span class="tm">${crest(o.t, 36)} <b class="disp lg">${esc(o.t.name)}</b></span>
      <div class="kv"><span>League</span><b>${esc(tierName(o.t.region, o.t.tier))}</b></div><div class="kv"><span>Reputation</span><b>${o.t.rep}</b></div><div class="kv"><span>Squad strength</span><b>${strength(W, o.t)}</b></div><div class="kv"><span>Cash</span><b>${money(o.t.cash)}</b></div>
      <div class="kv"><span>Offer open until</span><b>${fmtDate(W.year, o.until - W.year * 400)}</b></div><button class="btn btn-primary" data-take="${o.teamId}">Take the job</button></div></div>`).join('') || empty('No offers right now', 'Wait a week for clubs to call.')}</div>
    <div class="focus-foot"><button class="btn btn-ghost" id="retire">Retire (end career)</button><button class="btn btn-secondary" id="wait">Wait a week ▸</button></div></main>`;
  on(app, '[data-take]', 'click', b => { takeJob(W, b.dataset.take, setUserTeam); autosave(); toast(`Welcome to ${userTeam(W).name}.`); go('#/home'); });
  $('#retire', app).onclick = () => { if (confirm('End this career? The save stays in its slot.')) { state.W = null; go('#/menu'); } };
  $('#wait', app).onclick = async () => {
    const b = $('#wait', app); b.disabled = true; b.textContent = 'Waiting…';
    await simTo(W, run, { until: { year: W.year, day: W.day + 7 }, autoUser: true });
    autosave(); route();
  };
}

// ---------- Season rollover (16c) ----------
function rollover() {
  const W = state.W, r = W.rollover, u = userTeam(W);
  if (!r) return go('#/home');
  app.innerHTML = `<main class="focus"><div class="focus-head"><span class="caps">Season review</span><h1 class="disp">${r.year} in review</h1>
    ${r.review ? `<p class="${r.review.met ? 'good' : 'warn'}">Board target: ${esc(r.review.target)} · ${r.review.met ? 'met' : 'missed'} · best finish ${r.review.best < 99 ? ordinal(r.review.best) : '—'}${u ? ` · reputation ${u.rep}` : ''}${r.review.conf != null ? ` · board confidence ${Math.round(r.review.conf)} (${confLabel(r.review.conf)})` : ''}</p>${(r.review.goals ?? []).map(g => `<p class="${g.startsWith('Met') ? 'good' : 'bad'}">${esc(g)}</p>`).join('')}${r.review.sacked ? '<p class="bad"><b>The board has dismissed you.</b> Continue to look for a new club.</p>' : ''}` : ''}</div>
    <div class="g3">
      ${card('Champions', '', `<table><tbody>${r.champions.map(c => `<tr class="${c.teamId === u.id ? 'me' : ''}"><td>${esc(c.comp)}</td><td><span class="tm">${crest(team(W, c.teamId), 18)} ${esc(c.team)}</span></td></tr>`).join('')}${r.worldCup?.champion ? `<tr class="wc-roll-row"><td>🏆 Lanebound World Cup</td><td><b>${flagIcon(r.worldCup.champion, 18)} ${esc(r.worldCup.champion)}</b>${r.worldCup.mvpName ? ` <span class="dim small">· MVP: ${esc(r.worldCup.mvpName)}</span>` : ''}</td></tr>` : ''}</tbody></table>`)}
      ${card('Promotion and relegation', '', `<table><tbody>${r.moves.map(m => `<tr class="${m.id === u.id ? 'me' : ''}"><td>${esc(m.name)}</td><td class="dim">${esc(REGION_INFO[m.region]?.tag ?? m.region)}</td><td>→ ${esc(tierName(m.region, m.to))}</td></tr>`).join('') || '<tr><td class="dim">None</td></tr>'}</tbody></table>`)}
      ${card('Your club', '', `<div class="pad-s"><div class="kv"><span>Rookies of the Year</span><b>${Object.entries(r.roy).map(([reg, pid]) => `${esc(W.players[pid]?.name ?? '?')} <span class="dim">(${esc(reg)})</span>`).join(', ') || '—'}</b></div>
        ${r.soloqRank1?.length ? `<div class="kv"><span>SoloQ Rank 1</span><b>${r.soloqRank1.map(a => `${esc(a.name)} <span class="dim">(${esc(REGION_INFO[a.region]?.tag ?? a.region)} · ${a.lp} LP)</span>`).join(', ')}</b></div>` : ''}
        ${r.hofClass?.length ? `<div class="kv"><span>Hall of Fame ${r.year}</span><b class="gold">${r.hofClass.map(h => `★ ${esc(h.name)} <span class="dim">(${esc(h.tier)})</span>`).join(', ')}</b></div>` : ''}
        <div class="kv"><span>Contracts expired</span><b>${r.left.map(esc).join(', ') || 'none'}</b></div><div class="kv"><span>Retired</span><b>${r.retired.map(esc).join(', ') || 'none'}</b></div>
        <div class="kv"><span>Newgens in the pool</span><b>${r.newgens}</b></div><div class="kv"><span>Next season</span><b>${esc(tierName(u.region, u.tier))}</b></div><div class="kv"><span>Board target</span><b>${esc(u.target)}</b></div></div>`)}
    </div><div class="focus-foot"><a class="btn btn-secondary" href="#/transfers/market">Transfer market</a><button class="btn btn-primary btn-lg" id="ok">Continue to ${r.year + 1} ▸</button></div></main>`;
  $('#ok', app).onclick = () => { r.seen = true; autosave(); go('#/home'); };
}

// Boot
if (!location.hash) location.hash = '#/menu';
route();
export { route, addMoney };
