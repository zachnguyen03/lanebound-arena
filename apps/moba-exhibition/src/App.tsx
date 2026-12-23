import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import {
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
} from "@sim/moba/index";
import type {
  CoachCall,
  CoachCallKind,
  Lane,
  MobaConfig,
  MobaTeam,
} from "@sim/moba/index";
import { MobaStage, type FogMode, type MobaViewMode } from "./MobaStage";
import { cameraRigCueAt, cameraRigViewAt, HUD_INSETS } from "./cameraRig";
import { Minimap } from "./Minimap";
import { bannerAt, CONTROLS_HIDE_MS, controlsVisible, feedWindow, timelineMarks } from "./hudModel";
import { Controls, type PanelKind } from "./hud/Controls";
import { EventBanner, KillFeed } from "./hud/Events";
import { AnalysisDrawer, CoachPanel, NewMatchPanel } from "./hud/Panels";
import { Roster } from "./hud/Roster";
import { EndScreen, ErrorCard, LoadingScreen } from "./hud/Screens";
import { StatsTable } from "./hud/StatsTable";
import { StatusChips, TopBar } from "./hud/TopBar";
import { championMap, END_TAIL_S, feedItems, frameAt, stepClock, teamHud, titleCase } from "./model";
import { createSimClient, type SimClient } from "./sim/client";
import type { SimResult } from "./sim/protocol";

const DEFAULT_SEED = 20261221;
const DEFAULT_SKILL: Record<MobaTeam, number> = { blue: 60, red: 60 };
const teamPlayers = (v: number) =>
  Array.from({ length: 5 }, () => ({ aim: v, reflexes: v, execution: v, decision: v, positioning: v, teamwork: v }));
const skillOf = (config: MobaConfig): Record<MobaTeam, number> => ({
  blue: config.blue.players?.[0]?.aim ?? DEFAULT_SKILL.blue,
  red: config.red.players?.[0]?.aim ?? DEFAULT_SKILL.red,
});
const BASE_CONFIG = (seed: number, skill: Record<MobaTeam, number> = DEFAULT_SKILL): MobaConfig => ({
  seed,
  blue: { picks: [...DEFAULT_BLUE_PICKS], players: teamPlayers(skill.blue) },
  red: { picks: [...DEFAULT_RED_PICKS], players: teamPlayers(skill.red) },
  calls: [],
  ai_trace: true,
});
const START_CONFIG = BASE_CONFIG(DEFAULT_SEED);

type Tab = "feed" | "ai";

/** The overlay is designed at 1920 x 1080 and scaled as a whole with the stage. */
const fit = () => Math.min(window.innerWidth / HUD_INSETS.width, window.innerHeight / HUD_INSETS.height);

const STATS_KEY = "moba-stats";

/** Storage can be blocked; the table then starts shown and the choice is not kept. */
function storedStats(): boolean {
  try {
    return window.localStorage.getItem(STATS_KEY) !== "off";
  } catch {
    return true;
  }
}

