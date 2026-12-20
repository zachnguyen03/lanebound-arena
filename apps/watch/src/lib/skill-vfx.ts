/**
 * Per-champion skill VFX recipes from Chief Designer notes + atlas `vfx` keys.
 * Notes live in /cursor/stores/bot/lanebound-vfx-notes/<slug>-notes.md.
 */
import type { SkillKey } from "./skill-meta";
import { skillMetaByName } from "./skill-meta";

export type TelegraphStyle =
  | "line"
  | "aoe"
  | "cone"
  | "self"
  | "dash"
  | "dotted-leash"
  | "double-ring"
  | "none";

export interface SkillVfxRecipe {
  telegraph: TelegraphStyle;
  /** Atlas vfx key for the in-flight projectile (team/facing resolved later). */
  projectile?: string;
  /** Huntress sheet-rect projectile style. */
  huntressProjectile?: "basic" | "skill";
  /** Melee smear atlas key keyed by body frame. */
  smear?: string;
  /** Impact strip keys (sparks/dust) on skill hit. */
  impact?: string[];
  /** Ground / ring procedural id when atlas marks procedural. */
  groundFx?: string;
  /** Extra trail: bronze leash (Kerrig), chain (Tolle), etc. */
  trail?: "bronze-leash" | "iron-chain" | "spark";
  /** Stronger R cast pulse. */
  ultEmphasis?: boolean;
}

/** Default recipe from kit shape when no champ-specific row exists. */
function defaultRecipe(skillId: string): SkillVfxRecipe {
  const meta = skillMetaByName(skillId);
  if (!meta) return { telegraph: "line" };
  const telegraph: TelegraphStyle =
    meta.telegraph === "aoe"
      ? "aoe"
      : meta.telegraph === "dash"
        ? "dash"
        : meta.telegraph === "self"
          ? "self"
          : "line";
  return {
    telegraph,
    ultEmphasis: meta.key === "R",
  };
}

/**
 * Authored recipes. Keys are champion slug → skill key.
 * Projectile/smear/plate names match atlas.json `vfx` keys.
 */
