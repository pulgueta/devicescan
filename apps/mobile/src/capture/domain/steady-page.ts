import { FULL_FRAME } from "./frame-outline";
import type { FrameArea, FrameOutline, FramePoint, FrameQuad } from "./frame-outline";
import { OUTLINE_HOLD_MS } from "./outline-hold";

// The rule of auto-capture (F01): the page is large enough and in the view, the outline is stable
// for a set time, and the frame is sharp. Each function has the "worklet" directive: the UI thread of
// the app runs it for each detector result. A plain JavaScript runtime (the tests) ignores it.

export { FULL_FRAME };

/** The outline must stay stable for this time (milliseconds, on the clock of the camera). */
export const STEADY_MS = 800;

/**
 * The outline is stable while each corner stays within this part of the frame diagonal from its
 * position at the start of the stable time. On a 480 x 640 frame it is 16 pixels. The hold rule of
 * the outline (`outline-hold.ts`) takes a change of less than 3 % of the frame as detector noise; this
 * limit is of the same size, thus the detector noise does not stop the stable time.
 */
export const STEADY_MOVE = 0.02;

/**
 * The lowest part of the visible area (the part of the frame that the view shows, `visibleArea`) that
 * the page must fill. The person sees only the view, thus the rule uses the view, not the frame. When
 * the view shows the full frame, 0.2 gives about 150 dots per inch for an A4 page in a 12-megapixel
 * photo. A tall phone shows about 60 % of the frame width: then 0.2 of the view is about 0.12 of the
 * frame, about 120 dots per inch. The detector itself finds pages of 8 % of the frame or more.
 */
export const MIN_PAGE_AREA = 0.2;

/**
 * A corner nearer than this part of the view width (or height) to a side of the view is at the
 * border: the page can be cut there.
 */
export const EDGE_MARGIN = 0.02;

/**
 * The lowest sharpness (`FrameOutline.sharpness`). On the 100 photos of the test set (shown at 640
 * pixels), the sharp photos give 0.23 to 1.09 (median 0.77, only 1 photo below 0.25), and the same
 * photos with a 3 x 3 blur give a median of 0.26. A careful value: it stops a frame that is clearly
 * out of focus. It is not calibrated on phones.
 */
export const MIN_SHARPNESS = 0.25;

/**
 * A frame must have this part of the best sharpness of the stable time or more. A movement of the
 * phone (a short blur) makes the sharpness lower for some frames: the capture waits for a frame that
 * is as sharp as the best one.
 */
export const RELATIVE_SHARPNESS = 0.8;

/** A side of the view. */
export type ViewSide = "left" | "right" | "top" | "bottom";

/** How the page fits in the view. */
export type PageFit =
  | { kind: "good" }
  /** The page fills less than `MIN_PAGE_AREA` of the visible area. */
  | { kind: "small" }
  /** A corner is at the border of the view, or out of the view, at this side. */
  | { kind: "cut"; side: ViewSide }
  /** The page is cut at two opposite sides. */
  | { kind: "too-large" };

/** The area of the quadrilateral as a part of the frame area (the shoelace formula). */
function areaOf(q: FrameQuad): number {
  "worklet";
  const p = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft];
  let twice = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i] ?? q.topLeft;
    const b = p[(i + 1) % 4] ?? q.topLeft;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/**
 * How the page with the corners `corners` fits in the part of the frame that the view shows
 * (`visible`, see `visibleArea`). The view decides, not the frame: the person sees only the view. A
 * corner at a border of the view, or out of it, makes a cut page. Thus a page that is not cut is in
 * the visible area, and its size is a part of the visible area.
 */
export function pageFit(corners: FrameQuad, visible: FrameArea): PageFit {
  "worklet";
  const points = [corners.topLeft, corners.topRight, corners.bottomRight, corners.bottomLeft];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const marginX = EDGE_MARGIN * (visible.right - visible.left);
  const marginY = EDGE_MARGIN * (visible.bottom - visible.top);
  // How far the page goes past each border line (a positive value: cut at that side).
  const out: Record<ViewSide, number> = {
    left: visible.left + marginX - Math.min(...xs),
    right: Math.max(...xs) - (visible.right - marginX),
    top: visible.top + marginY - Math.min(...ys),
    bottom: Math.max(...ys) - (visible.bottom - marginY),
  };
  if ((out.left > 0 && out.right > 0) || (out.top > 0 && out.bottom > 0)) {
    return { kind: "too-large" };
  }
  let side: ViewSide | null = null;
  for (const s of ["left", "right", "top", "bottom"] as const) {
    if (out[s] > 0 && (side === null || out[s] > out[side])) side = s;
  }
  if (side !== null) return { kind: "cut", side };
  const viewArea = (visible.right - visible.left) * (visible.bottom - visible.top);
  if (areaOf(corners) < MIN_PAGE_AREA * viewArea) return { kind: "small" };
  return { kind: "good" };
}

