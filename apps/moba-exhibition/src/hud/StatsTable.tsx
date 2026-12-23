import type { ReactElement } from "react";
import type { MobaChampionFrame } from "@sim/moba/index";
import { laneLeads, ROLES } from "../hudModel";
import { titleCase } from "../model";
import { Items } from "./items";
import { Portrait } from "./Portrait";

export function StatsTable({
  champions,
  onEnter,
  onLeave,
}: {
  champions: readonly MobaChampionFrame[];
  onEnter: () => void;
  onLeave: () => void;
}): ReactElement {
  const leads = laneLeads(champions);
  return (
    <div className="stats" onPointerEnter={onEnter} onPointerLeave={onLeave} role="table" aria-label="Players by role: items, minions, kills, deaths and assists, gold difference">
      {ROLES.map((role, i) => {
        const [blue, red] = (["blue", "red"] as const).map((team) => champions.find((c) => c.team === team && c.slot === role));
        if (!blue || !red) return null;
        const lead = leads[i]!;
        const leader = lead > 0 ? "blue" : lead < 0 ? "red" : "";
        const kda = (c: MobaChampionFrame) => `${c.kills}/${c.deaths}/${c.assists}`;
        return (
          <div className="row" role="row" key={role}>
            <span className="items blue" role="cell">
              <Items ids={blue.items} />
            </span>
            <span className="minions" role="cell" aria-label={`${blue.cs} minions`}>
              {blue.cs}
            </span>
            <span role="cell">{kda(blue)}</span>
            <span role="cell" aria-label={titleCase(blue.champ)}>
              <Portrait champ={blue.champ} />
            </span>
            <span className={`diff ${leader}`} role="cell" aria-label={leader ? `${leader} ahead by ${Math.abs(lead)} gold` : "gold even"}>
              {Math.abs(lead)}
            </span>
            <span role="cell" aria-label={titleCase(red.champ)}>
              <Portrait champ={red.champ} />
            </span>
            <span role="cell">{kda(red)}</span>
            <span className="minions" role="cell" aria-label={`${red.cs} minions`}>
              {red.cs}
            </span>
            <span className="items red" role="cell">
              <Items ids={red.items} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
