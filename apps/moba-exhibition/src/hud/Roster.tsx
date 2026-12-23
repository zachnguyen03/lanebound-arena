import type { ReactElement } from "react";
import { ITEMS } from "@sim/moba/index";
import type { MobaChampionFrame, MobaTeam } from "@sim/moba/index";
import { ROLES } from "../hudModel";
import { jobLabel, titleCase } from "../model";
import { Portrait } from "./Portrait";

const ROLE_NAMES: Record<string, string> = { top: "Top", jungle: "Jungle", mid: "Mid", adc: "Marksman", support: "Support" };

function Player({ c }: { c: MobaChampionFrame }): ReactElement {
  const hp = c.maxHp > 0 ? Math.max(0, Math.min(1, c.hp / c.maxHp)) : 0;
  const name = titleCase(c.champ);
  const id = `player-${c.id.replace(/\W/g, "-")}`;
  const job = c.alive ? (c.recall ? "Recalling" : jobLabel(c.job, c.jobLane)) : "Waiting to respawn";
  return (
    <button
      type="button"
      className={`player ${c.alive ? "" : "dead"} ${c.alive && hp <= 0.3 ? "low" : ""}`}
      aria-label={`${name}, ${c.team} ${ROLE_NAMES[c.slot]}, level ${c.level}, ${c.alive ? `${Math.round(hp * 100)}% health` : c.respawnIn > 0 ? `back in ${Math.ceil(c.respawnIn)} seconds` : "dead"}`}
      aria-describedby={id}
    >
      <span className="face">
        <Portrait champ={c.champ} />
        {/* respawnIn lags the death by up to a keyframe, still 0 */}
        {!c.alive && c.respawnIn > 0 ? <span className="respawn">{Math.ceil(c.respawnIn)}</span> : null}
        <span className="level">{c.level}</span>
      </span>
      <span className="hp">
        <i style={{ width: `${c.alive ? hp * 100 : 0}%` }} />
      </span>
      {c.alive && c.recall ? <span className="tag">Recalling</span> : null}
      <span className="details" id={id} role="tooltip">
        <b>{name}</b>
        <span>{ROLE_NAMES[c.slot]}</span>
        <em>{job}</em>
        {c.alive && c.intent.toLowerCase() !== job.toLowerCase() ? <span>{c.intent}</span> : null}
        <span>
          Health {c.alive ? Math.round(c.hp) : 0} of {Math.round(c.maxHp)}
        </span>
        <span>
          {c.kills}/{c.deaths}/{c.assists}, {c.cs} minions, {Math.round(c.gold)} gold
        </span>
        <span>{c.items.map((item) => ITEMS[item]?.name ?? item).join(", ") || "No items"}</span>
        {(c.buffs ?? []).map((b) => (
          <span key={b.kind} className="buff">
            {b.name}, {Math.ceil(b.expiresIn)}s
          </span>
        ))}
      </span>
    </button>
  );
}

export function Roster({ team, champions }: { team: MobaTeam; champions: readonly MobaChampionFrame[] }): ReactElement {
  const players = champions
    .filter((c) => c.team === team)
    .sort((a, b) => ROLES.indexOf(a.slot) - ROLES.indexOf(b.slot));
  return (
    <aside className={`roster ${team}`} aria-label={`${team} team roster`}>
      {players.map((c) => (
        <Player key={c.id} c={c} />
      ))}
    </aside>
  );
}
