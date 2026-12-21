/**
 * Shared utility / decision-tree primitives for the MOBA AI.
 *
 * The AI is an explicit layered utility decision tree:
 *   perception -> strategic phase -> team objective plan -> job assignment ->
 *   survival override -> positional intent -> micro/outplay execution.
 *
 * Every layer scores labelled options and records the winning node, the ranked
 * scores and a human-readable reason in the AI trace. All randomness is a pure
 * deterministic hash of (seed, tick bucket, entity id, salt), so there is no
 * hidden RNG state and checkpoint/resume parity stays byte-identical.
 */
import { hash01 } from "../rules.js";
import type { MobaAiTrace } from "../types.js";

export type DecisionLayer = "phase" | "strategy" | "objective" | "assignment" | "jobs" | "survival" | "micro";

/** Extra structured fields attached to the public trace record (serialized as plain JSON). */
export interface AiTraceExtras {
  /** Decision tree node id that produced this decision, e.g. "strategy.goal.nexus_open". */
  node?: string;
  /** Evaluation path from root to leaf. */
  path?: string[];
  /** Layer that produced the trace entry. */
  layer?: DecisionLayer;
  /** Strategic phase active at the decision tick. */
  phase?: string;
  /** Team plan / objective id the decision was derived from. */
  plan?: string;
  /** Remaining commitment window in ticks (0 when expired/urgent). */
  commitment?: number;
  /** Confidence of the utility choice in [0,1] (margin over runner-up). */
  confidence?: number;
}

export type AiTraceEvent = MobaAiTrace & AiTraceExtras;

export function pushAiTrace(trace: MobaAiTrace[] | undefined, event: AiTraceEvent): void {
  if (!trace) return;
  trace.push(event);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Stable string hash (FNV-1a) used to derive deterministic per-champion traits. */
export function idHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic value in [0,1) keyed by integer coordinates. */
export function detachedHash(seed: number, a: number, b: number, c = 0): number {
  return hash01(seed >>> 0, a | 0, b | 0, c | 0);
}

/** Version of the tick divided into stable windows (for utility jitter/personality). */
export function tickBucket(tick: number, periodTicks = 30): number {
  return Math.floor(tick / Math.max(1, periodTicks));
}

/**
 * Deterministic human-like utility noise in [-amplitude, +amplitude].
 * Held stable for a tick bucket so agents do not jitter back and forth between ticks.
 */
export function seededNoise(seed: number, tick: number, keyHash: number, salt = 0, amplitude = 1, periodTicks = 30): number {
  const bucket = tickBucket(tick, periodTicks);
  return (detachedHash(seed, bucket, keyHash, salt) * 2 - 1) * amplitude;
}

/**
 * Fixed per-champion decision cadence: each hero re-evaluates a target/decision
 * once every `period` ticks at a deterministic offset. This models human reaction
 * time (0.3-0.6 s) without hidden state and keeps focus sticky between beats.
 */
export function decisionCadence(seed: number, entityId: string, salt: number, minTicks = 3, maxTicks = 5): { period: number; offset: number } {
  const h = idHash(entityId) ^ Math.imul((seed >>> 0) + salt, 0x9e3779b1);
  const span = Math.max(1, maxTicks - minTicks + 1);
  const period = minTicks + ((h >>> 0) % span);
  const offset = ((h >>> 8) >>> 0) % period;
  return { period, offset };
}

export function decisionDue(seed: number, tick: number, entityId: string, salt: number, minTicks = 3, maxTicks = 5): boolean {
  const { period, offset } = decisionCadence(seed, entityId, salt, minTicks, maxTicks);
  return tick % period === offset;
}

export interface UtilityOption<T> {
  id: string;
  value: T;
  score: number;
  reasons?: string[];
  /** Optional leaf node label for this option. */
  node?: string;
}

export interface UtilityDecision<T> {
  chosen: UtilityOption<T>;
  ranked: UtilityOption<T>[];
  scores: Array<{ id: string; score: number }>;
  node: string;
  reason: string;
  margin: number;
  confidence: number;
  path: string[];
}

/**
 * Pure utility selection with optional commitment hysteresis.
 * Ties break deterministically by option id ascending.
 */
export function selectUtility<T>(
  node: string,
  options: readonly UtilityOption<T>[],
  opts: {
    currentId?: string | null;
    stayBonus?: number;
    switchThreshold?: number;
    topN?: number;
  } = {},
): UtilityDecision<T> | null {
  if (options.length === 0) return null;
  const stayBonus = opts.stayBonus ?? 0;
  const switchThreshold = opts.switchThreshold ?? 0;
  const topN = opts.topN ?? 4;
  const adjusted = options.map((opt) => ({
    opt,
    effective: opt.score + (opts.currentId && opt.id === opts.currentId ? stayBonus : 0),
  }));
  adjusted.sort((a, b) => b.effective - a.effective || (a.opt.id < b.opt.id ? -1 : a.opt.id > b.opt.id ? 1 : 0));
  let winner = adjusted[0]!;
  let committed = false;
  if (opts.currentId && winner.opt.id !== opts.currentId) {
    const current = adjusted.find((x) => x.opt.id === opts.currentId);
    if (current && winner.effective < current.effective + switchThreshold) {
      winner = current;
      committed = true;
    }
  }
  const runnerUp = adjusted.find((x) => x !== winner) ?? winner;
  const margin = winner.effective - runnerUp.effective;
  const confidence = clamp01(0.5 + margin * 0.5);
  const chosen = winner.opt;
  const reasons = (chosen.reasons ?? []).filter((r) => r.length > 0);
  const reason = `${node}: ${chosen.id}${reasons.length > 0 ? ` (${reasons.join("; ")})` : ""}${committed ? " [committed]" : ""}`;
  const path = [node];
  if (chosen.node) path.push(chosen.node);
  return {
    chosen,
    ranked: adjusted.map((x) => x.opt),
    scores: adjusted.slice(0, topN).map((x) => ({ id: x.opt.id, score: Number(x.effective.toFixed(2)) })),
    node,
    reason,
    margin,
    confidence,
    path,
  };
}

/** Convert scores into a compact trace-friendly rounded list. */
export function traceScores(entries: Array<{ id: string; score: number }>, topN = 5): Array<{ id: string; score: number }> {
  return entries
    .slice()
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, topN)
    .map((e) => ({ id: e.id, score: Number(e.score.toFixed(2)) }));
}
