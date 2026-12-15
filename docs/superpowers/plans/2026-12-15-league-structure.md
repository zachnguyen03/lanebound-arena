# League Structure Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** New Manager games get a 16/10/10 pyramid per region with single round robins, 8-team double-elimination playoffs in every tier, per-split promotion/relegation with two promotion series, no academy teams, and academy loans to same-region lower-tier clubs.

**Architecture:** `createWorld` builds the new pyramid and stamps `W.leagueFormat = 2`. Calendar functions branch on `isV2(W)`; the old code paths stay untouched for old saves. Tier moves (after Spring and at rollover) go through one `applyTierMoves` step that also handles board targets, mails and academy-loan returns.

**Tech Stack:** plain ES modules (`apps/manager/js`), tests are node scripts with `node:assert/strict` run via `npx tsx` from `apps/manager`.

**Spec:** `docs/superpowers/specs/2026-12-15-league-structure-design.md`

## Global Constraints

- Manager only (`apps/manager`, plus nothing in `sim/`). Do not touch Career code or `apps/manager/dist`.
- Tier sizes for format 2, every region: Top league 16, Challengers 10, Amateur 10 — at all times.
- New behaviour only when `W.leagueFormat === 2`. Worlds without the flag run exactly today's code (6-team playoffs, summer-only promotion, double round robin). No save migration; do not bump `SAVE_VERSION`.
- Real non-academy clubs keep their tier; academy squads (list in Task 1) are not created; their real players go to the same region's Challengers/Amateur clubs (not to parent academies).
- Filler club names come from `ESPORTS_CLUBS` (real esports orgs), via the existing `pickEsportsClub`.
- Promotion series and playoffs: Bo5, existing `DOUBLE_ELIM_8` bracket, top 8 seeds.
- "Champion"/"2nd" of Challengers/Amateur = playoff winner / grand-final loser; 15th/16th/9th/10th = final regular-season `sortedTable` position.
- AI academy loans only when interested (no quota). Unloaned academy players stay in the parent academy (unchanged behaviour).
- The user's working tree may contain their own uncommitted edits (`sim/`, `kits.ts`, `ui/champions.js`, …): stage only files you changed, by path; never `git add -A`; never bare `git stash`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A promotion series not finished when tier moves apply (day slips) — moves must wait (event deferred a day), never apply half a swap. Pinned in Task 4 test.
2. Tier counts drift after several splits (double-move of one club, e.g. a team both auto-relegated and in a series) — 16/10/10 must hold after every split for 2 seasons. Pinned in Task 4 test.
3. A loaned academy player whose host is promoted to the top league — returns to parent academy, never plays top league on an academy loan. Pinned in Task 5 test.
4. Old-format save (no flag) — runs a full season with today's comp keys. Pinned in Task 4 test.
5. The user club receiving an AI loan without consent — AI never loans into the user's club. Pinned in Task 5 test.

---

### Task 1: Data — tier names, name pool, academy-squad list, format flag

**Files:**
- Modify: `apps/manager/js/data.js` (`REGION_INFO.tiers`, `TIERS`, `TIER_SIZE`, `ESPORTS_CLUBS`)
- Test: `apps/manager/test/league-data.test.mjs` (create)

**Interfaces:**
- Produces: `export const TIER_SIZE = [16, 10, 10]` (format 2 sizes; check no old code depends on the old `[null, 8, 6]` — it is only imported by `world.js` today); `export const ACADEMY_SQUAD_IDS: Set<string>`; `export const isAcademySquad = td => boolean` (td from `teams.json`); `export const LEAGUE_FORMAT = 2`; `export const isV2 = W => W?.leagueFormat === 2`.

- [ ] **Step 1: Write the failing test** `test/league-data.test.mjs`:

