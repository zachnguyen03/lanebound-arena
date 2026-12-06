# Club depth systems — P9/P10/P11/P15/P16 design

> **Status:** draft for review. This turns the market-research proposals into buildable
> designs. Nothing here is approved for implementation until the scope questions at the
> end are answered.

## Shared ground rules

- **Manager only.** Touch `apps/manager/**`. `sim/` stays read-only except for reading
  match summaries that already exist in the save.
- **One additive save bump.** Implement these as save **v10**, not five separate format
  changes. `MIGRATIONS[9]` lazily initializes the new fields; keep all new data additive
  so older saves can load without rebuilding world state.
- **No hidden dice on the user.** Every effect is displayed as a number. No loot boxes,
  premium currency, or gated content.
- **No new engine work.** All systems read the existing career/club/finance/calendar data
  or derive reports from saved game summaries.

## Save v10 shape

```ts
type Agent = {
  id: string; name: string; region: string; reputation: number;
  clients: string[]; style: 'player-first' | 'market-savvy' | 'club-friendly';
};

type TeamDepth = {
  agentRels?: Record<string, { dealings: number; trust: number; closedUntil?: number }>;
  briefs?: ScoutingBrief[];
  devSeason?: { year: number; program: Record<string, DevProgram> };
  sponsorEvents?: SponsorEvent[];
  fanState?: { sentiment: number; momentum: number; lastViewership?: number };
};
```

The v10 migration can be one small function (`migrateV10`) called from `MIGRATIONS[9]`.
It should only add defaults, never mutate existing attributes, contracts, cash or match data.

---

## P9 — Agent relationships

### Goal

Transfer talks acquire continuity. The same agent can become an ally or an adversary.

### Data

- Add `agentId` to players and `W.agents` to the world.
- Agents own **2–8 clients**, weighted by age/reputation and region.
- Team stores `agentRels[agentId] = { dealings, trust }`, where `trust` is 0–100 and
  starts at 35. The same agent can have different relationships with different clubs.

### Mechanics

| Event | Effect |
|---|---|
| Accepted contract/renewal | `dealings += 1`; trust +2, +1 extra for a signing bonus above 5% of annual wage. |
| Rejected lowball | trust -1. |
| Broken promise | agent trust -35 and `closedUntil = next season`. |
| Reneging after agreed terms | agent trust -50 and closed for a season. |

**Reputation effects, all shown in the UI:**

- `termsLikelihood` receives `+trust/250` (max +0.4 at 100 trust).
- At trust >= 55, the asking price from the selling club drops by up to 3%.
- At trust >= 65, the agent can provide a weekly heads-up when one of their clients is
  transfer-listed by another club.
- At trust >= 50, the user can ask the agent to mediate an unhappy client. Success is
  deterministic from trust, morale and persona: morale +6, `wantsOut = false`, trust +3.
  It should not override a broken promise; the news consequence still lands.

### UI

- Player profile: agent name, relationship meter, visible modifiers.
- Negotiation drawer: terms preview includes “Agent relationship +8% acceptance”.
- Transfers: shortlist section with agent-known listed players.
- Inbox: agent tips and mediation outcomes.

### Tests

1. Agent assignment creates 2–8 clients and leaves every player with one agent.
2. Repeat accepted dealings raise trust and improve likelihood/fee modifiers.
3. Broken promise burns the agent until the next season and disables mediation.
4. Listed-player heads-up and mediation are gated by the stated trust thresholds.
5. v9 -> v10 migration preserves existing player and team fields.

---

## P10 — Recruitment Focus + Data Hub

### Goal

Turn scouting into strategy and expose the league data already saved, without adding new
simulation randomness.

### Recruitment Focus

Each club may keep up to five briefs:

```ts
type ScoutingBrief = {
  id: string; name: string; roles: string[]; regions: string[];
  age: [number, number]; potential: [number, number]; budget: number;
  traits: string[]; priority: 'balanced' | 'ready-now' | 'upside';
};
```

