/** Messages between the sim client (page) and the sim worker. */
import {
  makeTickRenderFrames,
  TickReplayRecorder,
  type MobaConfig,
  type MobaResult,
  type MobaRun,
} from "@sim/moba/index";
import { buildCameraRig, type CameraRig } from "../cameraRig";

export interface SimRequest {
  id: number;
  config: MobaConfig;
}

/** A result ready to display: the directed camera is computed with it, off the main thread. */
export type SimResult = MobaResult & { cameraRig: CameraRig };

/** A result without its lazy render frames (proxies cannot be cloned): the recorder's data instead. */
export type PackedRun = Omit<MobaResult, "renderFrames"> & {
  recorder: TickReplayRecorder;
  cameraRig: Omit<CameraRig, "frames">;
};

export type SimResponse = { id: number; ok: true; run: PackedRun } | { id: number; ok: false; error: string };

export function packRun(run: MobaRun): PackedRun {
  const { renderFrames, checkpoints: _kept, config: _config, checkpointEveryS: _every, ...packed } = run;
  const { states, cues, duration } = buildCameraRig(renderFrames, run.events);
  const shots = states.map(({ x, y, zoom, cut, urgent, transition }) => ({ x, y, zoom, cut, urgent, transition }));
  return { ...packed, cameraRig: { states: shots, cues, duration } };
}

export function unpackRun(packed: PackedRun): SimResult {
  const { recorder, cameraRig, ...result } = packed;
  // Structured clone keeps the recorder's fields but not its class.
  const renderFrames = makeTickRenderFrames(TickReplayRecorder.revive(recorder), result.frames);
  return { ...result, renderFrames, cameraRig: { ...cameraRig, frames: renderFrames } };
}
