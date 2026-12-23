import { describe, expect, it, vi } from "vitest";
import { buildCameraRig, cameraRigViewAt } from "../apps/moba-exhibition/src/cameraRig.js";
import { createSimClient } from "../apps/moba-exhibition/src/sim/client.js";
import {
  packRun,
  rigMessages,
  runMessages,
  unpackRun,
  type PackedRun,
  type SimRequest,
  type SimResponse,
} from "../apps/moba-exhibition/src/sim/protocol.js";
import { buildReplayPaths, replayPaths } from "../apps/moba-exhibition/src/stage/sampling.js";
import {
  defaultMobaConfig,
  rerunWithCalls,
  runMoba,
  type CoachCall,
  type MobaConfig,
  type MobaFrame,
  type MobaResult,
  type MobaRun,
} from "../sim/moba/index.js";
import { sha256Hex } from "../sim/sha256.js";

// Digests are only compared within this process: AI behaviour is free to change between commits.
const EVERY_S = 30;
const run = (config: MobaConfig): MobaRun => runMoba(config, { checkpointEveryS: EVERY_S });
const withCalls = (...calls: CoachCall[]): MobaConfig => ({ ...defaultMobaConfig(), ai_trace: true, calls });
const call = (t: number, kind: CoachCall["kind"] = "group"): CoachCall => ({
  t,
  team: "blue",
  kind,
  ...(kind === "group" || kind === "retreat" ? {} : { lane: "top" }),
});

const memo = new Map<string, MobaRun>();
/** One full run per config, shared between cases. */
function full(config: MobaConfig): MobaRun {
  const key = JSON.stringify(config);
  let hit = memo.get(key);
  if (!hit) memo.set(key, (hit = run(config)));
  return hit;
}

function sampleTicks(length: number): number[] {
  return Array.from({ length: 50 }, (_, i) => Math.round((i * (length - 1)) / 49));
}

function expectSameRender(a: MobaFrame[], b: MobaFrame[]): void {
  expect(a.length).toBe(b.length);
  for (const i of sampleTicks(a.length)) expect(a[i]).toEqual(b[i]);
}

function expectSame(a: MobaResult, b: MobaResult): void {
  expect(a.digest).toBe(b.digest);
  expect(a.tickCount).toBe(b.tickCount);
  expect(a.events).toEqual(b.events);
  expect(a.frames).toEqual(b.frames);
  expect(a.aiTrace).toEqual(b.aiTrace);
  expect(a.state).toEqual(b.state);
  expectSameRender(a.renderFrames, b.renderFrames);
}

/** Rerun `from` -> `to` and compare with a full run of `to`. */
function check(from: MobaConfig, to: MobaConfig): MobaRun {
  const next = rerunWithCalls(full(from), to);
  expectSame(next, full(to));
  return next;
}

/** Ticks of the checkpoints the rerun took over from the previous run instead of simulating. */
const reused = (previous: MobaRun, next: MobaRun): number[] =>
  next.checkpoints.filter((c) => previous.checkpoints.includes(c)).map((c) => c.tick);

