import { describe, expect, it } from "vitest";
import shots from "../apps/moba-exhibition/src/assets/moba/shots/manifest.json";
import { recipeFor, SHOT_SPRITES, type FxKind, type FxLayer } from "../apps/moba-exhibition/src/stage/fx-recipes.js";
import { KITS, type AbilityDef } from "../data/champions/kits.js";
import { AUTHORED_SKILL_VFX } from "../packages/match-presentation/src/skill-vfx-recipes.js";
import { DEFAULT_CONSTANTS } from "../sim/constants.js";
import { createInitialState, defaultMobaConfig, stepCombat, type CombatHooks, type MobaMinion } from "../sim/moba/index.js";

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
      if (ab.shape === "line") want = ["beam", ab.length ?? ab.range, 2 * Math.max(0.65, (ab.width ?? 1) / 2), undefined];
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

  it("draws a line telegraph as wide as what the sim's shot hits", () => {
    const hooks: CombatHooks = { emit() {}, onChampionDeath() {}, onMinionDeath() {}, onStructureDeath() {}, onChampionHitChampion() {}, onRecallInterrupted() {} };
    /** Does a shot of this skill hit a unit `off` beside its path? On open ground. */
    const hits = (champ: string, skill: "Q" | "W" | "R", ab: AbilityDef, off: number): boolean => {
      const state = createInitialState(defaultMobaConfig(7));
      const caster = state.champions[0]!;
      caster.champ = champ;
      state.champions = [caster];
      const minion: MobaMinion = {
        kind: "minion", id: "red:m1", team: "red", lane: "mid", minionKind: "melee", wave: 1, s: 0.5, off: 0,
        x: 49, y: 14 + off, hp: 1e5, maxHp: 1e5, atk: 1, range: 1.5, speed: 3, attackCd: 0, targetId: null, alive: true, goldValue: 1, xpValue: 1,
      };
      state.minions = [minion];
      state.projectiles = [{ id: "0:x:Q", team: caster.team, sourceId: caster.id, champ, kind: "skill", skill, x: 48, y: 14, dx: 1, dy: 0, speed: 16, width: ab.width ?? 1, remaining: 5, targetId: null, damage: 10, hitIds: [] }];
      stepCombat(state, hooks);
      return minion.hp < 1e5;
    };
    let lines = 0;
    for (const { id, champ, skill, ab, layers } of ALL) {
      if (ab.shape !== "line" || !damaging(ab)) continue;
      lines++;
      const half = phase(layers, "windup")[0]!.width! / 2;
      expect([hits(champ, skill, ab, half - 0.02), hits(champ, skill, ab, half + 0.02)], id).toEqual([true, false]);
    }
    expect(lines).toBeGreaterThan(10);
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
  const rendered = new Set(shots.map((c) => c.id));

  it("has a rendered picture for every listed object, and lists every picture", () => {
    const listed = Object.entries(SHOT_SPRITES).flatMap(([champ, keys]) => keys.map((k) => `${champ}/${k}`));
    expect([...rendered].sort()).toEqual(listed.sort());
  });

  it("finds every sprite a recipe names in the manifest, and uses every picture", () => {
    const used = new Set<string>();
    for (const champ of CHAMPS) {
      const layers = [...SKILLS.flatMap((s) => recipeFor(champ, s, "skill").layers), ...recipeFor(champ, null, "attack").layers];
      for (const l of layers) if (l.sprite !== undefined) used.add(`${champ}/${l.sprite}`);
    }
    expect([...used].sort()).toEqual([...rendered].sort());
  });

  it("flies the champion's own object for skills and basic attacks", () => {
    const flight = (champ: string, skill: "Q" | null) =>
      recipeFor(champ, skill, skill ? "skill" : "attack").layers.find((l) => l.phase === "flight")?.sprite;
    expect(flight("brannoch", "Q")).toBe("quarry-block");
    expect(flight("huntress", "Q")).toBe("skill");
    expect(flight("huntress", null)).toBe("skill");
    expect(flight("yarrow", null)).toBe("arrow");
    // An orb is its own glow.
    expect(flight("ysol", null)).toBeUndefined();
  });

  it("keeps the swing and the motes of hits whose art the stage paints itself", () => {
    const layers = recipeFor("torun", "Q", "skill").layers.filter((l) => l.phase === "impact");
    expect(layers.map((l) => [l.primitive, l.sprite])).toEqual([["burst", undefined], ["smear", undefined], ["particles", undefined]]);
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
