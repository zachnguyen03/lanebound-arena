import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { MobaEvent, MobaFrame } from "@sim/moba/index";
import { buildCameraRig, cameraRigViewAt, CAMERA_PX, type CameraRig, type CameraView } from "./cameraRig";
import { drawHudOverlay2D } from "./hud-overlay-2d";
import type { Shown } from "./stage/fog";
import { eventIndexAt, sampleWorld } from "./stage/sampling";
import { createStage, viewTransform, type Stage } from "./stage/stage";
import { campTop, structureTop } from "./stage/structures";
import { UNIT_HEIGHT } from "./stage/units";

export type MobaViewMode = "full" | "camera";
export type FogMode = "off" | "blue" | "red";

interface Props {
  /** Every recorded frame of the match. */
  frames: MobaFrame[];
  events: MobaEvent[];
  time: number;
  mode: MobaViewMode;
  fogMode?: FogMode;
  navDebug?: boolean;
  /** While playing, the loop reads the exact clock from here instead of the throttled `time`. */
  playing?: boolean;
  getTime?: () => number;
  /** The directed camera the sim worker sends with a result; built from the frames when absent. */
  cameraRig?: CameraRig | null;
}

const RETRIES = 5;
const RETRY_MS = 3000;
/** Pause after a lost context before rebuilding, so a GPU reset can finish. */
const REBUILD_MS = 1000;

/**
 * The HUD places its plates a fixed distance above a foot point, which for tall
 * art lands on the body. Its world-to-screen function is ours, so each anchor is
 * raised there until the plate clears the head.
 */
function drawHud(ctx: CanvasRenderingContext2D, w: number, h: number, sample: Shown, camera: CameraView, time: number, p: Props): void {
  const view = viewTransform(w, h, p.mode, camera);
  const ppu = view.scale * CAMERA_PX;
  const cam = p.mode === "camera";
  const lifts = new Map<string, number>();
  const clear = (x: number, y: number, top: number, hudOffset: number) => {
    lifts.set(`${x},${y}`, Math.max(0, top * ppu + 8 - hudOffset));
  };
  const champPositions = new Map<string, { x: number; y: number; fade?: number }>();
  for (const c of sample.champions) {
    champPositions.set(c.unit.id, { x: c.x, y: c.y, fade: c.fade });
    clear(c.x, c.y, UNIT_HEIGHT.champion, cam ? 34 : 19);
  }
  for (const s of sample.frame.structures) {
    const offset = s.kind === "nexus" ? (cam ? 64 : 34) : s.kind === "inhibitor" ? (cam ? 42 : 22) : cam ? 46 : 24;
    if (s.alive) clear(s.x, s.y, structureTop(s), offset);
  }
  for (const c of sample.frame.camps) {
    const offset = c.kind === "objective" ? (cam ? 40 : 24) : cam ? 26 : 16;
    if (c.alive) clear(c.x, c.y, campTop(c), offset);
  }

  drawHudOverlay2D({
    ctx,
    width: w,
    height: h,
    frame: sample.frame,
    prevFrame: sample.prevFrame,
    time,
    // Popups live 0.9 s, and the overlay walks back from the last event it is given.
    events: p.events.slice(eventIndexAt(p.events, time - 0.9), eventIndexAt(p.events, time + 1e-6)),
    mode: p.mode,
    fogMode: p.fogMode ?? "off",
    worldToScreen: (x, y) => ({
      sx: x * ppu + view.offsetX,
      sy: y * ppu + view.offsetY - (lifts.get(`${x},${y}`) ?? 0),
    }),
    champPositions,
  });
}

function drawFrameChrome(ctx: CanvasRenderingContext2D, w: number, h: number, mode: Props["mode"]): void {
  if (mode === "camera") {
    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.44, w / 2, h / 2, Math.max(w, h) * 0.72);
    vignette.addColorStop(0, "rgba(3,7,12,0)");
    vignette.addColorStop(1, "rgba(3,7,12,0.28)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.strokeStyle = "rgba(137,158,184,0.4)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, w - 1.5, h - 1.5);
}

