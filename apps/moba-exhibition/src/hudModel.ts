import type { MobaCampFrame, MobaChampionFrame, MobaEvent, MobaTeam } from "@sim/moba/index";


/** What the broadcast overlay shows, worked out from the recorded match. Pure, so it is unit tested. */

const teamName = (team: MobaTeam): string => (team === "blue" ? "Blue" : "Red");
const otherTeam = (team: MobaTeam): MobaTeam => (team === "blue" ? "red" : "blue");
const asTeam = (v: unknown): MobaTeam | null => (v === "blue" || v === "red" ? v : null);

/** Gold earned lead of blue over red in each role, top to support. */
export function laneLeads(champions: readonly MobaChampionFrame[]): number[] {
  const gold = (team: MobaTeam, slot: string) => champions.find((c) => c.team === team && c.slot === slot)?.goldEarned ?? 0;
  return ROLES.map((slot) => Math.round(gold("blue", slot) - gold("red", slot)));
}
export const ROLES = ["top", "jungle", "mid", "adc", "support"] as const;

/** Match seconds a kill, tower or boss stays in the feed. */
export const FEED_S = 8;
const FEED_TYPES: ReadonlySet<string> = new Set(["champion_killed", "structure_destroyed", "objective_killed"]);

/** The last three kills, structures and bosses of the past 8 seconds of the match, oldest first. */
export function feedWindow(events: readonly MobaEvent[], t: number): MobaEvent[] {
  return events
    .filter((e) => FEED_TYPES.has(e.type) && e.structure_kind !== "nexus" && e.t <= t + 1e-6 && t - e.t < FEED_S)
    .slice(-3);
}

export interface Banner {
  seq: number;
  team: MobaTeam | null;
  icon: "tower" | "inhibitor" | "nexus" | "serpent" | "leviathan" | "champion";
  /** Champion id of the player on a multikill. */
  unit?: string;
  title: string;
  detail: string;
  priority: number;
}

/** As the camera counts them (cameraPolicy.multikillWindow). */
const MULTIKILL_S = 10;
const MULTIKILL = ["Double kill", "Triple kill", "Quadra kill", "Penta kill"];

function bannerOf(events: readonly MobaEvent[], i: number, champName: (id: unknown) => string): Banner | null {
  const e = events[i]!;
  const make = (b: Omit<Banner, "seq">): Banner => ({ seq: e.seq, ...b });
  switch (e.type) {
    case "champion_killed": {
      const count = events.filter(
        (k) => k.type === "champion_killed" && k.killer_id === e.killer_id && k.seq <= e.seq && e.t - k.t <= MULTIKILL_S,
      ).length;
      const team = asTeam(e.killer_team);
      if (e.killer_kind !== "champion" || count < 2 || !team) return null;
      return make({ team, icon: "champion", unit: String(e.killer_id), title: MULTIKILL[Math.min(count, 5) - 2]!, detail: `${champName(e.killer_id)}, ${teamName(team)}`, priority: 80 });
    }
    case "structure_destroyed": {
      const owner = asTeam(e.owner);
      if (!owner || e.structure_kind === "nexus") return null;
      const inhibitor = e.structure_kind === "inhibitor";
      const team = asTeam(e.killer_team) ?? otherTeam(owner);
      return make({
        team,
        icon: inhibitor ? "inhibitor" : "tower",
        title: `${teamName(team)} destroys ${inhibitor ? "an inhibitor" : "a tower"}`,
        detail: `${teamName(owner)}'s ${typeof e.lane === "string" ? `${e.lane === "bot" ? "bottom" : e.lane} ` : ""}${inhibitor ? "inhibitor is down" : "tower is down"}`,
        priority: inhibitor ? 60 : 50,
      });
    }
    case "objective_killed": {
      const team = asTeam(e.killer_team);
      if (!team) return null;
      const name = typeof e.camp_name === "string" ? e.camp_name : "the objective";
      return make({ team, icon: e.archetype === "leviathan" || /leviathan/i.test(name) ? "leviathan" : "serpent", title: `${teamName(team)} slays ${name}`, detail: typeof e.team_buff_name === "string" && e.team_buff_name ? `The team gains ${e.team_buff_name}` : "A boss is down", priority: 70 });
    }
    case "nexus_exposed": {
      const owner = asTeam(e.team);
      if (!owner) return null;
      return make({ team: otherTeam(owner), icon: "nexus", title: `${teamName(owner)}'s nexus is exposed`, detail: e.reason === "sudden_death" ? "Sudden death" : "It is now open to attack", priority: 90 });
    }
    case "match_end": {
      const team = asTeam(e.winner);
      return make({ team, icon: "nexus", title: team ? `${teamName(team)} wins` : "Draw", detail: "The match is over", priority: 100 });
    }
    default:
      return null;
  }
}

