/**
 * Authored VFX kit recipes for all 30 Lanebound champions.
 *
 * Shared presentation data: keys name atlas `vfx` entries (projectile / smear /
 * impact / ground effect keys), matching the artist-authored Watch recipes.
 * Runtimes resolve the actual sprites/strips from each champion's atlas.json,
 * so the same recipes drive Arena's Watch renderer and the MOBA Exhibition.
 */
export type SkillKey = "Q" | "W" | "R";

export interface AuthoredSkillVfx {
  /** Atlas VFX key for the travelling projectile/core. */
  projectile?: string;
  /** Atlas VFX key for a melee smear frame sequence. */
  smear?: string;
  /** Atlas VFX keys for impact strips/bursts. */
  impact?: string[];
  /** Atlas VFX key or procedural id for the ground/ring effect. */
  groundFx?: string;
  /** Trail marker (bronze-leash / iron-chain / spark) for the shared renderer. */
  trail?: "bronze-leash" | "iron-chain" | "spark";
  /** R-skill emphasis (larger pulse/ring). */
  emphasis?: boolean;
}

const r = (
  projectile?: string,
  smear?: string,
  impact?: string[],
  groundFx?: string,
  trail?: AuthoredSkillVfx["trail"],
  emphasis?: boolean,
): AuthoredSkillVfx => ({
  ...(projectile ? { projectile } : {}),
  ...(smear ? { smear } : {}),
  ...(impact ? { impact } : {}),
  ...(groundFx ? { groundFx } : {}),
  ...(trail ? { trail } : {}),
  ...(emphasis ? { emphasis } : {}),
});

