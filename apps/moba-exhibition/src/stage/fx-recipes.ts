/**
 * Effect recipes: what each skill and event looks like, as data for the stage.
 * Telegraph shapes and sizes come straight from KITS so they never overstate a hit area.
 */
import { authoredSkillVfx } from "@lanebound/match-presentation";
import { KITS, type AbilityDef } from "../../../../data/champions/kits.js";
import { DEFAULT_CONSTANTS } from "../../../../sim/constants.js";
import { DEFAULT_MOBA_RULES } from "../../../../sim/moba/rules.js";
import { champProfile, THEME_MID } from "../champ-style.js";

export type FxPrimitive = "projectile" | "beam" | "ring" | "cone" | "burst" | "smear" | "particles";
export type FxPhase = "windup" | "flight" | "impact";
export type FxKind =
  | "skill" | "attack" | "tower" | "minion"
  | "death" | "recall" | "respawn" | "level_up" | "structure_destroyed" | "objective_kill";
export interface FxLayer {
  primitive: FxPrimitive;
  phase: FxPhase;
  /** A rendered object of the champion (SHOT_SPRITES); absent = drawn from the primitive alone. */
  sprite?: string;
  /** 0xRRGGBB identity colour; the renderer adds team colour separately. */
  color: number;
  /** World units: ring and burst radius, cone and beam length, projectile and smear size. */
  size: number;
  /** World units, for beams and projectiles. */
  width?: number;
  /** Degrees, for cones. */
  angle?: number;
  /** Drawn at right angles to the aim line. */
  across?: boolean;
  durationS: number;
}
export interface FxRecipe { layers: FxLayer[] }

/**
 * Sprite keys that are things flying or standing on the ground, each with a picture in
 * assets/moba/shots (scripts/render_shots.py).
 */
export const SHOT_SPRITES: Record<string, string[]> = {
  brannoch: ["quarry-block"],
  calder: ["cinder"],
  helvar: ["stoneverse", "q-splinter", "w-fissure", "r-cliff"],
  huntress: ["skill", "bounce-bolt"],
  isra: ["mortar-shell"],
  kerrig: ["latch"],
  maelis: ["prism", "veil-shard"],
  mirren: ["glaze-glob", "clay-lid"],
  rhedan: ["hook"],
  saelo: ["second-hand"],
  sedge: ["projectile-wick"],
  tarq: ["bolt"],
  tolle: ["bucket"],
  yarrow: ["arrow"],
};
/** Authored keys that are only sparks, dust, smears, rings or motes: the stage paints those itself. */
const PAINTED = new Set([
  "sparks", "dust", "heal-motes", "tick-mote", "sluice-ward", "trap-snap", "pin-ring", "duskburst",
  "tide-cleave-smear", "keelbreak-smear", "shell-slam-smear", "spool-cut-smear", "reeling-cut-smear",
]);
/** Skills whose kit names no object of their own, flying one of the champion's. */
const SKILL_SHOT: Record<string, string> = { "tarq:Q": "bolt" };
/** What a basic attack looks like in the air, where a plain glow would read worse (an orb is a glow). */
const ATTACK_SHOT: Record<string, string> = {
  calder: "cinder",
  huntress: "skill",
  isra: "mortar-shell",
  maelis: "veil-shard",
  mirren: "glaze-glob",
  tarq: "bolt",
  yarrow: "arrow",
};

const BODY = DEFAULT_CONSTANTS.BODY_RADIUS;
const NEUTRAL = 0xd8e4f0;
/** Events with no champion whose neutral white looked like snow on the painted ground. */
const EVENT_COLOR: Partial<Record<FxKind, number>> = { structure_destroyed: 0xd9a066, objective_kill: 0xf2c14e };
const IMPACT_S = 0.35;
const EMPHASIS = 1.6;
/** Used when the kit authors no travel speed. */
const FLIGHT_S = 0.25;

const rgb = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const neutral = (): FxRecipe => ({ layers: [{ primitive: "burst", phase: "impact", color: NEUTRAL, size: BODY, durationS: IMPACT_S }] });

type Shape = Pick<FxLayer, "primitive" | "size" | "width" | "angle" | "across">;

/** The ability's real area. */
function telegraph(ab: AbilityDef): Shape {
  switch (ab.shape) {
    case "line":
      // The sim's rule (projectiles.ts, sweep): a unit's centre this near the path is hit.
      return { primitive: "beam", size: ab.length ?? ab.range, width: 2 * Math.max(0.65, (ab.width ?? 1) / 2) };
    case "cone":
    case "cone_target":
      return { primitive: "cone", size: ab.range, angle: ab.angle_deg };
    case "self_dash":
    case "streak":
      return { primitive: "beam", size: ab.dash_tiles ?? ab.range, width: ab.wave_wake?.width ?? BODY * 2 };
    case "circle_point":
    case "circle_target":
    case "circle_self":
    case "circle_ally":
      // Radius 0 kits describe their area as a wall or a dash path instead; a 0 ring would be invisible.
      if (ab.radius) return { primitive: "ring", size: ab.radius };
      if (ab.wall_segment) return { primitive: "beam", size: ab.wall_segment.length, width: ab.wall_segment.thickness, across: true };
      return { primitive: "beam", size: ab.range, width: ab.path_width };
    case "target":
    case "ally_target":
      return { primitive: "ring", size: BODY };
    case "self":
      return { primitive: "ring", size: ab.smoke?.radius ?? BODY };
  }
}

