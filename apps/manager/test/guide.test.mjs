// Run: npx tsx apps/manager/test/guide.test.mjs
// The How to play guide: real link targets, sim scoring figures, classic and link-free variants.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_SECTIONS, SCORING, guideHTML } from '../js/ui/guide.js';
import { GLOSSARY } from '../js/cards.js';
import { ROLE_LABEL } from '../js/data.js';
import { DOCTRINES } from '../js/strategy.js';
import { SANDBOX_CONSTANTS } from '../../../sim/cadence.ts';

assert.deepEqual(GUIDE_SECTIONS.map(s => s.id), ['job', 'first-week', 'match-day', 'scoring', 'doctrines', 'keeping-job', 'words']);

// app.js needs a DOM, so its route tables are read from the source text.
const app = readFileSync(new URL('../js/ui/app.js', import.meta.url), 'utf8');
const { TABS, SUBS } = new Function(`${app.match(/const TABS = \[[\s\S]*?\n\];\nconst SUBS = \{[\s\S]*?\n\};/)[0]} return { TABS, SUBS };`)();
const full = guideHTML();
const hrefs = [...GUIDE_SECTIONS.flatMap(s => s.href ?? []), ...[...full.matchAll(/href="([^"]*)"/g)].map(m => m[1])];
for (const screen of ['squad', 'training', 'tactics', 'home']) assert.ok(hrefs.some(h => h.startsWith(`#/${screen}`)), `guide links to ${screen}`);
for (const href of hrefs) {
  const [tab, sub] = href.replace(/^#\//, '').split('/');
  assert.ok(TABS.some(t => t[0] === tab), `${href} is a real tab`);
  if (sub) assert.ok(SUBS[tab]?.some(s => s[0] === sub), `${href} is a real subtab`);
}

assert.equal(SCORING.toWin, SANDBOX_CONSTANTS.SCORE_TO_WIN);
assert.equal(SCORING.majorityTickS, SANDBOX_CONSTANTS.MAJORITY_TICK_S);

for (const name of [...Object.values(ROLE_LABEL), ...Object.values(DOCTRINES).map(d => d.name), 'Comp Fit', 'Focus', 'majority'])
  assert.ok(GLOSSARY[name], `glossary has ${name}`);

assert.match(full, /tactic cards/i);
assert.doesNotMatch(guideHTML({ classic: true }), /\bcards?\b|\bFocus\b/i, 'classic careers never hear about cards');
assert.doesNotMatch(guideHTML({ links: false }), /href="#\//);

const one = guideHTML({ only: 'match-day', links: false });
assert.match(one, /Match day/);
assert.doesNotMatch(one, /Keeping your job/);

console.log('guide.test.mjs ok');
