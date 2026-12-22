import { describe, expect, it } from "vitest";
import {
  applyDamage,
  createInitialState,
  createMobaCheckpoint,
  damageCamp,
  defaultMobaConfig,
  findCamp,
  resumeMoba,
  runMoba,
  simulateMoba,
  statsFor,
  updateCamps,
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

describe("MOBA Exhibition — objective cadence", () => {
  it("awards outer-tower plating before 12:00 and exactly one First Bulwark per match", () => {
    const r = simulateMoba(defaultMobaConfig(20261221), { noFrames: true });
    const plates = r.events.filter((e) => e.type === "plate_destroyed");
    expect(plates.length).toBeGreaterThan(5);
    expect(Math.max(...plates.map((e) => Number(e.t)))).toBeLessThan(720);
    expect(plates.every((e) => Number(e.plates_left) >= 0 && Number(e.plates_left) <= 3)).toBe(true);
    // Each structure's plate count only decreases.
    const byStructure = new Map<string, number[]>();
    for (const p of plates) {
      const list = byStructure.get(String(p.structure_id)) ?? [];
      list.push(Number(p.plates_left));
      byStructure.set(String(p.structure_id), list);
    }
    for (const list of byStructure.values()) {
      for (let i = 1; i < list.length; i++) expect(list[i]!).toBeLessThan(list[i - 1]!);
    }
    const first = r.events.filter((e) => e.type === "first_tower_bonus");
    expect(first).toHaveLength(1);
    expect(first[0]!.team === "blue" || first[0]!.team === "red").toBe(true);
    expect(r.state.firstTowerClaimed).toBe(true);

    // Expiry gets its own early cut-off: a seeded match can end before 12:00, so its end state proves nothing.
    const config = { ...defaultMobaConfig(20261221), constants: { platingExpiresAt: 240 } };
    const before = createMobaCheckpoint(config, 2399);
    expect(before.state.structures.some((s) => s.alive && s.tier === "outer" && s.plates > 0)).toBe(true);
    const after = resumeMoba(config, before, { untilTick: 2401, noFrames: true });
    expect(after.state.structures.every((s) => s.plates === 0)).toBe(true);
  });

  it("stacks Tide aspects, claims Tidecall at four, then grants Maelstrom", () => {
    const state = fresh();
    const events: MobaEvent[] = [];
    const h = hooks(events);
    const serpent = findCamp(state, "objective:tide_serpent")!;
    const killer = champ(state, "blue:mid");
    killer.x = serpent.x + 1;
    killer.y = serpent.y;
    serpent.alive = true;
    serpent.hp = serpent.maxHp;
    for (let i = 0; i < 4; i++) {
      damageCamp(state, serpent.id, killer.id, 99999, "true", h);
      serpent.alive = true;
      serpent.hp = serpent.maxHp;
    }
    const progress = state.objectiveProgress.blue;
    expect(progress.aspects).toBe(4);
    expect(progress.tidecall).toBe(true);
    expect(progress.lastAspect).toBe("Quakeheart");
    expect(events.filter((e) => e.type === "aspect_gained")).toHaveLength(4);
    expect(events.filter((e) => e.type === "tidecall_claimed")).toHaveLength(1);
    const base = statsFor(killer.champ, killer.level, killer.items);
    expect(killer.stats.atk).toBeGreaterThan(base.atk);
    expect(killer.stats.pow).toBeGreaterThan(base.pow);

    damageCamp(state, serpent.id, killer.id, 99999, "true", h);
    expect(progress.maelstromUntil).toBeGreaterThan(state.t);
    expect(events.some((e) => e.type === "maelstrom_granted")).toBe(true);
    expect(progress.aspects).toBe(4); // no fifth aspect
  });

  it("grants a Banner and spawns empowered banner minions for two waves", () => {
    const state = fresh();
    const h = hooks();
    const leviathan = findCamp(state, "objective:abyssal_leviathan")!;
    const killer = champ(state, "blue:mid");
    killer.x = leviathan.x + 1;
    killer.y = leviathan.y;
    leviathan.alive = true;
    leviathan.hp = leviathan.maxHp;
    damageCamp(state, leviathan.id, killer.id, 99999, "true", h);
    const progress = state.objectiveProgress.blue;
    expect(progress.colossusKills).toBe(1);
    expect(progress.bannerWaves).toBe(2);
    expect(progress.bannerUntil).toBeGreaterThan(0);

    state.nextWaveTick = 50;
    const cp = { version: 1 as const, state: JSON.parse(JSON.stringify(state)) as MobaState, tick: state.tick };
    const r = runMoba(defaultMobaConfig(7), { startFrom: cp, untilTick: 50, noFrames: true });
    const banner = r.state.minions.filter((m) => m.banner === true);
    expect(banner).toHaveLength(3); // one per lane for blue
    expect(banner.every((m) => m.team === "blue")).toBe(true);
    expect(r.state.objectiveProgress.blue.bannerWaves).toBe(1);
  });

  it("pays comeback objective gold when a team is behind", () => {
    const state = fresh();
    const h = hooks();
    const serpent = findCamp(state, "objective:tide_serpent")!;
    const killer = champ(state, "blue:mid");
    killer.x = serpent.x + 1;
    killer.y = serpent.y;
    serpent.alive = true;
    serpent.hp = serpent.maxHp;
    state.objectiveProgress.red.aspects = 3;
    const events: MobaEvent[] = [];
    damageCamp(state, serpent.id, killer.id, 99999, "true", hooks(events));
    const killed = events.find((e) => e.type === "objective_killed")!;
    expect(Number(killed.team_gold)).toBeGreaterThan(60);
    // Undertow: two aspects behind grants a bonus aspect.
    expect(state.objectiveProgress.blue.aspects).toBe(2);
  });

  it("clamps neutral respawns at sudden death and forces epics alive in overtime", () => {
    const state = fresh();
    const h = hooks();
    state.t = 1680;
    state.tick = 16800;
    state.suddenDeath = true;
    const camp = findCamp(state, "objective:tide_serpent")!;
    camp.alive = false;
    camp.respawnAt = 1e9;
    updateCamps(state, h);
    expect(camp.respawnAt).toBeLessThanOrEqual(1740);

    state.t = 1800;
    state.tick = 18000;
    camp.alive = false;
    camp.respawnAt = 1e9;
    updateCamps(state, h);
    expect(state.overtime).toBe(true);
    expect(camp.alive).toBe(true);
    expect(camp.hp).toBe(camp.maxHp);
  });

  it("applies champion damage to protected structures only once targetable", () => {
    const state = fresh();
    const inhibitor = state.structures.find((s) => s.id === "blue:mid:inhibitor")!;
    const attacker = champ(state, "red:mid");
    attacker.x = inhibitor.x + 1;
    attacker.y = inhibitor.y;
    const hpBefore = inhibitor.hp;
    applyDamage(state, attacker.id, inhibitor.id, 500, "true", hooks());
    expect(inhibitor.hp).toBe(hpBefore);
    state.structures.find((s) => s.id === "blue:mid:inner")!.alive = false;
    applyDamage(state, attacker.id, inhibitor.id, 500, "true", hooks());
    expect(inhibitor.hp).toBeLessThan(hpBefore);
  });
});
