import { describe, expect, it } from "vitest";
import { canonicalJSON } from "../sim/canonical.js";
import {
  attackCampWithBasic,
  CAMP_ARCHETYPES,
  championFrameBuffs,
  createInitialState,
  createMobaCheckpoint,
  DEFAULT_BLUE_PICKS,
  DEFAULT_RED_PICKS,
  damageCamp,
  findCamp,
  isNavWalkable,
  MAP_DEF,
  MOBA_MAP_DEF,
  pickCampTarget,
  projectToLane,
  runMoba,
  statsFor,
  TickReplayRecorder,
  updateCamps,
  type CombatHooks,
  type MobaConfig,
  type MobaJungleConfig,
  type MobaState,
} from "../sim/moba/index.js";

interface RecordedEvent {
  type: string;
  [key: string]: unknown;
}

function makeHooks(events: RecordedEvent[] = []): CombatHooks {
  return {
    emit: (type, payload = {}) => {
      events.push({ type, ...payload });
    },
    onChampionDeath: () => undefined,
    onMinionDeath: () => undefined,
    onStructureDeath: () => undefined,
    onChampionHitChampion: () => undefined,
    onRecallInterrupted: () => undefined,
  };
}

function cfg(seed: number, overrides: Partial<MobaConfig> = {}): MobaConfig {
  return {
    seed,
    blue: { picks: [...DEFAULT_BLUE_PICKS] },
    red: { picks: [...DEFAULT_RED_PICKS] },
    ...overrides,
  };
}

function freshWithCamps(jungle: MobaJungleConfig = {}, extra: Partial<MobaConfig> = {}) {
  const config = cfg(101, {
    ...extra,
    jungle: { campFirstSpawnT: 0, serpentFirstSpawnT: 0, leviathanFirstSpawnT: 0, ...jungle },
  });
  const result = runMoba(config, { untilTick: 1, noFrames: true });
  return { config, state: result.state, events: result.events };
}

function checkpointOf(state: MobaState): { version: 1; state: MobaState; tick: number } {
  const cloned = JSON.parse(JSON.stringify(state)) as MobaState;
  return { version: 1, state: cloned, tick: cloned.tick };
}

function withKillerAt(state: MobaState, championId: string, x: number, y: number) {
  const champ = state.champions.find((c) => c.id === championId)!;
  expect(champ).toBeTruthy();
  champ.x = x;
  champ.y = y;
  return champ;
}

describe("MOBA Exhibition — jungle camp and objective data", () => {
  it("authors 6 neutral jungle camps, 2 river objectives and default schedules in MAP_DEF", () => {
    const state = createInitialState(cfg(1));
    expect(MAP_DEF.camps).toHaveLength(8);
    expect(MOBA_MAP_DEF.camps).toHaveLength(8);
    expect(state.camps).toHaveLength(8);

    const camps = state.camps.filter((c) => c.kind === "camp");
    const objectives = state.camps.filter((c) => c.kind === "objective");
    expect(camps).toHaveLength(6);
    expect(camps.filter((c) => c.side === "blue")).toHaveLength(3);
    expect(camps.filter((c) => c.side === "red")).toHaveLength(3);
    expect(objectives).toHaveLength(2);
    expect(new Set(state.camps.map((c) => c.id)).size).toBe(8);
    expect(state.camps.every((c) => c.team === "neutral")).toBe(true);

    for (const camp of state.camps) {
      expect(isNavWalkable(camp.x, camp.y), `${camp.id} should stand on walkable terrain`).toBe(true);
      for (const lane of ["top", "mid", "bot"] as const) {
        expect(projectToLane(lane, camp.x, camp.y).dist, `${camp.id} off ${lane} lane`).toBeGreaterThan(3);
      }
      expect(camp.alive).toBe(false);
      expect(camp.spawnCount).toBe(0);
      expect(camp.hp).toBe(camp.maxHp);
      expect(camp.team).toBe("neutral");
      expect(camp.aggroChampionId).toBeNull();
    }

    expect(findCamp(state, "camp:azure_sentinel")!.championBuff).toBe("sentinel_haste");
    expect(findCamp(state, "camp:ember_warden")!.championBuff).toBe("ember_fervor");
    expect(findCamp(state, "camp:tide_wolves")!.championBuff).toBeNull();
    expect(findCamp(state, "objective:tide_serpent")!.teamBuff).toBe("tide_serpent");
    expect(findCamp(state, "objective:abyssal_leviathan")!.teamBuff).toBe("abyssal_command");

    for (const camp of camps) {
      expect(camp.firstSpawnAt).toBe(20);
      expect(camp.respawnAt).toBe(20);
      expect(camp.respawnSeconds).toBe(camp.archetype === "buff" ? 120 : 80);
    }
    const serpent = findCamp(state, "objective:tide_serpent")!;
    expect(serpent.firstSpawnAt).toBe(150);
    expect(serpent.respawnAt).toBe(150);
    expect(serpent.respawnSeconds).toBe(180);
    expect(serpent.maxHp).toBe(CAMP_ARCHETYPES.serpent.hp);
    const leviathan = findCamp(state, "objective:abyssal_leviathan")!;
    expect(leviathan.firstSpawnAt).toBe(480);
    expect(leviathan.respawnAt).toBe(480);
    expect(leviathan.respawnSeconds).toBe(240);
    expect(leviathan.maxHp).toBe(CAMP_ARCHETYPES.leviathan.hp);
  });

  it("supports jungle schedule overrides, respawn scaling and disabling neutral units", () => {
    const custom = createInitialState(
      cfg(1, {
        jungle: {
          campFirstSpawnT: 2,
          serpentFirstSpawnT: 3,
          leviathanFirstSpawnT: 4,
          respawnScale: 0.5,
        },
      }),
    );
    const wolves = findCamp(custom, "camp:tide_wolves")!;
    expect(wolves.respawnAt).toBe(2);
    expect(wolves.firstSpawnAt).toBe(2);
    expect(wolves.respawnSeconds).toBe(40);
    expect(findCamp(custom, "objective:tide_serpent")!.respawnAt).toBe(3);
    expect(findCamp(custom, "objective:tide_serpent")!.respawnSeconds).toBe(90);
    expect(findCamp(custom, "objective:abyssal_leviathan")!.respawnAt).toBe(4);
    expect(findCamp(custom, "objective:abyssal_leviathan")!.respawnSeconds).toBe(120);

    const disabled = createInitialState(cfg(1, { jungle: { enabled: false } }));
    expect(disabled.camps).toHaveLength(0);
    const run = runMoba(cfg(1, { jungle: { enabled: false } }), { untilTick: 40, noFrames: true });
    expect(run.events.some((e) => e.type.startsWith("camp_") || e.type.startsWith("objective_"))).toBe(false);
  });
});

