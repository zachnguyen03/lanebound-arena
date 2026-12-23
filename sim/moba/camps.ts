/**
 * MOBA Exhibition — neutral jungle camps and river objectives.
 *
 * Everything here is deterministic and checkpoint-safe: no hidden RNG, all
 * scheduling lives in plain fields on MobaState (`camps`, `teamBuffs`,
 * champion `buffs`). Neutral units only retaliate after a champion damages
 * them (`damageCamp`), so untouched matches behave exactly as before.
 */
import { applyDamage, dist, findChampion, weakenFraction, type CombatHooks } from "./combat.js";
import { grantXp } from "./economy.js";
import { atkMult as passiveAtkMult } from "./passives.js";
import { MAP_DEF } from "./map.js";
import { enemyOf, statsFor, TIDE_ASPECTS } from "./rules.js";
import type {
  CampArchetype,
  CampSide,
  ChampionBuffKind,
  MobaCamp,
  MobaChampion,
  MobaChampionBuff,
  MobaConfig,
  MobaState,
  MobaStats,
  MobaTeam,
  MobaTeamBuff,
  TeamBuffKind,
} from "./types.js";

/** Minimal hook surface needed for camp damage/kill rewards. Compatible with CombatHooks. */
export type CampEmitHooks = Pick<CombatHooks, "emit">;

const INF = 1e9;
const EPS = 1e-9;
const CAMP_AGGRO_HOLD_S = 6;
const CAMP_XP_SHARE_RADIUS = 9;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ChampionBuffDef {
  kind: ChampionBuffKind;
  name: string;
  durationS: number;
  atkMult: number;
  powMult: number;
  cdrBonus: number;
  asBonus: number;
  description: string;
}

export interface TeamBuffDef {
  kind: TeamBuffKind;
  name: string;
  durationS: number;
  atkMult: number;
  powMult: number;
  cdrBonus: number;
  minionPowerMult: number;
  description: string;
}

export interface CampArchetypeDef {
  kind: "camp" | "objective";
  label: string;
  hp: number;
  atk: number;
  range: number;
  attackInterval: number;
  firstSpawnT: number;
  respawnSeconds: number;
  goldValue: number;
  xpValue: number;
  teamGold: number;
  teamXp: number;
}

/** Personal buffs granted by buff camps (last hit only). */
export const CHAMPION_BUFFS: Record<ChampionBuffKind, ChampionBuffDef> = {
  sentinel_haste: {
    kind: "sentinel_haste",
    name: "Sentinel's Haste",
    durationS: 75,
    atkMult: 1,
    powMult: 1.12,
    cdrBonus: 0.15,
    asBonus: 0,
    description: "+15% ability haste, +12% power",
  },
  ember_fervor: {
    kind: "ember_fervor",
    name: "Ember Fervor",
    durationS: 75,
    atkMult: 1.15,
    powMult: 1,
    cdrBonus: 0,
    asBonus: 0.12,
    description: "+15% attack damage, +0.12 attack speed",
  },
};

/** Team-wide buffs granted by killing river objectives. */
export const TEAM_BUFFS: Record<TeamBuffKind, TeamBuffDef> = {
  tide_serpent: {
    kind: "tide_serpent",
    name: "Tide's Favor",
    durationS: 90,
    atkMult: 1.05,
    powMult: 1.05,
    cdrBonus: 0.06,
    minionPowerMult: 1.08,
    description: "+5% damage, +6% ability haste, +8% minion power",
  },
  abyssal_command: {
    kind: "abyssal_command",
    name: "Abyssal Command",
    durationS: 120,
    atkMult: 1.14,
    powMult: 1.14,
    cdrBonus: 0.08,
    minionPowerMult: 1.25,
    description: "+14% damage, +8% ability haste, +25% minion power",
  },
};

