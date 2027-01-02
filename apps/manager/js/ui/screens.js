// Club-side screens: Home (03), Squad (02/18/18b), Training (08), Tactics (09), Transfers (10/10b), Club (11), player and team pages.
import { ROLES, roleLabel, ROLE_WEIGHTS, CHAMPS, CHAMP_IDS, ATTRS, ATTR_LABEL, ATTR_SHORT, REGIONS, PLAN_PRESETS, clonePlan, isV2 } from '../data.js';
import {
  DOCTRINES, DOCTRINE_IDS, ROLE_DUTIES, RULE_TEMPLATES, compFit, doctrineOfPlan,
  SPACING_OPTIONS, POSTURE_OPTIONS, PATIENCE_OPTIONS, PEEL_OPTIONS, CONVERGENCE_OPTIONS,
  SLOT_POSITION_OPTIONS, SLOT_TARGET_OPTIONS, SLOT_ULT_OPTIONS, resolvePlanBlueprint,
} from '../strategy.js';
import {
  userTeam, team, teamPlayers, academyPlayers, allPlayers, overall, strength, payroll, wageCap, capRoom, valueOf, wageFor, MASTERY, potentialStars, fmtDate, weekday, dayOfDate, nationalityOf,
  nextUserSeries, involvesUser, userLeague, sortedTable, currentSplit, autoStarters, setStarter, promote, demote, transferList, releaseCompensation, releasePlayer,
  setProtected, protectedIdsOf, PROTECTED_LIMIT,
  termsLikelihood, playerAsk, playerInterest, renew, SCOUT_COST, scout, knowledge, askingPrice, clubResponse, offerTerms, toggleShortlist, acceptOffer, rejectOffer, acceptSponsor,
  staffMarket, employedCoaches, hireStaff, poachCoach, poachWillingness, renewCoach, fireStaff, buyoutOf, upgradeFacility, FACILITIES, STAFF_ROLES, COACH_ATTRS, COACH_ATTR_LABEL, COACH_TRAITS, COACH_ROLE_WEIGHTS, coachAttr, roleRating, ensureCoach, DRILLS, SESSION_LABEL, trainingPlan, setSession, setFocus, focusSpent, FOCUS_POINTS,
  conditionForecast, squadWorkloadSummary, projectedSharpness, FIRST_TEAM_MAX, ACADEMY_MAX, ledger, tierName, coachRating, REGION_INFO, ordinal, scoutDays, comfortPool, metaFit, metaValue, initManager, confLabel, requestBudget, takeJob, setUserTeam, scrimPartners, staffLines, bonusPct, styleLine, sharpLine, coachFit, headOf, PERSONAS, PROMISES, STATUS_LABEL, statusOf, personaKnown, personalityProfile, ensurePeople, pairChem, teamChem,
  hasOfficialMatchOn, availableScrimSlots, bookScrim, cancelScrim, upcomingScrims, scrimAnalytics, SCRIM_MAX_PER_WEEK, SCRIM_COND_PER_GAME, compPrize,
  getAutoScrimConfig, setAutoScrimConfig, autoBookUserScrims,
  financeSummary, capStatus, CAP_SANCTIONS, shiftBudget, transferRoom, effectiveWageBudget, takeLoan, repayLoan, maxLoanAmount, executeForcedSale, LOAN_APR, LOAN_WEEKS,
  moraleFormNudge, moraleLabel, moraleColor, moraleRules,
  transferWindow, marketValue, counterIncomingOffer, loanTargets, loanOutPlayer, recallLoan, loanedOutPlayers, loanRecallInfo, canPreContract, offerPreContract, interestedClubs, isRivalry, dynamicsData,
  DEV_PROGRAMS, DEV_PROGRAM_IDS, MENTOR_TRACKS, MENTOR_TRACK_IDS, DEV_LAB_MAX_AGE, DEV_LAB_MAX_ACTIVE, activeLabPlayers, eligibleLabPlayers, eligibleMentees, eligibleMentors, mentorTeachableChamps, mentorshipPreview, enrollMentorship, enrollDevLab, cancelDevLab,
  openSponsorEvents, answerSponsorEvent,
  SENTIMENT_NEUTRAL, sentimentLabel, sentimentColor, sentimentRevMult, fmtViewers,
  agentOf, agentRel, agentLabel, agentClosed, agentLikelihoodBonus, agentFeeFactor, canAgentMediate, agentMediate,
  recruitmentRecommendations, recruitmentOf, saveBrief, deleteBrief, setAutoScout, MAX_BRIEFS, MAX_AUTO_SCOUTS,
  ensureClubHistory, clubLegends, clubRecords, retireJersey, LEGEND_MIN_GAMES,
  healthBadge, activeHealthIssues, squadRiskSummary,
  SOLOQ_POLICIES, SOLOQ_LIMITS, ensureSoloQ, setSoloqPolicy, applyTeamSoloqPreset, getSoloqPlan, setSoloqPlan, soloqLeaderboard, soloqPlayerEntry, soloqRecentMatches, soloqPlayerHistory, pocketPicksOf,
  iso3Of,
} from '../career.js';
import { ceiling, absDay } from '../mastery.js';
import { titlesOf, playerPrizeMoney } from '../records.js';
import { shrinkRating } from '../engine-math.ts';
import { state, go, sponsorOfferReviewTarget } from './state.js';
import { playerCards, cardView, sigLevel, GLOSSARY } from '../cards.js';
import { cardMini, cardHTML, roleKw, roleTip } from './cards.js';
import { renderTacticsBoard } from './tactics_board.js';
import { esc, $, on, money, pct, num, crest, sprite, rankCrest, flagIcon, bar, potGrade, condColor, ratingColor, spark, wl, seg, select, empty, card, table, wireTables, toast, modal, ROLE_SHORT, newsMeta, fmtNewsBody, kw } from './dom.js';

const rr = () => state.rerender();
// Champion portrait: the Watch app's painted 64 px art (apps/watch/public).
export const champSprite = (id, size = 32) => `<span class="sprite" style="width:${size}px;height:${size}px" title="${esc(CHAMPS[id]?.name)}"><img src="/champions/portraits/painted/${id}/${id}-64.png" alt="" width="${size}" height="${size}"></span>`;
export const pLink = p => `<a href="#/player/${p.id}">${esc(p.name)}</a>`;
export const cLink = c => (c ? `<a href="#/coach/${c.id}">${esc(c.name)}</a>` : '<span class="dim">—</span>');
export const tLink = t => (t ? `<a class="tm" href="#/team/${t.id}">${crest(t, 18)} ${esc(t.name)}</a>` : '<span class="dim">Free agent</span>');
const coachValCls = v => (v >= 17 ? 'pp-val-elite' : v >= 14 ? 'pp-val-high' : v >= 10 ? 'pp-val-mid' : v >= 7 ? 'pp-val-low' : 'pp-val-poor');
const COACH_ATTR_SHORT = { tactics: 'TAC', drafting: 'DRF', management: 'MGT', development: 'DEV', analytics: 'ANL', discipline: 'DSC' };
const COACH_ROLE_KEYS = {
  head: ['tactics', 'management', 'drafting'],
  strategy: ['drafting', 'tactics', 'analytics'],
  development: ['development', 'discipline', 'management'],
  analyst: ['analytics', 'drafting', 'tactics'],
  performance: ['discipline', 'management', 'development'],
};
const COACH_MENTAL_LABEL = { motivator: 'Motivator', disciplinarian: 'Disciplinarian', players: "Players' coach" };
const recent = (W, tid, n = 5) => W.games.filter(g => g.blue === tid || g.red === tid).slice(-n).map(g => g.winner === tid);
export function winChance(W, a, b) { const d = strength(W, a) - strength(W, b); return 1 / (1 + Math.exp(-(d * 0.05 + d ** 3 * 0.00044))); }
const seasonAgg = (W, t) => { const a = { gp: 0, fb: 0, mins: 0, score: 0, sa: 0 }; for (const [k, s] of Object.entries(t.season)) if (k.startsWith(String(W.year))) { a.gp += s.gp; a.fb += s.fb; a.mins += s.mins; a.score += s.score; a.sa += s.scoreAgainst; } return a; };
const compare = (label, a, b, fmt) => { const tot = Math.abs(a) + Math.abs(b) || 1; return `<div class="cmp"><span class="caps cmp-lbl">${label}</span><div class="cmp-row"><b class="num cmp-val cmp-a">${fmt(a)}</b><span class="cmpbar"><i class="bl" style="flex:${Math.max(0.05, Math.abs(a) / tot)}"></i><i class="rd" style="flex:${Math.max(0.05, Math.abs(b) / tot)}"></i></span><b class="num cmp-val cmp-b">${fmt(b)}</b></div></div>`; };

