// Head coach identity: a deterministic style per coach id that defines a club's plan, draft and card habits.
import { PLAN_PRESETS, clonePlan, clamp } from './data.js';
import { scoutDays } from './club.js';
import { aiChoice } from './draft.js';
import { makeStaff, STAFF_ROLES, roleRating, coachAttr, ensureCoach } from './world.js';
import { newsCoach } from './news.js';
import { DRAFT_CFG, readMeta } from './draftmeta.js';
import { DOCTRINES, compFit, doctrineOfPlan } from './strategy.js';

export const PLAN_KEYS = ['standard', 'early', 'scale', 'split', 'objective'];
export const DRAFT_STYLES = ['comfort', 'meta', 'counter', 'wildcard'];
export const RISKS = ['safe', 'balanced', 'gambler'];
export const MENTAL = ['motivator', 'disciplinarian', 'players'];
export const STYLE_TAGS = ['fight', 'objective', 'comeback', 'early', 'scale'];

const hash = s => [...s].reduce((h, ch) => (Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0), 2166136261);

/** The coach's style, fixed by id. */
export function coachStyle(id) {
  const h = k => hash(`${id}:${k}`), at = (list, k) => list[h(k) % list.length];
  const t1 = at(STYLE_TAGS, 'tag1'), t2 = at(STYLE_TAGS, 'tag2');
  return {
    draft: at(DRAFT_STYLES, 'draft'),
    cards: { tags: h('two') % 2 && t2 !== t1 ? [t1, t2] : [t1], risk: at(RISKS, 'risk') },
    plan: at(PLAN_KEYS, 'plan'),
    mental: at(MENTAL, 'mental'),
  };
}

/** Coach rating -> 1/3 .. 1 strength of the style's effects. */
export const styleScale = r => 1 / 3 + (2 / 3) * clamp((r - 3) / 17, 0, 1);

/** The PLAN_PRESETS key whose preset and posture match the plan (focus/protect/name ignored). */
export const planKeyOf = plan => PLAN_KEYS.find(k => PLAN_PRESETS[k].preset === plan?.preset && PLAN_PRESETS[k].posture === plan?.posture) ?? null;

export const headOf = t => t.staff?.head ?? null;

// ---------- Adaptive opponents: AI clubs read the user's habits and may answer with the counter doctrine ----------
/** The doctrine a side spent most of a game on (live pivots and rules included). */
export function playedDoctrine(sum, side) {
  const time = {};
  let doc = sum.strategy.start[side], from = 0;
  for (const e of sum.events) if (e.type === 'strategy_shift' && e.side === side) { time[doc] = (time[doc] ?? 0) + e.t - from; doc = e.doctrine; from = e.t; }
  time[doc] = (time[doc] ?? 0) + sum.duration - from;
  return Object.keys(time).reduce((a, b) => (time[b] > time[a] ? b : a));
}
/** The doctrine a club leans on this season: { doctrine, n, of } once it fills 60% of its last 8 games (3 or more), else null. */
export function planHabit(W, t) {
  const docs = W.games.filter(g => g.docs && (g.blue === t.id || g.red === t.id)).slice(-8).map(g => g.docs[g.blue === t.id ? 0 : 1]);
  const count = d => docs.filter(x => x === d).length;
  const doctrine = docs.find(d => count(d) >= 0.6 * docs.length);
  return docs.length >= 3 && doctrine ? { doctrine, n: count(doctrine), of: docs.length } : null;
}
/** What club t reads from the user's habit, and the counter doctrine it may switch to (null: Siege has none, or it already plays it). */
export function habitRead(W, t) {
  const u = W.teams.find(x => x.id === W.userTeamId), habit = u && planHabit(W, u);
  if (!habit) return null;
  const answer = DOCTRINES[habit.doctrine].losesTo;
  return { ...habit, answer: answer === doctrineOfPlan(t.plan) ? null : answer };
}
/** The plan club t takes into the next game of series s; without picks, the one it drafts for. Only the user's opponents adapt: AI clubs never change plan, so adapting to each other would erase coach styles. */
export function matchPlan(W, s, t, picks) {
  if (t.id === W.userTeamId || (s.a !== W.userTeamId && s.b !== W.userTeamId)) return t.plan;
  const answer = habitRead(W, t)?.answer;
  if (!answer || (picks && compFit(picks, answer) < 58)) return t.plan; // same draft bar as the mid-game adaptation in sim/strategy.ts
  const { head, analyst } = t.staff ?? {};
  const chance = styleScale(Math.max(coachAttr(head, 'analytics'), coachAttr(analyst, 'analytics')));
  // Hashed, not random: reopening the same game gives the same decision.
  if (hash(`${W.year}:${s.id}:${s.games.length}:${t.id}:adapt`) / 2 ** 32 >= chance) return t.plan;
  // The presets' own rules leave the doctrine when ahead or behind, which throws the counter away.
  return { ...clonePlan(Object.values(PLAN_PRESETS).find(p => p.doctrine === answer)), rules: ['late_close_carry'] };
}

