import { describe, expect, it } from "vitest";
import {
  parseWave1Timing,
  wave1AirLayer,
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
});
