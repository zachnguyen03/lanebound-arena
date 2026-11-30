import { useEffect, useMemo, useRef } from "react";
import type { WatchAssets } from "@watch/lib/assets";
import { arenaDisplaySize } from "@watch/lib/hud-layout";
import type { PhoneCameraMode } from "@watch/lib/hud-layout-phone";
import {
  PHONE_MAP,
  PHONE_WATCH_H,
  PHONE_WATCH_W,
  phoneArtScale,
} from "@watch/lib/hud-layout-phone";
import { followCameraOffset } from "@watch/lib/phone-camera";
import { blendStates } from "@watch/lib/interp";
import { renderArena } from "@watch/lib/render-arena";
import type { MatchViewState } from "@watch/lib/types";

interface Props {
  assets: WatchAssets;
  state: MatchViewState;
  mode: PhoneCameraMode;
  playing?: boolean;
  next?: MatchViewState | null;
  subTick?: () => number;
}

/**
 * Crops the 2× arena canvas into the phone map window. Follow = 2 pt/px window;
 * whole map = 1 pt/px via CSS scale (integer half).
 */
export function PhoneArenaViewport({
  assets,
  state,
  mode,
  playing,
  next,
  subTick,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = arenaDisplaySize("720");
  const artScale = phoneArtScale(mode);

  const offset = useMemo(() => {
    if (mode === "whole") return { x: 0, y: 0 };
    return followCameraOffset(
      state,
      PHONE_WATCH_W,
      PHONE_WATCH_H,
      2,
      size.w,
      size.h,
    );
  }, [mode, state, size.h, size.w]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const draw = (view: MatchViewState) => {
      renderArena(ctx, assets, view, {
        height: size.h,
        artScale,
      });
    };
    if (!subTick) {
      draw(state);
      return;
    }
    let raf = 0;
    let prev = 0;
    const loop = () => {
      let frac = Math.min(0.999, Math.max(0, subTick()));
      if (frac < prev) frac = 0.999;
      prev = frac;
      draw(blendStates(state, next ?? null, frac));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [assets, state, next, size.h, artScale, subTick]);

  const innerStyle =
    mode === "whole"
      ? {
          transform: `translate(${PHONE_MAP.whole.x}px, ${PHONE_MAP.whole.y}px) scale(0.5)`,
          transformOrigin: "0 0",
        }
      : {
          transform: `translate(${-offset.x}px, ${-offset.y}px)`,
        };

  return (
    <div
      className="vp phone-vp"
      data-camera={mode}
      data-art-scale={artScale}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        background: "#06080c",
        zIndex: 0,
        // Map receives pans/pinches; chrome (.ctl/.fab z-index 9) stays above for taps.
        pointerEvents: "auto",
      }}
    >
      <div style={{ ...innerStyle, width: size.w, height: size.h }}>
        <canvas
          ref={canvasRef}
          data-testid="arena-canvas"
          width={size.w}
          height={size.h}
          style={{
            width: size.w,
            height: size.h,
            imageRendering: "pixelated",
            display: "block",
          }}
          aria-hidden
        />
      </div>
    </div>
  );
}