function skillRecipe(champ: string, skill: "Q" | "W" | "R"): FxRecipe {
  const ab: AbilityDef = KITS[champ]![skill];
  const fx = authoredSkillVfx(champ, skill);
  const prof = champProfile(champ);
  const primary = rgb(prof.primary);
  const secondary = rgb(prof.secondary);
  const object = (key?: string) => (key && SHOT_SPRITES[champ]?.includes(key) ? { sprite: key } : undefined);

  const shape = telegraph(ab);
  const flies = (ab.shape === "line" || ab.shape === "target") && ab.range > 2.5;
  const damaging = (!!ab.damage && ab.damage !== "none") || !!ab.reed_ring_snap;
  // Hit flashes: the area itself for circles, else at least two body radii so they read on a champion.
  const area = ab.reed_ring_snap?.radius ?? Math.max(BODY * 2, shape.primitive === "ring" ? shape.size : (ab.width ?? 0) / 2);
  const dur = fx.emphasis ? IMPACT_S * EMPHASIS : IMPACT_S;
  // Authored hit art only on skills that hit: a trap snapping shut on a harmless dash would mislead.
  // Keys with no art at all are only names, such as "ground-cracks".
  const [hit, extra] = [...(damaging ? (fx.impact ?? []) : []), fx.groundFx, flies ? undefined : fx.projectile].filter(
    (key) => key !== undefined && (PAINTED.has(key) || !!object(key)),
  );

  const layers: FxLayer[] = [
    { ...shape, phase: "windup", color: primary, durationS: Math.max(0.1, ab.cast_s + (ab.land_delay_s ?? 0)) },
  ];
  if (flies) {
    const size = ab.width ?? BODY * 2;
    const speed = ab.tidal_wave?.speed ?? ab.ballistic_missile?.speed;
    layers.push({ primitive: "projectile", phase: "flight", ...object(SKILL_SHOT[`${champ}:${skill}`] ?? fx.projectile), color: primary, size, width: size, durationS: speed ? ab.range / speed : FLIGHT_S });
  }
  layers.push({ primitive: damaging ? "burst" : "particles", phase: "impact", ...object(hit), color: damaging ? rgb(THEME_MID[prof.theme]) : secondary, size: area, durationS: dur });
  if (fx.emphasis) layers.push({ primitive: "ring", phase: "impact", color: secondary, size: area, durationS: dur * 1.3 });
  // A beam's length is travel, not swing reach.
  if (fx.smear) layers.push({ primitive: "smear", phase: "impact", color: primary, size: shape.primitive === "beam" ? BODY * 2 : shape.size, durationS: dur });
  if (extra) layers.push({ primitive: "particles", phase: "impact", ...object(extra), color: secondary, size: area, durationS: dur });
  return { layers: layers.slice(0, 4) };
}

/** [primitive, phase, size, durationS] */
type Plain = [FxPrimitive, FxPhase, number, number];
const EVENTS: Record<Exclude<FxKind, "skill" | "attack">, Plain[]> = {
  tower: [["projectile", "flight", BODY * 2, FLIGHT_S], ["burst", "impact", BODY * 2, IMPACT_S]],
  minion: [["projectile", "flight", BODY / 2, FLIGHT_S], ["burst", "impact", BODY / 2, 0.2]],
  death: [["burst", "impact", BODY * 3, 0.5], ["particles", "impact", BODY * 3, 0.9]],
  // Wider than the champion's own recall ring, which would cover it.
  recall: [["ring", "windup", BODY * 3.5, DEFAULT_MOBA_RULES.recallS], ["particles", "windup", BODY * 3.5, DEFAULT_MOBA_RULES.recallS]],
  respawn: [["ring", "impact", BODY * 3, 0.7], ["particles", "impact", BODY * 2, 0.7]],
  level_up: [["ring", "impact", BODY * 2.5, 0.6], ["particles", "impact", BODY * 2, 0.8]],
  structure_destroyed: [["burst", "impact", 2, 0.6], ["ring", "impact", 3, 0.8], ["particles", "impact", 2.5, 1.4]],
  objective_kill: [["burst", "impact", 1.5, 0.6], ["ring", "impact", 3, 1], ["particles", "impact", 2, 1.4]],
};
const RANGED_ATTACK: Plain[] = [["projectile", "flight", BODY / 2, FLIGHT_S], ["burst", "impact", BODY, 0.2]];
const MELEE_ATTACK: Plain[] = [["smear", "impact", BODY * 2, 0.25], ["burst", "impact", BODY, 0.2]];

export function recipeFor(champ: string | null, skill: "Q" | "W" | "R" | null, kind: FxKind): FxRecipe {
  const known = champ !== null && Object.hasOwn(KITS, champ);
  if (kind === "skill") return known && skill ? skillRecipe(champ, skill) : neutral();
  const prof = known ? champProfile(champ) : null;
  const plain = kind === "attack" ? (prof?.ranged ? RANGED_ATTACK : MELEE_ATTACK) : Object.hasOwn(EVENTS, kind) ? EVENTS[kind] : null;
  if (!plain) return neutral();
  const color = prof ? rgb(prof.primary) : (EVENT_COLOR[kind] ?? NEUTRAL);
  return {
    layers: plain.map(([primitive, phase, size, durationS]) => ({
      primitive,
      phase,
      color,
      size,
      durationS,
      ...(primitive === "projectile" && { width: size }),
      ...(primitive === "projectile" && kind === "attack" && ATTACK_SHOT[champ!] && { sprite: ATTACK_SHOT[champ!] }),
    })),
  };
}
