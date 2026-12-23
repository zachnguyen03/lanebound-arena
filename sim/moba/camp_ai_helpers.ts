/**
 * Deterministic helpers for champion AI (or tests) to engage neutral camps.
 * Kept separate from sim/moba/ai/** so the AI layer can wire targeting later
 * without duplicating range/target-selection/event logic.
 */
import { farBehind } from "./ai/engage.js";
import { attackInterval, critRoll, dist, passiveFx, type CombatHooks } from "./combat.js";
import { onAttackHit } from "./passives.js";
import { MOBA_MAP } from "./map.js";
import { damageCamp, findCamp } from "./camps.js";
import { locatedEnemies } from "./ai/perception.js";
import type { CampArchetype, MobaCamp, MobaChampion, MobaState, MobaTeam } from "./types.js";
import type { ExtraObjective, ObjectiveScoringHook } from "./ai/objectives.js";

export interface CampTargetOptions {
  /** Include epic river objectives as candidates (default true). */
  includeObjectives?: boolean;
  /** Restrict to specific camp archetypes. */
  archetypes?: readonly CampArchetype[];
}

/** Deterministic nearest living neutral camp within `maxDist` (id tie-break). */
export function pickCampTarget(
  state: MobaState,
  c: MobaChampion,
  maxDist = 12,
  opts: CampTargetOptions = {},
): MobaCamp | null {
  if (!c.alive) return null;
  const includeObjectives = opts.includeObjectives !== false;
  let best: MobaCamp | null = null;
  let bestD = maxDist + 1e-9;
  for (const camp of state.camps ?? []) {
    if (!camp.alive) continue;
    if (!includeObjectives && camp.kind === "objective") continue;
    if (opts.archetypes && !opts.archetypes.includes(camp.archetype)) continue;
    const d = dist(c.x, c.y, camp.x, camp.y);
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && camp.id < best.id)) {
      best = camp;
      bestD = d;
    }
  }
  return best;
}

/**
 * Basic-attack a neutral camp if the champion's auto-attack is ready and the
 * camp is in basic-attack range. Mirrors the AI micro attack contract: uses
 * the champion's crit hash, sets autoCd, damages the camp via `damageCamp` and
 * emits the canonical `basic_attack` event.
 */
export function attackCampWithBasic(
  state: MobaState,
  c: MobaChampion,
  campId: string,
  hooks: CombatHooks,
  purpose = "Jungle",
): boolean {
  if (!c.alive) return false;
  if (state.t < c.autoCd) return false;
  const camp = findCamp(state, campId);
  if (!camp || !camp.alive) return false;
  if (dist(c.x, c.y, camp.x, camp.y) > c.stats.range + 0.35) return false;
  const crit =
    critRoll(state, c.id, camp.id) < c.stats.crit;
  const raw = c.stats.atk * (crit ? 1.75 : 1);
  const before = camp.hp;
  damageCamp(state, camp.id, c.id, raw, "physical", hooks, { isAttack: true });
  const dealt = before - camp.hp;
  onAttackHit(state, c, camp, passiveFx(state, hooks));
  c.autoCd = state.t + attackInterval(state, c);
  hooks.emit("basic_attack", {
    unit_id: c.id,
    team: c.team,
    target_id: camp.id,
    target_kind: camp.kind,
    target_name: camp.name,
    source_x: Number(c.x.toFixed(2)),
    source_y: Number(c.y.toFixed(2)),
    target_x: Number(camp.x.toFixed(2)),
    target_y: Number(camp.y.toFixed(2)),
    crit,
    damage: Number(dealt.toFixed(2)),
  });
  c.intent = purpose;
  return true;
}


export interface JungleChoiceOptions {
  /** Include epic river objectives as candidates (default true). */
  includeObjectives?: boolean;
  /** When true, prefer any living jungle camp before considering river objectives solo. */
  preferCamps?: boolean;
}

/**
 * Deterministic jungle target choice for a champion. Scores own-side camps,
 * buff camps and proximity, then tie-breaks by distance and id. Objective
 * preference is only used when no camp is available (contested/group plays are
 * routed through the team plan rather than solo-jungle target selection).
 */
