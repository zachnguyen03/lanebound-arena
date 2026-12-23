/**
 * Draws the effects of fx.ts with pooled sprites. Every frame is rebuilt from the values given,
 * so a pooled sprite never carries anything from an earlier draw into the picture.
 */
import { NineSliceSprite, Sprite, Texture, type Container } from "pixi.js";
import { hash01, MOBA_DT, type MobaEvent, type MobaTeam } from "@sim/moba/index";
import { KITS } from "../../../../data/champions/kits.js";
import { champProfile } from "../champ-style";
import { ART_PX, ART_RISE, ART_WIDE, artLength, CAMERA_PX, CAMERA_PY, GROUND_SQUASH, screenAngle } from "../cameraRig";
import type { Shown } from "./fog";
import { activeEffects, placeEffect, telegraphShape, WINDUP_TAIL_S, type ActiveEffect, type FxUnit, type Point } from "./fx";
import { recipeFor, type FxLayer } from "./fx-recipes";
import type { Layers } from "./stage";
import { CHAMP_RING, FX_RIM, type Textures } from "./textures";
import { TEAM_TINT, UNIT_HEIGHT } from "./units";

const PX = CAMERA_PX;
const GOLD = 0xf2c14e;
/** Ground units: the team ring is sized as art. */
const MARKER_RADIUS = CHAMP_RING * 1.32 * ART_WIDE;
/** An object smaller than this across is a shot's pellet: lying on a hit it says nothing. */
const PELLET = 0.72;
/** How high above the ground a shot flies, and a tower's leaves its crystal. */
const CHEST = UNIT_HEIGHT.champion * 0.39;
const MINION_CHEST = UNIT_HEIGHT.melee * 0.45;
/** A shot comes down (or up) to a minion's chest over this last stretch. */
const DIVE = 1.5;
const CRYSTAL = 2.7;
/** The streak's head is this far along its texture. */
const HEAD = 104 / 128;
/** Objects with a red fletching, which a red trail swallows. */
const ARROWS = new Set(["arrow", "skill", "bolt"]);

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

/**
 * `under` lies below the units, on the foreshortened ground: sizes are in ground units. `over` stands
 * above them (but below the minion health bars): sizes are in art units, and a height `h` above the
 * ground is given as `y - h * ART_RISE`.
 */
type Level = "under" | "over";
interface Look {
  tint: number;
  alpha: number;
  rotation?: number;
  /** Anchor, default the centre. */
  ax?: number;
  ay?: number;
  add?: boolean;
  /** Mirrored top to bottom. */
  flip?: boolean;
  /** Art that stands on the ground: in `under`, keeps its own size and proportions. */
  upright?: boolean;
}

export function unitsOf({ champions, minions, dying, frame }: Shown): Map<string, FxUnit> {
  const out = new Map<string, FxUnit>();
  for (const s of champions) out.set(s.unit.id, { x: s.x, y: s.y, team: s.unit.team, champ: s.unit.champ, lift: UNIT_HEIGHT.champion * (s.unit.alive ? 0.43 : 0.13), fade: s.fade });
  for (const list of [minions, dying]) for (const s of list) out.set(s.unit.id, { x: s.x, y: s.y, team: s.unit.team, lift: UNIT_HEIGHT[s.unit.kind] / 2, fade: s.fade });
  // Enemy minions out of sight are not shown, but effects must still know to leave them unmarked.
  for (const m of frame.minions) if (!out.has(m.id)) out.set(m.id, { x: m.x, y: m.y, team: m.team, lift: UNIT_HEIGHT[m.kind] / 2 });
  for (const s of frame.structures) out.set(s.id, { x: s.x, y: s.y, team: s.team, lift: 1.5, structure: true });
  for (const c of frame.camps) out.set(c.id, { x: c.x, y: c.y, lift: 0.9 });
  return out;
}

