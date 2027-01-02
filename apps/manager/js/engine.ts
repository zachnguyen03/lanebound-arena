// Full match engine adapter: career lineups -> a points-mode Lanebound MatchConfig -> simulate() -> the
// career's match summary. Same seed and inputs give the same summary; summary.config replays the match.
import { simulate } from "@sim/simulate";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "@sim/cadence";
import type { ArenaEffectId, MatchConfig, SideConfig, Slot, Tactics } from "@sim/types";
import type { CardSpec } from "@sim/cards";
import type { Doctrine, RoleDuty, SideStrategy, StrategyRule, TeamfightBlueprint } from "@sim/strategy";
import { compFitScore, counterRelation, doctrineToPreset } from "@sim/strategy";
import { extractFightDiagnostics } from "@sim/diagnostics";
import { RULE_BY_ID, defaultAiRules, doctrineOfPlan } from "./strategy.js";
import {
  SIM_ATTRS, rngFrom, formRoll, simPlayer, ROLE_MEANS, CLASS_MEANS, CLASS_RATING_PROFILES, classMeans, classRatingProfile, rate,
  BASE_MODS, KIT_OVERRIDES, CLASS_DMG, CHAMP_DMG, kitPatch, effectiveChamp,
  type EnginePlayer, type Line, type ClassMean, type ChampPatchMod,
} from "./engine-math.js";

export {
  SIM_ATTRS, rngFrom, formRoll, simPlayer, ROLE_MEANS, CLASS_MEANS, CLASS_RATING_PROFILES, classMeans, classRatingProfile, rate,
  BASE_MODS, KIT_OVERRIDES, CLASS_DMG, CHAMP_DMG, kitPatch, effectiveChamp,
  type EnginePlayer, type Line, type ClassMean, type ChampPatchMod,
};
export { DEFAULT_RATING_SHRINK_K, RATING_CENTER, shrinkRating, shrinkRatingSum } from "./engine-math.js";

const ROLES = ["Top", "Jungle", "Mid", "Carry", "Support"];
const SLOTS = ["top", "jungle", "mid", "adc", "support"] as const;
const POSTURE: Record<string, number> = { aggressive: 1, balanced: 0, defensive: -1 };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Plan {
  name?: string;
  preset?: Tactics["preset"];
  doctrine?: Doctrine;
  posture?: string;
  focus?: string;
  protect?: boolean;
  combo?: Tactics["combo_style"];
  duties?: Partial<Record<Slot, RoleDuty>>;
  blueprint?: TeamfightBlueprint;
  rules?: Array<string | StrategyRule>;
}
/** Loaded Tactic Cards (js/cards.js cardSpec): the sim spec plus rarity and the holder's id. */
export type TeamCard = CardSpec & { rarity?: string; pid?: string | null; passive?: true };
export interface EngineTeam { name: string; ai?: boolean; plan?: Plan; coach?: number; lineup: EnginePlayer[]; cards?: TeamCard[] }
export interface Opts { stakes?: number; attr_scaling?: MatchConfig["attr_scaling"]; milestones?: MatchConfig["milestones"] | false; patch?: Record<string, ChampPatchMod>; arena?: ArenaEffectId }

/** S3 shrink arm: attr_scaling coefficients at 0.5x (chosen from the 30-gap sweep). */
export const ATTR_SCALING_HALF = {
  aim: 0.045, execution: 0.11, decision: 0.09, teamwork: 0.055, positioning: 0.09, reflexes: 0.045, teamwork_in: 0.055,
};

/** Career game plan -> sim tactics. Team mean Aggression nudges the posture by one step at most. */
export function simTactics(plan: Plan = {}, lineup: EnginePlayer[]): Tactics {
  const agg = lineup.reduce((n, p) => n + Number(p.aggression), 0) / lineup.length;
  const focus = plan.focus && plan.focus !== "auto" ? SLOTS[ROLES.indexOf(plan.focus)] : undefined;
  const doctrine = doctrineOfPlan(plan) as Doctrine;
  return {
    preset: doctrineToPreset(doctrine),
    aggression: clamp(Math.round((POSTURE[plan.posture ?? "balanced"] ?? 0) + (agg - 60) / 20), -1, 1) as Tactics["aggression"],
    protect_the_carry: plan.protect ?? true,
    combo_style: plan.combo ?? (doctrine === "siege" ? "hold_R" : "auto"),
    focus: focus ?? "auto",
  };
}

