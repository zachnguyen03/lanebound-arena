/**
 * Post-fight tactical diagnostics derived purely from SimEvent[].
 * Pure, deterministic, read-only over events (zero mutation, zero RNG).
 */
import { CHAMPIONS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import { resolveBlueprint, type ResolvedBlueprint } from "./strategy.js";
import type { MatchConfig, SimEvent, Slot, Team } from "./types.js";

export interface SideFightDiagnostics {
  avg_allies_hit_per_enemy_aoe: number;
  ult_overlaps: number;
  ult_combos_landed: number;
  deaths_holding_r: number;
  carry_pressure_s: number;
  peel_saves: number;
  focus_convergence_pct: number;
}

export interface MatchFightDiagnostics {
  blue: SideFightDiagnostics;
  red: SideFightDiagnostics;
}

const SLOTS: readonly Slot[] = ["top", "jungle", "mid", "adc", "support"];
const SLOT_SET = new Set<string>(SLOTS);
const AOE_SHAPES = new Set<string>([
  "line",
  "cone",
  "cone_target",
  "circle_point",
  "circle_target",
  "circle_self",
  "circle_ally",
]);

const ALL_R_SKILL_NAMES = new Set<string>();
const R_CD_BY_SKILL_NAME = new Map<string, number>();
const AOE_SKILL_NAMES = new Set<string>();

for (const kit of Object.values(KITS)) {
  ALL_R_SKILL_NAMES.add(kit.R.name);
  R_CD_BY_SKILL_NAME.set(kit.R.name, kit.R.CD_s);
  for (const key of ["Q", "W", "R"] as const) {
    const ab = kit[key];
    if ((ab.radius !== undefined && ab.radius > 0) || AOE_SHAPES.has(ab.shape)) {
      AOE_SKILL_NAMES.add(ab.name);
    }
  }
}

function unitTeam(id: unknown): Team | null {
  if (typeof id !== "string") return null;
  if (id.startsWith("blue:")) return "blue";
  if (id.startsWith("red:")) return "red";
  return null;
}

function unitSlot(id: unknown): Slot | null {
  if (typeof id !== "string") return null;
  const idx = id.indexOf(":");
  if (idx < 0) return null;
  const s = id.slice(idx + 1);
  return SLOT_SET.has(s) ? (s as Slot) : null;
}

function isChampUnit(id: unknown): id is string {
  return unitTeam(id) !== null && unitSlot(id) !== null;
}

interface HitRecord {
  t: number;
  source_id: string;
  target_id: string;
  skill_id: string;
  mitigated: number;
}

interface CastRecord {
  t: number;
  unit_id: string;
  skill_id: string;
}

interface CcWindow {
  start: number;
  end: number;
}

const LOCK_OR_ROOT_KINDS = new Set<string>([
  "stun",
  "root",
  "knockup",
  "taunt",
  "fear",
  "suppress",
  "charm",
  "petrify",
  "pair_chain",
  "cage_leash",
]);

function isLockOrRootStatus(e: SimEvent): boolean {
  const kind = typeof e.kind === "string" ? e.kind.toLowerCase() : "";
  if (kind === "slow") return false;
  const cat = typeof e.category === "string" ? e.category.toLowerCase() : "";
  return cat === "lock" || cat === "bind" || LOCK_OR_ROOT_KINDS.has(kind);
}

/**
 * Extract post-fight tactical diagnostics for both teams from a completed match's SimEvent[].
 */
export function extractFightDiagnostics(
  events: readonly SimEvent[],
  config?: MatchConfig,
): MatchFightDiagnostics {
  const unitChamp = new Map<string, string>();
  if (config) {
    for (let i = 0; i < SLOTS.length; i++) {
      const slot = SLOTS[i]!;
      const bPick = config.blue.picks[i];
      const rPick = config.red.picks[i];
      if (bPick) unitChamp.set(`blue:${slot}`, bPick);
      if (rPick) unitChamp.set(`red:${slot}`, rPick);
    }
    if (config.unit_overrides) {
      for (const [uid, ov] of Object.entries(config.unit_overrides)) {
        if (ov?.champ) unitChamp.set(uid, ov.champ);
      }
    }
  }

  const blueprints: Record<Team, ResolvedBlueprint | null> = {
    blue: config?.strategy?.blue
      ? resolveBlueprint(config.strategy.blue.doctrine, config.strategy.blue.blueprint, {
          duties: config.strategy.blue.duties,
          protect_the_carry: config.strategy.blue.protect_the_carry,
        })
      : null,
    red: config?.strategy?.red
      ? resolveBlueprint(config.strategy.red.doctrine, config.strategy.red.blueprint, {
          duties: config.strategy.red.duties,
          protect_the_carry: config.strategy.red.protect_the_carry,
        })
      : null,
  };

  const isUltCast = (unitId: string, skillId: string): boolean => {
    const champ = unitChamp.get(unitId);
    if (champ && KITS[champ]) {
      return KITS[champ]!.R.name === skillId;
    }
    return ALL_R_SKILL_NAMES.has(skillId);
  };

  const isMeleeOrDiver = (unitId: string): boolean => {
    const champ = unitChamp.get(unitId);
    if (champ && CHAMPIONS[champ]) {
      const def = CHAMPIONS[champ]!;
      return (
        def.l1.range <= 2.5 ||
        def.class === "Assassin" ||
        def.class === "Fighter" ||
        def.class === "Tank"
      );
    }
    const slot = unitSlot(unitId);
    return slot === "top" || slot === "jungle" || slot === "support";
  };

  const rMinLevel = config?.teamfight?.r_min_level ?? 5;
  const rCdMult = config?.teamfight?.r_cd_mult ?? 1;

  // Pre-index relevant event subsets in a single pass
  const hitsBySourceSkill = new Map<string, HitRecord[]>();
  const aoeCastsByTeam: Record<Team, CastRecord[]> = { blue: [], red: [] };
  const rCastsByTeam: Record<Team, CastRecord[]> = { blue: [], red: [] };
  const ccWindowsByTarget = new Map<string, CcWindow[]>();
  const unitLevel = new Map<string, number>();
  const lastRCastT = new Map<string, number>();
  const lastRSkill = new Map<string, string>();

  if (config?.unit_overrides) {
    for (const [uid, ov] of Object.entries(config.unit_overrides)) {
      if (typeof ov?.level === "number") unitLevel.set(uid, ov.level);
    }
  }

  const deathsHoldingR: Record<Team, number> = { blue: 0, red: 0 };
  const peelSaves: Record<Team, number> = { blue: 0, red: 0 };
  const carryPressureBuckets: Record<Team, Set<number>> = {
    blue: new Set<number>(),
    red: new Set<number>(),
  };

  // Fight windows for focus_convergence_pct
  const fightRatios: Record<Team, number[]> = { blue: [], red: [] };
  let activeFightId: string | null = null;
  let lastCombatHitT = -Infinity;
  let windowDmg: Record<Team, Map<string, number>> = {
    blue: new Map<string, number>(),
    red: new Map<string, number>(),
  };

  const flushFightWindow = () => {
    for (const team of ["blue", "red"] as const) {
      const map = windowDmg[team];
      if (map.size === 0) continue;
      let total = 0;
      let max = 0;
      for (const v of map.values()) {
        total += v;
        if (v > max) max = v;
      }
      if (total > 0) {
        fightRatios[team].push(max / total);
      }
    }
    windowDmg = {
      blue: new Map<string, number>(),
      red: new Map<string, number>(),
    };
  };

  const hasWindowDmg = (): boolean => windowDmg.blue.size > 0 || windowDmg.red.size > 0;

  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const t = e.t;

    if (e.type === "level_up") {
      const uid = e.unit_id;
      const lvl = e.new_level;
      if (typeof uid === "string" && typeof lvl === "number") {
        unitLevel.set(uid, lvl);
      }
    } else if (e.type === "status_apply") {
      if (isLockOrRootStatus(e) && typeof e.target_id === "string") {
        const dur = typeof e.applied_duration === "number" ? e.applied_duration : 0;
        if (dur > 0) {
          let list = ccWindowsByTarget.get(e.target_id);
          if (!list) {
            list = [];
            ccWindowsByTarget.set(e.target_id, list);
          }
          list.push({ start: t, end: t + dur });
        }
      }
    } else if (e.type === "cast_start") {
      const uid = e.unit_id;
      const skillId = e.skill_id;
      if (typeof uid === "string" && typeof skillId === "string" && isChampUnit(uid)) {
        const team = unitTeam(uid)!;
        if (AOE_SKILL_NAMES.has(skillId)) {
          aoeCastsByTeam[team].push({ t, unit_id: uid, skill_id: skillId });
        }
        if (isUltCast(uid, skillId)) {
          rCastsByTeam[team].push({ t, unit_id: uid, skill_id: skillId });
          lastRCastT.set(uid, t);
          lastRSkill.set(uid, skillId);
        }
      }
    } else if (e.type === "hit") {
      if (e.miss === true) continue;
      const src = e.source_id;
      const tgt = e.target_id;
      const skillId = e.skill_id;
      if (typeof src !== "string" || typeof tgt !== "string" || typeof skillId !== "string") {
        continue;
      }
      const srcTeam = unitTeam(src);
      const tgtTeam = unitTeam(tgt);
      const mitigated = typeof e.mitigated === "number" ? e.mitigated : 0;

      if (srcTeam && tgtTeam && srcTeam !== tgtTeam) {
        const key = `${src}|${skillId}`;
        let list = hitsBySourceSkill.get(key);
        if (!list) {
          list = [];
          hitsBySourceSkill.set(key, list);
        }
        list.push({ t, source_id: src, target_id: tgt, skill_id: skillId, mitigated });

        // Carry pressure: enemy melee/diver hits on our adc (deduped in 0.5s buckets)
        if (tgt === `${tgtTeam}:adc` && isMeleeOrDiver(src)) {
          carryPressureBuckets[tgtTeam].add(Math.floor(t * 2));
        }

        // Focus convergence: group damaging hits into fight windows
        if (mitigated > 0 && isChampUnit(tgt)) {
          if (lastCombatHitT !== -Infinity && t - lastCombatHitT > 4.0 + 1e-9 && hasWindowDmg()) {
            flushFightWindow();
            activeFightId = null;
          }
          const map = windowDmg[srcTeam];
          map.set(tgt, (map.get(tgt) ?? 0) + mitigated);
          lastCombatHitT = t;
        }
      }
    } else if (e.type === "fight_call") {
      const fid = typeof e.fight_id === "string" ? e.fight_id : null;
      if (fid && fid !== activeFightId) {
        if (hasWindowDmg()) {
          flushFightWindow();
        }
        activeFightId = fid;
      }
    } else if (e.type === "peel_start") {
      const peelerTeam = unitTeam(e.peeler_id);
      if (peelerTeam) {
        peelSaves[peelerTeam] += 1;
      }
    } else if (e.type === "death") {
      const uid = e.unit_id;
      if (typeof uid === "string" && isChampUnit(uid)) {
        const team = unitTeam(uid)!;
        const lvl = unitLevel.get(uid) ?? 1;
        if (lvl >= rMinLevel) {
          const champ = unitChamp.get(uid);
          const baseCd: number =
            (champ ? KITS[champ]?.R.CD_s : undefined) ??
            (lastRSkill.has(uid) ? R_CD_BY_SKILL_NAME.get(lastRSkill.get(uid)!) : undefined) ??
            45;
          const rCd = baseCd * rCdMult;
          const lastR = lastRCastT.get(uid) ?? -Infinity;
          if (t - lastR >= rCd - 1e-9) {
            deathsHoldingR[team] += 1;
          }
        }
      }
    }
  }

  if (hasWindowDmg()) {
    flushFightWindow();
  }

  const computeSide = (team: Team): SideFightDiagnostics => {
    const opp: Team = team === "blue" ? "red" : "blue";
    const bp = blueprints[team];

    // 1. avg_allies_hit_per_enemy_aoe
    let totalAlliesHit = 0;
    let aoeCastsWithHit = 0;
    for (const cast of aoeCastsByTeam[opp]) {
      const hits = hitsBySourceSkill.get(`${cast.unit_id}|${cast.skill_id}`);
      if (!hits) continue;
      const alliesHit = new Set<string>();
      for (let j = 0; j < hits.length; j++) {
        const h = hits[j]!;
        if (h.t < cast.t - 1e-9) continue;
        if (h.t > cast.t + 1.5 + 1e-9) break;
        if (unitTeam(h.target_id) === team && isChampUnit(h.target_id)) {
          alliesHit.add(h.target_id);
        }
      }
      if (alliesHit.size >= 1) {
        totalAlliesHit += alliesHit.size;
        aoeCastsWithHit += 1;
      }
    }
    const avgAlliesHit = aoeCastsWithHit > 0 ? totalAlliesHit / aoeCastsWithHit : 0;

    // 2. ult_overlaps & 3. ult_combos_landed
    const teamRs = rCastsByTeam[team];
    let ultOverlaps = 0;
    let ultCombosLanded = 0;

    for (let i = 0; i < teamRs.length; i++) {
      const curr = teamRs[i]!;
      const currSlot = unitSlot(curr.unit_id);
      const currOrder = bp && currSlot ? bp.slots[currSlot] : null;
      const isSyncPolicy = currOrder?.ult === "sync_ally" && currOrder.sync_slot !== null;
      const syncSlot = isSyncPolicy ? currOrder.sync_slot : null;

      // Check overlaps with prior allied R casts within 1.5s
      for (let k = i - 1; k >= 0; k--) {
        const prev = teamRs[k]!;
        if (curr.t - prev.t > 1.5 + 1e-9) break;
        if (prev.unit_id === curr.unit_id) continue;
        const prevSlot = unitSlot(prev.unit_id);
        if (syncSlot !== null && prevSlot === syncSlot) continue;
        ultOverlaps += 1;
      }

      // Check ult_combos_landed: (b) sync_ally within prior 2.0s
      let comboHit = false;
      if (syncSlot !== null) {
        for (let k = i - 1; k >= 0; k--) {
          const prev = teamRs[k]!;
          if (curr.t - prev.t > 2.0 + 1e-9) break;
          if (unitSlot(prev.unit_id) === syncSlot) {
            comboHit = true;
            break;
          }
        }
      }

      // Check ult_combos_landed: (a) hit an enemy with an active Lock/Root status_apply
      if (!comboHit) {
        const hits = hitsBySourceSkill.get(`${curr.unit_id}|${curr.skill_id}`);
        if (hits) {
          for (let j = 0; j < hits.length; j++) {
            const h = hits[j]!;
            if (h.t < curr.t - 1e-9) continue;
            if (h.t > curr.t + 1.5 + 1e-9) break;
            if (unitTeam(h.target_id) !== opp) continue;
            const wins = ccWindowsByTarget.get(h.target_id);
            if (!wins) continue;
            for (let w = 0; w < wins.length; w++) {
              const win = wins[w]!;
              if (h.t >= win.start - 1e-9 && h.t <= win.end + 1e-9) {
                comboHit = true;
                break;
              }
            }
            if (comboHit) break;
          }
        }
      }

      if (comboHit) {
        ultCombosLanded += 1;
      }
    }

    // 7. focus_convergence_pct
    const ratios = fightRatios[team];
    let focusPct = 0;
    if (ratios.length > 0) {
      let sum = 0;
      for (let i = 0; i < ratios.length; i++) sum += ratios[i]!;
      focusPct = sum / ratios.length;
    }

    return {
      avg_allies_hit_per_enemy_aoe: avgAlliesHit,
      ult_overlaps: ultOverlaps,
      ult_combos_landed: ultCombosLanded,
      deaths_holding_r: deathsHoldingR[team],
      carry_pressure_s: carryPressureBuckets[team].size * 0.5,
      peel_saves: peelSaves[team],
      focus_convergence_pct: focusPct,
    };
  };

  return {
    blue: computeSide("blue"),
    red: computeSide("red"),
  };
}
