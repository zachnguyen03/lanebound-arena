/** Messages between the sim client (page) and the sim worker. */
import {
  makeTickRenderFrames,
  TickReplayRecorder,
  type MobaConfig,
  type MobaEvent,
  type MobaFrame,
  type MobaResult,
  type MobaRun,
  type MobaTeam,
} from "@sim/moba/index";
import { buildCameraRig, type CameraRig } from "../cameraRig";
import { buildReplayPaths, seedReplayPaths, type ReplayPaths } from "../stage/sampling";

export interface SimRequest {
  id: number;
  config: MobaConfig;
}

/** A result ready to display: camera and walk paths are computed with it, off the main thread. */
export type SimResult = MobaResult & {
  cameraRig: CameraRig;
  /** The camera of each team under fog, filled in as the worker sends it after the result. */
  fogRigs: Partial<Record<MobaTeam, CameraRig>>;
};

/** A result without its lazy render frames (proxies cannot be cloned): the recorder's data instead. */
export type PackedRun = Omit<MobaResult, "renderFrames"> & {
  recorder: TickReplayRecorder;
  cameraRig: Omit<CameraRig, "frames">;
  paths: ReplayPaths;
};

/** The recorder's long lists. They are private to the class, and only moved about here. */
type Tracks = Record<"champs" | "minionTracks" | "structures" | "camps" | "shots" | "wards", unknown[]>;
type ListName = "frames" | "events" | keyof Tracks;

/**
 * Items of each list in one message. The page deserialises a message in one task, so a whole match
 * would block it; these keep a message to a few MB.
 */
const PIECE: Record<ListName, number> = { frames: 150, events: 3000, minionTracks: 150, champs: 5, structures: 10, camps: 8, shots: 1500, wards: 1500 };

export interface RunPiece {
  part: ListName;
  items: unknown[];
}

/** Part of one team's camera under fog. */
export interface RigPiece extends Pick<CameraRig, "states" | "cues"> {
  rig: MobaTeam;
  last: boolean;
}

/** A result arrives as the pieces of its long lists, in order, then the rest with those lists empty. */
export type SimResponse =
  | ({ id: number } & RunPiece)
  | { id: number; ok: true; run: PackedRun }
  | ({ id: number } & RigPiece)
  | { id: number; ok: false; error: string };

/** What the worker posts for a result, each message with the buffers to move instead of copy. */
export function runMessages(id: number, { frames, events, recorder, ...rest }: PackedRun): Array<[SimResponse, ArrayBuffer[]]> {
  // `minionById` indexes the minion tracks; the page rebuilds it rather than receive them twice.
  const { minionById: _rebuilt, ...shell } = recorder as unknown as Tracks & { minionById: unknown };
  const { champs, minionTracks, structures, camps, shots, wards } = shell;
  const lists: Record<ListName, unknown[]> = { frames, events, minionTracks, champs, structures, camps, shots, wards };
  const messages: Array<[SimResponse, ArrayBuffer[]]> = [];
  for (const part of Object.keys(lists) as ListName[]) {
    for (let at = 0; at < lists[part].length; at += PIECE[part]) {
      messages.push([{ id, part, items: lists[part].slice(at, at + PIECE[part]) }, []]);
    }
  }
  const emptied = { ...shell, champs: [], minionTracks: [], structures: [], camps: [], shots: [], wards: [] };
  const run = { ...rest, frames: [], events: [], recorder: emptied as unknown as TickReplayRecorder };
  messages.push([{ id, ok: true, run }, runBuffers(rest.paths)]);
  return messages;
}

/** The run that was cut into `pieces` and `rest`. */
export function joinRun(rest: PackedRun, pieces: RunPiece[]): PackedRun {
  const lists: Record<ListName, unknown[]> = { frames: [], events: [], minionTracks: [], champs: [], structures: [], camps: [], shots: [], wards: [] };
  for (const { part, items } of pieces) lists[part].push(...items);
  const { frames, events, ...tracks } = lists;
  const minionById = new Map((tracks.minionTracks as Array<{ id: string }>).map((m) => [m.id, m]));
  const recorder = { ...rest.recorder, ...tracks, minionById } as unknown as TickReplayRecorder;
  return { ...rest, frames: frames as MobaFrame[], events: events as MobaEvent[], recorder };
}

/** A rig without the frames it was built from; the states keep only what is read back. */
function packRig(rig: CameraRig): PackedRun["cameraRig"] {
  const states = rig.states.map(({ x, y, zoom, cut, urgent, transition }) => ({ x, y, zoom, cut, urgent, transition }));
  return { states, cues: rig.cues, duration: rig.duration };
}

const RIG_PIECE = 1500;

/** What the worker posts for one team's camera, after the result's own messages. */
export function rigMessages(id: number, team: MobaTeam, run: MobaRun): SimResponse[] {
  const { states, cues } = packRig(buildCameraRig(run.renderFrames, run.events, team));
  const messages: SimResponse[] = [];
  for (let at = 0; at < states.length; at += RIG_PIECE) {
    const end = at + RIG_PIECE;
    messages.push({ id, rig: team, states: states.slice(at, end), cues: cues.slice(at, end), last: end >= states.length });
  }
  return messages;
}

export function packRun(run: MobaRun): PackedRun {
  const { renderFrames, checkpoints: _kept, config: _config, checkpointEveryS: _every, ...packed } = run;
  const cameraRig = packRig(buildCameraRig(renderFrames, run.events));
  // Built afresh, never taken from the cache: sending moves the buffers away.
  return { ...packed, cameraRig, paths: buildReplayPaths(renderFrames) };
}

/** The buffers that can be moved to the page instead of copied. */
function runBuffers(paths: ReplayPaths): ArrayBuffer[] {
  const champions = [...paths.champions.values()].flatMap((p) => [p.facing, p.walked, p.speed, p.hitT, p.hitHp]);
  const { birth, start, dir, walked, hitStart, hitT, hitDir, deathT } = paths;
  return [...champions, birth, start, dir, walked, hitStart, hitT, hitDir, deathT].map((a) => a.buffer as ArrayBuffer);
}

export function unpackRun(packed: PackedRun): SimResult {
  const { recorder, cameraRig, paths, ...result } = packed;
  // Structured clone keeps the recorder's fields but not its class.
  const renderFrames = makeTickRenderFrames(TickReplayRecorder.revive(recorder), result.frames);
  seedReplayPaths(renderFrames, paths);
  return { ...result, renderFrames, cameraRig: { ...cameraRig, frames: renderFrames }, fogRigs: {} };
}
