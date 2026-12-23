import { Sprite, type Texture } from "pixi.js";
import type { CampSide, MobaCampFrame, MobaEvent, MobaStructureFrame, StructureKind, WardKind } from "@sim/moba/index";
import { ART_PX, CAMERA_PX, CAMERA_PY } from "../cameraRig";
import { campSpriteKey, structureSpriteKey, wardSpriteKey } from "../moba-assets";
import type { Shade, Shown } from "./fog";
import { fadedAlpha, type Recent } from "./occluders";
import { eventIndexAt } from "./sampling";
import type { Layers } from "./stage";
import { groundMark, hdUrl, placeMark, type Textures } from "./textures";
import { TEAM_TINT } from "./units";

const PX = CAMERA_PX;
const GOLD = 0xf2c14e;
const SIDE_TINT: Record<CampSide, number> = { blue: 0x62c9ff, red: 0xff9167, river: GOLD };

/**
 * How each square painting sits in the world: image edge in units, the ground line
 * as a fraction of its height, and the shadow half-width. The tower paint is 185 px
 * from ground line to tip, so its 4.57 edge gives the 3.3 units of art-style.md.
 */
interface Fit {
  box: number;
  foot: number;
  shadow: number;
}
/** `halfW` and `top` bound the painted stone, which can hide a champion behind it; `ruin` is the top once fallen. */
const STRUCTURE_FIT: Record<StructureKind, Fit & { halfW: number; top: number; ruin: number }> = {
  tower: { box: 4.57, foot: 0.8, shadow: 1.15, halfW: 1.07, top: 3.3, ruin: 2.9 },
  inhibitor: { box: 3.9, foot: 0.7, shadow: 1.6, halfW: 1.5, top: 2.3, ruin: 1.9 },
  nexus: { box: 5.8, foot: 0.69, shadow: 2.4, halfW: 2.2, top: 3.4, ruin: 2.7 },
};

const WARD_FIT: Record<WardKind, Fit> = {
  stealth: { box: 1.3, foot: 0.88, shadow: 0.42 },
  control: { box: 1.6, foot: 0.88, shadow: 0.42 },
};

function campFit(c: MobaCampFrame): Fit {
  if (c.archetype === "leviathan") return { box: 5.6, foot: 0.77, shadow: 2.1 };
  if (c.archetype === "serpent") return { box: 5, foot: 0.77, shadow: 1.9 };
  if (c.archetype === "buff") return { box: 3, foot: 0.75, shadow: 1.2 };
  return { box: 2.6, foot: 0.75, shadow: 1.1 };
}

/** World units from the foot point to the top of the painting, for HUD plates. */
export function structureTop(s: MobaStructureFrame): number {
  const fit = STRUCTURE_FIT[s.kind];
  return fit.box * (fit.foot - 0.06);
}
export function campTop(c: MobaCampFrame): number {
  const fit = campFit(c);
  return fit.box * (fit.foot - 0.12);
}

interface View {
  shadow: Sprite;
  ring: Sprite;
  body: Sprite;
  seen: number;
}

/** Everything that stands still: structures, camps, objectives and wards. */
export class Structures {
  private views = new Map<string, View>();
  private pass = 0;

  constructor(private layers: Layers, private textures: Textures) {}

  private view(id: string, x: number, y: number): View {
    let v = this.views.get(id);
    if (!v) {
      v = {
        shadow: groundMark(this.layers.shadows, this.textures.shadow),
        ring: groundMark(this.layers.rings, this.textures.wideRing),
        body: this.layers.units.addChild(new Sprite({ visible: false })),
        seen: 0,
      };
      this.views.set(id, v);
    }
    v.seen = this.pass;
    v.body.position.set(x * PX, y * CAMERA_PY);
    v.body.zIndex = y;
    return v;
  }

  /** A texture that is still loading keeps the previous picture instead of blinking. */
  private paint(v: View, texture: Texture | null | undefined, fit: Fit, tint: number, shade?: Shade): void {
    if (texture === undefined) return;
    v.body.visible = true;
    if (texture) {
      v.body.texture = texture;
      v.body.anchor.set(0.5, fit.foot);
      v.body.setSize(fit.box * ART_PX, fit.box * ART_PX);
      v.body.tint = 0xffffff;
    } else {
      v.body.texture = this.textures.disc;
      v.body.anchor.set(0.5, 1);
      v.body.setSize(fit.box * 0.35 * ART_PX, fit.box * 0.35 * ART_PX);
      v.body.tint = tint;
    }
    if (shade) v.body.tint = shade(texture ? 0xffffff : tint, v.body.x / PX, v.body.y / CAMERA_PY);
  }

