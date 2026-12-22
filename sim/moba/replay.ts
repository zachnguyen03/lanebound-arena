/**
 * Tick-accurate render replay.
 *
 * The coarse `frames` array remains for HUD/UI metadata (0.5 s cadence).
 * This module records compact per-tick tracks (10 Hz) and exposes a lazy
 * MobaFrame[]-compatible source. The renderer can then interpolate between
 * adjacent simulation ticks with a sub-tick alpha, like Watch does for Arena.
 * All data is presentation-only and never enters MatchState or the digest.
 */
import type {
  CampArchetype,
  CampSide,
  ChampionBuffKind,
  Lane,
  MinionKind,
  MobaCampFrame,
  MobaChampionFrame,
  MobaFrame,
  MobaMinionFrame,
  MobaProjectile,
  MobaProjectileFrame,
  MobaState,
  MobaStructureFrame,
  MobaTeam,
  MobaWard,
  TeamBuffKind,
} from "./types.js";

/** A ward as one tick saw it; its countdown is read off `expiresAt`. */
type WardTick = Omit<MobaWard, "alive" | "placedAt">;

export function projectileFrame({ id, team, champ, kind, skill, x, y, dx, dy }: MobaProjectile): MobaProjectileFrame {
  return { id, team, champ, kind, skill, x, y, dx, dy };
}

/** The windup a champion is in; a cast waiting to land is no longer a pose. */
export function castPose(state: MobaState, championId: string): MobaChampionFrame["cast"] {
  const p = state.pendingCasts.find((c) => c.sourceId === championId && c.releaseAt > state.t);
  if (!p) return undefined;
  const { skill, startedAt, releaseAt, aimX, aimY } = p;
  return { skill, startedAt, releaseAt, aimX, aimY };
}

export function wardFrame(w: WardTick, t: number): NonNullable<MobaFrame["wards"]>[number] {
  const { expiresAt, ...ward } = w;
  return { ...ward, expiresIn: Math.round(Math.max(0, expiresAt - t) * 100) / 100 };
}

export function wardTick({ id, team, kind, ownerId, champion, x, y, hp, maxHp, expiresAt }: MobaWard): WardTick {
  return { id, team, kind, ownerId, champion, x, y, hp, maxHp, expiresAt };
}

interface ChampTrack {
  x: number[];
  y: number[];
  hp: number[];
  maxHp: number[];
  /** bit 0 alive, bit 1 recalling */
  flags: number[];
  cast: Array<MobaChampionFrame["cast"]>;
}

interface MinionTrack {
  id: string;
  team: MobaTeam;
  lane: Lane;
  minionKind: MinionKind;
  maxHp: number;
  birthTick: number;
  x: number[];
  y: number[];
  hp: number[];
  attackT: Array<number | undefined>;
  targetId: Array<string | null>;
  banner: boolean;
}

interface StructureTickTrack {
  id: string;
  team: MobaTeam;
  structureKind: "tower" | "nexus" | "inhibitor";
  lane: Lane | null;
  tier: "outer" | "inner" | null;
  x: number;
  y: number;
  maxHp: number;
  hp: number[];
  /** bit 0 alive, bit 1 exposed */
  flags: number[];
  plates: number[];
}

interface CampTickTrack {
  id: string;
  name: string;
  kind: "camp" | "objective";
  archetype: CampArchetype;
  side: CampSide;
  x: number;
  y: number;
  maxHp: number;
  championBuff: ChampionBuffKind | null;
  teamBuff: TeamBuffKind | null;
  hp: number[];
  /** bit 0 alive */
  flags: number[];
  respawnIn: number[];
  spawnCount: number[];
}

export class TickReplayRecorder {
  readonly baseTick: number;
  maxTick: number;
  recordedTicks = 0;
  private lastTick = -1;
  private readonly champs: ChampTrack[];
  private readonly minionTracks: MinionTrack[] = [];
  private readonly minionById = new Map<string, MinionTrack>();
  private readonly structures: StructureTickTrack[];
  private readonly camps: CampTickTrack[];
  /** One entry per tick. Entries are never changed once pushed, so forks may share them. */
  private readonly shots: MobaProjectileFrame[][] = [];
  private readonly wards: WardTick[][] = [];

