import { describe, expect, it } from "vitest";
import { activeEffectsAt, ReplayEngine } from "./replay";
import type { SimEvent } from "./types";

function ev(
  partial: Partial<SimEvent> & { type: string; tick: number; seq: number },
): SimEvent {
  return {
    t: partial.tick / 10,
    ...partial,
  };
}

const lineup: SimEvent = ev({
  type: "match_start",
  tick: 0,
  seq: 0,
  seed: 20261122,
  blue_lineup: ["brannoch", "sedge", "kerrig", "huntress", "ysol"],
  red_lineup: ["rhedan", "tolle", "helvar", "maelis", "saelo"],
});

describe("ReplayEngine skill VFX intervals", () => {
  it("telegraph appears for cast_time and expires", () => {
    const events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 27,
        seq: 1,
        unit_id: "blue:mid",
        skill_id: "Latch Line",
        cast_time: 0.3,
        target_id: "red:mid",
        x: 18,
        y: 8,
      }),
      // Extends maxTick so we can scrub past the cast window.
      ev({ type: "xp_gain", tick: 40, seq: 2, unit_id: "blue:mid", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const during = eng.stateAt(27);
    const active = activeEffectsAt(during.effects, during.t);
    expect(active.telegraphs).toHaveLength(1);
    expect(active.telegraphs[0]!.skillId).toBe("Latch Line");
    expect(active.telegraphs[0]!.skillKey).toBe("Q");
    expect(active.skillTags[0]!.skillName).toBe("Latch Line");
    expect(active.telegraphs[0]!.endsAt).toBeCloseTo(2.7 + 0.3, 5);

    const after = eng.stateAt(31); // t=3.1 > 3.0
    expect(activeEffectsAt(after.effects, after.t).telegraphs).toHaveLength(0);
  });

  it("cast_cancel removes the telegraph immediately", () => {
    const events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:mid",
        skill_id: "Latch Line",
        cast_time: 0.5,
        x: 12,
        y: 8,
      }),
      ev({
        type: "cast_cancel",
        tick: 12,
        seq: 2,
        unit_id: "blue:mid",
        skill_id: "Latch Line",
        reason: "silence",
      }),
    ];
    const eng = new ReplayEngine(events);
    expect(
      activeEffectsAt(eng.stateAt(11).effects, 1.1).telegraphs,
    ).toHaveLength(1);
    const atCancel = eng.stateAt(12);
    expect(
      activeEffectsAt(atCancel.effects, atCancel.t).telegraphs,
    ).toHaveLength(0);
  });

  it("scrubbing backward and forward yields the same active set", () => {
    const events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 50,
        seq: 1,
        unit_id: "red:support",
        skill_id: "Still Hour",
        cast_time: 0.7,
        x: 10,
        y: 8,
      }),
      ev({
        type: "status_apply",
        tick: 60,
        seq: 2,
        source_id: "red:support",
        target_id: "blue:mid",
        kind: "slow",
        applied_duration: 1.2,
        raw_duration: 1.2,
      }),
      ev({
        type: "status_expire",
        tick: 72,
        seq: 3,
        target_id: "blue:mid",
        kind: "slow",
      }),
      ev({ type: "xp_gain", tick: 90, seq: 4, unit_id: "blue:mid", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    // Mid-cast + mid-ult-pulse: pulse lasts 0.28s from t=5.0; tick 52 = 5.2.
    const forward = activeEffectsAt(eng.stateAt(52).effects, 5.2);
    expect(forward.ultPulses).toHaveLength(1);
    expect(forward.telegraphs).toHaveLength(1);
    eng.stateAt(80);
    const scrubbed = activeEffectsAt(eng.stateAt(52).effects, 5.2);
    expect(scrubbed.telegraphs.map((t) => t.id)).toEqual(
      forward.telegraphs.map((t) => t.id),
    );
    expect(scrubbed.ultPulses).toHaveLength(1);

    const midStatus = activeEffectsAt(eng.stateAt(65).effects, 6.5);
    expect(midStatus.statuses.some((s) => s.kind === "slow")).toBe(true);
    const afterExpire = activeEffectsAt(eng.stateAt(72).effects, 7.2);
    expect(afterExpire.statuses.some((s) => s.kind === "slow")).toBe(false);
  });

  it("projectile_spawn tracks flight until land_t", () => {
    const events = [
      lineup,
      ev({
        type: "pos",
        tick: 828,
        seq: 1,
        unit_id: "red:jungle",
        x: 14,
        y: 8,
      }),
      ev({
        type: "projectile_spawn",
        tick: 828,
        seq: 2,
        proj_id: "tolleR:red:jungle:828",
        unit_id: "red:jungle",
        skill_id: "Upwelling",
        x: 15.8,
        y: 8.0,
        land_t: 83.6,
      }),
      ev({ type: "xp_gain", tick: 850, seq: 3, unit_id: "red:jungle", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const mid = activeEffectsAt(eng.stateAt(832).effects, 83.2);
    expect(mid.projectiles).toHaveLength(1);
    const p = mid.projectiles[0]!;
    expect(p.projId).toBe("tolleR:red:jungle:828");
    expect(p.toX).toBeCloseTo(15.8, 5);
    expect(p.endedAt).toBeCloseTo(83.6, 5);
    const done = activeEffectsAt(eng.stateAt(837).effects, 83.7);
    expect(done.projectiles).toHaveLength(0);
  });

  it("keeps at most one skill tag per caster", () => {
    const events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:mid",
        skill_id: "Latch Line",
        cast_time: 0.3,
        x: 12,
        y: 8,
      }),
      ev({
        type: "cast_start",
        tick: 12,
        seq: 2,
        unit_id: "blue:mid",
        skill_id: "Spool Cut",
        cast_time: 0.28,
        x: 12,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 40, seq: 3, unit_id: "blue:mid", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const mid = activeEffectsAt(eng.stateAt(12).effects, 1.2);
    const tags = mid.skillTags.filter((t) => t.unitId === "blue:mid");
    expect(tags).toHaveLength(1);
    expect(tags[0]!.skillName).toBe("Spool Cut");
    expect(mid.casterFlashes.some((f) => f.unitId === "blue:mid")).toBe(true);
  });

  it("Sedge Q Lantern Sweep uses the authored sedge-lantern-sweep strip", () => {
    const events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:jungle",
        skill_id: "Lantern Sweep",
        cast_time: 0.28,
        x: 12,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:jungle", amount: 1 }),
    ];
    const s = new ReplayEngine(events).stateAt(11);
    const tel = activeEffectsAt(s.effects, s.t).telegraphs.find((t) => t.unitId === "blue:jungle");
    expect(tel?.groundFx).toBe("sedge-lantern-sweep");
    const strip = s.effects.skillStrips.find((x) => x.champ === "sedge");
    expect(strip?.slug).toBe("sedge-lantern-sweep");
  });

  it("Tavi High Tide Q (cast_form field) uses the Tide Sweep ring recipe and radius 3.4", () => {
    const taviLineup = ev({
      type: "match_start",
      tick: 0,
      seq: 0,
      seed: 20261122,
      blue_lineup: ["brannoch", "sedge", "tavi", "huntress", "ysol"],
      red_lineup: ["rhedan", "tolle", "helvar", "maelis", "saelo"],
    });
    const events = [
      taviLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:mid",
        skill_id: "Brine Lash",
        cast_time: 0.28,
        cast_form: "field",
        x: 12,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:mid", amount: 1 }),
    ];
    const s = new ReplayEngine(events).stateAt(11);
    const tel = activeEffectsAt(s.effects, s.t).telegraphs.find((t) => t.unitId === "blue:mid");
    expect(tel?.kind).toBe("self");
    expect(tel?.groundFx).toBe("tavi-tide-sweep");
    expect(tel?.radius).toBeCloseTo(3.4, 5);
    const strip = s.effects.skillStrips.find((x) => x.champ === "tavi");
    expect(strip?.slug).toBe("tavi-tide-sweep");
    expect(strip?.followId).toBe("blue:mid");
    expect(strip?.radius).toBeCloseTo(3.4, 5);
  });

  it("Tavi Q outside High Tide keeps the Brine Lash cone recipe", () => {
    const taviLineup = ev({
      type: "match_start",
      tick: 0,
      seq: 0,
      seed: 20261122,
      blue_lineup: ["brannoch", "sedge", "tavi", "huntress", "ysol"],
      red_lineup: ["rhedan", "tolle", "helvar", "maelis", "saelo"],
    });
    const events = [
      taviLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:mid",
        skill_id: "Brine Lash",
        cast_time: 0.28,
        x: 14,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:mid", amount: 1 }),
    ];
    const s = new ReplayEngine(events).stateAt(11);
    const tel = activeEffectsAt(s.effects, s.t).telegraphs.find((t) => t.unitId === "blue:mid");
    expect(tel?.kind).toBe("cone");
    expect(tel?.groundFx).toBe("tavi-brine-lash");
    expect(s.effects.skillStrips.find((x) => x.champ === "tavi")?.slug).toBe("tavi-brine-lash");
  });

  it("Ysol Kiln Bell, Karmic Debt, and Great Vow use authored strips (no old ult)", () => {
    let events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:support",
        skill_id: "Kiln Bell",
        cast_time: 0.3,
        x: 14,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:support", amount: 1 }),
    ];
    let s = new ReplayEngine(events).stateAt(11);
    const caster = s.units["blue:support"]!;
    expect(s.effects.telegraphs[0]?.groundFx).toBe("ysol-kiln-bell");
    let strip = s.effects.skillStrips.find((x) => x.champ === "ysol");
    expect(strip?.slug).toBe("ysol-kiln-bell");
    expect(strip?.orient).toBe("along-aim");
    expect(strip?.followId).toBeNull();
    expect(strip?.layerOnly).toBe("ground");
    expect(strip?.x).toBeCloseTo(caster.x, 5);
    expect(strip?.y).toBeCloseTo(caster.y, 5);

    events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:support",
        skill_id: "Karmic Debt",
        cast_time: 0.3,
        x: 15,
        y: 9,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:support", amount: 1 }),
    ];
    s = new ReplayEngine(events).stateAt(11);
    strip = s.effects.skillStrips.find((x) => x.champ === "ysol");
    expect(strip?.slug).toBe("ysol-karmic-debt");
    expect(strip?.followId).toBeNull();
    expect(strip?.x).toBe(15);
    expect(strip?.y).toBe(9);
    expect(strip?.layerOnly).toBe("ground");

    events = [
      lineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:support",
        skill_id: "Great Vow",
        cast_time: 0.45,
        x: 0,
        y: 0,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:support", amount: 1 }),
    ];
    s = new ReplayEngine(events).stateAt(11);
    strip = s.effects.skillStrips.find((x) => x.champ === "ysol");
    expect(strip?.slug).toBe("ysol-great-vow");
    expect(strip?.followId).toBe("blue:support");
    expect(strip?.layerOnly).toBe("ground");
    expect(s.effects.ults.some((u) => u.champ === "ysol")).toBe(false);
  });

  it("Ysol Inner Peace halo loops on healed allies and air badges mark affected units", () => {
    const events = [
      lineup,
      ev({
        type: "dr_buff",
        tick: 30,
        seq: 1,
        unit_id: "blue:adc",
        source_id: "blue:support",
        skill_id: "Inner Peace",
        pct: 0.1,
        duration_s: 2,
      }),
      ev({
        type: "hit",
        tick: 30,
        seq: 2,
        source_id: "blue:support",
        target_id: "red:mid",
        skill_id: "Kiln Bell",
        hp_after: 900,
      }),
      ev({
        type: "weaken_apply",
        tick: 30,
        seq: 3,
        source_id: "blue:support",
        target_id: "red:adc",
        skill_id: "Karmic Debt",
        pct: 0.2,
        duration_s: 3.5,
      }),
      ev({
        type: "global_buff",
        tick: 30,
        seq: 4,
        source_id: "blue:support",
        skill_id: "Great Vow",
        targets: ["blue:support", "blue:adc"],
      }),
      ev({
        type: "heal",
        tick: 30,
        seq: 5,
        unit_id: "blue:adc",
        target_id: "blue:adc",
        source_id: "blue:support",
        skill_id: "Kiln Bell",
        applied: 10,
      }),
      ev({
        type: "dr_buff",
        tick: 40,
        seq: 6,
        unit_id: "blue:adc",
        source_id: "blue:support",
        skill_id: "Inner Peace",
        pct: 0.1,
        duration_s: 2,
      }),
      ev({ type: "xp_gain", tick: 60, seq: 7, unit_id: "blue:support", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const at31 = eng.stateAt(31);
    const active = activeEffectsAt(at31.effects, at31.t);
    const halos = active.skillStrips.filter((s) => s.slug === "ysol-inner-peace");
    expect(halos).toHaveLength(1);
    expect(halos[0]).toMatchObject({
      followId: "blue:adc",
      startedAt: 3,
      endsAt: 5,
    });

    const expectMark = (
      slug: string,
      followId: string,
      startedAt: number,
      endsAt: number,
    ) => {
      const s = active.skillStrips.find(
        (x) => x.slug === slug && x.followId === followId && x.layerOnly === "air",
      );
      expect(s).toBeDefined();
      expect(s!.startedAt).toBeCloseTo(startedAt, 5);
      expect(s!.endsAt).toBeCloseTo(endsAt, 5);
    };
    expectMark("ysol-kiln-bell", "red:mid", 2.7, 3.4);
    expectMark("ysol-kiln-bell", "blue:adc", 2.7, 3.4);
    expectMark("ysol-karmic-debt", "red:adc", 2.7, 3.7);
    expectMark("ysol-great-vow", "blue:support", 2.5, 3.7);
    expectMark("ysol-great-vow", "blue:adc", 2.5, 3.7);

    const at42 = eng.stateAt(42);
    const active42 = activeEffectsAt(at42.effects, at42.t);
    const refreshed = active42.skillStrips.filter(
      (s) => s.slug === "ysol-inner-peace" && s.followId === "blue:adc",
    );
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]).toMatchObject({ startedAt: 4, endsAt: 6 });
    const oldHalo = at42.effects.skillStrips.find((s) => s.id === "strip:inner-peace:1");
    expect(oldHalo?.endsAt).toBe(4);
  });

  it("Vashti Riptide Spin, Surge, and Tidal Wave use the reworked authored strips", () => {
    const vashtiLineup = ev({
      ...lineup,
      blue_lineup: ["vashti", "sedge", "kerrig", "huntress", "ysol"],
    });
    let events = [
      vashtiLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:top",
        skill_id: "Riptide Spin",
        cast_time: 0.2,
        x: 12,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:top", amount: 1 }),
    ];
    let s = new ReplayEngine(events).stateAt(11);
    expect(s.effects.telegraphs.find((t) => t.unitId === "blue:top")?.groundFx).toBe("vashti-riptide-ring");
    let strip = s.effects.skillStrips.find((x) => x.champ === "vashti");
    expect(strip?.slug).toBe("vashti-riptide-ring");
    expect(strip?.followId).toBe("blue:top");

    events = [
      vashtiLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:top",
        skill_id: "Surge",
        cast_time: 0.15,
        target_id: "red:mid",
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:top", amount: 1 }),
    ];
    s = new ReplayEngine(events).stateAt(11);
    const caster = s.units["blue:top"]!;
    strip = s.effects.skillStrips.find((x) => x.champ === "vashti");
    expect(strip?.slug).toBe("vashti-wavecrest");
    expect(strip?.orient).toBe("along-aim");
    expect(strip?.followId).toBeNull();
    expect(strip?.layerOnly).toBeUndefined();
    expect(strip?.x).toBeCloseTo(caster.x, 5);
    expect(strip?.y).toBeCloseTo(caster.y, 5);

    events = [
      vashtiLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:top",
        skill_id: "Tidal Wave",
        cast_time: 0.4,
        x: 18,
        y: 8,
      }),
      ev({ type: "xp_gain", tick: 30, seq: 2, unit_id: "blue:top", amount: 1 }),
    ];
    s = new ReplayEngine(events).stateAt(11);
    strip = s.effects.skillStrips.find((x) => x.champ === "vashti");
    expect(strip?.slug).toBe("vashti-tidal-wave");
    expect(strip?.orient).toBe("along-aim");
    expect(strip?.followId).toBeNull();
    expect(strip?.layerOnly).toBeUndefined();
    expect(s.effects.ults.some((u) => u.champ === "vashti")).toBe(false);
  });

  it("Vashti tide zones persist across casts and Undertow heal pulses use the tide variant", () => {
    const vashtiLineup = ev({
      ...lineup,
      blue_lineup: ["vashti", "sedge", "kerrig", "huntress", "ysol"],
    });
    const events = [
      vashtiLineup,
      ev({
        type: "tide_zone_start",
        tick: 20,
        seq: 1,
        unit_id: "blue:top",
        skill_id: "Riptide Spin",
        kind: "tide_pool",
        x: 10,
        y: 8,
        radius: 2,
        duration_s: 2.5,
        until: 5,
      }),
      ev({
        type: "tide_zone_start",
        tick: 20,
        seq: 2,
        unit_id: "blue:top",
        skill_id: "Tidal Wave",
        kind: "tidal_wave",
        x0: 10,
        y0: 8,
        x1: 19,
        y1: 8,
        half_width: 1.7,
        width: 3.4,
        duration_s: 2.5,
        until: 5,
      }),
      ev({
        type: "cast_start",
        tick: 21,
        seq: 3,
        unit_id: "blue:top",
        skill_id: "Riptide Spin",
        cast_time: 0.2,
        x: 10,
        y: 8,
      }),
      ev({
        type: "heal",
        tick: 30,
        seq: 4,
        unit_id: "blue:top",
        source_id: "blue:top",
        target_id: "blue:top",
        skill_id: "Undertow",
        raw: 100,
        applied: 100,
        tide: false,
      }),
      ev({
        type: "heal",
        tick: 31,
        seq: 5,
        unit_id: "blue:top",
        source_id: "blue:top",
        target_id: "blue:top",
        skill_id: "Undertow",
        raw: 140,
        applied: 140,
        tide: true,
      }),
      ev({ type: "xp_gain", tick: 40, seq: 6, unit_id: "blue:top", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const at25 = eng.stateAt(25);
    const active = activeEffectsAt(at25.effects, at25.t);
    const pool = active.skillStrips.find((x) => x.slug === "vashti-tide-pool");
    expect(pool).toMatchObject({ layerOnly: "ground", persistent: true, followId: null });
    expect(pool?.x).toBe(10);
    expect(pool?.endsAt).toBeCloseTo(5, 5);
    const corridor = active.skillStrips.find((x) => x.slug === "vashti-flooded-current");
    expect(corridor).toMatchObject({
      orient: "along-aim",
      layerOnly: "ground",
      persistent: true,
      followId: null,
      aimX: 19,
      aimY: 8,
    });
    expect(corridor?.endsAt).toBeCloseTo(5, 5);

    const at32 = eng.stateAt(32);
    const healStrips = at32.effects.skillStrips.filter(
      (x) => x.champ === "vashti" && x.slug.startsWith("vashti-undertow"),
    );
    expect(healStrips.map((x) => x.slug).sort()).toEqual([
      "vashti-undertow",
      "vashti-undertow-tide",
    ]);
  });

  it("Pell rework: Brace loop, Rhythm stack frames/reset, and Skip Shot ricochet use authored strips", () => {
    const pellLineup = ev({
      ...lineup,
      blue_lineup: ["brannoch", "sedge", "kerrig", "pell", "ysol"],
    });
    const events = [
      pellLineup,
      ev({
        type: "cast_start",
        tick: 25,
        seq: 1,
        unit_id: "blue:adc",
        skill_id: "Brace",
        cast_time: 0.1,
        x: 13,
        y: 8,
      }),
      ev({
        type: "as_buff",
        tick: 26,
        seq: 2,
        unit_id: "blue:adc",
        skill_id: "Brace",
        pct: 0.3,
        duration_s: 4,
      }),
      ev({
        type: "rhythm_stack",
        tick: 29,
        seq: 3,
        unit_id: "blue:adc",
        target_id: "red:mid",
        stacks: 3,
        reset: false,
      }),
      ev({
        type: "cast_start",
        tick: 31,
        seq: 4,
        unit_id: "blue:adc",
        skill_id: "Skip Shot",
        cast_time: 0.3,
        x: 14,
        y: 8,
      }),
      ev({
        type: "rhythm_stack",
        tick: 40,
        seq: 5,
        unit_id: "blue:adc",
        target_id: "red:adc",
        stacks: 1,
        reset: true,
      }),
      ev({
        type: "hit",
        tick: 44,
        seq: 6,
        source_id: "blue:adc",
        target_id: "red:mid",
        skill_id: "Skip Shot",
        hp_after: 900,
      }),
      ev({
        type: "ricochet",
        tick: 44,
        seq: 7,
        source_id: "blue:adc",
        skill_id: "Skip Shot",
        from_id: "red:mid",
        to_id: "red:adc",
        hop: 0,
        damage_pct: 0.6,
        hit: true,
      }),
      ev({ type: "xp_gain", tick: 60, seq: 8, unit_id: "blue:adc", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const at32 = eng.stateAt(32);
    const active32 = activeEffectsAt(at32.effects, at32.t);
    const brace = active32.skillStrips.find((s) => s.slug === "pell-brace");
    expect(brace).toMatchObject({ followId: "blue:adc", persistent: true, startedAt: 2.6 });
    expect(brace?.endsAt).toBeCloseTo(6.6, 5);
    const rhythm = active32.skillStrips.find(
      (s) => s.slug === "pell-rhythm" && s.frameStart === undefined,
    );
    expect(rhythm).toMatchObject({ followId: "blue:adc", frameOverride: 2, persistent: true });
    // cast_start Skip Shot did not kill persistent Brace / Rhythm loops.
    expect(at32.effects.skillStrips.find((s) => s.slug === "pell-brace")).toBeDefined();
    expect(at32.effects.skillStrips.find((s) => s.slug === "pell-rhythm")?.frameOverride).toBe(2);
    const skip = at32.effects.skillStrips.find((s) => s.slug === "pell-skip-shot");
    expect(skip).toMatchObject({
      orient: "along-aim",
      followId: null,
      authoredLengthTiles: 7,
    });

    const at41 = eng.stateAt(41);
    const active41 = activeEffectsAt(at41.effects, at41.t);
    const base41 = active41.skillStrips.find(
      (s) => s.slug === "pell-rhythm" && s.frameStart === undefined,
    );
    expect(base41?.frameOverride).toBe(0);
    const reset41 = active41.skillStrips.find((s) => s.slug === "pell-rhythm" && s.frameStart === 5);
    expect(reset41).toBeDefined();
    expect(reset41?.endsAt).toBeCloseTo(4.2, 5);
    const oldBase = at41.effects.skillStrips.find((s) => s.slug === "pell-rhythm" && s.startedAt === 2.9);
    expect(oldBase?.endsAt).toBe(4);

    const at45 = eng.stateAt(45);
    const active45 = activeEffectsAt(at45.effects, at45.t);
    const skip45 = at45.effects.skillStrips.find((s) => s.slug === "pell-skip-shot");
    expect(skip45?.aimX).toBe(at45.units["red:mid"]!.x);
    expect(skip45?.aimY).toBe(at45.units["red:mid"]!.y);
    const bounce = active45.skillStrips.find((s) => s.slug === "pell-skip-shot-ricochet");
    expect(bounce).toMatchObject({
      orient: "along-aim",
      authoredLengthTiles: 3,
      persistent: true,
      x: at45.units["red:mid"]!.x,
      aimX: at45.units["red:adc"]!.x,
    });
  });

  it("Pell rework: R Lock-Key locks targets and gallery shots bounce between Locked units (no old cone ult)", () => {
    const pellLineup = ev({
      ...lineup,
      blue_lineup: ["brannoch", "sedge", "kerrig", "pell", "ysol"],
    });
    const events = [
      pellLineup,
      ev({
        type: "cast_start",
        tick: 10,
        seq: 1,
        unit_id: "blue:adc",
        skill_id: "Ricochet Gallery",
        cast_time: 0.4,
        x: 14,
        y: 8,
      }),
      ev({
        type: "cast_end",
        tick: 14,
        seq: 2,
        unit_id: "blue:adc",
        skill_id: "Ricochet Gallery",
        skill: "R",
      }),
      ev({
        type: "rhythm_spend",
        tick: 14,
        seq: 3,
        unit_id: "blue:adc",
        target_id: "red:mid",
        stacks_spent: 5,
      }),
      ev({
        type: "ricochet_gallery_start",
        tick: 14,
        seq: 4,
        unit_id: "blue:adc",
        skill_id: "Ricochet Gallery",
        target_ids: ["red:mid", "red:adc", "red:support"],
        primary_id: "red:mid",
        lock_until: 3.9,
        lock_duration_s: 2.5,
        end_t: 3.2,
        duration_s: 1.8,
        shots: 10,
        stacks_spent: 5,
        slow_pct: 0.3,
      }),
      ev({
        type: "ricochet_gallery_shot",
        tick: 16,
        seq: 5,
        unit_id: "blue:adc",
        skill_id: "Ricochet Gallery",
        shot: 1,
        total: 10,
        target_ids: ["red:mid", "red:adc", "red:support"],
        primary_id: "red:mid",
      }),
      ev({ type: "xp_gain", tick: 40, seq: 6, unit_id: "blue:adc", amount: 1 }),
    ];
    const eng = new ReplayEngine(events);
    const at11 = eng.stateAt(11);
    expect(at11.effects.telegraphs.find((t) => t.unitId === "blue:adc")?.groundFx).toBe(
      "pell-lock-key",
    );
    expect(at11.effects.skillStrips.find((s) => s.slug === "pell-lock-key")).toMatchObject({
      orient: "along-aim",
      followId: null,
    });
    expect(at11.effects.ults.some((u) => u.champ === "pell")).toBe(false);

    const at15 = eng.stateAt(15);
    const locks = at15.effects.skillStrips.filter((s) => s.slug === "pell-lock-mark");
    expect(locks).toHaveLength(3);
    for (const id of ["red:mid", "red:adc", "red:support"]) {
      const lock = locks.find((s) => s.followId === id);
      expect(lock).toBeDefined();
      expect(lock?.persistent).toBe(true);
      expect(lock?.endsAt).toBeCloseTo(3.9, 5);
    }
    const active17 = activeEffectsAt(eng.stateAt(17).effects, 1.7);
    const bounces = active17.skillStrips.filter((s) => s.slug === "pell-ricochet-gallery");
    expect(bounces).toHaveLength(2);
    const targets = eng.stateAt(17).units;
    expect(bounces[0]).toMatchObject({
      orient: "along-aim",
      persistent: true,
      x: targets["red:mid"]!.x,
      aimX: targets["red:adc"]!.x,
    });
    expect(bounces[1]).toMatchObject({
      orient: "along-aim",
      x: targets["red:adc"]!.x,
      aimX: targets["red:support"]!.x,
    });
  });

  it("skill hit creates a flash distinct from autos", () => {
    const events = [
      lineup,
      ev({
        type: "hit",
        tick: 30,
        seq: 1,
        source_id: "blue:mid",
        target_id: "red:mid",
        skill_id: "Latch Line",
        hp_after: 900,
      }),
      ev({
        type: "hit",
        tick: 31,
        seq: 2,
        source_id: "blue:adc",
        target_id: "red:mid",
        skill_id: "auto",
        hp_after: 880,
      }),
    ];
    const eng = new ReplayEngine(events);
    const skill = activeEffectsAt(eng.stateAt(30).effects, 3.0);
    expect(skill.hitFlashes).toHaveLength(1);
    expect(skill.hitFlashes[0]!.skillId).toBe("Latch Line");
    const auto = activeEffectsAt(eng.stateAt(31).effects, 3.1);
    expect(auto.hitFlashes.every((h) => h.skillId !== "auto")).toBe(true);
  });
});

describe("ReplayEngine gamble v2 card VFX", () => {
  const e = (type: string, tick: number, seq: number, p: Record<string, unknown> = {}) =>
    ev({ type, tick, seq, ...p });
  const end = e("xp_gain", 700, 99, { unit_id: "blue:mid", amount: 1 });

  it("one VFX entry per card event; transferred claim lands on the enemy rail", () => {
    const events = [
      lineup,
      e("card_fire", 10, 1, { team: "blue", card_id: "overclock", owner: "blue:top" }),
      e("card_fire", 20, 2, { team: "blue", card_id: "overload", owner: "blue:adc" }),
      e("card_fail", 30, 3, { team: "blue", card_id: "rivals-claim", owner: "blue:jungle" }),
      e("card_fire", 30, 4, { team: "red", card_id: "rivals-claim", owner: "red:jungle", transferred: true }),
      e("card_fire", 40, 5, { team: "blue", card_id: "selfless-pact", owner: "blue:support", ally_id: "blue:adc", ally_x: 5, ally_y: 6 }),
      e("card_fire", 50, 6, { team: "blue", card_id: "tilt-proof", owner: "blue:top" }),
      e("death", 60, 7, { unit_id: "blue:top", respawn_at: 7 }),
      e("respawn", 70, 8, { unit_id: "blue:top", x: 3, y: 3 }),
      end,
    ];
    const s = new ReplayEngine(events).stateAt(75);
    expect(s.units["blue:top"]!.overclock).toBe(true);
    expect(s.units["blue:adc"]!.overload).toBe(true);
    expect(s.units["red:jungle"]!.claimTransferred).toBe(true);
    expect(s.units["blue:jungle"]!.claimTransferred).toBeUndefined();
    expect(s.cardLinks!.map((l) => l.kind).sort()).toEqual(["claim", "pact"]);
    expect(s.units["blue:top"]!.tiltGlowUntil).toBeCloseTo(11, 5);
    const eng = new ReplayEngine(events);
    expect(eng.stateAt(21).procBursts!.map((b) => b.kind)).toEqual(["overload"]);
    expect(eng.stateAt(31).procBursts!.map((b) => b.kind)).toEqual(["claim_steal"]);
    expect(s.procBursts!.map((b) => b.kind)).toEqual(["tilt_respawn"]);
  });

  it("spell_steal overlay carries the stolen champ until `until`", () => {
    const events = [
      lineup,
      e("spell_steal", 10, 1, { owner: "blue:adc", victim: "red:mid", champ: "tolle", until: 61 }),
      end,
    ];
    const s = new ReplayEngine(events).stateAt(20);
    expect(s.units["blue:adc"]!.stolenR).toEqual({ champ: "tolle", until: 61 });
  });
});
