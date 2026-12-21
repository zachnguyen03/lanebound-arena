import type { CoachCallKind, Lane, MobaEvent, MobaFrame, MobaTeam } from "@sim/moba/index";
import { callLabel, formatClock, titleCase } from "./model";

export type BroadcastKind =
  | "kill"
  | "tower"
  | "nexus"
  | "expose"
  | "pressure"
  | "sudden"
  | "call"
  | "end"
  | "objective";

export type BroadcastTone = "blue" | "red" | "gold" | "neutral";

export interface BroadcastItem {
  seq: number;
  t: number;
  kind: BroadcastKind;
  tone: BroadcastTone;
  headline: string;
  detail: string;
  /** Eligible for the transient stage spotlight. */
  spotlight: boolean;
  /** Eligible for the compact persistent event ticker. */
  ticker: boolean;
  priority: number;
  team: MobaTeam | null;
}

export interface BroadcastFeed {
  spotlight: BroadcastItem | null;
  ticker: BroadcastItem[];
}

function numField(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function strField(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}
function teamField(v: unknown): MobaTeam | null {
  return v === "blue" || v === "red" ? v : null;
}

function buildBroadcastItem(
  ev: MobaEvent,
  nameOf: (id: unknown, fallback?: string) => string,
): BroadcastItem | null {
  const base = { seq: ev.seq, t: ev.t, team: null as MobaTeam | null };
  switch (ev.type) {
    case "champion_killed": {
      const victimChamp = strField(ev.victim_champ);
      const victim = victimChamp ? titleCase(victimChamp) : nameOf(ev.victim_id, "Champion");
      const killerKind = strField(ev.killer_kind);
      const killer =
        killerKind === "champion"
          ? nameOf(ev.killer_id, "Champion")
          : killerKind === "tower"
            ? "Tower"
            : killerKind === "structure"
              ? "Nexus"
              : killerKind === "minion"
                ? "Minion"
                : killerKind
                  ? titleCase(killerKind)
                  : "Unknown";
      const assistCount = Array.isArray(ev.assists) ? ev.assists.length : 0;
      const team = teamField(ev.killer_team);
      const headline = team === "blue" ? "BLUE KILL" : team === "red" ? "RED KILL" : "CHAMPION DOWN";
      return {
        ...base,
        kind: "kill",
        tone: team ?? "neutral",
        headline,
        detail: `${killer}${assistCount > 0 ? ` +${assistCount}` : ""} → ${victim}`,
        spotlight: true,
        ticker: true,
        priority: 80,
        team,
      };
    }
    case "structure_destroyed": {
      const owner = ev.owner === "blue" ? "blue" : "red";
      const winner = teamField(ev.killer_team);
      if (ev.structure_kind === "nexus") {
        return {
          ...base,
          kind: "nexus",
          tone: winner ?? "gold",
          headline: "NEXUS DESTROYED",
          detail: `${owner === "blue" ? "Blue" : "Red"} nexus falls`,
          spotlight: false,
          ticker: true,
          priority: 100,
          team: winner,
        };
      }
      const lane = strField(ev.lane);
      const tier = strField(ev.tier);
      const isInhibitor = ev.structure_kind === "inhibitor";
      const headline = isInhibitor
        ? winner === "blue" ? "BLUE INHIBITOR DOWN" : winner === "red" ? "RED INHIBITOR DOWN" : "INHIBITOR DOWN"
        : winner === "blue" ? "BLUE TOWER DOWN" : winner === "red" ? "RED TOWER DOWN" : "TOWER DOWN";
      const detail = `${owner === "blue" ? "Blue" : "Red"}${lane ? ` ${lane}` : ""}${isInhibitor ? " inhibitor" : tier ? ` ${tier} tower` : " tower"}`;
      return {
        ...base,
        kind: "tower",
        tone: winner ?? "neutral",
        headline,
        detail,
        spotlight: true,
        ticker: true,
        priority: 70,
        team: winner,
      };
    }
    case "nexus_exposed": {
      const team = teamField(ev.team);
      if (!team) return null;
      const reason = strField(ev.reason);
      return {
        ...base,
        kind: "expose",
        tone: team,
        headline: `${team.toUpperCase()} NEXUS EXPOSED`,
        detail: reason === "sudden_death" ? "Sudden death" : "Inner tower destroyed",
        spotlight: true,
        ticker: true,
        priority: 85,
        team,
      };
    }
    case "pressure_start": {
      return {
        ...base,
        kind: "pressure",
        tone: "gold",
        headline: "PRESSURE CLOCK",
        detail: "Super minions deploy · waves strengthen",
        spotlight: true,
        ticker: true,
        priority: 60,
        team: null,
      };
    }
    case "sudden_death": {
      return {
        ...base,
        kind: "sudden",
        tone: "gold",
        headline: "SUDDEN DEATH",
        detail: "Both nexuses exposed",
        spotlight: true,
        ticker: true,
        priority: 90,
        team: null,
      };
    }
    case "coach_call": {
      const team = teamField(ev.team);
      const kindRaw = strField(ev.kind);
      const allowed: CoachCallKind[] = ["group", "push", "defend", "retreat", "split"];
      const kind = allowed.find((k) => k === kindRaw) ?? null;
      const laneRaw = strField(ev.lane);
      const lane: Lane | null = laneRaw === "top" || laneRaw === "mid" || laneRaw === "bot" ? laneRaw : null;
      const detail = kind ? callLabel(kind, lane) : titleCase(kindRaw ?? "call");
      return {
        ...base,
        kind: "call",
        tone: team ?? "gold",
        headline: team === "red" ? "RED AI CALL" : "COACH CALL",
        detail,
        spotlight: true,
        ticker: false,
        priority: 40,
        team,
      };
    }
    case "objective_killed": {
      const team = teamField(ev.killer_team);
      const name = strField(ev.camp_name) ?? "Objective";
      const buff = strField(ev.team_buff_name);
      const teamGold = numField(ev.team_gold) ?? 0;
      return {
        ...base,
        kind: "objective",
        tone: team ?? "gold",
        headline: `${name.toUpperCase()} SLAIN`,
        detail: `${team ? team.toUpperCase() : "NEUTRAL"}${buff ? ` · ${buff}` : ""}${teamGold > 0 ? ` · +${teamGold}g team` : ""}`,
        spotlight: true,
        ticker: true,
        priority: 78,
        team,
      };
    }
    case "objective_spawn": {
      const name = strField(ev.camp_name) ?? "Objective";
      const first = ev.first === true;
      return {
        ...base,
        kind: "objective",
        tone: "gold",
        headline: first ? "OBJECTIVE SPAWN" : "OBJECTIVE RETURNS",
        detail: `${name} · river pit`,
        spotlight: first,
        ticker: true,
        priority: first ? 55 : 45,
        team: null,
      };
    }
    case "objective_announcement":
    case "camp_spawn":
    case "team_buff_started":
      return null;
    case "camp_killed": {
      const team = teamField(ev.killer_team);
      const name = strField(ev.camp_name) ?? "Camp";
      const killerId = strField(ev.killer_id);
      const gold = numField(ev.gold) ?? 0;
      return {
        ...base,
        kind: "objective",
        tone: team ?? "neutral",
        headline: "JUNGLE CLEAR",
        detail: `${killerId ? nameOf(killerId) : "Champion"} · ${name}${gold > 0 ? ` · +${gold}g` : ""}`,
        spotlight: false,
        ticker: true,
        priority: 35,
        team,
      };
    }
    case "plate_destroyed": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "tower",
        tone: team ?? "neutral",
        headline: "PLATING",
        detail: `${team ? team.toUpperCase() : ""} ${strField(ev.lane) ?? ""} · ${numField(ev.plates_left) ?? 0} plates left · +${numField(ev.gold) ?? 0}g`,
        spotlight: false,
        ticker: true,
        priority: 30,
        team,
      };
    }
    case "first_tower_bonus": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "tower",
        tone: team ?? "gold",
        headline: "FIRST BULWARK",
        detail: `${team ? team.toUpperCase() : ""} +${numField(ev.gold) ?? 0}g · outer tower down`,
        spotlight: true,
        ticker: true,
        priority: 72,
        team,
      };
    }
    case "aspect_gained": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "objective",
        tone: team ?? "gold",
        headline: "ASPECT CLAIMED",
        detail: `${team ? team.toUpperCase() : ""} · ${strField(ev.aspect) ?? "Tide Aspect"} (${numField(ev.aspects) ?? 0}/4)${ev.bonus === true ? " · comeback" : ""}`,
        spotlight: true,
        ticker: true,
        priority: 68,
        team,
      };
    }
    case "tidecall_claimed": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "objective",
        tone: team ?? "gold",
        headline: "TIDECALL",
        detail: `${team ? team.toUpperCase() : ""} complete the aspect cycle`,
        spotlight: true,
        ticker: true,
        priority: 92,
        team,
      };
    }
    case "maelstrom_granted": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "objective",
        tone: team ?? "gold",
        headline: "MAELSTROM",
        detail: `${team ? team.toUpperCase() : ""} · 90s empowered window`,
        spotlight: true,
        ticker: true,
        priority: 76,
        team,
      };
    }
    case "banner_granted": {
      const team = teamField(ev.team);
      return {
        ...base,
        kind: "objective",
        tone: team ?? "gold",
        headline: "COLOSSUS BANNER",
        detail: `${team ? team.toUpperCase() : ""} · ${numField(ev.duration_s) ?? 120}s · ${numField(ev.waves) ?? 2} empowered waves`,
        spotlight: true,
        ticker: true,
        priority: 74,
        team,
      };
    }
    case "overtime_start": {
      return {
        ...base,
        kind: "pressure",
        tone: "gold",
        headline: "OVERTIME",
        detail: "Epics forced alive · damage taken amplified",
        spotlight: true,
        ticker: true,
        priority: 95,
        team: null,
      };
    }
    case "match_end": {
      const winner = ev.winner === "blue" ? "Blue" : ev.winner === "red" ? "Red" : "Draw";
      const reason = typeof ev.reason === "string" ? ev.reason.replaceAll("_", " ") : "full time";
      return {
        ...base,
        kind: "end",
        tone: "gold",
        headline: "FULL TIME",
        detail: `${winner} win · ${reason}`,
        spotlight: false,
        ticker: true,
        priority: 110,
        team: teamField(ev.winner),
      };
    }
    default: {
      if (ev.type === "camp_attack") return null;
      // Graceful forward-compat for future objective messages (fields read defensively).
      if (/objective|epic|dragon|baron|herald/i.test(ev.type)) {
        return {
          ...base,
          kind: "objective",
          tone: "gold",
          headline: titleCase(ev.type.replaceAll("_", " ")),
          detail: "Objective event",
          spotlight: true,
          ticker: true,
          priority: 75,
          team: null,
        };
      }
      return null;
    }
  }
}

