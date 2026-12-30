// Statistical match engine for bulk background games (lower tiers, other leagues on "fast" detail).
// Pure core decoupled from engine.ts / @sim/simulate so the main-thread UI bundle stays small.
// Same input and summary shape as the full engine (engine.ts runFull), no sim: the winner comes from a logistic
// on the lineups' effective sim strength, then the score, stat lines and events are drawn around means measured
// on the full engine, with the career config (milestones on). Calibrate with `npm run manager:refit` (test/refit.mjs) and
// paste the constants block it prints over the one below.
import { ROLES, ROLE_WEIGHTS, CHAMPS, clamp } from './data.js';
import { CARD_STATS, winGain } from './cards.js';
import { PASSIVE_STATS } from './coach.js';
import { compFit, counterState, doctrineOfPlan } from './strategy.js';
import { rngFrom, formRoll, simPlayer, rate, SIM_ATTRS, ROLE_MEANS as RM, classMeans, CLASS_RATING_PROFILES } from './engine-math.ts';
import { modPower } from './meta.js';

const KPM = Object.values(RM).reduce((n, m) => n + m.k, 0); // team kills per minute
// Fitted by `npm run manager:refit` (3,000 full-engine career games, milestones on, 2026-12-22, attr_scaling 0.5x): logit p(blue wins) =
// c + k·d + kp·x, d = strength gap (a uniform career gap g gives d ≈ g), x = patch value gap (patchValue). Stronger side:
//   gap 0: full 47.3%, fast 45.8% | gap 4: full 53.2%, fast 52.3% | gap 8: full 60.7%, fast 58.9% | gap 16: full 70.0%, fast 71.2%
// (fast columns re-measured with this fit). Patched games: the more-buffed side wins full 51.5%, fast 54.2%.
const FIT = { c: -0.1055, k: 0.0613, kp: 1.1544 };
const LOSER = { mean: 18.9, sd: 5.3 }, P_CLOCK = 0.000, CLOCK_S = 240, PTS_PER_S = 0.3581, KILL_SHARE = [0.683, 0.784], CAPS_PER_MIN = 6.077, CAP_WIN_SHARE = 0.543;
const SWEEP_SHARE = [0.210, 0.176]; // sweeps per objective point (winner, loser); shutdowns per game 2.16
const ANC_PM = { Top: 0.00, Jungle: 0.00, Mid: 0.00, Carry: 0.00, Support: 0.02 }; // anchor seconds per minute
// Fastsim output calibration: same role/class facet baselines as the full engine, with per-class output
// scale/offset fitted to the fast engine's stat distribution by
// `npx tsx apps/manager/test/rating-fit.mjs fast` (600 fast games across gaps 0/4/8/16; every class lands
// at mean 6.0, sd 1.0).
// fast-engine output calibration: 600 games across gaps 0/4/8/16 and doctrines hold_the_pit/hunt/starve/siege
const FAST_RATING_OUTPUT = {
  Carry: { output_scale: 2.018, offset: -0.356 }, // n=1200 mean=6.55 sd=1.24
  "Carry/Marksman": { output_scale: 2.005, offset: -0.29 }, // n=1148 mean=6.55 sd=1.24
  Jungle: { output_scale: 1.951, offset: -0.328 }, // n=1200 mean=6.55 sd=1.23
  "Jungle/Assassin": { output_scale: 1.534, offset: -0.219 }, // n=181 mean=6.58 sd=1.20
  "Jungle/Fighter": { output_scale: 1.719, offset: -0.454 }, // n=202 mean=6.56 sd=1.24
  "Jungle/Mage": { output_scale: 1.901, offset: -0.304 }, // n=432 mean=6.55 sd=1.23
  "Jungle/Tank": { output_scale: 2.224, offset: -0.547 }, // n=379 mean=6.56 sd=1.21
  Mid: { output_scale: 2.203, offset: -0.385 }, // n=1200 mean=6.54 sd=1.22
  "Mid/Assassin": { output_scale: 1.813, offset: -0.455 }, // n=367 mean=6.55 sd=1.24
  "Mid/Mage": { output_scale: 2.353, offset: -0.341 }, // n=810 mean=6.53 sd=1.23
  Support: { output_scale: 2.165, offset: -0.304 }, // n=1200 mean=6.55 sd=1.21
  "Support/Enchanter": { output_scale: 2.673, offset: -0.511 }, // n=585 mean=6.53 sd=1.21
  "Support/Mage": { output_scale: 2.481, offset: -0.173 }, // n=217 mean=6.53 sd=1.23
  "Support/Tank": { output_scale: 1.783, offset: -0.384 }, // n=387 mean=6.56 sd=1.22
  Top: { output_scale: 1.858, offset: -0.249 }, // n=1200 mean=6.55 sd=1.24
  "Top/Fighter": { output_scale: 1.751, offset: -0.346 }, // n=788 mean=6.56 sd=1.24
  "Top/Tank": { output_scale: 1.774, offset: -0.123 }, // n=352 mean=6.55 sd=1.27
};
const FAST_RATING_PROFILES = Object.fromEntries(
  Object.entries(CLASS_RATING_PROFILES).map(([key, profile]) => [key, { ...profile, ...(FAST_RATING_OUTPUT[key] ?? {}) }]),
);