describe("MOBA Exhibition — deterministic camp/objective spawning", () => {
  it("spawns camps and objectives on their schedules with announcement events", () => {
    const config = cfg(2, {
      jungle: { campFirstSpawnT: 2, serpentFirstSpawnT: 4, leviathanFirstSpawnT: 6 },
    });
    const r = runMoba(config, { untilTick: 80, noFrames: true });

    const campSpawns = r.events.filter((e) => e.type === "camp_spawn");
    expect(campSpawns).toHaveLength(6);
    expect(campSpawns.every((e) => e.tick === 20 && e.t === 2 && e.first === true)).toBe(true);
    expect(new Set(campSpawns.map((e) => e.camp_id)).size).toBe(6);

    const objectiveSpawns = r.events.filter((e) => e.type === "objective_spawn");
    expect(objectiveSpawns).toHaveLength(2);
    const serpentSpawn = objectiveSpawns.find((e) => e.camp_id === "objective:tide_serpent")!;
    const leviathanSpawn = objectiveSpawns.find((e) => e.camp_id === "objective:abyssal_leviathan")!;
    expect(serpentSpawn.tick).toBe(40);
    expect(serpentSpawn.first).toBe(true);
    expect(leviathanSpawn.tick).toBe(60);
    expect(leviathanSpawn.first).toBe(true);

    const announcements = r.events.filter((e) => e.type === "objective_announcement");
    expect(announcements).toHaveLength(2);
    expect(announcements.every((e) => e.phase === "spawn" && e.first === true)).toBe(true);
    expect(announcements.map((e) => e.objective_name).sort()).toEqual(["Abyssal Leviathan", "Tide Serpent"]);
    expect(announcements.find((e) => e.objective_id === "objective:tide_serpent")!.text).toContain("Tide Serpent");

    // AI junglers now contest neutral units during live matches, so by tick 80
    // every camp/objective has spawned at least once and any living neutral is healthy.
    for (const c of r.state.camps) {
      expect(c.spawnCount).toBeGreaterThanOrEqual(1);
      expect(c.hp).toBeLessThanOrEqual(c.maxHp);
      expect(c.hp).toBeGreaterThanOrEqual(0);
      if (c.alive) expect(c.respawnAt).toBeGreaterThan(1e8);
    }
  });

  it("previews pending camp timers and spawn transitions in keyframes and tick replay", () => {
    const config = cfg(4, {
      jungle: { campFirstSpawnT: 1, serpentFirstSpawnT: 2, leviathanFirstSpawnT: 3 },
    });
    const full = runMoba(config, { untilTick: 40 });
    expect(full.renderFrames).toHaveLength(41);
    expect(full.frames.length).toBeGreaterThan(0);
    expect(full.frames[0]!.camps).toHaveLength(8);
    expect(full.frames[0]!.camps.every((c) => !c.alive && c.spawnCount === 0)).toBe(true);

    const tick9 = full.renderFrames[9]!;
    const pendingAzure = tick9.camps.find((c) => c.id === "camp:azure_sentinel")!;
    expect(pendingAzure.alive).toBe(false);
    expect(pendingAzure.respawnIn).toBeCloseTo(0.1, 2);
    expect(pendingAzure.name).toBe("Azure Sentinel");
    expect(pendingAzure.team).toBe("neutral");
    expect(pendingAzure.side).toBe("blue");

    const tick10 = full.renderFrames[10]!;
    expect(tick10.camps.filter((c) => c.kind === "camp").every((c) => c.alive && c.spawnCount === 1)).toBe(true);
    expect(tick10.camps.filter((c) => c.kind === "objective").every((c) => !c.alive)).toBe(true);

    const tick20 = full.renderFrames[20]!;
    expect(tick20.camps.find((c) => c.id === "objective:tide_serpent")!.alive).toBe(true);
    expect(tick20.camps.find((c) => c.id === "objective:abyssal_leviathan")!.alive).toBe(false);
    const tick30 = full.renderFrames[30]!;
    expect(tick30.camps.find((c) => c.id === "objective:abyssal_leviathan")!.alive).toBe(true);
    expect(tick30.camps.every((c) => c.alive && c.respawnIn === 0)).toBe(true);

    // Tick replay tracks camp HP/alive transitions too.
    const state = freshWithCamps().state;
    const recorder = new TickReplayRecorder(state);
    recorder.record(state.tick, state);
    const camp = findCamp(state, "camp:reef_raptors")!;
    const killer = withKillerAt(state, "blue:mid", camp.x + 1, camp.y);
    const hooks = makeHooks();
    damageCamp(state, camp.id, killer.id, 99999, "physical", hooks);
    state.tick += 1;
    state.t = state.tick / 10;
    recorder.record(state.tick, state);
    const before = recorder.materialize(1, []);
    const after = recorder.materialize(2, []);
    expect(before.camps.find((c) => c.id === camp.id)!.alive).toBe(true);
    const dead = after.camps.find((c) => c.id === camp.id)!;
    expect(dead.alive).toBe(false);
    expect(dead.hp).toBe(0);
    expect(dead.respawnIn).toBeGreaterThan(0);
  });
});

