/**
 * MOBA Exhibition — public contracts.
 *
 * This mode is intentionally separate from the arena MatchState/simulate loop.
 * It reuses champion definitions and structured ability data, but owns its map,
 * actors, economy, waves, structures, AI, checkpoints and event log.
 */
import type { Engage, Setup } from "./ai/engage.js";
import type { PlayerAttrs, Team } from "../types.js";

export type MobaTeam = Team;
export type Lane = "top" | "mid" | "bot";
export type Role = "top" | "jungle" | "mid" | "adc" | "support";

export const LANES: readonly Lane[] = ["top", "mid", "bot"] as const;
export const MOBA_DT = 0.1;
export const MOBA_TICK_RATE = 10;

export type Goal = "LANE" | "PUSH" | "DEFEND" | "GROUP" | "RESET" | "CLOSE";
export type JobKind =
  | "farm"
  | "push"
  | "defend"
  | "gank"
  | "group"
  | "split"
  | "close"
  | "recall"
  | "retreat"
  | "jungle";

export type CoachCallKind = "group" | "push" | "defend" | "retreat" | "split";

export interface CoachCall {
  /** Sim time in seconds. */
  t: number;
  team: MobaTeam;
  kind: CoachCallKind;
  lane?: Lane;
}

export interface ActiveCall {
  team: MobaTeam;
  kind: CoachCallKind;
  lane: Lane | null;
  issuedTick: number;
  expiresTick: number;
  count: number;
}

export interface MobaStats {
  hp: number;
  regen: number;
  atk: number;
  pow: number;
  pres: number;
  mres: number;
  as: number;
  crit: number;
  range: number;
  ms: number;
  cdr: number;
}

export interface MobaStatus {
  kind: "stun" | "root" | "silence" | "slow" | "weaken" | "shield" | "speed";
  until: number;
  /** slow: fraction; weaken: outgoing damage multiplier reduction; shield: remaining HP; speed: bonus. */
  value: number;
}

export type CampArchetype = "buff" | "minor" | "serpent" | "leviathan";
export type CampSide = MobaTeam | "river";
export type ChampionBuffKind = "sentinel_haste" | "ember_fervor";
export type TeamBuffKind = "tide_serpent" | "abyssal_command";

/** Personal buff granted to the champion that lands the last hit on a buff camp. */
export interface MobaChampionBuff {
  kind: ChampionBuffKind;
  name: string;
  sourceId: string;
  acquiredAt: number;
  expiresAt: number;
  atkMult: number;
  powMult: number;
  cdrBonus: number;
  asBonus: number;
}

/** Team-wide buff granted by an epic river objective. */
export interface MobaTeamBuff {
  kind: TeamBuffKind;
  name: string;
  sourceId: string;
  acquiredAt: number;
  expiresAt: number;
  atkMult: number;
  powMult: number;
  cdrBonus: number;
  minionPowerMult: number;
}

/**
 * Neutral jungle camp or epic river objective. All neutral units are
 * unaffiliated (`team: "neutral"`) and attackable by either side.
 */
export interface MobaCamp {
  /** Camp (jungle creep) or epic river objective. */
  kind: "camp" | "objective";
  id: string;
  name: string;
  archetype: CampArchetype;
  /** Home jungle half for camps, or "river" for epic objectives. */
  side: CampSide;
  /** Neutral affinity: neither team owns it. */
  team: "neutral";
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  range: number;
  attackInterval: number;
  attackCd: number;
  aggroChampionId: string | null;
  aggroUntil: number;
  alive: boolean;
  /** Completed spawn cycles; 0 before the first spawn. */
  spawnCount: number;
  /** Absolute sim time of the next spawn (1e9 while alive). */
  respawnAt: number;
  firstSpawnAt: number;
  respawnSeconds: number;
  goldValue: number;
  xpValue: number;
  teamGold: number;
  teamXp: number;
  championBuff: ChampionBuffKind | null;
  teamBuff: TeamBuffKind | null;
  lastSlainByTeam: MobaTeam | null;
  lastSlainById: string | null;
  lastSlainAt: number | null;
  lastSlainTick: number | null;
}

export type WardKind = "stealth" | "control";

/** Permanent/objective progress per team (Tide aspects, capstone, Banner). */
export interface MobaTeamObjectiveState {
  /** Tide aspects earned, 0..4. */
  aspects: number;
  /** True once all four aspects are owned (permanent Tidebound). */
  tidecall: boolean;
  /** Maelstrom window after a post-soul objective kill. */
  maelstromUntil: number;
  /** Colossus Banner window + remaining empowered waves. */
  bannerUntil: number;
  bannerWaves: number;
  colossusKills: number;
  /** Last aspect name earned (Riptide/Emberflow/Mistveil/Quakeheart). */
  lastAspect: string | null;
}

