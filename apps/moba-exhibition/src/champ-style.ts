/** What the stage knows about each champion beyond the sim: its effect colours and its gait. */

export type ChampTheme = "stone" | "kiln" | "tide" | "prism" | "time" | "marsh";
type Attack = "slam" | "blade" | "twin" | "claw" | "chain" | "ink" | "arrow" | "shard" | "shell" | "musket" | "orb";
export type WalkRigKind = "heavy" | "agile" | "float" | "beast";

export interface ChampProfile {
  theme: ChampTheme;
  primary: string;
  secondary: string;
  /** True when basic attacks are projectiles even at close range. */
  ranged: boolean;
  walkRig: WalkRigKind;
}

/** Mid tone of each theme, for effect particles. */
export const THEME_MID: Record<ChampTheme, string> = {
  kiln: "#ffa43b",
  stone: "#e8b86a",
  tide: "#4cd4ff",
  prism: "#d874ff",
  time: "#9cf0ae",
  marsh: "#e8c65a",
};

type Row = [ChampTheme, Attack, string, string];

const TABLE: Record<string, Row> = {
  brannoch: ["stone", "slam", "#e8b86a", "#c89b54"],
  rhedan: ["tide", "blade", "#f08c4a", "#68b8e0"],
  tolle: ["tide", "chain", "#5ed8ff", "#9ee8ff"],
  sedge: ["marsh", "orb", "#f5c85b", "#9ed47a"],
  ysol: ["kiln", "orb", "#ff9a4a", "#ffe082"],
  kerrig: ["prism", "blade", "#c878ff", "#f062c0"],
  helvar: ["tide", "orb", "#72ccff", "#cfe8ff"],
  huntress: ["marsh", "arrow", "#5ce0c0", "#ffe28a"],
  maelis: ["prism", "shard", "#e480ff", "#f5c6ff"],
  saelo: ["time", "orb", "#a6f2b0", "#d6c8ff"],
  calder: ["kiln", "shell", "#ff5e2b", "#ffb347"],
  isra: ["kiln", "shell", "#ffb347", "#ff6e38"],
  mirren: ["kiln", "orb", "#68d8a8", "#ff9a4a"],
  torun: ["tide", "slam", "#4cd4c8", "#a8f0ea"],
  vashti: ["tide", "blade", "#e0b460", "#7aa8b8"],
  ivo: ["prism", "twin", "#d478b8", "#e6d8c0"],
  mott: ["marsh", "claw", "#e0b870", "#ff7058"],
  pell: ["tide", "musket", "#f0c878", "#9ec0d8"],
  hobb: ["marsh", "slam", "#d8a860", "#a68452"],
  wenna: ["marsh", "orb", "#74d484", "#f2a8c0"],
  ostra: ["stone", "slam", "#88c8d8", "#d6e8ee"],
  garrow: ["tide", "slam", "#9ac4d8", "#e87a50"],
  tarq: ["marsh", "arrow", "#e08458", "#f2c88a"],
  corvan: ["tide", "chain", "#ff7838", "#c8d2e0"],
  quill: ["prism", "ink", "#f2f2ec", "#98a4b8"],
  yarrow: ["marsh", "arrow", "#b8d878", "#f4e6a8"],
  teodric: ["tide", "blade", "#d88248", "#88b890"],
  tavi: ["tide", "orb", "#eae4d8", "#e8a0b4"],
  ves: ["time", "orb", "#96d4ff", "#e0f2ff"],
  fenwick: ["marsh", "orb", "#8ed09a", "#e8c870"],
};

const RANGED = new Set<Attack>(["arrow", "shard", "shell", "musket", "orb"]);

function walkRig(attack: Attack, theme: ChampTheme): WalkRigKind {
  if (attack === "claw") return "beast";
  if (attack === "slam" || attack === "chain" || attack === "shell" || attack === "musket") return "heavy";
  const floats = attack === "orb" || attack === "shard" || attack === "ink";
  return floats && (theme === "time" || theme === "prism" || theme === "marsh") ? "float" : "agile";
}

const profile = ([theme, attack, primary, secondary]: Row): ChampProfile => ({
  theme,
  primary,
  secondary,
  ranged: RANGED.has(attack),
  walkRig: walkRig(attack, theme),
});

const PROFILES = new Map(Object.entries(TABLE).map(([slug, row]) => [slug, profile(row)]));
const UNKNOWN = profile(["prism", "orb", "#90c8ff", "#ffffff"]);

export function champProfile(slug: string): ChampProfile {
  return PROFILES.get(slug) ?? UNKNOWN;
}