function resolveRules(rules: Plan["rules"], doctrine: Doctrine, isAi?: boolean): StrategyRule[] {
  if (rules && rules.length > 0) {
    return rules
      .map((r) => (typeof r === "string" ? (RULE_BY_ID[r] as StrategyRule | undefined) : r))
      .filter((r): r is StrategyRule => Boolean(r));
  }
  return isAi ? (defaultAiRules(doctrine) as StrategyRule[]) : [];
}

export function simStrategy(t: EngineTeam): SideStrategy {
  const plan = t.plan ?? {};
  const tac = simTactics(plan, t.lineup);
  const doctrine = doctrineOfPlan(plan) as Doctrine;
  const clone = <T>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  return {
    doctrine,
    aggression: tac.aggression,
    focus: tac.focus ?? "auto",
    protect_the_carry: tac.protect_the_carry,
    combo_style: tac.combo_style,
    duties: { ...(plan.duties ?? {}) },
    ...(plan.blueprint ? { blueprint: clone(plan.blueprint) } : {}),
    rules: clone(resolveRules(plan.rules, doctrine, t.ai)),
    ...(t.ai ? { ai_react: { rating: t.coach ?? 10 } } : {}),
  };
}

export function matchConfig(teamA: EngineTeam, teamB: EngineTeam, seed: number, opts: Opts = {}): MatchConfig {
  const rng = rngFrom(seed);
  const side = (t: EngineTeam): SideConfig => ({
    players: t.lineup.map((p) => simPlayer(p, formRoll(p, rng, opts.stakes), t.coach)),
    picks: t.lineup.map((p) => p.champ),
    tactics: simTactics(t.plan, t.lineup),
  });
  return {
    seed, blue: side(teamA), red: side(teamB), objectives: { mode: "points" }, teamfight: { ...TEAMFIGHT_R3 }, attr_scaling: opts.attr_scaling ?? ATTR_SCALING_HALF,
    ...(opts.milestones === false ? {} : { milestones: opts.milestones ?? true }),
    constants: { ...SANDBOX_CONSTANTS }, kit_patch: kitPatch(opts.patch), ai_enabled: true, draft_mode: "fixed", forced_clock_end: false,
    ...(opts.arena && opts.arena !== "sanctum" ? { arena_effect: opts.arena } : {}),
    strategy: { blue: simStrategy(teamA), red: simStrategy(teamB), live_orders: [] },
    ...(teamA.cards?.length || teamB.cards?.length ? { cards: { blue: teamA.cards ?? [], red: teamB.cards ?? [] } } : {}),
  };
}

export type Ev = { t: number; type: string; side: number; [k: string]: unknown };