  constructor(state: MobaState) {
    this.baseTick = state.tick;
    this.maxTick = state.tick;
    this.champs = state.champions.map(() => ({ x: [], y: [], hp: [], maxHp: [], flags: [], cast: [] }));
    this.structures = state.structures.map((s) => ({
      id: s.id,
      team: s.team,
      structureKind: s.structureKind,
      lane: s.lane,
      tier: s.tier,
      x: s.x,
      y: s.y,
      maxHp: s.maxHp,
      hp: [],
      flags: [],
      plates: [],
    }));
    this.camps = (state.camps ?? []).map((camp) => ({
      id: camp.id,
      name: camp.name,
      kind: camp.kind,
      archetype: camp.archetype,
      side: camp.side,
      x: camp.x,
      y: camp.y,
      maxHp: camp.maxHp,
      championBuff: camp.championBuff,
      teamBuff: camp.teamBuff,
      hp: [],
      flags: [],
      respawnIn: [],
      spawnCount: [],
    }));
  }

  /** Put the prototype back on recorder data that lost it (fork, structured clone). */
  static revive(data: object): TickReplayRecorder {
    return Object.assign(Object.create(TickReplayRecorder.prototype) as TickReplayRecorder, data);
  }

  /** A copy holding everything up to and including `tick`, ready to record `tick + 1`. */
  fork(tick: number): TickReplayRecorder {
    const cut = <T extends object>(track: T, length: number): T =>
      Object.fromEntries(
        Object.entries(track).map(([key, v]) => [key, Array.isArray(v) ? v.slice(0, length) : v]),
      ) as T;
    const length = tick - this.baseTick + 1;
    const minionTracks = this.minionTracks
      .filter((m) => m.birthTick <= tick)
      .map((m) => cut(m, tick - m.birthTick + 1));
    return TickReplayRecorder.revive({
      ...this,
      maxTick: tick,
      lastTick: tick,
      recordedTicks: length,
      champs: this.champs.map((tr) => cut(tr, length)),
      minionTracks,
      minionById: new Map(minionTracks.map((m) => [m.id, m])),
      structures: this.structures.map((tr) => cut(tr, length)),
      camps: this.camps.map((tr) => cut(tr, length)),
      shots: this.shots.slice(0, length),
      wards: this.wards.slice(0, length),
    });
  }

  /** Record the state at the end of `tick`. Calls must be sequential. */
  record(tick: number, state: MobaState): void {
    if (this.lastTick >= 0 && tick !== this.lastTick + 1) {
      // A non-sequential call only happens for partial/resume runs; restart cleanly.
      this.reset(state, tick);
    }
    this.lastTick = tick;
    this.maxTick = tick;
    this.recordedTicks += 1;
    this.shots.push(state.projectiles.map(projectileFrame));
    const wards = state.wards.filter((w) => w.alive);
    const before = this.wards.at(-1);
    // Wards rarely change: an unchanged list is stored once.
    const same = before?.length === wards.length && wards.every((w, i) => before[i]!.id === w.id && before[i]!.hp === w.hp);
    this.wards.push(same ? before! : wards.map(wardTick));

    for (let i = 0; i < this.champs.length; i++) {
      const c = state.champions[i];
      const tr = this.champs[i]!;
      if (!c) {
        tr.x.push(0);
        tr.y.push(0);
        tr.hp.push(0);
        tr.maxHp.push(1);
        tr.flags.push(0);
        tr.cast.push(undefined);
        continue;
      }
      tr.x.push(c.x);
      tr.y.push(c.y);
      tr.hp.push(c.hp);
      tr.maxHp.push(c.maxHp);
      tr.flags.push((c.alive ? 1 : 0) | (c.recallStartTick !== null ? 2 : 0));
      tr.cast.push(castPose(state, c.id));
    }

