// Pre-match hero screen: the teams clash, their champions line up, their Tactic Cards flip, then the halves open onto the arena.
// It covers the match simulation and the arena download, and stays up until both are done.
import { esc, crest, ROLE_SHORT } from './dom.js';
import { cardHTML } from './cards.js';
import { cardView } from '../cards.js';
import { CHAMPS, ROLES, ROLE_LABEL } from '../data.js';

const OUT = 'cubic-bezier(.16,.9,.25,1)', HIT = 'cubic-bezier(.7,0,.9,.4)';
// Start of each beat in ms: the first game of a series gets the full show, later games a short one.
const FULL = { hit: 320, line: 1150, gap: 150, card: 2550, cgap: 330, end: 5000 };
const SHORT = { hit: 160, line: 350, gap: 45, card: 850, cgap: 70, end: 1900 };

const heroURL = id => `/champions/portraits/hero/${id}.webp`;
export const preloadHeroes = ids => ids.forEach(id => { new Image().src = heroURL(id); });
const fitText = (s, max, room) => Math.min(max, Math.floor(room / Math.max(1, s.length))); // px that keeps a name on one line

function teamHTML({ team, sub, players, picks, cards }, side) {
  const s = side ? 'r' : 'b', x = n => (side ? 1280 - n : n);
  const slabs = picks.map((id, i) => {
    const name = players[i]?.name ?? '';
    return `<div class="mi-slab" data-i="${i}" style="left:${side ? x(154 + i * 110) : x(24 + i * 110)}px">
      <i class="cut"></i><i class="art" style="background-image:url('${heroURL(id)}')"></i><i class="glow"></i>
      <span class="role">${esc(ROLE_LABEL[ROLES[i]])}</span>
      <b style="font-size:${fitText(name, 25, 200)}px">${esc(name)}<small>${esc(CHAMPS[id]?.name ?? id)}</small></b></div>`;
  }).join('');
  const holds = cards.map((c, i) => {
    const holder = players[c.slot]?.name;
    return `<div class="mi-hold rar-${cardView(c)?.rarity}" data-slot="${c.slot ?? ''}" style="left:${side ? x(180 + i * 172) : x(60 + i * 172)}px">
      <div class="face"><div class="front">${cardHTML(c, 'hand', { inert: true })}</div><i class="back"></i><i class="ring"></i></div>
      <p>${holder ? `${esc(holder)} · ${ROLE_SHORT[ROLES[c.slot]]}` : ''}</p></div>`;
  }).join('');
  return `<div class="mi-side ${s}"><div class="mi-team">${crest(team, 80)}<div><h2 style="font-size:${fitText(team.name, 54, 860)}px">${esc(team.name)}</h2><p>${esc(sub)}</p></div></div>${slabs}${holds}</div>`;
}

/**
 * Shows the intro over the whole page.
 * teams: [blue, red] of { team, sub, players, picks, cards }; arena: an ARENAS entry; short: later games of a series.
 * Returns { progress(0..1), ready(), destroy(), finished }: call ready() once the match can start; finished resolves when the intro is gone.
 */
