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

  it("registers every Ysol strip and parses its timing files", () => {
    expect(WAVE1_STRIP_KEYS.ysol).toEqual([
      "ysol-great-vow",
      "ysol-inner-peace",
      "ysol-karmic-debt",
      "ysol-kiln-bell",
    ]);
    const root = path.resolve("apps/watch/public/champions");
    const cases = [
      ["ysol-inner-peace", 8, [40, 30], 1200, null, true],
      ["ysol-kiln-bell", 10, [168, 156], 700, 300, false],
      ["ysol-karmic-debt", 12, [120, 92], 1000, 300, false],
      ["ysol-great-vow", 12, [168, 120], 1200, 500, false],
    ] as const;
    for (const [slug, n, groundCell, total, hit, loop] of cases) {
      const raw = JSON.parse(
        fs.readFileSync(
          path.join(root, "ysol", "vfx", slug, `${slug}-timing.json`),
          "utf8",
        ),
      );
      const def = parseWave1Timing("ysol", slug, raw);
      expect(def).not.toBeNull();
      expect(def!.ground?.cell).toEqual(groundCell);
      expect(def!.ground?.frames).toHaveLength(n);
      expect(def!.total_ms).toBe(total);
      expect(wave1FirstHitMs(def!)).toBe(hit);
      expect(!!def!.ground?.loop).toBe(loop);
      if (slug === "ysol-inner-peace") {
        expect(def!.air).toBeUndefined();
      } else {
        expect(def!.air?.cell).toEqual([26, 24]);
        expect(def!.air?.anchor).toEqual([13, 20]);
        expect(def!.air?.frames).toHaveLength(n);
      }
      const layers = [def!.ground, def!.air].filter(
        (l): l is NonNullable<typeof l> => !!l,
      );
      for (const layer of layers) {
        for (const team of ["blue", "red"] as const) {
          for (const suffix of ["-1x.png", "-2x.png"]) {
            const rel = layer.files[team].replace("-1x.png", suffix);
            expect(
              fs.existsSync(path.join(root, "ysol", ...rel.split("/"))),
            ).toBe(true);
          }
        }
      }
    }
  });

  it("registers every reworked Vashti strip and parses its timing files", () => {
    expect(WAVE1_STRIP_KEYS.vashti).toEqual(
      expect.arrayContaining([
        "vashti-flooded-current",
        "vashti-riptide-ring",
        "vashti-tidal-wave",
        "vashti-tide-pool",
        "vashti-undertow-tide",
        "vashti-wavecrest",
      ]),
    );
    const root = path.resolve("apps/watch/public/champions");
    const cases = [
      ["vashti-riptide-ring", "ground", [104, 80], 10, 930, 200, false],
      ["vashti-tide-pool", "ground", [104, 80], 8, 1200, null, true],
      ["vashti-wavecrest", "ground", [116, 24], 8, 560, 200, false],
      ["vashti-wavecrest", "air", [116, 48], 8, 560, 200, false],
      ["vashti-tidal-wave", "ground", [208, 80], 16, 1600, 400, false],
      ["vashti-tidal-wave", "air", [208, 112], 16, 1600, 400, false],
      ["vashti-flooded-current", "ground", [208, 80], 8, 1200, null, true],
      ["vashti-undertow-tide", "ground", [48, 24], 6, 360, null, false],
      ["vashti-undertow-tide", "air", [20, 32], 6, 360, null, false],
    ] as const;
    const parsed = new Map<string, ReturnType<typeof parseWave1Timing>>();
    for (const [slug, layer, cell, n, total, hit, loop] of cases) {
      let def = parsed.get(slug);
      if (!def) {
        const raw = JSON.parse(
          fs.readFileSync(
            path.join(root, "vashti", "vfx", slug, `${slug}-timing.json`),
            "utf8",
          ),
        );
        def = parseWave1Timing("vashti", slug, raw);
        expect(def).not.toBeNull();
        parsed.set(slug, def);
      }
      const L = layer === "ground" ? def!.ground : def!.air;
      expect(L?.cell).toEqual(cell);
      expect(L?.frames).toHaveLength(n);
      expect(L?.total_ms).toBe(total);
      expect(!!L?.loop).toBe(loop);
      const firstHit = wave1FirstHitMs(def!);
      expect(firstHit).toBe(hit);
      for (const team of ["blue", "red"] as const) {
        for (const suffix of ["-1x.png", "-2x.png"]) {
          const rel = L!.files[team].replace("-1x.png", suffix);
          expect(
            fs.existsSync(path.join(root, "vashti", ...rel.split("/"))),
          ).toBe(true);
        }
      }
    }
  });

  it("registers every reworked Pell strip and parses its timing files", () => {
    expect(WAVE1_STRIP_KEYS.pell).toEqual(
      expect.arrayContaining([
        "pell-brace",
        "pell-lock-key",
        "pell-lock-mark",
        "pell-ricochet-gallery",
        "pell-rhythm",
        "pell-skip-shot",
        "pell-skip-shot-ricochet",
      ]),
    );
    const root = path.resolve("apps/watch/public/champions");
    const cases = [
      ["pell-rhythm", "ground", [34, 14], 8, 700, null, false],
      ["pell-skip-shot", "ground", [178, 22], 6, 600, 300, false],
      ["pell-skip-shot", "air", [178, 30], 6, 600, 300, false],
      ["pell-skip-shot-ricochet", "ground", [90, 22], 3, 300, 0, false],
      ["pell-skip-shot-ricochet", "air", [90, 30], 3, 300, 0, false],
      ["pell-brace", "ground", [30, 12], 8, 1200, null, true],
      ["pell-brace", "air", [26, 30], 8, 1200, null, true],
      ["pell-lock-key", "ground", [244, 26], 8, 1000, 400, false],
      ["pell-lock-key", "air", [244, 34], 8, 1000, 400, false],
      ["pell-lock-mark", "ground", [36, 24], 8, 1200, null, true],
      ["pell-lock-mark", "air", [26, 28], 8, 1200, null, true],
      ["pell-ricochet-gallery", "ground", [90, 22], 4, 240, null, false],
      ["pell-ricochet-gallery", "air", [90, 30], 4, 240, null, false],
    ] as const;
    const parsed = new Map<string, ReturnType<typeof parseWave1Timing>>();
    for (const [slug, layer, cell, n, total, hit, loop] of cases) {
      let def = parsed.get(slug);
      if (!def) {
        const raw = JSON.parse(
          fs.readFileSync(
            path.join(root, "pell", "vfx", slug, `${slug}-timing.json`),
            "utf8",
          ),
        );
        def = parseWave1Timing("pell", slug, raw);
        expect(def).not.toBeNull();
        parsed.set(slug, def);
      }
      const L = layer === "ground" ? def!.ground : def!.air;
      expect(L?.cell).toEqual(cell);
      expect(L?.frames).toHaveLength(n);
      expect(L?.total_ms).toBe(total);
      expect(!!L?.loop).toBe(loop);
      if (slug !== "pell-rhythm") {
        expect(wave1FirstHitMs(def!)).toBe(hit);
      } else {
        expect(def!.air).toBeUndefined();
      }
      for (const team of ["blue", "red"] as const) {
        for (const suffix of ["-1x.png", "-2x.png"]) {
          const rel = L!.files[team].replace("-1x.png", suffix);
          expect(
            fs.existsSync(path.join(root, "pell", ...rel.split("/"))),
          ).toBe(true);
        }
      }
    }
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