    for (const m of state.minions) {
      if (!m.alive) continue;
      let tr = this.minionById.get(m.id);
      if (!tr) {
        tr = {
          id: m.id,
          team: m.team,
          lane: m.lane,
          minionKind: m.minionKind,
          maxHp: m.maxHp,
          birthTick: tick,
          x: [],
          y: [],
          hp: [],
          attackT: [],
          targetId: [],
          banner: m.banner === true,
        };
        this.minionById.set(m.id, tr);
        this.minionTracks.push(tr);
      }
      tr.x.push(m.x);
      tr.y.push(m.y);
      tr.hp.push(m.hp);
      tr.attackT.push(m.attackT);
      tr.targetId.push(m.targetId);
    }

    for (let i = 0; i < this.structures.length; i++) {
      const s = state.structures[i];
      const tr = this.structures[i]!;
      if (!s) {
        tr.hp.push(0);
        tr.flags.push(0);
        continue;
      }
      tr.hp.push(s.hp);
      tr.flags.push((s.alive ? 1 : 0) | (s.exposed ? 2 : 0));
      tr.plates.push(s.plates);
    }

    for (let i = 0; i < this.camps.length; i++) {
      const camp = state.camps?.[i];
      const tr = this.camps[i]!;
      if (!camp) {
        tr.hp.push(0);
        tr.flags.push(0);
        tr.respawnIn.push(0);
        tr.spawnCount.push(0);
        continue;
      }
      tr.hp.push(camp.hp);
      tr.flags.push(camp.alive ? 1 : 0);
      tr.respawnIn.push(camp.alive ? 0 : Math.max(0, Math.round((camp.respawnAt - state.t) * 100) / 100));
      tr.spawnCount.push(camp.spawnCount);
    }
  }

  private reset(state: MobaState, tick: number): void {
    this.lastTick = -1;
    this.recordedTicks = 0;
    this.maxTick = tick;
    for (const tr of this.champs) {
      tr.x.length = 0;
      tr.y.length = 0;
      tr.hp.length = 0;
      tr.maxHp.length = 0;
      tr.flags.length = 0;
      tr.cast.length = 0;
    }
    this.shots.length = 0;
    this.wards.length = 0;
    this.minionTracks.length = 0;
    this.minionById.clear();
    for (const tr of this.structures) {
      tr.hp.length = 0;
      tr.flags.length = 0;
      tr.plates.length = 0;
    }
    for (const tr of this.camps) {
      tr.hp.length = 0;
      tr.flags.length = 0;
      tr.respawnIn.length = 0;
      tr.spawnCount.length = 0;
    }
    void state;
  }

