import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { loadWatchAssets, type WatchAssets } from "@watch/lib/assets";
import type { PhoneCameraMode } from "@watch/lib/hud-layout-phone";
import { phoneArtScale } from "@watch/lib/hud-layout-phone";
import { parseJsonl } from "@watch/lib/parse-log";
import { ReplayEngine } from "@watch/lib/replay";
import type { Speed } from "@watch/lib/types";
import { TopHud } from "./TopHud";
import { PhoneArenaViewport } from "./PhoneArenaViewport";
import { publicUrl } from "@watch/lib/public-url";
const DEFAULT_SAMPLE_URL = publicUrl("/samples/seed-20261122.jsonl");

function phoneSampleUrl(): string {
  const q = new URLSearchParams(window.location.search);
  const sample = q.get("sample");
  if (!sample) return DEFAULT_SAMPLE_URL;
  // Allow bare wave1 keys or absolute sample paths.
  if (sample.startsWith("/")) return publicUrl(sample);
  return publicUrl(`/samples/wave1/${sample}.jsonl`);
}

function phoneStartTick(): number {
  const q = new URLSearchParams(window.location.search);
  const t = Number(q.get("tick") ?? "0");
  return Number.isFinite(t) && t > 0 ? Math.floor(t) : 0;
}

function usePinchSnap(onSnap: () => void) {
  const startDist = useRef<number | null>(null);
  return {
    onTouchStart(e: React.TouchEvent) {
      if (e.touches.length === 2) {
        const [a, b] = [e.touches[0]!, e.touches[1]!];
        startDist.current = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      }
    },
    onTouchMove(e: React.TouchEvent) {
      if (e.touches.length !== 2 || startDist.current == null) return;
      const [a, b] = [e.touches[0]!, e.touches[1]!];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const delta = d - startDist.current;
      if (Math.abs(delta) > 36) {
        startDist.current = null;
        onSnap();
      }
    },
    onTouchEnd() {
      startDist.current = null;
    },
  };
}

function MobileRail({
  side,
  state,
}: {
  side: "blue" | "red";
  state: import("@watch/lib/types").MatchViewState;
}) {
  const units = Object.values(state.units).filter((u) => u.team === side);
  const wide = false;
  return (
    <div className={`rail ${side === "blue" ? "b" : "r"}${wide ? " wide" : ""}`} style={side === "blue" ? { left: 47, top: 64, width: 64 } : { left: 733, top: 64, width: 64 }}>
      {units.map((u) => (
        <div className={`rc${u.alive ? "" : " dead"}`} key={u.id}>
          <img
            className="px"
            src={`/mobile/portraits/${u.champ.split("-")[0] ?? u.champ}-24.png`}
            alt=""
            width={24}
            height={24}
            onError={(e) => {
              e.currentTarget.style.visibility = "hidden";
            }}
          />
          <div className="v">
            <span className="lv">L{u.level}</span>
            <div className="hp">
              <i
                style={{
                  width: `${Math.round((u.hp / u.maxHp) * 100)}%`,
                  background: side === "blue" ? "var(--c-blue)" : "var(--c-red)",
                }}
              />
            </div>
          </div>
          <span className="ult" />
        </div>
      ))}
    </div>
  );
}