/** A placed vision ward. Wards are plain serialized state (deterministic). */
export interface MobaWard {
  id: string;
  team: MobaTeam;
  kind: WardKind;
  ownerId: string;
  champion: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  placedAt: number;
  expiresAt: number;
}

export interface MobaChampion {
  kind: "champion";
  id: string;
  team: MobaTeam;
  slot: Role;
  champ: string;
  /** The player's skill: it changes decisions and hands, never `stats`. */
  attrs: PlayerAttrs;
  level: number;
  xp: number;
  gold: number;
  items: string[];
  build: string[];
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  stats: MobaStats;
  alive: boolean;
  respawnAt: number;
  autoCd: number;
  cds: { Q: number; W: number; R: number };
  castLockUntil: number;
  statuses: MobaStatus[];
  /** Passive counters and end times (passives.ts). */
  passive: Record<string, number>;
  /** Active personal buffs from buff camps (serialized/checkpoint-safe). */
  buffs: MobaChampionBuff[];
  recallStartTick: number | null;
  recallEndTick: number | null;
  lastHitBy: string | null;
  lastDamagedTick: number;
  assistLog: Array<{ id: string; tick: number }>;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  goldEarned: number;
  damageToChampions: number;
  damageToStructures: number;
  /** Current vector instruction, for UI/debug. */
  intent: string;
  job: JobKind | "none";
  jobLane: Lane | null;
  jobSinceTick: number;
  jobExpiresTick: number;
  jobUtility: number;
  jobTargetId: string | null;
  /** When `jobTargetId` last changed: teammates join it after a delay. */
  targetSinceTick: number;
  /** The carry threat last seen, and since when. */
  peelCall: { id: string; tick: number; seenTick: number } | null;
  /** When the champion was last called to its team (group, close, defend). */
  calledTick: number;
  /** Neutral camp/objective id currently targeted by a jungle job (serialized). */
  campTargetId: string | null;
  /** Trinket charges and recharge timers (serialized for checkpoint parity). */
  wardCharges: number;
  controlWardCharges: number;
  wardRechargeAt: number;
  controlWardRechargeAt: number;
  retreating: boolean;
  /** The way being fled (threat.ts retreatRoute), while the flight lasts. */
  fleeRoute?: Array<{ x: number; y: number; underTower?: true }>;
  /** When the flight first reached its haven. */
  havenTick?: number;
  /** A defender who found its tower quiet and went to farm: kept until an enemy comes clearly near. */
  laneQuiet?: boolean;
  /** Position anchored by the macro job. */
  anchorX: number;
  anchorY: number;
  /** Cached deterministic navigation path (presentation-free, serialized for checkpoints). */
  navPath: Array<{ x: number; y: number }>;
  navGoalX: number;
  navGoalY: number;
  navIndex: number;
  navRepathTick: number;
  /** Committed spacing heading and when it may be re-picked; moveUntil is 0 unless backing off a threat. */
  moveX?: number;
  moveY?: number;
  moveUntil?: number;
  /** Where the unit stood at the start of this tick and of the one before: what a shot is led by. */
  lastX?: number;
  lastY?: number;
  prevX?: number;
  prevY?: number;
}

export type MinionKind = "melee" | "caster" | "siege" | "super";

export interface MobaMinion {
  kind: "minion";
  id: string;
  team: MobaTeam;
  lane: Lane;
  minionKind: MinionKind;
  wave: number;
  /** Progress along lane path 0..1 from blue base to red base. */
  s: number;
  off: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  atk: number;
  range: number;
  speed: number;
  attackCd: number;
  targetId: string | null;
  /** Sim time of the last attack; unset until the first one. */
  attackT?: number;
  alive: boolean;
  goldValue: number;
  xpValue: number;
  /** Colossus Banner empowered minion (extra durable/damaging). */
  banner?: boolean;
  lastX?: number;
  lastY?: number;
  prevX?: number;
  prevY?: number;
}

export type StructureKind = "tower" | "nexus" | "inhibitor";

export interface MobaStructure {
  kind: "structure";
  id: string;
  team: MobaTeam;
  structureKind: StructureKind;
  lane: Lane | null;
  tier: "outer" | "inner" | null;
  s: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  range: number;
  atk: number;
  attackCd: number;
  targetId: string | null;
  aggroChampionId: string | null;
  aggroUntil: number;
  exposed: boolean;
  /** Inhibitors respawn; null while alive or for towers/nexus. */
  respawnAt: number | null;
  /** Remaining outer-tower plates (0 for inner/nexus/inhibitor). */
  plates: number;
}

export type MobaActor = MobaChampion | MobaMinion | MobaStructure;

export interface MobaRef {
  kind: "champion" | "minion" | "structure";
  id: string;
}