// ================= Home (03) =================
export function home(el) {
  const W = state.W, u = userTeam(W), s = nextUserSeries(W);
  const opp = s && team(W, s.a === u.id ? s.b : s.a);
  let hero;
  if (s) {
    const blue = (s.games.length % 2 === 0 ? s.a : s.b) === u.id, wc = winChance(W, u, opp), au = seasonAgg(W, u), ao = seasonAgg(W, opp);
    hero = `<div class="home-hero-wrap"><section class="hero"><div class="hero-side left">${crest(u, 54)}<div class="hero-side-info"><h2 class="disp xxl">${esc(u.name)}</h2><div>${wl(recent(W, u.id))}</div></div></div>
      <div class="hero-mid"><span class="caps">${fmtDate(W.year, s.day, { weekday: 'long', day: 'numeric', month: 'short' })} · Best of ${s.bestOf} · ${blue ? 'Blue' : 'Red'} side</span><div class="disp vs">VS</div>
        <div class="wc"><i class="bl" style="flex:${wc}"></i><i class="rd" style="flex:${1 - wc}"></i></div><div class="row between small hero-wc-row"><span><b>${pct(wc)}</b> win chance</span><b>${pct(1 - wc)}</b></div>
        <span class="dim small">${esc(W.comps[s.comp].name)} · ${esc(s.label)}</span></div>
      <div class="hero-side right"><div class="hero-side-info"><h2 class="disp xxl">${esc(opp.name)}</h2><div>${wl(recent(W, opp.id))}</div></div>${crest(opp, 54)}</div></section>
      <div class="hero-stats">${compare('Score diff per game', au.gp ? (au.score - au.sa) / au.gp : 0, ao.gp ? (ao.score - ao.sa) / ao.gp : 0, v => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`)}
        ${compare('First blood rate', au.gp ? au.fb / au.gp : 0, ao.gp ? ao.fb / ao.gp : 0, v => pct(v))}
        ${compare('Avg. game length', au.gp ? au.mins / au.gp : 0, ao.gp ? ao.mins / ao.gp : 0, v => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`)}</div></div>`;
  } else hero = `<div class="home-hero-wrap"><section class="hero empty-hero">${empty('No fixture scheduled', 'Your next match appears here once the schedule reaches it. Use Continue to move through the off-season.')}</section></div>`;

  // Needs your call
  const calls = [];
  if (W.board && W.board.conf < 40) calls.push([`The board is ${confLabel(W.board.conf).toLowerCase()}`, `Confidence ${Math.round(W.board.conf)}. Under 15 at a split's end means dismissal.`, 'Board', '#/club/board']);
  for (const o of (W.manager?.offers ?? []).filter(o => o.kind === 'approach')) calls.push([`${esc(team(W, o.teamId).name)} want you as manager`, `Reputation ${team(W, o.teamId).rep}`, 'Review', '#/club/board']);
  for (const o of W.offers.filter(o => o.status === 'open')) {
    const days = o.expires - W.day;
    if (o.kind === 'sponsor') {
      const target = sponsorOfferReviewTarget(W, o.id);
      calls.push([`Sponsor offer: ${esc(o.name)}`, `${money(o.weekly)} a week · <span class="warn">${days} days</span>`, 'Review', target.href, target.targetId == null ? '' : ` data-inbox-target="${esc(target.targetId)}"`]);
    } else calls.push([`${esc(team(W, o.from).name)} bid for ${esc(W.players[o.pid].name)}`, `${money(o.fee)} · <span class="warn">${days} days</span>`, 'Review', '#/transfers/offers']);
  }
  for (const p of allPlayers(W, u).filter(p => p.contractEnd <= W.year)) calls.push([`${esc(p.name)}'s contract ends this year`, `Asking ${money(playerAsk(p, u))} a year`, 'Negotiate', `#/squad/contracts/${p.id}`]);
  for (const p of u.starters.map(id => W.players[id]).filter(p => p.condition < 60)) calls.push([`${esc(p.name)} is fatigued`, `Condition ${Math.round(p.condition)}%. Lighter training or a rest day helps.`, 'Training', '#/training']);
  const capSt = capStatus(W, u);
  if (capSt.breached) calls.push(['League wage cap breach', `Payroll ${money(capSt.pay)} vs ${money(capSt.cap)} cap (${money(capSt.over)} over). ${capSt.embargo ? 'Transfer/renewal embargo active. ' : ''}${capSt.stage >= 2 ? 'Forced sales and league win deduction applied.' : `Forced sales + win deduction in ${capSt.weeksLeft} week${capSt.weeksLeft === 1 ? '' : 's'}.`}`, 'Finance', '#/club/finance']);
  else if (payroll(W, u) > effectiveWageBudget(u)) calls.push(['Over the wage budget', `Payroll ${money(payroll(W, u))} of ${money(effectiveWageBudget(u))} (league cap ${money(wageCap(u))}). Signings are blocked.`, 'Contracts', '#/squad/contracts']);
  if (u.cash < 0) calls.push(['Cash is negative', `${money(u.cash)}. Sell or release players.`, 'Club', '#/club']);
  const callsHtml = calls.length ? calls.slice(0, 5).map(([t, d, b, href, attrs = '']) => `<div class="call"><div><b>${t}</b><div class="dim small">${d}</div></div><a class="btn btn-secondary" href="${href}"${attrs}>${b}</a></div>`).join('') : `<div class="pad-s">${empty('All clear', 'Nothing needs a decision right now.')}</div>`;

  // This week
  const plan = trainingPlan(u);
  const week = Array.from({ length: 5 }, (_, i) => {
    const d = W.day + i, dow = weekday(W.year, d);
    const ser = (W.fixtures[d] ?? []).map(id => W.series[id]).find(x => involvesUser(W, x));
    const label = ser ? `vs ${esc(team(W, ser.a === u.id ? ser.b : ser.a).tag)}` : dow === 0 || dow === 6 ? 'Rest' : `${DRILLS[plan[(dow - 1) * 2]].name}`;
    return `<div class="day ${i === 0 ? 'on' : ''}"><span class="dim small">${fmtDate(W.year, d, { weekday: 'short' })}</span><b class="${ser ? 'gold' : ''}">${label}</b></div>`;
  }).join('');

  const lg = userLeague(W), rows = lg ? sortedTable(lg.table) : [];
  el.innerHTML = `<div class="home-dash">${hero}
    <div class="g3 home-cards">
      <section class="card home-card"><div class="ch"><h3>Needs your call</h3><span class="meta">${calls.length} open</span></div><div class="calls home-scroll">${callsHtml}</div>
        <div class="ch mt-auto"><h3>This week</h3><span class="meta">Rest restores condition</span></div><div class="week">${week}</div></section>
      <section class="card home-card"><div class="ch"><h3>Squad readiness</h3><span class="meta">${s ? `${fmtDate(W.year, s.day, { weekday: 'short' })} lineup` : 'Starting five'}</span></div><div class="home-scroll"><table class="home-tbl"><thead><tr><th>Role</th><th>Player</th><th>Condition</th><th>Form</th></tr></thead><tbody>${u.starters.map((id, i) => { const p = W.players[id]; return `<tr><td class="dim">${roleKw(ROLES[i])}</td><td><span class="tm">${sprite(p.id, u.color, 26)} ${pLink(p)}</span></td><td><span class="tm">${bar(p.condition, condColor(p.condition), '70px')} <span class="num">${Math.round(p.condition)}</span></span></td><td><span class="tm">${spark(p.form)} <span class="num">${p.form.length ? p.form.at(-1).toFixed(1) : ''}</span></span></td></tr>`; }).join('')}</tbody></table></div></section>
      <section class="card home-card"><div class="ch"><h3>${esc(lg?.name ?? 'League')}</h3><span class="meta">${isV2(W) ? (u.tier === 0 ? 'Top 8 to playoffs' : 'Top 8 to playoffs · champion promoted') : u.tier === 0 ? 'Top 6 to playoffs' : 'Top 2 promotion'}</span></div><div class="home-scroll">${rows.length ? `<table class="home-tbl home-tbl-tight"><thead><tr><th>#</th><th>Team</th><th class="n">W-L</th><th class="n">Diff</th></tr></thead><tbody>${rows.map((r, i) => `<tr class="${r.id === u.id ? 'me' : ''} ${(isV2(W) ? i === 7 : u.tier === 0 && i === 5) ? 'cut' : ''}"><td>${i + 1}</td><td>${tLink(team(W, r.id))}</td><td class="n">${r.w}-${r.l}</td><td class="n">${r.k - r.d >= 0 ? '+' : ''}${r.k - r.d}</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No table yet')}</div>`}</div></section>
    </div>${newsFeed(W, u)}</div>`;
  on(el, '[data-inbox-target]', 'click', (a, e) => {
    e.preventDefault();
    state.inboxTarget = +a.dataset.inboxTarget;
    go('#/inbox');
  });
  on(el, '[data-nscope]', 'click', b => { homeNewsScope = b.dataset.nscope; rr(); });
  on(el, '[data-nopen]', 'click', (b, e) => { if (e.target.closest('a')) return; openHomeStory(W, u, +b.dataset.nopen); });
}

let homeNewsScope = 'all';
function newsFeed(W, u) {
  const all = W.news ?? [];
  const leagueIds = new Set(u ? W.teams.filter(t => t.region === u.region && t.tier === u.tier).map(t => t.id) : []);
  const filtered = homeNewsScope === 'club'
    ? all.filter(n => u && (n.clubs ?? []).includes(u.id))
    : homeNewsScope === 'league'
      ? all.filter(n => (n.clubs ?? []).some(id => leagueIds.has(id)) || n.type === 'patch' || n.type === 'intl')
      : all;
  const scopePills = [['all', 'All'], ['club', 'My Club'], ['league', 'My League']]
    .map(([k, l]) => `<button class="chip ${homeNewsScope === k ? 'on' : ''}" data-nscope="${k}">${l}</button>`).join('');
  if (!filtered.length) {
    return `<section class="card hd-card"><div class="ch"><h3>Headlines</h3><div class="row"><div class="hd-scopes">${scopePills}</div><a class="btn btn-ghost btn-xs" href="#/inbox">Inbox ▸</a></div></div><div class="pad-s">${empty('No stories here yet', homeNewsScope === 'all' ? 'Stories from around the leagues appear here each week.' : 'Switch to All to see stories from around the world.')}</div></section>`;
  }
  const lead = filtered[0];
  const wire = filtered.slice(1, 6);
  const lm = newsMeta(lead.type, lead.tone);
  const leadMine = u && (lead.clubs ?? []).includes(u.id);
  const leadClubs = (lead.clubs ?? []).map(id => team(W, id)).filter(Boolean);
  const leadPlayer = (lead.players ?? []).map(id => W.players[id]).find(Boolean);
  const leadVisual = leadPlayer
    ? sprite(leadPlayer.id, team(W, leadPlayer.teamId)?.color ?? '#556', 44)
    : leadClubs.length ? `<div class="hd-crests">${leadClubs.slice(0, 2).map(t => crest(t, 32)).join('')}</div>` : '';
  const excerpt = (lead.body ?? '').split('\n').filter(Boolean).slice(0, 2).join(' ');
  return `<section class="card hd-card">
    <div class="ch"><h3>Headlines</h3><div class="row"><div class="hd-scopes">${scopePills}</div><a class="btn btn-ghost btn-xs" href="#/inbox">Inbox ▸</a></div></div>
    <div class="hd-grid">
      <article class="hd-lead ${leadMine ? 'mine' : ''}" data-nopen="${lead.id}">
        <div class="row between">
          <div class="row"><span class="hd-kicker ${lm.cls}">${lm.label}</span>${leadMine ? '<span class="hd-you">YOUR CLUB</span>' : ''}</div>
          <span class="dim small">${fmtDate(lead.year, lead.day, { day: 'numeric', month: 'short' })}</span>
        </div>
        <div class="hd-lead-main">
          ${leadVisual}
          <div class="hd-lead-copy">
            <h4 class="disp lg">${esc(lead.headline)}</h4>
            <p class="dim small hd-excerpt">${esc(excerpt)}</p>
          </div>
        </div>
        <div class="row between hd-lead-foot">
          <div class="row wrap small">${leadClubs.map(t => tLink(t)).join('')}${leadPlayer ? pLink(leadPlayer) : ''}</div>
          <span class="small hd-cta">Read story ▸</span>
        </div>
      </article>
      <div class="hd-wire">
        ${wire.length ? wire.map(n => {
          const nm = newsMeta(n.type, n.tone), mine = u && (n.clubs ?? []).includes(u.id);
          return `<button type="button" class="hd-row ${mine ? 'mine' : ''}" data-nopen="${n.id}">
            <span class="hd-kicker ${nm.cls}">${nm.label}</span>
            <span class="hd-row-title">${esc(n.headline)}</span>
            ${mine ? '<span class="hd-dot" title="Your club"></span>' : ''}
            <span class="dim small hd-row-date">${fmtDate(n.year, n.day, { day: 'numeric', month: 'short' })}</span>
          </button>`;
        }).join('') : `<div class="pad-s dim small">More headlines will appear as the week progresses.</div>`}
      </div>
    </div>
  </section>`;
}

function openHomeStory(W, u, newsId) {
  const n = (W.news ?? []).find(x => x.id === newsId);
  if (!n) return;
  const msg = (W.inbox ?? []).find(m => m.data?.news === newsId && !m.archived);
  if (msg) { state.inboxTarget = msg.id; go('#/inbox'); return; }
  const nm = newsMeta(n.type, n.tone);
  const clubs = (n.clubs ?? []).map(id => team(W, id)).filter(Boolean);
  const players = (n.players ?? []).map(id => W.players[id]).filter(Boolean);
  const mine = u && (n.clubs ?? []).includes(u.id);
  modal(`<div class="ch">
      <div class="row"><span class="hd-kicker ${nm.cls}">${nm.label}</span>${mine ? '<span class="hd-you">YOUR CLUB</span>' : ''}</div>
      <span class="meta">${fmtDate(n.year, n.day)} ${n.year}</span>
    </div>
    <div class="mbody inb-article">
      <div class="inb-mast inb-mast-${nm.cls}">
        <div class="inb-mast-copy"><h2 class="disp xl">${esc(n.headline)}</h2></div>
        ${(clubs.length || players.length) ? `<div class="inb-mast-vis">
          ${players.slice(0, 1).map(p => sprite(p.id, team(W, p.teamId)?.color ?? '#556', 44)).join('')}
          ${clubs.slice(0, 2).map(t => crest(t, 34)).join('')}
        </div>` : ''}
      </div>
      <div class="inb-body">${fmtNewsBody(n.body)}</div>
      ${(clubs.length || players.length) ? `<div class="inb-entities">
        ${clubs.map(t => `<a class="inb-ent" href="#/team/${t.id}" data-close>${crest(t, 24)}<div><b>${esc(t.name)}</b><span class="dim small">${esc(tierName(t.region, t.tier))}</span></div></a>`).join('')}
        ${players.map(p => `<a class="inb-ent" href="#/player/${p.id}" data-close>${sprite(p.id, team(W, p.teamId)?.color ?? '#556', 24)}<div><b>${esc(p.name)}</b><span class="dim small">${roleLabel(p.role)} · OVR ${overall(p)}</span></div></a>`).join('')}
      </div>` : ''}
    </div>
    <div class="mfoot">
      ${nm.href && nm.href !== '#/inbox' ? `<a class="btn btn-secondary" href="${nm.href}" data-close>${nm.cta} ▸</a>` : ''}
      <button class="btn btn-primary" data-close>Close</button>
    </div>`, null, { wide: false });
}

// ================= Squad (02, 18, 18b) =================
export function squad(el, args, sub) {
  ({ players: squadPlayers, lineup, contracts, academy })[sub](el, args);
}
let selPlayer = null;
const capFirst = s => String(s ?? '').charAt(0).toUpperCase() + String(s ?? '').slice(1);
function loanEndText(W, p) {
  const loan = p.loan;
  if (!loan) return '';
  if (loan.academy || loan.origSquad === 'academy') return `Returns after ${capFirst(loan.untilSplit ?? loan.startSplit ?? 'spring')} split (${W.year})`;
  return `Returns end of ${loan.untilYear ?? W.year} season`;
}
function loanedOutTable(W, u, loaned = loanedOutPlayers(W, u), compact = false) {
  if (!loaned.length) return '';
  if (compact) {
    return `<table><tbody>${loaned.map(p => {
      const info = loanRecallInfo(W, p);
      const academy = !!(p.loan?.academy || p.loan?.origSquad === 'academy');
      const share = Math.round((p.loan?.wageShare ?? 0.7) * 100);
      const tip = info?.eligible ? `Recall ${p.name} back to your club.` : (info?.reason ?? 'Recall is not available yet.');
      return `<tr>
        <td>${pLink(p)} <span class="dim">${roleLabel(p.role)}${academy ? ' · Academy' : ''}</span><div class="dim small">${share}% wages covered</div></td>
        <td>${tLink(team(W, p.teamId))}<div class="dim small">${esc(loanEndText(W, p))}</div></td>
        <td><button class="btn btn-ghost btn-xs" data-recall="${p.id}" ${info?.eligible ? '' : 'disabled'} title="${esc(tip)}" aria-label="${esc(tip)}">Recall</button></td>
      </tr>`;
    }).join('')}</tbody></table>`;
  }
  return `<table><thead><tr><th>Player</th><th>Role</th><th>Destination</th><th>Wage coverage</th><th>Returns</th><th></th></tr></thead><tbody>${loaned.map(p => {
    const info = loanRecallInfo(W, p);
    const academy = !!(p.loan?.academy || p.loan?.origSquad === 'academy');
    const share = Math.round((p.loan?.wageShare ?? 0.7) * 100);
    const tip = info?.eligible ? `Recall ${p.name} back to your club.` : (info?.reason ?? 'Recall is not available yet.');
    return `<tr>
      <td>${pLink(p)} <span class="pill">${academy ? 'Academy' : 'First team'}</span></td>
      <td class="dim">${roleLabel(p.role)}</td>
      <td>${tLink(team(W, p.teamId))}</td>
      <td class="small">${share}% covered <span class="dim">(${money(p.wage)}/yr)</span></td>
      <td class="small dim">${esc(loanEndText(W, p))}</td>
      <td><button class="btn btn-ghost btn-xs" data-recall="${p.id}" ${info?.eligible ? '' : 'disabled'} title="${esc(tip)}" aria-label="${esc(tip)}">Recall</button></td>
    </tr>`;
  }).join('')}</tbody></table>`;
}
function squadPlayers(el) {
  const W = state.W, u = userTeam(W);
  const first = teamPlayers(W, u), starters = u.starters.map(id => W.players[id]), subs = first.filter(p => !u.starters.includes(p.id));
  const loaned = loanedOutPlayers(W, u);
  const loanedHtml = loanedOutTable(W, u, loaned);
  const p = W.players[selPlayer] && W.players[selPlayer].teamId === u.id ? W.players[selPlayer] : starters[2];
  const mr = moraleRules(u), head = headOf(u);
  const avgMorale = Math.round(starters.reduce((n, q) => n + (q.morale ?? 60), 0) / Math.max(1, starters.length));
  const dyn = dynamicsData(W, u);
  const pay = payroll(W, u), cap = effectiveWageBudget(u), capPct = Math.min(100, Math.round((pay / Math.max(1, cap)) * 100));
  const expiring = first.filter(q => q.contractEnd <= W.year).length;
  const healthCount = activeHealthIssues(W, u).length;
  const yearAvgRating = q => {
    let gp = 0, rSum = 0;
    for (const [key, a] of Object.entries(q.stats ?? {})) {
      if (!a || !(a.gp > 0)) continue;
      if (describePlayerComp(W, key).year === W.year) { gp += a.gp; rSum += a.rating ?? 0; }
    }
    return gp > 0 ? { avg: rSum / gp, gp } : null;
  };
  const row = (q, role) => {
    const m = Math.round(q.morale ?? 60), d = q.moraleDelta ?? 0, fn = moraleFormNudge(m) * 100;
    const dCls = d > 0 ? 'good' : d < 0 ? 'bad' : 'dim';
    const why = q.moraleWhy ?? 'Steady';
    const mTip = `${moraleLabel(m)} (${m}) · ${d > 0 ? '+' : ''}${d.toFixed(1)} last wk · Form ${fn >= 0 ? '+' : ''}${fn.toFixed(1)}% · ${why}`;
    const hb = healthBadge(q);
    const yr = yearAvgRating(q);
    return `<tr class="link ${q === p ? 'me' : ''}" data-sel="${q.id}">
      <td class="dim">${role}</td>
      <td><span class="tm">${sprite(q.id, u.color, 24)} ${flagIcon(nationalityOf(q), 18)} <b>${esc(q.name)}</b>${hb ? ` <span class="tag ${hb.unavailable ? 'bad' : 'warn'}" title="${esc(hb.note)}">${esc(hb.text)}</span>` : ''}</span></td>
      <td class="n">${q.age}</td>
      <td class="n"><b>${overall(q)}</b></td>
      <td class="n">${potGrade(q)}</td>
      <td><span class="tm">${bar(q.condition, condColor(q.condition), '54px')} <span class="num">${Math.round(q.condition)}</span></span></td>
      <td><span class="tm">${spark(q.form)}</span></td>
      <td class="n" title="${yr ? `${yr.gp} game${yr.gp === 1 ? '' : 's'} in ${W.year}` : `No games in ${W.year}`}">${yr ? `<b class="num" style="color:${ratingColor(yr.avg)}">${yr.avg.toFixed(2)}</b>` : '<span class="dim">—</span>'}</td>
      <td title="${esc(mTip)}"><span class="tm">${bar(m, moraleColor(m), '50px')} <b class="num">${m}</b> <span class="num small ${dCls}">${d > 0 ? '+' : ''}${d.toFixed(1)}</span></span></td>
      <td class="${q.contractEnd <= W.year ? 'warn' : ''}">${q.contractEnd}</td>
      <td class="n">${money(q.wage)}</td>
    </tr>`;
  };
  el.innerHTML = `<div class="sq-dash">
    <div class="sq-kpis">
      <div class="card sq-kpi"><span class="caps">Roster &amp; cap</span><div class="row between"><b class="num lg">${first.length}/${FIRST_TEAM_MAX}</b><span class="num small ${pay > cap ? 'bad' : 'dim'}">${money(pay)} / ${money(cap)}</span></div>${bar(capPct, pay > cap ? 'var(--c-bad)' : capPct > 85 ? 'var(--c-warn)' : 'var(--c-blue)', '100%')}</div>
      <div class="card sq-kpi"><span class="caps">Starter morale</span><div class="row between"><b class="num lg" style="color:${moraleColor(avgMorale)}">${avgMorale}</b><span class="small dim">${moraleLabel(avgMorale)} · ${mr.lo}–${mr.hi}</span></div><span class="small dim">${head?.style?.mental ? `Coach: ${head.style.mental}` : 'Standard mental bounds'}</span></div>
      <div class="card sq-kpi"><span class="caps">Squad dynamics</span><div class="row between"><b class="num lg ${dyn.avg >= 60 ? 'good' : dyn.avg < 40 ? 'bad' : ''}">${dyn.avg}</b><span class="small dim">avg chem</span></div><span class="small dim">${dyn.leader ? `Leader: <b>${esc(dyn.leader.name)}</b>` : 'No squad leader'}</span></div>
      <div class="card sq-kpi"><span class="caps">Groups &amp; friction</span><div class="row between"><b class="num lg">${dyn.cliques.length}</b><span class="small ${dyn.tensions.length ? 'warn' : 'dim'}">${dyn.tensions.length} tension${dyn.tensions.length === 1 ? '' : 's'}</span></div><span class="small dim sq-trunc">${dyn.cliques.length ? dyn.cliques.map(c => `${esc(c.region)} (${c.names.length})`).join(', ') : 'No shared-region group'}</span></div>
      <div class="card sq-kpi"><span class="caps">Attention · Patch ${esc(W.patch?.id ?? '')}</span><div class="row between"><b class="num lg ${dyn.unhappy.length || expiring || healthCount ? 'warn' : 'good'}">${dyn.unhappy.length + expiring + healthCount}</b><span class="small dim">alerts</span></div><span class="small dim">${healthCount ? `${healthCount} health · ` : ''}${expiring} expiring · ${dyn.unhappy.length} need talk</span></div>
    </div>
    <div class="sq-grid">
      <div class="sq-left">
        <section class="card sq-roster">
          <div class="ch"><h3>Roster &amp; Morale</h3><span class="meta m-dup-meta">${first.length}/${FIRST_TEAM_MAX} · Payroll ${money(pay)} / ${money(cap)} · Starter morale <b>${avgMorale}</b> (${mr.lo}–${mr.hi})</span></div>
          <div class="m-swipe-hint">Swipe table for rating, morale &amp; actions →</div>
          <div class="sq-scroll"><table class="sq-tbl"><thead><tr><th>Role</th><th>Player</th><th class="n">Age</th><th class="n">OVR</th><th class="n">POT</th><th>Condition</th><th>Form</th><th class="n" title="Average match rating in ${W.year}">Avg Rtg</th><th>Morale / Wk</th><th>End</th><th class="n">Wage / yr</th></tr></thead>
            <tbody><tr class="group"><td colspan="11">Starting five</td></tr>${starters.map((q, i) => row(q, ROLE_SHORT[ROLES[i]])).join('')}<tr class="group"><td colspan="11">Substitutes</td></tr>${subs.map(q => row(q, ROLE_SHORT[q.role] ?? q.role)).join('') || '<tr><td colspan="11" class="dim">No substitutes. Sign players or promote from the academy.</td></tr>'}</tbody></table></div>
        </section>
        ${loaned.length ? `<section class="card sq-roster sq-loans" style="flex:0 0 auto;max-height:190px">
          <div class="ch"><h3>Loaned out</h3><span class="meta">${loaned.length} out · display only · active roster ${first.length}/${FIRST_TEAM_MAX}</span></div>
          <div class="sq-scroll">${loanedHtml}</div>
        </section>` : ''}
        <section class="card sq-dynbar">
          <div class="ch"><h3>Squad dynamics</h3><span class="meta">Avg relationship <b class="${dyn.avg >= 60 ? 'good' : dyn.avg < 40 ? 'bad' : ''}">${dyn.avg}</b></span></div>
          <div class="sq-dyn-cols">
            <div class="sq-dyn-col">
              <div class="kv small"><span>Squad leader</span><b>${dyn.leader ? `${sprite(dyn.leader.id, u.color, 18)} ${esc(dyn.leader.name)}` : 'None'}</b></div>
              <div class="kv small"><span>Groups</span><b>${dyn.cliques.length ? dyn.cliques.map(c => `${esc(c.region)} (${c.names.length})`).join(', ') : 'No shared-region group'}</b></div>
            </div>
            <div class="sq-dyn-col">
              <h4 class="caps sq-h0">Top tensions</h4>
              ${dyn.tensions.length ? `<table class="sq-tbl sq-mini"><tbody>${dyn.tensions.slice(0, 3).map(x => `<tr><td>${pLink(x.a)} &amp; ${pLink(x.b)}${x.rivalry ? ' <span class="tag bad">rivals</span>' : ''}</td><td class="n bad">${x.chem}</td></tr>`).join('')}</tbody></table>` : '<p class="dim small sq-p">No meaningful friction right now.</p>'}
            </div>
            <div class="sq-dyn-col">
              <h4 class="caps sq-h0">Needs a talk</h4>
              ${dyn.unhappy.length ? dyn.unhappy.slice(0, 3).map(q => `<p class="small sq-p"><b>${esc(q.name)}</b> expects ${STATUS_LABEL[statusOf(W, u, q)].toLowerCase()} (${q.benchWeeks} wk).</p>`).join('') : '<p class="dim small sq-p">No benched regulars are asking for time yet.</p>'}
            </div>
          </div>
        </section>
      </div>
      <div class="sq-right">${playerPanel(W, p, u)}</div>
    </div>
  </div>`;
  on(el, '[data-sel]', 'click', r => { selPlayer = r.dataset.sel; rr(); });
  on(el, '[data-recall]', 'click', b => { const r = recallLoan(W, b.dataset.recall); toast(r.msg, !r.ok); rr(); });
}
function peopleLine(W, p, u) {
  ensurePeople(W, p);
  const mine = u && p.teamId === u.id, known = personaKnown(W, p);
  const mates = mine ? u.starters.filter(id => id !== p.id && W.players[id]) : [];
  return `<h4 class="caps mt">People</h4><p>Personality <b>${known ? p.persona.map(k => PERSONAS[k].split(':')[0]).join(', ') : 'unknown'}</b>${known ? '' : ' <span class="dim small">(scout them, or 60 days at the club)</span>'}${mine ? ` · expects <b>${STATUS_LABEL[statusOf(W, u, p)]}</b> · morale <b>${Math.round(p.morale)}</b>` : ''}${p.wantsOut ? ' · <b class="bad">wants to leave</b>' : ''}</p>
    ${(p.promises ?? []).length ? `<p class="small">Promises: ${p.promises.map(x => `${PROMISES[x.kind]}${x.broken ? ' <b class="bad">(broken)</b>' : ''}`).join(' · ')}</p>` : ''}
    ${mates.length ? `<p class="small">Chemistry ${mates.map(id => { const c = pairChem(u, p.id, id); return `${esc(W.players[id].name)} <b class="${c >= 60 ? 'good' : c < 40 ? 'bad' : ''}">${Math.round(c)}</b>`; }).join(' · ')} <span class="dim">(team ${Math.round(teamChem(u))})</span></p>` : ''}`;
}
function agentLine(W, p, { mediate = false } = {}) {
  const u = userTeam(W), a = agentOf(W, p), rel = agentRel(W, u, p.agentId);
  if (!a || !p.agentId) return '';
  const closed = agentClosed(W, rel), bonus = pct(agentLikelihoodBonus(W, p, u)), discount = Math.round((1 - agentFeeFactor(W, p, u)) * 100);
  const button = mediate && !closed && canAgentMediate(W, u, p) ? ' <button class="btn btn-secondary btn-xs" id="mediate-agent">Agent mediate</button>' : '';
  return `<p class="small"><span class="caps">Agent</span> <b>${esc(a.name)}</b> <span class="dim small">rep ${a.reputation}</span> · Trust <b>${rel.trust}/100</b> <span class="${closed ? 'bad' : rel.trust >= 50 ? 'good' : 'dim'}">${agentLabel(rel)}</span> · Deals ${rel.dealings} · Terms ${closed ? 'locked' : `+${bonus}`} · Ask ${closed ? 'no help' : `-${discount}%`}${closed ? ` until ${rel.closedUntil}` : ''}${p.wantsOut ? ' · <b class="bad">unhappy client</b>' : ''}${button}</p>`;
}
function playerPanel(W, p, u) {
  const top = CHAMP_IDS.slice().sort((a, b) => p.prof[b] - p.prof[a]).slice(0, 5);
  const comfort = comfortPool(p), mf = metaFit(W, p);
  ensurePeople(W, p);
  const mine = u && p.teamId === u.id, known = personaKnown(W, p);
  const mates = mine ? u.starters.filter(id => id !== p.id && W.players[id]) : [];
  return `<section class="card sq-pp">
    <div class="sq-pp-head">
      ${sprite(p.id, u?.color ?? '#556', 54)}
      <div class="sq-pp-id">
        <span class="caps">${roleLabel(p.role)} · ${u?.starters.includes(p.id) ? 'Starter' : p.squad === 'academy' ? 'Academy' : 'Substitute'}</span>
        <h2 class="disp xl">${esc(p.name)}</h2>
      </div>
      <div class="sq-pp-ovr">
        <span class="caps">OVR / POT</span>
        <div class="row" style="gap:5px;justify-content:flex-end;align-items:center"><b class="num lg">${overall(p)}</b>${potGrade(p)}</div>
        <a class="small" href="#/player/${p.id}">Full profile ▸</a>
      </div>
    </div>
    <div class="sq-pp-body">
      <div class="sq-attrs">${ATTRS.map(k => `<div class="sq-attr"><div class="row between"><span class="small">${ATTR_LABEL[k]}</span><b class="num small">${Math.round(p[k])}</b></div>${bar(p[k], p[k] >= 75 ? 'var(--c-good)' : p[k] < 45 ? 'var(--c-warn)' : 'var(--c-text)')}</div>`).join('')}</div>
      <div class="sq-sec">
        <div class="row between"><h4 class="caps">Champion pool</h4><span class="dim small">${comfort.length} A/S · meta <b class="${mf > 0.05 ? 'good' : mf < -0.05 ? 'bad' : ''}">${mf > 0.05 ? 'strong' : mf < -0.05 ? 'weak' : 'neutral'}</b></span></div>
        <div class="sq-pool">${top.map(id => `<div class="sq-champ">${champSprite(id, 34)}<span class="small">${CHAMPS[id].name}</span><b class="${MASTERY(p.prof[id]) === 'S' ? 'gold' : ''}">${MASTERY(p.prof[id])}</b></div>`).join('')}</div>
      </div>
      <div class="sq-sec">
        <div class="row between"><h4 class="caps">Traits &amp; development</h4><span class="dim small">Focus: <b>${p.focus ? (ATTR_LABEL[p.focus] ?? CHAMPS[p.focus]?.name) : 'none'}</b> · Prof ${p.professionalism}/20${p.adaptability != null ? ` · Adapt ${p.adaptability}/20` : ''}</span></div>
        <div class="chips sq-chips">${p.traits.map(t => `<span class="chip pp-chip">${esc(t)}</span>`).join('') || '<span class="dim small">No traits</span>'}</div>
        ${p.growth?.length ? `<p class="small sq-p">Recent growth: ${p.growth.map(g => `<b class="${g.delta > 0 ? 'good' : g.delta < 0 ? 'bad' : 'dim'}">${g.delta > 0 ? '+' : ''}${g.delta}</b>${g.dev ? `<span class="dim"> (${g.dev})</span>` : ''}`).join(' · ')}</p>` : ''}
      </div>
      <div class="sq-sec">
        <div class="row between"><h4 class="caps">People &amp; morale</h4><span class="dim small">Team chem <b>${mine ? Math.round(teamChem(u)) : '—'}</b></span></div>
        <p class="small sq-p">Morale <b style="color:${moraleColor(Math.round(p.morale ?? 60))}">${Math.round(p.morale ?? 60)}</b> (${moraleLabel(Math.round(p.morale ?? 60))}) · <span class="${(p.moraleDelta ?? 0) > 0 ? 'good' : (p.moraleDelta ?? 0) < 0 ? 'bad' : 'dim'}">${(p.moraleDelta ?? 0) > 0 ? '+' : ''}${(p.moraleDelta ?? 0).toFixed(1)} wk</span> · Form <b>${moraleFormNudge(Math.round(p.morale ?? 60)) >= 0 ? '+' : ''}${(moraleFormNudge(Math.round(p.morale ?? 60)) * 100).toFixed(1)}%</b> · <span class="dim">${esc(p.moraleWhy ?? 'Steady')}</span></p>
        <p class="small sq-p">Personality <b>${known ? p.persona.map(k => PERSONAS[k].split(':')[0]).join(', ') : 'unknown'}</b>${known ? '' : ' <span class="dim">(scout or 60d)</span>'}${mine ? ` · expects <b>${STATUS_LABEL[statusOf(W, u, p)]}</b>` : ''}${p.wantsOut ? ' · <b class="bad">wants out</b>' : ''}</p>
        ${(p.promises ?? []).length ? `<p class="small sq-p">Promises: ${p.promises.map(x => `${PROMISES[x.kind]}${x.broken ? ' <b class="bad">(broken)</b>' : ''}`).join(' · ')}</p>` : ''}
        ${mates.length ? `<div class="sq-mates">${mates.map(id => { const c = pairChem(u, p.id, id); return `<span class="sq-mate">${esc(W.players[id].name)} <b class="${c >= 60 ? 'good' : c < 40 ? 'bad' : ''}">${Math.round(c)}</b></span>`; }).join('')}</div>` : ''}
      </div>
    </div>
  </section>`;
}

function lineup(el) {
  const W = state.W, u = userTeam(W), pool = teamPlayers(W, u);
  el.innerHTML = `<div class="pad"><div class="row between mb"><p class="dim">Pick who starts in each role. Playing off-role costs about 5–12% of their attributes.</p><button class="btn btn-secondary" id="auto">Auto-pick best five</button></div>
    <div class="lineup">${ROLES.map((role, i) => { const p = W.players[u.starters[i]]; return `<section class="card slot-card"><span class="caps">${roleLabel(role)}</span>${sprite(p.id, u.color, 64)}
      ${select(`slot="${i}"`, pool.map(q => [q.id, `${q.name} · ${roleLabel(q.role)} · ${overall(q, role)}`]), p.id, 'aria-label="Player"')}
      <div class="kv"><span>In this role</span><b>${overall(p, role)}</b></div><div class="kv"><span>Condition</span><b style="color:${condColor(p.condition)}">${Math.round(p.condition)}</b></div></section>`; }).join('')}</div></div>`;
  on(el, 'select[data-slot]', 'change', s => { const e = setStarter(W, +s.dataset.slot, s.value); if (e) toast(e, true); rr(); });
  $('#auto', el).onclick = () => { autoStarters(W, u); rr(); };
}

function contracts(el, args) {
  const W = state.W, u = userTeam(W);
  const protIds = new Set(protectedIdsOf(W, u));
  const rows = allPlayers(W, u).map(p => ({ p, id: p.id, name: p.name, squad: p.squad, role: p.role, age: p.age, ovr: overall(p), pot: p.potential, wage: p.wage, end: p.contractEnd, value: valueOf(p), ask: playerAsk(p, u), like: termsLikelihood(W, p, u, { wage: p.wage, years: 2 }) }));
  const loaned = loanedOutPlayers(W, u);
  const loanCard = loaned.length ? `<div class="mt">${card('Loaned out', `${loaned.length} active · 70% wages covered · +25% dev`, loanedOutTable(W, u, loaned))}</div>` : '';
  const capSt = capStatus(W, u);
  const capNote = capSt.breached ? ` · <b class="bad">LEAGUE CAP BREACH ${money(capSt.over)} over${capSt.embargo ? ' · embargo' : ''}</b>` : '';
  el.innerHTML = `<div class="pad">${card('Contracts', `Payroll ${money(payroll(W, u))} · budget ${money(effectiveWageBudget(u))} · cap ${money(wageCap(u))}${capNote} · room <b class="${capRoom(W, u) < 0 ? 'bad' : ''}">${money(capRoom(W, u))}</b> · protected ${protIds.size}/${PROTECTED_LIMIT}`, `<div class="scroll">${table('contracts', [
    { key: 'name', label: 'Player', fmt: r => `<span class="tm">${sprite(r.id, u.color, 24)} ${pLink(r.p)}${protIds.has(r.id) ? ' <span class="tag hi" title="Protected: clubs must pay a premium">PROTECTED</span>' : ''}</span>` }, { key: 'squad', label: 'Squad' }, { key: 'role', label: 'Role', fmt: r => roleLabel(r.role) }, { key: 'age', label: 'Age', n: 1 }, { key: 'ovr', label: 'OVR', n: 1 }, { key: 'pot', label: 'POT', n: 1, fmt: r => potGrade(r.p) },
    { key: 'wage', label: 'Wage / yr', n: 1, fmt: r => money(r.wage) }, { key: 'end', label: 'Ends', n: 1, fmt: r => `<span class="${r.end <= W.year ? 'warn' : ''}">${r.end}</span>` }, { key: 'ask', label: 'Asks', n: 1, fmt: r => money(r.ask) },
    { key: 'value', label: 'Value', n: 1, fmt: r => money(r.value) }, { key: 'act', label: '', fmt: r => `<button class="btn btn-secondary" data-renew="${r.id}">Renew</button> <button class="btn btn-ghost" data-list="${r.id}">${r.p.listed ? 'Unlist' : 'List'}</button> <button class="btn btn-ghost" data-protect="${r.id}">${protIds.has(r.id) ? 'Unprotect' : 'Protect'}</button>${!u.starters.includes(r.id) ? ` <button class="btn btn-ghost" data-loan="${r.id}">Loan</button>` : ''} <button class="btn btn-ghost" data-release="${r.id}">Release</button>` },
  ], rows, { defaultSort: { key: 'end', dir: 1 } })}</div>`)}${loanCard}</div>`;
  wireTables(el, rr);
  on(el, '[data-recall]', 'click', b => { const r = recallLoan(W, b.dataset.recall); toast(r.msg, !r.ok); rr(); });
  on(el, '[data-protect]', 'click', b => {
    const p = W.players[b.dataset.protect];
    const err = setProtected(W, p.id, !protIds.has(p.id));
    toast(err ?? (protIds.has(p.id) ? `${p.name} is no longer protected.` : `${p.name} protected (+35% premium).`), !!err);
    rr();
  });
  on(el, '[data-renew]', 'click', b => renewDrawer(W, W.players[b.dataset.renew]));
  on(el, '[data-loan]', 'click', b => {
    const p = W.players[b.dataset.loan], dests = loanTargets(W, p);
    modal(`<div class="ch"><h3>Loan out ${esc(p.name)}</h3><span class="meta">Borrower pays 70% wage · +25% dev speed</span></div>
      ${dests.length ? `<table><tbody>${dests.map(t => `<tr><td>${crest(t, 20)} <b>${esc(t.name)}</b> <span class="dim small">${esc(tierName(t.region, t.tier))} · rep ${t.rep}</span></td><td><button class="btn btn-secondary btn-xs" data-pickloan="${t.id}">Loan until end of ${W.year}</button></td></tr>`).join('')}</tbody></table>` : '<div class="mbody dim">No eligible clubs available right now.</div>'}
      <div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button></div>`,
      (m, close) => on(m, '[data-pickloan]', 'click', x => { const r = loanOutPlayer(W, p.id, x.dataset.pickloan); toast(r.msg, !r.ok); close(); rr(); }));
  });
  on(el, '[data-list]', 'click', b => { const p = W.players[b.dataset.list]; transferList(W, p.id, !p.listed); toast(p.listed ? `${p.name} is transfer-listed. Expect more bids.` : `${p.name} is off the list.`); rr(); });
  on(el, '[data-release]', 'click', b => { const p = W.players[b.dataset.release]; modal(`<div class="ch"><h3>Release ${esc(p.name)}?</h3></div><div class="mbody">Compensation owed: <b>${money(releaseCompensation(W, p))}</b> (half the remaining wages). The player becomes a free agent.</div><div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-secondary" id="yes">Release</button></div>`, (m, close) => { m.querySelector('#yes').onclick = () => { const err = releasePlayer(W, p.id); close(); toast(err ?? `${p.name} released.`, !!err); rr(); }; }); });
  if (args[0] && W.players[args[0]]) renewDrawer(W, W.players[args[0]]);
}
function renewDrawer(W, p) {
  const u = userTeam(W);
  const t = { years: 2, wage: playerAsk(p, u), bonus: 0, promises: [] };
  modal(`<div class="ch"><h3>Contract · ${esc(p.name)}</h3><span class="meta">Current ${money(p.wage)} / yr to ${p.contractEnd}</span></div><div class="mbody form" id="drawer"></div>
    <div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="offer">Offer contract</button></div>`, (m, close) => {
    const draw = () => {
      const l = termsLikelihood(W, p, u, t);
      m.querySelector('#drawer').innerHTML = `<label>Length ${seg('years', [[1, '1 year'], [2, '2 years'], [3, '3 years']], t.years)}</label>
        <label>Wage per year <b class="num">${money(t.wage)}</b><input type="range" id="wage" min="${Math.round(p.wage * 0.5)}" max="${Math.round(playerAsk(p, u) * 2)}" step="500" value="${t.wage}"></label>
        <label>Signing bonus <b class="num">${money(t.bonus)}</b><input type="range" id="bonus" min="0" max="${Math.max(0, Math.min(u.cash, playerAsk(p, u) * 2))}" step="1000" value="${t.bonus}"></label>
        <label>Promises <span class="chips">${Object.entries(PROMISES).map(([k, v]) => `<button type="button" class="chip ${t.promises.includes(k) ? 'on' : ''}" data-promise="${k}">${v}</button>`).join('')}</span></label>
        <div><span class="caps">Likelihood</span><div class="meter"><i style="width:${l * 100}%;background:${l >= 0.7 ? 'var(--c-good)' : l >= 0.5 ? 'var(--c-warn)' : 'var(--c-bad)'}"></i></div><b>${pct(l)}</b> <span class="dim">· asks ${money(playerAsk(p, u))} · cap room after: ${money(capRoom(W, u) + p.wage - t.wage)}</span></div>`;
      on(m, '[data-years]', 'click', b => { t.years = +b.dataset.years; draw(); });
      on(m, '[data-promise]', 'click', b => { const k = b.dataset.promise; t.promises = t.promises.includes(k) ? t.promises.filter(x => x !== k) : [...t.promises, k]; draw(); });
      m.querySelector('#wage').oninput = e => { t.wage = +e.target.value; draw(); m.querySelector('#wage').focus(); };
      m.querySelector('#bonus').oninput = e => { t.bonus = +e.target.value; draw(); m.querySelector('#bonus').focus(); };
    };
    draw();
    m.querySelector('#offer').onclick = () => { const r = renew(W, p.id, t); toast(r.msg, !r.ok); if (r.ok) { close(); rr(); } };
  });
}
function academy(el) {
  const W = state.W, u = userTeam(W), ac = academyPlayers(W, u);
  const loanedAcademy = loanedOutPlayers(W, u).filter(p => p.loan?.academy || p.loan?.origSquad === 'academy');
  el.innerHTML = `<div class="pad split-wide">${card('Academy', `${ac.length}/${ACADEMY_MAX} · academy facility level ${u.facilities.academy}`, ac.length ? `<table><thead><tr><th>Player</th><th>Role</th><th class="n">Age</th><th class="n">OVR</th><th class="n">POT</th><th>Contract</th><th></th></tr></thead><tbody>${ac.map(p => `<tr><td><span class="tm">${sprite(p.id, u.color, 24)} ${pLink(p)}</span></td><td>${roleLabel(p.role)}</td><td class="n">${p.age}</td><td class="n">${overall(p)}</td><td class="n">${potGrade(p)}</td><td>${p.contractEnd}</td><td><button class="btn btn-secondary" data-up="${p.id}">Promote</button></td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No academy players', 'Sign young free agents from the market or wait for newgens after the season review.', '<a class="btn btn-secondary" href="#/transfers/market">Find prospects</a>')}</div>`)}
    ${card('First team', `${u.players.length}/${FIRST_TEAM_MAX}`, `<table><tbody>${teamPlayers(W, u).map(p => `<tr><td>${pLink(p)}</td><td>${roleLabel(p.role)}</td><td class="n">${overall(p)}</td><td class="n">${potGrade(p)}</td><td>${u.starters.includes(p.id) ? '<span class="pill hi">Starter</span>' : `<button class="btn btn-ghost" data-down="${p.id}">Send to academy</button>`}</td></tr>`).join('')}</tbody></table>`)}
    ${loanedAcademy.length ? card('Academy loanees out', `${loanedAcademy.length} out · display only`, loanedOutTable(W, u, loanedAcademy)) : ''}</div>`;
  on(el, '[data-up]', 'click', b => { const e = promote(W, b.dataset.up); toast(e ?? 'Promoted to the first team.', !!e); rr(); });
  on(el, '[data-down]', 'click', b => { const e = demote(W, b.dataset.down); toast(e ?? 'Moved to the academy.', !!e); rr(); });
  on(el, '[data-recall]', 'click', b => { const r = recallLoan(W, b.dataset.recall); toast(r.msg, !r.ok); rr(); });
}

// ================= Training (08) — 4-Tab Prime Time Hub =================
let trainTab = 'schedule';
const scrimDraft = { oppId: null, slotKey: '', games: 3, lineup: 'starters', picks: ['', '', '', '', ''] };
let expandedScrimId = null;
let indivFilter = 'all';
const labDraft = { menteeId: null, mentorId: null, trackId: 'champ_mastery', champId: null };

const trDaysInYear = y => dayOfDate(y, 12, 1);
function trAddDays(year, day, offset) {
  let y = year, d = day + offset;
  while (d >= trDaysInYear(y)) { d -= trDaysInYear(y); y++; }
  while (d < 0) { y--; d += trDaysInYear(y); }
  return { year: y, day: d, dow: weekday(y, d) };
}

const persTierCls = tier => ({ good: 'good', info: 'info', neutral: 'neutral', warn: 'warn', bad: 'bad' }[tier] ?? 'neutral');

// FM-style hidden personality badge: NEVER displays raw 1-20 mental numbers.
function renderPersBadge(W, p, { showEff = false } = {}) {
  if (!p || !personaKnown(W, p)) {
    return '<span class="pill tr-pers-pill dim" title="Personality not yet known">Unknown</span>';
  }
  const pf = personalityProfile(p);
  const eff = Math.round(pf.trainEff * 100);
  const tip = `${pf.note}${showEff ? ` · ${eff}% training eff` : ''}`;
  return `<span class="pill tr-pers-pill ${persTierCls(pf.tier)}" title="${esc(tip)}">${esc(pf.label)}${showEff ? ` <b>${eff}%</b>` : ''}</span>`;
}

const riskPillCls = band => {
  const b = String(band ?? 'Low').toLowerCase();
  return b === 'high' ? 'bad' : b === 'moderate' || b === 'med' ? 'warn' : 'good';
};

const renderPips = (cur, proj) => {
  let html = '<span class="tr-pips" aria-label="Sharpness level">';
  for (let i = 1; i <= 3; i++) {
    const cls = i <= cur ? 'on' : i <= proj ? 'proj' : '';
    html += `<i class="${cls}"></i>`;
  }
  return `${html}</span>`;
};

const trSlotKey = (y, d, slot) => `${y}:${d}:${slot}`;
const trParseSlotKey = k => {
  const parts = String(k ?? '').split(':');
  if (parts.length !== 3) return null;
  const year = +parts[0], day = +parts[1], slot = parts[2];
  return Number.isFinite(year) && Number.isFinite(day) && (slot === 'AM' || slot === 'PM') ? { year, day, slot } : null;
};

const trMatchLabel = (W, u, y, d) => {
  if (W.comps && W.series) {
    for (const s of Object.values(W.series)) {
      if (!s || s.winner || (s.a !== u.id && s.b !== u.id)) continue;
      const sy = W.comps[s.comp]?.year ?? W.year;
      if (sy === y && s.day === d) {
        const opp = team(W, s.a === u.id ? s.b : s.a);
        return opp ? `vs ${opp.tag}` : 'Official';
      }
    }
  }
  return 'Official';
};

const trFmtDelta = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
const trDocName = id => DOCTRINES[id]?.short ?? DOCTRINES[id]?.name ?? id ?? '—';

const autoBookToggle = u => {
  const cfg = getAutoScrimConfig(u);
  const pool = cfg.regionPool.map(r => REGION_INFO[r]?.tag ?? r).join(', ');
  return `<button type="button" class="chip tr-auto-tog ${cfg.enabled ? 'on' : ''}" id="auto-scrim-toggle" aria-pressed="${cfg.enabled}" title="Automatically book ${cfg.blocksPerWeek} scrim${cfg.blocksPerWeek === 1 ? '' : 's'} per week when starters are rested · Regions: ${esc(pool)}"><span>Auto-Book Scrims: <b>${cfg.enabled ? 'ON' : 'OFF'}</b></span></button>`;
};
function renderScheduleTab(W, u) {
  const upcoming = upcomingScrims(W, u.id);
  const activeLab = activeLabPlayers(W, u);
  const days = Array.from({ length: 7 }, (_, i) => trAddDays(W.year, W.day, i));
  let scrimsIn7 = 0, matchesIn7 = 0;

  const dayHeaders = days.map(({ year, day }, idx) => {
    const wd = fmtDate(year, day, { weekday: 'short' }).toUpperCase();
    const dm = fmtDate(year, day, { day: 'numeric', month: 'short' }).toUpperCase();
    return `<div class="tr-cal-hd ${idx === 0 ? 'today' : ''}"><span class="caps">${esc(wd)}</span><b class="num">${esc(dm)}</b></div>`;
  }).join('');

  const renderSlotCell = (y, d, dow, slot) => {
    const isMatch = hasOfficialMatchOn(W, u.id, y, d);
    if (isMatch) {
      if (slot === 'PM') {
        matchesIn7++;
        const lbl = trMatchLabel(W, u, y, d);
        return `<div class="tr-slot-tile is-match">
          <div class="tr-slot-top"><span class="tr-slot-tag gold">MATCH</span></div>
          <b class="tr-slot-opp">${esc(lbl)}</b>
          <span class="dim small">Stage fixture</span>
        </div>`;
      }
      return `<div class="tr-slot-tile is-prep">
        <span class="tr-slot-tag">PREP</span>
        <span class="dim small">Walkthrough</span>
      </div>`;
    }

    const bk = upcoming.find(b => b.year === y && b.day === d && b.slot === slot);
    if (bk) {
      scrimsIn7++;
      const oppId = bk.teamA === u.id ? bk.teamB : bk.teamA;
      const opp = team(W, oppId);
      const lineup = bk.teamA === u.id ? bk.lineupA : bk.lineupB;
      return `<div class="tr-slot-tile is-scrim">
        <div class="tr-slot-top">
          <span class="tr-slot-tag blue">SCRIM</span>
          <button type="button" class="tr-slot-x" data-scrim-cancel="${bk.id}" title="Cancel scrim" aria-label="Cancel scrim">×</button>
        </div>
        <b class="tr-slot-opp" title="vs ${esc(opp?.name ?? oppId)}">${opp ? crest(opp, 14) : ''} ${esc(opp?.tag ?? opp?.name ?? oppId)}</b>
        <div class="tr-slot-pills">
          <span class="pill tr-mini-pill info">${bk.games}G</span>
          <span class="pill tr-mini-pill">${lineup === 'mixed' ? 'Mixed' : 'Main'}</span>
        </div>
      </div>`;
    }

    const isWknd = dow === 0 || dow === 6;
    const rec = isWknd ? 7 : 4;
    const key = trSlotKey(y, d, slot);
    return `<button type="button" class="tr-slot-tile is-open ${isWknd ? 'is-wknd' : ''}" data-quick-book="${esc(key)}" title="Click to book a scrim on this slot">
      <span class="tr-open-rec num">+${rec}</span>
      <span class="tr-open-lbl">${isWknd ? 'Weekend' : 'Recovery'}</span>
      <span class="tr-open-cta">+ Book</span>
    </button>`;
  };

  const amRow = days.map(({ year, day, dow }) => renderSlotCell(year, day, dow, 'AM')).join('');
  const pmRow = days.map(({ year, day, dow }) => renderSlotCell(year, day, dow, 'PM')).join('');

  const sharp = projectedSharpness(W, u);
  const sharpRows = [
    ['dmg', 'Damage'],
    ['taken', 'Damage Taken'],
    ['ms', 'Move Speed'],
    ['cap', 'Capture'],
  ].map(([k, label]) => {
    const cur = sharp.current[k] ?? 0;
    const proj = sharp.projected[k] ?? 0;
    const cCnt = sharp.counts[k] ?? 0;
    const pCnt = sharp.projectedCounts[k] ?? 0;
    const diff = proj !== cur;
    return `<div class="tr-sharp-row">
      <span class="tr-sharp-lbl">${label}</span>
      <span class="num tr-sharp-val">${cur ? bonusPct(cur) : '0%'} <span class="dim">→</span> <b class="${diff ? 'good' : ''}">${proj ? bonusPct(proj) : '0%'}</b></span>
      <span class="tr-sharp-pip">${renderPips(cCnt, pCnt)} <span class="num small dim">${pCnt}/3</span></span>
    </div>`;
  }).join('');

  const wlSum = squadWorkloadSummary(W, u);
  const risk = squadRiskSummary(W, u);
  const netCls = wlSum.netDelta >= 0 ? 'good' : wlSum.netDelta <= -8 ? 'bad' : 'warn';
  const bd = wlSum.breakdown;

  // Compact bottom-left Prep Overview (eliminates dead space under 7-day grid)
  const snapScrims = upcoming.length
    ? upcoming.slice(0, 3).map(b => {
      const isA = b.teamA === u.id;
      const opp = team(W, isA ? b.teamB : b.teamA);
      return `<div class="tr-snap-item">
        <span class="tm">${opp ? crest(opp, 16) : ''} <b>vs ${esc(opp?.name ?? '?')}</b></span>
        <span class="dim small num">${esc(fmtDate(b.year, b.day, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${b.slot} · ${b.games}G</span>
      </div>`;
    }).join('')
    : '<div class="tr-snap-empty dim small">No scrim blocks booked yet. Tap or click any open slot above or open Scrims &amp; Analytics.</div>';

  const snapLab = activeLab.length
    ? activeLab.map(p => {
      const dl = p.devLab;
      const m = dl?.mentorId ? W.players[dl.mentorId] : null;
      const tr = MENTOR_TRACKS[dl?.track ?? dl?.id];
      return `<div class="tr-snap-item">
        <span><b>${esc(m?.name ?? '—')}</b> <span class="dim">→</span> <b>${esc(p.name)}</b></span>
        <span class="pill tr-mini-pill ${dl?.paused ? 'warn' : 'info'}">${esc(tr?.name ?? 'Lab')} · ${dl?.paused ? 'Paused' : `${dl?.weeksLeft}w`}</span>
      </div>`;
    }).join('')
    : `<div class="tr-snap-empty dim small">0/${DEV_LAB_MAX_ACTIVE} mentorship slots active. Pair a veteran with an age ≤ ${DEV_LAB_MAX_AGE} prospect.</div>`;

  return `<div class="tr-grid-6040">
    <div class="tr-col">
      <section class="card tr-card tr-accent-top tr-card-fixed">
        <div class="ch">
          <div class="row" style="gap:8px">
            <h3>Upcoming 7-Day Prep Schedule</h3>
            <span class="pill tr-mini-pill ${scrimsIn7 ? 'info' : ''}">${scrimsIn7}/${SCRIM_MAX_PER_WEEK} Scrims</span>
            ${matchesIn7 ? `<span class="pill tr-mini-pill warn">${matchesIn7} Match${matchesIn7 === 1 ? '' : 'es'}</span>` : ''}
          </div>
          <div class="row" style="gap:8px">
            ${autoBookToggle(u)}
            <button type="button" class="btn btn-primary btn-xs" data-tr-tab="scrims">+ Book Scrim</button>
          </div>
        </div>
        <div class="tr-cal-swipe dim small">Swipe sideways to see all 7 days →</div>
        <div class="tr-cal-wrap">
          <div class="tr-cal-grid">
            <div class="tr-cal-corner"></div>
            ${dayHeaders}
            <div class="tr-cal-rowlbl caps">AM</div>
            ${amRow}
            <div class="tr-cal-rowlbl caps">PM</div>
            ${pmRow}
          </div>
        </div>
        <div class="tr-cal-legend">
          <span class="dim small">Tap or click any open tile to book a scrim block · Use × on a booked block to cancel</span>
          <div class="row" style="gap:12px">
            <span class="tr-leg"><i class="blue"></i> Scrim</span>
            <span class="tr-leg"><i class="gold"></i> Stage Match</span>
            <span class="tr-leg"><i class="good"></i> Recovery</span>
          </div>
        </div>
      </section>

      <section class="card tr-card tr-card-flex">
        <div class="tr-snap-grid">
          <div class="tr-snap-col">
            <div class="tr-snap-hd">
              <span class="caps">Upcoming Scrims</span>
              <button type="button" class="btn btn-ghost btn-xs" data-tr-tab="scrims">Manage →</button>
            </div>
            <div class="tr-snap-list">${snapScrims}</div>
          </div>
          <div class="tr-snap-col">
            <div class="tr-snap-hd">
              <span class="caps">Active Mentorships (${activeLab.length}/${DEV_LAB_MAX_ACTIVE})</span>
              <button type="button" class="btn btn-ghost btn-xs" data-tr-tab="devlab">Dev Lab →</button>
            </div>
            <div class="tr-snap-list">${snapLab}</div>
          </div>
        </div>
      </section>
    </div>

    <div class="tr-col">
      <section class="card tr-card tr-card-fixed">
        <div class="ch">
          <h3>Match Sharpness</h3>
          ${sharp.effPct > 0 ? `<span class="pill good tr-mini-pill">Coach +${sharp.effPct}% eff</span>` : '<span class="meta">Current → Projected</span>'}
        </div>
        <div class="pad-s tr-sharp-list">${sharpRows}</div>
        <p class="dim small tr-card-note">Earned from Scrim Blocks in your active doctrine (<b>${esc(DOCTRINES[doctrineOfPlan(u.plan)]?.name ?? 'Balanced')}</b>).</p>
      </section>

      <section class="card tr-card tr-card-flex">
        <div class="ch">
          <h3>Squad Workload &amp; Fatigue</h3>
          <span class="meta">Next 7 days</span>
        </div>
        <div class="pad-s tr-wl-body">
          <div class="tr-wl-hero">
            <div>
              <span class="caps dim">Net Condition Delta</span>
              <div class="disp xl num ${netCls}">${trFmtDelta(wlSum.netDelta)}</div>
            </div>
            <div class="tr-risk-pills">
              <span class="pill ${riskPillCls(risk.injuryBand)}">Injury: ${esc(risk.injuryBand.toUpperCase())} (${risk.injuryPct}%)</span>
              <span class="pill ${riskPillCls(risk.mentalBand)}">Mental: ${esc(risk.mentalBand.toUpperCase())}</span>
            </div>
          </div>
          <div class="tr-wl-rows">
            <div class="kv"><span>Baseline Recovery</span><b class="num good">${trFmtDelta(bd.recovery)}</b></div>
            <div class="kv"><span>Scrims (${wlSum.scrimBlocks} blk · ${wlSum.scrimGames}g)</span><b class="num ${bd.scrims < 0 ? 'warn' : ''}">${trFmtDelta(bd.scrims)}</b></div>
            <div class="kv"><span>SoloQ Extra Load</span><b class="num ${bd.soloq < 0 ? 'warn' : ''}">${trFmtDelta(bd.soloq)}</b></div>
            <div class="kv"><span>Stage Matches (${wlSum.matchCount})</span><b class="num ${bd.matches < 0 ? 'warn' : ''}">${trFmtDelta(bd.matches)}</b></div>
            <div class="kv"><span>Dev Lab (Mentorship)</span><b class="num ${bd.devLab < 0 ? 'warn' : ''}">${trFmtDelta(bd.devLab)}</b></div>
          </div>
        </div>
      </section>
    </div>
  </div>`;
}

function renderScrimsTab(W, u) {
  const analytics = scrimAnalytics(W, u.id, 30);
  const partners = scrimPartners(W, u);
  if (!partners.some(t => t.id === scrimDraft.oppId)) scrimDraft.oppId = partners[0]?.id ?? null;
  const selOpp = scrimDraft.oppId ? team(W, scrimDraft.oppId) : null;
  const slots = scrimDraft.oppId ? availableScrimSlots(W, u.id, scrimDraft.oppId, 7) : [];
  const openSlotSet = new Set(slots.map(s => trSlotKey(s.year, s.day, s.slot)));
  if (!openSlotSet.has(scrimDraft.slotKey)) scrimDraft.slotKey = slots[0] ? trSlotKey(slots[0].year, slots[0].day, slots[0].slot) : '';

  const upcoming = upcomingScrims(W, u.id);
  const bestDocLabel = analytics.bestDoctrine
    ? `${trDocName(analytics.bestDoctrine)} (${analytics.doctrines[analytics.bestDoctrine]?.wr ?? 0}%)`
    : '—';

  const kpiHtml = `<div class="tr-kpi-strip">
    <div class="card tr-kpi"><span class="caps dim">Scrim Record (30D)</span><b class="disp xl num ${analytics.blocks ? (analytics.wr >= 50 ? 'good' : 'warn') : ''}">${analytics.blocks ? `${analytics.gameW}W – ${analytics.gameL}L (${analytics.wr}%)` : '0W – 0L'}</b><span class="dim small">${analytics.blocks} block${analytics.blocks === 1 ? '' : 's'} played</span></div>
    <div class="card tr-kpi"><span class="caps dim">Avg Game Rating</span><b class="disp xl num">${analytics.blocks ? analytics.avgRating.toFixed(2) : '—'}</b><span class="dim small">Across all starters &amp; subs</span></div>
    <div class="card tr-kpi"><span class="caps dim">Best Doctrine</span><b class="disp xl">${esc(bestDocLabel)}</b><span class="dim small">Highest scrim win rate</span></div>
    <div class="card tr-kpi"><span class="caps dim">Intel Unlocked</span><b class="disp xl num">${analytics.rivalsScouted} <span class="small dim" style="font-weight:500">Rivals</span></b><span class="dim small">60-day comfort pick intel</span></div>
  </div>`;

  // Visual Partner Picker list
  const todayAbs = absDay(W);
  const partnerListHtml = partners.length
    ? `<div class="tr-partner-list">${partners.map(t => {
      const sel = t.id === scrimDraft.oppId;
      const scouted = (W.intel?.[t.id] ?? 0) >= todayAbs;
      return `<button type="button" class="tr-partner-row ${sel ? 'on' : ''}" data-pick-opp="${t.id}">
        <span class="tm">${crest(t, 20)} <span class="tr-partner-name">${esc(t.name)}</span></span>
        <span class="tr-partner-meta">
          <span class="num small dim">Rep ${t.rep}</span>
          <span class="pill tr-mini-pill ${scouted ? 'good' : ''}">${scouted ? 'Scouted' : 'New Intel'}</span>
        </span>
      </button>`;
    }).join('')}</div>`
    : '<div class="dim small">No willing regional partners available right now.</div>';

  // Visual 7-Day × AM/PM Slot Picker Matrix
  const pickDays = Array.from({ length: 7 }, (_, i) => trAddDays(W.year, W.day, i));
  const slotMatrixHtml = scrimDraft.oppId ? `<div class="tr-slot-matrix">
    <div class="tr-sm-corner"></div>
    ${pickDays.map(({ year, day }, i) => `<div class="tr-sm-hd ${i === 0 ? 'today' : ''}"><span class="caps">${esc(fmtDate(year, day, { weekday: 'short' }).slice(0, 2))}</span><b class="num">${esc(fmtDate(year, day, { day: 'numeric' }))}</b></div>`).join('')}
    ${['AM', 'PM'].map(slot => `
      <div class="tr-sm-rowlbl caps">${slot}</div>
      ${pickDays.map(({ year, day }) => {
        const key = trSlotKey(year, day, slot);
        const isOpen = openSlotSet.has(key);
        const isSel = scrimDraft.slotKey === key;
        const isMyMatch = hasOfficialMatchOn(W, u.id, year, day);
        const isBooked = upcoming.some(b => b.year === year && b.day === day && b.slot === slot);
        if (isBooked) return `<span class="tr-sm-cell is-booked" title="Already booked">BKD</span>`;
        if (isMyMatch) return `<span class="tr-sm-cell is-match" title="Official stage match">MTC</span>`;
        if (!isOpen) return `<span class="tr-sm-cell is-busy" title="Opponent unavailable">—</span>`;
        return `<button type="button" class="tr-sm-cell is-open ${isSel ? 'on' : ''}" data-pick-slot="${esc(key)}" title="${esc(fmtDate(year, day, { weekday: 'short', day: 'numeric', month: 'short' }))} ${slot}">${slot}</button>`;
      }).join('')}
    `).join('')}
  </div>` : '';

  const estCond = (SCRIM_COND_PER_GAME * scrimDraft.games).toFixed(1);
  const estSharp = scrimDraft.games >= 5 ? 3 : 2;
  const parsedSel = trParseSlotKey(scrimDraft.slotKey);
  const selLabel = parsedSel && selOpp
    ? `vs ${selOpp.tag} · ${fmtDate(parsedSel.year, parsedSel.day, { weekday: 'short', day: 'numeric', month: 'short' })} ${parsedSel.slot}`
    : 'Pick a partner & slot';

  const upcomingHtml = upcoming.length
    ? `<div class="tr-list">${upcoming.map(b => {
      const isA = b.teamA === u.id;
      const opp = team(W, isA ? b.teamB : b.teamA);
      const lineup = isA ? b.lineupA : b.lineupB;
      const bookedPicks = isA ? b.picksA : b.picksB;
      const picksHtml = Array.isArray(bookedPicks) && bookedPicks.some(Boolean)
        ? `<div class="tr-up-picks" title="Locked test champions">${bookedPicks.map(cid => (cid ? champSprite(cid, 18) : '')).join('')}</div>`
        : '';
      return `<div class="tr-up-row">
        <div class="row" style="gap:10px;min-width:0">
          ${opp ? crest(opp, 22) : ''}
          <div style="min-width:0">
            <b>vs ${esc(opp?.name ?? '?')}</b>
            <div class="dim small num">${esc(fmtDate(b.year, b.day, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${b.slot} · ${b.games}G · ${lineup === 'mixed' ? 'Mixed' : 'Starters'}</div>
            ${picksHtml}
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-xs" data-scrim-cancel="${b.id}">Cancel</button>
      </div>`;
    }).join('')}</div>`
    : `<div class="tr-empty-compact"><span class="dim small">No upcoming scrims booked. Pick a partner and tap or click any open slot above.</span></div>`;

  const recentRows = analytics.recentBlocks.map(h => {
    const isA = h.teamA === u.id;
    const opp = team(W, isA ? h.teamB : h.teamA);
    const myW = isA ? h.winsA : h.winsB;
    const myL = isA ? h.winsB : h.winsA;
    const doc = isA ? h.doctrineA : h.doctrineB;
    const side = isA ? 0 : 1;
    const pSums = new Map();
    for (const g of h.boxScores ?? []) {
      for (const pl of g.players ?? []) {
        if (pl.side !== side) continue;
        const cur = pSums.get(pl.pid) ?? { s: 0, n: 0 };
        cur.s += pl.rating; cur.n++;
        pSums.set(pl.pid, cur);
      }
    }
    let bestPid = null, bestAvg = -1;
    for (const [pid, { s, n }] of pSums) {
      const avg = s / Math.max(1, n);
      if (avg > bestAvg) { bestAvg = avg; bestPid = pid; }
    }
    const bestP = bestPid ? W.players[bestPid] : null;
    const expanded = expandedScrimId === h.id;
    const resCls = myW > myL ? 'good' : myW < myL ? 'bad' : 'dim';
    const firstRepId = (h.boxScores ?? []).find(g => g.reportId != null && W.reports?.[g.reportId])?.reportId ?? null;
    let detailRow = '';
    if (expanded) {
      const gHtml = (h.boxScores ?? []).map((g, idx) => {
        const won = g.winner === u.id;
        const scA = g.score?.[isA ? 0 : 1] ?? 0;
        const scB = g.score?.[isA ? 1 : 0] ?? 0;
        const mvp = W.players[g.mvp];
        const hasRep = g.reportId != null && W.reports?.[g.reportId];
        const inner = `<b>G${idx + 1} ${won ? 'W' : 'L'}</b> <span class="num">${scA}–${scB}</span> · <span class="dim">${esc(mvp?.name ?? '—')}</span>${hasRep ? ' <b class="gold">▶</b>' : ''}`;
        return hasRep
          ? `<a class="tr-game-chip ${won ? 'w' : 'l'}" href="#/report/${g.reportId}" title="Watch scrim replay">${inner}</a>`
          : `<span class="tr-game-chip ${won ? 'w' : 'l'}">${inner}</span>`;
      }).join('');
      detailRow = `<tr class="tr-exp-row"><td colspan="7"><div class="tr-exp-body">${gHtml || '<span class="dim small">No per-game box scores stored.</span>'}</div></td></tr>`;
    }
    return `<tr class="link tr-hist-row ${expanded ? 'is-open' : ''}" data-scrim-exp="${h.id}">
      <td class="small num nowrap">${esc(fmtDate(h.year, h.day, { day: 'numeric', month: 'short' }))} · ${h.slot}</td>
      <td>${opp ? tLink(opp) : esc(isA ? h.nameB : h.nameA)}</td>
      <td class="small num">${h.games}G</td>
      <td class="num"><b class="${resCls}">${myW}–${myL}</b></td>
      <td class="small">${esc(trDocName(doc))}</td>
      <td class="small">${bestP ? `${esc(bestP.name)} <span class="num dim">${bestAvg.toFixed(1)}</span>` : '—'}</td>
      <td class="small">${firstRepId ? `<a class="btn btn-ghost btn-xs" href="#/report/${firstRepId}" onclick="event.stopPropagation()" title="Review scrim replays">▶ Watch</a>` : (h.intelUnlocked ? '<span class="pill good tr-mini-pill">Scouted</span>' : '<span class="dim">—</span>')}</td>
    </tr>${detailRow}`;
  }).join('');

  const topChampsHtml = analytics.champions.length
    ? analytics.champions.slice(0, 6).map(c => `<div class="tr-ch-row">
        <span class="tm">${champSprite(c.id, 22)} <b class="small">${esc(CHAMPS[c.id]?.name ?? c.id)}</b></span>
        <span class="num small dim">${c.gp}g</span>
        <span class="tr-ch-bar">${bar(c.wr, c.wr >= 55 ? 'var(--c-good)' : c.wr < 45 ? 'var(--c-bad)' : 'var(--c-blue)', '100%')}</span>
        <b class="num small ${c.wr >= 55 ? 'good' : c.wr < 45 ? 'bad' : ''}">${c.wr}%</b>
      </div>`).join('')
    : '<p class="dim small">Complete a scrim block to track champion win rates.</p>';

  const pPerfHtml = analytics.players.length
    ? analytics.players.slice(0, 8).map(pl => {
      const p = W.players[pl.pid];
      const known = p && personaKnown(W, p);
      const champsHtml = (pl.champs ?? []).slice(0, 4).map((c, idx) => {
        const tip = `${CHAMPS[c.id]?.name ?? c.id}: ${c.w}W-${c.gp - c.w}L (${c.wr}%) · Avg ${c.avgK}/${c.avgD}/${c.avgA} (${c.kda} KDA) · Rtg ${c.avgRating.toFixed(2)}`;
        const best = idx === 0 && pl.champs.length > 1 && c.avgRating >= 6.8 ? ' is-best' : '';
        return `<span class="tr-pf-champ${best}" title="${esc(tip)}">${champSprite(c.id, 18)}<span class="tr-pf-cname">${esc(CHAMPS[c.id]?.name ?? c.id)}</span><span class="num dim">${c.gp}g</span><b class="num ${c.wr >= 55 ? 'good' : c.wr < 45 ? 'bad' : ''}">${c.wr}%</b><b class="num" style="color:${ratingColor(c.avgRating)}">${c.avgRating.toFixed(1)}</b></span>`;
      }).join('');
      return `<div class="tr-pf-card">
        <div class="tr-pf-top">
          <div class="row" style="gap:6px;min-width:0">
            <span class="pill tr-mini-pill">${ROLE_SHORT[pl.role] ?? pl.role}</span>
            ${p ? pLink(p) : esc(pl.name)}
            ${renderPersBadge(W, p)}
          </div>
          <div class="tr-pf-stats num small">
            <span class="dim">${pl.gp}g</span>
            <b class="${pl.wr >= 55 ? 'good' : pl.wr < 45 ? 'bad' : ''}">${pl.wr}%</b>
            <span class="dim" title="Average K/D/A: ${pl.avgK}/${pl.avgD}/${pl.avgA}">${pl.kda.toFixed(1)} KDA</span>
            <b style="color:${ratingColor(pl.avgRating)}" title="Avg scrim rating (Peak ${pl.bestRating?.toFixed(1) ?? pl.avgRating.toFixed(1)})">${pl.avgRating.toFixed(2)}</b>
            ${pl.mvps ? `<span class="tag hi" title="${pl.mvps} scrim game MVP${pl.mvps === 1 ? '' : 's'}">${pl.mvps}★</span>` : ''}
          </div>
        </div>
        ${champsHtml ? `<div class="tr-pf-champs">${champsHtml}</div>` : ''}
        <div class="tr-pf-foot dim small">${known ? esc(pl.note) : 'Unknown personality'}</div>
      </div>`;
    }).join('')
    : '<p class="dim small">Player scrim ratings, tested champions &amp; personality notes appear after your first block.</p>';

  const scrimPicks = Array.isArray(scrimDraft.picks) ? scrimDraft.picks : ['', '', '', '', ''];
  const anyPickSet = scrimPicks.some(Boolean);
  const pickGridHtml = `<div class="tr-book-sec">
    <div class="tr-book-lbl">
      <span class="caps">5. Test Champions (Optional)</span>
      ${anyPickSet ? '<button type="button" class="btn btn-ghost btn-xs" id="scrim-picks-clear">Clear</button>' : '<span class="dim small">Auto if unset</span>'}
    </div>
    <div class="tr-pick-grid">${ROLES.map((role, idx) => {
      const starter = W.players[u.starters?.[idx]];
      const takenElsewhere = new Set(scrimPicks.filter((x, j) => x && j !== idx));
      const roleChamps = CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(role) && !takenElsewhere.has(id)).sort((a, b) => CHAMPS[a].name.localeCompare(CHAMPS[b].name));
      const flexChamps = CHAMP_IDS.filter(id => !CHAMPS[id].roles.includes(role) && !takenElsewhere.has(id)).sort((a, b) => CHAMPS[a].name.localeCompare(CHAMPS[b].name));
      const opts = [
        ['', `Auto (${ROLE_SHORT[role]})`],
        ...roleChamps.map(id => [id, `${CHAMPS[id].name} (${MASTERY(starter?.prof?.[id] ?? 0.7)})`]),
        ...flexChamps.map(id => [id, `${CHAMPS[id].name} · flex`]),
      ];
      return `<div class="tr-pick-slot">
        <span class="caps dim">${ROLE_SHORT[role]}</span>
        ${select(`scrim-pick="${idx}"`, opts, scrimPicks[idx] ?? '', 'class="tr-sel tr-pick-sel"')}
      </div>`;
    }).join('')}</div>
  </div>`;

  const autoCfg = getAutoScrimConfig(u);
  const autoPoolTip = 'Auto-Book draws scrim opponents only from the selected regions.';
  const autoBarHtml = `<div class="tr-auto-bar">
    <div class="tr-auto-top">
      ${autoBookToggle(u)}
      <div class="tr-auto-opts" role="group" aria-label="Scrims per week, games per scrim and lineup">
        ${[1, 2, 3].map(n => `<button type="button" class="chip tr-auto-opt ${autoCfg.blocksPerWeek === n ? 'on' : ''}" data-auto-blocks="${n}" aria-pressed="${autoCfg.blocksPerWeek === n}" title="${n} scrim${n === 1 ? '' : 's'} per week">${n}/wk</button>`).join('')}
        <button type="button" class="chip tr-auto-opt ${autoCfg.games === 3 ? 'on' : ''}" data-auto-games="3" aria-pressed="${autoCfg.games === 3}" title="3 games per scrim">3G</button>
        <button type="button" class="chip tr-auto-opt ${autoCfg.games === 5 ? 'on' : ''}" data-auto-games="5" aria-pressed="${autoCfg.games === 5}" title="5 games per scrim">5G</button>
        <button type="button" class="chip tr-auto-opt ${autoCfg.lineup === 'mixed' ? 'on' : ''}" data-auto-lineup="${autoCfg.lineup === 'mixed' ? 'starters' : 'mixed'}" title="Toggle Starters vs Mixed + Academy">${autoCfg.lineup === 'mixed' ? 'Mixed' : 'Starters'}</button>
      </div>
      <button type="button" class="btn btn-secondary btn-xs" id="auto-scrim-now" title="Book this week's auto-book scrims now" ${upcoming.length >= SCRIM_MAX_PER_WEEK ? 'disabled' : ''}>Fill Week</button>
    </div>
    <div class="tr-auto-pool" role="group" aria-label="Region pool for Auto-Book" title="${esc(autoPoolTip)}">
      <span class="tr-auto-lbl caps dim" title="${esc(autoPoolTip)}">Region pool</span>
      ${REGIONS.map(r => {
        const on = autoCfg.regionPool.includes(r);
        const tag = REGION_INFO[r]?.tag ?? r;
        return `<button type="button" class="chip tr-auto-opt tr-auto-region ${on ? 'on' : ''}" data-auto-region="${esc(r)}" aria-pressed="${on}" aria-label="${esc(r)} (${esc(tag)})" title="${esc(r)} · ${esc(REGION_INFO[r]?.league ?? '')}">${esc(tag)}</button>`;
      }).join('')}
    </div>
  </div>`;

  return `${kpiHtml}
  <div class="tr-scrim-sched">
    <section class="card tr-card tr-accent-top">
      <div class="ch">
        <h3>Book Scrim Block</h3>
        <span class="pill tr-mini-pill ${upcoming.length >= SCRIM_MAX_PER_WEEK ? 'warn' : ''}">${upcoming.length}/${SCRIM_MAX_PER_WEEK} this week</span>
      </div>
      <div class="tr-book-body">
        <div class="tr-book-sec">
          <div class="tr-book-lbl"><span class="caps">1. Select Opponent</span><span class="dim small">${partners.length} willing</span></div>
          ${partnerListHtml}
        </div>
        <div class="tr-book-sec">
          <div class="tr-book-lbl"><span class="caps">2. Pick Day &amp; Slot</span><span class="small gold num">${esc(selLabel)}</span></div>
          ${slotMatrixHtml || '<div class="dim small">No open slots in the next 7 days.</div>'}
        </div>
        <div class="tr-book-row2">
          <div>
            <div class="caps dim mb-xs">3. Format</div>
            ${seg('scrim-games', [[3, '3 Games'], [5, '5 Games']], scrimDraft.games)}
          </div>
          <div>
            <div class="caps dim mb-xs">4. Lineup</div>
            ${seg('scrim-lineup', [['starters', 'Starters'], ['mixed', 'Mixed + ACA']], scrimDraft.lineup)}
          </div>
        </div>
        ${pickGridHtml}
        <div class="tr-book-preview">
          <span class="num small warn">−${estCond} cond</span>
          <span class="dim">·</span>
          <span class="num small good">+${estSharp} Sharpness</span>
          <span class="dim">·</span>
          <span class="small info">60d Rival Intel</span>
        </div>
        <button type="button" class="btn btn-primary tr-full-btn" id="book-scrim-btn" ${selOpp && parsedSel ? '' : 'disabled'}>Book Scrim Block</button>
      </div>
    </section>

    <section class="card tr-card tr-scrim-up">
      <div class="ch">
        <h3>Upcoming Scheduled Scrims</h3>
        <span class="meta">${upcoming.length} booked</span>
      </div>
      ${autoBarHtml}
      ${upcomingHtml}
    </section>
  </div>

  <section class="card tr-card tr-scrim-recent">
    <div class="ch">
      <h3>Recent Scrim Blocks</h3>
      <span class="meta">Last 30 days · Click row to expand</span>
    </div>
    ${analytics.recentBlocks.length
      ? `<div class="tr-tbl-scroll"><table><thead><tr><th>Date</th><th>Opponent</th><th>Fmt</th><th class="n">Score</th><th>Doctrine</th><th>Best Performer</th><th>Intel</th></tr></thead><tbody>${recentRows}</tbody></table></div>`
      : `<div class="tr-empty-compact"><b>No scrim blocks played yet</b><span class="dim small">Book a 3- or 5-game block above and advance the calendar to simulate full-engine games with replays and box scores.</span></div>`}
  </section>

  <section class="card tr-card tr-scrim-analytics">
    <div class="ch">
      <h3>Scrim Analytics</h3>
      <span class="meta">30-day breakdown</span>
    </div>
    <div class="tr-ana-split">
      <div class="tr-ana-col">
        <div class="caps dim mb-xs">Top Tested Champions</div>
        <div class="tr-ch-list">${topChampsHtml}</div>
      </div>
      <div class="tr-ana-col">
        <div class="caps dim mb-xs">Player Scrim Performance &amp; Personality</div>
        <div class="tr-pf-list">${pPerfHtml}</div>
      </div>
    </div>
  </section>`;
}

function renderIndividualTab(W, u) {
  const sq = ensureSoloQ(W);
  const all = allPlayers(W, u);
  const ps = indivFilter === 'first'
    ? all.filter(p => p.squad !== 'academy')
    : indivFilter === 'academy'
      ? all.filter(p => p.squad === 'academy')
      : all;

  const curPreset = SOLOQ_POLICIES[sq.policy] ? sq.policy : 'custom';
  const leftPts = FOCUS_POINTS - focusSpent(W, u);

  const rowsHtml = ps.map(p => {
    const ovr = overall(p);
    const plan = getSoloqPlan(p, W);
    const last4 = (p.growth ?? []).slice(-4).reduce((n, g) => n + (g.delta ?? 0), 0);
    const trendHtml = p.age >= 29
      ? '<span class="small bad">Declining</span>'
      : last4 > 0.05
        ? `<span class="small good num">+${last4.toFixed(2)} (4w)</span>`
        : ovr >= p.potential
          ? '<span class="small dim">At Peak</span>'
          : '<span class="small dim">Steady</span>';

    const attrFocusOpts = [['', 'No focus']];
    if (p.age >= 26 || ovr >= p.potential) attrFocusOpts.push(['maintain', 'Maintain (1 pt)']);
    if (p.age <= 25 && ovr < p.potential) {
      for (const k of ATTRS) attrFocusOpts.push([k, `${ATTR_LABEL[k]} (2 pts)`]);
    }
    const curFocus = p.focus ?? '';
    if (curFocus && !attrFocusOpts.some(([v]) => v === curFocus)) {
      const lbl = curFocus === 'maintain' ? 'Maintain (1 pt)' : (ATTR_LABEL[curFocus] ? `${ATTR_LABEL[curFocus]} (2 pts)` : CHAMPS[curFocus]?.name ?? curFocus);
      attrFocusOpts.push([curFocus, lbl]);
    }

    const roleChamps = CHAMP_IDS.filter(id => CHAMPS[id].roles.includes(p.role)).sort((a, b) => CHAMPS[a].name.localeCompare(CHAMPS[b].name));
    const otherChamps = CHAMP_IDS.filter(id => !CHAMPS[id].roles.includes(p.role)).sort((a, b) => CHAMPS[a].name.localeCompare(CHAMPS[b].name));
    const sqChampOpts = [
      ['', 'Auto (Role pool)'],
      ...roleChamps.map(id => [id, `${CHAMPS[id].name} (${ROLE_SHORT[p.role]})`]),
      ...otherChamps.map(id => [id, `${CHAMPS[id].name}`]),
    ];
    const champGrade = plan.champ
      ? `<div class="dim small num tr-champ-grade">${MASTERY(p.prof?.[plan.champ] ?? 0.7)} → ${MASTERY(ceiling(p))}</div>`
      : '';

    const fc = conditionForecast(W, u, p, 7);
    const fcMin = Math.min(...fc);
    const fcWarn = fcMin < 60 ? `<span class="warn" title="Forecast drops below 60 condition (${fcMin})">⚠</span>` : '';
    const offHigh = plan.offDay > SOLOQ_LIMITS.safeOffDay;
    const matHigh = plan.matchDay > SOLOQ_LIMITS.safeMatchDay;

    return `<tr>
      <td data-label="Player"><span class="tm">${sprite(p.id, u.color, 24)} ${pLink(p)} <span class="pill tr-mini-pill">${p.squad === 'academy' ? 'ACA' : ROLE_SHORT[p.role]}</span> <span class="dim small num">${p.age}y</span></span></td>
      <td data-label="Personality">${renderPersBadge(W, p, { showEff: true })}</td>
      <td data-label="OVR"><div class="tr-ovr-cell"><b class="num">${ovr}</b></div><div>${trendHtml}</div></td>
      <td class="tr-sel-cell" data-label="Attribute focus">${select(`focus="${p.id}"`, attrFocusOpts, curFocus, 'class="tr-sel"')}</td>
      <td class="tr-sel-cell" data-label="SoloQ champ focus">${select(`sqchamp="${p.id}"`, sqChampOpts, plan.champ ?? '', 'class="tr-sel"')}${champGrade}</td>
      <td data-label="SoloQ volume">
        <div class="tr-steppers">
          <div class="tr-stepper"><span class="dim small">Off</span><button type="button" data-sqstep="${p.id}" data-kind="offDay" data-delta="-1" aria-label="Decrease off-day SoloQ">−</button><b class="num ${offHigh ? 'warn' : ''}">${plan.offDay}</b><button type="button" data-sqstep="${p.id}" data-kind="offDay" data-delta="1" aria-label="Increase off-day SoloQ">+</button></div>
          <div class="tr-stepper"><span class="dim small">Match</span><button type="button" data-sqstep="${p.id}" data-kind="matchDay" data-delta="-1" aria-label="Decrease match-day SoloQ">−</button><b class="num ${matHigh ? 'warn' : ''}">${plan.matchDay}</b><button type="button" data-sqstep="${p.id}" data-kind="matchDay" data-delta="1" aria-label="Increase match-day SoloQ">+</button></div>
        </div>
      </td>
      <td data-label="7-day forecast"><div class="tr-fc-cell"><span class="fc">${fc.map(c => `<i style="height:${Math.max(3, Math.round(c / 4.5))}px;background:${condColor(c)}" title="${c}"></i>`).join('')}</span> <span class="num small">${Math.round(p.condition)}→${fc.at(-1)}</span>${fcWarn}</div></td>
    </tr>`;
  }).join('');

  return `<section class="card tr-card tr-accent-top tr-card-flex">
    <div class="tr-toolbar">
      <div class="row wrap" style="gap:10px">
        <span class="caps dim">Team SoloQ Preset</span>
        ${seg('sqpreset', [['light', 'Light'], ['standard', 'Standard'], ['grind', 'Grind'], ['custom', 'Custom']], curPreset)}
      </div>
      <div class="row wrap" style="gap:10px">
        <span class="pill ${leftPts < 0 ? 'bad' : leftPts === 0 ? 'warn' : 'good'}">Focus Budget: <b class="num">${leftPts} / ${FOCUS_POINTS}</b> pts left</span>
        <div class="row" style="gap:4px">
          ${[['all', 'All'], ['first', 'First Team'], ['academy', 'Academy']].map(([k, l]) => `<button type="button" class="chip ${indivFilter === k ? 'on' : ''}" data-indiv-filter="${k}">${l}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="tr-tbl-scroll">
      <table class="tr-indiv-tbl">
        <thead><tr><th>Player</th><th>Personality</th><th>OVR</th><th>Attribute Focus</th><th>SoloQ Champ Focus</th><th>SoloQ Volume</th><th>7-Day Forecast</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="7" class="dim small">No players in this filter.</td></tr>'}</tbody>
      </table>
    </div>
    <p class="dim small tr-card-note">Forecast includes booked Scrims, SoloQ targets (&gt;4 Off / &gt;1 Match highlighted in amber drain extra condition), Dev Lab, and scheduled Stage Matches. Personality scales training efficiency and SoloQ compliance.</p>
  </section>`;
}

function renderDevLabTab(W, u) {
  const active = activeLabPlayers(W, u);
  const mentees = eligibleMentees(W, u);
  if (!mentees.some(p => p.id === labDraft.menteeId)) labDraft.menteeId = mentees[0]?.id ?? null;
  const mentors = eligibleMentors(W, u, labDraft.menteeId);
  if (!mentors.some(p => p.id === labDraft.mentorId)) labDraft.mentorId = mentors[0]?.id ?? null;
  if (!MENTOR_TRACK_IDS.includes(labDraft.trackId)) labDraft.trackId = 'champ_mastery';

  const selMentor = labDraft.mentorId ? W.players[labDraft.mentorId] : null;
  const selMentee = labDraft.menteeId ? W.players[labDraft.menteeId] : null;
  const teachable = (selMentor && selMentee) ? mentorTeachableChamps(selMentor, selMentee) : [];
  if (labDraft.trackId === 'champ_mastery' && !teachable.includes(labDraft.champId)) {
    labDraft.champId = teachable[0] ?? null;
  }

  const activeHtml = active.length
    ? `<div class="tr-pair-list">${active.map(p => {
      const dl = p.devLab;
      const m = dl?.mentorId ? W.players[dl.mentorId] : null;
      const trackId = dl?.track ?? dl?.id;
      const track = MENTOR_TRACKS[trackId];
      const total = dl?.totalWeeks ?? 6;
      const left = dl?.weeksLeft ?? 0;
      const done = Math.max(0, total - left);
      const pctDone = Math.round((done / Math.max(1, total)) * 100);
      const prev = m ? mentorshipPreview(W, m.id, p.id, trackId, dl?.champId ?? null) : null;
      return `<div class="tr-pair-card ${dl?.paused ? 'is-paused' : ''}">
        <div class="tr-pair-head">
          <div class="row wrap" style="gap:6px">
            <span class="pill tr-mini-pill info">${esc(track?.name ?? trackId)}${dl?.champId ? ` · ${esc(CHAMPS[dl.champId]?.name ?? dl.champId)}` : ''}</span>
            ${dl?.paused ? '<span class="pill warn tr-mini-pill">PAUSED</span>' : ''}
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-labcancel="${p.id}">Withdraw</button>
        </div>
        <div class="tr-pair-bodies">
          <div class="tr-pair-p">
            ${m ? sprite(m.id, u.color, 34) : ''}
            <div><span class="caps dim">Mentor</span><div>${m ? pLink(m) : '<span class="dim">—</span>'}</div><div class="dim small">${m ? `${m.age}y · ${ROLE_SHORT[m.role]}` : ''} ${m ? renderPersBadge(W, m) : ''}</div></div>
          </div>
          <div class="tr-pair-arrow disp xl dim">→</div>
          <div class="tr-pair-p">
            ${sprite(p.id, u.color, 34)}
            <div><span class="caps dim">Mentee</span><div>${pLink(p)}</div><div class="dim small">${p.age}y · ${ROLE_SHORT[p.role]} ${renderPersBadge(W, p)}</div></div>
          </div>
        </div>
        <div class="tr-pair-prog">
          <div class="row between small"><span class="dim">${dl?.paused ? 'Paused while unavailable' : `Week ${done} of ${total}`}</span><span class="num">${left}w left</span></div>
          ${bar(pctDone, dl?.paused ? 'var(--c-warn)' : 'var(--c-action)', '100%')}
        </div>
        ${prev ? `<div class="dim small">${esc(prev.band)} compatibility (${prev.score}/100) · ${esc(prev.expectedSummary)}</div>` : ''}
      </div>`;
    }).join('')}</div>`
    : `<div class="tr-empty-compact"><b>No active mentorship pairings</b><span class="dim small">Select a young prospect (age ≤ ${DEV_LAB_MAX_AGE}) and an experienced mentor on the right to launch a 6-week program.</span></div>`;

  const history = u.devLabHistory ?? [];
  const histHtml = history.length
    ? `<div class="tr-tbl-scroll"><table><thead><tr><th>Mentor → Mentee</th><th>Track</th><th>Gained</th><th class="n">Date</th></tr></thead><tbody>
        ${history.map(h => `<tr>
          <td class="small"><b>${esc(h.mentorName ?? '—')}</b> → ${esc(h.menteeName ?? '—')}</td>
          <td class="small">${esc(h.program ?? h.track ?? '—')}</td>
          <td class="small">${esc(h.gained ?? '—')}</td>
          <td class="n small num dim">${esc(fmtDate(h.year, h.day, { day: 'numeric', month: 'short' }))}</td>
        </tr>`).join('')}
      </tbody></table></div>`
    : `<div class="tr-empty-compact"><span class="dim small">Completed 6-week mentorship cycles and personality shifts are logged here.</span></div>`;

  const youthOverview = mentees.length
    ? `<div class="tr-tbl-scroll"><table><thead><tr><th>Eligible Youth (≤ ${DEV_LAB_MAX_AGE}y)</th><th>Role</th><th class="n">Age</th><th class="n">OVR</th><th>Personality</th></tr></thead><tbody>
        ${mentees.slice(0, 6).map(p => `<tr class="link ${p.id === labDraft.menteeId ? 'me' : ''}" data-pick-mentee="${p.id}">
          <td><span class="tm">${sprite(p.id, u.color, 20)} <b>${esc(p.name)}</b></span></td>
          <td class="small">${p.squad === 'academy' ? '<span class="pill tr-mini-pill">ACA</span> ' : ''}${ROLE_SHORT[p.role]}</td>
          <td class="n num small">${p.age}y</td>
          <td class="n num small"><b>${overall(p)}</b></td>
          <td>${renderPersBadge(W, p)}</td>
        </tr>`).join('')}
      </tbody></table></div>`
    : '';

  const preview = (selMentor && selMentee)
    ? mentorshipPreview(W, selMentor.id, selMentee.id, labDraft.trackId, labDraft.champId)
    : null;
  const bandCls = !preview ? 'dim' : preview.score >= 75 ? 'good' : preview.score >= 58 ? 'info' : preview.score >= 40 ? 'warn' : 'bad';
  const bandColor = !preview ? 'var(--c-dim)' : preview.score >= 75 ? 'var(--c-good)' : preview.score >= 58 ? 'var(--c-blue)' : preview.score >= 40 ? 'var(--c-warn)' : 'var(--c-bad)';
  const canLaunch = active.length < DEV_LAB_MAX_ACTIVE && selMentor && selMentee && (labDraft.trackId !== 'champ_mastery' || !!labDraft.champId);

  const trackCards = MENTOR_TRACK_IDS.map(id => {
    const tr = MENTOR_TRACKS[id];
    const on = labDraft.trackId === id;
    return `<button type="button" class="tr-track-card ${on ? 'on' : ''}" data-lab-track="${id}">
      <div class="row between"><b>${esc(tr.name)}</b><span class="pill tr-mini-pill ${on ? 'good' : ''}">${on ? 'Selected' : '6 wk'}</span></div>
      <span class="dim small">${esc(tr.summary)}</span>
    </button>`;
  }).join('');

  return `<div class="tr-grid-6238">
    <div class="tr-col">
      <section class="card tr-card tr-accent-top tr-card-fixed">
        <div class="ch">
          <h3>Active Mentorship Programs</h3>
          <span class="pill tr-mini-pill ${active.length ? 'info' : ''}">${active.length} / ${DEV_LAB_MAX_ACTIVE} SLOTS · AGE ≤ ${DEV_LAB_MAX_AGE}</span>
        </div>
        ${activeHtml}
      </section>

      ${youthOverview ? `<section class="card tr-card tr-card-flex">
        <div class="ch">
          <h3>Eligible Youth Roster</h3>
          <span class="meta">Click a prospect to select</span>
        </div>
        ${youthOverview}
      </section>` : ''}

      <section class="card tr-card tr-card-hist">
        <div class="ch">
          <h3>Recently Completed</h3>
          <span class="meta">${history.length} logged</span>
        </div>
        ${histHtml}
      </section>
    </div>

    <section class="card tr-card tr-accent-top tr-card-scroll">
      <div class="ch">
        <h3>Start New Mentorship</h3>
        <span class="meta">6-week cycle</span>
      </div>
      <div class="tr-book-body">
        ${active.length >= DEV_LAB_MAX_ACTIVE ? `<div class="notice">Both mentorship slots are full (${DEV_LAB_MAX_ACTIVE}/${DEV_LAB_MAX_ACTIVE}). Withdraw a pairing to start a new one.</div>` : ''}
        <div class="tr-book-sec">
          <div class="caps dim mb-xs">Mentee (Age ≤ ${DEV_LAB_MAX_AGE})</div>
          ${mentees.length
            ? select('lab-mentee', mentees.map(p => [p.id, `${p.name} (${ROLE_SHORT[p.role]}, ${p.age}y, OVR ${overall(p)})`]), labDraft.menteeId, 'class="tr-sel-full"')
            : '<span class="dim small">No eligible young players (age ≤ 20) available.</span>'}
        </div>
        <div class="tr-book-sec">
          <div class="caps dim mb-xs">Experienced Mentor</div>
          ${mentors.length
            ? select('lab-mentor', mentors.map(p => {
              const pTag = personaKnown(W, p) ? ` · ${personalityProfile(p).label}` : '';
              return [p.id, `${p.name} (${ROLE_SHORT[p.role]}, ${p.age}y${pTag})`];
            }), labDraft.mentorId, 'class="tr-sel-full"')
            : '<span class="dim small">No eligible mentors available.</span>'}
        </div>
        <div class="tr-book-sec">
          <div class="caps dim mb-xs">Mentorship Track</div>
          <div class="tr-track-grid">${trackCards}</div>
        </div>
        ${labDraft.trackId === 'champ_mastery' ? `<div class="tr-book-sec">
          <div class="caps dim mb-xs">Target Champion</div>
          ${teachable.length
            ? select('lab-champ', teachable.map(cid => [cid, `${CHAMPS[cid].name} (${MASTERY(selMentor.prof[cid])} → ${MASTERY(selMentee.prof[cid])})`]), labDraft.champId, 'class="tr-sel-full"')
            : '<span class="dim small warn">This mentor has no champion with a &gt;3% mastery lead.</span>'}
        </div>` : ''}
        ${preview ? `<div class="tr-risk-box ${preview.warnings.length ? 'has-warn' : ''}">
          <div class="row between mb-xs">
            <span class="caps dim">Compatibility &amp; Risk</span>
            <span class="pill ${bandCls}">${esc(preview.band)} · ${preview.score}/100</span>
          </div>
          ${bar(preview.score, bandColor, '100%')}
          <div class="small" style="margin-top:8px">${esc(preview.expectedSummary)}</div>
          ${preview.warnings.length ? `<div class="tr-risk-warns">${preview.warnings.map(w => `<div class="small">⚠ ${esc(w)}</div>`).join('')}</div>` : '<div class="dim small" style="margin-top:4px">✓ No negative personality rub-off risks detected.</div>'}
        </div>` : ''}
        <button type="button" class="btn btn-primary tr-full-btn" id="lab-launch-btn" ${canLaunch ? '' : 'disabled'}>Launch 6-Week Mentorship</button>
      </div>
    </section>
  </div>`;
}

export function training(el, [tab] = []) {
  const W = state.W, u = userTeam(W);
  const upCnt = upcomingScrims(W, u.id).length;
  const labCnt = activeLabPlayers(W, u).length;
  const tabs = [
    ['schedule', 'Schedule & Prep', null],
    ['scrims', 'Scrims & Analytics', upCnt ? `${upCnt}` : null],
    ['individual', 'Individual & SoloQ', null],
    ['devlab', 'Dev Lab (Mentorship)', `${labCnt}/${DEV_LAB_MAX_ACTIVE}`],
  ];
  if (tabs.some(t => t[0] === tab)) trainTab = tab; // #/training/<tab>
  const body = trainTab === 'scrims'
    ? renderScrimsTab(W, u)
    : trainTab === 'individual'
      ? renderIndividualTab(W, u)
      : trainTab === 'devlab'
        ? renderDevLabTab(W, u)
        : renderScheduleTab(W, u);

  el.innerHTML = `<div class="tr-shell"><div class="subtabs tr-subtabs">${tabs.map(([id, label, badge]) => `<button type="button" class="tr-subtab ${trainTab === id ? 'on' : ''}" data-tr-tab="${id}">${esc(label)}${badge ? `<span class="tr-tab-badge num">${esc(badge)}</span>` : ''}</button>`).join('')}</div>
    <div class="tr-wrap${trainTab === 'scrims' ? ' tr-wrap-scrims' : ''}">${body}</div></div>`;

  // Sub-tab switches
  on(el, '[data-tr-tab]', 'click', b => go(`#/training/${b.dataset.trTab}`));

  // Tab 1: quick book open slot
  on(el, '[data-quick-book]', 'click', b => {
    scrimDraft.slotKey = b.dataset.quickBook;
    go('#/training/scrims');
  });

  // Tab 1 & 2: cancel scrim
  on(el, '[data-scrim-cancel]', 'click', b => {
    const res = cancelScrim(W, +b.dataset.scrimCancel, u.id);
    toast(res.msg, !res.ok);
    rr();
  });

  // Tab 1 & 2: Auto-Book Scrims controls
  $('#auto-scrim-toggle', el)?.addEventListener('click', () => {
    const cur = getAutoScrimConfig(u);
    const next = setAutoScrimConfig(u, { enabled: !cur.enabled });
    if (next.enabled) {
      const res = autoBookUserScrims(W);
      toast(res.booked ? `Auto-Book ON — scheduled ${res.booked} scrim block${res.booked > 1 ? 's' : ''} this week.` : 'Auto-Book ON — staff will schedule scrims weekly.');
    } else {
      toast('Auto-Book Scrims turned OFF.');
    }
    rr();
  });
  on(el, '[data-auto-blocks]', 'click', b => { setAutoScrimConfig(u, { blocksPerWeek: +b.dataset.autoBlocks }); rr(); });
  on(el, '[data-auto-games]', 'click', b => { setAutoScrimConfig(u, { games: +b.dataset.autoGames }); rr(); });
  on(el, '[data-auto-lineup]', 'click', b => { setAutoScrimConfig(u, { lineup: b.dataset.autoLineup }); rr(); });
  on(el, '[data-auto-region]', 'click', b => {
    const cur = getAutoScrimConfig(u);
    const region = b.dataset.autoRegion;
    const has = cur.regionPool.includes(region);
    if (has && cur.regionPool.length <= 1) {
      toast('Keep at least one region in the Auto-Book pool.', true);
      return;
    }
    setAutoScrimConfig(u, { regionPool: has ? cur.regionPool.filter(r => r !== region) : [...cur.regionPool, region] });
    rr();
  });
  $('#auto-scrim-now', el)?.addEventListener('click', () => {
    const res = autoBookUserScrims(W, Math.random, { force: true });
    if (res.booked) {
      const names = res.bookings.map(b => team(W, b.teamA === u.id ? b.teamB : b.teamA)?.tag ?? '?').join(', ');
      toast(`Auto-booked ${res.booked} scrim block${res.booked > 1 ? 's' : ''} (vs ${names}).`);
    } else {
      toast(res.skippedReason === 'already_full' ? 'Weekly scrim target already filled.' : 'No open scrim slots available this week.', true);
    }
    rr();
  });

  // Tab 2: Visual Partner Picker + Slot Matrix
  on(el, '[data-pick-opp]', 'click', b => {
    scrimDraft.oppId = b.dataset.pickOpp;
    scrimDraft.slotKey = '';
    rr();
  });
  on(el, '[data-pick-slot]', 'click', b => {
    scrimDraft.slotKey = b.dataset.pickSlot;
    rr();
  });
  on(el, '[data-scrim-games]', 'click', b => { scrimDraft.games = +b.dataset.scrimGames; rr(); });
  on(el, '[data-scrim-lineup]', 'click', b => { scrimDraft.lineup = b.dataset.scrimLineup; rr(); });
  on(el, 'select[data-scrim-pick]', 'change', s => {
    const idx = +s.dataset.scrimPick;
    if (!Array.isArray(scrimDraft.picks)) scrimDraft.picks = ['', '', '', '', ''];
    scrimDraft.picks[idx] = s.value || '';
    rr();
  });
  $('#scrim-picks-clear', el)?.addEventListener('click', () => { scrimDraft.picks = ['', '', '', '', '']; rr(); });
  $('#book-scrim-btn', el)?.addEventListener('click', () => {
    const parsed = trParseSlotKey(scrimDraft.slotKey);
    if (!scrimDraft.oppId || !parsed) return toast('Select an opponent and open slot.', true);
    const picksA = (scrimDraft.picks ?? []).map(x => x || null);
    const res = bookScrim(W, {
      teamA: u.id,
      teamB: scrimDraft.oppId,
      year: parsed.year,
      day: parsed.day,
      slot: parsed.slot,
      games: scrimDraft.games,
      lineupA: scrimDraft.lineup,
      doctrineA: doctrineOfPlan(u.plan),
      ...(picksA.some(Boolean) ? { picksA } : {}),
    });
    toast(res.msg, !res.ok);
    if (res.ok) scrimDraft.slotKey = '';
    rr();
  });
  on(el, '[data-scrim-exp]', 'click', (row, e) => {
    if (e.target.closest('a, button')) return;
    const id = +row.dataset.scrimExp;
    expandedScrimId = expandedScrimId === id ? null : id;
    rr();
  });

  // Tab 4: click youth row to pick mentee
  on(el, '[data-pick-mentee]', 'click', row => {
    labDraft.menteeId = row.dataset.pickMentee;
    labDraft.champId = null;
    rr();
  });

  // Tab 3: Individual & SoloQ
  on(el, '[data-sqpreset]', 'click', b => {
    const id = b.dataset.sqpreset;
    if (id === 'custom') return;
    applyTeamSoloqPreset(W, id);
    toast(`Team SoloQ preset set to ${SOLOQ_POLICIES[id].label}.`);
    rr();
  });
  on(el, '[data-indiv-filter]', 'click', b => { indivFilter = b.dataset.indivFilter; rr(); });
  on(el, 'select[data-focus]', 'change', s => {
    const err = setFocus(W, s.dataset.focus, s.value);
    if (err) toast(err, true);
    rr();
  });
  on(el, 'select[data-sqchamp]', 'change', s => {
    const res = setSoloqPlan(W, s.dataset.sqchamp, { champ: s.value || null });
    if (!res.ok) toast(res.msg, true);
    rr();
  });
  on(el, '[data-sqstep]', 'click', b => {
    const pid = b.dataset.sqstep;
    const kind = b.dataset.kind;
    const delta = +b.dataset.delta;
    const p = W.players[pid];
    if (!p) return;
    const cur = getSoloqPlan(p, W);
    const [lo, hi] = SOLOQ_LIMITS[kind];
    const next = Math.max(lo, Math.min(hi, cur[kind] + delta));
    if (next === cur[kind]) return;
    const res = setSoloqPlan(W, pid, { [kind]: next });
    if (!res.ok) toast(res.msg, true);
    rr();
  });

  // Tab 4: Dev Lab (Mentorship)
  $('select[data-lab-mentee]', el)?.addEventListener('change', e => {
    labDraft.menteeId = e.target.value || null;
    labDraft.champId = null;
    rr();
  });
  $('select[data-lab-mentor]', el)?.addEventListener('change', e => {
    labDraft.mentorId = e.target.value || null;
    labDraft.champId = null;
    rr();
  });
  on(el, '[data-lab-track]', 'click', b => {
    labDraft.trackId = b.dataset.labTrack;
    labDraft.champId = null;
    rr();
  });
  $('select[data-lab-champ]', el)?.addEventListener('change', e => {
    labDraft.champId = e.target.value || null;
    rr();
  });
  on(el, '[data-labcancel]', 'click', b => {
    const r = cancelDevLab(W, b.dataset.labcancel);
    toast(r.msg, !r.ok);
    rr();
  });
  $('#lab-launch-btn', el)?.addEventListener('click', () => {
    const res = enrollMentorship(W, {
      mentorId: labDraft.mentorId,
      menteeId: labDraft.menteeId,
      trackId: labDraft.trackId,
      champId: labDraft.trackId === 'champ_mastery' ? labDraft.champId : null,
    }, u.id);
    toast(res.msg, !res.ok);
    if (res.ok) { labDraft.menteeId = null; labDraft.champId = null; }
    rr();
  });
}

// ================= Tactics (09) — Broadcast War-Room =================
const SLOTS_EN = ['top', 'jungle', 'mid', 'adc', 'support'];
const SLOT_BADGE = { top: ROLE_SHORT.Top, jungle: ROLE_SHORT.Jungle, mid: ROLE_SHORT.Mid, adc: ROLE_SHORT.Carry, support: ROLE_SHORT.Support };
const BP_POSTURE_TO_PLAN = { engage: 'aggressive', front_to_back: 'balanced', kite_back: 'defensive' };
let selectedTactSlot = null;

export function tactics(el) {
  const W = state.W, u = userTeam(W), plan = u.plan, fit = coachFit(u);
  plan.duties ??= {};
  plan.rules ??= [];
  W.playbooks ??= [];
  const docId = doctrineOfPlan(plan), doc = DOCTRINES[docId];
  const bp = resolvePlanBlueprint(plan);
  const hasBpOverrides = Boolean(plan.blueprint && Object.keys(plan.blueprint).length > 0);
  const slotOpts = SLOTS_EN.map(s => [s, SLOT_BADGE[s]]);
  const focusOpts = [['auto', 'Auto'], ...ROLES.map((r, i) => [r, SLOT_BADGE[SLOTS_EN[i]]])];
  const comfortPicks = u.starters.map(id => {
    const p = W.players[id];
    return CHAMP_IDS.slice().sort((a, b) => p.prof[b] - p.prof[a])[0];
  });
  const cFit = compFit(comfortPicks, docId);
  const fitClass = cFit >= 80 ? 'good' : cFit < 60 ? 'bad' : 'warn';
  const coachPill = fit.want
    ? (fit.fit
      ? `<span class="tact-pill good" title="Head coach prefers ${esc(PLAN_PRESETS[fit.want].name)}">Coach ${bonusPct(fit.dmg)} dmg</span>`
      : `<span class="tact-pill warn" title="Head coach prefers ${esc(PLAN_PRESETS[fit.want].name)}">Coach wants ${esc(PLAN_PRESETS[fit.want].name)}</span>`)
    : '<span class="tact-pill dim">No head coach</span>';
  const docSubline = `${doc.buffs} · Likes ${doc.likes.join(', ')}`;
  const pAttr = (p, k) => Math.round(p?.attrs?.[k] ?? p?.[k] ?? 50);

  const doctrineTabsHtml = DOCTRINE_IDS.map(id => {
    const d = DOCTRINES[id];
    const tag = d.beats ? `Beats ${DOCTRINES[d.beats].short}` : 'Neutral';
    return `<button type="button" class="tact-doc-btn ${id === docId ? 'on' : ''}" data-doctrine="${id}" title="${esc(d.summary)}">
      <span class="tact-doc-name">${esc(d.name)}</span>
      <span class="tact-doc-tag">${esc(tag)}</span>
    </button>`;
  }).join('');

  const playbooksHtml = W.playbooks.length
    ? W.playbooks.map(pb => `<span class="pb-item"><button type="button" class="chip tact-pb-chip" data-pb-load="${esc(pb.id)}" title="Load ${esc(pb.name)}">${esc(pb.name)}</button><button type="button" class="btn btn-ghost btn-xs tact-pb-del" data-pb-del="${esc(pb.id)}" aria-label="Delete ${esc(pb.name)}">×</button></span>`).join('')
    : '<span class="dim small">No saved playbooks yet.</span>';

  const rosterHtml = u.starters.map((id, i) => {
    const p = W.players[id], slot = SLOTS_EN[i], so = bp.slots[slot];
    const isSel = selectedTactSlot === slot;
    const topChamps = CHAMP_IDS.slice().sort((a, b) => p.prof[b] - p.prof[a]).slice(0, 3);
    const allyOpts = slotOpts.filter(([v]) => v !== slot);
    const posSub = so.position === 'bodyguard' ? select(`bpbg="${slot}"`, allyOpts, so.bodyguard_slot, 'class="tact-sub" aria-label="Bodyguard ally"') : '';
    const tgtSub = so.target === 'priority_slot' ? select(`bpprio="${slot}"`, slotOpts, so.priority_slot ?? 'adc', 'class="tact-sub" aria-label="Priority enemy slot"') : '';
    const ultSub = so.ult === 'sync_ally' ? select(`bpsync="${slot}"`, allyOpts, so.sync_slot ?? allyOpts[0][0], 'class="tact-sub" aria-label="Sync ally slot"') : '';

    const tmw = pAttr(p, 'teamwork'), dec = pAttr(p, 'decision'), pos = pAttr(p, 'positioning');
    let obedHtml = `<span class="tact-obed mono" title="Teamwork ${tmw} · Decision ${dec} · Positioning ${pos}">TMW ${tmw} · DEC ${dec} · POS ${pos}</span>`;
    if (so.ult === 'sync_ally' && tmw < 35) {
      obedHtml = `<span class="tact-obed is-warn mono" title="Low Teamwork (${tmw}) reduces ult sync reliability">⚠ Low TMW (${tmw})</span>`;
    } else if ((so.position === 'flank_north' || so.position === 'flank_south') && pos < 35) {
      obedHtml = `<span class="tact-obed is-warn mono" title="Low Positioning (${pos}) makes flanking risky">⚠ Low POS (${pos})</span>`;
    } else if ((so.target === 'priority_slot' || so.target === 'cc_target') && dec < 35) {
      obedHtml = `<span class="tact-obed is-warn mono" title="Low Decision (${dec}) delays target switching">⚠ Low DEC (${dec})</span>`;
    }

    return `<div class="tact-slot ${isSel ? 'is-selected' : ''}" data-slot-row="${slot}">
      <div class="tact-slot-head">
        <div class="tact-slot-id">
          ${select(`lane="${i}"`, ROLES.map((r, j) => [j, SLOT_BADGE[SLOTS_EN[j]]]), i, `class="tact-role-sel" aria-label="Swap role" title="${esc(roleTip(ROLES[i]))}"`)}
          <span class="tact-pname">${pLink(p)}</span>
          <span class="tact-champs">${topChamps.map(c => `<span class="tact-champ" title="${esc(CHAMPS[c].name)} (${MASTERY(p.prof[c])})">${champSprite(c, 20)}<b class="${MASTERY(p.prof[c]) === 'S' ? 'gold' : ''}">${MASTERY(p.prof[c])}</b></span>`).join('')}</span>
        </div>
        ${obedHtml}
      </div>
      <div class="tact-slot-grid">
        <label class="tact-ctl"><span>Map</span>${select(`duty="${slot}"`, ROLE_DUTIES, so.map_duty)}</label>
        <label class="tact-ctl"><span>Position</span><span class="tact-ctl-pair">${select(`bppos="${slot}"`, SLOT_POSITION_OPTIONS, so.position)}${posSub}</span></label>
        <label class="tact-ctl"><span>Target</span><span class="tact-ctl-pair">${select(`bptgt="${slot}"`, SLOT_TARGET_OPTIONS, so.target)}${tgtSub}</span></label>
        <label class="tact-ctl"><span>Ult</span><span class="tact-ctl-pair">${select(`bpult="${slot}"`, SLOT_ULT_OPTIONS, so.ult)}${ultSub}</span></label>
      </div>
    </div>`;
  }).join('');

  el.innerHTML = `<div class="tact-shell">
    <header class="tact-topbar">
      <div class="tact-docs" role="tablist" aria-label="Team Doctrine">${doctrineTabsHtml}</div>
      <div class="tact-meta-strip">
        <div class="tact-pills">
          <span class="tact-pill ${fitClass}">${kw(`Comfort fit ${cFit}%`, `${GLOSSARY['Comp Fit']} This number uses each starter’s best champion.`)}</span>
          ${coachPill}
          <span class="tact-pill dim">Staff ${coachRating(u)}/20</span>
        </div>
        <div class="tact-doc-sub dim" title="${esc(doc.summary)} · ${esc(docSubline)}">${esc(docSubline)}</div>
      </div>
      <div class="tact-actions">
        <label class="tact-act-lbl"><span>Preset</span>${select('preset', [['', 'Custom'], ...Object.entries(PLAN_PRESETS).map(([k, p]) => [k, p.name])], Object.keys(PLAN_PRESETS).find(k => PLAN_PRESETS[k].name === plan.name) ?? '')}</label>
        <button type="button" class="btn btn-secondary btn-xs" id="go-scrims">Scrims (${upcomingScrims(W, u.id).length}) →</button>
        <button type="button" class="btn btn-ghost btn-xs tact-reset" id="bp-reset" ${hasBpOverrides ? '' : 'disabled'}>Reset</button>
      </div>
    </header>

    <div class="tact-grid">
      <div class="tact-left">
        <section class="card tact-panel tact-board-card">
          <div class="tact-ch">
            <div class="tact-ch-l">
              <span class="tact-ch-dot"></span>
              <h3>Tactical Whiteboard · ${esc(doc.name)}</h3>
            </div>
            <div class="tact-ch-r">
              <span class="tact-badge ${hasBpOverrides ? 'is-custom' : ''}">${hasBpOverrides ? 'Custom overrides' : `${esc(doc.short)} default`}</span>
            </div>
          </div>
          <div class="tact-board-wrap">
            ${renderTacticsBoard({ bp, plan, starters: u.starters, players: W.players, selectedSlot: selectedTactSlot })}
          </div>
        </section>

        <section class="card tact-panel tact-dials-card">
          <div class="tact-dials">
            <div class="tact-dial"><span class="tact-dial-lbl">Spacing</span>${seg('bp-spacing', SPACING_OPTIONS, bp.spacing)}</div>
            <div class="tact-dial"><span class="tact-dial-lbl">Fight Posture</span>${seg('bp-posture', POSTURE_OPTIONS, bp.posture)}</div>
            <div class="tact-dial"><span class="tact-dial-lbl">Engage Patience</span>${seg('bp-patience', PATIENCE_OPTIONS, bp.engage_patience)}</div>
            <div class="tact-dial"><span class="tact-dial-lbl">Peel Priority</span>${seg('bp-peel', PEEL_OPTIONS, bp.peel_priority)}</div>
            <div class="tact-dial"><span class="tact-dial-lbl">Focus Convergence</span>${seg('bp-conv', CONVERGENCE_OPTIONS, bp.focus_convergence)}</div>
            <div class="tact-dial"><span class="tact-dial-lbl">Ult Discipline</span>${seg('combo', [['auto', 'Auto'], ['hold_R', 'Hold R']], plan.combo ?? 'auto')}</div>
            <div class="tact-dial tact-dial-wide"><span class="tact-dial-lbl">Team Focus</span>${seg('focus', focusOpts, plan.focus ?? 'auto')}</div>
          </div>
        </section>

        <section class="card tact-panel tact-rules-card">
          <div class="tact-ch tact-ch-sm">
            <h3>Conditional Auto-Pivots</h3>
            <span class="mono tact-rule-cnt">${plan.rules.length}/3</span>
          </div>
          <div class="tact-rules">
            ${RULE_TEMPLATES.map(r => {
              const onRule = plan.rules.includes(r.id);
              return `<button type="button" class="chip tact-rule-chip ${onRule ? 'on' : ''}" data-rule="${r.id}" aria-pressed="${onRule}">${onRule ? '✓ ' : '+ '}${esc(r.label)}</button>`;
            }).join('')}
          </div>
        </section>
      </div>

      <div class="tact-right">
        <section class="card tact-panel tact-roster-card">
          <div class="tact-ch">
            <h3>5-Slot Combat Orders</h3>
            <span class="dim small">${selectedTactSlot ? `Inspecting ${SLOT_BADGE[selectedTactSlot]}` : 'Select token or slot to focus'}</span>
          </div>
          <div class="tact-roster">${rosterHtml}</div>
        </section>

        <section class="card tact-panel tact-playbooks">
          <div class="tact-pb-top">
            <span class="caps dim">Playbooks</span>
            <input id="pb-name" type="text" placeholder="Save current plan as…" maxlength="32" aria-label="Playbook name">
            <button type="button" class="btn btn-secondary btn-xs" id="pb-save">Save</button>
          </div>
          <div class="tact-pb-list">${playbooksHtml}</div>
        </section>
      </div>
    </div>
  </div>`;

  const set = (k, v) => { plan[k] = v; plan.name = 'Custom'; rr(); };
  const setBp = (k, v) => { plan.blueprint = { ...(plan.blueprint ?? {}), [k]: v }; plan.name = 'Custom'; rr(); };
  const setSlotBp = (slot, patch) => {
    selectedTactSlot = slot;
    plan.blueprint ??= {};
    plan.blueprint.slots ??= {};
    plan.blueprint.slots[slot] = { ...(plan.blueprint.slots[slot] ?? {}), ...patch };
    plan.name = 'Custom';
    rr();
  };

  on(el, '[data-doctrine]', 'click', b => {
    const id = b.dataset.doctrine;
    plan.doctrine = id;
    plan.preset = DOCTRINES[id].preset;
    plan.name = 'Custom';
    rr();
  });
  for (const k of ['focus', 'combo']) on(el, `[data-${k}]:not(select)`, 'click', b => set(k, b.dataset[k]));
  on(el, '[data-bp-spacing]', 'click', b => setBp('spacing', b.dataset.bpSpacing));
  on(el, '[data-bp-posture]', 'click', b => {
    const v = b.dataset.bpPosture;
    plan.posture = BP_POSTURE_TO_PLAN[v] ?? 'balanced';
    setBp('posture', v);
  });
  on(el, '[data-bp-patience]', 'click', b => setBp('engage_patience', b.dataset.bpPatience));
  on(el, '[data-bp-peel]', 'click', b => {
    const v = b.dataset.bpPeel;
    plan.protect = v !== 'none';
    setBp('peel_priority', v);
  });
  on(el, '[data-bp-conv]', 'click', b => setBp('focus_convergence', b.dataset.bpConv));
  $('#bp-reset', el)?.addEventListener('click', () => { delete plan.blueprint; plan.name = 'Custom'; toast('Blueprint reset to doctrine defaults.'); rr(); });

  on(el, '[data-slot-select]', 'click', g => {
    const slot = g.dataset.slotSelect;
    selectedTactSlot = selectedTactSlot === slot ? null : slot;
    rr();
  });
  on(el, '[data-slot-row]', 'click', (row, e) => {
    const slot = row.dataset.slotRow;
    if (e.target.closest('select, a, button')) {
      if (selectedTactSlot !== slot) {
        selectedTactSlot = slot;
        el.querySelectorAll('[data-slot-row]').forEach(r => r.classList.toggle('is-selected', r.dataset.slotRow === slot));
        el.querySelectorAll('[data-slot-select]').forEach(t => t.classList.toggle('is-selected', t.dataset.slotSelect === slot));
      }
      return;
    }
    selectedTactSlot = selectedTactSlot === slot ? null : slot;
    rr();
  });

  on(el, 'select[data-duty]', 'change', s => {
    const slot = s.dataset.duty;
    selectedTactSlot = slot;
    plan.duties[slot] = s.value;
    if (plan.blueprint?.slots?.[slot]) plan.blueprint.slots[slot].map_duty = s.value;
    plan.name = 'Custom';
    rr();
  });
  on(el, 'select[data-bppos]', 'change', s => {
    const slot = s.dataset.bppos, v = s.value;
    const patch = { position: v };
    if (v === 'bodyguard') patch.bodyguard_slot = bp.slots[slot].bodyguard_slot && bp.slots[slot].bodyguard_slot !== slot ? bp.slots[slot].bodyguard_slot : (slot === 'adc' ? 'mid' : 'adc');
    setSlotBp(slot, patch);
  });
  on(el, 'select[data-bpbg]', 'change', s => setSlotBp(s.dataset.bpbg, { bodyguard_slot: s.value }));
  on(el, 'select[data-bptgt]', 'change', s => {
    const slot = s.dataset.bptgt, v = s.value;
    const patch = { target: v };
    if (v === 'priority_slot') patch.priority_slot = bp.slots[slot].priority_slot ?? 'adc';
    setSlotBp(slot, patch);
  });
  on(el, 'select[data-bpprio]', 'change', s => setSlotBp(s.dataset.bpprio, { priority_slot: s.value }));
  on(el, 'select[data-bpult]', 'change', s => {
    const slot = s.dataset.bpult, v = s.value;
    const patch = { ult: v };
    if (v === 'sync_ally') patch.sync_slot = bp.slots[slot].sync_slot && bp.slots[slot].sync_slot !== slot ? bp.slots[slot].sync_slot : SLOTS_EN.find(x => x !== slot);
    setSlotBp(slot, patch);
  });
  on(el, 'select[data-bpsync]', 'change', s => setSlotBp(s.dataset.bpsync, { sync_slot: s.value }));

  $('#pb-save', el)?.addEventListener('click', () => {
    const raw = $('#pb-name', el)?.value?.trim();
    const name = raw || `${doc.short} #${W.playbooks.length + 1}`;
    const snap = clonePlan(plan);
    const existing = W.playbooks.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (existing) { existing.name = name; existing.plan = snap; }
    else W.playbooks.push({ id: `pb_${Date.now()}_${W.playbooks.length}`, name, plan: snap });
    toast(`Saved playbook "${name}".`);
    rr();
  });
  on(el, '[data-pb-load]', 'click', b => {
    const pb = W.playbooks.find(x => x.id === b.dataset.pbLoad);
    if (!pb) return;
    u.plan = clonePlan(pb.plan);
    toast(`Loaded playbook "${pb.name}".`);
    rr();
  });
  on(el, '[data-pb-del]', 'click', b => {
    W.playbooks = W.playbooks.filter(x => x.id !== b.dataset.pbDel);
    toast('Playbook deleted.');
    rr();
  });
  on(el, '[data-rule]', 'click', b => {
    const id = b.dataset.rule;
    if (plan.rules.includes(id)) plan.rules = plan.rules.filter(x => x !== id);
    else if (plan.rules.length >= 3) return toast('At most 3 conditional rules.', true);
    else plan.rules = [...plan.rules, id];
    plan.name = 'Custom';
    rr();
  });
  $('#go-scrims', el)?.addEventListener('click', () => go('#/training/scrims'));
  $('select[data-preset]', el).onchange = e => { if (e.target.value) { u.plan = clonePlan(PLAN_PRESETS[e.target.value]); rr(); } };
  on(el, 'select[data-lane]', 'change', s => { const from = +s.dataset.lane, to = +s.value; [u.starters[from], u.starters[to]] = [u.starters[to], u.starters[from]]; rr(); });
}

// ================= Transfers (10, 10b) — Executive Transfer Dashboard =================
const mf = { role: '', region: '', nation: '', maxAge: 40, free: false, listed: false, bosman: false, realistic: false, q: '' };
let trFiltersOpen = false;
const interestPill = intr => {
  const cls = intr.tier === 'eager' ? 'good' : intr.tier === 'interested' ? 'hi' : intr.tier === 'unsure' ? '' : intr.tier === 'reluctant' ? 'warn' : 'bad';
  return `<span class="tag ${cls}" title="${esc(intr.primaryReason)}">${esc(intr.label)}</span>`;
};

function recruitRow(W, x, kind) {
  const k = knowledge(W, x.p), seller = team(W, x.p.teamId);
  const dims = { role: 'role', age: 'age', potential: 'potential', budget: 'budget', region: 'league' };
  return `<tr><td><span class="tm">${sprite(x.p.id, seller?.color ?? '#556', 22)} ${pLink(x.p)}</span></td><td class="dim small">${esc(roleLabel(x.p.role))} · age ${x.p.age}</td>
    <td class="n">${k.exact ? k.ability[0] : '<span class="dim" title="Scout to reveal ability">?</span>'}</td>
    <td class="n">${x.p.teamId ? money(askingPrice(W, x.p)) : '<span class="good">Free</span>'}</td><td class="n">${money(x.p.wage)}</td>
    <td class="dim small">${kind === 'near' ? `near: ${esc(x.dims.map(d => dims[d] ?? d).join(', '))}` : esc(x.p.region)}</td></tr>`;
}
function recruitmentPanel(W, u) {
  const rec = recruitmentOf(W, u), groups = recruitmentRecommendations(W, u);
  return `<section class="card mt"><div class="ch"><h3>Recruitment Focus</h3><span class="meta">${rec.briefs.length}/${MAX_BRIEFS} briefs · auto ${rec.autoScout ? `on (${MAX_AUTO_SCOUTS}/wk)` : 'off'}</span></div>
    <div class="pad-s"><div class="row wrap"><button class="btn btn-secondary btn-xs" id="add-brief" ${rec.briefs.length >= MAX_BRIEFS ? 'disabled' : ''}>Add brief</button>
      <button class="chip ${rec.autoScout ? 'on' : ''}" id="autoscout">Auto-scout</button><span class="dim small">Starts at most ${MAX_AUTO_SCOUTS} recommendations a week, only with cash.</span></div>
      ${rec.briefs.length ? groups.map(g => `<div class="mt"><div class="row between"><b>${esc(g.brief.name)}</b><span class="dim small">${g.brief.roles.map(r => ROLE_SHORT[r]).join(' · ')} · age ${g.brief.age[0]}–${g.brief.age[1]} · potential ${g.brief.potential[0]}+ · ${g.brief.budget ? money(g.brief.budget) : 'no fee cap'}</span></div>
        <h4 class="caps">Recommendations</h4>${g.recommendations.length ? `<table><tbody>${g.recommendations.map(x => recruitRow(W, x, 'rec')).join('')}</tbody></table>` : '<p class="dim small">No exact matches yet.</p>'}
        <h4 class="caps">Near matches</h4>${g.nearMatches.length ? `<table><tbody>${g.nearMatches.map(x => recruitRow(W, x, 'near')).join('')}</tbody></table>` : '<p class="dim small">No near matches.</p>'}
        <button class="btn btn-ghost btn-xs" data-del-brief="${g.brief.id}">Delete brief</button></div>`).join('') : '<p class="dim small">No saved briefs. Add role, age, potential and budget filters to get ranked market candidates.</p>'}</div></section>`;
}
function wireRecruitment(el, W, u) {
  $('#add-brief', el)?.addEventListener('click', () => {
    modal(`<div class="ch"><h3>New Recruitment Focus</h3></div><div class="mbody form">
      <label>Name <input id="bname" value="New brief"></label>
      <label>Roles <span class="chips">${ROLES.map(r => `<button type="button" class="chip on" data-brole="${r}">${roleLabel(r)}</button>`).join('')}</span></label>
      <label>Leagues <span class="chips">${REGIONS.map(r => `<button type="button" class="chip" data-bregion="${r}">${REGION_INFO[r].tag}</button>`).join('')}</span></label>
      <label>Age <input id="bagemin" type="number" min="15" max="35" value="17">–<input id="bagemax" type="number" min="15" max="35" value="23"></label>
      <label>Minimum potential <input id="bpot" type="number" min="40" max="99" value="65"></label>
      <label>Fee cap <input id="bbudget" type="number" min="0" step="1000" value="0"></label>
      <label>Priority ${select('bpriority', [['balanced', 'Balanced'], ['ready-now', 'Ready now'], ['upside', 'Upside']], 'balanced')}</label></div>
      <div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="bsave">Save brief</button></div>`, (m, close) => {
      const state = { roles: [...ROLES], regions: [] };
      on(m, '[data-brole]', 'click', b => { const r = b.dataset.brole, on = state.roles.includes(r); state.roles = on ? state.roles.filter(x => x !== r) : [...state.roles, r]; b.classList.toggle('on', !on); });
      on(m, '[data-bregion]', 'click', b => { const r = b.dataset.bregion, on = state.regions.includes(r); state.regions = on ? state.regions.filter(x => x !== r) : [...state.regions, r]; b.classList.toggle('on', !on); });
      m.querySelector('#bsave').onclick = () => {
        const r = saveBrief(W, u, { name: m.querySelector('#bname').value, roles: state.roles, regions: state.regions, age: [+m.querySelector('#bagemin').value, +m.querySelector('#bagemax').value], potential: [+m.querySelector('#bpot').value, 99], budget: +m.querySelector('#bbudget').value, priority: m.querySelector('select[data-bpriority]').value });
        close(); if (typeof r === 'string') toast(r, true); rr();
      };
    });
  });
  $('#autoscout', el)?.addEventListener('click', () => { setAutoScout(W, u, !recruitmentOf(W, u).autoScout); rr(); });
  on(el, '[data-del-brief]', 'click', b => { deleteBrief(W, u, b.dataset.delBrief); rr(); });
}

function transferHeader(W, u) {
  const win = transferWindow(W);
  const tBud = transferRoom(u), wBud = effectiveWageBudget(u), pay = payroll(W, u), wRoom = Math.max(0, wBud - pay);
  const wagePct = Math.round((pay / Math.max(1, wBud)) * 100);
  const weakest = u.starters
    .map((id, i) => ({ role: ROLES[i], ov: overall(W.players[id], ROLES[i]), name: W.players[id]?.name ?? '' }))
    .sort((a, b) => a.ov - b.ov)[0];
  const openOffers = W.offers.filter(o => o.status === 'open' && !o.kind).length;
  const activeScouts = Object.values(W.scouting ?? {}).filter(s => !s.done).length;
  const loaned = loanedOutPlayers(W, u).length;

  return `<section class="fin-kpis tx-kpis">
    <div class="card fin-kpi">
      <span class="caps dim">Transfer window</span>
      <div class="tx-win"><span class="tx-dot ${win.open ? 'open' : 'closed'}"></span><b class="disp xl ${win.open ? 'good' : 'warn'}">${win.open ? 'OPEN' : 'CLOSED'}</b></div>
      <span class="small dim">${win.open ? `${esc(win.name)} · ${win.daysLeft}d left` : `Opens in ${win.nextIn} days`}</span>
    </div>
    <div class="card fin-kpi">
      <span class="caps dim">Transfer budget</span>
      <b class="disp xl num ${u.cash < 0 ? 'bad' : 'good'}">${money(tBud)}</b>
      <span class="small dim">${u.cash < 0 ? 'Embargoed (cash < $0)' : `Cash ${money(u.cash)}`}</span>
    </div>
    <div class="card fin-kpi">
      <span class="caps dim">Wage room</span>
      <b class="disp xl num ${wRoom < 20000 ? 'warn' : ''}">${money(wRoom)}<span class="small dim">/yr</span></b>
      ${bar(wagePct, wagePct > 95 ? 'var(--c-bad)' : wagePct > 85 ? 'var(--c-warn)' : 'var(--c-blue)')}
      <span class="small dim">${wagePct}% of ${money(wBud)} budget</span>
    </div>
    <div class="card fin-kpi">
      <span class="caps dim">Priority need</span>
      <b class="disp xl">${weakest ? `${ROLE_SHORT[weakest.role]} <span class="warn num">${weakest.ov}</span>` : '—'}</b>
      <span class="small dim">Squad ${u.players.length}/${FIRST_TEAM_MAX} first · ${loaned} loaned</span>
    </div>
    <div class="card fin-kpi">
      <span class="caps dim">Market activity</span>
      <b class="disp xl num">${openOffers} <span class="small dim">offer${openOffers === 1 ? '' : 's'}</span></b>
      <span class="small dim">${activeScouts} scouting · ${W.shortlist.length} shortlisted</span>
    </div>
  </section>`;
}

const wtf = { q: '', region: '', year: '', kind: '', paid: false, cross: false, mine: false };

export function transfers(el, args, sub) {
  const W = state.W, u = userTeam(W);
  if (sub === 'offers') return offersView(el, W, u);
  if (sub === 'world') return worldTransfersView(el, W, u);
  const weakest = u.starters
    .map((id, i) => ({ role: ROLES[i], ov: overall(W.players[id], ROLES[i]) }))
    .sort((a, b) => a.ov - b.ov)[0];
  const pool = sub === 'shortlist' ? W.shortlist.map(id => W.players[id]).filter(Boolean)
    : Object.values(W.players).filter(p => !p.retired && p.teamId !== u.id && (!mf.role || p.role === mf.role) && (!mf.region || p.region === mf.region) && (!mf.nation || nationalityOf(p) === mf.nation) && p.age <= mf.maxAge && (!mf.free || !p.teamId) && (!mf.listed || p.listed) && (!mf.bosman || canPreContract(W, p, u)) && (!mf.q || p.name.toLowerCase().includes(mf.q.toLowerCase())));
  const nations = [...new Set(Object.values(W.players).filter(p => p && !p.retired && p.teamId !== u.id).map(nationalityOf))].sort((a, b) => a.localeCompare(b));
  const allRows = pool.map(p => {
    const k = knowledge(W, p), seller = team(W, p.teamId), intr = playerInterest(W, p, u);
    return {
      p, id: p.id, name: p.name, team: seller?.tag ?? 'FA', seller, role: p.role, age: p.age,
      ab: k.exact ? k.ability[0] : -1, abTxt: k.exact ? `${k.ability[0]}` : '<span class="dim" title="Scout to reveal ability">?</span>',
      pot: p.potential ?? 60,
      intrScore: intr.score, intr,
      end: p.teamId ? p.contractEnd : 0, price: p.teamId ? askingPrice(W, p) : 0, wage: p.wage, k,
    };
  });
  const rows = sub === 'market' && mf.realistic ? allRows.filter(r => r.intr.willing) : allRows;
  const trActiveCount = (mf.role ? 1 : 0) + (mf.region ? 1 : 0) + (mf.nation ? 1 : 0) + (mf.maxAge < 40 ? 1 : 0) + (mf.realistic ? 1 : 0) + (mf.free ? 1 : 0) + (mf.listed ? 1 : 0) + (mf.bosman ? 1 : 0);
  el.innerHTML = `<div class="pad">
    ${transferHeader(W, u)}
    ${sub === 'market' ? recruitmentPanel(W, u) : ''}
    ${sub === 'market' ? `<div class="filters mt"><input type="search" id="q" placeholder="Search players" value="${esc(mf.q)}" aria-label="Search players"><button type="button" class="btn btn-secondary m-filt-btn${trFiltersOpen ? ' open' : ''}" id="tr-filt-tog" aria-expanded="${trFiltersOpen}">Filters <span class="m-filt-count">${trActiveCount || ''}</span> ▾</button><div class="m-filt-body${trFiltersOpen ? ' open' : ''}" id="tr-filt-body">${select('frole', [['', 'All roles'], ...ROLES.map(r => [r, roleLabel(r)])], mf.role)}${select('fregion', [['', 'All leagues'], ...REGIONS.map(r => [r, REGION_INFO[r].tag])], mf.region)}${select('fnation', [['', 'All nationalities'], ...nations.map(n => [n, n])], mf.nation, 'aria-label="Filter by nationality"')}${select('fage', [[40, 'Any age'], [19, 'Age ≤ 19'], [22, 'Age ≤ 22'], [25, 'Age ≤ 25']], mf.maxAge)}
      <button class="chip ${mf.realistic ? 'on' : ''}" id="freal" title="Show only players willing to discuss a move">Realistic targets</button>
      <button class="chip ${mf.free ? 'on' : ''}" id="ffree">Free agents</button>
      <button class="chip ${mf.listed ? 'on' : ''}" id="flisted">Listed</button>
      <button class="chip ${mf.bosman ? 'on' : ''}" id="fbosman">Bosman ($0)</button>
      ${weakest ? `<button class="chip ${mf.role === weakest.role ? 'on' : ''}" id="fneed">Need: ${ROLE_SHORT[weakest.role]}</button>` : ''}</div></div>` : '<div class="mt"></div>'}
    ${card(sub === 'shortlist' ? 'Shortlist' : 'Transfer market', `${rows.length} players · scouting ${money(SCOUT_COST)} (${scoutDays(u)}d)`, rows.length ? `<div class="m-swipe-hint">Swipe table for stats, value &amp; actions →</div><div class="scroll">${table(`mkt-${sub}`, [
      { key: 'name', label: 'Player', fmt: r => `<span class="tm">${sprite(r.id, r.seller?.color ?? '#556', 24)} ${flagIcon(nationalityOf(r.p), 18)} ${pLink(r.p)} ${r.p.listed ? '<span class="pill">Listed</span>' : ''}${r.p.sig ? `<span class="pill hi">Sig${sigLevel(r.p) > 1 ? ` ${['', 'I', 'II', 'III'][sigLevel(r.p)]}` : ''}</span>` : ''}${canPreContract(W, r.p, u) ? '<span class="pill">Bosman</span>' : ''}${r.seller && r.seller.cash < 0 ? '<span class="tag good">Sale</span>' : ''}${r.seller && isRivalry(W, u.id, r.seller.id) ? '<span class="tag bad">Rival</span>' : ''}</span>` },
      { key: 'team', label: 'Club' }, { key: 'role', label: 'Role', fmt: r => roleLabel(r.role) }, { key: 'age', label: 'Age', n: 1 },
      { key: 'ab', label: 'Ability', n: 1, fmt: r => `${r.abTxt}${r.k.scouting ? ' <span class="dim small">scouting</span>' : ''}` },
      { key: 'pot', label: 'Pot', n: 1, fmt: r => potGrade(r.p) },
      { key: 'intrScore', label: 'Interest', fmt: r => interestPill(r.intr) },
      { key: 'end', label: 'Ends', n: 1, fmt: r => (r.end ? `<span class="${r.end <= W.year ? 'warn' : 'dim'}">${r.end}</span>` : '<span class="good">FA</span>') },
      { key: 'price', label: 'Asking', n: 1, fmt: r => (r.p.teamId ? money(r.price) : '<span class="good">Free</span>') },
      { key: 'wage', label: 'Wage', n: 1, fmt: r => money(r.wage) },
      { key: 'act', label: '', fmt: r => `<button class="btn btn-ghost btn-xs" data-star="${r.id}" aria-label="Shortlist">${W.shortlist.includes(r.id) ? '★' : '☆'}</button>${r.k.exact || r.k.scouting ? '' : `<button class="btn btn-ghost btn-xs" data-scout="${r.id}">Scout</button>`}<a class="btn btn-secondary btn-xs" href="#/negotiate/${r.id}">${r.p.teamId ? (canPreContract(W, r.p, u) ? 'Approach' : 'Bid') : 'Sign'}</a>` },
    ], rows, { defaultSort: { key: 'ab', dir: -1 }, limit: 250 })}</div>` : `<div class="pad-s">${empty(sub === 'shortlist' ? 'Your shortlist is empty' : 'No players match these filters', sub === 'shortlist' ? 'Star players on the market to track them here.' : 'Loosen the filters to see more players.')}</div>`)}</div>`;
  wireTables(el, rr);
  if (sub === 'market') wireRecruitment(el, W, u);
  if (sub === 'market') {
    $('#tr-filt-tog', el)?.addEventListener('click', () => {
      trFiltersOpen = !trFiltersOpen;
      const tog = $('#tr-filt-tog', el);
      const body = $('#tr-filt-body', el);
      tog?.classList.toggle('open', trFiltersOpen);
      tog?.setAttribute('aria-expanded', String(trFiltersOpen));
      body?.classList.toggle('open', trFiltersOpen);
    });
    $('#q', el).onchange = e => { mf.q = e.target.value; rr(); };
    $('select[data-frole]', el).onchange = e => { mf.role = e.target.value; rr(); };
    $('select[data-fregion]', el).onchange = e => { mf.region = e.target.value; rr(); };
    $('select[data-fnation]', el).onchange = e => { mf.nation = e.target.value; rr(); };
    $('select[data-fage]', el).onchange = e => { mf.maxAge = +e.target.value; rr(); };
    $('#freal', el).onclick = () => { mf.realistic = !mf.realistic; rr(); };
    $('#ffree', el).onclick = () => { mf.free = !mf.free; rr(); };
    $('#flisted', el).onclick = () => { mf.listed = !mf.listed; rr(); };
    $('#fbosman', el).onclick = () => { mf.bosman = !mf.bosman; rr(); };
    $('#fneed', el)?.addEventListener('click', () => { mf.role = mf.role === weakest.role ? '' : weakest.role; rr(); });
  }
  on(el, '[data-star]', 'click', b => { toggleShortlist(W, b.dataset.star); rr(); });
  on(el, '[data-scout]', 'click', b => { const e = scout(W, b.dataset.scout); toast(e ?? `Scouting started — added to shortlist. Report in ${scoutDays(u)} days.`, !!e); rr(); });
}
function offersView(el, W, u) {
  const open = W.offers.filter(o => o.status === 'open' && !o.kind), recentClosed = W.offers.filter(o => o.status !== 'open' && !o.kind).slice(-8).reverse();
  const listed = allPlayers(W, u).filter(p => p.listed), loaned = loanedOutPlayers(W, u);
  el.innerHTML = `<div class="pad">
    ${transferHeader(W, u)}
    <div class="split-wide mt">
    <div class="stack">
    ${card('Offers for your players', `${open.length} open · counter-offer to push fees higher`, open.length ? `<table><thead><tr><th>Player</th><th>From</th><th class="n">Fee</th><th class="n">Their wage</th><th>Expires</th><th></th></tr></thead><tbody>${open.map(o => { const p = W.players[o.pid]; return `<tr><td>${pLink(p)} <span class="dim">${roleLabel(p.role)} · ${overall(p)}</span></td><td>${tLink(team(W, o.from))}</td><td class="n">${money(o.fee)}</td><td class="n">${money(o.wage)}</td><td class="warn">${o.expires - W.day}d</td><td class="row"><button class="btn btn-ghost btn-xs" data-rej="${o.id}">Reject</button><button class="btn btn-secondary btn-xs" data-cnt="${o.id}" data-mult="1.15" ${o.countered ? 'disabled' : ''}>+15%</button><button class="btn btn-secondary btn-xs" data-cnt="${o.id}" data-mult="1.30" ${o.countered ? 'disabled' : ''}>+30%</button><button class="btn btn-primary btn-xs" data-acc="${o.id}">Accept</button></td></tr>`; }).join('')}</tbody></table>` : `<div class="pad-s">${empty('No open offers', 'Transfer-list a player on the Contracts screen to draw bids.')}</div>`)}
    ${recentClosed.length ? card('Recent', '', `<table><tbody>${recentClosed.map(o => `<tr><td>${esc(W.players[o.pid]?.name)}</td><td>${esc(team(W, o.from)?.name)}</td><td class="n">${money(o.fee)}</td><td class="${o.status === 'accepted' ? 'good' : 'dim'}">${o.status}</td></tr>`).join('')}</tbody></table>`) : ''}
    </div>
    <div class="stack">
    ${card('Transfer list', `${listed.length} listed`, listed.length ? `<table><tbody>${listed.map(p => `<tr><td>${pLink(p)}</td><td class="n">${money(marketValue(W, p))}</td><td><button class="btn btn-ghost btn-xs" data-unlist="${p.id}">Unlist</button></td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('Nobody listed', 'Listed players draw more and cheaper bids.')}</div>`)}
    ${card('Loaned out', `${loaned.length} active · 70% wages covered · +25% dev`, loaned.length ? loanedOutTable(W, u, loaned, true) : `<div class="pad-s">${empty('No players out on loan', 'Loan non-starters from Squad › Contracts for stage time and wage relief.')}</div>`)}
    </div></div></div>`;
  on(el, '[data-acc]', 'click', b => { const e = acceptOffer(W, b.dataset.acc); toast(e ?? 'Transfer completed.', !!e); rr(); });
  on(el, '[data-rej]', 'click', b => { rejectOffer(W, b.dataset.rej); rr(); });
  on(el, '[data-cnt]', 'click', b => {
    const o = W.offers.find(x => x.id === b.dataset.cnt);
    if (!o) return;
    const r = counterIncomingOffer(W, o.id, Math.round(o.fee * +b.dataset.mult));
    toast(r.msg, !r.ok);
    rr();
  });
  on(el, '[data-unlist]', 'click', b => { transferList(W, b.dataset.unlist, false); rr(); });
  on(el, '[data-recall]', 'click', b => { const r = recallLoan(W, b.dataset.recall); toast(r.msg, !r.ok); rr(); });
}

function worldTransfersView(el, W, u) {
  const allRows = [];
  for (const p of Object.values(W.players ?? {})) {
    if (!p?.transfers?.length) continue;
    for (let i = 0; i < p.transfers.length; i++) {
      const tr = p.transfers[i];
      const fromT = tr.fromId ? team(W, tr.fromId) : null;
      const toT = tr.toId ? team(W, tr.toId) : null;
      const fromReg = fromT?.region ?? null;
      const toReg = toT?.region ?? null;
      const primaryReg = toReg ?? fromReg ?? p.region ?? '';
      const cross = !!(fromReg && toReg && fromReg !== toReg);
      const fromRegTag = fromReg ? (REGION_INFO[fromReg]?.tag ?? fromReg) : null;
      const toRegTag = toReg ? (REGION_INFO[toReg]?.tag ?? toReg) : null;
      const regTag = cross ? `${fromRegTag} → ${toRegTag}` : (REGION_INFO[primaryReg]?.tag ?? primaryReg ?? '—');
      allRows.push({
        p,
        pid: p.id,
        name: p.name,
        role: p.role,
        age: p.age,
        year: tr.year ?? W.year,
        day: tr.day ?? 0,
        dateKey: (tr.year ?? 0) * 400 + (tr.day ?? 0),
        fromId: tr.fromId ?? null,
        toId: tr.toId ?? null,
        fromT,
        toT,
        from: tr.from ?? (fromT?.name ?? 'Free Agent'),
        to: tr.to ?? (toT?.name ?? 'Free Agent'),
        fromReg,
        toReg,
        region: primaryReg,
        regTag,
        cross,
        kind: tr.kind ?? (tr.fee ? 'transfer' : 'free'),
        fee: tr.fee ?? 0,
        wage: tr.wage ?? 0,
      });
    }
  }

  const years = [...new Set(allRows.map(r => r.year))].sort((a, b) => b - a);
  const q = wtf.q.trim().toLowerCase();
  const rows = allRows.filter(r => {
    if (wtf.region && r.toReg !== wtf.region && r.fromReg !== wtf.region && r.region !== wtf.region) return false;
    if (wtf.year && String(r.year) !== String(wtf.year)) return false;
    if (wtf.kind && r.kind !== wtf.kind) return false;
    if (wtf.paid && !(r.fee > 0)) return false;
    if (wtf.cross && !r.cross) return false;
    if (wtf.mine && r.fromId !== u.id && r.toId !== u.id) return false;
    if (q && !`${r.name} ${r.from} ${r.to} ${r.regTag}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const totalFees = rows.reduce((n, r) => n + (r.fee || 0), 0);
  const paidCount = rows.filter(r => r.fee > 0).length;
  const biggest = rows.reduce((best, r) => (r.fee > (best?.fee ?? 0) ? r : best), null);

  const kindMeta = [
    ['', 'All types'],
    ['transfer', 'Transfer'],
    ['free', 'Free'],
    ['pre-contract', 'Bosman'],
    ['loan', 'Loan'],
    ['swap', 'Swap'],
    ['release', 'Released'],
    ['expired', 'Expired'],
  ];
  const clubCell = (tObj, fallback) => (tObj
    ? `<a class="tm" href="#/team/${tObj.id}">${crest(tObj, 16)} <span>${esc(tObj.name)}</span></a>`
    : `<span class="dim">${esc(fallback)}</span>`);
  const kindCls = k => (k === 'transfer' ? 'hi' : k === 'pre-contract' || k === 'loan' ? 'blue' : k === 'release' || k === 'expired' ? 'dim' : '');

  const metaLine = [
    `${rows.length} move${rows.length === 1 ? '' : 's'}`,
    paidCount ? `${paidCount} paid · ${money(totalFees)} total` : null,
    biggest ? `Top deal: ${esc(biggest.name)} (${money(biggest.fee)})` : null,
  ].filter(Boolean).join(' · ');

  el.innerHTML = `<div class="pad">
    ${transferHeader(W, u)}
    <div class="filters mt">
      <input type="search" id="wtq" placeholder="Search player or club" value="${esc(wtf.q)}" aria-label="Search world transfers">
      ${select('wtreg', [['', 'All regions'], ...REGIONS.map(r => [r, REGION_INFO[r].tag])], wtf.region)}
      ${select('wtyr', [['', 'All years'], ...years.map(y => [y, y])], wtf.year)}
      ${select('wtkind', kindMeta, wtf.kind)}
      <button class="chip ${wtf.paid ? 'on' : ''}" id="wtpaid">Paid fees</button>
      <button class="chip ${wtf.cross ? 'on' : ''}" id="wtcross">Cross-region</button>
      <button class="chip ${wtf.mine ? 'on' : ''}" id="wtmine">My club</button>
    </div>
    ${card('World transfers', metaLine, rows.length ? `<div class="scroll">${table('world-tx', [
      { key: 'dateKey', label: 'Date', fmt: r => `<span class="num small dim" style="white-space:nowrap">${fmtDate(r.year, r.day, { day: 'numeric', month: 'short' })} ${r.year}</span>` },
      { key: 'regTag', label: 'Region', fmt: r => `<span class="${r.cross ? 'pill hi' : 'tag'}" style="white-space:nowrap">${esc(r.regTag)}</span>` },
      { key: 'name', label: 'Player', fmt: r => `<span class="tm">${sprite(r.pid, r.toT?.color ?? r.fromT?.color ?? '#556', 22)} ${flagIcon(nationalityOf(r.p), 16)} ${pLink(r.p)} <span class="dim small">${ROLE_SHORT[r.role] ?? r.role} · ${r.age}</span></span>` },
      { key: 'from', label: 'From', fmt: r => clubCell(r.fromT, r.from) },
      { key: 'to', label: 'To', fmt: r => clubCell(r.toT, r.to) },
      { key: 'kind', label: 'Type', fmt: r => `<span class="pill ${kindCls(r.kind)}">${esc(TRANSFER_KIND_LABEL[r.kind] ?? r.kind)}</span>` },
      { key: 'fee', label: 'Fee', n: 1, fmt: r => (r.fee > 0 ? `<b class="num gold">${money(r.fee)}</b>` : '<span class="dim small">Free</span>') },
      { key: 'wage', label: 'Wage', n: 1, fmt: r => (r.wage > 0 ? `<span class="num">${money(r.wage)}</span>` : '<span class="dim">—</span>') },
    ], rows, { me: r => r.fromId === u.id || r.toId === u.id, defaultSort: { key: 'dateKey', dir: -1 }, limit: 350 })}</div>` : `<div class="pad-s">${empty('No transfers recorded yet', allRows.length ? 'Loosen the filters to see more moves.' : 'Completed club transfers, free-agent signings, loans, and expiries across all regions will appear here.')}</div>`)}
  </div>`;

  wireTables(el, rr);
  $('#wtq', el).onchange = e => { wtf.q = e.target.value; rr(); };
  $('select[data-wtreg]', el).onchange = e => { wtf.region = e.target.value; rr(); };
  $('select[data-wtyr]', el).onchange = e => { wtf.year = e.target.value; rr(); };
  $('select[data-wtkind]', el).onchange = e => { wtf.kind = e.target.value; rr(); };
  $('#wtpaid', el).onclick = () => { wtf.paid = !wtf.paid; rr(); };
  $('#wtcross', el).onclick = () => { wtf.cross = !wtf.cross; rr(); };
  $('#wtmine', el).onclick = () => { wtf.mine = !wtf.mine; rr(); };
}

// Negotiation: fee with the club (counter-offers, 3 attempts, optional part-exchange), then the player's terms.
export function negotiate(el, [pid]) {
  const W = state.W, u = userTeam(W), p = W.players[pid];
  if (!p) return go('#/transfers/market');
  const host = p.loan ? team(W, p.teamId) : null;
  const seller = p.loan?.from ? team(W, p.loan.from) : team(W, p.teamId);
  const neg = W.negotiations[pid], k = knowledge(W, p);
  const intr = playerInterest(W, p, u);
  const stage = !seller || neg?.stage === 'terms' ? 'terms' : 'fee';
  const st = negState[pid] ??= { fee: seller ? Math.round(askingPrice(W, p) * 0.85 / 1000) * 1000 : 0, swap: '', wage: playerAsk(p, u), years: 2, bonus: 0, promises: [], msg: '' };
  const l = termsLikelihood(W, p, u, st);
  el.innerHTML = `<div class="pad split-wide">
    <section class="card"><div class="pp-head">${sprite(p.id, seller?.color ?? '#556', 72)}<div><span class="caps">${roleLabel(p.role)} · age ${p.age} · ${esc(p.region)}</span><h2 class="disp xl">${esc(p.name)}</h2>${tLink(seller)}${host && host.id !== seller?.id ? `<div class="dim small">On loan at ${tLink(host)}</div>` : ''}</div></div>
      <div class="pad-s"><div class="kv"><span>Ability</span><b>${k.exact ? k.ability[0] : '<span class="dim">Unscouted (?)</span>'}</b></div>
      <div class="kv"><span>Transfer interest</span><span>${interestPill(intr)}</span></div>
      <p class="small ${intr.willing ? 'dim' : 'bad'}" style="margin:2px 0 8px">${esc(intr.primaryReason)}</p>
      <div class="kv"><span>Value</span><b>${money(valueOf(p))}</b></div>${seller ? `<div class="kv"><span>Asking price</span><b>${money(askingPrice(W, p))}</b></div>` : ''}<div class="kv"><span>Current wage</span><b>${money(p.wage)}</b></div><div class="kv"><span>Contract to</span><b>${p.contractEnd}</b></div>
      <div class="kv"><span>Traits</span><b>${k.exact ? (p.traits.map(esc).join(', ') || '—') : '<span class="dim">Scout to reveal</span>'}</b></div>
      ${agentLine(W, p)}${k.exact ? '' : `<p class="dim small">Estimates narrow as your scouts watch the player. ${W.scouting[pid] ? 'Scouting in progress.' : `<button class="btn btn-ghost" id="sc">Scout (${money(SCOUT_COST)})</button>`}</p>`}</div></section>
    <section class="card"><div class="ch"><h3>${stage === 'fee' ? 'Step 1 · Fee' : 'Step 2 · Player terms'}</h3><span class="meta">${seller ? `Attempts left ${neg?.attempts ?? 3}` : 'Free agent: no fee'}</span></div>
      <div class="pad-s form">${stage === 'fee' ? `
        ${host && seller && host.id !== seller.id ? `<div class="notice"><b>Loaned player:</b> You are negotiating with parent club <b>${esc(seller.name)}</b>. Completing this transfer ends ${esc(p.name)}'s loan at ${esc(host.name)} immediately.</div>` : ''}
        ${!intr.willing ? `<div class="notice bad"><b>Agent warning:</b> ${esc(intr.primaryReason)} You can still submit a bid to ${esc(seller?.name ?? 'their club')}, but ${esc(p.name)} will refuse contract talks even if a fee is agreed.</div>` : ''}
        <label>Fee <b class="num">${money(st.fee)}</b><input type="range" id="fee" min="0" max="${Math.max(askingPrice(W, p) * 2, 10000)}" step="1000" value="${st.fee}"></label>
        <label>Part-exchange (trade) ${select('swap', [['', 'None'], ...teamPlayers(W, u).filter(q => !u.starters.includes(q.id) && !q.loan).map(q => [q.id, `${q.name} · ${roleLabel(q.role)} · ${money(valueOf(q))}`])], st.swap)}</label>
        <div class="row wrap"><button class="btn btn-primary" id="bid">Submit bid</button>${canPreContract(W, p, u) ? `<button class="btn btn-secondary" id="bosman" ${!intr.willing ? 'disabled title="Player refuses to enter talks"' : ''}>Pre-contract ($0 · joins next year)</button>` : ''}<span class="dim small">Budget ${money(transferRoom(u))}${seller && isRivalry(W, u.id, seller.id) ? ' · <b class="bad">Rival (+25%)</b>' : ''}${seller && seller.cash < 0 ? ' · <b class="good">Cash-strapped seller</b>' : ''}</span></div>`
        : !intr.willing ? `<div class="notice bad"><b>Talks Refused</b><p style="margin:6px 0 0">${esc(intr.primaryReason)}</p><p class="dim small" style="margin:6px 0 0">Raise your club reputation, climb to a higher division, or revisit if ${esc(p.name)} becomes unsettled or transfer-listed.</p></div>`
        : `<label>Length ${seg('years', [[1, '1 year'], [2, '2 years'], [3, '3 years']], st.years)}</label>
        <label>Wage per year <b class="num">${money(st.wage)}</b><input type="range" id="wage" min="5000" max="${playerAsk(p, u) * 2}" step="500" value="${st.wage}"></label>
        <label>Signing bonus <b class="num">${money(st.bonus)}</b><input type="range" id="bonus" min="0" max="${Math.max(0, Math.min(u.cash, playerAsk(p, u) * 2))}" step="1000" value="${st.bonus}"></label>
        <label>Promises <span class="chips">${Object.entries(PROMISES).map(([k, v]) => `<button type="button" class="chip ${st.promises.includes(k) ? 'on' : ''}" data-promise="${k}">${v}</button>`).join('')}</span></label>
        <div><span class="caps">Likelihood</span><div class="meter"><i style="width:${l * 100}%;background:${l >= 0.7 ? 'var(--c-good)' : l >= 0.5 ? 'var(--c-warn)' : 'var(--c-bad)'}"></i></div><b>${pct(l)}</b> <span class="dim">· asks ${money(playerAsk(p, u))} · cap room ${money(capRoom(W, u))}</span></div>
        <div class="row"><button class="btn btn-primary" id="terms">Offer terms</button></div>`}
        ${st.msg ? `<div class="notice ${st.bad ? 'bad' : ''}">${esc(st.msg)}</div>` : ''}</div>
      <div class="mfoot"><a class="btn btn-ghost" href="#/transfers/market">◂ Market</a></div></section></div>`;
  $('#sc', el)?.addEventListener('click', () => { const e = scout(W, pid); toast(e ?? 'Scouting started — added to shortlist.', !!e); rr(); });
  $('#fee', el)?.addEventListener('input', e => { st.fee = +e.target.value; e.target.previousElementSibling.textContent = money(st.fee); });
  $('select[data-swap]', el)?.addEventListener('change', e => { st.swap = e.target.value; });
  $('#bid', el)?.addEventListener('click', () => {
    const r = clubResponse(W, pid, { fee: st.fee, swapPid: st.swap || null });
    st.msg = r.msg; st.bad = r.result !== 'accept';
    if (r.result === 'counter') st.fee = r.counter;
    rr();
  });
  $('#bosman', el)?.addEventListener('click', () => {
    const r = offerPreContract(W, pid, { wage: st.wage, years: st.years, bonus: st.bonus, promises: st.promises });
    if (r.ok) { delete negState[pid]; toast(r.msg); go(`#/player/${pid}`); return; }
    st.msg = r.msg; st.bad = true; rr();
  });
  on(el, '[data-years]', 'click', b => { st.years = +b.dataset.years; rr(); });
  on(el, '[data-promise]', 'click', b => { const k = b.dataset.promise; st.promises = st.promises.includes(k) ? st.promises.filter(x => x !== k) : [...st.promises, k]; rr(); });
  $('#wage', el)?.addEventListener('change', e => { st.wage = +e.target.value; rr(); });
  $('#bonus', el)?.addEventListener('change', e => { st.bonus = +e.target.value; rr(); });
  $('#terms', el)?.addEventListener('click', () => {
    const r = offerTerms(W, pid, st);
    if (r.ok) { delete negState[pid]; toast(r.msg); go(`#/player/${pid}`); return; }
    st.msg = r.msg; st.bad = true; rr();
  });
}
const negState = {};

// ================= Club (11) — Financial & Operations Dashboard =================
function cashForecastSvg(cash, weeklyNet, w = 340, h = 92) {
  const pts = Array.from({ length: 13 }, (_, m) => Math.round(cash + weeklyNet * (m * 4.333)));
  const minV = Math.min(0, ...pts), maxV = Math.max(100000, ...pts);
  const span = Math.max(1, maxV - minV);
  const X = i => (i / 12) * w, Y = v => 8 + (1 - (v - minV) / span) * (h - 22);
  const y0 = Y(0);
  const line = pts.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const end = pts[12], col = end >= 0 ? 'var(--c-good)' : 'var(--c-bad)';
  return `<svg width="100%" viewBox="0 0 ${w} ${h + 14}" preserveAspectRatio="none" class="fin-svg" role="img" aria-label="12-month cash projection">
    <line x1="0" x2="${w}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="var(--c-line-2)" stroke-dasharray="3 3"/>
    <polygon points="0,${y0.toFixed(1)} ${line} ${w},${y0.toFixed(1)}" fill="${col}" opacity=".16"/>
    <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2"/>
    <circle cx="${w}" cy="${Y(end).toFixed(1)}" r="3.5" fill="${col}"/>
    <text x="2" y="10" fill="var(--c-faint)" font-size="9">${money(maxV)}</text>
    <text x="2" y="${(y0 - 3).toFixed(1)}" fill="var(--c-faint)" font-size="9">$0</text>
    <text x="2" y="${h + 10}" fill="var(--c-faint)" font-size="9">Now</text>
    <text x="${(w / 2 - 12).toFixed(1)}" y="${h + 10}" fill="var(--c-faint)" font-size="9">+6m</text>
    <text x="${(w - 28).toFixed(1)}" y="${h + 10}" fill="var(--c-faint)" font-size="9">+12m</text>
  </svg>`;
}

export function club(el, args, sub = 'finance') {
  initManager(state.W);
  ({ finance: clubFinance, board: clubBoard, history: clubHistoryTab }[sub] ?? clubFinance)(el);
}

function clubFinance(el) {
  const W = state.W, u = userTeam(W), led = ledger(u).slice(-6);
  const fin = financeSummary(W, u), curPay = payroll(W, u), wBud = effectiveWageBudget(u), tRoom = transferRoom(u);
  const maxAbs = Math.max(1, ...led.map(m => Math.abs(m.net)));
  const maxLoan = maxLoanAmount(u);
  const revTot = Math.max(1, fin.rev.total), expTot = Math.max(1, fin.exp.total);
  const margin = fin.rev.total > 0 ? Math.round((fin.weeklyNet / fin.rev.total) * 100) : 0;
  const wagePct = Math.round((curPay / Math.max(1, wBud)) * 100);
  const totalDebt = (u.loans ?? []).reduce((n, l) => n + l.remaining, 0);
  const events = openSponsorEvents(W);
  const capSt = capStatus(W, u);
  const capBanner = !capSt.breached ? '' : `<section class="crisis-box cb-crisis">
    <div class="row between wrap">
      <div><b class="bad">LEAGUE WAGE CAP BREACH</b> <span class="small dim">Payroll ${money(capSt.pay)} vs ${money(capSt.cap)} cap · ${money(capSt.over)} over</span></div>
      <div class="row small"><span class="tag ${capSt.embargo ? 'bad' : 'dim'}">Embargo</span>${capSt.stage >= 2 ? `<span class="tag bad">Forced sales + ${u.capSanctionLog?.filter(x => x.type === 'points-deduction').reduce((n, x) => n + (x.wins ?? 0), 0) ?? 0} win deduction</span>` : `<span class="tag warn">Forced sales + points deduction in ${capSt.weeksLeft} wk</span>`}</div>
    </div>
    <div class="mt small">Sell players to get under the cap immediately. The league fines ${Math.round(CAP_SANCTIONS.fineRate * 100)}% of the overage (min ${money(CAP_SANCTIONS.minFine)}) and blocks all transfers/renewals while over; continued breaches trigger automatic sales and league win deductions${capSt.banned ? ', plus playoff/international ineligibility' : ''}.</div>
  </section>`;

  const crisisBanner = fin.stage === 0 ? '' : `<section class="crisis-box cb-crisis">
    <div class="row between wrap">
      <div><b class="bad">CASH CRISIS · STAGE ${fin.stage}/3</b> <span class="small dim">(${fin.redWeeks} ${fin.redWeeks === 1 ? 'week' : 'weeks'} in the red)</span></div>
      <div class="row small"><span class="tag ${fin.stage >= 1 ? 'bad' : 'dim'}">1 Embargo</span><span class="tag ${fin.stage >= 2 ? 'bad' : 'dim'}">2 Late Wages</span><span class="tag ${fin.stage >= 3 ? 'bad' : 'dim'}">3 Forced Sale</span></div>
    </div>
    ${fin.forcedSale ? `<div class="mt small"><b>Forced-sale shortlist:</b> ${fin.forcedSale.candidates.map(id => { const p = W.players[id]; if (!p || p.teamId !== u.id) return ''; const fee = Math.max(10000, Math.round(valueOf(p) * 0.8 / 1000) * 1000); return `<span class="mr">${pLink(p)} <button class="btn btn-secondary btn-xs" data-fsell="${p.id}">Sell ${money(fee)}</button></span>`; }).join(' ')}</div>` : ''}
  </section>`;

  const revRows = [
    ['Sponsors', `${u.sponsors.length}/3 deals`, fin.rev.sponsors],
    ['Merchandise', `${(u.fans ?? 0).toLocaleString()} fans`, fin.rev.merch],
    ['Streaming', `Media L${u.facilities?.media ?? 1}`, fin.rev.streaming],
    ['League share', tierName(u.region, u.tier), fin.rev.leagueShare],
  ];
  const expRows = [
    ['Player wages', `${u.players.length + u.academy.length} players`, fin.exp.wages],
    ['Staff wages', `${Object.values(u.staff).filter(Boolean).length}/4 roles`, fin.exp.staff],
    ['Operating', 'House & upkeep', fin.exp.operating],
    ...(fin.exp.loans ? [['Debt service', `${u.loans.length} loan${u.loans.length > 1 ? 's' : ''}`, fin.exp.loans]] : []),
  ];
  const pnlRow = (label, sub, wk, tot, cls, barCol) => {
    const share = Math.round((wk / tot) * 100);
    return `<tr>
      <td><b>${esc(label)}</b> <span class="dim small">${esc(sub)}</span><div class="fin-share"><i style="width:${share}%;background:${barCol}"></i></div></td>
      <td class="n num ${cls}">${cls === 'good' ? '+' : '−'}${money(wk)}</td>
      <td class="n num dim">${cls === 'good' ? '+' : '−'}${money(wk * 52)}</td>
      <td class="n num dim">${share}%</td>
    </tr>`;
  };

  el.innerHTML = `<div class="cb-dash">
    ${capBanner}${crisisBanner}
    <section class="fin-kpis cb-kpis">
      <div class="card fin-kpi">
        <span class="caps dim">Cash on hand</span>
        <b class="disp xl num ${u.cash < 0 ? 'bad' : 'good'}">${money(u.cash)}</b>
        <span class="small ${fin.runwayWeeks !== null ? 'warn' : 'dim'}">${u.cash < 0 ? `In the red · ${fin.redWeeks} wk` : fin.runwayWeeks !== null ? `Runway: ${fin.runwayWeeks} wk` : 'Positive cash flow'}</span>
      </div>
      <div class="card fin-kpi">
        <span class="caps dim">Projected annual net</span>
        <b class="disp xl num ${fin.annualNet >= 0 ? 'good' : 'bad'}">${fin.annualNet >= 0 ? '+' : ''}${money(fin.annualNet)}</b>
        <span class="small dim">${fin.weeklyNet >= 0 ? '+' : ''}${money(fin.weeklyNet)}/wk · ${margin >= 0 ? '+' : ''}${margin}% margin</span>
      </div>
      <div class="card fin-kpi">
        <span class="caps dim">Wage utilization</span>
        <b class="disp xl num ${curPay > wBud ? 'bad' : ''}">${wagePct}%</b>
        ${bar(wagePct, curPay > wBud ? 'var(--c-bad)' : wagePct > 88 ? 'var(--c-warn)' : 'var(--c-blue)')}
        <span class="small dim">${money(curPay)} / ${money(wBud)} (cap ${money(wageCap(u))})</span>
      </div>
      <div class="card fin-kpi">
        <span class="caps dim">Transfer budget</span>
        <b class="disp xl num ${u.cash < 0 ? 'bad' : ''}">${money(tRoom)}</b>
        <span class="small dim">${u.cash < 0 ? 'Embargoed' : `Debt ${money(totalDebt)}`}</span>
      </div>
      <div class="card fin-kpi">
        <span class="caps dim">Fanbase &amp; sentiment</span>
        <b class="disp xl num">${(u.fans ?? 0).toLocaleString()}</b>
        ${bar(Math.round(u.sentiment ?? SENTIMENT_NEUTRAL), sentimentColor(u.sentiment ?? SENTIMENT_NEUTRAL))}
        <span class="small">Sent <b>${Math.round(u.sentiment ?? SENTIMENT_NEUTRAL)}</b> (${sentimentLabel(u.sentiment ?? SENTIMENT_NEUTRAL)}) · ${u.peakViewers ? `Peak ${fmtViewers(u.peakViewers)}` : `${Math.round(sentimentRevMult(u) * 100)}% rev`}</span>
      </div>
    </section>

    <div class="cb-grid cb-grid-fin">
      <div class="cb-col">
        ${card('Income statement (P&L)', `<span class="${fin.weeklyNet >= 0 ? 'good' : 'bad'}">${fin.weeklyNet >= 0 ? 'Surplus' : 'Deficit'} ${money(Math.abs(fin.weeklyNet))}/wk</span> · <a href="#/stats/economy">Full ledger ▸</a>`, `<div class="cb-body g2 fin-pnl-grid">
          <div>
            <h4 class="caps good">Revenue streams</h4>
            <table class="pnl-tbl small"><thead><tr><th>Stream</th><th class="n">Wk</th><th class="n">Yr</th><th class="n">%</th></tr></thead>
              <tbody>${revRows.map(([l, s, v]) => pnlRow(l, s, v, revTot, 'good', 'var(--c-good)')).join('')}
              <tr class="pnl-tot"><td><b>Total</b></td><td class="n num good"><b>+${money(fin.rev.total)}</b></td><td class="n num good"><b>+${money(fin.rev.total * 52)}</b></td><td class="n dim">100%</td></tr></tbody>
            </table>
          </div>
          <div>
            <h4 class="caps bad">Operating expenses</h4>
            <table class="pnl-tbl small"><thead><tr><th>Cost</th><th class="n">Wk</th><th class="n">Yr</th><th class="n">%</th></tr></thead>
              <tbody>${expRows.map(([l, s, v]) => pnlRow(l, s, v, expTot, 'bad', 'var(--c-bad)')).join('')}
              <tr class="pnl-tot"><td><b>Total</b></td><td class="n num bad"><b>−${money(fin.exp.total)}</b></td><td class="n num bad"><b>−${money(fin.exp.total * 52)}</b></td><td class="n dim">100%</td></tr></tbody>
            </table>
          </div>
        </div>`)}

        ${card('Cash projection & monthly net', `12m forecast <b class="num ${fin.forecastCash < 0 ? 'bad' : 'good'}">${money(fin.forecastCash)}</b>`, `<div class="cb-body g2 fin-charts">
          <div class="fin-chart-box">
            <div class="row between small"><span class="caps dim">12-month cash projection</span><b class="num ${fin.forecastCash < 0 ? 'bad' : 'good'}">${money(fin.forecastCash)}</b></div>
            ${cashForecastSvg(u.cash, fin.weeklyNet)}
          </div>
          <div class="fin-chart-box">
            <div class="row between small"><span class="caps dim">Historical monthly net</span><span class="dim">Last ${led.length} mo</span></div>
            ${led.length ? `<div class="months">${led.map(m => `<div class="month" title="${m.month}: ${money(m.net)}"><i style="height:${Math.max(4, Math.abs(m.net) / maxAbs * 52)}px;background:${m.net >= 0 ? 'var(--c-good)' : 'var(--c-bad)'}"></i><span class="small dim">${m.month.slice(5)}</span><span class="small num">${money(m.net)}</span></div>`).join('')}</div>` : '<p class="dim small mt">No closed months yet.</p>'}
          </div>
        </div>`)}
      </div>

      <div class="cb-col">
        ${card('Budget allocation & treasury', `Credit up to ${money(maxLoan)} · ${Math.round(LOAN_APR * 100)}% APR`, `<div class="cb-body stack">
          <div>
            <h4 class="caps dim">Budget allocator</h4>
            <div class="kv small"><span>Wage budget</span><b class="num">${money(wBud)} <span class="dim">(room ${money(Math.max(0, wBud - curPay))})</span></b></div>
            <div class="kv small"><span>Transfer budget</span><b class="num">${money(tRoom)}</b></div>
            <div class="row wrap mt">
              <button class="btn btn-ghost btn-xs" data-shift="-200000">−$200k → Wage</button>
              <button class="btn btn-ghost btn-xs" data-shift="-50000">−$50k → Wage</button>
              <button class="btn btn-ghost btn-xs" data-shift="50000">+$50k → Transfer</button>
              <button class="btn btn-ghost btn-xs" data-shift="200000">+$200k → Transfer</button>
            </div>
            <div class="row mt"><button class="btn btn-secondary btn-xs" id="budget" ${u.capBonus ? 'disabled' : ''}>${u.capBonus ? 'Board raised budget (+10%)' : 'Request +10% budget from board'}</button></div>
          </div>
          <div class="cb-sep">
            <h4 class="caps dim">Credit facility (${(u.loans ?? []).length}/2 loans)</h4>
            ${(u.loans ?? []).length ? `<div class="small">${u.loans.map(l => `<div class="kv"><span><b>${money(l.remaining)}</b> left · ${money(l.weekly)}/wk (${l.weeksLeft}w)</span><button class="btn btn-ghost btn-xs" data-repay="${l.id}">Pay off</button></div>`).join('')}</div>` : '<p class="dim small">Debt-free. Loans require ≥35 board confidence (10% APR, 52w).</p>'}
            <div class="row mt">
              <button class="btn btn-secondary btn-xs" id="loanHalf">Borrow ${money(Math.round(maxLoan / 2 / 10000) * 10000)}</button>
              <button class="btn btn-secondary btn-xs" id="loanMax">Borrow ${money(maxLoan)}</button>
            </div>
          </div>
        </div>`)}

        ${card('Commercial sponsors', `${u.sponsors.length}/3 active${events.length ? ` · <span class="warn">${events.length} event${events.length > 1 ? 's' : ''}</span>` : ''}`, `<div class="cb-body stack">
          ${events.map(ev => `<div class="cb-sev"><div class="row between small"><b class="gold">${esc(ev.title)}</b><span class="warn">Expires ${Math.max(0, ev.expires - W.day)}d</span></div><p class="small dim">${esc(ev.desc)}</p><div class="row wrap mt">${ev.choices.map(c => `<button class="btn btn-secondary btn-xs" data-sev="${ev.id}" data-schoice="${c.id}">${esc(c.label)}</button>`).join('')}</div></div>`).join('')}
          <table><thead><tr><th>Partner</th><th class="n">Weekly</th><th class="n">Until</th></tr></thead><tbody>
            ${u.sponsors.map(s => `<tr><td><b>${esc(s.name)}</b></td><td class="n good num">${money(s.weekly)}/wk</td><td class="n dim">${s.until}</td></tr>`).join('') || '<tr><td colspan="3" class="warn small">No active sponsors — watch your inbox for commercial deals.</td></tr>'}
          </tbody></table>
        </div>`)}
      </div>
    </div>
  </div>`;

  on(el, '[data-shift]', 'click', b => { const r = shiftBudget(W, +b.dataset.shift); toast(r.msg, !r.ok); rr(); });
  on(el, '[data-sev]', 'click', b => { const r = answerSponsorEvent(W, b.dataset.sev, b.dataset.schoice); toast(r.msg, !r.ok); rr(); });
  on(el, '[data-fsell]', 'click', b => { const r = executeForcedSale(W, u, b.dataset.fsell); toast(r.msg, !r.ok); rr(); });
  on(el, '[data-repay]', 'click', b => { const r = repayLoan(W, b.dataset.repay); toast(r.msg, !r.ok); rr(); });
  $('#loanHalf', el)?.addEventListener('click', () => { const r = takeLoan(W, Math.round(maxLoan / 2)); toast(r.msg, !r.ok); rr(); });
  $('#loanMax', el)?.addEventListener('click', () => { const r = takeLoan(W, maxLoan); toast(r.msg, !r.ok); rr(); });
  $('#budget', el)?.addEventListener('click', () => { const r = requestBudget(W); toast(r.msg, !r.ok); rr(); });
}

function clubBoard(el) {
  const W = state.W, u = userTeam(W), lines = staffLines(W, u), fin = financeSummary(W, u);

  el.innerHTML = `<div class="cb-dash">
    <div class="cb-grid cb-grid-board">
      <div class="cb-col">
        ${card('Board & governance', `Confidence <b class="${W.board.conf < 25 ? 'bad' : W.board.conf < 40 ? 'warn' : 'good'}">${Math.round(W.board.conf)}</b> · ${confLabel(W.board.conf)}`, `<div class="cb-body">
          ${bar(W.board.conf, W.board.conf < 25 ? 'var(--c-bad)' : W.board.conf < 40 ? 'var(--c-warn)' : 'var(--c-good)')}
          <p class="dim small mt">Dismissal below 15 after a split, or below 5 at any time. Monthly P&amp;L feeds board confidence.</p>
          <div class="kv small"><span>Season target</span><b>${esc(u.target)}</b></div>
          <div class="kv small"><span>Annual P&amp;L target</span><b class="num">${money(u.budgets?.targetNet ?? 0)}</b></div>
          ${(u.goals ?? []).map(g => `<div class="kv small"><span>Goal by ${g.by}</span><b class="${g.done > 0 ? 'good' : g.done < 0 ? 'bad' : ''}">${esc(g.text)}${g.done > 0 ? ' ✓' : g.done < 0 ? ' ✗' : ''}</b></div>`).join('')}
          <div class="kv small"><span>Club reputation</span><b>${u.rep}</b></div>
          <div class="kv small"><span>Trophies</span><b>${u.trophies.length ? `${u.trophies.length} (${u.trophies.slice(-3).map(esc).join(', ')})` : 'none yet'}</b></div>
          <h4 class="caps mt">Recent board mood</h4>
          <div class="small">${(W.board.log ?? []).slice(0, 7).map(l => `<div><span class="${l.d >= 0 ? 'good' : 'bad'} num">${l.d >= 0 ? '+' : ''}${l.d}</span> ${esc(l.why)}</div>`).join('') || '<span class="dim">Nothing yet.</span>'}</div>
        </div>`)}

        ${card('Manager profile', `Reputation <b>${W.manager.rep}</b>`, `<div class="cb-body">
          ${W.manager.offers.filter(o => o.kind === 'approach').map(o => { const t = team(W, o.teamId); return `<div class="kv small"><span class="tm">${crest(t, 20)} <b>${esc(t.name)}</b> want you (rep ${t.rep}, ${esc(tierName(t.region, t.tier))})</span><button class="btn btn-secondary btn-xs" data-job="${t.id}">Accept</button></div>`; }).join('')}
          <table><thead><tr><th>Club</th><th>Years</th><th class="n">W-L</th><th class="n">Trophies</th><th>Left</th></tr></thead><tbody>
            ${[...W.manager.history, { club: u.name, from: W.manager.since, to: 'now', w: '', l: '', trophies: '', how: '' }].map(h => `<tr><td>${esc(h.club)}</td><td>${h.from}–${h.to}</td><td class="n">${h.w === '' ? '' : `${h.w}-${h.l}`}</td><td class="n">${h.trophies}</td><td class="${h.how === 'sacked' ? 'bad' : ''}">${h.how}</td></tr>`).join('')}
          </tbody></table>
        </div>`)}
      </div>

      <div class="cb-col">
        <section class="card">
          <div class="ch"><h3>Coaching staff</h3><div class="row"><span class="meta">${Object.values(u.staff).filter(Boolean).length}/${Object.keys(STAFF_ROLES).length} roles filled</span><button class="btn btn-secondary btn-xs" id="browseCoaches">Browse coach market</button></div></div>
          <div class="cb-body">
            <table><thead><tr><th>Role</th><th>Coach</th><th class="n">Fit</th><th class="n">Wage</th><th class="n">Ends</th><th></th></tr></thead><tbody>${Object.entries(STAFF_ROLES).map(([k, label], i) => {
              const c = u.staff[k], sl = lines[i];
              if (c) ensureCoach(c, W.year);
              const fit = c ? roleRating(c, k) : 0;
              return `<tr><td>${label}</td>${c ? `<td><b>${cLink(c)}</b></td><td class="n"><b class="num ${coachValCls(fit)}">${fit}</b></td><td class="n">${money(c.wage)}</td><td class="n ${(c.contractEnd ?? W.year) <= W.year ? 'warn' : 'dim'}">${c.contractEnd ?? W.year}</td><td class="n" style="white-space:nowrap"><button class="btn btn-secondary btn-xs" data-renew="${k}" title="Extend contract (+2y)">Renew</button> <button class="btn btn-ghost btn-xs" data-fire="${k}">Release</button></td>` : `<td colspan="4" class="warn">Open role</td><td class="n"><button class="btn btn-secondary btn-xs" data-hire="${k}">Hire</button></td>`}</tr>${c ? `<tr><td colspan="6" class="dim small" style="white-space:normal;border-top:0;padding-top:0">${esc(sl.text)}</td></tr>` : ''}`;
            }).join('')}</tbody></table>
          </div>
        </section>

        ${card('Facilities & upkeep', u.build ? `Building: ${FACILITIES[u.build.key].name}, done ${fmtDate(u.build.year, u.build.done)}` : `Weekly upkeep ${money(fin.exp.operating)}/wk`, `<div class="cb-body">
          <table><tbody>${Object.entries(FACILITIES).map(([k, f]) => `<tr><td><b>${f.name}</b><div class="dim small">${f.effect}</div></td><td><span class="dots">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= u.facilities[k] ? 'on' : ''}"></i>`).join('')}</span></td><td class="n">${u.facilities[k] >= 5 ? 'Max' : `${money(f.cost(u.facilities[k] + 1))} · ${f.days(u.facilities[k] + 1)} d`}</td><td>${u.facilities[k] < 5 ? `<button class="btn btn-secondary btn-xs" data-build="${k}" ${u.build ? 'disabled' : ''}>Upgrade</button>` : ''}</td></tr>`).join('')}</tbody></table>
        </div>`)}
      </div>
    </div>
  </div>`;

  on(el, '[data-build]', 'click', b => { const e = upgradeFacility(W, b.dataset.build); toast(e ?? 'Construction started.', !!e); rr(); });
  on(el, '[data-job]', 'click', b => { const t = team(W, b.dataset.job); if (confirm(`Leave ${u.name} for ${t.name}?`)) { takeJob(W, t.id, setUserTeam); toast(`Welcome to ${t.name}.`); go('#/home'); } });
  on(el, '[data-fire]', 'click', b => { fireStaff(W, b.dataset.fire); toast('Staff member released.'); rr(); });
  on(el, '[data-renew]', 'click', b => { const r = renewCoach(W, b.dataset.renew, 2); toast(r.msg, !r.ok); rr(); });
  on(el, '[data-hire]', 'click', b => openStaffMarketModal(W, u, b.dataset.hire));
  $('#browseCoaches', el)?.addEventListener('click', () => {
    const firstOpen = Object.keys(STAFF_ROLES).find(k => !u.staff[k]) ?? 'head';
    openStaffMarketModal(W, u, firstOpen);
  });
}

function openStaffMarketModal(W, u, initialRole = 'head') {
  let role = initialRole;
  let tab = 'free';

  modal('<div id="sm-root"></div>', (m, close) => {
    const root = $('#sm-root', m);
    const draw = () => {
      const keyAttrs = COACH_ROLE_KEYS[role] ?? COACH_ROLE_KEYS.head;
      const list = tab === 'free' ? staffMarket(W, role) : employedCoaches(W, role);
      const roleOpts = Object.entries(STAFF_ROLES).map(([k, l]) => `<option value="${k}" ${k === role ? 'selected' : ''}>${esc(l)}</option>`).join('');

      const rows = list.slice(0, 40).map(c => {
        ensureCoach(c, W.year);
        const fit = roleRating(c, role);
        const curClub = c.teamId ? team(W, c.teamId) : null;
        const badge = c.formerPlayerId
          ? `<span class="pill hi">${c.formerClubId === u.id ? 'Club alumni' : 'Former pro'}</span>`
          : curClub
            ? `<span class="pill">${esc(curClub.tag)} · ${esc(STAFF_ROLES[c.role] ?? c.role ?? 'Staff')}</span>`
            : '<span class="pill">Free agent</span>';
        const traitPills = (c.traits ?? []).map(tr => `<span class="pill hi">${esc(tr)}</span>`).join(' ');
        const attrCells = keyAttrs.map(a => {
          const v = coachAttr(c, a);
          return `<td class="n"><b class="num ${coachValCls(v)}">${v}</b></td>`;
        }).join('');
        const contractCell = tab === 'free'
          ? `<span class="dim small">Pref ${esc(STAFF_ROLES[c.preferredRole] ?? 'Head coach')}</span>`
          : `<b class="num">${money(c.buyout ?? buyoutOf(W, c))}</b><div class="dim small">ends ${c.contractEnd ?? W.year}</div>`;
        let actionBtn;
        if (tab === 'free') {
          actionBtn = `<button class="btn btn-secondary btn-xs" data-pick="${c.id}">Hire</button>`;
        } else {
          const will = poachWillingness(W, c, u, role);
          actionBtn = `<button class="btn ${will.willing ? 'btn-secondary' : 'btn-ghost'} btn-xs" data-poach="${c.id}" title="${esc(will.reason)}">Poach</button>`;
        }
        return `<tr>
          <td>
            <div class="row wrap" style="gap:6px;align-items:center"><b>${cLink(c)}</b> ${badge} ${traitPills}</div>
            ${role === 'head' && c.style ? `<div class="dim small">${esc(styleLine(c.style))}</div>` : ''}
          </td>
          <td class="n"><b class="num pp-attr-val ${coachValCls(fit)}">${fit}</b></td>
          ${attrCells}
          <td class="n">${money(c.wage)}/yr</td>
          <td class="n">${contractCell}</td>
          <td class="n">${actionBtn}</td>
        </tr>`;
      }).join('');

      root.innerHTML = `<div class="ch">
          <div class="row wrap" style="gap:10px;align-items:center">
            <h3>Coach Market</h3>
            <select id="sm-role" aria-label="Target staff role">${roleOpts}</select>
            <div class="pp-tabs">
              <button class="pp-tab ${tab === 'free' ? 'on' : ''}" data-smtab="free">Free Agents (${staffMarket(W, role).length})</button>
              <button class="pp-tab ${tab === 'poach' ? 'on' : ''}" data-smtab="poach">Employed — Poach (${employedCoaches(W, role).length})</button>
            </div>
          </div>
          <span class="meta">Hiring for ${esc(STAFF_ROLES[role])}</span>
        </div>
        <div class="sm-table-wrap">
          ${list.length ? `<table><thead><tr><th>Coach</th><th class="n">Fit</th>${keyAttrs.map(a => `<th class="n" title="${esc(COACH_ATTR_LABEL[a])}">${COACH_ATTR_SHORT[a]}</th>`).join('')}<th class="n">Wage</th><th class="n">${tab === 'free' ? 'Preference' : 'Buyout'}</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : `<div class="mbody dim">No coaches available in this pool.</div>`}
        </div>
        <div class="mfoot"><span class="dim small">Click any coach name to view their full profile.</span><span class="sp"></span><button class="btn btn-ghost" data-close>Close</button></div>`;

      $('#sm-role', root).onchange = e => { role = e.target.value; draw(); };
      on(root, '[data-smtab]', 'click', b => { tab = b.dataset.smtab; draw(); });
      on(root, 'a[href^="#/coach/"]', 'click', () => close());
      on(root, '[data-pick]', 'click', x => {
        const e = hireStaff(W, role, x.dataset.pick);
        toast(e ?? `Hired as ${STAFF_ROLES[role]}.`, !!e);
        if (!e) { close(); rr(); }
      });
      on(root, '[data-poach]', 'click', x => {
        const r = poachCoach(W, role, x.dataset.poach);
        toast(r.msg, !r.ok);
        if (r.ok) { close(); rr(); }
      });
    };
    draw();
  }, { wide: true });
}

