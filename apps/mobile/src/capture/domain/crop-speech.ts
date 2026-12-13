// The texts of the screen reader for the 8 handles of the crop editor (Q21): each handle is an
// adjustable control with a label, a value and a hint. The units are points of the screen, relative
// to the top-left corner of the shown photo: thus the texts are in the shown (turned) orientation.

import { handlePoint } from "./crop-handles";
import { cornerAt } from "./crop-quad";
import type { Quad, Size } from "./crop-quad";
import { EDGE_SNAP, snapCorner, snapEdge } from "./crop-snap";
import type { Segment } from "./crop-snap";

/**
 * A handle is on a page edge when it is this number of points or less from a line that the app
 * found. A snap puts the handle on the line; a step of the screen reader (1 % of the photo, 3 points
 * or more on a phone) moves it off the line.
 */
export const ON_EDGE_TOLERANCE = 2;

/** The handles in the reading order of the screen reader: clockwise from the top-left corner. */
export const HANDLE_ORDER = [0, 4, 1, 5, 2, 6, 3, 7];

// Handle 0 to 3 is a corner, 4 to 7 the middle of edge 0 to 3 (`crop-handles.ts`).
const LABELS = [
  "Top-left corner",
  "Top-right corner",
  "Bottom-right corner",
  "Bottom-left corner",
  "Top edge",
  "Right edge",
  "Bottom edge",
  "Left edge",
];

/** The screen reader actions of a corner: one swipe axis cannot give two directions. */
export const CORNER_MOVES = [
  { name: "moveLeft", label: "Move left" },
  { name: "moveRight", label: "Move right" },
  { name: "moveUp", label: "Move up" },
  { name: "moveDown", label: "Move down" },
] as const;

/** The announcement when a crop rule refuses a step. */
export const STEP_REFUSED = "The handle cannot move more in this direction.";

/** Gives the label of handle `handle` (0 to 7). */
export function handleLabel(handle: number): string {
  return LABELS[handle] ?? "";
}

/** Gives the hint of handle `handle` (0 to 7). */
export function handleHint(handle: number): string {
  return handle < 4
    ? "Swipe up or down to move this corner out or in. More directions are in the actions."
    : "Swipe up or down to move this edge out or in.";
}

/**
 * True when handle `handle` is on a line that the app found, within `ON_EDGE_TOLERANCE`. The rules
 * are the snap rules (`snapCorner`, `snapEdge`) with this tolerance: a corner is on a line or on a
 * crossing of two lines; the middle of an edge is on a line in the direction of the edge.
 */
export function isOnPageEdge(quad: Quad, handle: number, segments: readonly Segment[]): boolean {
  if (handle < 4) {
    const limits = { crossing: ON_EDGE_TOLERANCE, line: ON_EDGE_TOLERANCE };
    return snapCorner(cornerAt(quad, handle), segments, limits).kind !== "none";
  }
  const limits = { line: ON_EDGE_TOLERANCE, angle: EDGE_SNAP.angle };
  return snapEdge(quad, handle - 4, segments, limits) !== null;
}

/**
 * Gives the value of handle `handle` in whole percent of the shown photo of `size`: a corner "12 %
 * from the left, 9 % from the top."; the middle of the top or bottom edge "9 % from the top."; the
 * middle of the right or left edge "12 % from the left.". " On a page edge." follows when the handle
 * is on a line that the app found (`isOnPageEdge`).
 */
export function handleValueText(
  quad: Quad,
  handle: number,
  size: Size,
  segments: readonly Segment[],
): string {
  const point = handlePoint(quad, handle);
  const left = `${Math.round((100 * point.x) / size.width)} % from the left`;
  const top = `${Math.round((100 * point.y) / size.height)} % from the top`;
  // Edge 0 is the top and edge 2 the bottom (handle 4 and 6).
  const position = handle < 4 ? `${left}, ${top}.` : handle % 2 === 0 ? `${top}.` : `${left}.`;
  return isOnPageEdge(quad, handle, segments) ? `${position} On a page edge.` : position;
}
