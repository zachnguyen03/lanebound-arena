// Rating calibration corpus for the role/class-relative rating system. Not a test (not *.test.mjs).
//   npx tsx apps/manager/test/rating-fit.mjs all [games per gap = 150]
//     plays full-engine career-config games at gaps 0/4/8/16 across all 4 doctrines with autoDraft,
//     then prints paste-ready CLASS_MEANS and CLASS_RATING_PROFILES blocks plus per-class calibration checks (mean ~6, sd ~1).
//   npx tsx apps/manager/test/rating-fit.mjs fast [games per gap = 150]
//     samples the fast engine against the current engine profiles and prints the FAST_RATING_OUTPUT
//     block (paste into js/fastsim-core.js) plus class balance checks.
//   npx tsx apps/manager/test/rating-fit.mjs collect <gap> <n> <offset>   -> one JSON line of raw player samples
//   npx tsx apps/manager/test/rating-fit.mjs summarize <samples.json>     -> recompute the constants without re-simulating
// The constants printed by `all` are deterministic for the fixed gap/seed corpus. Re-run after sim/balance
// changes, paste them into js/engine-math.ts, then run `fast` and paste FAST_RATING_OUTPUT into js/fastsim-core.js.
import { execFile } from 'node:child_process';
import { cpus, tmpdir } from 'node:os';
import { writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { game } from './fit.mjs';
import { runFull, CLASS_RATING_PROFILES, RATING_CENTER } from '../js/engine.ts';
import { RATING_Z_CLAMP, RATING_UPSIDE_START, RATING_UPSIDE_CURVE } from '../../../packages/match-contract/src/rating.ts';
import { fastMatch } from '../js/fastsim.js';
import { CHAMPS } from '../js/data.js';

export const CALIBRATION_GAPS = [0, 4, 8, 16];
export const CALIBRATION_DOCTRINES = ['hold_the_pit', 'hunt', 'starve', 'siege'];
/** Healing is a facet only when the class baseline averages at least this much heal per minute. */
export const HEAL_ACTIVE_MIN_PER_MIN = 100;

/** Role/class-appropriate facet weights and kill/assist emphasis. */
export const PROFILE_TUNING = {
  Carry: { weights: { combat: 1.2, kda: 1.35, survival: 0.75, damage_share: 1.3, objective: 0.4 }, kill_weight: 1.4, assist_weight: 0.6 },
  'Carry/Marksman': { weights: { combat: 1.2, kda: 1.35, survival: 0.75, damage_share: 1.3, objective: 0.4 }, kill_weight: 1.4, assist_weight: 0.6 },
  Mid: { weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.25, objective: 0.5 }, kill_weight: 1.4, assist_weight: 0.6 },
  'Mid/Mage': { weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.25, objective: 0.5 }, kill_weight: 1.4, assist_weight: 0.6 },
  'Mid/Assassin': { weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.2, objective: 0.55 }, kill_weight: 1.4, assist_weight: 0.6 },
  'Jungle/Assassin': { weights: { combat: 1.15, kda: 1.35, survival: 0.75, damage_share: 1.2, objective: 0.55 }, kill_weight: 1.4, assist_weight: 0.6 },
  'Jungle/Mage': { weights: { combat: 1.1, kda: 1.2, survival: 0.85, damage_share: 1.15, objective: 0.7 }, kill_weight: 1.25, assist_weight: 0.75 },
  'Support/Enchanter': { weights: { combat: 1.0, kda: 1.0, survival: 0.85, damage_share: 0.6, objective: 0.9, healing: 1.35 } },
  'Support/Tank': { weights: { combat: 1.0, kda: 0.9, survival: 1.05, damage_share: 0.65, objective: 1.2 } },
  'Top/Tank': { weights: { combat: 1.0, kda: 0.9, survival: 1.05, damage_share: 0.75, objective: 1.1 } },
  'Jungle/Tank': { weights: { combat: 1.0, kda: 0.9, survival: 1.05, damage_share: 0.75, objective: 1.1, healing: 0.8 } },
};
/** Target single-game rating SD (slightly wider than 1.0 so dominant 15+ kill carry games reach 9.4–10.0). */
export const TARGET_RATING_SD = 1.1;

function assignDoctrines(a, b, idx) {
  const n = CALIBRATION_DOCTRINES.length;
  a.plan = { doctrine: CALIBRATION_DOCTRINES[idx % n] };
  b.plan = { doctrine: CALIBRATION_DOCTRINES[(idx + 1 + Math.floor(idx / n)) % n] };
}