export function MobaStage(props: Props): ReactElement {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLCanvasElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Bumped to throw the stage away and build a new one. */
  const [attempt, setAttempt] = useState(0);
  const failures = useRef(0);
  const { frames, events, cameraRig } = props;
  const rig: CameraRig = useMemo(() => cameraRig ?? buildCameraRig(frames, events), [cameraRig, frames, events]);
  const latest = useRef({ ...props, rig });
  latest.current = { ...props, rig };

  useEffect(() => {
    const root = rootRef.current;
    const hud = hudRef.current;
    const ctx = hud?.getContext("2d");
    if (!root || !hud || !ctx) return;

    let disposed = false;
    let stage: Stage | null = null;
    let raf = 0;
    let retry = 0;
    let observer: ResizeObserver | null = null;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let resized = false;
    let rebuild = 0;
    let drawn: typeof latest.current | null = null;
    let drawnTime = NaN;
    let drawnRevision = -1;
    let lastNow = performance.now();
    let camera: CameraView | null = null;

    const applySize = () => {
      width = Math.max(1, Math.round(root.clientWidth));
      height = Math.max(1, Math.round(root.clientHeight));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      hud.width = Math.round(width * dpr);
      hud.height = Math.round(height * dpr);
      stage?.resize(width, height, dpr);
      resized = true;
    };

    // Effects hold still with reduced motion, so a paused view has to be drawn again when it changes.
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => {
      resized = true;
    };
    motion.addEventListener("change", onMotion);

    // ResizeObserver does not see a move to a screen with another pixel ratio.
    let density: MediaQueryList | null = null;
    const watchDensity = () => {
      density = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      density.addEventListener("change", onDensity, { once: true });
    };
    const onDensity = () => {
      applySize();
      watchDensity();
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      if (!stage) return;
      if (stage.lost) {
        if (!rebuild) {
          ctx.clearRect(0, 0, hud.width, hud.height);
          setProblem("The graphics context was lost. Restoring…");
          rebuild = window.setTimeout(() => setAttempt((a) => a + 1), REBUILD_MS);
        }
        return;
      }

      const s = latest.current;
      if (s.frames.length === 0) return;
      const time = s.playing && s.getTime ? s.getTime() : s.time;
      // A damped follow while playing; cuts happen on pause, scrub and mode change.
      const target = cameraRigViewAt(s.rig, time);
      let next = target;
      if (camera && s.playing && s.mode === drawn?.mode) {
        const k = 1 - Math.exp(-10 * dt);
        next = {
          x: camera.x + (target.x - camera.x) * k,
          y: camera.y + (target.y - camera.y) * k,
          zoom: camera.zoom + (target.zoom - camera.zoom) * k,
        };
      }
      const settled =
        camera !== null && Math.abs(next.x - camera.x) < 0.05 && Math.abs(next.y - camera.y) < 0.05 && Math.abs(next.zoom - camera.zoom) < 0.001;
      if (!resized && s === drawn && time === drawnTime && stage.revision === drawnRevision && settled) return;
      camera = next;
      drawnRevision = stage.revision;
      drawn = s;
      drawnTime = time;
      resized = false;

      const sample = sampleWorld(s.frames, time);
      const shown = stage.render({ sample, frames: s.frames, events: s.events, time, camera, mode: s.mode, fog: s.fogMode ?? "off", navDebug: s.navDebug ?? false });
      if (!shown) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      drawHud(ctx, width, height, shown, camera, time, s);
      drawFrameChrome(ctx, width, height, s.mode);
    };

    createStage(root).then(
      (created) => {
        // Unmounted (or remounted) while the renderer was still starting.
        if (disposed) return created.destroy();
        stage = created;
        failures.current = 0;
        setProblem(null);
        applySize();
        observer = new ResizeObserver(applySize);
        observer.observe(root);
        watchDensity();
        raf = requestAnimationFrame(loop);
      },
      (error: unknown) => {
        if (disposed) return;
        console.warn("MOBA stage could not start", error);
        setProblem("The map cannot be drawn: WebGL is not available. Check that hardware acceleration is on.");
        if (++failures.current < RETRIES) retry = window.setTimeout(() => setAttempt((a) => a + 1), RETRY_MS);
      },
    );

    return () => {
      disposed = true;
      window.clearTimeout(retry);
      window.clearTimeout(rebuild);
      cancelAnimationFrame(raf);
      observer?.disconnect();
      density?.removeEventListener("change", onDensity);
      motion.removeEventListener("change", onMotion);
      stage?.destroy();
      ctx.clearRect(0, 0, hud.width, hud.height);
    };
  }, [attempt]);

  return (
    <div ref={rootRef} className="moba-stage-3d">
      {/* Above the WebGL canvas, which is appended to the same box later. */}
      <canvas
        ref={hudRef}
        className="moba-hud-canvas"
        style={{ zIndex: 1 }}
        role="img"
        aria-label={props.mode === "camera" ? "MOBA 16:9 action camera map" : "MOBA three-lane full map"}
      />
      {problem ? (
        <div role="alert" style={{ position: "absolute", inset: 0, zIndex: 1, display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
          {problem}
        </div>
      ) : null}
    </div>
  );
}
