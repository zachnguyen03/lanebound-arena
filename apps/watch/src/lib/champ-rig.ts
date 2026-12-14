/**
 * Per-champion 2.5D procedural animation rig & exact weapon muzzle anchors.
 *
 * Uses foot-anchored 2D shear (`skewX`), squash/stretch, anticipation lookahead,
 * exact frame-locked release/impact snaps, micro-hitstop plateaus, and 1-frame
 * motion-smear ghosts so every one of the 30 champions moves like its weapon/role
 * (e.g., Brannoch overhead hammer slam, Pell rifle kickback, Mott predator pounce,
 * Saelo mystic levitation, Quill razor slice-step) synced 1:1 with replay events.
 */
import type { UnitView } from "./types";

export type AttackRigKind =
  | "overhead_slam"
  | "slash_combo"
  | "beast_pounce"
  | "recoil_fire"
  | "bow_draw"
  | "staff_flick";

export type CastRigKind =
  | "levitate_channel"
  | "bulwark_brace"
  | "assassin_coil"
  | "sniper_lock";

export type WalkRigKind = "heavy" | "agile" | "float" | "beast";

export interface ChampRigProfile {
  attackRig: AttackRigKind;
  castRig: CastRigKind;
  walkStyle: WalkRigKind;
  /** Forward distance (px) from unit center along aim angle to weapon muzzle/head. */
  muzzleFwd: number;
  /** Vertical offset (px, negative = up from feet) of weapon muzzle/casting hand. */
  muzzleY: number;
}

const R = (
  attackRig: AttackRigKind,
  castRig: CastRigKind,
  walkStyle: WalkRigKind,
  muzzleFwd: number,
  muzzleY: number,
): ChampRigProfile => ({ attackRig, castRig, walkStyle, muzzleFwd, muzzleY });

export const CHAMP_RIG: Record<string, ChampRigProfile> = {
  // Core 10
  brannoch: R("overhead_slam", "bulwark_brace",    "heavy", 20, -22),
  rhedan:   R("overhead_slam", "assassin_coil",    "heavy", 20, -24),
  tolle:    R("staff_flick",   "bulwark_brace",    "heavy", 18, -22),
  sedge:    R("staff_flick",   "levitate_channel", "float", 18, -32),
  ysol:     R("staff_flick",   "levitate_channel", "float", 16, -30),
  kerrig:   R("slash_combo",   "assassin_coil",    "agile", 22, -22),
  helvar:   R("staff_flick",   "sniper_lock",      "heavy", 15, -36),
  huntress: R("bow_draw",      "sniper_lock",      "agile", 19, -28),
  maelis:   R("bow_draw",      "sniper_lock",      "agile", 20, -27),
  saelo:    R("staff_flick",   "levitate_channel", "float", 16, -28),

  // Wave 1 & Wave 2 (20)
  calder:   R("staff_flick",   "levitate_channel", "heavy", 18, -28),
  isra:     R("recoil_fire",   "sniper_lock",      "agile", 21, -24),
  mirren:   R("staff_flick",   "levitate_channel", "agile", 16, -25),
  torun:    R("overhead_slam", "bulwark_brace",    "heavy", 18, -22),
  vashti:   R("overhead_slam", "assassin_coil",    "heavy", 21, -26),
  ivo:      R("slash_combo",   "assassin_coil",    "agile", 19, -24),
  mott:     R("beast_pounce",  "assassin_coil",    "beast", 21, -14),
  pell:     R("recoil_fire",   "sniper_lock",      "agile", 23, -29),
  hobb:     R("overhead_slam", "assassin_coil",    "heavy", 20, -24),
  wenna:    R("staff_flick",   "levitate_channel", "float", 16, -26),
  ostra:    R("overhead_slam", "bulwark_brace",    "heavy", 18, -24),
  garrow:   R("overhead_slam", "bulwark_brace",    "heavy", 22, -20),
  tarq:     R("recoil_fire",   "sniper_lock",      "agile", 19, -26),
  corvan:   R("slash_combo",   "assassin_coil",    "heavy", 21, -23),
  quill:    R("slash_combo",   "assassin_coil",    "agile", 19, -25),
  yarrow:   R("bow_draw",      "sniper_lock",      "agile", 19, -27),
  teodric:  R("overhead_slam", "bulwark_brace",    "heavy", 20, -25),
  tavi:     R("staff_flick",   "levitate_channel", "float", 16, -26),
  ves:      R("staff_flick",   "levitate_channel", "agile", 17, -26),
  fenwick:  R("staff_flick",   "levitate_channel", "float", 16, -26),
};

const DEFAULT_RIG: ChampRigProfile = R("staff_flick", "sniper_lock", "agile", 17, -25);

