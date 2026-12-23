import { Container, Graphics, Sprite } from "pixi.js";
import { getNavGrid, MOBA_MAP_DEF } from "@sim/moba/index";
import { MAP_SOURCE } from "@sim/moba/map/source";
import { CAMERA_DESIGN, CAMERA_PX } from "../cameraRig";
import { mobaArtUrl } from "../moba-assets";
import { hdUrl, type Textures } from "./textures";

const PX = CAMERA_PX;

interface Pending {
  sprite: Sprite;
  url: string | undefined;
  size: number;
}

/** The painted map, a clearing under every camp and objective, and the nav overlay. */
export class Terrain {
  private pending: Pending[] = [];
  private nav: Graphics | null = null;

  constructor(ground: Container, private debug: Container, private textures: Textures, maxTexture: number) {
    const key = "terrain/map-bare.jpg";
    // The HD map is 4096 px square; a device that cannot hold it gets the 2048 px original.
    const map = maxTexture >= 4096 ? hdUrl(key) : mobaArtUrl(key);
    this.add(ground, map, CAMERA_DESIGN / 2, CAMERA_DESIGN / 2, CAMERA_DESIGN).tint = 0xededed;
    // Camps are mirrored for fairness, so some miss their painted clearing.
    for (const camp of MAP_SOURCE.camps) {
      const objective = camp.id.startsWith("objective:");
      const art = objective ? "terrain/decal-jungle-3.png" : "terrain/decal-jungle-1.png";
      const decal = this.add(ground, hdUrl(art), camp.x * PX, camp.y * PX, (objective ? 7.5 : 4.6) * PX);
      // Tinted toward the map's own dirt and stone, so it reads as worn ground, not a stain.
      decal.alpha = objective ? 0.5 : 0.6;
      decal.tint = objective ? 0xb4bcb4 : 0xb0d8d8;
    }
  }

  private add(layer: Container, url: string | undefined, x: number, y: number, size: number): Sprite {
    const sprite = new Sprite({ x, y, anchor: 0.5, visible: false });
    layer.addChild(sprite);
    this.pending.push({ sprite, url, size });
    return sprite;
  }

  update(navDebug: boolean): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      const texture = this.textures.image(p.url);
      if (texture === undefined) continue;
      if (texture) {
        p.sprite.texture = texture;
        p.sprite.setSize(p.size, p.size);
        p.sprite.visible = true;
      }
      this.pending.splice(i, 1);
    }
    if (navDebug && !this.nav) this.nav = this.debug.addChild(drawNav());
    if (this.nav) this.nav.visible = navDebug;
  }
}

/** Static geometry, so it is built once on first use. */
function drawNav(): Graphics {
  const g = new Graphics();
  const grid = getNavGrid();
  const cell = grid.cell * PX;
  // One rectangle per run of blocked cells keeps the geometry small.
  for (let gy = 0; gy < grid.rows; gy++) {
    let start = -1;
    for (let gx = 0; gx <= grid.cols; gx++) {
      const blocked = gx < grid.cols && grid.walkable[gy * grid.cols + gx] !== 1;
      if (blocked && start < 0) start = gx;
      if (!blocked && start >= 0) {
        g.rect(start * cell, gy * cell, (gx - start) * cell, cell);
        start = -1;
      }
    }
  }
  g.fill({ color: 0xff7b54, alpha: 0.32 });

  const path = (points: ReadonlyArray<{ x: number; y: number }>) => {
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x * PX, p.y * PX) : g.lineTo(p.x * PX, p.y * PX)));
  };
  for (const lane of ["top", "mid", "bot"] as const) path(MOBA_MAP_DEF.lanes[lane]);
  g.stroke({ color: 0x6ddeff, width: 2, alpha: 0.85 });
  path(MOBA_MAP_DEF.riverCenterline);
  g.stroke({ color: 0x5cbcff, width: 5, alpha: 0.7 });
  for (const brush of MOBA_MAP_DEF.brush) g.poly(brush.points.flatMap((p) => [p.x * PX, p.y * PX]));
  g.stroke({ color: 0x78e88c, width: 2, alpha: 0.95 });
  for (const f of MOBA_MAP_DEF.structureFootprints) {
    g.circle(f.x * PX, f.y * PX, f.radius * PX).stroke({ color: f.team === "blue" ? 0x7dc4ff : 0xff87a5, width: 2 });
  }
  return g;
}