- A weekly `recruitmentFocusTick(W)` scans eligible players and returns:
  - **Recommendations**: within the brief, with completed or in-progress scouting.
  - **Near matches**: one dimension outside the brief (age, potential or budget).
- Rankings are deterministic and derived from known ranges plus role fit, age curve,
  contract length and wage-room fit. Hidden values are not revealed; the UI shows the
  existing ability/potential range and scouting progress.
- The tick may auto-start up to two scouts per week if the scouting budget and facility
  capacity allow. This keeps scouting deliberate without turning it into a spam button.

### Data Hub

Create `datahub.js` as a pure read-side module:

- Opponent tendencies from saved games: first-objective rate, ban/pick clusters, card use
  and card style, blue/red preference, early fight rate.
- Own team splits: spring/summer, opponent tier, win/loss, role-level performance.
- League baselines: same metrics by tier and region.

The UI gets a Data Hub tab or card. Every number is tagged with the sample size. Empty
states say “not enough games” rather than showing a misleading percentage.

### UI

- Transfers page: “Focus” panel with brief editor, recommendations and near matches.
- Stats page or new Data Hub route: opponent selector, split selector, baselines.
- Buttons: “Scout”, “Shortlist”, “Save as brief”.

### Tests

1. A brief returns deterministic recommendations from a fixed world.
2. Auto-scouting respects cash, duplicate briefs and weekly capacity.
3. Data Hub aggregates sample sizes, objective rates and side preference correctly.
4. No function in `datahub.js` mutates the world.
5. Empty/low-sample data does not render as a confident number.

---

## P11 — Development Lab + loan pyramid

### Goal

Youth development becomes a deliberate offseason plan and a lower-tier loan can beat
riding the bench.

### Development Lab

Off-season programs are chosen for players aged <= 21 (academy or young first-team).
Each player can select **one or two skills** and an intensity:

| Intensity | Growth speed | Cost |
|---|---|---|
| Controlled | 0.8x | Small morale recovery |
| Standard | 1.0x | Neutral |
| Intensive | 1.5x | -6 condition/week, morale -2/week |

- During the offseason (after rollover, before the next season starts), the weekly tick
  applies targeted growth to the selected skills only.
- A player below 30 condition or with morale < 35 must drop to controlled intensity.
- A “burnout” check can remove one week of growth and cost 8 morale; the risk is shown
  before the user picks intensity.
- Programs expire at season start. The UI shows the previous program and its total growth.

### Loan pyramid

Loans already exist. Extend them without replacing the current implementation:

- Keep the existing wage-share and season-end recall mechanics.
- Add a weekly loan report: starts, minutes/games, rating, growth delta, morale and a
  short “playing time” verdict.
- Add recall confirmation and show what the player would lose by returning.
- A player who starts regularly at a lower-tier club gains a small development bonus.
  An unused loan does not.

### UI

- Academy page: offseason Dev Lab, program summary, burnout risk.
- Player profile: development program and loan report.
- Contracts/squad: loan-out and recall with expected playing-time assessment.

### Tests

1. Intensive grows selected skills faster but drains condition/morale.
2. Growth is limited to selected skills and clamped by potential.
3. Burnout is bounded and cannot damage contract/finance state.
4. Loan report derives from saved games on the loan club.
5. Recall returns the player to the correct squad without duplicates.

---

## P15 — Sponsorship packages & engagement events

### Goal

Sponsors become packages with visible tradeoffs rather than one weekly ledger entry.

### Package model

Keep the three-deal cap. Replace the current flat sponsor object with a backward-compatible
package:

```ts
type SponsorPackage = {
  id: string; name: string;
  upfront: number; weekly: number; until: number;
  placements: { key: string; label: string; weekly: number; requirement: string }[];
  top4Bonus?: number;
};
```

- Upfront cash is paid on signing.
- Placement funding is visible and may have a requirement (e.g. at least one starter
  interview, active stream overlay, top-half table). If unmet, the placement pays 40%.
- The offer drawer shows a three-year-style comparison: guaranteed income vs placement
  upside vs event risk.

### Engagement events

Each active sponsor offers **1–2 events per split**, selected by package tier:

