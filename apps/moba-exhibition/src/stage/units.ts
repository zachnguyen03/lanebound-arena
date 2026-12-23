import { Mesh, MeshPlane, Sprite, Texture, type MeshGeometry } from "pixi.js";
import type { MobaEvent, MobaTeam } from "@sim/moba/index";
import { MAP_SOURCE } from "@sim/moba/map/source";
import { ART_PX, ART_RISE, CAMERA_PX, CAMERA_PY } from "../cameraRig";
import { champProfile, type WalkRigKind } from "../champ-style";
import type { Shown } from "./fog";
import { brushRingDepth, inside, TREE, TREE_PROPS, type Standing } from "./occluders";
import { eventIndexAt, MINION_SCALE } from "./sampling";
import type { Layers } from "./stage";
import { CHAMP_RING, depth, groundMark, minionSheet, placeMark, UNIT_HEIGHT, type Textures } from "./textures";
import { walkPose } from "./walk";

const PX = CAMERA_PX;
export const TEAM_TINT: Record<MobaTeam, number> = { blue: 0x4da3ff, red: 0xf5477a };
const GOLD = 0xf2c14e;

export { UNIT_HEIGHT };
/** Shadow half-widths in world units (art-style.md). */
const SHADOW_HALF = { champion: 0.38, melee: 0.27, caster: 0.27, siege: 0.44, super: 0.44 } as const;
/** Health bars of the larger minions, in CSS px: under the champions' 53 x 6 and 34 x 5 (hud-overlay-2d). */
const MINION_BAR = { camera: [32, 4], full: [22, 3] } as const;
/** How design px reach the screen. */
export interface Screen {
  /** CSS px per design px. */
  scale: number;
  mode: "full" | "camera";
}
/** Banner-empowered minions are drawn larger. */
const BANNER_SIZE = 1.15;
/** Pose strips: 128 px cells, feet near y = 119, a standing body about 112 px tall. */
const CHAMP_FOOT = 119 / 128;
const CHAMP_BODY_PX = 112;

/** A blow that a shield took whole flashes in the shield's colour, and weaker. */
const SHIELD_FLASH = 0x8fd8ff;
/** Longest wind-up plus the strike after it, so a cast in progress is found. */
const CAST_LOOKBACK_S = 3;
const STRIKE_S = 0.26;

/** Where brush grass reaches: the outline and its southern fringe (occluders.ts). */
function inBrush(x: number, y: number): boolean {
  return MAP_SOURCE.brush.some((z) => inside(x, y, z.points) || inside(x, y - 0.4 * ART_RISE, z.points));
}

/** Everything a brush ring has to pass under when it stands further south. */
function standingIn({ frame, champions, minions }: Shown): Standing[] {
  const at = (halfW: number) => (p: { x: number; y: number }) => ({ x: p.x, y: p.y, halfW });
  return [
    ...champions.filter((c) => c.unit.alive && c.fade !== 0).map(at(UNIT_HEIGHT.champion * 0.3)),
    ...minions.map(at(0.5 * MINION_SCALE)),
    ...TREE_PROPS.map(at(TREE.halfW)),
    ...frame.structures.map(at(1.6)),
    ...frame.camps.filter((c) => c.alive).map(at(1.2)),
    ...(frame.wards ?? []).map(at(0.3)),
  ];
}

/** A standing champion's chest rises by up to this share of its height, once per cycle. */
const BREATH = 0.015;
const BREATH_S = 3.2;
/** Walk mesh: 9 x 9 vertices, a 16 px grid on a pose cell (under Pixi's 100 vertex batching limit). */
const MESH = 9;
/** How far the legs at each column from the middle follow the stride; the edges hold wide weapons. */
const LEG_REACH = [0, 0.7, 1, 0.8, 0.3];
/** walkPose's swing is subtle at map size; scaled up, but under the 16 px column spacing. */
const STRIDE_GAIN: Record<WalkRigKind, number> = { heavy: 1.8, agile: 1.3, beast: 0.95, float: 1 };
/** Height a swinging foot leaves the ground, in body heights. */
const FOOT_LIFT = 0.09;
/** The paintings stand wide; walking feet are drawn in under the body, in body heights. */
const NARROW: Record<WalkRigKind, number> = { heavy: 0.04, agile: 0.04, beast: 0, float: 0 };

