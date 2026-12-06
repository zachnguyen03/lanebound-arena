# Unified match performance rating

Branch: `feature/unified-rating`

## Problem

Fake Career matches assigned player ratings from a normal-random `z` value plus
a small win bonus. That meant a 0/10/0 player could win MVP while the player who
actually carried the map got an ordinary score. The Manager already had a
role-relative formula that used K/D/A, damage share, healing, objective time and
the match result, but Career did not share it.

## Feature

- Add `ratingForPlayer()` to `@lanebound/match-contract`.
- Share one formula between Manager and fake Career matches.
- Keep source-specific role tables because Manager and fake matches use
  different stat scales. The formula and semantics are shared; the means are not.
- Normalize contract slots (`top`, `adc`, etc.) and Manager roles
  (`Top`, `Carry`, etc.) to the same role names.
- In fake matches, derive ratings from the same stats the box score already
  shows. `z` remains in the contract as deterministic performance noise and tie
  breaker, but it no longer drives the rating.
- Validate ratings as a finite number from 1 through 10.

## Implementation

- `packages/match-contract/src/rating.ts` owns the shared formula.
- `apps/manager/js/engine.ts` calls the shared formula with the measured
  Manager role table.
- `packages/career/src/fake.ts` calls the same formula with a fake-specific
  role table centred on the existing fake stat ranges.
- `packages/match-contract/src/validate.ts` rejects ratings outside 1-10.

## Tests

- `packages/career/src/unified-rating.test.ts`
  - Better damage improves the rating within the same role.
  - A win adds one full rating point before clamping.
  - `adc` and `Carry` map to the same role.
  - Every fake-match rating matches the shared formula.
  - Out-of-range ratings are rejected.
- `packages/career/src/c2.test.ts`
  - Golden Career save digest updated for the new honest ratings.
  - Cross-process save generation fixed to invoke TypeScript through the
    package-local TSX entry point instead of the Windows-only shim.
- `packages/career/src/play.ts`
  - A "keep existing signature" decision now covers later award signatures for
    the same player in the same season, so a Split/Finals double award no longer
    opens a second prompt after the player explicitly chose to keep the first.

## Player-visible outcome

Fake Career MVPs, Split MVP awards and performance recaps now reflect the
actual match stats instead of random noise.
