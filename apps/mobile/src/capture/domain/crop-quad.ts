// The rules for the corners of a manual crop. Each function has the "worklet" directive: the gesture
// of the crop editor also runs it on the UI thread (Reanimated copies it there). A plain JavaScript
// runtime (the tests) ignores the directive. The units are the units of the caller.

import type { Corners } from "./page-rotation";

export type Point = { x: number; y: number };

export type Size = { width: number; height: number };

/**
 * The four corners of a page in the order of the perspective step: clockwise on the screen from the
 * top left. Corner 0 is `topLeft`, 1 `topRight`, 2 `bottomRight` and 3 `bottomLeft`. Edge `k` is the
 * side from corner `k` to corner `k + 1`.
 */
export type Quad = Corners<Point>;

/** An adjacent side that is this number of degrees or less from an edge does not move its corner. */
const PARALLEL_DEGREES = 10;

/** Gives corner `index` (0 to 3, wraps) of the quad. */
export function cornerAt(quad: Quad, index: number): Point {
  "worklet";
  switch (((index % 4) + 4) % 4) {
    case 0:
      return quad.topLeft;
    case 1:
      return quad.topRight;
    case 2:
      return quad.bottomRight;
    default:
      return quad.bottomLeft;
  }
}

function withCorner(quad: Quad, index: number, point: Point): Quad {
  "worklet";
  switch (((index % 4) + 4) % 4) {
    case 0:
      return { ...quad, topLeft: point };
    case 1:
      return { ...quad, topRight: point };
    case 2:
      return { ...quad, bottomRight: point };
    default:
      return { ...quad, bottomLeft: point };
  }
}

function clampToPhoto(point: Point, size: Size): Point {
  "worklet";
  return {
    x: Math.min(Math.max(point.x, 0), size.width),
    y: Math.min(Math.max(point.y, 0), size.height),
  };
}

/** The corners of the full photo. */
export function fullQuad(size: Size): Quad {
  "worklet";
  return {
    topLeft: { x: 0, y: 0 },
    topRight: { x: size.width, y: 0 },
    bottomRight: { x: size.width, y: size.height },
    bottomLeft: { x: 0, y: size.height },
  };
}

/** The shortest side of a crop: 2 % of the short edge of the photo. */
export function minimumSide(size: Size): number {
  "worklet";
  return 0.02 * Math.min(size.width, size.height);
}

/**
 * True when each corner is in the photo, each side is `minSide` or longer, and the quad is strictly
 * convex and clockwise on the screen (each turn has a positive cross product with y down). This is
 * the test of `checkCorners` in `packages/image-pipeline/cpp/core/perspective.cpp`.
 */
export function isValidQuad(quad: Quad, size: Size, minSide: number): boolean {
  "worklet";
  for (let k = 0; k < 4; k++) {
    const p = cornerAt(quad, k);
    const q = cornerAt(quad, k + 1);
    const r = cornerAt(quad, k + 2);
    // The negated form also refuses NaN.
    if (!(p.x >= 0 && p.y >= 0 && p.x <= size.width && p.y <= size.height)) return false;
    if (!(Math.hypot(q.x - p.x, q.y - p.y) >= minSide)) return false;
    if (!((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0)) return false;
  }
  return true;
}

/**
 * Moves corner `index` to `to`, kept in the photo. Gives the same quad (the last correct position)
 * when the result is not valid (`isValidQuad`). The photo is from (0, 0) to `size`: the caller gives
 * coordinates of the photo (pixels of the source photo, or points relative to the top-left corner of
 * the shown photo), not coordinates of the box around it.
 */
export function moveCorner(
  quad: Quad,
  index: number,
  to: Point,
  size: Size,
  minSide: number,
): Quad {
  "worklet";
  const moved = withCorner(quad, index, clampToPhoto(to, size));
  return isValidQuad(moved, size, minSide) ? moved : quad;
}

/**
 * Moves the line of edge `edgeIndex` along its normal by `distance`: out of the quad for a positive
 * distance, into it for a negative one. Each corner of the edge moves along its other side to the
 * moved line; when that side is almost parallel to the edge, the corner moves along the normal. The
 * corners are kept in the photo, from (0, 0) to `size`, as in `moveCorner`. Gives the same quad when
 * the result is not valid (`isValidQuad`).
 */
export function moveEdge(
  quad: Quad,
  edgeIndex: number,
  distance: number,
  size: Size,
  minSide: number,
): Quad {
  "worklet";
  const a = cornerAt(quad, edgeIndex);
  const b = cornerAt(quad, edgeIndex + 1);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 0)) return quad;
  // The normal out of the quad: on the left of the edge direction with y down.
  const nx = (b.y - a.y) / length;
  const ny = -(b.x - a.x) / length;
  const limit = Math.sin((PARALLEL_DEGREES * Math.PI) / 180);
  // Moves `corner` along its other side, from `other` to `corner`, to the moved line.
  const slide = (corner: Point, other: Point): Point => {
    const wx = corner.x - other.x;
    const wy = corner.y - other.y;
    const across = nx * wx + ny * wy;
    if (Math.abs(across) <= limit * Math.hypot(wx, wy)) {
      return { x: corner.x + distance * nx, y: corner.y + distance * ny };
    }
    return { x: corner.x + (wx * distance) / across, y: corner.y + (wy * distance) / across };
  };
  const movedA = clampToPhoto(slide(a, cornerAt(quad, edgeIndex - 1)), size);
  const movedB = clampToPhoto(slide(b, cornerAt(quad, edgeIndex + 2)), size);
  const moved = withCorner(withCorner(quad, edgeIndex, movedA), edgeIndex + 1, movedB);
  return isValidQuad(moved, size, minSide) ? moved : quad;
}