describe("rerunWithCalls equals a full run", () => {
  const none = withCalls();
  // Two minutes of match (checkpoints at 30, 60, 90 s) for cases that need no late game.
  const short = (config: MobaConfig): MobaConfig => ({ ...config, constants: { hardCap: 120 } });

  it("leaves runs without checkpointEveryS as they were", () => {
    const plain = runMoba(short(none));
    expect(Object.keys(plain)).not.toContain("checkpoints");
    expect(plain.digest).toBe(full(short(none)).digest);
    expect(full(short(none)).checkpoints.map((c) => c.tick)).toEqual([300, 600, 900]);
  });

  it.each([5, 65, 400])("a call added at %d s", (t) => {
    check(none, withCalls(call(t)));
  });

  it("resumes from the last checkpoint before the call: on it, one tick before and one after", () => {
    const base = short(none);
    const last = (t: number): number | undefined =>
      reused(full(base), check(base, short(withCalls(call(t))))).at(-1);
    expect(last(60)).toBe(300); // a call on the checkpoint time takes effect at that very tick
    expect(last(59.9)).toBe(300);
    expect(last(60.1)).toBe(600);
  });

  it("a call added while a champion waits to respawn", () => {
    const death = full(none).events.find((e) => e.type === "champion_killed" && e.tick > 300);
    expect(death).toBeDefined();
    check(none, withCalls(call((death!.tick + 5) / 10, "retreat")));
  });

  it("removing one of two calls, then all of them, in a chain", () => {
    const two = withCalls(call(65, "push"), call(200));
    const one = withCalls(call(65, "push"));
    const added = check(none, two);
    const removedOne = rerunWithCalls(added, one);
    expectSame(removedOne, full(one));
    expect(reused(added, removedOne).at(-1)).toBe(1800);
    const removedAll = rerunWithCalls(removedOne, none);
    expectSame(removedAll, full(none));
    expect(reused(removedOne, removedAll).at(-1)).toBe(600);
  });

  it("a call moved by less than 0.1 s across a tick", () => {
    check(short(withCalls(call(65.01))), short(withCalls(call(64.99))));
  });

  it("a call after the match has ended", () => {
    const late = withCalls(call(full(none).state.t + 60));
    const next = check(none, late);
    expect(reused(full(none), next)).toHaveLength(full(none).checkpoints.length);
  });

  it("a changed seed or lineup runs in full", () => {
    const base = short(none);
    const seed = { ...base, seed: base.seed + 1 };
    const lineup = { ...base, blue: { picks: [...base.blue.picks].reverse() } };
    for (const to of [seed, lineup]) expect(reused(full(base), check(base, to))).toEqual([]);
  });

  it("resumes from a checkpoint with casts and shots in flight", () => {
    const base = full(none);
    const busy = base.checkpoints.find((c) => c.state.pendingCasts.length > 0 && c.state.projectiles.length > 0);
    expect(busy).toBeDefined();
    const next = check(none, withCalls(call((busy!.tick + 1) / 10, "push")));
    expect(reused(base, next).at(-1)).toBe(busy!.tick);
  });

  it("forks a recorder that shares no list or index with the original", () => {
    const { recorder } = full(none);
    const fork = recorder.fork(600);
    const shared: string[] = [];
    const walk = (a: unknown, b: unknown, path: string): void => {
      // What a tick's entry of a per-tick list holds is never changed once pushed, so it may be shared.
      if (!a || typeof a !== "object" || /^\.(shots|wards)\.\d+$|\.cast\.\d+$/.test(path)) return;
      if (a === b) return void shared.push(path);
      for (const [key, value] of Object.entries(a)) walk(value, (b as Record<string, unknown>)[key], `${path}.${key}`);
    };
    walk(fork, recorder, "");
    for (const [key, value] of fork["minionById" as keyof typeof fork] as unknown as Map<string, object>) {
      if (value === (recorder["minionById" as keyof typeof recorder] as unknown as Map<string, object>).get(key)) shared.push(key);
    }
    expect(shared).toEqual([]);
  });

  it("does not mutate the previous run", () => {
    const previous = full(none);
    // Digests per field: a whole run compared at once runs the worker out of memory on a failure.
    const snapshot = () => {
      const { renderFrames, ...rest } = previous;
      const fields = { ...rest, sampled: sampleTicks(renderFrames.length).map((i) => renderFrames[i]) };
      const exact = (_key: string, v: unknown) => (v instanceof Map ? [...v] : v);
      return Object.fromEntries(Object.entries(fields).map(([key, v]) => [key, sha256Hex(JSON.stringify(v, exact) ?? "")]));
    };
    const before = snapshot();
    rerunWithCalls(previous, withCalls(call(65, "push")));
    expect(snapshot()).toEqual(before);
  });
});

describe("packRun / unpackRun", () => {
  it("survives a structured clone", () => {
    const original = full(withCalls());
    const copy = unpackRun(structuredClone(packRun(original)));
    expectSame(copy, original);
    // The camera computed with the run frames every tick the way one computed on the page would.
    const rig = buildCameraRig(original.renderFrames, original.events);
    expect(copy.cameraRig.frames).toBe(copy.renderFrames);
    expect(copy.cameraRig.cues).toEqual(rig.cues);
    for (const i of sampleTicks(original.renderFrames.length)) {
      const t = i / 10 + 0.05;
      expect(cameraRigViewAt(copy.cameraRig, t)).toEqual(cameraRigViewAt(rig, t));
    }
  });
});

