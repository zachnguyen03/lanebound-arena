import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  getNavGrid,
  ITEMS,
} from "@sim/moba/index";
import type {
  CoachCall,
  CoachCallKind,
  Lane,
  MobaAiTrace,
  MobaChampionFrame,
  MobaConfig,
  MobaTeam,
} from "@sim/moba/index";
import { MobaStage, type FogMode, type MobaViewMode } from "./MobaStage";
import { cameraRigCueAt, cameraRigViewAt } from "./cameraRig";
import { Minimap } from "./Minimap";
import { mobaArtUrl } from "./moba-assets";
import {
  goldLeadInfo,
  matchMetaFromEvents,
  objectiveCue,
  recentBroadcast,
  type BroadcastKind,
  type ObjectiveCue,
} from "./hudModel";
import {
  callLabel,
  championMap,
  END_TAIL_S,
  feedItems,
  formatClock,
  frameAt,
  jobLabel,
  stepClock,
  teamHud,
  titleCase,
} from "./model";
import { createSimClient, type SimClient } from "./sim/client";
import type { SimResult } from "./sim/protocol";

const DEFAULT_SEED = 20261221;
/** Team strength presets: one number for every attribute of all five players. */
const SKILL_PRESETS = [
  { label: "Rookie", value: 35 },
  { label: "Pro", value: 60 },
  { label: "Star", value: 85 },
] as const;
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
const SLOT_ORDER = ["top", "jungle", "mid", "adc", "support"] as const;
const START_CONFIG = BASE_CONFIG(DEFAULT_SEED);

type DrawerKind = "feed" | "ai" | null;

function phaseLabel(frame: ReturnType<typeof frameAt>): string {
  if (!frame) return "LANE PHASE";
  if (frame.suddenDeath) return "SUDDEN DEATH";
  if (frame.pressure) return "PRESSURE CLOCK";
  if (frame.goals.blue === "CLOSE" || frame.goals.red === "CLOSE") return "NEXUS WINDOW";
  if (frame.t < 300) return "OPENING";
  return "MID GAME";
}

function HudGlyph({ kind }: { kind: "camera" | BroadcastKind }): ReactElement {
  return (
    <svg
      className="hud-glyph"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "camera" ? (
        <>
          <rect x="1.5" y="4.5" width="9" height="7" rx="1.8" />
          <path d="M10.5 7.2l4-2v5.6l-4-2" />
        </>
      ) : null}
      {kind === "kill" ? (
        <>
          <path d="M3 3l10 10M13 3L3 13" />
          <path d="M2 14l1.6-1.6M14 14l-1.6-1.6" />
        </>
      ) : null}
      {kind === "tower" ? (
        <>
          <path d="M8 2l4 3v8H4V5l4-3z" />
          <path d="M6 13V9.5h4V13" />
        </>
      ) : null}
      {kind === "nexus" ? (
        <>
          <path d="M8 1.8l5.5 6.2L8 14.2 2.5 8 8 1.8z" />
          <path d="M8 6l2 2-2 2-2-2 2-2z" />
        </>
      ) : null}
      {kind === "expose" ? (
        <>
          <path d="M8 2l6 11H2L8 2z" />
          <path d="M8 6.4v3M8 11.6v.2" />
        </>
      ) : null}
      {kind === "pressure" ? (
        <>
          <circle cx="8" cy="8" r="5.6" />
          <path d="M8 4.8V8l2.2 1.5" />
        </>
      ) : null}
      {kind === "sudden" ? <path d="M9 1.6L4 8.6h3.4L6.8 14.4l5.2-7.2H8.4L9 1.6z" /> : null}
      {kind === "call" ? <path d="M3.5 14V2.5h9l-2.2 3 2.2 3h-9" /> : null}
      {kind === "end" ? (
        <>
          <rect x="2.8" y="2.8" width="10.4" height="10.4" rx="2" />
          <path d="M5.4 8.2l1.8 1.8 3.5-3.8" />
        </>
      ) : null}
      {kind === "objective" ? (
        <>
          <circle cx="8" cy="8" r="5.6" />
          <circle cx="8" cy="8" r="1.6" />
        </>
      ) : null}
    </svg>
  );
}