```js
import assert from 'node:assert/strict';
import { TIER_SIZE, TIERS, REGION_INFO, REGIONS, ESPORTS_CLUBS, ACADEMY_SQUAD_IDS, isAcademySquad, isV2 } from '../js/data.js';
import TEAMS from '../data/lol-2026/teams.json' with { type: 'json' };
assert.deepEqual(TIER_SIZE, [16, 10, 10]);
assert.equal(TIERS[2], 'Amateur');
for (const r of REGIONS) for (const n of REGION_INFO[r].tiers) assert.ok(!/academy/i.test(n ?? ''), `${r} tier name ${n}`);
assert.equal(ACADEMY_SQUAD_IDS.size, 27);
assert.ok(isAcademySquad(TEAMS.find(t => t.id === 'lec-t1-g2-nord')));
assert.ok(!isAcademySquad(TEAMS.find(t => t.name === 'Unicorns of Love Sexy Edition')));
assert.ok(!isAcademySquad(TEAMS.find(t => t.name === 'NRG')));
const names = Object.values(ESPORTS_CLUBS).flat().map(x => x[0]);
assert.equal(new Set(names).size, names.length, 'no duplicate org names');
assert.ok(names.length >= 120, `pool ${names.length}`);
assert.ok(ESPORTS_CLUBS['Eastern Crown'].length >= 26 && ESPORTS_CLUBS['Jade Delta'].length >= 22);
assert.ok(isV2({ leagueFormat: 2 }) && !isV2({}));
console.log('league-data ok');
```

- [ ] **Step 2:** `cd apps/manager && npx tsx test/league-data.test.mjs` → FAIL (missing exports).
- [ ] **Step 3: Implement in `js/data.js`:**
  - Tier names: LCK `[null, 'LCK CL', 'LCK Amateur']`; LPL `[null, 'LDL', 'LPL Amateur']`; others unchanged. `TIERS = ['Top league', 'Challengers', 'Amateur']`.
  - `ACADEMY_SQUAD_IDS`: exactly these 27 `teams.json` ids: `lck-t1-t1-esports-academy, lck-t1-kt-rolster-challengers, lck-t1-dplus-kia-challengers, lck-t1-dn-soopers-challengers, lck-t1-nongshim-esports-academy, lck-t1-kiwoom-drx-challengers, lck-t1-bnk-fearx-youth, lck-t1-hanwha-life-esports-challengers, lck-t2-hanjin-brion-challengers, lck-t2-gen-g-global-academy, lck-t2-t1-esports-academy-rookies, lck-t2-dplus-kia-youth, lck-t2-dn-soopers-academy, lck-t2-kt-rolster-academy, lpl-t1-ultra-prime, lpl-t1-lng-esports, lpl-t1-lya-a, lpl-t1-weibo-gaming, lpl-t1-lya-b, lpl-t1-oh-my-god, lec-t1-movistar-koi-f-nix, lec-t1-karmine-corp-blue, lec-t1-g2-nord, lec-t2-team-heretics-academy, lcp-t1-ctbc-flying-oyster-academy, lcp-t1-ground-zero-academy, lcp-t2-mvk-esports-academy`. `isAcademySquad = td => ACADEMY_SQUAD_IDS.has(td.id)`.
  - `ESPORTS_CLUBS`: add real esports organisations (any title: LoL, CS, Valorant, Dota 2, Overwatch, StarCraft, PUBG, R6, …) so the pool is ≥ 120 unique names with Eastern Crown ≥ 26 and Jade Delta ≥ 22 (others ≥ 16). Same `[name, tag, color]` shape. No name may equal any `teams.json` club name. Real orgs only — no invented names.
- [ ] **Step 4:** re-run → `league-data ok`.
- [ ] **Step 5: Commit** `git add apps/manager/js/data.js apps/manager/test/league-data.test.mjs && git commit -m "feat(manager): league data for 16/10/10 pyramid"` (+ trailer).

---

### Task 2: World generation — the 16/10/10 pyramid

**Files:**
- Modify: `apps/manager/js/world.js` (`createWorld`, `makeRealClub` reuse; rep for filler)
- Modify: `apps/manager/test/real-rosters.test.mjs`, `test/career.test.mjs` lines 15–16 & 70–71, `test/intl-swiss.test.mjs:23` (team-count assertions to new numbers: 180 teams, 80 tier 0)
- Test: `apps/manager/test/league-world.test.mjs` (create)