describe("MOBA Exhibition — camp combat, rewards and buffs", () => {
  it("damages and kills a buff camp for last-hit gold, XP, personal buff and kill event", () => {
    const { state } = freshWithCamps({ respawnScale: 0.02 });
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const camp = findCamp(state, "camp:azure_sentinel")!;
    const killer = withKillerAt(state, "blue:top", camp.x + 0.8, camp.y);
    expect(camp.alive).toBe(true);

    const goldBefore = killer.gold;
    const goldEarnedBefore = killer.goldEarned;
    const xpBefore = killer.xp;
    const csBefore = killer.cs;
    const baseStats = { ...killer.stats };

    const hpBefore = camp.hp;
    const dealt1 = damageCamp(state, camp.id, killer.id, 100, "physical", hooks);
    expect(dealt1).toBeCloseTo(100, 5);
    expect(camp.hp).toBeCloseTo(hpBefore - 100, 5);
    expect(camp.alive).toBe(true);
    expect(camp.aggroChampionId).toBe(killer.id);
    expect(camp.aggroUntil).toBeGreaterThan(state.t);

    const dealt2 = damageCamp(state, camp.id, killer.id, 99999, "physical", hooks);
    expect(dealt2).toBeCloseTo(hpBefore - 100, 5);
    expect(camp.alive).toBe(false);
    expect(camp.hp).toBe(0);
    expect(camp.spawnCount).toBe(1);
    expect(camp.respawnSeconds).toBeCloseTo(2.4, 5);
    expect(camp.respawnAt).toBeCloseTo(state.t + 2.4, 5);
    expect(camp.aggroChampionId).toBeNull();
    expect(camp.lastSlainByTeam).toBe("blue");
    expect(camp.lastSlainById).toBe(killer.id);

    expect(killer.gold).toBeCloseTo(goldBefore + 85, 5);
    expect(killer.goldEarned).toBeCloseTo(goldEarnedBefore + 85, 5);
    expect(killer.xp).toBeCloseTo(xpBefore + 95, 5);
    expect(killer.cs).toBe(csBefore);

    expect(killer.buffs).toHaveLength(1);
    const buff = killer.buffs[0]!;
    expect(buff.kind).toBe("sentinel_haste");
    expect(buff.name).toBe("Sentinel's Haste");
    expect(buff.expiresAt).toBeCloseTo(state.t + 75, 5);
    expect(killer.stats.pow).toBeCloseTo(baseStats.pow * 1.12, 5);
    expect(killer.stats.atk).toBeCloseTo(baseStats.atk, 5);
    expect(killer.stats.cdr).toBeCloseTo(Math.min(0.5, baseStats.cdr + 0.15), 5);
    expect(championFrameBuffs(state, killer).some((b) => b.kind === "sentinel_haste" && b.expiresIn > 74)).toBe(true);

    const killed = events.find((e) => e.type === "camp_killed")!;
    expect(killed.camp_id).toBe(camp.id);
    expect(killed.camp_kind).toBe("camp");
    expect(killed.team).toBe("neutral");
    expect(killed.killer_id).toBe(killer.id);
    expect(killed.killer_team).toBe("blue");
    expect(killed.gold).toBe(85);
    expect(killed.xp).toBe(95);
    expect(killed.buff_kind).toBe("sentinel_haste");
    expect(Number(killed.respawn_in)).toBeCloseTo(2.4, 5);
    expect(events.some((e) => e.type === "champion_buff_gained" && e.buff === "sentinel_haste")).toBe(true);
    expect(events.some((e) => e.type === "objective_killed")).toBe(false);
  });

  it("kills minor camps without buffs and grants Ember Fervor from the red buff camp", () => {
    const { state } = freshWithCamps();
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const wolves = findCamp(state, "camp:tide_wolves")!;
    const blue = withKillerAt(state, "blue:mid", wolves.x + 0.7, wolves.y);
    const goldBefore = blue.gold;
    const xpBefore = blue.xp;
    const csBefore = blue.cs;
    const dealt = damageCamp(state, wolves.id, blue.id, 99999, "physical", hooks);
    expect(dealt).toBeCloseTo(CAMP_ARCHETYPES.minor.hp, 5);
    expect(blue.gold).toBeCloseTo(goldBefore + 55, 5);
    expect(blue.xp).toBeCloseTo(xpBefore + 55, 5);
    expect(blue.cs).toBe(csBefore);
    expect(blue.buffs).toHaveLength(0);
    expect(events.some((e) => e.type === "camp_killed" && e.camp_id === wolves.id)).toBe(true);
    expect(events.some((e) => e.type === "champion_buff_gained")).toBe(false);

    const warden = findCamp(state, "camp:ember_warden")!;
    const red = withKillerAt(state, "red:top", warden.x - 0.7, warden.y);
    const redBase = { ...red.stats };
    const redEvents: RecordedEvent[] = [];
    damageCamp(state, warden.id, red.id, 99999, "physical", makeHooks(redEvents));
    expect(red.buffs).toHaveLength(1);
    expect(red.buffs[0]!.kind).toBe("ember_fervor");
    expect(red.stats.atk).toBeCloseTo(redBase.atk * 1.15, 5);
    expect(red.stats.pow).toBeCloseTo(redBase.pow, 5);
    expect(red.stats.as).toBeCloseTo(redBase.as + 0.12, 5);
    expect(redEvents.some((e) => e.type === "champion_buff_gained" && e.buff === "ember_fervor")).toBe(true);
  });

  it("respawns a killed camp at its deterministic respawn time", () => {
    const { state } = freshWithCamps({ respawnScale: 0.02 });
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const camp = findCamp(state, "camp:azure_sentinel")!;
    const killer = withKillerAt(state, "blue:top", camp.x + 0.8, camp.y);
    damageCamp(state, camp.id, killer.id, 99999, "physical", hooks);
    expect(camp.alive).toBe(false);
    const respawnAt = camp.respawnAt;

    state.t = respawnAt - 0.01;
    state.tick = Math.round(state.t * 10);
    updateCamps(state, hooks);
    expect(camp.alive).toBe(false);
    expect(camp.spawnCount).toBe(1);
    expect(events.some((e) => e.type === "camp_spawn")).toBe(false);

    state.t = respawnAt;
    state.tick = Math.round(state.t * 10);
    updateCamps(state, hooks);
    expect(camp.alive).toBe(true);
    expect(camp.hp).toBe(camp.maxHp);
    expect(camp.spawnCount).toBe(2);
    expect(camp.respawnAt).toBeGreaterThan(1e8);
    const respawn = events.find((e) => e.type === "camp_spawn")!;
    expect(respawn.camp_id).toBe(camp.id);
    expect(respawn.first).toBe(false);
    expect(respawn.respawn).toBe(true);
    expect(respawn.spawn_count).toBe(2);

    const countBefore = events.length;
    updateCamps(state, hooks);
    expect(events.length).toBe(countBefore);
    expect(camp.spawnCount).toBe(2);
  });

  it("neutral camps stay passive until attacked and then retaliate against the attacker", () => {
    const { state } = freshWithCamps();
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const camp = findCamp(state, "camp:reef_raptors")!;
    const champ = withKillerAt(state, "blue:adc", camp.x + 1.0, camp.y);

    // Standing beside an untargeted camp does not provoke it.
    const hpStart = champ.hp;
    updateCamps(state, hooks);
    expect(champ.hp).toBe(hpStart);
    expect(camp.aggroChampionId).toBeNull();
    expect(events.some((e) => e.type === "camp_attack")).toBe(false);

    damageCamp(state, camp.id, champ.id, 100, "physical", hooks);
    expect(camp.aggroChampionId).toBe(champ.id);
    const hpBeforeAttack = champ.hp;
    updateCamps(state, hooks);
    expect(champ.hp).toBeLessThan(hpBeforeAttack);
    const firstAttack = events.find((e) => e.type === "camp_attack")!;
    expect(firstAttack.camp_id).toBe(camp.id);
    expect(firstAttack.target_id).toBe(champ.id);
    expect(firstAttack.target_team).toBe("blue");
    expect(Number(firstAttack.damage)).toBeGreaterThan(0);
    expect(camp.attackCd).toBeGreaterThan(state.t);

    // Attack cooldown gates immediate repeat attacks.
    const hpAfterFirst = champ.hp;
    const attacksAfterFirst = events.filter((e) => e.type === "camp_attack").length;
    updateCamps(state, hooks);
    expect(champ.hp).toBe(hpAfterFirst);
    expect(events.filter((e) => e.type === "camp_attack").length).toBe(attacksAfterFirst);

    state.t = camp.attackCd + 0.01;
    state.tick = Math.round(state.t * 10);
    updateCamps(state, hooks);
    expect(champ.hp).toBeLessThan(hpAfterFirst);
    expect(events.filter((e) => e.type === "camp_attack").length).toBe(attacksAfterFirst + 1);

    // Aggro drops after its hold window without further damage.
    state.t = camp.aggroUntil + 0.01;
    state.tick = Math.round(state.t * 10);
    const hpBeforeIdle = champ.hp;
    updateCamps(state, hooks);
    expect(camp.aggroChampionId).toBeNull();
    expect(champ.hp).toBe(hpBeforeIdle);
  });

  it("kills Tide Serpent for team gold/XP, team buff stats, announcement and expiry", () => {
    const { state } = freshWithCamps();
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const serpent = findCamp(state, "objective:tide_serpent")!;
    const killer = withKillerAt(state, "blue:mid", serpent.x + 0.8, serpent.y);
    const blue = state.champions.filter((c) => c.team === "blue");
    const red = state.champions.filter((c) => c.team === "red");
    const blueBefore = new Map(blue.map((c) => [c.id, { gold: c.gold, goldEarned: c.goldEarned, xp: c.xp }]));
    const redBefore = new Map(red.map((c) => [c.id, { gold: c.gold, xp: c.xp, stats: { ...c.stats } }]));

    const dealt = damageCamp(state, serpent.id, killer.id, 99999, "true", hooks);
    expect(dealt).toBeCloseTo(serpent.maxHp, 5);
    expect(serpent.alive).toBe(false);
    expect(serpent.hp).toBe(0);
    expect(serpent.respawnAt).toBeCloseTo(state.t + 180, 5);
    expect(serpent.lastSlainByTeam).toBe("blue");

    for (const c of blue) {
      const before = blueBefore.get(c.id)!;
      if (c.id === killer.id) {
        expect(c.gold).toBeCloseTo(before.gold + 160 + 60, 5);
        expect(c.goldEarned).toBeCloseTo(before.goldEarned + 160 + 60, 5);
        expect(c.xp).toBeCloseTo(before.xp + 140 + 60, 5);
      } else {
        expect(c.gold).toBeCloseTo(before.gold + 60, 5);
        expect(c.goldEarned).toBeCloseTo(before.goldEarned + 60, 5);
        expect(c.xp).toBeCloseTo(before.xp + 60, 5);
      }
    }
    for (const c of red) {
      const before = redBefore.get(c.id)!;
      expect(c.gold).toBe(before.gold);
      expect(c.xp).toBe(before.xp);
      expect(canonicalJSON(c.stats)).toBe(canonicalJSON(before.stats));
    }

    expect(state.teamBuffs.blue).toHaveLength(1);
    const buff = state.teamBuffs.blue[0]!;
    expect(buff.kind).toBe("tide_serpent");
    expect(buff.name).toBe("Tide's Favor");
    expect(buff.expiresAt).toBeCloseTo(state.t + 90, 5);
    expect(buff.atkMult).toBe(1.05);
    expect(buff.powMult).toBe(1.05);
    expect(buff.cdrBonus).toBe(0.06);
    expect(buff.minionPowerMult).toBe(1.08);
    expect(state.teamBuffs.red).toHaveLength(0);

    for (const c of blue) {
      const base = statsFor(c.champ, c.level, c.items);
      expect(c.stats.atk).toBeCloseTo(base.atk * 1.05, 5);
      expect(c.stats.pow).toBeCloseTo(base.pow * 1.05, 5);
      expect(c.stats.cdr).toBeCloseTo(Math.min(0.5, base.cdr + 0.06), 5);
    }

    const killed = events.find((e) => e.type === "objective_killed")!;
    expect(killed.camp_id).toBe(serpent.id);
    expect(killed.killer_id).toBe(killer.id);
    expect(killed.killer_team).toBe("blue");
    expect(killed.gold).toBe(160);
    expect(killed.xp).toBe(140);
    expect(killed.team_gold).toBe(60);
    expect(killed.team_xp).toBe(60);
    expect(killed.team_buff).toBe("tide_serpent");
    expect(killed.team_buff_name).toBe("Tide's Favor");
    expect(Number(killed.respawn_in)).toBe(180);
    const slain = events.find((e) => e.type === "objective_announcement")!;
    expect(slain.phase).toBe("slain");
    expect(slain.objective_id).toBe(serpent.id);
    expect(slain.team).toBe("blue");
    expect(String(slain.text)).toContain("Tide Serpent");
    expect(events.some((e) => e.type === "team_buff_started" && e.buff === "tide_serpent")).toBe(true);
    expect(events.some((e) => e.type === "champion_buff_gained")).toBe(false);

    // Buff expires cleanly and stats revert to level/item base values.
    state.t = buff.expiresAt + 0.001;
    state.tick = Math.round(state.t * 10);
    const expiryEvents: RecordedEvent[] = [];
    updateCamps(state, makeHooks(expiryEvents));
    expect(state.teamBuffs.blue).toHaveLength(0);
    expect(expiryEvents.some((e) => e.type === "team_buff_expired" && e.buff === "tide_serpent")).toBe(true);
    for (const c of blue) {
      const base = statsFor(c.champ, c.level, c.items);
      expect(c.stats.atk).toBeCloseTo(base.atk, 5);
      expect(c.stats.pow).toBeCloseTo(base.pow, 5);
      expect(c.stats.cdr).toBeCloseTo(base.cdr, 5);
    }

    // Objective respawns after its delay and announces the return.
    state.t = serpent.respawnAt;
    state.tick = Math.round(state.t * 10);
    const respawnEvents: RecordedEvent[] = [];
    updateCamps(state, makeHooks(respawnEvents));
    expect(serpent.alive).toBe(true);
    expect(serpent.spawnCount).toBe(2);
    expect(serpent.hp).toBe(serpent.maxHp);
    expect(respawnEvents.some((e) => e.type === "objective_spawn" && e.camp_id === serpent.id && e.first === false)).toBe(true);
    const returnAnnouncement = respawnEvents.find((e) => e.type === "objective_announcement")!;
    expect(returnAnnouncement.phase).toBe("spawn");
    expect(returnAnnouncement.first).toBe(false);
    expect(String(returnAnnouncement.text)).toContain("returned");
  });

  it("kills Abyssal Leviathan for a late-game team buff that empowers newly spawned minions", () => {
    const { config, state } = freshWithCamps({}, { constants: { firstWaveT: 5 } });
    const baseState = JSON.parse(JSON.stringify(state)) as MobaState;
    const leviathan = findCamp(state, "objective:abyssal_leviathan")!;
    const killer = withKillerAt(state, "blue:top", leviathan.x + 0.8, leviathan.y);
    const blue = state.champions.filter((c) => c.team === "blue");
    const killerGoldBefore = killer.gold;
    const killerXpBefore = killer.xp;
    const allyBefore = blue.filter((c) => c.id !== killer.id).map((c) => ({
      id: c.id,
      gold: c.gold,
      xp: c.xp,
    }));

    const events: RecordedEvent[] = [];
    damageCamp(state, leviathan.id, killer.id, 99999, "true", makeHooks(events));
    expect(leviathan.alive).toBe(false);
    expect(leviathan.respawnAt).toBeCloseTo(state.t + 240, 5);
    expect(killer.gold).toBeCloseTo(killerGoldBefore + 300 + 180, 5);
    expect(killer.xp).toBeCloseTo(killerXpBefore + 240 + 160, 5);
    for (const before of allyBefore) {
      const c = blue.find((x) => x.id === before.id)!;
      expect(c.gold).toBeCloseTo(before.gold + 180, 5);
      expect(c.xp).toBeCloseTo(before.xp + 160, 5);
    }
    expect(state.teamBuffs.blue).toHaveLength(1);
    expect(state.teamBuffs.blue[0]!.kind).toBe("abyssal_command");
    expect(state.teamBuffs.blue[0]!.name).toBe("Abyssal Command");
    expect(state.teamBuffs.blue[0]!.minionPowerMult).toBe(1.25);
    expect(state.teamBuffs.blue[0]!.expiresAt).toBeCloseTo(state.t + 120, 5);
    const killed = events.find((e) => e.type === "objective_killed")!;
    expect(killed.team_buff).toBe("abyssal_command");
    expect(killed.team_gold).toBe(180);
    expect(killed.team_xp).toBe(160);
    const buffStarted = events.find((e) => e.type === "team_buff_started")!;
    expect(buffStarted.minion_power_mult).toBe(1.25);
    expect(events.find((e) => e.type === "objective_announcement")!.phase).toBe("slain");

    // Resume baseline and buffed states across the first wave spawn: blue minions are 35% stronger.
    const baseResumed = runMoba(config, { startFrom: checkpointOf(baseState), untilTick: 50, noFrames: true });
    const buffedResumed = runMoba(config, { startFrom: checkpointOf(state), untilTick: 50, noFrames: true });
    const buffedAgain = runMoba(config, { startFrom: checkpointOf(state), untilTick: 50, noFrames: true });
    expect(canonicalJSON(buffedAgain.events)).toBe(canonicalJSON(buffedResumed.events));
    expect(canonicalJSON(buffedAgain.state)).toBe(canonicalJSON(buffedResumed.state));

    expect(buffedResumed.events.some((e) => e.type === "wave_spawn" && e.tick === 50)).toBe(true);
    expect(buffedResumed.state.minions.length).toBeGreaterThan(0);
    // Banner adds one empowered minion per lane on top of the normal wave.
    const bannerMinions = buffedResumed.state.minions.filter((m) => m.banner === true);
    expect(bannerMinions).toHaveLength(3);
    const baseMinions = baseResumed.state.minions.filter((m) => m.banner !== true);
    const buffedNonBanner = buffedResumed.state.minions.filter((m) => m.banner !== true);
    expect(buffedNonBanner.length).toBe(baseMinions.length);
    // Compare by (team, lane, kind) queue: banner units shift sequential ids.
    const queueKey = (m: (typeof baseMinions)[number]): string => `${m.team}:${m.lane}:${m.kind}`;
    const buffedQueues = new Map<string, typeof buffedNonBanner>();
    for (const m of buffedNonBanner) {
      const key = queueKey(m);
      const list = buffedQueues.get(key) ?? [];
      list.push(m);
      buffedQueues.set(key, list);
    }
    for (const baseMinion of baseMinions) {
      const buffedMinion = buffedQueues.get(queueKey(baseMinion))?.shift()!;
      expect(buffedMinion, queueKey(baseMinion)).toBeTruthy();
      expect(buffedMinion.team).toBe(baseMinion.team);
      if (baseMinion.team === "blue") {
        expect(buffedMinion.maxHp).toBeCloseTo(baseMinion.maxHp * 1.25, 5);
        expect(buffedMinion.hp).toBeCloseTo(baseMinion.hp * 1.25, 5);
        expect(buffedMinion.atk).toBeCloseTo(baseMinion.atk * 1.25, 5);
      } else {
        expect(buffedMinion.maxHp).toBeCloseTo(baseMinion.maxHp, 5);
        expect(buffedMinion.atk).toBeCloseTo(baseMinion.atk, 5);
      }
    }
  });

  it("offers deterministic AI helper targeting and basic-attack camp attacks", () => {
    const { state } = freshWithCamps();
    const champ = state.champions.find((c) => c.id === "blue:top")!;
    const camp = findCamp(state, "camp:tide_wolves")!;
    champ.x = camp.x + 1;
    champ.y = camp.y;
    expect(pickCampTarget(state, champ, 3)!.id).toBe(camp.id);

    const objective = findCamp(state, "objective:tide_serpent")!;
    champ.x = objective.x + 1;
    champ.y = objective.y;
    expect(pickCampTarget(state, champ, 3)!.id).toBe(objective.id);
    expect(pickCampTarget(state, champ, 3, { includeObjectives: false })).toBeNull();
    expect(pickCampTarget(state, champ, 100, { includeObjectives: false })!.kind).toBe("camp");
    expect(pickCampTarget(state, champ, 100, { archetypes: ["buff"] })!.archetype).toBe("buff");

    champ.x = camp.x + 1;
    champ.y = camp.y;
    champ.autoCd = 0;
    const events: RecordedEvent[] = [];
    const hooks = makeHooks(events);
    const hpBefore = camp.hp;
    expect(attackCampWithBasic(state, champ, camp.id, hooks)).toBe(true);
    expect(camp.hp).toBeLessThan(hpBefore);
    expect(camp.aggroChampionId).toBe(champ.id);
    expect(champ.autoCd).toBeGreaterThan(state.t);
    const basic = events.find((e) => e.type === "basic_attack")!;
    expect(basic.unit_id).toBe(champ.id);
    expect(basic.target_id).toBe(camp.id);
    expect(basic.target_kind).toBe("camp");
    expect(basic.target_name).toBe(camp.name);
    expect(Number(basic.damage)).toBeCloseTo(hpBefore - camp.hp, 1);
    expect(attackCampWithBasic(state, champ, camp.id, hooks)).toBe(false); // auto cooldown

    champ.autoCd = 0;
    champ.x = camp.x + 50;
    expect(attackCampWithBasic(state, champ, camp.id, hooks)).toBe(false); // out of range
  });
});

