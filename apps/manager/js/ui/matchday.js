// Match day: draft (04), live view (05), post-game (05b) and the match report (15).
// Live and report play the game in the Watch match view (watch.jsx), re-simulated from the summary's MatchConfig.
import { ROLES, roleLabel, CHAMPS, CHAMP_IDS, fmt } from '../data.js';
import { CHAMPIONS } from '@data/champions/defs';
import { KITS } from '@data/champions/kits';
import { DRAFT_ORDER, newDraft, turn, draftDone, applyDraft, aiChoice, effProf } from '../draft.js';
import { runPayload } from '../fastsim.js';
import { resummarizeConfig } from '../engine.ts';
import { team, userTeam, starterPlayers, engineTeam, nextGameSides, recordGame, stakesOf, draftPrefs, MASTERY, TALKS, teamTalk, isRivalry, scoutReport, highlights, gameSummary, cardPool, usedCards, restOf, aiLoadout, loadCards, sharpness, coachFit, strategyHint, bonusPct, fmtViewers, pocketPicksOf, patchStats, metaValue, ARENAS, arenaOf, rollArena, cardArenaFit, champArenaStats } from '../career.js';
import { CARDS, LOADOUT, bestLoadout, loadoutError, costOf, cardView, triggerStatus } from '../cards.js';
import { DOCTRINES, DOCTRINE_IDS, SHOUTS, SHOUT_IDS, SHOUT_COOLDOWN_S, SHOUT_MAX_USES, compFit, counterState, doctrineOfPlan } from '../strategy.js';
import { cardArt } from './cards.js';
import { state, go, save } from './state.js';
import { esc, $, on, crest, kfmt, empty, toast, card, ROLE_SHORT } from './dom.js';
import { champSprite } from './screens.js';
import { mountMatch } from './watch.jsx';

let md = null; // the game in progress (survives re-renders, not reloads)
let replaySpeed = 2; // persists across replay games (1x / 2x / 4x)
const CLOCK = 30;

/** One-line post-game summary of the passive bonuses: training sharpness and coach fit. */
function postPassive(t) {
  const s = sharpness(t), f = coachFit(t), pct = bonusPct;
  const tr = [['dmg', 'damage'], ['ms', 'move speed'], ['cap', 'capture'], ['taken', 'damage taken']].filter(([k]) => s[k]).map(([k, n]) => `${pct(s[k])} ${n}`).join(', ');
  return `<div class="post-cards small dim">Training ${tr || 'none'} · Coach fit ${f.fit ? `${pct(f.dmg)} damage` : f.want ? `no (wants ${f.want})` : 'no head coach'}</div>`;
}
function newGame(W, s) {
  const [blue, red] = nextGameSides(s);
  const arena = rollArena();
  md = {
    sid: s.id, blue, red, userSide: blue === W.userTeamId ? 0 : 1,
    arena,
    phase: 'reveal',
    draft: newDraft(), sel: null, role: '', q: '', hide: false, sort: 'default', swap: null, clock: CLOCK,
    cardFilter: 'all', cardSynOnly: false,
    railTab: [0, 0], // 0 = Plan/Scouting, 1 = Series history
    players: [blue, red].map(id => starterPlayers(W, team(W, id))),
  };
  if (W.classic) { md.load = [[], []]; return; }
  // Both coaches pick before the draft: the analyst pre-selects the user's best loadout; the opponent's stays hidden.
  const us = team(W, W.userTeamId), opp = team(W, blue === us.id ? red : blue);
  md.pool = cardPool(W, us); md.used = usedCards(s, us); md.rest = restOf(us);
  md.mine = bestLoadout(md.pool, md.used, us.plan);
  md.theirs = aiLoadout(W, s, opp);
}

export function match(app, sid) {
  const W = state.W, s = W.series[sid];
  if (!s) return go('#/home');
  if (!md || md.sid !== sid || (md.phase !== 'post' && s.winner)) {
    if (s.winner) return go('#/home');
    newGame(W, s);
  }
  ({ reveal: renderReveal, cards: renderCards, draft: renderDraft, live: renderLive, post: renderPost })[md.phase](app);
}

const sideName = side => (side ? 'Red' : 'Blue');
function seriesHeader(W, s) {
  const c = W.comps[s.comp];
  return `${esc(c.name)} · ${esc(s.label)} · Game ${s.games.length + 1} of ${s.bestOf}`;
}
function arenaPill(arenaId) {
  const a = arenaOf(arenaId);
  return `<span class="ar-pill" style="--ar-c:${a.accent}" title="${esc(`${a.name}: ${a.rule} ${a.hint}`)}"><i class="ar-dot"></i><b>${esc(a.name)}</b><span class="dim">· ${esc(a.shortRule)}</span></span>`;
}
function matchTopBar(W, s, teams, phase) {
  const steps = W.classic
    ? [['reveal', '1. Arena'], ['draft', '2. Draft']]
    : [['reveal', '1. Arena'], ['cards', '2. Cards'], ['draft', '3. Draft']];
  return `<header class="md-bar">
    <div class="md-bar-l"><span class="blue"><b>${esc(teams[0].tag)}</b></span><span class="dim">vs</span><span class="red"><b>${esc(teams[1].tag)}</b></span><span class="dim small">· ${seriesHeader(W, s)}</span></div>
    <nav class="md-steps" aria-label="Matchday steps">${steps.map(([k, l], i) => `${i ? '<span class="dim">›</span>' : ''}<span class="md-step ${phase === k ? 'on' : ''}">${l}</span>`).join('')}</nav>
    <div class="md-bar-r">${arenaPill(md.arena)}</div>
  </header>`;
}

// ================= Phase 1: Arena Reveal (Broadcast Cinematic) =================
function renderReveal(app) {
  const W = state.W, s = W.series[md.sid], teams = [team(W, md.blue), team(W, md.red)];
  const a = arenaOf(md.arena);
  const nextLabel = W.classic ? 'Proceed to Draft ▸' : 'Proceed to Cards ▸';
  const favoredHtml = a.synergyClasses?.length
    ? `<div class="ar-fav"><span class="ar-fav-lbl">FAVORS</span>${a.synergyClasses.map(c => `<span class="ar-fav-chip">${esc(c)}</span>`).join('')}</div>`
    : `<div class="ar-fav"><span class="ar-fav-lbl">META</span><span class="ar-fav-chip">Balanced · All Classes</span></div>`;
  const poolHtml = Object.values(ARENAS).map(x =>
    `<span class="ar-pool-item ${x.id === a.id ? 'is-rolled' : ''}" style="--item-c:${x.accent}"><i class="ar-dot"></i>${esc(x.name)}</span>`
  ).join('');
  const motesHtml = Array.from({ length: 14 }, (_, i) => {
    const left = (i * 7.3 + 4) % 94;
    const delay = ((i * 0.43) % 3.2).toFixed(2);
    const dur = (3.4 + (i % 4) * 1.1).toFixed(2);
    const size = 2 + (i % 3) * 1.5;
    return `<i class="ar-mote" style="left:${left.toFixed(1)}%;width:${size}px;height:${size}px;animation-delay:${delay}s;animation-duration:${dur}s"></i>`;
  }).join('');
  app.innerHTML = `<div class="ar-stage ar-theme-${esc(a.id)}" style="--ar-c:${a.accent}">
    <div class="ar-bg" style="background-image:url('${a.bg}');filter:${a.bgFilter}"></div>
    <div class="ar-scrim"></div>
    <div class="ar-fx" aria-hidden="true">
      <div class="ar-glow"></div>
      <div class="ar-beams"></div>
      <div class="ar-motes">${motesHtml}</div>
    </div>
    <div class="ar-sweep" aria-hidden="true"></div>
    <div class="ar-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="ar-top">
      <div class="ar-kicker-top"><span class="ar-live-dot"></span><span class="caps">Game ${s.games.length + 1} of ${s.bestOf}</span><span class="dim">·</span><span class="small">${esc(W.comps[s.comp]?.name ?? '')}</span></div>
      <div class="ar-match-pill">${crest(teams[0], 22)}<b class="blue">${esc(teams[0].tag)}</b><span class="dim small">vs</span><b class="red">${esc(teams[1].tag)}</b>${crest(teams[1], 22)}</div>
    </div>
    <div class="ar-hero">
      <span class="ar-eyebrow"><i class="ar-eyebrow-bar"></i>MAP ${s.games.length + 1} // ARENA LOCKED</span>
      <h1 class="ar-title disp" data-text="${esc(a.name.toUpperCase())}">${esc(a.name.toUpperCase())}</h1>
      <div class="ar-rule-card">
        <div class="ar-rule-top">
          <span class="ar-rule-badge">${esc(a.shortRule)}</span>
          ${favoredHtml}
        </div>
        <p class="ar-rule-body">${esc(a.rule)}</p>
        <span class="ar-rule-hint">${esc(a.hint)}</span>
      </div>
    </div>
    <footer class="ar-foot">
      <div class="ar-foot-l">
        <div class="ar-steps">${W.classic ? '<b>1. ARENA</b> <span class="dim">› 2. DRAFT</span>' : '<b>1. ARENA</b> <span class="dim">› 2. CARDS › 3. DRAFT</span>'}</div>
        <div class="ar-pool" aria-label="Arena pool">${poolHtml}</div>
      </div>
      <div class="ar-prog"><i></i></div>
      <button class="btn btn-lg ar-cta" id="arNext">${nextLabel}</button>
    </footer>
  </div>`;
  const proceed = () => {
    window.removeEventListener('keydown', onKey);
    md.phase = W.classic ? 'draft' : 'cards';
    (md.phase === 'cards' ? renderCards : renderDraft)(app);
  };
  const onKey = e => {
    if (md?.phase !== 'reveal') return window.removeEventListener('keydown', onKey);
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); proceed(); }
  };
  window.addEventListener('keydown', onKey);
  $('#arNext', app).onclick = proceed;
}