**Interfaces:**
- Consumes: Task 1 exports.
- Produces: `createWorld()` returns `W` with `W.leagueFormat === 2` and the pyramid below.

- [ ] **Step 1: Write the failing test** `test/league-world.test.mjs`:

```js
import assert from 'node:assert/strict';
import { createWorld, REGIONS, PLAYERS_DATA, TEAMS_DATA } from '../js/career.js';
import { isAcademySquad } from '../js/data.js';
const W = createWorld();
assert.equal(W.leagueFormat, 2);
for (const r of REGIONS) [16, 10, 10].forEach((n, tier) =>
  assert.equal(W.teams.filter(t => t.region === r && t.tier === tier).length, n, `${r} tier ${tier}`));
assert.equal(new Set(W.teams.map(t => t.name)).size, W.teams.length, 'unique club names');
for (const td of TEAMS_DATA.filter(td => td.name && !isAcademySquad(td))) {
  const t = W.teams.find(x => x.id === td.id); assert.ok(t, td.name); assert.equal(t.tier, td.tier, td.name);
}
for (const td of TEAMS_DATA.filter(isAcademySquad)) assert.ok(!W.teams.some(t => t.id === td.id), `academy squad ${td.name} removed`);
const acadIds = new Set(TEAMS_DATA.filter(isAcademySquad).map(t => t.id));
for (const row of PLAYERS_DATA.filter(r => acadIds.has(r.team))) {
  const p = Object.values(W.players).find(x => x.real && x.name === row.ign); assert.ok(p, row.ign);
  const t = W.teams.find(x => x.id === p.teamId);
  assert.ok(t && t.tier > 0 && t.region === TEAMS_DATA.find(x => x.id === row.team).region && p.squad === 'first', `${row.ign} on a same-region lower-tier first team`);
}
const owners = {}; for (const t of W.teams) for (const id of [...t.players, ...t.academy]) { assert.ok(!owners[id], `player ${id} twice`); owners[id] = t.id; }
assert.ok(W.teams.every(t => t.starters.length === 5 && t.players.length <= 10));
for (const r of REGIONS) {
  const top = W.teams.filter(t => t.region === r && t.tier === 0), real = top.filter(t => TEAMS_DATA.some(d => d.id === t.id));
  const minReal = Math.min(...real.map(t => t.rep));
  assert.ok(top.filter(t => !real.includes(t)).every(t => t.rep < minReal), `${r} filler rep below real`);
}
console.log('league-world ok');
```

