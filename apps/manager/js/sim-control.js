// Football Manager-style simulation helpers: Must-Respond detection, 7-day calendar strip,
// upcoming milestones, smart pause checks, and live daily results/activity ticker. Pure data logic (no DOM).
import { team, userTeam, fmtDate, weekday } from './world.js';
import { involvesUser, userSeriesToday } from './calendar.js';
import { openSponsorEvents } from './sponsors.js';
import { transferWindow } from './transfers.js';

const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Return all items that require an immediate manager decision ("Must Respond" in FM).
 * Includes: unanswered inbox choices (mental breaks, streaming, player talks),
 * open sponsor engagement events, and Stage-3 forced-sale shortlists.
 */
export function mustRespondItems(W) {
  const u = userTeam(W);
  if (!W || !u) return [];
  const items = [];
  const dk = (y, d) => (y ?? W.year) * 400 + (d ?? W.day);

  if (u.crisis?.forcedSale?.candidates?.length) {
    const fs = u.crisis.forcedSale;
    items.push({
      kind: 'forced_sale',
      label: 'Board forced-sale shortlist',
      route: '#/club/finance',
      dateKey: dk(fs.year, fs.day),
      orderId: 0,
    });
  }

  for (const ev of openSponsorEvents(W)) {
    items.push({
      kind: 'sponsor_event',
      id: ev.id,
      label: `Sponsor event: ${ev.title}`,
      route: '#/club/finance',
      dateKey: dk(ev.year, ev.day),
      orderId: 0,
    });
  }

  for (const m of W.inbox ?? []) {
    if (!m.archived && m.data?.choices?.length && m.data.chosen == null) {
      items.push({
        kind: 'inbox_choice',
        id: m.id,
        label: m.title,
        route: '#/inbox',
        dateKey: dk(m.year, m.day),
        orderId: typeof m.id === 'number' ? m.id : 0,
      });
    }
  }

  // Oldest decision first (FM-style: resolve earliest pending item first).
  items.sort((a, b) => (a.dateKey - b.dateKey) || (a.orderId - b.orderId));
  return items;
}

/**
 * Determine the primary top-bar action button state (FM-style context-aware Continue).
 * Returns { kind: 'rollover' | 'match' | 'respond' | 'continue', label, route, count }
 */
export function primaryContinueState(W) {
  if (!W) return { kind: 'continue', label: 'Continue ▸', route: null, count: 0 };
  if (W.rollover && !W.rollover.seen) {
    return { kind: 'rollover', label: 'Season Review ▸', route: '#/rollover', count: 1 };
  }
  const mine = userSeriesToday(W);
  if (mine) {
    const opp = team(W, mine.a === W.userTeamId ? mine.b : mine.a);
    return {
      kind: 'match',
      label: `Play vs ${opp?.tag ?? 'Match'} ▸`,
      route: `#/match/${mine.id}`,
      seriesId: mine.id,
      count: 1,
    };
  }
  const must = mustRespondItems(W);
  if (must.length > 0) {
    return {
      kind: 'respond',
      label: `Must Respond (${must.length}) ▸`,
      route: must[0].route,
      targetItem: must[0],
      items: must,
      count: must.length,
    };
  }
  return { kind: 'continue', label: 'Continue ▸', route: null, count: 0 };
}

/**
 * Upcoming calendar milestones for the Go on Holiday / Sim Controls modal.
 */
