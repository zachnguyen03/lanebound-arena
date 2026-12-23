import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Container, Sprite, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { cameraViewRect, stepCamera } from "../apps/moba-exhibition/src/cameraPolicy.js";
import { ART_PX, CAMERA_PX, CAMERA_PY, toDesign, toWorld } from "../apps/moba-exhibition/src/cameraRig.js";
import { Minimap } from "../apps/moba-exhibition/src/Minimap.js";
import { viewTransform } from "../apps/moba-exhibition/src/stage/stage.js";
import { placeMark } from "../apps/moba-exhibition/src/stage/textures.js";
import { sampleWorld } from "../apps/moba-exhibition/src/stage/sampling.js";
import type { MobaChampionFrame, MobaFrame } from "../sim/moba/index.js";

const champ = (x: number, y: number) =>
  ({ id: "c", team: "blue", champ: "helvar", x, y, hp: 1000, maxHp: 1000, alive: true, job: "group", recall: false }) as MobaChampionFrame;
const frame = (t: number, c: MobaChampionFrame) =>
  ({ tick: Math.round(t * 10), t, champions: [c], minions: [], structures: [], camps: [] }) as unknown as MobaFrame;

/** Where a world point lands, in CSS px of a w x h box. */
function screen(w: number, h: number, mode: "full" | "camera", camera: { x: number; y: number; zoom: number }, x: number, y: number) {
  const view = viewTransform(w, h, mode, camera);
  const p = toDesign(x, y);
  return [p.x * view.scale + view.offsetX, p.y * view.scale + view.offsetY];
}

describe("the map seen from an angle", () => {
  const middle = { ...toDesign(32, 32), zoom: 1 };

  it("projects the ground and back", () => {
    expect(toDesign(64, 64)).toEqual({ x: 960, y: 540 });
    const back = toWorld(toDesign(13.5, 41.25).x, toDesign(13.5, 41.25).y);
    expect(back.x).toBeCloseTo(13.5, 9);
    expect(back.y).toBeCloseTo(41.25, 9);
  });

  it("fills a 16:9 box corner to corner, and is centred undistorted in any other", () => {
    const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 9));
    near(screen(1920, 1080, "full", middle, 0, 0), [0, 0]);
    near(screen(1920, 1080, "full", middle, 64, 64), [1920, 1080]);
    near(screen(1000, 1000, "full", middle, 0, 0), [0, 218.75]);
    near(screen(1000, 1000, "full", middle, 64, 64), [1000, 781.25]);
    near(screen(2000, 900, "full", middle, 0, 0), [200, 0]);
    near(screen(2000, 900, "full", middle, 64, 64), [1800, 900]);
  });

  it("shows 64/z of the world each way at zoom z, inside the map at its edges", () => {
    const camera = { ...toDesign(20, 30), zoom: 4 };
    for (const [got, want] of [[screen(1920, 1080, "camera", camera, 12, 22), [0, 0]], [screen(1920, 1080, "camera", camera, 28, 38), [1920, 1080]]]) {
      expect(got![0]).toBeCloseTo(want![0]!, 9);
      expect(got![1]).toBeCloseTo(want![1]!, 9);
    }
    const state = stepCamera(null, { frame: frame(0, champ(1, 63)), events: [] });
    const rect = cameraViewRect(state);
    expect(rect.width).toBeCloseTo(64 / state.zoom, 9);
    expect(rect.height).toBeCloseTo(rect.width, 9);
    expect(rect.x).toBeCloseTo(0, 9);
    expect(rect.y + rect.height).toBeCloseTo(64, 9);
  });

  it("flattens a ring to 9/16 and sizes it with the art", () => {
    const ring = new Container().addChild(new Sprite(Texture.WHITE));
    placeMark(ring, 10, 20, 1);
    expect([ring.x, ring.y]).toEqual([10 * CAMERA_PX, 20 * CAMERA_PY]);
    expect(ring.width).toBeCloseTo(2 * ART_PX, 9);
    expect(ring.height / ring.width).toBeCloseTo(9 / 16, 9);
    // One unit of art is between the two ground scales.
    expect(ART_PX / CAMERA_PX).toBe(0.75);
    expect(ART_PX).toBeGreaterThan(CAMERA_PY);
  });

  it("takes more steps to walk sideways than up", () => {
    const walked = (x: number, y: number) => sampleWorld([frame(0, champ(20, 20)), frame(0.5, champ(x, y))], 0.5).champions[0]!.walked;
    expect(walked(22, 20)).toBeCloseTo(2 / 0.75, 5);
    expect(walked(20, 22)).toBeCloseTo(2 * 0.75, 5);
  });

  it("marks the visible world on a 16:9 minimap", () => {
    const html = renderToStaticMarkup(createElement(Minimap, { frame: null, camera: { ...toDesign(20, 30), zoom: 4 } }));
    expect(html).toContain('viewBox="0 0 960 540"');
    const rect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*class="mm-cam"/.exec(html)!;
    const [x, y, w, h] = rect.slice(1).map(Number);
    // World 12..28 by 22..38.
    expect([x, w]).toEqual([12 * CAMERA_PX, 16 * CAMERA_PX]);
    expect(y).toBeCloseTo(22 * CAMERA_PY, 9);
    expect(h).toBeCloseTo(16 * CAMERA_PY, 9);
  });
});
