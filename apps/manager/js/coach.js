// Head coach identity: a deterministic style per coach id that defines a club's plan, draft and card habits.
import { PLAN_PRESETS, clonePlan, clamp } from './data.js';
import { scoutDays } from './club.js';
import { aiChoice } from './draft.js';
import { makeStaff, STAFF_ROLES } from './world.js';
import { newsCoach } from './news.js';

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

const DRAFT_DELTAS = { comfort: { comfort: 1.5, meta: 0.5 }, meta: { meta: 2.5 }, counter: { counter: 1 }, wildcard: { noise: 4 } };
/** Draft-noise multiplier a strategy coach of this rating applies. */
export const strategyNoise = r => 1.5 - styleScale(r);
/** A club's AI draft weights: the head coach's draft style scaled by rating; sharper staff drafts with less noise and stronger opponent-form reads. */
export function draftWeights(t) {
  const head = headOf(t), strat = t.staff?.strategy;
  const bestCoach = Math.max(head?.rating ?? 6, strat?.rating ?? 0);
  // Weak coaches barely scout opponent form; good/elite coaches heavily weight hot-form target bans.
  const form = Math.max(0, (styleScale(bestCoach) - 0.35) / 0.65);
  const w = { comfort: 1, meta: 1, counter: 0, noise: 1, form };
  const k = styleScale(head?.rating ?? 6);
  for (const [key, v] of Object.entries(DRAFT_DELTAS[head?.style?.draft] ?? {})) w[key] += v * k;
  w.noise *= strategyNoise(strat?.rating ?? head?.rating ?? 6);
  // P12: right after a patch, sharp staff cut through the meta noise faster (patchFocus weeks).
  if ((t.patchFocus ?? 0) > 0) w.noise *= 1 - 0.2 * k;
  return w;
}

/** Morale rules from the head coach's mental style: series swing multipliers, morale [lo, hi], demand-talk bonus, weekly drift after a series loss, promise grace weeks. */
export function moraleRules(t) {
  const head = headOf(t), k = styleScale(head?.rating ?? 6), r = { win: 1, loss: 1, lo: 20, hi: 100, demand: 0, drift: 0, grace: 0 };
  switch (head?.style?.mental) {
    case 'motivator': r.loss = 1 - 0.5 * k; r.drift = 2 * k; break;
    case 'disciplinarian': r.win = r.loss = 1 + 0.5 * k; r.demand = 3 * k; break;
    case 'players': r.win = r.loss = 1 - 0.4 * k; r.lo = 45; r.hi = 85; r.grace = 1; break;
  }
  return r;
}

/** A fixed 10-session AI training week per plan (Mon AM .. Fri PM), fitted to the plan; each has one rest. */
export const AI_WEEKS = {
  standard: ['aim', 'vod', 'mechanics', 'teamfight', 'macro', 'champion', 'teamfight', 'mental', 'vod', 'rest'],
  early: ['aggression', 'aim', 'aggression', 'mechanics', 'teamfight', 'aggression', 'champion', 'vod', 'mental', 'rest'],
  scale: ['teamfight', 'vod', 'teamfight', 'macro', 'teamfight', 'champion', 'teamfight', 'mental', 'vod', 'rest'],
  split: ['macro', 'vod', 'macro', 'mechanics', 'macro', 'champion', 'teamfight', 'macro', 'mental', 'rest'],
  objective: ['macro', 'vod', 'macro', 'teamfight', 'macro', 'champion', 'macro', 'mental', 'vod', 'rest'],
};

export const SHARP = { teamfight: ['dmg', 0.002], aim: ['dmg', 0.001], mechanics: ['dmg', 0.001], aggression: ['ms', 0.015], macro: ['cap', 0.03], vod: ['taken', -0.003] };
/** Match bonuses from the last 10 training sessions: each drill counts up to 3 times. */
export function sharpness(t) {
  const s = { dmg: 0, ms: 0, cap: 0, taken: 0 }, n = {};
  for (const d of t.training?.log ?? []) {
    const e = SHARP[d];
    if (e && (n[d] = (n[d] ?? 0) + 1) <= 3) s[e[0]] = +(s[e[0]] + e[1]).toFixed(4);
  }
  return s;
}

