// The development measure of the live outline: how many detector results and outlines come each
// second, and the detection time. Only the development screen uses it.

import type { FrameOrientation } from "../domain/frame-outline";

/**
 * The facts of one detector result for the development check. There is no frame content and no
 * corner.
 */
export type OutlineCheckResult = {
  detectMs: number;
  found: boolean;
  /** The size of the frame as the camera gives it, before the turn. */
  frameWidth: number;
  frameHeight: number;
  /** The frame orientation that the camera gives (VisionCamera `CameraOrientation`). */
  orientation: FrameOrientation;
  /** The clockwise turn in degrees that the app gives to the detector. */
  rotation: number;
  /** The size of the upright frame in the detector result. */
  uprightWidth: number;
  uprightHeight: number;
  /** The sharpness of the page in the outline (0 with no outline). */
  sharpness: number;
};

/** One detector result, at the time of the app clock when it arrived. */
export type OutlineSample = { atMs: number; detectMs: number; found: boolean };

export type OutlineRate = {
  /** The detector results in the window. */
  count: number;
  resultsPerSecond: number;
  /** The results with an outline. F01: the outline updates at 15 or more each second. */
  outlinesPerSecond: number;
  medianDetectMs: number;
  maxDetectMs: number;
};

/** The measure uses the results of the last 3 seconds. */
export const OUTLINE_RATE_WINDOW_MS = 3000;

/**
 * The rate and the detection time of the results in the window before `nowMs`. `startedAtMs` is
 * the start of the measure: before a full window, the rate uses the time since the start. Gives
 * `undefined` when the window has no result.
 */
export function outlineRate(
  samples: readonly OutlineSample[],
  nowMs: number,
  startedAtMs: number,
): OutlineRate | undefined {
  const recent = samples.filter((s) => s.atMs > nowMs - OUTLINE_RATE_WINDOW_MS && s.atMs <= nowMs);
  if (recent.length === 0) return undefined;
  const seconds = Math.min(OUTLINE_RATE_WINDOW_MS, Math.max(1, nowMs - startedAtMs)) / 1000;
  const times = recent.map((s) => s.detectMs).sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const median =
    times.length % 2 === 1
      ? (times[middle] ?? 0)
      : ((times[middle - 1] ?? 0) + (times[middle] ?? 0)) / 2;
  return {
    count: recent.length,
    resultsPerSecond: recent.length / seconds,
    outlinesPerSecond: recent.filter((s) => s.found).length / seconds,
    medianDetectMs: median,
    maxDetectMs: times[times.length - 1] ?? 0,
  };
}
