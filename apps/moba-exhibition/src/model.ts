import { ITEMS } from "@sim/moba/index";
import type {
  CoachCallKind,
  Lane,
  MobaChampionFrame,
  MobaEvent,
  MobaFrame,
  MobaTeam,
} from "@sim/moba/index";

export function formatClock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function titleCase(s: string): string {
  return s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1);
}

export function jobLabel(job: string, lane: Lane | null): string {
  const j = job === "none" ? "dead" : job;
  if (j === "group") return "Group";
  if (j === "close") return "Close nexus";
  if (j === "recall") return "Recall";
  if (j === "retreat") return "Retreat";
  const names: Record<string, string> = {
    farm: "Farm",
    push: "Push",
    defend: "Defend",
    gank: "Roam",
    split: "Split",
  };
  return `${names[j] ?? titleCase(j)}${lane ? ` ${titleCase(lane)}` : ""}`;
}

export function itemsLabel(items: string[]): string {
  if (items.length === 0) return "No items";
  return items.map((id) => ITEMS[id]?.name ?? id).join(", ");
}

/** Seconds the stage plays past the last frame before the result covers it: the nexus falls in that frame. */
export const END_TAIL_S = 2;

/**
 * The display clock `dt` real seconds on: at `speed` up to the match's `end`, then at normal speed
 * through the tail, whatever the speed, so the fall is seen. While a run is pending it holds at the
 * end, since the new match may be longer.
 */
export function stepClock(time: number, dt: number, speed: number, end: number, pending: boolean): number {
  if (time < end) return Math.min(end, time + dt * speed);
  return pending ? time : Math.min(end + END_TAIL_S, time + dt);
}