/** Net balance-patch buff of a lineup's champions (weighted sum of all active stat & kit levers). */
export const patchValue = (lineup, patch) => lineup.reduce((n, p) => n + modPower(patch?.[p.champ]), 0);

const SOLOQ_ATTR_MULT = { aim: 1.4, reflexes: 1.35, execution: 1.4, positioning: 1.0, decision: 0.7, teamwork: 0.65 };

// Role-weighted sim power for one simulated player (sp from simPlayer).
function playerPower(sp, role, champ, soloq = false) {
  const w = ROLE_WEIGHTS[role];
  const m = clamp((sp.mastery[champ] - 50) * (soloq ? 0.66 : 0.15), soloq ? -33 : -8, soloq ? 33 : 8);
  let sum = 0, tot = 0;
  for (const k of SIM_ATTRS) {
    const wk = w[k] * (soloq ? (SOLOQ_ATTR_MULT[k] ?? 1) : 1);
    sum += wk * (sp.attrs[k] + (k === 'aim' || k === 'execution' ? m : 0));
    tot += wk;
  }
  return sum / tot;
}

// Effective sim strength of a lineup: role-weighted sim attributes (expected form, coach, mastery on Aim/Execution).
export function strength(t, stakes = 0) {
  return t.lineup.reduce((n, p, i) => {
    const sp = simPlayer(p, 1 + (((p.clutch ?? 50) - 50) / 400) * stakes, t.coach);
    return n + playerPower(sp, ROLES[i], p.champ);
  }, 0) / t.lineup.length;
}

// Tactic Cards: each loaded card adds its measured win-chance gain (CARD_STATS, js/cards.js) as a strength bonus.
// Draft triggers are known exactly from the picks (gain / fire rate if met, else 0); the rest add fire rate × gain on firing = the measured gain.
const draftMet = (c, theirs) => (c.trigger.on === 'enemy_class' ? theirs.lineup.filter(p => CHAMPS[p.champ]?.cls === c.trigger.cls).length >= c.trigger.n : null);
function cardGain(c, mine, theirs) {
  if (c.passive) return { p: 0, gain: c.upfront.reduce((n, e) => n + (PASSIVE_STATS[e.stat] ?? 0) * e.v, 0) };
  const [fire] = CARD_STATS[c.id] ?? [0, 0, 0], g = winGain(c), met = draftMet(c, theirs);
  return { p: met === null ? fire : met ? 1 : 0, gain: met === null ? g : met ? g / Math.max(0.05, fire) : 0 };
}
// Win-chance gain -> strength gap: dp ≈ p(1-p)·k·dd, so dd = 4·dp / k at even odds.
const cardEdge = (mine, theirs) => (mine.cards ?? []).reduce((n, c) => n + (4 * cardGain(c, mine, theirs).gain) / FIT.k, 0);
// Strategy edge (doctrine counterplay + draft comp fit) expressed as strength gap.
function strategyEdge(mine, theirs) {
  const dA = doctrineOfPlan(mine.plan), dB = doctrineOfPlan(theirs.plan);
  const rel = counterState(dA, dB);
  const counterDp = rel === 'counter' ? 0.14 : rel === 'countered' ? -0.14 : 0;
  const fitA = compFit(mine.lineup.map(p => p.champ), dA);
  const fitB = compFit(theirs.lineup.map(p => p.champ), dB);
  const fitDp = ((fitA - fitB) / 30) * 0.08;
  return (4 * (counterDp + fitDp)) / FIT.k;
}

