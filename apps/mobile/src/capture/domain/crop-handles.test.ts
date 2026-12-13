import { describe, expect, test } from "bun:test";

import { TOUCH_RADIUS, dragHandle, handlePoint, nearestHandle, sameQuad } from "./crop-handles";
import type { Quad } from "./crop-quad";
import type { Segment } from "./crop-snap";

const square: Quad = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 300, y: 100 },
  bottomRight: { x: 300, y: 300 },
  bottomLeft: { x: 100, y: 300 },
};
const size = { width: 400, height: 400 };
const noSegments = { size, segments: [] };

describe("handlePoint", () => {
  test("gives the corners for the handles 0 to 3 and the middles of the edges for 4 to 7", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((k) => handlePoint(square, k))).toEqual([
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
      { x: 100, y: 300 },
      // Edge k is from corner k to corner k + 1.
      { x: 200, y: 100 },
      { x: 300, y: 200 },
      { x: 200, y: 300 },
      { x: 100, y: 200 },
    ]);
  });
});

describe("nearestHandle", () => {
  test("selects the nearest handle within the limit", () => {
    expect(nearestHandle(square, { x: 110, y: 95 }, 32)).toBe(0);
    expect(nearestHandle(square, { x: 190, y: 120 }, 32)).toBe(4);
    expect(nearestHandle(square, { x: 330, y: 210 }, 32)).toBe(5);
  });

  test("includes a touch at the limit, and selects nothing past it", () => {
    expect(nearestHandle(square, { x: 100, y: 68 }, 32)).toBe(0);
    expect(nearestHandle(square, { x: 100, y: 67.9 }, 32)).toBe(-1);
    expect(nearestHandle(square, { x: 150, y: 150 }, 32)).toBe(-1);
  });

  test("uses a touch radius of 32 points (T9)", () => {
    expect(nearestHandle(square, { x: 100, y: 68 }, TOUCH_RADIUS)).toBe(0);
    expect(nearestHandle(square, { x: 100, y: 67.9 }, TOUCH_RADIUS)).toBe(-1);
  });
});

describe("dragHandle for a corner", () => {
  test("moves the corner to its start position plus the translation", () => {
    expect(dragHandle(square, square, 2, { x: 20, y: -10 }, noSegments)).toEqual({
      quad: { ...square, bottomRight: { x: 320, y: 290 } },
      snapped: false,
    });
  });

  test("snaps to a crossing of two segments, and a finger that moves away releases the snap", () => {
    const segments: Segment[] = [
      { start: { x: 50, y: 95 }, end: { x: 350, y: 95 } },
      { start: { x: 95, y: 50 }, end: { x: 95, y: 350 } },
    ];
    const photo = { size, segments };

    const near = dragHandle(square, square, 0, { x: -2, y: -1 }, photo);
    expect(near).toEqual({ quad: { ...square, topLeft: { x: 95, y: 95 } }, snapped: true });

    // The raw position comes from the start, not from the snapped corner.
    const away = dragHandle(near.quad, square, 0, { x: -40, y: -40 }, photo);
    expect(away).toEqual({ quad: { ...square, topLeft: { x: 60, y: 60 } }, snapped: false });
  });

  test("goes to the raw position when the move to the snap point breaks a rule", () => {
    // The crossing makes the top side 5 points long: shorter than the minimum side (8 points).
    const segments: Segment[] = [
      { start: { x: 0, y: 100 }, end: { x: 400, y: 100 } },
      { start: { x: 295, y: 50 }, end: { x: 295, y: 350 } },
    ];

    expect(dragHandle(square, square, 0, { x: 185, y: 0 }, { size, segments })).toEqual({
      quad: { ...square, topLeft: { x: 285, y: 100 } },
      snapped: false,
    });
  });

  test("tells a snap only when the corner is at the snap point", () => {
    // The two segment lines cross at (-5, 95), outside the photo: the corner cannot go there.
    const segments: Segment[] = [
      { start: { x: 0, y: 95 }, end: { x: 300, y: 95 } },
      { start: { x: -5, y: 0 }, end: { x: -5, y: 300 } },
    ];

    expect(dragHandle(square, square, 0, { x: -97, y: -3 }, { size, segments })).toEqual({
      quad: { ...square, topLeft: { x: 3, y: 97 } },
      snapped: false,
    });
  });

  test("keeps the last correct position when the move breaks a rule", () => {
    const moved = { ...square, topLeft: { x: 90, y: 90 } };

    // Past the opposite corner: the shape is not convex.
    expect(dragHandle(moved, square, 0, { x: 250, y: 250 }, noSegments)).toEqual({
      quad: moved,
      snapped: false,
    });
  });
});

describe("dragHandle for an edge", () => {
  test("moves the edge along its normal by the part of the translation across the edge", () => {
    expect(dragHandle(square, square, 4, { x: 37, y: -20 }, noSegments)).toEqual({
      quad: { ...square, topLeft: { x: 100, y: 80 }, topRight: { x: 300, y: 80 } },
      snapped: false,
    });
  });

  test("moves from the start of the gesture, not from the last update", () => {
    const first = dragHandle(square, square, 4, { x: 0, y: -10 }, noSegments).quad;
    const second = dragHandle(first, square, 4, { x: 0, y: -20 }, noSegments).quad;
    const third = dragHandle(second, square, 4, { x: 0, y: -15 }, noSegments).quad;

    expect(second.topLeft).toEqual({ x: 100, y: 80 });
    expect(third).toEqual({ ...square, topLeft: { x: 100, y: 85 }, topRight: { x: 300, y: 85 } });
  });

  test("snaps the moved edge onto a segment", () => {
    const photo = { size, segments: [{ start: { x: 0, y: 75 }, end: { x: 400, y: 75 } }] };

    expect(dragHandle(square, square, 4, { x: 0, y: -20 }, photo)).toEqual({
      quad: { ...square, topLeft: { x: 100, y: 75 }, topRight: { x: 300, y: 75 } },
      snapped: true,
    });
  });

  test("keeps the last correct position when the move breaks a rule", () => {
    const moved = dragHandle(square, square, 6, { x: 0, y: -50 }, noSegments).quad;
    expect(moved.bottomLeft).toEqual({ x: 100, y: 250 });

    // The bottom edge past the top edge.
    expect(dragHandle(moved, square, 6, { x: 0, y: -250 }, noSegments)).toEqual({
      quad: moved,
      snapped: false,
    });
  });
});

describe("sameQuad", () => {
  test("compares the four corners", () => {
    expect(sameQuad(square, { ...square })).toBe(true);
    expect(sameQuad(square, { ...square, bottomLeft: { x: 100, y: 301 } })).toBe(false);
  });
});