function CompactNexus({ team, hp, maxHp, alive, exposed }: { team: MobaTeam; hp: number; maxHp: number; alive: boolean; exposed: boolean }): ReactElement {
  const pct = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  return (
    <div className="nexus-compact">
      <div className="nexus-compact-label">
        <span>NEXUS</span>
        <span className={exposed ? "exp-exposed" : "exp-safe"}>{!alive ? "Destroyed" : exposed ? "Exposed" : "Shielded"}</span>
      </div>
      <div className="nexus-track">
        <div className={`nexus-fill ${team} ${exposed ? "exposed" : ""}`} style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

function ScoreSide({ team, hud }: { team: MobaTeam; hud: ReturnType<typeof teamHud> }): ReactElement {
  const n = hud.nexus;
  return (
    <div className={`score-side ${team}`}>
      <div className="score-side-head">
        <span className={`team-dot ${team}`} />
        <span className="score-team-name">{team === "blue" ? "BLUE" : "RED"}</span>
        <span className="goal-pill" title="Current AI team goal">{hud.goal}</span>
      </div>
      <div className="score-side-body">
        <span className="big-kills">{hud.kills}</span>
        <span className="kills-label">KILLS</span>
        <span className="score-meta">
          {(hud.gold / 1000).toFixed(1)}k G · {hud.towers} T · {hud.alive}/5
        </span>
      </div>
      {n ? <CompactNexus team={team} hp={n.hp} maxHp={n.maxHp} alive={n.alive} exposed={n.exposed} /> : null}
    </div>
  );
}

function TopScoreboard({
  blueHud,
  redHud,
  frame,
  time,
  duration,
  objective,
}: {
  blueHud: ReturnType<typeof teamHud>;
  redHud: ReturnType<typeof teamHud>;
  frame: ReturnType<typeof frameAt>;
  time: number;
  duration: number;
  objective: ObjectiveCue;
}): ReactElement {
  const lead = goldLeadInfo(blueHud.gold, redHud.gold);
  const bluePct = lead.blueShare * 100;
  return (
    <div className="score-cluster" aria-label="Match scoreboard">
      <ScoreSide team="blue" hud={blueHud} />
      <div className="clock-well">
        <span className="phase-chip">{phaseLabel(frame)}</span>
        <div className="clock-line">
          <span className="clock-main">{formatClock(time)}</span>
          <span className="clock-total">/ {formatClock(duration)}</span>
        </div>
      </div>
      <ScoreSide team="red" hud={redHud} />
      <div className="match-strip">
        {frame?.objectiveProgress ? (
          <div className="aspect-strip" aria-label="Tide aspects and objective banners">
            <span className="aspect-group blue" title={`Blue aspects ${frame.objectiveProgress.blue.aspects}/4${frame.objectiveProgress.blue.tidecall ? " · Tidecall" : ""}`}>
              {[0, 1, 2, 3].map((i) => (
                <i
                  key={i}
                  className={`aspect-pip ${i < frame.objectiveProgress!.blue.aspects ? "on" : ""} ${frame.objectiveProgress!.blue.tidecall && i === 3 ? "cap" : ""}`}
                />
              ))}
            </span>
            <span
              className={`aspect-center ${frame.objectiveProgress.blue.maelstromUntil > time || frame.objectiveProgress.red.maelstromUntil > time ? "maelstrom" : frame.objectiveProgress.blue.bannerUntil > time || frame.objectiveProgress.red.bannerUntil > time ? "banner" : ""}`}
            >
              {frame.objectiveProgress.blue.maelstromUntil > time || frame.objectiveProgress.red.maelstromUntil > time || frame.objectiveProgress.blue.tidecall || frame.objectiveProgress.red.tidecall ? (
                <img className="aspect-emblem" src={mobaArtUrl("hud/icon-buff-dragon.png")} alt="" />
              ) : frame.objectiveProgress.blue.bannerUntil > time || frame.objectiveProgress.red.bannerUntil > time ? (
                <img className="aspect-emblem" src={mobaArtUrl("hud/icon-buff-baron.png")} alt="" />
              ) : null}
              {frame.objectiveProgress.blue.maelstromUntil > time
                ? `BLUE MAELSTROM ${formatClock(frame.objectiveProgress.blue.maelstromUntil - time)}`
                : frame.objectiveProgress.red.maelstromUntil > time
                  ? `RED MAELSTROM ${formatClock(frame.objectiveProgress.red.maelstromUntil - time)}`
                  : frame.objectiveProgress.blue.bannerUntil > time
                    ? `BLUE BANNER ${formatClock(frame.objectiveProgress.blue.bannerUntil - time)} · ${frame.objectiveProgress.blue.bannerWaves}W`
                    : frame.objectiveProgress.red.bannerUntil > time
                      ? `RED BANNER ${formatClock(frame.objectiveProgress.red.bannerUntil - time)} · ${frame.objectiveProgress.red.bannerWaves}W`
                      : frame.objectiveProgress.blue.tidecall || frame.objectiveProgress.red.tidecall
                        ? `TIDECALL · ${frame.objectiveProgress.blue.tidecall ? "BLUE" : "RED"}`
                        : "TIDE ASPECTS"}
            </span>
            <span className="aspect-group red" title={`Red aspects ${frame.objectiveProgress.red.aspects}/4${frame.objectiveProgress.red.tidecall ? " · Tidecall" : ""}`}>
              {[0, 1, 2, 3].map((i) => (
                <i
                  key={i}
                  className={`aspect-pip ${i < frame.objectiveProgress!.red.aspects ? "on" : ""} ${frame.objectiveProgress!.red.tidecall && i === 3 ? "cap" : ""}`}
                />
              ))}
            </span>
          </div>
        ) : null}
        <div className="match-strip-row">
          <span className={`strip-lead ${lead.tone}`} title="Gold earned lead">
            {lead.label}
          </span>
          <span className={`strip-objective ${objective.tone}`} title="Next map objective">
            {objective.label}
          </span>
        </div>
        <div
          className="lead-bar"
          title={`Gold share · Blue ${Math.round(bluePct)}% / Red ${Math.round(100 - bluePct)}%`}
        >
          <span className="lead-fill blue" style={{ width: `${bluePct}%` }} />
          <span className="lead-fill red" style={{ width: `${100 - bluePct}%` }} />
          <span className="lead-notch" />
        </div>
      </div>
    </div>
  );
}

function RailCard({ c }: { c: MobaChampionFrame }): ReactElement {
  const hpPct = c.maxHp > 0 ? Math.max(0, Math.min(100, (c.hp / c.maxHp) * 100)) : 0;
  const low = c.alive && hpPct <= 30;
  const recalling = c.alive && c.recall;
  const jobClass = recalling ? "recall" : c.job;
  const itemPips = c.items.slice(0, 5).map((id, idx) => {
    const name = ITEMS[id]?.name ?? id;
    const initials = name
      .split(" ")
      .map((w) => w[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase();
    return (
      <span key={`${id}-${idx}`} className="rail-item-pip" title={name}>
        {initials}
      </span>
    );
  });
  return (
    <div className={`rail-card ${c.team} ${c.alive ? "" : "dead"} ${low ? "low" : ""} ${recalling ? "recalling" : ""}`}>
      <div className={`rail-portrait ${c.team}`}>
        <img src={`/champions/${c.champ}/portrait.png`} alt="" loading="lazy" />
        <span className="rail-level">L{c.level}</span>
      </div>
      <div className="rail-main">
        <div className="rail-topline">
          <span className="rail-name">{titleCase(c.champ)}</span>
          <span className="rail-slot">{c.slot}</span>
          <span className={`rail-job job-${jobClass}`}>
            {c.alive ? (recalling ? "Recalling" : jobLabel(c.job, c.jobLane)) : `Respawn ${Math.ceil(c.respawnIn)}s`}
          </span>
        </div>
        <div className="rail-hp">
          <div className={`rail-hp-track ${low ? "low" : ""} ${recalling ? "recalling" : ""}`}>
            <div className={`rail-hp-fill ${c.team}`} style={{ width: `${hpPct}%` }} />
            <span className={`rail-hp-text ${c.alive ? "" : "dead"}`}>
              {c.alive ? `${Math.round(c.hp)} / ${Math.round(c.maxHp)}` : "DEAD"}
            </span>
          </div>
          {low ? <span className="rail-low-tag">LOW</span> : null}
        </div>
        <div className="rail-stats">
          <span>
            <b>{c.kills}/{c.deaths}/{c.assists}</b>
          </span>
          <span>
            <b>{c.cs}</b> CS
          </span>
          <span>
            <b>{Math.round(c.gold)}</b> G
          </span>
          {(c.buffs ?? [])
            .filter((b) => b.kind === "sentinel_haste" || b.kind === "ember_fervor")
            .map((b) => (
              <span
                key={b.kind}
                className={`rail-buff-pip ${b.kind === "ember_fervor" ? "ember" : ""}`}
                title={`${b.name} · ${Math.ceil(b.expiresIn)}s remaining`}
              >
                {b.kind === "sentinel_haste" ? "SH" : "EF"}
              </span>
            ))}
        </div>
        <div className="rail-foot">
          <span className="rail-intent" title={c.alive ? c.intent : "Waiting to respawn"}>
            {c.alive ? c.intent : "Respawn timer"}
          </span>
          <span className="rail-items" title={c.items.map((id) => ITEMS[id]?.name ?? id).join(", ") || "No items"}>
            {itemPips.length > 0 ? itemPips : <span className="rail-no-item">—</span>}
          </span>
        </div>
      </div>
    </div>
  );
}

function TeamRail({ team, frame, hud }: { team: MobaTeam; frame: ReturnType<typeof frameAt>; hud: ReturnType<typeof teamHud> | null }): ReactElement {
  const champs = frame
    ? frame.champions
        .filter((c) => c.team === team)
        .slice()
        .sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot))
    : [];
  const teamBuffMap = new Map<string, { kind: string; name: string; expiresIn: number }>();
  for (const c of champs) {
    for (const b of c.buffs ?? []) {
      if (b.kind === "tide_serpent" || b.kind === "abyssal_command") teamBuffMap.set(b.kind, b);
    }
  }
  const teamBuffs = [...teamBuffMap.values()];
  return (
    <aside className={`team-rail ${team}`} aria-label={`${team} team roster`}>
      <div className="rail-head">
        <span className={`team-dot ${team}`} />
        <b>{team === "blue" ? "BLUE" : "RED"}</b>
        <span className="rail-goal">{hud?.goal ?? "LANE"}</span>
        <span className="rail-alive">{hud ? `${hud.alive}/5 alive` : ""}</span>
      </div>
      {teamBuffs.length > 0 ? (
        <div className="rail-team-buffs" aria-label={`${team} objective buffs`}>
          {teamBuffs.map((b) => (
            <span
              key={b.kind}
              className={`rail-team-buff ${b.kind === "abyssal_command" ? "abyssal" : ""}`}
              title={`${b.name} · ${Math.ceil(b.expiresIn)}s remaining`}
            >
              <img
                className="team-buff-emblem"
                src={mobaArtUrl(b.kind === "abyssal_command" ? "hud/emblem-baron.png" : "hud/emblem-dragon.png")}
                alt=""
              />
              {b.name.toUpperCase()} · {Math.ceil(b.expiresIn)}s
            </span>
          ))}
        </div>
      ) : null}
      <div className="rail-cards">
        {champs.map((c) => (
          <RailCard key={c.id} c={c} />
        ))}
      </div>
    </aside>
  );
}

function traceLine(ev: MobaAiTrace, champs: Map<string, MobaChampionFrame>): string {
  const actor = ev.actor ? champs.get(ev.actor)?.champ ?? ev.actor.replace(/^.*:/, "") : "";
  if (ev.type === "assignment") return `${actor} → ${ev.chosen ?? ""}`;
  if (ev.type === "goal") return `Team goal → ${ev.chosen ?? ""}`;
  if (ev.type === "call") return `Call → ${ev.chosen ?? ""}`;
  if (ev.type === "retreat") return `${actor} → retreat`;
  if (ev.type === "recall") return `${actor} → recall`;
  return `${ev.chosen ?? ev.type}`;
}

function FeedList({ feed }: { feed: ReturnType<typeof feedItems> }): ReactElement {
  if (feed.length === 0) return <div className="empty-panel">Match just started.</div>;
  return (
    <div className="feed-list">
      {feed.map((item) => (
        <div key={item.seq} className={`feed-item tone-${item.tone}`}>
          <span className="feed-time">{formatClock(item.t)}</span>
          <span className={`feed-kind k-${item.kind}`}>{item.kind}</span>
          <span className="feed-text">{item.text}</span>
        </div>
      ))}
    </div>
  );
}

function AiPanel({
  frame,
  aiEvents,
  champs,
}: {
  frame: ReturnType<typeof frameAt>;
  aiEvents: MobaAiTrace[];
  champs: Map<string, MobaChampionFrame>;
}): ReactElement {
  return (
    <div className="ai-panel">
      <div className="ai-intro">
        <b>Layered macro AI</b>
        <p>
          Team goal → constrained job assignment → guarded job execution → target/cast micro. Each switch below is a
          deterministic decision from the traced seed.
        </p>
      </div>
      <div className="ai-current">
        <div className="ai-current-row">
          <span className="team-dot blue" /> Blue goal <b>{frame?.goals.blue ?? "…"}</b>
          <span className="ai-rule">1 Hz strategy · 1 Hz assignment · 10 Hz micro</span>
        </div>
        <div className="ai-current-row">
          <span className="team-dot red" /> Red goal <b>{frame?.goals.red ?? "…"}</b>
        </div>
      </div>
      {aiEvents.length === 0 ? <div className="empty-panel">No traced decisions yet.</div> : null}
      {aiEvents.map((ev, i) => (
        <div key={`${ev.tick}-${ev.team}-${i}`} className={`ai-row type-${ev.type} team-${ev.team}`}>
          <span className="ai-time">{formatClock(ev.t)}</span>
          <span className={`ai-type-tag t-${ev.type}`}>{ev.type}</span>
          <span className={`ai-team-tag ${ev.team}`}>{ev.team === "blue" ? "BLUE" : "RED"}</span>
          <span className="ai-main">
            <b>{traceLine(ev, champs)}</b>
            <small>{ev.reason}</small>
            {ev.scores && ev.scores.length > 0 ? (
              <span className="ai-scores">
                {ev.scores.map((s) => (
                  <span key={s.id}>
                    {s.id} <em>{s.score.toFixed(2)}</em>
                  </span>
                ))}
              </span>
            ) : null}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function App(): ReactElement {
  const [seedText, setSeedText] = useState(String(DEFAULT_SEED));
  const [config, setConfig] = useState<MobaConfig>(START_CONFIG);
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(2);
  const [callLane, setCallLane] = useState<Lane>("top");
  const [viewMode, setViewMode] = useState<MobaViewMode>("full");
  const [fogMode, setFogMode] = useState<FogMode>("off");
  const [navDebug, setNavDebug] = useState(false);
  const [drawer, setDrawer] = useState<DrawerKind>(null);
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
        setSeedText(String(nextConfig.seed));
        if (!keepClock) {
          timeRef.current = 0;
          setPlayhead(0);
          setPlaying(true);
        } else if (timeRef.current >= next.state.t) {
          // The new match ends before this: play its ending.
          timeRef.current = next.state.t;
          setPlayhead(next.state.t);
          setPlaying(true);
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

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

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
  const cameraView = view === "camera" && cameraRig ? cameraRigViewAt(cameraRig, currentTime) : null;
  const matchMeta = useMemo(() => (result ? matchMetaFromEvents(result.events) : null), [result]);
  const nextObjective: ObjectiveCue =
    frame && matchMeta ? objectiveCue(frame, matchMeta, currentTime) : { label: "NEXT · PRESSURE CLOCK", tone: "neutral" };
  const broadcast = useMemo(
    () => (result ? recentBroadcast(result.events, frame, currentTime) : { spotlight: null, ticker: [] }),
    [result, frame, currentTime],
  );

  const feed = useMemo(() => {
    if (!result || drawer !== "feed") return [];
    return feedItems(result.events, champs, playhead).slice(-70).reverse();
  }, [result, drawer, champs, playhead]);

  const aiEvents = useMemo(() => {
    if (!result || drawer !== "ai") return [];
    const tick = frame?.tick ?? 0;
    return result.aiTrace.filter((e) => e.tick <= tick).slice(-60).reverse();
  }, [result, drawer, frame?.tick]);

  const blueHud = frame ? teamHud(frame, "blue") : null;
  const redHud = frame ? teamHud(frame, "red") : null;

  const onRunSeed = () => {
    const parsed = Number.parseInt(seedText.trim(), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError({ message: "Seed must be a positive whole number." });
      return;
    }
    const next = BASE_CONFIG(parsed >>> 0, skillOf(config));
    runSim(next);
  };

  const onNewSeed = () => {
    const nextSeed = (Math.floor(Math.random() * 900_000_000) + 100_000_000) >>> 0;
    runSim(BASE_CONFIG(nextSeed, skillOf(config)));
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

  const issueCall = (kind: CoachCallKind) => {
    const nowT = timeRef.current;
    if (!result || busy || nowT >= duration) return;
    const callT = Math.max(0, Math.min(duration, nowT + 0.1));
    const lane: Lane | undefined = kind === "push" || kind === "defend" || kind === "split" ? callLane : undefined;
    const newCall: CoachCall = { t: Number(callT.toFixed(2)), team: "blue", kind, ...(lane ? { lane } : {}) };
    const calls = [...(config.calls ?? []), newCall].sort((a, b) => a.t - b.t);
    const next: MobaConfig = { ...config, calls };
    runSim(next, true);
  };

  const clearCalls = () => {
    if (!result || busy || (config.calls ?? []).length === 0) return;
    const next: MobaConfig = { ...config, calls: [] };
    runSim(next, true);
  };

  const atEnd = !!result && playhead >= duration - 1e-9;
  // The banner waits for the tail, in which the nexus falls.
  const matchEnded = !!result && result.state.ended && playhead >= duration + END_TAIL_S - 1e-9;
  const callButtons: Array<{ kind: CoachCallKind; label: string; disabled?: boolean }> = [
    { kind: "group", label: "Group" },
    { kind: "push", label: `Push ${titleCase(callLane)}` },
    { kind: "defend", label: `Defend ${titleCase(callLane)}` },
    { kind: "split", label: `Split ${titleCase(callLane)}`, disabled: callLane === "mid" },
    { kind: "retreat", label: "Reset" },
  ];

  return (
    <div
      className="moba-app"
      data-hud-time={currentTime.toFixed(2)}
      data-moba-view={view}
      data-moba-focus={cameraCue?.label ?? ""}
      data-moba-zoom={cameraView ? cameraView.zoom.toFixed(2) : ""}
    >
      {error ? (
        <div className="error-banner" role="alert">
          <b>Simulation error:</b> {error.message}
          {error.retry ? (
            <button className="btn" onClick={error.retry}>
              Try again
            </button>
          ) : null}
          {result ? (
            <button className="btn ghost" onClick={() => setError(null)}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}

      {!result ? (
        error ? null : (
          <div className="loading-screen">
            <div className="spinner" />
            <div>
              <b>Running exhibition match…</b>
              <p>Initialising three lanes, minion waves, towers, economy and the layered macro AI.</p>
            </div>
          </div>
        )
      ) : (
        <>
          <header className="broadcast-top">
            <div className="brand-compact">
              <div className="brand-mark" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <div className="brand-text">
                <div className="brand-title">
                  LANEBOUND <span className="brand-divider">/</span> <b>MOBA EXHIBITION</b>
                </div>
                <div className="brand-sub">
                  deterministic sim <span>{result.digest.slice(0, 8)}</span> · mirror lineup
                </div>
              </div>
            </div>

            {blueHud && redHud ? (
              <TopScoreboard
                blueHud={blueHud}
                redHud={redHud}
                frame={frame}
                time={currentTime}
                duration={duration}
                objective={nextObjective}
              />
            ) : null}

            <div className="top-actions">
              <div className="view-toggle" role="group" aria-label="Map view mode">
                <button
                  className={`view-btn ${viewMode === "full" ? "active" : ""}`}
                  aria-pressed={viewMode === "full"}
                  onClick={() => setViewMode("full")}
                  title="Full three-lane map"
                >
                  Full map
                </button>
                <button
                  className={`view-btn ${viewMode === "camera" ? "active" : ""}`}
                  aria-pressed={viewMode === "camera"}
                  onClick={() => setViewMode("camera")}
                  title="16:9 directed action camera · adaptive zoom, kills/objectives, smooth pans and cuts"
                >
                  16:9 · Auto
                </button>
              </div>
              <button
                className={`btn top-btn ${fogMode !== "off" ? "active" : "ghost"}`}
                onClick={() => setFogMode((m) => (m === "off" ? "blue" : m === "blue" ? "red" : "off"))}
                title="Fog of war perspective: OFF (spectator) → BLUE → RED"
              >
                {fogMode === "off" ? "Fog" : fogMode === "blue" ? "Fog · Blue" : "Fog · Red"}
              </button>
              <button
                className={`btn top-btn ${navDebug ? "active" : "ghost"}`}
                onClick={() => setNavDebug((v) => !v)}
                title="Show walkable nav grid, lane corridors, river and structure footprints"
              >
                Nav
              </button>
              <button className={`btn top-btn ${drawer === "feed" ? "active" : "ghost"}`} onClick={() => setDrawer(drawer === "feed" ? null : "feed")}>
                Feed
              </button>
              <button className={`btn top-btn ${drawer === "ai" ? "active" : "ghost"}`} onClick={() => setDrawer(drawer === "ai" ? null : "ai")}>
                AI
              </button>
            </div>
          </header>

          <main className="broadcast-main">
            <TeamRail team="blue" frame={frame} hud={blueHud} />

            <section className="stage-column">
              <div className={`canvas-shell ${view}`}>
                <MobaStage
                  frames={renderFrames}
                  time={Math.min(playhead, duration + END_TAIL_S)}
                  events={result.events}
                  mode={view}
                  fogMode={fogMode}
                  navDebug={navDebug}
                  playing={playing}
                  speed={speed}
                  getTime={() => timeRef.current}
                  cameraRig={cameraRig}
                />
                <div className="stage-overlays">
                  <div className="stage-spotlight">
                    {broadcast.spotlight ? (
                      <div
                        key={broadcast.spotlight.seq}
                        className={`spotlight tone-${broadcast.spotlight.tone} kind-${broadcast.spotlight.kind}`}
                        role="status"
                      >
                        <span className="spotlight-icon">
                          <HudGlyph kind={broadcast.spotlight.kind} />
                        </span>
                        <span className="spotlight-copy">
                          <b>{broadcast.spotlight.headline}</b>
                          <span>{broadcast.spotlight.detail}</span>
                        </span>
                        <span className="spotlight-time">{formatClock(broadcast.spotlight.t)}</span>
                      </div>
                    ) : null}
                  </div>
                  <div className="stage-corner top-left">
                    {/* Always mounted: a screen reader announces changes to a live region, not its arrival. */}
                    <div className="stage-busy" role="status">
                      {busy ? "Re-simulating…" : ""}
                    </div>
                    <div className={`camera-chip ${view === "camera" ? "auto" : "fullmap"}`}>
                      <span className={`camera-live-dot ${playing ? "on" : ""}`} />
                      <HudGlyph kind="camera" />
                      {view === "camera" && cameraCue ? (
                        <>
                          <b>AUTO</b>
                          <span className="camera-cue-text">{cameraCue.label}</span>
                          <span className="camera-zoom">{cameraView ? cameraView.zoom.toFixed(1) : cameraCue.zoom.toFixed(1)}×</span>
                        </>
                      ) : (
                        <>
                          <b>FULL MAP</b>
                          <span className="camera-cue-text">3-lane overview</span>
                        </>
                      )}
                    </div>
                    <div className="call-chips">
                      {frame?.activeCalls.map((c) => {
                        const pct = Math.max(4, Math.min(100, (c.expiresIn / 24) * 100));
                        return (
                          <span
                            key={`${c.team}-${c.kind}-${c.lane ?? "all"}`}
                            className={`call-chip ${c.team}`}
                            title={`${c.team === "blue" ? "Coach call" : "Red AI call"} · ${callLabel(c.kind, c.lane)} · expires in ${Math.ceil(c.expiresIn)}s`}
                          >
                            <span className="call-chip-main">
                              {c.team === "blue" ? "COACH" : "RED AI"} · {callLabel(c.kind, c.lane)}
                            </span>
                            <span className="call-chip-time">{Math.ceil(c.expiresIn)}s</span>
                            <span className="call-chip-progress">
                              <i style={{ width: `${pct}%` }} />
                            </span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  <div className="stage-corner top-right">
                    {navDebug ? <div className="nav-debug-chip">NAV DEBUG · cell {getNavGrid().cell} u · {getNavGrid().cols}×{getNavGrid().rows}</div> : null}
                    {view === "camera" ? <Minimap frame={frame} camera={cameraView} fog={fogMode} /> : null}
                  </div>
                  <div className="stage-corner bottom-left">
                    {frame?.pressure ? <div className="pressure-chip">PRESSURE CLOCK</div> : null}
                    <div className="legend">
                      <span><i className="leg-champ" /> champion</span>
                      <span><i className="leg-tower" /> tower</span>
                      <span><i className="leg-minion" /> minions</span>
                      <span><i className="leg-nexus" /> nexus</span>
                      <span><i className="leg-objective" /> objective</span>
                      <span><i className="leg-camp" /> camp</span>
                      <span><i className="leg-ward" /> ward</span>
                    </div>
                  </div>
                  <div className="stage-corner bottom-right">
                    {broadcast.ticker.length > 0 ? (
                      <div className="event-ticker" aria-label="Recent match events">
                        {broadcast.ticker.map((item, idx) => (
                          <div
                            key={item.seq}
                            className={`ticker-row tone-${item.tone} kind-${item.kind} ${idx === 0 ? "latest" : ""}`}
                          >
                            <span className="ticker-time">{formatClock(item.t)}</span>
                            <span className="ticker-icon">
                              <HudGlyph kind={item.kind} />
                            </span>
                            <span className="ticker-head">{item.headline}</span>
                            <span className="ticker-detail" title={item.detail}>
                              {item.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
                {/* Not while a run is pending: its buttons stay reachable by keyboard and would start another. */}
                {matchEnded && !busy ? (
                  <div className="end-banner">
                    <div className="end-kicker">{result.state.endReason?.replaceAll("_", " ")}</div>
                    <div className={`end-title ${result.state.winner === "red" ? "red" : "blue"}`}>
                      {result.state.winner === "blue" ? "BLUE VICTORY" : result.state.winner === "red" ? "RED VICTORY" : "DRAW"}
                    </div>
                    <div className="end-sub">
                      {formatClock(duration)} · {result.state.champions.reduce((n, c) => n + c.kills, 0)} kills · digest {result.digest.slice(0, 10)}
                    </div>
                    <div className="end-actions">
                      <button
                        className="btn"
                        onClick={() => {
                          // The banner goes away; keep the keyboard in the player.
                          playRef.current?.focus();
                          onRestart();
                        }}
                      >
                        Watch again
                      </button>
                      <button
                        className="btn ghost"
                        onClick={() => {
                          // The banner and this button go away with the new run.
                          playRef.current?.focus();
                          onNewSeed();
                        }}
                      >
                        New seed
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>

            <TeamRail team="red" frame={frame} hud={redHud} />
          </main>

          <footer className="control-dock">
            <div className="transport-row">
              <button ref={playRef} className="btn icon-btn" onClick={onTogglePlay} aria-label={playing ? "Pause" : "Play"}>
                {playing ? "❚❚" : "▶"}
              </button>
              <button className="btn ghost" onClick={onRestart}>
                ↺ Restart
              </button>
              <div className="speed-group" role="group" aria-label="Playback speed">
                {[1, 2, 4, 8].map((s) => (
                  <button key={s} className={`btn mini ${speed === s ? "active" : "ghost"}`} onClick={() => setSpeed(s)}>
                    {s}×
                  </button>
                ))}
              </div>
              <input
                className="timeline"
                type="range"
                min={0}
                max={Math.max(0.1, duration)}
                step={0.05}
                value={Math.min(playhead, duration)}
                onChange={(e) => {
                  const value = Number(e.target.value);
                  // A jump to the end plays the tail, like playing there does.
                  setPlaying(value >= duration - 1e-6);
                  timeRef.current = value;
                  setPlayhead(value);
                }}
                aria-label="Match time"
              />
              <span className="time-readout">
                {formatClock(currentTime)} <span>/ {formatClock(duration)}</span>
              </span>
              <div className="seed-box">
                <label htmlFor="seed-input">Seed</label>
                <input
                  id="seed-input"
                  value={seedText}
                  onChange={(e) => setSeedText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onRunSeed();
                  }}
                  inputMode="numeric"
                  disabled={busy}
                />
                <button className="btn ghost" onClick={onRunSeed} disabled={busy}>
                  Run
                </button>
                <button className="btn" onClick={onNewSeed} disabled={busy}>
                  New seed
                </button>
              </div>
              {(["blue", "red"] as const).map((team) => (
                <label key={team} className="lane-select">
                  {team === "blue" ? "Blue skill" : "Red skill"}
                  <select
                    value={skillOf(config)[team]}
                    // Another strength is another match: the same seed from the start.
                    onChange={(e) => runSim(BASE_CONFIG(config.seed, { ...skillOf(config), [team]: Number(e.target.value) }))}
                    disabled={busy}
                  >
                    {SKILL_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="call-row">
              <div className="call-label">
                <b>Live coach calls</b>
                <span>blue team · advisory 24s · re-simulates this seed</span>
              </div>
              <label className="lane-select">
                Lane
                <select value={callLane} onChange={(e) => setCallLane(e.target.value as Lane)} disabled={busy}>
                  <option value="top">Top</option>
                  <option value="mid">Mid</option>
                  <option value="bot">Bot</option>
                </select>
              </label>
              {callButtons.map((b) => (
                <button
                  key={b.kind}
                  className="btn call-btn"
                  onClick={() => issueCall(b.kind)}
                  disabled={busy || atEnd || b.disabled}
                  title={b.kind === "group" || b.kind === "retreat" ? undefined : `Uses selected lane: ${callLane}`}
                >
                  {b.label}
                </button>
              ))}
              {(config.calls ?? []).length > 0 ? (
                <button className="btn ghost clear-calls" onClick={clearCalls} disabled={busy}>
                  Clear calls
                </button>
              ) : null}
            </div>
          </footer>

          {drawer ? (
            <aside className={`analysis-drawer ${drawer}`} aria-label="Match analysis">
              <div className="drawer-head">
                <div className="drawer-tabs">
                  <button className={`drawer-tab ${drawer === "feed" ? "active" : ""}`} onClick={() => setDrawer("feed")}>
                    Match feed
                  </button>
                  <button className={`drawer-tab ${drawer === "ai" ? "active" : ""}`} onClick={() => setDrawer("ai")}>
                    AI decisions
                  </button>
                </div>
                <button className="drawer-close" onClick={() => setDrawer(null)} aria-label="Close analysis panel">
                  ×
                </button>
              </div>
              <div className="drawer-body">
                {drawer === "feed" ? <FeedList feed={feed} /> : <AiPanel frame={frame} aiEvents={aiEvents} champs={champs} />}
              </div>
              <div className="drawer-foot">
                <span>{drawer === "feed" ? `${feed.length} recent events` : `${aiEvents.length} recent decisions`}</span>
                <span>Esc to close</span>
              </div>
            </aside>
          ) : null}
        </>
      )}
    </div>
  );
}