class FakeWorker {
  onmessage: ((e: { data: SimResponse }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  sent: SimRequest[] = [];
  terminate = vi.fn();
  postMessage(message: SimRequest): void {
    this.sent.push(message);
  }
  reply(data: SimResponse): void {
    this.onmessage!({ data });
  }
}

describe("createSimClient", () => {
  const config = defaultMobaConfig();
  const packed = () => packRun(runMoba(config, { checkpointEveryS: EVERY_S, untilTick: 20 }));
  const setup = () => {
    const workers: FakeWorker[] = [];
    const client = createSimClient(() => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    });
    return { client, workers };
  };

  const messages = (id: number, run = packed()) => runMessages(id, run).map(([message]) => structuredClone(message));

  it("drops the pieces of a run superseded between two of them", async () => {
    const { client, workers } = setup();
    const first = client.run(config);
    first.catch(() => {});
    const old = messages(1);
    workers[0]!.reply(old[0]!);
    const second = client.run(config);
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const fresh = messages(2);
    // The rest of the old run arrives among the new one's pieces.
    for (let i = 0; i < Math.max(old.length, fresh.length); i++) {
      if (old[i + 1]) workers[0]!.reply(old[i + 1]!);
      if (fresh[i]) workers[0]!.reply(fresh[i]!);
    }
    await expect(second).resolves.toEqual(expect.objectContaining({ frames: unpackRun(packed()).frames }));
  });

  it("rejects a run that fails between two pieces and keeps none of them", async () => {
    const { client, workers } = setup();
    const failed = client.run(config);
    workers[0]!.reply(messages(1)[0]!);
    workers[0]!.reply({ id: 1, ok: false, error: "could not be cloned" });
    await expect(failed).rejects.toThrow("Simulation failed: could not be cloned");
    const next = client.run(config);
    for (const message of messages(2)) workers[0]!.reply(message);
    const { frames } = await next;
    expect(frames).toEqual(unpackRun(packed()).frames);
  });

  it("rejects when the result cannot be unpacked", async () => {
    const { client, workers } = setup();
    const failed = client.run(config);
    workers[0]!.reply({ id: 1, ok: true, run: null } as unknown as SimResponse);
    await expect(failed).rejects.toThrow("Simulation result could not be read");
  });

  it("rejects a superseded run and never delivers its late result", async () => {
    const { client, workers } = setup();
    const older = vi.fn();
    const first = client.run(config);
    first.then(older, () => {});
    const second = client.run(config);
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const [worker] = workers;
    const [a, b] = worker!.sent;
    for (const message of [...messages(a!.id), ...messages(b!.id)]) worker!.reply(message);
    await expect(second).resolves.toMatchObject({ tickCount: 20 });
    expect(older).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1); // the worker keeps its checkpoints
  });

  it("sends each team's fog camera after the result, and drops those of an older one", async () => {
    const { client, workers } = setup();
    const match = runMoba(config, { checkpointEveryS: EVERY_S });
    const arrived = vi.fn();
    const deliverRun = async (id: number) => {
      const pending = client.run(config, arrived);
      for (const message of messages(id, packRun(match))) workers[0]!.reply(message);
      return pending;
    };
    const first = await deliverRun(1);
    expect(first.fogRigs).toEqual({});
    const blue = rigMessages(1, "blue", match).map((m) => structuredClone(m));
    expect(blue.length).toBeGreaterThan(1);
    for (const message of blue) workers[0]!.reply(message);
    expect(arrived).toHaveBeenCalledTimes(1);
    const built = buildCameraRig(match.renderFrames, match.events, "blue");
    expect(first.fogRigs.blue!.frames).toBe(first.renderFrames);
    expect(first.fogRigs.blue!.cues).toEqual(built.cues);
    for (const i of sampleTicks(match.renderFrames.length)) {
      expect(cameraRigViewAt(first.fogRigs.blue, i / 10 + 0.05)).toEqual(cameraRigViewAt(built, i / 10 + 0.05));
    }

    const second = await deliverRun(2);
    for (const message of rigMessages(1, "red", match)) workers[0]!.reply(message);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(second.fogRigs).toEqual({});
  });

  it("surfaces a simulation error, then works again on the same worker", async () => {
    const { client, workers } = setup();
    const failed = client.run(config);
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: false, error: "unknown champion: nobody" });
    await expect(failed).rejects.toThrow("Simulation failed: unknown champion: nobody");
    const next = client.run(config);
    for (const message of messages(workers[0]!.sent[1]!.id)) workers[0]!.reply(message);
    await expect(next).resolves.toMatchObject({ tickCount: 20 });
  });

  it("replaces a crashed worker on the next run", async () => {
    const { client, workers } = setup();
    const crashed = client.run(config);
    workers[0]!.onerror!({ message: "out of memory" });
    await expect(crashed).rejects.toThrow("Simulation worker crashed: out of memory");
    expect(workers[0]!.terminate).toHaveBeenCalled();
    const next = client.run(config);
    expect(workers).toHaveLength(2);
    for (const message of messages(workers[1]!.sent[0]!.id)) workers[1]!.reply(message);
    await expect(next).resolves.toMatchObject({ tickCount: 20 });
  });

  it("says so when the worker script does not load", async () => {
    const { client, workers } = setup();
    const failed = client.run(config);
    workers[0]!.onerror!({ message: "" }); // browsers give no message for a failed script load
    await expect(failed).rejects.toThrow("The simulation worker could not be loaded or crashed");
  });

  it("rejects when the worker cannot be created", async () => {
    const client = createSimClient(() => {
      throw new Error("no workers here");
    });
    await expect(client.run(config)).rejects.toThrow("no workers here");
  });

  it("dispose rejects the pending run and terminates the worker", async () => {
    const { client, workers } = setup();
    const pending = client.run(config);
    client.dispose();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(workers[0]!.terminate).toHaveBeenCalled();
  });
});