/** A skill winding up, or one that has released and waits to land. */
export interface MobaPendingCast {
  id: string;
  team: MobaTeam;
  sourceId: string;
  champ: string;
  skill: "Q" | "W" | "R";
  startedAt: number;
  releaseAt: number;
  /** `releaseAt` plus any landing delay: when the skill does its work. */
  landAt: number;
  aimX: number;
  aimY: number;
  targetId: string | null;
  /** Set on the release tick of a `target` or `streak` cast: the team no longer sees its unit; nothing to hit. */
  unseen?: boolean;
  miss?: boolean;
}

/** A shot in flight. With a `targetId` it follows that unit; without one it flies `dx, dy`. */
export interface MobaProjectile {
  id: string;
  team: MobaTeam;
  sourceId: string;
  champ: string | null;
  kind: "skill" | "attack" | "tower" | "minion";
  skill: "Q" | "W" | "R" | null;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  width: number;
  /** Distance left to fly; for a homing shot, to its target. */
  remaining: number;
  targetId: string | null;
  /** A homing shot thrown at a place: it hits its target only if the unit stands there on arrival. */
  to?: { x: number; y: number };
  hitIds: string[];
  /** Fixed at release. */
  damage: number;
}

export type MobaProjectileFrame = Pick<MobaProjectile, "id" | "team" | "champ" | "kind" | "skill" | "x" | "y" | "dx" | "dy">;

export interface MobaRuleConstants {
  /** Seconds of simulated time per match. */
  hardCap: number;
  pressureT: number;
  waveInterval: number;
  firstWaveT: number;
  recallS: number;
  respawnBase: number;
  respawnPerLevel: number;
  towerRange: number;
  nexusRange: number;
  towerDamage: number;
  nexusDamage: number;
  towerAttacksPerSecond: number;
  passiveGoldPerSecond: number;
  killGold: number;
  assistGold: number;
  towerGold: number;
  xpPassivePerSecond: number;
  /** Vision radii (world units) for fog of war. */
  championVision: number;
  minionVision: number;
  structureVision: number;
  stealthWardVision: number;
  controlWardVision: number;
  /** Ward lifetime and durability. */
  stealthWardDurationS: number;
  controlWardDurationS: number;
  wardHp: number;
  wardMaxCharges: number;
  wardRechargeS: number;
  controlWardRechargeS: number;
  /** Objective pacing / comeback layer. */
  platingExpiresAt: number;
  fortificationUntil: number;
  plateCount: number;
  plateGold: number;
  plateXp: number;
  firstTowerGold: number;
  firstTowerXp: number;
  shutdownGoldPerKill: number;
  shutdownGoldCap: number;
  overtimeAt: number;
  overtimeDamageTakenMult: number;
}

export interface LaneDesire {
  push: number;
  defend: number;
  farm: number;
}

export interface MobaTeamAi {
  goal: Goal;
  goalSinceTick: number;
  goalReason: string;
  desires: Record<Lane, LaneDesire>;
  nextStrategyTick: number;
  nextAssignmentTick: number;
  /** The fight the team has called (engage.ts), and the places its members were given. */
  engage?: Engage | null;
  fightPlaces?: Record<string, { x: number; y: number }>;
  /** Who is sent to the objective that is about to spawn, or has just spawned. */
  setup?: Setup | null;
  /** Lanes where a structure needs a champion (engage.ts updateSieges). */
  besieged?: Lane[];
}

export interface MobaTeamSummary {
  kills: number;
  deaths: number;
  assists: number;
  gold: number;
  towers: number;
  nexusHp: number;
}

/** The last time a team saw an enemy champion; `alive` also updates through fog. */
export interface Sighting {
  tick: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  alive: boolean;
  items: string[];
  trophies?: number;
}

export interface MobaState {
  version: 1;
  seed: number;
  tick: number;
  t: number;
  ended: boolean;
  winner: MobaTeam | "draw" | null;
  endReason: string | null;
  champions: MobaChampion[];
  minions: MobaMinion[];
  structures: MobaStructure[];
  camps: MobaCamp[];
  pendingCasts: MobaPendingCast[];
  projectiles: MobaProjectile[];
  wards: MobaWard[];
  wardSeq: number;
  /** Per team, keyed by enemy champion id. */
  sightings: Record<MobaTeam, Record<string, Sighting>>;
  teamBuffs: Record<MobaTeam, MobaTeamBuff[]>;
  objectiveProgress: Record<MobaTeam, MobaTeamObjectiveState>;
  firstTowerClaimed: boolean;
  overtime: boolean;
  teams: Record<MobaTeam, MobaTeamAi>;
  activeCalls: ActiveCall[];
  /** Number of calls consumed from config.calls. */
  callIndex: number;
  activeCallIndex: number;
  waveCount: number;
  nextWaveTick: number;
  minionSeq: number;
  pressure: boolean;
  suddenDeath: boolean;
  eventSeq: number;
  rules: MobaRuleConstants;
}