export function nextMilestones(W, limit = 6) {
  if (!W) return [];
  const out = [];
  const win = transferWindow(W);
  if (!win.open && win.nextIn > 0) {
    const day = W.day + win.nextIn;
    out.push({
      key: `win-${day}`,
      year: W.year,
      day,
      label: 'Transfer window opens',
      kind: 'window',
    });
  }
  for (const e of W.events ?? []) {
    if (e.day > W.day) {
      out.push({
        key: `ev-${e.kind}-${e.day}`,
        year: W.year,
        day: e.day,
        label: e.label,
        kind: e.kind,
      });
    }
  }
  out.sort((a, b) => a.day - b.day);
  // Deduplicate same-day events (keep first)
  const seen = new Set();
  return out.filter(x => {
    const k = `${x.year}:${x.day}:${x.label}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, limit);
}

/**
 * Build a 7-day calendar strip centered around today (1 day before, today, 5 days ahead)
 * for the FM Processing Overlay.
 */
export function calendarStripDays(W, before = 1, after = 5) {
  if (!W) return [];
  const u = userTeam(W);
  const out = [];
  for (let off = -before; off <= after; off++) {
    const d = W.day + off;
    if (d < 0) continue;
    const dow = weekday(W.year, d);
    const sids = W.fixtures?.[d] ?? [];
    const series = sids.map(id => W.series[id]).filter(Boolean);
    const mine = u ? series.find(s => involvesUser(W, s)) : null;
    const opp = mine && u ? team(W, mine.a === u.id ? mine.b : mine.a) : null;
    const ev = (W.events ?? []).find(e => e.day === d) ?? null;
    out.push({
      day: d,
      dow: DOW_SHORT[dow],
      dateShort: fmtDate(W.year, d, { day: 'numeric', month: 'short' }),
      isToday: off === 0,
      isPast: off < 0,
      userMatch: mine ? { sid: mine.id, oppTag: opp?.tag ?? '?', oppName: opp?.name ?? 'Match', bestOf: mine.bestOf } : null,
      event: ev ? { kind: ev.kind, label: ev.label } : null,
      seriesCount: series.length,
    });
  }
  return out;
}

/** Snapshot baseline counts before starting a simulation run so we can detect newly arrived triggers. */
export function simBaseline(W) {
  return {
    openOffers: new Set((W.offers ?? []).filter(o => o.status === 'open').map(o => o.id)),
    approaches: new Set((W.manager?.offers ?? []).map(o => `${o.teamId}:${o.until}`)),
    mustIds: new Set(mustRespondItems(W).map(x => `${x.kind}:${x.id ?? ''}`)),
    inboxMaxId: (W.inbox ?? []).reduce((m, x) => Math.max(m, x.id ?? 0), 0),
    finishedSeries: new Set(Object.values(W.series ?? {}).filter(s => s.winner).map(s => s.id)),
    day0: W.day,
    year0: W.year,
  };
}

/**
 * Check whether multi-day simulation should pause right now based on user directives.
 * Returns { stop: boolean, reason: string | null, route: string | null }
 */
export function simStopCheck(W, base, directives = {}) {
  if (!W) return { stop: true, reason: null, route: null };
  const u = userTeam(W);

  if (W.rollover && !W.rollover.seen) {
    return { stop: true, reason: 'Season Review ready', route: '#/rollover' };
  }

  if (!directives.autoUser && userSeriesToday(W)) {
    const s = userSeriesToday(W);
    const opp = u ? team(W, s.a === u.id ? s.b : s.a) : null;
    return { stop: true, reason: `Matchday vs ${opp?.name ?? 'opponent'}`, route: `#/match/${s.id}` };
  }

  if (directives.pauseMustRespond) {
    const freshMust = mustRespondItems(W).find(x => !base.mustIds.has(`${x.kind}:${x.id ?? ''}`));
    if (freshMust) {
      return { stop: true, reason: `Action needed: ${freshMust.label}`, route: freshMust.route };
    }
  }

  if (directives.pauseOffers) {
    const newOffer = (W.offers ?? []).find(o => o.status === 'open' && !base.openOffers.has(o.id));
    if (newOffer) {
      const p = W.players[newOffer.pid];
      const buyer = team(W, newOffer.from);
      return { stop: true, reason: `Transfer offer: ${buyer?.name ?? 'Club'} want ${p?.name ?? 'player'}`, route: '#/transfers/offers' };
    }
    const newApp = (W.manager?.offers ?? []).find(o => !base.approaches.has(`${o.teamId}:${o.until}`));
    if (newApp) {
      const club = team(W, newApp.teamId);
      return { stop: true, reason: `Job approach from ${club?.name ?? 'a club'}`, route: '#/club/board' };
    }
  }

  const newMails = (W.inbox ?? []).filter(m => (m.id ?? 0) > base.inboxMaxId);

  if (directives.pauseScouting) {
    const sc = newMails.find(m => m.cat === 'scouting');
    if (sc) return { stop: true, reason: `Scouting: ${sc.title}`, route: '#/inbox' };
  }

  if (directives.pauseInjuries) {
    const inj = newMails.find(m => m.cat === 'squad' && /ruled out|sidelined|Visa delay|cleared to return/i.test(m.title));
    if (inj) return { stop: true, reason: inj.title, route: '#/inbox' };
  }

  if (directives.pauseEvents) {
    const ev = (W.events ?? []).find(e => e.day === W.day && ['patch', 'vernal', 'convergence', 'wc_squads', 'wc_groups', 'promo', 'promo_spring'].includes(e.kind));
    if (ev) return { stop: true, reason: `Event: ${ev.label}`, route: null };
  }

  return { stop: false, reason: null, route: null };
}

/**
 * Collect newly finished series scores & new inbox/world activity since the previous tick
 * for the live FM Processing Overlay ticker. Mutates `cursor` in place.
 */
export function collectDayTicker(W, cursor) {
  const u = userTeam(W);
  const results = [];
  const events = [];

  for (const s of Object.values(W.series ?? {})) {
    if (!s.winner || cursor.finishedSeries.has(s.id)) continue;
    cursor.finishedSeries.add(s.id);
    const c = W.comps?.[s.comp];
    const isImportant = !c || c.tier === 0 || c.kind === 'intl' || c.kind === 'worldcup' || c.kind === 'wc-playin' || c.kind === 'playoffs' || involvesUser(W, s) || (u && c.region === u.region && c.tier === u.tier);
    if (!isImportant) continue;
    const a = team(W, s.a), b = team(W, s.b);
    if (!a || !b) continue;
    results.push({
      id: s.id,
      comp: c?.name ?? '',
      aTag: a.flag ? `${a.flag} ${a.tag}` : a.tag,
      bTag: b.flag ? `${b.flag} ${b.tag}` : b.tag,
      score: `${s.wins[s.a]}–${s.wins[s.b]}`,
      winner: s.winner === s.a ? 0 : 1,
      mine: involvesUser(W, s),
      day: s.day,
    });
  }

  const newMails = (W.inbox ?? [])
    .filter(m => (m.id ?? 0) > cursor.lastMailId)
    .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  for (const m of newMails) {
    cursor.lastMailId = Math.max(cursor.lastMailId, m.id ?? 0);
    events.push({
      id: m.id,
      cat: m.cat,
      title: m.title,
      day: m.day,
      year: m.year,
    });
  }

  return { results, events };
}
