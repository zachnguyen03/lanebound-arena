// P16: Fan base sentiment (0-100), match viewership, and honest feedback into sponsors, board, and morale.
import { REGION_INFO, clamp } from './data.js';
import { team, teamPlayers } from './world.js';
import { isRivalry } from './people.js';
import { boardDelta } from './board.js';

export const SENTIMENT_NEUTRAL = 55;

export const sentimentLabel = s => (s >= 80 ? 'Electric' : s >= 62 ? 'Loyal' : s >= 42 ? 'Mixed' : s >= 25 ? 'Restless' : 'Hostile');
export const sentimentColor = s => (s >= 75 ? 'var(--c-good)' : s >= 45 ? 'var(--c-text)' : s >= 28 ? 'var(--c-warn)' : 'var(--c-bad)');

/** Revenue multiplier from fan sentiment (0.85x at 0 -> 1.15x at 100). */
export function sentimentRevMult(t) {
  const s = typeof t?.sentiment === 'number' ? t.sentiment : SENTIMENT_NEUTRAL;
  return +(0.85 + (clamp(s, 0, 100) / 100) * 0.30).toFixed(3);
}

/** Format viewer counts cleanly (e.g. 142.5k or 1.24M). */
export const fmtViewers = n => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

/** Compute realistic match broadcast viewership from both clubs' fans, sentiment, tier, stakes, and rivalry. */
export function matchViewership(W, blueId, redId, stakes = 0) {
  const b = team(W, blueId), r = team(W, redId);
  if (!b || !r) return 0;
  const baseFans = (b.fans ?? 5000) + (r.fans ?? 5000);
  const avgSent = ((b.sentiment ?? SENTIMENT_NEUTRAL) + (r.sentiment ?? SENTIMENT_NEUTRAL)) / 2;
  const regMult = ((REGION_INFO[b.region]?.sponsor ?? 1) + (REGION_INFO[r.region]?.sponsor ?? 1)) / 2;
  const tierMult = [1.4, 0.55, 0.2][Math.min(b.tier, r.tier)] ?? 0.2;
  const stakesMult = 1 + clamp(stakes, 0, 1.5) * 1.6;
  const rivMult = isRivalry(W, blueId, redId) ? 1.35 : 1;
  const sentMult = 0.75 + (avgSent / 100) * 0.5;
  return Math.max(250, Math.round(baseFans * 0.65 * regMult * tierMult * stakesMult * rivMult * sentMult));
}

/** Update fan sentiment, fanbase, and viewership records after every match. */
export function fansAfterGame(W, sum, blueId, redId, stakes = 0) {
  const b = team(W, blueId), r = team(W, redId);
  if (!b || !r) return 0;
  const viewers = matchViewership(W, blueId, redId, stakes);
  sum.viewers = viewers;
  const riv = isRivalry(W, blueId, redId);
  const diff = Math.abs((sum.score?.[0] ?? 0) - (sum.score?.[1] ?? 0));
  const blowout = diff >= 10;

  [b, r].forEach((t, side) => {
    const opp = side === 0 ? r : b;
    const won = sum.winner === side;
    const upset = won && opp.rep >= t.rep + 8;
    const kills = sum.kills?.[side] ?? 0;
    const sweeps = sum.sweeps?.[side] ?? 0;

    let d = won ? 3 : -3;
    if (upset) d += 2;
    if (!won && blowout) d -= 2;
    if (riv) d += won ? 2 : -2;
    if (kills >= 16) d += 1; // exciting high-action style
    if (sweeps >= 1) d += 1;

    t.sentiment = clamp(Math.round((t.sentiment ?? SENTIMENT_NEUTRAL) + d), 0, 100);
    // Fanbase moves slightly on big results
    const fanPct = won ? (upset || riv ? 0.018 : 0.008) : (blowout ? -0.012 : -0.004);
    t.fans = Math.max(500, Math.round((t.fans ?? 5000) * (1 + fanPct)));
    t.lastViewers = viewers;
    t.peakViewers = Math.max(t.peakViewers ?? 0, viewers);
  });

  return viewers;
}

/** Weekly fan sentiment feedback: gentle home-crowd morale nudge & board pressure when extreme. */
export function fansWeekly(W) {
  for (const t of W.teams ?? []) {
    if (typeof t.sentiment !== 'number') t.sentiment = SENTIMENT_NEUTRAL;
    // Gentle reversion toward 55
    t.sentiment = clamp(+(t.sentiment + (SENTIMENT_NEUTRAL - t.sentiment) * 0.05).toFixed(1), 0, 100);
    // Tiny home-crowd morale nudge (<= 0.5/wk, non-spiral)
    if (t.sentiment >= 75 || t.sentiment <= 30) {
      const mNudge = t.sentiment >= 75 ? 0.5 : -0.5;
      for (const p of teamPlayers(W, t)) p.morale = clamp(+(p.morale + mNudge).toFixed(1), 20, 100);
    }
    if (t.id === W.userTeamId) {
      if (t.sentiment < 28) boardDelta(W, -1, `Restless fanbase (sentiment ${Math.round(t.sentiment)})`);
      else if (t.sentiment >= 82) boardDelta(W, 1, `Electric fanbase (sentiment ${Math.round(t.sentiment)})`);
    }
  }
}