export interface MobaJungleConfig {
  /** When false, no neutral camps or objectives are created (default true). */
  enabled?: boolean;
  /** First spawn time (seconds) for jungle camps. */
  campFirstSpawnT?: number;
  /** First spawn time (seconds) for the Tide Serpent team buff objective. */
  serpentFirstSpawnT?: number;
  /** First spawn time (seconds) for the Abyssal Leviathan late-game objective. */
  leviathanFirstSpawnT?: number;
  /** Multiplier applied to post-kill respawn timers (default 1). */
  respawnScale?: number;
}

export interface MobaConfig {
  seed: number;
  /** `players` follows pick order; anything left out is 50. */
  blue: { picks: string[]; players?: PlayerAttrs[] };
  red: { picks: string[]; players?: PlayerAttrs[] };
  /** Build plan overrides by champion id. */
  builds?: Record<string, string[]>;
  calls?: CoachCall[];
  ai_trace?: boolean;
  /** Optional cap (seconds) for lab harnesses. */
  maxT?: number;
  constants?: Partial<MobaRuleConstants>;
  /** Optional neutral camp / objective schedule overrides. */
  jungle?: MobaJungleConfig;
}

export interface MobaEvent {
  t: number;
  tick: number;
  seq: number;
  type: string;
  [key: string]: unknown;
}

export interface MobaAiTrace {
  tick: number;
  t: number;
  team: MobaTeam;
  type: "goal" | "assignment" | "call" | "recall" | "retreat";
  actor?: string;
  chosen?: string;
  reason: string;
  scores?: Array<{ id: string; score: number }>;
}

export interface MobaChampionFrame {
  id: string;
  team: MobaTeam;
  slot: Role;
  champ: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  gold: number;
  goldEarned: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  damageToChampions: number;
  damageToStructures: number;
  alive: boolean;
  job: string;
  jobLane: Lane | null;
  intent: string;
  recall: boolean;
  items: string[];
  respawnIn: number;
  /** Active personal + team buffs, for HUD/debug. */
  buffs?: Array<{ kind: string; name: string; expiresIn: number }>;
  /** The skill being wound up, for the cast pose. */
  cast?: Pick<MobaPendingCast, "skill" | "startedAt" | "releaseAt" | "aimX" | "aimY">;
}

export interface MobaMinionFrame {
  id: string;
  team: MobaTeam;
  lane: Lane;
  kind: MinionKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  banner?: boolean;
  attackT?: number;
  targetId?: string | null;
}

export interface MobaStructureFrame {
  id: string;
  team: MobaTeam;
  kind: StructureKind;
  lane: Lane | null;
  tier: "outer" | "inner" | null;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  exposed: boolean;
  plates?: number;
}

export interface MobaCampFrame {
  id: string;
  name: string;
  kind: "camp" | "objective";
  archetype: CampArchetype;
  team: "neutral";
  side: CampSide;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Spawn cycles completed; 0 before first spawn. */
  spawnCount: number;
  /** Seconds until next spawn while pending/dead; 0 while alive. */
  respawnIn: number;
  championBuff: ChampionBuffKind | null;
  teamBuff: TeamBuffKind | null;
}

export interface MobaWardFrame {
  id: string;
  team: MobaTeam;
  kind: WardKind;
  ownerId: string;
  champion: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  expiresIn: number;
}

export interface MobaFrame {
  tick: number;
  t: number;
  champions: MobaChampionFrame[];
  minions: MobaMinionFrame[];
  structures: MobaStructureFrame[];
  camps: MobaCampFrame[];
  /** Living wards; optional for forward/backward compatibility with test frames. */
  wards?: MobaWardFrame[];
  projectiles?: MobaProjectileFrame[];
  activeCalls: Array<{ team: MobaTeam; kind: CoachCallKind; lane: Lane | null; expiresIn: number }>;
  goals: Record<MobaTeam, Goal>;
  pressure: boolean;
  suddenDeath: boolean;
  /** Tide aspect / Banner progress for HUD strips. */
  objectiveProgress?: Record<MobaTeam, MobaTeamObjectiveState>;
}

export interface MobaResult {
  state: MobaState;
  events: MobaEvent[];
  /** HUD keyframes (0.5 s cadence) for roster/scoreboard/feed metadata. */
  frames: MobaFrame[];
  /** Tick-accurate (10 Hz) lazy render frames; empty when noFrames was requested. */
  renderFrames: MobaFrame[];
  digest: string;
  tickCount: number;
  aiTrace: MobaAiTrace[];
}

export interface MobaCheckpoint {
  version: 1;
  state: MobaState;
  /** Events from the segment that produced this checkpoint are not included. */
  tick: number;
}