// Draft/comp structure score: frontline vs dive, enchanter peel + marksman scaling, balanced damage profile.
function compStructureScore(mine, theirs) {
  let tanks = 0, fighters = 0, assassins = 0, mages = 0, marksmen = 0, enchanters = 0;
  for (const p of mine.lineup) {
    const cls = CHAMPS[p.champ]?.cls;
    if (cls === 'Tank') tanks++;
    else if (cls === 'Fighter') fighters++;
    else if (cls === 'Assassin') assassins++;
    else if (cls === 'Mage') mages++;
    else if (cls === 'Marksman') marksmen++;
    else if (cls === 'Enchanter') enchanters++;
  }
  let enemyAssassins = 0;
  for (const p of theirs.lineup) if (CHAMPS[p.champ]?.cls === 'Assassin') enemyAssassins++;

  let dp = 0;
  const frontline = tanks + fighters;
  // Frontline stability & anti-dive protection
  if (tanks >= 1 || frontline >= 2) dp += 0.012;
  else if (frontline === 0) dp -= 0.015;
  if (enemyAssassins >= 1) {
    if (frontline >= 2 || tanks >= 1) dp += Math.min(0.024, (tanks * 0.014 + fighters * 0.008));
    else if (frontline === 0) dp -= 0.022;
  }
  // Enchanter peel + Marksman scaling synergy
  if (enchanters >= 1 && marksmen >= 1) {
    dp += 0.014 + (enemyAssassins >= 1 ? 0.01 : 0);
  }
  // Balanced damage profile (both magic and physical threats)
  const phys = marksmen + fighters + assassins;
  if (mages >= 1 && phys >= 2) dp += 0.01;
  else if (mages === 0 || phys === 0) dp -= 0.012;
  return dp;
}

export function compEdge(teamA, teamB) {
  const dp = compStructureScore(teamA, teamB) - compStructureScore(teamB, teamA);
  return (4 * dp) / FIT.k;
}

// Communications & coordination score for one side (in strength points).
function commsScore(team, sps, soloq) {
  let tw = 0, dec = 0;
  for (const sp of sps) { tw += sp.attrs.teamwork; dec += sp.attrs.decision; }
  const n = sps.length || 1;
  const coord = (tw + dec) / (2 * n);
  // Coached pro teams extract more value from high teamwork+decision than uncoached SoloQ lobbies.
  let edge = (coord - 70) * (soloq ? 0.03 : 0.05);

  const c = team.comms;
  if (c) {
    if (c.duos) edge += Math.min(2, c.duos) * 1.2;
    if (typeof c.sharedRegion === 'number') edge += (clamp(c.sharedRegion, 0, 1) - 0.5) * 1.4;
    else if (c.sharedRegion) edge += 0.7;
    if (c.leader) edge += 0.7;
    if (typeof c.bonus === 'number') edge += c.bonus;
  } else {
    // Auto-detect Leader persona or shared region if present on lineup players.
    if (team.lineup.some(p => Array.isArray(p.persona) && p.persona.includes('leader'))) edge += 0.6;
    const regs = team.lineup.map(p => p.region).filter(Boolean);
    if (regs.length === team.lineup.length && regs.length > 0) {
      const counts = {};
      for (const r of regs) counts[r] = (counts[r] ?? 0) + 1;
      const top = Math.max(...Object.values(counts));
      edge += (top / regs.length - 0.5) * 1.0;
    }
  }
  return edge;
}