describe("sim worker", () => {
  it("sends the match first, then blue's and red's camera, and none for a superseded run", async () => {
    vi.useFakeTimers();
    const sent: SimResponse[] = [];
    const self = { postMessage: (m: SimResponse) => sent.push(m), onmessage: null as null | ((e: { data: SimRequest }) => void) };
    vi.stubGlobal("self", self);
    await import("../apps/moba-exhibition/src/sim/sim.worker.js");
    const config = { ...defaultMobaConfig(), maxT: 5 };
    const kinds = () => sent.splice(0).map((m) => `${m.id} ${"rig" in m ? m.rig : "part" in m ? "part" : "run"}`).filter((k, i, all) => !k.endsWith("part") && k !== all[i - 1]);

    self.onmessage!({ data: { id: 1, config } });
    expect(kinds()).toEqual(["1 run"]);
    vi.runAllTimers();
    expect(kinds()).toEqual(["1 blue", "1 red"]);

    self.onmessage!({ data: { id: 2, config } });
    vi.advanceTimersToNextTimer();
    self.onmessage!({ data: { id: 3, config } });
    vi.runAllTimers();
    expect(kinds()).toEqual(["2 run", "2 blue", "3 run", "3 blue", "3 red"]);

    // A request that fails leaves the match on screen, which still gets its cameras.
    self.onmessage!({ data: { id: 4, config } });
    self.onmessage!({ data: { id: 5, config: null as never } });
    vi.runAllTimers();
    expect(kinds()).toEqual(["4 run", "5 run", "4 blue", "4 red"]);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});

describe("walk paths built in the worker", () => {
  const none = withCalls();
  const called = withCalls(call(65, "push"));
  /** A match through the client the way the worker sends it: cloned message by message, buffers moved. */
  const deliver = async (match: MobaRun, packed: PackedRun = packRun(match)) => {
    const worker = new FakeWorker();
    const client = createSimClient(() => worker as unknown as Worker);
    const pending = client.run(match.config);
    let paths: PackedRun["paths"] | undefined;
    const messages = runMessages(worker.sent[0]!.id, packed);
    for (const [message, transfer] of messages) {
      const data = structuredClone(message, { transfer });
      if ("run" in data) paths = data.run.paths;
      worker.reply(data);
    }
    return { result: await pending, paths: paths!, messages: messages.length };
  };

  it("are the ones the page would build from the frames, on a first run and after a coach call", async () => {
    const first = full(none);
    const next = rerunWithCalls(first, called);
    for (const [match, config] of [[first, none], [next, called]] as const) {
      const { paths, result } = await deliver(match);
      // The stage picks up the delivered object instead of building its own.
      expect(replayPaths(result.renderFrames)).toBe(paths);
      expect(paths).toEqual(buildReplayPaths(full(config).renderFrames));
    }
    expect((await deliver(next)).paths).not.toEqual((await deliver(first)).paths);
  });

  it("can be sent twice: moving the buffers leaves the run in the worker whole", async () => {
    const match = full(none);
    replayPaths(match.renderFrames);
    expect((await deliver(match)).paths).toEqual((await deliver(match)).paths);
  });

  it("leave no list of the recorder, and no events, for the last message", () => {
    const messages = runMessages(1, packRun(full(none)));
    const [last] = messages.at(-1)!;
    const { recorder } = (last as { run: PackedRun }).run;
    const left = Object.entries(recorder).filter(([, v]) => Array.isArray(v) && v.length > 0);
    expect(left.map(([key]) => key)).toEqual([]);
    // A long match has megabytes of them.
    expect((last as { run: PackedRun }).run.events).toEqual([]);
    const parts = new Set(messages.map(([m]) => ("part" in m ? m.part : "run")));
    expect(parts).toContain("shots");
    expect(parts).toContain("wards");
    expect(parts).toContain("events");
  });

  it("arrive with a result in pieces that equals the result in one message", async () => {
    const first = full(none);
    for (const match of [first, rerunWithCalls(first, called)]) {
      const whole = unpackRun(structuredClone(packRun(match)));
      const { result, messages } = await deliver(match);
      expect(messages).toBeGreaterThan(10);
      expectSame(result, whole);
      const { renderFrames: _a, cameraRig: rigA, ...rest } = result;
      const { renderFrames: _b, cameraRig: rigB, ...wholeRest } = whole;
      expect(rest).toEqual(wholeRest);
      expect(rigA.cues).toEqual(rigB.cues);
      expect(rigA.states).toEqual(rigB.states);
    }
  });
});
