import { describe, expect, it } from "vitest";
import { DEFAULT_CAMERA_POLICY, stepCamera } from "../apps/moba-exhibition/src/cameraPolicy.js";
import { CAMERA_DESIGN_H, cameraRigViewAt, HUD_INSETS, toDesign, type CameraRig } from "../apps/moba-exhibition/src/cameraRig.js";
import { ITEM_GLYPHS } from "../apps/moba-exhibition/src/hud/items.js";
import {
  bannerAt,
  bossTimers,
  clockCue,
  CONTROLS_HIDE_MS,
  controlsVisible,
  feedWindow,
  laneLeads,
  teamBuffs,
  timelineMarks,
} from "../apps/moba-exhibition/src/hudModel.js";
import { ITEMS, type MobaCampFrame, type MobaChampionFrame, type MobaEvent, type MobaFrame } from "../sim/moba/index.js";

let seq = 0;
const event = (t: number, type: string, more: Record<string, unknown> = {}) => ({ seq: ++seq, t, type, ...more }) as unknown as MobaEvent;
const kill = (t: number, killer = "a") => event(t, "champion_killed", { killer_id: killer, killer_kind: "champion", killer_team: "blue" });
const tower = (t: number, kind = "tower") => event(t, "structure_destroyed", { structure_kind: kind, owner: "blue", killer_team: "red", lane: "top" });
const name = () => "Mott";

describe("broadcast overlay model", () => {
  it("has a glyph for every item", () => {
    expect(Object.keys(ITEM_GLYPHS).sort()).toEqual(Object.keys(ITEMS).sort());
  });

  it("compares gold earned role by role", () => {
    const c = (team: string, slot: string, goldEarned: number) => ({ team, slot, goldEarned }) as MobaChampionFrame;
    const leads = laneLeads([c("blue", "top", 900), c("red", "top", 600.4), c("red", "support", 250), c("blue", "support", 100)]);
    expect(leads).toEqual([300, 0, 0, 0, -150]);
  });

  it("feeds the last three kills, towers and bosses for 8 s of match time", () => {
    const events = [kill(1), tower(2), event(3, "camp_killed"), tower(4, "nexus"), event(5, "objective_killed"), kill(6), kill(20)];
    expect(feedWindow(events, 6).map((e) => e.t)).toEqual([2, 5, 6]);
    expect(feedWindow(events, 12.9).map((e) => e.t)).toEqual([5, 6]);
    expect(feedWindow(events, 14)).toEqual([]);
  });

  it("shows one banner, the more important one first", () => {
    const events = [tower(10), tower(11, "inhibitor"), event(11.5, "nexus_exposed", { team: "blue" }), tower(12)];
    expect(bannerAt(events, 10.5, 3, name)?.title).toBe("Red destroys a tower");
    expect(bannerAt(events, 11.2, 3, name)?.title).toBe("Red destroys an inhibitor");
    expect(bannerAt(events, 12.5, 3, name)).toMatchObject({ title: "Blue's nexus is exposed", team: "red" });
    // Once it has had its time, the latest of what is left.
    expect(bannerAt(events, 14.6, 3, name)?.seq).toBe(events[3]!.seq);
    expect(bannerAt(events, 30, 3, name)).toBeNull();
    expect(bannerAt([...events, event(12, "match_end", { winner: "red" })], 12.5, 3, name)?.title).toBe("Red wins");
  });

  it("calls a second kill by the same champion within 10 s a multikill, and a single kill nothing", () => {
    const events = [kill(1), kill(5, "b"), kill(9), kill(12), kill(40)];
    expect(bannerAt(events, 5, 3, name)).toBeNull();
    expect(bannerAt(events, 9, 3, name)).toMatchObject({ title: "Double kill", detail: "Mott, Blue" });
    // The first kill has left the 10 s.
    expect(bannerAt(events, 12, 2, name)?.title).toBe("Double kill");
    expect(bannerAt(events, 40, 3, name)).toBeNull();
  });

  it("marks the timeline only up to the furthest point watched", () => {
    const events = [kill(10), tower(20), tower(30, "inhibitor"), kill(40)];
    expect(timelineMarks(events, 0)).toEqual([]);
    expect(timelineMarks(events, 35).map((m) => [m.t, m.kind, m.team])).toEqual([[10, "kill", "blue"], [20, "tower", "red"]]);
  });

  it("times the two bosses", () => {
    const camp = (archetype: string, alive: boolean, respawnIn: number) => ({ archetype, alive, respawnIn }) as MobaCampFrame;
    expect(bossTimers([camp("wolf", false, 3), camp("leviathan", false, 55), camp("serpent", true, 0)])).toEqual([
      { archetype: "serpent", alive: true, respawnIn: 0 },
      { archetype: "leviathan", alive: false, respawnIn: 55 },
    ]);
  });

  it("counts down the pressure clock and the hard cap in the last 60 s before each", () => {
    const events = [event(0, "match_start", { pressure_at: 600, hard_cap: 840 })];
    expect(clockCue(events, 539)).toBeNull();
    expect(clockCue(events, 540)).toEqual({ label: "Pressure clock", in: 60 });
    expect(clockCue(events, 600)).toBeNull();
    expect(clockCue(events, 800)).toEqual({ label: "Hard cap", in: 40 });
  });

  it("lists a timed team buff once for its team", () => {
    const buff = (kind: string) => ({ kind, name: kind, expiresIn: 50 });
    const c = (team: string, ...kinds: string[]) => ({ team, buffs: kinds.map(buff) }) as unknown as MobaChampionFrame;
    const found = teamBuffs([c("blue", "tide_serpent", "ember_fervor"), c("blue", "tide_serpent"), c("red", "abyssal_command")]);
    expect(found.map((b) => [b.team, b.kind, b.expiresIn])).toEqual([["blue", "tide_serpent", 50], ["red", "abyssal_command", 50]]);
  });

  it("lets the table's hold keep the controls up, never keep them down", () => {
    const idle = { playing: true, idleMs: CONTROLS_HIDE_MS, hover: false, focus: false, panelOpen: false };
    expect(controlsVisible({ ...idle, held: true })).toBe(true);
    expect(controlsVisible({ ...idle, held: false })).toBe(false);
    // The pointer came over the table while they were hidden: a move, a pause or the end still raise them.
    expect(controlsVisible({ ...idle, held: false, idleMs: 0 })).toBe(true);
    expect(controlsVisible({ ...idle, held: false, playing: false })).toBe(true);
  });

  it("hides the controls only while playing with nothing to keep them", () => {
    const idle = { playing: true, idleMs: CONTROLS_HIDE_MS, hover: false, focus: false, panelOpen: false };
    expect(controlsVisible(idle)).toBe(false);
    for (const keep of [{ playing: false }, { idleMs: CONTROLS_HIDE_MS - 1 }, { hover: true }, { focus: true }, { panelOpen: true }]) {
      expect(controlsVisible({ ...idle, ...keep }), JSON.stringify(keep)).toBe(true);
    }
  });
});

