// How to play: one picture-led page for new managers. The match-day section also opens link-free in a modal.
import { ROLE_LABEL } from '../data.js';
import { GLOSSARY, LOADOUT } from '../cards.js';
import { DOCTRINES, SHOUT_COOLDOWN_S, SHOUT_MAX_USES } from '../strategy.js';
import { state, go, save } from './state.js';
import { saveSettings } from './store.js';
import { restartFirstWeek } from './first-week.js';
import { replayTutorial } from './tutorial-ui.js';
import { cardHTML } from './cards.js';
import { esc, ROLE_SHORT } from './dom.js';

// Mirrors sim/cadence.ts SANDBOX_CONSTANTS (test/guide.test.mjs keeps them equal).
export const SCORING = { toWin: 28, majorityTickS: 15 };

const FACES = { Top: 'brannoch', Jungle: 'mott', Mid: 'calder', Carry: 'huntress', Support: 'ves' }; // one example per role
const face = (id, cls = '') => `<span class="gd-face ${cls}"><img src="/champions/portraits/painted/${id}/${id}-64.png" alt="" width="64" height="64"></span>`;
const dot = (x, y, side = 'blue', r = 7) => `<circle cx="${x}" cy="${y}" r="${r}" class="gd-${side}"/>`;
const arrow = id => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="gd-gold"/></marker></defs>`;

// ---------- Your first week ----------
const WEEK = [
  ['#/squad', 'Squad', 'Meet your five starters and check their condition.', '<circle cx="9" cy="8" r="3.5"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.5 1 4 3.5 4 6.5"/>'],
  ['#/training', 'Training', 'Set what the team practises this week.', '<path d="M2 12h20M5 7v10M8 5v14M16 5v14M19 7v10"/>'],
  ['#/tactics', 'Tactics', 'Choose a doctrine: your team’s style of play.', '<path d="M4 4l6 6M10 4l-6 6M15 20c0-8-9-3-9-9"/><circle cx="18" cy="6" r="3"/>'],
  ['#/home', 'Play', 'Press Continue (or Space) until match day.', '<path d="M6 3l14 9-14 9z"/>'],
];
const week = links => `<ol class="gd-week">${WEEK.map(([href, name, text, icon], i) => {
  const inner = `<span class="gd-num">${i + 1}</span><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><b>${name}</b><span>${text}</span>`;
  return `<li>${links ? `<a class="gd-step" href="${href}">${inner}</a>` : `<div class="gd-step">${inner}</div>`}</li>`;
}).join('')}</ol>`;

// ---------- Match day ----------
const HAND = [{ id: 'hold-the-line', rarity: 'common' }, { id: 'called-shot', rarity: 'rare' }, { id: 'rivals-claim', rarity: 'epic' }];
const matchSteps = classic => [
  ['Arena', 'See where you play. Some arenas change the rules.', '<div class="gd-pic gd-arena"></div>'],
  ...(classic ? [] : [['Tactic cards', `Load up to ${LOADOUT.size}, for ${LOADOUT.budget} Focus in total. At most ${LOADOUT.perPlayer} from one player and one Signature card.`,
    `<div class="gd-pic gd-hand" aria-hidden="true">${HAND.map(c => cardHTML(c, 'hand', { inert: true })).join('')}</div>`]]),
  ['Draft', 'Both teams ban and pick champions.', `<div class="gd-pic gd-draft"><div>${face('kerrig', 'ban')}${face('quill', 'ban')}</div><div>${face('calder', 'us')}<i>VS</i>${face('helvar', 'them')}</div></div>`],
  ['Live coaching', `Switch doctrine, or call a shout: a short team order. You get ${SHOUT_MAX_USES}, at least ${SHOUT_COOLDOWN_S} seconds apart.`,
    `<div class="gd-pic gd-live"><span class="gd-bubble">All-In Pit!</span><div class="gd-shouts">${'<i></i>'.repeat(SHOUT_MAX_USES)}</div></div>`],
];

// ---------- How a game is won ----------
const mapSvg = `<svg viewBox="0 0 520 300" role="img" aria-label="An arena with three capture points. Blue holds two, red holds one, so blue scores.">
  <rect x="1" y="1" width="518" height="298" class="gd-ground"/>
  ${[[112, 48], [352, 48], [112, 208], [352, 208]].map(([x, y]) => `<rect x="${x}" y="${y}" width="44" height="40" class="gd-wall"/>`).join('')}
  <circle cx="260" cy="54" r="26" class="gd-pt us"/><circle cx="260" cy="150" r="38" class="gd-pt us"/><circle cx="260" cy="246" r="26" class="gd-pt them"/>
  ${dot(250, 50)}${dot(270, 60)}${dot(240, 146)}${dot(258, 164)}${dot(272, 140)}
  ${dot(252, 242, 'red')}${dot(270, 252, 'red')}${dot(330, 136, 'red')}${dot(342, 156, 'red')}${dot(326, 172, 'red')}
  <text x="296" y="58">NORTH</text><text x="212" y="154" text-anchor="end">CENTRE PIT</text><text x="296" y="250">SOUTH</text></svg>`;
const RED_SCORE = 19;
const race = `<div class="gd-race" aria-hidden="true"><b class="blue num">${SCORING.toWin}</b><div><i class="us" style="width:100%"></i><i class="them" style="width:${Math.round((RED_SCORE / SCORING.toWin) * 100)}%"></i></div><b class="red num">${RED_SCORE}</b></div>`;

// ---------- Doctrines: a formation sketch per style, arrows for what beats what ----------
const STYLE = {
  hold_the_pit: ['Group up and hold the centre.', [[66, 38], [84, 38], [75, 48], [62, 56], [88, 56]]],
  hunt: ['Roam together and catch enemies alone.', [[92, 22], [104, 28], [98, 40], [112, 44], [114, 18]]],
  starve: ['Spread out and take points everywhere.', [[66, 12], [84, 12], [75, 48], [66, 84], [84, 84]]],
  siege: ['Protect your damage dealers and scale up.', [[88, 30], [94, 48], [88, 66], [40, 40], [40, 58]]],
};
const formation = id => `<rect width="150" height="96" class="gd-ground"/>${[[12, 9], [48, 14], [84, 9]].map(([y, r]) => `<circle cx="75" cy="${y}" r="${r}" class="gd-ring"/>`).join('')}${STYLE[id][1].map(([x, y]) => dot(x, y, 'blue', 5)).join('')}`;
const NODE = { hold_the_pit: [245, 10], starve: [40, 230], hunt: [450, 230] };
const docNode = id => `<g transform="translate(${NODE[id]})">${formation(id)}<text x="75" y="118" text-anchor="middle" class="gd-name">${esc(DOCTRINES[id].name)}</text></g>`;
const beats = (id, d, x, y) => `<path d="${d}" class="gd-beat" marker-end="url(#gd-beat)"/><text x="${x}" y="${y}" text-anchor="middle" class="gd-lbl">beats</text><title>${esc(`${DOCTRINES[id].name} beats ${DOCTRINES[DOCTRINES[id].beats].name}`)}</title>`;
const counterIds = Object.keys(NODE);
const doctrineSvg = `<svg viewBox="0 0 640 360" role="img" aria-label="${esc(counterIds.map(id => `${DOCTRINES[id].name} beats ${DOCTRINES[DOCTRINES[id].beats].name}`).join('. '))}.">${arrow('gd-beat')}
  <g>${beats('hold_the_pit', 'M410 70C480 90 515 140 525 218', 520, 124)}</g><g>${beats('hunt', 'M438 290H204', 320, 280)}</g><g>${beats('starve', 'M115 218C125 140 160 90 230 70', 120, 124)}</g>
  ${counterIds.map(docNode).join('')}</svg>`;
const neutral = Object.values(DOCTRINES).filter(d => !d.beats);

// ---------- Keeping your job ----------
const meter = (title, pic, text) => `<div class="gd-tile"><b>${title}</b>${pic}<span>${text}</span></div>`;

export const GUIDE_SECTIONS = [
  {
    id: 'job', title: 'You coach. They fight.',
    body: () => `<p>You run an esports club: pick the squad, train it, choose the plan and make calls from the bench. You never control a champion.</p>
      <div class="gd-roles">${Object.entries(FACES).map(([role, id]) => `<div>${face(id)}<b>${ROLE_LABEL[role]}</b><span class="gd-code">${ROLE_SHORT[role]}</span></div>`).join('')}</div>`,
  },
  {
    id: 'first-week', title: 'Your first week',
    body: ({ links = true } = {}) => `${week(links)}${links && state.W?.userTeamId ? '<p><button class="btn btn-secondary" id="fw-restart">Show first-week tasks again</button></p>' : ''}`,
  },
  {
    id: 'match-day', title: 'Match day', href: '#/tactics', cta: 'Set your game plan',
    body: ({ classic } = {}) => `<ol class="gd-match">${matchSteps(classic).map(([name, text, pic], i) => `<li>${pic}<b><span class="gd-num">${i + 1}</span>${name}</b><span>${text}</span></li>`).join('')}</ol>`,
  },
  {
    id: 'scoring', title: 'How a game is won',
    body: () => `<div class="gd-split"><div>${mapSvg}</div><div class="gd-score">
      <div class="gd-plus"><b>+1</b><span>for each <strong>takedown</strong> (defeating an enemy)</span></div>
      <div class="gd-plus"><b>+1</b><span>every ${SCORING.majorityTickS} seconds while you hold <strong>2 of the 3 points</strong></span></div>
      ${race}<p><strong>First to ${SCORING.toWin} wins.</strong> If nobody gets there, the team ahead at 4:00 wins. A tie goes to sudden death.</p></div></div>`,
  },
  {
    id: 'doctrines', title: 'Doctrines: pick a style', href: '#/tactics', cta: 'Choose a doctrine',
    body: () => `<div class="gd-split"><div>${doctrineSvg}</div><div class="gd-docs">${counterIds.map(id => `<p><b>${esc(DOCTRINES[id].name)}</b>${STYLE[id][0]}</p>`).join('')}
      ${neutral.map(d => `<div class="gd-neutral"><svg viewBox="0 0 150 96" aria-hidden="true">${formation(d.id)}</svg><p><b>${esc(d.name)}</b>${STYLE[d.id][0]} No counters either way.</p></div>`).join('')}</div></div>`,
  },
  {
    id: 'keeping-job', title: 'Keeping your job', href: '#/club/board', cta: 'See what the board thinks',
    body: () => `<div class="gd-meters">
      ${meter('Board confidence', '<div class="gd-meter" aria-hidden="true"><i class="bad" style="left:0;width:5%"></i><i class="warn" style="left:5%;width:10%"></i><i class="good" style="left:15%;width:85%"></i><em style="left:5%">5</em><em style="left:15%">15</em></div>',
    'Wins raise it, losses lower it. Under 15 when a split (half a season) ends, or under 5 at any time, and you are fired.')}
      ${meter('Wage cap', '<div class="gd-meter" aria-hidden="true"><i class="good" style="left:0;width:80%"></i><i class="bad" style="left:80%;width:12%"></i><em style="left:80%">Cap</em></div>',
    'Going over brings a fine, a signing ban and lost confidence. Stay over and the league forces sales and takes away wins.')}
      ${meter('Player condition', '<div class="gd-meter" aria-hidden="true"><i class="good" style="left:0;width:55%"></i><i class="gain" style="left:55%;width:30%"></i><em style="left:55%">Match</em><em style="left:85%">Rest</em></div>',
    'Matches tire players, and tired players play worse. Rest restores it.')}</div>`,
  },
  {
    id: 'words', title: 'Words to know',
    body: ({ classic } = {}) => `<dl class="gd-words">${Object.entries(FACES).map(([role, id]) => `<div>${face(id)}<dt>${ROLE_LABEL[role]}</dt><dd>${esc(GLOSSARY[ROLE_LABEL[role]])}</dd></div>`).join('')}
      ${[...(classic ? [] : [['Focus', LOADOUT.budget]]), ['majority', '2/3'], ['Comp Fit', '%']]
    .map(([w, sign]) => `<div><span class="gd-sign">${sign}</span><dt>${esc(w[0].toUpperCase() + w.slice(1))}</dt><dd>${esc(GLOSSARY[w])}</dd></div>`).join('')}</dl>`,
  },
];

export function guideHTML({ classic = false, links = true, only = null } = {}) {
  return GUIDE_SECTIONS.filter(s => !only || s.id === only).map(s => `<section class="guide-sec" id="guide-${s.id}">
    <h2 class="disp">${s.title}</h2>${s.body({ classic, links })}
    ${links && s.href ? `<p><a href="${s.href}">${s.cta} ▸</a></p>` : ''}</section>`).join('');
}

export function guide(el) {
  // Without a career there is no screen to link to.
  const links = !!state.W?.userTeamId;
  el.innerHTML = `<div class="guide" tabindex="0" aria-label="How to play"><div class="guide-body">
    ${links ? `<div class="row between" style="align-items:center;margin-bottom:14px"><h1 class="disp" style="margin:0">How to play</h1><button class="btn btn-primary btn-xs" id="guide-replay-tut">✦ Replay Beginner Tutorial</button></div>` : '<h1 class="disp sr">How to play</h1>'}${guideHTML({ classic: !!state.W?.classic, links })}</div></div>`;
  el.querySelector('#guide-replay-tut')?.addEventListener('click', () => { replayTutorial(state.W); save(); go('#/home'); });
  el.querySelector('#fw-restart')?.addEventListener('click', () => { restartFirstWeek(state.settings); saveSettings(state.settings); go('#/home'); });
  el.firstElementChild.focus({ preventScroll: true }); // so Space and arrows scroll it
}