/** The one banner at `t`: of those begun within `window` match seconds the most important, then the latest. */
export function bannerAt(events: readonly MobaEvent[], t: number, window: number, champName: (id: unknown) => string): Banner | null {
  let best: Banner | null = null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.t > t + 1e-6) continue;
    if (t - e.t >= window) break;
    const banner = bannerOf(events, i, champName);
    if (banner && (!best || banner.priority > best.priority)) best = banner;
  }
  return best;
}

export interface TimelineMark {
  seq: number;
  t: number;
  kind: "kill" | "tower";
  team: MobaTeam;
}

/** Kills and towers up to `seen`, the furthest point watched: later ones would give the result away. */
export function timelineMarks(events: readonly MobaEvent[], seen: number): TimelineMark[] {
  const out: TimelineMark[] = [];
  for (const e of events) {
    if (e.t > seen + 1e-6) break;
    const kind = e.type === "champion_killed" ? "kill" : e.type === "structure_destroyed" && e.structure_kind === "tower" ? "tower" : null;
    const team = asTeam(e.killer_team);
    if (kind && team) out.push({ seq: e.seq, t: e.t, kind, team });
  }
  return out;
}

export interface BossTimer {
  archetype: "serpent" | "leviathan";
  alive: boolean;
  /** Seconds until it is back, when it is not alive. */
  respawnIn: number;
}

export function bossTimers(camps: readonly MobaCampFrame[]): BossTimer[] {
  return (["serpent", "leviathan"] as const).flatMap((archetype) => {
    const camp = camps.find((c) => c.archetype === archetype);
    return camp ? [{ archetype, alive: camp.alive, respawnIn: camp.alive ? 0 : camp.respawnIn }] : [];
  });
}

export const CONTROLS_HIDE_MS = 2500;

/** Whether the playback controls are on screen. */
export function controlsVisible(s: {
  playing: boolean;
  /** Time since the mouse moved or the screen was touched. */
  idleMs: number;
  hover: boolean;
  /** Keyboard focus inside the controls. */
  focus: boolean;
  panelOpen: boolean;
  /** The pointer is over the table and the controls were up when it came: it may only keep them up. */
  held?: boolean;
}): boolean {
  return s.held === true || !s.playing || s.hover || s.focus || s.panelOpen || s.idleMs < CONTROLS_HIDE_MS;
}

/** Match seconds before the pressure clock and the hard cap in which they are counted down. */
const COUNTDOWN_S = 60;

/** The pressure clock or the hard cap about to arrive, from the times `match_start` announces. */
export function clockCue(events: readonly MobaEvent[], t: number): { label: string; in: number } | null {
  const start = events.find((e) => e.type === "match_start");
  for (const [label, at] of [["Pressure clock", start?.pressure_at], ["Hard cap", start?.hard_cap]] as const) {
    if (typeof at === "number" && at > t && at - t <= COUNTDOWN_S) return { label, in: at - t };
  }
  return null;
}

/** The team buffs that run on a timer, once per team, read off the champions who carry them. */
export function teamBuffs(champions: readonly MobaChampionFrame[]): Array<{ team: MobaTeam; kind: string; name: string; expiresIn: number }> {
  return (["blue", "red"] as const).flatMap((team) =>
    ["tide_serpent", "abyssal_command"].flatMap((kind) => {
      const buff = champions.filter((c) => c.team === team).flatMap((c) => c.buffs ?? []).find((b) => b.kind === kind);
      return buff ? [{ team, kind, name: buff.name, expiresIn: buff.expiresIn }] : [];
    }),
  );
}
