# LANE/BOUND — Lanebound Arena

**Lanebound Arena** is a tactical 5v5 MOBA esports management and live strategy game built on a deterministic combat simulation. Step into the shoes of a club director and head tactician across a global multi-region pyramid — shaping every match through roster construction, weekly training, scouting, secret tactic cards, pick-and-ban drafts, custom combat blueprints, and real-time mid-game coaching calls.

> **Decisions, not reflexes.** You never pilot a champion directly. Every outcome traces directly to your roster's attributes, champion draft, tactic card loadout, tactical blueprint, and live coaching adjustments — all running natively in the browser with zero install.

<p align="center">
  <img src="apps/manager/screenshots/live-match.png" alt="Live 5v5 Arena Match and Live Strategy Console" width="100%" />
</p>

---

## Table of Contents

- [How the Game Is Played](#how-the-game-is-played)
- [Core Features](#core-features)
  - [Tactical Doctrines & Blueprint Whiteboard](#tactical-doctrines--blueprint-whiteboard)
  - [Live Mid-Game Coaching](#live-mid-game-coaching)
  - [5 Dynamic Arenas](#5-dynamic-arenas)
  - [Secret Tactic Cards](#secret-tactic-cards)
  - [Club Operations, Roster & Global Ecosystem](#club-operations-roster--global-ecosystem)
- [Champions Lineup (30 Champions)](#champions-lineup-30-champions)
- [UI Snapshots](#ui-snapshots)
- [Getting Started](#getting-started)

---

## How the Game Is Played

Each season unfolds on a day-by-day calendar across **Spring Split**, the **Vernal Invitational**, **Summer Split**, **Playoffs**, the **Grand Convergence**, **Promotion/Relegation**, and the annual national-team **World Cup**.

1. **Club Preparation (Between Matches)**  
   Manage your first-team and academy rosters, negotiate contracts and transfers, monitor player condition and morale, and schedule a **10-session weekly training plan** to grow attributes, build champion mastery, and sharpen match-day passives. Book weekly scrims to uncover rival comfort picks and track Solo Queue trends.

2. **Tactical Blueprint (Pre-Game)**  
   Configure your opening **Game Plan** on the Tactical Whiteboard: choose one of four core Doctrines, fine-tune Spacing, Fight Posture, Engage Patience, Peel Priority, Focus Convergence, and Ult Discipline, assign **5-Slot Combat Orders** per role, and arm up to **3 Conditional Auto-Pivot Rules** that trigger automatically mid-match.

3. **Matchday — Arena, Cards & Draft**  
   - **Step 1 · Arena Reveal:** Every map rolls one of five permanent arenas, each with its own environmental rule that reshapes draft priority and card value.  
   - **Step 2 · Tactic Cards:** Secretly equip up to **3 Tactic Cards** within a **6-Focus budget**. Cards stay hidden until triggered, are **Fearless** within a series, and rest for 1–3 games based on rarity.  
   - **Step 3 · Pick & Ban Draft:** Navigate the draft room with live **Comp Fit %**, card trigger odds, patch balance notes, staff pick/ban suggestions, and opponent scouting intel.

4. **Live 5v5 Match & Real-Time Coaching**  
   Watch your five champions clash over three capture points (**North**, **Centre Pit**, **South**) at `1×`, `2×`, `4×`, or paused. Score points via kills (`+1`), holding majority control (`+1` every 15s), fight claims, shutdown bounties, and 3-point sweeps — **first to 28 points** (or the leader at **4:00**) wins. React to the opponent's live doctrine with **Live Plan Pivots** and **Timed Tactical Shouts** that deterministically branch the simulation from the exact tick you issue the call.

5. **Post-Match Review & Replays**  
   Break down every game with class-relative `1–10` player ratings, MVP honors, teamfight diagnostics (AoE hit efficiency, ult combos, carry peel, focus convergence), revealed tactic cards, and full interactive replay scrubbing.

---

## Core Features

### Tactical Doctrines & Blueprint Whiteboard

Strategy spans pre-game planning, draft synergy, automated conditional pivots, and live adaptation. Four doctrines form a counterplay triangle (plus a scaling control option):

| Doctrine | Map Identity | Base Tradeoffs | Beats | Loses To |
| :--- | :--- | :--- | :--- | :--- |
| **Pit Fortress** | Stack & fortify the Centre Pit | `−7%` dmg taken · `+18%` cap · `−4%` MS | Skirmish Hunt | Map Starve |
| **Skirmish Hunt** | Roaming kill-squad hunting picks & enemy points | `+9%` dmg · `+8%` MS · `+6%` dmg taken | Map Starve | Pit Fortress |
| **Map Starve** | 2-1-2 cross-map split avoiding outnumbered fights | `+35%` cap · `+10%` MS | Pit Fortress | Skirmish Hunt |
| **Siege & Scale** | Backline protection & ult combo discipline (`Hold R`) | `+20%` CD recovery · `−10%` Carry/Striker taken · `−10%` cap | Neutral | Neutral |

- **Counter-Matchup Edge:** Countering the enemy's active doctrine grants `+6%` damage, `−5%` damage taken, and `+18%` capture speed.
- **Draft-to-Doctrine Comp Fit (`0–100%`):** Drafted champion classes are scored directly against your active doctrine — scaling combat power from mismatched penalties up to `+9%` damage / `−6%` damage taken for high-synergy drafts.
- **5-Slot Combat Orders & Playbooks:** Customize each starter's map duty, positioning, target priority, and ultimate timing, and save reusable playbooks.
- **Conditional Auto-Pivots:** Arm up to 3 automatic rules (e.g., *Behind 4+ → Skirmish Hunt*, *After 2:00 → Pit Fortress*) evaluated every second in-game.

### Live Mid-Game Coaching

During live matches, the **Live Strategy Console** surfaces your doctrine, Comp Fit %, the opponent's live doctrine, and your live counter status (`COUNTERING` / `COUNTERED` / `Neutral`).

- **Live Plan Pivots** *(15s CD)*: Swap Doctrine, Posture, Focus, or Carry Peel on the fly.
- **4 Timed Tactical Shouts** *(20s duration, 40s shared CD, max 4/game)*:
  - **All-In Pit:** 5-man Centre convergence (`+20%` dmg, `+45%` cap speed, capture through contest; tradeoff: `+12%` dmg taken, no peel).
  - **Dive Focus:** Hard-focus priority target (`×2.0` priority, `+25%` dmg vs target, `+15%` MS; tradeoff: `+10%` dmg taken, `−25%` cap speed).
  - **Split & Bleed:** Forced 2-1-2 map split (`+60%` cap speed, `+18%` MS; tradeoff: `−12%` fight dmg).
  - **Fortify & Peel:** Full carry peel (`−20%` dmg taken, `+25%` CD recovery, `Hold R`; tradeoff: `−10%` dmg, `−10%` MS).
- **Deterministic Branching & AI Adaptation:** Issuing any live order re-simulates cleanly from `currentTick + 1` in milliseconds while keeping all past ticks byte-identical and preserved in saved replays. Opposing AI coaches also counter-pivot mid-game based on their rating and game state.
- **Adaptive Opponents:** Lean on one doctrine and well-scouted opponents may open with its counter. The draft room warns you when they have read you.

### 5 Dynamic Arenas

Before every map, one of five arenas is rolled at equal odds:

| Arena | Environmental Rule | Tactical Impact |
| :--- | :--- | :--- |
| **The Sanctum** | Standard Rules | Classic balanced arena with no environmental modifiers. |
| **The Mire** | `−20%` Move Speed | Heavy sunken ground favors long-range Marksmen, Mages, dashes, and mobility cards. |
| **Overclock** | `−50%` Cooldowns | Arcane conduits halve Q/W/R cooldowns — spell-heavy Mages, Enchanters, and Assassins surge. |
| **King's Pit** | Center Pit = `2 pts` | Holding the Center Pit awards double objective points, rewarding frontline Tanks and Fighters. |
| **Ascension** | `2×` XP Gain | Champions unlock Level 5 Ultimates twice as fast, accelerating scaling carries and ult-combo comps. |

### Secret Tactic Cards

Over **50 Tactic Cards** bring pre-match mind games and clutch win conditions:

- **Role & Trait Cards:** Drawn from each starter's role, traits, and standout attributes (Common, Rare, and Epic tiers).
- **Personal Cards:** Holder-only power spikes (`Executioner`, `Bloodthirst`, `Momentum`, `Unshakeable`, `Giant Slayer`).
- **Gamble Cards:** High-variance 3-Focus wagers with huge payoffs and real failure penalties (`Lone Wolf`, `Kingslayer`, `Bounty on Your Head`, `Glass Cannon`, `Untouchable`, `Clean Sweep`, `Duelist's Wager`, `Gatekeeper`).
- **Macro & Comeback Triggers:** Condition-rich situational cards (`Pit Sitter`, `Flip the Pit`, `Cold Water`, `Late Bloom`, `Bodyguard's Oath`, `Backs to the Wall`, and more).
- **Award Signatures:** Prestigious signature cards earned by winning Split MVP, Finals MVP, Split/Vernal titles, or the Grand Convergence.

### Club Operations, Roster & Global Ecosystem

- **Global 5-Region Pyramid:** Compete across 5 major regions (**LCK**, **LPL**, **LEC**, **LCS**, **LCP**) spanning Top League, Challengers, and Amateur tiers, culminating in international tournaments and the **World Cup**.
- **Deep Player Profiles:** 9 attributes (`Aim`, `Reflexes`, `Execution`, `Decision Making`, `Positioning`, `Teamwork`, `Aggression`, `Resilience`, `Clutch`), hidden personalities (`Ambitious`, `Loyal`, `Volatile`, `Mentor`, `Lazy`, `Leader`), pair chemistry, morale, condition, and Solo Queue pocket picks.
- **Head Coach Identity & Sharpness:** Every head coach brings a distinct tactical identity, mental cadence, draft style, and card risk profile — rewarding plan alignment with match-day fit bonuses.
- **Transfers, Finances & Governance:** Tiered wage caps, two-step transfer negotiations, loans, player trades, academy pipelines, 4 upgradable club facilities, sponsors, board targets, manager reputation, and a live job market.
- **Seasonal Meta Patches & Analytics:** Three balance patches per season reshape the meta, tracked in the **Champions Spotlight** (interactive 2.5D ability preview + 5-axis identity radar), **Meta Tier List**, **Data Hub**, **Records**, and **Hall of Fame**.

---

## Champions Lineup (30 Champions)

Lanebound Arena features **30 original champions** across **5 Roles** (`Vanguard`, `Rover`, `Striker`, `Carry`, `Warden`) and **6 Classes** (`Marksman`, `Mage`, `Tank`, `Fighter`, `Assassin`, `Enchanter`). Every champion has a unique Passive (`P`), two core abilities (`Q`, `W`), and a Level 5 Ultimate (`R`).

### Vanguard

| Portrait | Champion | Class | Signature Kit (P / Q / W / R) |
| :---: | :--- | :--- | :--- |
| <img src="apps/watch/public/champions/rhedan/portrait.png" width="44" alt="Rhedan" /> | **Rhedan** | Fighter | *Hullbreaker* · Tide-Cleave · Wake Hook · **Keelbreak** |
| <img src="apps/watch/public/champions/brannoch/portrait.png" width="44" alt="Brannoch" /> | **Brannoch** | Tank | *Bedrock* · Quarry Throw · Cairn Toss · **Stonefast** |
| <img src="apps/watch/public/champions/vashti/portrait.png" width="44" alt="Vashti" /> | **Vashti** | Fighter | *Undertow* · Riptide Spin · Surge · **Floodgate** |
| <img src="apps/watch/public/champions/ivo/portrait.png" width="44" alt="Ivo" /> | **Ivo** | Fighter | *Two Faces* · Double Cut · Feint Step · **Turncoat** |
| <img src="apps/watch/public/champions/garrow/portrait.png" width="44" alt="Garrow" /> | **Garrow** | Tank | *Ballast* · Mooring Swing · Anchor Drop · **Breach** |
| <img src="apps/watch/public/champions/teodric/portrait.png" width="44" alt="Teodric" /> | **Teodric** | Fighter | *Rust* · Rust Bite · Oathguard · **Corrode** |

### Rover

| Portrait | Champion | Class | Signature Kit (P / Q / W / R) |
| :---: | :--- | :--- | :--- |
| <img src="apps/watch/public/champions/sedge/portrait.png" width="44" alt="Sedge" /> | **Sedge** | Mage | *Bog Wilt* · Lantern Sweep · Wickbind · **Mire Drowse** |
| <img src="apps/watch/public/champions/torun/portrait.png" width="44" alt="Torun" /> | **Torun** | Tank | Shell-Slam · Sluice Ward · **Lock-Tide** |
| <img src="apps/watch/public/champions/tolle/portrait.png" width="44" alt="Tolle" /> | **Tolle** | Tank | *Well-Fed* · Bucket Slam · Draw Down · **Upwelling** |
| <img src="apps/watch/public/champions/mott/portrait.png" width="44" alt="Mott" /> | **Mott** | Assassin | *Isolation* · Pounce · Rake · **Lights Out** |
| <img src="apps/watch/public/champions/corvan/portrait.png" width="44" alt="Corvan" /> | **Corvan** | Fighter | *Links* · Chain Sweep · Slip Chain · **Gallows Chain** |
| <img src="apps/watch/public/champions/fenwick/portrait.png" width="44" alt="Fenwick" /> | **Fenwick** | Mage | *Lantern-Lit* · Lantern Snap · Reed Ring · **Reed Curtain** |

### Striker

| Portrait | Champion | Class | Signature Kit (P / Q / W / R) |
| :---: | :--- | :--- | :--- |
| <img src="apps/watch/public/champions/helvar/portrait.png" width="44" alt="Helvar" /> | **Helvar** | Mage | *Fracture* · Stoneverse · Faultline · **Cliffwake** |
| <img src="apps/watch/public/champions/calder/portrait.png" width="44" alt="Calder" /> | **Calder** | Mage | Ashbreath · Smoke Drink · **Ash Panic** |
| <img src="apps/watch/public/champions/kerrig/portrait.png" width="44" alt="Kerrig" /> | **Kerrig** | Assassin | *Sever* · Latch Line · Spool Cut · **Reeling Cut** |
| <img src="apps/watch/public/champions/mirren/portrait.png" width="44" alt="Mirren" /> | **Mirren** | Mage | *Kiln-Cured* · Glaze Spit · Jarring · **Kiln Chorus** |
| <img src="apps/watch/public/champions/tavi/portrait.png" width="44" alt="Tavi" /> | **Tavi** | Mage | *Salt Circle* · Brine Lash · Salt Ring · **Tide-Circle** |
| <img src="apps/watch/public/champions/quill/portrait.png" width="44" alt="Quill" /> | **Quill** | Assassin | *Fold* · Paper Step · Ink Cloud · **Thousand Folds** |

### Carry

| Portrait | Champion | Class | Signature Kit (P / Q / W / R) |
| :---: | :--- | :--- | :--- |
| <img src="apps/watch/public/champions/huntress/portrait.png" width="44" alt="Huntress" /> | **Huntress** | Marksman | *Trophies* · Keen Bolt · Switchback · **Horizon Volley** |
| <img src="apps/watch/public/champions/maelis/portrait.png" width="44" alt="Maelis" /> | **Maelis** | Marksman | *Prism Charge* · Prism Split · Glass Veil · **Duskburst** |
| <img src="apps/watch/public/champions/isra/portrait.png" width="44" alt="Isra" /> | **Isra** | Marksman | *Long Sight* · Fuse Shot · Recoil Step · **Starfall Mortar** |
| <img src="apps/watch/public/champions/pell/portrait.png" width="44" alt="Pell" /> | **Pell** | Marksman | *Rhythm* · Skip Shot · Brace · **Lockstep Barrage** |
| <img src="apps/watch/public/champions/tarq/portrait.png" width="44" alt="Tarq" /> | **Tarq** | Marksman | *Grapple-Sure* · Hook Bolt · Rope Swing · **Free Fall** |
| <img src="apps/watch/public/champions/yarrow/portrait.png" width="44" alt="Yarrow" /> | **Yarrow** | Marksman | *Gleaning* · Sheaf Volley · Hedge Hop · **Harvest Moon** |

### Warden

| Portrait | Champion | Class | Signature Kit (P / Q / W / R) |
| :---: | :--- | :--- | :--- |
| <img src="apps/watch/public/champions/ysol/portrait.png" width="44" alt="Ysol" /> | **Ysol** | Enchanter | Kiln Bell · Ember Mending · **Vowbreak** |
| <img src="apps/watch/public/champions/saelo/portrait.png" width="44" alt="Saelo" /> | **Saelo** | Mage | *Rewound Moment* · Second Hand · Unwind · **Still Hour** |
| <img src="apps/watch/public/champions/hobb/portrait.png" width="44" alt="Hobb" /> | **Hobb** | Tank | *Straw-Stuffed* · Pitchfork Toss · Straw Double · **Reaping Ring** |
| <img src="apps/watch/public/champions/wenna/portrait.png" width="44" alt="Wenna" /> | **Wenna** | Enchanter | *Hedgegrowth* · Thornlash · Hedge Ward · **Bramble Sanctuary** |
| <img src="apps/watch/public/champions/ves/portrait.png" width="44" alt="Ves" /> | **Ves** | Enchanter | *Updraft* · Gust · Tailwind · **Eye of the Gale** |
| <img src="apps/watch/public/champions/ostra/portrait.png" width="44" alt="Ostra" /> | **Ostra** | Tank | *Breakwater* · Shoal Shove · Stand Guard · **Seawall** |

---

## UI Snapshots

### Club Dashboard & Calendar
Manage upcoming fixtures, squad readiness, contract actions, weekly training schedules, league standings, and headlines from one command hub.
<img src="apps/manager/screenshots/home.png" alt="Club Dashboard" width="100%" />

### Tactical Whiteboard & 5-Slot Combat Orders
Select your doctrine, visualize team spacing and formations on the whiteboard, set per-role combat orders, and arm conditional auto-pivot rules.
<img src="apps/manager/screenshots/tactics.png" alt="Tactical Whiteboard and Combat Orders" width="100%" />

### Champions Spotlight & Interactive 2.5D Ability Preview
Inspect every champion's level-by-level stats, 5-axis combat identity radar, patch history, and live animated ability previews.
<img src="apps/manager/screenshots/champions-spotlight.png" alt="Champions Spotlight" width="100%" />

### Matchday Step 1 — Arena Reveal
Broadcast-style arena lock-in highlighting the rolled map's environmental modifier and favored classes.
<img src="apps/manager/screenshots/arena-reveal.png" alt="Arena Reveal" width="100%" />

### Matchday Step 2 — Secret Tactic Cards Loadout
Build a 3-card, 6-Focus tactical loadout with arena synergy highlights, gamble risk/reward indicators, and analyst recommendations.
<img src="apps/manager/screenshots/cards.png" alt="Secret Tactic Cards Loadout" width="100%" />

### Matchday Step 3 — Pick & Ban Draft Room
Draft with real-time Comp Fit %, card trigger odds, opponent scouting intel, patch notes, and coaching staff suggestions.
<img src="apps/manager/screenshots/draft.png" alt="Pick and Ban Draft Room" width="100%" />

### Post-Match Summary & Teamfight Diagnostics
Review MVP, class-relative ratings, score lead momentum, teamfight diagnostics, strategy shifts, and revealed cards — or jump straight into the full interactive replay.
<img src="apps/manager/screenshots/post-game.png" alt="Post-Match Summary and Diagnostics" width="100%" />

---

## MOBA Exhibition (standalone ruleset)

A separate three-lane 5v5 MOBA mode lives alongside the arena without changing its match rules, career flow or digests. It has a 64×64 three-lane world, minion waves, towers, inhibitors, a nexus win condition, six neutral jungle camps, two river objectives (Tide Serpent and Abyssal Leviathan), placeable wards with deterministic fog of war, tower plating, stacking Tide aspects, Colossus banners, comeback safeguards, simplified economy/build plans, a layered deterministic macro/micro AI with outplay rules, live coach calls, replay frames and AI decision tracing. It runs in its own exhibition app and reuses the existing champion definitions and authored ability data. The map view integrates the generated Sanctum Citadel concept terrain at the locked on-screen 32px reference scale (full map up to 1024×1024; adaptive 16:9 action camera up to 1175×660) inside an arena/LCK-style broadcast HUD with a top scoreboard cluster, gold-lead/objective strip, team rails with buff chips, dominant stage, bottom control dock, slide-in Feed/AI drawer and a 16:9 minimap. Champions use 32px-design-frame animated painted pose models with team rings, wind-up/release/recall/death states, damage numbers, layered telegraphs/impacts and authored VFX recipes for all 30 champions in the shared `packages/match-presentation` package. Rendering consumes tick-accurate 10 Hz replay tracks with display-rate interpolation, paints structures/camps/wards/minions/champions in one Y-sorted pass with structure occlusion fading, offers OFF/BLUE/RED fog perspectives, and paths heroes around terrain obstacles via a shared 128×128 navigation map (with a **Nav** debug overlay). The 16:9 camera is driven by a pure deterministic action-focus director (`cameraPolicy.ts`): weighted fight/objective scoring, participant bounding-box framing, adaptive zoom (2.0–3.1×), look-ahead, hysteresis/dwell, smooth pans and hard cuts on major events. The playback clock runs on a requestAnimationFrame canvas loop while React HUD state updates at ~10 Hz.

- Source & design notes: [`sim/moba/README.md`](sim/moba/README.md)
- Camera research/policy: [`apps/moba-exhibition/docs/camera-action-focus.md`](apps/moba-exhibition/docs/camera-action-focus.md)
- Map scale & objectives spec: [`apps/moba-exhibition/docs/map-scale-and-objectives.md`](apps/moba-exhibition/docs/map-scale-and-objectives.md)
- Spectator quality harness/checklist: [`apps/moba-exhibition/docs/spectator-quality.md`](apps/moba-exhibition/docs/spectator-quality.md)
- Nano Banana asset prompts: [`apps/moba-exhibition/assets-prompts/README.md`](apps/moba-exhibition/assets-prompts/README.md)
- UI: `apps/moba-exhibition`
- Launch: `npm run moba:dev` → `http://127.0.0.1:5176`
- Tests: `npx vitest run tests/moba-exhibition.test.ts tests/moba-jungle.test.ts tests/moba-fog-inhibitors.test.ts tests/moba-objectives-cadence.test.ts tests/moba-ai-decision-system.test.ts tests/moba-camera-policy.test.ts`
- Batch balance harness: `npx tsx lab/moba-balance.ts --seeds 12`
- Spectator quality harness: `npx tsx lab/moba-spectator-quality.ts --seeds 8`

---

## Getting Started

Requires **Node.js >= 20**.

```bash
# Install dependencies
npm ci

# Launch the game locally (http://127.0.0.1:5174)
npm run manager:dev

# Launch the standalone MOBA Exhibition (http://127.0.0.1:5176)
npm run moba:dev

# Production build
npm run manager:build
npm run moba:build

# Run simulation & game test suites
npm test
npm run manager:test
```

### Custom Player Names (Optional)

Non-official players and newgens fall back to a built-in syllable name generator by default. To use your own custom IGN bank (for example, crawled names from other esports), place a local JSON file at:

```text
apps/manager/data/esports-names.json
```

This file is gitignored and loaded automatically when present (both in dev and production builds). Two formats are supported:

1. **Categorized pools (with built-in priority weights and optional nationalities):**
   ```json
   {
     "valorant": [["TenZ", "Canada"], ["aspas", "Brazil"], ["Derke", "Finland"]],
     "lol_retired": [["Uzi", "China"], ["Smeb", "South Korea"], ["MadLife", "South Korea"]],
     "cs2": [["s1mple", "Ukraine"], ["ZywOo", "France"], ["NiKo", "Bosnia and Herzegovina"]],
     "dota2": [["Yatoro", "Ukraine"], ["Miracle-", "Jordan"], ["N0tail", "Denmark"]]
   }
   ```
   Entries can be either `["IGN", "Nationality"]` tuples (matched to the appropriate region and assigned their real nationality/flag) or plain `"IGN"` strings. Default sampling weights prioritize `valorant` (`40%`), `lol_retired` (`30%`), `cs2` (`18%`), and `dota2` (`12%`). Any additional custom pool keys are also picked up automatically (`15%` relative weight).

2. **Flat list of IGNs:**
   ```json
   ["PlayerOne", "Nova", "Kestrel", "Vesper"]
   ```

Every generated name is guaranteed unique within a save; if the custom bank is absent or exhausted, the game seamlessly falls back to the built-in generator.

