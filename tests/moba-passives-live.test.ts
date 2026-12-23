/**
 * Champion passives through the live call sites: combat's entry points and the real tick loop.
 * The rules themselves are pinned in moba-passives.test.ts; nothing here calls one.
 */
import { describe, expect, it, vi } from "vitest";
import { CHAMPION_IDS, CHAMPIONS } from "../data/champions/defs.js";
import { KITS } from "../data/champions/kits.js";
import { attackCampWithBasic } from "../sim/moba/camp_ai_helpers.js";
import { updateSightings, championsAsKnown } from "../sim/moba/ai/perception.js";
import { moveHero } from "../sim/moba/ai/micro/movement.js";
import { projectToLane } from "../sim/moba/map.js";
import { applyDamage, castAbility, launchAttack, type CombatHooks } from "../sim/moba/combat.js";
import { buyItemsAtBase, grantXp } from "../sim/moba/economy.js";
import {
  createInitialState,
  createMobaCheckpoint,
  defaultMobaConfig,
  resumeMoba,
  runMoba,
  simulateMoba,
  type MobaChampion,
  type MobaEvent,
  type MobaMinion,
  type MobaState,
  type MobaTeam,
} from "../sim/moba/index.js";
import { statsFor } from "../sim/moba/rules.js";

/** How often each rule changed something, whoever called it. */
const reached = vi.hoisted(() => new Map<string, number>());

vi.mock("../sim/moba/passives.js", async (original) => {
  const real = await original<Record<string, (...args: any[]) => any>>();
  const count = (name: string): void => void reached.set(name, (reached.get(name) ?? 0) + 1);
  const memory = (state: any): string => JSON.stringify(state.champions.map((c: any) => [c.passive, c.cds]));
  /** Counted when the answer differs from "no passive". */
  const value = (name: string, plain: (...args: any[]) => unknown) => (...args: any[]) => {
    const out = real[name]!(...args);
    if (out !== plain(...args)) count(name);
    return out;
  };
  /** Counted when a champion's memory or cooldowns change, or a heal, shield or damage is asked for. */
  const event = (name: string) => (...args: any[]) => {
    const before = memory(args[0]);
    let asked = false;
    const wrapped = args.map((a) =>
      a && typeof a.heal === "function" && typeof a.shield === "function"
        ? Object.fromEntries(Object.entries(a as Record<string, (...x: any[]) => void>).map(([k, f]) => [k, (...x: any[]) => ((asked = true), f(...x))]))
        : a,
    );
    const out = real[name]!(...wrapped);
    if (asked || memory(args[0]) !== before) count(name);
    return out;
  };
  const one = () => 1;
  return {
    ...real,
    outgoingMult: value("outgoingMult", one),
    incomingMult: value("incomingMult", one),
    healMult: value("healMult", one),
    atkMult: value("atkMult", one),
    asMult: value("asMult", one),
    msMult: value("msMult", one),
    breakShields: value("breakShields", one),
    passiveResist: value("passiveResist", (_s, target, school) =>
      target.kind !== "champion" ? 0 : school === "physical" ? target.stats.pres : target.stats.mres,
    ),
    onTakedown: value("onTakedown", () => false),
    onCast: event("onCast"),
    onSkillHit: event("onSkillHit"),
    onAttackHit: event("onAttackHit"),
    onDamaged: event("onDamaged"),
    tickPassives: event("tickPassives"),
  };
});

// Not breakShields: it needs a Rhedan skill to land on a champion in the few seconds it is shielded, which
// eight matches need not hold. rows.rhedan proves it through combat.
const HOOKS = [
  "outgoingMult", "incomingMult", "passiveResist", "onDamaged", "onCast", "onSkillHit",
  "onAttackHit", "atkMult", "onTakedown", "asMult", "msMult", "healMult", "tickPassives",
];

// ---------------------------------------------------------------------------
// Small states: a few champions on open ground, everything else out of the way.
// ---------------------------------------------------------------------------

const CONFIG = defaultMobaConfig(7);
const template = createInitialState(CONFIG);
const FOREVER = 1e9;
const MAX_HP = 5000;
type Skill = "Q" | "W" | "R";
type Point = { x: number; y: number };