/**
 * World units of ground per walk cycle. A planted foot travels back four swings
 * per cycle relative to the body, so at this length it stays put.
 */
function cycleLength(rig: WalkRigKind): number {
  const swing = walkPose(0.25, Infinity, 1, rig).legs[0] * STRIDE_GAIN[rig];
  return swing > 0 ? 4 * swing * UNIT_HEIGHT.champion : 2.4;
}

/** Writes the rest grid, or the walking one when `walk` is given. The art faces +x. */
function bend(geometry: MeshGeometry, w: number, h: number, walk?: { rig: WalkRigKind; walked: number; speed: number }): void {
  const out = geometry.positions;
  const body = (h * CHAMP_BODY_PX) / 128;
  const foot = h * CHAMP_FOOT;
  const phase = walk ? walk.walked / cycleLength(walk.rig) : 0;
  const pose = walk && walkPose(phase, walk.speed, 1, walk.rig);
  const peak = walk ? walkPose(0.25, walk.speed, 1, walk.rig).legs[0] : 0;
  // Triangle wave from walkPose's sine, so a planted foot moves at an even pace.
  const swing = [0, 1].map((leg) =>
    pose && peak > 0 ? Math.asin(Math.max(-1, Math.min(1, pose.legs[leg]! / peak))) * (2 / Math.PI) * peak * STRIDE_GAIN[walk!.rig] : 0,
  );
  const forward = Math.cos(phase * Math.PI * 2);
  // Reaches full stride at the same speed as walkPose.
  const amp = walk ? Math.min(1, walk.speed / 2) : 0;
  const lift = [Math.max(0, forward), Math.max(0, -forward)].map((v) => (peak > 0 ? v * FOOT_LIFT * amp : 0));
  const narrow = walk ? NARROW[walk.rig] * amp : 0;

  for (let row = 0; row < MESH; row++) {
    for (let col = 0; col < MESH; col++) {
      let x = (col / (MESH - 1)) * w;
      let y = (row / (MESH - 1)) * h;
      if (pose) {
        const side = col - (MESH - 1) / 2;
        const leg = side < 0 ? 0 : 1;
        /** 0 at the hips, 1 from the shins down. */
        const low = Math.max(0, Math.min(1, (y / h - 80 / 128) / (32 / 128)));
        const reach = low * LEG_REACH[Math.abs(side)]!;
        x += (swing[leg]! + (leg === 0 ? narrow : -narrow)) * body * reach + pose.lean * Math.max(0, foot - y);
        // Floaters have no planted foot, so all of them rises.
        y -= lift[leg]! * body * reach + pose.bob * body * (walk!.rig === "float" ? 1 : 1 - low);
      }
      const i = (row * MESH + col) * 2;
      out[i] = x;
      out[i + 1] = y;
    }
  }
  geometry.getBuffer("aPosition").update();
}

interface View {
  shadow: Sprite;
  seen: number;
}

interface ChampionView extends View {
  ring: Sprite;
  /** Drawn over the grass while in a brush, sorted among the units. */
  ringFront: Sprite;
  x: number;
  y: number;
  body: MeshPlane;
  /** The body again, added over itself: the hit flash. It shares the walk mesh. */
  flash: Mesh;
  ghosts: Sprite[];
  recallRing: Sprite;
  /** Under fog, one the viewing team has to see. */
  enemy: boolean;
  /** Timing read from events, refreshed every frame. */
  pose: number;
  aimX: number;
  /** Release of the cast that set the pose, so that an interruption can take it back. */
  releaseAt: number;
  spawnAge: number;
}

/** No team ring: the sprite carries the team colour. */
interface MinionView extends View {
  body: Sprite;
  barBack: Sprite;
  barFill: Sprite;
}

/** Champions and minions: one pooled set of sprites per unit id. */
export class Units {
  private champions = new Map<string, ChampionView>();
  private minions = new Map<string, MinionView>();
  private spare: MinionView[] = [];
  private pass = 0;
  private screen: Screen = { scale: 1, mode: "full" };

  constructor(private layers: Layers, private textures: Textures) {}