export default function App(): ReactElement {
  const [config, setConfig] = useState<MobaConfig>(START_CONFIG);
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(2);
  const [callLane, setCallLane] = useState<Lane>("top");
  const [viewMode, setViewMode] = useState<MobaViewMode>("camera");
  const [fogMode, setFogMode] = useState<FogMode>("off");
  const [navDebug, setNavDebug] = useState(false);
  const [panel, setPanel] = useState<PanelKind | null>(null);
  const [tab, setTab] = useState<Tab>("feed");
  const [stats, setStats] = useState(storedStats);
  /** Furthest point of the match watched: the timeline marks go no further. */
  const [seen, setSeen] = useState(0);
  const [scale, setScale] = useState(fit);
  /** The mouse moved or the screen was touched within the last moments. */
  const [active, setActive] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  /** Whether the controls were up when the pointer came over the table: they stay so while it is there. */
  const [held, setHeld] = useState<boolean | null>(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const idleTimer = useRef(0);
  /** Redraws when a fog camera has arrived in `result.fogRigs`. */
  const [, setFogRigs] = useState(0);
  const simRef = useRef<SimClient | null>(null);
  /** Exact display-clock time (60 fps while playing); React HUD state is throttled to ~10 Hz. */
  const timeRef = useRef(0);
  /** End of the match on screen; a ref so a frame that runs before the re-render cannot overshoot it. */
  const endRef = useRef(0);
  const playRef = useRef<HTMLButtonElement | null>(null);

  /** `keepClock` is for coach calls: the same match, so playback carries on where it is. */
  const runSim = useCallback((nextConfig: MobaConfig, keepClock = false) => {
    setBusy(true);
    setError(null);
    const started = performance.now();
    simRef.current!.run(nextConfig, () => setFogRigs((n) => n + 1)).then(
      (next) => {
        endRef.current = next.state.t;
        setBusy(false);
        setResult(next);
        setConfig(nextConfig);
        if (!keepClock) {
          timeRef.current = 0;
          setPlayhead(0);
          setSeen(0);
          setPlaying(true);
        } else {
          // What follows the call is another match than the one watched further on.
          setSeen(Math.min(timeRef.current, next.state.t));
          if (timeRef.current >= next.state.t) {
            // The new match ends before this: play its ending.
            timeRef.current = next.state.t;
            setPlayhead(next.state.t);
            setPlaying(true);
          }
        }
        document.documentElement.dataset.mobaLastSimMs = String(Math.round(performance.now() - started));
      },
      (err: Error) => {
        // Superseded: the newer run owns the busy state.
        if (err.name === "AbortError") return;
        setBusy(false);
        setError({ message: err.message, retry: () => runSim(nextConfig, keepClock) });
      },
    );
  }, []);

  useEffect(() => {
    const sim = createSimClient();
    simRef.current = sim;
    runSim(START_CONFIG);
    return () => sim.dispose();
  }, [runSim]);

  const duration = result?.state.t ?? 0;
  const currentTime = Math.min(playhead, duration);
  if (currentTime > seen) setSeen(currentTime);

  // Display clock runs on rAF and updates the exact time ref every frame. React HUD
  // state is only committed at ~10 Hz, while the stage reads timeRef at 60 fps.
  // It runs on past the end (stepClock), where only the stage still moves.
  useEffect(() => {
    if (!playing || !result) return;
    let raf = 0;
    let last = performance.now();
    let lastHud = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - last) / 1000));
      last = now;
      const endT = endRef.current;
      timeRef.current = stepClock(timeRef.current, dt, speed, endT, busy);
      const over = timeRef.current >= endT + END_TAIL_S - 1e-9;
      if (now - lastHud >= 100 || over) {
        lastHud = now;
        setPlayhead(timeRef.current);
      }
      if (over) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, result, busy]);

  const toggleStats = useCallback(() => {
    setStats((on) => {
      try {
        window.localStorage.setItem(STATS_KEY, on ? "off" : "on");
      } catch {
        // Blocked storage only loses the choice on reload.
      }
      return !on;
    });
  }, []);

  /** The keyboard goes back to the button that opens the panel. */
  const closePanel = useCallback(() => {
    if (panelRef.current) document.querySelector<HTMLElement>(`[data-panel="${panelRef.current}"]`)?.focus();
    setPanel(null);
  }, []);

  // A table that goes away takes no pointer-leave with it.
  useEffect(() => setHeld(null), [stats, viewMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      onActivity();
      setHeld(null);
      if (e.key === "Escape") closePanel();
      const typing = e.target instanceof HTMLInputElement && e.target.type !== "range" && e.target.type !== "checkbox";
      if (e.key.toLowerCase() === "s" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !(e.target instanceof HTMLSelectElement)) toggleStats();
    };
    function onActivity() {
      setActive(true);
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => setActive(false), CONTROLS_HIDE_MS);
    }
    const onResize = () => setScale(fit());
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointermove", onActivity);
    window.addEventListener("pointerdown", onActivity);
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(idleTimer.current);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointermove", onActivity);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("resize", onResize);
    };
  }, [toggleStats, closePanel]);

  // Tick-accurate replay track shared by the stage and the 10 Hz HUD frame reads.
  const renderFrames = useMemo(
    () => (result ? (result.renderFrames.length > 0 ? result.renderFrames : result.frames) : []),
    [result],
  );
  const frame = useMemo(
    () => (result ? frameAt(renderFrames, playhead) : null),
    [result, renderFrames, playhead],
  );
  const champs = useMemo(() => championMap(frame), [frame]);

  // Directed camera, computed by the sim worker. Under fog it goes by what the team sees; that rig
  // arrives after the match, and until then the full map is shown.
  const teamRig = result && (fogMode === "off" ? result.cameraRig : result.fogRigs[fogMode]);
  const view: MobaViewMode = teamRig ? viewMode : "full";
  const cameraRig = teamRig ?? result?.cameraRig ?? null;
  const cameraCue = view === "camera" && cameraRig ? cameraRigCueAt(cameraRig, currentTime) : null;
  const cameraView = view === "camera" && cameraRig ? cameraRigViewAt(cameraRig, currentTime, stats) : null;

  const feed = useMemo(() => {
    if (!result || panel !== "analysis" || tab !== "feed") return [];
    return feedItems(result.events, champs, playhead).slice(-70).reverse();
  }, [result, panel, tab, champs, playhead]);

  const aiEvents = useMemo(() => {
    if (!result || panel !== "analysis" || tab !== "ai") return [];
    const tick = frame?.tick ?? 0;
    return result.aiTrace.filter((e) => e.tick <= tick).slice(-60).reverse();
  }, [result, panel, tab, frame?.tick]);

  const marks = useMemo(() => (result ? timelineMarks(result.events, seen) : []), [result, seen]);

  const seek = (value: number) => {
    // A jump to the end plays the tail, like playing there does.
    setPlaying(value >= duration - 1e-6);
    timeRef.current = value;
    setPlayhead(value);
  };

  const onRestart = () => {
    timeRef.current = 0;
    setPlayhead(0);
    setPlaying(true);
  };

  const onTogglePlay = () => {
    if (!result) return;
    if (playing) {
      setPlayhead(timeRef.current);
      setPlaying(false);
      return;
    }
    if (timeRef.current >= duration + END_TAIL_S - 1e-6) {
      timeRef.current = 0;
      setPlayhead(0);
    }
    setPlaying(true);
  };

  /** Another match closes the panel it was asked for in; the keyboard stays in the player. */
  const newMatch = (next: MobaConfig) => {
    setPanel(null);
    playRef.current?.focus();
    runSim(next);
  };

  const onRunSeed = (text: string, skill: Record<MobaTeam, number>) => {
    const parsed = Number.parseInt(text.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError({ message: "Seed must be a positive whole number." });
      return;
    }
    newMatch(BASE_CONFIG(parsed >>> 0, skill));
  };

  const onNewSeed = (skill: Record<MobaTeam, number>) => {
    const nextSeed = (Math.floor(Math.random() * 900_000_000) + 100_000_000) >>> 0;
    newMatch(BASE_CONFIG(nextSeed, skill));
  };

  const issueCall = (kind: CoachCallKind) => {
    const nowT = timeRef.current;
    if (!result || busy || nowT >= duration) return;
    const callT = Math.max(0, Math.min(duration, nowT + 0.1));
    const lane: Lane | undefined = kind === "push" || kind === "defend" || kind === "split" ? callLane : undefined;
    const newCall: CoachCall = { t: Number(callT.toFixed(2)), team: "blue", kind, ...(lane ? { lane } : {}) };
    const calls = [...(config.calls ?? []), newCall].sort((a, b) => a.t - b.t);
    runSim({ ...config, calls }, true);
  };

  const clearCalls = () => {
    if (!result || busy || (config.calls ?? []).length === 0) return;
    runSim({ ...config, calls: [] }, true);
  };

  const atEnd = !!result && playhead >= duration - 1e-9;
  // The end card waits for the tail, in which the nexus falls.
  const matchEnded = !!result && result.state.ended && playhead >= duration + END_TAIL_S - 1e-9;
  const wanted = controlsVisible({ playing, idleMs: active ? 0 : CONTROLS_HIDE_MS, hover, focus, panelOpen: panel !== null });
  // Raising the controls moves the table, which must not move under the pointer.
  const shown = held !== null && !focus && panel === null ? held : wanted;
  const champOf = (id: unknown) => champs.get(String(id))?.champ ?? null;
  // Three real seconds at any speed: what must not flicker is timed by it.
  const banner = result && !matchEnded ? bannerAt(result.events, playhead, 3 * speed, (id) => titleCase(champOf(id) ?? "Champion")) : null;
  const zoomed = view === "camera";

  const errorCard = error ? (
    <ErrorCard message={error.message} onRetry={error.retry} onDismiss={result ? () => setError(null) : undefined} />
  ) : null;

  return (
    <div
      className="moba-app"
      data-hud-time={currentTime.toFixed(2)}
      data-moba-view={view}
      data-moba-focus={cameraCue?.label ?? ""}
      data-moba-zoom={cameraView ? cameraView.zoom.toFixed(2) : ""}
    >
      <div
        className={`screen-16x9 ${view}`}
        style={{ "--scale": scale, "--top": `${HUD_INSETS.top}px`, "--table": `${HUD_INSETS.table}px` } as CSSProperties}
      >
        {!result || !frame ? (
          <div className="hud">{error ? errorCard : <LoadingScreen />}</div>
        ) : (
          <>
            <MobaStage
              frames={renderFrames}
              time={Math.min(playhead, duration + END_TAIL_S)}
              events={result.events}
              mode={view}
              fogMode={fogMode}
              navDebug={navDebug}
              table={stats}
              playing={playing}
              speed={speed}
              getTime={() => timeRef.current}
              cameraRig={cameraRig}
            />
            <div className={`hud ${view} ${shown ? "ui" : ""} ${panel ? `open-${panel}` : ""}`}>
              {/* First in the tab order, and the open panel after them. */}
              <div
                className="controls"
                onPointerEnter={() => setHover(true)}
                onPointerLeave={() => setHover(false)}
                onFocus={(e) => setFocus(e.target.matches(":focus-visible"))}
                onBlur={() => setFocus(false)}
              >
                <Controls
                  playRef={playRef}
                  playing={playing}
                  speed={speed}
                  time={playhead}
                  duration={duration}
                  marks={marks}
                  view={viewMode}
                  fog={fogMode}
                  stats={stats}
                  panel={panel}
                  onPlay={onTogglePlay}
                  onRestart={onRestart}
                  onSpeed={setSpeed}
                  onSeek={seek}
                  onView={setViewMode}
                  onFog={() => setFogMode((m) => (m === "off" ? "blue" : m === "blue" ? "red" : "off"))}
                  onStats={toggleStats}
                  onPanel={(p) => (panel === p ? closePanel() : setPanel(p))}
                />
              </div>
              {panel === "coach" ? (
                <CoachPanel
                  lane={callLane}
                  onLane={setCallLane}
                  onCall={issueCall}
                  onClear={clearCalls}
                  disabled={busy || atEnd}
                  canClear={!busy && (config.calls ?? []).length > 0}
                />
              ) : null}
              {panel === "match" ? (
                <NewMatchPanel seed={config.seed} skill={skillOf(config)} disabled={busy} onRun={onRunSeed} onNewSeed={onNewSeed} />
              ) : null}
              {panel === "analysis" ? (
                <AnalysisDrawer
                  tab={tab}
                  onTab={setTab}
                  onClose={closePanel}
                  feed={feed}
                  aiEvents={aiEvents}
                  champs={champs}
                  goals={frame.goals}
                  navDebug={navDebug}
                  onNavDebug={setNavDebug}
                  digest={result.digest}
                />
              ) : null}
              <TopBar frame={frame} time={currentTime} />
              <StatusChips frame={frame} events={result.events} time={currentTime} busy={busy} />
              <Roster team="blue" champions={frame.champions} />
              <Roster team="red" champions={frame.champions} />
              <EventBanner banner={banner} champ={champOf(banner?.unit)} />
              <KillFeed entries={feedWindow(result.events, playhead)} champOf={champOf} />
              {zoomed && stats ? <StatsTable champions={frame.champions} onEnter={() => setHeld(shown)} onLeave={() => setHeld(null)} /> : null}
              {zoomed ? <Minimap frame={frame} camera={cameraView} fog={fogMode} /> : null}
              {/* Not while a run is pending: its buttons stay reachable by keyboard and would start another. */}
              {matchEnded && !busy && panel !== "match" ? (
                <EndScreen
                  winner={result.state.winner}
                  kills={{ blue: teamHud(frame, "blue").kills, red: teamHud(frame, "red").kills }}
                  length={duration}
                  onAgain={() => {
                    // The card goes away; keep the keyboard in the player.
                    playRef.current?.focus();
                    onRestart();
                  }}
                  onNewMatch={() => setPanel("match")}
                />
              ) : null}
              {errorCard}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