export function playIntro({ teams, arena, short = false }) {
  const S = short ? SHORT : FULL, noCards = !teams.some(t => t.cards.length);
  const end = noCards ? S.line + 4 * S.gap + (short ? 700 : 1300) : S.end;
  const el = document.createElement('div');
  el.className = 'mi';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `${teams[0].team.name} versus ${teams[1].team.name}`);
  const door = s => `<div class="mi-door ${s}"><i style="background-image:url('${arena.bg}')"></i></div>`;
  el.innerHTML = `<div class="mi-box cover">${door('b')}${door('r')}<i class="mi-seam"></i></div>
    <div class="mi-box">${teams.map(teamHTML).join('')}<div class="mi-vs">VS</div>
      <div class="mi-foot"><b>${esc(arena.name)} · ${esc(arena.shortRule)}</b><div class="bar"><i></i></div></div></div>
    <i class="mi-flash"></i><button class="mi-skip">Skip<span class="key"> · Space</span></button>`;
  document.body.append(el);
  const app = document.getElementById('app');
  if (app) app.inert = true;
  const [cover, box] = el.querySelectorAll('.mi-box');
  const fit = () => {
    const tall = innerWidth < innerHeight; // upright phone: teams stacked in a 640x1400 box, see mobile.css
    el.classList.toggle('tall', tall);
    const w = innerWidth / 1280, h = innerHeight / 720;
    cover.style.transform = `translate(-50%,-50%) scale(${Math.max(w, h)})`;
    box.style.transform = `translate(-50%,-50%) scale(${tall ? Math.min(innerWidth / 640, innerHeight / 1400) : Math.min(w, h)})`;
  };
  fit();

  const anims = [], one = s => el.querySelector(s), all = s => [...el.querySelectorAll(s)];
  const add = (node, frames, delay, duration, easing = 'linear') => anims.push(node.animate(frames, { delay, duration, easing, fill: 'both' }));
  add(one('.mi-seam'), [{ opacity: 0 }, { opacity: 1 }], S.hit, 40);
  add(one('.mi-flash'), [{ opacity: 0 }, { opacity: short ? .3 : .6, offset: .12 }, { opacity: 0 }], S.hit - 20, 380);
  add(one('.mi-vs'), [{ opacity: 0, transform: 'scale(3)' }, { opacity: 1, transform: 'none' }], S.line + 4 * S.gap + 120, 220, HIT);
  add(one('.mi-foot'), [{ opacity: 0 }, { opacity: 1 }], S.card - 200, 250);
  ['b', 'r'].forEach((s, side) => {
    const d = side ? 1 : -1, mid = 'translate(0,240px) scale(1.28)';
    add(one(`.mi-door.${s}`), [{ transform: `translateX(${d * 900}px)` }, { transform: 'none' }], 0, S.hit, HIT);
    if (short) add(one(`.mi-side.${s} .mi-team`), [{ opacity: 0, transform: `translateX(${d * 60}px)` }, { opacity: 1, transform: 'none' }], S.hit, 260, OUT);
    else add(one(`.mi-side.${s} .mi-team`), [
      { opacity: 0, transform: `translate(${d * 300}px,240px) scale(1.28)`, easing: OUT }, { opacity: 1, transform: mid, offset: .42 },
      { opacity: 1, transform: mid, offset: .68, easing: OUT }, { opacity: 1, transform: 'none' }], S.hit, 1000);
    const slabs = all(`.mi-side.${s} .mi-slab`);
    slabs.forEach((e, i) => add(e, [{ opacity: 0, transform: `translate(${-d * 34}px,-200px)` }, { opacity: 1, transform: 'none' }], S.line + i * S.gap, 360, OUT));
    all(`.mi-side.${s} .mi-hold`).forEach((e, i) => {
      const at = S.card + (i * 2 + side) * S.cgap, sig = e.classList.contains('rar-signature');
      add(e, [{ opacity: 0, transform: 'translateY(150px)' }, { opacity: 1, transform: 'none' }], S.card - 250 + i * 50, 300, OUT);
      add(e.querySelector('.back'), [{ transform: 'none' }, { transform: 'scaleX(0)' }], at, 120, 'ease-in');
      add(e.querySelector('.front'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1.08)', offset: .6 }, { transform: 'none' }], at + 120, 220, 'ease-out');
      add(e.querySelector('p'), [{ opacity: 0 }, { opacity: 1 }], at + 160, 160);
      if (sig) add(e.querySelector('.ring'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.55)' }], at + 200, 620, OUT);
      const glow = slabs[e.dataset.slot || -1]?.querySelector('.glow');
      if (!glow) return;
      // A player holding two cards flashes twice, so each flash is its own element.
      const g = glow.cloneNode(); g.classList.add(...e.classList); g.classList.remove('mi-hold'); glow.after(g);
      add(g, [{ opacity: 0 }, { opacity: sig ? .75 : .5, offset: .25 }, { opacity: 0 }], at + 100, sig ? 900 : 520);
    });
  });

  let isReady, skipShow, finish, over = false;
  const readyP = new Promise(r => { isReady = r; }), skipP = new Promise(r => { skipShow = r; });
  const finished = new Promise(r => { finish = r; });
  const skip = () => { anims.forEach(a => a.finish()); skipShow(); };
  const onKey = e => {
    if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'Escape') return;
    e.preventDefault(); e.stopPropagation(); skip();
  };
  const destroy = () => {
    if (over) return;
    over = true;
    removeEventListener('keydown', onKey, true); removeEventListener('hashchange', destroy); removeEventListener('resize', fit);
    if (app) app.inert = false;
    el.remove(); finish();
  };
  addEventListener('keydown', onKey, true); addEventListener('hashchange', destroy); addEventListener('resize', fit);
  one('.mi-skip').onclick = skip;
  one('.mi-skip').focus({ preventScroll: true });
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  if (calm) anims.forEach(a => a.finish()); // no motion: the finished screen for the same time

  const shown = Promise.race([new Promise(r => setTimeout(r, end)), skipP]);
  Promise.all([shown, readyP]).then(async () => {
    if (over) return;
    if (!calm) {
      const leave = (node, x) => node.animate([{ translate: '0' }, { translate: `${x}px` }], { duration: 540, delay: 100, easing: 'cubic-bezier(.6,0,.9,.5)', fill: 'forwards' });
      const fade = node => node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' });
      ['.mi-seam', '.mi-vs', '.mi-foot', '.mi-skip'].forEach(s => fade(one(s)));
      ['b', 'r'].forEach((s, side) => all(`.mi-door.${s},.mi-side.${s}`).forEach(n => leave(n, side ? 1000 : -1000)));
      await new Promise(r => setTimeout(r, 640));
    }
    destroy();
  });
  return { progress: f => { const bar = one('.mi-foot .bar i'); if (bar) bar.style.transform = `scaleX(${f})`; }, ready: isReady, destroy, finished };
}