const DRAFT_DELTAS = { comfort: { comfort: 0.5 }, meta: { meta: 0.5 }, counter: { counter: 1 }, wildcard: { noise: 2 } };
/** Draft-noise multiplier a strategy coach of this rating applies. */
export const strategyNoise = r => 1.5 - styleScale(r);
/** A club's AI draft weights: the head coach's draft style scaled by drafting attribute; sharper staff drafts with less noise and stronger opponent-form reads. */
export function draftWeights(t) {
  const head = headOf(t), strat = t.staff?.strategy;
  const hDraft = head ? coachAttr(head, 'drafting') : 6;
  const sDraft = strat ? coachAttr(strat, 'drafting') : 0;
  const bestCoach = Math.max(hDraft, sDraft);
  // Weak coaches barely scout opponent form; good/elite coaches heavily weight hot-form target bans.
  const form = Math.max(0, (styleScale(bestCoach) - 0.35) / 0.65);
  const pioneer = head?.traits?.includes('Meta Pioneer') || strat?.traits?.includes('Meta Pioneer');
  // How accurately the staff read the patch's real win rates (0 = lag and blur, 1 = clear).
  let read = clamp((styleScale(bestCoach) - 1 / 3) / (2 / 3), 0, 1);
  if (pioneer && (t.patchFocus ?? 0) > 0) read = Math.min(1, read + DRAFT_CFG.PIONEER_READ);
  const w = { comfort: 1, meta: 1, counter: 0, noise: 1, form, read };
  const k = styleScale(hDraft);
  for (const [key, v] of Object.entries(DRAFT_DELTAS[head?.style?.draft] ?? {})) w[key] += v * k;
  w.noise *= strategyNoise(strat ? sDraft : hDraft);
  if (head?.traits?.includes('Draft Architect') || strat?.traits?.includes('Draft Architect')) w.noise *= 0.9;
  // P12: right after a patch, sharp staff cut through the meta noise faster (patchFocus weeks); Meta Pioneer cuts even further.
  if ((t.patchFocus ?? 0) > 0) {
    w.noise *= 1 - (pioneer ? 0.35 : 0.2) * k;
  }
  return w;
}

/** Morale rules from the head coach's mental style: series swing multipliers, morale [lo, hi], demand-talk bonus, weekly drift after a series loss, promise grace weeks. */
export function moraleRules(t) {
  const head = headOf(t), perf = t.staff?.performance;
  const mgmt = head ? coachAttr(head, 'management') : (perf ? coachAttr(perf, 'management') : 6);
  const k = styleScale(mgmt), r = { win: 1, loss: 1, lo: 20, hi: 100, demand: 0, drift: 0, grace: 0 };
  switch (head?.style?.mental) {
    case 'motivator': r.loss = 1 - 0.5 * k; r.drift = 2 * k; break;
    case 'disciplinarian': r.win = r.loss = 1 + 0.5 * k; r.demand = 3 * k; break;
    case 'players': r.win = r.loss = 1 - 0.4 * k; r.lo = 45; r.hi = 85; r.grace = 1; break;
  }
  return r;
}