// ================= Phase 2: Card Select (Option A — 2-Panel Deckbuilder) =================
function renderCards(app) {
  const W = state.W, s = W.series[md.sid], teams = [team(W, md.blue), team(W, md.red)], mine = md.mine;
  const starters = md.players[md.userSide];
  const keys = mine.map(c => c.key), focus = mine.reduce((n, c) => n + costOf(c), 0), err = loadoutError(mine, md.used);
  const filt = md.cardFilter ?? 'all';
  const poolFiltered = md.pool.filter(c => {
    if (filt !== 'all' && c.slot !== +filt) return false;
    if (md.cardSynOnly && !cardArenaFit(CARDS[c.id], md.arena)) return false;
    return true;
  });

  const stripText = t => esc(String(t ?? '').replace(/\[\[|\]\]/g, ''));
  const slotCard = i => {
    const c = mine[i];
    if (!c) return `<div class="csa-slot empty"><span class="caps dim">Slot ${i + 1}</span><span class="small dim">Select a card</span></div>`;
    const v = cardView(c), owner = starters[c.slot];
    return `<div class="csa-slot filled" data-rm="${c.key}" title="Click to remove">
      <div class="csa-slot-art"><img class="px" src="${cardArt(v.id, v.sky, v.art)}" alt=""><span class="csa-cost">${v.cost}</span></div>
      <div class="csa-slot-meta">
        <div class="row between"><b class="small">${esc(v.name)}</b><span class="csa-rm" aria-label="Remove">×</span></div>
        <span class="dim csa-owner">${ROLE_SHORT[ROLES[c.slot]]} · ${esc(owner?.name ?? '')}</span>
      </div>
    </div>`;
  };

  const gridCard = c => {
    const v = cardView(c), used = md.used.includes(c.key), onSel = keys.includes(c.key);
    const owner = starters[c.slot], fit = cardArenaFit(CARDS[c.id], md.arena);
    const rarCls = `rar-${v.rarity}`;
    return `<button class="csa-card ${rarCls} ${onSel ? 'on' : ''} ${used ? 'used' : ''}" data-key="${c.key}" ${used ? `disabled title="${md.rest[c.key] ? `Resting (${md.rest[c.key]} games)` : 'Used earlier this series'}"` : ''}>
      <div class="csa-art">
        <img class="px" src="${cardArt(v.id, v.sky, v.art)}" alt="">
        <span class="csa-cost">${v.cost}</span>
        ${onSel ? '<span class="csa-chk" aria-label="Selected">✓</span>' : ''}
        ${fit && !used ? '<span class="csa-syn">Arena Fit</span>' : ''}
        ${used ? `<span class="csa-rest">${md.rest[c.key] ? `Resting · ${md.rest[c.key]}` : 'Used'}</span>` : ''}
      </div>
      <div class="csa-body">
        <div class="csa-title-row"><b>${esc(v.name)}</b><span class="csa-rar">${esc(v.R.label)}</span></div>
        <p class="csa-rule"><b>When</b> ${stripText(v.when)}</p>
        <p class="csa-rule"><b>Then</b> ${stripText(v.then)}</p>
        ${v.fail ? `<p class="csa-rule bad">${stripText(v.fail)}</p>` : ''}
      </div>
      <div class="csa-foot">
        <span class="csa-own-tag">${ROLE_SHORT[ROLES[c.slot]]} · ${esc(owner?.name ?? '')}</span>
        <span class="dim">${v.gamble ? 'Gamble' : `Lv ${v.lv}`}</span>
      </div>
    </button>`;
  };

  const pips = Array.from({ length: LOADOUT.budget }, (_, i) => `<i class="${i < focus ? (focus > LOADOUT.budget ? 'bad' : 'on') : ''}"></i>`).join('');

  app.innerHTML = `<div class="csa-wrap">
    ${matchTopBar(W, s, teams, 'cards')}
    <div class="csa-main">
      <aside class="csa-left">
        <div class="csa-lhead">
          <div class="row between"><span class="caps">Your Loadout</span><b class="num">${mine.length} / ${LOADOUT.size}</b></div>
          <div class="csa-focus-row"><span class="small dim">Focus</span><div class="csa-pips">${pips}</div><b class="num small ${focus > LOADOUT.budget ? 'bad' : ''}">${focus}/${LOADOUT.budget}</b></div>
        </div>
        <div class="csa-slots">${[0, 1, 2].map(slotCard).join('')}</div>
        <div class="csa-lfoot">
          ${err ? `<div class="csa-err small bad">${esc(err)}</div>` : `<div class="small dim">Max ${LOADOUT.perPlayer}/player · 1 Signature · hidden until triggered.</div>`}
          <div class="row" style="gap:6px"><button class="btn btn-ghost btn-xs" id="cardsauto">Analyst pick</button><button class="btn btn-ghost btn-xs" id="cardsclear">Clear</button></div>
          <button class="btn btn-blue btn-lg" id="lockcards" ${err ? 'disabled' : ''}>Lock Cards &amp; Draft ▸</button>
        </div>
      </aside>
      <section class="csa-right">
        <div class="csa-tabs">
          <button class="chip ${filt === 'all' ? 'on' : ''}" data-cf="all">All (${md.pool.length})</button>
          ${starters.map((p, i) => `<button class="chip ${filt === String(i) ? 'on' : ''}" data-cf="${i}">${ROLE_SHORT[ROLES[i]]} · ${esc(p.name)}</button>`).join('')}
          <span class="sp"></span>
          ${md.arena !== 'sanctum' ? `<button class="chip ${md.cardSynOnly ? 'on' : ''}" id="csSyn">Arena Fit only</button>` : ''}
        </div>
        <div class="csa-grid">${poolFiltered.map(gridCard).join('') || empty('No cards match this filter')}</div>
      </section>
    </div>
  </div>`;

  on(app, '[data-key]', 'click', el => {
    const c = md.pool.find(x => x.key === el.dataset.key);
    if (!c || md.used.includes(c.key)) return;
    md.mine = keys.includes(c.key) ? mine.filter(x => x !== c) : [...mine, c];
    renderCards(app);
  });
  on(app, '[data-rm]', 'click', el => {
    md.mine = mine.filter(x => x.key !== el.dataset.rm);
    renderCards(app);
  });
  on(app, '[data-cf]', 'click', b => { md.cardFilter = b.dataset.cf; renderCards(app); });
  $('#csSyn', app)?.addEventListener('click', () => { md.cardSynOnly = !md.cardSynOnly; renderCards(app); });
  $('#cardsauto', app).onclick = () => { md.mine = bestLoadout(md.pool, md.used, userTeam(W).plan); renderCards(app); };
  $('#cardsclear', app).onclick = () => { md.mine = []; renderCards(app); };
  $('#lockcards', app).onclick = () => { md.phase = 'draft'; md.load = md.userSide ? [md.theirs, md.mine] : [md.mine, md.theirs]; renderDraft(app); };
}

