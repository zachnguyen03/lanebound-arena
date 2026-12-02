import { describe, expect, it } from "vitest";
import { DEFAULT_CONSTANTS, constantsHash, dataHash, defaultEvenConfig, simulate } from "../sim/index.js";

/**
 * Gold digests / hashes. Update only with before→after in the agent report / lab REPORT.
 * Tile-centre ruling (Appendix R) moved spawn/buff pads to centres → constants_hash + digests.
 */
export const GOLD = {
  seed_20261122: {
    // S1 quiet-match gold (defaultEvenConfig.ai_enabled is false; explicit false kept for clarity).
    // Wave-2: data_hash / digest move with the ten new kits (gameplay of the even roster unchanged).
    digest: "4939544cab0f4617d83ab5db2c135cd0b4b720ba3acbe5fffb6fac40fd37d23f",
    constants_hash: "69f5b9e615f3e57f458c0dd40875d2cd178cc4ac728da2f9e5f4f51e8ff54fc1",
    data_hash: "9661c8c4992dbf143e4de0f7dcda2d02948a7825e47e83602555e6c6f35b95a3",
  },
  seed_20261123: {
    digest: "62a451a2274b99f88de8ce86fe382e1baaf9c2e000643b3d6494a8dbbe338307",
    constants_hash: "69f5b9e615f3e57f458c0dd40875d2cd178cc4ac728da2f9e5f4f51e8ff54fc1",
    data_hash: "9661c8c4992dbf143e4de0f7dcda2d02948a7825e47e83602555e6c6f35b95a3",
  },
  /** Historical S0 tip (integer spawn/buff pads) — retained for before/after. */
  s0_before_tile_centre: {
    digest_20261122: "07a8be5079bc66d6c5460a9b0ca4044ddada6158658cbf32476d05ab500d083a",
    digest_20261123: "be36ec904ceb38fcdb2f32c752cda188655fd54b65b8d6ca1442b391783922f3",
    constants_hash: "08a57092e523021c6e5ed0ce354b1668bf4f11fe4d3c4f3fa05f5d40052caffb",
  },
  /** Tip immediately before tile-centre on this branch (S1 kits + SEP already in). */
  tip_before_tile_centre: {
    digest_20261122: "ed469ea246bea0fde61fce5a709555305dd1d587b00a9eafa631a37f4339f4f4",
    digest_20261123: "ba1d0dd9c8f03bb1ecdd04caef6ee1241e8263eb1ad34b92e9a8fb5a26e24506",
    constants_hash: "3e4a4c7789bfa750380c01101c8e8a55c87549cc092e635c80f011fd5853a84c",
  },
} as const;

describe("S0 gold-hash regression", () => {
  it("constants_hash matches published gold", () => {
    expect(constantsHash(DEFAULT_CONSTANTS)).toBe(GOLD.seed_20261122.constants_hash);
  });

  it("data_hash matches published gold (INV-DATA-HASH)", () => {
    expect(dataHash()).toBe(GOLD.seed_20261122.data_hash);
  });

  it("seed 20261122 AI-off digest matches published S1 quiet gold", () => {
    const r = simulate({ ...defaultEvenConfig(20261122), ai_enabled: false });
    expect(r.constants_hash).toBe(GOLD.seed_20261122.constants_hash);
    expect(r.data_hash).toBe(GOLD.seed_20261122.data_hash);
    expect(r.digest).toBe(GOLD.seed_20261122.digest);
  });

  it("seed 20261123 AI-off digest matches published S1 quiet gold", () => {
    const r = simulate({ ...defaultEvenConfig(20261123), ai_enabled: false });
    expect(r.constants_hash).toBe(GOLD.seed_20261123.constants_hash);
    expect(r.data_hash).toBe(GOLD.seed_20261123.data_hash);
    expect(r.digest).toBe(GOLD.seed_20261123.digest);
  });
});