/** Convert a completed SimulateResult into the career match summary. */
export function summarizeSim(r: ReturnType<typeof simulate>, teamA: EngineTeam, teamB: EngineTeam, config: MatchConfig) {
  const st = r.state;
  const idx = (uid: unknown) => {
    const [team, slot] = String(uid).split(":");
    const si = SLOTS.indexOf(slot as (typeof SLOTS)[number]);
    if (si < 0 || (team !== "blue" && team !== "red")) return -1; // decoys / non-roster
    return (team === "red" ? 5 : 0) + si;
  };
  const sideOf = (team: unknown) => (team === "red" ? 1 : 0);
  const players: Line[] = [teamA, teamB].flatMap((t, side) => t.lineup.map((p, i) => ({
    pid: p.id, name: p.name, side, role: ROLES[i]!, champ: p.champ, level: st.units[side * 5 + i]?.level ?? 1,
    k: 0, d: 0, a: 0, obj: Math.round(r.player_stats?.[side * 5 + i]?.zone_seconds ?? 0), dmg: 0, taken: 0, heal: 0, share: 0, rating: 0, sp: 0, sd: 0, anc: 0,
  })));
  const sweeps = [0, 0], anchored: Record<string, number> = {};
  const kills = [0, 0], caps = [0, 0], split = [{ kills: 0, obj: 0 }, { kills: 0, obj: 0 }], score = [0, 0];
  const events: Ev[] = [], timeline = [{ t: 0, s: [0, 0] }], streak = Array(10).fill(0), dead = Array(10).fill(false);
  const point = (side: number, part: "kills" | "obj", t: number, n = 1) => { split[side]![part] += n; score[side]! += n; timeline.push({ t, s: [...score] }); };
  for (const e of r.events) {
    const t = Math.round(e.t * 10) / 10;
    switch (e.type) {
      case "hit": {
        const dm = Number(e.mitigated) || 0;
        const si = idx(e.source_id), ti = idx(e.target_id);
        if (si >= 0) players[si]!.dmg += dm;
        if (ti >= 0) players[ti]!.taken += dm;
        break;
      }
      case "heal": {
        const si = idx(e.source_id);
        if (si >= 0) players[si]!.heal += Number(e.applied) || 0;
        break;
      }
      case "respawn": {
        const i = idx(e.unit_id);
        if (i >= 0) dead[i] = false;
        break;
      }
      case "death": {
        const v = idx(e.unit_id);
        if (v < 0) break; // decoy / non-roster
        const vs = v < 5 ? 0 : 1;
        players[v]!.d++; dead[v] = true;
        if (!e.killer_id) { events.push({ t, type: "death", side: vs, v: players[v]!.pid }); streak[v] = 0; break; }
        const k = idx(e.killer_id), side = 1 - vs, as = ((e.assists as string[]) ?? []).map(idx).filter((i) => i >= 0 && i !== k);
        if (k >= 0) players[k]!.k++;
        for (const i of as) players[i]!.a++;
        if (k >= 0) {
          events.push({ t, type: "kill", side, k: players[k]!.pid, v: players[v]!.pid, a: as.map((i) => players[i]!.pid), kc: players[k]!.champ, vc: players[v]!.champ,
            fb: kills[0]! + kills[1]! === 0, shutdown: streak[v] >= 3, streak: ++streak[k] });
          kills[side]!++;
        }
        streak[v] = 0;
        if (dead.slice(vs * 5, vs * 5 + 5).every(Boolean)) events.push({ t, type: "ace", side });
        break;
      }
      case "takedown_score": point(sideOf(e.team), "kills", t); break;
      case "zone_tick": point(sideOf(e.team), "obj", t, Number(e.pts ?? 1)); events.push({ t, type: "majority", side: sideOf(e.team) }); break;
      case "claim_award": point(sideOf(e.team), "obj", t, 1 + Number(e.score_bonus ?? 0)); events.push({ t, type: "claim", side: sideOf(e.team) }); break;
      case "point_capture": caps[sideOf(e.team)]!++; events.push({ t, type: "capture", side: sideOf(e.team), point: e.point }); break;
      case "spree": {
        const i = idx(e.unit_id);
        if (i >= 0) players[i]!.sp++;
        break;
      }
      case "shutdown": {
        const k = idx(e.killer_id);
        if (k >= 0) players[k]!.sd++;
        point(sideOf(String(e.killer_id).split(":")[0]), "kills", t);
        break;
      }
      case "sweep": sweeps[sideOf(e.team)]!++; point(sideOf(e.team), "obj", t); events.push({ t, type: "sweep", side: sideOf(e.team) }); break;
      case "anchor_start": anchored[String(e.unit_id)] = e.t; break;
      case "anchor_end": {
        const i = idx(e.unit_id);
        if (i >= 0) players[i]!.anc += e.t - (anchored[String(e.unit_id)] ?? e.t);
        delete anchored[String(e.unit_id)];
        break;
      }
      case "card_fire": {
        const side = sideOf(e.team);
        const oi = idx(e.owner);
        if (oi >= 0) {
          events.push({
            t, type: "card", side, id: e.card_id, pid: players[oi]!.pid,
            ...(e.score ? { score: e.score } : {}),
            ...(e.enemy_score ? { enemy_score: e.enemy_score } : {}),
          });
        }
        for (let i = 0; i < Number(e.score ?? 0); i++) point(side, "obj", t);
        for (let i = 0; i < Number(e.enemy_score ?? 0); i++) point(1 - side, "obj", t);
        break;
      }
      case "card_fail": {
        const oi = idx(e.owner);
        if (oi >= 0) events.push({
          t, type: "card_fail", side: sideOf(e.team), id: e.card_id, pid: players[oi]!.pid,
          ...(e.enemy_score ? { enemy_score: e.enemy_score } : {}),
        });
        for (let i = 0; i < Number(e.enemy_score ?? 0); i++) point(1 - sideOf(e.team), "obj", t);
        break;
      }
      case "strategy_shift": {
        events.push({ t, type: "strategy_shift", side: sideOf(e.team), source: e.source, doctrine: e.doctrine, label: e.label ?? null });
        break;
      }
      case "strategy_shout": {
        events.push({ t, type: "strategy_shout", side: sideOf(e.team), shout: e.shout, focus: e.focus ?? null });
        break;
      }
    }
  }
  for (const [u, t0] of Object.entries(anchored)) {
    const i = idx(u);
    if (i >= 0) players[i]!.anc += st.t - t0;
  }
  for (const x of players) for (const f of ["dmg", "taken", "heal", "anc"] as const) x[f] = Math.round(x[f]);
  const winner = st.winner === "red" ? 1 : st.winner === "blue" ? 0 : st.score_red > st.score_blue ? 1 : 0;
  const duration = Math.round(st.t * 10) / 10, mvp = rate(players, winner, duration);
  const at60 = timeline.filter((x) => x.t <= 60).at(-1)!.s;
  const strat = config.strategy ? {
    start: [config.strategy.blue.doctrine, config.strategy.red.doctrine] as [Doctrine, Doctrine],
    end: [st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine] as [Doctrine, Doctrine],
    compFit: [compFitScore(config.blue.picks, st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine), compFitScore(config.red.picks, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine)] as [number, number],
    counterStart: counterRelation(config.strategy.blue.doctrine, config.strategy.red.doctrine),
    counterEnd: counterRelation(st.strategy?.sides.blue.doctrine ?? config.strategy.blue.doctrine, st.strategy?.sides.red.doctrine ?? config.strategy.red.doctrine),
    shifts: events.filter((e) => e.type === "strategy_shift").length,
    shouts: events.filter((e) => e.type === "strategy_shout").length,
  } : null;
  const diag = extractFightDiagnostics(r.events, config);
  return {
    winner, duration, score: [st.score_blue, st.score_red], split, caps, kills, fbSide: events.find((e) => e.type === "kill")?.side ?? -1,
    endReason: st.end_reason === "first_to_10" ? "score" : st.end_reason ?? "", players, mvp, sd60: at60[0]! - at60[1]!, timeline, events, config, sweeps, strategy: strat,
    diagnostics: [diag.blue, diag.red] as [typeof diag.blue, typeof diag.red],
  };
}

/** Run one game on the Lanebound sim and convert it to the career summary. Blue = teamA = side 0. */
export function runFull(teamA: EngineTeam, teamB: EngineTeam, seed: number, opts: Opts = {}) {
  const config = matchConfig(teamA, teamB, seed, opts);
  return summarizeSim(simulate(config), teamA, teamB, config);
}

/** Re-simulate an existing MatchConfig (e.g. after live coaching orders) and rebuild the summary. */
export function resummarizeConfig(config: MatchConfig, teamA: EngineTeam, teamB: EngineTeam) {
  return summarizeSim(simulate(config), teamA, teamB, config);
}