/**
 * Walk recent events once backwards to collect the transient spotlight item and the
 * compact ticker, without rebuilding the whole feed on each HUD tick.
 */
export function recentBroadcast(
  events: MobaEvent[],
  frame: MobaFrame | null,
  untilT: number,
  spotlightWindow = 4.8,
  tickerLimit = 3,
): BroadcastFeed {
  const nameById = new Map<string, string>();
  if (frame) {
    for (const c of frame.champions) nameById.set(c.id, titleCase(c.champ));
  }
  const nameOf = (id: unknown, fallback = "Unknown"): string => {
    if (typeof id !== "string" || id.length === 0) return fallback;
    return nameById.get(id) ?? fallback;
  };

  // Upper bound of events with t <= untilT.
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid]!.t <= untilT + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  let idx = lo - 1;
  let scanned = 0;
  const ticker: BroadcastItem[] = [];
  let spotlight: BroadcastItem | null = null;
  while (idx >= 0 && scanned < 900) {
    const ev = events[idx]!;
    const age = untilT - ev.t;
    if (age > spotlightWindow && ticker.length >= tickerLimit) break;
    idx--;
    scanned++;
    const item = buildBroadcastItem(ev, nameOf);
    if (!item) continue;
    if (item.ticker && ticker.length < tickerLimit) ticker.push(item);
    if (item.spotlight && age <= spotlightWindow && age >= -1e-6) {
      if (
        !spotlight ||
        item.t > spotlight.t + 1e-6 ||
        (Math.abs(item.t - spotlight.t) <= 1e-6 && item.priority > spotlight.priority)
      ) {
        spotlight = item;
      }
    }
  }
  return { spotlight, ticker };
}