  private view(): View {
    return {
      shadow: groundMark(this.layers.shadows, this.textures.shadow),
      seen: 0,
    };
  }

  /** `breathe` while the replay runs and motion is wanted; `saw` as for effects. */
  update(sample: Shown, events: MobaEvent[], time: number, breathe = false, saw?: (id: string, t: number) => boolean, screen = this.screen): void {
    this.screen = screen;
    this.pass++;
    this.updateChampions(sample, events, time, breathe, saw);
    this.updateMinions(sample);
  }

  private updateChampions(sample: Shown, events: MobaEvent[], time: number, breathe: boolean, saw?: (id: string, t: number) => boolean): void {
    for (const s of sample.champions) {
      let v = this.champions.get(s.unit.id);
      if (!v) {
        const body = new MeshPlane({ texture: this.textures.disc, verticesX: MESH, verticesY: MESH });
        v = {
          ...this.view(),
          ring: groundMark(this.layers.rings, this.textures.ring),
          ringFront: groundMark(this.layers.units, this.textures.ringFront),
          x: 0,
          y: 0,
          body: this.layers.units.addChild(body),
          flash: this.layers.units.addChild(new Mesh({ geometry: body.geometry, texture: this.textures.disc, blendMode: "add", visible: false })),
          ghosts: [],
          recallRing: groundMark(this.layers.rings, this.textures.ring),
          pose: 0,
          aimX: 0,
          releaseAt: 0,
          spawnAge: 99,
          enemy: false,
        };
        v.recallRing.tint = GOLD;
        this.champions.set(s.unit.id, v);
      }
      v.seen = this.pass;
      v.enemy = s.fade !== undefined;
      v.x = s.x;
      v.y = s.y;
      v.pose = 0;
      v.aimX = 0;
      v.releaseAt = 0;
      v.spawnAge = 99;
    }
    this.readEvents(events, time, saw);

    const standing = standingIn(sample);
    for (const [index, s] of sample.champions.entries()) {
      const c = s.unit;
      const v = this.champions.get(c.id)!;
      const fade = s.fade ?? 1;
      const shown = fade > 0;
      const alive = c.alive;
      const recall = alive && c.recall;
      const facing = alive && v.aimX !== 0 ? (v.aimX > 0 ? 1 : -1) : s.facing;
      const pop = alive && v.spawnAge < 0.45 ? 1 - (1 - v.spawnAge / 0.45) ** 3 : 1;

      placeMark(v.shadow, s.x, s.y, SHADOW_HALF.champion * (alive ? 1 : 1.5));
      v.shadow.visible = shown;
      v.shadow.alpha = (alive ? 1 : 0.5) * fade;
      placeMark(v.ring, s.x, s.y, CHAMP_RING);
      v.ring.tint = TEAM_TINT[c.team];
      v.ring.visible = alive && shown;
      v.ring.alpha = v.ringFront.alpha = v.recallRing.alpha = fade;
      v.ringFront.visible = alive && shown && inBrush(s.x, s.y);
      if (v.ringFront.visible) {
        placeMark(v.ringFront, s.x, s.y, CHAMP_RING);
        v.ringFront.zIndex = brushRingDepth(s.x, s.y, standing);
        v.ringFront.tint = TEAM_TINT[c.team];
      }
      v.recallRing.visible = recall && shown;
      if (recall) {
        placeMark(v.recallRing, s.x, s.y, UNIT_HEIGHT.champion * (0.457 + 0.052 * Math.sin(time * 5.2)));
      }

      const body = v.body;
      const pose = recall ? 3 : alive ? v.pose : 0;
      const texture = this.textures.pose(c.champ, pose);
      body.visible = texture !== undefined && shown;
      body.position.set(s.x * PX, s.y * CAMERA_PY);
      // Corpses lie under whoever walks over them. The index keeps two champions on one spot in a fixed order.
      body.zIndex = depth(s.x, alive ? s.y : s.y - 1) + index * 1e-6;
      body.alpha = (alive ? 1 : 0.7) * (0.35 + 0.65 * pop) * fade;
      body.rotation = alive ? 0 : -facing * 1.35;
      if (texture) {
        if (body.texture !== texture) body.texture = texture;
        body.pivot.set(texture.width / 2, texture.height * CHAMP_FOOT);
        const bodyPx = (CHAMP_BODY_PX * texture.height) / 128;
        const scale = ((UNIT_HEIGHT.champion * ART_PX) / bodyPx) * (0.72 + 0.28 * pop);
        body.scale.set(facing * scale, scale);
        body.tint = alive ? 0xffffff : 0x8d97ab;
        // Only the standing painting walks; attack and cast poses stay as painted.
        const walking = alive && pose === 0 && s.speed > 0;
        const walk = walking ? { rig: champProfile(c.champ).walkRig, walked: s.walked, speed: s.speed } : undefined;
        bend(body.geometry, texture.width, texture.height, walk);
      } else if (texture === null) {
        const disc = this.textures.disc;
        const scale = (UNIT_HEIGHT.champion * 0.6 * ART_PX) / disc.width;
        if (body.texture !== disc) body.texture = disc;
        body.pivot.set(disc.width / 2, disc.height);
        body.scale.set(scale);
        body.tint = alive ? TEAM_TINT[c.team] : 0x8d97ab;
        bend(body.geometry, disc.width, disc.height);
      }

      // Feet stay put: the pivot is on the ground line. Fades out as the champion starts to walk.
      if (breathe && alive) {
        const wave = 0.5 + 0.5 * Math.sin((time / BREATH_S + index * 0.618) * Math.PI * 2);
        body.scale.y *= 1 + BREATH * wave * Math.max(0, 1 - s.speed);
      }
      this.flashAndTrail(v, s, fade);
    }

    for (const [id, v] of this.champions) {
      if (v.seen === this.pass) continue;
      this.champions.delete(id);
      const { geometry } = v.body;
      for (const child of [v.shadow, v.ring, v.ringFront, v.recallRing, v.flash, v.body, ...v.ghosts]) child.destroy();
      geometry.destroy(true);
    }
  }