const other = (side: MobaTeam): MobaTeam => (side === "blue" ? "red" : "blue");
/** `d` tiles along open ground in the middle of the map; red's scene is blue's mirrored. */
const at = (side: MobaTeam, d: number): Point => {
  const p = { x: 29 + d / Math.SQRT2, y: 35 - d / Math.SQRT2 };
  return side === "blue" ? p : { x: p.y, y: p.x };
};

const stub: CombatHooks = {
  emit: () => undefined,
  onChampionDeath: () => undefined,
  onMinionDeath: () => undefined,
  onStructureDeath: () => undefined,
  onChampionHitChampion: () => undefined,
  onRecallInterrupted: () => undefined,
};

/**
 * `side` holds the passive. Each entry is a champion, "mine" or "theirs", and where it stands.
 * All of them are rooted with nothing ready, so only the test acts; resists are 0 and nobody crits.
 */
function scene(side: MobaTeam, cast: Array<[string, "mine" | "theirs", number]>): { state: MobaState; ids: string[] } {
  const state = structuredClone(template);
  // The nexuses stay, far away: the tick loop needs them.
  Object.assign(state, { t: 100, tick: 1000, nextWaveTick: FOREVER, camps: [] });
  state.structures = state.structures.filter((x) => x.structureKind === "nexus");
  const used: Record<MobaTeam, number> = { blue: 0, red: 0 };
  const ids = cast.map(([champ, whose, d]) => {
    const team = whose === "mine" ? side : other(side);
    const c = state.champions.filter((x) => x.team === team)[used[team]++]!;
    const stats = { ...statsFor(champ, 5, []), crit: 0, regen: 0, pres: 0, mres: 0 };
    Object.assign(c, {
      champ, level: 5, items: [], stats, hp: MAX_HP, maxHp: MAX_HP, ...at(side, d), passive: {},
      statuses: [{ kind: "root", until: FOREVER, value: 0 }], autoCd: FOREVER, cds: { Q: FOREVER, W: FOREVER, R: FOREVER },
    });
    return c.id;
  });
  for (const c of state.champions) if (!ids.includes(c.id)) Object.assign(c, { alive: false, hp: 0, respawnAt: FOREVER });
  return { state, ids };
}

const get = (state: MobaState, id: string): MobaChampion => state.champions.find((c) => c.id === id)!;

/** The real tick loop. */
function run(state: MobaState, ticks = 1): { state: MobaState; events: MobaEvent[] } {
  return resumeMoba(CONFIG, { version: 1, state, tick: state.tick }, { untilTick: state.tick + ticks, noFrames: true });
}

/** Until every windup and shot has landed. */
function land(state: MobaState): MobaState {
  let s = run(state).state;
  for (let i = 0; i < 40 && (s.pendingCasts.length > 0 || s.projectiles.length > 0); i++) s = run(s).state;
  return s;
}

/** Cast at `target` (or at `aim`) and let it land. */
function cast(state: MobaState, id: string, skill: Skill, target: string | null, aim?: Point): MobaState {
  const s = structuredClone(state);
  get(s, id).cds[skill] = 0;
  expect(castAbility(s, get(s, id), skill, target, stub, aim), `${get(s, id).champ} ${skill}`).toBe(true);
  return land(s);
}

/** One basic attack of 100, as the AI launches it, until it lands. `lost` is the target's HP. */
function attack(state: MobaState, source: string, target: string): { state: MobaState; lost: number } {
  const s = structuredClone(state);
  const hp = get(s, target).hp;
  launchAttack(s, get(s, source), get(s, target), 100, stub);
  const after = s.projectiles.length > 0 ? land(s) : s;
  return { state: after, lost: hp - get(after, target).hp };
}

/** What 100 magic (or basic attack) damage does, on a copy: `state` is not touched. */
function hit(state: MobaState, source: string | null, target: string, kind: "magic" | "physical" | "attack" = "magic"): number {
  const s = structuredClone(state);
  return applyDamage(s, source, target, 100, kind === "magic" ? "magic" : "physical", stub, { isAttack: kind === "attack" });
}

