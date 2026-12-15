import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignDecoyCloneAssets,
  createTintedCloneCanvas,
  DECOY_CLONE_FILTER,
  DECOY_CLONE_WASH,
  type SpriteSource,
  type WatchAssets,
} from "./assets";
import { normalizeChampAtlas, type ChampAtlas } from "./champ-atlas";
import { renderArena } from "./render-arena";
import type { MatchViewState, UnitView } from "./types";

function loadRealHobbAtlas() {
  const atlasPath = path.resolve("apps/watch/public/champions/hobb/atlas.json");
  const raw = JSON.parse(fs.readFileSync(atlasPath, "utf8"));
  return normalizeChampAtlas(raw, "hobb");
}

function makeFakeImage(width: number, height: number): HTMLImageElement {
  return {
    naturalWidth: width,
    naturalHeight: height,
    width,
    height,
  } as unknown as HTMLImageElement;
}

function makeMock2dContext() {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  const ctx: Record<string, unknown> = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: "low",
    filter: "none",
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save: vi.fn(() => ops.push({ op: "save", args: [] })),
    restore: vi.fn(() => ops.push({ op: "restore", args: [] })),
    clearRect: vi.fn(),
    fillRect: vi.fn((...args: unknown[]) =>
      ops.push({
        op: "fillRect",
        args: [...args, ctx.fillStyle, ctx.globalCompositeOperation],
      }),
    ),
    strokeRect: vi.fn(),
    drawImage: vi.fn((...args: unknown[]) =>
      ops.push({
        op: "drawImage",
        args: [args[0], ctx.imageSmoothingEnabled, ctx.filter],
      }),
    ),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    setLineDash: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    transform: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Hobb decoy clone visuals", () => {
  it("falls back gracefully in headless Node (no document) while reusing Hobb atlas and sheets", () => {
    const hobbAtlas = loadRealHobbAtlas();
    const hobbSheet = makeFakeImage(256, 256);
    const hobbMini = makeFakeImage(128, 128);
    const hobbPoses = makeFakeImage(512, 128);

    const bodySheets: Record<string, SpriteSource> = { hobb: hobbSheet };
    const bodyAtlases: Record<string, ChampAtlas> = { hobb: hobbAtlas };
    const sheetScale: Record<string, number> = { hobb: 1 };
    const mini25d: Record<string, SpriteSource> = { hobb: hobbMini };
    const mini25dPoses: Record<string, SpriteSource> = { hobb: hobbPoses };

    const assigned = assignDecoyCloneAssets({
      bodySheets,
      bodyAtlases,
      sheetScale,
      mini25d,
      mini25dPoses,
    });

    expect(assigned).toBe(true);
    expect(bodyAtlases.decoy).toBe(hobbAtlas);
    expect(sheetScale.decoy).toBe(1);
    expect(bodySheets.decoy).toBe(hobbSheet);
    expect(mini25d.decoy).toBe(hobbMini);
    expect(mini25dPoses.decoy).toBe(hobbPoses);

    // Real Hobb atlas exposes idle, hit, and death clips for decoy lifecycle.
    expect(hobbAtlas.animations.idle?.["blue-right"]?.frames.length).toBeGreaterThan(0);
    expect(hobbAtlas.animations.hit?.["blue-right"]?.frames.length).toBeGreaterThan(0);
    expect(hobbAtlas.animations.death?.["blue-right"]?.frames.length).toBeGreaterThan(0);
  });

  it("creates crisp pixel-art tinted clone canvas for bodySheets and smooth tinted canvas for 2.5D minis", () => {
    const created: Array<{
      canvas: HTMLCanvasElement;
      ops: Array<{ op: string; args: unknown[] }>;
    }> = [];

    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        if (tag !== "canvas") return null;
        const { ctx, ops } = makeMock2dContext();
        const canvas = {
          width: 0,
          height: 0,
          getContext: (kind: string) => (kind === "2d" ? ctx : null),
        } as unknown as HTMLCanvasElement;
        created.push({ canvas, ops });
        return canvas;
      },
    });

    const hobbAtlas = loadRealHobbAtlas();
    const hobbSheet = makeFakeImage(200, 160);
    const hobbMini = makeFakeImage(128, 128);
    const hobbPoses = makeFakeImage(512, 128);

    const bodySheets: Record<string, SpriteSource> = { hobb: hobbSheet };
    const bodyAtlases: Record<string, ChampAtlas> = { hobb: hobbAtlas };
    const sheetScale: Record<string, number> = { hobb: 1 };
    const mini25d: Record<string, SpriteSource> = { hobb: hobbMini };
    const mini25dPoses: Record<string, SpriteSource> = { hobb: hobbPoses };

    assignDecoyCloneAssets({
      bodySheets,
      bodyAtlases,
      sheetScale,
      mini25d,
      mini25dPoses,
    });

    expect(created).toHaveLength(3);
    // Body sheet clone: distinct offscreen canvas, exact dimensions, nearest-neighbor (imageSmoothingEnabled = false).
    expect(bodySheets.decoy).toBe(created[0]!.canvas);
    expect(bodySheets.decoy).not.toBe(hobbSheet);
    expect(created[0]!.canvas.width).toBe(200);
    expect(created[0]!.canvas.height).toBe(160);
    expect(created[0]!.ops[0]).toEqual({
      op: "drawImage",
      args: [hobbSheet, false, DECOY_CLONE_FILTER],
    });
    expect(created[0]!.ops[1]).toEqual({
      op: "fillRect",
      args: [0, 0, 200, 160, DECOY_CLONE_WASH, "source-atop"],
    });

    // 2.5D mini clone: smooth rendering (imageSmoothingEnabled = true).
    expect(mini25d.decoy).toBe(created[1]!.canvas);
    expect(created[1]!.ops[0]).toEqual({
      op: "drawImage",
      args: [hobbMini, true, DECOY_CLONE_FILTER],
    });

    // 2.5D 4-pose strip clone: smooth rendering.
    expect(mini25dPoses.decoy).toBe(created[2]!.canvas);
    expect(created[2]!.ops[0]).toEqual({
      op: "drawImage",
      args: [hobbPoses, true, DECOY_CLONE_FILTER],
    });
  });

  it("renders a decoy unit in idle, hit, and death states using Hobb's atlas and clone sheet", () => {
    const hobbAtlas = loadRealHobbAtlas();
    const hobbSheet = makeFakeImage(200, 160);
    const tintedSheet = createTintedCloneCanvas(hobbSheet, { pixelArt: true });

    const assets: WatchAssets = {
      terrain: makeFakeImage(1056, 580),
      pillarsSheet: makeFakeImage(256, 256),
      propsSheet: makeFakeImage(256, 256),
      pillars: [],
      worldProps: {
        sheet: "",
        sprites: {},
        animations: {},
        placements: {
          orb_pads: [],
          buff_pads: [],
          zone: { centre_px: [528, 256], radius_tiles: 3 },
        },
      },
      bodySheets: { hobb: hobbSheet, decoy: tintedSheet },
      bodyAtlases: { hobb: hobbAtlas, decoy: hobbAtlas },
      sheetScale: { hobb: 1, decoy: 1 },
      portraits: {},
      artImages: {},
      vfxAtlases: {},
      wave1Strips: {},
      statusPlates: { stun: null, silence: null, plusN: null, split: null },
    };

    const makeDecoyUnit = (overrides: Partial<UnitView> = {}): UnitView => ({
      id: "blue:decoy:1" as UnitView["id"],
      team: "blue",
      slot: "support",
      champ: "decoy",
      x: 10,
      y: 8,
      vx: 0,
      vy: 0,
      hp: 380,
      maxHp: 380,
      xp: 0,
      level: 1,
      alive: true,
      respawnAt: null,
      facing: "right",
      hitStartedAt: null,
      attackStartedAt: null,
      castStartedAt: null,
      castDur: 0,
      castSkill: null,
      deathStartedAt: null,
      fallback: false,
      intent: null,
      targetId: null,
      kda: { k: 0, d: 0, a: 0 },
      ...overrides,
    });

    const makeState = (t: number, unit: UnitView): MatchViewState => ({
      tick: Math.round(t * 10),
      t,
      seed: null,
      constantsHash: null,
      scoreToWin: 10,
      majorityTickS: 10,
      scoreBlue: 0,
      scoreRed: 0,
      ended: false,
      endReason: null,
      winner: null,
      units: { [unit.id]: unit } as MatchViewState["units"],
      blueLineup: [],
      redLineup: [],
      fallbackChamps: [],
      zoneOwner: null,
      points: [],
      majority: null,
      tactics: { blue: null, red: null },
      split: {
        blue: { kills: 0, obj: 0, objAt: -1 },
        red: { kills: 0, obj: 0, objAt: -1 },
      },
      orbs: [],
      buffs: [],
      fightBlue: null,
      fightRed: null,
      effects: {
        telegraphs: [],
        projectiles: [],
        hitFlashes: [],
        statuses: [],
        skillTags: [],
        ultPulses: [],
        casterFlashes: [],
        ults: [],
        killBursts: [],
        damageNums: [],
        twoFaces: [],
        skillStrips: [],
      },
      streaks: {},
      lastKillT: {},
    });

    for (const [label, t, overrides] of [
      ["idle", 5.0, {}],
      ["hit", 5.1, { hitStartedAt: 5.05 }],
      ["death", 6.1, { alive: false, hp: 0, deathStartedAt: 6.0 }],
    ] as const) {
      const { ctx, ops } = makeMock2dContext();
      renderArena(ctx, assets, makeState(t, makeDecoyUnit(overrides)), { vfx: false });
      const drewDecoySheet = ops.some(
        (o) => o.op === "drawImage" && o.args[0] === tintedSheet && o.args[1] === false,
      );
      expect(drewDecoySheet, `expected decoy ${label} to blit clone sheet nearest-neighbor`).toBe(
        true,
      );
    }
  });
});