/** Injury/burnout risk multiplier from Performance Coach & Head Coach discipline (1.0 down to 0.72 at discipline 20). */
export function coachInjuryMult(t) {
  const perf = t?.staff?.performance, head = headOf(t);
  const disc = Math.max(perf ? coachAttr(perf, 'discipline') : 0, head ? coachAttr(head, 'discipline') * 0.85 : 0);
  if (disc < 14) return 1;
  return +(1 - ((disc - 13) / 7) * 0.28).toFixed(3);
}

/** Mental-health break risk multiplier from Head Coach & Performance Coach management (1.0 down to 0.72 at management 20). */
export function coachMentalMult(t) {
  const perf = t?.staff?.performance, head = headOf(t);
  const mgmt = Math.max(head ? coachAttr(head, 'management') : 0, perf ? coachAttr(perf, 'management') : 0);
  const cb = (head?.traits?.includes('Culture Builder') || perf?.traits?.includes('Culture Builder')) ? 0.9 : 1;
  if (mgmt < 14) return cb;
  return +((1 - ((mgmt - 13) / 7) * 0.28) * cb).toFixed(3);
}

/** A fixed 10-session AI training week per plan (Mon AM .. Fri PM), fitted to the plan; each has one rest. */
export const AI_WEEKS = {
  standard: ['aim', 'vod', 'mechanics', 'teamfight', 'macro', 'champion', 'teamfight', 'mental', 'vod', 'rest'],
  early: ['aggression', 'aim', 'aggression', 'mechanics', 'teamfight', 'aggression', 'champion', 'vod', 'mental', 'rest'],
  scale: ['teamfight', 'vod', 'teamfight', 'macro', 'teamfight', 'champion', 'teamfight', 'mental', 'vod', 'rest'],
  split: ['macro', 'vod', 'macro', 'mechanics', 'macro', 'champion', 'teamfight', 'macro', 'mental', 'rest'],
  objective: ['macro', 'vod', 'macro', 'teamfight', 'macro', 'champion', 'macro', 'mental', 'vod', 'rest'],
};

