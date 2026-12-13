// The 8 handles of the crop editor: handle 0 to 3 is a corner, handle 4 to 7 is the middle of edge 0
// to 3 (edge k is from corner k to corner k + 1). Each function has the "worklet" directive, as in
// `crop-quad.ts`: the pan gesture runs it on the UI thread. The units are points of the screen,
// relative to the top-left corner of the shown photo.

import { cornerAt, minimumSide, moveCorner, moveEdge } from "./crop-quad";
import type { Point, Quad, Size } from "./crop-quad";
import { CORNER_SNAP, EDGE_SNAP, snapCorner, snapEdge } from "./crop-snap";
import type { Segment } from "./crop-snap";

/** A touch selects the nearest handle that is this number of points or less from it (T9). */
export const TOUCH_RADIUS = 32;

/** The shown photo and the straight edges in it, for a drag. */
export type CropPhoto = { size: Size; segments: readonly Segment[] };

/** The result of a drag: the quad, and true when the handle is on a detected edge. */
export type HandleDrag = { quad: Quad; snapped: boolean };

/** Gives the position of handle `handle` (0 to 7). */
export function handlePoint(quad: Quad, handle: number): Point {
  "worklet";
  if (handle < 4) return cornerAt(quad, handle);
  const a = cornerAt(quad, handle - 4);
  const b = cornerAt(quad, handle - 3);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Gives the handle nearest to `point` within `limit` (inclusive), or -1 when none is that near. */
export function nearestHandle(quad: Quad, point: Point, limit: number): number {
  "worklet";
  let best = -1;
  let bestDistance = limit;
  for (let handle = 0; handle < 8; handle++) {
    const p = handlePoint(quad, handle);
    const distance = Math.hypot(p.x - point.x, p.y - point.y);
    if (distance <= bestDistance) {
      best = handle;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Moves handle `handle` for a drag of `translation` from the start of the gesture. `start` is the
 * quad at the start, `current` the quad after the last update. The raw position is the start
 * position plus the translation, and the snap is a function of it only: thus a finger that moves
 * away from a detected edge releases the snap. A corner goes to `snapCorner` of the raw position;
 * when it cannot be at that snap point, it goes to the raw position, and `snapped` is false.
 * An edge moves along its normal by the part of the translation across it, then onto the segment
 * that `snapEdge` gives. When a move breaks a rule of `crop-quad.ts`, `current` stays (the last
 * correct position).
 */
export function dragHandle(
  current: Quad,
  start: Quad,
  handle: number,
  translation: Point,
  photo: CropPhoto,
): HandleDrag {
  "worklet";
  const { size, segments } = photo;
  const minSide = minimumSide(size);
  if (handle < 4) {
    const from = cornerAt(start, handle);
    const raw = { x: from.x + translation.x, y: from.y + translation.y };
    const snap = snapCorner(raw, segments, CORNER_SNAP);
    if (snap.kind !== "none") {
      const quad = moveCorner(current, handle, snap.point, size, minSide);
      const at = cornerAt(quad, handle);
      // The move can be refused, or clamped to the photo: then the raw position is tried.
      if (at.x === snap.point.x && at.y === snap.point.y) return { quad, snapped: true };
    }
    return { quad: moveCorner(current, handle, raw, size, minSide), snapped: false };
  }
  const edge = handle - 4;
  const a = cornerAt(start, edge);
  const b = cornerAt(start, edge + 1);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  // The normal out of the quad, as in `moveEdge`.
  const across =
    length > 0 ? (translation.x * (b.y - a.y) - translation.y * (b.x - a.x)) / length : 0;
  const moved = moveEdge(start, edge, across, size, minSide);
  // `moveEdge` gives the same quad when the move breaks a rule.
  if (moved === start && across !== 0) return { quad: current, snapped: false };
  const distance = snapEdge(moved, edge, segments, EDGE_SNAP);
  if (distance === null) return { quad: moved, snapped: false };
  const snapped = moveEdge(moved, edge, distance, size, minSide);
  return snapped === moved ? { quad: moved, snapped: false } : { quad: snapped, snapped: true };
}

/** True when the two quads have the same corners. */
export function sameQuad(a: Quad, b: Quad): boolean {
  "worklet";
  for (let k = 0; k < 4; k++) {
    const p = cornerAt(a, k);
    const q = cornerAt(b, k);
    if (p.x !== q.x || p.y !== q.y) return false;
  }
  return true;
}
