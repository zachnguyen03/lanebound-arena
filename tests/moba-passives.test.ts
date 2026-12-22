import { describe, expect, it } from "vitest";
import { KITS } from "../data/champions/kits.js";
import {
  createInitialState,
  defaultMobaConfig,
  type MobaActor,
  type MobaCamp,
  type MobaMinion,
  type MobaState,
  type MobaStructure,
  type MobaTeam,
} from "../sim/moba/index.js";
import {
  asMult,
  atkMult,
  breakShields,
  healMult,
  incomingMult,
  msMult,
  onAttackHit,
  onCast,
  onDamaged,
  onSkillHit,
  onTakedown,
  outgoingMult,
  passiveResist,
  tickPassives,
  type PassiveChampion,
  type PassiveFx,
} from "../sim/moba/passives.js";

const template = createInitialState(defaultMobaConfig(7));
const P = (champ: string) => KITS[champ]!.passive;

/** A champion at level 1 with round numbers. Team "blue" is the holder's side, "red" the enemy. */
function mk(champ: string, team: MobaTeam = "blue", x = 10, y = 10): PassiveChampion {
  const c = structuredClone(template.champions[0]!);
  Object.assign(c, { champ, team, id: `${team}:${champ}`, x, y, level: 1, hp: 1000, maxHp: 1000, alive: true, statuses: [] });
  Object.assign(c.stats, { atk: 100, pow: 50, pres: 30, mres: 40 });
  c.cds = { Q: 0, W: 0, R: 0 };
  return { ...c, passive: {} };
}
/** An enemy with no passive. */
const foe = (x = 12, y = 10, champ = "torun"): PassiveChampion => mk(champ, "red", x, y);

function world(...champions: PassiveChampion[]): MobaState {
  return { ...structuredClone(template), champions, t: 10, tick: 100 };
}

function record(): { fx: PassiveFx; log: unknown[][] } {
  const log: unknown[][] = [];
  return {
    log,
    fx: {
      heal: (c, amount) => log.push(["heal", c.id, amount]),
      shield: (c, amount, s) => log.push(["shield", c.id, amount, s]),
      damage: (source, target, raw, school) => log.push(["damage", source, target, raw, school]),
    },
  };
}
const none = record().fx;

const minion = (team: MobaTeam, x = 12, y = 10): MobaMinion => ({
  kind: "minion", id: `${team}:m1`, team, lane: "mid", minionKind: "melee", wave: 1, s: 0.5, off: 0,
  x, y, hp: 500, maxHp: 500, atk: 10, range: 1.5, speed: 3, attackCd: 0, targetId: null,
  alive: true, goldValue: 1, xpValue: 1,
});
const tower = (team: MobaTeam, x = 12, y = 10): MobaStructure => ({
  ...structuredClone(template.structures.find((s) => s.team === team && s.structureKind === "tower")!), x, y,
});
const camp = (x = 12, y = 10) => ({ kind: "camp", id: "camp:a", team: "neutral", alive: true, x, y, hp: 500, maxHp: 500 }) as unknown as MobaCamp;

