import type { ReactElement } from "react";
import type { MobaEvent, MobaTeam } from "@sim/moba/index";
import type { Banner } from "../hudModel";
import { mobaArtUrl } from "../moba-assets";
import { titleCase } from "../model";
import { Portrait } from "./Portrait";

const bossIcon = (serpent: boolean) => `hud/icon-obj-${serpent ? "dragon" : "baron"}.png`;

const Art = ({ src, label }: { src: string; label: string }): ReactElement => (
  <span className="portrait art">
    <img src={mobaArtUrl(src)} alt={label} />
  </span>
);

/** A portrait that says who it is: its initial and picture are silent otherwise. */
const Face = ({ champ }: { champ: string }): ReactElement => (
  <span className="face-named" role="img" aria-label={titleCase(champ)}>
    <Portrait champ={champ} />
  </span>
);

const Swords = (): ReactElement => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" role="img" aria-label="takes down">
    <path d="M4 4l13 13M20 4 7 17M4 16l4 4M20 16l-4 4" />
  </svg>
);

/** Who did what to whom: the killer on the left, named by team too, so colour is not the only sign. */
export function KillFeed({ entries, champOf }: { entries: MobaEvent[]; champOf: (id: unknown) => string | null }): ReactElement {
  return (
    <div className="feed" aria-label="Recent kills, towers and bosses">
      {entries.map((e) => {
        // A neutral monster has no team.
        const team: MobaTeam | null = e.killer_team === "blue" || e.killer_team === "red" ? e.killer_team : null;
        const victim = e.type === "champion_killed" ? e.victim_team : e.owner;
        const enemy: MobaTeam = victim === "blue" || victim === "red" ? victim : team === "red" ? "blue" : "red";
        const killer = champOf(e.killer_id);
        const fallen = String(e.victim_champ ?? champOf(e.victim_id) ?? "?");
        return (
          <div key={e.seq} className="entry">
            {team ? <span className={`who ${team}`}>{titleCase(team)}</span> : null}
            <span className={`side-mark ${team ?? ""}`}>
              {killer ? (
                <Face champ={killer} />
              ) : team && e.killer_kind !== "minion" ? (
                <Art src={`hud/icon-tower-${team}.png`} label="Tower" />
              ) : (
                <span className="portrait" role="img" aria-label={titleCase(String(e.killer_kind ?? "unknown"))}>
                  {String(e.killer_kind ?? "?").slice(0, 1).toUpperCase()}
                </span>
              )}
            </span>
            <Swords />
            <span className={`side-mark ${enemy}`}>
              {e.type === "champion_killed" ? (
                <Face champ={fallen} />
              ) : e.type === "objective_killed" ? (
                <Art src={bossIcon(!/leviathan/i.test(String(e.camp_name)))} label={String(e.camp_name ?? "Boss")} />
              ) : (
                <Art src={`hud/icon-${e.structure_kind === "inhibitor" ? "inhibitor" : "tower"}-${enemy}.png`} label={String(e.structure_kind)} />
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function EventBanner({ banner, champ }: { banner: Banner | null; champ: string | null }): ReactElement {
  const owner = banner?.team === "blue" ? "red" : "blue";
  return (
    // Always mounted: a screen reader announces changes to a live region, not its arrival.
    <div className="banner-slot" role="status">
      {banner ? (
        <div key={banner.seq} className={`banner ${banner.team ?? ""}`}>
          {banner.icon === "champion" && champ ? (
            <Portrait champ={champ} />
          ) : (
            <img
              src={mobaArtUrl(banner.icon === "serpent" || banner.icon === "leviathan" ? bossIcon(banner.icon === "serpent") : `hud/icon-${banner.icon === "champion" ? "tower" : banner.icon}-${owner}.png`)}
              alt=""
            />
          )}
          <div>
            <b>{banner.title}</b>
            <span>{banner.detail}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
