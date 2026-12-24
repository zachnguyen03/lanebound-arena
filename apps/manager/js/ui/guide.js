// How to play: one short page for new managers. Also used link-free inside modals.
import { ROLE_LABEL } from '../data.js';
import { GLOSSARY, LOADOUT } from '../cards.js';
import { DOCTRINES, SHOUT_COOLDOWN_S, SHOUT_MAX_USES } from '../strategy.js';
import { state, go } from './state.js';
import { saveSettings } from './store.js';
import { restartFirstWeek } from './first-week.js';
import { esc } from './dom.js';

// Mirrors sim/cadence.ts SANDBOX_CONSTANTS (test/guide.test.mjs keeps them equal).
export const SCORING = { toWin: 28, majorityTickS: 15 };

const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
const step = (links, href, label, text) => `${links ? `<a href="${href}">${label}</a>` : `<b>${label}</b>`}: ${text}`;

export const GUIDE_SECTIONS = [
  {
    id: 'job', title: 'Your job',
    body: () => `<p>You are the manager and coach of an esports club. You never control a champion: your players do the fighting.</p>
      <p>You pick the squad, train it, choose the plan and make calls from the bench. The board judges you on results and money.</p>`,
  },
  {
    id: 'first-week', title: 'Your first week',
    body: ({ links = true } = {}) => `${list([
      step(links, '#/squad', 'Squad', 'meet your five starters and check their condition.'),
      step(links, '#/training', 'Training', 'set what the team practises this week.'),
      step(links, '#/tactics', 'Tactics', 'choose a doctrine, your team’s style of play.'),
      step(links, '#/home', 'Home', 'press Continue at the top (or Space) until match day, then play your first match.'),
    ])}${links && state.W?.userTeamId ? '<p><button class="btn btn-secondary" id="fw-restart">Show first-week tasks again</button></p>' : ''}`,
  },
  {
    id: 'match-day', title: 'Match day', href: '#/tactics', cta: 'Set your game plan',
    body: ({ classic } = {}) => `<p>Each game of a match runs in this order:</p>${list([
      '<b>Arena</b>: see which arena you play on. Some change the rules.',
      ...(classic ? [] : [`<b>Tactic cards</b>: load up to ${LOADOUT.size} cards, at most ${LOADOUT.perPlayer} from one player and at most one Signature card. Their total Focus cost can be ${LOADOUT.budget} at most.`]),
      '<b>Draft</b>: both teams ban and pick champions.',
      `<b>Live coaching</b>: watch the game, switch doctrine, or call a shout (a short team order). You get ${SHOUT_MAX_USES} shouts, at least ${SHOUT_COOLDOWN_S} seconds apart.`,
    ])}`,
  },
  {
    id: 'scoring', title: 'How a game is won',
    body: () => `<p>The arena has 3 capture points. The first team to ${SCORING.toWin} points wins.</p>${list([
      'A takedown (defeating an enemy) is 1 point.',
      `Holding 2 of the 3 points scores 1 point every ${SCORING.majorityTickS} seconds.`,
      'If nobody gets there, the team ahead at 4:00 wins. A tied game goes to sudden death.',
    ])}`,
  },
  {
    id: 'doctrines', title: 'Doctrines', href: '#/tactics', cta: 'Choose a doctrine',
    body: () => `<p>A doctrine is your team’s style. Some counter others.</p>${list(Object.values(DOCTRINES).map(d => `<b>${esc(d.name)}</b>: ${d.beats
      ? `beats ${esc(DOCTRINES[d.beats].name)}, loses to ${esc(DOCTRINES[d.losesTo].name)}.`
      : 'no counters either way.'}`))}`,
  },
  {
    id: 'keeping-job', title: 'Keeping your job', href: '#/club/board', cta: 'See what the board thinks',
    body: () => list([
      '<b>Board confidence</b>: winning raises it, losing lowers it. Under 15 at the end of a split (half a season) means dismissal. So does falling under 5 at any time.',
      '<b>Wage cap</b>: keep your total wages under the league limit. Breaking it brings a fine, a signing ban and lost confidence. If you stay over, the league forces sales and takes away wins.',
      '<b>Player condition</b>: matches tire players and tired players play worse. Rest restores it.',
    ]),
  },
  {
    id: 'words', title: 'Words to know',
    body: ({ classic } = {}) => `<dl>${[...Object.values(ROLE_LABEL), ...(classic ? [] : ['Focus']), 'majority', 'Comp Fit']
      .map(w => `<dt>${esc(w[0].toUpperCase() + w.slice(1))}</dt><dd>${esc(GLOSSARY[w])}</dd>`).join('')}</dl>`,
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
    <h1 class="disp">How to play</h1>${guideHTML({ classic: !!state.W?.classic, links })}</div></div>`;
  el.querySelector('#fw-restart')?.addEventListener('click', () => { restartFirstWeek(state.settings); saveSettings(state.settings); go('#/home'); });
  el.firstElementChild.focus({ preventScroll: true }); // so Space and arrows scroll it
}
