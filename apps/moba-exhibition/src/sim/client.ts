/** Page-side handle on the sim worker: only the newest run is ever delivered. */
import type { MobaConfig } from "@sim/moba/index";
import type { CameraRig } from "../cameraRig";
import { joinRun, unpackRun, type RigPiece, type RunPiece, type SimRequest, type SimResponse, type SimResult } from "./protocol";

export interface SimClient {
  /** `onFogRig` is told each time one of the delivered result's `fogRigs` has arrived. */
  run(config: MobaConfig, onFogRig?: () => void): Promise<SimResult>;
  dispose(): void;
}

interface Pending {
  id: number;
  resolve: (result: SimResult) => void;
  reject: (error: Error) => void;
  /** Received so far. Dropped with the request, so two runs never mix. */
  pieces: RunPiece[];
  onFogRig: (() => void) | undefined;
}

/** The delivered result whose fog cameras are still arriving. */
interface Following extends Pick<Pending, "id" | "onFogRig">, Pick<CameraRig, "states" | "cues"> {
  result: SimResult;
}

const spawnWorker = (): Worker => new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" });

export function createSimClient(makeWorker: () => Worker = spawnWorker): SimClient {
  let worker: Worker | null = null;
  let pending: Pending | null = null;
  let following: Following | null = null;
  let lastId = 0;

  const addRig = (piece: RigPiece & { id: number }): void => {
    if (piece.id !== following?.id) return;
    const { result, states, cues } = following;
    states.push(...piece.states);
    cues.push(...piece.cues);
    if (!piece.last) return;
    const frames = result.renderFrames;
    result.fogRigs[piece.rig] = { frames, states, cues, duration: frames[frames.length - 1]?.t ?? 0 };
    following.states = [];
    following.cues = [];
    following.onFogRig?.();
  };

  const take = (): Pending | null => {
    const taken = pending;
    pending = null;
    return taken;
  };
  const abort = (reason: string): void => take()?.reject(new DOMException(reason, "AbortError"));
  const stop = (): void => {
    worker?.terminate();
    worker = null;
  };
  // A broken worker is dropped; the next run starts a fresh one.
  const fail = (reason: string): void => {
    stop();
    take()?.reject(new Error(reason));
  };

  const start = (): Worker => {
    const created = makeWorker();
    created.onmessage = ({ data }: MessageEvent<SimResponse>) => {
      // ponytail: a superseded run still finishes in the worker (it keeps the checkpoints) and is
      // dropped here; terminate instead if stale runs ever make calls feel slow.
      if ("rig" in data) return addRig(data);
      if (data.id !== pending?.id) return;
      if ("part" in data) return void pending.pieces.push(data);
      const done = take()!;
      if (!data.ok) return done.reject(new Error(`Simulation failed: ${data.error}`));
      try {
        const result = unpackRun(joinRun(data.run, done.pieces));
        following = { id: done.id, onFogRig: done.onFogRig, result, states: [], cues: [] };
        done.resolve(result);
      } catch (err) {
        done.reject(new Error(`Simulation result could not be read: ${err instanceof Error ? err.message : String(err)}`));
      }
    };
    // A script that fails to load raises an error event without a message.
    created.onerror = ({ message }) =>
      fail(message ? `Simulation worker crashed: ${message}` : "The simulation worker could not be loaded or crashed");
    created.onmessageerror = () => fail("Simulation worker sent an unreadable result");
    return created;
  };

  return {
    run(config, onFogRig) {
      abort("Superseded by a newer run");
      return new Promise<SimResult>((resolve, reject) => {
        const request: SimRequest = { id: ++lastId, config };
        pending = { id: request.id, resolve, reject, pieces: [], onFogRig };
        try {
          worker ??= start();
          worker.postMessage(request);
        } catch (err) {
          fail(`Simulation worker failed to start: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    },
    dispose() {
      abort("Sim client disposed");
      stop();
    },
  };
}
