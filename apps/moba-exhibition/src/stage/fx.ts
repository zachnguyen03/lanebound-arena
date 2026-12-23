/**
 * Which effects are on screen at a time, read from the sim's events alone (no Pixi, no frames),
 * so the same time always gives the same picture.
 */
import { KITS } from "../../../../data/champions/kits.js";
import { DEFAULT_CONSTANTS } from "../../../../sim/constants.js";
import type { MobaEvent, MobaTeam } from "../../../../sim/moba/types.js";
import { recipeFor, type FxKind, type FxLayer } from "./fx-recipes.js";
import { eventIndexAt } from "./sampling.js";

export interface Point {
  x: number;
  y: number;
}
/** A unit, structure or spot named by an event; the drawing looks a unit up in the frame. */
export interface FxRef {
  id?: string;
  x?: number;
  y?: number;
}

/** `windup`: the telegraph. `area`: the skill going off. `hit`: on one struck unit, and everything else. */
export type FxPart = "windup" | "area" | "hit";
type Skill = "Q" | "W" | "R";

export interface ActiveEffect {
  kind: FxKind;
  part: FxPart;
  seq: number;
  /** Seconds since this part began. */
  age: number;
  /** Windup: seconds until release. Otherwise how long the part lasts. */
  dur: number;
  champ: string | null;
  skill: Skill | null;
  team: MobaTeam | null;
  from: FxRef;
  to: FxRef;
  /** The nexus falls like a tower, only larger. */
  big?: boolean;
  /** A dash's telegraph is at most this long, and ends at what it is aimed at. */
  reach?: number;
  /** A dash at a unit stops this far short of it, and so does its telegraph. */
  stop?: number;
}

/** The gap a streak leaves to its target: dashDestination in sim/moba/combat.ts, which does not export it. */
const STREAK_STOP = 1.2;
/** The telegraph outlasts the release this long, fading. */
export const WINDUP_TAIL_S = 0.3;
/** Longer than any effect lasts, counted from its event: a recall is the longest. */
const LOOKBACK_S = 4.6;
const HIT_SIZE = DEFAULT_CONSTANTS.BODY_RADIUS * 2;
const NEXUS_SIZE = 1.8;

export function layersOf(effect: Pick<ActiveEffect, "kind" | "part" | "skill" | "big">, champ: string | null): FxLayer[] {
  const { layers } = recipeFor(champ, effect.skill, effect.kind);
  if (effect.part === "windup") return layers.filter((l) => l.phase === "windup");
  const impact = layers.filter((l) => l.phase === "impact");
  // An area skill has already drawn its area; a unit inside it only gets a small spark.
  if (effect.kind === "skill" && effect.part === "hit" && !layers.some((l) => l.phase === "flight")) {
    return impact.slice(0, 1).map(({ sprite: _, ...l }) => ({ ...l, size: Math.min(l.size, HIT_SIZE) }));
  }
  return effect.big ? impact.map((l) => ({ ...l, size: l.size * NEXUS_SIZE, durationS: l.durationS * 1.5 })) : impact;
}

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
const ref = (id: unknown, x?: unknown, y?: unknown): FxRef => ({ id: str(id), x: num(x), y: num(y) });
const team = (v: unknown): MobaTeam | null => (v === "blue" || v === "red" ? v : null);