/** A minion one hit from death that neither walks nor strikes, beside `c` on the mid lane: the AI last-hits it. */
function dummyMinion(c: MobaChampion): MobaMinion {
  const lane = projectToLane("mid", c.x, c.y + (c.team === "blue" ? -1.2 : 1.2));
  return {
    kind: "minion", id: "dummy", team: other(c.team), lane: "mid", minionKind: "melee", wave: 1, s: lane.s, off: 0,
    x: lane.px, y: lane.py, hp: 1, maxHp: MAX_HP, atk: 0, range: 1.5, speed: 0, attackCd: FOREVER, targetId: null,
    alive: true, goldValue: 0, xpValue: 0,
  };
}

/** The attack cooldown the AI sets for `id`'s next basic attack. */
function nextInterval(state: MobaState, id: string): { state: MobaState; interval: number } {
  let s = structuredClone(state);
  get(s, id).autoCd = 0;
  s.minions = [dummyMinion(get(s, id))];
  for (let i = 0; i < 40; i++) {
    const r = run(s);
    s = r.state;
    if (r.events.some((e) => e.type === "basic_attack" && e.unit_id === id)) {
      return { state: s, interval: get(s, id).autoCd - s.t };
    }
  }
  throw new Error(`${id} never attacked`);
}

const interval = (c: MobaChampion, asMult: number): number => Math.max(0.35, 1 / Math.max(0.3, c.stats.as * asMult));