function weightedMeanZ(facets, scores, weights) {
  let zSum = 0;
  let wSum = 0;
  for (const [f, fp] of Object.entries(facets)) {
    const w = weights?.[f] ?? 1;
    if (!(w > 0)) continue;
    const z = Math.max(-RATING_Z_CLAMP, Math.min(RATING_Z_CLAMP, (scores[f] - fp.center) / Math.max(1e-6, fp.spread)));
    zSum += w * z;
    wSum += w;
  }
  return wSum > 0 ? zSum / wSum : 0;
}

if (process.argv[2] === 'collect') {
  const [gap, n, off] = process.argv.slice(3, 6).map(Number);
  const out = [];
  for (let i = off; i < off + n; i++) {
    const [a, b] = game(gap, i);
    assignDoctrines(a, b, i);
    const s = runFull(a, b, i + 1);
    const mins = Math.max(1, s.duration / 60);
    for (const side of [0, 1]) {
      const team = s.players.filter(p => p.side === side);
      const teamDmg = team.reduce((t, p) => t + p.dmg, 0);
      const teamTaken = team.reduce((t, p) => t + p.taken, 0);
      const teamKills = team.reduce((t, p) => t + p.k, 0);
      for (const p of team) {
        out.push({
          gap, role: p.role, cls: CHAMPS[p.champ]?.cls ?? '?',
          k: p.k, d: p.d, a: p.a, dmg: p.dmg, taken: p.taken ?? 0, heal: p.heal, obj: p.obj, anc: p.anc ?? 0,
          mins, teamDmg: Math.max(1, teamDmg), teamTaken: Math.max(1, teamTaken), teamKills: Math.max(1, teamKills),
          won: p.side === s.winner ? 1 : 0, mvp: p.pid === s.mvp ? 1 : 0,
        });
      }
    }
  }
  console.log(JSON.stringify(out));
} else if (process.argv[2] === 'summarize') {
  summarize(readFileSync(process.argv[3], 'utf8'));
} else if (process.argv[2] === 'fast') {
  fastCalibrate(+(process.argv[3] ?? 150));
} else if (process.argv[2] === 'all') {
  const n = +(process.argv[3] ?? 150), jobs = [], chunk = 25, self = path.resolve(process.argv[1]);
  for (const gap of CALIBRATION_GAPS) for (let off = 0; off < n; off += chunk) jobs.push([String(gap), String(Math.min(chunk, n - off)), String(off)]);
  const chunks = [];
  const worker = async () => {
    for (let j; (j = jobs.shift());) {
      chunks.push(await new Promise((ok, fail) => execFile('npx', ['tsx', self, 'collect', ...j], { maxBuffer: 1 << 28 }, (e, out) => (e ? fail(e) : ok(JSON.parse(out))))));
    }
  };
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(16, Math.max(1, cpus().length - 2)) }, worker));
  const samples = chunks.flat();
  const file = path.join(tmpdir(), `lanebound-rating-samples-${process.pid}.json`);
  writeFileSync(file, JSON.stringify(samples));
  console.error(`collected ${samples.length} player samples from ${samples.length / 10} games in ${((Date.now() - t0) / 1000).toFixed(1)}s (${file})`);
  summarize(JSON.stringify(samples));
}