/** What a shot looks like: its recipe's flight layer. */
function shotLayer(champ: string | null, skill: "Q" | "W" | "R" | null, kind: "skill" | "attack" | "tower" | "minion"): FxLayer {
  const flight = recipeFor(champ, skill, kind).layers.find((l) => l.phase === "flight");
  if (flight) return flight;
  // A line skill too short for its recipe to fly still leaves as a shot.
  const ab = champ && skill ? KITS[champ]?.[skill] : undefined;
  const color = champ ? Number.parseInt(champProfile(champ).primary.slice(1), 16) : 0xffffff;
  return { primitive: "projectile", phase: "flight", color, size: ab?.width ?? 0.5, durationS: 0 };
}

export class Effects {
  private sprites: Record<Level, Sprite[]> = { under: [], over: [] };
  private slabs: NineSliceSprite[] = [];
  private used = { under: 0, over: 0, slab: 0 };
  /** Draw order within a frame; pooled sprites are reused in any order, so it is set each time. */
  private order = 0;
  /** Of the layer being drawn: it fades with the unit it goes with. */
  private opacity = 1;
  private time = 0;
  private parents: Record<Level, Container>;

  constructor(layers: Layers, private textures: Textures) {
    this.parents = { under: layers.groundFx, over: layers.foreFx };
    layers.groundFx.sortableChildren = layers.foreFx.sortableChildren = true;
  }

  /** `saw` is the fogged team's sight of an enemy at an earlier time (see placeEffect). */
  update(
    events: MobaEvent[],
    time: number,
    shown: Shown,
    fog: MobaTeam | null,
    sees: ((x: number, y: number) => boolean) | undefined,
    reduced: boolean,
    saw?: (id: string, t: number) => boolean,
  ): void {
    this.begin();
    this.time = time;
    const effects = activeEffects(events, time);
    const units = effects.length ? unitsOf(shown) : new Map<string, FxUnit>();
    for (const effect of effects) this.draw(effect, units, fog, sees, reduced, saw);
    this.shots(shown, time, fog, sees);
    this.end();
  }