export const SHARP = { teamfight: ['dmg', 0.002], aim: ['dmg', 0.001], mechanics: ['dmg', 0.001], aggression: ['ms', 0.015], macro: ['cap', 0.03], vod: ['taken', -0.002] };
const DOCTRINE_SHARP_MAP = {
  siege: ['teamfight', 'vod'],
  hold_the_pit: ['teamfight', 'vod'],
  hunt: ['aggression', 'teamfight'],
  starve: ['macro', 'vod'],
};
/** Sharpness log entries earned from a scrim block under `doctrine` (2 entries for 3g, 3 entries for 5g). */
export function doctrineSharpnessTicks(doctrine, games = 3) {
  const pair = DOCTRINE_SHARP_MAP[doctrine] ?? DOCTRINE_SHARP_MAP.siege;
  const count = games >= 5 ? 3 : 2;
  return Array.from({ length: count }, (_, i) => pair[i % pair.length]);
}
const sharpEffOf = t => {
  const perf = t?.staff?.performance;
  const disc = perf ? coachAttr(perf, 'discipline') : 0;
  return disc >= 13 ? 1 + (disc - 12) * 0.015 : 1; // up to +12% at discipline 20
};
const computeSharpness = (log, eff) => {
  const s = { dmg: 0, ms: 0, cap: 0, taken: 0 }, n = {}, counts = { dmg: 0, ms: 0, cap: 0, taken: 0 };
  for (const d of log) {
    const e = SHARP[d];
    if (e && (n[d] = (n[d] ?? 0) + 1) <= 3) {
      s[e[0]] = +(s[e[0]] + e[1] * eff).toFixed(4);
      counts[e[0]] = Math.min(3, counts[e[0]] + 1);
    }
  }
  return { stats: s, counts };
};
/** Match bonuses from the last 10 training sessions: each drill counts up to 3 times. Performance coach discipline boosts sharpness efficiency. */
export function sharpness(t) {
  return computeSharpness(t?.training?.log ?? [], sharpEffOf(t)).stats;
}
/** Current sharpness plus projected sharpness after currently booked upcoming scrims in W.scrims.bookings. */
export function projectedSharpness(W, t) {
  const eff = sharpEffOf(t);
  const effPct = Math.round((eff - 1) * 100);
  const baseLog = t?.training?.log ?? [];
  const cur = computeSharpness(baseLog, eff);
  const future = [];
  const curAbs = (W?.year ?? 0) * 400 + (W?.day ?? 0);
  const bookings = (W?.scrims?.bookings ?? [])
    .filter(b => (b.teamA === t?.id || b.teamB === t?.id) && (b.year * 400 + b.day) >= curAbs)
    .sort((a, b) => (a.year * 400 + a.day) - (b.year * 400 + b.day) || (a.slot === b.slot ? 0 : a.slot === 'AM' ? -1 : 1));
  const fallbackDoc = doctrineOfPlan(t?.plan);
  for (const b of bookings) {
    const doc = (b.teamA === t.id && b.doctrineA) ? b.doctrineA : fallbackDoc;
    future.push(...doctrineSharpnessTicks(doc, b.games ?? 3));
  }
  const projLog = [...baseLog, ...future].slice(-10);
  const proj = computeSharpness(projLog, eff);
  return {
    current: cur.stats,
    projected: proj.stats,
    counts: cur.counts,
    projectedCounts: proj.counts,
    effPct,
  };
}

/** Player growth multiplier of a development coach (accepts rating number, coach object, or team; missing coach counts as rating 6). */
export function devFactor(tOrRating, player = null) {
  if (typeof tOrRating === 'number' || tOrRating == null) return 1 + ((tOrRating ?? 6) - 10) / 20;
  const c = 'staff' in tOrRating ? tOrRating.staff?.development : tOrRating;
  const devVal = c ? coachAttr(c, 'development') : 6;
  let f = 1 + (devVal - 10) / 20;
  if (c?.traits?.includes('Youth Whisperer') && player && (player.age ?? 99) <= 19) f *= 1.15;
  return +f.toFixed(4);
}
export const FIT_DMG = 0.017;
/** Win-chance gain (fraction) per +1.0 of each stat for the fast engine; measured on the full engine by test/coach-fit.mjs (see the design spec). */
export const PASSIVE_STATS = { dmg: 2.276, ms: 0.185, cap: 0.082, taken: -2.424 };
/** Does the plan match the head coach's favourite? Fit gives a team damage bonus scaled by the coach's tactics (boosted by Playoff Closer in playoffs/intl). */
export function coachFit(t, plan = t.plan, { playoffs = false } = {}) {
  const head = headOf(t);
  if (!head) return { fit: false, want: null, dmg: 0 };
  const fit = planKeyOf(plan) === head.style.plan;
  const tactics = coachAttr(head, 'tactics');
  const closer = playoffs && head.traits?.includes('Playoff Closer') ? 1.35 : 1;
  return { fit, want: head.style.plan, dmg: fit ? +(FIT_DMG * styleScale(tactics) * closer).toFixed(4) : 0 };
}
/** Always-on match cards (upfront team stats for the whole game; never loaded, rested, revealed or fired as events). */
export function passiveCards(t, plan = t.plan, opts = {}) {
  const mk = (id, stats) => {
    const upfront = Object.entries(stats).filter(([, v]) => v).map(([stat, v]) => ({ stat, v, target: 'team' }));
    return upfront.length ? [{ id, owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront, passive: true, rarity: 'common', pid: null }] : [];
  };
  return [...mk('passive:fit', { dmg: coachFit(t, plan, opts).dmg }), ...mk('passive:training', sharpness(t))];
}

