import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ATLAS_SPRITES, recipeFor, type FxKind, type FxLayer } from "../apps/moba-exhibition/src/stage/fx-recipes.js";
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import { AUTHORED_SKILL_VFX } from "../packages/match-presentation/src/skill-vfx-recipes.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";

const BODY = DEFAULT_CONSTANTS.BODY_RADIUS;
const SKILLS = ["Q", "W", "R"] as const;
const CHAMPS = Object.keys(KITS);
const ALL = CHAMPS.flatMap((champ) =>
  SKILLS.map((skill) => {
    const ab: AbilityDef = KITS[champ]![skill];
    return { id: `${champ} ${skill}`, champ, skill, ab, layers: recipeFor(champ, skill, "skill").layers };
  }),
);
const phase = (layers: FxLayer[], p: FxLayer["phase"]) => layers.filter((l) => l.phase === p);
const damaging = (ab: AbilityDef) => (!!ab.damage && ab.damage !== "none") || !!ab.reed_ring_snap;

/**
 * Sprite keys that have bitmaps in the champion's atlas (procedural entries do not). A key with no
 * entry also counts when the atlas has it as a team pair, `projectile-<key>-blue` and `-red`.
 */
function bitmapKeys(champ: string): Set<string> {
  const atlas = JSON.parse(readFileSync(new URL(`../apps/watch/public/champions/${champ}/atlas.json`, import.meta.url), "utf8"));
  const keys = new Set(
    Object.entries((atlas.vfx ?? {}) as Record<string, { file?: string; files?: unknown[]; rect?: number[] }>)
      .filter(([, e]) => e.file || e.files || e.rect)
      .map(([k]) => k),
  );
  for (const k of [...keys]) {
    const base = /^projectile-(.+)-blue$/.exec(k)?.[1];
    if (base && keys.has(`projectile-${base}-red`)) keys.add(base);
  }
  return keys;
}

describe("skill recipes", () => {
  it("covers all 30 champions and 90 skills", () => {
    expect(CHAMPS).toHaveLength(30);
    expect(ALL).toHaveLength(90);
  });

  it("telegraphs each skill's own shape and size from KITS", () => {
    for (const { id, ab, layers } of ALL) {
      const windup = phase(layers, "windup");
      expect(windup, id).toHaveLength(1);
      const t = windup[0]!;
      const got = [t.primitive, t.size, t.width, t.angle];
      const body = BODY * 2;
      let want: unknown[];
      if (ab.shape === "line") want = ["beam", ab.range, ab.width, undefined];
      else if (ab.shape === "cone" || ab.shape === "cone_target") want = ["cone", ab.range, undefined, ab.angle_deg];
      else if (ab.shape === "self_dash") want = ["beam", ab.dash_tiles, body, undefined];
      else if (ab.shape === "streak") want = ["beam", ab.dash_tiles ?? ab.range, ab.wave_wake?.width ?? body, undefined];
      else if (ab.shape === "target" || ab.shape === "ally_target") want = ["ring", BODY, undefined, undefined];
      else if (ab.shape === "self") want = ["ring", ab.smoke?.radius ?? BODY, undefined, undefined];
      else if (ab.radius) want = ["ring", ab.radius, undefined, undefined];
      else if (ab.wall_segment) want = ["beam", ab.wall_segment.length, ab.wall_segment.thickness, undefined];
      else want = ["beam", ab.range, ab.path_width, undefined];
      expect(got, id).toEqual(want);
      expect(t.durationS, id).toBeGreaterThanOrEqual(ab.cast_s + (ab.land_delay_s ?? 0));
    }
  });

  it("marks only a wall telegraph as lying across the aim line", () => {
    for (const { id, ab, layers } of ALL)
      for (const l of layers) expect(l.across, id).toBe(l.phase === "windup" && ab.wall_segment && !ab.radius ? true : undefined);
    expect(ALL.filter((s) => s.layers.some((l) => l.across)).map((s) => s.id)).toEqual(["fenwick R"]);
  });

  it("flies a projectile only for line and target skills beyond 2.5", () => {
    for (const { id, ab, layers } of ALL) {
      const flies = (ab.shape === "line" || ab.shape === "target") && ab.range > 2.5;
      const flight = phase(layers, "flight");
      expect(flight.map((l) => l.primitive), id).toEqual(flies ? ["projectile"] : []);
    }
  });

  it("gives every damaging skill an impact", () => {
    for (const { id, ab, layers } of ALL) if (damaging(ab)) expect(phase(layers, "impact").length, id).toBeGreaterThan(0);
  });

  it("makes emphasis skills longer and adds a ring no larger than the real area", () => {
    const plain = ALL.filter((s) => !AUTHORED_SKILL_VFX[s.champ]![s.skill].emphasis);
    const plainMax = Math.max(...plain.flatMap((s) => phase(s.layers, "impact").map((l) => l.durationS)));
    const big = ALL.filter((s) => AUTHORED_SKILL_VFX[s.champ]![s.skill].emphasis);
    expect(big.length).toBeGreaterThan(0);
    for (const { id, ab, layers } of big) {
      const impact = phase(layers, "impact");
      const ring = impact.find((l) => l.primitive === "ring");
      expect(ring, id).toBeDefined();
      expect(ring!.size, id).toBeLessThanOrEqual(Math.max(BODY * 2, ab.radius ?? 0, ab.smoke?.radius ?? 0, (ab.width ?? 0) / 2));
      for (const l of impact) expect(l.durationS, id).toBeGreaterThan(plainMax);
    }
    for (const s of plain) expect(phase(s.layers, "impact").some((l) => l.primitive === "ring"), s.id).toBe(false);
  });

  it("has at most 4 layers, all with positive size and duration", () => {
    for (const { id, layers } of ALL) {
      expect(layers.length, id).toBeLessThanOrEqual(4);
      for (const l of layers) {
        expect(l.size, id).toBeGreaterThan(0);
        expect(l.durationS, id).toBeGreaterThan(0);
        expect(Number.isInteger(l.color) && l.color >= 0 && l.color <= 0xffffff, id).toBe(true);
      }
    }
  });
});

