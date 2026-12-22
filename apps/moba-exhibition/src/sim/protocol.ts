/** Messages between the sim client (page) and the sim worker. */
import {
  makeTickRenderFrames,
  TickReplayRecorder,
  type MobaConfig,
  type MobaResult,
  type MobaRun,
} from "@sim/moba/index";
import { buildCameraRig, type CameraRig } from "../cameraRig";
import { buildReplayPaths, seedReplayPaths, type ReplayPaths } from "../stage/sampling";

export interface SimRequest {
  id: number;
  config: MobaConfig;
}

/** A result ready to display: camera and walk paths are computed with it, off the main thread. */
export type SimResult = MobaResult & { cameraRig: CameraRig };

/** A result without its lazy render frames (proxies cannot be cloned): the recorder's data instead. */
export type PackedRun = Omit<MobaResult, "renderFrames"> & {
  recorder: TickReplayRecorder;
  cameraRig: Omit<CameraRig, "frames">;
  paths: ReplayPaths;
};

export type SimResponse = { id: number; ok: true; run: PackedRun } | { id: number; ok: false; error: string };

export function packRun(run: MobaRun): PackedRun {
  const { renderFrames, checkpoints: _kept, config: _config, checkpointEveryS: _every, ...packed } = run;
  const { states, cues, duration } = buildCameraRig(renderFrames, run.events);
  const shots = states.map(({ x, y, zoom, cut, urgent, transition }) => ({ x, y, zoom, cut, urgent, transition }));
  // Built afresh, never taken from the cache: sending moves the buffers away.
  return { ...packed, cameraRig: { states: shots, cues, duration }, paths: buildReplayPaths(renderFrames) };
}

/** The buffers of a packed run that can be moved to the page instead of copied. */
export function runBuffers({ paths }: PackedRun): ArrayBuffer[] {
  const champions = [...paths.champions.values()].flatMap((p) => [p.facing, p.walked, p.speed]);
  const { birth, start, dir, walked, hitStart, hitT, hitDir, deathT } = paths;
  return [...champions, birth, start, dir, walked, hitStart, hitT, hitDir, deathT].map((a) => a.buffer as ArrayBuffer);
}

export function unpackRun(packed: PackedRun): SimResult {
  const { recorder, cameraRig, paths, ...result } = packed;
  // Structured clone keeps the recorder's fields but not its class.
  const renderFrames = makeTickRenderFrames(TickReplayRecorder.revive(recorder), result.frames);
  seedReplayPaths(renderFrames, paths);
  return { ...result, renderFrames, cameraRig: { ...cameraRig, frames: renderFrames } };
}