/** v7 -> v8: give every coach a style and point AI plans at their head coach's style. The user's plan is untouched. */
export function migrateV7(W) {
  const staff = [...W.teams.flatMap(t => Object.values(t.staff ?? {})), ...(W.staffPool?.list ?? [])];
  for (const c of staff) if (c && !c.style) c.style = coachStyle(c.id);
  for (const t of W.teams) if (t.id !== W.userTeamId && headOf(t)) t.plan = clonePlan(PLAN_PRESETS[headOf(t).style.plan]);
  return { ...W, v: 8 };
}

/** Hint prefs: the club's meta, neutral draft weights and only the strategy coach's noise (not the head coach's draft style). */
const hintPrefs = (prefs, rating) => ({ meta: prefs.meta, w: { comfort: 1, meta: 1, counter: 0, noise: strategyNoise(rating) } });
// Strategy coach hint: the best aiChoice with probability styleScale(drafting), else the second best (best treated as banned).
// ratingOrCoach undefined (no strategy coach) -> null. seed makes the roll stable across re-renders.
export function strategyHint(d, side, mine, theirs, prefs, ratingOrCoach, seed = d.i) {
  if (ratingOrCoach == null) return null;
  const rating = typeof ratingOrCoach === 'object' ? coachAttr(ratingOrCoach, 'drafting') : ratingOrCoach;
  prefs = hintPrefs(prefs, rating);
  const steady = () => 0.5, best = aiChoice(d, side, mine, theirs, steady, prefs);
  const roll = (Math.imul(seed + 1, 2654435761) >>> 0) / 2 ** 32;
  if (roll < styleScale(rating)) return best;
  return aiChoice({ ...d, bans: d.bans.map((b, s) => (s === side ? [...b, best.id] : b)) }, side, mine, theirs, steady, prefs);
}

// Draft preferences of a club: the staff's read of the patch's real win rates plus the club's coach-driven weights.
export function draftPrefs(W, t, plan = t.plan) {
  const w = draftWeights(t);
  return { meta: readMeta(W, t, w.read), w, doctrine: doctrineOfPlan(plan) };
}

// ---------------- Visibility ----------------
const MENTAL_LABEL = { motivator: 'Motivator', disciplinarian: 'Disciplinarian', players: "Players' coach" };
/** The one bonus formatter: fraction -> signed percent, 1 decimal, no trailing .0, Unicode minus. */
export const bonusPct = v => `${v < 0 ? '−' : '+'}${+Math.abs(v * 100).toFixed(1)}%`;
/** One-line style summary: mental · plan · draft · card tags. */
export const styleLine = st => `${MENTAL_LABEL[st.mental]} · ${PLAN_PRESETS[st.plan].name} · ${st.draft} drafts · ${st.cards.tags.join(' + ')} cards`;
/** The match-day line for sharpness(u): only non-zero stats. */
export function sharpLine(t) {
  const s = sharpness(t), p = (v, n) => v ? `${bonusPct(v)} ${n}` : null;
  return [p(s.dmg, 'damage'), p(s.cap, 'capture'), p(s.taken, 'damage taken'), p(s.ms, 'move speed')].filter(Boolean).join(' · ') || 'none yet';
}
/** The five staff roles with the numbers each one's attributes produce. */
export function staffLines(W, t) {
  const m = moraleRules(t);
  return Object.entries(STAFF_ROLES).map(([k, role]) => {
    const c = t.staff?.[k];
    if (!c) return { role, name: null, text: k === 'development' ? `No development coach: growth ${bonusPct(devFactor(undefined) - 1)}` : `No ${role.toLowerCase()}` };
    const pf = bonusPct(FIT_DMG * styleScale(coachAttr(c, 'tactics')));
    let text;
    if (k === 'head') {
      const eff = { motivator: `morale loss after defeats ${bonusPct(m.loss - 1)}, bounce back +${+m.drift.toFixed(1)} morale a week`, disciplinarian: `morale swings ${bonusPct(m.win - 1)}, demand talks +${+m.demand.toFixed(1)}`, players: `morale swings ${bonusPct(m.win - 1)}, morale kept in ${m.lo}–${m.hi}, promises hold ${m.grace} week longer` }[c.style.mental];
      text = `${styleLine(c.style)}: ${eff}, fit ${pf} damage with ${PLAN_PRESETS[c.style.plan].name}`;
    } else if (k === 'strategy') {
      const dr = coachAttr(c, 'drafting');
      text = `draft noise ${bonusPct(strategyNoise(dr) - 1)}, pick hints (best pick ${Math.round(styleScale(dr) * 100)}% of the time)`;
    } else if (k === 'development') {
      text = `growth ${bonusPct(devFactor(c) - 1)}`;
    } else if (k === 'analyst') {
      const an = coachAttr(c, 'analytics');
      text = `scouting ${scoutDays(t)} days${an >= 12 ? ', report shows card style' : ''}${an >= 15 ? ' + comfort picks' : ''}`;
    } else {
      const disc = coachAttr(c, 'discipline');
      const inj = coachInjuryMult(t);
      const ment = coachMentalMult(t);
      const sharp = disc >= 13 ? Math.round((disc - 12) * 1.5) : 0;
      text = `injury/burnout risk ${bonusPct(inj - 1)}, mental break risk ${bonusPct(ment - 1)}${sharp ? `, sharpness +${sharp}%` : ''}`;
    }
    return { role, name: c.name, rating: c.rating, text };
  });
}

