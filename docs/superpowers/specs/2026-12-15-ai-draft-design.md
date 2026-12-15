# AI Draft Rework — Design

Manager app only (`apps/manager`). No Career changes, no sim changes.

## Why

AI drafting ignores how strong champions actually are. `aiChoice` (`apps/manager/js/draft.js`) scores picks as
`comfort × effProf + meta × W.patch.meta + deny + noise`, where `W.patch.meta` is only the latest buff/nerf
delta (`metaValue(mods)`). Measured champion win rates at equal mastery span 15.6–78.8% (sd 11.8 points), so
Isra and Tarq look identical to an AI coach unless a patch touched them. Comp fit is not considered at all.

Goal: AI teams draft like real teams. Priority order meta > mastery > comp fit, emerging from data in one
unit (win-rate points), with coach style and skill shaping the result, plus a little turbulence.

## Goals

- Meta = the champion's real win rate this patch, as read by the team's staff (skill-dependent accuracy).
- Pick score in win-rate points: meta edge + mastery edge + comp penalty + counter/deny + turbulence.
- Coach draft style multiplies its own term; drafting skill scales how much of the style shows.
- Bans follow their own order: meta bans first, then targeted bans on what the opponent gains most.
- Minor randomness ("turbulence") on every AI pick and ban so drafts don't repeat.
- Analyst "why" text names the deciding factor.
- A measurement script so the user can pick the numbers.

## Non-goals

- Fast-engine vs full-sim parity (deferred by user).
- Balance changes.
- Changes to the user's own drafting UI beyond the AI's "why" text and the strategy hint (which reuses `aiChoice`).
- Save migration: all new state is optional with fallbacks.

## Design

All numbers below are provisional guides; the measurement task reports variants and the user picks.

### 1. Meta read — `readMeta(W, t)` (new, `apps/manager/js/draftmeta.js`)

Returns `{ [champId]: edge }`, edge = estimated win rate − 0.5.

- Data: `patchStats(W)` rows (top tier, intl, World Cup games of the current patch — the games played on the full sim at default detail).
- Prior per champion: `W.patch.prior?.[id]` (see below) if present, else `0.5`; plus `PATCH_TO_WR × metaValue(W.patch.mods[id])`.
- Estimate: `(wins + K × prior) / (picks + K)`, with `K = K_BASE + K_LAG × (1 − read)` (K_BASE 20, K_LAG 40). Weak staff trust the old picture longer.
- Staff error: a fixed per-team, per-patch offset per champion, `sd = ERR_SD × (1 − read)` (ERR_SD 0.04), from a deterministic hash of `(t.id, W.patch.id, champId)`. Same team reads the same meta all patch; no stored state.
- `read` = `styleScale(bestDrafting)` mapped to 0..1 (`(styleScale − 1/3) / (2/3)`), where bestDrafting = max(head, strategy coach drafting) as today. Meta Pioneer trait during `patchFocus` adds +0.15 read (cap 1).
- Prior snapshot: when a new patch is generated (`meta.js` patch day), store the current true shrunk estimates (no team error, K_BASE) of the outgoing patch as `W.patch.prior` on the new patch. `W.games` is pruned per year, so the snapshot carries knowledge across.
- Cache by `(W.patch.id, W.games.length)` so repeated drafts in a day do not rescan games.

### 2. Pick score (rewrite `aiChoice` pick branch)

For each open slot and free champion:

```
score = wMeta   × metaEdge[id]
      + wComfort × mastPts(player, slot, id)
      + compPenalty(ourPicks, id)
      + wCounter × deny(id)
      + turbulence
```

- `mastPts` = `(m − 50) × MAST_PT` where `m = clamp(50 + (effProf − 0.85) × 200, 0, 100)` (engine mapping) and MAST_PT 0.001 — matches the measured tournament effect of the new damage multiplier (S vs C one carry ≈ 7 points). `effProf` keeps the off-role 0.85 factor.
- `compPenalty` (≤ 0), from class (`CHAMPS[id].cls`); damage type: Mage = magic, Marksman/Fighter/Assassin = physical, Tank/Enchanter = none:
  - second Marksman: −0.05
  - third of any class: −0.05
  - no Tank/Fighter yet and this is one of our last 2 picks and id is not Tank/Fighter: −0.04
  - our last pick and the team would have no magic or no physical damage: −0.03
- `deny(id)` = 0.3 × max over the opponent's open slots of their gain on id (meta edge + their mastPts), only when wCounter > 0.
- `turbulence` = `(rng() − 0.5) × 2 × TURB × w.noise`, TURB 0.01 (±1 win point at neutral noise).

### 3. Bans (rewrite `aiChoice` ban branch)

- Our first ban (bans index 0 for that side): the free champion with the highest `metaEdge` (+ turbulence).
- Our 2nd and 3rd bans: the free champion maximising opponent gain = max over their open slots of
  `wMeta × metaEdge + wComfort × mastPts(their player) + w.form × FORM_PT × formThreat(their player, id)` (+ turbulence), FORM_PT 0.1 (formThreat is up to +0.28 on its own scale).
- Protect: never ban the champion that is currently our own best pick candidate for any of our open slots.
- `why`: first ban "Ban X: strongest this patch (62%)"; targeted "Ban X: Y's best pick (S mastery, hot form)".

### 4. Coach weights (`draftWeights` in `coach.js`)

Base `{ comfort: 1, meta: 1, counter: 0, noise: 1, form, read }`. Style deltas, scaled by `styleScale(hDraft)` as today:

- comfort: `{ comfort: +0.5 }`
- meta: `{ meta: +0.5 }`
- counter: `{ counter: +1 }`
- wildcard: `{ noise: +2 }`

Noise scaling by strategy coach and Draft Architect stays. `read` (section 1) is added to the returned weights.

### 5. Why text

Pick: names the biggest positive term — "Isra for Kai: 62% this patch", "Ves for Kai: S mastery", or "Brannoch for Dax: team needs a frontline" when the comp penalty decided it.

### 6. Turbulence

Covered by the TURB term in picks and bans, scaled by `w.noise` (wildcard coaches and weak strategy staff are noisier). Tests that pass a constant rng keep deterministic results.

## Measurement (last task)

Script `apps/manager/test/draft-measure.mjs`, full sim via `autoDraft` + `runFull`:

1. Build a patch's game history by running N neutral auto-drafted games and feeding their results into a synthetic `W.games`.
2. Report: win rate of a strong-drafting staff (drafting 20) vs weak (drafting 4) at equal rosters; share of AI comps hitting a comp penalty; pick diversity (distinct champions per role over 100 drafts).
3. Variants for MAST_PT, TURB, ERR_SD, PATCH_TO_WR. User picks.

## Risks

- Background (fast engine) games don't model base champion strength; meta win rates use only full-sim tiers, which `patchStats` already filters to.
- Early in a season (`W.games` pruned) the read falls back to `W.patch.prior` then 0.5.