// ================= Phase 3: Draft v2 (100% Flat TFM2 / LEC Analytics Draft) =================
function lockReason(d, id) {
  for (const sd of [0, 1]) if (d.bans[sd].includes(id)) return `Banned by ${sideName(sd)}`;
  for (const sd of [0, 1]) if (d.picks[sd].includes(id)) return `Picked by ${sideName(sd)}`;
  return null;
}
function compProfileHtml(W, picks, side) {
  const picked = picks.filter(Boolean);
  let phys = 0, mag = 0, front = 0;
  for (const id of picked) {
    const k = KITS[id], c = CHAMPS[id];
    const sch = k?.Q?.school ?? 'physical';
    if (sch === 'magic') mag++; else phys++;
    if (c?.cls === 'Tank' || c?.cls === 'Fighter') front++;
  }
  const tot = Math.max(1, phys + mag);
  const physPct = Math.round((phys / tot) * 100);
  const uPlan = team(W, side ? md.red : md.blue).plan;
  const docId = doctrineOfPlan(uPlan);
  const fit = compFit(picked, docId);
  const cls = fit >= 80 ? 'good' : fit < 60 ? 'bad' : 'warn';
  return `<div class="dv2-prof">
    <div class="row between small"><span class="dim">Plan</span><b>${esc(DOCTRINES[docId].short)} · <span class="${cls}">${fit}% fit</span></b></div>
    <div class="row between small"><span class="dim">Damage</span><span>${phys} Phys / ${mag} Mag · ${front} Front</span></div>
    <div class="dv2-dmgbar"><i class="ph" style="width:${physPct}%"></i><i class="mg" style="width:${100 - physPct}%"></i></div>
    ${md.load[side].length ? `<div class="dv2-card-tags">${md.load[side].map(c => { const st = triggerStatus(c, md.draft, side); return `<span class="dv2-ctag ${st === 'Live' ? 'good' : st === 'Dead' ? 'bad' : ''}">${esc(cardView(c).name)} <i>${st}</i></span>`; }).join('')}</div>` : ''}
  </div>`;
}
function renderDraft(app) {
  const W = state.W, s = W.series[md.sid], d = md.draft, us = md.userSide, cur = turn(d), done = draftDone(d);
  const myTurn = cur && cur[0] === us, mine = md.players[us], theirs = md.players[1 - us];
  if (!done && !myTurn) setTimeout(() => aiStep(app), 500);
  const prefs = draftPrefs(W, team(W, us ? md.red : md.blue)), strat = userTeam(W).staff.strategy;
  const suggestion = myTurn && strat ? strategyHint(d, us, mine, theirs, prefs, strat.rating, d.i + 7 * s.games.length) : null;
  if (myTurn && cur[1] === 'pick' && (md.slot == null || d.picks[us][md.slot])) md.slot = suggestion?.slot ?? d.picks[us].indexOf(null);
  const teams = [team(W, md.blue), team(W, md.red)];
  const pStats = patchStats(W, W.patch?.id);

  const usedHtml = side => s.games.map(gid => W.games.find(g => g.id === gid)).filter(Boolean).map((g, i) => {
    const tid = side ? md.red : md.blue, sd = g.blue === tid ? 0 : 1;
    return `<div class="used"><span class="caps">G${i + 1}</span>${g.picks[sd].map(id => champSprite(id, 24)).join('')}<span class="f ${g.winner === tid ? 'w' : 'l'}">${g.winner === tid ? 'W' : 'L'}</span></div>`;
  }).join('') || '<span class="dim small">First game of series</span>';

  const bansHtml = side => Array.from({ length: DRAFT_ORDER.filter(x => x[0] === side && x[1] === 'ban').length }, (_, i) => (
    d.bans[side][i] ? `<span class="dv2-ban">${champSprite(d.bans[side][i], 28)}</span>` : '<span class="dv2-ban empty"></span>'
  )).join('');

  const rail = side => {
    const isMe = side === us, tab = md.railTab[side] ?? 0;
    const rows = ROLES.map((role, i) => {
      const p = md.players[side][i], id = d.picks[side][i];
      const active = isMe && ((myTurn && cur[1] === 'pick' && md.slot === i) || md.swap === i);
      const isTurnSlot = cur && cur[0] === side && cur[1] === 'pick' && !id;
      return `<div class="dv2-slot ${active ? 'active' : ''} ${isTurnSlot ? 'turn' : ''} ${side ? 'r' : 'b'}" ${isMe ? `data-slot="${i}" role="button" tabindex="0"` : ''}>
        <div class="dv2-port">${id ? champSprite(id, 42) : `<span class="dv2-empty">${ROLE_SHORT[role]}</span>`}</div>
        <div class="dv2-smeta">
          <div class="dv2-stop"><span class="caps dim">${ROLE_SHORT[role]}</span>${id && isMe ? `<span class="dv2-mast">${MASTERY(effProf(p, i, id))}</span>` : ''}</div>
          <b class="dv2-sname">${id ? esc(CHAMPS[id].name) : esc(p.name)}</b>
          ${id ? `<span class="dv2-splay dim">${esc(p.name)}</span>` : `<span class="dv2-splay dim">${active ? 'Picking…' : 'Open'}</span>`}
        </div>
      </div>`;
    }).join('');
    const panelBody = tab === 1
      ? `<div class="dv2-rbody">${usedHtml(side)}</div>`
      : isMe ? `<div class="dv2-rbody">${compProfileHtml(W, d.picks[side], side)}</div>`
      : `<div class="dv2-rbody">${intel(W, teams[side])}</div>`;
    return `<aside class="dv2-rail ${side ? 'rside' : 'bside'}">
      <div class="dv2-slots">${rows}</div>
      <div class="dv2-rbox">
        <div class="dv2-rtabs">
          <button class="dv2-rtab ${tab === 0 ? 'on' : ''}" data-rtab="${side}:0">${isMe ? 'Comp & Cards' : 'Scouting'}</button>
          <button class="dv2-rtab ${tab === 1 ? 'on' : ''}" data-rtab="${side}:1">Series (${s.games.length})</button>
        </div>
        ${panelBody}
      </div>
    </aside>`;
  };

  let list = CHAMP_IDS.filter(id => (!md.role || CHAMPS[id].roles.includes(md.role)) && (!md.q || CHAMPS[id].name.toLowerCase().includes(md.q.toLowerCase())) && (!md.hide || !lockReason(d, id)));
  const slotP = md.slot != null ? mine[md.slot] : null;
  if (md.sort === 'wr') list = list.slice().sort((a, b) => (pStats.rows[b]?.win ?? 0.5) - (pStats.rows[a]?.win ?? 0.5));
  else if (md.sort === 'pres') list = list.slice().sort((a, b) => (pStats.rows[b]?.presence ?? 0) - (pStats.rows[a]?.presence ?? 0));
  else if (md.sort === 'mast' && slotP) list = list.slice().sort((a, b) => effProf(slotP, md.slot, b) - effProf(slotP, md.slot, a));

  const unavailable = CHAMP_IDS.filter(id => lockReason(d, id)).length;
  const selId = md.sel && !lockReason(d, md.sel) ? md.sel : suggestion?.id ?? list.find(id => !lockReason(d, id));
  const selC = selId && CHAMPS[selId], selDef = selId && CHAMPIONS[selId], selKit = selId && KITS[selId];
  const selMod = selId && W.patch?.mods?.[selId];
  const selRow = selId && pStats.rows[selId];
  const selAr = selId && champArenaStats(W, selId, md.arena);
  const diff = s.wins[W.userTeamId] - s.wins[md.userSide ? md.blue : md.red];

  const talkHtml = md.talk ? `<div class="small">${md.talk.map(r => `${esc(r.name)} <b class="${r.d > 0 ? 'good' : r.d < 0 ? 'bad' : ''}">${r.mood}</b>`).join(' · ')}</div>`
    : `<div class="row wrap" style="gap:4px"><span class="caps dim">Team talk</span>${Object.entries(TALKS).map(([k, l]) => `<button class="btn btn-ghost btn-xs" data-talk="${k}">${l}</button>`).join('')}</div>`;

  const patchNotesHtml = (() => {
    const mods = W.patch?.mods ?? {};
    const entries = Object.entries(mods).map(([cid, m]) => ({ cid, m, mv: metaValue(m) })).filter(x => x.mv !== 0).sort((a, b) => (a.cid === selId ? -1 : b.cid === selId ? 1 : Math.abs(b.mv) - Math.abs(a.mv))).slice(0, 5);
    if (!entries.length) return '<span class="dim small">No balance changes this patch.</span>';
    return entries.map(({ cid, m, mv }) => {
      const ch = Object.entries(m).filter(([, v]) => v).map(([k, v]) => `${{ hp: 'HP', atk: 'ATK', cd: 'CD' }[k]} ${v > 0 ? '+' : ''}${Math.round(v * 100)}%`).join(', ');
      return `<div class="dv2-pnote ${cid === selId ? 'hi' : ''}"><span class="${mv > 0 ? 'good' : 'bad'}">${mv > 0 ? '▲' : '▼'}</span> <b>${esc(CHAMPS[cid]?.name ?? cid)}</b> <span class="dim">${ch}</span></div>`;
    }).join('');
  })();

  const clockPct = Math.max(0, Math.min(100, (md.clock / CLOCK) * 100));

  app.innerHTML = `<div class="dv2-wrap">
    ${matchTopBar(W, s, teams, 'draft')}
    <div class="dv2-head">
      <div class="dv2-team b">${crest(teams[0], 30)}<div><b class="disp lg">${esc(teams[0].name)}</b><span class="blue caps">Blue</span></div><div class="dv2-bans">${bansHtml(0)}</div></div>
      <div class="dv2-mid">
        <div class="dv2-score-line"><b class="disp score">${s.wins[md.blue]} – ${s.wins[md.red]}</b><span class="caps ${cur ? (cur[0] ? 'red' : 'blue') : ''}">${cur ? `${sideName(cur[0])} ${cur[1]} · ${d.i + 1}/${DRAFT_ORDER.length}` : 'Draft complete'}</span>${myTurn ? `<b class="num dv2-clk" id="clock">0:${String(md.clock).padStart(2, '0')}</b>` : ''}</div>
        <div class="dv2-tbar"><i class="${cur?.[0] ? 'r' : 'b'}" style="width:${myTurn ? clockPct : 100}%"></i></div>
      </div>
      <div class="dv2-team r"><div class="dv2-bans">${bansHtml(1)}</div><div style="text-align:right"><b class="disp lg">${esc(teams[1].name)}</b><span class="red caps">Red</span></div>${crest(teams[1], 30)}</div>
    </div>

    <div class="dv2-body">
      ${rail(0)}
      <section class="dv2-center">
        <div class="dv2-filters">
          ${[['', 'All'], ...ROLES.map(r => [r, ROLE_SHORT[r]])].map(([r, l]) => `<button class="chip ${md.role === r ? 'on' : ''}" data-role="${r}">${l}</button>`).join('')}
          <select id="dsort" class="dv2-sel" aria-label="Sort champions">
            <option value="default" ${md.sort === 'default' ? 'selected' : ''}>Sort: Default</option>
            <option value="wr" ${md.sort === 'wr' ? 'selected' : ''}>Sort: Win Rate</option>
            <option value="pres" ${md.sort === 'pres' ? 'selected' : ''}>Sort: Presence</option>
            <option value="mast" ${md.sort === 'mast' ? 'selected' : ''}>Sort: Mastery</option>
          </select>
          <button class="chip ${md.hide ? 'on' : ''}" id="hide">Hide taken (${unavailable})</button>
          <input type="search" id="q" placeholder="Search…" value="${esc(md.q)}" aria-label="Search champions">
        </div>

        <div class="dv2-grid">${list.map(id => {
          const why = lockReason(d, id), by = [0, 1].find(sd => d.picks[sd].includes(id));
          const mv = metaValue(W.patch?.mods?.[id]);
          return `<button class="dv2-tile ${why ? 'locked' : ''} ${id === selId ? 'sel' : ''} ${d.bans.flat().includes(id) ? 'banned' : ''}" data-champ="${id}" ${why ? `title="${esc(why)}" aria-disabled="true"` : `title="${esc(CHAMPS[id].name)} · ${CHAMPS[id].cls}"`}>
            ${champSprite(id, 46)}
            ${mv ? `<span class="dv2-pdot ${mv > 0 ? 'up' : 'dn'}" title="${mv > 0 ? 'Buffed' : 'Nerfed'} this patch">${mv > 0 ? '▲' : '▼'}</span>` : ''}
            ${suggestion?.id === id ? '<span class="dv2-ana" title="Staff suggestion">◆</span>' : ''}
            ${by != null ? `<span class="dv2-by ${by ? 'r' : 'b'}">${by ? 'R' : 'B'}</span>` : ''}
            <span class="dv2-tname">${esc(CHAMPS[id].name)}</span>
          </button>`;
        }).join('') || empty('No champions match')}</div>

        <div class="dv2-analytics">
          <div class="dv2-apanel">
            <div class="dv2-ahead"><span class="caps dim">Champion Stats</span>${selC ? `<span class="small dim">${selC.cls} · ${selC.roles.map(r => ROLE_SHORT[r]).join('/')}</span>` : ''}</div>
            ${selC && selDef ? `<div class="dv2-cstats">
              <div class="row" style="gap:8px;align-items:center">${champSprite(selId, 44)}<div><b class="disp lg">${esc(selC.name)}</b><div class="small dim">${slotP ? `${esc(slotP.name)} Mastery <b class="good">${MASTERY(effProf(slotP, md.slot, selId))}</b>` : 'Select slot'}</div></div></div>
              <div class="dv2-snums">
                <span>HP <b>${Math.round(selDef.l1.hp)}</b></span><span>ATK <b>${Math.round(selDef.l1.atk)}</b></span><span>POW <b>${Math.round(selDef.l1.pow)}</b></span>
                <span>ARM <b>${Math.round(selDef.l1.pres)}</b></span><span>MR <b>${Math.round(selDef.l1.mres)}</b></span><span>MS <b>${selDef.l1.ms}</b></span>
              </div>
              ${selKit ? `<div class="dv2-kit small dim"><b>Q</b> ${esc(selKit.Q.name)} · <b>W</b> ${esc(selKit.W.name)} · <b>R</b> ${esc(selKit.R.name)}</div>` : ''}
            </div>` : '<span class="dim small">Select a champion to inspect stats.</span>'}
          </div>

          <div class="dv2-apanel">
            <div class="dv2-ahead"><span class="caps dim">Split &amp; Arena Analytics</span><span class="small dim">${pStats.n} games</span></div>
            ${selRow ? `<div class="dv2-ametrics">
              <div class="dv2-mrow"><span class="dim">Patch Win Rate</span><b class="${selRow.win >= 0.52 ? 'good' : selRow.win <= 0.47 ? 'bad' : ''}">${selRow.picks ? `${(selRow.win * 100).toFixed(1)}%` : '–'}</b></div>
              <div class="dv2-mrow"><span class="dim">Presence (P/B)</span><b>${(selRow.presence * 100).toFixed(0)}% <span class="dim small">(${selRow.picks}P/${selRow.bans}B)</span></b></div>
              <div class="dv2-mrow"><span class="dim">${esc(arenaOf(md.arena).name)} WR</span><b>${selAr?.arenaWr != null ? `${(selAr.arenaWr * 100).toFixed(0)}% <span class="${selAr.delta >= 0 ? 'good' : 'bad'} small">(${selAr.delta >= 0 ? '+' : ''}${(selAr.delta * 100).toFixed(0)}%)</span>` : '<span class="dim">Sample &lt; 3</span>'}</b></div>
              <div class="dv2-staff small">${done ? talkHtml : myTurn && suggestion ? `<b class="gold">Staff:</b> ${esc(suggestion.why)}` : !myTurn ? `${sideName(cur[0])} is ${cur[1]}ing…` : '<span class="dim">No strategy coach hired.</span>'}</div>
            </div>` : ''}
          </div>

          <div class="dv2-apanel dv2-act-panel">
            <div class="dv2-ahead"><span class="caps dim">Patch ${esc(W.patch?.id ?? '1.0')} Notes</span>${selMod ? '<span class="pill hi">Patched</span>' : ''}</div>
            <div class="dv2-pnotes">${patchNotesHtml}</div>
            <div class="dv2-cta">
              ${done ? '<button class="btn btn-blue btn-lg" id="start">Start Game ▸</button>' : myTurn ? `<button class="btn btn-blue btn-lg" id="lock" ${selId ? '' : 'disabled'}>${cur[1] === 'ban' ? `Ban ${selC ? esc(selC.name) : ''}` : `Lock In ${selC ? esc(selC.name) : ''}`} ▸</button>` : '<span class="dim small">Waiting for opponent…</span>'}
            </div>
          </div>
        </div>
      </section>
      ${rail(1)}
    </div>
  </div>`;

  on(app, '[data-role]', 'click', b => { md.role = b.dataset.role; renderDraft(app); });
  $('#dsort', app).onchange = e => { md.sort = e.target.value; renderDraft(app); };
  $('#hide', app).onclick = () => { md.hide = !md.hide; renderDraft(app); };
  $('#q', app).oninput = e => { md.q = e.target.value; const pos = e.target.selectionStart; renderDraft(app); const q = $('#q', app); q.focus(); q.setSelectionRange(pos, pos); };
  on(app, '[data-champ]', 'click', b => { if (b.getAttribute('aria-disabled')) return toast(b.title, true); md.sel = b.dataset.champ; renderDraft(app); });
  on(app, '[data-slot]', 'click', el => {
    const i = +el.dataset.slot;
    if (done) { if (md.swap == null) md.swap = i; else { const p = d.picks[us]; [p[md.swap], p[i]] = [p[i], p[md.swap]]; md.swap = null; } }
    else if (myTurn && cur[1] === 'pick' && !d.picks[us][i]) md.slot = i;
    renderDraft(app);
  });
  on(app, '[data-rtab]', 'click', b => { const [sd, t] = b.dataset.rtab.split(':').map(Number); md.railTab[sd] = t; renderDraft(app); });
  $('#lock', app)?.addEventListener('click', () => lockIn(app, selId));
  $('#start', app)?.addEventListener('click', () => startLive(app));
  on(app, '[data-talk]', 'click', b => { md.talk = teamTalk(W, userTeam(W), b.dataset.talk, diff); renderDraft(app); });
  clearInterval(md.timer);
  if (myTurn) {
    md.timer = setInterval(() => {
      if (!$('#clock', app)) return clearInterval(md.timer);
      md.clock--;
      $('#clock', app).textContent = `0:${String(Math.max(0, md.clock)).padStart(2, '0')}`;
      const bar = app.querySelector('.dv2-tbar i');
      if (bar) bar.style.width = `${Math.max(0, (md.clock / CLOCK) * 100)}%`;
      if (md.clock <= 0) { clearInterval(md.timer); toast('Time! The analyst locked in their pick.'); lockIn(app, suggestion?.id ?? selId, suggestion?.slot ?? md.slot); }
    }, 1000);
  }
}
function lockIn(app, id, slot = md.slot) {
  clearInterval(md.timer);
  applyDraft(md.draft, id, slot); md.sel = null; md.clock = CLOCK;
  renderDraft(app);
}
function aiStep(app) {
  if (!md || md.phase !== 'draft' || !location.hash.startsWith('#/match')) return;
  const d = md.draft, cur = turn(d);
  if (!cur || cur[0] === md.userSide) return;
  const c = aiChoice(d, cur[0], md.players[cur[0]], md.players[1 - cur[0]], Math.random, draftPrefs(state.W, team(state.W, cur[0] ? md.red : md.blue)));
  applyDraft(d, c.id, c.slot); md.clock = CLOCK;
  renderDraft(app);
}
function intel(W, t) {
  const r = scoutReport(W, t);
  const pockets = (t.starters ?? []).map(id => {
    const p = W.players[id];
    if (!p) return '';
    const pp = pocketPicksOf(W, p.id);
    return pp.length ? `${ROLE_SHORT[p.role]} ${esc(p.name)}: ${pp.slice(0, 2).map(x => `${esc(CHAMPS[x.champ]?.name ?? x.champ)} ${Math.round(x.wr * 100)}%`).join(', ')}` : '';
  }).filter(Boolean);
  return `<div class="d-comp small"><span class="caps">Scouting</span><div>Form <b>${r.form || '–'}</b> · plan <b>${esc(r.plan)}</b> · chemistry <b>${r.chem}</b></div>
    ${r.coach ? `<div>Coach <b>${r.coach.id ? `<a href="#/coach/${r.coach.id}">${esc(r.coach.name)}</a>` : esc(r.coach.name)}</b> · ${r.coach.style.draft} drafts, ${r.coach.style.cards.risk} cards${r.tags ? ` · likes ${r.tags.join(', ')}` : ''}</div>` : ''}
    ${r.bans.length ? `<div>Likely bans ${r.bans.map(id => esc(CHAMPS[id].name)).join(', ')}</div>` : ''}
    ${!W.classic ? `<div>Resting cards ${Object.entries(restOf(t)).map(([k, n]) => `${esc(CARDS[k.split(':')[1]]?.name ?? k.split(':')[1])} (${n})`).join(', ') || 'none'}</div>` : ''}
    ${r.recent.length ? `<div>Recent picks ${r.recent.map(x => `${esc(CHAMPS[x.id].name)}×${x.n}`).join(', ')}</div>` : ''}
    ${pockets.length ? `<div>SoloQ pocket picks · ${pockets.join(' · ')}</div>` : ''}
    ${r.known ? r.players.map(p => `<div>${ROLE_SHORT[p.role]} ${esc(p.name)}: ${p.comfort.map(c => esc(CHAMPS[c].name)).join(', ') || '–'}</div>`).join('') : '<div class="dim">Comfort picks unknown. Scrim them, or build a level-4 analytics room.</div>'}</div>`;
}

