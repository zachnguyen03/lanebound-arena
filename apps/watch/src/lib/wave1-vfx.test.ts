import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseWave1Timing,
  wave1AirLayer,
  wave1FirstHitMs,
  WAVE1_STRIP_KEYS,
} from "./wave1-vfx";

describe("parseWave1Timing wave-2 layers", () => {
  it("keeps air-one / air-s1 / air-s2 and hit_ms / live_ticks", () => {
    const def = parseWave1Timing("teodric", "teodric-rust", {
      layers: {
        air: {
          files: { blue: "a-blue-1x.png", red: "a-red-1x.png" },
          cell: [22, 40],
          anchor: [11, 38],
          frames: [{ i: 0, rect: [1, 1, 22, 40], ms: 100, hit: false }],
          total_ms: 100,
        },
        "air-s1": {
          files: { blue: "s1-blue-1x.png", red: "s1-red-1x.png" },
          cell: [22, 40],
          anchor: [11, 38],
          frames: [{ i: 0, rect: [1, 1, 22, 40], ms: 100, hit: false }],
          total_ms: 100,
        },
        "air-s2": {
          files: { blue: "s2-blue-1x.png", red: "s2-red-1x.png" },
          cell: [22, 40],
          anchor: [11, 38],
          frames: [{ i: 0, rect: [1, 1, 22, 40], ms: 100, hit: false }],
          total_ms: 100,
        },
      },
      hit_ms: [600, 1000],
      mechanics: { live_ticks: [2, 13], end_ms: 1400 },
    });
    expect(def).not.toBeNull();
    expect(def!.airS1?.files.blue).toContain("s1-blue");
    expect(def!.airS2?.files.blue).toContain("s2-blue");
    expect(def!.hit_ms).toEqual([600, 1000]);
    expect(def!.live_ticks).toEqual([2, 13]);
    expect(def!.end_ms).toBe(1400);
    expect(def!.total_ms).toBe(1400);
    expect(wave1AirLayer(def!, "airS1")?.files.blue).toContain("s1-blue");
  });

  it("parses tarq air-one", () => {
    const def = parseWave1Timing("tarq", "tarq-grapple-sure", {
      layers: {
        air: {
          files: { blue: "a-blue-1x.png", red: "a-red-1x.png" },
          cell: [16, 10],
          anchor: [8, 9],
          frames: [{ i: 0, rect: [1, 1, 16, 10], ms: 50, hit: false }],
        },
        "air-one": {
          files: { blue: "o-blue-1x.png", red: "o-red-1x.png" },
          cell: [16, 10],
          anchor: [8, 9],
          frames: [{ i: 0, rect: [1, 1, 16, 10], ms: 50, hit: false }],
        },
      },
    });
    expect(def!.airOne?.files.blue).toContain("o-blue");
    expect(wave1AirLayer(def!, "airOne")?.files.blue).toContain("o-blue");
  });

  it("lists wave-2 strip folders for all ten champs", () => {
    for (const slug of [
      "ostra",
      "garrow",
      "tarq",
      "corvan",
      "quill",
      "yarrow",
      "teodric",
      "tavi",
      "ves",
      "fenwick",
    ]) {
      expect(WAVE1_STRIP_KEYS[slug]?.length).toBeGreaterThan(0);
    }
  });

  it("registers Sedge Lantern Sweep and Tavi Tide Sweep strips", () => {
    expect(WAVE1_STRIP_KEYS.sedge).toContain("sedge-lantern-sweep");
    expect(WAVE1_STRIP_KEYS.tavi).toContain("tavi-tide-sweep");
  });

  it("parses the Sedge Lantern Sweep and Tavi Tide Sweep timing files", () => {
    const root = path.resolve("apps/watch/public/champions");
    const cases = [
      ["sedge", "sedge-lantern-sweep", 16, 128, 104, 1180],
      ["tavi", "tavi-tide-sweep", 10, 152, 112, 700],
    ] as const;
    for (const [champ, slug, n, gw, gh, total] of cases) {
      const raw = JSON.parse(
        fs.readFileSync(
          path.join(root, champ, "vfx", slug, `${slug}-timing.json`),
          "utf8",
        ),
      );
      const def = parseWave1Timing(champ, slug, raw);
      expect(def).not.toBeNull();
      expect(def!.ground?.cell).toEqual([gw, gh]);
      expect(def!.air?.cell).toEqual([26, 24]);
      expect(def!.ground?.frames).toHaveLength(n);
      expect(def!.air?.frames).toHaveLength(n);
      expect(def!.total_ms).toBe(total);
      expect(wave1FirstHitMs(def!)).toBe(300);
      for (const fr of def!.ground!.frames) {
        expect(fr.rect[0]).toBe(1 + fr.i * (gw + 1));
        expect(fr.rect[0] + fr.rect[2]).toBeLessThanOrEqual(1 + n * (gw + 1));
      }
      for (const fr of def!.air!.frames) {
        expect(fr.rect[0]).toBe(1 + fr.i * 27);
      }
      for (const layer of [def!.ground!, def!.air!]) {
        expect(
          fs.existsSync(path.join(root, champ, "vfx", slug, path.basename(layer.files.blue))),
        ).toBe(true);
        expect(
          fs.existsSync(
            path.join(
              root,
              champ,
              "vfx",
              slug,
              path.basename(layer.files.blue).replace("-1x.png", "-2x.png"),
            ),
          ),
        ).toBe(true);
      }
    }
  });
});