/** The effects alive at `time`, in event order. */
export function activeEffects(events: MobaEvent[], time: number): ActiveEffect[] {
  const out: ActiveEffect[] = [];
  /** Recalls and casts that a later event may still call off, until their release. */
  const open: { unit: string; type: "recall" | "cast"; release: number; effect: ActiveEffect }[] = [];
  const called = new Set<ActiveEffect>();

  const add = (e: MobaEvent, effect: Omit<ActiveEffect, "seq" | "age" | "dur">, start = e.t, windupS?: number): ActiveEffect | null => {
    const layers = layersOf(effect, effect.champ);
    if (layers.length === 0) return null;
    const dur = windupS ?? Math.max(...layers.map((l) => l.durationS));
    const age = time - start;
    const life = effect.part === "windup" && effect.kind === "skill" ? dur + WINDUP_TAIL_S : dur;
    if (age < -1e-9 || age >= life) return null;
    const active = { ...effect, seq: e.seq, age: Math.max(0, age), dur };
    out.push(active);
    return active;
  };
  /** An effect with no skill. */
  const plain = (e: MobaEvent, kind: FxKind, side: unknown, from: FxRef, to: FxRef, champ?: unknown, part: FxPart = "hit") =>
    add(e, { kind, part, champ: str(champ) ?? null, skill: null, team: team(side), from, to });
  const callOff = (unit: unknown, type: "recall" | "cast", at: number) => {
    for (const o of open) if (o.unit === unit && o.type === type && o.release > at + 1e-9) called.add(o.effect);
  };
  /** By projectile id: shots that have left, and the attack that waits for one to arrive. */
  const shots = new Set<string>();
  const inFlight = new Map<string, { attack: MobaEvent; kind: "attack" | "tower"; from: FxRef; to: FxRef }>();
  /** A blow that has a shot in the air shows where and when the shot arrives, not as it leaves. */
  const blow = (e: MobaEvent, kind: "attack" | "tower", by: unknown, from: FxRef, to: FxRef) => {
    const id = `${e.tick}:${by}:${kind}`;
    if (shots.has(id)) inFlight.set(id, { attack: e, kind, from, to });
    else plain(e, kind, e.team, from, to);
  };

  for (let i = eventIndexAt(events, time - LOOKBACK_S); i < events.length; i++) {
    const e = events[i]!;
    if (e.t > time + 1e-9) break;
    switch (e.type) {
      case "ability_cast": {
        const champ = str(e.champ) ?? null;
        const skill = (e.skill === "W" || e.skill === "R" ? e.skill : "Q") as Skill;
        const shape = champ ? KITS[champ]?.[skill]?.shape : undefined;
        const from = ref(e.unit_id, e.caster_x, e.caster_y);
        let to = shape === "circle_self" || shape === "self" ? ref(undefined, e.caster_x, e.caster_y) : ref(e.target_id, e.x, e.y);
        let reach: number | undefined;
        if (champ && shape === "streak") reach = KITS[champ]![skill].dash_tiles ?? KITS[champ]![skill].range;
        if (champ && shape === "self_dash") {
          // ponytail: the sim also stops at walls; the frames would tell where, if it ever shows.
          const dash = KITS[champ]![skill].dash_tiles ?? 2.5;
          const dx = (to.x ?? 0) - (from.x ?? 0);
          const dy = (to.y ?? 0) - (from.y ?? 0);
          const d = Math.hypot(dx, dy);
          reach = d < 1e-6 ? dash : Math.min(dash, d);
          const forward = e.team === "red" ? -1 : 1;
          to = ref(undefined, (from.x ?? 0) + (d < 1e-6 ? forward : dx / d) * reach, (from.y ?? 0) + (d < 1e-6 ? 0 : dy / d) * reach);
        }
        const base = { kind: "skill" as const, champ, skill, team: team(e.team), from, to };
        const release = num(e.release_t) ?? e.t;
        // Damage falls at the release, or a moment later for what comes down from above.
        const land = release + ((champ ? KITS[champ]?.[skill]?.land_delay_s : undefined) ?? 0);
        const windup = layersOf({ ...base, part: "windup" }, champ)[0];
        const stop = shape === "streak" ? STREAK_STOP : undefined;
        const telegraph = add(e, { ...base, part: "windup", reach, stop }, e.t, land > e.t ? land - e.t : windup?.durationS);
        // A shot's impact happens where it lands (ability_hit), not where it was aimed.
        const flies = recipeFor(champ, skill, "skill").layers.some((l) => l.phase === "flight");
        const area = flies ? null : add(e, { ...base, part: "area" }, land);
        for (const effect of [telegraph, area]) if (effect && release > e.t) open.push({ unit: String(e.unit_id), type: "cast", release, effect });
        break;
      }
      case "cast_interrupted":
        callOff(e.unit_id, "cast", e.t);
        break;
      case "ability_hit": {
        const skill = (e.skill === "W" || e.skill === "R" ? e.skill : "Q") as Skill;
        add(e, {
          kind: "skill",
          part: "hit",
          champ: str(e.source_champ) ?? null,
          skill,
          team: team(e.source_team),
          from: ref(e.source_id),
          to: ref(e.target_id, e.x, e.y),
        });
        break;
      }
      case "projectile_spawn":
        shots.add(e.proj_id as string);
        break;
      case "projectile_end": {
        const shot = e.reason === "hit" ? inFlight.get(e.proj_id as string) : undefined;
        if (shot) plain({ ...shot.attack, t: e.t, seq: e.seq }, shot.kind, shot.attack.team, shot.from, shot.to);
        break;
      }
      case "basic_attack":
        blow(e, "attack", e.unit_id, ref(e.unit_id, e.source_x, e.source_y), ref(e.target_id, e.target_x, e.target_y));
        break;
      case "structure_attack":
        blow(e, "tower", e.structure_id, ref(e.structure_id, e.x, e.y), ref(e.target_id, e.tx, e.ty));
        break;
      case "camp_attack":
        // x, y are the camp's own.
        plain(e, "minion", null, ref(e.camp_id, e.x, e.y), ref(e.target_id));
        break;
      case "champion_killed":
        callOff(e.victim_id, "recall", e.t);
        plain(e, "death", e.victim_team, ref(e.killer_id), ref(e.victim_id), e.victim_champ);
        break;
      case "recall_start": {
        const effect = plain(e, "recall", e.team, ref(e.unit_id), ref(e.unit_id), undefined, "windup");
        if (effect) open.push({ unit: String(e.unit_id), type: "recall", release: Infinity, effect });
        break;
      }
      case "recall_complete":
      case "recall_interrupted":
        callOff(e.unit_id, "recall", e.t);
        break;
      case "champion_respawn":
        plain(e, "respawn", e.team, ref(e.unit_id), ref(e.unit_id));
        break;
      case "level_up":
        plain(e, "level_up", e.team, ref(e.unit_id), ref(e.unit_id));
        break;
      // nexus_destroyed comes with this one, so it needs no case of its own.
      case "structure_destroyed": {
        const effect = plain(e, "structure_destroyed", e.owner, ref(e.killer_id), ref(e.structure_id));
        if (effect && e.structure_kind === "nexus") effect.big = true;
        break;
      }
      case "objective_killed":
        plain(e, "objective_kill", e.killer_team, ref(e.killer_id), ref(undefined, e.x, e.y));
        break;
    }
  }
  return called.size ? out.filter((effect) => !called.has(effect)) : out;
}