function teamTournamentHistoryCard(W, t) {
  const splits = new Map();
  const rows = [];
  const participated = c => c && (c.placements?.includes(t.id) || c.teams?.includes(t.id));

  for (const c of Object.values(W.comps ?? {})) {
    if (!c || c.kind === 'promo' || !participated(c)) continue;
    if (c.kind === 'league' || c.kind === 'playoffs') {
      const k = `${c.year}-${c.split}-${c.region}-${c.tier ?? 0}`;
      const g = splits.get(k) ?? { year: c.year, split: c.split, tier: c.tier ?? 0, league: null, playoffs: null };
      if (c.kind === 'league') g.league = c; else g.playoffs = c;
      splits.set(k, g);
    } else if (c.kind === 'intl' && c.done) {
      const place = c.placements ? c.placements.indexOf(t.id) + 1 : 0;
      const total = c.placements?.length || c.teams?.length || 0;
      const prize = compPrize(c, place);
      const rec = place === 1 && c.final?.score
        ? `Won ${c.final.score.join('-')}`
        : place === 2 && c.final?.score
          ? `Lost ${c.final.score[1]}-${c.final.score[0]}`
          : '—';
      rows.push({
        year: c.year,
        order: c.event === 'convergence' ? 4 : 2,
        name: c.name,
        intl: true,
        isChamp: place === 1,
        place,
        total,
        rec,
        prize,
      });
    }
  }

  for (const g of splits.values()) {
    const lg = g.league, po = g.playoffs;
    if (!lg?.done && !po?.done) continue;
    const inPoDone = !!(po?.done && po.placements?.includes(t.id));
    const lgPlace = lg?.placements ? lg.placements.indexOf(t.id) + 1 : 0;
    const poPlace = inPoDone ? po.placements.indexOf(t.id) + 1 : 0;
    const place = inPoDone ? poPlace : lgPlace;
    const total = lg?.placements?.length || lg?.teams?.length || po?.placements?.length || 0;
    const prize = inPoDone ? compPrize(po, poPlace) : 0;
    const lgRec = lg?.table?.[t.id] ? `${lg.table[t.id].w}-${lg.table[t.id].l}` : '';
    let rec = lgRec || '—';
    if (inPoDone && poPlace === 1 && po.final?.score) rec = lgRec ? `${lgRec} · Won ${po.final.score.join('-')}` : `Won ${po.final.score.join('-')}`;
    else if (inPoDone && poPlace === 2 && po.final?.score) rec = lgRec ? `${lgRec} · Lost ${po.final.score[1]}-${po.final.score[0]}` : `Lost ${po.final.score[1]}-${po.final.score[0]}`;
    else if (po && !po.done && po.teams?.includes(t.id)) rec = lgRec ? `${lgRec} · PO live` : 'PO live';
    rows.push({
      year: g.year,
      order: g.split === 'summer' ? 3 : 1,
      name: lg?.name ?? po.name.replace(/\s+Playoffs$/i, ''),
      intl: false,
      isChamp: inPoDone && poPlace === 1,
      place,
      total,
      rec,
      prize,
    });
  }

  rows.sort((a, b) => b.year - a.year || b.order - a.order);
  const totalPrize = rows.reduce((s, r) => s + r.prize, 0);

  const placeHtml = r => {
    if (!r.place) return '<span class="dim">—</span>';
    if (r.isChamp) return `<b class="gold">🏆 1st</b>`;
    if (r.place === 1) return `<b class="gold">1st</b>`;
    if (r.place === 2) return `<b class="info">2nd</b>`;
    if (r.place <= 4) return `<b class="good">${ordinal(r.place)}</b>`;
    return `<span class="dim">${ordinal(r.place)}</span>`;
  };

  const meta = rows.length
    ? `${rows.length} tournament${rows.length === 1 ? '' : 's'}${totalPrize ? ` · ${money(totalPrize)} won` : ''}`
    : '0 tournaments';

  return card('Tournament placement history', meta, `<div class="cb-body">${rows.length
    ? `<table><thead><tr><th>Year</th><th>Tournament</th><th class="n">Finish</th><th class="n">Record</th><th class="n">Prize</th></tr></thead><tbody>${rows.map((r, i) => {
      const showYear = i === 0 || rows[i - 1].year !== r.year;
      return `<tr>
        <td class="num">${showYear ? `<b>${r.year}</b>` : '<span class="dim">·</span>'}</td>
        <td><b>${esc(r.name)}</b>${r.intl ? ' <span class="pill tr-mini-pill hi">INTL</span>' : ''}</td>
        <td class="n num">${placeHtml(r)}${r.total ? `<span class="dim small">/${r.total}</span>` : ''}</td>
        <td class="n num small dim">${esc(r.rec)}</td>
        <td class="n num small ${r.prize ? 'good' : 'dim'}">${r.prize ? money(r.prize) : '—'}</td>
      </tr>`;
    }).join('')}</tbody></table>`
    : '<span class="dim small">Completed domestic splits and international placements will appear here sorted by year.</span>'}</div>`);
}

