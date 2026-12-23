import type { CSSProperties, ReactElement, Ref } from "react";
import type { TimelineMark } from "../hudModel";
import { formatClock } from "../model";
import type { FogMode, MobaViewMode } from "../MobaStage";

export type PanelKind = "coach" | "match" | "analysis";

interface Props {
  playRef: Ref<HTMLButtonElement>;
  playing: boolean;
  speed: number;
  time: number;
  duration: number;
  marks: TimelineMark[];
  view: MobaViewMode;
  fog: FogMode;
  stats: boolean;
  panel: PanelKind | null;
  onPlay: () => void;
  onRestart: () => void;
  onSpeed: (speed: number) => void;
  onSeek: (t: number) => void;
  onView: (view: MobaViewMode) => void;
  onFog: () => void;
  onStats: () => void;
  onPanel: (panel: PanelKind) => void;
}

type ToggleProps = { on: boolean; onClick: () => void; children: string; title?: string; panel?: PanelKind };

const Toggle = ({ on, onClick, children, title, panel }: ToggleProps): ReactElement => (
  <button type="button" className={on ? "on" : ""} aria-pressed={on} onClick={onClick} title={title} data-panel={panel}>
    {children}
  </button>
);

export function Controls(p: Props): ReactElement {
  const fogName = p.fog === "off" ? "Fog" : p.fog === "blue" ? "Fog: blue" : "Fog: red";
  return (
    <>
      <button ref={p.playRef} type="button" className="play" onClick={p.onPlay}>
        {p.playing ? "Pause" : "Play"}
      </button>
      <button type="button" onClick={p.onRestart}>
        Restart
      </button>
      <span role="group" aria-label="Playback speed">
        {[1, 2, 4, 8].map((s) => (
          <Toggle key={s} on={p.speed === s} onClick={() => p.onSpeed(s)}>{`${s}x`}</Toggle>
        ))}
      </span>
      <span className="timeline">
        {/* Marks above the track are blue's, below it red's. */}
        {p.marks.map((m) => (
          <s key={m.seq} className={`${m.kind} ${m.team}`} style={{ "--at": m.t / Math.max(0.1, p.duration) } as CSSProperties} />
        ))}
        <input
          type="range"
          min={0}
          max={Math.max(0.1, p.duration)}
          step={0.05}
          value={Math.min(p.time, p.duration)}
          onChange={(e) => p.onSeek(Number(e.target.value))}
          aria-label="Match time"
          aria-valuetext={formatClock(p.time)}
        />
      </span>
      <span className="readout">
        {formatClock(Math.min(p.time, p.duration))} / {formatClock(p.duration)}
      </span>
      <Toggle on={p.view === "camera"} onClick={() => p.onView("camera")}>
        Follow action
      </Toggle>
      <Toggle on={p.view === "full"} onClick={() => p.onView("full")}>
        Full map
      </Toggle>
      <Toggle on={p.fog !== "off"} onClick={p.onFog} title="Fog of war: off, blue, red">
        {fogName}
      </Toggle>
      <Toggle on={p.stats} onClick={p.onStats} title="Player table (S)">
        Stats
      </Toggle>
      <Toggle panel="coach" on={p.panel === "coach"} onClick={() => p.onPanel("coach")}>
        Coach
      </Toggle>
      <Toggle panel="analysis" on={p.panel === "analysis"} onClick={() => p.onPanel("analysis")}>
        Analysis
      </Toggle>
      <Toggle panel="match" on={p.panel === "match"} onClick={() => p.onPanel("match")}>
        New match
      </Toggle>
    </>
  );
}
