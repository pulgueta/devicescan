// The mapping between the crop editor on the screen and the upright source photo. The editor shows
// the photo turned clockwise by the page rotation and fitted in a box. Each function has the
// "worklet" directive, as in `crop-quad.ts`.

import type { Point, Quad, Size } from "./crop-quad";
import type { Segment } from "./crop-snap";
import { inverseRotation, rotatedQuad, type Rotation } from "./page-rotation";

/** The area of the box where the turned photo shows. */
export type Rect = { x: number; y: number; width: number; height: number };

function turnedSize(source: Size, rotation: Rotation): Size {
  "worklet";
  return rotation === 90 || rotation === 270
    ? { width: source.height, height: source.width }
    : source;
}

/** The area of `box` where the photo of `source` size, turned by `rotation`, shows in full (contain). */
export function shownRect(source: Size, rotation: Rotation, box: Size): Rect {
  "worklet";
  const turned = turnedSize(source, rotation);
  // The multiplication comes first, so that the fitted edge is exactly the edge of the box.
  const fitsWidth = box.width * turned.height <= box.height * turned.width;
  const width = fitsWidth ? box.width : (turned.width * box.height) / turned.height;
  const height = fitsWidth ? (turned.height * box.width) / turned.width : box.height;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
}

/** Gives the point on the screen of a point of the source photo. */
export function toView(point: Point, source: Size, rotation: Rotation, rect: Rect): Point {
  "worklet";
  const { width: W, height: H } = source;
  // A clockwise turn moves the top-left corner of the photo to the top right.
  let turned: Point;
  switch (rotation) {
    case 0:
      turned = point;
      break;
    case 90:
      turned = { x: H - point.y, y: point.x };
      break;
    case 180:
      turned = { x: W - point.x, y: H - point.y };
      break;
    case 270:
      turned = { x: point.y, y: W - point.x };
      break;
  }
  const size = turnedSize(source, rotation);
  return {
    x: rect.x + (turned.x * rect.width) / size.width,
    y: rect.y + (turned.y * rect.height) / size.height,
  };
}

/**
 * Gives the point of the source photo of a point on the screen. The inverse of `toView`. A point
 * outside the shown photo maps to the nearest point of the photo. The clamp also removes the rounding
 * errors of the division, thus an edge of the shown photo maps exactly onto an edge of the photo.
 */
export function toSource(point: Point, source: Size, rotation: Rotation, rect: Rect): Point {
  "worklet";
  const { width: W, height: H } = source;
  const size = turnedSize(source, rotation);
  const a = ((point.x - rect.x) * size.width) / rect.width;
  const b = ((point.y - rect.y) * size.height) / rect.height;
  let upright: Point;
  switch (rotation) {
    case 0:
      upright = { x: a, y: b };
      break;
    case 90:
      upright = { x: b, y: H - a };
      break;
    case 180:
      upright = { x: W - a, y: H - b };
      break;
    case 270:
      upright = { x: W - b, y: a };
      break;
  }
  return {
    x: Math.min(Math.max(upright.x, 0), W),
    y: Math.min(Math.max(upright.y, 0), H),
  };
}

/**
 * Gives the handles on the screen of the corners of a page in the source photo. Handle `k` is corner
 * `k` of `rotatedQuad(quad, rotation)` (the rule of the rotate action), thus the handles are clockwise
 * on the screen from the top left.
 */
export function quadToView(quad: Quad, source: Size, rotation: Rotation, rect: Rect): Quad {
  "worklet";
  const turned = rotatedQuad(quad, rotation);
  return {
    topLeft: toView(turned.topLeft, source, rotation, rect),
    topRight: toView(turned.topRight, source, rotation, rect),
    bottomRight: toView(turned.bottomRight, source, rotation, rect),
    bottomLeft: toView(turned.bottomLeft, source, rotation, rect),
  };
}

/** Gives the corners in the source photo, in their stored order, of the handles on the screen. */
export function quadToSource(view: Quad, source: Size, rotation: Rotation, rect: Rect): Quad {
  "worklet";
  const turned = {
    topLeft: toSource(view.topLeft, source, rotation, rect),
    topRight: toSource(view.topRight, source, rotation, rect),
    bottomRight: toSource(view.bottomRight, source, rotation, rect),
    bottomLeft: toSource(view.bottomLeft, source, rotation, rect),
  };
  return rotatedQuad(turned, inverseRotation(rotation));
}

/** Gives the segments on the screen of segments in the source photo. */
export function segmentsToView(
  segments: readonly Segment[],
  source: Size,
  rotation: Rotation,
  rect: Rect,
): Segment[] {
  "worklet";
  return segments.map((segment) => ({
    start: toView(segment.start, source, rotation, rect),
    end: toView(segment.end, source, rotation, rect),
  }));
}
