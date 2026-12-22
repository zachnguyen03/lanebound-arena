/** Runs matches off the main thread, resuming coach calls from the last run's checkpoints. */
import { rerunWithCalls, runMoba, type MobaRun } from "@sim/moba/index";
import { packRun, runBuffers, type SimRequest, type SimResponse } from "./protocol";

const CHECKPOINT_EVERY_S = 30;
let last: MobaRun | null = null;

const reply = (message: SimResponse): void =>
  self.postMessage(message, { transfer: message.ok ? runBuffers(message.run) : [] });

self.onmessage = ({ data: { id, config } }: MessageEvent<SimRequest>) => {
  try {
    last = last ? rerunWithCalls(last, config) : runMoba(config, { checkpointEveryS: CHECKPOINT_EVERY_S });
    reply({ id, ok: true, run: packRun(last) });
  } catch (err) {
    reply({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
