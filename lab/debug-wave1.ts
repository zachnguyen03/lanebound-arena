import { defaultEvenConfig, simulate } from "../sim/index.js";
import { KITS } from "../data/champions/kits.js";
import type { MatchConfig, UnitId } from "../sim/types.js";

const cfg = (p: Partial<MatchConfig> = {}): MatchConfig => ({
  ...defaultEvenConfig(20261127),
  constants: { MATCH_T: 6.0 },
  ai_enabled: false,
  ...p,
});

{
  const ivo = "blue:top" as UnitId;
  const victim = "red:adc" as UnitId;
  const r = simulate(
    cfg({
      unit_overrides: {
        [ivo]: { x: 10, y: 8, level: 7, champ: "ivo", spawn_shield_until: 0, auto_next_start_t: 999, hp: 2000 },
        [victim]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
      },
      scripted_casts: [
        { tick: 2, source_id: victim, skill: "R", aim_x: 10, aim_y: 8, force_hit: true },
        { tick: 3, source_id: ivo, skill: "R", target_id: victim, force_hit: true },
      ],
    }),
  );
  console.log(
    "IVO",
    r.events
      .filter((e) =>
        ["swap", "status_apply", "cast_cancel", "cast_start", "cast_end", "twofaces_start", "hit"].includes(e.type),
      )
      .map((e) => ({
        t: e.t,
        type: e.type,
        kind: e.kind,
        unit: e.unit_id,
        target: e.target_id,
        skill: e.skill_id,
      })),
  );
  const vic = r.state.units.find((u) => u.id === victim)!;
  console.log("pos", r.state.units.find((u) => u.id === ivo)!.x, vic.x, "effects", vic.status.effects);
}

console.log("helvar R cast", KITS.helvar!.R.cast_s, "mott R cast", KITS.mott!.R.cast_s);

{
  const mott = "blue:jungle" as UnitId;
  const victim = "red:mid" as UnitId;
  const r = simulate(
    cfg({
      unit_overrides: {
        [mott]: { x: 10, y: 8, level: 7, champ: "mott", spawn_shield_until: 0, auto_next_start_t: 999 },
        [victim]: { x: 13, y: 8, level: 7, champ: "helvar", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
      },
      scripted_casts: [
        { tick: 2, source_id: victim, skill: "R", aim_x: 10, aim_y: 8, force_hit: true },
        { tick: 3, source_id: mott, skill: "R", target_id: victim, force_hit: true },
      ],
    }),
  );
  console.log(
    "MOTT",
    r.events
      .filter((e) => ["status_apply", "cast_cancel", "cast_start", "cast_end", "hit"].includes(e.type))
      .map((e) => ({
        t: e.t,
        type: e.type,
        kind: e.kind,
        unit: e.unit_id,
        target: e.target_id,
        skill: e.skill_id,
        reason: e.reason,
      })),
  );
}

{
  const hobb = "blue:support" as UnitId;
  const foe = "red:adc" as UnitId;
  const r = simulate(
    cfg({
      unit_overrides: {
        [hobb]: { x: 10, y: 8, level: 7, champ: "hobb", spawn_shield_until: 0, auto_next_start_t: 999 },
        [foe]: { x: 14, y: 8, level: 7, champ: "huntress", spawn_shield_until: 0, auto_next_start_t: 999, hp: 5000 },
      },
      scripted_casts: [
        { tick: 2, source_id: hobb, skill: "W", aim_x: 14, aim_y: 8, force_hit: true },
        { tick: 20, source_id: hobb, skill: "R", force_hit: true },
      ],
    }),
  );
  console.log(
    "HOBB",
    r.events
      .filter((e) =>
        ["decoy_spawn", "status_apply", "teleport", "decoy_destroyed", "cast_start", "cast_end", "hit"].includes(
          e.type,
        ),
      )
      .map((e) => ({
        t: e.t,
        type: e.type,
        kind: e.kind,
        unit: e.unit_id,
        target: e.target_id,
        skill: e.skill_id,
      })),
  );
  console.log("final", r.state.units.find((u) => u.id === hobb)!.x, r.state.units.find((u) => u.id === foe)!.x, r.state.t);
}
