// The steps of the screen reader on the 8 handles of the crop editor (Q21). A step moves a handle
// by 1 % of the shown photo and uses the rules of a drag (`moveCorner`, `moveEdge`), but it does not
// snap (T9). The units are points of the screen, relative to the top-left corner of the shown photo:
// thus "left", "up" and "out" are in the shown (turned) orientation.

import { handlePoint } from "./crop-handles";
import { cornerAt, minimumSide, moveCorner, moveEdge } from "./crop-quad";
import type { Quad, Size } from "./crop-quad";

/** A step is this part of the width or the height of the shown photo. */
export const STEP_FRACTION = 0.01;

/**
 * The steps of the screen reader, by their action names. "increment" (swipe up) moves a handle out,
 * thus the crop becomes larger; "decrement" (swipe down) moves it in. The four directions are
 * actions of a corner only.
 */
export const HANDLE_STEPS = [
  "increment",
  "decrement",
  "moveLeft",
  "moveRight",
  "moveUp",
  "moveDown",
] as const;

export type HandleStep = (typeof HANDLE_STEPS)[number];

/** The result of a step: the quad, and false when a crop rule refused the step (same quad). */
export type HandleStepResult = { quad: Quad; moved: boolean };

// The direction out of the crop for corner 0 to 3, clockwise from the top left on the screen.
const CORNER_OUT = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
];

const DIRECTIONS: Partial<Record<HandleStep, { x: number; y: number }>> = {
  moveLeft: { x: -1, y: 0 },
  moveRight: { x: 1, y: 0 },
  moveUp: { x: 0, y: -1 },
  moveDown: { x: 0, y: 1 },
};

/**
 * Moves handle `handle` (0 to 3 a corner, 4 to 7 the middle of an edge) by one step. A corner moves
 * by 1 % of the width and 1 % of the height, out of the crop or into it; a direction moves it by
 * 1 % of the width or the height. An edge moves along its normal by 1 % of the dimension that it
 * faces (top and bottom: the height; right and left: the width); a direction does not move an edge.
 * A corner is kept in the photo. When a crop rule refuses the step, or the step gives the same
 * corners (for example at the border of the photo), the result has the same quad and `moved` false.
 */
export function stepHandle(
  quad: Quad,
  handle: number,
  step: HandleStep,
  size: Size,
): HandleStepResult {
  const minSide = minimumSide(size);
  const dx = STEP_FRACTION * size.width;
  const dy = STEP_FRACTION * size.height;
  const sign = step === "increment" ? 1 : step === "decrement" ? -1 : 0;
  let next = quad;
  if (handle < 4) {
    const out = CORNER_OUT[handle] ?? { x: 0, y: 0 };
    const direction = DIRECTIONS[step] ?? { x: sign * out.x, y: sign * out.y };
    const from = cornerAt(quad, handle);
    next = moveCorner(
      quad,
      handle,
      { x: from.x + direction.x * dx, y: from.y + direction.y * dy },
      size,
      minSide,
    );
  } else if (sign !== 0) {
    const edge = handle - 4;
    // Edge 0 is the top and edge 2 the bottom: they face the height.
    const distance = edge % 2 === 0 ? dy : dx;
    next = moveEdge(quad, edge, sign * distance, size, minSide);
    // At the photo border the corners can slide along the edge. Count only the movement of
    // the middle of the edge along the normal in the direction of the step.
    const a = cornerAt(quad, edge);
    const b = cornerAt(quad, edge + 1);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (b.y - a.y) / length;
    const ny = (a.x - b.x) / length;
    const from = handlePoint(quad, handle);
    const to = handlePoint(next, handle);
    const across = (to.x - from.x) * nx + (to.y - from.y) * ny;
    if (sign * across < distance / 2) return { quad, moved: false };
  }
  for (let k = 0; k < 4; k++) {
    const p = cornerAt(quad, k);
    const q = cornerAt(next, k);
    if (p.x !== q.x || p.y !== q.y) return { quad: next, moved: true };
  }
  return { quad, moved: false };
}