/** One champion per numeric passive. Each returns what it measured, to compare the two sides. */
const rows: Record<string, (side: MobaTeam) => number[]> = {
  huntress: (side) => {
    let { state: s, ids: [me, mate, foe] } = scene(side, [["huntress", "mine", 0], ["huntress", "mine", -2], ["torun", "theirs", 3]]);
    const base = statsFor("huntress", 5, []).atk;
    get(s, foe!).hp = 1;
    get(s, foe!).assistLog = [{ id: mate!, tick: s.tick }];
    Object.assign(get(s, mate!), { alive: false, hp: 0, respawnAt: FOREVER }); // a dead assister counts too
    s = attack(s, me!, foe!).state; // the shot lands in the tick loop, which handles the death
    expect(get(s, foe!).alive).toBe(false);
    const gain = 1 + KITS.huntress!.passive.trophy_atk!;
    expect(get(s, me!).stats.atk).toBeCloseTo(base * gain);
    expect(get(s, mate!).stats.atk).toBeCloseTo(base * gain);
    grantXp(s, get(s, me!), 1e6, stub);
    expect(get(s, me!).stats.atk).toBeCloseTo(statsFor("huntress", 10, []).atk * gain);
    return [get(s, me!).stats.atk, get(s, mate!).stats.atk];
  },
  maelis: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["maelis", "mine", 0], ["torun", "theirs", 3]]);
    get(state, me!).cds.Q = state.t + 20;
    const s = attack(state, me!, foe!).state;
    expect(get(s, me!).cds.Q).toBeCloseTo(state.t + 20 - KITS.maelis!.passive.prism_q_cd_s!);
    return [get(s, me!).cds.Q];
  },
  isra: (side) => {
    const { state, ids: [me, far, close] } = scene(side, [["isra", "mine", 0], ["torun", "theirs", 5.5], ["torun", "theirs", 2.5]]);
    const out = [hit(state, me!, far!), hit(state, me!, close!)];
    expect(out[0]).toBeCloseTo(100 * (1 + KITS.isra!.passive.far_bonus!));
    expect(out[1]).toBeCloseTo(100);
    return out;
  },
  sedge: (side) => {
    let { state: s, ids: [me, foe, healer] } = scene(side, [["sedge", "mine", 0], ["torun", "theirs", 3], ["saelo", "theirs", 6]]);
    s = cast(s, me!, "Q", foe!);
    get(s, foe!).hp = 1000;
    s = cast(s, healer!, "W", foe!);
    const heal = KITS.saelo!.W.heal!;
    const healed = get(s, foe!).hp - 1000;
    expect(healed).toBeCloseTo((heal.base + heal.pow * get(s, healer!).stats.pow) * (1 - KITS.sedge!.passive.skill_anti_heal!.pct));
    return [healed];
  },
  tolle: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["tolle", "mine", 0], ["torun", "theirs", 1.5]]);
    get(state, me!).hp = 1000;
    const s = cast(state, me!, "Q", foe!);
    const p = KITS.tolle!.passive;
    expect(get(s, me!).hp).toBeCloseTo(1000 + (p.wellfed_base! + p.wellfed_pct! * MAX_HP) * p.combat_heal_multiplier!);
    return [get(s, me!).hp];
  },
  helvar: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["helvar", "mine", 0], ["torun", "theirs", 3]]);
    get(state, foe!).stats.mres = 40;
    const s = cast(state, me!, "Q", foe!);
    const out = hit(s, me!, foe!);
    expect(out).toBeCloseTo(100 * (100 / (100 + 40 * (1 - KITS.helvar!.passive.skill_shred!.pct))));
    return [out];
  },
  kerrig: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["kerrig", "mine", 0], ["hobb", "theirs", 3]]);
    expect(hit(state, me!, foe!, "attack")).toBeCloseTo(100 * (1 - KITS.hobb!.passive.straw_dr!));
    const s = cast(state, me!, "Q", foe!);
    const out = hit(s, me!, foe!, "attack");
    expect(out).toBeCloseTo(100);
    return [out];
  },
  mirren: (side) => {
    const { state, ids: [me, mate, foe] } = scene(side, [["mirren", "mine", 0], ["torun", "mine", 1.5], ["torun", "theirs", 4]]);
    const s = cast(state, me!, "W", foe!);
    const out = hit(s, mate!, foe!);
    expect(out).toBeCloseTo(100 * (1 + KITS.mirren!.passive.kiln_amp!));
    return [out];
  },
  rhedan: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["rhedan", "mine", 0], ["torun", "theirs", 1.5]]);
    get(state, foe!).statuses.push({ kind: "shield", until: FOREVER, value: 200 });
    const out = hit(state, me!, foe!);
    expect(out).toBeCloseTo(100 * (1 + KITS.rhedan!.passive.skill_shield_break!.bonus_dmg!));
    expect(hit(state, me!, foe!, "attack")).toBe(0); // only a skill strips the shield, which soaks this whole
    // His own skill, cast and landed: the shield share (all of it) is gone and the bonus damage is dealt.
    const after = cast(state, me!, "Q", foe!);
    const bare = structuredClone(state);
    get(bare, foe!).statuses.pop();
    const plain = MAX_HP - get(cast(bare, me!, "Q", foe!), foe!).hp;
    const dealt = MAX_HP - get(after, foe!).hp;
    expect(plain).toBeGreaterThan(0);
    expect(dealt).toBeCloseTo(plain * (1 + KITS.rhedan!.passive.skill_shield_break!.bonus_dmg!), 1);
    expect(get(after, foe!).statuses.filter((x) => x.kind === "shield")).toEqual([]);
    return [out, dealt];
  },
  brannoch: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["brannoch", "mine", 0], ["torun", "theirs", 1.5]]);
    get(state, me!).hp = 2000;
    const out = hit(state, foe!, me!);
    expect(out).toBeCloseTo(100 * (100 / (100 + KITS.brannoch!.passive.bedrock_res!)));
    return [out];
  },
  ysol: (side) => {
    const { state, ids: [me, mate, foe] } = scene(side, [["ysol", "mine", 0], ["torun", "mine", 1.5], ["torun", "theirs", 3]]);
    const s = cast(state, me!, "Q", foe!);
    const out = hit(s, foe!, mate!);
    expect(out).toBeCloseTo(100 * (1 - KITS.ysol!.passive.inner_peace_dr!));
    const healed = cast(state, me!, "R", null); // the caster is one of the allies it heals
    expect(get(healed, me!).passive.peace_dr).toBe(KITS.ysol!.passive.inner_peace_dr);
    return [out];
  },
  saelo: (side) => {
    let { state: s, ids: [me, foe] } = scene(side, [["saelo", "mine", 0], ["torun", "theirs", 3]]);
    const shield = (): number => get(s, me!).statuses.find((x) => x.kind === "shield")?.value ?? 0;
    const p = KITS.saelo!.passive;
    get(s, me!).hp = p.rewind_hp! * MAX_HP + 50;
    applyDamage(s, foe!, me!, 100, "magic", stub);
    expect(shield()).toBeCloseTo(p.rewind_shield! * MAX_HP);
    const first = shield();
    get(s, me!).statuses = get(s, me!).statuses.filter((x) => x.kind !== "shield");
    s = run(s, 81).state; // 8.1 s without being hit re-arms it, in the tick loop
    get(s, me!).hp = p.rewind_hp! * MAX_HP - 50; // whatever the AI did at low HP meanwhile
    applyDamage(s, foe!, me!, 10, "magic", stub);
    expect(shield()).toBeCloseTo(first);
    return [first, shield()];
  },
  vashti: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["vashti", "mine", 0], ["torun", "theirs", 1.5]]);
    get(state, me!).hp = 1000;
    const s = cast(state, me!, "Q", foe!);
    const p = KITS.vashti!.passive;
    const lost = MAX_HP - get(s, foe!).hp;
    const healed = get(s, me!).hp - 1000;
    expect(healed).toBeCloseTo(lost * p.undertow_tide! * p.combat_heal_multiplier!, 1);
    const out = hit(s, foe!, me!);
    expect(out).toBeCloseTo(100 * (1 - p.undertow_tide_dr!));
    return [healed, out];
  },
  ivo: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["ivo", "mine", 0], ["torun", "theirs", 3]]);
    const s = cast(state, me!, "R", foe!);
    const out = hit(s, foe!, me!);
    expect(out).toBeCloseTo(100 * (1 - KITS.ivo!.passive.twofaces_dr!));
    return [out];
  },
  mott: (side) => {
    const { state, ids: [me, foe, friend] } = scene(side, [["mott", "mine", 0], ["torun", "theirs", 1.5], ["torun", "theirs", 7]]);
    const alone = hit(state, me!, foe!);
    Object.assign(get(state, friend!), at(side, 3));
    const out = [alone, hit(state, me!, foe!)];
    expect(out[0]).toBeCloseTo(100 * (1 + KITS.mott!.passive.isolation_amp!));
    expect(out[1]).toBeCloseTo(100);
    return out;
  },
  pell: (side) => {
    const { state, ids: [me] } = scene(side, [["pell", "mine", 0], ["torun", "theirs", 3]]);
    const first = nextInterval(state, me!);
    expect(first.interval).toBeCloseTo(interval(get(first.state, me!), 1));
    const second = nextInterval(land(first.state), me!);
    expect(second.interval).toBeCloseTo(interval(get(second.state, me!), 1 + KITS.pell!.passive.rhythm_as!));
    return [first.interval, second.interval];
  },
  hobb: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["hobb", "mine", 0], ["torun", "theirs", 1.5]]);
    const out = [hit(state, foe!, me!, "attack"), hit(state, null, me!, "attack"), hit(state, foe!, me!)];
    const dr = 100 * (1 - KITS.hobb!.passive.straw_dr!);
    expect(out[0]).toBeCloseTo(dr);
    expect(out[1]).toBeCloseTo(dr);
    expect(out[2]).toBeCloseTo(100);
    return out;
  },
  wenna: (side) => {
    const { state, ids: [me, mate, foe] } = scene(side, [["wenna", "mine", 0], ["torun", "mine", 1.5], ["torun", "theirs", 4]]);
    const s = cast(state, me!, "W", mate!);
    const out = hit(s, foe!, mate!, "physical");
    expect(out).toBeCloseTo(100 * (100 / (100 + KITS.wenna!.passive.hedge_res!)));
    const warded = cast(state, me!, "W", me!); // the caster can ward itself
    expect(hit(warded, foe!, me!, "physical")).toBeCloseTo(100 * (100 / (100 + KITS.wenna!.passive.hedge_res!)));
    return [out];
  },
  ostra: (side) => {
    const { state, ids: [, mate, foe] } = scene(side, [["ostra", "mine", 0], ["torun", "mine", 1.5], ["torun", "theirs", 6.5]]);
    const out = hit(state, foe!, mate!);
    expect(out).toBeCloseTo(100 * (1 - KITS.ostra!.passive.breakwater_dr!));
    return [out];
  },
  tarq: (side) => {
    let { state: s, ids: [me, foe] } = scene(side, [["tarq", "mine", 0], ["torun", "theirs", 4]]);
    s = cast(s, me!, "W", foe!);
    const b = KITS.tarq!.passive.grapple_bonus!;
    const bonus = b.base + b.atk! * get(s, me!).stats.atk + b.target_max_hp! * MAX_HP;
    const out: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = attack(s, me!, foe!);
      s = r.state;
      out.push(r.lost);
    }
    // Two charges from the passive, and none on top from the ability's own empower.
    expect(out[0]).toBeCloseTo(100 + bonus);
    expect(out[1]).toBeCloseTo(100 + bonus);
    expect(out[2]).toBeCloseTo(100);
    return out;
  },
  corvan: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["corvan", "mine", 0], ["torun", "theirs", 1.5]]);
    const s = cast(state, me!, "Q", foe!);
    const out = hit(s, me!, foe!);
    expect(out).toBeCloseTo(100 * (1 + KITS.corvan!.passive.links_amp!));
    return [out];
  },
  quill: (side) => {
    let { state: s, ids: [me, foe] } = scene(side, [["quill", "mine", 0], ["torun", "theirs", 3]]);
    s = cast(s, me!, "Q", foe!);
    const first = attack(s, me!, foe!);
    const second = attack(first.state, me!, foe!);
    expect(first.lost).toBeCloseTo(100 + KITS.quill!.passive.fold_bonus!.atk! * get(s, me!).stats.atk);
    expect(second.lost).toBeCloseTo(100);
    return [first.lost, second.lost];
  },
  yarrow: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["yarrow", "mine", 0], ["torun", "theirs", 3]]);
    const rooted = hit(state, me!, foe!);
    get(state, foe!).statuses = [];
    const out = [rooted, hit(state, me!, foe!)];
    expect(out[0]).toBeCloseTo(100 * (1 + KITS.yarrow!.passive.gleaning_amp!));
    expect(out[1]).toBeCloseTo(100);
    return out;
  },
  teodric: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["teodric", "mine", 0], ["torun", "theirs", 1.5]]);
    const p = KITS.teodric!.passive;
    get(state, foe!).stats.pres = 100;
    const first = attack(state, me!, foe!);
    expect(first.lost).toBeCloseTo(50); // his own hit lands before the new stack
    const next = hit(first.state, me!, foe!, "physical");
    expect(next).toBeCloseTo(100 * (100 / (100 + 100 * (1 - p.rust_pres!))));
    const slowed = nextInterval(first.state, foe!);
    expect(slowed.interval).toBeCloseTo(interval(get(slowed.state, foe!), 1 - p.rust_as!));
    return [first.lost, next, slowed.interval];
  },
  tavi: (side) => {
    const { state, ids: [me, foe] } = scene(side, [["tavi", "mine", 0], ["torun", "theirs", 6]]);
    const p = KITS.tavi!.passive;
    let s = cast(state, me!, "W", null, at(side, 0));
    const inside = hit(s, foe!, me!);
    expect(inside).toBeCloseTo(100 * (1 - p.salt_circle_dr!));
    Object.assign(get(s, me!), at(side, p.salt_tether! + 0.5));
    s = run(s).state; // past the tether: the tick loop ends the field
    Object.assign(get(s, me!), at(side, 0));
    const after = hit(s, foe!, me!);
    expect(after).toBeCloseTo(100);
    return [inside, after];
  },
  ves: (side) => {
    const { state, ids: [, mate] } = scene(side, [["ves", "mine", 0], ["torun", "mine", 1.5]]);
    const c = get(state, mate!);
    c.statuses = [];
    const from = { x: c.x, y: c.y };
    moveHero(state, c, at(side, 6).x, at(side, 6).y);
    const step = Math.hypot(c.x - from.x, c.y - from.y);
    expect(step).toBeCloseTo(c.stats.ms * 0.1 * (1 + KITS.ves!.passive.updraft_ms!));
    return [step];
  },
  fenwick: (side) => {
    const { state, ids: [me, mate, foe] } = scene(side, [["fenwick", "mine", 0], ["torun", "mine", 1.5], ["torun", "theirs", 5]]);
    applyDamage(state, foe!, mate!, 100, "magic", stub);
    const out = hit(state, me!, foe!);
    expect(out).toBeCloseTo(100 * (1 + KITS.fenwick!.passive.lantern_lit_amp!));
    expect(hit(state, me!, foe!, "attack")).toBeCloseTo(100); // a basic attack is not a skill
    return [out];
  },
};

