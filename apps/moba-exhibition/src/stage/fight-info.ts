/**
 * The words and numbers of a fight: damage numbers, crowd-control marks and ult names. A function
 * of the replay, the time and the playback speed alone, so seeking gives the same picture.
 */
import type { MobaEvent, MobaFrame, MobaTeam } from "@sim/moba/index";
import { KITS, type AbilityDef } from "../../../../data/champions/kits.js";
import { frameIndexAt } from "../model";
import { seenEnemies } from "./fog";
import { eventIndexAt, replayPaths } from "./sampling";

/** Hits on one champion within this long add up to one number (match seconds, up to 2x). */
const SUM_S = 0.5;
/** How much longer a number stays, rising and fading. */
const TAIL_S = 0.4;
/** Ult names last at least this long, and this much longer per step of speed. */
const ULT_S = 1.5;
const ULT_PER_SPEED = 0.6;
/** Longer than any crowd control lasts. */
const CC_LOOKBACK_S = 5;
/** Strongest first. Weaken is a debuff, not crowd control, and gets no mark. */
export const CC_WORDS = ["stun", "root", "silence", "slow"] as const;
export type Cc = (typeof CC_WORDS)[number];

export interface DamageNumber {
  id: string;
  value: number;
  /** 0 when it appears, 1 when it is gone. */
  k: number;
  /** Alternates from one number to the next, so two on one champion do not print over each other. */
  side: 0 | 1;
}

export interface FightInfo {
  numbers: DamageNumber[];
  /** Champion id to the strongest crowd control it is under, and since when (match seconds). */
  marks: Map<string, { kind: Cc; age: number }>;
  /** Champion id to the ult it just cast, and for how long (match seconds). */
  ults: Map<string, { name: string; age: number }>;
}

/** As the sim applies it (combat.ts applyAbilityPayload). */
function ccSeconds(kind: Cc, ab: AbilityDef): number {
  // ponytail: the longest authored duration under the sim's cap; a skill with two kinds of control
  // shows both for the longer one. The frames would have to carry statuses to do better.
  const authored = Math.max(0, ...(ab.cc ?? []).map((c) => c.duration_s));
  if (kind === "slow") return ab.slow?.duration_s ?? Math.min(2, authored);
  return Math.min(kind === "root" ? 1.8 : 1.6, authored);
}

export function fightInfo(frames: MobaFrame[], events: MobaEvent[], time: number, speed: number, fog: MobaTeam | null): FightInfo {
  /** Whether the viewer was shown this champion at `t`. */
  const knew = (id: string, own: boolean, t: number) => !fog || own || seenEnemies(frames[frameIndexAt(frames, t + 1e-6)]!, fog).has(id);

  const numbers: DamageNumber[] = [];
  // Slower to add up and to leave at 4x and 8x, or they flicker past unread.
  const pace = Math.max(1, speed / 2);
  const sum = SUM_S * pace;
  const tail = TAIL_S * pace;
  const paths = replayPaths(frames);
  for (const c of frames[0]!.champions) {
    const path = paths.champions.get(c.id);
    if (!path) continue;
    // Fixed slices of time, so no number depends on where playback started.
    const slices = new Map<number, { value: number; first: number }>();
    let lo = 0;
    let hi = path.hitT.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (path.hitT[mid]! < time - sum * 2 - tail) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < path.hitT.length && path.hitT[i]! <= time + 1e-6; i++) {
      const t = path.hitT[i]!;
      const n = Math.floor(t / sum + 1e-6);
      if (time >= (n + 1) * sum + tail || !knew(c.id, c.team === fog, t)) continue;
      const slice = slices.get(n) ?? { value: 0, first: t };
      slice.value += path.hitHp[i]!;
      slices.set(n, slice);
    }
    for (const [n, { value, first }] of slices) {
      const k = Math.max(0, time - first) / ((n + 1) * sum + tail - first);
      numbers.push({ id: c.id, value: Math.round(value), k, side: (n % 2) as 0 | 1 });
    }
  }

  const marks: FightInfo["marks"] = new Map();
  const ults = new Map<string, { name: string; age: number }>();
  const ultS = Math.max(ULT_S, ULT_PER_SPEED * speed);
  for (let i = eventIndexAt(events, time - Math.max(CC_LOOKBACK_S, ultS)); i < events.length; i++) {
    const e = events[i]!;
    if (e.t > time + 1e-6) break;
    const age = time - e.t;
    if (e.type === "ability_cast") {
      const id = e.unit_id as string;
      if (e.skill === "R" && age < ultS && knew(id, e.team === fog, e.t)) ults.set(id, { name: e.skill_id as string, age });
    } else if (e.type === "ability_hit" && e.target_kind === "champion") {
      const id = e.target_id as string;
      const ab = KITS[e.source_champ as string]?.[e.skill as "Q"];
      if (!ab || !knew(id, e.source_team !== fog, e.t)) continue;
      for (const kind of CC_WORDS) {
        if (!(e.cc as string[]).includes(kind) || age >= ccSeconds(kind, ab)) continue;
        const held = marks.get(id);
        if (!held || CC_WORDS.indexOf(kind) <= CC_WORDS.indexOf(held.kind)) marks.set(id, { kind, age });
      }
    } else if (e.type === "champion_killed") {
      marks.delete(e.victim_id as string);
    }
  }
  return { numbers, marks, ults };
}
