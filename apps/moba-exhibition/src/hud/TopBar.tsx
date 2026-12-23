import type { ReactElement } from "react";
import type { MobaEvent, MobaFrame, MobaTeam } from "@sim/moba/index";
import { bossTimers, clockCue, teamBuffs } from "../hudModel";
import { mobaArtUrl } from "../moba-assets";
import { callLabel, formatClock, teamHud, titleCase, type TeamHud } from "../model";

const thousands = (v: number) => `${(v / 1000).toFixed(1)}k`;

function Side({ team, hud, lead, aspects }: { team: MobaTeam; hud: TeamHud; lead: number; aspects: number }): ReactElement {
  return (
    <div className={`side ${team}`}>
      <b className="team-name">{team.toUpperCase()}</b>
      <span className="stat" title="Towers destroyed">
        <img src={mobaArtUrl(`hud/icon-tower-${team}.png`)} alt="Towers destroyed" />
        {hud.towers}
      </span>
      <span className="stat" title="Gold earned">
        {thousands(hud.gold)}
        {lead >= 50 ? <small aria-label={`ahead by ${thousands(lead)}`}>+{thousands(lead)}</small> : null}
      </span>
      <span className="pips" role="img" aria-label={`${aspects} of 4 aspects`} title={`Aspects ${aspects}/4`}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < aspects ? "on" : ""} />
        ))}
      </span>
      <b className="kills" aria-label={`${hud.kills} kills`}>
        {hud.kills}
      </b>
    </div>
  );
}

export function TopBar({ frame, time }: { frame: MobaFrame; time: number }): ReactElement {
  const blue = teamHud(frame, "blue");
  const red = teamHud(frame, "red");
  const aspects = (team: MobaTeam) => frame.objectiveProgress?.[team].aspects ?? 0;
  return (
    <>
      <div className="score" aria-label="Match scoreboard">
        <Side team="blue" hud={blue} lead={blue.gold - red.gold} aspects={aspects("blue")} />
        <div className="clock">
          <b>{formatClock(time)}</b>
        </div>
        <Side team="red" hud={red} lead={red.gold - blue.gold} aspects={aspects("red")} />
      </div>
      <div className="bosses">
        {bossTimers(frame.camps ?? []).map((boss) => {
          const name = boss.archetype === "serpent" ? "Tide serpent" : "Abyssal leviathan";
          return (
            <div key={boss.archetype} title={name}>
              <img src={mobaArtUrl(`hud/icon-obj-${boss.archetype === "serpent" ? "dragon" : "baron"}.png`)} alt={name} />
              {/* Rounded up, as the chip on the map is. */}
              {boss.alive ? "Alive" : formatClock(Math.ceil(boss.respawnIn))}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** More would reach down into the portraits. */
const CHIPS = 4;

/**
 * What is in force right now: the match clock's countdown and sudden death, then calls and buffs with
 * their time left, then exposed nexuses. Only the first few are shown.
 */
export function StatusChips({ frame, events, time, busy }: { frame: MobaFrame; events: readonly MobaEvent[]; time: number; busy: boolean }): ReactElement {
  const chips: Array<{ key: string; team: MobaTeam | null; text: string }> = [];
  // First, so that the cap never drops them.
  const cue = clockCue(events, time);
  if (cue) chips.push({ key: "clock", team: null, text: `${cue.label} in ${formatClock(Math.ceil(cue.in))}` });
  if (frame.suddenDeath) chips.push({ key: "sudden", team: null, text: "Sudden death" });
  else if (frame.pressure) chips.push({ key: "pressure", team: null, text: "Pressure clock running" });
  for (const c of frame.activeCalls) {
    const who = c.team === "blue" ? "Coach" : "Red call";
    chips.push({ key: `call-${c.team}-${c.kind}-${c.lane}`, team: c.team, text: `${who}: ${callLabel(c.kind, c.lane)}, ${Math.ceil(c.expiresIn)}s` });
  }
  for (const b of teamBuffs(frame.champions)) {
    chips.push({ key: `${b.kind}-${b.team}`, team: b.team, text: `${titleCase(b.team)} ${b.name}, ${formatClock(Math.ceil(b.expiresIn))}` });
  }
  for (const team of ["blue", "red"] as const) {
    const name = titleCase(team);
    const progress = frame.objectiveProgress?.[team];
    if (progress && progress.maelstromUntil > time) chips.push({ key: `maelstrom-${team}`, team, text: `${name} maelstrom, ${formatClock(progress.maelstromUntil - time)}` });
    if (progress && progress.bannerUntil > time) chips.push({ key: `banner-${team}`, team, text: `${name} banner, ${formatClock(progress.bannerUntil - time)}` });
    if (progress?.tidecall) chips.push({ key: `tidecall-${team}`, team, text: `${name} tidecall` });
  }
  for (const team of ["blue", "red"] as const) {
    const nexus = frame.structures.find((s) => s.team === team && s.kind === "nexus");
    if (nexus?.alive && nexus.exposed) chips.push({ key: `nexus-${team}`, team, text: `${titleCase(team)} nexus exposed` });
  }
  return (
    <div className="chips">
      {/* Always mounted: a screen reader announces changes to a live region, not its arrival. */}
      <div className="stage-busy" role="status">
        {busy ? "Re-simulating…" : ""}
      </div>
      {chips.slice(0, busy ? CHIPS - 1 : CHIPS).map((chip) => (
        <div key={chip.key} className={`chip ${chip.team ?? ""}`}>
          {chip.text}
        </div>
      ))}
    </div>
  );
}