- [ ] **Step 2:** `npx tsx test/league-world.test.mjs` → FAIL.
- [ ] **Step 3: Implement in `createWorld`:** per region —
  1. Real clubs: `TEAMS_DATA` rows with `name && !isAcademySquad(td)` via `makeRealClub` (unchanged). Rows with `name === null` are no longer used.
  2. Filler clubs up to `TIER_SIZE[tier]`: name via `pickEsportsClub`, built through `makeRealClub` with a synthesized `td` (`{ id: \`t${W.teams.length}\`, name, tag, color, region, tier, reputation, filler: [] }`) and the roster assigned in step 3, so it fills to size like real clubs. Filler rep: tier 0 `minRealTopRep - randInt(2, 8)` (clamp ≥ 1); tiers 1/2 the existing ranges (`randInt(18, 40)` / `randInt(5, 20)`).
  3. Academy-squad players of the region: for each academy squad at tier T, deal its `PLAYERS_DATA` rows to that region's tier-T clubs that have no real roster from `teams.json` first, then any tier-T club, choosing the club with fewest players in that role (tie: fewest players); never exceed `FIRST_TEAM_MAX`. Players keep their `status` (starter/sub) so `assignStarters` uses them.
  4. Set `W.leagueFormat = LEAGUE_FORMAT`.
  - Update the old count assertions in `real-rosters.test.mjs` (teams = real non-academy + fillers = 180; academy-squad rows' `teamId` is now the dealt club — assert same region and tier > 0 instead of `row.team`), `career.test.mjs` (tier 0 = 80, total = 180, per-region tier 1/2 = 10), `intl-swiss.test.mjs:23` (180).
- [ ] **Step 4:** run `league-world`, `real-rosters`, `intl-swiss` → pass. (`career.test.mjs` may still fail on calendar assertions until Task 4; note it in the report.)
- [ ] **Step 5: Commit** `feat(manager): build 16/10/10 pyramid without academy squads`.

---

### Task 3: Calendar — single round robin and playoffs in every tier

**Files:**
- Modify: `apps/manager/js/calendar.js` (`startLeagues`, league-done branch ~line 763, `startPlayoffs`, `PRIZES`, `finishCup`)
- Test: `apps/manager/test/league-season.test.mjs` (create; Task 4 extends it)

**Interfaces:**
- Consumes: `isV2` (Task 1), new world (Task 2).
- Produces: playoff comp keys — tier 0 `${year}-${split}-po-${r}` (unchanged), tier 1/2 `${year}-${split}-po-${r}-${tier}`; every playoff comp has `kind: 'playoffs'`, `tier`, `seeds` (8 ids), `champion`, `final.loser`.

- [ ] **Step 1: Write the failing test** `test/league-season.test.mjs` (fast engine for all games, as `career.test.mjs` does):

```js
import assert from 'node:assert/strict';
import { createWorld, newSeason, simTo, REGIONS, CFG } from '../js/career.js';
import { runPayload } from '../js/fastsim.js';
CFG.simDetail = 'fast';
const fast = async ps => ps.map(p => runPayload({ ...p, fast: true }));
const W = createWorld(); newSeason(W);
const comps = () => Object.values(W.comps).filter(c => c.year === W.year);
for (const c of comps().filter(c => c.kind === 'league')) {
  const games = Object.values(W.series).filter(s => s.comp === c.key);
  assert.equal(games.length, c.teams.length * (c.teams.length - 1) / 2, `${c.key} single RR`);
}
await simTo(W, fast, { until: { year: W.year, day: 120 }, autoUser: true });
for (const [r] of REGIONS.entries()) for (const tier of [0, 1, 2]) {
  const po = W.comps[`${W.year}-spring-po-${r}${tier ? `-${tier}` : ''}`];
  assert.ok(po?.done && po.seeds.length === 8 && po.tier === tier, `spring playoffs r${r} t${tier}`);
  assert.deepEqual([...po.seeds].sort(), sortedTop8(W.comps[`${W.year}-spring-${r}-${tier}`]).sort());
}
function sortedTop8(c) { return c.placements.slice(0, 8); }
console.log('league-season (playoffs) ok');
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement (format 2 only; old branch unchanged):**
  - `startLeagues`: `roundRobin(ids, !isV2(W))` (existing week packing gives top league 2 rounds/week, lower tiers 1/week).
  - League done: for v2 call `startPlayoffs` for every tier (`splitAwards` stays tier 0 only).
  - `startPlayoffs` v2: top 8 seeds, `defs(DOUBLE_ELIM_8, [base, base + 1, base + 7, base + 8, base + 14, base + 15])`, key/name per Interfaces (`${tierName(region, tier)} ${Split} Playoffs`), `tier: league.tier`; user mail as today.
  - Prizes: `PRIZES.playoffs` becomes 8 places `[200, 100, 60, 60, 30, 30, 20, 20]`; in `finishCup` multiply by `[1, 0.25, 0.08][c.tier]` for `kind === 'playoffs'`. Rep bump for tier > 0 playoff champions `+1`. Tier > 0 playoff titles go to club `trophies`/history but not `W.champions` and not the `crown-of-the-split` signature.
- [ ] **Step 4:** run test → pass; `npx tsx test/intl-swiss.test.mjs` still passes.
- [ ] **Step 5: Commit** `feat(manager): single round robin and 8-team playoffs in every tier`.

---

### Task 4: Promotion and relegation every split

**Files:**
- Modify: `apps/manager/js/calendar.js` (`newSeason` events, `runEvent`, `startPromotion`, `applyPromotion`, `domesticDoneForIntl`, `rollover`)
- Modify: `apps/manager/js/club.js` (`boardTarget`)
- Modify: `apps/manager/test/career.test.mjs` (promotion assertions ~lines 54–71 for format 2)
- Test: extend `apps/manager/test/league-season.test.mjs`

**Interfaces:**
- Consumes: Task 3 playoff comps.
- Produces: `export function applyTierMoves(W, moves: {id, to}[]): {id, from, to, split}[]` (sets tier, recomputes `boardTarget` for moved clubs, mails user, appends to `W.promoLog`, Task 5 later adds a `returnAcademyLoans(W, { hostTop: true })` call at its end); promo comp keys `${year}-${split}-promo-${r}-${tier}` (tier 0 = Top15 v Chal 2nd, tier 1 = Chal9 v Am 2nd), `kind: 'promo'`, `seeds: [higherTierId, lowerTierId]`; `W.promoLog: {id, from, to, split}[]` for the current year (reset in `newSeason`).

- [ ] **Step 1: Extend the test** (append to `league-season.test.mjs`): sim to day 125 then to the review for 2 seasons; after each split's moves assert:

```js
const sizes = () => REGIONS.every(r => [16, 10, 10].every((n, t) => W.teams.filter(x => x.region === r && x.tier === t).length === n));
// after spring moves (first league day of summer has passed):
assert.ok(sizes(), 'sizes after spring');
const springMoves = W.promoLog.filter(m => m.split === 'spring');
assert.equal(springMoves.filter(m => m.to < m.from).length, springMoves.filter(m => m.to > m.from).length);
for (const [r] of REGIONS.entries()) {
  const lg0 = W.comps[`${W.year}-spring-${r}-0`], po1 = W.comps[`${W.year}-spring-po-${r}-1`], po2 = W.comps[`${W.year}-spring-po-${r}-2`];
  assert.ok(springMoves.some(m => m.id === lg0.placements[15] && m.to === 1), '16th relegated');
  assert.ok(springMoves.some(m => m.id === po1.champion && m.to === 0), 'chal champion up');
  assert.ok(springMoves.some(m => m.id === po2.champion && m.to === 1), 'amateur champion up');
  const s0 = W.comps[`${W.year}-spring-promo-${r}-0`];
  assert.deepEqual(s0.seeds, [lg0.placements[14], po1.final.loser]);
  const s1 = W.comps[`${W.year}-spring-promo-${r}-1`];
  assert.deepEqual(s1.seeds, [W.comps[`${W.year}-spring-${r}-1`].placements[8], po2.final.loser]);
}
// same block for 'summer' after rollover (use W.rollover.moves), for 2 seasons; sizes() true at every check.
// Old format smoke: const O = createWorld(); delete O.leagueFormat; newSeason(O); sim to review;
// assert O.comps[`${O.year}-promo-0`] exists and no `${O.year}-spring-promo-0-0` comp.
// Deferral: force a lower-tier playoff final to be unplayed on the promo event day (e.g. bump its series day) and assert no tier changed that day and the event re-queued for W.day + 1.
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement (v2 only):**
  - Events: `promo_spring` at `D(W, 3, 4)` ("Spring promotion series"), `promo` at `D(W, 8, 28)` ("Promotion series"). Old-format `promo` day stays `D(W, 6, 6) + 75`.
  - `startPromotion(W, split)` v2: if any of that split's playoff comps (all tiers, all regions) is not done, re-queue the event for `W.day + 1` and return. Otherwise per region: pending auto moves in `W.promo` (16th→1, Chal champion→0, Chal 10th→2, Am champion→1) and the two Bo5 series comps (day `W.day + 3`, existing `defs([['P','S1','S2',5,0,…]])` pattern), with user mails as today.
  - Tier moves: Spring moves apply in the `summer` event before `startLeagues` (if any spring promo comp is not done, re-queue `summer` for `W.day + 1`); Summer moves in `rollover` where `applyPromotion` runs today. Both build moves = `W.promo` + series results (lower seed won → swap) and call `applyTierMoves`, then `W.promo = null`.
  - `rollover`: `promoted` = `W.promoLog.some(m => m.id === u.id && m.to < m.from)`; `W.rollover.moves` = the whole year's `W.promoLog`.
  - `domesticDoneForIntl('convergence')`: promos OK when every `kind === 'promo'` comp of `W.year` is done (works for both formats).
  - `boardTarget` (format 2 only): top league rank 1 'win a domestic split' (1), ≤ 3 'reach a domestic final' (2), ≤ 8 'make the playoffs' (8), else 'avoid relegation' (`league.length - 2`); tiers 1/2 rank ≤ 2 'win promotion' (1), ≤ 8 'make the playoffs' (8), else 'avoid relegation' (`league.length - 2`).
  - Update `career.test.mjs` promotion assertions to format 2 (keep its chronology check: promos finish before Convergence).
- [ ] **Step 4:** run `league-season`, `career` (`npx tsx test/career.test.mjs 2`), `intl-swiss` → pass.
- [ ] **Step 5: Commit** `feat(manager): promotion and relegation after every split`.

---

### Task 5: Academy loans

**Files:**
- Modify: `apps/manager/js/transfers.js` (`loanTargets`, `loanOutPlayer`, new `returnAcademyLoans`, new `aiAcademyLoans`)
- Modify: `apps/manager/js/calendar.js` (call sites: `newSeason` before `startLeagues('spring')`; `summer` event after spring moves, before `startLeagues`)
- Test: `apps/manager/test/academy-loans.test.mjs` (create)

**Interfaces:**
- Consumes: `applyTierMoves` (Task 4); this task adds the `returnAcademyLoans(W, { hostTop: true })` call at the end of it.
- Produces: `p.loan.academy: true` and `p.loan.untilSplit: 'spring' | 'summer'` on academy loans; `export function returnAcademyLoans(W, { split?, hostTop? }): number`; `export function aiAcademyLoans(W): number`; `export const isAcademyPlayer = p => p.squad === 'academy' || !!p.loan?.academy`.

- [ ] **Step 1: Write the failing test** `test/academy-loans.test.mjs`:

```js
import assert from 'node:assert/strict';
import { createWorld, newSeason, setUserTeam, userTeam, team, loanTargets, loanOutPlayer, returnAcademyLoans, aiAcademyLoans, applyTierMoves } from '../js/career.js';
const W = createWorld(); newSeason(W);
const u = W.teams.find(t => t.tier === 0 && t.region === 'Westmark' && t.academy.length); setUserTeam(W, u.id);
const p = W.players[u.academy[0]];
const dests = loanTargets(W, p);
assert.ok(dests.length && dests.every(t => t.region === u.region && t.tier > 0 && t.id !== u.id));
const far = W.teams.find(t => t.region !== u.region && t.tier === 1);
assert.equal(loanOutPlayer(W, p.id, far.id).ok, false, 'other region refused');
const top = W.teams.find(t => t.region === u.region && t.tier === 0 && t.id !== u.id);
assert.equal(loanOutPlayer(W, p.id, top.id).ok, false, 'top league refused');
assert.ok(loanOutPlayer(W, p.id, dests[0].id).ok);
assert.ok(p.loan.academy && p.loan.untilSplit === 'spring');
// Host promoted to top league -> loan ends.
applyTierMoves(W, [{ id: dests[0].id, to: 0 }]);
assert.ok(!p.loan && p.teamId === u.id && p.squad === 'academy');
// Split end returns academy loans.
const host2 = loanTargets(W, p)[0]; loanOutPlayer(W, p.id, host2.id);
assert.equal(returnAcademyLoans(W, { split: 'spring' }), 1); assert.ok(!p.loan);
// AI loans: only when interested, never into the user's club, never cross-region.
const n = aiAcademyLoans(W);
for (const q of Object.values(W.players).filter(q => q.loan?.academy && q.loan.from !== u.id)) {
  const host = team(W, q.teamId), parent = team(W, q.loan.from);
  assert.ok(host.region === parent.region && host.tier > 0 && host.id !== u.id && host.starters.includes(q.id), 'interested = starts at host');
}
assert.ok(n >= 0);
console.log('academy-loans ok');
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement (v2 only; non-academy loans keep today's rules):**
  - `loanTargets(W, p)`: for academy players → same-region clubs, `tier > 0`, not the parent, `players.length < FIRST_TEAM_MAX`, sorted by rep desc.
  - `loanOutPlayer`: academy players to a club outside that set → `{ ok: false, msg }`; on success set `loan.academy = true`, `loan.untilSplit = currentSplit` (`'spring'` before `D(W, ...SPLIT_START.summer)`, else `'summer'`), keep `untilYear = W.year`.
  - `returnAcademyLoans(W, { split, hostTop })`: return academy loans whose `untilSplit === split`, or (with `hostTop`) whose host is now tier 0; reuse the return body of `returnExpiredLoans` (extract a shared `returnLoan(W, p)` helper); mail the user for their players. Spring: call with `{ split: 'spring' }` in the `summer` event before AI loans. Summer loans return at rollover via the existing `returnExpiredLoans`.
  - `aiAcademyLoans(W)`: for each AI club's academy player, candidate hosts = same-region tier 1/2 AI clubs (never `W.userTeamId`) with an open slot where the player's `overall` beats that club's current starter in the player's role; interested ⇒ loan to the candidate with the biggest margin (one player per host per split). Run `autoStarters` on the host. Returns count.
- [ ] **Step 4:** run test → pass; `transfers.test.mjs` still passes.
- [ ] **Step 5: Commit** `feat(manager): academy loans to same-region lower tiers`.

---

### Task 6: Solo queue tag, UI copy, measurement

**Files:**
- Modify: `apps/manager/js/soloq.js` (`soloqLeaderboard` rows, `isPro` / youth classification ~line 320)
- Modify: `apps/manager/js/ui/screens.js` (home league card ~line 102: 'Top 8 to playoffs', cut line after 8th; soloq screen ~2200: academy pill), `js/ui/comps.js` (~51–56 standings `mark` + legend + footnote ~194–195 for format 2; show lower-tier playoffs when the user is in tier 1/2)
- Create: `apps/manager/test/league-measure.mjs` (not a test; prints numbers)
- Create: `docs/superpowers/reports/2026-12-15-league-structure.md`
- Test: extend `apps/manager/test/soloq.test.mjs`

**Interfaces:**
- Consumes: `isAcademyPlayer` (Task 5).
- Produces: leaderboard row field `academy: string | null` (parent club tag).

- [ ] **Step 1: Failing test** (append to `soloq.test.mjs`): in a fresh v2 world, a parent-academy player's leaderboard row has `academy === parent.tag`; after `loanOutPlayer` to a lower-tier club it still has `academy === parent.tag` and is classified youth/amateur (not pro) for games per day; a first-team player has `academy === null`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement:** row `academy` = tag of `p.loan?.academy ? p.loan.from : p.teamId` when `isAcademyPlayer(p)`, else `null`; `isPro` excludes `p.loan?.academy`; UI pill text `Academy · ${tag}` on the soloq ladder. UI copy for format 2: home card meta 'Top 8 to playoffs' (top league) / 'Top 8 to playoffs · champion promoted' (lower tiers), cut after index 7; comps `mark`: top league `i < 8 'po'`, `i === n - 2 'playin'`, `i === n - 1 'down'`; tier 1: `i < 8 'po'`, `i === n - 2 'playin'`, `i === n - 1 'down'`; tier 2: `i < 8 'po'`; footnote: "Promotion and relegation after every split: last place drops; Challengers and Amateur playoff champions go up; Top 15th v Challengers playoff runner-up and Challengers 9th v Amateur playoff runner-up play Bo5 series." Old format keeps today's copy.
- [ ] **Step 4:** run `soloq.test.mjs` → pass (it was flaky before this plan; report flaky seeds rather than chasing them). `npm run build` (or the project's vite build for `apps/manager`) succeeds — do not commit `dist`.
- [ ] **Step 5: Measure** with `test/league-measure.mjs`: for an old-style world (checkout of `HEAD` before Task 2 via a temporary `git worktree` in the scratchpad, removed afterwards) and the new world: team count, player count, `JSON.stringify(W).length` at creation and after one simulated season (fast engine), wall time of `newSeason` + one season. Write the table and one paragraph to the report.
- [ ] **Step 6: Commit** `feat(manager): academy tag in solo queue, league UI copy, size report`.
