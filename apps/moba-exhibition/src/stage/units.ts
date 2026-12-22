import { MeshPlane, Sprite, Texture, type MeshGeometry } from "pixi.js";
import type { MinionKind, MobaEvent, MobaTeam } from "@sim/moba/index";
import { CAMERA_PX } from "../cameraRig";
import { champProfile, type WalkRigKind } from "../fight-styles";
import { eventIndexAt, type WorldSample } from "./sampling";
import type { Layers } from "./stage";
import { depth, groundMark, placeMark, type Textures } from "./textures";
import { walkPose } from "./walk";

const PX = CAMERA_PX;
export const TEAM_TINT: Record<MobaTeam, number> = { blue: 0x4da3ff, red: 0xf5477a };
const GOLD = 0xf2c14e;

/** Height above the ground line in world units (art-style.md). */
export const UNIT_HEIGHT = { champion: 2.3, melee: 1.0, caster: 1.0, siege: 1.2, super: 1.35 } as const;
/** Shadow half-widths in world units (art-style.md). */
const SHADOW_HALF = { champion: 0.55, minion: 0.34 } as const;
/** Pose strips: 128 px cells, feet near y = 119, a standing body about 112 px tall. */
const CHAMP_FOOT = 119 / 128;
const CHAMP_BODY_PX = 112;
/** minion-sprites.ts canvases: 96 px, feet at y = 82, the body about 66 px tall. */
const MINION_FOOT = 82 / 96;
const MINION_BODY_PX = 66;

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
  ring: Sprite;
  seen: number;
  x: number;
  y: number;
}