export function champRig(champ: string): ChampRigProfile {
  return CHAMP_RIG[champ] ?? DEFAULT_RIG;
}

/** Exact weapon muzzle / cast origin in world canvas pixels along an aim angle. */
export function weaponMuzzlePx(
  champ: string,
  footPx: number,
  footPy: number,
  aimAng: number,
): { mx: number; my: number } {
  const rig = champRig(champ);
  return {
    mx: footPx + Math.cos(aimAng) * rig.muzzleFwd,
    my: footPy + rig.muzzleY + Math.sin(aimAng) * (rig.muzzleFwd * 0.42),
  };
}

export interface UnitRigPose {
  offX: number;
  offY: number;
  rot: number;
  /** Foot-anchored horizontal shear (bends upper body/weapon forward while boots stay planted). */
  skewX: number;
  scaleX: number;
  scaleY: number;
  hitFlash: number;
  atkSlash: number;
  castCharge: number;
  /** 0..1 translucent motion-smear echo behind fast slashes/pounces. */
  smearAlpha: number;
  /** 0..1 subtle impact dust ring under boots on heavy overhead slams. */
  slamDust: number;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

export function computeUnitRigPose(
  unit: UnitView,
  now: number,
  anim: string,
  startedAt: number,
  dir: number,
  phase: number,
): UnitRigPose {
  const rig = champRig(unit.champ);
  const pose: UnitRigPose = {
    offX: 0,
    offY: 0,
    rot: 0,
    skewX: 0,
    scaleX: 1,
    scaleY: 1,
    hitFlash: 0,
    atkSlash: 0,
    castCharge: 0,
    smearAlpha: 0,
    slamDust: 0,
  };
  if (!unit.alive) return pose;

  const age = Math.max(0, now - startedAt);
  const releaseAge = unit.castReleasedAt != null ? now - unit.castReleasedAt : 99;
  const upcomingDt = unit.upcomingAttackAt != null ? unit.upcomingAttackAt - now : -1;

  // 1. Active Spell Cast Wind-up (strictly synced to exact [castStartedAt .. castStartedAt + castDur])
  if (anim === "cast") {
    const dur = Math.max(0.16, unit.castDur || 0.4);
    const cu = clamp01(age / dur);
    const build = cu * cu; // accelerating charge peaking right at cast_end!
    pose.castCharge = 0.25 + 0.75 * cu;

    if (rig.castRig === "levitate_channel") {
      pose.offY = -8.5 * Math.sin(cu * Math.PI * 0.85) - Math.sin(now * 16) * 1.0;
      pose.scaleX = 1 - 0.04 * build;
      pose.scaleY = 1 + 0.08 * build;
      pose.rot = -dir * 0.06 * build;
    } else if (rig.castRig === "bulwark_brace") {
      // Heavy braced squat + tension shudder before shockwave
      const vibe = cu > 0.4 ? Math.sin(now * 62) * 1.4 * cu : 0;
      pose.offX = -dir * 3.5 * build + vibe;
      pose.offY = 2.5 * build;
      pose.scaleX = 1 + 0.13 * build;
      pose.scaleY = 1 - 0.11 * build;
      pose.skewX = -dir * 0.10 * build;
    } else if (rig.castRig === "assassin_coil") {
      pose.offX = -dir * 6.5 * build;
      pose.offY = 3.0 * build;
      pose.rot = -dir * 0.14 * build;
      pose.skewX = -dir * 0.18 * build;
      pose.scaleX = 1 + 0.08 * build;
      pose.scaleY = 1 - 0.12 * build;
    } else {
      // sniper_lock: steady braced sighting lean
      pose.offX = dir * 2.5 * cu;
      pose.scaleX = 1 + 0.04 * cu;
      pose.scaleY = 1 - 0.03 * cu;
      pose.skewX = dir * 0.06 * cu;
    }
    return pose;
  }

  // 2. Crisp Cast Release Follow-Through (0..0.22s right after cast_end!)
  if (releaseAge >= 0 && releaseAge < 0.22 && anim !== "dash") {
    const u = releaseAge / 0.22;
    const snap = u < 0.22 ? 1 : Math.pow(1 - (u - 0.22) / 0.78, 2);
    if (rig.attackRig === "recoil_fire") {
      pose.offX = -dir * 8.5 * snap;
      pose.rot = -dir * 0.16 * snap;
      pose.skewX = -dir * 0.16 * snap;
      pose.scaleX = 1 - 0.09 * snap;
      pose.scaleY = 1 + 0.08 * snap;
    } else if (rig.castRig === "bulwark_brace") {
      pose.offX = dir * 8 * snap;
      pose.offY = -3.5 * snap;
      pose.scaleX = 1 + 0.14 * snap;
      pose.scaleY = 1 - 0.10 * snap;
      pose.slamDust = snap * 0.85;
    } else {
      pose.offX = dir * 10 * snap;
      pose.offY = -2.5 * snap;
      pose.rot = dir * 0.15 * snap;
      pose.skewX = dir * 0.18 * snap;
      pose.smearAlpha = u < 0.35 ? 0.42 : 0;
    }
    return pose;
  }

  // 3. Pre-Attack Anticipation Lookahead (0.16s BEFORE exact projectile_spawn or melee hit!)
  if (upcomingDt > 0 && upcomingDt <= 0.18 && anim !== "attack" && anim !== "dash") {
    const preU = clamp01(1 - upcomingDt / 0.16);
    const coil = preU * preU;
    if (rig.attackRig === "overhead_slam") {
      // Lift hammer/anchor high overhead before slamming down on tick 0!
      pose.offX = -dir * 5.5 * coil;
      pose.offY = -7.0 * coil;
      pose.rot = -dir * 0.24 * coil;
      pose.skewX = -dir * 0.16 * coil;
      pose.scaleX = 1 - 0.08 * coil;
      pose.scaleY = 1 + 0.11 * coil;
    } else if (rig.attackRig === "slash_combo") {
      pose.offX = -dir * 5.5 * coil;
      pose.offY = 2.0 * coil;
      pose.rot = -dir * 0.11 * coil;
      pose.skewX = -dir * 0.16 * coil;
      pose.scaleY = 1 - 0.07 * coil;
      pose.scaleX = 1 + 0.06 * coil;
    } else if (rig.attackRig === "beast_pounce") {
      pose.offX = -dir * 6.0 * coil;
      pose.offY = 3.5 * coil;
      pose.scaleX = 1 + 0.20 * coil;
      pose.scaleY = 1 - 0.20 * coil;
      pose.skewX = -dir * 0.12 * coil;
    } else if (rig.attackRig === "recoil_fire") {
      // Locked steady aim right before pulling trigger
      pose.offX = dir * 2.5 * coil;
      pose.skewX = dir * 0.05 * coil;
      pose.scaleX = 1 + 0.04 * coil;
    } else if (rig.attackRig === "bow_draw") {
      // Smooth taut bowstring draw
      pose.offX = -dir * 4.5 * coil;
      pose.rot = -dir * 0.09 * coil;
      pose.skewX = -dir * 0.10 * coil;
      pose.scaleX = 1 - 0.06 * coil;
      pose.scaleY = 1 + 0.05 * coil;
    } else {
      // staff_flick: rising gather
      pose.offX = -dir * 3.5 * coil;
      pose.offY = -4.5 * coil;
      pose.rot = -dir * 0.10 * coil;
      pose.skewX = -dir * 0.08 * coil;
    }
    return pose;
  }

  // 4. Frame-Locked Attack Release / Strike (peaks at age = 0s, EXACTLY when bullet launches or hit lands!)
  if (anim === "attack") {
    const dur = rig.attackRig === "overhead_slam" ? 0.34 : 0.28;
    const u = clamp01(age / dur);
    // Hitstop plateau holds peak impact for first ~48ms, then eases cleanly back
    const holdEnd = rig.attackRig === "overhead_slam" ? 0.18 : 0.14;
    const peak = u < holdEnd ? 1 : Math.pow(1 - (u - holdEnd) / (1 - holdEnd), 2.1);

    if (rig.attackRig === "overhead_slam") {
      pose.offX = dir * 12.5 * peak;
      pose.offY = 2.5 * peak;
      pose.rot = dir * 0.26 * peak;
      pose.skewX = dir * 0.24 * peak;
      pose.scaleX = 1 + 0.16 * peak;
      pose.scaleY = 1 - 0.15 * peak;
      pose.atkSlash = u < 0.55 ? 1 - u / 0.55 : 0;
      pose.slamDust = u < 0.45 ? 1 - u / 0.45 : 0;
      pose.smearAlpha = u < 0.22 ? 0.48 : 0;
    } else if (rig.attackRig === "slash_combo") {
      // Alternating subtle swing tilt based on attackStartedAt parity
      const alt = Math.round(startedAt * 10) % 2 === 0 ? 1 : -1;
      pose.offX = dir * 15.5 * peak;
      pose.offY = -2.0 * alt * peak;
      pose.rot = dir * (0.18 + 0.06 * alt) * peak;
      pose.skewX = dir * 0.26 * peak;
      pose.scaleX = 1 + 0.13 * peak;
      pose.scaleY = 1 - 0.09 * peak;
      pose.atkSlash = u < 0.52 ? 1 - u / 0.52 : 0;
      pose.smearAlpha = u < 0.26 ? 0.55 : 0;
    } else if (rig.attackRig === "beast_pounce") {
      pose.offX = dir * 17.0 * peak;
      pose.offY = -7.5 * Math.sin(clamp01(u * 1.6) * Math.PI);
      pose.rot = dir * 0.16 * peak;
      pose.skewX = dir * 0.22 * peak;
      pose.scaleX = 1 + 0.22 * peak;
      pose.scaleY = 1 - 0.14 * peak;
      pose.atkSlash = u < 0.50 ? 1 - u / 0.50 : 0;
      pose.smearAlpha = u < 0.28 ? 0.58 : 0;
    } else if (rig.attackRig === "recoil_fire") {
      // Sharp BACKWARD gun/mortar kickback synced to exact muzzle flash!
      pose.offX = -dir * 8.0 * peak;
      pose.offY = -1.5 * peak;
      pose.rot = -dir * 0.18 * peak;
      pose.skewX = -dir * 0.17 * peak;
      pose.scaleX = 1 - 0.10 * peak;
      pose.scaleY = 1 + 0.09 * peak;
      pose.atkSlash = u < 0.38 ? 1 - u / 0.38 : 0;
    } else if (rig.attackRig === "bow_draw") {
      // Crisp forward bowstring release snap
      pose.offX = dir * 4.8 * peak;
      pose.rot = dir * 0.07 * peak;
      pose.skewX = dir * 0.09 * peak;
      pose.scaleX = 1 + 0.08 * peak;
      pose.scaleY = 1 - 0.06 * peak;
      pose.atkSlash = u < 0.35 ? 1 - u / 0.35 : 0;
    } else {
      // staff_flick: whip-like forward cast snap
      pose.offX = dir * 8.5 * peak;
      pose.offY = -2.5 * peak;
      pose.rot = dir * 0.16 * peak;
      pose.skewX = dir * 0.15 * peak;
      pose.scaleX = 1 + 0.07 * peak;
      pose.scaleY = 1 - 0.05 * peak;
      pose.atkSlash = u < 0.42 ? 1 - u / 0.42 : 0;
    }
    return pose;
  }

  // 5. Dash / Hit / Distinct Walk Styles / Idle Breathing
  if (anim === "dash") {
    pose.rot = dir * 0.20;
    pose.skewX = dir * 0.26;
    pose.scaleX = 1.14;
    pose.scaleY = 0.90;
    pose.offY = -3;
    pose.smearAlpha = 0.45;
  } else if (anim === "hit") {
    const u = clamp01(age / 0.20);
    const p = 1 - u;
    pose.offX = -dir * 5.5 * p;
    pose.rot = -dir * 0.13 * p;
    pose.skewX = -dir * 0.12 * p;
    pose.hitFlash = u < 0.36 ? 0.65 : 0.65 * (1 - (u - 0.36) / 0.64);
  } else if (anim === "move") {
    if (rig.walkStyle === "float") {
      const cyc = now * 5.2 + phase;
      pose.offY = -3.5 - Math.sin(cyc) * 2.4;
      pose.skewX = dir * 0.07;
      pose.rot = dir * 0.04;
    } else if (rig.walkStyle === "beast") {
      const cyc = now * 13.5 + phase;
      pose.offY = -Math.abs(Math.sin(cyc)) * 5.5;
      pose.scaleX = 1 + Math.sin(cyc) * 0.07;
      pose.scaleY = 1 / pose.scaleX;
      pose.skewX = dir * 0.10;
    } else if (rig.walkStyle === "heavy") {
      const cyc = now * 8.5 + phase;
      pose.offY = -Math.abs(Math.sin(cyc)) * 3.4;
      pose.rot = Math.sin(cyc) * 0.085;
      pose.scaleY = 1 + Math.abs(Math.sin(cyc)) * 0.025;
      pose.scaleX = 1 / pose.scaleY;
    } else {
      const cyc = now * 11.5 + phase;
      pose.offY = -Math.abs(Math.sin(cyc)) * 4.6;
      pose.rot = Math.sin(cyc) * 0.065;
      pose.skewX = dir * 0.06;
      pose.scaleY = 1 + Math.abs(Math.sin(cyc)) * 0.03;
      pose.scaleX = 1 / pose.scaleY;
    }
  } else {
    const breath = Math.sin(now * (rig.walkStyle === "float" ? 4.0 : 3.2) + phase);
    pose.scaleY = 1 + breath * 0.024;
    pose.scaleX = 1 / pose.scaleY;
    if (rig.walkStyle === "float") pose.offY = -2.2 - breath * 1.4;
  }

  return pose;
}