export function fastMatch(teamA, teamB, seed = 1, opts = {}) {
  const rng = rngFrom(seed), gauss = () => (rng() + rng() + rng() - 1.5) * 1.41;
  const soloq = !!opts.soloq;
  const stakes = soloq ? 0 : (opts.stakes ?? 0);
  const teams = [teamA, teamB];

  // Per-player form roll & realized sim attributes.
  const forms = [[], []], sps = [[], []], powers = [[], []];
  for (let side = 0; side < 2; side++) {
    const t = teams[side], coach = soloq ? 10 : (t.coach ?? 10);
    for (let i = 0; i < t.lineup.length; i++) {
      const p = t.lineup[i];
      const fp = p.resilience != null && p.clutch != null ? p : { ...p, resilience: p.resilience ?? 50, clutch: p.clutch ?? 50 };
      const f = formRoll(fp, rng, stakes);
      const sp = simPlayer(p, f, coach);
      forms[side].push(f);
      sps[side].push(sp);
      powers[side].push(playerPower(sp, ROLES[i], p.champ, soloq));
    }
  }

  const strA = powers[0].reduce((a, b) => a + b, 0) / (powers[0].length || 1);
  const strB = powers[1].reduce((a, b) => a + b, 0) / (powers[1].length || 1);
  const cardsD = soloq ? 0 : (cardEdge(teamA, teamB) - cardEdge(teamB, teamA));
  const stratD = strategyEdge(teamA, teamB) * (soloq ? 0.35 : 1);
  const compD = compEdge(teamA, teamB);
  const commsD = commsScore(teamA, sps[0], soloq) - commsScore(teamB, sps[1], soloq);
  const patchD = (FIT.kp / FIT.k) * (patchValue(teamA.lineup, opts.patch) - patchValue(teamB.lineup, opts.patch));

  const d = (strA - strB) + cardsD + stratD + compD + commsD + patchD;
  const winner = rng() < 1 / (1 + Math.exp(-(FIT.c + FIT.k * d))) ? 0 : 1, loser = 1 - winner;
  const clock = rng() < P_CLOCK, score = [];
  // ponytail: the clock game's winning margin is a guess (only the loser's 23.8 was measured).
  if (clock) { score[winner] = Math.round(Math.max(2, Math.min(27, 25.5 + gauss() * 1.5))); score[loser] = Math.max(0, score[winner] - 1 - Math.floor(Math.abs(gauss()) * 2.5)); }
  else { score[winner] = 28; score[loser] = Math.round(Math.max(0, Math.min(27, LOSER.mean + gauss() * LOSER.sd))); }
  const duration = clock ? CLOCK_S : Math.round(Math.max(60, Math.min(CLOCK_S - 1, (28 + score[loser]) / PTS_PER_S * (1 + gauss() * 0.12))) * 10) / 10, mins = duration / 60;
  const split = score.map((s, side) => { const k = Math.max(0, Math.min(s, Math.round(s * KILL_SHARE[side === winner ? 0 : 1] + gauss() * 2))); return { kills: k, obj: s - k }; });

  // Build per-player performance weights from attributes, mastery, daily form, and direct lane matchup.
  const players = teams.flatMap((t, side) => t.lineup.map((p, i) => {
    const sp = sps[side][i], f = forms[side][i];
    const oppPow = powers[1 - side][i] ?? powers[side][i];
    const laneEdge = clamp((powers[side][i] - oppPow) / 25, -0.5, 0.5);
    const mastF = clamp(1 + ((sp.mastery[p.champ] ?? 50) - 50) * 0.0035, 0.85, 1.18);
    const formF = clamp(f, 0.82, 1.20);
    const carryF = clamp(1 + (sp.attrs.aim - 70) * 0.008 + (sp.attrs.execution - 70) * 0.007, 0.65, 1.45);
    const macroF = clamp(1 + (sp.attrs.decision - 70) * 0.008 + (sp.attrs.teamwork - 70) * 0.006, 0.65, 1.40);
    const assistF = clamp(1 + (sp.attrs.teamwork - 70) * 0.008 + (sp.attrs.decision - 70) * 0.005, 0.70, 1.35);
    const surviveF = clamp(1.6 - sp.attrs.positioning / 100, 0.55, 1.45);
    const soloPop = soloq ? clamp(1 + gauss() * 0.18, 0.70, 1.40) : 1;
    const cm = classMeans(ROLES[i], p.champ);
    const kW = Math.max(0.05, cm.k * carryF * mastF * formF * (1 + laneEdge * (soloq ? 0.60 : 0.45)) * soloPop);
    const vW = Math.max(0.15, cm.d * surviveF * (1 - laneEdge * 0.35) * (2 - formF));
    const aP = clamp((cm.a / (KPM - RM[ROLES[i]].k)) * assistF * (soloq ? 0.90 : 1.0), 0.05, 0.92);
    return {
      pid: p.id, name: p.name, side, role: ROLES[i], champ: p.champ, level: 0, k: 0, d: 0, a: 0, obj: 0, dmg: 0, taken: 0, heal: 0, share: 0, rating: 0, sp: 0, sd: 0, anc: 0,
      _w: { kW, vW, aP, carryF, macroF, mastF, formF, laneEdge, soloPop, sp },
    };
  }));

  const pick = (list, w) => { const tot = list.reduce((n, x) => n + w(x), 0); let r = rng() * tot; for (const x of list) if ((r -= w(x)) <= 0) return x; return list.at(-1); };
  const at = () => Math.round((2 + rng() * (duration - 4)) * 10) / 10;
  // Score events at random times; the winner's last point ends the game (or lands on the clock).
  const pts = [];
  for (const side of [0, 1]) for (const [part, n] of [['kills', split[side].kills], ['obj', split[side].obj]]) for (let i = 0; i < n; i++) pts.push({ side, part, t: at() });
  pts.sort((a, b) => a.t - b.t);
  const last = pts.findLastIndex(x => x.side === winner); pts.push(...pts.splice(last, 1)); pts.at(-1).t = duration;
  // Milestones: a shutdown turns the side's next kill point into its bounty; some objective points are sweeps.
  const sidePlayers = [players.filter(y => y.side === 0), players.filter(y => y.side === 1)];
  const events = [], timeline = [{ t: 0, s: [0, 0] }], s = [0, 0], streak = new Map(), owed = [0, 0], sweeps = [0, 0];
  for (const x of pts) {
    s[x.side]++; timeline.push({ t: x.t, s: [...s] });
    if (x.part === 'obj') {
      const sw = rng() < SWEEP_SHARE[x.side === winner ? 0 : 1];
      if (sw) sweeps[x.side]++;
      events.push({ t: x.t, type: sw ? 'sweep' : 'majority', side: x.side }); continue;
    }
    if (owed[x.side]) { owed[x.side]--; continue; }
    const mine = sidePlayers[x.side], theirs = sidePlayers[1 - x.side];
    const k = pick(mine, y => y._w.kW), v = pick(theirs, y => y._w.vW);
    const as = mine.filter(y => y !== k && rng() < y._w.aP);
    k.k++; v.d++; for (const y of as) y.a++;
    const vs = streak.get(v.pid) ?? 0, ks = (streak.get(k.pid) ?? 0) + 1; streak.set(v.pid, 0); streak.set(k.pid, ks);
    if (ks === 3 || ks === 5) k.sp++;
    if (vs >= 3) { k.sd++; owed[x.side]++; }
    events.push({ t: x.t, type: 'kill', side: x.side, k: k.pid, v: v.pid, a: as.map(z => z.pid), kc: k.champ, vc: v.champ, fb: !events.some(e => e.type === 'kill'), shutdown: vs >= 3, streak: streak.get(k.pid) });
  }
  const kills = [0, 1].map(side => events.filter(e => e.type === 'kill' && e.side === side).length); // kill points minus bounties
  // Point captures.
  const caps = [0, 0];
  for (let i = 0, n = Math.max(1, Math.round(CAPS_PER_MIN * mins * (1 + gauss() * 0.2))); i < n; i++) { const side = rng() < CAP_WIN_SHARE ? winner : loser; caps[side]++; events.push({ t: at(), type: 'capture', side, point: ['north', 'centre', 'south'][Math.floor(rng() * 3)] }); }
  // Cards that "fired": skipped entirely in SoloQ mode.
  if (!soloq) {
    teams.forEach((t, side) => { for (const c of t.cards ?? []) {
      const fired = rng() < cardGain(c, t, teams[1 - side]).p;
      if (c.passive) continue;
      if (fired) {
        const tt = c.trigger.t ?? (c.trigger.on === 'enemy_class' ? 0 : 10 + rng() * (duration - 20));
        if (tt < duration) events.push({ t: Math.round(tt * 10) / 10, type: 'card', side, id: c.id, pid: c.pid });
        else events.push({ t: duration, type: 'card_fail', side, id: c.id, pid: c.pid });
      } else events.push({ t: duration, type: 'card_fail', side, id: c.id, pid: c.pid });
    } });
  }
  events.sort((a, b) => a.t - b.t);

  for (const x of players) {
    const m = classMeans(x.role, x.champ), won = x.side === winner ? 1.08 : 0.94;
    const { carryF, macroF, mastF, formF, laneEdge, soloPop, sp } = x._w;
    x.dmg = Math.round(Math.max(0, m.dmg * mins * won * carryF * mastF * formF * (1 + laneEdge * 0.25) * soloPop * (1 + gauss() * 0.16)));
    x.taken = Math.round(Math.max(0, m.taken * mins * (1 - (sp.attrs.positioning - 70) * 0.003) * (1 - laneEdge * 0.12) * (1 + gauss() * 0.18)));
    x.heal = Math.round(Math.max(0, m.heal * mins * (1 + (sp.attrs.teamwork - 70) * 0.006 + (sp.attrs.execution - 70) * 0.004) * mastF * (1 + gauss() * 0.18)));
    x.obj = Math.round(Math.max(0, m.obj * mins * won * macroF * (1 + laneEdge * 0.20) * (1 + gauss() * 0.25)));
    x.anc = Math.round(Math.max(0, m.anc * mins * won * macroF * (1 + gauss() * 0.25)));
    delete x._w;
  }
  const mvp = rate(players, winner, duration, FAST_RATING_PROFILES), at60 = timeline.filter(x => x.t <= 60).at(-1).s;
  const dA = doctrineOfPlan(teamA.plan), dB = doctrineOfPlan(teamB.plan);
  const strategy = {
    start: [dA, dB],
    end: [dA, dB],
    compFit: [compFit(teamA.lineup.map(p => p.champ), dA), compFit(teamB.lineup.map(p => p.champ), dB)],
    counterStart: counterState(dA, dB),
    counterEnd: counterState(dA, dB),
    shifts: 0,
    shouts: 0,
  };
  return {
    winner, duration, score, split, caps, kills, fbSide: events.find(e => e.type === 'kill')?.side ?? -1, endReason: clock ? 'clock' : 'score',
    players, mvp, sd60: at60[0] - at60[1], timeline, events, config: null, fast: true, sweeps, strategy, diagnostics: null,
  };
}