// ---------------- AI coach market & lifecycle ----------------
const dayKey = W => W.year * 400 + W.day, SACK_GRACE = 182, SACK_STREAK = 6;

/** Record a closed coaching spell on coach `c`'s career history. */
export function recordCoachSpell(c, t, fromYear, toYear, how) {
  if (!c || !t) return;
  (c.history ??= []).push({
    teamId: t.id,
    teamName: t.name,
    role: c.role ?? 'head',
    from: fromYear ?? toYear,
    to: toYear,
    how,
  });
}

/** AI clubs only. reason 'streak': 6 straight league series losses; 'table': top-tier club finished in the bottom two. Skipped within 26 weeks of a hire; at most one sacking per club per season. */
export function sackCheck(W, t, reason) {
  if (t.id === W.userTeamId || !headOf(t)) return;
  if (t.lastSackYear === W.year) return;
  if (t.coachSince != null && dayKey(W) - t.coachSince < SACK_GRACE) return; // missing coachSince: hired long ago
  if (reason === 'streak' ? (t.seriesLossStreak ?? 0) >= SACK_STREAK : reason === 'table' && t.tier === 0) replaceCoach(W, t, reason);
}
/** Replace an AI club's head coach: old coach enters free-agent pool in W.coaches with closed history spell; prefers hiring a fitting free agent from W.coaches before falling back to makeStaff. When the coach has already left the job (retired, poached), pass them as `departed`. */
export function replaceCoach(W, t, reason = 'streak', departed = null) {
  const old = t.staff.head;
  W.coaches ??= {};
  if (old) {
    ensureCoach(old, W.year);
    recordCoachSpell(old, t, old.since ?? W.year, W.year, reason === 'expired' ? 'expired' : reason === 'poached' ? 'poached' : 'sacked');
    old.teamId = null;
    old.role = null;
    W.coaches[old.id] = old;
  }
  const poolIds = new Set((W.staffPool?.list ?? []).map(c => c.id));
  const candidates = Object.values(W.coaches).filter(c =>
    c && !c.retired && !c.teamId && c.id !== old?.id && !poolIds.has(c.id) &&
    Math.abs((c.reputation ?? c.rating * 4.5) - t.rep) <= 28
  );
  candidates.sort((a, b) => {
    const score = c => roleRating(c, 'head') * 3 + (c.region === t.region ? 4 : 0) + (c.preferredRole === 'head' ? 3 : 0) - Math.abs((c.reputation ?? 50) - t.rep) * 0.1;
    return score(b) - score(a);
  });
  const neu = candidates[0] ?? makeStaff(W, t.rep, { role: 'head', region: t.region });
  ensureCoach(neu, W.year);
  neu.teamId = t.id;
  neu.role = 'head';
  neu.since = W.year;
  neu.contractEnd = W.year + 2;
  neu.rating = roleRating(neu, 'head');
  neu._ratingRef = neu.rating;
  W.coaches[neu.id] = neu;
  t.staff.head = neu;
  t.plan = clonePlan(PLAN_PRESETS[neu.style.plan]);
  t.seriesLossStreak = 0;
  t.coachSince = dayKey(W);
  t.lastSackYear = W.year;
  newsCoach(W, t, old ?? departed, neu, reason);
}

