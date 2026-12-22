/** Messages between the sim client (page) and the sim worker. */
import {
  makeTickRenderFrames,
  TickReplayRecorder,
  type MobaConfig,
  type MobaResult,
  type MobaRun,
} from "@sim/moba/index";

export interface SimRequest {
  id: number;
  config: MobaConfig;
}

/** A result without its lazy render frames (proxies cannot be cloned): the recorder's data instead. */
export type PackedRun = Omit<MobaResult, "renderFrames"> & { recorder: TickReplayRecorder };

export type SimResponse = { id: number; ok: true; run: PackedRun } | { id: number; ok: false; error: string };

export function packRun(run: MobaRun): PackedRun {
  const { renderFrames: _lazy, checkpoints: _kept, config: _config, checkpointEveryS: _every, ...packed } = run;
  return packed;
}

export function unpackRun(packed: PackedRun): MobaResult {
  const { recorder, ...result } = packed;
  // Structured clone keeps the recorder's fields but not its class.
  return { ...result, renderFrames: makeTickRenderFrames(TickReplayRecorder.revive(recorder), result.frames) };
}
