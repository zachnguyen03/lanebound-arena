// AI-to-AI transfer engine: club plans, need slots, valuation, talks, free agency and telemetry.
// Pure data logic (no DOM). World mutation (money/join/remove) goes through hooks passed by club.js,
// so this module never imports club.js and stays free of cycles.
import { hashStr, mulberry32 } from './world.js';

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
  for (const t of W.teams ?? []) t.plan ??= null;
}

/** Seeded RNG for this world/day. Same seed -> same market, so tests and balance runs reproduce. */
export function transferRng(W) {
  return mulberry32(hashStr([W.userTeamId ?? '', W.year ?? 0, W.day ?? 0, W.rngSalt ?? 0].join(':')));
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