interface ChampionView extends View {
  body: MeshPlane;
  recallRing: Sprite;
  /** Timing read from events, refreshed every frame. */
  pose: number;
  aimX: number;
  spawnAge: number;
}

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

  constructor(private layers: Layers, private textures: Textures) {}

  private view(): View {
    return {
      shadow: groundMark(this.layers.shadows, this.textures.shadow),
      ring: groundMark(this.layers.shadows, this.textures.ring),
      seen: 0,
      x: 0,
      y: 0,
    };
  }

  update(sample: WorldSample, events: MobaEvent[], time: number): void {
    this.pass++;
    this.updateChampions(sample, events, time);
    this.updateMinions(sample, time);
  }

  private updateChampions(sample: WorldSample, events: MobaEvent[], time: number): void {
    for (const s of sample.champions) {
      let v = this.champions.get(s.unit.id);
      if (!v) {
        v = {
          ...this.view(),
          body: this.layers.units.addChild(new MeshPlane({ texture: this.textures.disc, verticesX: MESH, verticesY: MESH })),
          recallRing: groundMark(this.layers.shadows, this.textures.ring),
          pose: 0,
          aimX: 0,
          spawnAge: 99,
        };
        v.recallRing.tint = GOLD;
        this.champions.set(s.unit.id, v);
      }
      v.seen = this.pass;
      v.x = s.x;
      v.y = s.y;
      v.pose = 0;
      v.aimX = 0;
      v.spawnAge = 99;
    }
    this.readEvents(events, time);

    for (const s of sample.champions) {
      const c = s.unit;
      const v = this.champions.get(c.id)!;
      const alive = c.alive;
      const recall = alive && c.recall;
      const facing = alive && v.aimX !== 0 ? (v.aimX > 0 ? 1 : -1) : s.facing;
      const pop = alive && v.spawnAge < 0.45 ? 1 - (1 - v.spawnAge / 0.45) ** 3 : 1;

      placeMark(v.shadow, s.x, s.y, SHADOW_HALF.champion * (alive ? 1 : 1.5));
      v.shadow.alpha = alive ? 1 : 0.5;
      placeMark(v.ring, s.x, s.y, 0.72);
      v.ring.tint = TEAM_TINT[c.team];
      v.ring.visible = alive;
      v.recallRing.visible = recall;
      if (recall) {
        placeMark(v.recallRing, s.x, s.y, 1.05 + 0.12 * Math.sin(time * 5.2));
      }

      const body = v.body;
      const pose = recall ? 3 : alive ? v.pose : 0;
      const texture = this.textures.pose(c.champ, pose);
      body.visible = texture !== undefined;
      body.position.set(s.x * PX, s.y * PX);
      // Corpses lie under whoever walks over them.
      body.zIndex = depth(s.x, alive ? s.y : s.y - 1);
      body.alpha = (alive ? 1 : 0.7) * (0.35 + 0.65 * pop);
      body.rotation = alive ? 0 : -facing * 1.35;
      if (texture) {
        if (body.texture !== texture) body.texture = texture;
        body.pivot.set(texture.width / 2, texture.height * CHAMP_FOOT);
        const scale = ((UNIT_HEIGHT.champion * PX) / CHAMP_BODY_PX) * (0.72 + 0.28 * pop);
        body.scale.set(facing * scale, scale);
        body.tint = alive ? 0xffffff : 0x8d97ab;
        // Only the standing painting walks; attack and cast poses stay as painted.
        const walking = alive && pose === 0 && s.speed > 0;
        const walk = walking ? { rig: champProfile(c.champ).walkRig, walked: s.walked, speed: s.speed } : undefined;
        bend(body.geometry, texture.width, texture.height, walk);
      } else if (texture === null) {
        const disc = this.textures.disc;
        const scale = (UNIT_HEIGHT.champion * 0.6 * PX) / disc.width;
        if (body.texture !== disc) body.texture = disc;
        body.pivot.set(disc.width / 2, disc.height);
        body.scale.set(scale);
        body.tint = alive ? TEAM_TINT[c.team] : 0x8d97ab;
        bend(body.geometry, disc.width, disc.height);
      }
    }

    for (const [id, v] of this.champions) {
      if (v.seen === this.pass) continue;
      this.champions.delete(id);
      const { geometry } = v.body;
      for (const child of [v.shadow, v.ring, v.recallRing, v.body]) child.destroy();
      geometry.destroy(true);
    }
  }

  /** Pose, aim and respawn timing for the champions on screen. */
  private readEvents(events: MobaEvent[], time: number): void {
    for (let i = eventIndexAt(events, time - 0.45); i < events.length; i++) {
      const e = events[i]!;
      const age = time - e.t;
      if (age < -0.4) break;
      if (e.type !== "ability_cast" && e.type !== "basic_attack" && e.type !== "champion_respawn") continue;
      const v = this.champions.get(e.unit_id as string);
      if (!v) continue;
      if (e.type === "champion_respawn") {
        if (age >= 0) v.spawnAge = age;
        continue;
      }
      if (e.type === "ability_cast") {
        if (age >= 0 && age < 0.26) v.pose = 2;
        else if (age < 0) v.pose = 3;
        else continue;
        if (typeof e.x === "number" && typeof e.caster_x === "number") v.aimX = e.x - e.caster_x;
      } else {
        if (age >= 0 && age < 0.22) v.pose = 2;
        else if (age < 0 && age > -0.16) v.pose = 1;
        else continue;
        if (typeof e.target_x === "number") v.aimX = e.target_x - v.x;
      }
    }
  }

  private updateMinions(sample: WorldSample, time: number): void {
    for (const s of sample.minions) {
      const m = s.unit;
      let v = this.minions.get(m.id);
      if (!v) {
        v = this.spare.pop() ?? {
          ...this.view(),
          body: this.layers.units.addChild(new Sprite()),
          barBack: this.layers.foreFx.addChild(new Sprite(Texture.WHITE)),
          barFill: this.layers.foreFx.addChild(new Sprite(Texture.WHITE)),
        };
        v.shadow.visible = v.ring.visible = v.body.visible = true;
        this.minions.set(m.id, v);
      }
      v.seen = this.pass;
      v.x = s.x;
      v.y = s.y;
    }

    for (const s of sample.minions) {
      const m = s.unit;
      const v = this.minions.get(m.id)!;
      const banner = m.banner === true;
      const height = unitHeight(m.kind, banner);
      let x = s.x;
      let y = s.y;
      let facing = s.facing;
      // A short lunge at the target sells the swing until effects arrive with the sim events.
      const swing = m.attackT === undefined ? -1 : (time - m.attackT) / 0.25;
      if (swing >= 0 && swing < 1 && m.targetId) {
        const pooled = this.minions.get(m.targetId) ?? this.champions.get(m.targetId);
        // A view left over from an earlier sample still holds its old position.
        const target = pooled ? (pooled.seen === this.pass ? pooled : undefined) : structureById(sample, m.targetId);
        if (target) {
          const dx = target.x - x;
          const dy = target.y - y;
          const k = (0.3 * Math.sin(swing * Math.PI)) / (Math.hypot(dx, dy) || 1);
          x += dx * k;
          y += dy * k;
          if (dx !== 0) facing = dx > 0 ? 1 : -1;
        }
      }
      // Ids end in a counter, so the last characters are enough to desynchronise the march.
      const phase = m.id.charCodeAt(m.id.length - 1) + m.id.length;
      const bob = s.moving ? Math.abs(Math.sin(time * 9 + phase)) * 0.09 : 0;

      placeMark(v.shadow, x, y, SHADOW_HALF.minion);
      placeMark(v.ring, x, y, 0.42);
      v.ring.tint = TEAM_TINT[m.team];
      const scale = (height * PX) / MINION_BODY_PX;
      v.body.texture = this.textures.minion(m.kind, m.team, banner);
      v.body.anchor.set(0.5, MINION_FOOT);
      v.body.position.set(x * PX, (y - bob) * PX);
      v.body.scale.set(facing * scale, scale);
      v.body.zIndex = depth(x, y);

      const bar = m.kind === "super" || m.kind === "siege" || banner;
      v.barBack.visible = v.barFill.visible = bar;
      if (bar) {
        const left = (x - 0.6) * PX;
        const top = (y - height - 0.25) * PX;
        v.barBack.position.set(left - 1, top - 1);
        v.barBack.setSize(1.2 * PX + 2, 0.14 * PX + 2);
        v.barBack.tint = 0x03070c;
        v.barFill.position.set(left, top);
        v.barFill.setSize(1.2 * PX * Math.max(0, Math.min(1, m.hp / Math.max(1, m.maxHp))), 0.14 * PX);
        v.barFill.tint = banner ? GOLD : TEAM_TINT[m.team];
      }
    }

    for (const [id, v] of this.minions) {
      if (v.seen === this.pass) continue;
      v.shadow.visible = v.ring.visible = v.body.visible = v.barBack.visible = v.barFill.visible = false;
      this.minions.delete(id);
      this.spare.push(v);
    }
  }
}

function structureById(sample: WorldSample, id: string) {
  for (const s of sample.frame.structures) if (s.id === id) return s;
  return undefined;
}

function unitHeight(kind: MinionKind, banner: boolean): number {
  return UNIT_HEIGHT[kind] * (banner ? 1.15 : 1);
}
