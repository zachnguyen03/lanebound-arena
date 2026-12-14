/**
 * Gamble v2 Tilt Proof effects: respawn_mult (halved respawn) and respawn_surge (R ready + free casts for 4 s after respawn).
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { beginCast } from "../sim/cast.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { emptyStatus } from "../sim/status.js";
import type { CardEffect, CardSpec } from "../sim/cards.js";

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
const arena = (seed: number) => ({
  ...evenOvrConfig(seed),
  objectives: { mode: "points" as const },
  teamfight: { ...TEAMFIGHT_R3 },
  attr_scaling: true as const,
  constants: { ...SANDBOX_CONSTANTS },
  kit_patch: SANDBOX_KIT_PATCH,
});
const run = (seed: number, blue: CardSpec[]) => simulate({ ...arena(seed), cards: { blue, red: [] } });
const FX = (extra: CardEffect[] = []): CardEffect[] => [
  { stat: "respawn_mult", v: -0.5, target: "owner", dur: 1e9 },
  { stat: "respawn_surge", v: 4, target: "owner", dur: 1e9 },
  ...extra,
];
const timed = (effects: CardEffect[]): CardSpec => ({ id: "tp", owner: "jungle", trigger: { on: "time", t: 1 }, effects });
const deaths = (r: ReturnType<typeof run>) =>
  r.events.filter((e) => e.type === "death" && e.unit_id === "blue:jungle");

describe("Tilt Proof effects", () => {
  it("halves the holder's respawn delay (+ respawn_add applies after the multiplier)", () => {
    let checked = 0;
    for (const seed of SEEDS) {
      const base = deaths(run(seed, []))[0];
      for (const add of [0, 3]) {
        const d = deaths(run(seed, [timed(FX(add ? [{ stat: "respawn_add", v: add, target: "owner", dur: 1e9 }] : []))]))[0];
        if (!base || !d) continue;
        expect(d.t).toBe(base.t);
        expect((d.respawn_at as number) - d.t).toBeCloseTo(((base.respawn_at as number) - base.t) * 0.5 + add, 9);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  // Holder takes x6 damage so it dies repeatedly; scan seeds for runs that END inside a post-respawn window / while dead.
  const fragile = (): CardSpec => timed(FX([{ stat: "taken", v: 5, target: "owner", dur: 1e9 }]));
  const endStates = SEEDS.map((seed) => {
    const r = run(seed, [fragile()]);
    const u = r.state.units.find((x) => x.id === "blue:jungle")!;
    const rs = r.events.filter((e) => e.type === "respawn" && e.unit_id === "blue:jungle").pop();
    const dth = deaths(r).pop();
    return { r, u, rs, dth };
  });

  it("at the respawn tick cd_r is 0 and the window is t+4 (alive inside the window)", () => {
    let n = 0;
    for (const { r, u, rs, dth } of endStates) {
      if (!u.alive || !rs || rs.t <= dth!.t || r.state.t >= rs.t + 4) continue;
      n++;
      // In-window casts keep cd 0, so cd_r stays 0 only if the respawn reset it.
      expect(u.cd_r).toBe(0);
      expect(u.free_cast_until).toBe(rs.t + 4);
    }
    expect(n).toBeGreaterThan(0);
  });

  it("dying inside the window clears it (no carry into the next life)", () => {
    let n = 0;
    for (const { u, rs, dth } of endStates) {
      // Died after a respawn (inside the window or not) and still dead at the end: a stale window would still be set.
      if (u.alive || !rs || !dth || dth.t <= rs.t) continue;
      n++;
      expect(u.free_cast_until).toBeUndefined();
    }
    expect(n).toBeGreaterThan(0);
  });

  it("beginCast leaves cooldown 0 inside the window and full cooldown after it", () => {
    const r = run(1, [timed(FX())]);
    const u = r.state.units.find((x) => x.id === "blue:jungle")!;
    const c = DEFAULT_CONSTANTS;
    const fire = (skill: "Q" | "W" | "R", t: number) => {
      r.state.t = t;
      u.alive = true;
      u.hp = u.max_hp;
      u.status = emptyStatus(0);
      u.cast_left = 0;
      u.cast_skill = null;
      u.cd_q = u.cd_w = u.cd_r = 0;
      u.spawn_shield_until = 0;
      u.level = 18;
      u.channel = undefined;
      const foe = r.state.units.find((x) => x.team !== u.team)!;
      foe.alive = true;
      foe.hp = foe.max_hp;
      foe.status = emptyStatus(0);
      foe.x = u.x + 1;
      foe.y = u.y;
      beginCast(r.state, { t, source_id: u.id, skill, target_id: foe.id, aim_x: foe.x, aim_y: foe.y } as never, c, () => {});
      expect(u.cast_skill).toBe(skill); // cast actually started
      return u[skill === "Q" ? "cd_q" : skill === "W" ? "cd_w" : "cd_r"];
    };
    u.free_cast_until = 104;
    for (const s of ["Q", "W", "R"] as const) {
      expect(fire(s, 100.5)).toBe(0);
      expect(fire(s, 104.1)).toBeGreaterThan(0);
    }
  });
});
