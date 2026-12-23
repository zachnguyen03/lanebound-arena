// P10 Data Hub: read-only aggregation from saved game summaries. No DOM and no world mutation.
import { CARDS } from './cards.js';
import { team } from './world.js';

const sideOf = (g, teamId) => g.blue === teamId ? 0 : g.red === teamId ? 1 : null;
const event = (g, type) => g.events?.find(e => e.type === type);
const ratio = (n, d) => d ? n / d : null;
const round = (v, places = 3) => v == null ? null : Math.round(v * 10 ** places) / 10 ** places;

/** Games for a season/split, optionally scoped by region/tier, an analysed team and one opponent. */
export function datahubGames(W, { year, split, region, tier, teamId, opponentId } = {}) {
  const hasScope = year != null || split || region || (tier != null && tier !== '');
  const keys = new Set(Object.values(W.comps ?? {}).filter(c => {
    if (year != null && c.year !== year) return false;
    if (split && c.split !== split) return false;
    if (region && c.region !== region) return false;
    if (tier != null && tier !== '' && c.tier !== +tier) return false;
    return true;
  }).map(c => c.key));
  if (hasScope && !keys.size) return [];
  return (W.games ?? []).filter(g => {
    if (keys.size && !keys.has(g.comp)) return false;
    const sides = [g.blue, g.red];
    if (teamId && !sides.includes(teamId)) return false;
    if (opponentId && !(sides.includes(teamId) && sides.includes(opponentId))) return false;
    return true;
  });
}

function draftRows(games, limit = 8) {
  const rows = {};
  for (const g of games) {
    (g.picks ?? []).forEach((side, si) => side.forEach(id => {
      const r = rows[id] ??= { id, picks: 0, bans: 0, wins: 0 };
      r.picks++; if ((si ? g.red : g.blue) === g.winner) r.wins++;
    }));
    for (const id of (g.bans ?? []).flat()) {
      const r = rows[id] ??= { id, picks: 0, bans: 0, wins: 0 };
      r.bans++;
    }
  }
  return Object.values(rows).map(r => ({ ...r, pickPct: round(ratio(r.picks, games.length) * 100, 1), banPct: round(ratio(r.bans, games.length) * 100, 1), winPct: r.picks ? round(ratio(r.wins, r.picks) * 100, 1) : null }))
    .filter(r => r.picks || r.bans).sort((a, b) => (b.picks + b.bans) - (a.picks + a.bans)).slice(0, limit);
}

function cardEventsOf(W, g) {
  if (Array.isArray(g.events)) return g.events.filter(e => e.type === 'card' || e.type === 'card_fail');
  if (Array.isArray(g.cards?.events)) return g.cards.events;
  const rep = g.id != null ? W.reports?.[g.id] : null;
  if (Array.isArray(rep?.events)) return rep.events.filter(e => e.type === 'card' || e.type === 'card_fail');
  return [];
}

function cardRows(W, games, teamId = null, limit = 6) {
  const byTag = {}, byCard = {};
  for (const g of games) {
    const side = teamId == null ? null : sideOf(g, teamId);
    for (const e of cardEventsOf(W, g)) {
      if (e.type !== 'card' && e.type !== 'card_fail') continue;
      if (side != null && Number(e.side) !== side) continue;
      const tags = CARDS[e.id]?.tags ?? ['unknown'];
      for (const tag of tags) {
        const r = byTag[tag] ??= { tag, fires: 0, fails: 0 };
        if (e.type === 'card') r.fires++; else r.fails++;
      }
      const c = byCard[e.id] ??= { id: e.id, name: CARDS[e.id]?.name ?? e.id, fires: 0, fails: 0 };
      if (e.type === 'card') c.fires++; else c.fails++;
    }
  }
  const style = Object.values(byTag).map(r => {
    const uses = r.fires + r.fails;
    return { ...r, uses, rate: round(ratio(r.fires, uses) * 100, 1), perGame: round(ratio(uses, games.length), 2) };
  }).sort((a, b) => b.uses - a.uses);
  const cards = Object.values(byCard).map(r => {
    const uses = r.fires + r.fails;
    return { ...r, uses, rate: round(ratio(r.fires, uses) * 100, 1) };
  }).sort((a, b) => b.uses - a.uses).slice(0, limit);
  return { style, cards };
}

