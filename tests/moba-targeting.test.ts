/** Nobody starts a cast or an attack on what their team cannot see. */
import { describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ casts: 0, attacks: { champion: 0, minion: 0, structure: 0 }, unseen: [] as string[] }));

vi.mock("../sim/moba/combat.js", async (original) => {
  const real = await original<typeof import("../sim/moba/combat.js")>();
  const { isPointVisible } = await import("../sim/moba/vision.js");
  type Real = typeof real;
  type State = Parameters<Real["castAbility"]>[0];
  type Actor = Parameters<Real["launchAttack"]>[1];
  const hidden = (state: State, by: Actor, at: Actor) =>
    at.team !== by.team && at.kind !== "structure" && !isPointVisible(state, by.team, at.x, at.y);
  return {
    ...real,
    castAbility: ((state, caster, skill, targetId, hooks, aimAt) => {
      const target = targetId ? real.findActor(state, targetId) : null;
      const blind = target ? hidden(state, caster, target) : false;
      const started = real.castAbility(state, caster, skill, targetId, hooks, aimAt);
      if (started && target && target.team !== caster.team) {
        log.casts += 1;
        if (blind) log.unseen.push(`t=${state.t} ${caster.id} ${skill} at ${target.id}`);
      }
      return started;
    }) satisfies Real["castAbility"],
    launchAttack: ((state, source, target, raw, hooks) => {
      log.attacks[source.kind] += 1;
      if (hidden(state, source, target)) log.unseen.push(`t=${state.t} ${source.id} attacks ${target.id}`);
      return real.launchAttack(state, source, target, raw, hooks);
    }) satisfies Real["launchAttack"],
  };
});

const { castAbility, createInitialState, defaultMobaConfig, runMoba } = await import("../sim/moba/index.js");

describe("targets the team cannot see", () => {
  it("refuses a skill at an enemy out of sight and keeps its cooldown", () => {
    const state = createInitialState(defaultMobaConfig(7));
    const caster = state.champions.find((c) => c.id === "blue:top")!;
    const enemy = state.champions.find((c) => c.id === "red:top")!;
    Object.assign(caster, { champ: "saelo", level: 5 });
    const hooks = {
      emit: () => undefined,
      onChampionDeath: () => undefined,
      onMinionDeath: () => undefined,
      onStructureDeath: () => undefined,
      onChampionHitChampion: () => undefined,
      onRecallInterrupted: () => undefined,
    };
    // Each still stands by its own fountain.
    expect(castAbility(state, caster, "Q", enemy.id, hooks)).toBe(false);
    expect(state.pendingCasts).toEqual([]);
    expect(caster.cds.Q).toBe(0);
  });

  it("are never cast at or attacked over a whole match", () => {
    runMoba(defaultMobaConfig(), { noFrames: true });
    expect(log.casts).toBeGreaterThan(100);
    for (const n of Object.values(log.attacks)) expect(n).toBeGreaterThan(20);
    expect(log.unseen.slice(0, 8), `${log.unseen.length} blind starts`).toEqual([]);
  }, 120_000);
});
