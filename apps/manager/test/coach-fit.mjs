// Coach-identity measurements on the full engine (FIT_DMG, sharpness, PASSIVE_STATS, plans, draft styles). Not a test.
//   tsx test/coach-fit.mjs probe card <label> '<stats json>' <n> <offset>   -> passive team card on one side
//   tsx test/coach-fit.mjs probe plan <key> <fit 0|1> <n> <offset>          -> plan <key> vs standard (fit: both sides get a rating-14 fit card)
//   tsx test/coach-fit.mjs probe draft <style> <n> <offset>                 -> style vs neutral weights via autoDraft
//   tsx test/coach-fit.mjs table < lines                                    -> win gain +- 95% CI per label, slopes, derived fit/sharpness
// Even teams (fit.mjs) on a random balance patch. Every seed is played twice with sides swapped, so one probe of n seeds is 2n games.
// Line: { kind, label, amp, seeds: [value per seed = mean over both sides of "special side won"] }.
import { createInterface } from 'node:readline';
import { roster, team, randomPatch } from './fit.mjs';
import { autoDraft } from '../js/draft.js';
import { runFull, rngFrom } from '../js/engine.ts';
import { PLAN_PRESETS, clonePlan } from '../js/data.js';
import { metaValue } from '../js/meta.js';
import { draftPrefs, SHARP, FIT_DMG, styleScale } from '../js/coach.js';

const card = stats => [{ id: 'passive:probe', owner: 'mid', trigger: { on: 'time', t: 1e9 }, effects: [], upfront: Object.entries(stats).map(([stat, v]) => ({ stat, v, target: 'team' })), passive: true, rarity: 'common', pid: null }];
const head = (rating, style) => ({ staff: { head: { rating, style: { draft: style, plan: 'standard' } }, strategy: { rating: 10 } } });

if (process.argv[2] === 'probe') {
  const [kind, label] = process.argv.slice(3, 5), rest = process.argv.slice(5);
  const [n, off] = rest.slice(-2).map(Number), out = { kind, label, seeds: [] };
  const stats = kind === 'card' ? JSON.parse(rest[0]) : null, fit = kind === 'plan' ? +rest[0] : 0;
  if (kind === 'card') out.amp = Object.values(stats)[0];
  for (let j = off; j < off + n; j++) {
    const patch = randomPatch(rngFrom(9e6 + j)), W = { patch: { meta: Object.fromEntries(Object.entries(patch).map(([c, m]) => [c, metaValue(m)])) } };
    const r = rngFrom(j), A = roster('A', 60, r), B = roster('B', 60, r);
    let v = 0;
    for (const side of [0, 1]) { // side = which team is "special"
      let d;
      if (kind === 'draft') {
        const sp = draftPrefs(W, head(14, label)), ne = draftPrefs(W, { staff: { strategy: { rating: 10 } } });
        d = autoDraft(A, B, rngFrom(5e6 + j), { prefs: side ? [ne, sp] : [sp, ne] });
      } else d = autoDraft(A, B, rngFrom(5e6 + j));
      const a = team('A', A, d.picks[0]), b = team('B', B, d.picks[1]), sp = side ? b : a, ot = side ? a : b;
      if (kind === 'card') sp.cards = card(stats);
      if (kind === 'plan') {
        sp.plan = clonePlan(PLAN_PRESETS[label]); ot.plan = clonePlan(PLAN_PRESETS.standard);
        if (fit) for (const t of [a, b]) t.cards = card({ dmg: +(FIT_DMG * styleScale(14)).toFixed(4) });
      }
      v += runFull(a, b, j + 1, { patch }).winner === side ? 1 : 0;
    }
    out.seeds.push(v / 2);
  }
  console.log(JSON.stringify(out));
} else if (process.argv[2] === 'table') {
  const runs = {};
  for await (const l of createInterface({ input: process.stdin })) if (l.trim()) { const x = JSON.parse(l), k = `${x.kind} ${x.label}`; (runs[k] ??= { amp: x.amp, s: [] }).s.push(...x.seeds); }
  const stat = s => { const n = s.length, m = s.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / n / n); return { n: n * 2, m, ci: 1.96 * sd }; };
  const slope = {};
  for (const [k, x] of Object.entries(runs)) {
    const { n, m, ci } = stat(x.s), g = (m - 0.5) * 100;
    console.log(`${k.padEnd(28)} games ${String(n).padStart(5)}  win ${(m * 100).toFixed(1)}%  gain ${g.toFixed(1).padStart(5)} +- ${(ci * 100).toFixed(1)}${x.amp ? `  amp ${x.amp}  slope ${((m - 0.5) / x.amp).toFixed(3)} per 1.0` : ''}`);
    const st = k.match(/^card slope-(\w+)$/); if (st) slope[st[1]] = (m - 0.5) / x.amp;
  }
  if (Object.keys(slope).length === 4) {
    console.log('PASSIVE_STATS', JSON.stringify(Object.fromEntries(Object.entries(slope).map(([s, v]) => [s, +v.toFixed(3)]))));
    const gain = stats => Object.entries(stats).reduce((a, [s, v]) => a + slope[s] * v, 0) * 100;
    for (const r of [6, 14, 20]) console.log(`fit rating ${r}: dmg ${(FIT_DMG * styleScale(r)).toFixed(4)} -> ${gain({ dmg: FIT_DMG * styleScale(r) }).toFixed(2)} points`);
    const cap = {}; for (const [s, v] of Object.values(SHARP)) cap[s] = (cap[s] ?? 0) + 3 * v;
    for (const s of Object.keys(cap)) console.log(`sharp cap ${s} ${cap[s].toFixed(3)} -> ${gain({ [s]: cap[s] }).toFixed(2)} points`);
    const best = { dmg: 0, ms: 0, cap: 0, taken: 0 }, n = {}; let left = 10;
    const order = Object.entries(SHARP).sort((p, q) => Math.abs(q[1][1] * slope[q[1][0]]) - Math.abs(p[1][1] * slope[p[1][0]]));
    for (const [d, [s, v]] of order) for (let i = 0; i < 3 && left > 0; i++, left--) { best[s] += v; n[d] = (n[d] ?? 0) + 1; }
    console.log(`best week ${JSON.stringify(n)} stats ${JSON.stringify(best)} -> ${gain(best).toFixed(2)} points (linear)`);
  }
}
