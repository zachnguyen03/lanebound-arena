// 2,000-match parallel full-sim benchmark for all 51 tuned Tactic Cards.
// Usage:
//   npx tsx apps/manager/scripts/sim-cards-2000.mjs [totalMatches=2000] [workers=cpuCount]
//   npx tsx apps/manager/scripts/sim-cards-2000.mjs worker <start> <count>
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { game } from '../test/fit.mjs';
import { runFull } from '../js/engine.ts';
import { CARDS, CARD_IDS, cardSpec, cardRoleLocks } from '../js/cards.js';

const SLOT = { Top: 0, Jungle: 1, Mid: 2, Carry: 3, Support: 4 };

function pickSlot(id, seed) {
  const locks = cardRoleLocks(id);
  if (locks && locks.length) return SLOT[locks[seed % locks.length]];
  if (CARDS[id].signature) return 3;
  return seed % 5;
}

function buildLoadout(team, matchIdx, side) {
  // Deterministic stratified rotation across all 51 cards so every card gets ~equal samples (~235 loads in 2000 games).
  const out = [];
  const used = new Set();
  for (let k = 0; k < 3; k++) {
    let idx = (matchIdx * 6 + side * 3 + k) % CARD_IDS.length;
    while (used.has(CARD_IDS[idx])) idx = (idx + 1) % CARD_IDS.length;
    const id = CARD_IDS[idx];
    used.add(id);
    const slot = pickSlot(id, matchIdx + side * 7 + k * 13);
    const rarity = CARDS[id].signature ? 'signature' : 'common';
    out.push(cardSpec({ id, rarity, slot, pid: team.lineup[slot].id, champ: team.lineup[slot].champ }));
  }
  return out;
}