export const CAMP_ARCHETYPES: Record<CampArchetype, CampArchetypeDef> = {
  buff: {
    kind: "camp",
    label: "Buff Camp",
    hp: 1100,
    atk: 42,
    range: 2.0,
    attackInterval: 1.15,
    firstSpawnT: 20,
    respawnSeconds: 120,
    goldValue: 85,
    xpValue: 95,
    teamGold: 0,
    teamXp: 0,
  },
  minor: {
    kind: "camp",
    label: "Minor Camp",
    hp: 700,
    atk: 28,
    range: 1.8,
    attackInterval: 1.05,
    firstSpawnT: 20,
    respawnSeconds: 80,
    goldValue: 55,
    xpValue: 55,
    teamGold: 0,
    teamXp: 0,
  },
  serpent: {
    kind: "objective",
    label: "River Objective",
    hp: 3600,
    atk: 72,
    range: 2.4,
    attackInterval: 1.25,
    firstSpawnT: 150,
    respawnSeconds: 180,
    goldValue: 160,
    xpValue: 140,
    teamGold: 60,
    teamXp: 60,
  },
  leviathan: {
    kind: "objective",
    label: "Late Objective",
    hp: 6000,
    atk: 98,
    range: 2.6,
    attackInterval: 1.3,
    firstSpawnT: 480,
    respawnSeconds: 240,
    goldValue: 300,
    xpValue: 240,
    teamGold: 180,
    teamXp: 160,
  },
};

export const JUNGLE_DEFAULTS = {
  campFirstSpawnT: CAMP_ARCHETYPES.buff.firstSpawnT,
  serpentFirstSpawnT: CAMP_ARCHETYPES.serpent.firstSpawnT,
  leviathanFirstSpawnT: CAMP_ARCHETYPES.leviathan.firstSpawnT,
  respawnScale: 1,
} as const;

function championBuffForCamp(archetype: CampArchetype, side: CampSide): ChampionBuffKind | null {
  if (archetype !== "buff") return null;
  return side === "red" ? "ember_fervor" : "sentinel_haste";
}

function teamBuffForObjective(archetype: CampArchetype): TeamBuffKind | null {
  if (archetype === "serpent") return "tide_serpent";
  if (archetype === "leviathan") return "abyssal_command";
  return null;
}

/** Build the neutral roster from MAP_DEF.camps for a fresh match. */
export function createInitialCamps(config?: MobaConfig): MobaCamp[] {
  const jc = config?.jungle;
  if (jc?.enabled === false) return [];
  const scale = Math.max(0.01, jc?.respawnScale ?? JUNGLE_DEFAULTS.respawnScale);
  const campFirst = Math.max(0, jc?.campFirstSpawnT ?? JUNGLE_DEFAULTS.campFirstSpawnT);
  const serpentFirst = Math.max(0, jc?.serpentFirstSpawnT ?? JUNGLE_DEFAULTS.serpentFirstSpawnT);
  const leviathanFirst = Math.max(0, jc?.leviathanFirstSpawnT ?? JUNGLE_DEFAULTS.leviathanFirstSpawnT);
  return MAP_DEF.camps.map((def) => {
    const arch = CAMP_ARCHETYPES[def.archetype];
    const firstSpawnAt =
      def.kind === "objective" ? (def.archetype === "serpent" ? serpentFirst : leviathanFirst) : campFirst;
    return {
      kind: def.kind,
      id: def.id,
      name: def.name,
      archetype: def.archetype,
      side: def.side,
      team: "neutral",
      x: def.x,
      y: def.y,
      hp: arch.hp,
      maxHp: arch.hp,
      atk: arch.atk,
      range: arch.range,
      attackInterval: arch.attackInterval,
      attackCd: 0,
      aggroChampionId: null,
      aggroUntil: 0,
      alive: false,
      spawnCount: 0,
      respawnAt: firstSpawnAt,
      firstSpawnAt,
      respawnSeconds: Math.max(0.1, arch.respawnSeconds * scale),
      goldValue: arch.goldValue,
      xpValue: arch.xpValue,
      teamGold: arch.teamGold,
      teamXp: arch.teamXp,
      championBuff: championBuffForCamp(def.archetype, def.side),
      teamBuff: teamBuffForObjective(def.archetype),
      lastSlainByTeam: null,
      lastSlainById: null,
      lastSlainAt: null,
      lastSlainTick: null,
    };
  });
}

