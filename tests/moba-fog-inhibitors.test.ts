import { describe, expect, it } from "vitest";
import {
  activeWards,
  applyDamage,
  createInitialState,
  createMobaCheckpoint,
  damageWard,
  defaultMobaConfig,
  findWard,
  isChampionVisibleTo,
  isFramePointVisible,
  isFrameUnitVisible,
  isFrameWardVisible,
  isWardVisibleTo,
  placeWard,
  runMoba,
  structureTargetable,
  updateWards,
  visibleEnemyChampions,
  type CombatHooks,
  type MobaEvent,
  type MobaState,
} from "../sim/moba/index.js";

function hooks(events: MobaEvent[] = []): CombatHooks {
  return {
    emit: (type, payload) => events.push({ t: 0, tick: 0, seq: events.length, type, ...payload }),
    onChampionDeath: () => undefined,
    onMinionDeath: () => undefined,
    onStructureDeath: () => undefined,
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
}

function fresh(seed = 7): MobaState {
  return createInitialState(defaultMobaConfig(seed));
}

function champ(state: MobaState, id: string) {
  const c = state.champions.find((x) => x.id === id);
  if (!c) throw new Error(`missing champion ${id}`);
  return c;
}

describe("MOBA Exhibition — inhibitors", () => {
  it("authors three inhibitors per team, protected until the lane inner tower falls", () => {
    const state = fresh();
    const inhibitors = state.structures.filter((s) => s.structureKind === "inhibitor");
    expect(inhibitors).toHaveLength(6);
    expect(inhibitors.filter((s) => s.team === "blue")).toHaveLength(3);
    expect(inhibitors.filter((s) => s.team === "red")).toHaveLength(3);
    const inhibitor = state.structures.find((s) => s.id === "blue:top:inhibitor")!;
    expect(inhibitor.alive).toBe(true);
    expect(inhibitor.respawnAt).toBeNull();
    expect(structureTargetable(state, inhibitor)).toBe(false);
    const inner = state.structures.find((s) => s.id === "blue:top:inner")!;
    inner.alive = false;
    expect(structureTargetable(state, inhibitor)).toBe(true);
  });

  it("destroys, respawns and empowers supers when an inhibitor falls", () => {
    // A seed whose match takes an inhibitor: a match can also be won without.
    const config = defaultMobaConfig(20261222);
    const match = runMoba(config, { noFrames: true });
    expect(match.events.some((e) => e.type === "inhibitor_destroyed")).toBe(true);
    const destroyed = match.events.find((e) => e.type === "inhibitor_destroyed")!;
    expect(destroyed.respawn_at).toBeGreaterThan(destroyed.t);

    // Respawn timer brings the inhibitor back deterministically.
    const respawnState = fresh();
    const inhibitor = respawnState.structures.find((s) => s.id === "blue:mid:inhibitor")!;
    inhibitor.alive = false;
    inhibitor.hp = 0;
    inhibitor.respawnAt = 5;
    const respawnCp = { version: 1 as const, state: JSON.parse(JSON.stringify(respawnState)) as MobaState, tick: respawnState.tick };
    const resumed = runMoba(config, { startFrom: respawnCp, untilTick: 60, noFrames: true });
    expect(resumed.events.some((e) => e.type === "structure_respawned" && e.structure_id === inhibitor.id)).toBe(true);

    // Controlled super-minion check: blue top inhibitor down -> red top wave gets a super.
    const state = fresh();
    state.structures.find((s) => s.id === "blue:top:inhibitor")!.alive = false;
    state.nextWaveTick = 50;
    const cp = { version: 1 as const, state: JSON.parse(JSON.stringify(state)) as MobaState, tick: state.tick };
    const r = runMoba(config, { startFrom: cp, untilTick: 51, noFrames: true });
    expect(
      r.state.minions.some((m) => m.team === "red" && m.lane === "top" && m.minionKind === "super"),
    ).toBe(true);
  });
});

describe("MOBA Exhibition — wards and fog of war", () => {
  it("places, caps and expires wards deterministically", () => {
    const state = fresh();
    const events: MobaEvent[] = [];
    const h = hooks(events);
    const top = champ(state, "blue:top");
    top.x = 32;
    top.y = 32;
    const ward = placeWard(state, top, "stealth", h)!;
    expect(ward).toBeTruthy();
    expect(ward.alive).toBe(true);
    expect(ward.team).toBe("blue");
    expect(top.wardCharges).toBe(state.rules.wardMaxCharges - 1);
    expect(events.some((e) => e.type === "ward_placed")).toBe(true);

    // Three stealth wards per team; the oldest retires on the fourth.
    const others = state.champions.filter((c) => c.team === "blue" && c.id !== top.id).slice(0, 3);
    const more = others.map((c) => {
      c.x = 20 + others.indexOf(c) * 2;
      c.y = 30;
      return placeWard(state, c, "stealth", h)!;
    });
    expect(activeWards(state, "blue", "stealth")).toHaveLength(3);
    expect(ward.alive).toBe(false);
    expect(events.some((e) => e.type === "ward_expired" && e.reason === "replaced")).toBe(true);
    expect(more.every(Boolean)).toBe(true);

    const last = activeWards(state, "blue", "stealth")[0]!;
    state.t = last.expiresAt;
    updateWards(state, h);
    expect(findWard(state, last.id)!.alive).toBe(false);
    expect(events.some((e) => e.type === "ward_expired" && e.reason === "timeout")).toBe(true);
  });

  it("reveals enemies and wards only inside team vision", () => {
    const state = fresh();
    const h = hooks();
    const blue = champ(state, "blue:top");
    const red = champ(state, "red:top");
    blue.x = 20;
    blue.y = 20;
    red.x = 55;
    red.y = 55;
    expect(isChampionVisibleTo(state, "blue", red)).toBe(false);
    expect(visibleEnemyChampions(state, "blue").some((c) => c.id === red.id)).toBe(false);

    const ward = placeWard(state, blue, "stealth", h, { x: 53, y: 53 })!;
    expect(ward.alive).toBe(true);
    expect(isChampionVisibleTo(state, "blue", red)).toBe(true);
    expect(visibleEnemyChampions(state, "blue").some((c) => c.id === red.id)).toBe(true);

    // Enemy stealth ward is hidden outside vision, but a control ward is always visible.
    const redWard = placeWard(state, red, "stealth", h, { x: 10, y: 10 })!;
    expect(isWardVisibleTo(state, "blue", redWard)).toBe(false);
    red.controlWardCharges = 1;
    const control = placeWard(state, red, "control", h, { x: 12, y: 12 })!;
    expect(isWardVisibleTo(state, "blue", control)).toBe(true);
    // The control ward's vision reveals the nearby stealth ward to its owners, not to blue.
    expect(isWardVisibleTo(state, "blue", redWard)).toBe(false);

    // Move blue champion next to the stealth ward: it becomes visible and killable.
    blue.x = redWard.x + 2;
    blue.y = redWard.y;
    expect(isWardVisibleTo(state, "blue", redWard)).toBe(true);
    const goldBefore = blue.gold;
    const dealt = damageWard(state, redWard.id, blue.id, 99, h);
    expect(dealt).toBeGreaterThan(0);
    expect(redWard.alive).toBe(false);
    expect(blue.gold).toBe(goldBefore + 15);
  });

  it("frames fog visibility for the renderer and minimap", () => {
    const state = fresh();
    const h = hooks();
    const blue = champ(state, "blue:top");
    blue.x = 32;
    blue.y = 32;
    const red = champ(state, "red:top");
    red.x = 60;
    red.y = 60;
    const ward = placeWard(state, blue, "stealth", h, { x: 15, y: 50 })!;
    const r = runMoba(defaultMobaConfig(7), { untilTick: 1, noFrames: true });
    const frame = r.frames[0]!;
    // Synthetic frame built from the live state so positions match.
    const synthetic = {
      ...frame,
      champions: state.champions.map((c) => ({
        id: c.id,
        team: c.team,
        slot: c.slot,
        champ: c.champ,
        x: c.x,
        y: c.y,
        hp: c.hp,
        maxHp: c.maxHp,
        level: c.level,
        gold: c.gold,
        goldEarned: c.goldEarned,
        kills: c.kills,
        deaths: c.deaths,
        assists: c.assists,
        cs: c.cs,
        damageToChampions: c.damageToChampions,
        damageToStructures: c.damageToStructures,
        alive: c.alive,
        job: c.job,
        jobLane: c.jobLane,
        intent: c.intent,
        recall: c.recallStartTick !== null,
        items: c.items,
        respawnIn: 0,
      })),
      minions: [],
      structures: state.structures.map((s) => ({
        id: s.id,
        team: s.team,
        kind: s.structureKind,
        lane: s.lane,
        tier: s.tier,
        x: s.x,
        y: s.y,
        hp: s.hp,
        maxHp: s.maxHp,
        alive: s.alive,
        exposed: s.exposed,
      })),
      wards: [
        {
          id: ward.id,
          team: ward.team,
          kind: ward.kind,
          ownerId: ward.ownerId,
          champion: ward.champion,
          x: ward.x,
          y: ward.y,
          hp: ward.hp,
          maxHp: ward.maxHp,
          expiresIn: 90,
        },
      ],
    };
    expect(isFrameUnitVisible(synthetic, "blue", "red", red.x, red.y)).toBe(false);
    expect(isFramePointVisible(synthetic, "blue", 15, 50)).toBe(true);
    expect(isFrameWardVisible(synthetic, "blue", synthetic.wards[0]!)).toBe(true);
    expect(isFrameWardVisible(synthetic, "red", synthetic.wards[0]!)).toBe(false);
  });

  it("keeps ward state byte-identical across checkpoints", () => {
    const config = defaultMobaConfig(3);
    const full = runMoba(config, { noFrames: true, untilTick: 1400 });
    const checkpoint = createMobaCheckpoint(config, 900);
    expect(checkpoint.state.wards.length).toBeGreaterThan(0);
    const resumed = runMoba(config, { startFrom: checkpoint, untilTick: 1400, noFrames: true });
    const tail = full.events.filter((e) => e.seq >= checkpoint.state.eventSeq);
    expect(JSON.stringify(resumed.events)).toBe(JSON.stringify(tail));
    expect(JSON.stringify(resumed.state.wards)).toBe(JSON.stringify(full.state.wards));
  });
});
