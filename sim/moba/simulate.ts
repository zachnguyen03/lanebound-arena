/**
 * MOBA Exhibition deterministic simulation.
 *
 * Separate from the arena `simulate()` entry point. The same seed/config
 * always produces byte-identical events and state. State is a plain JSON
 * object, so a checkpoint is a full clone and can be resumed without hidden
 * RNG or closure state.
 */
import { canonicalJSON } from "../canonical.js";
import { sha256Hex } from "../sha256.js";
import { baseTeamAi } from "./ai/valuations.js";
import { updateSightings } from "./ai/perception.js";
import { tickMobaAi } from "./ai/index.js";
import { playerAttrs } from "./ai/skill.js";
import { JUNGLE_OBJECTIVE_HOOK } from "./camp_ai_helpers.js";
import { castPose, makeTickRenderFrames, projectileFrame, TickReplayRecorder, wardFrame, wardTick } from "./replay.js";
import { activeTeamMinionPowerMult, championFrameBuffs, createInitialCamps, updateCamps, refreshBuffedChampionStats } from "./camps.js";
import { updateWards } from "./wards.js";
import { isWalkable } from "./map/grid.js";
import { separateUnits } from "./separation.js";
import { applyDamage, canSee, dist, findActor, launchAttack, structureTargetable, type CombatHooks } from "./combat.js";
import { stepCombat } from "./projectiles.js";
import { resetNav } from "./ai/micro/movement.js";
import { grantXp, type EconomyHooks } from "./economy.js";
import { onTakedown, tickPassives } from "./passives.js";
import {
  FOUNTAIN,
  laneLength,
  laneOffsetPoint,
  MOBA_MAP,
  projectToLane,
  structurePositions,
} from "./map.js";
import {
  buildForChampion,
  championClass,
  mobaConstants,
  orderKey,
  rolesForPicks,
  enemyOf,
  statsFor,
  ITEMS,
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  MAX_LEVEL,
  xpForLevel,
} from "./rules.js";
import {
  LANES,
  MOBA_DT,
  MOBA_TICK_RATE,
  type Lane,
  type MobaAiTrace,
  type MobaChampion,
  type MobaCheckpoint,
  type MobaConfig,
  type MobaEvent,
  type MobaFrame,
  type MobaMinion,
  type MobaResult,
  type MobaState,
  type MobaStructure,
  type MobaTeam,
  type MobaTeamObjectiveState,
  type MinionKind,
  type Role,
  type StructureKind,
} from "./types.js";