const rows: Record<string, () => void> = {
  huntress: () => {
    const h = mk("huntress");
    const s = world(h);
    expect(atkMult(h)).toBe(1);
    h.passive.break_until = s.t + 1; // Trophies ignores Break
    expect(onTakedown(s, h)).toBe(true);
    expect(atkMult(h)).toBeCloseTo(1 + P("huntress").trophy_atk!);
    for (let i = 0; i < 20; i++) onTakedown(s, h);
    expect(onTakedown(s, h)).toBe(false);
    expect(atkMult(h)).toBeCloseTo(1 + 8 * 0.025);
    h.alive = false;
    tickPassives(s);
    expect(atkMult(h)).toBeCloseTo(1 + 8 * 0.025);
  },
  maelis: () => {
    const m = mk("maelis");
    const s = world(m, foe());
    m.cds.Q = s.t + 5;
    m.passive.break_until = s.t + 1; // Prism Charge ignores Break
    onAttackHit(s, m, minion("red"), none);
    expect(m.cds.Q).toBeCloseTo(s.t + 5 - P("maelis").prism_q_cd_s!);
    m.cds.Q = s.t + 0.1;
    onAttackHit(s, m, tower("red"), none);
    expect(m.cds.Q).toBe(s.t);
  },
  isra: () => {
    const i = mk("isra");
    const far = P("isra").far_tiles!;
    const v = foe(10 + far);
    const s = world(i, v);
    expect(outgoingMult(s, i, v, false)).toBeCloseTo(1 + P("isra").far_bonus!);
    expect(outgoingMult(s, i, minion("red", 10 + far), true)).toBeCloseTo(1 + P("isra").far_bonus!);
    expect(outgoingMult(s, i, camp(10 + far), false)).toBe(1);
    v.x = 10 + far - 0.01;
    expect(outgoingMult(s, i, v, false)).toBe(1);
  },
  sedge: () => {
    const a = mk("sedge");
    const v = foe();
    const s = world(a, v);
    onSkillHit(s, a, v, "Q", 10, none);
    const wilt = P("sedge").skill_anti_heal!;
    expect(healMult(s, v)).toBeCloseTo(1 - wilt.pct);
    s.t += wilt.duration_s;
    expect(healMult(s, v)).toBe(1);
  },
  tolle: () => {
    const a = mk("tolle");
    const v = foe();
    const s = world(a, v);
    const { fx, log } = record();
    const p = P("tolle");
    const one = (p.wellfed_base! + p.wellfed_pct! * a.maxHp) * p.combat_heal_multiplier!;
    onSkillHit(s, a, v, "Q", 10, fx); // Bucket Slam: a Lock
    onSkillHit(s, a, v, "W", 0, fx); // Draw Down: a Lock with no damage
    expect(log).toEqual([["heal", a.id, one], ["heal", a.id, one]]);
    onSkillHit(s, a, minion("red"), "Q", 10, fx);
    const cc = KITS.tolle!.Q.cc![0]!;
    cc.category = "Handicap";
    try {
      onSkillHit(s, a, v, "Q", 10, fx);
    } finally {
      cc.category = "Lock";
    }
    expect(log).toHaveLength(2);
  },
  helvar: () => {
    const a = mk("helvar");
    const v = foe();
    const s = world(a, v);
    onSkillHit(s, a, v, "Q", 10, none);
    const shred = P("helvar").skill_shred!;
    expect(passiveResist(s, v, "magic")).toBeCloseTo(40 * (1 - shred.pct));
    expect(passiveResist(s, v, "physical")).toBe(30);
    s.t += shred.duration_s;
    expect(passiveResist(s, v, "magic")).toBe(40);
  },
  kerrig: () => {
    const a = mk("kerrig");
    const v = foe(12, 10, "hobb");
    const s = world(a, v);
    onSkillHit(s, a, v, "W", 10, none); // only Q and R sever
    expect(incomingMult(s, v, a, true)).toBeCloseTo(1 - P("hobb").straw_dr!);
    onSkillHit(s, a, v, "Q", 10, none);
    expect(incomingMult(s, v, a, true)).toBe(1);
    s.t += P("kerrig").skill_break!.duration_s;
    expect(incomingMult(s, v, a, true)).toBeCloseTo(1 - P("hobb").straw_dr!);
  },
  mirren: () => {
    const a = mk("mirren");
    const mate = mk("torun");
    const v = foe();
    const s = world(a, mate, v);
    onSkillHit(s, a, v, "Q", 10, none); // Glaze Spit has no hex
    expect(outgoingMult(s, mate, v, true)).toBe(1);
    onSkillHit(s, a, v, "W", 0, none);
    const amp = 1 + P("mirren").kiln_amp!;
    for (const source of [a, mate, minion("blue")]) expect(outgoingMult(s, source, v, true)).toBeCloseTo(amp);
    expect(outgoingMult(s, tower("blue"), v, false)).toBe(1);
    a.passive.break_until = s.t + 1;
    expect(outgoingMult(s, mate, v, true)).toBe(1);
    v.passive = {};
    onSkillHit(s, a, v, "W", 0, none); // the hex still marks; it counts once Break ends
    delete a.passive.break_until;
    expect(outgoingMult(s, mate, v, true)).toBeCloseTo(amp);
    s.t += KITS.mirren!.W.cc![0]!.duration_s;
    expect(outgoingMult(s, mate, v, true)).toBe(1);
  },
  rhedan: () => {
    const a = mk("rhedan");
    const v = foe();
    const s = world(a, v);
    expect(breakShields(s, a, v)).toBe(1);
    v.statuses = [{ kind: "shield", until: s.t, value: 200 }];
    expect(breakShields(s, a, v)).toBe(1);
    expect(v.statuses[0]!.value).toBe(200);
    v.statuses = [{ kind: "shield", until: s.t + 2, value: 200 }];
    const b = P("rhedan").skill_shield_break!;
    expect(breakShields(s, a, v)).toBeCloseTo(1 + b.bonus_dmg!);
    expect(v.statuses[0]!.value).toBeCloseTo(200 * (1 - b.frac));
  },
  brannoch: () => {
    const a = mk("brannoch");
    const s = world(a);
    const p = P("brannoch");
    a.hp = p.bedrock_hp! * a.maxHp;
    expect(passiveResist(s, a, "physical")).toBe(30);
    a.hp -= 1;
    expect(passiveResist(s, a, "physical")).toBe(30 + p.bedrock_res!);
    expect(passiveResist(s, a, "magic")).toBe(40 + p.bedrock_res!);
  },
  ysol: () => {
    const a = mk("ysol");
    const mate = mk("torun");
    const v = foe();
    const s = world(a, mate, v);
    onCast(s, a, "W", a, [mate]); // Karmic Debt heals nobody
    expect(incomingMult(s, mate, v, false)).toBe(1);
    onCast(s, a, "Q", a, [mate]);
    expect(incomingMult(s, mate, v, false)).toBeCloseTo(1 - P("ysol").inner_peace_dr!);
    s.t += P("ysol").inner_peace_dur_s!;
    expect(incomingMult(s, mate, v, false)).toBe(1);
  },
  saelo: () => {
    const a = mk("saelo");
    const v = foe();
    const s = world(a, v);
    const p = P("saelo");
    const { fx, log } = record();
    a.hp = p.rewind_hp! * a.maxHp;
    onDamaged(s, a, v, fx);
    a.hp = 0; // a killing blow gets no shield
    onDamaged(s, a, v, fx);
    expect(log).toEqual([]);
    a.hp = p.rewind_hp! * a.maxHp - 1;
    a.lastDamagedTick = s.t;
    onDamaged(s, a, v, fx);
    onDamaged(s, a, v, fx);
    expect(log).toEqual([["shield", a.id, p.rewind_shield! * a.maxHp, p.rewind_dur_s!]]);
    s.t += 7.9; // "out of any declared fight for 8.0 s"
    tickPassives(s);
    onDamaged(s, a, v, fx);
    expect(log).toHaveLength(1);
    s.t += 0.2;
    tickPassives(s);
    onDamaged(s, a, v, fx);
    expect(log).toHaveLength(2);
  },
  vashti: () => {
    const a = mk("vashti");
    const v = foe();
    const s = world(a, v);
    const p = P("vashti");
    const { fx, log } = record();
    onSkillHit(s, a, v, "Q", 100, fx);
    expect(log.at(-1)).toEqual(["heal", a.id, 100 * p.undertow! * p.combat_heal_multiplier!]);
    expect(incomingMult(s, a, v, false)).toBe(1);
    onCast(s, a, "Q", a, []);
    onSkillHit(s, a, minion("red"), "Q", 100, fx);
    expect(log.at(-1)).toEqual(["heal", a.id, 100 * p.undertow_tide! * p.combat_heal_multiplier!]);
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.undertow_tide_dr!);
    a.x += KITS.vashti!.Q.tide_pool!.radius + 0.1;
    expect(incomingMult(s, a, v, false)).toBe(1);
    a.x = 10;
    s.t += KITS.vashti!.Q.tide_pool!.duration_s;
    expect(incomingMult(s, a, v, false)).toBe(1);

    const kit = KITS.vashti!;
    const tides = [
      { skill: "W", radius: kit.W.wave_wake!.width / 2, lasts: kit.W.wave_wake!.duration_s },
      { skill: "R", radius: kit.R.tidal_wave!.width / 2, lasts: kit.R.tidal_wave!.corridor_duration_s },
    ] as const;
    for (const { skill, radius, lasts } of tides) {
      const start = s.t;
      a.x = 10;
      onCast(s, a, skill, v, []);
      a.x = 10 + radius;
      expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.undertow_tide_dr!);
      a.x = 10 + radius + 0.1;
      expect(incomingMult(s, a, v, false)).toBe(1);
      a.x = 10;
      s.t = start + lasts - 0.05;
      expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.undertow_tide_dr!);
      s.t = start + lasts;
      expect(incomingMult(s, a, v, false)).toBe(1);
    }

    a.passive.break_until = s.t + 1;
    onCast(s, a, "Q", a, []); // the Tide is laid under Break, and counts once it ends
    expect(incomingMult(s, a, v, false)).toBe(1);
    delete a.passive.break_until;
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.undertow_tide_dr!);

    const healed = log.length;
    onSkillHit(s, a, mk("torun"), "Q", 100, fx);
    expect(log).toHaveLength(healed);
  },
  ivo: () => {
    const a = mk("ivo");
    const v = foe();
    const s = world(a, v);
    onCast(s, a, "Q", v, []);
    expect(incomingMult(s, a, v, false)).toBe(1);
    onCast(s, a, "R", v, []); // Turncoat swaps
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - P("ivo").twofaces_dr!);
    expect(incomingMult(s, a, null, true)).toBeCloseTo(1 - P("ivo").twofaces_dr!); // a camp hit
    expect(incomingMult(s, a, null, false)).toBe(1); // the fountain burn
    s.t += P("ivo").twofaces_dur_s!;
    expect(incomingMult(s, a, v, false)).toBe(1);
    a.passive.break_until = s.t + 1;
    onCast(s, a, "R", v, []); // Broken: no grant
    expect(incomingMult(s, a, v, false)).toBe(1);
    delete a.passive.break_until;
    onCast(s, a, "R", v, []);
    a.passive.break_until = s.t + 1; // a running buff stays
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - P("ivo").twofaces_dr!);
  },
  mott: () => {
    const a = mk("mott");
    const r = P("mott").isolation_r!;
    const v = foe(20, 10);
    const friend = foe(20 + r + 0.1, 10, "calder");
    const s = world(a, v, friend, mk("torun", "blue", 20, 10));
    expect(outgoingMult(s, a, v, false)).toBeCloseTo(1 + P("mott").isolation_amp!);
    expect(outgoingMult(s, a, minion("red"), false)).toBe(1);
    friend.x = 20 + r;
    expect(outgoingMult(s, a, v, false)).toBe(1);
    friend.alive = false;
    expect(outgoingMult(s, a, v, false)).toBeCloseTo(1 + P("mott").isolation_amp!);
  },
  pell: () => {
    const a = mk("pell");
    const v = foe();
    const s = world(a, v);
    const p = P("pell");
    for (let i = 1; i <= p.rhythm_max! + 2; i++) {
      onAttackHit(s, a, v, none);
      expect(asMult(s, a)).toBeCloseTo(1 + Math.min(i, p.rhythm_max!) * p.rhythm_as!);
      s.t += 1;
    }
    onAttackHit(s, a, minion("red"), none);
    expect(asMult(s, a)).toBeCloseTo(1 + p.rhythm_as!);
    s.t += p.rhythm_reset_s!;
    expect(asMult(s, a)).toBeCloseTo(1 + p.rhythm_as!);
    s.t += 0.1;
    expect(asMult(s, a)).toBe(1);
  },
  hobb: () => {
    const a = mk("hobb");
    const v = foe();
    const s = world(a, v);
    for (const source of [v, minion("red"), null]) expect(incomingMult(s, a, source, true)).toBeCloseTo(1 - P("hobb").straw_dr!);
    expect(incomingMult(s, a, v, false)).toBe(1);
    expect(incomingMult(s, a, null, false)).toBe(1);
    expect(incomingMult(s, a, tower("red"), true)).toBe(1);
  },
  wenna: () => {
    const a = mk("wenna");
    const mate = mk("torun");
    const s = world(a, mate);
    onCast(s, a, "Q", a, [mate]);
    expect(passiveResist(s, mate, "physical")).toBe(30);
    for (const skill of ["W", "R"] as const) {
      mate.passive = {};
      onCast(s, a, skill, mate, [mate]);
      expect(passiveResist(s, mate, "physical")).toBe(30 + P("wenna").hedge_res!);
      expect(passiveResist(s, mate, "magic")).toBe(40 + P("wenna").hedge_res!);
    }
    s.t += P("wenna").hedge_dur_s!;
    expect(passiveResist(s, mate, "magic")).toBe(40);
  },
  ostra: () => {
    const p = P("ostra");
    const a = mk("ostra");
    const mate = mk("torun", "blue", 10 + p.breakwater_r!, 10);
    const v = foe(mate.x + p.breakwater_far! + 0.1, 10);
    const s = world(a, mate, v);
    expect(incomingMult(s, mate, v, false)).toBeCloseTo(1 - p.breakwater_dr!);
    expect(incomingMult(s, a, v, true)).toBeCloseTo(1 - p.breakwater_dr!);
    const enemy = foe(10, 11, "calder");
    s.champions.push(enemy);
    expect(incomingMult(s, enemy, minion("blue", 30), false)).toBe(1);
    expect(incomingMult(s, mate, null, true)).toBe(1);
    v.x = mate.x + p.breakwater_far!;
    expect(incomingMult(s, mate, v, false)).toBe(1);
    v.x = 40;
    mate.x += 0.1;
    expect(incomingMult(s, mate, v, false)).toBe(1);
    a.alive = false;
    mate.x -= 0.1;
    expect(incomingMult(s, mate, v, false)).toBe(1);
  },
  tarq: () => {
    const a = mk("tarq");
    const v = foe();
    const s = world(a, v);
    const p = P("tarq");
    const b = p.grapple_bonus!;
    const { fx, log } = record();
    onCast(s, a, "Q", v, []);
    onAttackHit(s, a, v, fx);
    expect(log).toEqual([]);
    onCast(s, a, "W", v, []);
    onAttackHit(s, a, tower("red"), fx); // a structure takes no bonus and keeps the charge
    for (let i = 0; i <= p.grapple_count!; i++) onAttackHit(s, a, v, fx);
    const raw = b.base + b.atk! * 100 + b.target_max_hp! * v.maxHp;
    expect(log).toHaveLength(p.grapple_count!);
    expect(log[0]).toEqual(["damage", a.id, v.id, raw, "physical"]);
    onCast(s, a, "R", v, []);
    s.t += p.grapple_dur_s!;
    onAttackHit(s, a, v, fx);
    expect(log).toHaveLength(p.grapple_count!);
    a.passive.break_until = s.t + 1;
    onCast(s, a, "W", v, []);
    onAttackHit(s, a, v, fx);
    expect(log).toHaveLength(p.grapple_count! + 1);
  },
  corvan: () => {
    const a = mk("corvan");
    const mate = mk("torun");
    const v = foe();
    const s = world(a, mate, v);
    onSkillHit(s, mate, v, "Q", 10, none); // only Corvan's own hits mark
    expect(outgoingMult(s, a, v, false)).toBe(1);
    onSkillHit(s, a, v, "Q", 10, none);
    expect(outgoingMult(s, a, v, false)).toBeCloseTo(1 + P("corvan").links_amp!);
    expect(outgoingMult(s, mate, v, false)).toBe(1);
    s.t += P("corvan").links_dur_s!;
    expect(outgoingMult(s, a, v, false)).toBe(1);
  },
  quill: () => {
    const a = mk("quill");
    const v = foe();
    const s = world(a, v);
    const p = P("quill");
    const { fx, log } = record();
    onCast(s, a, "Q", v, []);
    for (let i = 0; i <= p.fold_count!; i++) onAttackHit(s, a, v, fx);
    expect(log).toEqual([["damage", a.id, v.id, p.fold_bonus!.base + p.fold_bonus!.atk! * 100, "physical"]]);
    onCast(s, a, "W", v, []);
    s.t += p.fold_dur_s!;
    onAttackHit(s, a, v, fx);
    expect(log).toHaveLength(1);
    a.passive.break_until = s.t + 1;
    onCast(s, a, "Q", v, []);
    onAttackHit(s, a, v, fx);
    expect(log).toHaveLength(2);
  },
  yarrow: () => {
    const a = mk("yarrow");
    const v = foe();
    const s = world(a, v);
    v.statuses = (["stun", "slow", "silence"] as const).map((kind) => ({ kind, until: s.t + 1, value: 0.3 }));
    expect(outgoingMult(s, a, v, false)).toBe(1);
    v.statuses = [{ kind: "root", until: s.t + 1, value: 0 }];
    expect(outgoingMult(s, a, v, false)).toBeCloseTo(1 + P("yarrow").gleaning_amp!);
    s.t += 1;
    expect(outgoingMult(s, a, v, false)).toBe(1);
  },
  teodric: () => {
    const a = mk("teodric");
    const v = foe();
    const s = world(a, v);
    const p = P("teodric");
    for (let i = 1; i <= p.rust_max! + 1; i++) {
      onAttackHit(s, a, v, none);
      const stacks = Math.min(i, p.rust_max!);
      expect(asMult(s, v)).toBeCloseTo(1 - stacks * p.rust_as!);
      expect(passiveResist(s, v, "physical")).toBeCloseTo(30 * (1 - stacks * p.rust_pres!));
      expect(passiveResist(s, v, "magic")).toBe(40);
    }
    s.t += p.rust_dur_s!;
    expect(asMult(s, v)).toBe(1);
    expect(passiveResist(s, v, "physical")).toBe(30);
    onAttackHit(s, a, v, none);
    expect(asMult(s, v)).toBeCloseTo(1 - p.rust_as!);
  },
  tavi: () => {
    const p = P("tavi");
    const ring = KITS.tavi!.W;
    const a = mk("tavi");
    const v = foe(30, 10);
    const s = world(a, v);
    const aim = { x: 13, y: 10 };
    onCast(s, a, "W", aim, []);
    expect(incomingMult(s, a, v, false)).toBe(1); // still outside her ring
    a.x = 13;
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.salt_circle_dr!);
    s.t += ring.field_duration_s!;
    expect(incomingMult(s, a, v, false)).toBe(1);
    onCast(s, a, "R", aim, []);
    a.x = aim.x + p.salt_tether! + 0.1;
    tickPassives(s); // walking past the tether ends the field
    a.x = aim.x;
    expect(incomingMult(s, a, v, false)).toBe(1);
    a.passive.break_until = s.t + 1;
    onCast(s, a, "W", aim, []);
    expect(incomingMult(s, a, v, false)).toBe(1);
    delete a.passive.break_until;
    expect(incomingMult(s, a, v, false)).toBeCloseTo(1 - p.salt_circle_dr!);
  },
  ves: () => {
    const p = P("ves");
    const a = mk("ves");
    const mate = mk("torun", "blue", 10 + p.updraft_r!, 10);
    const v = foe(10, 10);
    const s = world(mate, v, a); // the holder need not come first
    expect(msMult(s, mate)).toBeCloseTo(1 + p.updraft_ms!);
    expect(msMult(s, a)).toBeCloseTo(1 + p.updraft_ms!);
    expect(msMult(s, v)).toBe(1);
    s.champions.push({ ...mk("ves"), id: "blue:ves2" });
    expect(msMult(s, mate)).toBeCloseTo(1 + p.updraft_ms!); // two do not stack
    mate.x += 0.1;
    expect(msMult(s, mate)).toBe(1);
    mate.x -= 0.1;
    for (const c of s.champions) if (c.champ === "ves") c.alive = false;
    expect(msMult(s, mate)).toBe(1);
  },
  fenwick: () => {
    const p = P("fenwick");
    const a = mk("fenwick");
    const mate = mk("torun", "blue", 10 + p.lantern_lit_r!, 10);
    const v = foe(20, 10);
    const s = world(a, mate, v);
    mate.x += 0.1;
    onDamaged(s, mate, v, none);
    expect(outgoingMult(s, a, v, true)).toBe(1);
    mate.x -= 0.1;
    onDamaged(s, mate, v, none);
    expect(outgoingMult(s, a, v, true)).toBeCloseTo(1 + p.lantern_lit_amp!);
    expect(outgoingMult(s, a, v, false)).toBe(1);
    expect(outgoingMult(s, mate, v, true)).toBe(1);
    s.t += p.lantern_lit_dur_s!;
    expect(outgoingMult(s, a, v, true)).toBe(1);
    const own = mk("calder");
    onDamaged(s, mate, own, none);
    expect(own.passive).toEqual({});
    const rival = foe(20, 10, "fenwick");
    onDamaged(s, mate, rival, none);
    expect(rival.passive).toEqual({});
    a.alive = false;
    onDamaged(s, mate, v, none);
    a.alive = true;
    expect(outgoingMult(s, a, v, true)).toBe(1);
  },
};