  private flashAndTrail(v: ChampionView, s: Shown["champions"][number], fade: number): void {
    const { body, flash } = v;
    flash.visible = body.visible && s.flash !== undefined;
    if (flash.visible) {
      flash.texture = body.texture;
      flash.position.copyFrom(body.position);
      flash.pivot.copyFrom(body.pivot);
      flash.scale.copyFrom(body.scale);
      flash.zIndex = body.zIndex + 1e-7;
      flash.tint = s.flash!.shield ? SHIELD_FLASH : 0xffffff;
      flash.alpha = s.flash!.alpha * fade * (s.flash!.shield ? 0.6 : 1);
    }

    const trail = body.visible ? (s.trail ?? []) : [];
    while (v.ghosts.length < trail.length) v.ghosts.push(this.layers.units.addChild(new Sprite({ label: "ghost", blendMode: "add" })));
    v.ghosts.forEach((ghost, n) => {
      const at = trail[n];
      ghost.visible = at !== undefined;
      if (!at) return;
      ghost.texture = body.texture;
      ghost.position.set(at.x * PX, at.y * CAMERA_PY);
      ghost.pivot.copyFrom(body.pivot);
      ghost.scale.copyFrom(body.scale);
      ghost.tint = TEAM_TINT[s.unit.team];
      ghost.alpha = at.alpha * fade;
      ghost.zIndex = depth(at.x, at.y) - 1e-3;
    });
  }

  /**
   * Pose, aim and respawn timing for the champions on screen. A cast holds its wind-up pose until
   * the release and then strikes; an attack is instant, so it raises its arm just before.
   */
  private readEvents(events: MobaEvent[], time: number, saw?: (id: string, t: number) => boolean): void {
    for (let i = eventIndexAt(events, time - CAST_LOOKBACK_S); i < events.length; i++) {
      const e = events[i]!;
      const age = time - e.t;
      if (age < -0.4) break;
      if (e.type !== "ability_cast" && e.type !== "cast_interrupted" && e.type !== "basic_attack" && e.type !== "champion_respawn") continue;
      const v = this.champions.get(e.unit_id as string);
      if (!v) continue;
      if (e.type === "cast_interrupted") {
        if (age >= 0 && v.releaseAt > e.t) v.pose = v.aimX = v.releaseAt = 0;
        continue;
      }
      // An enemy that acts out of sight, while still fading, must not turn to show its aim.
      if (v.enemy && saw && !saw(e.unit_id as string, Math.min(e.t, time))) continue;
      if (e.type === "champion_respawn") {
        if (age >= 0) v.spawnAge = age;
        continue;
      }
      if (e.type === "ability_cast") {
        const release = typeof e.release_t === "number" ? e.release_t : e.t;
        if (age < 0 || time >= release + STRIKE_S) continue;
        v.pose = time < release - 1e-9 ? 3 : 2;
        v.releaseAt = release;
        if (typeof e.x === "number" && typeof e.caster_x === "number") v.aimX = e.x - e.caster_x;
      } else {
        if (age >= 0 && age < 0.22) v.pose = 2;
        else if (age < 0 && age > -0.16) v.pose = 1;
        else continue;
        if (typeof e.target_x === "number") v.aimX = e.target_x - v.x;
      }
    }
  }