export const AUTHORED_SKILL_VFX: Record<string, Record<SkillKey, AuthoredSkillVfx>> = {
  // Vanguard
  brannoch: {
    Q: r("quarry-block"),
    W: r(undefined, undefined, ["sparks", "dust"]),
    R: r(undefined, undefined, undefined, "stonefast-cracks", undefined, true),
  },
  rhedan: {
    Q: r(undefined, "tide-cleave-smear", ["sparks", "dust"]),
    W: r("hook"),
    R: r(undefined, "keelbreak-smear", ["sparks", "dust"], "ground-cracks", undefined, true),
  },
  torun: {
    Q: r(undefined, "shell-slam-smear", ["sparks", "dust"], "ground-cracks"),
    W: r("sluice-ward"),
    R: r(undefined, undefined, undefined, "lock-tide", undefined, true),
  },
  vashti: {
    Q: r(undefined, undefined, undefined, "vashti-riptide-ring"),
    W: r(undefined, undefined, undefined, "vashti-wavecrest"),
    R: r(undefined, undefined, undefined, "vashti-tidal-wave", undefined, true),
  },
  ivo: {
    Q: r(undefined, undefined, undefined, "ivo-double-cut"),
    W: r(undefined, undefined, undefined, "ivo-feint-step"),
    R: r(undefined, undefined, undefined, "ivo-turncoat", undefined, true),
  },
  tolle: {
    Q: r("bucket", undefined, undefined, undefined, "iron-chain"),
    W: r("bucket", undefined, undefined, undefined, "iron-chain"),
    R: r(undefined, undefined, undefined, "upwelling", undefined, true),
  },
  // Rover
  sedge: {
    Q: r(undefined, undefined, undefined, "sedge-lantern-sweep"),
    W: r("projectile-wick"),
    R: r("tick-mote", undefined, undefined, undefined, undefined, true),
  },
  mott: {
    Q: r(undefined, undefined, undefined, "mott-pounce"),
    W: r(undefined, undefined, undefined, "mott-rake"),
    R: r(undefined, undefined, undefined, "mott-lights-out", undefined, true),
  },
  corvan: {
    Q: r(undefined, undefined, undefined, "corvan-chain-sweep"),
    W: r(undefined, undefined, undefined, "corvan-slip-chain"),
    R: r(undefined, undefined, undefined, "corvan-gallows-chain", undefined, true),
  },
  fenwick: {
    Q: r(undefined, undefined, undefined, "fenwick-lantern-snap"),
    W: r(undefined, undefined, undefined, "fenwick-reed-ring"),
    R: r(undefined, undefined, undefined, "fenwick-reed-curtain", undefined, true),
  },
  garrow: {
    Q: r(undefined, undefined, undefined, "garrow-mooring-swing"),
    W: r(undefined, undefined, undefined, "garrow-anchor-drop"),
    R: r(undefined, undefined, undefined, "garrow-breach", undefined, true),
  },
  // Striker
  helvar: {
    Q: r("stoneverse", undefined, ["q-splinter"]),
    W: r(undefined, undefined, ["w-fissure"], "faultline"),
    R: r(undefined, undefined, ["r-cliff"], "cliffwake", undefined, true),
  },
  calder: {
    Q: r("cinder", undefined, undefined, "ashbreath"),
    W: r("heal-motes"),
    R: r(undefined, undefined, undefined, "ash-panic", undefined, true),
  },
  kerrig: {
    Q: r("latch", undefined, undefined, undefined, "bronze-leash"),
    W: r(undefined, "spool-cut-smear", ["sparks", "dust"]),
    R: r(undefined, "reeling-cut-smear", ["sparks", "dust"], undefined, "bronze-leash", true),
  },
  mirren: {
    Q: r("glaze-glob"),
    W: r("clay-lid"),
    R: r(undefined, undefined, undefined, undefined, undefined, true),
  },
  tavi: {
    Q: r(undefined, undefined, undefined, "tavi-brine-lash"),
    W: r(undefined, undefined, undefined, "tavi-salt-ring"),
    R: r(undefined, undefined, undefined, "tavi-tide-circle", undefined, true),
  },
  teodric: {
    Q: r(undefined, undefined, undefined, "teodric-rust-bite"),
    W: r(undefined, undefined, undefined, "teodric-oath-thorns"),
    R: r(undefined, undefined, undefined, "teodric-corrode-wave", undefined, true),
  },
  quill: {
    Q: r(undefined, undefined, undefined, "quill-paper-step"),
    W: r(undefined, undefined, undefined, "quill-ink-cloud"),
    R: r(undefined, undefined, undefined, "quill-thousand-folds", undefined, true),
  },
  // Carry
  huntress: {
    Q: r("skill", undefined, ["bounce-bolt"]),
    W: r(undefined, undefined, ["trap-snap"]),
    R: r("skill", undefined, ["pin-ring"], undefined, undefined, true),
  },
  maelis: {
    Q: r("prism"),
    W: r("veil-shard"),
    R: r("duskburst", undefined, undefined, undefined, undefined, true),
  },
  isra: {
    Q: r("mortar-shell", undefined, undefined, undefined, "spark"),
    W: r(),
    R: r("mortar-shell", undefined, undefined, "ground-ring", "spark", true),
  },
  pell: {
    Q: r(undefined, undefined, undefined, "pell-skip-shot"),
    W: r(),
    R: r(undefined, undefined, undefined, "pell-lock-key", undefined, true),
  },
  tarq: {
    Q: r("tarq-hook-bolt", undefined, undefined, "tarq-hook-bolt"),
    W: r(undefined, undefined, undefined, "tarq-rope-swing"),
    R: r(undefined, undefined, undefined, "tarq-free-fall", undefined, true),
  },
  yarrow: {
    Q: r(undefined, undefined, undefined, "yarrow-sheaf-volley"),
    W: r(undefined, undefined, undefined, "yarrow-hedge-hop"),
    R: r(undefined, undefined, undefined, "yarrow-harvest-moon", undefined, true),
  },
  // Warden
  ysol: {
    Q: r(undefined, undefined, undefined, "ysol-kiln-bell"),
    W: r(undefined, undefined, undefined, "ysol-karmic-debt"),
    R: r(undefined, undefined, undefined, "ysol-great-vow", undefined, true),
  },
  saelo: {
    Q: r("second-hand"),
    W: r(undefined, undefined, undefined, "saelo"),
    R: r(undefined, undefined, undefined, "still-field", undefined, true),
  },
  hobb: {
    Q: r("hobb-pitchfork-toss", undefined, undefined, "hobb-pitchfork-toss"),
    W: r(undefined, undefined, undefined, "hobb-straw-double"),
    R: r(undefined, undefined, undefined, "hobb-reaping-ring", undefined, true),
  },
  wenna: {
    Q: r("wenna-thornlash", undefined, undefined, "wenna-thornlash"),
    W: r(undefined, undefined, undefined, "wenna-hedge-ward"),
    R: r(undefined, undefined, undefined, "wenna-bramble-sanctuary", undefined, true),
  },
  ves: {
    Q: r(undefined, undefined, undefined, "ves-gust"),
    W: r(undefined, undefined, undefined, "ves-tailwind"),
    R: r(undefined, undefined, undefined, "ves-eye-of-the-gale", undefined, true),
  },
  ostra: {
    Q: r(undefined, undefined, undefined, "ostra-shoal-shove"),
    W: r(undefined, undefined, undefined, "ostra-stand-guard"),
    R: r(undefined, undefined, undefined, "ostra-seawall", undefined, true),
  },
};

export function authoredSkillVfx(champ: string, skill: SkillKey): AuthoredSkillVfx {
  return AUTHORED_SKILL_VFX[champ]?.[skill] ?? {};
}