/** Dotted paths of every number in a passive, e.g. "skill_break.duration_s". */
const numbers = (def: object): string[] =>
  Object.entries(def).flatMap(([key, value]) => {
    if (typeof value === "number") return [key];
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    return numbers(value).map((inner) => `${key}.${inner}`);
  });

/** Numeric PassiveDef fields MOBA mode ignores on purpose, with the reason. */
const LEFT_OUT: Record<string, string> = {};

describe("moba champion passives", () => {
  it.each(Object.keys(rows))("%s", (champ) => rows[champ]!());

  it("has a row for every champion whose passive has a number", () => {
    const withNumbers = Object.keys(KITS).filter((champ) => numbers(P(champ)).length > 0);
    expect(withNumbers.filter((champ) => !rows[champ])).toEqual([]);
  });

  it("reads every numeric passive field, or says why not", () => {
    // Getters on the numbers in KITS; only reads made by passives.ts itself count, not the rows'.
    const unread = new Set<string>();
    const restore: Array<() => void> = [];
    const watch = (def: Record<string, unknown>, champ: string, prefix: string): void => {
      for (const [key, value] of Object.entries(def)) {
        const path = prefix + key;
        if (value && typeof value === "object" && !Array.isArray(value)) watch(value as Record<string, unknown>, champ, `${path}.`);
        if (typeof value !== "number" || LEFT_OUT[path]) continue;
        const name = `${champ}.${path}`;
        unread.add(name);
        const original = Object.getOwnPropertyDescriptor(def, key)!;
        restore.push(() => Object.defineProperty(def, key, original));
        Object.defineProperty(def, key, {
          configurable: true,
          enumerable: true,
          get: () => {
            if (new Error().stack!.split("\n")[2]!.includes("sim/moba/passives.ts")) unread.delete(name);
            return value;
          },
        });
      }
    };
    try {
      for (const champ of Object.keys(KITS)) watch(P(champ) as unknown as Record<string, unknown>, champ, "");
      for (const row of Object.values(rows)) {
        try {
          row();
        } catch {
          // The row's own test reports it; this one is only about reads.
        }
      }
    } finally {
      restore.forEach((undo) => undo());
    }
    expect([...unread]).toEqual([]);
  });

  it("waits for the unlock level", () => {
    const passive = P("hobb");
    const unlock = passive.unlock;
    passive.unlock = "L5";
    try {
      const a = mk("hobb");
      const s = world(a, foe());
      a.level = 4;
      expect(incomingMult(s, a, foe(), true)).toBe(1);
      a.level = 5;
      expect(incomingMult(s, a, foe(), true)).toBeCloseTo(1 - passive.straw_dr!);
    } finally {
      passive.unlock = unlock;
    }
    const trophies = P("huntress");
    trophies.unlock = "L5";
    try {
      const h = mk("huntress");
      h.level = 4;
      expect(onTakedown(world(h), h)).toBe(false);
    } finally {
      trophies.unlock = "L1";
    }
  });

  it("gives the same numbers whatever the champion order and team colours", () => {
    const play = (blue: MobaTeam, red: MobaTeam, reverse: boolean) => {
      const mine = ["mott", "mirren", "ostra", "ves", "fenwick"].map((c, i) => mk(c, blue, 10 + i * 0.3, 10));
      const theirs = ["brannoch", "pell", "teodric", "hobb", "wenna"].map((c, i) => mk(c, red, 17 + i * 0.3, 10));
      const all = [...mine, ...theirs];
      const s = world(...(reverse ? [...all].reverse() : all));
      const { fx } = record();
      onSkillHit(s, mine[1]!, theirs[0]!, "W", 10, fx);
      onAttackHit(s, theirs[2]!, mine[0]!, fx);
      onDamaged(s, mine[0]!, theirs[0]!, fx);
      tickPassives(s);
      return all.map((c) => {
        const other = (c.team === blue ? theirs : mine)[0]!;
        return [
          outgoingMult(s, c, other, true), outgoingMult(s, c, other, false),
          incomingMult(s, c, other, true), msMult(s, c), asMult(s, c),
          passiveResist(s, c, "physical"), healMult(s, c), c.passive,
        ];
      });
    };
    const base = play("blue", "red", false);
    expect(play("blue", "red", true)).toEqual(base);
    expect(play("red", "blue", false)).toEqual(base);
    expect(play("red", "blue", true)).toEqual(base);
  });

  it("copes with dead actors, minions, towers and camps", () => {
    for (const champ of Object.keys(KITS)) {
      const a = mk(champ);
      const v = foe();
      const s = world(a, v);
      const { fx, log } = record();
      const others: Array<MobaActor | MobaCamp> = [minion("red"), tower("red"), camp(), { ...v, alive: false }];
      for (const target of others) {
        onAttackHit(s, a, target, fx);
        onSkillHit(s, a, target, "Q", 0, fx);
        onDamaged(s, target, a, fx);
        expect(breakShields(s, a, target)).toBe(1);
        expect(incomingMult(s, target, a, true)).toBe(1);
        expect(passiveResist(s, target, "magic")).toBe(target.kind === "champion" ? 40 : 0);
        if (target.kind !== "minion") expect(outgoingMult(s, a, target, true)).toBe(1);
        else expect(outgoingMult(s, a, target, true)).toBeGreaterThanOrEqual(1);
      }
      expect(outgoingMult(s, null, v, true)).toBe(1);
      expect(incomingMult(s, a, null, false)).toBe(1);
      expect(log.filter((entry) => entry[0] === "damage")).toEqual([]);
      a.alive = false;
      onCast(s, a, "W", v, [v]);
      onAttackHit(s, a, minion("red"), fx);
      onSkillHit(s, a, minion("red"), "Q", 100, fx);
      expect(log).toEqual([]);
    }
  });

  it("forgets everything but trophies on death and stays plain JSON", () => {
    const h = mk("huntress");
    const v = foe(12, 10, "teodric");
    const s = world(h, v);
    onTakedown(s, h);
    onAttackHit(s, v, h, none);
    expect(JSON.parse(JSON.stringify(s.champions))).toEqual(s.champions);
    h.alive = false;
    tickPassives(s);
    expect((s.champions[0] as PassiveChampion).passive).toEqual({ trophies: 1 });
  });
});