| Event | Cost | Gain | Risk |
|---|---|---|---|
| Fan meet | One training day, small cash cost | Cash + reputation | Small morale dip |
| Documentary day | Reputation | Reputation + sponsor trust | May expose a locker-room conflict |
| Community scrim | One rest day | Local fans + morale | Slight condition cost |
| Youth clinic | Academy facility requirement | Academy morale/growth | Small training disruption |

Events appear in the calendar and can be accepted/declined before their deadline. Declining
twice in a season lowers sponsor trust slightly.

### UI

- Club page: “Commercial packages” card with package breakdown and placement status.
- Offers: package comparison rather than a single weekly amount.
- Calendar/home: event preview and tradeoff.

### Tests

1. Upfront is paid once; placement funding is paid weekly according to requirements.
2. At most three active sponsors and 1–2 events per sponsor per split.
3. Event effects affect the stated systems only.
4. Declining events has the stated small trust penalty.
5. v9 sponsors continue to render and pay weekly after migration.

---

## P16 — Fan base & viewership

### Goal

Make existing revenue feel alive. Fans react to results, style and stars; numbers are
visible and honest.

### Data

Finance v1 already has `t.fans`, merchandise and streaming. Add `t.fanState`:

- `sentiment`: 0–100, starting at 55.
- `momentum`: bounded recent-form modifier.
- `lastViewership`: weekly matches involving the club.

### Weekly update

`fansWeekly(W)` runs after results are known:

- Result: win +3 sentiment, loss -2, title/derby amplified.
- Style: bonus for the club’s stated doctrine (kill/objective mix).
- Star players: small bonus from top-overall starters and recent awards.
- Rivalries: both clubs get extra sentiment movement after a head-to-head.
- Sentiment clamps to 0–100 and slowly drifts back toward 55.

Fan count changes are small and visible: ±0–2% per week, with a floor and ceiling.
They feed the existing `weeklyRevenues`; no new currency or paid fan actions.

### Match viewership

For each saved match involving the user, compute a deterministic estimate from:

```
base by tier
+ club fans / 1000
+ opponent fans / 1500
+ rivalry, playoff and title-race multipliers
+ sentiment / 100
```

The estimate is stored for the weekly report, not used to change the match result.

### Feed and morale

- Add up to three trending fan lines per week to the news/inbox feed.
- Board confidence receives a small sentiment delta at split review.
- Home crowd gives a tiny pre-series morale nudge to starters when sentiment >= 60.
  It is shown on the matchday screen and cannot exceed the existing morale bounds.

### UI

- Club dashboard: fan count, sentiment meter, weekly viewership and movement.
- Team page: same fan summary for other clubs.
- Matchday: home-crowd nudge line.
- News feed: trending fan lines.

### Tests

1. Wins/losses/style/rivalries move sentiment as specified.
2. Sentiment and fan count stay within bounds and feed weekly revenue.
3. Viewership uses the saved match data and is deterministic for the same state.
4. Home-crowd morale nudge is tiny, bounded and visible.
5. v9 clubs without `fanState` load with sentiment 55.

---

## Implementation order

1. **Finish P8** — it is already WIP and gives the visible relationship language that P9
   and P16 can reuse.
2. **P9 agents** — smallest new world object and a useful hook for transfers.
3. **P10 Recruitment Focus + Data Hub** — read-side and low risk.
4. **P11 Development Lab** — isolated to offseason/academy.
5. **P16 fans** — builds on Finance v1 and provides sentiment for P15.
6. **P15 sponsors** — last, because event tradeoffs are richer once sentiment exists.

## Open questions

1. Should P9 use a v10 save bump now, or lazy initialization with `SAVE_VERSION` unchanged?
2. Should Recruitment Focus auto-start scouts, or only recommend players the manager must
   manually scout?
3. Are “placements” in P15 meant as sponsor activations (jersey/stream overlay) or as
   competitive placement bonuses?
4. Should fan sentiment affect board confidence every week or only at split review?
5. Is P11’s Development Lab user-only, or should AI clubs also choose programs?
