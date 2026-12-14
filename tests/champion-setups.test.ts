/**
 * Champion setups: Cairn Toss (Brannoch W), Tailwind's Updraft (Ves W), Seawall pull-in (Ostra R),
 * and the Reed Curtain wall pin (any displacement into an enemy wall). Scripted, AI off, deterministic.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONSTANTS, defaultEvenConfig, evenOvrConfig, simulate } from "../sim/index.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { abilityFor } from "../sim/ability_mods.js";
import { pickThrowAlly } from "../sim/wave2.js";
import type { MatchConfig, SimEvent, UnitId } from "../sim/types.js";

type Spot = { champ: string; x: number; y: number; level?: number; hp?: number };
type Cast = { tick: number; src: UnitId; skill: "Q" | "W" | "R"; target?: UnitId; aim?: [number, number] };

const ALL: UnitId[] = [
  "blue:top", "blue:jungle", "blue:mid", "blue:adc", "blue:support",
  "red:top", "red:jungle", "red:mid", "red:adc", "red:support",
] as UnitId[];

function run(spots: Partial<Record<UnitId, Spot>>, casts: Cast[], T: number, extra: Partial<MatchConfig> = {}) {
  const overrides: NonNullable<MatchConfig["unit_overrides"]> = {};
  for (const id of ALL) {
    const s = spots[id];
    overrides[id] = s
      ? { champ: s.champ, x: s.x, y: s.y, level: s.level ?? 7, hp: s.hp ?? 6000, spawn_shield_until: 0, auto_next_start_t: 999 }
      : { x: id.startsWith("blue") ? 1.5 : 22.5, y: 1.5, spawn_shield_until: 0, auto_next_start_t: 999 };
  }
  const cfg: MatchConfig = {
    ...defaultEvenConfig(20261214),
    ai_enabled: false,
    forced_clock_end: true,
    constants: { MATCH_T: T },
    kit_patch: SANDBOX_KIT_PATCH,
    debug_pos: true,
    unit_overrides: overrides,
    scripted_casts: casts.map((k) => ({
      tick: k.tick,
      source_id: k.src,
      skill: k.skill,
      ...(k.target ? { target_id: k.target } : {}),
      ...(k.aim ? { aim_x: k.aim[0], aim_y: k.aim[1] } : {}),
      force_hit: true,
    })),
    ...extra,
  };
  const r = simulate(cfg);
  const ev = r.events;
  return {
    r,
    ev,
    of: (type: string) => ev.filter((e) => e.type === type),
    posAt: (id: UnitId, tick: number) => ev.filter((e) => e.type === "pos" && e.unit_id === id && e.tick === tick).pop(),
    ccOn: (id: UnitId, kind: string) => ev.filter((e) => e.type === "status_apply" && e.target_id === id && e.kind === kind),
  };
}
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("Cairn Toss (Brannoch W)", () => {
  const bran = "blue:top" as UnitId;
  const ally = "blue:jungle" as UnitId;
  const foe = "red:mid" as UnitId;
  const foe2 = "red:adc" as UnitId;
  const spots = {
    [bran]: { champ: "brannoch", x: 12, y: 8 },
    [ally]: { champ: "huntress", x: 13, y: 8 },
    [foe]: { champ: "kerrig", x: 17.5, y: 8 },
    [foe2]: { champ: "calder", x: 18.3, y: 8.6 },
  };

  it("throws the ally to the target: ally moves, can't act in flight, enemies near the landing take damage + the patched knockup", () => {
    const t = run(spots, [
      { tick: 5, src: bran, skill: "W", target: foe },
      { tick: 8, src: ally, skill: "W", aim: [13, 9] }, // mid-flight: refused
    ], 3);
    const start = t.of("throw_start")[0]!;
    expect(start).toMatchObject({ source_id: bran, unit_id: ally });
    const land = t.of("throw_land")[0]!;
    expect(Number(land.t) - Number(start.t)).toBeCloseTo(0.5, 5);
    expect(dist(land as any, { x: 17.5, y: 8 })).toBeLessThan(0.05);
    // Position is interpolated each tick: mid-flight pose is between start and landing; final pose is the landing.
    const sTick = Number(start.tick);
    const mid = t.posAt(ally, sTick + 2)!;
    expect(Number(mid.x)).toBeGreaterThan(13.5);
    expect(Number(mid.x)).toBeLessThan(17);
    expect(dist(t.posAt(ally, sTick + 6)! as any, { x: 17.5, y: 8 })).toBeLessThan(0.05);
    // Cannot act while airborne.
    expect(t.of("cast_start").filter((e) => e.unit_id === ally).length).toBe(0);
    // Brannoch did not dash.
    expect(dist(t.posAt(bran, sTick + 6)! as any, { x: 12, y: 8 })).toBeLessThan(0.05);
    // Both enemies within 1.5 of the landing point: damage + 0.75 s knockup credited to Brannoch.
    for (const f of [foe, foe2]) {
      const ku = t.ccOn(f, "knockup");
      expect(ku.length).toBe(1);
      expect(ku[0]).toMatchObject({ source_id: bran, raw_duration: 0.75 });
      expect(t.of("hit").some((h) => h.target_id === f && h.source_id === bran && h.skill_id === "Cairn Toss")).toBe(true);
    }
  });

  it("no ally in reach: falls back to the old dash (Brannoch moves, knocks the target up) and the old 3.5 reach", () => {
    const noAlly = { ...spots, [ally]: { champ: "huntress", x: 12, y: 11 } }; // 3 tiles away: out of the 2.5 ally reach
    const near = run({ ...noAlly, [foe]: { champ: "kerrig", x: 15, y: 8 } }, [{ tick: 5, src: bran, skill: "W", target: foe }], 3);
    expect(near.of("throw_start").length).toBe(0);
    expect(dist(near.posAt(bran, 25)! as any, { x: 12, y: 8 })).toBeGreaterThan(2); // dashed
    expect(near.ccOn(foe, "knockup").length).toBe(1);
    // 5.5 away is only castable with a throwable ally.
    expect(run(noAlly, [{ tick: 5, src: bran, skill: "W", target: foe }], 2).of("cast_start").length).toBe(0);
  });

  it("reach is 6 with a throwable ally and 3.5 without", () => {
    const withAlly = run(spots, [{ tick: 5, src: bran, skill: "W", target: foe }], 1);
    expect(withAlly.of("cast_start").length).toBe(1);
    const far = { ...spots, [foe]: { champ: "kerrig", x: 18.5, y: 8 } };
    expect(run(far, [{ tick: 5, src: bran, skill: "W", target: foe }], 1).of("cast_start").length).toBe(0);
  });

  it("ally pick: R-ready first, else highest damage; sanctuary and <35% HP allies are skipped", () => {
    const t = run({ ...spots, "blue:mid": { champ: "ysol", x: 11, y: 8 } as Spot }, [], 0.3);
    const st = t.r.state;
    const b = st.units.find((u) => u.id === bran)!;
    const ab = abilityFor(b, "W");
    const c = DEFAULT_CONSTANTS;
    const hunt = st.units.find((u) => u.id === ally)!;
    const ysol = st.units.find((u) => u.id === "blue:mid")!;
    hunt.cd_r = 30; // not ready
    ysol.cd_r = 0;
    ysol.level = 7;
    expect(pickThrowAlly(st, b, ab, c)?.id).toBe(ysol.id); // R ready wins
    ysol.cd_r = 30;
    const stronger = hunt.stats.atk + hunt.stats.pow >= ysol.stats.atk + ysol.stats.pow ? hunt : ysol;
    expect(pickThrowAlly(st, b, ab, c)?.id).toBe(stronger.id); // else highest damage
    stronger.hp = stronger.max_hp * 0.34;
    expect(pickThrowAlly(st, b, ab, c)?.id).not.toBe(stronger.id); // low HP skipped
    const other = stronger === hunt ? ysol : hunt;
    other.hp = other.max_hp * 0.2;
    expect(pickThrowAlly(st, b, ab, c)).toBeNull();
    other.hp = other.max_hp;
    other.x = c.SANCTUARY_BLUE_X[0]! + 0.5;
    other.y = 8;
    b.x = other.x + 1;
    b.y = other.y;
    expect(pickThrowAlly(st, b, ab, c)?.id).not.toBe(other.id); // allies in the sanctuary are not thrown
  });
});

describe("Tailwind: Updraft (Ves W)", () => {
  const ves = "blue:support" as UnitId;
  const leaper = "blue:top" as UnitId;
  const foe = "red:mid" as UnitId;
  const foe2 = "red:adc" as UnitId;
  const spots = {
    [ves]: { champ: "ves", x: 4, y: 9.5 },
    [leaper]: { champ: "mott", x: 4, y: 8 },
    [foe]: { champ: "kerrig", x: 12, y: 8 }, // 8 tiles away: beyond Pounce's 4.5, within the doubled 9
    [foe2]: { champ: "calder", x: 12.8, y: 8.5 },
  };
  const W = (tick: number): Cast => ({ tick, src: ves, skill: "W", target: leaper });
  const Q = (tick: number): Cast => ({ tick, src: leaper, skill: "Q", target: foe });

  it("without Updraft the dash is out of range", () => {
    expect(run(spots, [Q(6)], 2).of("cast_start").filter((e) => e.unit_id === leaper).length).toBe(0);
  });

  it("doubles the next dash and knocks up around the landing, credited to Ves", () => {
    const t = run(spots, [W(3), Q(8)], 3);
    expect(t.of("updraft_grant")[0]).toMatchObject({ source_id: ves, unit_id: leaper, duration_s: 4 });
    expect(t.of("cast_start").filter((e) => e.unit_id === leaper).length).toBe(1);
    expect(dist(t.posAt(leaper, 25)! as any, { x: 12, y: 8 })).toBeLessThan(0.6); // travelled ~8 > 4.5
    for (const f of [foe, foe2]) {
      const ku = t.ccOn(f, "knockup");
      expect(ku.length).toBe(1);
      expect(ku[0]).toMatchObject({ source_id: ves, raw_duration: 0.5 });
    }
    expect(t.of("updraft_land").length).toBe(1);
  });

  it("is consumed once: a second leap does not knock up again", () => {
    // Mott R (streak, 5.5) right after the boosted Q: back at normal range, no second landing.
    const t = run(spots, [W(3), Q(8), { tick: 20, src: leaper, skill: "R", target: foe }], 3);
    expect(t.of("updraft_land").length).toBe(1);
    expect(t.of("cast_start").filter((e) => e.unit_id === leaper && e.skill_id === "Lights Out").length).toBe(1);
    expect(t.ccOn(foe, "knockup").length).toBe(1);
  });

  it("expires after 4 s", () => {
    // Granted at ~0.3 s: usable at 4.0 s, gone by 4.5 s.
    expect(run(spots, [W(1), Q(40)], 4.2).of("cast_start").filter((e) => e.unit_id === leaper).length).toBe(1);
    expect(run(spots, [W(1), Q(46)], 4.8).of("cast_start").filter((e) => e.unit_id === leaper).length).toBe(0);
  });
});

describe("Seawall pull-in (Ostra R)", () => {
  it("pulls enemies inside the ring to within 1.0 of the centre and keeps the slow", () => {
    const ostra = "blue:support" as UnitId;
    const spots = {
      [ostra]: { champ: "ostra", x: 12, y: 8 },
      "red:mid": { champ: "kerrig", x: 14.7, y: 8 },
      "red:adc": { champ: "calder", x: 12, y: 10.6 },
      "red:top": { champ: "garrow", x: 16, y: 8 }, // outside: untouched
    } as Record<UnitId, Spot>;
    const t = run(spots, [{ tick: 3, src: ostra, skill: "R" }], 2);
    const sp = t.of("seawall_pull")[0]!;
    expect(sp.pulled).toBe(2);
    for (const f of ["red:mid", "red:adc"] as UnitId[]) {
      const p = t.posAt(f, 12)!;
      expect(dist(p as any, { x: 12, y: 8 })).toBeLessThanOrEqual(1.0 + 1e-6);
      expect(t.ccOn(f, "slow").length).toBe(1);
    }
    expect(dist(t.posAt("red:top" as UnitId, 12)! as any, { x: 16, y: 8 })).toBeLessThan(0.05);
  });
});

describe("Wall pin (Reed Curtain)", () => {
  // Red Fenwick raises a wall at x=16 (vertical, y 6..10); red Ostra shoves blue:mid east into it.
  const fen = "red:support" as UnitId;
  const shover = "red:top" as UnitId;
  const victim = "blue:mid" as UnitId;
  const spots = {
    [fen]: { champ: "fenwick", x: 21, y: 8 },
    [shover]: { champ: "ostra", x: 13.2, y: 8 },
    [victim]: { champ: "huntress", x: 14.5, y: 8 },
  };
  const casts: Cast[] = [
    { tick: 3, src: fen, skill: "R", aim: [16, 8] },
    { tick: 15, src: shover, skill: "Q", target: victim },
  ];

  it("knockback into an enemy wall stops at the wall and stuns 1.0 s, credited to the displacer", () => {
    const t = run(spots, casts, 4);
    const pin = t.of("wall_pin")[0]!;
    expect(pin).toMatchObject({ unit_id: victim, source_id: shover });
    expect(Number(pin.x)).toBeLessThan(15.4); // stopped at the wall face (x=16 - 0.25 - 0.4 = 15.35)
    expect(Number(pin.x)).toBeGreaterThan(14.9); // but did move
    const stun = t.ccOn(victim, "stun");
    expect(stun.length).toBe(1);
    expect(stun[0]).toMatchObject({ source_id: shover, raw_duration: 1.0 });
  });

  it("own-team wall does not pin", () => {
    const own = { ...spots, [fen]: { champ: "fenwick", x: 8, y: 8 } };
    // Blue Fenwick raises the wall at x=16 from the west; the victim is blue, shoved by red Ostra.
    const t = run(
      { ...own, [fen]: undefined as never, "blue:support": { champ: "fenwick", x: 10.5, y: 8 } },
      [{ tick: 3, src: "blue:support" as UnitId, skill: "R", aim: [16, 8] }, { tick: 15, src: shover, skill: "Q", target: victim }],
      4,
    );
    expect(t.of("wall_pin").length).toBe(0);
    expect(t.ccOn(victim, "stun").length).toBe(0);
    expect(Number(t.posAt(victim, 30)!.x)).toBeGreaterThan(15.5); // walked through
  });

  it("applies to any displacement source: Seawall pull-in drags an enemy into an enemy wall", () => {
    // Blue Ostra's ring pulls red:mid west toward its centre across blue:support's... wall owned by blue.
    const t = run(
      {
        "blue:top": { champ: "ostra", x: 10, y: 8 },
        "blue:support": { champ: "fenwick", x: 7, y: 8 },
        "red:mid": { champ: "kerrig", x: 12.5, y: 8 },
      } as Record<UnitId, Spot>,
      [
        { tick: 3, src: "blue:support" as UnitId, skill: "R", aim: [11.5, 8] },
        { tick: 15, src: "blue:top" as UnitId, skill: "R" },
      ],
      4,
    );
    expect(t.of("wall_pin")[0]).toMatchObject({ unit_id: "red:mid", source_id: "blue:top" });
    expect(t.ccOn("red:mid" as UnitId, "stun").length).toBe(1);
  });
});

describe("determinism with all four champions in play", () => {
  it("same seed twice gives the same digest", () => {
    const cfg = (): MatchConfig => ({
      ...evenOvrConfig(31),
      objectives: { mode: "points" },
      teamfight: { ...TEAMFIGHT_R3 },
      attr_scaling: true,
      constants: { ...SANDBOX_CONSTANTS },
      kit_patch: SANDBOX_KIT_PATCH,
      unit_overrides: {
        "blue:top": { champ: "brannoch" },
        "blue:support": { champ: "ves" },
        "red:top": { champ: "ostra" },
        "red:support": { champ: "fenwick" },
      },
    });
    const a = simulate(cfg());
    const b = simulate(cfg());
    expect(a.digest).toBe(b.digest);
    expect(a.events.length).toBeGreaterThan(1000);
    const types = new Set(a.events.map((e: SimEvent) => e.type));
    expect(types.has("cast_start")).toBe(true);
  });
});

describe("AI aims displacement into an allied Reed Curtain", () => {
  // Blue Fenwick's wall stands at x=16 (y 5..11). Blue Ves's Gust (cone, 1.5 knockback) is ready;
  // red:mid (x about 14 by the time the wall stands) would be shoved into it, red:jungle (nearer) would not reach it.
  const kb = "blue:top" as UnitId;
  const near = "red:jungle" as UnitId;
  const pinnable = "red:mid" as UnitId;
  const spots = {
    [kb]: { champ: "ves", x: 12.5, y: 8.6 },
    "blue:support": { champ: "fenwick", x: 11, y: 8 },
    [near]: { champ: "huntress", x: 12, y: 9.8, level: 1 },
    [pinnable]: { champ: "huntress", x: 13.4, y: 8, level: 1 },
  } as Record<UnitId, Spot>;
  // Seed 1: the AI Gust passes its skillshot roll (a miss would not displace anyone).
  const base = { ai_enabled: true, seed: 1, teamfight: { ...TEAMFIGHT_R3 } } as Partial<MatchConfig>;
  it("with an active allied wall the knockback is aimed at the enemy it pins", () => {
    const t = run(spots, [{ tick: 1, src: "blue:support" as UnitId, skill: "R", aim: [16, 8] }], 6, base);
    expect(t.of("cast_start").find((e) => e.unit_id === kb && e.skill_id === "Gust")).toMatchObject({ target_id: pinnable });
    expect(t.of("wall_pin")[0]).toMatchObject({ unit_id: pinnable, source_id: kb });
  });

  it("without a wall no pin happens (behaviour as before)", () => {
    const t = run(spots, [], 6, base);
    expect(t.of("wall_pin").length).toBe(0);
    expect(t.of("cast_start").some((e) => e.unit_id === kb && e.skill_id === "Gust")).toBe(true); // still casts Gust, just unaimed
  });
});