const DT = MOBA_DT;
const START_GOLD = 720;
const RECALL_OFFSETS: Record<Role, { x: number; y: number }> = {
  top: { x: -0.8, y: 0.7 },
  jungle: { x: 0.7, y: 0.9 },
  mid: { x: 0, y: -0.2 },
  adc: { x: 0.9, y: -0.6 },
  support: { x: -0.7, y: -0.9 },
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Red's spread is blue's mirrored with the map: x and y swap. */
function fountainSpawn(team: MobaTeam, slot: Role, nudge = 0): { x: number; y: number } {
  const f = FOUNTAIN[team];
  const dx = RECALL_OFFSETS[slot].x + nudge;
  const dy = RECALL_OFFSETS[slot].y - nudge;
  return team === "blue" ? { x: f.x + dx, y: f.y + dy } : { x: f.x + dy, y: f.y + dx };
}

/** Rounded for a frame, unless rounding would put the unit inside a wall. */
function framePoint(x: number, y: number): { x: number; y: number } {
  const p = { x: round2(x), y: round2(y) };
  return isWalkable(p.x, p.y) ? p : { x, y };
}

/** Where a minion stands: its lane offset, pulled in where a painted wall is closer than that. */
function minionPoint(lane: Lane, s: number, off: number): { x: number; y: number } {
  const beside = [off, off / 2].map((o) => laneOffsetPoint(lane, s, o)).find((p) => isWalkable(p.x, p.y));
  return beside ?? laneOffsetPoint(lane, s, 0);
}

function createChampion(
  config: MobaConfig,
  team: MobaTeam,
  slot: Role,
  champ: string,
  index: number,
): MobaChampion {
  championClass(champ); // validates the champion id
  const build = buildForChampion(champ, config);
  const initialItems: string[] = [];
  let gold = START_GOLD;
  const starter = build[0] ? ITEMS[build[0]] : null;
  if (starter && starter.cost <= gold) {
    gold -= starter.cost;
    initialItems.push(starter.id);
  }
  const stats = statsFor(champ, 1, initialItems);
  const pos = fountainSpawn(team, slot, index * 0.02);
  return {
    kind: "champion",
    id: `${team}:${slot}`,
    team,
    slot,
    champ,
    attrs: playerAttrs(config[team].players, index),
    level: 1,
    xp: 0,
    gold,
    items: initialItems,
    build,
    x: pos.x,
    y: pos.y,
    hp: stats.hp,
    maxHp: stats.hp,
    stats,
    alive: true,
    respawnAt: 1e9,
    autoCd: 0,
    cds: { Q: 0, W: 0, R: 0 },
    castLockUntil: 0,
    statuses: [],
    passive: {},
    buffs: [],
    recallStartTick: null,
    recallEndTick: null,
    lastHitBy: null,
    lastDamagedTick: -999,
    assistLog: [],
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    goldEarned: 0,
    damageToChampions: 0,
    damageToStructures: 0,
    intent: "Idle",
    job: "none",
    jobLane: null,
    jobSinceTick: 0,
    jobExpiresTick: 0,
    jobUtility: 0,
    jobTargetId: null,
    targetSinceTick: 0,
    peelCall: null,
    calledTick: 0,
    campTargetId: null,
    wardCharges: mobaConstants(config.constants).wardMaxCharges,
    controlWardCharges: slot === "support" ? 1 : 0,
    wardRechargeAt: 0,
    controlWardRechargeAt: 0,
    retreating: false,
    anchorX: pos.x,
    anchorY: pos.y,
    navPath: [],
    navGoalX: 0,
    navGoalY: 0,
    navIndex: 0,
    navRepathTick: 0,
    // Present from the start: adding or deleting a field mid-match slows every read of a champion.
    moveX: 0,
    moveY: 0,
    moveUntil: 0,
    lastX: pos.x,
    lastY: pos.y,
    prevX: pos.x,
    prevY: pos.y,
  };
}

function emptyObjectiveProgress(): MobaTeamObjectiveState {
  return {
    aspects: 0,
    tidecall: false,
    maelstromUntil: 0,
    bannerUntil: 0,
    bannerWaves: 0,
    colossusKills: 0,
    lastAspect: null,
  };
}

function createStructures(state: MobaState): MobaStructure[] {
  return structurePositions().map((s) => {
    const kind: StructureKind = s.structureKind;
    const lane = s.lane;
    const hp = s.hp;
    return {
      kind: "structure",
      id: s.id,
      team: s.team,
      structureKind: kind,
      lane,
      tier: s.tier,
      s: s.s,
      x: s.x,
      y: s.y,
      hp,
      maxHp: hp,
      alive: true,
      range: kind === "nexus" ? state.rules.nexusRange : kind === "inhibitor" ? 0 : state.rules.towerRange,
      atk: kind === "nexus" ? state.rules.nexusDamage : kind === "inhibitor" ? 0 : state.rules.towerDamage,
      attackCd: 0,
      targetId: null,
      aggroChampionId: null,
      aggroUntil: 0,
      exposed: false,
      respawnAt: null,
      plates: kind === "tower" && s.tier === "outer" ? state.rules.plateCount : 0,
    };
  });
}

export function createInitialState(config: MobaConfig): MobaState {
  const rules = mobaConstants(config.constants);
  const bluePicks = config.blue.picks.length === 5 ? config.blue.picks.slice(0, 5) : [...DEFAULT_BLUE_PICKS];
  const redPicks = config.red.picks.length === 5 ? config.red.picks.slice(0, 5) : [...DEFAULT_RED_PICKS];
  const blueRoles = rolesForPicks(bluePicks);
  const redRoles = rolesForPicks(redPicks);
  const champions: MobaChampion[] = [];
  for (let i = 0; i < 5; i++) {
    const slot = blueRoles[i]!;
    champions.push(createChampion(config, "blue", slot, bluePicks[i]!, i));
  }
  for (let i = 0; i < 5; i++) {
    const slot = redRoles[i]!;
    champions.push(createChampion(config, "red", slot, redPicks[i]!, i));
  }
  const partial: MobaState = {
    version: 1,
    seed: config.seed >>> 0,
    tick: 0,
    t: 0,
    ended: false,
    winner: null,
    endReason: null,
    champions,
    minions: [],
    structures: [],
    camps: createInitialCamps(config),
    pendingCasts: [],
    projectiles: [],
    wards: [],
    wardSeq: 0,
    sightings: { blue: {}, red: {} },
    teamBuffs: { blue: [], red: [] },
    objectiveProgress: { blue: emptyObjectiveProgress(), red: emptyObjectiveProgress() },
    firstTowerClaimed: false,
    overtime: false,
    teams: { blue: baseTeamAi(), red: baseTeamAi() },
    activeCalls: [],
    callIndex: 0,
    activeCallIndex: 0,
    waveCount: 0,
    nextWaveTick: Math.round(rules.firstWaveT * MOBA_TICK_RATE),
    minionSeq: 0,
    pressure: false,
    suddenDeath: false,
    eventSeq: 0,
    rules,
  };
  partial.structures = createStructures(partial);
  return partial;
}

function sampleFrame(state: MobaState): MobaFrame {
  return {
    tick: state.tick,
    t: state.t,
    champions: state.champions.map((c) => ({
      id: c.id,
      team: c.team,
      slot: c.slot,
      champ: c.champ,
      ...framePoint(c.x, c.y),
      hp: round2(c.hp),
      maxHp: round2(c.maxHp),
      level: c.level,
      gold: Math.round(c.gold),
      goldEarned: Math.round(c.goldEarned),
      kills: c.kills,
      deaths: c.deaths,
      assists: c.assists,
      cs: c.cs,
      damageToChampions: Math.round(c.damageToChampions),
      damageToStructures: Math.round(c.damageToStructures),
      alive: c.alive,
      job: c.job,
      jobLane: c.jobLane,
      intent: c.intent,
      recall: c.recallStartTick !== null,
      items: c.items.slice(),
      respawnIn: c.alive ? 0 : Math.max(0, round2(c.respawnAt - state.t)),
      buffs: championFrameBuffs(state, c),
      cast: castPose(state, c.id),
    })),
    minions: state.minions.filter((m) => m.alive).map((m) => ({
      id: m.id,
      team: m.team,
      lane: m.lane,
      kind: m.minionKind,
      ...framePoint(m.x, m.y),
      hp: round2(m.hp),
      maxHp: round2(m.maxHp),
      attackT: m.attackT,
      targetId: m.targetId,
    })),
    structures: state.structures.map((s) => ({
      id: s.id,
      team: s.team,
      kind: s.structureKind,
      lane: s.lane,
      tier: s.tier,
      x: round2(s.x),
      y: round2(s.y),
      hp: round2(s.hp),
      maxHp: round2(s.maxHp),
      alive: s.alive,
      exposed: s.exposed,
    })),
    camps: (state.camps ?? []).map((camp) => ({
      id: camp.id,
      name: camp.name,
      kind: camp.kind,
      archetype: camp.archetype,
      team: camp.team,
      side: camp.side,
      x: round2(camp.x),
      y: round2(camp.y),
      hp: round2(camp.hp),
      maxHp: round2(camp.maxHp),
      alive: camp.alive,
      spawnCount: camp.spawnCount,
      respawnIn: camp.alive ? 0 : Math.max(0, round2(camp.respawnAt - state.t)),
      championBuff: camp.championBuff,
      teamBuff: camp.teamBuff,
    })),
    projectiles: state.projectiles.map(projectileFrame),
    wards: (state.wards ?? []).filter((w) => w.alive).map((w) => wardFrame(wardTick(w), state.t)),
    activeCalls: state.activeCalls
      .filter((c) => c.expiresTick > state.tick)
      .map((c) => ({ team: c.team, kind: c.kind, lane: c.lane, expiresIn: round2((c.expiresTick - state.tick) / 10) })),
    goals: { blue: state.teams.blue.goal, red: state.teams.red.goal },
    pressure: state.pressure,
    suddenDeath: state.suddenDeath,
    objectiveProgress: {
      blue: { ...state.objectiveProgress.blue },
      red: { ...state.objectiveProgress.red },
    },
  };
}

export interface MobaRunOptions {
  /** Stop at this tick without emitting match_end (for checkpoint creation). */
  untilTick?: number;
  /** Resume from a deep-cloned state. */
  startFrom?: MobaCheckpoint;
  /** Skip frame collection for faster batch runs. */
  noFrames?: boolean;
  /** Keep a resumable state every N seconds of match time and return a MobaRun. Implies frames. */
  checkpointEveryS?: number;
}

/** A run that `rerunWithCalls` can resume from. */
export interface MobaRun extends MobaResult {
  checkpoints: MobaCheckpoint[];
  recorder: TickReplayRecorder;
  /** Snapshot of what produced this run, to tell whether only the calls changed. */
  config: MobaConfig;
  checkpointEveryS: number;
}

/** What a resumed run takes over from the run before it, cut at the checkpoint tick. */
type RunPrefix = Pick<MobaRun, "events" | "frames" | "aiTrace" | "recorder" | "checkpoints">;

/** Full or partial simulation. `simulateMoba` is the normal entry point. */
export function runMoba(config: MobaConfig, opts: MobaRunOptions & { checkpointEveryS: number }): MobaRun;
export function runMoba(config: MobaConfig, opts?: MobaRunOptions): MobaResult;
export function runMoba(config: MobaConfig, opts: MobaRunOptions = {}): MobaResult {
  return runTicks(config, opts);
}

function runTicks(config: MobaConfig, opts: MobaRunOptions, prior?: RunPrefix): MobaResult {
  const state: MobaState = opts.startFrom ? clone(opts.startFrom.state) : createInitialState(config);
  const events: MobaEvent[] = prior?.events ?? [];
  const frames: MobaFrame[] = prior?.frames ?? [];
  const aiTrace: MobaAiTrace[] = prior?.aiTrace ?? [];
  const checkpoints: MobaCheckpoint[] = prior?.checkpoints ?? [];
  const every = opts.checkpointEveryS;
  const everyTicks = every === undefined ? 0 : Math.max(1, Math.round(every * MOBA_TICK_RATE));
  const noFrames = opts.noFrames === true && everyTicks === 0;
  const trace = config.ai_trace === true ? aiTrace : undefined;
  let seq = state.eventSeq;

  const emit = (type: string, payload: Record<string, unknown> = {}): void => {
    events.push({ t: state.t, tick: state.tick, seq, type, ...payload });
    seq += 1;
    state.eventSeq = seq;
  };

  const economyHooks: EconomyHooks = { emit };
  const hooks: CombatHooks = {
    emit,
    onChampionDeath: (victim, killer) => {
      const killTick = state.tick;
      victim.alive = false;
      victim.hp = 0;
      victim.deaths += 1;
      victim.recallStartTick = null;
      victim.recallEndTick = null;
      victim.retreating = false;
      victim.castLockUntil = 0;
      victim.autoCd = 0;
      victim.job = "none";
      victim.jobLane = null;
      victim.intent = "Dead";
      const deathTimer = Math.min(
        36,
        state.rules.respawnBase + victim.level * state.rules.respawnPerLevel + Math.min(10, state.t / 180),
      );
      victim.respawnAt = state.t + deathTimer;
      victim.statuses = [];
      victim.lastHitBy = null;
      const killerChamp = killer && killer.kind === "champion" && killer.team !== victim.team ? killer : null;
      let assistIds: string[] = [];
      let shutdownGold = 0;
      if (killerChamp) {
        const xpGain = 90 + victim.level * 12;
        // Shutdown bounty on fed victims (deterministic, capped) to enable comebacks.
        shutdownGold = Math.min(
          state.rules.shutdownGoldCap,
          Math.max(0, (victim.kills - 2) * state.rules.shutdownGoldPerKill),
        );
        killerChamp.kills += 1;
        killerChamp.gold += state.rules.killGold + shutdownGold;
        killerChamp.goldEarned += state.rules.killGold + shutdownGold;
        grantXp(state, killerChamp, xpGain, economyHooks);
        const takedown = (c: MobaChampion): void => {
          if (onTakedown(state, c)) refreshBuffedChampionStats(state, c);
        };
        takedown(killerChamp);
        // Assists: enemies who damaged the victim in the last 8 s, excluding the killer.
        const seen = new Set<string>();
        for (const a of victim.assistLog) {
          if (state.tick - a.tick > 80 || a.id === killerChamp.id || seen.has(a.id)) continue;
          const helper = state.champions.find((c) => c.id === a.id);
          if (!helper || helper.team === victim.team) continue;
          seen.add(a.id);
          helper.assists += 1;
          helper.gold += state.rules.assistGold;
          helper.goldEarned += state.rules.assistGold;
          grantXp(state, helper, 35 + victim.level * 5, economyHooks);
          takedown(helper);
          assistIds.push(helper.id);
        }
        assistIds = assistIds.sort();
      }
      victim.assistLog = [];
      const payload: Record<string, unknown> = {
        victim_id: victim.id,
        victim_team: victim.team,
        victim_champ: victim.champ,
        killer_id: killerChamp ? killerChamp.id : killer ? killer.id : null,
        killer_team: killerChamp ? killerChamp.team : killer ? killer.team : null,
        killer_kind: killerChamp ? "champion" : killer ? killer.kind : null,
        assists: assistIds,
        bounty: shutdownGold,
        respawn_at: round2(victim.respawnAt),
      };
      emit("champion_killed", payload);
    },
    onMinionDeath: (minion, killerChampion) => {
      minion.alive = false;
      minion.hp = 0;
      const dyingTeam = minion.team;
      const enemy = enemyOf(dyingTeam);
      // Last-hit gold goes to the champion who dealt the killing blow.
      if (killerChampion && killerChampion.team === enemy) {
        killerChampion.gold += minion.goldValue;
        killerChampion.goldEarned += minion.goldValue;
        killerChampion.cs += 1;
        emit("minion_kill", {
          killer_id: killerChampion.id,
          team: killerChampion.team,
          lane: minion.lane,
          minion_kind: minion.minionKind,
          gold: minion.goldValue,
          wave: minion.wave,
        });
      }
      // Nearby enemy champions share XP regardless of who landed the last hit.
      const nearby = state.champions.filter(
        (c) => c.alive && c.team === enemy && dist(c.x, c.y, minion.x, minion.y) <= 9,
      );
      if (nearby.length > 0) {
        const share = minion.xpValue / nearby.length;
        for (const c of nearby) grantXp(state, c, share, economyHooks);
      }
    },
    onStructureDeath: (structure, killerChampion) => {
      structure.alive = false;
      structure.hp = 0;
      const owner = structure.team;
      const winners = enemyOf(owner);
      const goldEach = structure.structureKind === "tower" ? state.rules.towerGold / 5 : structure.structureKind === "inhibitor" ? 140 : 0;
      if (goldEach > 0) {
        for (const c of state.champions) {
          if (c.team !== winners) continue;
          c.gold += goldEach;
          c.goldEarned += goldEach;
          grantXp(state, c, 70, economyHooks);
        }
      }
      emit("structure_destroyed", {
        structure_id: structure.id,
        owner,
        structure_kind: structure.structureKind,
        lane: structure.lane,
        tier: structure.tier,
        killer_id: killerChampion ? killerChampion.id : null,
        killer_team: winners,
      });
      if (
        structure.structureKind === "tower" &&
        structure.tier === "outer" &&
        !state.firstTowerClaimed
      ) {
        state.firstTowerClaimed = true;
        for (const c of state.champions) {
          if (c.team !== winners) continue;
          c.gold += state.rules.firstTowerGold / 5;
          c.goldEarned += state.rules.firstTowerGold / 5;
          grantXp(state, c, state.rules.firstTowerXp, economyHooks);
        }
        emit("first_tower_bonus", {
          team: winners,
          structure_id: structure.id,
          lane: structure.lane,
          gold: state.rules.firstTowerGold,
          xp: state.rules.firstTowerXp,
        });
      }
      if (structure.structureKind === "inhibitor") {
        structure.respawnAt = state.t + 240;
        emit("inhibitor_destroyed", {
          inhibitor_id: structure.id,
          owner,
          lane: structure.lane,
          respawn_at: structure.respawnAt,
        });
      }
      if (structure.structureKind === "nexus") {
        if (!state.ended) {
          state.ended = true;
          state.winner = winners;
          state.endReason = "nexus";
        }
        emit("nexus_destroyed", { nexus_team: owner, winner: state.winner });
      }
    },
    onStructureDamaged: (structure, source) => {
      if (structure.structureKind !== "tower" || structure.tier !== "outer") return;
      if (structure.plates <= 0 || state.t >= state.rules.platingExpiresAt) return;
      while (structure.plates > 0) {
        const destroyed = state.rules.plateCount - structure.plates + 1;
        const threshold = 1 - 0.12 * destroyed;
        if (structure.hp / Math.max(1, structure.maxHp) > threshold + 1e-9) break;
        structure.plates -= 1;
        const attackers = state.champions.filter(
          (c) => c.alive && c.team === source.team && dist(c.x, c.y, structure.x, structure.y) <= 8,
        );
        const shares = attackers.length > 0 ? attackers : [source];
        const goldEach = state.rules.plateGold / shares.length;
        for (const c of shares) {
          c.gold += goldEach;
          c.goldEarned += goldEach;
          grantXp(state, c, state.rules.plateXp, economyHooks);
        }
        emit("plate_destroyed", {
          structure_id: structure.id,
          team: source.team,
          owner: structure.team,
          lane: structure.lane,
          plates_left: structure.plates,
          gold: state.rules.plateGold,
          xp: state.rules.plateXp,
        });
      }
    },
    onChampionHitChampion: (source, target) => {
      // Tower aggro: the defending team's tower in range of the attacker focuses the attacker.
      for (const s of state.structures) {
        if (!s.alive || s.team !== target.team) continue;
        if (s.structureKind === "inhibitor") continue;
        if (s.structureKind === "nexus" && !s.exposed) continue;
        const range = s.structureKind === "nexus" ? state.rules.nexusRange : state.rules.towerRange;
        if (dist(source.x, source.y, s.x, s.y) <= range + 0.4) {
          s.aggroChampionId = source.id;
          s.aggroUntil = state.t + 3.0;
        }
      }
    },
    onRecallInterrupted: (champ, reason) => {
      if (champ.recallStartTick === null) return;
      champ.recallStartTick = null;
      champ.recallEndTick = null;
      emit("recall_interrupted", { unit_id: champ.id, team: champ.team, reason });
    },
  };

  const minionStructureMultiplier = (): number => {
    let m = 0.82;
    if (state.pressure) m += 0.45 + Math.min(1.0, ((state.t - state.rules.pressureT) / 60) * 0.12);
    if (state.suddenDeath) m += 0.35;
    return m;
  };

  const updateNexusExposure = (): void => {
    for (const s of state.structures) {
      if (s.structureKind !== "nexus" || s.exposed) continue;
      const inner = state.structures.filter((t) => t.team === s.team && t.structureKind === "tower" && t.tier === "inner");
      const exposed = state.suddenDeath || inner.some((t) => !t.alive);
      if (!exposed) continue;
      s.exposed = true;
      emit("nexus_exposed", { team: s.team, reason: state.suddenDeath ? "sudden_death" : "inner_tower_destroyed" });
    }
  };

  const spawnWave = (): void => {
    state.waveCount += 1;
    const wave = state.waveCount;
    const perWave: Array<{ kind: MinionKind; count: number }> = [
      { kind: "melee", count: 3 },
      { kind: "caster", count: 3 },
    ];
    if (wave % 3 === 0) perWave.push({ kind: "siege", count: 1 });
    if (state.pressure) perWave.push({ kind: "super", count: 1 });
    let spawned = 0;
    const bannerConsumed = new Set<MobaTeam>();
    for (const lane of LANES) {
      for (const team of ["blue", "red"] as const) {
        const enemy = enemyOf(team);
        const minionPower = activeTeamMinionPowerMult(state, team);
        // Destroying an inhibitor spawns a super minion in that lane until it respawns.
        const brokenInhibitor = state.structures.find(
          (s) => s.team === enemy && s.lane === lane && s.structureKind === "inhibitor" && !s.alive,
        );
        const progress = state.objectiveProgress?.[team];
        const bannerActive = !!progress && progress.bannerWaves > 0 && progress.bannerUntil > state.t;
        const list: Array<{ kind: MinionKind; count: number; banner?: boolean }> = perWave.slice();
        if (brokenInhibitor) list.push({ kind: "super", count: 1 });
        if (bannerActive) list.push({ kind: "siege", count: 1, banner: true });
        let row = 0;
        for (const group of list) {
          for (let k = 0; k < group.count; k++) {
            const kind = group.kind;
            const banner = group.banner === true;
            const dir = team === "blue" ? 1 : -1;
            const baseS = team === "blue" ? 0.025 : 0.975;
            const s = Math.max(0.012, Math.min(0.988, baseS + dir * row * 0.0042));
            // The same offset for both teams is the x/y mirror: the lane normal mirrors too.
            const off = ((row % 3) - 1) * 0.5;
            const p = minionPoint(lane, s, off);
            const scaleHp = 1 + wave * (kind === "super" ? 0.03 : 0.015) + (state.t / 60) * 0.02;
            let hp = 340;
            let atk = 19;
            let range = 1.5;
            let speed = 3.4;
            let gold = 17;
            let xp = 18;
            if (kind === "caster") {
              hp = 240;
              atk = 25;
              range = 5;
              speed = 3.25;
              gold = 22;
              xp = 22;
            } else if (kind === "siege") {
              hp = 620;
              atk = 42;
              range = 6;
              speed = 3.05;
              gold = 45;
              xp = 45;
            } else if (kind === "super") {
              hp = 900;
              atk = 58;
              range = 1.9;
              speed = 3.6;
              gold = 60;
              xp = 60;
            }
            if (banner) {
              hp = 900;
              atk = 55;
              range = 1.6;
              speed = 3.8;
              gold = 25;
              xp = 25;
            }
            hp *= scaleHp * minionPower;
            atk *= (1 + wave * 0.018 + (state.t / 60) * 0.018) * minionPower;
            const minion: MobaMinion = {
              kind: "minion",
              id: `${team}:m${state.minionSeq}`,
              team,
              lane,
              minionKind: kind,
              wave,
              s,
              off,
              x: p.x,
              y: p.y,
              hp,
              maxHp: hp,
              atk,
              range,
              speed,
              attackCd: 0,
              targetId: null,
              alive: true,
              goldValue: gold,
              xpValue: xp,
              lastX: p.x,
              lastY: p.y,
              prevX: p.x,
              prevY: p.y,
              ...(banner ? { banner: true } : {}),
            };
            state.minionSeq += 1;
            state.minions.push(minion);
            spawned += 1;
            row += 1;
          }
        }
        if (bannerActive && !bannerConsumed.has(team)) {
          bannerConsumed.add(team);
          progress!.bannerWaves = Math.max(0, progress!.bannerWaves - 1);
        }
      }
    }
    emit("wave_spawn", { wave, minions: spawned, pressure: state.pressure });
  };

  const respawnChampions = (): void => {
    for (const c of state.champions) {
      if (c.alive || state.t + 1e-9 < c.respawnAt) continue;
      const pos = fountainSpawn(c.team, c.slot);
      c.alive = true;
      c.respawnAt = 1e9;
      c.x = pos.x;
      c.y = pos.y;
      c.hp = c.maxHp;
      c.statuses = [];
      c.recallStartTick = null;
      c.recallEndTick = null;
      c.castLockUntil = 0;
      c.autoCd = 0;
      c.retreating = false;
      resetNav(c);
      c.lastDamagedTick = -999;
      c.intent = "Respawn";
      emit("champion_respawn", { unit_id: c.id, team: c.team, level: c.level });
    }
  };

  function minionPickTarget(m: MobaMinion): { actor: ReturnType<typeof findActor>; targetS: number } | null {
    const enemy = enemyOf(m.team);
    // Keep a valid current target to avoid target churn.
    const current = m.targetId ? findActor(state, m.targetId) : null;
    if (
      current &&
      current.alive &&
      current.team === enemy &&
      dist(m.x, m.y, current.x, current.y) <= 8 &&
      canSee(state, m.team, current) &&
      (current.kind !== "structure" || structureTargetable(state, current))
    ) {
      const proj = current.kind === "structure" && current.lane === m.lane && current.structureKind === "tower"
        ? { s: current.s }
        : projectToLane(m.lane, current.x, current.y);
      return { actor: current, targetS: proj.s };
    }
    let bestMinion: MobaMinion | null = null;
    let bestD = 7.0;
    for (const x of state.minions) {
      if (!x.alive || x.team !== enemy) continue;
      const d = dist(m.x, m.y, x.x, x.y);
      if ((d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && bestMinion && x.id < bestMinion.id)) && canSee(state, m.team, x)) {
        bestMinion = x;
        bestD = d;
      }
    }
    if (bestMinion) {
      return { actor: bestMinion, targetS: projectToLane(m.lane, bestMinion.x, bestMinion.y).s };
    }
    let bestChamp: MobaChampion | null = null;
    let bestC = 6.2;
    for (const c of state.champions) {
      if (!c.alive || c.team !== enemy) continue;
      const d = dist(m.x, m.y, c.x, c.y);
      if ((d < bestC - 1e-9 || (Math.abs(d - bestC) <= 1e-9 && bestChamp && c.id < bestChamp.id)) && canSee(state, m.team, c)) {
        bestChamp = c;
        bestC = d;
      }
    }
    if (bestChamp) return { actor: bestChamp, targetS: projectToLane(m.lane, bestChamp.x, bestChamp.y).s };
    let bestStruct: MobaStructure | null = null;
    let bestSD = 6.8;
    for (const s of state.structures) {
      if (!s.alive || s.team !== enemy || !structureTargetable(state, s)) continue;
      const d = dist(m.x, m.y, s.x, s.y);
      if (d < bestSD - 1e-9 || (Math.abs(d - bestSD) <= 1e-9 && bestStruct && s.id < bestStruct.id)) {
        bestStruct = s;
        bestSD = d;
      }
    }
    if (bestStruct) {
      const targetS =
        bestStruct.structureKind === "tower" && bestStruct.lane === m.lane
          ? bestStruct.s
          : projectToLane(m.lane, bestStruct.x, bestStruct.y).s;
      return { actor: bestStruct, targetS };
    }
    return null;
  }

  const updateMinions = (): void => {
    const structureMult = minionStructureMultiplier();
    const minionOrder = state.minions.slice().sort((a, b) => {
      const ka = orderKey(state.seed, state.tick, a.id);
      const kb = orderKey(state.seed, state.tick, b.id);
      return ka - kb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    for (const m of minionOrder) {
      if (!m.alive) continue;
      const picked = minionPickTarget(m);
      if (picked && picked.actor) {
        const target = picked.actor;
        m.targetId = target.id;
        const targetRadius = target.kind === "structure" ? 1.1 : 0.3;
        const d = dist(m.x, m.y, target.x, target.y);
        if (d <= m.range + targetRadius) {
          if (state.t + 1e-9 >= m.attackCd) {
            let raw = m.atk;
            if (target.kind === "structure") raw *= structureMult;
            // Creeps pressure heroes but should not be the primary killer in most fights.
            if (target.kind === "champion") raw *= 0.62;
            launchAttack(state, m, target, raw, hooks);
            const interval = m.minionKind === "caster" ? 1.35 : m.minionKind === "siege" ? 1.7 : m.minionKind === "super" ? 1.05 : 1.15;
            m.attackCd = state.t + interval;
            m.attackT = state.t;
          }
        } else {
          // Advance along the lane toward the target's projection; stay on the lane route.
          const stepS = (m.speed * DT) / laneLengthSafe(m.lane);
          // Never past the target's projection: overshooting it walked the minion back and forth.
          const ahead = picked.targetS - m.s;
          if (ahead > 0.0015) m.s = Math.min(0.995, m.s + Math.min(stepS, ahead));
          else if (ahead < -0.0015) m.s = Math.max(0.005, m.s - Math.min(stepS, -ahead));
          placeMinion(m);
        }
      } else {
        m.targetId = null;
        const dir = m.team === "blue" ? 1 : -1;
        m.s = Math.max(0.008, Math.min(0.992, m.s + (dir * m.speed * DT) / laneLengthSafe(m.lane)));
        placeMinion(m);
      }
    }
    // Remove dead minions after all actors had a chance to see them this tick.
    state.minions = state.minions.filter((m) => m.alive);
  };

  function placeMinion(m: MobaMinion): void {
    const p = minionPoint(m.lane, m.s, m.off);
    m.x = p.x;
    m.y = p.y;
  }

  function laneLengthSafe(lane: Lane): number {
    return laneLength(lane);
  }

  const updateStructures = (): void => {
    const scale = 1 + Math.min(0.7, state.t / 1500);
    if (state.t >= state.rules.platingExpiresAt) {
      for (const s of state.structures) if (s.plates > 0) s.plates = 0;
    }
    const structureOrder = state.structures.slice().sort((a, b) => {
      const ka = orderKey(state.seed, state.tick, a.id);
      const kb = orderKey(state.seed, state.tick, b.id);
      return ka - kb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    for (const s of structureOrder) {
      if (!s.alive) {
        if (s.structureKind === "inhibitor" && s.respawnAt !== null && state.t + 1e-9 >= s.respawnAt) {
          s.alive = true;
          s.hp = s.maxHp;
          s.respawnAt = null;
          s.targetId = null;
          emit("structure_respawned", {
            structure_id: s.id,
            structure_kind: s.structureKind,
            team: s.team,
            lane: s.lane,
            hp: s.maxHp,
          });
        }
        continue;
      }
      if (s.structureKind === "nexus" && !s.exposed) {
        s.targetId = null;
        continue;
      }
      if (s.structureKind === "inhibitor") {
        s.targetId = null;
        continue;
      }
      const range = s.structureKind === "nexus" ? state.rules.nexusRange : state.rules.towerRange;
      const enemy = enemyOf(s.team);
      let target: ReturnType<typeof findActor> = null;
      // 1) Aggro champion, if still valid.
      if (s.aggroChampionId && state.t < s.aggroUntil) {
        const aggro = state.champions.find((c) => c.id === s.aggroChampionId);
        if (aggro && aggro.alive && aggro.team === enemy && dist(aggro.x, aggro.y, s.x, s.y) <= range && canSee(state, s.team, aggro)) {
          target = aggro;
        } else {
          s.aggroChampionId = null;
        }
      }
      // 2) Closest enemy minion in range.
      if (!target) {
        let best: MobaMinion | null = null;
        let bestD = range + 1e-9;
        for (const m of state.minions) {
          if (!m.alive || m.team !== enemy) continue;
          const d = dist(m.x, m.y, s.x, s.y);
          if ((d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && best && m.id < best.id)) && canSee(state, s.team, m)) {
            best = m;
            bestD = d;
          }
        }
        target = best;
      }
      // 3) Lowest-HP enemy champion in range.
      if (!target) {
        let best: MobaChampion | null = null;
        let bestScore = Infinity;
        for (const c of state.champions) {
          if (!c.alive || c.team !== enemy) continue;
          const d = dist(c.x, c.y, s.x, s.y);
          if (d > range) continue;
          const score = c.hp / c.maxHp * 8 + d * 0.05;
          if ((score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && best && c.id < best.id)) && canSee(state, s.team, c)) {
            best = c;
            bestScore = score;
          }
        }
        target = best;
      }
      s.targetId = target ? target.id : null;
      if (target && state.t + 1e-9 >= s.attackCd) {
        const raw = s.atk * scale;
        const damage = launchAttack(state, s, target, raw, hooks);
        emit("structure_attack", {
          structure_id: s.id,
          structure_kind: s.structureKind,
          team: s.team,
          target_id: target.id,
          target_kind: target.kind,
          damage: round2(damage),
          x: round2(s.x),
          y: round2(s.y),
          tx: round2(target.x),
          ty: round2(target.y),
        });
        const aps = s.structureKind === "nexus" ? 1.0 : state.rules.towerAttacksPerSecond;
        s.attackCd = state.t + 1 / aps;
      }
    }
  };

  const fountainBurn = (): void => {
    for (const c of state.champions) {
      if (!c.alive) continue;
      const enemyFountain = FOUNTAIN[enemyOf(c.team)];
      if (dist(c.x, c.y, enemyFountain.x, enemyFountain.y) <= MOBA_MAP.fountainRadius) {
        applyDamage(state, null, c.id, c.maxHp * 0.06, "true", hooks, { isAttack: false });
      }
    }
  };

  const passiveIncome = (): void => {
    // Called once per second.
    for (const c of state.champions) {
      if (!c.alive) continue;
      c.gold += state.rules.passiveGoldPerSecond;
      c.goldEarned += state.rules.passiveGoldPerSecond;
      grantXp(state, c, state.rules.xpPassivePerSecond, economyHooks);
    }
  };

  const passiveRegen = (): void => {
    for (const c of state.champions) {
      if (!c.alive) continue;
      // Fountain healing is handled in the AI champion loop (with shopping). Here: base regen.
      if (!(c.x === FOUNTAIN[c.team].x && c.y === FOUNTAIN[c.team].y)) {
        c.hp = Math.min(c.maxHp, c.hp + c.stats.regen * DT);
      }
    }
  };

  const checkPressure = (): void => {
    if (!state.pressure && state.t + 1e-9 >= state.rules.pressureT) {
      state.pressure = true;
      emit("pressure_start", { at: round2(state.t), hard_cap_at: state.rules.hardCap });
    }
    if (!state.suddenDeath && state.t + 1e-9 >= state.rules.hardCap - 240) {
      state.suddenDeath = true;
      emit("sudden_death", { at: round2(state.t) });
    }
  };

  const teamStructureScore = (team: MobaTeam): number => {
    let score = 0;
    for (const s of state.structures) {
      if (s.team !== team || !s.alive) continue;
      score += s.structureKind === "nexus" ? 4000 : 600;
      score += (s.hp / s.maxHp) * (s.structureKind === "nexus" ? 1200 : 300);
    }
    for (const c of state.champions) if (c.team === team) score += c.goldEarned * 0.04;
    const progress = state.objectiveProgress?.[team];
    if (progress) score += progress.aspects * 100 + progress.colossusKills * 250;
    return score;
  };

  const resolveHardCap = (): void => {
    const blueScore = teamStructureScore("blue");
    const redScore = teamStructureScore("red");
    emit("hard_cap", { blue_score: round2(blueScore), red_score: round2(redScore) });
    if (Math.abs(blueScore - redScore) < 1e-6) {
      state.winner = "draw";
      state.endReason = "hard_cap_draw";
    } else {
      state.winner = blueScore > redScore ? "blue" : "red";
      state.endReason = "hard_cap";
    }
    state.ended = true;
  };

  const teamSummary = (team: MobaTeam) => {
    const champs = state.champions.filter((c) => c.team === team);
    return {
      kills: champs.reduce((n, c) => n + c.kills, 0),
      deaths: champs.reduce((n, c) => n + c.deaths, 0),
      assists: champs.reduce((n, c) => n + c.assists, 0),
      gold: Math.round(champs.reduce((n, c) => n + c.goldEarned, 0)),
      towers: state.structures.filter((s) => s.team !== team && s.structureKind === "tower" && !s.alive).length,
    };
  };

  const recorder = prior?.recorder ?? (noFrames ? null : new TickReplayRecorder(state));
  // A prior recorder already holds the checkpoint tick.
  if (!prior) recorder?.record(state.tick, state);

  const isFreshStart = !opts.startFrom;
  if (isFreshStart) {
    emit("match_start", {
      seed: state.seed,
      blue_picks: state.champions.filter((c) => c.team === "blue").map((c) => c.champ),
      red_picks: state.champions.filter((c) => c.team === "red").map((c) => c.champ),
      blue_roles: state.champions.filter((c) => c.team === "blue").map((c) => c.slot),
      red_roles: state.champions.filter((c) => c.team === "red").map((c) => c.slot),
      hard_cap: state.rules.hardCap,
      pressure_at: state.rules.pressureT,
    });
    if (!noFrames) frames.push(sampleFrame(state));
  }

  const stopTick = opts.untilTick ?? Math.round(state.rules.hardCap * MOBA_TICK_RATE);
  const maxTick = Math.max(state.tick, stopTick);
  const endTick = Math.min(Math.round(state.rules.hardCap * MOBA_TICK_RATE), stopTick);
  let lastEndEmitted = false;

  for (let tick = state.tick + 1; tick <= maxTick; tick++) {
    if (tick > endTick) break;
    if (state.ended) break;
    state.tick = tick;
    state.t = tick / MOBA_TICK_RATE;

    // 1) Respawns, neutral camp timers/buffs and scheduled wave spawns.
    respawnChampions();
    updateCamps(state, hooks);
    updateWards(state, hooks);
    if (tick >= state.nextWaveTick && state.t < state.rules.hardCap - 1e-9) {
      spawnWave();
      state.nextWaveTick += Math.round(state.rules.waveInterval * MOBA_TICK_RATE);
    }

    // 2) Shots and casts under way, then AI + champion actions.
    stepCombat(state, hooks);
    updateSightings(state);
    tickMobaAi(state, config, hooks, trace, { objectiveHook: JUNGLE_OBJECTIVE_HOOK });

    // 3) Minions, structures, fountains.
    updateMinions();
    separateUnits(state);
    updateStructures();
    fountainBurn();
    passiveRegen();
    tickPassives(state);

    // 4) Clock, exposure, passive income.
    checkPressure();
    updateNexusExposure();
    if (tick % 10 === 0) passiveIncome();

    // 5) End conditions.
    if (!state.ended && state.t + 1e-9 >= state.rules.hardCap) {
      resolveHardCap();
    }
    recorder?.record(tick, state);
    if (depthsEnded(state) && !lastEndEmitted) {
      if (state.endReason === null) {
        state.endReason = state.winner === "blue" || state.winner === "red" ? "nexus" : "unknown";
      }
      if (!state.ended) state.ended = true;
      emit("match_end", {
        winner: state.winner,
        reason: state.endReason,
        blue: teamSummary("blue"),
        red: teamSummary("red"),
        duration: round2(state.t),
      });
      lastEndEmitted = true;
      if (!noFrames) frames.push(sampleFrame(state));
      break;
    }

    if (!noFrames && tick % 5 === 0) frames.push(sampleFrame(state));
    if (everyTicks && tick % everyTicks === 0 && !state.ended) {
      checkpoints.push({ version: 1, state: clone(state), tick });
    }
  }

  const result: MobaResult = {
    state,
    events,
    frames,
    renderFrames: recorder && frames.length > 0 ? makeTickRenderFrames(recorder, frames) : [],
    digest: digestMoba(events, state),
    tickCount: state.tick,
    aiTrace,
  };
  if (every === undefined) return result;
  const run: MobaRun = { ...result, checkpoints, recorder: recorder!, config: clone(config), checkpointEveryS: every };
  return run;
}

/** JSON with sorted keys and exact numbers (canonicalJSON rounds `t`, which would hide a moved call). */
function exactKey(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  );
}

/**
 * Same result as a full run of `config`, resumed from the last checkpoint of
 * `previous` before the first call that differs. `previous` is not mutated.
 */
export function rerunWithCalls(previous: MobaRun, config: MobaConfig): MobaRun {
  const opts = { checkpointEveryS: previous.checkpointEveryS };
  if (exactKey({ ...previous.config, calls: 0 }) !== exactKey({ ...config, calls: 0 })) return runMoba(config, opts);
  const before = previous.config.calls ?? [];
  const after = config.calls ?? [];
  let same = 0;
  while (same < before.length && same < after.length && exactKey(before[same]) === exactKey(after[same])) same++;
  // Calls are consumed in array order, so nothing can differ before the earlier of the two times.
  const divergesAt = Math.min(before[same]?.t ?? Infinity, after[same]?.t ?? Infinity);
  // Same comparison as consumeCoachCalls: a checkpoint at or past the call time has already missed it.
  const from = previous.checkpoints.filter((c) => c.state.t + 1e-9 < divergesAt).at(-1);
  if (!from) return runMoba(config, opts);
  const kept = <T extends { tick: number }>(items: T[]): T[] => items.filter((item) => item.tick <= from.tick);
  return runTicks(config, { ...opts, startFrom: from }, {
    events: kept(previous.events),
    frames: kept(previous.frames),
    aiTrace: kept(previous.aiTrace),
    checkpoints: kept(previous.checkpoints),
    recorder: previous.recorder.fork(from.tick),
  }) as MobaRun;
}

function depthsEnded(state: MobaState): boolean {
  return state.ended && state.winner !== null;
}

export function simulateMoba(config: MobaConfig, opts: Omit<MobaRunOptions, "startFrom"> = {}): MobaResult {
  return runMoba(config, opts);
}

/** Capture a resumable state at an exact tick (no match_end even if the game would have ended). */
export function createMobaCheckpoint(config: MobaConfig, tick: number): MobaCheckpoint {
  const r = runMoba(config, { untilTick: tick, noFrames: true });
  return { version: 1, state: clone(r.state), tick: r.state.tick };
}

/** Resume a run from a checkpoint. The returned events only cover ticks after the checkpoint. */
export function resumeMoba(
  config: MobaConfig,
  checkpoint: MobaCheckpoint,
  opts: Omit<MobaRunOptions, "startFrom"> = {},
): MobaResult {
  return runMoba(config, { ...opts, startFrom: checkpoint });
}

export function digestMoba(events: MobaEvent[], state: MobaState): string {
  return sha256Hex(canonicalJSON(events) + "\n" + canonicalJSON(state));
}

export function defaultMobaConfig(seed = 20261221): MobaConfig {
  return {
    seed,
    blue: { picks: [...DEFAULT_BLUE_PICKS] },
    red: { picks: [...DEFAULT_RED_PICKS] },
  };
}

export { MAX_LEVEL, xpForLevel };
