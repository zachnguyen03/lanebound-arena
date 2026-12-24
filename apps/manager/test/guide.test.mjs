// Run: npx tsx apps/manager/test/guide.test.mjs
// The How to play guide: real link targets, sim scoring figures, classic and link-free variants.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GUIDE_SECTIONS, SCORING, guideHTML } from '../js/ui/guide.js';
import { GLOSSARY } from '../js/cards.js';
import { ROLE_LABEL } from '../js/data.js';
import { DOCTRINES } from '../js/strategy.js';
import { SANDBOX_CONSTANTS } from '../../../sim/cadence.ts';
import { TASKS, startFirstWeek, restartFirstWeek, markTask, dismissFirstWeek, firstWeekStatus } from '../js/ui/first-week.js';
import { DEFAULT_SETTINGS } from '../js/ui/store.js';
import { state } from '../js/ui/state.js';
import { esc, kw } from '../js/ui/dom.js';
import { roleKw, roleTip } from '../js/ui/cards.js';

// Card pictures are drawn on a canvas; node has none.
const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => ctx, toDataURL: () => 'data:,' }) };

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

for (const [, src] of full.matchAll(/<img src="(\/[^"]+)"/g)) assert.ok(existsSync(new URL(`../../watch/public${src}`, import.meta.url)), `${src} exists`);
for (const d of Object.values(DOCTRINES)) {
  assert.ok(full.includes(esc(d.name)), `guide shows ${d.name}`);
  if (d.beats) assert.ok(full.includes(`${d.name} beats ${DOCTRINES[d.beats].name}`), `${d.name} counter`);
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

// First-week tasks.
assert.deepEqual(TASKS.map(t => [t.id, t.label, t.href]), [
  ['squad', 'Check your squad', '#/squad'], ['training', 'Set training', '#/training'],
  ['tactics', 'Choose a doctrine', '#/tactics'], ['match', 'Play your first match', '#/home'],
]);
assert.equal(DEFAULT_SETTINGS.firstWeek, null);
const s = { ...DEFAULT_SETTINGS };
assert.equal(firstWeekStatus(s), null, 'never started');
assert.equal(markTask(s, 'squad'), false, 'never started: no tick');
startFirstWeek(s);
assert.deepEqual(s.firstWeek, { done: [], hidden: false });
assert.deepEqual(firstWeekStatus(s), { done: 0, total: 4, next: TASKS[0] });
assert.equal(markTask(s, 'nope'), false);
assert.equal(markTask(s, 'squad'), true);
assert.equal(markTask(s, 'squad'), false, 'repeat');
startFirstWeek(s);
assert.deepEqual(firstWeekStatus(s), { done: 1, total: 4, next: TASKS[1] }, 'start does not reset');
dismissFirstWeek(s);
assert.equal(firstWeekStatus(s), null, 'dismissed');
assert.equal(markTask(s, 'training'), false, 'hidden: no tick');
startFirstWeek(s);
assert.equal(firstWeekStatus(s), null, 'start does not bring back a dismissed list');
restartFirstWeek(s);
assert.equal(firstWeekStatus(s).done, 0);
for (const t of TASKS) assert.equal(markTask(s, t.id), true);
assert.equal(firstWeekStatus(s), null, 'all done');
assert.deepEqual(DEFAULT_SETTINGS.firstWeek, null, 'defaults untouched');

// The match tick happens on the post-game screen (matchday.js needs a DOM, so read the source).
assert.match(readFileSync(new URL('../js/ui/matchday.js', import.meta.url), 'utf8'), /function renderPost\(app\) \{(?:(?!\n\}).)*markTask\(state\.settings, 'match'\)/s);

// Restart button: only with a career, never in a link-free (modal) render.
assert.doesNotMatch(guideHTML(), /first-week tasks again/, 'no career');
state.W = { userTeamId: 't' };
assert.match(guideHTML(), /Show first-week tasks again/);
assert.doesNotMatch(guideHTML({ links: false }), /first-week tasks again/);
assert.doesNotMatch(guideHTML({ links: false, only: 'first-week' }), /<button/);
state.W = null;

// Tooltips: one helper for the card-keyword look; role labels start with the full name.
assert.equal(kw('A & B', 'say "hi"'), '<u class="kw" title="say &#34;hi&#34;">A &#38; B</u>');
for (const [role, name] of Object.entries(ROLE_LABEL)) assert.ok(roleKw(role).startsWith(`<u class="kw" title="${name}: `), name);
assert.match(roleKw('Jungle'), />ROV<\/u>$/);

assert.equal(roleTip('Jungle'), `Rover: ${GLOSSARY.Rover}`);

console.log('guide.test.mjs ok');