function fastCalibrate(n) {
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const logit = p => { const q = clamp(p, 0.005, 0.995); return Math.log(q / (1 - q)); };
  const by = new Map();
  for (const gap of CALIBRATION_GAPS) for (let i = 0; i < n; i++) {
    const [a, b] = game(gap, i);
    assignDoctrines(a, b, i);
    const s = fastMatch(a, b, i + 1), mins = Math.max(1, s.duration / 60);
    for (const side of [0, 1]) {
      const team = s.players.filter(p => p.side === side);
      const teamDmg = team.reduce((t, p) => t + p.dmg, 0) || 1;
      for (const p of team) {
        const cls = CHAMPS[p.champ]?.cls;
        const keys = cls ? [`${p.role}/${cls}`, p.role] : [p.role];
        for (const key of keys) {
          const prof = CLASS_RATING_PROFILES[key];
          if (!prof) continue;
          const kw = prof.kill_weight ?? 1;
          const aw = prof.assist_weight ?? 1;
          const scores = {
            combat: Math.log1p((kw * p.k + aw * p.a) / mins),
            kda: Math.log1p((kw * p.k + aw * p.a) / (Math.max(0, p.d) + 0.25 * mins)),
            survival: -Math.log1p(p.d / mins),
            damage_share: logit(p.dmg / teamDmg),
            objective: Math.log1p(p.obj / mins),
            healing: Math.log1p(p.heal / mins),
          };
          const mz = weightedMeanZ(prof.facets, scores, prof.weights);
          if (!by.has(key)) by.set(key, []);
          by.get(key).push(mz);
        }
      }
    }
  }
  console.log(`// fast-engine output calibration: ${n * CALIBRATION_GAPS.length} games across gaps ${CALIBRATION_GAPS.join('/')} and doctrines ${CALIBRATION_DOCTRINES.join('/')}`);
  console.log('const FAST_RATING_OUTPUT = {');
  for (const [key, arr] of [...by.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (arr.length < 100) continue;
    const output_scale = TARGET_RATING_SD / (sd(arr) || 1);
    const linearOffset = -output_scale * mean(arr);
    const curved = arr.map(z => {
      const c = output_scale * z + linearOffset;
      const ex = Math.max(0, c - RATING_UPSIDE_START);
      return c + RATING_UPSIDE_CURVE * ex * ex;
    });
    const offset = linearOffset - mean(curved);
    const scaleR = +output_scale.toFixed(3), offsetR = +offset.toFixed(3);
    const vals = arr.map(z => {
      const c = output_scale * z + offsetR;
      const ex = Math.max(0, c - RATING_UPSIDE_START);
      return clamp(RATING_CENTER + c + RATING_UPSIDE_CURVE * ex * ex, 1, 10);
    });
    console.log(`  ${/^[A-Za-z]+$/.test(key) ? key : `"${key}"`}: { output_scale: ${scaleR}, offset: ${offsetR} }, // n=${arr.length} mean=${mean(vals).toFixed(2)} sd=${sd(vals).toFixed(2)}`);
  }
  console.log('};');
}

function summarize(text) {
  const samples = JSON.parse(text);
  const mean = a => a.reduce((n, v) => n + v, 0) / a.length;
  const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const logit = p => { const q = clamp(p, 0.005, 0.995); return Math.log(q / (1 - q)); };
  const r = (v, d = 3) => +v.toFixed(d);

  const buildProfile = (key, arr) => {
    const tuning = PROFILE_TUNING[key] ?? {};
    const kw = tuning.kill_weight ?? 1;
    const aw = tuning.assist_weight ?? 1;
    const mins = arr.map(s => s.mins);
    const raw = {
      combat: arr.map((s, i) => (kw * s.k + aw * s.a) / mins[i]),
      kda: arr.map((s, i) => (kw * s.k + aw * s.a) / (Math.max(0, s.d) + 0.25 * mins[i])),
      deaths: arr.map((s, i) => s.d / mins[i]),
      share: arr.map(s => s.dmg / s.teamDmg),
      obj: arr.map((s, i) => s.obj / mins[i]),
      heal: arr.map((s, i) => s.heal / mins[i]),
    };
    const scores = {
      combat: raw.combat.map(v => Math.log1p(v)),
      kda: raw.kda.map(v => Math.log1p(v)),
      survival: raw.deaths.map(v => -Math.log1p(v)),
      damage_share: raw.share.map(logit),
      objective: raw.obj.map(v => Math.log1p(v)),
    };
    const activeHeal = mean(raw.heal) >= HEAL_ACTIVE_MIN_PER_MIN;
    if (activeHeal) scores.healing = raw.heal.map(v => Math.log1p(v));
    const facets = {};
    for (const [f, vals] of Object.entries(scores)) {
      facets[f] = { center: r(mean(vals), 4), spread: r(sd(vals) || 1, 4) };
    }
    const activeWeights = tuning.weights
      ? Object.fromEntries(Object.entries(tuning.weights).filter(([f]) => f in facets))
      : undefined;
    const meanZ = arr.map((_, i) => weightedMeanZ(facets, {
      combat: scores.combat[i],
      kda: scores.kda[i],
      survival: scores.survival[i],
      damage_share: scores.damage_share[i],
      objective: scores.objective[i],
      ...(activeHeal ? { healing: scores.healing[i] } : {}),
    }, activeWeights));
    const output_scale = TARGET_RATING_SD / (sd(meanZ) || 1);
    const offset = -output_scale * mean(meanZ);
    return {
      facets,
      output_scale: r(output_scale, 3),
      offset: r(offset, 3),
      ...(activeWeights ? { weights: activeWeights } : {}),
      ...(tuning.kill_weight ? { kill_weight: tuning.kill_weight, assist_weight: tuning.assist_weight } : {}),
      activeHeal,
      raw,
    };
  };

  const profileLine = (key, p) => {
    const f = Object.entries(p.facets).map(([name, x]) => `${name}: { center: ${x.center}, spread: ${x.spread} }`).join(', ');
    const w = p.weights ? `, weights: { ${Object.entries(p.weights).map(([k, v]) => `${k}: ${v}`).join(', ')} }` : '';
    const kw = p.kill_weight ? `, kill_weight: ${p.kill_weight}, assist_weight: ${p.assist_weight}` : '';
    return `  "${key}": { facets: { ${f} }, output_scale: ${p.output_scale}, offset: ${p.offset}${w}${kw} },`;
  };
  const classMeanLine = (key, arr, p) => {
    const avg = fn => mean(arr.map((s, i) => fn(s) / Math.max(1, s.mins)));
    const share = mean(arr.map(s => s.dmg / s.teamDmg));
    const tshare = mean(arr.map(s => s.taken / s.teamTaken));
    const kp = mean(arr.map(s => (s.k + s.a) / s.teamKills));
    return `  "${key}": { k: ${r(avg(s => s.k))}, d: ${r(avg(s => s.d))}, a: ${r(avg(s => s.a))}, dmg: ${r(avg(s => s.dmg), 1)}, taken: ${r(avg(s => s.taken), 1)}, heal: ${r(avg(s => s.heal), 1)}, obj: ${r(avg(s => s.obj), 1)}, anc: ${r(avg(s => s.anc), 2)}, sd: 0.0, share: ${r(share)}, tshare: ${r(tshare)}, kp: ${r(kp)}, scale: ${p.output_scale} },`;
  };

  const byClass = new Map(), byRole = new Map();
  for (const s of samples) {
    if (!s.cls || s.cls === '?') continue;
    const ck = `${s.role}/${s.cls}`;
    if (!byClass.has(ck)) byClass.set(ck, []);
    byClass.get(ck).push(s);
    if (!byRole.has(s.role)) byRole.set(s.role, []);
    byRole.get(s.role).push(s);
  }
  const classes = [...byClass.entries()].filter(([, arr]) => arr.length >= 100).sort(([a], [b]) => a.localeCompare(b));
  const roles = [...byRole.entries()].filter(([, arr]) => arr.length >= 100).sort(([a], [b]) => a.localeCompare(b));

  console.log(`// calibration corpus: ${samples.length} player samples (${samples.length / 10} games), doctrines=${CALIBRATION_DOCTRINES.join('/')}, heal active >= ${HEAL_ACTIVE_MIN_PER_MIN}/min`);
  console.log('// ---- CLASS_RATING_PROFILES (js/engine-math.ts) ----');
  console.log('export const CLASS_RATING_PROFILES: Record<string, RatingProfile> = {');
  for (const [key, arr] of classes) console.log(profileLine(key, buildProfile(key, arr)));
  for (const [key, arr] of roles) console.log(profileLine(key, buildProfile(key, arr)));
  console.log('};');
  console.log('// ---- CLASS_MEANS (js/engine-math.ts) ----');
  console.log('export const CLASS_MEANS: Record<string, ClassMean> = {');
  for (const [key, arr] of classes) console.log(classMeanLine(key, arr, buildProfile(key, arr)));
  console.log('};');

  console.log('// calibration checks (full-engine corpus):');
  for (const [key, arr] of classes) {
    const p = buildProfile(key, arr);
    const kw = p.kill_weight ?? 1;
    const aw = p.assist_weight ?? 1;
    const vals = [];
    for (const s of arr) {
      const scores = {
        combat: Math.log1p((kw * s.k + aw * s.a) / s.mins),
        kda: Math.log1p((kw * s.k + aw * s.a) / (Math.max(0, s.d) + 0.25 * s.mins)),
        survival: -Math.log1p(s.d / s.mins),
        damage_share: logit(s.dmg / s.teamDmg),
        objective: Math.log1p(s.obj / s.mins),
        ...(p.activeHeal ? { healing: Math.log1p(s.heal / s.mins) } : {}),
      };
      const mz = weightedMeanZ(p.facets, scores, p.weights);
      vals.push(RATING_CENTER + p.offset + p.output_scale * mz);
    }
    console.log(`// ${key.padEnd(18)} n=${String(arr.length).padStart(4)} mean=${mean(vals).toFixed(3)} sd=${sd(vals).toFixed(3)} min=${Math.min(...vals).toFixed(2)} max=${Math.max(...vals).toFixed(2)} heal=${p.activeHeal ? 'on' : 'off'}`);
  }
}