// ================= Score graph (live, post-game, report, result mails) =================
let gid = 0;
// Score lead over time (blue up, red down). upto cuts the line at a time; marker draws a gold cursor.
export const scoreGraph = (tl, w = 340, h = 110, marker = null, upto = Infinity) => {
  const pts0 = tl.filter(x => x.t <= upto);
  if (pts0.length < 2) return `<svg width="100%" viewBox="0 0 ${w} ${h + 14}"></svg>`;
  const diffs = pts0.map(x => x.s[0] - x.s[1]), m = Math.max(5, ...tl.map(x => Math.abs(x.s[0] - x.s[1]))), T = Math.max(240, tl.at(-1).t);
  const X = t => (t / T) * w, Y = v => h / 2 - (v / m) * (h / 2 - 6);
  const pts = pts0.map((x, i) => `${X(x.t).toFixed(1)},${Y(diffs[i]).toFixed(1)}`).join(' '), end = X(pts0.at(-1).t);
  return `<svg width="100%" viewBox="0 0 ${w} ${h + 14}" preserveAspectRatio="none" class="gold-graph" role="img" aria-label="Score lead over time"><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="var(--c-line-2)"/>
    <clipPath id="gtop${++gid}"><rect x="0" y="0" width="${w}" height="${h / 2}"/></clipPath><clipPath id="gbot${gid}"><rect x="0" y="${h / 2}" width="${w}" height="${h / 2}"/></clipPath>
    <polygon points="0,${h / 2} ${pts} ${end},${h / 2}" fill="var(--c-blue)" opacity=".25" clip-path="url(#gtop${gid})"/><polygon points="0,${h / 2} ${pts} ${end},${h / 2}" fill="var(--c-red)" opacity=".25" clip-path="url(#gbot${gid})"/>
    <polyline points="${pts}" fill="none" stroke="var(--c-text)" stroke-width="1.5"/>${marker != null ? `<line x1="${X(marker)}" x2="${X(marker)}" y1="0" y2="${h}" stroke="var(--c-action)" stroke-width="1.5"/>` : ''}
    <text x="2" y="10" fill="var(--c-faint)" font-size="9">+${m}</text><text x="2" y="${h - 2}" fill="var(--c-faint)" font-size="9">−${m}</text>${[0, 1, 2, 3, 4].filter(t => t * 60 <= T).map(t => `<text x="${X(t * 60)}" y="${h + 12}" fill="var(--c-faint)" font-size="9">${t}m</text>`).join('')}</svg>`;
};

