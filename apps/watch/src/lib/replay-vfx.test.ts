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
