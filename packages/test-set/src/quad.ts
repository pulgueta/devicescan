/** A point in pixels of a photo. The y axis goes down. */
export type Point = readonly [x: number, y: number];

/** Four corners in the order top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point];

function cross(origin: Point, a: Point, b: Point): number {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
}

/**
 * The shoelace area. It is positive when the corners go clockwise on the screen
 * (y axis down), and negative when they go counterclockwise.
 */
export function signedArea(polygon: readonly Point[]): number {
  let sum = 0;
  for (const [index, a] of polygon.entries()) {
    const b = polygon[(index + 1) % polygon.length] ?? a;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** True when each turn goes clockwise on the screen. Then the polygon is convex and not crossed. */
export function isConvexClockwise(polygon: readonly Point[]): boolean {
  return polygon.every((a, index) => {
    const b = polygon[(index + 1) % polygon.length] ?? a;
    const c = polygon[(index + 2) % polygon.length] ?? a;
    return cross(a, b, c) > 0;
  });
}

/** Sutherland–Hodgman clipping. `clip` must be convex and clockwise on the screen. */
function intersect(subject: readonly Point[], clip: readonly Point[]): Point[] {
  let output: Point[] = [...subject];
  for (const [index, edgeStart] of clip.entries()) {
    const edgeEnd = clip[(index + 1) % clip.length] ?? edgeStart;
    const input = output;
    output = [];
    for (const [pointIndex, current] of input.entries()) {
      const previous = input[(pointIndex + input.length - 1) % input.length] ?? current;
      const currentSide = cross(edgeStart, edgeEnd, current);
      const previousSide = cross(edgeStart, edgeEnd, previous);
      if (currentSide >= 0 !== previousSide >= 0) {
        const t = previousSide / (previousSide - currentSide);
        output.push([
          previous[0] + t * (current[0] - previous[0]),
          previous[1] + t * (current[1] - previous[1]),
        ]);
      }
      if (currentSide >= 0) {
        output.push(current);
      }
    }
  }
  return output;
}

/**
 * The intersection over union of a detected and a marked quadrilateral, from 0 to 1.
 * The detected corners can start at any corner and go in the two directions.
 * An absent detection, or a detection that is not a convex quadrilateral, gives 0.
 */
export function iou(detected: Quad | null, marked: Quad): number {
  if (detected === null) {
    return 0;
  }
  const clockwise = signedArea(detected) < 0 ? detected.toReversed() : detected;
  if (!isConvexClockwise(clockwise)) {
    return 0;
  }
  const intersection = Math.abs(signedArea(intersect(clockwise, marked)));
  const union = signedArea(clockwise) + signedArea(marked) - intersection;
  return union > 0 ? intersection / union : 0;
}
