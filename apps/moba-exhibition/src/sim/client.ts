/** Page-side handle on the sim worker: only the newest run is ever delivered. */
import type { MobaConfig } from "@sim/moba/index";
import { joinRun, unpackRun, type RunPiece, type SimRequest, type SimResponse, type SimResult } from "./protocol";

export interface SimClient {
  run(config: MobaConfig): Promise<SimResult>;
  dispose(): void;
}

interface Pending {
  id: number;
  resolve: (result: SimResult) => void;
  reject: (error: Error) => void;
  /** Received so far. Dropped with the request, so two runs never mix. */
  pieces: RunPiece[];
}

const spawnWorker = (): Worker => new Worker(new URL("./sim.worker.ts", import.meta.url), { type: "module" });

export function createSimClient(makeWorker: () => Worker = spawnWorker): SimClient {
  let worker: Worker | null = null;
  let pending: Pending | null = null;
  let lastId = 0;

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
      if (data.id !== pending?.id) return;
      if ("part" in data) return void pending.pieces.push(data);
      const done = take()!;
      if (!data.ok) return done.reject(new Error(`Simulation failed: ${data.error}`));
      try {
        done.resolve(unpackRun(joinRun(data.run, done.pieces)));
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
    run(config) {
      abort("Superseded by a newer run");
      return new Promise<SimResult>((resolve, reject) => {
        const request: SimRequest = { id: ++lastId, config };
        pending = { id: request.id, resolve, reject, pieces: [] };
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