export interface MatchMeta {
  pressureAt: number;
  hardCap: number;
}

export function matchMetaFromEvents(events: MobaEvent[]): MatchMeta {
  for (const ev of events) {
    if (ev.type === "match_start") {
      const pressureAt = numField(ev.pressure_at) ?? 960;
      const hardCap = numField(ev.hard_cap) ?? Math.max(pressureAt + 240, 1200);
      return { pressureAt, hardCap };
    }
    if (ev.t > 2) break;
  }
  return { pressureAt: 960, hardCap: 1200 };
}

export interface ObjectiveCue {
  label: string;
  tone: "gold" | "blue" | "red" | "neutral";
}

export function objectiveCue(frame: MobaFrame | null, meta: MatchMeta, time: number): ObjectiveCue {
  if (!frame) return { label: "NEXT · PRESSURE CLOCK", tone: "neutral" };
  const blueNexus = frame.structures.find((s) => s.team === "blue" && s.kind === "nexus");
  const redNexus = frame.structures.find((s) => s.team === "red" && s.kind === "nexus");
  const blueOpen = !!blueNexus && blueNexus.alive && blueNexus.exposed;
  const redOpen = !!redNexus && redNexus.alive && redNexus.exposed;
  if (frame.suddenDeath) return { label: "SUDDEN DEATH · NEXUS RACE", tone: "gold" };
  if (blueOpen && redOpen) return { label: "NEXUS RACE · BOTH OPEN", tone: "gold" };
  if (redOpen) return { label: "RED NEXUS OPEN · BLUE CAN CLOSE", tone: "blue" };
  if (blueOpen) return { label: "BLUE NEXUS OPEN · RED CAN CLOSE", tone: "red" };
  if (frame.pressure) {
    const remain = Math.max(0, meta.hardCap - time);
    return { label: `PRESSURE ACTIVE · HARD CAP ${formatClock(remain)}`, tone: "gold" };
  }
  const pendingObjective = (frame.camps ?? [])
    .filter((c) => c.kind === "objective" && !c.alive && c.respawnIn > 0)
    .slice()
    .sort((a, b) => a.respawnIn - b.respawnIn || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
  if (pendingObjective) {
    return {
      label: `NEXT · ${pendingObjective.name.toUpperCase()} ${formatClock(pendingObjective.respawnIn)}`,
      tone: "gold",
    };
  }
  const untilPressure = Math.max(0, meta.pressureAt - time);
  return { label: `NEXT · PRESSURE CLOCK ${formatClock(untilPressure)}`, tone: "gold" };
}

export interface GoldLeadInfo {
  blueShare: number;
  diff: number;
  label: string;
  tone: "blue" | "red" | "neutral";
}

export function goldLeadInfo(blueGold: number, redGold: number): GoldLeadInfo {
  const safeBlue = Math.max(0, blueGold);
  const safeRed = Math.max(0, redGold);
  const total = safeBlue + safeRed;
  if (total <= 1e-6) {
    return { blueShare: 0.5, diff: 0, label: "GOLD EVEN", tone: "neutral" };
  }
  const diff = Math.round(safeBlue - safeRed);
  const blueShare = Math.max(0.03, Math.min(0.97, safeBlue / total));
  if (Math.abs(diff) < 250) {
    return { blueShare, diff, label: "GOLD EVEN", tone: "neutral" };
  }
  const k = (Math.abs(diff) / 1000).toFixed(1);
  const leader = diff > 0 ? "BLUE" : "RED";
  return {
    blueShare,
    diff,
    label: `${leader} +${k}K GOLD`,
    tone: diff > 0 ? "blue" : "red",
  };
}
