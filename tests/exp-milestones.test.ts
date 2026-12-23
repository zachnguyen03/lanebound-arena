/**
 * exp milestones (sim/milestones.ts) and the personal card effects (sim/cards.ts); not build-spec acceptance.
 */
import { describe, expect, it } from "vitest";
import { simulate } from "../sim/index.js";
import { evenOvrConfig } from "../sim/match_config.js";
import { SANDBOX_KIT_PATCH } from "../sim/balance.js";
import { SANDBOX_CONSTANTS, TEAMFIGHT_R3 } from "../sim/cadence.js";
import { bountyMult, createMilestoneRuntime, momentumMult, tickMilestones } from "../sim/milestones.js";
import { CHAMPIONS } from "../data/champions/defs.js";
import type { MatchConfig, MatchState, SimEvent } from "../sim/types.js";

const arena = (seed: number): MatchConfig => ({
  ...evenOvrConfig(seed), objectives: { mode: "points" }, teamfight: { ...TEAMFIGHT_R3 }, attr_scaling: true,
  constants: { ...SANDBOX_CONSTANTS }, kit_patch: SANDBOX_KIT_PATCH,
});
// Anchor is exercised in the controlled tick fixture below: side-duty AI now
// releases captured points when quiet, so seeded matches no longer camp an
// owned point for 20 s straight.
const TYPES = ["spree", "shutdown", "sweep", "momentum", "reset"];
const SEEDS = [11, 12, 13, 14, 15, 16];