describe("MOBA Exhibition — camp checkpoint parity and no interference", () => {
  it("resumes a checkpoint across pending camp/objective spawns with byte-identical events and state", () => {
    const config = cfg(7, {
      jungle: { campFirstSpawnT: 2, serpentFirstSpawnT: 3, leviathanFirstSpawnT: 4 },
    });
    const full = runMoba(config, { untilTick: 65, noFrames: true });
    const repeat = runMoba(config, { untilTick: 65, noFrames: true });
    expect(repeat.digest).toBe(full.digest);
    expect(canonicalJSON(repeat.state)).toBe(canonicalJSON(full.state));

    const checkpoint = createMobaCheckpoint(config, 25);
    expect(findCamp(checkpoint.state, "camp:azure_sentinel")!.alive).toBe(true);
    expect(findCamp(checkpoint.state, "camp:azure_sentinel")!.spawnCount).toBe(1);
    expect(findCamp(checkpoint.state, "objective:tide_serpent")!.alive).toBe(false);
    expect(findCamp(checkpoint.state, "objective:tide_serpent")!.respawnAt).toBe(3);
    expect(findCamp(checkpoint.state, "objective:abyssal_leviathan")!.alive).toBe(false);
    expect(findCamp(checkpoint.state, "objective:abyssal_leviathan")!.respawnAt).toBe(4);

    const resumed = runMoba(config, { startFrom: checkpoint, untilTick: 65, noFrames: true });
    const tail = full.events.filter((e) => e.seq >= checkpoint.state.eventSeq);
    expect(canonicalJSON(resumed.events)).toBe(canonicalJSON(tail));
    expect(canonicalJSON(resumed.state)).toBe(canonicalJSON(full.state));
    expect(resumed.events.some((e) => e.type === "objective_spawn" && e.camp_id === "objective:tide_serpent")).toBe(true);
    expect(resumed.events.some((e) => e.type === "objective_announcement" && e.objective_id === "objective:abyssal_leviathan")).toBe(true);
  });

  it("checkpoints dead camps and active buffs safely, respawning them deterministically", () => {
    const { config, state } = freshWithCamps({ respawnScale: 0.02 });
    const azure = findCamp(state, "camp:azure_sentinel")!;
    const serpent = findCamp(state, "objective:tide_serpent")!;
    const killer = withKillerAt(state, "blue:top", azure.x + 0.8, azure.y);
    damageCamp(state, azure.id, killer.id, 99999, "physical", makeHooks());
    killer.x = serpent.x + 0.8;
    killer.y = serpent.y;
    damageCamp(state, serpent.id, killer.id, 99999, "true", makeHooks());
    expect(killer.buffs).toHaveLength(1);
    expect(state.teamBuffs.blue).toHaveLength(1);
    expect(azure.alive).toBe(false);
    expect(serpent.alive).toBe(false);

    // Park champions so this rules-level checkpoint test observes the exact
    // respawn state rather than an AI jungler immediately re-clearing the camp.
    for (const c of state.champions) {
      c.alive = false;
      c.respawnAt = 1e9;
    }

    const cpA = checkpointOf(state);
    const cpB = checkpointOf(state);
    expect(canonicalJSON(cpA.state)).toBe(canonicalJSON(state));

    const resumedA = runMoba(config, { startFrom: cpA, untilTick: 100, noFrames: true });
    const resumedB = runMoba(config, { startFrom: cpB, untilTick: 100, noFrames: true });
    expect(canonicalJSON(resumedA.events)).toBe(canonicalJSON(resumedB.events));
    expect(canonicalJSON(resumedA.state)).toBe(canonicalJSON(resumedB.state));

    const respawnedAzure = findCamp(resumedA.state, "camp:azure_sentinel")!;
    const respawnedSerpent = findCamp(resumedA.state, "objective:tide_serpent")!;
    expect(respawnedAzure.alive).toBe(true);
    expect(respawnedAzure.spawnCount).toBe(2);
    expect(respawnedAzure.hp).toBe(respawnedAzure.maxHp);
    expect(respawnedSerpent.alive).toBe(true);
    expect(respawnedSerpent.spawnCount).toBe(2);
    expect(resumedA.events.some((e) => e.type === "camp_spawn" && e.camp_id === azure.id && e.respawn === true)).toBe(true);
    expect(resumedA.events.some((e) => e.type === "objective_spawn" && e.camp_id === serpent.id && e.first === false)).toBe(true);
    const killerAfter = resumedA.state.champions.find((c) => c.id === killer.id)!;
    expect(killerAfter.buffs.some((b) => b.kind === "sentinel_haste")).toBe(true);
    expect(resumedA.state.teamBuffs.blue.some((b) => b.kind === "tide_serpent")).toBe(true);
  });

  it("wires jungle and river objective play into full AI matches with deterministic results", () => {
    // A seed whose match runs long enough for both objectives; the length is asserted below.
    const seed = 20261223;
    const first = runMoba(cfg(seed), { noFrames: true });
    const second = runMoba(cfg(seed), { noFrames: true });
    expect(first.digest).toBe(second.digest);
    expect(canonicalJSON(second.state)).toBe(canonicalJSON(first.state));

    expect(first.state.ended).toBe(true);
    expect(first.state.endReason).toBe("nexus");
    expect(first.state.t).toBeGreaterThan(10 * 60);
    expect(first.state.t).toBeLessThan(20 * 60);
    expect(first.events.some((e) => e.type === "camp_killed" && e.killer_team === "blue")).toBe(true);
    expect(first.events.some((e) => e.type === "camp_killed" && e.killer_team === "red")).toBe(true);
    expect(first.events.some((e) => e.type === "objective_spawn")).toBe(true);
    expect(first.events.some((e) => e.type === "objective_killed")).toBe(true);
    expect(first.events.some((e) => e.type === "team_buff_started")).toBe(true);
    expect(first.events.some((e) => e.type === "camp_attack")).toBe(true);

    // Disabling neutral units removes all camp/objective events and hooks cleanly.
    const disabled = runMoba(cfg(seed, { jungle: { enabled: false } }), { noFrames: true });
    expect(disabled.state.camps).toHaveLength(0);
    expect(
      disabled.events.some((e) => e.type.startsWith("camp_") || e.type.startsWith("objective_") || e.type === "team_buff_started"),
    ).toBe(false);
    expect(disabled.state.ended).toBe(true);
  });
});