export function WatchPhoneShell() {
  const [assets, setAssets] = useState<WatchAssets | null>(null);
  const [phase, setPhase] = useState<"boot" | "loading" | "ready" | "error">("boot");
  const [engine, setEngine] = useState<ReplayEngine | null>(null);
  const [tick, setTick] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(2);
  const [camera, setCamera] = useState<PhoneCameraMode>("follow");
  const [controls, setControls] = useState(true);
  const hideRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accRef = useRef(0);
  const speedRef = useRef(2);
  const subTick = useCallback(() => (accRef.current * speedRef.current) / 100, []);

  const bumpControls = useCallback(() => {
    setControls(true);
    if (hideRef.current) clearTimeout(hideRef.current);
    hideRef.current = setTimeout(() => setControls(false), 3000);
  }, []);

  const pinch = usePinchSnap(() => {
    setCamera((c) => (c === "follow" ? "whole" : "follow"));
    bumpControls();
  });

  useEffect(() => {
    let cancelled = false;
    loadWatchAssets()
      .then((a) => {
        if (!cancelled) setAssets(a);
      })
      .catch(() => {
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!assets) return;
    setPhase("loading");
    const url = phoneSampleUrl();
    const start = phoneStartTick();
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`sample ${r.status}`);
        return r.text();
      })
      .then((text) => {
        const events = parseJsonl(text);
        const eng = new ReplayEngine(events);
        setEngine(eng);
        setTick(Math.min(start, eng.maxTick));
        setPhase("ready");
      })
      .catch(() => setPhase("error"));
  }, [assets]);

  const state = useMemo(
    () => (engine ? engine.stateAt(tick) : null),
    [engine, tick],
  );
  const nextState = useMemo(
    () => (engine && playing && tick < engine.maxTick ? engine.stateAt(tick + 1) : null),
    [engine, tick, playing],
  );

  useEffect(() => {
    speedRef.current = speed;
    if (!playing || !engine) {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      return;
    }
    const tickMs = 100 / speed;
    const step = (ts: number) => {
      if (lastTsRef.current == null) lastTsRef.current = ts;
      accRef.current += ts - lastTsRef.current;
      lastTsRef.current = ts;
      while (accRef.current >= tickMs) {
        accRef.current -= tickMs;
        setTick((t) => Math.min(engine.maxTick, t + 1));
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, engine, speed]);

  useEffect(() => {
    bumpControls();
    return () => {
      if (hideRef.current) clearTimeout(hideRef.current);
    };
  }, [bumpControls]);

  if (phase === "boot" || phase === "loading") {
    return (
      <div className="phone-watch-loading">
        <div className="spin" aria-hidden />
        <p className="dim">Loading watch</p>
      </div>
    );
  }

  if (phase === "error" || !assets || !state) {
    return (
      <div className="phone-watch-loading">
        <p className="bad">Lost feed</p>
        <button type="button" className="btn sec" onClick={() => window.location.reload()}>
          Reconnect
        </button>
      </div>
    );
  }

  return (
    <div
      className="phone-watch-stage"
      data-camera={camera}
      data-art-scale={phoneArtScale(camera)}
      data-controls={controls ? "visible" : "hidden"}
      onPointerDown={bumpControls}
      onTouchStart={(e) => {
        bumpControls();
        pinch.onTouchStart(e);
      }}
      onTouchMove={pinch.onTouchMove}
      onTouchEnd={pinch.onTouchEnd}
    >
      {assets && state ? (
        <PhoneArenaViewport
          assets={assets}
          state={state}
          mode={camera}
          playing={playing}
          next={nextState}
          subTick={playing ? subTick : undefined}
        />
      ) : null}
      <div className="phone-watch-hud" style={{ left: 173, top: 4, width: 499, height: 44 }}>
        <TopHud state={state} compact tags={{ blue: "JNR", red: "SBC" }} />
      </div>
      <a className="fab" style={{ left: 55, top: 4 }} href="?phone=1" aria-label="Exit Watch">
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </a>
      <div className="live" style={{ right: 55, top: 4, height: 44 }}>
        <i /> LIVE · {speed}×
      </div>
      <MobileRail side="blue" state={state} />
      <MobileRail side="red" state={state} />
      <MotionControls
        visible={controls}
        camera={camera}
        onCamera={setCamera}
        playing={playing}
        onPlay={() => setPlaying((p) => !p)}
        speed={speed}
        onSpeed={setSpeed}
        onSkip={() => {
          if (!engine) return;
          setPlaying(false);
          setTick(engine.maxTick);
        }}
      />
    </div>
  );
}

function MotionControls({
  visible,
  camera,
  onCamera,
  playing,
  onPlay,
  speed,
  onSpeed,
  onSkip,
}: {
  visible: boolean;
  camera: PhoneCameraMode;
  onCamera: (m: PhoneCameraMode) => void;
  playing: boolean;
  onPlay: () => void;
  speed: Speed;
  onSpeed: (s: Speed) => void;
  onSkip: () => void;
}) {
  const opacity = visible ? 1 : 0;
  const speeds: Speed[] = [1, 2, 4];
  return (
    <>
      <div className="ctl" style={{ right: 171, bottom: 81, opacity, pointerEvents: visible ? "auto" : "none" }}>
        <span
          className={camera === "follow" ? "on" : ""}
          onClick={() => onCamera("follow")}
          onKeyDown={() => {}}
          role="button"
          tabIndex={0}
        >
          Follow
        </span>
        <span
          className={camera === "whole" ? "on" : ""}
          onClick={() => onCamera("whole")}
          onKeyDown={() => {}}
          role="button"
          tabIndex={0}
        >
          Whole map
        </span>
      </div>
      <div className="ctl" style={{ right: 119, bottom: 81, opacity, pointerEvents: visible ? "auto" : "none" }}>
        <span aria-label="Skip to end" onClick={onSkip} role="button" tabIndex={0}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M5 5v14l9-7zM15 5h3v14h-3z" fill="currentColor" />
          </svg>
        </span>
      </div>
      <div className="ctl" style={{ right: 119, bottom: 29, opacity, pointerEvents: visible ? "auto" : "none" }}>
        <span aria-label={playing ? "Pause" : "Play"} onClick={onPlay} role="button" tabIndex={0}>
          {playing ? (
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M5 5v14l9-7z" fill="currentColor" />
            </svg>
          )}
        </span>
        {speeds.map((s) => (
          <span key={s} className={speed === s ? "on" : ""} onClick={() => onSpeed(s)} role="button" tabIndex={0}>
            {s}×
          </span>
        ))}
      </div>
    </>
  );
}