// Feed line for a summary event; players = summary players (pid -> name).
function feedLine(players, names, e, jump = false) {
  const nm = pid => esc(players.find(p => p.pid === pid)?.name ?? '?');
  const side = `class="${e.side ? 'red' : 'blue'}"`, at = `<span class="num dim">${fmt(e.t)}</span>`, attr = jump ? ` data-jump="${e.t}" role="button" tabindex="0"` : '';
  if (e.type === 'kill') return `<div class="feed-row"${attr}>${at}<b ${side}>${nm(e.k)}</b>${champSprite(e.kc, 20)}<span class="dim">›</span>${champSprite(e.vc, 20)}<span>${nm(e.v)}</span>${e.fb ? '<span class="pill">First blood</span>' : ''}${e.shutdown ? '<span class="pill hi">Shutdown</span>' : ''}${e.streak >= 3 ? `<span class="pill">${e.streak} streak</span>` : ''}</div>`;
  if (e.type === 'card') return `<div class="feed-row"${attr}>${at}<span ${side}>▮</span><span>${esc(names[e.side])} revealed <b>${esc(CARDS[e.id]?.name ?? e.id)}</b>${e.score ? ` (+${e.score})` : ''}</span></div>`;
  if (e.type === 'card_fail') return `<div class="feed-row"${attr}>${at}<span ${side}>▮</span><span>${esc(names[e.side])}'s <b>${esc(CARDS[e.id]?.name ?? e.id)}</b> failed</span></div>`;
  if (e.type === 'strategy_shout') return `<div class="feed-row"${attr}>${at}<span ${side}>★</span><span>${esc(names[e.side])} called <b>${esc(SHOUTS[e.shout]?.name ?? e.shout)}</b></span></div>`;
  if (e.type === 'strategy_shift') {
    const docName = DOCTRINES[e.doctrine]?.name ?? e.doctrine;
    const tag = e.source === 'live_pivot' ? 'pivoted to' : e.source === 'ai_adapt' ? 'adapted to' : 'triggered rule →';
    return `<div class="feed-row"${attr}>${at}<span ${side}>▸</span><span>${esc(names[e.side])} ${tag} <b>${esc(docName)}</b>${e.label ? ` <span class="dim">(${esc(e.label)})</span>` : ''}</span></div>`;
  }
  const txt = { ace: `ACE for ${esc(names[e.side])}`, capture: `${esc(names[e.side])} captured ${esc(String(e.point ?? 'a point'))}`, claim: `${esc(names[e.side])} won a fight claim`, sweep: `${esc(names[e.side])} swept all three points (+1)` }[e.type];
  return txt ? `<div class="feed-row"${attr}>${at}<span ${side}>◆</span><span>${txt}</span></div>` : '';
}
const planText = tac => `${{ hold_the_pit: 'Pit Fortress', hunt: 'Skirmish Hunt', starve: 'Map Starve', siege: 'Siege & Scale' }[tac.doctrine ?? tac.preset] ?? tac.preset} · ${['defensive', 'balanced', 'aggressive'][(tac.aggression ?? 0) + 1]} · focus ${tac.focus && tac.focus !== 'auto' ? ROLE_SHORT[ROLES[['top', 'jungle', 'mid', 'adc', 'support'].indexOf(tac.focus)]] : 'auto'} · ${tac.protect_the_carry ? 'protect the carry' : 'no peel'}`;

const PIVOT_CD_S = 15;
const SLOTS_EN = ['top', 'jungle', 'mid', 'adc', 'support'];

/** Compute active doctrine & live state for both sides at time t (seconds) from config + events. */
function liveStratAt(sum, t) {
  const cfg = sum.config?.strategy;
  const cur = [cfg?.blue.doctrine ?? 'hold_the_pit', cfg?.red.doctrine ?? 'hold_the_pit'];
  let activeShout = null;
  for (const e of sum.events) {
    if (e.t > t) break;
    if (e.type === 'strategy_shift' && e.doctrine) cur[e.side] = e.doctrine;
    if (e.type === 'strategy_shout' && e.side === md.userSide && t < e.t + (SHOUTS[e.shout]?.dur ?? 20)) {
      activeShout = { id: e.shout, rem: Math.ceil(e.t + (SHOUTS[e.shout]?.dur ?? 20) - t) };
    }
  }
  return { docs: cur, activeShout };
}

