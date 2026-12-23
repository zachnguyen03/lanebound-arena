import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { copyShipped, shipsInMobaBuild } from "../apps/moba-exhibition/vite.config.js";
import { campSpriteKey, minimapCampIconKey, mobaArtUrl, structureSpriteKey, wardSpriteKey } from "../apps/moba-exhibition/src/moba-assets.js";
import { hdUrl, minionSheet } from "../apps/moba-exhibition/src/stage/textures.js";
import { KITS } from "../data/champions/kits.js";
import { defaultMobaConfig, runMoba, type MobaStructureFrame } from "../sim/moba/index.js";

const PUBLIC = path.resolve(__dirname, "../apps/watch/public");
const CSS = path.resolve(__dirname, "../apps/moba-exhibition/src/styles.css");
const champs = Object.keys(KITS);

describe("MOBA build public files", () => {
  const fonts = [...readFileSync(CSS, "utf8").matchAll(/url\("\/([^"]+)"\)/g)].map((m) => m[1]!);
  // App.tsx side rails; the stage's own art is bundled from src.
  const wanted = [...fonts, ...champs.map((c) => `champions/${c}/portrait.png`)];

  it("ships every public path MOBA mode asks for, and each exists", () => {
    expect(champs).toHaveLength(30);
    expect(fonts.length).toBeGreaterThan(0);
    expect(wanted.filter((f) => !existsSync(path.join(PUBLIC, f)))).toEqual([]);
    expect(wanted.filter((f) => !shipsInMobaBuild(f))).toEqual([]);
  });

  it("ships nothing else but the font licences", () => {
    const shipped = readdirSync(PUBLIC, { recursive: true, encoding: "utf8" })
      .map((f) => f.replaceAll("\\", "/"))
      .filter(shipsInMobaBuild);
    expect(shipped.filter((f) => !wanted.includes(f) && !/^hud\/fonts\/[^/]+\.(ttf|txt)$/.test(f))).toEqual([]);
    const folders = [...new Set(shipped.map((f) => path.posix.dirname(f)))];
    expect(folders.sort()).toEqual(["hud/fonts", ...champs.map((c) => `champions/${c}`)].sort());
  });

  it("takes a Windows path for the same file", () => {
    expect(shipsInMobaBuild("champions\\huntress\\portrait.png")).toBe(true);
  });

  it("copies a linked file as a file, not as a link out of the build", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "moba-public-"));
    try {
      mkdirSync(path.join(dir, "public/hud/fonts"), { recursive: true });
      writeFileSync(path.join(dir, "font"), "glyphs");
      symlinkSync(path.join(dir, "font"), path.join(dir, "public/hud/fonts/a.ttf"));
      copyShipped(path.join(dir, "public"), path.join(dir, "dist"));
      const copy = path.join(dir, "dist/hud/fonts/a.ttf");
      expect(lstatSync(copy).isSymbolicLink()).toBe(false);
      expect(readFileSync(copy, "utf8")).toBe("glyphs");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("MOBA bundled art", () => {
  it("has a picture for everything the stage, the HUD and the minimap ask for", () => {
    const frame = runMoba({ ...defaultMobaConfig(), maxT: 1 }).renderFrames[0]!;
    const missing: string[] = [];
    const need = (key: string, url: string | undefined) => {
      if (!url) missing.push(key);
    };
    const hd = (key: string) => need(key, hdUrl(key));
    const art = (key: string) => need(key, mobaArtUrl(key));

    for (const s of frame.structures) {
      for (const [hp, alive, exposed, windup] of [[1, true, false, false], [0.4, true, false, false], [1, true, true, false], [0, false, false, false], [0, false, false, true]] as const) {
        hd(structureSpriteKey({ ...s, hp: hp * s.maxHp, alive, exposed } as MobaStructureFrame, windup));
      }
      art(`hud/icon-${s.kind}-${s.team}.png`);
    }
    for (const c of frame.camps) {
      hd(campSpriteKey(c));
      if (c.kind === "objective") hd(campSpriteKey(c, true));
      art(minimapCampIconKey(c));
    }
    for (const team of ["blue", "red"] as const) {
      for (const kind of ["stealth", "control"] as const) hd(wardSpriteKey({ team, kind }));
      for (const kind of ["melee", "caster", "siege", "super"] as const) art(`minions/${minionSheet(kind, team).image}`);
    }
    for (const champ of champs) hd(`champions/${champ}.png`);
    for (const name of ["pine-0", "pine-1", "pine-2", "brush-0", "brush-2", "decal-jungle-1", "decal-jungle-3", "map-bare"]) hd(`terrain/${name}.png`);
    for (const key of [
      "terrain/map-bare.jpg", "shots/shots.png", "minimap/terrain-512.png", "minimap/frame-512.png",
      "hud/icon-ward-stealth.png", "hud/icon-ward-control.png",
      "hud/icon-buff-dragon.png", "hud/icon-buff-baron.png", "hud/emblem-dragon.png", "hud/emblem-baron.png",
    ]) art(key);
    expect(missing).toEqual([]);
  });

  it("leaves the painted originals out of the bundle: the stage draws their HD copies", () => {
    expect(mobaArtUrl("structures/nexus-red-intact.png")).toBeUndefined();
    expect(mobaArtUrl("camps/wolves.png")).toBeUndefined();
  });
});