  materialize(tick: number, keyFrames: MobaFrame[]): MobaFrame {
    const g = Math.max(this.baseTick, Math.min(this.maxTick, tick));
    const rel = g - this.baseTick;
    const kf = keyFrameAtTick(keyFrames, g);
    const champions: MobaChampionFrame[] = this.champs.map((tr, i) => {
      const base = kf?.champions[i];
      const flags = tr.flags[rel] ?? 0;
      const template: MobaChampionFrame =
        base ?? {
          id: `slot:${i}`,
          team: i < 5 ? "blue" : "red",
          slot: "top",
          champ: "unknown",
          x: 0,
          y: 0,
          hp: 1,
          maxHp: 1,
          level: 1,
          gold: 0,
          goldEarned: 0,
          kills: 0,
          deaths: 0,
          assists: 0,
          cs: 0,
          damageToChampions: 0,
          damageToStructures: 0,
          alive: true,
          job: "none",
          jobLane: null,
          intent: "Idle",
          recall: false,
          items: [],
          respawnIn: 0,
        };
      return {
        ...template,
        x: tr.x[rel] ?? template.x,
        y: tr.y[rel] ?? template.y,
        hp: tr.hp[rel] ?? template.hp,
        maxHp: tr.maxHp[rel] ?? template.maxHp,
        alive: (flags & 1) !== 0,
        recall: (flags & 2) !== 0,
        cast: tr.cast[rel],
      };
    });

    const minions: MobaMinionFrame[] = [];
    for (const tr of this.minionTracks) {
      const idx = g - tr.birthTick;
      if (idx < 0 || idx >= tr.x.length) continue;
      minions.push({
        id: tr.id,
        team: tr.team,
        lane: tr.lane,
        kind: tr.minionKind,
        x: tr.x[idx]!,
        y: tr.y[idx]!,
        hp: tr.hp[idx]!,
        maxHp: tr.maxHp,
        ...(tr.banner ? { banner: true } : {}),
        attackT: tr.attackT[idx],
        targetId: tr.targetId[idx]!,
      });
    }

    const structures: MobaStructureFrame[] = this.structures.map((tr) => {
      const flags = tr.flags[rel] ?? 0;
      return {
        id: tr.id,
        team: tr.team,
        kind: tr.structureKind,
        lane: tr.lane,
        tier: tr.tier,
        x: tr.x,
        y: tr.y,
        hp: tr.hp[rel] ?? 0,
        maxHp: tr.maxHp,
        alive: (flags & 1) !== 0,
        exposed: (flags & 2) !== 0,
        plates: tr.plates[rel] ?? 0,
      };
    });

    const camps: MobaCampFrame[] = this.camps.map((tr) => {
      const flags = tr.flags[rel] ?? 0;
      return {
        id: tr.id,
        name: tr.name,
        kind: tr.kind,
        archetype: tr.archetype,
        team: "neutral",
        side: tr.side,
        x: tr.x,
        y: tr.y,
        hp: tr.hp[rel] ?? 0,
        maxHp: tr.maxHp,
        alive: (flags & 1) !== 0,
        spawnCount: tr.spawnCount[rel] ?? 0,
        respawnIn: tr.respawnIn[rel] ?? 0,
        championBuff: tr.championBuff,
        teamBuff: tr.teamBuff,
      };
    });

    return {
      tick: g,
      t: g / 10,
      champions,
      minions,
      structures,
      camps,
      projectiles: this.shots[rel] ?? [],
      wards: (this.wards[rel] ?? []).map((w) => wardFrame(w, g / 10)),
      activeCalls: kf?.activeCalls ?? [],
      goals: kf?.goals ?? { blue: "LANE", red: "LANE" },
      pressure: kf?.pressure ?? false,
      suddenDeath: kf?.suddenDeath ?? false,
      objectiveProgress: kf?.objectiveProgress,
    };
  }
}

function keyFrameAtTick(keyFrames: MobaFrame[], tick: number): MobaFrame | null {
  if (keyFrames.length === 0) return null;
  let lo = 0;
  let hi = keyFrames.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (keyFrames[mid]!.tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return keyFrames[lo] ?? null;
}

/**
 * Wrap a recorder in a lazily-materialising array-like proxy. Consumers that
 * use `length`, numeric indexing and iteration (the renderer, camera path and
 * facing path builders) get one visual frame per simulation tick without
 * retaining hundreds of thousands of objects.
 */
export function makeTickRenderFrames(recorder: TickReplayRecorder, keyFrames: MobaFrame[]): MobaFrame[] {
  const count = recorder.maxTick + 1;
  const target: MobaFrame[] = [];
  const cache = new Map<number, MobaFrame>();
  const getFrame = (index: number): MobaFrame => {
    const tick = Math.max(0, Math.min(recorder.maxTick, index));
    const hit = cache.get(tick);
    if (hit) return hit;
    const frame = recorder.materialize(tick, keyFrames);
    if (cache.size >= 64) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(tick, frame);
    return frame;
  };
  const iterator = function* (): Generator<MobaFrame> {
    for (let i = 0; i < count; i++) yield getFrame(i);
  };
  return new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === "length") return count;
      if (prop === Symbol.iterator) return iterator;
      if (typeof prop === "string" && /^[0-9]+$/.test(prop)) return getFrame(Number(prop));
      return Reflect.get(t, prop, receiver);
    },
    has(t, prop) {
      if (prop === "length") return true;
      if (typeof prop === "string" && /^[0-9]+$/.test(prop)) return Number(prop) < count;
      return Reflect.has(t, prop);
    },
  }) as unknown as MobaFrame[];
}
