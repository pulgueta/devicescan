import type { FrameOutline, FramePoint, FrameQuad } from "./frame-outline";

// The rule that makes the live outline calm: a single frame with no outline does not remove it, and
// a small movement does not make it shake. The UI thread runs it for each detector result.

/** The outline that the scan screen shows. */
export type ShownOutline = {
  corners: FrameQuad | null;
  /** The size of the upright frame of the corners, in pixels. */
  frameWidth: number;
  frameHeight: number;
  /** The frame time (`FrameOutline.timeMs`) of the last frame with an outline. */
  seenAtMs: number;
};

export const NO_SHOWN_OUTLINE: ShownOutline = {
  corners: null,
  frameWidth: 0,
  frameHeight: 0,
  seenAtMs: 0,
};

/**
 * The time in milliseconds that the outline stays after the last frame with an outline. At 15 to 30
 * frames per second, it covers about 5 to 9 frames with no outline.
 */
export const OUTLINE_HOLD_MS = 300;

/**
 * A change of each corner by less than this part of the frame is noise of the detector, not a
 * movement of the page: the outline then moves only a part of the way (`SMOOTHING`).
 */
const JITTER = 0.03;
const SMOOTHING = 0.5;

function isNear(p: FramePoint, q: FramePoint): boolean {
  "worklet";
  return Math.abs(p.x - q.x) < JITTER && Math.abs(p.y - q.y) < JITTER;
}

function isSmallChange(a: FrameQuad, b: FrameQuad): boolean {
  "worklet";
  return (
    isNear(a.topLeft, b.topLeft) &&
    isNear(a.topRight, b.topRight) &&
    isNear(a.bottomRight, b.bottomRight) &&
    isNear(a.bottomLeft, b.bottomLeft)
  );
}

function mix(p: FramePoint, q: FramePoint): FramePoint {
  "worklet";
  return { x: p.x + (q.x - p.x) * SMOOTHING, y: p.y + (q.y - p.y) * SMOOTHING };
}

function blend(from: FrameQuad, to: FrameQuad): FrameQuad {
  "worklet";
  return {
    topLeft: mix(from.topLeft, to.topLeft),
    topRight: mix(from.topRight, to.topRight),
    bottomRight: mix(from.bottomRight, to.bottomRight),
    bottomLeft: mix(from.bottomLeft, to.bottomLeft),
  };
}

/** The outline to show after the detector result `result`. */
export function nextShownOutline(shown: ShownOutline, result: FrameOutline): ShownOutline {
  "worklet";
  // The camera clock starts again when the camera starts again: an old outline does not stay.
  const isLater = result.timeMs >= shown.seenAtMs;
  if (result.corners === null) {
    if (shown.corners !== null && isLater && result.timeMs - shown.seenAtMs <= OUTLINE_HOLD_MS) {
      return shown;
    }
    return NO_SHOWN_OUTLINE;
  }
  const sameFrame =
    shown.frameWidth === result.frameWidth && shown.frameHeight === result.frameHeight;
  const corners =
    shown.corners !== null && isLater && sameFrame && isSmallChange(shown.corners, result.corners)
      ? blend(shown.corners, result.corners)
      : result.corners;
  return {
    corners,
    frameWidth: result.frameWidth,
    frameHeight: result.frameHeight,
    seenAtMs: result.timeMs,
  };
}

/**
 * The outline to show after a change of the detector result or of the detection state. While the
 * detection is off, nothing shows: the frame thread can complete a detection after the stop, and
 * its result must not stay on the screen. A `null` result removes the outline.
 */
export function shownAfterResult(
  shown: ShownOutline,
  result: FrameOutline | null,
  isDetecting: boolean,
): ShownOutline {
  "worklet";
  if (!isDetecting || result === null) return NO_SHOWN_OUTLINE;
  return nextShownOutline(shown, result);
}