// ================= Live (05) =================
function startLive(app) {
  const W = state.W, s = W.series[md.sid];
  const [b, r] = [md.blue, md.red].map(id => team(W, id));
  md.load.forEach((cs, side) => loadCards(s, team(W, side ? md.red : md.blue), cs));
  md.teamA = engineTeam(W, b, md.draft.picks[0], b.plan, md.load[0]);
  md.teamB = engineTeam(W, r, md.draft.picks[1], r.plan, md.load[1]);
  md.sum = runPayload({ teamA: md.teamA, teamB: md.teamB, seed: Math.floor(Math.random() * 2 ** 31), fast: false, opts: { stakes: stakesOf(W, s), patch: W.patch?.mods, arena: md.arena } });
  const myCfg = md.sum.config?.strategy?.[md.userSide ? 'red' : 'blue'];
  md.live = {
    doctrine: myCfg?.doctrine ?? doctrineOfPlan(team(W, W.userTeamId).plan),
    aggression: myCfg?.aggression ?? 0,
    focus: myCfg?.focus ?? 'auto',
    protect: myCfg?.protect_the_carry ?? true,
    lastPivotT: -Infinity,
    lastShoutT: -Infinity,
    shoutsUsed: 0,
  };
  md.phase = 'live'; md.speed = state.settings.speed; md.paused = false;
  renderLive(app);
}
function renderLive(app) {
  const W = state.W, ser = W.series[md.sid], us = md.userSide, mySide = us ? 'red' : 'blue';
  const teams = [team(W, md.blue), team(W, md.red)], names = teams.map(t => t.name);
  app.innerHTML = `<div class="live"><div class="l-stage" id="stage"></div>
    <div class="l-low">
      <div class="l-ctl"><div class="row between" style="gap:6px"><span class="caps dim">${seriesHeader(W, ser)} · series ${ser.wins[md.blue]} – ${ser.wins[md.red]}</span>${arenaPill(md.arena)}</div>
        <div class="row"><span class="seg">${[[0, '❚❚'], [1, '1×'], [2, '2×'], [4, '4×']].map(([v, l]) => `<span role="button" tabindex="0" data-speed="${v}" class="${(md.paused ? 0 : md.speed) === v ? 'on' : ''}" aria-label="${v ? `Speed ${l}` : 'Pause'}">${l}</span>`).join('')}</span><button class="btn btn-ghost" id="skip">Skip to end</button></div>
        <div id="lmatchup" class="l-matchup small"></div>
        <div class="l-strat">
          <div class="row wrap small"><span class="caps dim">Doctrine</span><span class="seg">${DOCTRINE_IDS.map(id => `<span role="button" tabindex="0" data-ldoc="${id}" class="${md.live.doctrine === id ? 'on' : ''}" title="${esc(DOCTRINES[id].summary)}">${DOCTRINES[id].short}</span>`).join('')}</span></div>
          <div class="row wrap small"><span class="caps dim">Posture</span><span class="seg">${[[-1, 'Def'], [0, 'Bal'], [1, 'Agg']].map(([v, l]) => `<span role="button" tabindex="0" data-lagg="${v}" class="${md.live.aggression === v ? 'on' : ''}">${l}</span>`).join('')}</span>
            <span class="caps dim">Focus</span><span class="seg">${[['auto', 'Auto'], ...SLOTS_EN.map((s, i) => [s, ROLE_SHORT[ROLES[i]]])].map(([v, l]) => `<span role="button" tabindex="0" data-lfoc="${v}" class="${md.live.focus === v ? 'on' : ''}">${l}</span>`).join('')}</span>
            <button class="chip ${md.live.protect ? 'on' : ''}" id="lpeel" title="Toggle Protect the Carry">Peel: ${md.live.protect ? 'On' : 'Off'}</button></div>
          <div class="row wrap small"><span class="caps dim">Shouts <b id="lshoutn">(${SHOUT_MAX_USES - md.live.shoutsUsed} left)</b></span>${SHOUT_IDS.map(id => `<button class="btn btn-ghost btn-xs" data-lshout="${id}" title="${esc(`${SHOUTS[id].effect} | Tradeoff: ${SHOUTS[id].tradeoff}`)}">${esc(SHOUTS[id].name)}</button>`).join('')}</div>
        </div></div>
      <div class="l-gold"><div class="row between"><h3 class="disp">Score lead</h3><span class="small dim"><span class="blue">■</span> ${esc(teams[0].tag)} · <span class="red">■</span> ${esc(teams[1].tag)} · <b id="lscore"></b></span></div><div id="gold"></div></div>
      <div class="l-feed"><h3 class="disp">Feed</h3><div id="feed"></div></div></div></div>`;
  let shown = -1, curT = 0;
  const syncStrategyHud = t => {
    const sum = md.sum;
    const { docs, activeShout } = liveStratAt(sum, t);
    const myDoc = docs[us], oppDoc = docs[1 - us];
    const rel = counterState(myDoc, oppDoc);
    const badge = rel === 'counter' ? '<b class="good">COUNTERING (+3% dmg)</b>' : rel === 'countered' ? '<b class="bad">COUNTERED (−1% dmg)</b>' : '<span class="dim">Neutral</span>';
    const fit = compFit(sum.config[mySide].picks, myDoc);
    const pivCd = Math.max(0, Math.ceil(md.live.lastPivotT + PIVOT_CD_S - t));
    const shCd = Math.max(0, Math.ceil(md.live.lastShoutT + SHOUT_COOLDOWN_S - t));
    const shRem = SHOUT_MAX_USES - md.live.shoutsUsed;
    $('#lmatchup', app).innerHTML = `<span>You: <b>${esc(DOCTRINES[myDoc].short)}</b> (${fit}% fit)</span> · <span>Opp: <b>${esc(DOCTRINES[oppDoc].short)}</b></span> · ${badge}${activeShout ? ` · <span class="pill hi">${esc(SHOUTS[activeShout.id].name)} ${activeShout.rem}s</span>` : ''}${pivCd > 0 ? ` · <span class="dim">Pivot CD ${pivCd}s</span>` : ''}`;
    const sn = $('#lshoutn', app);
    if (sn) sn.textContent = shCd > 0 ? `(CD ${shCd}s · ${shRem} left)` : `(${shRem} left)`;
    app.querySelectorAll('[data-ldoc]').forEach(x => x.classList.toggle('on', x.dataset.ldoc === myDoc));
    app.querySelectorAll('[data-lshout]').forEach(x => { x.disabled = shCd > 0 || shRem <= 0; });
  };
  const ctl = mountMatch($('#stage', app), md.sum.config, {
    names, tags: teams.map(x => x?.tag), speed: md.speed, paused: md.paused,
    onTick: t => {
      curT = t;
      const sec = Math.floor(t); if (sec === shown) return; shown = sec;
      const sum = md.sum;
      const sc = sum.timeline.filter(x => x.t <= t).at(-1).s;
      $('#lscore', app).textContent = `${sc[0]} – ${sc[1]}`;
      $('#gold', app).innerHTML = scoreGraph(sum.timeline, 340, 110, null, t);
      $('#feed', app).innerHTML = sum.events.filter(e => e.t <= t).reverse().map(e => feedLine(sum.players, names, e, true)).join('') || '<span class="dim small">The teams are heading to the points.</span>';
      syncStrategyHud(t);
    },
    onEnd: () => setTimeout(() => finishGame(app), 1200),
  });
  const issueOrder = (order, msg) => {
    const cfg = md.sum.config;
    if (!cfg?.strategy) return;
    const tick = Math.max(1, ctl.currentTick() + 1);
    const nextOrders = [...(cfg.strategy.live_orders ?? []).filter(o => o.tick < tick), { ...order, tick, team: mySide }];
    const nextCfg = { ...cfg, strategy: { ...cfg.strategy, live_orders: nextOrders } };
    md.sum = resummarizeConfig(nextCfg, md.teamA, md.teamB);
    shown = -1;
    ctl.updateConfig(md.sum.config);
    syncStrategyHud(curT);
    toast(msg);
  };
  const pivot = (patch, msg) => {
    const rem = Math.ceil(md.live.lastPivotT + PIVOT_CD_S - curT);
    if (rem > 0) return toast(`Pivot on cooldown (${rem}s).`, true);
    md.live.lastPivotT = curT;
    Object.assign(md.live, {
      ...(patch.doctrine !== undefined ? { doctrine: patch.doctrine } : {}),
      ...(patch.aggression !== undefined ? { aggression: patch.aggression } : {}),
      ...(patch.focus !== undefined ? { focus: patch.focus } : {}),
      ...(patch.protect_the_carry !== undefined ? { protect: patch.protect_the_carry } : {}),
    });
    app.querySelectorAll('[data-lagg]').forEach(x => x.classList.toggle('on', +x.dataset.lagg === md.live.aggression));
    app.querySelectorAll('[data-lfoc]').forEach(x => x.classList.toggle('on', x.dataset.lfoc === md.live.focus));
    const peelBtn = $('#lpeel', app);
    if (peelBtn) { peelBtn.classList.toggle('on', md.live.protect); peelBtn.textContent = `Peel: ${md.live.protect ? 'On' : 'Off'}`; }
    issueOrder({ kind: 'pivot', patch }, msg);
  };
  on(app, '[data-ldoc]', 'click', b => pivot({ doctrine: b.dataset.ldoc }, `Pivoted to ${DOCTRINES[b.dataset.ldoc].name}!`));
  on(app, '[data-lagg]', 'click', b => pivot({ aggression: +b.dataset.lagg }, `Posture → ${['Defensive', 'Balanced', 'Aggressive'][+b.dataset.lagg + 1]}`));
  on(app, '[data-lfoc]', 'click', b => pivot({ focus: b.dataset.lfoc }, `Target focus → ${b.dataset.lfoc === 'auto' ? 'Auto' : b.dataset.lfoc.toUpperCase()}`));
  $('#lpeel', app).onclick = () => pivot({ protect_the_carry: !md.live.protect }, `Protect the Carry → ${!md.live.protect ? 'On' : 'Off'}`);
  on(app, '[data-lshout]', 'click', b => {
    const id = b.dataset.lshout;
    const rem = Math.ceil(md.live.lastShoutT + SHOUT_COOLDOWN_S - curT);
    if (rem > 0) return toast(`Shouts on cooldown (${rem}s).`, true);
    if (md.live.shoutsUsed >= SHOUT_MAX_USES) return toast('No shouts left this game.', true);
    md.live.lastShoutT = curT;
    md.live.shoutsUsed++;
    const focus = id === 'dive_carry' && md.live.focus !== 'auto' ? md.live.focus : undefined;
    issueOrder({ kind: 'shout', shout: id, ...(focus ? { focus } : {}) }, `Called ${SHOUTS[id].name} (20s)!`);
  });
  on(app, '[data-speed]', 'click', b => { const v = +b.dataset.speed; md.paused = v === 0; if (v) md.speed = v; ctl.setSpeed(v); app.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#skip', app).onclick = () => ctl.toEnd();
  $('#feed', app).addEventListener('click', e => { const row = e.target.closest('[data-jump]'); if (row) { ctl.seek(Math.max(0, +row.dataset.jump - 4)); shown = -1; } });
}
function finishGame(app) {
  if (!md || md.phase !== 'live') return;
  const W = state.W, s = W.series[md.sid];
  const cards = md.load.flatMap((loadout, side) => loadout.map(c => ({ side, id: c.id, pid: c.pid, rarity: c.rarity })));
  md.gid = recordGame(W, s, md.sum, md.blue, md.red, { picks: md.draft.picks, bans: md.draft.bans }, cards).id;
  md.phase = 'post';
  save();
  if (location.hash.startsWith('#/match')) renderPost(app);
}

// ================= Post-game (05b) =================
const potgReason = p => `${p.k}/${p.d}/${p.a} · ${Math.round(p.share * 100)}% of team damage · ${p.obj} s on points${p.heal ? ` · ${p.heal} healing` : ''}`;
function compareBars(sum) {
  const agg = side => { const ps = sum.players.filter(p => p.side === side), tot = k => ps.reduce((n, p) => n + p[k], 0); return { Score: sum.score[side], 'Kill points': sum.split[side].kills, 'Objective points': sum.split[side].obj, Captures: sum.caps[side], Shutdowns: tot('sd') || 0, Sweeps: sum.sweeps?.[side] ?? 0, Damage: tot('dmg'), Healing: tot('heal') }; };
  const a = agg(0), b = agg(1);
  return Object.keys(a).map(k => { const t = a[k] + b[k] || 1, f = v => (v >= 10000 ? kfmt(v) : v); return `<div class="cmp"><div class="row between"><b class="num blue">${f(a[k])}</b><span class="caps">${k}</span><b class="num red">${f(b[k])}</b></div><div class="cmpbar"><i class="bl" style="flex:${Math.max(0.02, a[k] / t)}"></i><i class="rd" style="flex:${Math.max(0.02, b[k] / t)}"></i></div></div>`; }).join('');
}
const statTable = (sum, side, short = false) => `<table><thead><tr><th>Player</th><th>Champion</th><th class="n">K/D/A</th><th class="n">DMG</th>${short ? '' : '<th class="n">Taken</th><th class="n">Heal</th><th class="n" title="Seconds on capture points">Points</th>'}<th class="n">Rating</th></tr></thead><tbody>${sum.players.filter(p => p.side === side).map(p => `<tr class="${p.pid === sum.mvp ? 'me' : ''}"><td><a href="#/player/${p.pid}">${esc(p.name)}</a> <span class="dim small">${ROLE_SHORT[p.role]}</span></td><td><span class="tm">${champSprite(p.champ, 20)} ${short ? '' : esc(CHAMPS[p.champ].name)}</span></td><td class="n">${p.k}/${p.d}/${p.a}</td><td class="n">${kfmt(p.dmg)}</td>${short ? '' : `<td class="n">${kfmt(p.taken)}</td><td class="n">${p.heal >= 1000 ? kfmt(p.heal) : p.heal}</td><td class="n">${p.obj}s</td>`}<td class="n"><b>${p.rating}</b></td></tr>`).join('')}</tbody></table>`;
const milestoneText = (sum, side) => { const ps = sum.players.filter(p => p.side === side), n = k => ps.reduce((a, p) => a + (p[k] ?? 0), 0); return n('sp') + n('anc') ? ` · ${n('sp')} sprees · ${n('anc')} s anchored` : ''; };
const howEnded = sum => (sum.endReason === 'score' ? `first to ${Math.max(...sum.score)}` : 'on the clock');

const postStrategy = (sum, teams) => {
  const st = sum.strategy;
  if (!st) return '';
  const fmtSide = side => {
    const s = DOCTRINES[st.start[side]]?.short ?? st.start[side];
    const e = DOCTRINES[st.end[side]]?.short ?? st.end[side];
    return `<b class="${side ? 'red' : 'blue'}">${esc(teams[side].tag)}</b> ${esc(s === e ? s : `${s} → ${e}`)} (${st.compFit[side]}% fit)`;
  };
  return `<div class="post-cards small dim">Strategy: ${fmtSide(0)} vs ${fmtSide(1)} · ${st.shifts} shifts · ${st.shouts} shouts</div>`;
};

const diagnosticsCard = (sum, teams, userSide = null) => {
  if (!Array.isArray(sum.diagnostics) || sum.diagnostics.length < 2 || !sum.diagnostics[0] || !sum.diagnostics[1]) return '';
  const [b, r] = sum.diagnostics;
  const userDiag = userSide !== null ? sum.diagnostics[userSide] : null;
  const aoeTip = userDiag && userDiag.avg_allies_hit_per_enemy_aoe > 1.6
    ? '<span class="warn small">Tip: Consider Wide spacing</span>'
    : '';
  const rows = [
    [
      'AoE Exposure',
      `${b.avg_allies_hit_per_enemy_aoe.toFixed(2)} allies/AoE`,
      `${r.avg_allies_hit_per_enemy_aoe.toFixed(2)} allies/AoE`,
    ],
    [
      'Ult Execution',
      `${b.ult_combos_landed} combos · ${b.ult_overlaps} overlaps · ${b.deaths_holding_r} died w/ R`,
      `${r.ult_combos_landed} combos · ${r.ult_overlaps} overlaps · ${r.deaths_holding_r} died w/ R`,
    ],
    [
      'Carry Safety',
      `${b.peel_saves} peel saves · ${b.carry_pressure_s.toFixed(1)}s Carry pressure`,
      `${r.peel_saves} peel saves · ${r.carry_pressure_s.toFixed(1)}s Carry pressure`,
    ],
    [
      'Focus Convergence',
      `${Math.round(b.focus_convergence_pct * 100)}%`,
      `${Math.round(r.focus_convergence_pct * 100)}%`,
    ],
  ];
  return card(
    'Teamfight Diagnostics',
    `<span class="blue">${esc(teams[0]?.tag ?? 'Blue')}</span> vs <span class="red">${esc(teams[1]?.tag ?? 'Red')}</span>${aoeTip ? ` · ${aoeTip}` : ''}`,
    `<div class="scroll"><table><thead><tr><th>Metric</th><th class="blue">${esc(teams[0]?.tag ?? 'Blue')}</th><th class="red">${esc(teams[1]?.tag ?? 'Red')}</th></tr></thead><tbody>${rows.map(([m, bv, rv]) => `<tr><td><b>${m}</b></td><td class="small">${bv}</td><td class="small">${rv}</td></tr>`).join('')}</tbody></table></div>`,
    'mt',
  );
};

function renderPost(app) {
  const W = state.W, s = W.series[md.sid], sum = md.sum, teams = [team(W, md.blue), team(W, md.red)];
  const win = teams[sum.winner], mvp = sum.players.find(p => p.pid === sum.mvp);
  const done = !!s.winner;
  app.innerHTML = `<div class="post pad">
    <header class="post-head"><div class="row" style="gap:10px;align-items:center"><span class="caps">${seriesHeader(W, s).replace(/Game \d+/, `Game ${s.games.length}`)}</span>${arenaPill(md.arena)}</div><h1 class="disp xxl">${esc(win.name)} win ${sum.score[sum.winner]}–${sum.score[1 - sum.winner]}</h1><span class="dim">${fmt(sum.duration)} · ${howEnded(sum)} · series ${s.wins[md.blue]} – ${s.wins[md.red]}${sum.viewers ? ` · <b>${fmtViewers(sum.viewers)}</b> viewers` : ''}</span></header>
    <div class="g3 post-top">
      <section class="card potg"><div class="ch"><h3>Player of the game</h3></div><div class="pad-s row">${champSprite(mvp.champ, 72)}<div><h2 class="disp xl">${esc(mvp.name)}</h2><span class="dim">${esc(CHAMPS[mvp.champ].name)} · rating <b>${mvp.rating}</b></span><p class="small">${potgReason(mvp)}</p></div></div></section>
      <section class="card"><div class="ch"><h3>Team comparison</h3><span class="meta"><span class="blue">${esc(teams[0].tag)}</span> v <span class="red">${esc(teams[1].tag)}</span></span></div><div class="pad-s">${compareBars(sum)}</div></section>
      <section class="card"><div class="ch"><h3>Score lead</h3></div><div class="pad-s">${scoreGraph(sum.timeline)}</div></section></div>
    ${postPassive(team(W, md.userSide ? md.red : md.blue))}
    ${postStrategy(sum, teams)}
    ${diagnosticsCard(sum, teams, md.userSide)}
    ${md.load[0].length + md.load[1].length ? `<div class="post-cards small">${[md.userSide, 1 - md.userSide].map(side => { const fired = sum.events.filter(e => e.type === 'card' && e.side === side); const shown = side === md.userSide ? md.load[side] : md.load[side].filter(c => fired.some(e => e.id === c.id && e.pid === c.pid)); return `<span class="caps ${side ? 'red' : 'blue'}">${side === md.userSide ? 'Your cards' : 'Revealed'}</span>${shown.map(c => { const f = fired.find(e => e.id === c.id && e.pid === c.pid); return `<span class="pill ${f ? 'hi' : ''}">${esc(cardView(c).name)} · ${f ? `fired ${fmt(f.t)}` : sum.events.some(e => e.type === 'card_fail' && e.side === side && e.id === c.id && e.pid === c.pid) ? 'failed' : 'not fired'}</span>`; }).join('') || '<span class="dim">none</span>'}`; }).join('')}</div>` : ''}
    <div class="g2 mt">${[0, 1].map(side => `<section class="card"><div class="ch"><h3 class="${side ? 'red' : 'blue'}">${esc(teams[side].name)}</h3><span class="meta">${sum.score[side]} points · ${sum.kills[side]} kills · ${sum.caps[side]} captures${milestoneText(sum, side)}</span></div><div class="scroll">${statTable(sum, side)}</div></section>`).join('')}</div>
    <div class="post-foot"><a class="btn btn-secondary" href="#/report/${md.gid}">Match report</a>${done ? `<b>${esc(team(W, s.winner).name)} take the series ${s.wins[s.winner]}–${s.wins[s.winner === s.a ? s.b : s.a]}.</b><button class="btn btn-primary btn-lg" id="done">Finish ▸</button>` : '<button class="btn btn-primary btn-lg" id="next">Next game ▸</button>'}</div></div>`;
  $('#done', app)?.addEventListener('click', () => { md = null; go('#/home'); });
  $('#next', app)?.addEventListener('click', () => { newGame(W, s); renderReveal(app); });
}

// ================= Match report (15) =================
export function report(app, gid, startT = null) {
  const W = state.W, r = W.reports[gid], g = W.games.find(x => x.id === +gid);
  const top = `<header class="top"><a class="wm" href="#/home">LANE<i>/</i>BOUND</a><span class="crumb"><a href="#/stats/games">Stats › Games</a> › <b>Match report</b></span><span class="sp"></span><button class="btn btn-ghost" onclick="history.back()">◂ Back</button></header>`;
  if (!r) { app.innerHTML = `${top}<main class="view pad">${empty('Detailed report not kept', g ? `${esc(team(W, g.winner)?.name)} won ${g.score[0]}–${g.score[1]} in ${fmt(g.dur)}. Full reports are kept for your games and finals (the latest 40).` : 'This game is no longer in the records.', '<a class="btn btn-secondary" href="#/stats/games">All games</a>')}</main>`; return; }
  const s = W.series[g?.sid], teams = [team(W, r.blue), team(W, r.red)], names = teams.map(t => t?.name ?? '?');
  const others = s ? s.games.filter(id => W.reports[id]) : [+gid];
  const hl = highlights(r, +gid, teams.map((t, i) => t?.tag ?? sideName(i))).slice(0, 6);
  const replay = !!r.config;
  let t = startT ?? 0;
  app.innerHTML = `${top}<main class="view pad report">
    <div class="row between"><div><span class="caps">${esc(W.comps[r.comp]?.name ?? '')} ${s ? `· ${esc(s.label)}` : ''}</span><h1 class="disp xxl"><span class="blue">${esc(names[0])}</span> ${r.score[0]} – ${r.score[1]} <span class="red">${esc(names[1])}</span></h1><span class="dim">${esc(names[r.winner])} win · ${fmt(r.duration)} · ${howEnded(r)}${r.fast ? ' · statistical sim (no replay)' : ''}</span>${gameSummary(W, +gid) ? `<p class="small aw-recap">${esc(gameSummary(W, +gid))}</p>` : ''}</div>
      <nav class="seg">${others.map((id, i) => `<a href="#/report/${id}"><span class="${id === +gid ? 'on' : ''}">Game ${s ? s.games.indexOf(id) + 1 : i + 1}</span></a>`).join('')}</nav></div>
    <div class="r-body mt">
      <section class="card r-watch">${replay ? `<div id="rstage"></div><div class="row pad-s"><button class="btn btn-ghost" id="play">▶ Play</button><span class="seg">${[[1, '1×'], [2, '2×'], [4, '4×']].map(([v, l]) => `<span role="button" tabindex="0" data-rspeed="${v}" class="${replaySpeed === v ? 'on' : ''}" aria-label="Replay speed ${l}">${l}</span>`).join('')}</span><input type="range" id="scrub" min="0" max="${Math.ceil(r.duration)}" step="1" value="${t}" aria-label="Game time"><b class="num" id="tm">${fmt(t)}</b></div>
        ${hl.length ? `<div class="chips">${hl.map(h => `<button class="chip" data-seek="${Math.max(0, Math.round(h.t) - 5)}" title="${esc(h.text)}">${fmt(h.t)} ${esc(h.text)}</button>`).join('')}</div>` : ''}` : `<div class="pad-s">${empty('No replay', 'Games played on the statistical engine record results only.')}</div>`}
        <div class="pad-s" id="rgold">${scoreGraph(r.timeline, 340, 70, replay ? t : null)}</div></section>
      <div class="stack r-side">${[0, 1].map(side => card(`<span class="${side ? 'red' : 'blue'}">${esc(names[side])}</span>`, `${r.split[side].kills} kill + ${r.split[side].obj} objective points · ${r.caps[side]} caps · ban ${(r.bans?.[side] ?? []).map(id => CHAMPS[id]?.name).join(', ') || '–'}`, statTable(r, side, true))).join('')}
        ${r.config ? card('Game plans', '', `<div class="pad-s small">${[0, 1].map(side => `<div><b class="${side ? 'red' : 'blue'}">${esc(teams[side]?.tag ?? '')}</b> ${esc(planText(r.config[side ? 'red' : 'blue'].tactics))}</div>`).join('')}</div>`) : ''}
        ${diagnosticsCard(r, teams, r.blue === W.userTeamId ? 0 : r.red === W.userTeamId ? 1 : null)}
        ${card('Key events', '', `<div class="feed pad-s r-feed">${(r.events ?? []).map(e => feedLine(r.players, names, e, replay)).join('') || '<span class="dim">No events recorded</span>'}</div>`)}</div></div></main>`;
  if (!replay) return;
  let playing = false, sec = -1;
  const ctl = mountMatch($('#rstage', app), r.config, {
    names, tags: teams.map(x => x?.tag), paused: true, startT: t, scale: 0.6,
    onTick: x => { t = x; if (Math.floor(x) === sec) return; sec = Math.floor(x); $('#scrub', app).value = Math.floor(t); $('#tm', app).textContent = fmt(t); $('#rgold', app).innerHTML = scoreGraph(r.timeline, 340, 70, t); },
    onEnd: () => setPlaying(false),
  });
  const setPlaying = v => { playing = v; ctl.setSpeed(v ? replaySpeed : 0); $('#play', app).textContent = v ? '❚❚ Pause' : '▶ Play'; };
  $('#play', app).onclick = () => { if (!playing && t >= ctl.maxT - 0.1) ctl.seek(0); setPlaying(!playing); };
  on(app, '[data-rspeed]', 'click', b => {
    replaySpeed = +b.dataset.rspeed;
    app.querySelectorAll('[data-rspeed]').forEach(x => x.classList.toggle('on', x === b));
    if (playing) ctl.setSpeed(replaySpeed);
    else { if (t >= ctl.maxT - 0.1) ctl.seek(0); setPlaying(true); }
  });
  $('#scrub', app).oninput = e => ctl.seek(+e.target.value);
  on(app, '[data-seek]', 'click', b => { ctl.seek(+b.dataset.seek); setPlaying(true); });
  $('.r-feed', app).addEventListener('click', e => { const row = e.target.closest('[data-jump]'); if (row) { ctl.seek(Math.max(0, +row.dataset.jump - 4)); setPlaying(true); } });
  if (startT != null) setPlaying(true);
}
// Replays (Stats › Replays): every kept match report, newest first, with its best moments.
export function replays(el) {
  const W = state.W;
  const ids = Object.keys(W.reports).map(Number).sort((a, b) => b - a);
  el.innerHTML = `<div class="pad">${ids.length ? `<section class="card"><div class="ch"><h3>Replays</h3><span class="meta">${ids.length} kept · your games and finals</span></div><div class="scroll"><table><thead><tr><th>Competition</th><th>Game</th><th>Score</th><th>Highlights</th><th></th></tr></thead><tbody>${ids.map(id => {
    const r = W.reports[id], tb = team(W, r.blue), tr = team(W, r.red), hl = highlights(r, id);
    return `<tr><td>${esc(W.comps[r.comp]?.name ?? '')}</td><td><span class="blue">${esc(tb?.tag ?? '')}</span> v <span class="red">${esc(tr?.tag ?? '')}</span></td><td class="num">${r.score[0]}–${r.score[1]}</td><td class="small">${hl.slice(0, 2).map(h => `<a href="#/report/${id}/${Math.max(0, Math.round(h.t) - 5)}">${esc(h.text)}</a>`).join(' · ') || '<span class="dim">–</span>'}</td><td>${r.config ? `<a class="btn btn-secondary" href="#/report/${id}">▶ Watch</a>` : `<a class="btn btn-ghost" href="#/report/${id}">Report</a>`}</td></tr>`;
  }).join('')}</tbody></table></div></section>` : empty('No replays yet', 'Reports of your games and finals are kept here (the latest 40).')}</div>`;
}
