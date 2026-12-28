// P2: Weekly morale & form loop (Manager).
// Per-starter scalar morale (0-100), updated weekly from role-relative rating vs trailing 4-week mean,
// wins/losses/blowouts, MVP awards, rotation benches, and head coach mental style (coach.js moraleRules).
// Effect on match: tiny bounded nudge on engine.ts formRoll (capped around ±1 win-prob point; no death spirals).
import { clamp } from './data.js';
import { teamPlayers } from './world.js';
import { moraleRules } from './coach.js';
import { RATING_CENTER } from './engine-math.ts';

export const MORALE_NEUTRAL = 60;
export const MORALE_FORM_MAX = 0.012; // ±1.2% formRoll at morale 20 vs 100 (~<=1 win-prob point)

/** Map morale (0..100, neutral 60) onto a bounded formRoll multiplier nudge (no new sim knobs). */
export function moraleFormNudge(morale = MORALE_NEUTRAL) {
  const m = typeof morale === 'number' ? morale : MORALE_NEUTRAL;
  return clamp((m - MORALE_NEUTRAL) / 40, -1, 1) * MORALE_FORM_MAX;
}

/** Record one finished game's morale inputs for every participating player (additive fields). */
export function moraleAfterGame(W, sum, blue, red) {
  const diff = Math.abs((sum.score?.[0] ?? 0) - (sum.score?.[1] ?? 0));
  const isBlowout = Math.abs(sum.sd60 ?? 0) >= 6 || diff >= 10;
  for (const pl of sum.players ?? []) {
    const p = W.players[pl.pid];
    if (!p) continue;
    const won = pl.side === sum.winner;
    (p.weekGames ??= []).push({
      rating: pl.rating ?? RATING_CENTER,
      win: won,
      blowout: !won && isBlowout,
      mvp: pl.pid === sum.mvp,
    });
  }
}

/** Weekly morale tick for every club: updates p.morale, p.moraleDelta, p.moraleWhy, and trailing 4-week rating mean. */
export function moraleWeekly(W) {
  for (const t of W.teams ?? []) {
    const mr = moraleRules(t);
    const starters = new Set(t.starters ?? []);
    for (const p of teamPlayers(W, t)) {
      const prev = typeof p.morale === 'number' ? p.morale : MORALE_NEUTRAL;
      const games = p.weekGames ?? [];
      const hist = p.moraleHistory ?? [];
      const reasons = [];
      let delta = 0;

      if (games.length > 0) {
        const weekMean = games.reduce((n, g) => n + g.rating, 0) / games.length;
        const baseMean = hist.length > 0 ? hist.reduce((n, x) => n + x, 0) / hist.length : RATING_CENTER;
        const formD = clamp((weekMean - baseMean) * 2.5, -4, 4);
        if (Math.abs(formD) >= 0.3) {
          delta += formD;
          reasons.push(`Form ${formD > 0 ? '+' : ''}${formD.toFixed(1)}`);
        }

        let wins = 0, losses = 0, blowouts = 0, mvps = 0;
        for (const g of games) {
          if (g.win) wins++;
          else {
            losses++;
            if (g.blowout) blowouts++;
          }
          if (g.mvp) mvps++;
        }
        if (wins) { delta += wins * 1.5 * mr.win; reasons.push(`${wins}W`); }
        if (losses) { delta -= losses * 1.5 * mr.loss; reasons.push(`${losses}L`); }
        if (blowouts) { delta -= blowouts * 2.0 * mr.loss; reasons.push(`${blowouts} blowout`); }
        if (mvps) { delta += mvps * 2.5; reasons.push(mvps > 1 ? `${mvps}× MVP` : 'MVP'); }

        hist.push(+weekMean.toFixed(2));
        if (hist.length > 4) hist.shift();
        p.moraleHistory = hist;
        p.weekGames = [];
      } else if (!starters.has(p.id)) {
        // Rotation bench dip when sitting out all week
        delta -= 1.5;
        reasons.push('Benched');
      }

      // Gentle mean reversion + coach mental drift prevents death spirals
      const revert = (65 - prev) * 0.08 + (prev < 65 ? mr.drift * 0.5 : 0);
      delta = clamp(delta + revert, -10, 10);
      const next = clamp(+(prev + delta).toFixed(1), mr.lo, mr.hi);
      p.moraleDelta = +(next - prev).toFixed(1);
      p.moraleWhy = reasons.join(' · ') || (Math.abs(p.moraleDelta) >= 0.2 ? 'Weekly drift' : 'Steady');
      p.morale = next;
    }
  }
}

/** Label for morale tier in UI. */
export const moraleLabel = m => (m >= 80 ? 'High' : m >= 60 ? 'Good' : m >= 40 ? 'Low' : 'Poor');
export const moraleColor = m => (m >= 75 ? 'var(--c-good)' : m >= 45 ? 'var(--c-text)' : m >= 30 ? 'var(--c-warn)' : 'var(--c-bad)');
