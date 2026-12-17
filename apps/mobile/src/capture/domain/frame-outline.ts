// The outline of a page in a live camera frame, and the geometry to draw it on the camera preview.
// Each function has the "worklet" directive: the frame thread and the UI thread of the app also run
// it. A plain JavaScript runtime (the tests) ignores the directive.

/** A point from 0 to 1 of the width and of the height of the upright frame, from its top-left corner. */
export type FramePoint = { x: number; y: number };

/** The four corners of a page, clockwise on the screen from the corner nearest to the top left. */
export type FrameQuad = {
  topLeft: FramePoint;
  topRight: FramePoint;
  bottomRight: FramePoint;
  bottomLeft: FramePoint;
};

/**
 * The result of the page detector for one camera frame. The shape is the same on iOS (Apple Vision)
 * and on Android (the classic C++ detector).
 */
export type FrameOutline = {
  /** The page, or `null` when the detector found no clear outline. */
  corners: FrameQuad | null;
  /** From 0 to 1. Each platform has its own scale: do not compare iOS and Android values. */
  confidence: number;
  /** The size of the upright frame in pixels. */
  frameWidth: number;
  frameHeight: number;
  /**
   * The sharpness of the page in the outline: about 1 for a sharp edge, lower for a blurred page. The
   * same C++ function on the two platforms (`frameSharpness` in `packages/image-pipeline`). 0 with no
   * outline.
   */
  sharpness: number;
  /** Mean luma from 0 to 1. Null if the detector did not read the frame. */
  lightLevel: number | null;
  /** The time of the frame in milliseconds, on the clock of the camera (not the clock of the app). */
  timeMs: number;
  /** The time of the detection in milliseconds. */
  detectMs: number;
};

/** The orientation of a frame (VisionCamera `CameraOrientation`). */
export type FrameOrientation = "up" | "right" | "down" | "left";

/**
 * The clockwise turn in degrees that makes a frame upright. In VisionCamera 5.2.5, "left" means that
 * the top of the image is at the left edge of the buffer: turn the pixels 90 degrees clockwise. An
 * upright phone with the back camera gives "left". The evidence in `react-native-vision-camera`:
 * - `src/specs/instances/Frame.nitro.ts` (`orientation`): "left" is pixel data turned -90 degrees.
 * - Android: `extensions/ImageProxy+orientation.kt` makes the frame orientation from the CameraX
 *   `rotationDegrees` (the clockwise turn that makes the image upright) with
 *   `CameraOrientation+degrees.kt` `fromDegrees`: 90 gives LEFT, 270 gives RIGHT.
 * - iOS: `Utils/FrameCoordinateSystemConverter.swift` turns `.left` so that the left edge of the
 *   buffer becomes the top (90 degrees clockwise). The back camera buffer is `.landscapeRight`,
 *   which `Extensions/Converters/AV+CameraOrientation.swift` maps to `.left`.
 * Do not use the `degrees` property of the library (LEFT is 270 there) or `CG+CameraOrientation.swift`:
 * they do not give the clockwise turn of a frame.
 */
export function rotationOf(orientation: FrameOrientation): 0 | 90 | 180 | 270 {
  "worklet";
  const degrees = { up: 0, left: 90, down: 180, right: 270 } as const;
  return degrees[orientation];
}

/**
 * The time of a frame in milliseconds. VisionCamera gives seconds on iOS (`CMTime.seconds`) and
 * nanoseconds on Android (`ImageInfo.timestamp`).
 */
export function frameTimeMs(timestamp: number, os: "ios" | "android"): number {
  "worklet";
  return os === "ios" ? timestamp * 1000 : timestamp / 1_000_000;
}

/**
 * The same four corners, clockwise on the screen (y goes down), from the corner with the smallest
 * x + y. The C++ detector and `process` use the same order. Apple Vision names the corners in its
 * own way, thus each result goes through this function.
 */
export function orderCorners(quad: FrameQuad): FrameQuad {
  "worklet";
  const points = [quad.topLeft, quad.topRight, quad.bottomRight, quad.bottomLeft];
  const cx = points.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / 4;
  // With y down, a larger angle is clockwise on the screen.
  const byAngle = points.sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  // The array has 4 points: the fallback is never used.
  const at = (i: number): FramePoint => byAngle[i % 4] ?? quad.topLeft;
  let first = 0;
  for (let i = 1; i < 4; i++) {
    if (at(i).x + at(i).y < at(first).x + at(first).y) first = i;
  }
  return {
    topLeft: at(first),
    topRight: at(first + 1),
    bottomRight: at(first + 2),
    bottomLeft: at(first + 3),
  };
}

export type Size = { width: number; height: number };

/**
 * The corners in the coordinates of the camera preview view. The preview shows the upright frame
 * with the resize mode "cover" (VisionCamera: `resizeAspectFill` on iOS, `FILL_CENTER` on Android):
 * the frame fills the view, keeps its aspect and is cut equally on the two sides that go out of the
 * view. The preview and the frame output show the same part of the sensor when they have the same
 * aspect (4:3).
 */
export function outlineInView(corners: FrameQuad, frame: Size, view: Size): FrameQuad {
  "worklet";
  const scale = Math.max(view.width / frame.width, view.height / frame.height);
  const width = frame.width * scale;
  const height = frame.height * scale;
  const left = (view.width - width) / 2;
  const top = (view.height - height) / 2;
  const map = (p: FramePoint): FramePoint => ({ x: left + p.x * width, y: top + p.y * height });
  return {
    topLeft: map(corners.topLeft),
    topRight: map(corners.topRight),
    bottomRight: map(corners.bottomRight),
    bottomLeft: map(corners.bottomLeft),
  };
}

/** The `points` value of an SVG polygon for the four corners. */
export function polygonPoints(quad: FrameQuad): string {
  "worklet";
  return [quad.topLeft, quad.topRight, quad.bottomRight, quad.bottomLeft]
    .map((p) => `${p.x},${p.y}`)
    .join(" ");
}

/** A part of the upright frame, from 0 to 1 of its width and of its height. */
export type FrameArea = { left: number; top: number; right: number; bottom: number };

export const FULL_FRAME: FrameArea = { left: 0, top: 0, right: 1, bottom: 1 };

/**
 * The part of the upright frame that the camera preview view shows. The preview fills the view with
 * the resize mode "cover" (see `outlineInView`): the frame is cut equally on the two sides that go
 * out of the view. With no size of the view or of the frame, it gives the full frame.
 */
export function visibleArea(frame: Size, view: Size): FrameArea {
  "worklet";
  if (frame.width <= 0 || frame.height <= 0 || view.width <= 0 || view.height <= 0) {
    return FULL_FRAME;
  }
  const scale = Math.max(view.width / frame.width, view.height / frame.height);
  const width = Math.min(1, view.width / scale / frame.width);
  const height = Math.min(1, view.height / scale / frame.height);
  return {
    left: (1 - width) / 2,
    top: (1 - height) / 2,
    right: (1 + width) / 2,
    bottom: (1 + height) / 2,
  };
}