  /** `sees` is the fogged team's sight of a point; without it everything is in view. */
  update(
    { frame, wardFade }: Shown,
    recent: Recent,
    events: MobaEvent[],
    time: number,
    mode: "full" | "camera",
    shade: Shade,
    sees?: (x: number, y: number) => boolean,
  ): void {
    this.pass++;
    for (const s of frame.structures) {
      const v = this.view(s.id, s.x, s.y);
      const fit = STRUCTURE_FIT[s.kind];
      const windup = s.kind === "inhibitor" && !s.alive && respawnsSoon(events, time, s.id);
      this.paint(v, this.textures.image(hdUrl(structureSpriteKey(s, windup))), fit, TEAM_TINT[s.team], shade);
      const cover = fadedAlpha({ x: s.x, y: s.y, halfW: fit.halfW, top: s.alive ? fit.top : fit.ruin }, recent);
      v.body.alpha = (windup ? 0.65 + 0.35 * Math.sin(time * 5) : 1) * cover;
      placeMark(v.shadow, s.x, s.y, fit.shadow);
      v.shadow.visible = s.alive;
      v.ring.visible = s.alive && s.exposed;
      if (v.ring.visible) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
        placeMark(v.ring, s.x, s.y, fit.shadow * (1.15 + pulse * 0.1));
        v.ring.tint = GOLD;
        v.ring.alpha = 0.5 + pulse * 0.5;
      }
    }

    const attacks = readAttacks(events, time);
    for (const c of frame.camps) {
      const v = this.view(c.id, c.x, c.y);
      const fit = campFit(c);
      const objective = c.kind === "objective";
      v.shadow.visible = v.body.visible = false;
      // A faint ring marks a camp that is not up yet; minor camps only on the full map.
      v.ring.visible = c.alive || objective || mode === "full";
      placeMark(v.ring, c.x, c.y, fit.shadow * 1.1);
      v.ring.tint = objective ? GOLD : SIDE_TINT[c.side];
      v.ring.alpha = c.alive ? 0.55 : 0.3;
      if (!c.alive) continue;
      // The attack art would give away a hidden enemy at the pit.
      const attacking = objective && c.hp < c.maxHp && attacks.has(c.id) && (!sees || sees(c.x, c.y));
      this.paint(v, this.textures.image(hdUrl(campSpriteKey(c, attacking))), fit, SIDE_TINT[c.side], shade);
      v.body.y += Math.sin(time * 2.5 + c.x) * 0.06 * ART_PX;
      placeMark(v.shadow, c.x, c.y, fit.shadow);
      v.shadow.visible = true;
    }

    for (const w of frame.wards ?? []) {
      const v = this.view(w.id, w.x, w.y);
      const fit = WARD_FIT[w.kind];
      this.paint(v, this.textures.image(hdUrl(wardSpriteKey(w))), fit, TEAM_TINT[w.team]);
      placeMark(v.shadow, w.x, w.y, fit.shadow);
      placeMark(v.ring, w.x, w.y, fit.box * 0.37);
      v.ring.tint = TEAM_TINT[w.team];
      const fade = wardFade?.get(w.id) ?? 1;
      v.body.alpha = v.shadow.alpha = fade;
      v.ring.alpha = (0.6 + 0.3 * Math.sin(time * 2.2 + w.x)) * fade;
    }

    // Only wards ever disappear, but a new match may also drop ids.
    for (const [id, v] of this.views) {
      if (v.seen === this.pass) continue;
      for (const sprite of [v.shadow, v.ring, v.body]) sprite.destroy();
      this.views.delete(id);
    }
  }
}

/** Camps that attacked or were attacked in the last moment. */
function readAttacks(events: MobaEvent[], time: number): Set<string> {
  const ids = new Set<string>();
  for (let i = eventIndexAt(events, time - 0.45); i < events.length; i++) {
    const e = events[i]!;
    if (e.t > time) break;
    const camp = e.type === "camp_attack" ? e.camp_id : e.type === "basic_attack" ? e.target_id : null;
    if (typeof camp === "string") ids.add(camp);
  }
  return ids;
}

function respawnsSoon(events: MobaEvent[], time: number, id: string): boolean {
  for (let i = eventIndexAt(events, time); i < events.length; i++) {
    const e = events[i]!;
    if (e.t - time > 5) break;
    if (e.t > time && e.type === "structure_respawned" && e.structure_id === id) return true;
  }
  return false;
}