export function findCamp(state: MobaState, id: string | null | undefined): MobaCamp | null {
  if (!id) return null;
  return (state.camps ?? []).find((c) => c.id === id) ?? null;
}

export function isCampAlive(camp: MobaCamp | null | undefined): camp is MobaCamp {
  return !!camp && camp.alive;
}

function activeChampionBuffs(state: MobaState, c: MobaChampion): MobaChampionBuff[] {
  return (c.buffs ?? []).filter((b) => b.expiresAt > state.t + EPS);
}

function activeTeamBuffs(state: MobaState, team: MobaTeam): MobaTeamBuff[] {
  return (state.teamBuffs?.[team] ?? []).filter((b) => b.expiresAt > state.t + EPS);
}

/** Recompute a champion's derived stats from level/items plus active buffs. */
export function refreshBuffedChampionStats(state: MobaState, c: MobaChampion): void {
  const base: MobaStats = statsFor(c.champ, c.level, c.items);
  let atkMult = passiveAtkMult(c);
  let powMult = 1;
  let cdrBonus = 0;
  let asBonus = 0;
  for (const b of activeChampionBuffs(state, c)) {
    atkMult *= b.atkMult;
    powMult *= b.powMult;
    cdrBonus += b.cdrBonus;
    asBonus += b.asBonus;
  }
  for (const b of activeTeamBuffs(state, c.team)) {
    atkMult *= b.atkMult;
    powMult *= b.powMult;
    cdrBonus += b.cdrBonus;
  }
  const progress = state.objectiveProgress?.[c.team];
  if (progress?.tidecall) {
    atkMult *= 1.15;
    powMult *= 1.15;
    cdrBonus += 0.1;
    asBonus += 0.1;
  }
  if (progress && progress.maelstromUntil > state.t) {
    atkMult *= 1.15;
    powMult *= 1.15;
    asBonus += 0.15;
  }
  base.atk *= atkMult;
  base.pow *= powMult;
  base.cdr = Math.min(0.5, Math.max(0, base.cdr + cdrBonus));
  base.as += asBonus;
  c.stats = base;
}

/** Active buff descriptors for HUD frames. */
export function championFrameBuffs(
  state: MobaState,
  c: MobaChampion,
): Array<{ kind: string; name: string; expiresIn: number }> {
  const out: Array<{ kind: string; name: string; expiresIn: number }> = [];
  for (const b of activeChampionBuffs(state, c)) {
    out.push({ kind: b.kind, name: b.name, expiresIn: round2(Math.max(0, b.expiresAt - state.t)) });
  }
  for (const b of activeTeamBuffs(state, c.team)) {
    out.push({ kind: b.kind, name: b.name, expiresIn: round2(Math.max(0, b.expiresAt - state.t)) });
  }
  return out;
}

/** Highest active minion empowerment multiplier for a team (objective buffs). */
export function activeTeamMinionPowerMult(state: MobaState, team: MobaTeam): number {
  let mult = 1;
  for (const b of activeTeamBuffs(state, team)) mult = Math.max(mult, b.minionPowerMult);
  return mult;
}

/**
 * Clean API for champions (or future AI) to damage a neutral camp/objective.
 * Last hit resolves gold/XP, buffs, team rewards and respawn scheduling.
 */
export function damageCamp(
  state: MobaState,
  campId: string,
  sourceChampionId: string | null,
  rawAmount: number,
  school: "physical" | "magic" | "true",
  hooks: CampEmitHooks,
  opts: { isAttack?: boolean } = {},
): number {
  void school;
  void opts;
  const camp = findCamp(state, campId);
  if (!camp || !camp.alive) return 0;
  const source = sourceChampionId ? findChampion(state, sourceChampionId) : null;
  if (sourceChampionId && (!source || !source.alive)) return 0;
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return 0;
  let raw = rawAmount;
  if (state.overtime) raw *= state.rules.overtimeDamageTakenMult;
  if (source) {
    raw *= 1 - weakenFraction(source, state.t);
    // Neutral units are stationary but retaliate against their attacker.
    camp.aggroChampionId = source.id;
    camp.aggroUntil = state.t + CAMP_AGGRO_HOLD_S;
  }
  const before = camp.hp;
  camp.hp = Math.max(0, camp.hp - raw);
  const actual = before - camp.hp;
  if (camp.hp <= 0.0001) {
    camp.hp = 0;
    resolveCampDeath(state, camp, source, hooks);
  }
  return actual;
}