/** The state of the stability rule. */
export type SteadyPage = {
  /** The corners at the start of the stable time, or `null` with no outline. */
  reference: FrameQuad | null;
  /** The frame time of the start of the stable time. */
  sinceMs: number;
  /** The frame time of the last frame with an outline. */
  lastSeenMs: number;
  /** The highest sharpness in the stable time. */
  bestSharpness: number;
  /** The size of the upright frame of the reference, in pixels. */
  frameWidth: number;
  frameHeight: number;
};

export const NO_STEADY_PAGE: SteadyPage = {
  reference: null,
  sinceMs: 0,
  lastSeenMs: 0,
  bestSharpness: 0,
  frameWidth: 0,
  frameHeight: 0,
};

function isNear(p: FramePoint, q: FramePoint, limitPixels: number, width: number, height: number) {
  "worklet";
  return Math.hypot((p.x - q.x) * width, (p.y - q.y) * height) <= limitPixels;
}

function staysNear(a: FrameQuad, b: FrameQuad, width: number, height: number): boolean {
  "worklet";
  const limit = STEADY_MOVE * Math.hypot(width, height);
  return (
    isNear(a.topLeft, b.topLeft, limit, width, height) &&
    isNear(a.topRight, b.topRight, limit, width, height) &&
    isNear(a.bottomRight, b.bottomRight, limit, width, height) &&
    isNear(a.bottomLeft, b.bottomLeft, limit, width, height)
  );
}

/**
 * The stability state after the detector result `result`. A frame with no outline keeps the state
 * for `OUTLINE_HOLD_MS` after the last outline (the detector can miss single frames), then removes
 * it. A corner that moves more than `STEADY_MOVE` from the reference starts the stable time again
 * with the new corners. A new frame size, or a camera clock that starts again, also starts again.
 */
export function nextSteadyPage(state: SteadyPage, result: FrameOutline): SteadyPage {
  "worklet";
  const isLater = result.timeMs >= state.lastSeenMs;
  if (result.corners === null) {
    if (
      state.reference !== null &&
      isLater &&
      result.timeMs - state.lastSeenMs <= OUTLINE_HOLD_MS
    ) {
      return state;
    }
    return NO_STEADY_PAGE;
  }
  const isSame =
    state.reference !== null &&
    isLater &&
    state.frameWidth === result.frameWidth &&
    state.frameHeight === result.frameHeight &&
    staysNear(state.reference, result.corners, result.frameWidth, result.frameHeight);
  if (isSame) {
    return {
      ...state,
      lastSeenMs: result.timeMs,
      bestSharpness: Math.max(state.bestSharpness, result.sharpness),
    };
  }
  return {
    reference: result.corners,
    sinceMs: result.timeMs,
    lastSeenMs: result.timeMs,
    bestSharpness: result.sharpness,
    frameWidth: result.frameWidth,
    frameHeight: result.frameHeight,
  };
}

/**
 * True when the frame of `result` can be the photo: it has an outline, the page fits the view, the
 * outline was stable for `STEADY_MS`, and the frame is sharp (`MIN_SHARPNESS`, and
 * `RELATIVE_SHARPNESS` of the best frame of the stable time). `state` must be the state after
 * `result` (`nextSteadyPage`).
 */
export function isReadyToCapture(
  state: SteadyPage,
  result: FrameOutline,
  visible: FrameArea,
): boolean {
  "worklet";
  if (result.corners === null || state.reference === null) return false;
  if (state.lastSeenMs !== result.timeMs) return false;
  if (pageFit(result.corners, visible).kind !== "good") return false;
  if (result.timeMs - state.sinceMs < STEADY_MS) return false;
  return (
    result.sharpness >= MIN_SHARPNESS &&
    result.sharpness >= RELATIVE_SHARPNESS * state.bestSharpness
  );
}