export function chooseCampForChampion(
  state: MobaState,
  c: MobaChampion,
  opts: JungleChoiceOptions = {},
): MobaCamp | null {
  if (!c.alive) return null;
  // A team far behind does not walk to the river for an objective.
  const includeObjectives = opts.includeObjectives !== false && !farBehind(state, c.team);
  const camps = (state.camps ?? []).filter((camp) => {
    if (!camp.alive) return false;
    if (camp.kind === "objective" && !includeObjectives) return false;
    return true;
  });
  if (camps.length === 0) return null;

  const livingCamps = camps.filter((camp) => camp.kind === "camp");
  const pool = opts.preferCamps && livingCamps.length > 0 ? livingCamps : camps;

  let best: MobaCamp | null = null;
  let bestScore = -Infinity;
  let bestDist = Infinity;
  for (const camp of pool) {
    const d = dist(c.x, c.y, camp.x, camp.y);
    let score = 0;
    if (camp.kind === "camp") {
      score = camp.archetype === "buff" ? 1.18 : 1.0;
      if (camp.side === c.team) score += 0.34;
      score -= d / 55;
    } else {
      const hpPct = camp.hp / Math.max(1, camp.maxHp);
      score = camp.archetype === "leviathan" ? 1.32 : 1.16;
      if (hpPct < 0.82) score += 0.22;
      if (state.champions.some((a) => a.alive && a.team === c.team && a.id !== c.id && dist(a.x, a.y, camp.x, camp.y) <= 10)) {
        score += 0.28;
      }
      score -= d / 60;
    }
    if (
      score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 && d < bestDist - 1e-9) ||
      (Math.abs(score - bestScore) <= 1e-9 && Math.abs(d - bestDist) <= 1e-9 && best && camp.id < best.id)
    ) {
      best = camp;
      bestScore = score;
      bestDist = d;
    }
  }
  return best;
}

function teamCentroid(champions: MobaChampion[], team: MobaTeam): { x: number; y: number } | null {
  let n = 0;
  let x = 0;
  let y = 0;
  for (const c of champions) {
    if (!c.alive || c.team !== team) continue;
    x += c.x;
    y += c.y;
    n += 1;
  }
  return n > 0 ? { x: x / n, y: y / n } : null;
}

/**
 * Production objective-scoring hook passed to `tickMobaAi` in `simulate.ts`:
 *  - surfaces the best living jungle camp for the team's jungler (`jungle` job),
 *  - surfaces the priority river objective for a coherent group/contest window.
 * The hook is pure and deterministic; disabled/no-camp states simply yield [].
 */
export const JUNGLE_OBJECTIVE_HOOK: ObjectiveScoringHook = {
  id: "lanebound-jungle-objectives",
  extraObjectives(ctx): ExtraObjective[] {
    const { state, team, phase } = ctx;
    const out: ExtraObjective[] = [];
    const aliveMine = state.champions.filter((c) => c.alive && c.team === team);
    if (aliveMine.length === 0) return out;

    // 1) River objective window for the team (highest priority).
    const ownNexus = state.structures.find((s) => s.team === team && s.structureKind === "nexus");
    const ownThreat =
      !!ownNexus?.exposed &&
      locatedEnemies(state, team).some((e) => Math.hypot(e.x - ownNexus.x, e.y - ownNexus.y) <= 16);
    if (!ownThreat && aliveMine.length >= 2) {
      const centroid = teamCentroid(state.champions, team) ?? { x: ownNexus?.x ?? MOBA_MAP.width / 2, y: ownNexus?.y ?? MOBA_MAP.height / 2 };
      let objective: MobaCamp | null = null;
      let bestDist = Infinity;
      for (const camp of state.camps ?? []) {
        if (!camp.alive || camp.kind !== "objective") continue;
        const d = Math.hypot(camp.x - centroid.x, camp.y - centroid.y);
        const score = d - (camp.archetype === "leviathan" ? 4 : 0);
        if (score < bestDist - 1e-9 || (Math.abs(score - bestDist) <= 1e-9 && objective && camp.id < objective.id)) {
          objective = camp;
          bestDist = score;
        }
      }
      if (objective) {
        const hpPct = objective.hp / Math.max(1, objective.maxHp);
        let value = objective.archetype === "leviathan" ? 0.88 : 0.78;
        if (hpPct < 0.8) value += 0.1;
        if (phase.phase === "early") value -= 0.08;
        if (phase.phase === "late" || phase.phase === "closeout") value += 0.05;
        value = Math.max(0.05, Math.min(1, value));
        out.push({
          id: objective.id,
          kind: "objective",
          lane: null,
          x: objective.x,
          y: objective.y,
          value,
          reason: `${objective.name} alive (${Math.round(hpPct * 100)}% hp) — river objective window`,
          suggestedJob: "group",
        });
      }
    }

    // 2) Best camp for the jungler (or any living champion if the slot is dead).
    const jungler =
      aliveMine.find((c) => c.slot === "jungle") ??
      aliveMine.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0] ??
      null;
    if (jungler) {
      const camp = chooseCampForChampion(state, jungler, { preferCamps: true, includeObjectives: false });
      if (camp) {
        out.push({
          id: camp.id,
          kind: "camp",
          lane: null,
          x: camp.x,
          y: camp.y,
          value: camp.archetype === "buff" ? 0.62 : 0.48,
          reason: `clear ${camp.name} (${Math.round(camp.hp)}/${camp.maxHp} hp, ${camp.side} side)`,
          suggestedJob: "jungle",
        });
      }
    }
    return out;
  },
};