describe("sprites", () => {
  it("lists exactly the authored keys that have bitmaps in the real atlases", () => {
    for (const champ of CHAMPS) {
      const bitmaps = bitmapKeys(champ);
      const authored = SKILLS.flatMap((s) => {
        const fx = AUTHORED_SKILL_VFX[champ]![s];
        return [fx.projectile, fx.smear, ...(fx.impact ?? []), fx.groundFx];
      }).filter((k): k is string => !!k && bitmaps.has(k));
      expect([...(ATLAS_SPRITES[champ] ?? [])].sort(), champ).toEqual([...new Set(authored)].sort());
    }
  });

  it("only uses sprites from the champion's own atlas", () => {
    let used = 0;
    for (const { id, champ, layers } of ALL)
      for (const l of layers)
        if (l.sprite !== undefined) {
          used++;
          expect(bitmapKeys(champ).has(l.sprite), `${id} ${l.sprite}`).toBe(true);
        }
    expect(used).toBeGreaterThan(20);
    expect(recipeFor("brannoch", "Q", "skill").layers.find((l) => l.phase === "flight")?.sprite).toBe("quarry-block");
    // Team-coloured art keeps its base key; the renderer picks the variant.
    expect(recipeFor("huntress", "Q", "skill").layers.find((l) => l.phase === "flight")?.sprite).toBe("skill");
  });
});

describe("other kinds", () => {
  const KINDS: FxKind[] = ["attack", "tower", "minion", "death", "recall", "respawn", "level_up", "structure_destroyed", "objective_kill"];

  it("has a recipe of 1 to 4 layers for every kind, with or without a champion", () => {
    for (const kind of KINDS)
      for (const champ of [null, "brannoch", "huntress"]) {
        const { layers } = recipeFor(champ, null, kind);
        expect(layers.length, kind).toBeGreaterThan(0);
        expect(layers.length, kind).toBeLessThanOrEqual(4);
      }
  });

  it("flies ranged basic attacks and smears melee ones", () => {
    expect(recipeFor("huntress", null, "attack").layers[0]!.primitive).toBe("projectile");
    expect(recipeFor("brannoch", null, "attack").layers[0]!.primitive).toBe("smear");
  });

  it("returns a neutral recipe instead of throwing", () => {
    const neutral = recipeFor(null, null, "skill");
    expect(neutral.layers).toHaveLength(1);
    for (const champ of ["nobody", "constructor", "__proto__"]) {
      expect(recipeFor(champ, "Q", "skill")).toEqual(neutral);
      expect(recipeFor(champ, null, "attack").layers[0]!.color).toBe(neutral.layers[0]!.color);
    }
    expect(recipeFor("brannoch", "Q", "nonsense" as FxKind)).toEqual(neutral);
    expect(recipeFor("brannoch", null, "constructor" as FxKind)).toEqual(neutral);
  });
});