function firstCaptureSide(W, g) {
  const cap = event(g, 'capture');
  if (cap && (cap.side === 0 || cap.side === 1)) return cap.side;
  if (g.fc === 0 || g.fc === 1) return g.fc;
  const rep = g.id != null ? W.reports?.[g.id] : null;
  const repCap = rep?.events?.find(e => e.type === 'capture');
  if (repCap && (repCap.side === 0 || repCap.side === 1)) return repCap.side;
  return null;
}

function firstBloodSide(W, g) {
  const kill = event(g, 'kill');
  if (kill && (kill.side === 0 || kill.side === 1)) return kill.side;
  if (g.fb === 0 || g.fb === 1) return g.fb;
  const rep = g.id != null ? W.reports?.[g.id] : null;
  const repKill = rep?.events?.find(e => e.type === 'kill');
  if (repKill && (repKill.side === 0 || repKill.side === 1)) return repKill.side;
  return null;
}

function earlyKillsCount(W, g) {
  if (Array.isArray(g.events)) return g.events.filter(e => e.type === 'kill' && e.t <= 900).length;
  if (typeof g.ek === 'number') return g.ek;
  const rep = g.id != null ? W.reports?.[g.id] : null;
  if (Array.isArray(rep?.events)) return rep.events.filter(e => e.type === 'kill' && e.t <= 90).length;
  if (Array.isArray(g.kills)) {
    const tot = (g.kills[0] ?? 0) + (g.kills[1] ?? 0);
    return Math.round(tot * Math.min(1, 90 / Math.max(90, g.dur || 240)));
  }
  return 0;
}

/** Aggregate a set of games from `teamId`'s side; without teamId, blue side is the baseline. */
export function datahubSummary(W, options = {}) {
  const games = datahubGames(W, options), n = games.length, teamId = options.teamId ?? null;
  let firstObjective = 0, firstObjectiveSamples = 0, firstBlood = 0, firstBloodSamples = 0, earlyFights = 0;
  const sideCounts = { blue: { games: 0, wins: 0 }, red: { games: 0, wins: 0 } };
  for (const g of games) {
    const side = teamId == null ? 0 : sideOf(g, teamId);
    if (teamId != null && side == null) continue;
    sideCounts[side === 1 ? 'red' : 'blue'].games++;
    if (g.winner === (side === 1 ? g.red : g.blue)) sideCounts[side === 1 ? 'red' : 'blue'].wins++;
    const fcSide = firstCaptureSide(W, g);
    if (fcSide != null) { firstObjectiveSamples++; firstObjective += fcSide === side ? 1 : 0; }
    const fbSide = firstBloodSide(W, g);
    if (fbSide != null) { firstBloodSamples++; firstBlood += fbSide === side ? 1 : 0; }
    earlyFights += earlyKillsCount(W, g);
  }
  return {
    games: n,
    sample: n,
    firstObjectiveRate: round(ratio(firstObjective, firstObjectiveSamples) * 100, 1),
    firstObjectiveSamples,
    firstBloodRate: round(ratio(firstBlood, firstBloodSamples) * 100, 1),
    firstBloodSamples,
    earlyFightsPerGame: round(ratio(earlyFights, n), 2),
    side: { ...sideCounts, blueWinPct: round(ratio(sideCounts.blue.wins, sideCounts.blue.games) * 100, 1), redWinPct: round(ratio(sideCounts.red.wins, sideCounts.red.games) * 100, 1) },
    draft: draftRows(games),
    cards: cardRows(W, games, teamId),
  };
}

/** One call for the UI: selected team + league baseline for the same scope. */
export function datahub(W, options = {}) {
  const summary = datahubSummary(W, options);
  const baseline = datahubSummary(W, { ...options, teamId: null, opponentId: null });
  const t = options.teamId ? team(W, options.teamId) : null;
  return { team: t, summary, baseline };
}