const RECIPES: Record<string, Partial<Record<SkillKey, SkillVfxRecipe>>> = {
  kerrig: {
    Q: {
      telegraph: "line",
      projectile: "latch",
      trail: "bronze-leash",
    },
    W: {
      telegraph: "aoe",
      smear: "spool-cut-smear",
      impact: ["sparks", "dust"],
    },
    R: {
      telegraph: "dotted-leash",
      smear: "reeling-cut-smear",
      impact: ["sparks", "dust"],
      trail: "bronze-leash",
      ultEmphasis: true,
    },
  },
  huntress: {
    Q: { telegraph: "line", huntressProjectile: "skill", impact: ["bounce-bolt"] },
    W: { telegraph: "dash", impact: ["trap-snap"] },
    R: { telegraph: "aoe", huntressProjectile: "skill", impact: ["pin-ring"], ultEmphasis: true },
  },
  sedge: {
    Q: { telegraph: "cone", groundFx: "sedge-lantern-sweep" },
    W: { telegraph: "line", projectile: "projectile-wick" },
    R: { telegraph: "aoe", projectile: "tick-mote", ultEmphasis: true },
  },
  ysol: {
    Q: { telegraph: "cone", groundFx: "kiln-bell-cone", projectile: "ember-note" },
    W: { telegraph: "self", groundFx: "mend-ring" },
    R: { telegraph: "aoe", groundFx: "vowbreak-cracks", ultEmphasis: true },
  },
  rhedan: {
    Q: { telegraph: "cone", smear: "tide-cleave-smear", impact: ["sparks", "dust"] },
    W: { telegraph: "line", projectile: "hook" },
    R: {
      telegraph: "aoe",
      smear: "keelbreak-smear",
      impact: ["sparks", "dust"],
      groundFx: "ground-cracks",
      ultEmphasis: true,
    },
  },
  torun: {
    Q: {
      telegraph: "aoe",
      smear: "shell-slam-smear",
      impact: ["sparks", "dust"],
      groundFx: "ground-cracks",
    },
    W: { telegraph: "aoe", projectile: "sluice-ward" },
    R: { telegraph: "aoe", groundFx: "lock-tide", ultEmphasis: true },
  },
  helvar: {
    Q: { telegraph: "line", projectile: "stoneverse", impact: ["q-splinter"] },
    W: { telegraph: "line", groundFx: "faultline", impact: ["w-fissure"] },
    R: { telegraph: "line", groundFx: "cliffwake", impact: ["r-cliff"], ultEmphasis: true },
  },
  maelis: {
    Q: { telegraph: "line", projectile: "prism" },
    W: { telegraph: "aoe", projectile: "veil-shard" },
    R: { telegraph: "aoe", projectile: "duskburst", ultEmphasis: true },
  },
  brannoch: {
    Q: { telegraph: "line", projectile: "quarry-block" },
    W: { telegraph: "dash", impact: ["sparks", "dust"] },
    R: { telegraph: "aoe", groundFx: "stonefast-cracks", ultEmphasis: true },
  },
  calder: {
    Q: { telegraph: "cone", groundFx: "ashbreath", projectile: "cinder" },
    W: { telegraph: "self", projectile: "heal-motes" },
    R: { telegraph: "aoe", groundFx: "ash-panic", ultEmphasis: true },
  },
  saelo: {
    Q: { telegraph: "line", projectile: "second-hand" },
    W: { telegraph: "self" },
    R: { telegraph: "double-ring", groundFx: "still-field", ultEmphasis: true },
  },
  tolle: {
    Q: { telegraph: "aoe", projectile: "bucket", trail: "iron-chain" },
    W: { telegraph: "line", projectile: "bucket", trail: "iron-chain" },
    R: { telegraph: "double-ring", groundFx: "upwelling", ultEmphasis: true },
  },
  mirren: {
    Q: { telegraph: "aoe", projectile: "glaze-glob" },
    W: { telegraph: "line", projectile: "clay-lid" },
    R: { telegraph: "aoe", ultEmphasis: true },
  },
  isra: {
    Q: {
      telegraph: "line",
      projectile: "mortar-shell",
      trail: "spark",
    },
    W: { telegraph: "dash" },
    R: {
      telegraph: "double-ring",
      projectile: "mortar-shell",
      groundFx: "ground-ring",
      trail: "spark",
      ultEmphasis: true,
    },
  },
  vashti: {
    Q: { telegraph: "aoe", groundFx: "vashti-riptide-spin" },
    W: { telegraph: "dash", groundFx: "vashti-surge" },
    R: { telegraph: "aoe", groundFx: "vashti-floodgate", ultEmphasis: true },
  },
  ivo: {
    Q: { telegraph: "cone", groundFx: "ivo-double-cut" },
    W: { telegraph: "dash", groundFx: "ivo-feint-step" },
    R: { telegraph: "aoe", groundFx: "ivo-turncoat", ultEmphasis: true },
  },
  mott: {
    Q: { telegraph: "dash", groundFx: "mott-pounce" },
    W: { telegraph: "aoe", groundFx: "mott-rake" },
    R: { telegraph: "dash", groundFx: "mott-lights-out", ultEmphasis: true },
  },
  pell: {
    Q: { telegraph: "line", projectile: "pell-skip-shot", groundFx: "pell-skip-shot" },
    W: { telegraph: "self", groundFx: "pell-brace" },
    R: { telegraph: "cone", groundFx: "pell-lockstep-barrage", ultEmphasis: true },
  },
  hobb: {
    Q: { telegraph: "line", projectile: "hobb-pitchfork-toss", groundFx: "hobb-pitchfork-toss" },
    W: { telegraph: "aoe", groundFx: "hobb-straw-double" },
    R: { telegraph: "aoe", groundFx: "hobb-reaping-ring", ultEmphasis: true },
  },
  wenna: {
    Q: { telegraph: "line", projectile: "wenna-thornlash", groundFx: "wenna-thornlash" },
    W: { telegraph: "self", groundFx: "wenna-hedge-ward" },
    R: { telegraph: "aoe", groundFx: "wenna-bramble-sanctuary", ultEmphasis: true },
  },
  // Wave 2
  ostra: {
    Q: { telegraph: "aoe", groundFx: "ostra-shoal-shove" },
    W: { telegraph: "dash", groundFx: "ostra-stand-guard" },
    R: { telegraph: "aoe", groundFx: "ostra-seawall", ultEmphasis: true },
  },
  garrow: {
    Q: { telegraph: "cone", groundFx: "garrow-mooring-swing" },
    W: { telegraph: "aoe", groundFx: "garrow-anchor-drop" },
    R: { telegraph: "dash", groundFx: "garrow-breach", ultEmphasis: true },
  },
  tarq: {
    Q: {
      telegraph: "line",
      projectile: "tarq-hook-bolt",
      groundFx: "tarq-hook-bolt",
    },
    W: { telegraph: "dash", groundFx: "tarq-rope-swing" },
    R: { telegraph: "dash", groundFx: "tarq-free-fall", ultEmphasis: true },
  },
  corvan: {
    Q: { telegraph: "cone", groundFx: "corvan-chain-sweep" },
    W: { telegraph: "dash", groundFx: "corvan-slip-chain" },
    R: { telegraph: "line", groundFx: "corvan-gallows-chain", ultEmphasis: true },
  },
  quill: {
    Q: { telegraph: "dash", groundFx: "quill-paper-step" },
    W: { telegraph: "aoe", groundFx: "quill-ink-cloud" },
    R: { telegraph: "aoe", groundFx: "quill-thousand-folds", ultEmphasis: true },
  },
  yarrow: {
    Q: { telegraph: "cone", groundFx: "yarrow-sheaf-volley" },
    W: { telegraph: "dash", groundFx: "yarrow-hedge-hop" },
    R: { telegraph: "self", groundFx: "yarrow-harvest-moon", ultEmphasis: true },
  },
  teodric: {
    Q: { telegraph: "line", groundFx: "teodric-rust-bite" },
    W: { telegraph: "self", groundFx: "teodric-oath-thorns" },
    R: { telegraph: "cone", groundFx: "teodric-corrode-wave", ultEmphasis: true },
  },
  tavi: {
    Q: { telegraph: "cone", groundFx: "tavi-brine-lash" },
    W: { telegraph: "aoe", groundFx: "tavi-salt-ring" },
    R: { telegraph: "aoe", groundFx: "tavi-tide-circle", ultEmphasis: true },
  },
  ves: {
    Q: { telegraph: "cone", groundFx: "ves-gust" },
    W: { telegraph: "dash", groundFx: "ves-tailwind" },
    R: { telegraph: "aoe", groundFx: "ves-eye-of-the-gale", ultEmphasis: true },
  },
  fenwick: {
    Q: { telegraph: "aoe", groundFx: "fenwick-lantern-snap" },
    W: { telegraph: "aoe", groundFx: "fenwick-reed-ring" },
    R: { telegraph: "line", groundFx: "fenwick-reed-curtain", ultEmphasis: true },
  },
};