export type TelegraphShape =
  | { type: "ring"; x: number; y: number; radius: number }
  | { type: "beam"; x: number; y: number; angle: number; length: number; width: number }
  | { type: "cone"; x: number; y: number; angle: number; length: number; spread: number };

/** The true ground shape of a telegraph layer; a ring sits on `aim`, the rest start at `origin`. */
export function telegraphShape(layer: FxLayer, origin: Point, aim: Point): TelegraphShape {
  if (layer.primitive === "ring") return { type: "ring", x: aim.x, y: aim.y, radius: layer.size };
  const angle = Math.atan2(aim.y - origin.y, aim.x - origin.x);
  if (layer.primitive === "cone") return { type: "cone", x: origin.x, y: origin.y, angle, length: layer.size, spread: layer.angle ?? 70 };
  const length = layer.size;
  const width = layer.width ?? HIT_SIZE;
  if (!layer.across) return { type: "beam", x: origin.x, y: origin.y, angle, length, width };
  const turned = angle + Math.PI / 2;
  return { type: "beam", x: aim.x - (Math.cos(turned) * length) / 2, y: aim.y - (Math.sin(turned) * length) / 2, angle: turned, length, width };
}

/** A thing an event can name, as the frame shown has it. */
export interface FxUnit extends Point {
  team?: MobaTeam;
  champ?: string;
  /** World units from the foot point up to the middle of its body. */
  lift: number;
  structure?: boolean;
  /** Set for enemies under fog: how far the stage shows it (fog.ts), 0 when not at all. */
  fade?: number;
}

export interface Placed {
  /** The caster's end is in view; if not, `from` is `at`, so nothing points back at it. */
  all: boolean;
  from: Point;
  at: Point;
  angle: number;
  team: MobaTeam | null;
  champ: string | null;
  lift: number;
  /** `alpha` follows the fade of the enemies the layer lies on or leads back to. */
  layers: Array<FxLayer & { alpha: number }>;
}

/**
 * What of an effect is drawn, where and at which angle; null when nothing. With a team chosen
 * (`sees` is absent with fog off), nothing may show a hidden enemy's place or direction, whoever
 * caused the effect. Structures stand in view through the fog. `saw` says whether the team saw an
 * enemy when the effect began: a fading unit is still drawn, but gives rise to nothing new.
 */
