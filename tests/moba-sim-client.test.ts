import { describe, expect, it, vi } from "vitest";
import { buildCameraRig, cameraRigViewAt } from "../apps/moba-exhibition/src/cameraRig.js";
import { createSimClient } from "../apps/moba-exhibition/src/sim/client.js";
import { packRun, runBuffers, unpackRun, type SimRequest, type SimResponse } from "../apps/moba-exhibition/src/sim/protocol.js";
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

  it("does not mutate the previous run", () => {
    const previous = full(none);
    const snapshot = () => {
      const { renderFrames, ...rest } = previous;
      return structuredClone({ ...rest, sampled: sampleTicks(renderFrames.length).map((i) => renderFrames[i]) });
    };
    const before = snapshot();
    rerunWithCalls(previous, withCalls(call(65, "push")));
    expect(previous.digest).toBe(before.digest);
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
  const config = { ...defaultMobaConfig(), maxT: 1 };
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

  it("rejects a superseded run and never delivers its late result", async () => {
    const { client, workers } = setup();
    const older = vi.fn();
    const first = client.run(config);
    first.then(older, () => {});
    const second = client.run(config);
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const [worker] = workers;
    const [a, b] = worker!.sent;
    worker!.reply({ id: a!.id, ok: true, run: packed() });
    worker!.reply({ id: b!.id, ok: true, run: packed() });
    await expect(second).resolves.toMatchObject({ tickCount: 20 });
    expect(older).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1); // the worker keeps its checkpoints
  });

  it("surfaces a simulation error, then works again on the same worker", async () => {
    const { client, workers } = setup();
    const failed = client.run(config);
    workers[0]!.reply({ id: workers[0]!.sent[0]!.id, ok: false, error: "unknown champion: nobody" });
    await expect(failed).rejects.toThrow("Simulation failed: unknown champion: nobody");
    const next = client.run(config);
    workers[0]!.reply({ id: workers[0]!.sent[1]!.id, ok: true, run: packed() });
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
    workers[1]!.reply({ id: workers[1]!.sent[0]!.id, ok: true, run: packed() });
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

describe("walk paths built in the worker", () => {
  const none = withCalls();
  const called = withCalls(call(65, "push"));
  /** What the worker sends and the page receives, buffers moved rather than copied. */
  const deliver = (match: MobaRun) => {
    const packed = packRun(match);
    const arrived = structuredClone(packed, { transfer: runBuffers(packed) });
    return { arrived, result: unpackRun(arrived) };
  };

  it("are the ones the page would build from the frames, on a first run and after a coach call", () => {
    const first = full(none);
    const next = rerunWithCalls(first, called);
    for (const [match, config] of [[first, none], [next, called]] as const) {
      const { arrived, result } = deliver(match);
      // The stage picks up the delivered object instead of building its own.
      expect(replayPaths(result.renderFrames)).toBe(arrived.paths);
      expect(arrived.paths).toEqual(buildReplayPaths(full(config).renderFrames));
    }
    expect(deliver(next).arrived.paths).not.toEqual(deliver(first).arrived.paths);
  });

  it("can be sent twice: moving the buffers leaves the run in the worker whole", () => {
    const match = full(none);
    replayPaths(match.renderFrames);
    expect(deliver(match).arrived.paths).toEqual(deliver(match).arrived.paths);
  });
});