/** Index of the latest frame at or before time t. */
export function frameIndexAt(frames: MobaFrame[], t: number): number {
  if (frames.length === 0) return 0;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (frames[mid]!.t <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function frameAt(frames: MobaFrame[], t: number): MobaFrame | null {
  if (frames.length === 0) return null;
  return frames[frameIndexAt(frames, t)] ?? frames[frames.length - 1] ?? null;
}

export interface TeamHud {
  team: MobaTeam;
  kills: number;
  gold: number;
  towers: number;
  nexus: { hp: number; maxHp: number; alive: boolean; exposed: boolean } | null;
  goal: string;
  alive: number;
}

export function teamHud(frame: MobaFrame, team: MobaTeam): TeamHud {
  const champs = frame.champions.filter((c) => c.team === team);
  const nexus = frame.structures.find((s) => s.team === team && s.kind === "nexus");
  return {
    team,
    kills: champs.reduce((n, c) => n + c.kills, 0),
    gold: champs.reduce((n, c) => n + c.goldEarned, 0),
    towers: frame.structures.filter((s) => s.team !== team && s.kind === "tower" && !s.alive).length,
    nexus: nexus ? { hp: nexus.hp, maxHp: nexus.maxHp, alive: nexus.alive, exposed: nexus.exposed } : null,
    goal: frame.goals[team],
    alive: champs.filter((c) => c.alive).length,
  };
}

export function championMap(frame: MobaFrame | null): Map<string, MobaChampionFrame> {
  const map = new Map<string, MobaChampionFrame>();
  if (!frame) return map;
  for (const c of frame.champions) map.set(c.id, c);
  return map;
}

export interface FeedItem {
  seq: number;
  t: number;
  kind: string;
  tone: "blue" | "red" | "gold" | "neutral";
  text: string;
}

export function feedItems(events: MobaEvent[], champs: Map<string, MobaChampionFrame>, untilT: number): FeedItem[] {
  const out: FeedItem[] = [];
  const nameOf = (id: unknown, fallback = "Unknown"): string => {
    if (typeof id !== "string" || id.length === 0) return fallback;
    const c = champs.get(id);
    if (c) return titleCase(c.champ);
    return fallback;
  };
  const push = (ev: MobaEvent, kind: string, tone: FeedItem["tone"], text: string) => {
    out.push({ seq: ev.seq, t: ev.t, kind, tone, text });
  };
  for (const ev of events) {
    if (ev.t > untilT + 1e-6) break;
    switch (ev.type) {
      case "match_start":
        push(ev, "match", "neutral", `Match started · seed ${String(ev.seed)} · pressure clock ${formatClock(Number(ev.pressure_at ?? 960))}`);
        break;
      case "champion_killed": {
        const victim = nameOf(ev.victim_id);
        const killer = nameOf(ev.killer_id, "Tower");
        const team = ev.killer_team === "blue" || ev.killer_team === "red" ? ev.killer_team : "neutral";
        const assists = Array.isArray(ev.assists) ? ev.assists.map((a) => nameOf(a, "")).filter(Boolean) : [];
        push(
          ev,
          "kill",
          team,
          `${killer}${assists.length ? ` + ${assists.join(", ")}` : ""} killed ${victim} · respawn ${Number(ev.respawn_at ?? 0).toFixed(0)}s`,
        );
        break;
      }
      case "structure_destroyed": {
        const owner = ev.owner === "blue" ? "Blue" : "Red";
        const lane = typeof ev.lane === "string" ? `${titleCase(ev.lane)} ` : "";
        const tier = typeof ev.tier === "string" ? `${titleCase(ev.tier)} ` : "";
        const kind = ev.structure_kind === "nexus" ? "Nexus" : ev.structure_kind === "inhibitor" ? "Inhibitor" : `${tier}Tower`;
        const tone = ev.killer_team === "blue" ? "blue" : ev.killer_team === "red" ? "red" : "neutral";
        push(ev, "structure", tone, `${lane}${kind} destroyed · ${owner} loses a structure`);
        break;
      }
      case "nexus_exposed": {
        const team = ev.team === "blue" ? "Blue" : "Red";
        push(ev, "objective", team === "Blue" ? "red" : "blue", `${team} nexus exposed`);
        break;
      }
      case "nexus_destroyed": {
        const winner = ev.winner === "blue" ? "Blue" : "Red";
        push(ev, "objective", winner === "Blue" ? "blue" : "red", `${winner} destroy the enemy nexus`);
        break;
      }
      case "coach_call": {
        const team = ev.team === "blue" ? "Blue" : "Red";
        const lane = typeof ev.lane === "string" ? ` ${titleCase(ev.lane)}` : "";
        push(ev, "call", team === "Blue" ? "blue" : "red", `Coach call · ${team} · ${titleCase(String(ev.kind))}${lane}`);
        break;
      }
      case "pressure_start":
        push(ev, "objective", "gold", "Pressure clock begins · waves strengthen, super minions deploy");
        break;
      case "sudden_death":
        push(ev, "objective", "gold", "Sudden death · both nexuses exposed");
        break;
      case "hard_cap":
        push(ev, "objective", "neutral", "Hard cap reached · decision on structures and gold");
        break;
      case "match_end": {
        const winner = ev.winner === "blue" ? "Blue" : ev.winner === "red" ? "Red" : "Draw";
        push(ev, "end", "gold", `Full time · ${winner} win · ${String(ev.reason).replaceAll("_", " ")}`);
        break;
      }
      case "ward_placed": {
        const team = ev.team === "blue" ? "blue" : "red";
        push(ev, "ward", team, `${nameOf(ev.unit_id)} placed ${ev.kind === "control" ? "control" : "stealth"} ward`);
        break;
      }
      case "ward_killed": {
        const team = ev.killer_team === "blue" ? "blue" : "red";
        push(ev, "ward", team, `${nameOf(ev.killer_id)} cleared ${ev.kind === "control" ? "control" : "stealth"} ward · +${Number(ev.gold ?? 0)}g`);
        break;
      }
      case "inhibitor_destroyed": {
        const team = ev.owner === "blue" ? "red" : "blue";
        push(ev, "structure", team, `${ev.owner === "blue" ? "Blue" : "Red"} ${String(ev.lane)} inhibitor destroyed · supers active`);
        break;
      }
      case "plate_destroyed": {
        const team = ev.team === "blue" ? "blue" : "red";
        push(ev, "structure", team, `${team === "blue" ? "Blue" : "Red"} ${String(ev.lane)} plating · +${Number(ev.gold ?? 0)}g team`);
        break;
      }
      case "first_tower_bonus": {
        const team = ev.team === "blue" ? "blue" : "red";
        push(ev, "structure", team, `First Bulwark · ${team === "blue" ? "Blue" : "Red"} +${Number(ev.gold ?? 0)}g`);
        break;
      }
      case "aspect_gained":
        push(ev, "objective", ev.team === "blue" ? "blue" : "red", `${ev.team === "blue" ? "Blue" : "Red"} claim ${String(ev.aspect)} (${Number(ev.aspects ?? 0)}/4)${ev.bonus === true ? " · comeback" : ""}`);
        break;
      case "tidecall_claimed":
        push(ev, "objective", ev.team === "blue" ? "blue" : "red", `${ev.team === "blue" ? "Blue" : "Red"} complete Tidecall`);
        break;
      case "maelstrom_granted":
        push(ev, "objective", ev.team === "blue" ? "blue" : "red", `${ev.team === "blue" ? "Blue" : "Red"} Maelstrom · 90s`);
        break;
      case "banner_granted":
        push(ev, "objective", ev.team === "blue" ? "blue" : "red", `${ev.team === "blue" ? "Blue" : "Red"} Colossus Banner · ${Number(ev.waves ?? 2)} waves`);
        break;
      case "overtime_start":
        push(ev, "objective", "gold", "Overtime · objectives forced alive");
        break;
      case "item_buy":
        push(ev, "item", ev.team === "blue" ? "blue" : "red", `${nameOf(ev.unit_id)} bought ${String(ev.name)}`);
        break;
      case "camp_killed": {
        const tone = ev.killer_team === "blue" ? "blue" : ev.killer_team === "red" ? "red" : "neutral";
        const gold = Number(ev.gold ?? 0);
        push(ev, "camp", tone, `${nameOf(ev.killer_id)} cleared ${String(ev.camp_name ?? "camp")}${gold > 0 ? ` · +${gold}g` : ""}`);
        break;
      }
      case "objective_killed": {
        const tone = ev.killer_team === "blue" ? "blue" : ev.killer_team === "red" ? "red" : "gold";
        const buff = typeof ev.team_buff_name === "string" && ev.team_buff_name ? ` · ${ev.team_buff_name}` : "";
        const teamGold = Number(ev.team_gold ?? 0);
        push(
          ev,
          "objective",
          tone,
          `${nameOf(ev.killer_id)} claimed ${String(ev.camp_name ?? "objective")}${buff}${teamGold > 0 ? ` · +${teamGold}g team` : ""}`,
        );
        break;
      }
      case "objective_spawn": {
        const name = String(ev.camp_name ?? "Objective");
        push(ev, "objective", "gold", `${name} ${ev.first === true ? "spawned" : "returned"} in the river`);
        break;
      }
      case "team_buff_started": {
        const team = ev.team === "blue" ? "Blue" : "Red";
        const duration = Number(ev.duration_s ?? 0);
        push(ev, "objective", ev.team === "blue" ? "blue" : "red", `${team} gain ${String(ev.name ?? "team buff")}${duration > 0 ? ` · ${duration}s` : ""}`);
        break;
      }
      default:
        break;
    }
  }
  return out;
}

export function callLabel(kind: CoachCallKind, lane: Lane | null): string {
  const base: Record<CoachCallKind, string> = {
    group: "Group",
    push: "Push",
    defend: "Defend",
    split: "Split",
    retreat: "Reset",
  };
  return `${base[kind]}${lane ? ` ${titleCase(lane)}` : ""}`;
}

export function shortChampList(frame: MobaFrame, team: MobaTeam): string {
  return frame.champions
    .filter((c) => c.team === team)
    .map((c) => titleCase(c.champ))
    .join(" · ");
}
