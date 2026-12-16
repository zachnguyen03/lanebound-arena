// Q8: stamp/hash of the AI + constants surface the Manager fast engine is fitted to.
// Run by `npm run manager:refit` to record the state that was calibrated; the
// fastsim drift test fails if this hash changes without a new refit.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function walk(rel, out = []) {
  const abs = path.join(ROOT, rel);
  for (const name of readdirSync(abs).sort()) {
    const p = path.join(rel, name);
    if (statSync(path.join(ROOT, p)).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

export function simAiFiles() {
  return [...walk('sim/ai'), 'sim/constants.ts', 'sim/cadence.ts'].sort();
}

export function simAiHash() {
  const h = createHash('sha256');
  for (const rel of simAiFiles()) {
    h.update(rel);
    h.update('\0');
    h.update(readFileSync(path.join(ROOT, rel)));
    h.update('\0');
  }
  return h.digest('hex');
}

export const STAMP_PATH = path.join(ROOT, 'apps/manager/test/fit-stamp.json');

export function readStamp() {
  return JSON.parse(readFileSync(STAMP_PATH, 'utf8'));
}

export function writeStamp(games) {
  const stamp = {
    hash: simAiHash(),
    files: simAiFiles(),
    refit_at: new Date().toISOString(),
    games: games ?? null,
    source: 'npm run manager:refit',
  };
  // Written only after a successful refit (see refit.mjs).
  return { stamp, text: JSON.stringify(stamp, null, 2) + '\n' };
}
