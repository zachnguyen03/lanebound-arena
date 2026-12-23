/** Runs matches off the main thread, resuming coach calls from the last run's checkpoints. */
import { rerunWithCalls, runMoba, type MobaRun, type MobaTeam } from "@sim/moba/index";
import { packRun, rigMessages, runMessages, type SimRequest, type SimResponse } from "./protocol";

const CHECKPOINT_EVERY_S = 30;
let last: MobaRun | null = null;
let newest = 0;

const reply = (message: SimResponse, transfer: ArrayBuffer[] = []): void => self.postMessage(message, { transfer });

/** The fog cameras, one per timer turn so that a newer request gets in between and ends them. */
function sendFogRigs(id: number, run: MobaRun, [team, ...rest]: MobaTeam[]): void {
  if (!team || id !== newest) return;
  for (const message of rigMessages(id, team, run)) reply(message);
  setTimeout(() => sendFogRigs(id, run, rest));
}

self.onmessage = ({ data: { id, config } }: MessageEvent<SimRequest>) => {
  try {
    last = last ? rerunWithCalls(last, config) : runMoba(config, { checkpointEveryS: CHECKPOINT_EVERY_S });
    for (const [message, transfer] of runMessages(id, packRun(last))) reply(message, transfer);
    const run = last;
    // Only now: a request that fails must not cut off the cameras of the match still on screen.
    newest = id;
    setTimeout(() => sendFogRigs(id, run, ["blue", "red"]));
  } catch (err) {
    reply({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
