// AI-to-AI transfer engine: club plans, need slots, valuation, talks, free agency and telemetry.
// Pure data logic (no DOM). World mutation (money/join/remove) goes through hooks passed by club.js,
// so this module never imports club.js and stays free of cycles.
import { hashStr, mulberry32, teamPlayers, academyPlayers } from './world.js';
import { ROLES, overall } from './data.js';
import { transferWindow } from './transfers.js';

// One place for every AI-market knob. Balance passes change these, not the algorithms.
export const TRANSFER_TUNING = {
  activity: 1,          // global deal volume
  aggression: 1,        // how often AI pays above value
  youthBias: 0.5,       // prospect vs ready-now
  competition: 1,       // how many clubs join talks for one player
  protection: 1,        // core-player resistance
  loanRate: 0.5,
  tradeRate: 0.3,
  openerSpread: [0.8, 1.2],
  maxDealsPerClubPerWindow: 3,
};

/** Lazily create the additive save fields. No SAVE_VERSION bump (repo convention). */
export function ensureTransferState(W) {
  W.transferLog ??= [];
  W.transferTalks ??= {};
  for (const t of W.teams ?? []) t.marketPlan ??= null;
}

/** Seeded RNG for this world/day. Same seed -> same market, so tests and balance runs reproduce. */
export function transferRng(W) {
  return mulberry32(hashStr([W.userTeamId ?? '', W.year ?? 0, W.day ?? 0, W.rngSalt ?? 0].join(':')));
}

/** Mean overall of a club's best 12 players (first team + academy). The relative yardstick for need slots. */
export function squadQuality(W, t) {
  const top = [...teamPlayers(W, t), ...academyPlayers(W, t)]
    .filter(Boolean)
    .sort((a, b) => overall(b) - overall(a))
    .slice(0, 12);
  return top.length ? top.reduce((n, p) => n + overall(p), 0) / top.length : 0;
}

function identityOf(t) {
  const rng = mulberry32(hashStr(String(t.id)));
  return { youthBias: rng(), starBias: rng(), regionBias: rng(), wageDiscipline: rng(), risk: rng() };
}

function marketWindowKey(W) {
  const w = transferWindow(W);
  if (!w.open) return `${W.year}:closed`;
  return `${W.year}:${w.name === 'Mid-season' ? 'mid' : 'off'}`;
}

/**
 * The club's transfer plan for this window: direction (win-now/balanced/develop/rebuild),
 * a stable seeded identity, protected/shop lists and open needs. Cached per window.
 */
export function clubPlan(W, t) {
  ensureTransferState(W);
  const key = marketWindowKey(W);
  if (t.marketPlan && t.marketPlan.year === W.year && t.marketPlan.windowKey === key) return t.marketPlan;
  const identity = t.marketPlan?.identity ?? identityOf(t);
  const starters = teamPlayers(W, t).filter(p => t.starters.includes(p.id));
  const avgAge = starters.length ? starters.reduce((n, p) => n + p.age, 0) / starters.length : 24;
  const q = squadQuality(W, t);
  const target = String(t.target ?? '');
  let direction;
  if (t.cash < 0) direction = 'rebuild';
  else if (t.tier === 0) direction = /win|title|final/i.test(target) ? 'win-now' : (avgAge > 27 && identity.youthBias > 0.6 ? 'rebuild' : 'balanced');
  else if (t.tier === 1) direction = /promotion|win/i.test(target) ? 'win-now' : (identity.youthBias > 0.55 && t.academy.length >= 3 ? 'develop' : 'balanced');
  else direction = identity.youthBias > 0.5 && avgAge < 24 ? 'develop' : (t.cash < 150000 ? 'rebuild' : 'balanced');
  // An elite, deep squad resists a full rebuild unless the club is broke.
  if (direction === 'rebuild' && t.cash >= 0 && q > 74 && t.tier === 0 && identity.starBias > 0.7) direction = 'win-now';
  t.marketPlan = {
    year: W.year, windowKey: key, direction, horizonYears: 3, identity,
    protectedIds: t.marketPlan?.protectedIds ?? [],
    shopIds: t.marketPlan?.shopIds ?? [],
    needs: t.marketPlan?.needs ?? [],
    windowDeals: t.marketPlan?.windowDeals ?? 0,
  };
  return t.marketPlan;
}

/** Drop cached plans (season start, tier moves, after big board/finance changes). Identity is re-derived deterministically. */
export function refreshPlans(W) {
  for (const t of W.teams ?? []) if (t.marketPlan) t.marketPlan = null;
}

/** Append a transfer event (newest first, capped). */
export function logTransfer(W, event) {
  ensureTransferState(W);
  W.transferLog.unshift({ year: W.year, day: W.day, ...event });
  if (W.transferLog.length > 5000) W.transferLog.length = 5000;
}

/** Aggregate the transfer log for balance checks (deals, free share, net spend, fee/value). */
export function transferMetrics(W) {
  const log = W.transferLog ?? [];
  const deals = log.filter(e => e.kind === 'deal');
  const freeShare = deals.length ? deals.filter(e => !e.fee).length / deals.length : 0;
  const ratios = deals.filter(e => e.value > 0).map(e => e.fee / e.value);
  const netSpendByTier = {};
  for (const e of deals) {
    const fee = e.fee ?? 0;
    netSpendByTier[e.toTier ?? 0] = (netSpendByTier[e.toTier ?? 0] ?? 0) + fee;
    netSpendByTier[e.fromTier ?? 0] = (netSpendByTier[e.fromTier ?? 0] ?? 0) - fee;
  }
  return {
    deals: deals.length,
    freeShare,
    netSpendByTier,
    feeOverValue: ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0,
    unfilledSlots: log.filter(e => e.kind === 'unfilled').length,
    capViolations: log.filter(e => e.kind === 'cap-violation').length,
    crisisClubs: log.filter(e => e.kind === 'crisis').length,
  };
}