/** Tavi Q High Tide (field_form) ring radius in tiles (matches KITS.tavi.Q.field_form.radius). */
export const TAVI_HIGH_TIDE_RADIUS = 3.4;

export function isTaviHighTideCast(
  champ: string,
  skillId: string,
  castForm?: string | null,
): boolean {
  return (
    champ === "tavi" &&
    castForm === "field" &&
    skillMetaByName(skillId)?.key === "Q"
  );
}

export function skillVfxRecipe(
  champ: string,
  skillId: string,
  castForm?: string | null,
): SkillVfxRecipe {
  const meta = skillMetaByName(skillId);
  const base = defaultRecipe(skillId);
  if (!meta) return base;
  if (isTaviHighTideCast(champ, skillId, castForm)) {
    return { ...base, telegraph: "self", groundFx: "tavi-tide-sweep" };
  }
  const row = RECIPES[champ]?.[meta.key];
  if (!row) return base;
  return { ...base, ...row, ultEmphasis: row.ultEmphasis ?? meta.key === "R" };
}

/** Auto-attack projectile atlas key hints. */
export function autoProjectileKey(champ: string): string | null {
  const map: Record<string, string> = {
    huntress: "projectile-basic",
    maelis: "shard",
    mirren: "clay-pellet",
    saelo: "tick",
    ysol: "ember-note",
    sedge: "tick-mote",
    helvar: "chip",
    isra: "mortar-shell",
    pell: "pell-skip-shot",
    wenna: "wenna-thornlash",
    tarq: "tarq-auto",
    yarrow: "yarrow-auto",
    tavi: "tavi-auto",
    ves: "ves-auto",
    fenwick: "fenwick-auto",
  };
  return map[champ] ?? null;
}
