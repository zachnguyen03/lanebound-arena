import { useEffect, useRef } from "react";
import type { WatchAssets } from "@watch/lib/assets";
import type { HudMode } from "@watch/lib/hud-layout";
import { arenaDisplaySize } from "@watch/lib/hud-layout";
import { blendStates } from "@watch/lib/interp";
import { renderArena } from "@watch/lib/render-arena";
import type { MatchViewState } from "@watch/lib/types";

interface Props {
  assets: WatchAssets | null;
  state: MatchViewState | null;
  mode: HudMode;
  overlays?: boolean;
  vfx?: boolean;
  /**
   * While playing: fraction [0, 1) of the current 100 ms tick already elapsed.
   * The canvas then redraws every animation frame with `t` advanced inside the
   * tick, so VFX clocks (60 ms frames, projectile lerp) are not quantised.
   */
  subTick?: () => number;
  /** Next tick's state while playing: units glide toward it between ticks. */
  next?: MatchViewState | null;
  /** Optional map of unitId -> player display name for on-arena nameplates. */
  playerNames?: Record<string, string>;
  /** Whether to draw player nameplates above HP bars (default true when playerNames provided). */
  showNames?: boolean;
  /** Currently spotlighted unitId (click-to-focus from TeamRail). */
  focusedId?: string | null;
}

/**
 * Always paints at CSS size === intrinsic buffer size (integer scale 1).
 * Never use max-width / height:auto — that caused fractional shrink.
 */
export function ArenaCanvas({
  assets,
  state,
  mode,
  overlays,
  vfx,
  subTick,
  next,
  playerNames,
  showNames,
  focusedId,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = arenaDisplaySize(mode);
  const isPlaying = Boolean(subTick);
  const hasState = Boolean(state);

  const latestRef = useRef({
    state,
    next,
    subTick,
    playerNames,
    showNames,
    focusedId,
    overlays,
    vfx,
    height: size.h,
  });
  latestRef.current = {
    state,
    next,
    subTick,
    playerNames,
    showNames,
    focusedId,
    overlays,
    vfx,
    height: size.h,
  };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !assets || !hasState || !isPlaying) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let prev = 0;
    let prevState: MatchViewState | null = null;
    const draw = () => {
      const cur = latestRef.current;
      if (cur.state && cur.subTick) {
        if (cur.state !== prevState) {
          prevState = cur.state;
          prev = 0;
        }
        // The playback loop wraps the fraction before React hands us the next
        // tick's state; hold at the tick's end instead of jumping back.
        let frac = Math.min(0.999, Math.max(0, cur.subTick()));
        if (frac < prev) frac = 0.999;
        prev = frac;
        renderArena(ctx, assets, blendStates(cur.state, cur.next ?? null, frac), {
          height: cur.height,
          overlays: !!cur.overlays,
          vfx: cur.vfx !== false,
          playerNames: cur.playerNames,
          showNames: cur.showNames,
          focusedId: cur.focusedId,
        });
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [assets, hasState, isPlaying]);

  useEffect(() => {
    if (isPlaying) return;
    const canvas = ref.current;
    if (!canvas || !assets || !state) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderArena(ctx, assets, state, {
      height: size.h,
      overlays: !!overlays,
      vfx: vfx !== false,
      playerNames,
      showNames,
      focusedId,
    });
  }, [assets, state, isPlaying, size.h, overlays, vfx, playerNames, showNames, focusedId]);

  const isHd = !!assets?.hdTerrain;
  return (
    <canvas
      ref={ref}
      width={size.w}
      height={size.h}
      style={{
        width: size.w,
        height: size.h,
        imageRendering: isHd ? "auto" : "pixelated",
        display: "block",
        flexShrink: 0,
      }}
      className={`${isHd ? "" : "pixelated "}bg-field`}
      data-testid="arena-canvas"
      data-arena-w={size.w}
      data-arena-h={size.h}
      aria-label="Arena playfield"
    />
  );
}
