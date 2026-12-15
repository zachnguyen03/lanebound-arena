// AI draft measurement on the full engine. Not a test.
//   tsx test/draft-measure.mjs '<DRAFT_CFG override JSON>' <n seeds> [warmup.json] [ctrl]
// Warm-up: 300 neutral auto-drafted games on one random patch -> synthetic W.games (cached in warmup.json if given).
// Strong (drafting 20, strategy 20) vs weak (4, 4) at equal rating-60 rosters; every seed is played twice, sides swapped.
// ctrl: both teams strong (win should be ~50%).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { roster, team, randomPatch } from './fit.mjs';
import { autoDraft } from '../js/draft.js';
import { runFull, rngFrom } from '../js/engine.ts';
import { draftPrefs } from '../js/coach.js';
import { DRAFT_CFG } from '../js/draftmeta.js';
import { CHAMPS, CHAMP_IDS, ROLES } from '../js/data.js';

Object.assign(DRAFT_CFG, JSON.parse(process.argv[2] || '{}'));
const n = +(process.argv[3] ?? 150), file = process.argv[4], ctrl = process.argv[5] === 'ctrl';
const staff = r => ({ staff: { head: { rating: r, style: { draft: 'comfort', plan: 'standard' } }, strategy: { rating: r } } });
const STRONG = { id: 'S', ...staff(20) }, WEAK = { id: 'W', ...staff(4) };

let hist = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
if (!hist) {
  const patch = randomPatch(rngFrom(777));
  const games = [];
  for (let j = 0; j < 300; j++) {
    const r = rngFrom(j), A = roster('A', 60, r), B = roster('B', 60, r), d = autoDraft(A, B, rngFrom(1e6 + j));
    const w = runFull(team('A', A, d.picks[0]), team('B', B, d.picks[1]), j + 1, { patch }).winner;
    games.push({ pt: 'p1', comp: 'c', picks: d.picks, bans: d.bans, blue: 'A', red: 'B', winner: w ? 'B' : 'A' });
  }
  hist = { patch, games };
  if (file) writeFileSync(file, JSON.stringify(hist));
}
const { patch, games } = hist;
const W = { patch: { id: 'p1', mods: patch, meta: {} }, comps: { c: { tier: 0 } }, games };

const comp = picks => {
  const cl = picks.map(id => CHAMPS[id].cls), cnt = c => cl.filter(x => x === c).length;
  const dmg = new Set(cl.map(c => c === 'Mage' ? 'magic' : c === 'Tank' || c === 'Enchanter' ? null : 'phys').filter(Boolean));
  return { dupMarks: cnt('Marksman') > 1, noFront: !cnt('Tank') && !cnt('Fighter'), oneDmg: dmg.size < 2 };
};
const sp = Array(2).fill(0), tot = { s: 0, dupMarks: 0, noFront: 0, oneDmg: 0, any: 0, w: { dupMarks: 0, noFront: 0, oneDmg: 0, any: 0 } };
const champs = ROLES.map(() => new Set());
const seeds = [], pS = draftPrefs(W, STRONG), pW = draftPrefs(W, ctrl ? STRONG : WEAK);
const tally = (o, c) => { for (const k of ['dupMarks', 'noFront', 'oneDmg']) o[k] += c[k]; o.any += c.dupMarks || c.noFront || c.oneDmg ? 1 : 0; };
for (let j = 0; j < n; j++) {
  const r = rngFrom(j + 5e5), A = roster('A', 60, r), B = roster('B', 60, r);
  let v = 0;
  for (const side of [0, 1]) { // side = which team is strong
    const d = autoDraft(A, B, rngFrom(5e6 + j), { prefs: side ? [pW, pS] : [pS, pW] });
    const a = team('A', A, d.picks[0]), b = team('B', B, d.picks[1]);
    v += runFull(a, b, j + 1, { patch }).winner === side ? 1 : 0;
    tot.s++; tally(tot, comp(d.picks[side])); tally(tot.w, comp(d.picks[1 - side]));
    d.picks[side].forEach((id, i) => champs[i].add(id));
  }
  seeds.push(v / 2);
}
const m = seeds.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(seeds.reduce((x, y) => x + (y - m) ** 2, 0) / n / n), pc = x => (x * 100).toFixed(1);
const share = o => `dupMarksman ${pc(o.dupMarks / tot.s)}%  noFrontline ${pc(o.noFront / tot.s)}%  oneDamage ${pc(o.oneDmg / tot.s)}%  any ${pc(o.any / tot.s)}%`;
console.log(`cfg ${process.argv[2] || '{}'}${ctrl ? ' CONTROL' : ''}  seeds ${n} (games ${2 * n})  strong win ${pc(m)}% +- ${pc(1.96 * sd)}`);
console.log(`  strong comps: ${share(tot)}`);
console.log(`  weak comps:   ${share(tot.w)}`);
console.log(`  distinct champs per slot (strong, ${tot.s} drafts, of ${CHAMP_IDS.length}; off-role picks count): ${ROLES.map((ro, i) => `${ro} ${champs[i].size}`).join('  ')}`);