function resolveCampDeath(
  state: MobaState,
  camp: MobaCamp,
  killer: MobaChampion | null,
  hooks: CampEmitHooks,
): void {
  camp.alive = false;
  camp.aggroChampionId = null;
  camp.aggroUntil = 0;
  camp.attackCd = 0;
  camp.respawnAt = state.t + camp.respawnSeconds;
  camp.lastSlainByTeam = killer ? killer.team : null;
  camp.lastSlainById = killer ? killer.id : null;
  camp.lastSlainAt = state.t;
  camp.lastSlainTick = state.tick;

  const championBuff = camp.championBuff ? CHAMPION_BUFFS[camp.championBuff] : null;
  const teamBuff = camp.teamBuff ? TEAM_BUFFS[camp.teamBuff] : null;
  const championBuffExpiresAt = killer && killer.alive && championBuff ? state.t + championBuff.durationS : null;
  const teamBuffExpiresAt = killer && teamBuff ? state.t + teamBuff.durationS : null;
  const progress = killer ? state.objectiveProgress?.[killer.team] : undefined;
  const opponentProgress = killer ? state.objectiveProgress?.[enemyOf(killer.team)] : undefined;
  // Comeback safeguard: trailing teams earn more objective gold (capped 1.5×).
  let catchUpMult = 1;
  if (camp.kind === "objective" && killer) {
    const ownGold = state.champions.filter((c) => c.team === killer.team).reduce((n, c) => n + c.goldEarned, 0);
    const oppGold = state.champions.filter((c) => c.team !== killer.team).reduce((n, c) => n + c.goldEarned, 0);
    const goldDeficit = Math.max(0, oppGold - ownGold);
    const aspectDeficit = progress && opponentProgress ? Math.max(0, opponentProgress.aspects - progress.aspects) : 0;
    catchUpMult = Math.min(2, (1 + goldDeficit / 4000) * (1 + 0.25 * aspectDeficit));
  }
  const effectiveTeamGold = Math.round(camp.teamGold * catchUpMult);

  const payload: Record<string, unknown> = {
    camp_id: camp.id,
    camp_name: camp.name,
    camp_kind: camp.kind,
    archetype: camp.archetype,
    team: "neutral",
    side: camp.side,
    x: round2(camp.x),
    y: round2(camp.y),
    killer_id: killer ? killer.id : null,
    killer_team: killer ? killer.team : null,
    gold: killer ? camp.goldValue : 0,
    xp: killer ? camp.xpValue : 0,
    team_gold: killer ? effectiveTeamGold : 0,
    team_xp: killer ? camp.teamXp : 0,
    buff_kind: killer && championBuff ? championBuff.kind : null,
    buff_name: killer && championBuff ? championBuff.name : null,
    buff_expires_at: championBuffExpiresAt !== null ? round2(championBuffExpiresAt) : null,
    team_buff: killer && teamBuff ? teamBuff.kind : null,
    team_buff_name: killer && teamBuff ? teamBuff.name : null,
    team_buff_expires_at: teamBuffExpiresAt !== null ? round2(teamBuffExpiresAt) : null,
    respawn_at: round2(camp.respawnAt),
    respawn_in: round2(camp.respawnSeconds),
  };
  hooks.emit(camp.kind === "objective" ? "objective_killed" : "camp_killed", payload);

  if (killer) {
    // Last-hit gold goes to the killer.
    killer.gold += camp.goldValue;
    killer.goldEarned += camp.goldValue;

    // Nearby allied champions share the camp's XP, like lane minions.
    const nearby = state.champions.filter(
      (c) => c.alive && c.team === killer.team && dist(c.x, c.y, camp.x, camp.y) <= CAMP_XP_SHARE_RADIUS,
    );
    if (nearby.length > 0) {
      const share = camp.xpValue / nearby.length;
      for (const c of nearby) grantXp(state, c, share, hooks);
    }

    // Buff camps grant a personal buff to the last-hitting champion.
    if (championBuff && killer.alive) {
      const def = CHAMPION_BUFFS[championBuff.kind];
      killer.buffs = (killer.buffs ?? []).filter((b) => b.kind !== def.kind);
      killer.buffs.push({
        kind: def.kind,
        name: def.name,
        sourceId: camp.id,
        acquiredAt: state.t,
        expiresAt: state.t + def.durationS,
        atkMult: def.atkMult,
        powMult: def.powMult,
        cdrBonus: def.cdrBonus,
        asBonus: def.asBonus,
      });
      refreshBuffedChampionStats(state, killer);
      hooks.emit("champion_buff_gained", {
        unit_id: killer.id,
        team: killer.team,
        champion: killer.champ,
        buff: def.kind,
        name: def.name,
        source_id: camp.id,
        duration_s: def.durationS,
        expires_at: round2(state.t + def.durationS),
      });
    }

    // Epic objectives pay global team gold/XP and start a team-wide buff.
    if (camp.kind === "objective") {
      const team = killer.team;
      for (const c of state.champions) {
        if (c.team !== team) continue;
        if (effectiveTeamGold > 0) {
          c.gold += effectiveTeamGold;
          c.goldEarned += effectiveTeamGold;
        }
        if (camp.teamXp > 0) grantXp(state, c, camp.teamXp, hooks);
      }
      if (teamBuff) {
        const def = TEAM_BUFFS[teamBuff.kind];
        if (!state.teamBuffs) state.teamBuffs = { blue: [], red: [] };
        const kept: MobaTeamBuff[] = (state.teamBuffs[team] ?? []).filter((b) => b.kind !== def.kind);
        kept.push({
          kind: def.kind,
          name: def.name,
          sourceId: camp.id,
          acquiredAt: state.t,
          expiresAt: state.t + def.durationS,
          atkMult: def.atkMult,
          powMult: def.powMult,
          cdrBonus: def.cdrBonus,
          minionPowerMult: def.minionPowerMult,
        });
        state.teamBuffs[team] = kept;
        for (const c of state.champions) if (c.team === team) refreshBuffedChampionStats(state, c);
        hooks.emit("team_buff_started", {
          team,
          buff: def.kind,
          name: def.name,
          source_id: camp.id,
          duration_s: def.durationS,
          expires_at: round2(state.t + def.durationS),
          atk_mult: def.atkMult,
          pow_mult: def.powMult,
          cdr_bonus: def.cdrBonus,
          minion_power_mult: def.minionPowerMult,
        });
      }

      // Permanent Tide aspects / capstone / post-soul Maelstrom.
      if (progress) {
        if (camp.archetype === "serpent") {
          if (!progress.tidecall) {
            // Aspect catch-up ("Undertow"): a team two aspects behind gains a bonus aspect.
            const behind = opponentProgress ? progress.aspects + 2 <= opponentProgress.aspects : false;
            const gains = behind ? 2 : 1;
            for (let i = 0; i < gains && progress.aspects < TIDE_ASPECTS.length; i++) {
              const aspect = TIDE_ASPECTS[progress.aspects]!;
              progress.aspects += 1;
              progress.lastAspect = aspect;
              hooks.emit("aspect_gained", {
                team,
                aspect,
                aspects: progress.aspects,
                bonus: behind && i === gains - 1,
                source_id: camp.id,
              });
            }
            if (progress.aspects >= TIDE_ASPECTS.length) {
              progress.tidecall = true;
              hooks.emit("tidecall_claimed", { team, source_id: camp.id, at: round2(state.t) });
            }
          } else {
            progress.maelstromUntil = state.t + 90;
            hooks.emit("maelstrom_granted", {
              team,
              until: round2(progress.maelstromUntil),
              duration_s: 90,
              source_id: camp.id,
            });
          }
          for (const c of state.champions) if (c.team === team) refreshBuffedChampionStats(state, c);
        } else if (camp.archetype === "leviathan") {
          progress.colossusKills += 1;
          const behind =
            state.structures.filter((x) => x.team === team && x.structureKind === "tower" && !x.alive).length -
              state.structures.filter((x) => x.team === enemyOf(team) && x.structureKind === "tower" && !x.alive).length >=
              1 ||
            (opponentProgress !== undefined &&
              state.champions.filter((c) => c.team === team).reduce((n, c) => n + c.goldEarned, 0) + 4000 <
                state.champions.filter((c) => c.team !== team).reduce((n, c) => n + c.goldEarned, 0));
          const duration = behind ? 150 : 120;
          progress.bannerUntil = state.t + duration;
          progress.bannerWaves = 2;
          hooks.emit("banner_granted", {
            team,
            until: round2(progress.bannerUntil),
            waves: progress.bannerWaves,
            duration_s: duration,
            source_id: camp.id,
          });
        }
      }
    }
  }

  if (camp.kind === "objective") {
    hooks.emit("objective_announcement", {
      phase: "slain",
      objective_id: camp.id,
      objective_name: camp.name,
      objective_kind: camp.archetype,
      team: killer ? killer.team : null,
      killer_id: killer ? killer.id : null,
      at: round2(state.t),
      text: killer ? `${camp.name} has been slain by ${killer.team}` : `${camp.name} has been slain`,
    });
  }
}