function clubHistoryTab(el) {
  const W = state.W, u = userTeam(W);
  const h = ensureClubHistory(u);
  const rec = clubRecords(W, u);
  const legends = clubLegends(W, u, 12);
  const trophies = h.trophies ?? [];
  const jerseys = h.retiredJerseys ?? [];
  const seasons = (u.history ?? []).slice().reverse();

  el.innerHTML = `<div class="cb-dash cb-dash-hist">
    <div class="cb-hist-top">
      ${card('Trophy cabinet', `${trophies.length} honours`, `<div class="cb-body ch-trophies">${trophies.length ? trophies.map(tr => `<span class="ch-trophy">🏆 ${esc(tr.label ?? `${tr.comp} ${tr.year}`)}</span>`).join('') : '<span class="dim small">No trophies won yet — lift a split, playoff, or international title to fill the cabinet.</span>'}</div>`)}
      ${card('Retired jerseys', `${jerseys.length} in the rafters`, `<div class="cb-body ch-jerseys">${jerseys.length ? jerseys.map(j => `<div class="ch-jersey"><b class="disp">#${j.number}</b><span>${esc(j.name)}</span><span class="dim small">${esc(j.role)} · ${j.year}</span></div>`).join('') : '<span class="dim small">No retired jerseys yet. Honour a club legend below once they reach 10+ games or a trophy.</span>'}</div>`)}
    </div>

    <div class="cb-hist-row">
      ${teamTournamentHistoryCard(W, u)}
      ${card('Season-by-season', `${seasons.length} completed`, `<div class="cb-body">${seasons.length ? `<table><thead><tr><th>Year</th><th>League</th><th>Target</th><th class="n">Best</th><th>Result</th></tr></thead><tbody>${seasons.map(s => `<tr><td class="num"><b>${s.year}</b></td><td class="dim small">${esc(tierName(u.region, s.tier))}</td><td class="small">${esc(s.target ?? '—')}</td><td class="n num">${s.best && s.best < 99 ? ordinal(s.best) : '—'}</td><td class="${s.met ? 'good' : s.met === false ? 'bad' : 'dim'} small">${s.met ? 'Met ✓' : s.met === false ? 'Missed' : '—'}</td></tr>`).join('')}</tbody></table>` : '<span class="dim small">Completed seasons will be archived here after each rollover.</span>'}</div>`)}
    </div>

    <div class="cb-hist-row">
      ${card('Club legends', `${legends.length} tracked`, `<div class="cb-body">${legends.length ? `<table><thead><tr><th>Player</th><th>Tier</th><th class="n">GP</th><th class="n">W%</th><th class="n">KDA</th><th class="n">MVP</th><th class="n">🏆</th><th></th></tr></thead><tbody>${legends.map(l => {
        const eligible = !l.hasRetiredJersey && (l.gp >= LEGEND_MIN_GAMES || l.trophies >= 1);
        const nameCell = W.players[l.pid] ? `<a href="#/player/${l.pid}">${esc(l.name)}</a>` : esc(l.name);
        return `<tr><td>${nameCell}${l.jersey != null ? ` <span class="pill hi">#${l.jersey}</span>` : ''}</td><td><span class="${l.tier === 'Legend' ? 'gold' : l.tier === 'Icon' ? 'good' : 'dim'} small">${l.tier}</span></td><td class="n">${l.gp}</td><td class="n">${l.winPct}%</td><td class="n">${l.kda}</td><td class="n">${l.mvp}</td><td class="n">${l.trophies || '—'}</td><td class="n">${eligible ? `<button class="btn btn-ghost btn-xs" data-retire-jersey="${l.pid}" data-rname="${esc(l.name)}">Retire #</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table>` : '<span class="dim small">Play matches to build club legends.</span>'}</div>`)}

      ${card('All-time club records', `${rec.games} games played`, `<div class="cb-body">
        <div class="kv small"><span>All-time record</span><b class="num">${rec.wins}-${rec.games - rec.wins} (${rec.winPct}%)</b></div>
        <div class="kv small"><span>Best win streak</span><b class="num">${rec.bestStreak}W <span class="dim">(cur ${rec.curStreak}W)</span></b></div>
        <div class="kv small"><span>Biggest win</span><b>${rec.biggestWin ? `${esc(rec.biggestWin.score)} vs ${esc(rec.biggestWin.oppTag)} <span class="dim">(${rec.biggestWin.year})</span>` : '<span class="dim">—</span>'}</b></div>
        <div class="kv small"><span>Most kills (game)</span><b>${rec.mostKillsGame ? `${esc(rec.mostKillsGame.name)} (${rec.mostKillsGame.kda}) <span class="dim">${rec.mostKillsGame.year}</span>` : '<span class="dim">—</span>'}</b></div>
        <div class="kv small"><span>Best match rating</span><b>${rec.bestRatingGame ? `${esc(rec.bestRatingGame.name)} (${rec.bestRatingGame.rating}) <span class="dim">${rec.bestRatingGame.year}</span>` : '<span class="dim">—</span>'}</b></div>
        <div class="kv small"><span>Most appearances</span><b>${rec.mostGames ? `${esc(rec.mostGames.name)} <span class="dim">(${rec.mostGames.gp} GP)</span>` : '<span class="dim">—</span>'}</b></div>
        <div class="kv small"><span>All-time kills</span><b>${rec.mostKills ? `${esc(rec.mostKills.name)} <span class="dim">(${rec.mostKills.k})</span>` : '<span class="dim">—</span>'}</b></div>
        <div class="kv small"><span>All-time MVPs</span><b>${rec.mostMvps ? `${esc(rec.mostMvps.name)} <span class="dim">(${rec.mostMvps.mvp})</span>` : '<span class="dim">—</span>'}</b></div>
      </div>`)}
    </div>
  </div>`;

  wireRetireJersey(el, W, u);
}

function wireRetireJersey(el, W, u) {
  on(el, '[data-retire-jersey]', 'click', b => {
    const pid = b.dataset.retireJersey, nm = b.dataset.rname ?? 'Player';
    const used = new Set((ensureClubHistory(u).retiredJerseys ?? []).map(r => r.number));
    let defNum = 7;
    while (used.has(defNum) && defNum < 99) defNum++;
    modal(`<div class="ch"><h3>Retire jersey for ${esc(nm)}</h3></div>
      <div class="mbody"><p class="dim small">Honour ${esc(nm)} permanently in ${esc(u.name)}'s rafters.</p>
      <div class="row mt" style="gap:10px;align-items:center"><label class="small" for="rjNum">Jersey number (1–99)</label><input id="rjNum" type="number" min="1" max="99" value="${defNum}" style="width:84px"></div></div>
      <div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="rjOk">Retire jersey</button></div>`,
      (mEl, close) => {
        mEl.querySelector('#rjOk').onclick = () => {
          const r = retireJersey(W, u.id, pid, mEl.querySelector('#rjNum').value);
          toast(r.msg, !r.ok);
          if (r.ok) { close(); rr(); }
        };
      });
  });
}

// ================= Player and team pages =================
const ATTR_GROUPS = [
  ['Mechanics', ['aim', 'reflexes', 'execution']],
  ['Game sense', ['decision', 'positioning', 'teamwork']],
  ['Mentality', ['aggression', 'resilience', 'clutch']],
];

let playerHistTab = 'games', playerHistPid = null, playerCompScope = 'all', playerCompYear = '';
const TRANSFER_KIND_LABEL = { transfer: 'Transfer', free: 'Free', loan: 'Loan', 'pre-contract': 'Bosman', release: 'Released', expired: 'Expired', swap: 'Swap' };

function describePlayerComp(W, key) {
  const year = parseInt(key.slice(0, 4), 10) || 0;
  const cObj = W.comps?.[key];
  if (key.endsWith('-wc')) return { year, order: 9, name: 'World Cup', scope: 'intl', stage: 'wc', isWC: true };
  if (key.endsWith('-wc-pi')) return { year, order: 8, name: 'World Cup Play-In', scope: 'intl', stage: 'wc', isWC: true };
  if (key.endsWith('-convergence') || cObj?.event === 'convergence') return { year, order: 7, name: 'Grand Convergence', scope: 'intl', stage: 'intl', isWC: false };
  if (key.endsWith('-vernal') || cObj?.event === 'vernal') return { year, order: 3, name: 'Vernal Invitational', scope: 'intl', stage: 'intl', isWC: false };
  const poM = /^\d{4}-(spring|summer)-po-(\d+)(?:-(\d+))?$/.exec(key);
  if (poM || cObj?.kind === 'playoffs') {
    const sp = poM ? poM[1] : (cObj?.split ?? 'spring');
    const reg = poM ? REGIONS[+poM[2]] : cObj?.region;
    const tier = poM ? +(poM[3] ?? 0) : (cObj?.tier ?? 0);
    const lgTag = tier > 0 ? tierName(reg, tier) : (REGION_INFO[reg]?.league ?? (cObj?.name ?? key));
    return { year, order: sp === 'summer' ? 6 : 2, name: `${lgTag} ${sp === 'summer' ? 'Summer' : 'Spring'} PO`, scope: 'domestic', stage: 'po', isWC: false };
  }
  const prM = /^\d{4}-promo-(\d+)$/.exec(key);
  if (prM || cObj?.kind === 'promo') {
    const reg = prM ? REGIONS[+prM[1]] : cObj?.region;
    const ptier = cObj?.tier ?? 0;
    return { year, order: 5, name: `${ptier > 0 ? tierName(reg, ptier) : (REGION_INFO[reg]?.league ?? '')} Promo`.trim(), scope: 'domestic', stage: 'po', isWC: false };
  }
  const lgM = /^\d{4}-(spring|summer)-(\d+)-(\d+)$/.exec(key);
  if (lgM) {
    const sp = lgM[1], reg = REGIONS[+lgM[2]], tier = +lgM[3];
    const base = tierName(reg, tier);
    return { year, order: sp === 'summer' ? 4 : 1, name: `${base} ${sp === 'summer' ? 'Summer' : 'Spring'}`, scope: 'domestic', stage: 'reg', isWC: false };
  }
  return { year, order: 0, name: cObj?.name ?? key, scope: cObj?.kind === 'intl' ? 'intl' : 'domestic', stage: 'reg', isWC: false };
}

export function player(el, [pid]) {
  const W = state.W, p = W.players[pid];
  if (!p) { el.innerHTML = `<div class="pad">${empty('Player not found', 'They may have retired and left the records.')}</div>`; return; }
  if (playerHistPid !== pid) { playerHistPid = pid; playerHistTab = 'games'; playerCompScope = 'all'; playerCompYear = ''; }
  const u = userTeam(W), t = team(W, p.teamId), k = knowledge(W, p), own = t?.id === W.userTeamId;
  const loanedMine = p.loan?.from === W.userTeamId;
  const recallInfo = loanedMine ? loanRecallInfo(W, p) : null;
  ensurePeople(W, p);
  const ov = overall(p), mVal = marketValue(W, p), ask = t && !own ? askingPrice(W, p) : 0;
  const m = Math.round(p.morale ?? 60), mD = p.moraleDelta ?? 0, mFn = moraleFormNudge(m) * 100;
  const cond = Math.round(p.condition ?? 100);
  const avgForm = p.form?.length ? (p.form.reduce((a, b) => a + b, 0) / p.form.length).toFixed(1) : '–';
  const mf = metaFit(W, p), mfLabel = mf > 0.05 ? 'Strong' : mf < -0.05 ? 'Weak' : 'Neutral', mfCls = mf > 0.05 ? 'good' : mf < -0.05 ? 'bad' : 'dim';
  const isStarter = t?.starters.includes(p.id);
  const roleTag = p.retired ? 'Retired' : isStarter ? 'Starter' : p.squad === 'academy' ? 'Academy' : t ? 'Substitute' : 'Free agent';
  const growthSum = (p.growth ?? []).reduce((n, g) => n + g.delta, 0);
  const known = own || personaKnown(W, p);
  const keyAttrs = new Set(Object.entries(ROLE_WEIGHTS[p.role] ?? {}).filter(([, w]) => w >= 0.14).map(([a]) => a));
  const comps = Object.entries(p.stats ?? {})
    .filter(([, a]) => a && a.gp > 0)
    .map(([key, a]) => ({ key, ...describePlayerComp(W, key), ...a }))
    .sort((a, b) => b.year - a.year || b.order - a.order);
  const compYears = [...new Set(comps.map(c => c.year).filter(Boolean))].sort((a, b) => b - a);
  if (playerCompYear && !compYears.includes(+playerCompYear)) playerCompYear = '';
  const filtComps = comps.filter(c => (playerCompScope === 'all' || c.scope === playerCompScope) && (!playerCompYear || c.year === +playerCompYear));
  const topChamps = CHAMP_IDS.slice().sort((a, b) => (p.prof[b] ?? 0) - (p.prof[a] ?? 0)).slice(0, 6);
  const heldCards = !W.classic && !p.retired ? playerCards(p).map(c => cardView(c)).filter(Boolean) : [];
  const ag = agentOf(W, p), agRel = ag ? agentRel(W, u, ag.id) : 0;
  const mates = own && u ? u.starters.filter(id => id !== p.id && W.players[id]) : [];
  const starred = W.shortlist.includes(p.id);
  const sc = W.scouting[p.id];

  // Context-aware manager action buttons
  let actions = '';
  if (!p.retired) {
    if (own) {
      actions = `<div class="row wrap">
        <button class="btn btn-primary btn-xs" id="pRenew">Renew</button>
        <button class="btn btn-secondary btn-xs" id="pList">${p.listed ? 'Unlist' : 'Transfer list'}</button>
        ${!isStarter ? '<button class="btn btn-secondary btn-xs" id="pLoan">Loan out</button>' : ''}
        ${p.squad === 'academy' ? '<button class="btn btn-ghost btn-xs" id="pProm">Promote</button>' : (!isStarter ? '<button class="btn btn-ghost btn-xs" id="pDem">Demote</button>' : '')}
        <button class="btn btn-ghost btn-xs" id="pRel">Release</button>
      </div>`;
    } else if (loanedMine) {
      const recallTip = recallInfo?.eligible ? `Recall ${p.name} back to your club.` : (recallInfo?.reason ?? 'Recall is not available yet.');
      actions = `<div class="row wrap"><button class="btn btn-secondary btn-xs" id="pRecall" ${recallInfo?.eligible ? '' : 'disabled'} title="${esc(recallTip)}" aria-label="${esc(recallTip)}">Recall from loan</button>${recallInfo?.eligible ? '' : `<span class="dim small">${esc(recallInfo?.reason ?? '')}</span>`}</div>`;
    } else {
      const bos = canPreContract(W, p, u);
      actions = `<div class="row wrap">
        <a class="btn btn-primary btn-xs" href="#/negotiate/${p.id}">${t ? (bos ? 'Approach (Bosman)' : 'Make a bid') : 'Offer contract'}</a>
        ${k.exact ? '' : (sc && !sc.done ? `<span class="pill">Scouting ${Math.round(k.progress * 100)}%</span>` : `<button class="btn btn-secondary btn-xs" id="sc">Scout (${money(SCOUT_COST)})</button>`)}
        <button class="btn btn-ghost btn-xs" id="pStar">${starred ? '★ Shortlisted' : '☆ Shortlist'}</button>
      </div>`;
    }
  }

  // Hero status pills
  const hb = healthBadge(p);
  const titles = titlesOf(W, p);
  const prize = playerPrizeMoney(W, p);
  const indivAwards = (p.awards ?? []).filter(a => !/^World Cup \d{4} Champion$/.test(a));
  const sqEntry = !p.retired ? soloqPlayerEntry(W, p.id) : null;
  const sqPockets = !p.retired ? pocketPicksOf(W, p.id) : [];
  const interest = !p.retired ? interestedClubs(W, p, 5) : [];
  const pills = [
    `<span class="pill">${roleTag}</span>`,
    titles.length ? `<span class="pill hi" title="${esc(titles.map(x => x.label).join(', '))}">🏆 ${titles.length} title${titles.length > 1 ? 's' : ''}</span>` : '',
    prize.total > 0 ? `<span class="pill good" title="Estimated tournament winnings (1/5 team prize share across ${prize.events} event${prize.events === 1 ? '' : 's'})">💰 ${money(prize.total)}</span>` : '',
    p.hofYear ? `<span class="pill hi">★ ${esc(p.hofTier ?? 'Hall of Fame')} · Class of ${p.hofYear}</span>` : '',
    p.amateur && !t ? '<span class="pill hi">SoloQ Amateur</span>' : '',
    sqEntry?.prodigy ? '<span class="tag sqq-prodigy">🔥 Prodigy</span>' : '',
    interest.length ? `<span class="pill">${interest.length} club${interest.length > 1 ? 's' : ''} interested</span>` : '',
    hb ? `<span class="tag ${hb.unavailable ? 'bad' : 'warn'}" title="${esc(hb.note)}">${esc(hb.text)}</span>` : '',
    p.listed ? '<span class="pill">Listed</span>' : '',
    p.sig ? `<span class="pill hi">Signature${sigLevel(p) > 1 ? ` ${['', 'I', 'II', 'III'][sigLevel(p)]}` : ''}</span>` : '',
    p.wantsOut ? '<span class="tag bad">Wants out</span>' : '',
    p.loan ? `<span class="pill">On loan from ${esc(team(W, p.loan.from)?.tag ?? '?')}</span>` : '',
    p.preContract ? `<span class="pill hi">Pre-contract → ${esc(team(W, p.preContract.to)?.tag ?? '?')} (${p.preContract.year})</span>` : '',
    ...(p.retiredJerseys ?? []).map(rj => `<span class="pill hi">#${rj.number} retired (${esc(rj.teamName)})</span>`),
    !own && !p.retired && u ? interestPill(playerInterest(W, p, u)) : '',
    !own && canPreContract(W, p, u) ? '<span class="pill hi">Bosman eligible</span>' : '',
  ].filter(Boolean).join(' ');

  const attrTier = v => (v >= 80 ? 'elite' : v >= 65 ? 'high' : v >= 50 ? 'mid' : v >= 35 ? 'low' : 'poor');
  const maskedAttrs = (() => {
    if (own || k.exact) return new Set();
    let h = 2166136261;
    for (const ch of String(p.id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const order = ATTRS.slice().sort((a, b) => {
      const ha = Math.imul(h ^ a.charCodeAt(0) ^ (a.charCodeAt(1) << 8), 2654435761) >>> 0;
      const hb = Math.imul(h ^ b.charCodeAt(0) ^ (b.charCodeAt(1) << 8), 2654435761) >>> 0;
      return ha - hb;
    });
    const maskCount = sc && !sc.done ? Math.max(2, Math.round(6 * (1 - k.progress))) : 6;
    return new Set(order.slice(0, maskCount));
  })();
  const attrMeta = own || k.exact
    ? `Key ${roleLabel(p.role)} stats`
    : sc && !sc.done
      ? `Scouting ${Math.round(k.progress * 100)}% · ${maskedAttrs.size} masked`
      : `Unscouted · ${maskedAttrs.size} attributes masked`;
  const attrCard = card('Attributes', attrMeta, `<div class="pp-pad g3 pp-attr-groups">${ATTR_GROUPS.map(([title, keys]) => `<div>
        <h4 class="caps dim">${title}</h4>
        ${keys.map(a => {
          const isKey = keyAttrs.has(a);
          if (maskedAttrs.has(a)) {
            return `<div class="pp-attr ${isKey ? 'is-key' : ''} is-masked"><span class="${isKey ? 'pp-key' : 'dim'}">${ATTR_SHORT[a]}</span><b class="num pp-attr-val pp-val-masked" title="Scout player to reveal this attribute">?</b></div>`;
          }
          const val = Math.round(p[a]);
          return `<div class="pp-attr ${isKey ? 'is-key' : ''}"><span class="${isKey ? 'pp-key' : 'dim'}">${ATTR_SHORT[a]}</span><b class="num pp-attr-val pp-val-${attrTier(val)}">${val}</b></div>`;
        }).join('')}
      </div>`).join('')}</div>
      <div class="pp-traits-bar"><span class="caps dim">Traits</span><div class="chips">${own || k.exact ? (p.traits.map(tr => `<span class="chip pp-chip">${esc(tr)}</span>`).join('') || '<span class="dim small">None</span>') : `<span class="dim small">Scout to reveal all attributes &amp; traits (${scoutDays(u)}d)</span>${sc && !sc.done ? bar(k.progress * 100, 'var(--c-blue)', '110px') : `<button class="btn btn-secondary btn-xs" id="sc2">Scout (${money(SCOUT_COST)})</button>`}`}</div></div>`);

  const champCard = own || k.exact
    ? card('Champion pool', `${comfortPool(p).length} at A/S · patch ${esc(W.patch?.id ?? '')}`, `<div class="pp-pad pp-champs">${topChamps.map(id => {
        const prof = p.prof[id] ?? 0, tier = MASTERY(prof), cs = p.champStats?.[id];
        const mod = W.patch?.mods?.[id], netMod = metaValue(mod);
        const modTag = netMod > 0.01 ? '<span class="tag good">↑</span>' : netMod < -0.01 ? '<span class="tag bad">↓</span>' : '';
        const statLine = cs?.gp ? `${cs.w}-${cs.gp - cs.w} · ${num((cs.k + cs.a) / Math.max(1, cs.d), 1)}` : '—';
        const cf = p.conf?.[id] ?? 0;
        const confTag = Math.abs(cf) >= 0.02 ? `<span class="tag ${cf > 0 ? 'good' : 'bad'}" title="Stage confidence ${cf > 0 ? '+' : '−'}${Math.round(Math.abs(cf) * 100)}%">${cf > 0 ? '+' : '−'}</span>` : '';
        return `<div class="pp-champ">
          ${champSprite(id, 38)}
          <div class="pp-champ-info">
            <div class="row between"><b>${esc(CHAMPS[id].name)}</b><span>${confTag}<b class="${tier === 'S' ? 'gold' : tier === 'A' ? 'good' : 'dim'}">${tier}</b></span></div>
            <div class="row between small dim"><span>${statLine}</span>${modTag}</div>
          </div>
        </div>`;
      }).join('')}</div>`)
    : (() => {
        const played = Object.entries(p.champStats ?? {}).filter(([, cs]) => cs?.gp > 0).sort((a, b) => b[1].gp - a[1].gp).slice(0, 6);
        const body = played.length
          ? `<div class="pp-pad pp-champs">${played.map(([id, cs]) => {
              const statLine = `${cs.w}-${cs.gp - cs.w} · ${num((cs.k + cs.a) / Math.max(1, cs.d), 1)}`;
              return `<div class="pp-champ">
                ${champSprite(id, 38)}
                <div class="pp-champ-info">
                  <div class="row between"><b>${esc(CHAMPS[id]?.name ?? id)}</b><b class="dim" title="Scout to reveal champion mastery">?</b></div>
                  <div class="row between small dim"><span>${statLine}</span><span>${cs.gp}g</span></div>
                </div>
              </div>`;
            }).join('')}</div>`
          : `<div class="pp-pad">${empty('Champion mastery hidden', `Scout ${esc(p.name)} to reveal their champion pool and mastery grades.`, sc && !sc.done ? bar(k.progress * 100, 'var(--c-blue)') : `<button class="btn btn-secondary btn-xs" id="sc3">Scout (${money(SCOUT_COST)})</button>`)}</div>`;
        return card('Champion pool', sc && !sc.done ? `Scouting ${Math.round(k.progress * 100)}%` : 'Mastery hidden until scouted', body);
      })();

  const rawCards = !W.classic && !p.retired ? playerCards(p) : [];
  const cardsCard = !W.classic && !p.retired
    ? `<section class="card pp-cards-card"><div class="ch"><h3>Tactic Cards</h3><span class="meta">${rawCards.length} held · hover for rules</span></div><div class="pp-cards-row">${rawCards.map(c => `<span class="tc-pop pp-tc">${cardHTML(c, 'hand')}<span class="tc-tip pp-tc-tip">${cardHTML(c, 'full', { inert: true })}</span></span>`).join('') || '<span class="dim small">No cards.</span>'}</div></section>`
    : '';

  const dynamicsCard = card('Dynamics & career', own ? `Morale ${m} (${moraleLabel(m)})` : `Prof ${p.professionalism}/20`, `<div class="pp-pad small pp-kv">
    ${hb ? `<div class="kv"><span>Health</span><b class="${hb.unavailable ? 'bad' : 'warn'}">${esc(hb.text)}</b></div><div class="kv"><span>Medical note</span><span class="dim">${esc(hb.note)}</span></div>` : '<div class="kv"><span>Health</span><b class="good">Available</b></div>'}
    ${own ? `<div class="kv"><span>Morale</span><b class="num">${m} <span class="${mD > 0 ? 'good' : mD < 0 ? 'bad' : 'dim'}">(${mD > 0 ? '+' : ''}${mD.toFixed(1)})</span> · ${mFn >= 0 ? '+' : ''}${mFn.toFixed(1)}% form</b></div>
      <div class="kv"><span>Drivers</span><span class="dim">${esc(p.moraleWhy ?? 'Steady')}</span></div>
      <div class="kv"><span>Status</span><b>${STATUS_LABEL[statusOf(W, u, p)]}</b></div>` : ''}
    <div class="kv"><span>Personality</span><b>${known ? p.persona.map(pk => PERSONAS[pk].split(':')[0]).join(', ') : 'Unknown'}</b></div>
    <div class="kv"><span>Focus / Prof</span><b>${p.focus ? (ATTR_LABEL[p.focus] ?? CHAMPS[p.focus]?.name) : 'None'} · ${p.professionalism}/20</b></div>
    ${p.adaptability != null ? `<div class="kv"><span>Adaptability</span><b>${p.adaptability}/20</b></div>` : ''}
    ${sqEntry ? `<div class="kv"><span>Solo Queue</span><b class="sqq-tier-wrap">${rankCrest(sqEntry.tier, 18)}<span>${esc(SOLOQ_SERVERS[sqEntry.region] ?? REGION_INFO[sqEntry.region]?.tag ?? sqEntry.region)} <span class="${sqTierCls(sqEntry.tier)}">${esc(sqEntry.tier)}</span> #${sqEntry.rank} · <span class="num">${sqEntry.lp.toLocaleString()} LP</span>${sqEntry.gp ? ` · <span class="num">${sqEntry.w}-${sqEntry.l} (${Math.round(sqEntry.wr * 100)}%)</span>` : ''}</span></b></div>` : ''}
    ${sqPockets.length ? `<div class="kv"><span>Pocket picks</span><b>${sqPockets.slice(0, 4).map(x => `${esc(CHAMPS[x.champ]?.name ?? x.champ)} <span class="good num">${Math.round(x.wr * 100)}%</span>`).join(' · ')}</b></div>` : ''}
    <div class="kv"><span>Interested</span><span class="int-list">${interest.length ? `${interest.slice(0, 3).map(x => `<a class="int-club int-${x.level.toLowerCase()}" href="#/team/${x.team.id}" title="${esc(x.team.name)} · ${x.level} interest (${esc(x.reason)})">${crest(x.team, 13)}<b>${esc(x.team.tag)}</b></a>`).join('')}${interest.length > 3 ? `<span class="dim small" title="${esc(interest.slice(3).map(x => `${x.team.name} (${x.level})`).join(', '))}">+${interest.length - 3}</span>` : ''}` : '<span class="dim">None</span>'}</span></div>
    ${(p.promises ?? []).length ? `<div class="kv"><span>Promises</span><b>${p.promises.map(x => `${PROMISES[x.kind]}${x.broken ? ' <span class="bad">(broken)</span>' : ''}`).join(' · ')}</b></div>` : ''}
    ${mates.length ? `<div class="kv"><span>Chem (${Math.round(teamChem(u))})</span><span class="dim">${mates.map(id => { const c = Math.round(pairChem(u, p.id, id)); return `${esc(W.players[id].name)} <b class="${c >= 60 ? 'good' : c < 40 ? 'bad' : ''}">${c}</b>`; }).join(' · ')}</span></div>` : ''}
    ${ag ? `<div class="kv"><span>Agent</span><b>${esc(ag.name)} <span class="dim small">(${agentLabel(agRel)}${agentClosed(W, u, ag.id) ? ' · closed' : ''})</span></b></div>` : ''}
    ${own && canAgentMediate(W, u, p) ? `<div class="mt"><button class="btn btn-secondary btn-xs" id="mediate-agent">Ask agent to mediate</button></div>` : ''}
    ${p.wcCaps > 0 ? `<div class="kv"><span>World Cup caps</span><b>${flagIcon(nationalityOf(p), 16)} ${p.wcCaps} caps</b></div>` : ''}
    <div class="kv"><span>Approx. prize money</span><b class="num ${prize.total ? 'good' : 'dim'}" title="Liquipedia-style career tournament winnings (1/5 team prize share per event)">${prize.total ? `${money(prize.total)} <span class="dim small">(${prize.events} event${prize.events === 1 ? '' : 's'})</span>` : '$0'}</b></div>
    ${titles.length ? `<div class="kv pp-awards-kv"><span>Titles (${titles.length})</span><span class="pp-awards-list">${titles.map(t => `<span class="pp-award gold">🏆 ${esc(t.label)}</span>`).join('')}</span></div>` : ''}
    ${indivAwards.length ? `<div class="kv pp-awards-kv"><span>Awards (${indivAwards.length})</span><span class="pp-awards-list">${indivAwards.slice().reverse().map(a => `<span class="pp-award gold">★ ${esc(a)}</span>`).join('')}</span></div>` : ''}
  </div>`);

  el.innerHTML = `<div class="pp-dash">
    <section class="card pp-hero">
      <div class="row between wrap">
        <div class="row" style="gap:14px;align-items:center">
          ${sprite(p.id, t?.color ?? '#556', 68)}
          <div>
            <div class="row wrap small" style="gap:8px;align-items:baseline"><h1 class="disp xxl">${esc(p.name)}</h1> ${tLink(t)} <span class="caps dim">${roleLabel(p.role)} · Age ${p.age} · <span title="${esc(p.region)}">${flagIcon(nationalityOf(p), 18)} ${esc(nationalityOf(p))}</span></span></div>
            <div class="row wrap small" style="gap:6px;margin-top:4px">${pills}</div>
          </div>
        </div>
        ${actions}
      </div>
    </section>

    <section class="pp-kpis">
      <div class="card pp-kpi">
        <span class="caps dim">OVR / Potential</span>
        <div class="row" style="gap:8px;align-items:center"><b class="disp xl num">${k.exact || own ? ov : '<span class="dim" title="Scout to reveal overall ability">?</span>'}</b>${potGrade(p)}</div>
        <span class="pp-sub ${k.exact || own ? (growthSum > 0 ? 'good' : growthSum < 0 ? 'bad' : 'dim') : 'dim'}">${k.exact || own ? (p.growth?.length ? `4w ${growthSum > 0 ? '+' : ''}${growthSum.toFixed(1)}` : 'Steady') : (sc && !sc.done ? `Scouting ${Math.round(k.progress * 100)}%` : 'Scout for OVR')}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Cond / Morale</span>
        <div class="row between small"><span>Cond <b class="num">${cond}</b></span><span>Mor <b class="num">${m}</b> <span class="${mD > 0 ? 'good' : mD < 0 ? 'bad' : 'dim'}">(${mD > 0 ? '+' : ''}${mD.toFixed(0)})</span></span></div>
        ${bar(cond, condColor(cond))}
        ${bar(m, moraleColor(m))}
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Form</span>
        <div class="row between" style="align-items:center"><b class="disp xl num">${avgForm}</b>${spark(p.form, 76, 22)}</div>
        <span class="pp-sub dim">${p.form?.length ? `Last ${p.form.length} games` : 'No games yet'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Market value</span>
        <b class="disp xl num">${money(mVal)}</b>
        <span class="pp-sub dim">${ask ? `Ask ${money(ask)}` : t ? 'Own player' : 'Free agent'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Contract</span>
        <b class="disp xl num">${money(p.wage)}<span class="small dim">/yr</span></b>
        <span class="pp-sub ${p.contractEnd <= W.year ? 'warn' : 'dim'}">${t ? `Ends ${p.contractEnd}` : 'Unattached'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Meta / Chem</span>
        <b class="disp xl ${mfCls}">${mfLabel}</b>
        <span class="pp-sub dim">Patch ${esc(W.patch?.id ?? '—')}${own ? ` · Chem ${Math.round(teamChem(u))}` : ''}</span>
      </div>
    </section>

    <div class="pp-grid">
      <div class="pp-col">
        ${attrCard}
        ${champCard}
      </div>
      <div class="pp-col">
        ${(() => {
          const tot = filtComps.reduce((s, c) => {
            s.gp += c.gp; s.w += c.w ?? 0; s.k += c.k ?? 0; s.d += c.d ?? 0; s.a += c.a ?? 0;
            s.dmg += c.dmg ?? 0; s.mins += c.mins ?? 0; s.rating += c.rating ?? 0; s.mvp += c.mvp ?? 0;
            return s;
          }, { gp: 0, w: 0, k: 0, d: 0, a: 0, dmg: 0, mins: 0, rating: 0, mvp: 0 });
          const totL = tot.gp - tot.w;
          const totWr = tot.gp ? Math.round((tot.w / tot.gp) * 100) : 0;
          const totRtg = tot.gp ? shrinkRating(tot.rating / tot.gp, tot.gp) : 0;
          const totRow = tot.gp ? `<tr class="pp-comp-tot">
            <td colspan="2"><b>${playerCompYear ? `${playerCompYear} Total` : playerCompScope === 'all' ? 'Career Total' : playerCompScope === 'intl' ? 'Intl / WC Total' : 'Domestic Total'}</b> <span class="dim small">(${tot.gp}g)</span></td>
            <td class="n num" title="${totWr}% win rate"><b>${tot.w}-${totL}</b> <span class="dim small">${totWr}%</span></td>
            <td class="n num"><b>${num((tot.k + tot.a) / Math.max(1, tot.d), 1)}</b></td>
            <td class="n num dim">${tot.mins > 0 ? Math.round(tot.dmg / tot.mins) : '—'}</td>
            <td class="n num"><b style="color:${ratingColor(totRtg)}">${num(totRtg, 1)}</b></td>
            <td class="n num gold"><b>${tot.mvp || '–'}</b></td>
          </tr>` : '';

          const showYrGroups = !playerCompYear && compYears.length >= 1;
          let lastYr = null;
          const rowsHtml = filtComps.map(c => {
            const yrHdr = showYrGroups && c.year !== lastYr ? `<tr class="group"><td colspan="7">${c.year}</td></tr>` : '';
            lastYr = c.year;
            const losses = c.gp - (c.w ?? 0);
            const wr = Math.round(((c.w ?? 0) / c.gp) * 100);
            const avgR = c.gp ? shrinkRating((c.rating ?? 0) / c.gp, c.gp) : 0;
            const tm = !c.isWC && c.team ? team(W, c.team) : null;
            const teamCell = c.isWC
              ? `<span class="tx-tm" title="${esc(nationalityOf(p))}">${flagIcon(nationalityOf(p), 14)}<span class="small">${esc(iso3Of(nationalityOf(p)))}</span></span>`
              : tm
                ? `<a class="tx-tm" href="#/team/${tm.id}" title="${esc(tm.name)}">${crest(tm, 14)}<b>${esc(tm.tag)}</b></a>`
                : '<span class="dim">—</span>';
            const cObj = W.comps?.[c.key];
            const wcEd = c.isWC && !c.key.endsWith('-pi') ? W.worldcup?.editions?.[c.year] : null;
            const wonComp = c.isWC
              ? !!(wcEd?.phase === 'done' && (wcEd.champion === nationalityOf(p) || (p.awards ?? []).includes(`World Cup ${c.year} Champion`)))
              : !!(cObj?.done && (
                  cObj.kind === 'playoffs' || cObj.kind === 'intl'
                    ? (cObj.final?.roster?.includes(p.id) || (cObj.champion && cObj.champion === c.team))
                    : (cObj.kind === 'league' && cObj.tier > 0 && cObj.placements?.[0] === c.team)
                ));
            const mvpKind = c.isWC
              ? ((wcEd?.mvp === p.id || (p.awards ?? []).includes(`World Cup ${c.year} MVP`)) ? 'World Cup MVP' : '')
              : cObj?.finalsMvp === p.id
                ? 'Finals MVP'
                : cObj?.awards?.mvp === p.id
                  ? (cObj.kind === 'intl' ? 'Tournament MVP' : 'Split MVP')
                  : '';
            const trophyIco = wonComp ? `<span class="pp-cbadge pp-ctrophy" title="Champion · ${esc(c.name)} ${c.year}"><svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-label="Champion"><path d="M4 2h8v2h2.5a.5.5 0 0 1 .5.5v1.5A3.5 3.5 0 0 1 11.7 9.4 4.2 4.2 0 0 1 9 11.2V13h2.5v1.5h-7V13H7v-1.8a4.2 4.2 0 0 1-2.7-1.8A3.5 3.5 0 0 1 1 6V4.5a.5.5 0 0 1 .5-.5H4V2Zm-1.5 3.5V6a2 2 0 0 0 1.5 1.94V5.5H2.5Zm11 0H12v2.44A2 2 0 0 0 13.5 6v-.5Z"/></svg></span>` : '';
            const mvpIco = mvpKind ? `<span class="pp-cbadge pp-cmvp" title="${esc(mvpKind)} · ${esc(c.name)} ${c.year}"><svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.2l2.05 4.15 4.58.67-3.32 3.23.78 4.57L8 11.66 3.91 13.82l.78-4.57L1.37 6.02l4.58-.67L8 1.2z"/></svg>MVP</span>` : '';
            const stageTag = c.stage === 'wc' ? ' <span class="tag gold">WC</span>' : c.stage === 'intl' ? ' <span class="tag hi">Intl</span>' : c.stage === 'po' ? ' <span class="tag blue">PO</span>' : '';
            const cleanName = c.stage === 'po' ? c.name.replace(/ PO$/, '') : c.name;
            return `${yrHdr}<tr class="${c.stage === 'wc' || c.stage === 'intl' ? 'pp-comp-hi' : ''}">
              <td class="small"><span class="pp-cname"><span>${esc(cleanName)}</span>${stageTag}${trophyIco}${mvpIco}</span></td>
              <td>${teamCell}</td>
              <td class="n num small" title="${c.gp} GP · ${wr}% WR"><b>${c.w ?? 0}-${losses}</b></td>
              <td class="n num small">${num(((c.k ?? 0) + (c.a ?? 0)) / Math.max(1, c.d ?? 0), 1)}</td>
              <td class="n num small dim">${c.mins > 0 ? Math.round((c.dmg ?? 0) / c.mins) : '—'}</td>
              <td class="n num small"><b style="color:${ratingColor(avgR)}">${num(avgR, 1)}</b></td>
              <td class="n num small gold">${c.mvp || '–'}</td>
            </tr>`;
          }).join('');

          return `<section class="card">
            <div class="ch">
              <div class="row wrap" style="gap:8px;align-items:center">
                <h3>Stats by competition</h3>
                <div class="pp-tabs">
                  ${[['all', 'All'], ['domestic', 'Dom'], ['intl', 'Intl']].map(([k, l]) => `<button class="pp-tab ${playerCompScope === k ? 'on' : ''}" data-pcscope="${k}">${l}</button>`).join('')}
                </div>
              </div>
              <div class="row" style="gap:6px;align-items:center">
                ${compYears.length > 1 ? select('pcyear', [['', 'All yrs'], ...compYears.map(y => [y, y])], playerCompYear) : `<span class="meta">${filtComps.length}</span>`}
              </div>
            </div>
            ${filtComps.length ? `<div class="pp-scroll"><table class="pp-comp-tbl"><thead><tr><th>Competition</th><th>Team</th><th class="n">W-L</th><th class="n">KDA</th><th class="n">DPM</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead><tbody>${totRow}${rowsHtml}</tbody></table></div>` : `<div class="pp-pad dim small">${comps.length ? 'No games in this filter.' : 'No games yet'}</div>`}
          </section>`;
        })()}
        <section class="card">
          <div class="ch">
            <div class="pp-tabs">
              <button class="pp-tab ${playerHistTab === 'games' ? 'on' : ''}" data-phtab="games">Recent games</button>
              <button class="pp-tab ${playerHistTab === 'transfers' ? 'on' : ''}" data-phtab="transfers">Transfer history</button>
            </div>
            <span class="meta">${playerHistTab === 'games' ? `Last ${p.history.length}` : `${(p.transfers ?? []).length + (t && !((p.transfers ?? [])[0]?.toId === t.id || (p.transfers ?? [])[0]?.toTag === t.tag) ? 1 : 0)} clubs`}</span>
          </div>
          ${playerHistTab === 'games'
            ? (p.history.length ? `<div class="pp-scroll"><table><tbody>${p.history.map(h => `<tr><td class="dim small">${fmtDate(h.year, h.day)}</td><td class="small">vs ${esc(team(W, h.opp)?.tag ?? '?')}</td><td><span class="tm">${champSprite(h.champ, 20)} ${CHAMPS[h.champ]?.name}</span></td><td class="n small">${h.k}/${h.d}/${h.a}</td><td class="n"><b>${h.rating}</b></td><td><span class="f ${h.win ? 'w' : 'l'}">${h.win ? 'W' : 'L'}</span></td><td>${W.reports[h.g] ? `<a class="small" href="#/report/${h.g}">▸</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="pp-pad dim small">No games yet</div>`)
            : (() => {
                const rawTx = p.transfers ?? [];
                const topMatchesCurrent = !!(t && (rawTx[0]?.toId === t.id || rawTx[0]?.toTag === t.tag));
                const txRows = [
                  ...(t && !topMatchesCurrent ? [{ current: true, year: p.firstYear ?? W.year, day: null, fromId: null, from: 'Original club', fromTag: '', toId: t.id, to: t.name, toTag: t.tag, fee: 0, wage: p.wage ?? 0, kind: 'current' }] : []),
                  ...rawTx.map((tr, idx) => (idx === 0 && topMatchesCurrent ? { ...tr, current: true, wage: tr.wage || p.wage || 0 } : tr)),
                ];
                const teamBadge = (tid, tag) => {
                  const tm = tid ? team(W, tid) : W.teams.find(x => x.tag === tag);
                  return tm ? `<span class="tx-tm">${crest(tm, 14)}<b>${esc(tm.tag)}</b></span>` : `<b>${esc(tag)}</b>`;
                };
                return txRows.length ? `<div class="pp-scroll"><table class="pp-tx-tbl"><thead><tr><th>Date</th><th>Club / Move</th><th class="n">Fee</th><th class="n">Wage</th></tr></thead><tbody>${txRows.map(tr => {
                  const dateTxt = tr.day != null ? `${fmtDate(tr.year, tr.day)} ${tr.year}` : `${tr.year}–now`;
                  const moveHtml = tr.fromTag
                    ? `<span class="tx-move">${teamBadge(tr.fromId, tr.fromTag)}<span class="dim">→</span>${teamBadge(tr.toId, tr.toTag)}</span>`
                    : `<span class="tx-move">${teamBadge(tr.toId, tr.toTag)}<span class="dim small">(Current)</span></span>`;
                  const feeHtml = tr.fee > 0
                    ? `<b class="num">${money(tr.fee)}</b>`
                    : tr.kind === 'current'
                      ? '<span class="dim">—</span>'
                      : `<span class="${tr.kind === 'release' ? 'bad' : tr.kind === 'loan' ? 'warn' : 'dim'}">${esc(TRANSFER_KIND_LABEL[tr.kind] ?? tr.kind ?? 'Free')}</span>`;
                  const wageHtml = tr.wage > 0 ? `${money(tr.wage)}/yr` : '—';
                  return `<tr class="${tr.current ? 'me' : ''}"><td class="dim small">${dateTxt}</td><td class="small" title="${esc(tr.fromTag ? `${tr.from} → ${tr.to}` : tr.to)}">${moveHtml}</td><td class="n small">${feeHtml}</td><td class="n num small dim">${wageHtml}</td></tr>`;
                }).join('')}</tbody></table></div>` : `<div class="pp-pad dim small">Unattached — no transfers recorded yet.</div>`;
              })()}
        </section>
      </div>
      <div class="pp-col">
        ${cardsCard}
        ${dynamicsCard}
      </div>
    </div>
  </div>`;

  const doScout = () => { const e = scout(W, pid); toast(e ?? `Scouting started — added to shortlist (${scoutDays(u)}d).`, !!e); rr(); };
  $('#sc', el)?.addEventListener('click', doScout);
  $('#sc2', el)?.addEventListener('click', doScout);
  $('#sc3', el)?.addEventListener('click', doScout);
  $('#pStar', el)?.addEventListener('click', () => { toggleShortlist(W, pid); rr(); });
  $('#pRenew', el)?.addEventListener('click', () => renewDrawer(W, p));
  $('#pList', el)?.addEventListener('click', () => { transferList(W, pid, !p.listed); toast(p.listed ? `${p.name} transfer-listed.` : `${p.name} removed from list.`); rr(); });
  $('#pProm', el)?.addEventListener('click', () => { const e = promote(W, pid); toast(e ?? `${p.name} promoted to first team.`, !!e); rr(); });
  $('#pDem', el)?.addEventListener('click', () => { const e = demote(W, pid); toast(e ?? `${p.name} moved to academy.`, !!e); rr(); });
  $('#pRecall', el)?.addEventListener('click', () => { const r = recallLoan(W, pid); toast(r.msg, !r.ok); rr(); });
  $('#pLoan', el)?.addEventListener('click', () => {
    const dests = loanTargets(W, p);
    modal(`<div class="ch"><h3>Loan out ${esc(p.name)}</h3><span class="meta">Borrower pays 70% wage · +25% dev speed</span></div>
      ${dests.length ? `<table><tbody>${dests.map(d => `<tr><td>${crest(d, 20)} <b>${esc(d.name)}</b> <span class="dim small">${esc(tierName(d.region, d.tier))} · rep ${d.rep}</span></td><td><button class="btn btn-secondary btn-xs" data-pickloan="${d.id}">Loan until end of ${W.year}</button></td></tr>`).join('')}</tbody></table>` : '<div class="mbody dim">No eligible clubs available right now.</div>'}
      <div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button></div>`,
      (mEl, close) => on(mEl, '[data-pickloan]', 'click', x => { const r = loanOutPlayer(W, pid, x.dataset.pickloan); toast(r.msg, !r.ok); close(); rr(); }));
  });
  $('#pRel', el)?.addEventListener('click', () => {
    modal(`<div class="ch"><h3>Release ${esc(p.name)}?</h3></div><div class="mbody">Compensation owed: <b>${money(releaseCompensation(W, p))}</b> (half of remaining wages).</div><div class="mfoot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-secondary" id="yes">Release</button></div>`,
      (mEl, close) => { mEl.querySelector('#yes').onclick = () => { const err = releasePlayer(W, pid); close(); toast(err ?? `${p.name} released.`, !!err); rr(); }; });
  });
  $('#mediate-agent', el)?.addEventListener('click', () => { const err = agentMediate(W, u, p.id); toast(err ?? `${p.name}'s agent has spoken with them.`, !!err); rr(); });
  on(el, '[data-phtab]', 'click', b => { playerHistTab = b.dataset.phtab; rr(); });
  on(el, '[data-pcscope]', 'click', b => { playerCompScope = b.dataset.pcscope; rr(); });
  $('select[data-pcyear]', el)?.addEventListener('change', e => { playerCompYear = e.target.value; rr(); });
}

export function coachView(el, [cid]) {
  const W = state.W, u = userTeam(W);
  let c = W.coaches?.[cid] ?? null;
  if (!c) {
    for (const t of W.teams ?? []) {
      const found = Object.values(t.staff ?? {}).find(x => x?.id === cid);
      if (found) { c = found; break; }
    }
  }
  if (!c) c = (W.staffPool?.list ?? []).find(x => x?.id === cid) ?? (W.formerPlayerCoaches ?? []).find(x => x?.id === cid) ?? null;
  if (!c) { el.innerHTML = `<div class="pad">${empty('Coach not found', 'This coach is no longer in the database.', '<a class="btn btn-secondary" href="#/club/board">Back to Staff</a>')}</div>`; return; }

  ensureCoach(c, W.year);
  const t = c.teamId ? team(W, c.teamId) : null;
  const own = !!(t && t.id === W.userTeamId);
  const activeRole = c.role ?? c.preferredRole ?? 'head';
  const roleWeights = COACH_ROLE_WEIGHTS[activeRole] ?? COACH_ROLE_WEIGHTS.head;
  const alumniP = c.formerPlayerId ? W.players[c.formerPlayerId] : null;
  const roleOpts = Object.entries(STAFF_ROLES).map(([k, l]) => `<option value="${k}" ${k === activeRole ? 'selected' : ''}>${esc(l)}</option>`).join('');

  let actions = '';
  if (!c.retired) {
    if (own) {
      actions = `<div class="row wrap">
        <button class="btn btn-primary btn-xs" id="cRenew">Renew (+2y)</button>
        <button class="btn btn-ghost btn-xs" id="cFire">Release</button>
      </div>`;
    } else if (!c.teamId) {
      actions = `<div class="row wrap">
        <select id="cRole" aria-label="Role to hire for">${roleOpts}</select>
        <button class="btn btn-primary btn-xs" id="cHire">Hire</button>
      </div>`;
    } else {
      const fee = buyoutOf(W, c);
      actions = `<div class="row wrap">
        <select id="cRole" aria-label="Role to poach for">${roleOpts}</select>
        <button class="btn btn-primary btn-xs" id="cPoach">Poach (Buyout ${money(fee)})</button>
      </div>`;
    }
  }

  const pills = [
    `<span class="pill">${c.role ? esc(STAFF_ROLES[c.role] ?? c.role) : `Prefers ${esc(STAFF_ROLES[c.preferredRole] ?? 'Head coach')}`}</span>`,
    c.retired ? '<span class="pill">Retired</span>' : '',
    ...(c.traits ?? []).map(tr => `<span class="pill hi" title="${esc(COACH_TRAITS[tr] ?? '')}">${esc(tr)}</span>`),
    alumniP ? `<span class="pill">Former pro → ${pLink(alumniP)}</span>` : '',
  ].filter(Boolean).join(' ');

  const attrsCard = card('Attributes', `1–20 scale · ${esc(STAFF_ROLES[activeRole] ?? 'Coach')}`, `<div class="pp-pad">
    ${COACH_ATTRS.map(k => {
      const val = coachAttr(c, k);
      const isKey = (roleWeights[k] ?? 0) >= 0.25;
      return `<div class="pp-attr ${isKey ? 'is-key' : ''}"><span class="${isKey ? 'pp-key' : 'dim'}">${esc(COACH_ATTR_LABEL[k])}</span><b class="num pp-attr-val ${coachValCls(val)}">${val}</b></div>`;
    }).join('')}
  </div>`);

  const roleFitCard = card('Role fit', 'All 5 staff roles', `<div class="pp-pad">
    ${Object.entries(STAFF_ROLES).map(([k, label]) => {
      const fit = roleRating(c, k);
      const isCur = c.role === k;
      const isPref = !c.role && c.preferredRole === k;
      return `<div class="pp-attr ${isCur || isPref ? 'is-key' : ''}"><span class="${isCur || isPref ? 'pp-key' : 'dim'}">${esc(label)}${isCur ? ' <span class="pill">Current</span>' : isPref ? ' <span class="pill">Preferred</span>' : ''}</span><b class="num pp-attr-val ${coachValCls(fit)}">${fit}</b></div>`;
    }).join('')}
  </div>`);

  const st = c.style ?? {};
  const isAiCoach = Boolean(c.teamId && u && c.teamId !== u.id);
  const planInfo = PLAN_PRESETS[st.plan] ?? PLAN_PRESETS.standard;
  const philCard = card('Philosophy & traits', esc(COACH_MENTAL_LABEL[st.mental] ?? st.mental ?? 'Balanced'), `<div class="pp-pad small pp-kv">
    ${!isAiCoach ? `<div class="dim" style="margin-bottom:8px">${st.plan ? esc(styleLine(st)) : '—'}</div>
    <div class="kv"><span>Preferred plan</span><b>${esc(planInfo?.name ?? st.plan ?? 'Standard')}</b></div>` : ''}
    <div class="kv"><span>Mentality</span><b>${esc(COACH_MENTAL_LABEL[st.mental] ?? st.mental ?? '—')}</b></div>
    <div class="kv"><span>Draft approach</span><b style="text-transform:capitalize">${esc(st.draft ?? '—')}</b></div>
    <div class="kv"><span>Card tendencies</span><b>${st.cards ? `${esc(st.cards.risk)} · ${esc((st.cards.tags ?? []).join(' + '))}` : '—'}</b></div>
    <h4 class="caps dim mt">Coaching traits</h4>
    ${(c.traits ?? []).length
      ? c.traits.map(tr => `<div class="cp-trait"><span class="pill hi">${esc(tr)}</span><span class="dim">${esc(COACH_TRAITS[tr] ?? '')}</span></div>`).join('')
      : '<div class="dim">No special traits.</div>'}
  </div>`);

  const trophiesCard = card('Trophy cabinet', `${(c.trophies ?? []).length} honours`, `<div class="pp-pad ch-trophies">
    ${(c.trophies ?? []).length
      ? c.trophies.map(tr => `<span class="ch-trophy">🏆 ${esc(typeof tr === 'string' ? tr : (tr.label ?? `${tr.comp ?? ''} ${tr.year ?? ''}`))}</span>`).join('')
      : '<span class="dim small">No trophies won yet.</span>'}
  </div>`);

  const histRows = [];
  if (t) {
    histRows.push(`<tr><td>${tLink(t)}</td><td class="small">${esc(STAFF_ROLES[c.role] ?? c.role ?? 'Staff')}</td><td class="dim small">${c.since ?? W.year}–now</td><td><span class="good small">Active</span></td></tr>`);
  }
  for (const h of (c.history ?? []).slice().reverse()) {
    const ht = h.teamId ? team(W, h.teamId) : null;
    histRows.push(`<tr><td>${ht ? tLink(ht) : esc(h.teamName ?? h.teamId ?? '—')}</td><td class="small">${esc(STAFF_ROLES[h.role] ?? h.role ?? 'Staff')}</td><td class="dim small">${h.from}–${h.to}</td><td class="small ${h.how === 'sacked' ? 'bad' : h.how === 'poached' ? 'gold' : 'dim'}">${esc(h.how ?? '—')}</td></tr>`);
  }
  const histCard = card('Career history', `${histRows.length} spells`, histRows.length
    ? `<div class="pp-scroll"><table><thead><tr><th>Club</th><th>Role</th><th>Years</th><th>How</th></tr></thead><tbody>${histRows.join('')}</tbody></table></div>`
    : `<div class="pp-pad dim small">No previous clubs recorded.</div>`);

  el.innerHTML = `<div class="pp-dash${teamViewTab === 'history' ? ' pp-dash-scroll' : ''}">
    <section class="card pp-hero">
      <div class="row between wrap">
        <div class="row" style="gap:14px;align-items:center">
          ${sprite(c.id, t?.color ?? '#556', 64)}
          <div>
            <div class="row wrap small" style="gap:8px;align-items:baseline">
              <h1 class="disp xxl">${esc(c.name)}</h1>
              ${tLink(t)}
              <span class="caps dim">Age ${c.age ?? '—'} · ${esc(c.region ?? '—')} · Rep ${c.reputation ?? '—'} · ${money(c.wage)}/yr${t ? ` · ends ${c.contractEnd}` : ''}</span>
            </div>
            <div class="row wrap small" style="gap:6px;margin-top:4px">${pills}</div>
          </div>
        </div>
        ${actions}
      </div>
    </section>

    <div class="pp-grid">
      <div class="pp-col">
        ${attrsCard}
        ${roleFitCard}
      </div>
      <div class="pp-col">
        ${philCard}
        ${trophiesCard}
      </div>
      <div class="pp-col">
        ${histCard}
      </div>
    </div>
  </div>`;

  $('#cRenew', el)?.addEventListener('click', () => { const r = renewCoach(W, c.role, 2); toast(r.msg, !r.ok); rr(); });
  $('#cFire', el)?.addEventListener('click', () => { fireStaff(W, c.role); toast(`${c.name} released.`); rr(); });
  $('#cHire', el)?.addEventListener('click', () => { const role = $('#cRole', el).value; const err = hireStaff(W, role, c.id); toast(err ?? `${c.name} hired as ${STAFF_ROLES[role]}.`, !!err); rr(); });
  $('#cPoach', el)?.addEventListener('click', () => { const role = $('#cRole', el).value; const r = poachCoach(W, role, c.id); toast(r.msg, !r.ok); rr(); });
}

let teamViewTab = 'overview', teamViewTid = null, teamRosterTab = 'first';

export function teamView(el, [tid]) {
  const W = state.W, t = team(W, tid), u = userTeam(W);
  if (!t) { el.innerHTML = `<div class="pad">${empty('Club not found')}</div>`; return; }
  if (teamViewTid !== t.id) { teamViewTid = t.id; teamViewTab = 'overview'; teamRosterTab = 'first'; }

  const own = t.id === W.userTeamId;
  const rival = !own && u && isRivalry(W, u.id, t.id);
  const head = headOf(t);
  const starters = (t.starters ?? []).map(id => W.players[id]).filter(Boolean);
  const first = teamPlayers(W, t);
  const subs = first.filter(p => !(t.starters ?? []).includes(p.id));
  const acad = academyPlayers(W, t);
  const allSquad = [...first, ...acad];

  // League standing for this club's region & tier
  const regIdx = REGIONS.indexOf(t.region);
  const sp = currentSplit(W);
  const compKey = `${W.year}-${sp}-${regIdx}-${t.tier}`;
  const lg = W.comps?.[compKey];
  const lgRows = lg ? sortedTable(lg.table) : [];
  const rank = lgRows.findIndex(r => r.id === t.id) + 1;
  const lgRow = rank ? lgRows[rank - 1] : null;

  // Season stats & form
  const rec5 = recent(W, t.id, 5);
  const agg = seasonAgg(W, t);
  const scoreDiff = agg.gp ? (agg.score - agg.sa) / agg.gp : 0;
  const fbRate = agg.gp ? agg.fb / agg.gp : 0;
  const avgMins = agg.gp ? agg.mins / agg.gp : 0;
  const fmtMins = v => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, '0')}`;

  // Strength, chemistry, age, and wage bill (AI clubs NEVER expose cash, sponsors, debt, or wage cap)
  const str = strength(W, t);
  const chem = Math.round(teamChem(t));
  const avgAge = starters.length ? (starters.reduce((s, p) => s + p.age, 0) / starters.length) : 0;
  const pay = payroll(W, t);
  const avgStarterWage = starters.length ? Math.round(starters.reduce((s, p) => s + (p.wage ?? 0), 0) / starters.length) : 0;
  const expiring = first.filter(p => p.contractEnd <= W.year).length;

  // Doctrine & history
  const docId = doctrineOfPlan(t.plan);
  const doc = DOCTRINES[docId];
  const hist = ensureClubHistory(t);
  const trophies = hist.trophies ?? [];
  const jerseys = hist.retiredJerseys ?? [];
  const rec = clubRecords(W, t);
  const legends = clubLegends(W, t, 12);
  const seasons = (t.history ?? []).slice().reverse();

  // Pills in hero (strictly public info for AI clubs)
  const pills = [
    `<span class="pill">${esc(t.tag)}</span>`,
    `<span class="pill">${esc(REGION_INFO[t.region]?.tag ?? t.region)}</span>`,
    own ? '<span class="pill hi">Your Club</span>' : '',
    rival ? '<span class="tag bad">Rival</span>' : '',
    own && doc ? `<span class="pill" title="${esc(doc.summary)}">${esc(doc.name)}</span>` : '',
    trophies.length ? `<span class="pill hi">🏆 ${trophies.length}</span>` : '',
  ].filter(Boolean).join(' ');

  const actions = `<div class="row wrap" style="gap:8px;align-items:center">
    <div class="pp-tabs" role="tablist">
      <button class="pp-tab ${teamViewTab === 'overview' ? 'on' : ''}" data-tptab="overview">Overview</button>
      <button class="pp-tab ${teamViewTab === 'history' ? 'on' : ''}" data-tptab="history">History (${trophies.length})</button>
    </div>
    ${own
      ? '<a class="btn btn-primary btn-xs" href="#/squad">Manage Squad</a><a class="btn btn-secondary btn-xs" href="#/club">Club Hub</a>'
      : '<a class="btn btn-secondary btn-xs" href="#/competitions/world">World Pyramid</a>'}
  </div>`;

  // KPI #4: Own club shows Finances & Payroll; AI club shows ONLY public Player Wage Bill
  const wageKpi = own
    ? (() => {
        const cap = effectiveWageBudget(t);
        const capPct = Math.min(100, Math.round((pay / Math.max(1, cap)) * 100));
        return `<div class="card pp-kpi">
          <span class="caps dim">Cash &amp; Payroll</span>
          <b class="disp xl num ${t.cash < 0 ? 'bad' : ''}">${money(t.cash)}</b>
          ${bar(capPct, pay > cap ? 'var(--c-bad)' : capPct > 85 ? 'var(--c-warn)' : 'var(--c-blue)', '100%')}
          <span class="pp-sub ${pay > cap ? 'bad' : 'dim'}">${money(pay)} / ${money(cap)} budget</span>
        </div>`;
      })()
    : `<div class="card pp-kpi">
        <span class="caps dim">Player Wage Bill</span>
        <b class="disp xl num">${money(pay)}<span class="dim small">/yr</span></b>
        <span class="pp-sub dim">Avg starter ${money(avgStarterWage)} · ${expiring} expiring</span>
      </div>`;

  const kpisHtml = `<section class="tp-kpis">
    <div class="card pp-kpi">
      <span class="caps dim">${esc(sp === 'spring' ? 'Spring' : 'Summer')} Standing</span>
      <b class="disp xl num">${rank ? `#${rank}` : '—'}${lgRows.length ? ` <span class="dim small">/ ${lgRows.length}</span>` : ''}</b>
      <span class="pp-sub dim">${lgRow ? `${lgRow.w}-${lgRow.l} · diff ${lgRow.k - lgRow.d >= 0 ? '+' : ''}${lgRow.k - lgRow.d}` : 'No league games yet'}</span>
    </div>
    <div class="card pp-kpi">
      <span class="caps dim">Strength &amp; Chem</span>
      <b class="disp xl num">${str} <span class="dim small">· chem <span class="${chem >= 60 ? 'good' : chem < 40 ? 'bad' : ''}">${chem}</span></span></b>
      <span class="pp-sub dim">Avg starter age ${avgAge ? avgAge.toFixed(1) : '—'} · ${first.length} first / ${acad.length} acad</span>
    </div>
    <div class="card pp-kpi">
      <span class="caps dim">Season Metrics</span>
      <b class="disp xl num ${scoreDiff > 0 ? 'good' : scoreDiff < 0 ? 'bad' : ''}">${agg.gp ? `${scoreDiff >= 0 ? '+' : ''}${scoreDiff.toFixed(1)}` : '—'} <span class="dim small">diff/g</span></b>
      <span class="pp-sub dim">${agg.gp ? `FB ${pct(fbRate)} · Avg ${fmtMins(avgMins)} · ${agg.gp} GP` : 'No games played this year'}</span>
    </div>
    ${wageKpi}
    <div class="card pp-kpi">
      <span class="caps dim">Club Prestige</span>
      <b class="disp xl num">Rep ${t.rep}</b>
      <span class="pp-sub dim">Coach ${coachRating(t)}/20 · All-time ${rec.wins}-${rec.games - rec.wins} (${rec.winPct}%)</span>
    </div>
  </section>`;

  let mainHtml = '';
  if (teamViewTab === 'history') {
    mainHtml = `<div class="cb-hist-stack">
      <div class="cb-hist-top">
        ${card('Trophy cabinet', `${trophies.length} honours`, `<div class="cb-body ch-trophies">${trophies.length ? trophies.map(tr => `<span class="ch-trophy">🏆 ${esc(tr.label ?? `${tr.comp} ${tr.year}`)}</span>`).join('') : '<span class="dim small">No trophies won yet.</span>'}</div>`)}
        ${card('Retired jerseys', `${jerseys.length} in the rafters`, `<div class="cb-body ch-jerseys">${jerseys.length ? jerseys.map(j => `<div class="ch-jersey"><b class="disp">#${j.number}</b><span>${esc(j.name)}</span><span class="dim small">${esc(j.role)} · ${j.year}</span></div>`).join('') : '<span class="dim small">No retired jerseys yet.</span>'}</div>`)}
      </div>
      <div class="cb-hist-row">
        ${teamTournamentHistoryCard(W, t)}
        ${card('Season-by-season', `${seasons.length} completed`, `<div class="cb-body">${seasons.length ? `<table><thead><tr><th>Year</th><th>League</th><th>Target</th><th class="n">Best</th><th>Result</th></tr></thead><tbody>${seasons.map(s => `<tr><td class="num"><b>${s.year}</b></td><td class="dim small">${esc(tierName(t.region, s.tier))}</td><td class="small">${esc(s.target ?? '—')}</td><td class="n num">${s.best && s.best < 99 ? ordinal(s.best) : '—'}</td><td class="${s.met ? 'good' : s.met === false ? 'bad' : 'dim'} small">${s.met ? 'Met ✓' : s.met === false ? 'Missed' : '—'}</td></tr>`).join('')}</tbody></table>` : '<span class="dim small">Completed seasons will be archived here after each rollover.</span>'}</div>`)}
      </div>
      <div class="cb-hist-row">
        ${card('Club legends', `${legends.length} tracked`, `<div class="cb-body">${legends.length ? `<table><thead><tr><th>Player</th><th>Tier</th><th class="n">GP</th><th class="n">W%</th><th class="n">KDA</th><th class="n">MVP</th><th class="n">🏆</th>${own ? '<th></th>' : ''}</tr></thead><tbody>${legends.map(l => {
          const eligible = own && !l.hasRetiredJersey && (l.gp >= LEGEND_MIN_GAMES || l.trophies >= 1);
          const nameCell = W.players[l.pid] ? `<a href="#/player/${l.pid}">${esc(l.name)}</a>` : esc(l.name);
          return `<tr><td>${nameCell}${l.jersey != null ? ` <span class="pill hi">#${l.jersey}</span>` : ''}</td><td><span class="${l.tier === 'Legend' ? 'gold' : l.tier === 'Icon' ? 'good' : 'dim'} small">${l.tier}</span></td><td class="n">${l.gp}</td><td class="n">${l.winPct}%</td><td class="n">${l.kda}</td><td class="n">${l.mvp}</td><td class="n">${l.trophies || '—'}</td>${own ? `<td class="n">${eligible ? `<button class="btn btn-ghost btn-xs" data-retire-jersey="${l.pid}" data-rname="${esc(l.name)}">Retire #</button>` : ''}</td>` : ''}</tr>`;
        }).join('')}</tbody></table>` : '<span class="dim small">Play matches to build club legends.</span>'}</div>`)}
        ${card('All-time club records', `${rec.games} games played`, `<div class="cb-body">
          <div class="kv small"><span>All-time record</span><b class="num">${rec.wins}-${rec.games - rec.wins} (${rec.winPct}%)</b></div>
          <div class="kv small"><span>Best win streak</span><b class="num">${rec.bestStreak}W <span class="dim">(cur ${rec.curStreak}W)</span></b></div>
          <div class="kv small"><span>Biggest win</span><b>${rec.biggestWin ? `${esc(rec.biggestWin.score)} vs ${esc(rec.biggestWin.oppTag)} <span class="dim">(${rec.biggestWin.year})</span>` : '<span class="dim">—</span>'}</b></div>
          <div class="kv small"><span>Most kills (game)</span><b>${rec.mostKillsGame ? `${esc(rec.mostKillsGame.name)} (${rec.mostKillsGame.kda}) <span class="dim">${rec.mostKillsGame.year}</span>` : '<span class="dim">—</span>'}</b></div>
          <div class="kv small"><span>Best match rating</span><b>${rec.bestRatingGame ? `${esc(rec.bestRatingGame.name)} (${rec.bestRatingGame.rating}) <span class="dim">${rec.bestRatingGame.year}</span>` : '<span class="dim">—</span>'}</b></div>
          <div class="kv small"><span>Most appearances</span><b>${rec.mostGames ? `${esc(rec.mostGames.name)} <span class="dim">(${rec.mostGames.gp} GP)</span>` : '<span class="dim">—</span>'}</b></div>
          <div class="kv small"><span>All-time kills</span><b>${rec.mostKills ? `${esc(rec.mostKills.name)} <span class="dim">(${rec.mostKills.k})</span>` : '<span class="dim">—</span>'}</b></div>
          <div class="kv small"><span>All-time MVPs</span><b>${rec.mostMvps ? `${esc(rec.mostMvps.name)} <span class="dim">(${rec.mostMvps.mvp})</span>` : '<span class="dim">—</span>'}</b></div>
        </div>`)}
      </div>
    </div>`;
  } else {
    // Roster table helper
    const rosterRow = (p, roleKey) => {
      const k = knowledge(W, p);
      const hb = healthBadge(p);
      const bosman = !own && u && canPreContract(W, p, u);
      const starred = (W.shortlist ?? []).includes(p.id);
      const ovCell = own || k.exact
        ? `<b>${overall(p, ROLES.includes(roleKey) ? roleKey : p.role)}</b>`
        : `<span class="dim" title="Scout to reveal ability">?</span>`;
      const actCell = own ? '' : `<td class="n"><div class="row" style="justify-content:flex-end;gap:4px">
        <button class="btn btn-ghost btn-xs ${starred ? 'gold' : ''}" data-tpstar="${p.id}" title="${starred ? 'Remove from shortlist' : 'Add to shortlist'}">${starred ? '★' : '☆'}</button>
        ${k.exact ? '' : k.scouting ? `<span class="dim small">${Math.round(k.progress * 100)}%</span>` : `<button class="btn btn-ghost btn-xs" data-tpscout="${p.id}" title="Scout (${money(SCOUT_COST)})">Scout</button>`}
        <a class="btn btn-secondary btn-xs" href="#/negotiate/${p.id}">${bosman ? 'Approach' : 'Bid'}</a>
      </div></td>`;
      return `<tr>
        <td class="dim small">${esc(ROLE_SHORT[roleKey] ?? roleKey)}</td>
        <td><span class="tm">${sprite(p.id, t.color, 24)} ${flagIcon(nationalityOf(p), 18)} ${pLink(p)}${p.listed ? ' <span class="pill">Listed</span>' : ''}${bosman ? ' <span class="pill">Bosman</span>' : ''}${hb ? ` <span class="tag ${hb.unavailable ? 'bad' : 'warn'}" title="${esc(hb.note)}">${esc(hb.text)}</span>` : ''}</span></td>
        <td class="n num">${p.age}</td>
        <td class="n num">${ovCell}</td>
        <td><span class="tm">${spark(p.form)}</span></td>
        <td class="num ${p.contractEnd <= W.year ? 'warn' : 'dim'}">${p.contractEnd}</td>
        <td class="n num">${money(p.wage)}</td>
        ${actCell}
      </tr>`;
    };

    const showAcad = teamRosterTab === 'academy';
    const rosterRowsHtml = showAcad
      ? (acad.length ? acad.map(p => rosterRow(p, p.role)).join('') : `<tr><td colspan="${own ? 7 : 8}" class="dim small">No academy players at this club.</td></tr>`)
      : [
          ...starters.map((p, i) => rosterRow(p, ROLES[i] ?? p.role)),
          ...(subs.length ? [`<tr class="group"><td colspan="${own ? 7 : 8}">Substitutes (${subs.length})</td></tr>`, ...subs.map(p => rosterRow(p, p.role))] : []),
        ].join('');

    const rosterCard = `<section class="card">
      <div class="ch">
        <div class="row" style="gap:10px;align-items:center">
          <h3>Squad</h3>
          <div class="pp-tabs">
            <button class="pp-tab ${!showAcad ? 'on' : ''}" data-tproster="first">First Team (${first.length})</button>
            <button class="pp-tab ${showAcad ? 'on' : ''}" data-tproster="academy">Academy (${acad.length})</button>
          </div>
        </div>
        <span class="meta">${own ? `${allSquad.length} players` : `Player wages public · Scout ${money(SCOUT_COST)}`}</span>
      </div>
      <div class="pp-scroll">
        <table>
          <thead><tr><th>Role</th><th>Player</th><th class="n">Age</th><th class="n">OVR</th><th>Form</th><th>Ends</th><th class="n">Wage</th>${own ? '' : '<th></th>'}</tr></thead>
          <tbody>${rosterRowsHtml}</tbody>
        </table>
      </div>
    </section>`;

    // Coaching staff card (all 5 roles; no hidden AI financial data)
    const staffEntries = Object.entries(STAFF_ROLES).map(([k, label]) => {
      const c = t.staff?.[k] ?? null;
      if (c) ensureCoach(c, W.year);
      const fit = c ? roleRating(c, k) : null;
      return `<div class="tp-staff-row">
        <span class="tp-staff-left"><span class="dim small tp-srole">${esc(label)}</span>${c ? `<b>${cLink(c)}</b>${(c.traits ?? []).length ? ` <span class="pill hi">${esc(c.traits[0])}</span>` : ''}` : '<span class="dim small">Vacant</span>'}</span>
        <span class="num">${c ? `<b class="${coachValCls(fit)}">${fit}</b><span class="dim small">/20</span>` : '<span class="dim">—</span>'}</span>
      </div>`;
    }).join('');
    const staffCard = card('Coaching staff', `${Object.values(t.staff ?? {}).filter(Boolean).length}/5 filled`, `<div class="tp-body">${staffEntries}</div>`, 'tp-compact');

    // Tactical identity & facilities (AI strategy preset is hidden from the user)
    const facKeys = ['training', 'analytics', 'academy', 'media'];
    const tactCard = own
      ? card('Identity & facilities', doc ? esc(doc.name) : 'Standard', `<div class="tp-body">
          ${doc ? `<div class="small"><b>${esc(doc.name)}</b> <span class="dim">· ${esc(doc.summary)}</span></div>` : ''}
          ${head?.style ? `<div class="small dim" style="margin-top:4px">${esc(styleLine(head.style))}</div>` : ''}
          <div class="tp-fac-grid">${facKeys.map(fk => `<div class="tp-fac"><span class="caps dim" style="font-size:10px">${esc(FACILITIES[fk]?.name ?? fk)}</span><b class="num">Lv ${t.facilities?.[fk] ?? 1}</b></div>`).join('')}</div>
        </div>`, 'tp-compact')
      : card('Club facilities', 'Strategy hidden', `<div class="tp-body">
          <div class="tp-fac-grid">${facKeys.map(fk => `<div class="tp-fac"><span class="caps dim" style="font-size:10px">${esc(FACILITIES[fk]?.name ?? fk)}</span><b class="num">Lv ${t.facilities?.[fk] ?? 1}</b></div>`).join('')}</div>
        </div>`, 'tp-compact');

    // Matches & H2H card
    const clubSeries = Object.values(W.series ?? {}).filter(s => s && (s.a === t.id || s.b === t.id));
    const recentSer = clubSeries.filter(s => s.winner).sort((a, b) => b.day - a.day).slice(0, 5);
    const nextSer = clubSeries.filter(s => !s.winner).sort((a, b) => a.day - b.day).slice(0, 3);
    let h2hHtml = '';
    if (!own && u) {
      const h2hGames = (W.games ?? []).filter(g => (g.blue === u.id && g.red === t.id) || (g.red === u.id && g.blue === t.id));
      const uWins = h2hGames.filter(g => g.winner === u.id).length;
      const tWins = h2hGames.length - uWins;
      const wc = winChance(W, u, t);
      h2hHtml = `<div class="tp-h2h">
        <span>vs <b>${esc(u.tag)}</b>: ${h2hGames.length ? `<b class="${uWins > tWins ? 'good' : uWins < tWins ? 'bad' : ''}">${uWins}–${tWins}</b> <span class="dim small">(${h2hGames.length}g)</span>` : '<span class="dim">No meetings yet</span>'}</span>
        <span class="dim small">Projected win: <b class="num">${pct(wc)}</b></span>
      </div>`;
    }
    const recentGameIds = new Set(recentSer.flatMap(s => s.games ?? []));
    const gameById = new Map();
    for (const g of W.games ?? []) if (recentGameIds.has(g.id)) gameById.set(g.id, g);
    const matchRows = [
      ...nextSer.map(s => {
        const opp = team(W, s.a === t.id ? s.b : s.a);
        return `<div class="tp-match-row">
          <span><span class="pill">Next</span> <span class="dim small">${fmtDate(W.year, s.day, { day: 'numeric', month: 'short' })}</span> vs ${opp ? tLink(opp) : 'TBD'}</span>
          <span class="dim small">Bo${s.bestOf}</span>
        </div>`;
      }),
      ...recentSer.map(s => {
        const opp = team(W, s.a === t.id ? s.b : s.a);
        const won = s.winner === t.id;
        const sc = `${s.wins?.[t.id] ?? 0}–${s.wins?.[opp?.id] ?? 0}`;
        const lastG = s.games?.at(-1);
        const gScores = (s.games ?? []).map(gid => {
          const g = gameById.get(gid);
          if (!g?.score) return null;
          const myIdx = g.blue === t.id ? 0 : 1;
          const myS = Math.round(g.score[myIdx] ?? 0), oppS = Math.round(g.score[1 - myIdx] ?? 0);
          const txt = `${myS}–${oppS}`;
          const cls = g.winner === t.id ? 'good' : 'bad';
          return W.reports?.[gid]
            ? `<a href="#/report/${gid}" class="${cls}" title="Open match report">${txt}</a>`
            : `<span class="${cls}">${txt}</span>`;
        }).filter(Boolean);
        const scoreHtml = s.bestOf === 1 && gScores.length === 1
          ? `<b class="num">${gScores[0]}</b>`
          : `${lastG ? `<a href="#/report/${lastG}" class="num"><b>${sc}</b></a>` : `<b class="num">${sc}</b>`}${gScores.length ? ` <span class="dim small num">(${gScores.join(', ')})</span>` : ''}`;
        return `<div class="tp-match-row">
          <span><span class="f ${won ? 'w' : 'l'}">${won ? 'W' : 'L'}</span> <span class="dim small">${fmtDate(W.year, s.day, { day: 'numeric', month: 'short' })}</span> vs ${opp ? tLink(opp) : '—'}</span>
          <span style="text-align:right">${scoreHtml}</span>
        </div>`;
      }),
    ].join('');
    const matchesCard = card('Fixtures & results', `${recentSer.length} played · ${nextSer.length} upcoming`, `<div class="tp-body">${h2hHtml}${matchRows || '<span class="dim small">No fixtures scheduled yet.</span>'}</div>`);

    mainHtml = `<div class="tp-grid">
      <div class="tp-col">${rosterCard}</div>
      <div class="tp-col">${staffCard}${tactCard}${matchesCard}</div>
    </div>`;
  }

  el.innerHTML = `<div class="pp-dash${teamViewTab === 'history' ? ' pp-dash-scroll' : ''}">
    <section class="card pp-hero">
      <div class="row between wrap" style="gap:12px">
        <div class="row" style="gap:14px;align-items:center">
          ${crest(t, 64)}
          <div>
            <div class="row wrap small" style="gap:8px;align-items:baseline">
              <h1 class="disp xxl">${esc(t.name)}</h1>
              <span class="caps dim">${esc(tierName(t.region, t.tier))} · Rep ${t.rep}</span>
              ${rec5.length ? `<span>${wl(rec5)}</span>` : ''}
            </div>
            <div class="row wrap small" style="gap:6px;margin-top:4px">${pills}</div>
          </div>
        </div>
        ${actions}
      </div>
    </section>
    ${kpisHtml}
    ${mainHtml}
  </div>`;

  on(el, '[data-tptab]', 'click', b => { teamViewTab = b.dataset.tptab; rr(); });
  on(el, '[data-tproster]', 'click', b => { teamRosterTab = b.dataset.tproster; rr(); });
  on(el, '[data-tpstar]', 'click', b => { toggleShortlist(W, b.dataset.tpstar); rr(); });
  on(el, '[data-tpscout]', 'click', b => {
    const err = scout(W, b.dataset.tpscout);
    toast(err ?? `Scouting started — added to shortlist. Report in ${scoutDays(u)} days.`, !!err);
    rr();
  });
  if (own) wireRetireJersey(el, W, t);
}

// ================= Solo Queue =================
const SOLOQ_SERVERS = {
  'Eastern Crown': 'KR',
  'Jade Delta': 'CN',
  'Westmark': 'EUW',
  'Frontier': 'NA',
  'Sunward': 'APAC',
};
const SOLOQ_ROLE_LABELS = [['', 'All'], ['Top', 'Van'], ['Jungle', 'Rov'], ['Mid', 'Str'], ['Carry', 'Car'], ['Support', 'War']];
const SOLOQ_POOL_LABELS = [['all', 'All'], ['pros', 'Pros'], ['amateurs', 'Amateurs'], ['squad', 'My Squad'], ['prodigies', 'Prodigies']];
const sqTierCls = tier => (tier === 'Challenger' ? 'sqq-tier-chall' : tier === 'Grandmaster' ? 'sqq-tier-gm' : tier === 'Master' ? 'sqq-tier-master' : 'sqq-tier-dia');
const fmtSqDur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const sqState = { region: null, pool: 'all', role: '', q: '', selMatch: null, rightTab: 'matches', selPlayer: null, filtersOpen: false };

export function soloqScreen(el, args = []) {
  const W = state.W, u = userTeam(W);
  const sq = ensureSoloQ(W);
  const argReg = args[0] ? decodeURIComponent(args[0]) : null;
  if (argReg && REGIONS.includes(argReg)) sqState.region = argReg;
  if (!sqState.region || !REGIONS.includes(sqState.region)) sqState.region = u?.region ?? REGIONS[0];
  const region = sqState.region;
  const server = SOLOQ_SERVERS[region] ?? REGION_INFO[region]?.tag ?? region;

  const allRows = soloqLeaderboard(W, region);
  const q = sqState.q.trim().toLowerCase();
  const filtered = allRows.filter(r => {
    if (sqState.pool === 'pros' && !r.teamId) return false;
    if (sqState.pool === 'amateurs' && !(r.amateur && !r.teamId)) return false;
    if (sqState.pool === 'squad' && r.teamId !== u?.id) return false;
    if (sqState.pool === 'prodigies' && !r.prodigy) return false;
    if (sqState.role && r.role !== sqState.role) return false;
    if (q && !`${r.name} ${r.teamTag}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const challCount = allRows.filter(r => r.tier === 'Challenger').length;
  const prodigyCount = allRows.filter(r => r.prodigy).length;
  const matches = soloqRecentMatches(W, region, 25);
  const selMatch = matches.find(m => m.id === sqState.selMatch) ?? matches[0] ?? null;
  if (selMatch) sqState.selMatch = selMatch.id;

  const pol = SOLOQ_POLICIES[sq.policy] ?? SOLOQ_POLICIES.standard;
  const polTooltip = 'Light: halves pro SoloQ volume to protect condition & reduce wrist RSI risk. Standard: balanced daily routine. Grind: +2 games/day for faster champion mastery & LP climb (−2 condition/day & higher wrist RSI risk).';

  const regionPills = REGIONS.map(r => {
    const srv = SOLOQ_SERVERS[r] ?? REGION_INFO[r]?.tag ?? r;
    const isBoot = sq.bootcampRegion === r;
    return `<button class="chip ${r === region ? 'on' : ''}" data-sqreg="${esc(r)}">${esc(REGION_INFO[r].league)} · ${srv}${isBoot ? ' <span class="gold" title="Explicit Super Server bootcamp active for your squad">⚡</span>' : ''}</button>`;
  }).join('');

  const poolChips = SOLOQ_POOL_LABELS.map(([k, l]) => `<button class="chip ${sqState.pool === k ? 'on' : ''}" data-sqpool="${k}">${l}</button>`).join('');

  const roleChips = SOLOQ_ROLE_LABELS.map(([k, l]) => `<button class="chip ${sqState.role === k ? 'on' : ''}" data-sqrole="${k}">${l}</button>`).join('');

  const lbRows = filtered.slice(0, 400).map(r => {
    const p = W.players[r.pid];
    if (!p) return '';
    const t = r.teamId ? team(W, r.teamId) : null;
    const isMine = r.teamId && r.teamId === u?.id;
    const isUnsignAm = r.amateur && !r.teamId;
    const k = knowledge(W, p);
    const sc = W.scouting[p.id];
    const starred = W.shortlist.includes(p.id);
    const wrPct = r.gp ? Math.round(r.wr * 100) : 0;
    const wrCls = !r.gp ? 'dim' : wrPct >= 58 ? 'good' : (wrPct <= 45 && r.gp >= 5 ? 'bad' : '');
    const streakTxt = !r.streak ? '<span class="dim">—</span>'
      : r.streak > 0 ? `<span class="${r.streak >= 3 ? 'good' : 'dim'}">${r.streak}W</span>`
      : `<span class="${r.streak <= -3 ? 'bad' : 'dim'}">${Math.abs(r.streak)}L</span>`;
    const champsHtml = r.topChamps.length
      ? `<div class="sqq-champs">${r.topChamps.map(c => `<span title="${esc(`${CHAMPS[c.champ]?.name ?? c.champ}: ${c.w}W-${c.gp - c.w}L (${Math.round(c.wr * 100)}%)`)}">${champSprite(c.champ, 20)}</span>`).join('')}</div>`
      : '<span class="dim small">—</span>';
    let actHtml = '';
    if (isMine) {
      actHtml = '<span class="dim small">Squad</span>';
    } else {
      const scoutOrOffer = isUnsignAm
        ? (k.exact
          ? `<a class="btn btn-primary btn-xs" href="#/negotiate/${p.id}">Offer</a>`
          : (sc && !sc.done
            ? `<span class="dim small">${Math.round(k.progress * 100)}%</span>`
            : `<button class="btn btn-secondary btn-xs" data-sqscout="${p.id}" title="Scout amateur (${money(SCOUT_COST)})">Scout</button>`))
        : '';
      actHtml = `<div class="row sqq-acts">${scoutOrOffer}<button class="btn btn-ghost btn-xs sqq-star ${starred ? 'gold' : ''}" data-sqstar="${p.id}" title="${starred ? 'Remove from shortlist' : 'Add to shortlist'}">${starred ? '★' : '☆'}</button></div>`;
    }
    const isSelP = sqState.rightTab === 'history' && sqState.selPlayer === p.id;
    const roleTag = ROLE_SHORT[r.role] ?? r.role;
    const mobileSub = `<span class="m-sqq-sub"><span class="${sqTierCls(r.tier)}">${esc(r.tier)}</span> <b class="num">${r.lp.toLocaleString()}</b> LP · ${esc(roleTag)} · ${r.gp ? `<span class="${wrCls}">${wrPct}%</span>` : '<span class="dim">0%</span>'}</span>`;
    return `<tr class="link ${isMine ? 'me' : ''}${isSelP ? ' sqq-row-sel' : ''}" data-sqplayer="${p.id}" title="Click row to view last 10 SoloQ games">
      <td class="n num ${r.rank === 1 ? 'gold' : r.rank <= 3 ? 'good' : 'dim'}"><b>${r.rank}</b></td>
      <td class="sqq-pcell"><div class="tm">${sprite(p.id, t?.color ?? '#556', 22)} ${flagIcon(nationalityOf(p), 18)} ${pLink(p)} ${t ? `<span class="tag">${esc(t.tag)}</span>` : isUnsignAm ? '<span class="pill">Amateur</span>' : '<span class="tag">FA</span>'}${r.academy ? ` <span class="pill">Academy · ${esc(r.academy)}</span>` : ''}${r.prodigy ? ' <span class="tag sqq-prodigy">🔥 Prodigy</span>' : ''}</div>${mobileSub}</td>
      <td class="dim small">${roleTag}</td>
      <td class="n">${potGrade(p)}</td>
      <td><span class="sqq-tier-wrap">${rankCrest(r.tier, 22)}<span class="sqq-tier ${sqTierCls(r.tier)}">${esc(r.tier)}</span> <b class="num">${r.lp.toLocaleString()}</b> <span class="dim small">LP</span></span></td>
      <td class="n num">${r.gp ? `${r.w}-${r.l} <span class="${wrCls}">(${wrPct}%)</span>` : '<span class="dim">0-0</span>'}</td>
      <td class="n num">${streakTxt}</td>
      <td>${champsHtml}</td>
      <td class="n">${actHtml}</td>
    </tr>`;
  }).join('');

  const matchListHtml = matches.map(m => {
    const mvpP = W.players[m.mvp];
    const mvpTuple = m.players.find(x => x[0] === m.mvp);
    const hasMine = u && m.players.some(x => W.players[x[0]]?.teamId === u.id);
    const winCls = m.winner === 0 ? 'blue' : 'red';
    return `<button class="sqq-mrow ${selMatch?.id === m.id ? 'on' : ''} ${hasMine ? 'mine' : ''}" data-sqmatch="${m.id}">
      <div class="row between">
        <div class="row" style="gap:6px">
          <b class="${winCls} small">${m.winner === 0 ? 'BLUE WIN' : 'RED WIN'}</b>
          <span class="num small">${m.avgLp.toLocaleString()} LP</span>
          <span class="dim small num">${fmtSqDur(m.dur)}</span>
          ${hasMine ? '<span class="hd-you">YOUR PRO</span>' : ''}
        </div>
        <span class="dim small">${fmtDate(m.year, m.day, { day: 'numeric', month: 'short' })}</span>
      </div>
      <div class="row between small sqq-mfoot">
        <span class="tm dim">${mvpTuple ? champSprite(mvpTuple[3], 18) : ''} MVP <b style="color:var(--c-text)">${esc(mvpP?.name ?? '?')}</b>${mvpTuple ? ` <span class="num">${mvpTuple[4]}/${mvpTuple[5]}/${mvpTuple[6]}</span>` : ''}</span>
        <span class="dim">10 players ▸</span>
      </div>
    </button>`;
  }).join('');

  const renderSide = (m, side) => {
    const won = m.winner === side;
    const rows = m.players.filter(x => x[1] === side).map(([pid, , role, champ, k, d, a, rating, lpDelta]) => {
      const p = W.players[pid];
      const isMvp = pid === m.mvp;
      const isMine = p?.teamId && p.teamId === u?.id;
      const lpTxt = lpDelta >= 0 ? `+${lpDelta}` : `${lpDelta}`;
      const isSelP = sqState.rightTab === 'history' && sqState.selPlayer === p.id;
    return `<tr class="link ${isMine ? 'me' : ''}${isSelP ? ' sqq-row-sel' : ''}" data-sqplayer="${p.id}" title="Click row to view last 10 SoloQ games">
        <td class="dim small">${ROLE_SHORT[role] ?? role}</td>
        <td>${p ? pLink(p) : esc(pid)}${isMvp ? ' <span class="gold" title="Match MVP">★</span>' : ''}</td>
        <td><span class="tm">${champSprite(champ, 18)} <span class="small">${esc(CHAMPS[champ]?.name ?? champ)}</span></span></td>
        <td class="n num small">${k}/${d}/${a}</td>
        <td class="n num"><b>${num(rating, 1)}</b></td>
        <td class="n num ${lpDelta >= 0 ? 'good' : 'bad'}">${lpTxt}</td>
      </tr>`;
    }).join('');
    return `<tr class="group"><td colspan="6"><span class="${side === 0 ? 'blue' : 'red'}">${side === 0 ? 'Blue Side' : 'Red Side'}</span> · <b class="${won ? 'good' : 'bad'}">${won ? 'VICTORY' : 'DEFEAT'}</b></td></tr>${rows}`;
  };

  const scoreboardHtml = selMatch ? `
    <div class="sqq-sb-head row between">
      <div><b class="${selMatch.winner === 0 ? 'blue' : 'red'}">${selMatch.winner === 0 ? 'Blue' : 'Red'} Victory</b> · <span class="num small">${selMatch.avgLp.toLocaleString()} avg LP</span> · <span class="dim small num">${fmtSqDur(selMatch.dur)}</span></div>
      <span class="dim small">${fmtDate(selMatch.year, selMatch.day, { day: 'numeric', month: 'short' })} ${selMatch.year}</span>
    </div>
    <div class="sqq-sb-scroll">
      <table class="sqq-sb-tbl">
        <thead><tr><th>Role</th><th>Player</th><th>Champion</th><th class="n">K/D/A</th><th class="n">Rtg</th><th class="n">LP</th></tr></thead>
        <tbody>${renderSide(selMatch, 0)}${renderSide(selMatch, 1)}</tbody>
      </table>
    </div>` : '';

  // Past SoloQ Rank 1 winners for this server (merges sq.history + existing player awards for legacy saves)
  const pastRank1Map = new Map();
  for (const h of sq.history ?? []) {
    const a = (h.awards ?? []).find(x => x.region === region);
    if (a) pastRank1Map.set(h.year, { year: h.year, pid: a.pid, name: a.name, lp: a.lp });
  }
  const leagueTag = REGION_INFO[region]?.league ?? '';
  const sqPrefix = `${leagueTag} SoloQ Rank 1 `;
  for (const p of Object.values(W.players ?? {})) {
    for (const aw of p?.awards ?? []) {
      if (aw.startsWith(sqPrefix)) {
        const yr = parseInt(aw.slice(sqPrefix.length), 10);
        if (yr && !pastRank1Map.has(yr)) pastRank1Map.set(yr, { year: yr, pid: p.id, name: p.name, lp: null });
      }
    }
  }
  const pastRank1 = [...pastRank1Map.values()].sort((a, b) => b.year - a.year);
  const pastRank1Html = pastRank1.length ? `<div class="sqq-hof row wrap small" style="gap:6px;margin-top:6px;padding-top:6px;border-top:1px solid var(--c-line)">
    <span class="caps dim">Past Rank 1</span>
    ${pastRank1.map(x => {
      const p = W.players[x.pid];
      return `<span class="pill">🏆 <b class="num">${x.year}</b> ${p ? pLink(p) : esc(x.name)}${x.lp != null ? ` <span class="dim num">(${x.lp} LP)</span>` : ''}</span>`;
    }).join('')}
  </div>` : '';

  const sqqPoolLabel = SOLOQ_POOL_LABELS.find(([k]) => k === sqState.pool)?.[1] ?? 'All';
  const sqqRoleLabel = SOLOQ_ROLE_LABELS.find(([k]) => k === sqState.role)?.[1] ?? 'All';
  const sqqActiveCount = (sqState.pool !== 'all' ? 1 : 0) + (sqState.role ? 1 : 0);

  el.innerHTML = `<div class="sqq-dash">
    <section class="card sqq-head">
      <div class="m-sqq-bar">
        <span class="m-sqq-summary"><b>${esc(REGION_INFO[region].league)} · ${esc(server)}</b>${sq.bootcampRegion === region ? ' ⚡' : ''} · ${sqState.pool === 'all' ? 'All pools' : esc(sqqPoolLabel)} · ${sqState.role ? esc(sqqRoleLabel) : 'All roles'}</span>
        <button type="button" class="btn btn-secondary m-filt-btn${sqState.filtersOpen ? ' open' : ''}" id="sqq-filt-tog" aria-expanded="${sqState.filtersOpen}">Filters <span class="m-filt-count">${sqqActiveCount || ''}</span> ▾</button>
      </div>
      <div class="m-filt-body${sqState.filtersOpen ? ' open' : ''}">
        <div class="sqq-top row between wrap">
          <div class="row wrap" style="gap:6px">
            <span class="caps dim">Server</span>
            ${regionPills}
            ${sq.bootcampRegion ? `<span class="pill hi" title="Explicit bootcamp active — your squad is queuing on this server">⚡ Super Server · ${esc(REGION_INFO[sq.bootcampRegion]?.league ?? sq.bootcampRegion)}</span>` : ''}
          </div>
          <div class="row wrap sqq-pol" title="${esc(polTooltip)}">
            <span class="caps dim">Squad SoloQ Policy</span>
            ${seg('sqpol', Object.values(SOLOQ_POLICIES).map(x => [x.id, x.label]), sq.policy)}
            <span class="dim small sqq-pol-meta">${esc(pol.desc)}</span>
            <a href="#/training/individual" class="dim small" style="margin-left:6px;text-decoration:underline">Per-player controls →</a>
          </div>
        </div>
      </div>
      <div class="sqq-filters row between wrap">
        <div class="m-filt-body${sqState.filtersOpen ? ' open' : ''}">
          <div class="row wrap sqq-chip-groups" style="gap:6px">
            ${poolChips}
            <span class="sqq-sep"></span>
            ${roleChips}
          </div>
        </div>
        <div class="row sqq-search-row" style="gap:10px">
          <input type="search" id="sqSearch" placeholder="Search player or club…" value="${esc(sqState.q)}" aria-label="Search Solo Queue ladder">
          <span class="dim small num sqq-count">${filtered.length} shown · ${challCount} Chall · ${prodigyCount} Prodigies</span>
        </div>
      </div>
      ${pastRank1Html ? `<div class="m-filt-body${sqState.filtersOpen ? ' open' : ''}">${pastRank1Html}</div>` : ''}
    </section>

    <div class="sqq-grid">
      <section class="card sqq-pane">
        <div class="ch">
          <h3>${esc(REGION_INFO[region].league)} · ${server} Ladder</h3>
          <span class="meta">${filtered.length > 200 ? `Top 200 of ${filtered.length}` : `${filtered.length} players`} · Ranked by LP</span>
        </div>
        ${filtered.length ? '<div class="m-swipe-hint">Swipe table for full stats, Last 10 &amp; Scout →</div>' : ''}
        <div class="sqq-scroll">
          ${filtered.length ? `<table class="sqq-tbl">
            <thead><tr><th class="n">#</th><th>Player</th><th>Role</th><th class="n">Pot</th><th>Tier &amp; LP</th><th class="n">W-L (WR%)</th><th class="n">Streak</th><th>Top Champs</th><th class="n">Action</th></tr></thead>
            <tbody>${lbRows}</tbody>
          </table>` : `<div class="pad-s">${empty('No players match these filters', 'Try clearing your search or switching pool/role filters.')}</div>`}
        </div>
      </section>

      <section class="card sqq-pane">
        <div class="ch">
          <div class="sqq-rtabs" role="tablist">
            <button type="button" class="rep-tab ${sqState.rightTab !== 'history' ? 'on' : ''}" data-sqrtab="matches" role="tab" aria-selected="${sqState.rightTab !== 'history'}">Live Matches</button>
            <button type="button" class="rep-tab ${sqState.rightTab === 'history' ? 'on' : ''}" data-sqrtab="history" role="tab" aria-selected="${sqState.rightTab === 'history'}">Player History</button>
          </div>
          <span class="meta">${sqState.rightTab === 'history' ? 'Last 10 games' : `${matches.length} lobbies · ${server}`}</span>
        </div>
        ${sqState.rightTab === 'history' ? (() => {
          const histRow = allRows.find(r => r.pid === sqState.selPlayer)
            ?? filtered.find(r => r.teamId === u?.id)
            ?? filtered[0]
            ?? allRows[0]
            ?? null;
          if (!histRow) return `<div class="pad-s">${empty('No player selected', 'Click any player on the ladder to inspect their last 10 SoloQ games.')}</div>`;
          const hp = W.players[histRow.pid];
          const ht = histRow.teamId ? team(W, histRow.teamId) : null;
          const hist = soloqPlayerHistory(W, histRow.pid, region, 10);
          const wins = hist.filter(x => x.win).length;
          const losses = hist.length - wins;
          const wr = hist.length ? Math.round((wins / hist.length) * 100) : 0;
          const avgR = hist.length ? hist.reduce((n, x) => n + x.rating, 0) / hist.length : 0;
          const netLp = hist.reduce((n, x) => n + (x.lpDelta ?? 0), 0);
          return `<div class="sqq-ph-wrap">
            <div class="sqq-ph-head">
              <div class="tm" style="gap:8px;min-width:0">
                ${sprite(hp.id, ht?.color ?? '#556', 32)}
                <div style="min-width:0">
                  <div class="tm" style="gap:6px">${flagIcon(nationalityOf(hp), 16)} <b>${pLink(hp)}</b> ${ht ? `<span class="tag">${esc(ht.tag)}</span>` : histRow.amateur ? '<span class="pill">Amateur</span>' : '<span class="tag">FA</span>'} ${potGrade(hp)}</div>
                  <div class="small dim">${esc(roleLabel(hp.role))} · #${histRow.rank} <span class="${sqTierCls(histRow.tier)}">${esc(histRow.tier)}</span> <b class="num">${histRow.lp.toLocaleString()} LP</b></div>
                </div>
              </div>
              <span class="dim small">Click any ladder row</span>
            </div>
            ${hist.length ? `<div class="sqq-ph-sum">
              <span>Last ${hist.length}: <b class="num ${wr >= 55 ? 'good' : wr <= 45 ? 'bad' : ''}">${wins}W–${losses}L (${wr}%)</b></span>
              <span>Avg <b class="num" style="color:${ratingColor(avgR)}">${avgR.toFixed(2)}</b></span>
              <span>Net <b class="num ${netLp > 0 ? 'good' : netLp < 0 ? 'bad' : 'dim'}">${netLp > 0 ? '+' : ''}${netLp} LP</b></span>
              <span class="sqq-ph-dots">${wl(hist.map(x => x.win))}</span>
            </div>
            <div class="sqq-scroll"><table class="sqq-tbl sqq-ph-tbl">
              <thead><tr><th>Date</th><th>Res</th><th>Champ</th><th>Role</th><th class="n">K/D/A</th><th class="n">Rtg</th><th class="n">LP</th></tr></thead>
              <tbody>${hist.map(h => `<tr>
                <td class="dim small num">${esc(fmtDate(h.year, h.day, { day: 'numeric', month: 'short' }))}</td>
                <td><span class="f ${h.win ? 'w' : 'l'}">${h.win ? 'W' : 'L'}</span>${h.mvp ? ' <span class="tag hi" title="Match MVP">MVP</span>' : ''}</td>
                <td><span class="tm">${champSprite(h.champ, 20)} <span class="small">${esc(CHAMPS[h.champ]?.name ?? h.champ)}</span></span></td>
                <td class="dim small">${ROLE_SHORT[h.role] ?? h.role}</td>
                <td class="n num small">${h.k}/${h.d}/${h.a}</td>
                <td class="n num"><b style="color:${ratingColor(h.rating)}">${num(h.rating, 1)}</b></td>
                <td class="n num small ${h.lpDelta > 0 ? 'good' : h.lpDelta < 0 ? 'bad' : 'dim'}">${h.lpDelta > 0 ? '+' : ''}${h.lpDelta}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : `<div class="pad-s">${empty('No recent SoloQ games', 'Advance a day to record SoloQ match history for this player.')}</div>`}
          </div>`;
        })() : (matches.length ? `<div class="sqq-mwrap">
          <div class="sqq-mlist">${matchListHtml}</div>
          <div class="sqq-sb">${scoreboardHtml}</div>
        </div>` : `<div class="pad-s">${empty('No Solo Queue matches yet', 'Advance a day to simulate regional Solo Queue lobbies.')}</div>`)}
      </section>
    </div>
  </div>`;

  on(el, '[data-sqreg]', 'click', b => { sqState.region = b.dataset.sqreg; sqState.selMatch = null; sqState.selPlayer = null; rr(); });
  on(el, '[data-sqrtab]', 'click', b => { sqState.rightTab = b.dataset.sqrtab; rr(); });
  on(el, 'tr[data-sqplayer]', 'click', (rowEl, e) => {
    if (e.target.closest('a,button')) return;
    sqState.selPlayer = rowEl.dataset.sqplayer;
    sqState.rightTab = 'history';
    rr();
  });
  on(el, '[data-sqpool]', 'click', b => { sqState.pool = b.dataset.sqpool; rr(); });
  on(el, '[data-sqrole]', 'click', b => { sqState.role = b.dataset.sqrole; rr(); });
  on(el, '[data-sqpol]', 'click', b => {
    applyTeamSoloqPreset(W, b.dataset.sqpol);
    toast(`Squad SoloQ policy set to ${SOLOQ_POLICIES[b.dataset.sqpol].label}.`);
    rr();
  });
  on(el, '[data-sqmatch]', 'click', b => { sqState.selMatch = +b.dataset.sqmatch; rr(); });
  on(el, '[data-sqscout]', 'click', b => {
    const err = scout(W, b.dataset.sqscout);
    toast(err ?? `Scouting started — added to shortlist (${scoutDays(u)}d).`, !!err);
    rr();
  });
  on(el, '[data-sqstar]', 'click', b => { toggleShortlist(W, b.dataset.sqstar); rr(); });
  $('#sqq-filt-tog', el)?.addEventListener('click', e => {
    sqState.filtersOpen = !sqState.filtersOpen;
    const btn = e.currentTarget;
    btn.classList.toggle('open', sqState.filtersOpen);
    btn.setAttribute('aria-expanded', String(sqState.filtersOpen));
    el.querySelectorAll('.sqq-head .m-filt-body').forEach(b => b.classList.toggle('open', sqState.filtersOpen));
  });
  const searchEl = $('#sqSearch', el);
  if (searchEl) {
    searchEl.oninput = e => {
      sqState.q = e.target.value;
      const pos = e.target.selectionStart;
      rr();
      const s = $('#sqSearch', el);
      if (s) { s.focus(); s.setSelectionRange(pos, pos); }
    };
  }
}