if (process.argv[2] === 'worker') {
  const start = Number(process.argv[3]);
  const count = Number(process.argv[4]);
  const stats = {};
  for (const id of CARD_IDS) {
    stats[id] = { loads: 0, fires: 0, fails: 0, winsLoaded: 0, winsFired: 0, winsUnfired: 0, scoreDiffFired: 0 };
  }
  let durSum = 0, killsSum = 0, totalFires = 0, gamesWithFire = 0;

  for (let i = start; i < start + count; i++) {
    const [a, b] = game(0, i);
    a.cards = buildLoadout(a, i, 0);
    b.cards = buildLoadout(b, i, 1);
    const sum = runFull(a, b, i + 1);
    durSum += sum.duration;
    killsSum += sum.kills[0] + sum.kills[1];

    const firedSet = new Set();
    const failSet = new Set();
    for (const e of sum.events) {
      if (e.type === 'card') firedSet.add(`${e.side}:${e.id}`);
      if (e.type === 'card_fail') failSet.add(`${e.side}:${e.id}`);
    }
    if (firedSet.size > 0) gamesWithFire++;
    totalFires += firedSet.size;

    for (const [side, team] of [[0, a], [1, b]]) {
      const won = sum.winner === side ? 1 : 0;
      const diff = sum.score[side] - sum.score[1 - side];
      for (const c of team.cards) {
        const st = stats[c.id];
        if (!st) continue;
        st.loads++;
        st.winsLoaded += won;
        const fired = firedSet.has(`${side}:${c.id}`);
        const failed = failSet.has(`${side}:${c.id}`);
        if (failed) st.fails++;
        if (fired) {
          st.fires++;
          st.winsFired += won;
          st.scoreDiffFired += diff;
        } else {
          st.winsUnfired += won;
        }
      }
    }
  }
  process.stdout.write(JSON.stringify({ count, durSum, killsSum, totalFires, gamesWithFire, stats }) + '\n');
} else {
  const total = Number(process.argv[2] ?? 2000);
  const workers = Math.min(Number(process.argv[3] ?? Math.max(2, os.cpus().length - 1)), 12);
  const t0 = Date.now();
  const chunk = Math.ceil(total / workers);
  const script = process.argv[1];

  const runWorker = (start, count) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [process.argv[0].endsWith('node.exe') ? '--import' : '', 'tsx', script, 'worker', String(start), String(count)].filter(Boolean), {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => {
      if (code !== 0) return reject(new Error(`worker ${start} exited ${code}: ${err}`));
      resolve(JSON.parse(out.trim().split('\n').at(-1)));
    });
  });

  // Spawn via the local tsx CLI (npx fails under Windows execution policy)
  const runTsxWorker = (start, count) => new Promise((resolve, reject) => {
    const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../node_modules/tsx/dist/cli.mjs');
    const p = spawn(process.execPath, [cli, script, 'worker', String(start), String(count)], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => {
      if (code !== 0) return reject(new Error(`worker ${start} exited ${code}: ${err}`));
      const lines = out.trim().split('\n').filter(l => l.startsWith('{'));
      resolve(JSON.parse(lines.at(-1)));
    });
  });

  const jobs = [];
  for (let w = 0; w < workers; w++) {
    const start = w * chunk;
    const count = Math.min(chunk, total - start);
    if (count > 0) jobs.push(runTsxWorker(start, count));
  }

  const parts = await Promise.all(jobs);
  const merged = {};
  for (const id of CARD_IDS) {
    merged[id] = { loads: 0, fires: 0, fails: 0, winsLoaded: 0, winsFired: 0, winsUnfired: 0, scoreDiffFired: 0 };
  }
  let count = 0, durSum = 0, killsSum = 0, totalFires = 0, gamesWithFire = 0;
  for (const p of parts) {
    count += p.count; durSum += p.durSum; killsSum += p.killsSum;
    totalFires += p.totalFires; gamesWithFire += p.gamesWithFire;
    for (const id of CARD_IDS) {
      const m = merged[id], s = p.stats[id];
      for (const k of Object.keys(m)) m[k] += s[k];
    }
  }

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`SIM_SUMMARY ${count} matches in ${elapsed}s (${workers} workers)`);
  console.log(`Avg duration: ${(durSum / count).toFixed(1)}s | Avg kills: ${(killsSum / count).toFixed(1)} | Fires/game: ${(totalFires / count).toFixed(2)} | Games w/ fire: ${((gamesWithFire / count) * 100).toFixed(1)}%`);

  const catOf = id => {
    const d = CARDS[id];
    if (d.signature) return 'Signature';
    if (d.gamble) return 'Gamble';
    if (['executioner', 'bloodthirst', 'momentum', 'unshakeable', 'giant-slayer'].includes(id)) return 'Personal';
    if (d.role) return 'Role';
    const w2 = new Set(['cold-water', 'dig-in', 'late-bloom', 'clean-sheet', 'pit-sitter', 'bell-lap', 'first-in', 'blow-for-blow', 'shell-cracker', 'under-the-arc', 'flip-the-pit', 'old-grudge', 'bodyguards-oath', 'not-a-scratch', 'tempo', 'mixed-company', 'backs-to-the-wall', 'highest-rung']);
    return w2.has(id) ? 'Wave-2' : 'Trait/Attr';
  };

  console.log('\nCARD                 CAT        LOADS  FIRE%  FAIL%  WR_LOAD  WR_FIRE  WR_NO   DIFF_F');
  for (const id of CARD_IDS) {
    const s = merged[id];
    const fireP = s.loads ? (s.fires / s.loads) * 100 : 0;
    const failP = s.loads ? (s.fails / s.loads) * 100 : 0;
    const wrLoad = s.loads ? (s.winsLoaded / s.loads) * 100 : 0;
    const wrFire = s.fires ? (s.winsFired / s.fires) * 100 : NaN;
    const unfired = s.loads - s.fires;
    const wrNo = unfired ? (s.winsUnfired / unfired) * 100 : NaN;
    const diffF = s.fires ? s.scoreDiffFired / s.fires : NaN;
    const f = v => (Number.isNaN(v) ? '   - ' : `${v.toFixed(1).padStart(5)}`);
    console.log(`${id.padEnd(20)} ${catOf(id).padEnd(10)} ${String(s.loads).padStart(5)}  ${fireP.toFixed(1).padStart(5)}% ${failP.toFixed(1).padStart(5)}%   ${wrLoad.toFixed(1).padStart(5)}%  ${f(wrFire)}% ${f(wrNo)}%  ${Number.isNaN(diffF) ? '   -' : (diffF >= 0 ? '+' : '') + diffF.toFixed(1).padStart(4)}`);
  }
}
