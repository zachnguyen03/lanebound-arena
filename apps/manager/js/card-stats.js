// Tactic Card season aggregates. Reads the additive card log stored on game records.
import { CARDS } from './cards.js';

const percent = (n, d) => d ? n / d * 100 : null;
const scopedGames = (W, keys) => {
  if (keys?.sid !== undefined) return W.games.filter(g => g.sid === keys.sid);
  const set = new Set(keys ?? []);
  return W.games.filter(g => set.has(g.comp));
};

const sameLoadout = (a, b) => Number(a.side) === Number(b.side) && a.id === b.id && String(a.pid ?? '') === String(b.pid ?? '');

/** Normalize the cards loaded into a game and retain only the summary card events. */
export function cardGameRecord(W, sum, rawLoadouts = []) {
  const loadouts = rawLoadouts.map(c => {
    const pid = String(c.pid ?? '');
    return {
      side: Number(c.side ?? 0), id: c.id, pid,
      name: c.name ?? W.players?.[pid]?.name ?? '', rarity: c.rarity ?? 'common',
    };
  }).filter(c => c.id);
  const events = (sum.events ?? []).filter(e => e.type === 'card' || e.type === 'card_fail')
    .filter(e => !loadouts.length || loadouts.some(l => sameLoadout(l, e))).map(e => ({
    t: Number(e.t ?? 0), type: e.type, side: Number(e.side ?? 0), id: e.id, pid: String(e.pid ?? ''),
    score: Number(e.score ?? 0), enemy_score: Number(e.enemy_score ?? 0),
    }));
  if (!loadouts.length && !events.length) return null;
  return { loadouts, events, scored: !sum.fast };
}

/** Per-card totals for the selected stats scope. Missing card data in old saves is ignored. */
export function cardRows(W, keys = []) {
  const rows = new Map();
  const ensure = id => {
    if (!rows.has(id)) rows.set(id, {
      id, name: CARDS[id]?.name ?? id, holders: new Map(), loads: 0, fires: 0, failed: 0,
      firedLoads: 0, expiredLoads: 0, firedWins: 0, expiredWins: 0, swingTotal: 0, scoredLoads: 0,
    });
    return rows.get(id);
  };

  for (const g of scopedGames(W, keys)) {
    const data = g.cards;
    if (!data) continue;
    const loadouts = Array.isArray(data.loadouts) ? data.loadouts : [];
    const events = Array.isArray(data.events) ? data.events : [];
    const instances = loadouts.map(l => ({ ...l, fired: false, failed: false, swing: 0 }));

    // Event-only records are still useful (for example a save written before loadout tracking).
    for (const e of events) {
      if (!instances.some(l => sameLoadout(l, e))) instances.push({
        side: e.side, id: e.id, pid: e.pid, name: W.players?.[e.pid]?.name ?? '', fired: false, failed: false, swing: 0,
      });
    }

    const scored = data.scored ?? !g.fast;
    for (const instance of instances) {
      const row = ensure(instance.id);
      row.loads++;
      if (instance.pid) row.holders.set(instance.pid, instance.name || W.players?.[instance.pid]?.name || instance.pid);
      const own = events.filter(e => sameLoadout(instance, e));
      instance.fired = own.some(e => e.type === 'card');
      instance.failed = own.some(e => e.type === 'card_fail');
      if (instance.fired) row.firedLoads++; else row.expiredLoads++;
      if ((Number(instance.side) === 0 ? g.blue : g.red) === g.winner) {
        if (instance.fired) row.firedWins++; else row.expiredWins++;
      }
      if (scored) {
        row.scoredLoads++;
        row.swingTotal += own.reduce((n, e) => {
          const score = Number(e.score ?? 0), enemyScore = Number(e.enemy_score ?? 0);
          return n + (e.type === 'card' ? score - enemyScore : -enemyScore);
        }, 0);
      }
    }
    for (const e of events) {
      const row = ensure(e.id);
      if (e.type === 'card') row.fires++; else row.failed++;
    }
  }

  return [...rows.values()].map(r => {
    const holders = [...r.holders.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    return {
      id: r.id, name: r.name, holders, holderText: holders.map(h => h.name).join(', '),
      loads: r.loads, fires: r.fires, failed: r.failed, expired: r.expiredLoads,
      fireRate: percent(r.firedLoads, r.loads), firedWinPct: percent(r.firedWins, r.firedLoads),
      expiredWinPct: percent(r.expiredWins, r.expiredLoads), avgSwing: r.scoredLoads ? r.swingTotal / r.scoredLoads : null,
    };
  });
}
