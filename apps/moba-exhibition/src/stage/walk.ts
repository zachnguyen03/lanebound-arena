/** Walk deformation for the painted champion sprites: pure, so any clock can drive it. */
import type { WalkRigKind } from "../fight-styles.js";

/** World units per second at which the stride reaches full size. */
const FULL_SPEED = 2;

/** Peak amounts per rig: leg swing and bob in body heights, lean in radians. */
const RIGS: Record<WalkRigKind, { stride: number; bob: number; lean: number }> = {
  heavy: { stride: 0.06, bob: 0.03, lean: 0.05 },
  agile: { stride: 0.1, bob: 0.04, lean: 0.1 },
  beast: { stride: 0.12, bob: 0.07, lean: 0.16 },
  float: { stride: 0, bob: 0.035, lean: 0.07 },
};

/** `legs` are fore/aft offsets toward the facing side, so they need no mirroring. */
export function walkPose(
  phase: number,
  speed: number,
  facing: 1 | -1,
  rig: WalkRigKind = "agile",
): { bob: number; lean: number; legs: [number, number] } {
  const gait = RIGS[rig];
  const amp = Math.min(1, speed / FULL_SPEED);
  const a = phase * Math.PI * 2;
  const swing = gait.stride * amp * Math.sin(a);
  // Grounded rigs rise twice a stride (each time the legs pass); floaters drift once.
  const lift = rig === "float" ? (1 + Math.sin(a)) / 2 : Math.abs(Math.cos(a));
  // `+ 0` turns -0 into 0 so a still pose compares equal to zero.
  return { bob: gait.bob * amp * lift, lean: facing * gait.lean * amp + 0, legs: [swing + 0, 0 - swing] };
}