const hasNumber = (def: object): boolean =>
  Object.values(def).some((v) => typeof v === "number" || (!!v && typeof v === "object" && !Array.isArray(v) && hasNumber(v)));

describe("moba champion passives in play", () => {
  it.each(Object.keys(rows))("%s, the same for either team", (champ) => {
    const blue = rows[champ]!("blue");
    const red = rows[champ]!("red");
    red.forEach((n, i) => expect(n).toBeCloseTo(blue[i]!, 6));
  });

  it("has a live row for every kit whose passive has a number", () => {
    expect(Object.keys(KITS).filter((champ) => hasNumber(KITS[champ]!.passive) && !rows[champ])).toEqual([]);
  });

  it("applies the passives to camp hits", () => {
    const { state, ids: [me] } = scene("blue", [["pell", "mine", 0]]);
    const camp = { ...structuredClone(template.camps![0]!), ...at("blue", 3), alive: true, hp: MAX_HP, maxHp: MAX_HP };
    state.camps = [camp];
    const swing = (): number => {
      const c = get(state, me!);
      c.autoCd = 0;
      expect(attackCampWithBasic(state, c, camp.id, stub)).toBe(true);
      return c.autoCd - state.t;
    };
    const c = get(state, me!);
    expect(swing()).toBeCloseTo(interval(c, 1 + KITS.pell!.passive.rhythm_as!));
    expect(swing()).toBeCloseTo(interval(c, 1 + 2 * KITS.pell!.passive.rhythm_as!));
  });

  it.each([["tolle", "W"], ["mirren", "W"], ["mirren", "R"], ["saelo", "R"]] as const)("%s %s locks its target: banish, hex and time-stop act as a stun", (champ, skill) => {
    const { state, ids: [me, foe] } = scene("blue", [[champ, "mine", 0], ["torun", "theirs", 4]]);
    const s = cast(state, me!, skill, foe!);
    expect(get(s, foe!).statuses.some((x) => x.kind === "stun" && x.until > s.t)).toBe(true);
  });

  it("keeps camp and team buffs through a level-up and a purchase", () => {
    const { state, ids: [me] } = scene("blue", [["torun", "mine", 0]]);
    const c = get(state, me!);
    const buff = { kind: "crimson", name: "b", sourceId: "x", acquiredAt: state.t, expiresAt: FOREVER, atkMult: 1.2, powMult: 1, cdrBonus: 0, asBonus: 0 };
    c.buffs = [buff as never];
    state.teamBuffs.blue = [{ ...buff, atkMult: 1.1 } as never];
    grantXp(state, c, 1e6, stub);
    expect(c.stats.atk).toBeCloseTo(statsFor("torun", c.level, c.items).atk * 1.32);
    c.gold = 1e5;
    expect(buyItemsAtBase(state, c, stub)).toBeGreaterThan(0);
    expect(c.stats.atk).toBeCloseTo(statsFor("torun", c.level, c.items).atk * 1.32);
    expect(c.maxHp).toBeCloseTo(c.stats.hp);
  });

  it("estimates an unseen Huntress from the trophies the team has seen", () => {
    const { state, ids: [me, foe] } = scene("blue", [["huntress", "mine", 0], ["torun", "theirs", 3]]);
    const team = get(state, foe!).team;
    const known = (): number => championsAsKnown(state, team).find((c) => c.id === me)!.stats.atk;
    const atk = (trophies: number): number => {
      const s = championsAsKnown(state, team).find((c) => c.id === me)!;
      return statsFor("huntress", s.level, s.items).atk * (1 + trophies * KITS.huntress!.passive.trophy_atk!);
    };
    (get(state, me!) as MobaChampion & { passive: Record<string, number> }).passive = { trophies: 2 };
    updateSightings(state);
    (get(state, me!) as MobaChampion & { passive: Record<string, number> }).passive = { trophies: 5 };
    Object.assign(get(state, me!), { x: 4.5, y: 59.5 }); // back in its fountain, out of sight
    expect(known()).toBeCloseTo(atk(2));
    state.sightings[team] = {};
    expect(known()).toBeCloseTo(atk(0));
  });

  it("counts a hit on an unseen target, and shows the AI none of what it wrote", () => {
    const { state, ids: [me, foe] } = scene("blue", [["mirren", "mine", 0], ["torun", "theirs", 4]]);
    get(state, me!).cds.R = 0;
    castAbility(state, get(state, me!), "R", foe!, stub);
    let s = run(state).state;
    s.rules.championVision = 2; // out of sight before the release
    s = land(s);
    expect(hit(s, me!, foe!)).toBeCloseTo(100 * (1 + KITS.mirren!.passive.kiln_amp!));
    const standIn = championsAsKnown(s, get(s, me!).team).find((c) => c.id === foe)!;
    expect(standIn.passive).toEqual({ trophies: 0 });
  });

  it("refuses a Saelo reset text without a number", async () => {
    vi.resetModules();
    vi.doMock("../data/champions/kits.js", async (original) => {
      const real = await original<typeof import("../data/champions/kits.js")>();
      const saelo = real.KITS.saelo!;
      return { ...real, KITS: { ...real.KITS, saelo: { ...saelo, passive: { ...saelo.passive, reset: "never" } } } };
    });
    try {
      await expect(vi.importActual("../sim/moba/passives.js")).rejects.toThrow();
    } finally {
      vi.doUnmock("../data/champions/kits.js");
      vi.resetModules();
    }
  });
});