export function placeEffect(
  effect: ActiveEffect,
  units: ReadonlyMap<string, FxUnit>,
  fog: MobaTeam | null,
  sees?: (x: number, y: number) => boolean,
  saw: (id: string) => boolean = () => true,
): Placed | null {
  const unitFrom = effect.from.id ? units.get(effect.from.id) : undefined;
  const unitTo = effect.to.id ? units.get(effect.to.id) : undefined;
  const spot = (r: FxRef, unit: FxUnit | undefined): Point | undefined => (r.x !== undefined && r.y !== undefined ? { x: r.x, y: r.y } : unit);
  // A struck unit is followed; a telegraph or an area stays where the event put it.
  const to = (effect.part === "hit" ? unitTo : undefined) ?? spot(effect.to, unitTo);
  const from = spot(effect.from, unitFrom) ?? to;
  if (!from) return null;
  const at = to ?? from;
  const team = effect.team ?? unitFrom?.team ?? null;
  const champ = effect.champ ?? (effect.kind === "attack" ? unitFrom?.champ : unitTo?.champ) ?? null;
  const hit = effect.part === "hit";
  /**
   * How far the viewer is shown a unit: 1 for own ones, structures and with fog off; an enemy as
   * far as its sprite is, so what goes with it fades with it instead of popping.
   */
  const share = (u?: FxUnit, id?: string): number => {
    if (!sees || !u?.team || u.team === fog || u.structure) return 1;
    // Out of sight both now and when this began: the effect would be news from the fog.
    if (id && !saw(id) && !sees(u.x, u.y)) return 0;
    return u.fade ?? (sees(u.x, u.y) ? 1 : 0);
  };
  const target = share(unitTo, effect.to.id);
  // Own units and structures are marked anywhere; anyone and anything else only where the team sees.
  const landed =
    !sees ||
    (hit && (unitTo?.team === fog || !!unitTo?.structure)) ||
    (at === unitTo && unitTo.fade !== undefined ? target > 0 : sees(at.x, at.y));
  // Someone else's cast aimed at a hidden unit would mark it or point at it. The team's own cast
  // stays: it chose that ground.
  if (effect.team !== fog && target === 0) return null;
  /** A spot still counts as seen while the fading caster stands by it. */
  const seenFrom = (p: Point): boolean =>
    !!sees && (sees(p.x, p.y) || (!!unitFrom?.fade && Math.hypot(unitFrom.x - p.x, unitFrom.y - p.y) < 1));
  /** What leads back to an enemy shows its aim, so it must have been seen when it chose it. */
  const aimed =
    !effect.from.id || effect.from.id === effect.to.id || !!unitFrom?.structure ||
    // A death is the victim's effect, so the enemy here can be the other side of the viewer's own.
    // A camp is nobody's enemy: it is shown wherever the team looks.
    (unitFrom?.team ?? effect.team) === fog || (!!unitFrom && !unitFrom.team && !effect.team) || saw(effect.from.id);
  const caster = !sees ? 1 : aimed && (effect.team === fog || seenFrom(from)) ? share(unitFrom, effect.from.id) : 0;
  const all = caster > 0;
  if (!landed && (hit || !all)) return null;
  // The team's own cast on chosen ground stays whole, whatever its target does.
  const onSpot = effect.team !== fog || at === unitTo ? target : 1;
  /** Beams, cones and swings would lead back to a caster; rings and bursts stay on the spot. */
  const leadsBack = (l: FxLayer): boolean =>
    l.phase === "windup" ? l.primitive !== "ring" : l.primitive === "smear" || (effect.part === "area" && l.primitive !== "burst" && l.primitive !== "ring");
  const layers = layersOf(effect, champ)
    .map((l) => {
      if (effect.reach === undefined || l.primitive !== "beam") return l;
      const gap = Math.hypot(at.x - (all ? from : at).x, at.y - (all ? from : at).y) - (effect.stop ?? 0);
      return { ...l, size: Math.min(effect.reach, Math.max(0, gap)) };
    })
    .filter((l) => all || !leadsBack(l))
    .map((l) => ({ ...l, alpha: onSpot * (all && leadsBack(l) ? caster : 1) }));
  const origin = all ? from : at;
  return { all, from: origin, at, angle: Math.atan2(at.y - origin.y, at.x - origin.x), team, champ, lift: unitTo?.lift ?? 0, layers };
}