/**
 * Deterministic per-tick neutral camp update: expire timed buffs, spawn or
 * respawn pending units, and let aggro'd camps retaliate against champions.
 */
export function updateCamps(state: MobaState, hooks: CombatHooks): void {
  // Sudden death clamps pending neutral respawns so a stalled game still gets
  // one final round of objective fights.
  if (state.suddenDeath) {
    for (const camp of state.camps ?? []) {
      if (camp.alive) continue;
      const clamped = state.t + 60;
      if (camp.respawnAt > clamped) camp.respawnAt = clamped;
    }
  }
  // Overtime: force dead objectives alive with a damage-taken amplification.
  if (!state.overtime && state.t + EPS >= state.rules.overtimeAt) {
    state.overtime = true;
    for (const camp of (state.camps ?? []).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      if (camp.kind !== "objective" || camp.alive) continue;
      camp.alive = true;
      camp.hp = camp.maxHp;
      camp.spawnCount += 1;
      camp.respawnAt = INF;
      camp.attackCd = 0;
      camp.aggroChampionId = null;
      camp.aggroUntil = 0;
      hooks.emit("objective_spawn", {
        camp_id: camp.id,
        camp_name: camp.name,
        camp_kind: camp.kind,
        archetype: camp.archetype,
        team: "neutral",
        side: camp.side,
        x: round2(camp.x),
        y: round2(camp.y),
        hp: camp.maxHp,
        max_hp: camp.maxHp,
        first: false,
        spawn_count: camp.spawnCount,
        respawn: true,
        overtime: true,
        at: round2(state.t),
      });
      hooks.emit("objective_announcement", {
        phase: "spawn",
        objective_id: camp.id,
        objective_name: camp.name,
        objective_kind: camp.archetype,
        team: "neutral",
        at: round2(state.t),
        overtime: true,
        text: `${camp.name} rises for overtime`,
      });
    }
    hooks.emit("overtime_start", { at: round2(state.t), damage_taken_mult: state.rules.overtimeDamageTakenMult });
  }

  // 1) Expire timed buffs before AI/combat uses stats this tick.
  let anyBuffsSeen = false;
  let buffsChanged = false;
  for (const c of state.champions) {
    const list = c.buffs ?? [];
    if (list.length > 0) anyBuffsSeen = true;
    const kept: MobaChampionBuff[] = [];
    for (const b of list) {
      if (b.expiresAt > state.t + EPS) {
        kept.push(b);
      } else {
        buffsChanged = true;
        hooks.emit("champion_buff_expired", { unit_id: c.id, team: c.team, buff: b.kind, name: b.name });
      }
    }
    if (kept.length !== list.length) c.buffs = kept;
  }
  if (!state.teamBuffs) state.teamBuffs = { blue: [], red: [] };
  for (const team of ["blue", "red"] as const) {
    const list = state.teamBuffs[team] ?? [];
    if (list.length > 0) anyBuffsSeen = true;
    const kept: MobaTeamBuff[] = [];
    for (const b of list) {
      if (b.expiresAt > state.t + EPS) {
        kept.push(b);
      } else {
        buffsChanged = true;
        hooks.emit("team_buff_expired", { team, buff: b.kind, name: b.name });
      }
    }
    if (kept.length !== list.length) state.teamBuffs[team] = kept;
  }
  if (anyBuffsSeen || buffsChanged) {
    for (const c of state.champions) refreshBuffedChampionStats(state, c);
  }

  const orderedCamps = (state.camps ?? []).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // 2) Spawns / respawns at exact schedule times.
  for (const camp of orderedCamps) {
    if (camp.alive) continue;
    if (state.t + EPS < camp.respawnAt) continue;
    if (state.t >= state.rules.hardCap - EPS) continue;
    camp.alive = true;
    camp.hp = camp.maxHp;
    camp.spawnCount += 1;
    camp.respawnAt = INF;
    camp.attackCd = 0;
    camp.aggroChampionId = null;
    camp.aggroUntil = 0;
    const first = camp.spawnCount === 1;
    const spawnPayload: Record<string, unknown> = {
      camp_id: camp.id,
      camp_name: camp.name,
      camp_kind: camp.kind,
      archetype: camp.archetype,
      team: "neutral",
      side: camp.side,
      x: round2(camp.x),
      y: round2(camp.y),
      hp: camp.maxHp,
      max_hp: camp.maxHp,
      first,
      spawn_count: camp.spawnCount,
      respawn: !first,
      at: round2(state.t),
    };
    if (camp.kind === "objective") {
      hooks.emit("objective_spawn", spawnPayload);
      hooks.emit("objective_announcement", {
        phase: "spawn",
        objective_id: camp.id,
        objective_name: camp.name,
        objective_kind: camp.archetype,
        team: "neutral",
        x: round2(camp.x),
        y: round2(camp.y),
        at: round2(state.t),
        first,
        text: first
          ? `${camp.name} has spawned in the river`
          : `${camp.name} has returned to the river`,
      });
    } else {
      hooks.emit("camp_spawn", spawnPayload);
    }
  }

  // 3) Camp self-defense: stationary retaliation against the attacking champion.
  for (const camp of orderedCamps) {
    if (!camp.alive) continue;
    if (!camp.aggroChampionId) continue;
    if (state.t + EPS >= camp.aggroUntil) {
      camp.aggroChampionId = null;
      camp.aggroUntil = 0;
      continue;
    }
    const target = state.champions.find((c) => c.id === camp.aggroChampionId) ?? null;
    if (!target || !target.alive) {
      camp.aggroChampionId = null;
      camp.aggroUntil = 0;
      continue;
    }
    const d = dist(camp.x, camp.y, target.x, target.y);
    if (d > camp.range + 3) {
      // Leashed: drop aggro once the attacker leaves the camp's reach.
      camp.aggroChampionId = null;
      camp.aggroUntil = 0;
      continue;
    }
    if (d <= camp.range + 0.35 && state.t + EPS >= camp.attackCd) {
      const dealt = applyDamage(state, null, target.id, camp.atk, "physical", hooks, { isAttack: true });
      camp.attackCd = state.t + camp.attackInterval;
      hooks.emit("camp_attack", {
        camp_id: camp.id,
        camp_name: camp.name,
        camp_kind: camp.kind,
        archetype: camp.archetype,
        target_id: target.id,
        target_champ: target.champ,
        target_team: target.team,
        damage: round2(dealt),
        x: round2(camp.x),
        y: round2(camp.y),
      });
    }
  }
}

export { CAMP_AGGRO_HOLD_S, CAMP_XP_SHARE_RADIUS };
