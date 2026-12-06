// P15: Sponsorship packages (upfront + weekly retainer + placement bonus) & engagement tradeoff events.
import { clamp } from './data.js';
import { userTeam, teamPlayers, mail, sponsorBase, sponsorName, rand, pick } from './world.js';
import { boardDelta } from './board.js';

const fmtMoney = n => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${Math.round(n / 1000)}k`);

export const SPONSOR_EVENT_TEMPLATES = [
  {
    id: 'fan_meet',
    title: 'Sponsor Fan Meet & Signing Day',
    desc: 'Your commercial partner wants the squad at a flagship pop-up event before the weekend matches.',
    choices: [
      { id: 'full', label: 'Full starting five (+$45k · +4% fans · +5 sentiment · −8 cond)', cash: 45000, fansPct: 0.04, sentiment: 5, cond: -8, morale: 0, board: 1 },
      { id: 'subs', label: 'Send subs & media team (+$15k · +1% fans · +1 sentiment)', cash: 15000, fansPct: 0.01, sentiment: 1, cond: 0, morale: 0, board: 0 },
      { id: 'decline', label: 'Decline to protect prep ($0 · −4 sentiment · −2 board)', cash: 0, fansPct: -0.01, sentiment: -4, cond: 0, morale: 1, board: -2 },
    ],
  },
  {
    id: 'docu_series',
    title: 'Behind-the-Scenes Documentary',
    desc: 'A title sponsor wants cameras inside scrims and post-game reviews for a split feature.',
    choices: [
      { id: 'open', label: 'All-access cameras (+$60k · +6% fans · +4 sentiment · −4 morale)', cash: 60000, fansPct: 0.06, sentiment: 4, cond: 0, morale: -4, board: 2 },
      { id: 'edited', label: 'Curated PR cut (+$25k · +2% fans · +2 sentiment)', cash: 25000, fansPct: 0.02, sentiment: 2, cond: 0, morale: 0, board: 0 },
      { id: 'decline', label: 'Keep locker room private ($0 · −2 sentiment · +2 morale)', cash: 0, fansPct: 0, sentiment: -2, cond: 0, morale: 2, board: -1 },
    ],
  },
  {
    id: 'charity_stream',
    title: 'Sponsor Charity Showmatch',
    desc: 'A weekend sponsor stream featuring your players alongside regional creators.',
    choices: [
      { id: 'allout', label: 'Go all-out (+$35k · +5% fans · +6 sentiment · −6 cond)', cash: 35000, fansPct: 0.05, sentiment: 6, cond: -6, morale: 2, board: 1 },
      { id: 'casual', label: 'Short cameo (+$15k · +2% fans · +2 sentiment · −2 cond)', cash: 15000, fansPct: 0.02, sentiment: 2, cond: -2, morale: 0, board: 0 },
      { id: 'decline', label: 'Skip event ($0 · −3 sentiment)', cash: 0, fansPct: 0, sentiment: -3, cond: 0, morale: 0, board: -1 },
    ],
  },
];

/** Build a structured 3-part sponsor package offer (upfront + weekly + top-4 bonus + engagements). */
export function buildSponsorPackage(W, u) {
  const base = sponsorBase(u);
  const weekly = Math.round((base * rand(0.22, 0.44)) / 100) * 100;
  const upfront = Math.round((weekly * rand(4, 7)) / 1000) * 1000;
  const bonus = Math.round((u.rep * rand(450, 950)) / 1000) * 1000;
  return {
    id: `o${W.nextMsg}`,
    kind: 'sponsor',
    name: sponsorName(),
    upfront,
    weekly,
    bonus,
    eventsLeft: 2,
    until: W.year,
    expires: W.day + 7,
    year: W.year,
    status: 'open',
  };
}

/** Open sponsor engagement events awaiting user decision. */
export const openSponsorEvents = W => (W.sponsorEvents ?? []).filter(e => e.status === 'open');

/** Weekly check: spawn a sponsor engagement event (1-2 per split) for the user's active sponsors. */
export function sponsorEventsWeekly(W, rng = Math.random) {
  const u = userTeam(W);
  if (!u || !u.sponsors?.length) return null;
  W.sponsorEvents ??= [];
  // Expire old unanswered events (auto-decline)
  for (const ev of W.sponsorEvents) {
    if (ev.status === 'open' && (ev.year < W.year || W.day > ev.expires)) {
      ev.status = 'expired';
      u.sentiment = clamp((u.sentiment ?? 55) - 2, 0, 100);
    }
  }
  if (openSponsorEvents(W).length > 0) return null;
  const sponsor = u.sponsors.find(s => (s.eventsLeft ?? 1) > 0);
  if (!sponsor || rng() > 0.14) return null;

  const tpl = pick(SPONSOR_EVENT_TEMPLATES);
  const tierScale = [1, 0.35, 0.15][u.tier] ?? 0.2;
  const ev = {
    id: `sev_${W.year}_${W.day}_${W.sponsorEvents.length + 1}`,
    templateId: tpl.id,
    sponsorName: sponsor.name,
    title: `${sponsor.name}: ${tpl.title}`,
    desc: tpl.desc,
    choices: tpl.choices.map(c => ({ ...c, cash: Math.round((c.cash * tierScale) / 1000) * 1000 })),
    year: W.year,
    day: W.day,
    expires: W.day + 10,
    status: 'open',
  };
  sponsor.eventsLeft = Math.max(0, (sponsor.eventsLeft ?? 1) - 1);
  W.sponsorEvents.push(ev);
  if (W.sponsorEvents.length > 20) W.sponsorEvents.shift();
  mail(W, `Sponsor event: ${ev.title}`, `${ev.desc} Decide on the Club screen within 10 days.`, 'board');
  return ev;
}

/** Resolve an open sponsor engagement event with chosen option `choiceId`. */
export function resolveSponsorEvent(W, eventId, choiceId, moneyFn) {
  const u = userTeam(W);
  if (!u) return { ok: false, msg: 'No club.' };
  const ev = (W.sponsorEvents ?? []).find(e => e.id === eventId && e.status === 'open');
  if (!ev) return { ok: false, msg: 'Event is no longer open.' };
  const ch = ev.choices.find(c => c.id === choiceId);
  if (!ch) return { ok: false, msg: 'Invalid choice.' };

  if (ch.cash > 0) moneyFn(W, u, ch.cash, 'sponsors');
  if (ch.fansPct) u.fans = Math.max(500, Math.round((u.fans ?? 5000) * (1 + ch.fansPct)));
  if (ch.sentiment) u.sentiment = clamp((u.sentiment ?? 55) + ch.sentiment, 0, 100);
  if (ch.cond || ch.morale) {
    for (const id of u.starters ?? []) {
      const p = W.players[id];
      if (!p) continue;
      if (ch.cond) p.condition = clamp((p.condition ?? 100) + ch.cond, 20, 100);
      if (ch.morale) p.morale = clamp((p.morale ?? 60) + ch.morale, 20, 100);
    }
  }
  if (ch.board) boardDelta(W, ch.board, `Sponsor event (${ev.sponsorName})`);
  ev.status = 'done';
  ev.picked = ch.id;
  return { ok: true, msg: `${ev.sponsorName} event resolved${ch.cash ? ` (+${fmtMoney(ch.cash)})` : ''}.` };
}