describe("exp milestones", () => {
  it("is off by default: no milestone events, digest unchanged by an explicit undefined", () => {
    const r = simulate(arena(11));
    expect(r.events.some((e) => TYPES.includes(e.type))).toBe(false);
    expect(simulate({ ...arena(11), milestones: undefined }).digest).toBe(r.digest);
  });

  it("momentumMult: per-class values, uncapped, others neutral", () => {
    expect(momentumMult("Fighter", 5)).toMatchObject({ dmg: 1.2, ms: 1, skill: 1, cd: 1 });
    expect(momentumMult("Fighter", 10).taken).toBeCloseTo(0.96 ** 10, 10);
    expect(momentumMult("Assassin", 30)).toMatchObject({ dmg: 2.2, ms: 2.2, taken: 1 });
    expect(momentumMult("Mage", 4)).toMatchObject({ dmg: 1, skill: 1.12, cd: 1.12 });
    for (const cls of ["Marksman", "Tank", "Enchanter"]) expect(momentumMult(cls, 9)).toEqual({ dmg: 1, taken: 1, skill: 1, ms: 1, cd: 1 });
  });

  it("momentum: stacks only for Fighter/Assassin/Mage, never for a dead unit, cleared by death", () => {
    let total = 0;
    for (const seed of SEEDS) {
      const r = simulate({ ...arena(seed), milestones: true }), n: Record<string, number> = {}, dead = new Set<string>();
      for (const e of r.events) {
        if (e.type === "death") { n[e.unit_id as string] = 0; dead.add(e.unit_id as string); }
        if (e.type === "respawn") dead.delete(e.unit_id as string);
        if (e.type === "momentum") {
          const id = e.unit_id as string, champ = r.state.units.find((u) => u.id === id)!.champ;
          expect(["Fighter", "Assassin", "Mage"]).toContain(CHAMPIONS[champ]!.class);
          expect(dead.has(id)).toBe(false);
          n[id] = (n[id] ?? 0) + 1; total++;
          expect(e.n).toBe(n[id]);
        }
      }
    }
    expect(total).toBeGreaterThan(0);
  });

  it("bountyMult: +40% per level above, capped at +120%, none when not above", () => {
    expect([-2, 0, 1, 2, 3, 5].map((g) => bountyMult(g))).toEqual([1, 1, 1.4, 1.8, 2.2, 2.2]);
  });

  it("assassin reset: only living Assassins on a takedown; bounty XP only with milestones", () => {
    let resets = 0;
    for (const seed of SEEDS) {
      const r = simulate({ ...arena(seed), milestones: true });
      for (const e of r.events.filter((x) => x.type === "reset")) {
        resets++;
        const u = r.state.units.find((x) => x.id === e.unit_id)!;
        expect(CHAMPIONS[u.champ]!.class).toBe("Assassin");
        const d = r.events.find((x) => x.type === "death" && x.t === e.t && (x.killer_id === e.unit_id || (x.assists as string[]).includes(e.unit_id as string)));
        expect(d).toBeTruthy();
      }
      const off = simulate(arena(seed)).events.filter((x) => x.type === "xp_gain" && x.source === "kill");
      for (const x of off) expect(x.amount).toBe(45); // KILL_XP, no bounty with milestones off
    }
    expect(resets).toBeGreaterThan(0);
  });

  it("tickMilestones: no stacks/reset without a living opposing killer; u.milestone values pinned", () => {
    const byClass = (c: string) => Object.keys(CHAMPIONS).find((k) => CHAMPIONS[k]!.class === c)!;
    const mk = (id: string, team: string, cls: string, x = 0) => ({ id, team, champ: byClass(cls), alive: true, x, y: 0, status: { effects: [] }, cd_q: 5, cd_w: 5, cd_r: 8 });
    const units: Array<ReturnType<typeof mk> & { milestone?: Record<string, number> }> = [mk("blue:a", "blue", "Assassin"), mk("blue:f", "blue", "Fighter", 100), mk("blue:m", "blue", "Marksman", 200), mk("blue:t", "blue", "Tank", 300), mk("blue:e", "blue", "Enchanter", 400), mk("red:v", "red", "Fighter", 500), mk("red:w", "red", "Assassin", 600)];
    const st = { t: 30, units, objectives: [{ id: "p", owner: "blue", x: 100, y: 0, r: 5 }], config: { milestones: true } } as unknown as MatchState;
    const rt = createMilestoneRuntime(st), evs: SimEvent[] = [], out: SimEvent[] = [];
    const emit = (type: string, p: Record<string, unknown>) => out.push({ type, t: st.t, ...p } as SimEvent);
    const death = (killer: string | null, assists: string[]) => evs.push({ type: "death", t: st.t, unit_id: "red:v", killer_id: killer, assists } as unknown as SimEvent);
    units[6]!.alive = false;
    death("red:w", []); death("red:v", []); // dead / same-team-as-victim killer -> nothing
    tickMilestones(st, rt, evs, emit);
    expect(out.filter((e) => e.type === "momentum" || e.type === "reset")).toEqual([]);
    expect(units[0]!.cd_q).toBe(5);
    death("blue:a", ["blue:f"]); // credited takedown
    tickMilestones(st, rt, evs, emit);
    expect(out.filter((e) => e.type === "reset").map((e) => e.unit_id)).toEqual(["blue:a"]);
    expect(units[0]).toMatchObject({ cd_q: 2.5, cd_w: 2.5, cd_r: 8 });
    expect(units[1]).toMatchObject({ cd_q: 5, cd_r: 8 });
    // Fighter with 1 stack, anchored on a point (anchor_s straight): taken = 0.96 * (1 - anchor_taken)
    rt.anchor["blue:f"]!.since = 0; st.t = 60;
    tickMilestones(st, rt, evs, emit);
    expect(units[1]!.milestone!.taken).toBeCloseTo(0.96 * 0.9, 12);
    expect(out.some((e) => e.type === "anchor_start" && e.unit_id === "blue:f")).toBe(true);
    units[1]!.x = 0; // leave the owned point -> anchor ends
    tickMilestones(st, rt, evs, emit);
    expect(out.some((e) => e.type === "anchor_end" && e.unit_id === "blue:f")).toBe(true);
    // Marksman/Tank/Enchanter at streak >= 3: fire dmg only, no momentum
    for (const id of ["blue:m", "blue:t", "blue:e"]) rt.streak[id] = 3;
    tickMilestones(st, rt, evs, emit);
    for (const i of [2, 3, 4]) expect(units[i]!.milestone).toEqual({ dmg: 1.05, taken: 1, skill: 1, ms: 1, cd: 1 });
    // A killer who died later in the tick gets nothing, but a living Assassin assister still resets (and none once Q/W are ready).
    units[4]!.alive = false;
    out.length = 0;
    death("blue:e", ["blue:a"]);
    tickMilestones(st, rt, evs, emit);
    expect(out.filter((e) => e.type === "reset").map((e) => e.unit_id)).toEqual(["blue:a"]);
    expect(units[0]).toMatchObject({ cd_q: 1.25, cd_w: 1.25 });
    units[0]!.cd_q = units[0]!.cd_w = 0;
    out.length = 0;
    death("blue:e", ["blue:a"]);
    tickMilestones(st, rt, evs, emit);
    expect(out.filter((e) => e.type === "reset")).toEqual([]);
  });

  it("on: every milestone fires in seeded games; shutdowns and sweeps add to the score", () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const r = simulate({ ...arena(seed), milestones: true }), evs = r.events;
      for (const e of evs) if (TYPES.includes(e.type)) seen.add(e.type);
      // Every point is accounted for: takedowns, majority ticks, claims, shutdown bounties and sweeps.
      const score: Record<string, number> = { blue: 0, red: 0 };
      const team = (e: SimEvent) => (e.type === "shutdown" ? String(e.killer_id).split(":")[0]! : String(e.team));
      for (const e of evs) {
        if (!["takedown_score", "zone_tick", "claim_award", "shutdown", "sweep"].includes(e.type)) continue;
        score[team(e)] = (score[team(e)] ?? 0) + 1;
        expect(e.score_after).toBe(score[team(e)]);
      }
      expect([r.state.score_blue, r.state.score_red]).toEqual([score.blue, score.red]);
      for (const e of evs.filter((x) => x.type === "shutdown")) expect(Number(e.streak)).toBeGreaterThanOrEqual(3);
    }
    expect([...seen].sort()).toEqual([...TYPES].sort());
  });

  it("execute card: hits under the threshold kill and the death credits the holder", () => {
    // An ally who hits the executed target in the same tick may take the kill, so those executes are not checked.
    const cfg: MatchConfig = { ...arena(1), cards: { blue: [{ id: "x", owner: "adc", trigger: { on: "time", t: 1 }, effects: [{ stat: "execute", v: 0.5, target: "owner" }] }], red: [] } };
    const evs = simulate(cfg).events, ex = evs.filter((e) => e.type === "execute");
    expect(ex.length).toBeGreaterThan(0);
    const allyHit = (e: SimEvent) =>
      evs.some((h) => h.type === "hit" && h.tick === e.tick && h.target_id === e.target_id && h.source_id !== "blue:adc");
    expect(ex.some((e) => !allyHit(e))).toBe(true);
    for (const e of ex) {
      expect(e.source_id).toBe("blue:adc");
      if (allyHit(e)) continue;
      expect(evs.find((d) => d.type === "death" && d.unit_id === e.target_id && d.t >= e.t)?.killer_id).toBe("blue:adc");
    }
  });
});
