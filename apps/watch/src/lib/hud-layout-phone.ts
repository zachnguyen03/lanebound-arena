/**
 * Watch phone landscape 844×390 pt (handoff §1). Coordinates match `site/05-*.html`.
 */

export const PHONE_WATCH_W = 844;
export const PHONE_WATCH_H = 390;

export const PHONE_SAFE = {
  side: 47,
  bottom: 21,
  top: 0,
} as const;

/** UI inset box: x 47–797, y 0–369. */
export const PHONE_UI = {
  x: PHONE_SAFE.side,
  y: 0,
  w: PHONE_WATCH_W - PHONE_SAFE.side * 2,
  h: PHONE_WATCH_H - PHONE_SAFE.bottom,
} as const;

export type PhoneCameraMode = "follow" | "whole";

/** Integer art scale: Follow 2 pt/px, Whole map 1 pt/px. */
export function phoneArtScale(mode: PhoneCameraMode): 1 | 2 {
  return mode === "follow" ? 2 : 1;
}

export const PHONE_MAP = {
  /** Portrait live strip (manager): 390×256 @ y 125 — art 1 pt/px. */
  portrait: { w: 390, h: 256 },
  /** Whole map: 528×256 arena centred at (150, 59) in 844×390 frame. */
  whole: { w: 528, h: 256, x: 150, y: 59 },
  /** Follow viewport: 422×195 art px @ 2 pt/px fills the map region. */
  followArt: { w: 422, h: 195 },
} as const;