  begin(): void {
    this.used.under = this.used.over = this.used.slab = 0;
    this.order = 0;
    this.opacity = 1;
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
    const ground = level === "under";
    s.position.set(x * PX, y * (ground ? PX : CAMERA_PY));
    const across = ground && !look.upright ? PX : ART_PX;
    s.setSize(w * across, ground && look.upright ? (h * ART_PX) / GROUND_SQUASH : h * across);
    // setSize keeps the sign a pooled sprite had.
    s.scale.y = (look.flip ? -1 : 1) * Math.abs(s.scale.y);
    s.rotation = look.rotation ?? 0;
    s.tint = look.tint;
    s.alpha = look.alpha * this.opacity;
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
    s.alpha = alpha * this.opacity;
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

  /**
   * A shot in the air at `pos` heading along `dir`: a team-coloured wake behind the champion's own
   * object. `wake` is how far behind the shot the wake may reach.
   */
  drawShot(layer: FxLayer, champ: string | null, pos: Point, dir: Point, team: MobaTeam | null, wake = Infinity): void {
    const angle = screenAngle(dir.x, dir.y);
    const width = Math.max(0.35, Math.min(2.4, layer.width ?? layer.size));
    const length = Math.min(Math.max(1.8, width * 1.8), wake / HEAD);
    const streak = this.textures.art.fxStreak;
    const arrow = team === "red" && !!layer.sprite && ARROWS.has(layer.sprite);
    const tint = arrow ? lighten(teamTint(team), 0.55) : teamTint(team);
    // The head of the streak sits on the shot.
    if (length > 0.1) this.put("over", streak, pos.x, pos.y, length, width * 1.3, { tint, alpha: arrow ? 0.6 : 0.75, rotation: angle, ax: HEAD });
    const drawn = champ && layer.sprite ? this.art("over", champ, layer.sprite, pos, angle, width * 2.2) : false;
    if (!drawn) {
      const core = Math.max(0.4, length * 0.6);
      this.put("over", streak, pos.x, pos.y, core, width * 0.7, { tint: lighten(layer.color, 0.35), alpha: 1, rotation: angle, ax: HEAD });
    }
  }

  /**
   * The frame's shots. Under fog one shows only while the team sees where it is, and its wake ends
   * where sight does, so nothing leads back to a shooter in the dark. The team's own line skill is
   * the exception: it flies where the team sent it.
   */
  private shots(shown: Shown, time: number, fog: MobaTeam | null, sees?: (x: number, y: number) => boolean): void {
    this.opacity = 1;
    // Only minions the viewer is shown, so that no shot points at a hidden one.
    const minions = new Map([...shown.minions, ...shown.dying].map((s) => [s.unit.id, s]));
    for (const { unit: p, x, y, target } of shown.projectiles ?? []) {
      const ability = p.champ && p.skill ? KITS[p.champ]?.[p.skill] : undefined;
      const free = !sees || (p.team === fog && ability?.shape === "line");
      if (!free && !sees(x, y)) continue;
      // The id is `tick:source:what`.
      const age = Math.max(0, time - parseInt(p.id, 10) * MOBA_DT);
      let wake = 0.4 + age * 14;
      if (!free) {
        let seen = 0;
        while (seen < Math.min(wake, 4) && sees(x - p.dx * (seen + 0.25), y - p.dy * (seen + 0.25))) seen += 0.25;
        wake = Math.min(wake, seen);
      }
      let lift = p.kind === "minion" ? MINION_CHEST : CHEST;
      let slope = 0;
      if (p.kind === "tower") {
        lift = Math.max(CHEST, CRYSTAL - age * 6);
        if (lift > CHEST) slope = (6 / 13) * ART_RISE;
        const tower = shown.frame.structures.find((s) => p.id.includes(`:${s.id}:`));
        if (tower && age < 0.25) this.disc(this.textures.glow, tower.x, tower.y - CRYSTAL * ART_RISE, 0.9, { tint: teamTint(p.team), alpha: 1 - age / 0.25, add: true }, "over");
      }
      const to = target ? minions.get(target) : undefined;
      if (to) {
        // unitsOf's lift, so the shot ends where the hit shows.
        const chest = UNIT_HEIGHT[to.unit.kind] / 2;
        lift = chest + (lift - chest) * clamp01(Math.hypot(to.x - x, to.y - y) / DIVE);
      }
      const layer = shotLayer(p.champ, p.skill, p.kind);
      // Minion shots are many: small and faint, so champions' shots stand out.
      this.opacity = p.kind === "minion" ? 0.6 : 1;
      // The wake is measured along the path on the ground; the streak is art.
      const look = artLength(p.dx, p.dy) / (Math.hypot(p.dx, p.dy) || 1);
      this.drawShot(layer, p.champ, { x, y: y - lift * ART_RISE }, { x: p.dx, y: p.dy + slope }, p.team, wake * look);
      this.opacity = 1;
    }
  }

  /** A champion's rendered object, no longer than `span`. False while it is not there to draw. */
  private art(level: Level, champ: string, key: string, at: Point, rotation: number, span: number, alpha = 1, anchorY = 0.5, upright = false): boolean {
    const shot = this.textures.shot(champ, key);
    if (!shot) return false;
    const fit = Math.min(1, span / shot.width);
    // Turned to point left it would be lit from below, so it is mirrored back.
    const flip = Math.cos(rotation) < 0;
    this.put(level, shot.texture, at.x, at.y, shot.width * fit, shot.height * fit, { tint: 0xffffff, alpha, rotation, ay: anchorY, flip, upright });
    return true;
  }

  private draw(
    effect: ActiveEffect,
    units: Map<string, FxUnit>,
    fog: MobaTeam | null,
    sees: ((x: number, y: number) => boolean) | undefined,
    reduced: boolean,
    saw?: (id: string, t: number) => boolean,
  ): void {
    const placed = placeEffect(effect, units, fog, sees, saw && ((id) => saw(id, this.time - effect.age)));
    if (!placed) return;
    const { from, at: place, angle: heading, team, champ, lift: height, layers } = placed;

    this.opacity = 1;
    for (const layer of layers) {
      this.opacity = layer.alpha;
      if (layer.phase === "windup") {
        const k = effect.age / effect.dur;
        if (effect.kind === "recall") this.recall(layer, effect, place, k, team, reduced);
        else this.drawTelegraph(layer, from, place, k, team, 1 - clamp01((effect.age - effect.dur) / WINDUP_TAIL_S));
        continue;
      }
      const k = effect.age / layer.durationS;
      if (k >= 1) continue;
      const lift = effect.part === "area" ? 0 : height;
      const body = { x: place.x, y: place.y - lift * ART_RISE };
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
            this.cloud(effect.seq, place, radius, lighten(layer.color, 0.2), 0.65 * fade, reduced ? 0 : k, units);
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
          if (sprite) this.impactArt(champ!, sprite, effect, layer, place, body, heading);
          break;
        }
        case "ring": {
          const radius = layer.size * (0.45 + 0.7 * easeOut(k));
          this.ring(place.x, place.y, radius, lighten(teamTint(team), 0.25), 0.85 * fade);
          if (effect.kind === "level_up" || effect.kind === "respawn") this.pillar(place, lighten(layer.color, 0.45), 0.7 * (1 - k * k));
          break;
        }
        case "smear": {
          const reach = Math.min(1.7, layer.size);
          const at = { x: from.x + Math.cos(heading) * reach * 0.45, y: from.y - CHEST * ART_RISE + Math.sin(heading) * reach * 0.45 };
          this.put("over", this.textures.art.fxSmear, at.x, at.y, reach * 1.7, reach * 1.7, {
            tint: lighten(layer.color, 0.3),
            alpha: 0.8 * fade,
            rotation: screenAngle(Math.cos(heading), Math.sin(heading)) + (k - 0.5) * 1.5,
          });
          break;
        }
        case "particles":
          if (!reduced) this.particles(layer, effect, champ, place, body, k, units);
          break;
        // beam, cone and projectile only occur as telegraphs and shots.
      }
    }
  }

  /**
   * How much of a puff of dust `reach` across may show at (x, y): little where it would cover a
   * champion. Only as far as the champion is shown, so a hidden enemy leaves no hole.
   */
  private thinned(units: ReadonlyMap<string, FxUnit>, x: number, y: number, reach: number): number {
    let cover = 0;
    for (const u of units.values()) {
      if (!u.champ) continue;
      // The body's middle is about half its height above the feet.
      const middle = u.y - UNIT_HEIGHT.champion * 0.48 * ART_RISE;
      cover = Math.max(cover, clamp01((reach + 0.5 - artLength(x - u.x, y - middle)) / 0.5) * (u.fade ?? 1));
    }
    return 1 - 0.8 * cover;
  }

  /** Billows rolling outward and up from something that fell, above head height; thinner over champions. */
  private cloud(seq: number, at: Point, radius: number, tint: number, alpha: number, k: number, units: ReadonlyMap<string, FxUnit>): void {
    for (let i = 0; i < 7; i++) {
      const a = ((i + hash01(seq, i, 5)) / 7) * Math.PI * 2;
      const out = radius * (0.25 + 0.55 * easeOut(k));
      const side = radius * (0.8 + 0.5 * hash01(seq, i, 6));
      // Laid out in art units, so it keeps its shape against what fell.
      const x = at.x + Math.cos(a) * out * ART_WIDE;
      const y = at.y - (1.8 + k * 1.2 - Math.sin(a) * out * 0.55) * ART_RISE;
      this.put("over", this.textures.art.fxSplash, x, y, side, side, { tint, alpha: alpha * this.thinned(units, x, y, side * 0.4), rotation: a });
    }
  }

  /** A soft shaft of light standing on a unit. */
  private pillar(at: Point, tint: number, alpha: number): void {
    this.put("over", this.textures.glow, at.x, at.y - UNIT_HEIGHT.champion * 0.52 * ART_RISE, UNIT_HEIGHT.champion * 0.65, UNIT_HEIGHT.champion * 1.57, { tint, alpha, add: true });
  }

  /** The champion's own object at a hit: what is of the ground stays there, the rest pops at body height. */
  private impactArt(champ: string, key: string, effect: ActiveEffect, layer: FxLayer, place: Point, body: Point, heading: number): void {
    const shot = this.textures.shot(champ, key);
    if (!shot || Math.max(shot.width, shot.height) < PELLET) return;
    const span = Math.max(1.6, Math.min(5, layer.size * 2));
    const fade = 1 - clamp01((effect.age / layer.durationS - 0.7) / 0.3);
    // What is of the ground keeps its own size. A ridge is drawn standing on its lower edge.
    if (shot.pose === "standing") this.art("under", champ, key, place, 0, shot.width, fade, 0.9, true);
    else if (shot.pose === "flat") this.art("under", champ, key, place, heading, shot.width, fade);
    else this.art("over", champ, key, body, screenAngle(Math.cos(heading), Math.sin(heading)), span, fade);
  }

  /** Motes: thrown outward from a hit, or rising around a unit for its own moments. */
  private particles(layer: FxLayer, effect: ActiveEffect, champ: string | null, place: Point, body: Point, k: number, units: ReadonlyMap<string, FxUnit>): void {
    const rises = effect.kind === "death" || effect.kind === "respawn" || effect.kind === "level_up";
    const big = effect.kind === "structure_destroyed" || effect.kind === "objective_kill";
    const count = Math.min(22, Math.round(6 + layer.size * (big ? 6 : 3)));
    const shot = champ && layer.sprite ? this.textures.shot(champ, layer.sprite) : null;
    for (let i = 0; i < count; i++) {
      const a = hash01(effect.seq, i, 1) * Math.PI * 2;
      const far = 0.35 + 0.65 * hash01(effect.seq, i, 2);
      const r = layer.size * far * (rises ? 0.55 + 0.25 * k : easeOut(k));
      const up = rises ? k * UNIT_HEIGHT.champion * (0.52 + 0.7 * hash01(effect.seq, i, 3)) : Math.sin(k * Math.PI) * (0.4 + (big ? 1.4 : 0.5) * hash01(effect.seq, i, 3));
      const x = place.x + Math.cos(a) * r;
      const y = (rises ? place.y : body.y) + Math.sin(a) * r - up * ART_RISE;
      const alpha = Math.min(1, (1 - k) * 1.8);
      // Every third mote is the champion's object, so the burst says whose it is.
      if (shot && i % 3 === 0) {
        const fit = Math.min(1, 1.4 / shot.width);
        // Arrows and shards point the way they fly.
        const rotation = shot.width >= shot.height * 1.5 ? screenAngle(Math.cos(a), Math.sin(a)) : 0;
        this.put("over", shot.texture, x, y, shot.width * fit, shot.height * fit, { tint: 0xffffff, alpha, rotation, flip: Math.cos(rotation) < 0 });
        continue;
      }
      const size = (big ? 0.8 : 0.36) * (0.6 + 0.8 * hash01(effect.seq, i, 4)) * (1 - 0.5 * k);
      const clear = big ? this.thinned(units, x, y, size / 2) : 1;
      this.put("over", this.textures.art.fxFleck, x, y, size, size, { tint: i % 2 ? layer.color : lighten(layer.color, 0.5), alpha: alpha * clear });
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
      this.put("over", this.textures.art.fxFleck, at.x + Math.cos(a) * layer.size * 0.7, at.y + Math.sin(a) * layer.size * 0.7 - phase * UNIT_HEIGHT.champion * 1.13 * ART_RISE, size, size, {
        tint: lighten(i % 2 ? layer.color : teamTint(team), 0.3),
        alpha: Math.sin(phase * Math.PI),
      });
    }
  }
}
