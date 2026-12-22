/**
 * Draws the effects of fx.ts with pooled sprites. Every frame is rebuilt from the values given,
 * so a pooled sprite never carries anything from an earlier draw into the picture.
 */
import { NineSliceSprite, Sprite, Texture, type Container } from "pixi.js";
import { hash01, type MobaEvent, type MobaTeam } from "@sim/moba/index";
import { CAMERA_PX } from "../cameraRig";
import type { Shown } from "./fog";
import { activeEffects, fogPart, layersOf, telegraphShape, WINDUP_TAIL_S, type ActiveEffect, type FxRef, type Point } from "./fx";
import type { FxLayer, FxPrimitive } from "./fx-recipes";
import type { Layers } from "./stage";
import { FX_RIM, type Textures } from "./textures";
import { TEAM_TINT, UNIT_HEIGHT } from "./units";

export const SUPPORTED: ReadonlySet<FxPrimitive> = new Set<FxPrimitive>(["projectile", "beam", "ring", "cone", "burst", "smear", "particles"]);

const PX = CAMERA_PX;
const GOLD = 0xf2c14e;
/** World units per pixel of champion effect art, so all of it has one pixel size. */
const ART_UNIT = 1 / 13;
const MARKER_RADIUS = 0.95;
/** Impact art of fewer pixels than this across is a shot's pellet: as a hit it reads as a dark block. */
const PELLET_PX = 12;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const easeOut = (v: number): number => 1 - (1 - clamp01(v)) ** 3;
/** `tint` moved `k` of the way to white. */
function lighten(tint: number, k: number): number {
  const channel = (shift: number) => {
    const c = (tint >> shift) & 255;
    return Math.round(c + (255 - c) * k) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
const teamTint = (team: MobaTeam | null): number => (team ? TEAM_TINT[team] : GOLD);

/** `under` lies below the units; `over` above them (but below the minion health bars). */
type Level = "under" | "over";
interface Look {
  tint: number;
  alpha: number;
  rotation?: number;
  /** Anchor, default the centre. */
  ax?: number;
  ay?: number;
  add?: boolean;
}

/** A thing an event can name, as the frame shown has it. */
interface Unit extends Point {
  team?: MobaTeam;
  champ?: string;
  /** World units from the foot point up to the middle of its body. */
  lift: number;
}

function unitsOf({ champions, minions, dying, frame }: Shown): Map<string, Unit> {
  const out = new Map<string, Unit>();
  for (const s of champions) out.set(s.unit.id, { x: s.x, y: s.y, team: s.unit.team, champ: s.unit.champ, lift: s.unit.alive ? 1 : 0.3 });
  for (const list of [minions, dying]) for (const s of list) out.set(s.unit.id, { x: s.x, y: s.y, team: s.unit.team, lift: UNIT_HEIGHT[s.unit.kind] / 2 });
  for (const s of frame.structures) out.set(s.id, { x: s.x, y: s.y, team: s.team, lift: 1.5 });
  for (const c of frame.camps) out.set(c.id, { x: c.x, y: c.y, lift: 0.9 });
  return out;
}

export class Effects {
  private sprites: Record<Level, Sprite[]> = { under: [], over: [] };
  private slabs: NineSliceSprite[] = [];
  private used = { under: 0, over: 0, slab: 0 };
  /** Draw order within a frame; pooled sprites are reused in any order, so it is set each time. */
  private order = 0;
  private parents: Record<Level, Container>;

  constructor(layers: Layers, private textures: Textures) {
    this.parents = { under: layers.groundFx, over: layers.foreFx };
    layers.groundFx.sortableChildren = layers.foreFx.sortableChildren = true;
  }

  update(events: MobaEvent[], time: number, shown: Shown, fog: MobaTeam | null, sees: ((x: number, y: number) => boolean) | undefined, reduced: boolean): void {
    this.begin();
    const effects = activeEffects(events, time);
    const units = effects.length ? unitsOf(shown) : new Map<string, Unit>();
    for (const effect of effects) this.draw(effect, units, fog, sees, reduced);
    this.end();
  }

  begin(): void {
    this.used.under = this.used.over = this.used.slab = 0;
    this.order = 0;
  }

  /** Hides what this frame did not use. */
  end(): void {
    for (const level of ["under", "over"] as const) {
      for (let i = this.used[level]; i < this.sprites[level].length; i++) this.sprites[level][i]!.visible = false;
    }
    for (let i = this.used.slab; i < this.slabs.length; i++) this.slabs[i]!.visible = false;
  }

  /** Under the minion bars, which sit at zIndex 0 in the upper layer. */
  private z(): number {
    return this.order++ - 100000;
  }

  private put(level: Level, texture: Texture, x: number, y: number, w: number, h: number, look: Look): void {
    let s = this.sprites[level][this.used[level]];
    if (!s) this.sprites[level].push((s = this.parents[level].addChild(new Sprite())));
    this.used[level]++;
    s.visible = true;
    s.zIndex = this.z();
    s.texture = texture;
    s.anchor.set(look.ax ?? 0.5, look.ay ?? 0.5);
    s.position.set(x * PX, y * PX);
    s.setSize(w * PX, h * PX);
    s.rotation = look.rotation ?? 0;
    s.tint = look.tint;
    s.alpha = look.alpha;
    s.blendMode = look.add ? "add" : "normal";
  }

  /** A nine-sliced strip from (x, y), so the end caps keep their shape at any length. */
  private slab(texture: Texture, x: number, y: number, angle: number, length: number, width: number, tint: number, alpha: number): void {
    let s = this.slabs[this.used.slab];
    if (!s) this.slabs.push((s = this.parents.under.addChild(new NineSliceSprite({ texture }))));
    this.used.slab++;
    const h = texture.height;
    // World pixels per texture pixel. Capped, so a wide beam does not get a fat edge and round ends.
    const scale = (Math.min(width, 1.1) * PX) / (h * FX_RIM.beam);
    const inset = h * FX_RIM.beamEnd;
    s.visible = true;
    s.zIndex = this.z();
    s.texture = texture;
    s.leftWidth = s.rightWidth = s.topHeight = s.bottomHeight = h * 0.48;
    s.width = (length * PX) / scale + inset * 2;
    s.height = (width * PX) / scale / FX_RIM.beam;
    s.pivot.set(inset, s.height / 2);
    s.position.set(x * PX, y * PX);
    s.scale.set(scale);
    s.rotation = angle;
    s.tint = tint;
    s.alpha = alpha;
  }

  private disc(texture: Texture, x: number, y: number, radius: number, look: Look, level: Level = "under"): void {
    const side = (radius * 2) / FX_RIM.disc;
    this.put(level, texture, x, y, side, side, look);
  }

  private ring(x: number, y: number, radius: number, tint: number, alpha: number): void {
    this.disc(radius > 1.5 ? this.textures.art.fxRingWide : this.textures.art.fxRing, x, y, radius, { tint, alpha });
  }

  private cone(texture: Texture, x: number, y: number, angle: number, length: number, tint: number, alpha: number): void {
    const w = length / FX_RIM.cone;
    this.put("under", texture, x, y, w, (w * texture.height) / texture.width, { tint, alpha, rotation: angle, ax: FX_RIM.coneApex });
  }

  /**
   * A skill's true area filling from its origin: champion colour inside, team colour on the edge.
   * `aim` is where a ring sits and where beams and cones point.
   */
  drawTelegraph(layer: FxLayer, origin: Point, aim: Point, progress: number, team: MobaTeam | null, alpha = 1): void {
    const shape = telegraphShape(layer, origin, aim);
    const art = this.textures.art;
    const k = clamp01(progress);
    const a = alpha * Math.min(1, 0.45 + k * 4);
    const fill = layer.color;
    const rim = lighten(teamTint(team), 0.15);
    // The whole shape faintly, then a stronger fill that reaches the edge at release.
    if (shape.type === "ring") {
      // A ring that only marks a unit has to show around the unit's own team ring.
      shape.radius = Math.max(shape.radius, MARKER_RADIUS);
      this.disc(art.fxDisc, shape.x, shape.y, shape.radius, { tint: fill, alpha: 0.42 * a });
      this.disc(art.fxDisc, shape.x, shape.y, shape.radius * (0.15 + 0.85 * k), { tint: fill, alpha: 0.4 * a });
      this.ring(shape.x, shape.y, shape.radius, rim, 0.8 * a);
    } else if (shape.type === "beam") {
      this.slab(art.fxBeam, shape.x, shape.y, shape.angle, shape.length, shape.width, fill, 0.46 * a);
      this.slab(art.fxBeam, shape.x, shape.y, shape.angle, shape.length * (0.15 + 0.85 * k), shape.width, fill, 0.42 * a);
      this.slab(art.fxBeamRim, shape.x, shape.y, shape.angle, shape.length, shape.width, rim, 0.75 * a);
    } else {
      const spread = `${shape.spread}` as `${number}`;
      this.cone(art[`cone${spread}`]!, shape.x, shape.y, shape.angle, shape.length, fill, 0.46 * a);
      this.cone(art[`cone${spread}`]!, shape.x, shape.y, shape.angle, shape.length * (0.15 + 0.85 * k), fill, 0.42 * a);
      this.cone(art[`coneRim${spread}`]!, shape.x, shape.y, shape.angle, shape.length, rim, 0.75 * a);
    }
  }

  /** A shot in the air at `pos` heading along `dir`: a team-coloured wake behind the champion's own art. */
  drawShot(layer: FxLayer, champ: string | null, pos: Point, dir: Point, team: MobaTeam | null, age = 0): void {
    const angle = Math.atan2(dir.y, dir.x);
    const width = Math.max(0.35, Math.min(2.4, layer.width ?? layer.size));
    const length = Math.max(1.4, width * 1.8);
    const streak = this.textures.art.fxStreak;
    // The head of the streak (x 104 of 128) sits on the shot.
    this.put("over", streak, pos.x, pos.y, length, width * 1.3, { tint: teamTint(team), alpha: 0.75, rotation: angle, ax: 104 / 128 });
    const drawn = champ && layer.sprite ? this.art("over", champ, layer.sprite, team, pos, age, 0.3, angle, width * 2.2) : false;
    if (!drawn) this.put("over", streak, pos.x, pos.y, length * 0.6, width * 0.7, { tint: lighten(layer.color, 0.35), alpha: 1, rotation: angle, ax: 104 / 128 });
  }

  /** A champion's own effect art, animated once over `life`. False while it is not there to draw. */
  private art(
    level: Level,
    champ: string,
    key: string,
    team: MobaTeam | null,
    at: Point,
    age: number,
    life: number,
    rotation: number,
    span: number,
    alpha = 1,
    anchorY = 0.5,
  ): boolean {
    const frames = this.textures.effect(champ, key, team ?? "blue");
    if (!frames) return false;
    const frame = frames[Math.min(frames.length - 1, Math.floor(clamp01(age / life) * frames.length))]!;
    const fit = Math.min(1, span / (frame.width * ART_UNIT));
    this.put(level, frame, at.x, at.y, frame.width * ART_UNIT * fit, frame.height * ART_UNIT * fit, { tint: 0xffffff, alpha, rotation, ay: anchorY });
    return true;
  }

  private draw(effect: ActiveEffect, units: Map<string, Unit>, fog: MobaTeam | null, sees: ((x: number, y: number) => boolean) | undefined, reduced: boolean): void {
    const unitFrom = effect.from.id ? units.get(effect.from.id) : undefined;
    const unitTo = effect.to.id ? units.get(effect.to.id) : undefined;
    const spot = (ref: FxRef, unit: Unit | undefined): Point | undefined =>
      ref.x !== undefined && ref.y !== undefined ? { x: ref.x, y: ref.y } : unit;
    // A struck unit is followed; a telegraph or an area stays where the event put it.
    const to = (effect.part === "hit" ? unitTo : undefined) ?? spot(effect.to, unitTo);
    const from = spot(effect.from, unitFrom) ?? to;
    if (!from) return;
    const place = to ?? from;
    const team = effect.team ?? unitFrom?.team ?? null;
    const champ = effect.champ ?? (effect.kind === "attack" ? unitFrom?.champ : unitTo?.champ) ?? null;
    // Structures are in view through the fog, and so is one falling.
    const part = effect.kind === "structure_destroyed" ? "all" : fogPart(team === fog, from, place, sees);
    if (!part) return;

    if (effect.kind === "tower" && part === "all") {
      // A flash at the tower's crystal; the shot itself arrives with the sim's projectiles.
      const k = effect.age / 0.25;
      if (k < 1) this.disc(this.textures.glow, from.x, from.y - 2.7, 0.9, { tint: teamTint(team), alpha: 1 - k, add: true }, "over");
    }

    const heading = Math.atan2(place.y - from.y, place.x - from.x);
    for (const layer of layersOf(effect, champ)) {
      if (layer.phase === "windup") {
        const k = effect.age / effect.dur;
        if (effect.kind === "recall") this.recall(layer, effect, place, k, team, reduced);
        else {
          // From a hidden caster only a circle on visible ground: a beam or cone would point back.
          if (part === "place" && layer.primitive !== "ring") continue;
          this.drawTelegraph(layer, from, place, k, team, 1 - clamp01((effect.age - effect.dur) / WINDUP_TAIL_S));
        }
        continue;
      }
      if (effect.part === "area" && part === "place" && layer.primitive !== "burst" && layer.primitive !== "ring") continue;
      const k = effect.age / layer.durationS;
      if (k >= 1) continue;
      const lift = effect.part === "area" ? 0 : (unitTo?.lift ?? 0);
      const body = { x: place.x, y: place.y - lift };
      const fade = (1 - k) ** 1.4;
      const sprite = champ && layer.sprite ? layer.sprite : null;
      switch (layer.primitive) {
        case "burst": {
          const radius = layer.size * (0.6 + 0.4 * easeOut(k * 3));
          const rotation = hash01(effect.seq, 1, 0) * Math.PI * 2;
          this.put("under", this.textures.art.fxSplash, place.x, place.y, radius * 2.3, radius * 2.3, { tint: layer.color, alpha: 0.95 * (1 - k * k), rotation });
          // A hot middle, so a large blast reads as one and not as a stain.
          this.put("under", this.textures.art.fxSplash, place.x, place.y, radius * 1.3, radius * 1.3, {
            tint: lighten(layer.color, 0.5),
            alpha: 0.85 * fade,
            rotation: rotation + 2,
          });
          // Over the units only a small, short spark, whatever the area. A falling structure or
          // objective throws its cloud of dust over everything once.
          if (effect.kind === "structure_destroyed" || effect.kind === "objective_kill") {
            this.cloud(effect.seq, place, radius, lighten(layer.color, 0.2), 0.65 * fade, reduced ? 0 : k);
            break;
          }
          const flash = Math.min(1.1, Math.max(0.55, layer.size * 0.75));
          const early = 1 - clamp01(k * 1.4);
          if (early > 0) {
            this.disc(this.textures.glow, body.x, body.y, flash, { tint: layer.color, alpha: 0.4 * early, add: true }, "over");
            this.put("over", this.textures.art.fxSplash, body.x, body.y, flash * 2, flash * 2, {
              tint: lighten(layer.color, 0.4),
              alpha: 0.9 * early,
              rotation: hash01(effect.seq, 2, 0) * Math.PI * 2,
            });
          }
          if (sprite) this.impactArt(champ!, sprite, team, effect, layer, place, body, heading);
          break;
        }
        case "ring": {
          const radius = layer.size * (0.45 + 0.7 * easeOut(k));
          this.ring(place.x, place.y, radius, lighten(teamTint(team), 0.25), 0.85 * fade);
          if (effect.kind === "level_up" || effect.kind === "respawn") this.pillar(place, lighten(layer.color, 0.45), 0.7 * (1 - k * k));
          break;
        }
        case "smear": {
          // A swing starts at the attacker, so it is left out when the attacker is unseen.
          if (part !== "all") continue;
          const reach = Math.min(1.7, layer.size);
          const at = { x: from.x + Math.cos(heading) * reach * 0.45, y: from.y - 0.9 + Math.sin(heading) * reach * 0.45 };
          this.put("over", this.textures.art.fxSmear, at.x, at.y, reach * 1.7, reach * 1.7, {
            tint: lighten(layer.color, 0.3),
            alpha: 0.8 * fade,
            rotation: heading + (k - 0.5) * 1.5,
          });
          if (sprite) this.art("over", champ!, sprite, team, at, effect.age, layer.durationS, heading, reach * 1.4, fade);
          break;
        }
        case "particles":
          if (!reduced) this.particles(layer, effect, champ, team, place, body, k);
          break;
        // beam, cone and projectile only occur as telegraphs and shots.
      }
    }
  }

  /** Billows rolling outward and up from something that fell, above head height so a fight at its foot stays readable. */
  private cloud(seq: number, at: Point, radius: number, tint: number, alpha: number, k: number): void {
    for (let i = 0; i < 7; i++) {
      const a = ((i + hash01(seq, i, 5)) / 7) * Math.PI * 2;
      const out = radius * (0.25 + 0.55 * easeOut(k));
      const side = radius * (0.8 + 0.5 * hash01(seq, i, 6));
      this.put("over", this.textures.art.fxSplash, at.x + Math.cos(a) * out, at.y - 1.8 - k * 1.2 + Math.sin(a) * out * 0.55, side, side, {
        tint,
        alpha,
        rotation: a,
      });
    }
  }

  /** A soft shaft of light standing on a unit. */
  private pillar(at: Point, tint: number, alpha: number): void {
    this.put("over", this.textures.glow, at.x, at.y - 1.2, 1.5, 3.6, { tint, alpha, add: true });
  }

  /** The champion's own impact art: strips and tall pieces stand on the ground, the rest pop at body height. */
  private impactArt(champ: string, key: string, team: MobaTeam | null, effect: ActiveEffect, layer: FxLayer, place: Point, body: Point, heading: number): void {
    const frames = this.textures.effect(champ, key, team ?? "blue");
    if (!frames) return;
    const { width, height } = frames[0]!;
    if (Math.max(width, height) < PELLET_PX) return;
    const long = width >= height * 2.5;
    // A tall piece (a rock ridge) is painted standing on its lower edge.
    const stands = height >= 48;
    const span = Math.max(1.6, Math.min(5, layer.size * 2));
    const fade = 1 - clamp01((effect.age / layer.durationS - 0.7) / 0.3);
    if (stands) this.art("under", champ, key, team, place, effect.age, layer.durationS, 0, span, fade, 0.9);
    else this.art(long ? "under" : "over", champ, key, team, long ? place : body, effect.age, layer.durationS, long ? heading : 0, span, fade);
  }

  /** Motes: thrown outward from a hit, or rising around a unit for its own moments. */
  private particles(layer: FxLayer, effect: ActiveEffect, champ: string | null, team: MobaTeam | null, place: Point, body: Point, k: number): void {
    const rises = effect.kind === "death" || effect.kind === "respawn" || effect.kind === "level_up";
    const big = effect.kind === "structure_destroyed" || effect.kind === "objective_kill";
    const count = Math.min(22, Math.round(6 + layer.size * (big ? 6 : 3)));
    const frames = champ && layer.sprite ? this.textures.effect(champ, layer.sprite, team ?? "blue") : null;
    for (let i = 0; i < count; i++) {
      const a = hash01(effect.seq, i, 1) * Math.PI * 2;
      const far = 0.35 + 0.65 * hash01(effect.seq, i, 2);
      const r = layer.size * far * (rises ? 0.55 + 0.25 * k : easeOut(k));
      const up = rises ? k * (1.2 + 1.6 * hash01(effect.seq, i, 3)) : Math.sin(k * Math.PI) * (0.4 + (big ? 1.4 : 0.5) * hash01(effect.seq, i, 3));
      const x = place.x + Math.cos(a) * r;
      const y = (rises ? place.y : body.y) + Math.sin(a) * r * 0.6 - up;
      const alpha = Math.min(1, (1 - k) * 1.8);
      // Every other mote of champion art, so the burst keeps its colour.
      if (frames && i % 3 === 0) {
        const frame = frames[(i + Math.floor(k * frames.length)) % frames.length]!;
        const fit = Math.min(1, 1.4 / (frame.width * ART_UNIT));
        // Bolts and needles point the way they fly.
        const rotation = frame.width >= frame.height * 1.5 ? a : 0;
        this.put("over", frame, x, y, frame.width * ART_UNIT * fit, frame.height * ART_UNIT * fit, { tint: 0xffffff, alpha, rotation });
        continue;
      }
      const size = (big ? 0.8 : 0.36) * (0.6 + 0.8 * hash01(effect.seq, i, 4)) * (1 - 0.5 * k);
      this.put("over", this.textures.art.fxFleck, x, y, size, size, { tint: i % 2 ? layer.color : lighten(layer.color, 0.5), alpha });
    }
  }

  /** The recall channel: a circle that fills as it runs, with motes drawn up into it. */
  private recall(layer: FxLayer, effect: ActiveEffect, at: Point, progress: number, team: MobaTeam | null, reduced: boolean): void {
    if (layer.primitive === "ring") {
      this.drawTelegraph(layer, at, at, progress, team, 0.9);
      return;
    }
    this.pillar(at, lighten(teamTint(team), 0.35), 0.2 + 0.4 * clamp01(progress));
    if (reduced) return;
    for (let i = 0; i < 12; i++) {
      const phase = (effect.age * 0.8 + hash01(effect.seq, i, 1)) % 1;
      const a = hash01(effect.seq, i, 2) * Math.PI * 2;
      const size = 0.45 * (1 - phase * 0.5);
      this.put("over", this.textures.art.fxFleck, at.x + Math.cos(a) * layer.size * 0.7, at.y + Math.sin(a) * layer.size * 0.4 - phase * 2.6, size, size, {
        tint: lighten(i % 2 ? layer.color : teamTint(team), 0.3),
        alpha: Math.sin(phase * Math.PI),
      });
    }
  }
}