describe("camera insets", () => {
  const champ = (x: number, y: number) =>
    ({ id: "c", team: "blue", champ: "helvar", x, y, hp: 1000, maxHp: 1000, alive: true, job: "group", recall: false }) as MobaChampionFrame;
  const at = (x: number, y: number) =>
    ({ tick: 0, t: 0, champions: [champ(x, y)], minions: [], structures: [], camps: [] }) as unknown as MobaFrame;
  const insets = { top: 0.06, bottom: 0.2, side: 0.06 };

  it("puts the framed point in the middle of what the panels leave free", () => {
    const state = stepCamera(null, { frame: at(30, 30), events: [] }, { insets });
    const visible = 64 / state.zoom;
    // From the top of the view, the champion is as far down as the middle of the free area.
    expect((30 - (state.y - visible / 2)) / visible).toBeCloseTo((insets.top + 1 - insets.bottom) / 2, 9);
    expect(state.x).toBeCloseTo(30, 9);
  });

  it("stays on the map at its edges", () => {
    const state = stepCamera(null, { frame: at(1, 63), events: [] }, { insets });
    expect(state.y + 32 / state.zoom).toBeCloseTo(64, 9);
    expect(DEFAULT_CAMERA_POLICY.insets).toEqual({ top: 0, bottom: 0, side: 0 });
  });

  it("moves back up when the table is hidden, but not off the bottom of the map", () => {
    const rig = (y: number) => ({ frames: [at(30, y)], states: [{ x: 30, y, zoom: 4 }], cues: [], duration: 0 }) as unknown as CameraRig;
    const half = CAMERA_DESIGN_H / 4 / 2;
    expect(cameraRigViewAt(rig(30), 0).y).toBeCloseTo(toDesign(0, 30).y, 9);
    expect(cameraRigViewAt(rig(30), 0, false).y).toBeCloseTo(toDesign(0, 30).y - (HUD_INSETS.table / HUD_INSETS.height) * half, 9);
    expect(cameraRigViewAt(rig(56), 0, false).y).toBeCloseTo(toDesign(0, 56).y, 9);
  });

  it("has no jump near the bottom of the map when the table is hidden", () => {
    const rig = (y: number) => ({ frames: [at(30, y)], states: [{ x: 30, y, zoom: 4 }], cues: [], duration: 0 }) as unknown as CameraRig;
    // World y from well above the edge clamp (56) through it, in small steps.
    const ys = Array.from({ length: 801 }, (_, i) => cameraRigViewAt(rig(48 + i / 100), 0, false).y);
    const steps = ys.slice(1).map((y, i) => y - ys[i]!);
    expect(Math.max(...steps.map(Math.abs))).toBeLessThanOrEqual(2 * (toDesign(0, 0.01).y) + 1e-9);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-9);
  });
});