/** Player growth multiplier of a development coach (missing coach counts as rating 6). */
export const devFactor = r => 1 + ((r ?? 6) - 10) / 20;
export const FIT_DMG = 0.017;
/** Win-chance gain (fraction) per +1.0 of each stat for the fast engine; measured on the full engine by test/coach-fit.mjs (see the design spec). */
export const PASSIVE_STATS = { dmg: 2.276, ms: 0.185, cap: 0.082, taken: -2.424 };
/** Does the plan match the head coach's favourite? Fit gives a team damage bonus scaled by the coach's rating. */
export function coachFit(t, plan = t.plan) {
  const head = headOf(t);
  if (!head) return { fit: false, want: null, dmg: 0 };
  const fit = planKeyOf(plan) === head.style.plan;
  return { fit, want: head.style.plan, dmg: fit ? +(FIT_DMG * styleScale(head.rating)).toFixed(4) : 0 };
}
/** Always-on match cards (upfront team stats for the whole game; never loaded, rested, revealed or fired as events). */
export function passiveCards(t, plan = t.plan) {
  const mk = (id, stats) => {
    const upfront = Object.entries(stats).filter(([, v]) => v).map(([stat, v]) => ({ stat, v, target: 'team' }));
    return upfront.length ? [{ id, owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront, passive: true, rarity: 'common', pid: null }] : [];
  };
  return [...mk('passive:fit', { dmg: coachFit(t, plan).dmg }), ...mk('passive:training', sharpness(t))];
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
// Strategy coach hint: the best aiChoice with probability styleScale(rating), else the second best (best treated as banned).
// rating undefined (no strategy coach) -> null. seed makes the roll stable across re-renders.
export function strategyHint(d, side, mine, theirs, prefs, rating, seed = d.i) {
  if (rating == null) return null;
  prefs = hintPrefs(prefs, rating);
  const steady = () => 0.5, best = aiChoice(d, side, mine, theirs, steady, prefs);
  const roll = (Math.imul(seed + 1, 2654435761) >>> 0) / 2 ** 32;
  if (roll < styleScale(rating)) return best;
  return aiChoice({ ...d, bans: [[...d.bans[0], best.id], d.bans[1]] }, side, mine, theirs, steady, prefs);
}

// Draft preferences of a club: the current patch's meta plus the club's coach-driven weights.
export const draftPrefs = (W, t) => ({ meta: W.patch?.meta ?? {}, w: draftWeights(t) });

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
/** The four staff roles with the numbers each one's rating produces. */
export function staffLines(W, t) {
  const m = moraleRules(t);
  return Object.entries(STAFF_ROLES).map(([k, role]) => {
    const c = t.staff?.[k];
    if (!c) return { role, name: null, text: k === 'development' ? `No development coach: growth ${bonusPct(devFactor(undefined) - 1)}` : `No ${role.toLowerCase()}` };
    const pf = bonusPct(FIT_DMG * styleScale(c.rating));
    let text;
    if (k === 'head') {
      const eff = { motivator: `morale loss after defeats ${bonusPct(m.loss - 1)}, bounce back +${+m.drift.toFixed(1)} morale a week`, disciplinarian: `morale swings ${bonusPct(m.win - 1)}, demand talks +${+m.demand.toFixed(1)}`, players: `morale swings ${bonusPct(m.win - 1)}, morale kept in ${m.lo}–${m.hi}, promises hold ${m.grace} week longer` }[c.style.mental];
      text = `${styleLine(c.style)}: ${eff}, fit ${pf} damage with ${PLAN_PRESETS[c.style.plan].name}`;
    } else if (k === 'strategy') text = `draft noise ${bonusPct(strategyNoise(c.rating) - 1)}, pick hints (best pick ${Math.round(styleScale(c.rating) * 100)}% of the time)`;
    else if (k === 'development') text = `growth ${bonusPct(devFactor(c.rating) - 1)}`;
    else text = `scouting ${scoutDays(t)} days${c.rating >= 12 ? ', report shows card style' : ''}`;
    return { role, name: c.name, rating: c.rating, text };
  });
}

// ---------------- AI coach market ----------------
const dayKey = W => W.year * 400 + W.day, SACK_GRACE = 182, SACK_STREAK = 6;
/** AI clubs only. reason 'streak': 6 straight league series losses; 'table': top-tier club finished in the bottom two. Skipped within 26 weeks of a hire; at most one sacking per club per season. */
export function sackCheck(W, t, reason) {
  if (t.id === W.userTeamId || !headOf(t)) return;
  if (t.lastSackYear === W.year) return;
  if (t.coachSince != null && dayKey(W) - t.coachSince < SACK_GRACE) return; // missing coachSince: hired long ago
  if (reason === 'streak' ? (t.seriesLossStreak ?? 0) >= SACK_STREAK : reason === 'table' && t.tier === 0) replaceCoach(W, t, reason);
}
/** Replace an AI club's head coach with a fresh hire (never drawn from the user's staff pool); the plan follows the new style. */
export function replaceCoach(W, t, reason = 'streak') {
  const old = t.staff.head, neu = makeStaff(W, t.rep);
  t.staff.head = neu; t.plan = clonePlan(PLAN_PRESETS[neu.style.plan]); t.seriesLossStreak = 0; t.coachSince = dayKey(W); t.lastSackYear = W.year;
  newsCoach(W, t, old, neu, reason);
}