/** Offseason coach aging, retirement (>=62), and contract expirations. */
export function offseasonCoaches(W) {
  W.coaches ??= {};
  // Ensure all employed club staff are tracked in W.coaches.
  for (const t of W.teams ?? []) {
    for (const [role, c] of Object.entries(t.staff ?? {})) {
      if (!c) continue;
      ensureCoach(c, W.year);
      c.teamId = t.id;
      c.role = role;
      W.coaches[c.id] = c;
    }
  }
  const retired = [], expired = [];
  for (const c of Object.values(W.coaches)) {
    if (!c || c.retired) continue;
    ensureCoach(c, W.year);
    c.age = (c.age ?? 35) + 1;
    const t = c.teamId ? W.teams.find(x => x.id === c.teamId) : null;
    if (c.age >= 62) {
      if (t) {
        const prevRole = c.role;
        recordCoachSpell(c, t, c.since ?? W.year, W.year, 'retired');
        if (prevRole) t.staff[prevRole] = null;
        if (t.id === W.userTeamId) {
          W.inbox.unshift({ id: W.nextMsg++, year: W.year, day: W.day, title: `${c.name} retires`, body: `${STAFF_ROLES[prevRole] ?? 'Coach'} ${c.name} (age ${c.age}) has retired from coaching.`, cat: 'news', read: false, data: null });
        } else if (prevRole === 'head') {
          c.retired = true; c.teamId = null; c.role = null;
          retired.push(c.id);
          replaceCoach(W, t, 'retired', c);
          continue;
        }
      }
      c.retired = true;
      c.teamId = null;
      c.role = null;
      retired.push(c.id);
      continue;
    }
    if (t && (c.contractEnd ?? W.year + 1) < W.year + 1) {
      const prevRole = c.role;
      if (t.id === W.userTeamId) {
        recordCoachSpell(c, t, c.since ?? W.year, W.year, 'expired');
        if (prevRole) t.staff[prevRole] = null;
        c.teamId = null;
        c.role = null;
        expired.push(c.id);
        W.inbox.unshift({ id: W.nextMsg++, year: W.year, day: W.day, title: `${c.name}'s contract expired`, body: `${STAFF_ROLES[prevRole] ?? 'Coach'} ${c.name} left the club at the end of their contract and entered the free-agent market.`, cat: 'news', read: false, data: null });
      } else if (Math.random() < 0.75) {
        c.contractEnd = W.year + 2;
      } else {
        if (prevRole === 'head') {
          replaceCoach(W, t, 'expired');
        } else {
          recordCoachSpell(c, t, c.since ?? W.year, W.year, 'expired');
          if (prevRole) t.staff[prevRole] = null;
          c.teamId = null;
          c.role = null;
        }
        expired.push(c.id);
      }
    }
  }
  if (W.formerPlayerCoaches) W.formerPlayerCoaches = W.formerPlayerCoaches.filter(c => !c.retired);
  return { retired, expired };
}
