// The snap of the manual crop to the straight edges that the detector found. Each function has the
// "worklet" directive, as in `crop-quad.ts`. A snap is a function of the raw finger position only:
// it keeps no state, thus a finger that moves away from a line leaves it.

import { cornerAt, type Point, type Quad } from "./crop-quad";

/** A straight edge in the photo, from `start` to `end`. */
export type Segment = { start: Point; end: Point };

/** The largest distances for the snap of a corner: to a crossing of two segments, and to a segment. */
export type CornerSnapLimits = { crossing: number; line: number };

/**
 * The largest distance from the middle of an edge to a segment, and the largest angle in degrees
 * between the edge and the segment.
 */
export type EdgeSnapLimits = { line: number; angle: number };

/** The limits of the design in points of the screen (T9). */
export const CORNER_SNAP: CornerSnapLimits = { crossing: 16, line: 10 };
export const EDGE_SNAP: EdgeSnapLimits = { line: 12, angle: 6 };

/** The result of `snapCorner`: the position for the corner, and the rule that gave it. */
export type CornerSnap = { kind: "crossing" | "line" | "none"; point: Point };

/** Two segments make a corner only when their lines are more than this number of degrees apart. */
const CROSSING_DEGREES = 30;

/** A crossing can be past an end of a segment by this part of the segment length. */
const CROSSING_REACH = 0.03;

/** The point of the segment nearest to `point`. */
function nearestOnSegment(point: Point, segment: Segment): Point {
  "worklet";
  const dx = segment.end.x - segment.start.x;
  const dy = segment.end.y - segment.start.y;
  const t =
    ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / (dx * dx + dy * dy);
  const clamped = Math.min(Math.max(t, 0), 1);
  return { x: segment.start.x + clamped * dx, y: segment.start.y + clamped * dy };
}

function hasLength(segment: Segment): boolean {
  "worklet";
  return segment.start.x !== segment.end.x || segment.start.y !== segment.end.y;
}

/**
 * Gives the position for a corner at `point`. First the nearest crossing of two segments within
 * `limits.crossing`: the two segments are more than 30 degrees apart, and the crossing is on each
 * segment or past its end by 3 % of its length or less. Else the nearest point of the nearest segment
 * within `limits.line`. Else `point`. The limits are inclusive: a distance equal to a limit snaps.
 */
export function snapCorner(
  point: Point,
  segments: readonly Segment[],
  limits: CornerSnapLimits,
): CornerSnap {
  "worklet";
  const minSine = Math.sin((CROSSING_DEGREES * Math.PI) / 180);
  let best: Point | null = null;
  let bestDistance = limits.crossing;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s === undefined || !hasLength(s)) continue;
    const ux = s.end.x - s.start.x;
    const uy = s.end.y - s.start.y;
    for (let j = i + 1; j < segments.length; j++) {
      const r = segments[j];
      if (r === undefined || !hasLength(r)) continue;
      const vx = r.end.x - r.start.x;
      const vy = r.end.y - r.start.y;
      const det = ux * vy - uy * vx;
      if (Math.abs(det) <= minSine * Math.hypot(ux, uy) * Math.hypot(vx, vy)) continue;
      // The crossing is s.start + t u = r.start + w v.
      const ox = r.start.x - s.start.x;
      const oy = r.start.y - s.start.y;
      const t = (ox * vy - oy * vx) / det;
      const w = (ox * uy - oy * ux) / det;
      if (t < -CROSSING_REACH || t > 1 + CROSSING_REACH) continue;
      if (w < -CROSSING_REACH || w > 1 + CROSSING_REACH) continue;
      const crossing = { x: s.start.x + t * ux, y: s.start.y + t * uy };
      const distance = Math.hypot(crossing.x - point.x, crossing.y - point.y);
      if (distance <= bestDistance) {
        best = crossing;
        bestDistance = distance;
      }
    }
  }
  if (best !== null) return { kind: "crossing", point: best };

  bestDistance = limits.line;
  for (const segment of segments) {
    if (!hasLength(segment)) continue;
    const nearest = nearestOnSegment(point, segment);
    const distance = Math.hypot(nearest.x - point.x, nearest.y - point.y);
    if (distance <= bestDistance) {
      best = nearest;
      bestDistance = distance;
    }
  }
  if (best !== null) return { kind: "line", point: best };
  return { kind: "none", point };
}

/**
 * Gives the distance for `moveEdge` that puts edge `edgeIndex` on the nearest segment, or `null`. A
 * segment is a candidate when it is `limits.angle` degrees or less from the edge and the middle of the
 * edge is `limits.line` or less from it. The distance moves the middle of the edge along the normal
 * of the edge onto the line of the segment.
 */
export function snapEdge(
  quad: Quad,
  edgeIndex: number,
  segments: readonly Segment[],
  limits: EdgeSnapLimits,
): number | null {
  "worklet";
  const a = cornerAt(quad, edgeIndex);
  const b = cornerAt(quad, edgeIndex + 1);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 0)) return null;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  // The normal out of the quad, as in `moveEdge`.
  const nx = uy;
  const ny = -ux;
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const maxSine = Math.sin((limits.angle * Math.PI) / 180);
  let best: number | null = null;
  for (const segment of segments) {
    if (!hasLength(segment)) continue;
    const vx = segment.end.x - segment.start.x;
    const vy = segment.end.y - segment.start.y;
    const segmentLength = Math.hypot(vx, vy);
    if (Math.abs(ux * vy - uy * vx) > maxSine * segmentLength) continue;
    const nearest = nearestOnSegment(middle, segment);
    if (Math.hypot(nearest.x - middle.x, nearest.y - middle.y) > limits.line) continue;
    // middle + d n is on the line of the segment.
    const d =
      ((segment.start.x - middle.x) * vy - (segment.start.y - middle.y) * vx) / (nx * vy - ny * vx);
    if (best === null || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}