// ---------------------------------------------------------------------------
// Real matches
// ---------------------------------------------------------------------------

const ROLES = ["top", "jungle", "mid", "adc", "support"] as const;
/** Eight lineups that between them play all thirty champions. */
const five = (i: number): string[] =>
  ROLES.map((role) => {
    const pool = CHAMPION_IDS.filter((id) => CHAMPIONS[id]!.default_slot === role);
    return pool[i % pool.length]!;
  });
const match = (i: number) => ({ seed: 9200 + i, blue: { picks: five(i) }, red: { picks: five(i + 3) } });

describe("moba champion passives in real matches", () => {
  it("reaches every hook in eight matches", () => {
    expect(new Set(Array.from({ length: 8 }, (_, i) => [...five(i), ...five(i + 3)]).flat()).size).toBe(CHAMPION_IDS.length);
    reached.clear();
    for (let i = 0; i < 8; i++) simulateMoba(match(i), { noFrames: true });
    expect(HOOKS.filter((name) => !reached.get(name))).toEqual([]);
  }, 180_000);

  it("resumes a checkpoint taken in the middle of stacks and timers", () => {
    const config = {
      seed: 9100,
      blue: { picks: ["teodric", "corvan", "tavi", "pell", "saelo"] },
      red: { picks: ["vashti", "fenwick", "quill", "huntress", "wenna"] },
    };
    const full = runMoba(config, { checkpointEveryS: 5 });
    const busy = full.checkpoints.find((cp) => {
      const memories = cp.state.champions.map((c) => (c as { passive?: Record<string, number> }).passive ?? {});
      const stacks = memories.some((m) => (m.rust_until ?? 0) > cp.state.t || (m.rhythm_until ?? 0) > cp.state.t);
      const timer = memories.some((m) =>
        Object.entries(m).some(([key, v]) => key.endsWith("_until") && !/^(rust|rhythm)/.test(key) && v > cp.state.t),
      );
      return stacks && timer;
    });
    expect(busy, "a checkpoint with a running stack and timer").toBeDefined();
    const later = busy!.tick + 900;
    const resumed = resumeMoba(config, structuredClone(busy!), { untilTick: later, noFrames: true });
    expect(resumed.state).toEqual(createMobaCheckpoint(config, later).state);
  }, 120_000);
});