  private updateMinions(sample: Shown): void {
    for (const s of sample.minions) this.drawMinion(s, true);
    for (const s of sample.dying) this.drawMinion(s, false);

    for (const [id, v] of this.minions) {
      if (v.seen === this.pass) continue;
      v.shadow.visible = v.body.visible = v.barBack.visible = v.barFill.visible = false;
      this.minions.delete(id);
      this.spare.push(v);
    }
  }

  private drawMinion(s: Shown["minions"][number], alive: boolean): void {
    const m = s.unit;
    let v = this.minions.get(m.id);
    if (!v) {
      v = this.spare.pop() ?? {
        ...this.view(),
        body: this.layers.units.addChild(new Sprite()),
        barBack: this.layers.foreFx.addChild(new Sprite(Texture.WHITE)),
        barFill: this.layers.foreFx.addChild(new Sprite(Texture.WHITE)),
      };
      this.minions.set(m.id, v);
    }
    v.seen = this.pass;
    const banner = m.banner === true;
    const size = banner ? BANNER_SIZE : 1;
    const fade = s.fade ?? 1;

    placeMark(v.shadow, s.x, s.y, SHADOW_HALF[m.kind] * size);
    v.shadow.visible = true;
    v.shadow.alpha = (alive ? 1 : 0.5) * fade;

    const sheet = minionSheet(m.kind, m.team);
    const texture = this.textures.minion(sheet, s.clip, s.dir, s.frame);
    const body = v.body;
    body.visible = texture !== undefined;
    body.alpha = v.barBack.alpha = v.barFill.alpha = fade;
    body.position.set(s.x * PX, s.y * CAMERA_PY);
    // Corpses lie under whoever walks over them.
    body.zIndex = depth(s.x, alive ? s.y : s.y - 1);
    if (texture) {
      body.texture = texture;
      body.anchor.set(0.5, sheet.footY / sheet.cell);
      body.scale.set((MINION_SCALE * size * ART_PX) / sheet.pxPerUnit);
      body.tint = 0xffffff;
    } else if (texture === null) {
      body.texture = this.textures.disc;
      body.anchor.set(0.5, 1);
      body.scale.set((UNIT_HEIGHT[m.kind] * 0.6 * size * ART_PX) / this.textures.disc.width);
      body.tint = TEAM_TINT[m.team];
    }

    const bar = alive && (m.kind === "super" || m.kind === "siege" || banner);
    v.barBack.visible = v.barFill.visible = bar;
    if (bar) {
      // A fixed size on screen, like the champion bars and lighter than them.
      const px = 1 / this.screen.scale;
      const [w, h] = this.screen.mode === "camera" ? MINION_BAR.camera : MINION_BAR.full;
      const left = s.x * PX - (w / 2) * px;
      const top = s.y * CAMERA_PY - (UNIT_HEIGHT[m.kind] * size + 0.25) * ART_PX;
      v.barBack.position.set(left - px, top - px);
      v.barBack.setSize((w + 2) * px, (h + 2) * px);
      v.barBack.tint = 0x03070c;
      v.barFill.position.set(left, top);
      v.barFill.setSize(w * px * Math.max(0, Math.min(1, m.hp / Math.max(1, m.maxHp))), h * px);
      v.barFill.tint = banner ? GOLD : TEAM_TINT[m.team];
    }
  }
}
