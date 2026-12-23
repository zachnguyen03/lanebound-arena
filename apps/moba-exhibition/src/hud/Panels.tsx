import { useState, type FormEvent, type ReactElement } from "react";
import { getNavGrid } from "@sim/moba/index";
import type { CoachCallKind, Lane, MobaAiTrace, MobaChampionFrame, MobaFrame, MobaTeam } from "@sim/moba/index";
import { feedItems, formatClock, titleCase } from "../model";

export function CoachPanel({
  lane,
  onLane,
  onCall,
  onClear,
  disabled,
  canClear,
}: {
  lane: Lane;
  onLane: (lane: Lane) => void;
  onCall: (kind: CoachCallKind) => void;
  /** No call can be given now. */
  disabled: boolean;
  onClear: () => void;
  canClear: boolean;
}): ReactElement {
  const calls: Array<{ kind: CoachCallKind; label: string; no?: boolean }> = [
    { kind: "group", label: "Group up" },
    { kind: "push", label: `Push ${lane}` },
    { kind: "defend", label: `Defend ${lane}` },
    { kind: "split", label: `Split push ${lane}`, no: lane === "mid" },
    { kind: "retreat", label: "Reset" },
  ];
  return (
    <section className="panel coach" aria-label="Coach">
      <h2>Coach the blue team</h2>
      <p>Your team follows the call for 24 seconds.</p>
      <div className="lanes" role="group" aria-label="Lane">
        {(["top", "mid", "bot"] as const).map((l) => (
          <button key={l} type="button" className={lane === l ? "on" : ""} aria-pressed={lane === l} onClick={() => onLane(l)}>
            {l === "bot" ? "Bottom" : titleCase(l)}
          </button>
        ))}
      </div>
      <div className="grid">
        {calls.map((c) => (
          <button key={c.kind} type="button" disabled={disabled || c.no} onClick={() => onCall(c.kind)}>
            {c.label}
          </button>
        ))}
        {canClear ? (
          <button type="button" onClick={onClear}>
            Clear calls
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** Team strength presets: one number for every attribute of all five players. */
export const SKILL_PRESETS = [
  { label: "Rookie", value: 35 },
  { label: "Pro", value: 60 },
  { label: "Star", value: 85 },
] as const;

export function NewMatchPanel({
  seed,
  skill,
  disabled,
  onRun,
  onNewSeed,
}: {
  seed: number;
  skill: Record<MobaTeam, number>;
  disabled: boolean;
  onRun: (seed: string, skill: Record<MobaTeam, number>) => void;
  onNewSeed: (skill: Record<MobaTeam, number>) => void;
}): ReactElement {
  const [text, setText] = useState(String(seed));
  const [draft, setDraft] = useState(skill);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onRun(text, draft);
  };
  return (
    <form className="panel match" aria-label="New match" onSubmit={submit}>
      <h2>New match</h2>
      <label>
        Seed
        <input id="seed-input" value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" disabled={disabled} autoFocus />
      </label>
      {(["blue", "red"] as const).map((team) => (
        <label key={team}>
          {titleCase(team)} team strength
          <select value={draft[team]} onChange={(e) => setDraft({ ...draft, [team]: Number(e.target.value) })} disabled={disabled}>
            {SKILL_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="grid">
        <button type="submit" disabled={disabled}>
          Run
        </button>
        <button type="button" disabled={disabled} onClick={() => onNewSeed(draft)}>
          New seed
        </button>
      </div>
    </form>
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

export function AnalysisDrawer({
  tab,
  onTab,
  onClose,
  feed,
  aiEvents,
  champs,
  goals,
  navDebug,
  onNavDebug,
  digest,
}: {
  tab: "feed" | "ai";
  onTab: (tab: "feed" | "ai") => void;
  onClose: () => void;
  feed: ReturnType<typeof feedItems>;
  aiEvents: MobaAiTrace[];
  champs: Map<string, MobaChampionFrame>;
  goals: MobaFrame["goals"] | undefined;
  navDebug: boolean;
  onNavDebug: (on: boolean) => void;
  digest: string;
}): ReactElement {
  return (
    <aside className="drawer" aria-label="Match analysis">
      <div className="drawer-head">
        {(["feed", "ai"] as const).map((t) => (
          <button key={t} type="button" className={tab === t ? "on" : ""} aria-pressed={tab === t} onClick={() => onTab(t)}>
            {t === "feed" ? "Match feed" : "AI decisions"}
          </button>
        ))}
        <button type="button" className="close" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="drawer-body" tabIndex={0}>
        {tab === "feed" ? (
          feed.length === 0 ? (
            <p>Match just started.</p>
          ) : (
            feed.map((item) => (
              <div key={item.seq} className={`line ${item.tone}`}>
                <time>{formatClock(item.t)}</time>
                <span>{item.text}</span>
              </div>
            ))
          )
        ) : (
          <>
            <p>
              Team goal, then a job for each player, then the job carried out. Blue goal: {goals?.blue ?? "…"}. Red goal:{" "}
              {goals?.red ?? "…"}.
            </p>
            {aiEvents.length === 0 ? <p>No traced decisions yet.</p> : null}
            {aiEvents.map((ev, i) => (
              <div key={`${ev.tick}-${ev.team}-${i}`} className={`line ${ev.team}`}>
                <time>{formatClock(ev.t)}</time>
                <span>
                  <b>
                    {titleCase(ev.team)}: {traceLine(ev, champs)}
                  </b>
                  <small>{ev.reason}</small>
                  {ev.scores?.length ? <small>{ev.scores.map((s) => `${s.id} ${s.score.toFixed(2)}`).join(", ")}</small> : null}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="drawer-foot">
        <label>
          <input type="checkbox" checked={navDebug} onChange={(e) => onNavDebug(e.target.checked)} /> Nav debug
          {navDebug ? ` (cell ${getNavGrid().cell}, ${getNavGrid().cols}×${getNavGrid().rows})` : ""}
        </label>
        <span>Match {digest.slice(0, 8)}</span>
      </div>
    </aside>
  );
}
